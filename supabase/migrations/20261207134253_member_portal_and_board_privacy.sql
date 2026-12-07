begin;
set local lock_timeout='4s';

alter table public.meeting_packages
  add column member_schedule_visible boolean not null default true;

-- Row-independent tenant and authority checks are evaluated once per statement.
alter policy meeting_package_agendas_admin_select on public.meeting_package_agendas using (
  coop_id=(select public.get_my_coop_id()) and (select public.erp_can_access('minutes.manage'))
  and exists(select 1 from public.meeting_packages p where p.id=meeting_package_agendas.package_id and p.coop_id=meeting_package_agendas.coop_id));
alter policy meeting_package_documents_admin_select on public.meeting_package_documents using (
  coop_id=(select public.get_my_coop_id()) and (select public.erp_can_access('minutes.manage'))
  and exists(select 1 from public.meeting_packages p where p.id=meeting_package_documents.package_id and p.coop_id=meeting_package_documents.coop_id));
alter policy meeting_package_pdf_attachments_admin_select on public.meeting_package_pdf_attachments using (
  coop_id=(select public.get_my_coop_id()) and (select public.erp_can_access('minutes.manage'))
  and exists(select 1 from public.meeting_packages p where p.id=meeting_package_pdf_attachments.package_id and p.coop_id=meeting_package_pdf_attachments.coop_id));

-- Do not reuse the member-or-staff helper: pending, withdrawn and unrelated staff
-- do not qualify for a member-facing board schedule.
create function private.member_portal_overview_coop()
returns uuid language plpgsql stable security definer set search_path='' as $fn$
declare
  a uuid:=auth.uid();
  c uuid:=public.get_visible_coop_id();
begin
  if a is null or c is null or private.erp_demo_is_actor()
    or not exists(select 1 from public.coops co where co.id=c and co.is_active)
  then return null; end if;
  if exists (select 1 from public.coop_members m where m.coop_id=c
      and (m.auth_user_id=a or (m.auth_user_id is null and m.id=a))
      and lower(btrim(m.status)) in ('정상','active','normal'))
     or public.is_executive()
     or (c=public.get_my_coop_id() and public.erp_can_access('minutes.manage'))
  then return c; end if;
  return null;
end;
$fn$;
revoke all on function private.member_portal_overview_coop() from public, anon, authenticated, service_role;

create function private.member_portal_plant_overview(p_coop uuid, p_details boolean)
returns jsonb language sql stable set search_path='' as $fn$
  with dash as materialized (
    select d.id,d.public_url from public.power_monitor_dashboards d
    where d.coop_id=p_coop and d.is_public
      and d.public_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^?#]*)?$'
      and not exists(select 1 from public.coop_modules cm where cm.coop_id=p_coop
        and cm.module_key='power_monitor' and not cm.is_enabled)
  ), monitoring as (
    select pm.site_power_plant_id,
      bool_or(s.communication_state='offline' or s.operational_state in ('offline','fault','error')
        or s.data_state in ('stale','error') or st.sync_state='error') as alert,
      bool_and(coalesce(s.communication_state='normal' and s.operational_state not in ('offline','fault','error','unknown')
        and s.data_state='live' and st.sync_state='success',false)) as healthy
    from dash d join public.power_monitor_plants pm on pm.dashboard_id=d.id and pm.is_active and pm.is_completed
    left join public.power_monitor_snapshots s on s.plant_id=pm.id
    left join public.power_monitor_source_states st on st.dashboard_id=d.id and st.provider_key=pm.provider_key
    where pm.site_power_plant_id is not null group by pm.site_power_plant_id
  ), plants as materialized (
    select p.id,p.name,p.status,p.progress_rate,p.display_order,
      case when p.project_type='participation' then
        case when p.participation_capacity>0 and p.participation_capacity<'Infinity'::numeric then p.participation_capacity
             when p.participation_share_percent>0 and p.participation_share_percent<=100 and p.capacity>0
               and p.capacity<'Infinity'::numeric then p.capacity*p.participation_share_percent/100::numeric end
        else p.capacity end as kw,
      case when m.alert then 'alert' when m.healthy then 'normal' end as health
    from public.site_power_plants p left join monitoring m on m.site_power_plant_id=p.id
    where p.coop_id=p_coop
  )
  select case when count(*)=0 then null else jsonb_build_object(
    'count',count(*), 'operating',count(*) filter(where status='운영중'),
    'preparing',count(*) filter(where status in ('준비중','공사중','건설중','건설 중','설치중')),
    'total_kw',case when count(kw)=count(*) then sum(kw) end,
    'representative',(select p.name from plants p order by display_order nulls last,id limit 1),
    'alerts',count(*) filter(where status='운영중' and health='alert'),
    'normal',count(*) filter(where status='운영중' and health='normal'),
    'monitor_url',(select d.public_url from dash d order by d.id limit 1)
  )||case when p_details then jsonb_build_object('rows',(select jsonb_agg(to_jsonb(p)-array['id','display_order'] order by display_order nulls last,id) from plants p))
      else '{}'::jsonb end end
  from plants;
$fn$;
revoke all on function private.member_portal_plant_overview(uuid,boolean) from public, anon, authenticated, service_role;

create function private.member_portal_schedule(p_coop uuid)
returns jsonb language sql stable set search_path='' as $fn$
  with bounds as (select (now() at time zone 'Asia/Seoul')::date as d),
  published as materialized (
    select m.id,m.title,m.doc_no,m.doc_type from public.minutes m
    where m.coop_id=p_coop and m.doc_type in ('NOTICE','ASSEMBLY_MATERIAL')
      and m.visibility in ('PUBLIC','MEMBERS') and m.published_at<=now()
  ), notices as (
    select distinct on (a.meeting_package_id) a.meeting_package_id,p.id
    from public.ref_approval a join published p on p.doc_no=a.doc_no and p.doc_type='NOTICE'
    where a.coop_id=p_coop and a.doc_type='공문' and a.status in ('완료','실물결재완료')
      and a.meeting_package_id is not null
    order by a.meeting_package_id,a.id desc
  ), meetings as (
    select p.id::text as id,case when p.meeting_type='BOARD' then '이사회'
      when p.meeting_type='DELEGATE_ASSEMBLY' then '대의원총회' else '총회' end as category,
      p.title,p.meeting_date as day,p.start_time as at,p.location,n.id as notice_id,
      case when mat.id is not null then mat.id end as material_id
    from public.meeting_packages p cross join bounds
    left join notices n on n.meeting_package_id=p.id
    left join published mat on mat.id=p.published_materials_minute_id and mat.doc_type='ASSEMBLY_MATERIAL'
    where p.coop_id=p_coop and p.status not in ('DRAFT','CANCELLED') and p.member_schedule_visible
      and p.meeting_date>=bounds.d and p.meeting_type in ('BOARD','GENERAL_ASSEMBLY','DELEGATE_ASSEMBLY')
      and (p.meeting_type='BOARD' or n.id is not null)
      and not exists(select 1 from public.coop_modules m where m.coop_id=p_coop and m.module_key='minutes' and not m.is_enabled)
  ), education as (
    -- A scheduled admin-only event is not a publication. Require its actual
    -- published member/public source before exposing any metadata.
    select e.id::text,case when e.event_type='EDUCATION' then '교육' else '행사' end,n.title,
      (e.starts_at at time zone 'Asia/Seoul')::date,(e.starts_at at time zone 'Asia/Seoul')::time,
      null::text,n.id,null::uuid
    from public.coop_participation_events e join published n on n.id=e.source_minute_id and n.doc_type='NOTICE'
    cross join bounds
    where e.coop_id=p_coop and e.event_type in ('EDUCATION','EVENT')
      and (e.starts_at at time zone 'Asia/Seoul')::date>=bounds.d
      and not exists(select 1 from public.coop_modules m where m.coop_id=p_coop and m.module_key='education' and not m.is_enabled)
  ), vote_times as (
    select e.id,e.title,coalesce(e.vote_start_at,e.start_at) as starts_at,coalesce(e.vote_end_at,e.end_at) as ends_at
    from public.elections e
    where e.coop_id=p_coop and e.status in ('READY','OPEN')
      and not exists(select 1 from public.coop_modules m where m.coop_id=p_coop and m.module_key='vote' and not m.is_enabled)
  ), votes as (
    select v.id::text,'투표'::text,v.title,greatest(bounds.d,(v.starts_at at time zone 'Asia/Seoul')::date),
      (v.starts_at at time zone 'Asia/Seoul')::time,null::text,null::uuid,null::uuid
    from vote_times v cross join bounds
    where v.starts_at is not null and v.ends_at>now()
  )
  select coalesce(jsonb_agg(to_jsonb(l) order by l.day,l.at nulls last,l.id),'[]'::jsonb)
  from (select * from (select * from meetings union all select * from education union all select * from votes) x
    order by day,at nulls last,id limit 4) l;
$fn$;
revoke all on function private.member_portal_schedule(uuid) from public, anon, authenticated, service_role;

create function private.member_portal_overview(p_section text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c uuid; share_unit bigint;
begin
  if p_section is null or p_section not in ('summary','plants') then return null; end if;
  c:=private.member_portal_overview_coop();
  if c is null then return null; end if;
  if p_section='plants' then
    return jsonb_build_object('coop_id',c,'plants',private.member_portal_plant_overview(c,true));
  end if;
  begin
    share_unit:=(private.member_capital_rules(c)->>'unit')::bigint;
  exception when raise_exception then
    if sqlerrm<>'CAPITAL_SETTINGS_INVALID' then raise; end if;
  end;
  return jsonb_build_object('coop_id',c,'plants',private.member_portal_plant_overview(c,false),
    'schedule',private.member_portal_schedule(c),'share_unit',share_unit);
end;
$fn$;
revoke all on function private.member_portal_overview(text) from public, anon, authenticated, service_role;
grant execute on function private.member_portal_overview(text) to authenticated;
create function public.get_member_portal_overview(p_section text)
returns jsonb language sql stable set search_path='' as $fn$
  select private.member_portal_overview(p_section);
$fn$;
revoke all on function public.get_member_portal_overview(text) from public,anon,authenticated,service_role;
grant execute on function public.get_member_portal_overview(text) to authenticated;

-- Let the existing member- and event-scoped history page decide whether the optional partner read is relevant.
CREATE OR REPLACE FUNCTION public.participation_member_history_page_v2(p_member_uuid uuid, p_history_type text DEFAULT 'EDUCATION'::text, p_page_size integer DEFAULT 3, p_before_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_event_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_base jsonb;
  v_events jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or v_coop_id is null then
    raise exception 'PARTICIPATION_AUTH_REQUIRED' using errcode = '42501';
  end if;

  v_base := public.participation_member_history_page(
    p_member_uuid,
    p_history_type,
    p_page_size,
    p_before_starts_at,
    p_before_event_id
  );

  select coalesce(jsonb_agg(
    event_item.value || jsonb_build_object(
      'has_linked_resources', exists (
        select 1 from public.coop_participation_humanities_links l
        where l.coop_id=v_coop_id and l.status='ACTIVE'
          and l.event_id=(event_item.value->>'event_id')::uuid
      ), 'files', coalesce((
        select jsonb_agg(
          file_item.value || jsonb_build_object(
            'external_url', f.external_url,
            'source_site_document_id', f.source_site_document_id,
            'source_storage_path', f.source_storage_path
          )
          order by file_item.ordinality
        )
        from jsonb_array_elements(coalesce(event_item.value->'files', '[]'::jsonb))
          with ordinality as file_item(value, ordinality)
        join public.coop_participation_event_files f
          on f.coop_id = v_coop_id
         and f.id = (file_item.value->>'id')::uuid
      ), '[]'::jsonb)
    )
    order by event_item.ordinality
  ), '[]'::jsonb)
    into v_events
    from jsonb_array_elements(coalesce(v_base->'events', '[]'::jsonb))
      with ordinality as event_item(value, ordinality);

  return jsonb_set(v_base, '{events}', v_events, true);
end;
$function$;

-- Recheck pending state under a row lock when called from either portal view.
CREATE OR REPLACE FUNCTION public.modify_application(p_app_id bigint, p_user_uid uuid, p_new_amount numeric, p_new_reason text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_app record;
  v_current_capital numeric;
  v_profile_id uuid := public.get_my_member_profile_id();
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001', hint = '로그인 후 다시 시도하세요.';
  end if;

  if v_profile_id is null then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = '조합원 프로필을 확인할 수 없습니다.';
  end if;

  if p_user_uid is not null and p_user_uid <> v_profile_id then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = '본인 신청서만 수정할 수 있습니다.';
  end if;

  select * into v_app
    from public.coop_applications
   where id = p_app_id
     and member_uid = v_profile_id
     and coop_id = public.get_my_coop_id()
   for update;

  if not found then
    raise exception '신청서를 찾을 수 없거나 권한이 없습니다.';
  end if;

  if v_app.status is distinct from 'pending' then
    raise exception '이미 처리된 신청서는 수정할 수 없습니다.';
  end if;

  if v_app.type = 'withdraw' then
    raise exception '탈퇴 신청은 수정할 수 없습니다. 취소 후 다시 신청해주세요.';
  end if;

  if v_app.type = 'reduction' then
    select coalesce(sum(amount), 0) into v_current_capital
      from public.ref_members
     where member_id = v_app.member_id and coop_id=v_app.coop_id;

    if (v_current_capital - p_new_amount) < (private.member_capital_rules(v_app.coop_id)->>'minimum')::bigint then
      raise exception '감자 후 잔액은 조합의 최소 출자금 이상이어야 합니다. (현재 잔액: %원)', to_char(v_current_capital, 'FM999,999,999');
    end if;
  end if;

  update public.coop_applications
     set amount = p_new_amount,
         reason = p_new_reason,
         updated_at = now()
   where id = p_app_id and coop_id = v_app.coop_id and member_uid = v_profile_id and status = 'pending';

  if not found then
    raise exception '이미 처리된 신청서는 수정할 수 없습니다.';
  end if;

  return json_build_object('success', true, 'message', '수정되었습니다.');
end;
$function$;

-- Install the linked agenda and document protection in the same transaction.

alter table public.meeting_package_agendas
  add column is_confidential boolean not null default false,
  add column public_title text,
  add column confidential_reason_code text,
  add column confidential_reason_detail text,
  add constraint board_agenda_privacy_shape check (
    (not is_confidential and public_title is null and confidential_reason_code is null and confidential_reason_detail is null)
    or (is_confidential and public_title is not null and char_length(public_title) between 1 and 300
      and confidential_reason_code is not null
      and confidential_reason_code in ('개인정보 보호','인사·노무 관련','사업상 비밀·계약 협상','법률·분쟁·이해상반','외부 기관 비공개 요청','기타')
      and ((confidential_reason_code='기타' and confidential_reason_detail is not null
        and char_length(confidential_reason_detail) between 1 and 200)
        or (confidential_reason_code<>'기타' and confidential_reason_detail is null))));

-- Privacy of an already archived original is not undone by changing the preparation draft.
create table private.board_privacy_packages (
  package_id uuid primary key references public.meeting_packages(id) on delete cascade,
  coop_id uuid not null
);
create table private.board_privacy_minutes (
  minute_id uuid primary key references public.minutes(id) on delete cascade,
  package_id uuid not null,
  coop_id uuid not null,
  member_basis jsonb
);
create index board_privacy_minutes_coop on private.board_privacy_minutes (coop_id,minute_id);
create table private.board_privacy_original_labels (
  minute_id uuid not null references private.board_privacy_minutes(minute_id) on delete cascade,
  agenda_id uuid not null,
  public_title text not null,
  reason text not null,
  primary key (minute_id,agenda_id)
);
create table private.board_notice_member_bases (
  approval_id bigint primary key,
  package_id uuid not null,
  coop_id uuid not null,
  basis jsonb not null
);
create table private.board_privacy_notices (
  notice_id bigint primary key references public.coop_notices(id) on delete cascade,
  coop_id uuid not null
);
create index board_privacy_notices_coop on private.board_privacy_notices (coop_id,notice_id);
create table private.board_privacy_attachments (
  object_name text primary key,
  coop_id uuid not null
);
create table private.board_member_material_copies (
  minute_id uuid primary key references public.minutes(id) on delete cascade,
  package_id uuid not null unique references public.meeting_packages(id) on delete cascade,
  coop_id uuid not null,
  content text not null,
  files jsonb not null check (jsonb_typeof(files)='array'),
  common_public text[] not null,
  source_revision text not null,
  is_current boolean not null default true
);
create index board_member_material_copies_coop on private.board_member_material_copies (coop_id,minute_id) where is_current;

alter table private.board_privacy_packages enable row level security;
alter table private.board_privacy_minutes enable row level security;
alter table private.board_privacy_original_labels enable row level security;
alter table private.board_notice_member_bases enable row level security;
alter table private.board_privacy_notices enable row level security;
alter table private.board_privacy_attachments enable row level security;
alter table private.board_member_material_copies enable row level security;
revoke all on private.board_privacy_packages,private.board_privacy_minutes,private.board_privacy_notices,
  private.board_privacy_attachments,private.board_member_material_copies,private.board_privacy_original_labels,
  private.board_notice_member_bases from public,anon,authenticated,service_role;

create function private.board_privileged_reader(c uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
  select coalesce(auth.uid() is not null and c=public.get_visible_coop_id() and not private.erp_demo_is_actor()
    and exists(select 1 from public.coops co where co.id=c and co.is_active)
    and (public.is_executive() or (c=public.get_my_coop_id() and public.erp_can_access('minutes.manage'))),false);
$fn$;

create function private.board_privacy_hidden_ids(p_kind text)
returns text[] language plpgsql stable security definer set search_path='' as $fn$
declare c uuid:=public.get_visible_coop_id();
begin
  if c is null or private.board_privileged_reader(c) then return '{}'::text[]; end if;
  if p_kind='minutes' then return array(select minute_id::text from private.board_privacy_minutes where coop_id=c); end if;
  if p_kind='notices' then return array(select notice_id::text from private.board_privacy_notices where coop_id=c); end if;
  return '{}'::text[];
end;
$fn$;
revoke all on function private.board_privileged_reader(uuid),private.board_privacy_hidden_ids(text) from public,anon,authenticated,service_role;
grant execute on function private.board_privacy_hidden_ids(text) to anon,authenticated;

-- InitPlans evaluate this once per caller; they do not grant positive read access.
create policy board_private_originals_read on public.minutes as restrictive for select
using (not (id::text = any((select private.board_privacy_hidden_ids('minutes'))::text[])));
create policy board_private_notice_originals_read on public.coop_notices as restrictive for select
using (not (id::text = any((select private.board_privacy_hidden_ids('notices'))::text[])));

create function private.board_privacy_is_registered(p_id uuid,p_coop_id uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
  select exists(select 1 from private.board_privacy_minutes x where x.minute_id=p_id and x.coop_id=p_coop_id);
$fn$;
revoke all on function private.board_privacy_is_registered(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.board_privacy_is_registered(uuid,uuid) to authenticated;
-- A verified external director need not have an ordinary member profile.
create policy board_private_published_original_executives on public.minutes for select to authenticated
using (coop_id=(select public.get_visible_coop_id()) and published_at<=now()
  and (select private.board_privileged_reader(public.get_visible_coop_id()))
  and private.board_privacy_is_registered(id,coop_id));

create function private.board_privacy_attachment_read(p_name text,p_visible uuid,p_privileged boolean)
returns boolean language sql stable security definer set search_path='' as $fn$
  select not exists(select 1 from private.board_privacy_attachments a where a.object_name=p_name
    and (a.coop_id is distinct from p_visible or not coalesce(p_privileged,false)));
$fn$;
revoke all on function private.board_privacy_attachment_read(text,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.board_privacy_attachment_read(text,uuid,boolean),private.board_privileged_reader(uuid) to anon,authenticated;
create policy board_private_original_attachments_read on storage.objects as restrictive for select
using (bucket_id<>'attachments' or private.board_privacy_attachment_read(name,
  (select public.get_visible_coop_id()),(select private.board_privileged_reader(public.get_visible_coop_id()))));

create function private.board_privacy_mark_attachment_refs(p_coop_id uuid,p_refs text)
returns void language sql set search_path='' as $fn$
  insert into private.board_privacy_attachments(object_name,coop_id)
  select distinct coalesce(x[1],x[2]),p_coop_id
  from regexp_matches(coalesce(p_refs,''), '(?:attachments/([^"[:space:]?,\[\]]+)|(?:^|["[:space:]])(minutes/[^"[:space:]?,\[\]]+))','g') x
  where coalesce(x[1],x[2]) not like '%..%' and p_coop_id is not null
  on conflict(object_name) do nothing;
$fn$;

create function private.board_notice_package_match(p_coop_id uuid,p_doc_no text,p_source bigint default null)
returns uuid language sql stable set search_path='' as $fn$
  select p.id
  from public.ref_approval a
  join public.meeting_packages p on p.id=a.meeting_package_id and p.coop_id=a.coop_id and p.meeting_type='BOARD'
  where a.coop_id=p_coop_id and a.doc_type='공문' and (
    (p_source is not null and a.id=p_source)
    or (p_source is null and p_doc_no is not null and (a.doc_no=p_doc_no
      or (nullif(btrim(a.doc_no),'') is null and exists (select 1 from public.coop_notices n
        where n.coop_id=p_coop_id and n.doc_no=p_doc_no and n.source_approval_id=a.id)))))
  order by a.id desc limit 1;
$fn$;

create function private.board_privacy_approval_match(p_coop_id uuid,p_doc_no text,p_source bigint default null)
returns uuid language sql stable set search_path='' as $fn$
  select p.package_id from private.board_privacy_packages p
  where p.package_id=private.board_notice_package_match(p_coop_id,p_doc_no,p_source) and p.coop_id=p_coop_id;
$fn$;

create function private.board_member_document_basis(p_id uuid,p_coop_id uuid)
returns jsonb language sql stable set search_path='' as $fn$
  select jsonb_build_object('title',p.title,'day',p.meeting_date,'at',p.start_time,'place',p.location,
    'agendas',coalesce((
    select jsonb_agg(jsonb_build_object('id',a.id,'kind',a.agenda_kind,'title',a.title,
      'summary',a.summary,'proposal',a.proposal_text,'discussion',a.discussion_notes,'result',a.decision_result,
      'public_title',case when a.is_confidential then a.public_title end,
      'reason',case when a.is_confidential then case when a.confidential_reason_code='기타'
        then a.confidential_reason_detail else a.confidential_reason_code end end)
      order by a.sort_order,a.id)
    from public.meeting_package_agendas a where a.package_id=p.id and a.coop_id=p.coop_id),'[]'))
  from public.meeting_packages p where p.id=p_id and p.coop_id=p_coop_id and p.meeting_type='BOARD';
$fn$;

create function private.capture_board_member_notice_basis()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare snapshot jsonb;
begin
  snapshot:=private.board_member_document_basis(new.package_id,new.coop_id);
  if snapshot is not null then
    insert into private.board_notice_member_bases(approval_id,package_id,coop_id,basis)
    values(new.approval_id,new.package_id,new.coop_id,snapshot) on conflict(approval_id) do nothing;
  end if;
  return null;
end;
$fn$;
create trigger board_member_notice_basis after insert or update of approval_id on private.meeting_agenda_locks
for each row when (new.approval_id is not null) execute function private.capture_board_member_notice_basis();

create function private.board_member_minute_basis(p_package_id uuid,p_coop_id uuid,p_content text)
returns jsonb language sql stable set search_path='' as $fn$
  with base as (select private.board_member_document_basis(p_package_id,p_coop_id) as j),
  results as (
    select hit[1] as agenda_id,min(substring(hit[2] from '<span data-board-result-value="true">(가결|부결|보류|보고|논의)</span>')) as result,
      min(nullif(private.board_material_title_token(substring(hit[2] from '<div data-board-discussion="true">((?:(?!</div>).)*)</div>')),'')) as discussion
    from regexp_matches(coalesce(p_content,''),
      '<li data-board-result-agenda-id="([a-f0-9-]{36})">((?:(?!</li>).)*)</li>','g') hit
    group by hit[1] having count(*)=1
  )
  select jsonb_set(base.j,'{agendas}',coalesce((select jsonb_agg(
    agenda||jsonb_strip_nulls(jsonb_build_object('result',r.result,'discussion',r.discussion)) order by n)
    from jsonb_array_elements(base.j->'agendas') with ordinality a(agenda,n)
    left join results r on r.agenda_id=agenda->>'id'),'[]'))
  from base;
$fn$;

create function private.board_privacy_record_minute(p_minute public.minutes,p_package uuid)
returns void language sql set search_path='' as $fn$
  insert into private.board_privacy_minutes as r(minute_id,package_id,coop_id,member_basis)
    values (p_minute.id,p_package,p_minute.coop_id,
      case when p_minute.published_at is not null then coalesce(
        (select b.basis from private.board_notice_member_bases b join public.ref_approval a
          on a.id=b.approval_id and a.coop_id=b.coop_id and a.meeting_package_id=b.package_id
          where p_minute.doc_type='NOTICE' and b.package_id=p_package and b.coop_id=p_minute.coop_id and
            (a.doc_no=p_minute.doc_no or (nullif(btrim(a.doc_no),'') is null and exists(
              select 1 from public.coop_notices n where n.coop_id=a.coop_id and n.source_approval_id=a.id and n.doc_no=p_minute.doc_no)))
          order by a.id desc limit 1),
        private.board_member_minute_basis(p_package,p_minute.coop_id,p_minute.content)) end)
    on conflict(minute_id) do update set member_basis=excluded.member_basis
    where r.member_basis is null and excluded.member_basis is not null and r.coop_id=excluded.coop_id;
  insert into private.board_privacy_original_labels(minute_id,agenda_id,public_title,reason)
  select p_minute.id,a.id,a.public_title,case when a.confidential_reason_code='기타'
    then a.confidential_reason_detail else a.confidential_reason_code end
  from public.meeting_package_agendas a where a.package_id=p_package and a.coop_id=p_minute.coop_id and a.is_confidential
  on conflict(minute_id,agenda_id) do update set public_title=excluded.public_title,reason=excluded.reason;
  select private.board_privacy_mark_attachment_refs(p_minute.coop_id,p_minute.file_urls);
$fn$;

create function private.board_privacy_record_notice(p_notice public.coop_notices)
returns void language sql set search_path='' as $fn$
  insert into private.board_privacy_notices(notice_id,coop_id) values(p_notice.id,p_notice.coop_id)
    on conflict(notice_id) do nothing;
  select private.board_privacy_mark_attachment_refs(p_notice.coop_id,
    to_jsonb(array_append(coalesce(p_notice.file_urls,'{}'),p_notice.file_url))::text);
$fn$;

create function private.board_privacy_capture_package(p_package_id uuid,p_coop_id uuid)
returns void language plpgsql set search_path='' as $fn$
declare m public.minutes; n public.coop_notices;
begin
  if not exists(select 1 from private.board_privacy_packages p where p.package_id=p_package_id and p.coop_id=p_coop_id) then return; end if;
  for n in select n0.* from public.coop_notices n0 join public.ref_approval a
    on a.coop_id=n0.coop_id and a.id=n0.source_approval_id and a.doc_type='공문'
    where n0.coop_id=p_coop_id and a.meeting_package_id=p_package_id loop
    perform private.board_privacy_record_notice(n);
  end loop;
  for m in select m0.* from public.minutes m0 where m0.coop_id=p_coop_id and (
    (m0.doc_type='MINUTES' and m0.id=(select p.published_minute_id from public.meeting_packages p where p.id=p_package_id and p.coop_id=p_coop_id))
    or (m0.doc_type='NOTICE' and private.board_privacy_approval_match(p_coop_id,m0.doc_no)=p_package_id)) loop
    perform private.board_privacy_record_minute(m,p_package_id);
  end loop;
end;
$fn$;

create function private.normalize_board_agenda_privacy()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
  if new.is_confidential then
    if not exists(select 1 from public.meeting_packages p where p.id=new.package_id and p.coop_id=new.coop_id and p.meeting_type='BOARD') then
      raise exception 'BOARD_AGENDA_PRIVACY_ONLY' using errcode='22023';
    end if;
    new.public_title:=coalesce(nullif(regexp_replace(new.public_title,'^\s+|\s+$','','g'),''),'비공개 안건');
    new.confidential_reason_code:=nullif(btrim(new.confidential_reason_code),'');
    new.confidential_reason_detail:=case when new.confidential_reason_code='기타'
      then nullif(regexp_replace(new.confidential_reason_detail,'^\s+|\s+$','','g'),'') end;
  else
    new.public_title:=null; new.confidential_reason_code:=null; new.confidential_reason_detail:=null;
  end if;
  return new;
end;
$fn$;
create trigger zz_board_agenda_privacy_normalize before insert or update on public.meeting_package_agendas
for each row execute function private.normalize_board_agenda_privacy();

create function private.board_privacy_agenda_changed()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare p uuid; c uuid;
begin
  if tg_op='DELETE' then p:=old.package_id; c:=old.coop_id;
  else
    p:=new.package_id; c:=new.coop_id;
    if new.is_confidential then
      insert into private.board_privacy_packages(package_id,coop_id) values(p,c) on conflict(package_id) do nothing;
      perform private.board_privacy_capture_package(p,c);
    end if;
  end if;
  update private.board_member_material_copies set is_current=false where is_current and coop_id=c and package_id=p;
  return null;
end;
$fn$;
create trigger board_privacy_agenda_changed after insert or update or delete on public.meeting_package_agendas
for each row execute function private.board_privacy_agenda_changed();

create function private.board_privacy_original_changed()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare p uuid; candidate uuid;
begin
  if tg_table_name='minutes' then
    if new.doc_type='NOTICE' then
      candidate:=private.board_notice_package_match(new.coop_id,new.doc_no);
    end if;
  elsif tg_table_name='coop_notices' then
    candidate:=private.board_notice_package_match(new.coop_id,new.doc_no,new.source_approval_id);
  end if;
  if candidate is not null and not pg_try_advisory_xact_lock(hashtextextended(candidate::text,2701)) then
    -- Never race a classification save and never wait with a document row lock.
    raise exception 'BOARD_PUBLICATION_RETRY' using errcode='55P03';
  end if;
  if tg_table_name='minutes' then
    select package_id into p from private.board_privacy_minutes where minute_id=new.id and coop_id=new.coop_id;
    if p is null and new.doc_type='NOTICE' then
      p:=private.board_privacy_approval_match(new.coop_id,new.doc_no);
    end if;
    if p is not null then perform private.board_privacy_record_minute(new,p); end if;
    if new.doc_type='BOARD_MATERIAL' and new.published_at is null then
      update private.board_member_material_copies set is_current=false where minute_id=new.id and is_current;
    end if;
  elsif tg_table_name='coop_notices' then
    p:=private.board_privacy_approval_match(new.coop_id,new.doc_no,new.source_approval_id);
    if p is not null or exists(select 1 from private.board_privacy_notices where notice_id=new.id and coop_id=new.coop_id) then
      perform private.board_privacy_record_notice(new);
      if p is not null then perform private.board_privacy_capture_package(p,new.coop_id); end if;
    end if;
  else
    perform private.board_privacy_capture_package(new.id,new.coop_id);
    if (new.title,new.meeting_date,new.start_time,new.end_time,new.location,new.member_schedule_visible)
      is distinct from (old.title,old.meeting_date,old.start_time,old.end_time,old.location,old.member_schedule_visible) then
      update private.board_member_material_copies set is_current=false where package_id=new.id and is_current;
    end if;
  end if;
  return null;
end;
$fn$;
create trigger board_privacy_minute_changed after insert or update of file_urls,doc_no,doc_type,published_at on public.minutes
for each row execute function private.board_privacy_original_changed();
create trigger board_privacy_notice_changed after insert or update of source_approval_id,doc_no,file_urls,file_url on public.coop_notices
for each row execute function private.board_privacy_original_changed();
create trigger board_privacy_package_link_changed after update of published_minute_id,title,meeting_date,start_time,end_time,location,member_schedule_visible on public.meeting_packages
for each row when (new.meeting_type='BOARD') execute function private.board_privacy_original_changed();

create function private.prepare_board_original_attachment(p_document_id uuid,p_package boolean,p_object_name text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare c uuid:=public.get_my_coop_id(); protect boolean;
begin
  if p_document_id is null or c is null or not private.board_material_manager(c)
    or (p_package and public.get_request_erp_coop_id() is distinct from c) then raise insufficient_privilege; end if;
  if p_object_name is null or p_object_name !~ ('^minutes/'||c::text||'/[a-f0-9-]{36}[-_][0-9]+[.]pdf$') then
    raise exception 'BOARD_ORIGINAL_ATTACHMENT_PATH' using errcode='22023';
  end if;
  if p_package then
    perform 1 from public.meeting_packages p where p.coop_id=c and p.id=p_document_id and p.meeting_type='BOARD';
    if not found then raise insufficient_privilege; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_document_id::text,2701));
    select exists(select 1 from private.board_privacy_packages p where p.coop_id=c and p.package_id=p_document_id) into protect;
  else
    perform 1 from public.minutes m where m.coop_id=c and m.id=p_document_id;
    if not found then raise insufficient_privilege; end if;
    select private.board_privacy_is_registered(p_document_id,c) into protect;
  end if;
  if protect then
    if exists(select 1 from storage.objects o where o.bucket_id='attachments' and o.name=p_object_name)
      and not exists(select 1 from private.board_privacy_attachments r where r.object_name=p_object_name and r.coop_id=c) then
      raise exception 'BOARD_ORIGINAL_ATTACHMENT_ALREADY_PRESENT' using errcode='PT409';
    end if;
    insert into private.board_privacy_attachments(object_name,coop_id) values(p_object_name,c)
    on conflict(object_name) do nothing;
  end if;
  return protect;
end;
$fn$;
create function public.prepare_board_original_attachment(p_document_id uuid,p_package boolean,p_object_name text)
returns boolean language sql set search_path='' as $fn$
  select private.prepare_board_original_attachment(p_document_id,p_package,p_object_name);
$fn$;
revoke all on function public.prepare_board_original_attachment(uuid,boolean,text),
  private.prepare_board_original_attachment(uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.prepare_board_original_attachment(uuid,boolean,text),
  private.prepare_board_original_attachment(uuid,boolean,text) to authenticated;

-- Retain the existing write contract as well as protection on older clients.
CREATE OR REPLACE FUNCTION public.save_meeting_package_agendas(p_package_id uuid, p_rows jsonb)
 RETURNS SETOF meeting_package_agendas
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s jsonb; r public.meeting_package_agendas; item jsonb; ids uuid[]:='{}'; old_ids uuid[]; v_order integer; board boolean;
 existing_order uuid[]; new_order uuid[]; reorder_board boolean:=false;
 c uuid:=public.get_my_coop_id();
begin
 s:=public.get_meeting_agenda_state(p_package_id);
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'MEETING_AGENDA_ROWS_INVALID';end if;
 if jsonb_array_length(p_rows)>300 then raise exception 'MEETING_AGENDA_ROWS_INVALID';end if;
 board:=s ? 'board_plan_review' and exists(select 1 from public.meeting_packages p
  where p.id=p_package_id and p.coop_id=c
   and p.status not in ('FINAL','CANCELLED') and p.published_minute_id is null);
 if (s->>'locked')::boolean then
  select array_agg(a.id order by case when not board then a.sort_order end,a.id) into old_ids
  from public.meeting_package_agendas a where a.package_id=p_package_id and a.coop_id=c;
  if coalesce(old_ids,'{}') is distinct from coalesce((select array_agg((v->>'id')::uuid
    order by case when not board then n end, (v->>'id')::uuid) from jsonb_array_elements(p_rows) with ordinality x(v,n)),'{}')
  then raise exception 'MEETING_AGENDA_LOCKED' using errcode='42501';end if;
  if board then
   select array_agg(id order by sort_order,id) into existing_order from public.meeting_package_agendas
    where package_id=p_package_id and coop_id=c;
   select array_agg((v->>'id')::uuid order by n) into new_order from jsonb_array_elements(p_rows) with ordinality x(v,n);
   reorder_board:=existing_order is distinct from new_order;
  end if;
 end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  r:=jsonb_populate_record(null::public.meeting_package_agendas,item);
  if r.id is not null and not exists(select 1 from public.meeting_package_agendas where id=r.id and package_id=p_package_id and coop_id=c)
  then raise exception 'MEETING_AGENDA_TARGET_CHANGED' using errcode='PT409';end if;
  r.id:=coalesce(r.id,gen_random_uuid());
  if r.id=any(ids) or nullif(trim(r.title),'') is null then raise exception 'MEETING_AGENDA_ROWS_INVALID';end if;
  ids:=array_append(ids,r.id);
  if (s->>'locked')::boolean and not reorder_board then select sort_order into v_order from public.meeting_package_agendas where id=r.id;
  else v_order:=cardinality(ids)-1;end if;
  insert into public.meeting_package_agendas as a(id,package_id,coop_id,agenda_kind,title,summary,background,proposal_text,office_report,scenario_notes,
   decision_draft,decision_result,discussion_notes,document_notes,private_notes,requires_article_comparison,sort_order,is_confidential,public_title,confidential_reason_code,confidential_reason_detail)
  values(r.id,p_package_id,c,r.agenda_kind,r.title,r.summary,r.background,r.proposal_text,r.office_report,r.scenario_notes,
   r.decision_draft,r.decision_result,r.discussion_notes,r.document_notes,r.private_notes,coalesce(r.requires_article_comparison,false),v_order,coalesce(r.is_confidential,false),r.public_title,r.confidential_reason_code,r.confidential_reason_detail)
  on conflict(id) do update set agenda_kind=excluded.agenda_kind,title=excluded.title,summary=excluded.summary,background=excluded.background,
   proposal_text=excluded.proposal_text,office_report=excluded.office_report,scenario_notes=excluded.scenario_notes,decision_draft=excluded.decision_draft,
   decision_result=excluded.decision_result,discussion_notes=excluded.discussion_notes,document_notes=excluded.document_notes,private_notes=excluded.private_notes,
   requires_article_comparison=excluded.requires_article_comparison,sort_order=excluded.sort_order,
   is_confidential=case when item ? 'is_confidential' then excluded.is_confidential else a.is_confidential end,
   public_title=case when item ? 'is_confidential' then excluded.public_title else a.public_title end,
   confidential_reason_code=case when item ? 'is_confidential' then excluded.confidential_reason_code else a.confidential_reason_code end,
   confidential_reason_detail=case when item ? 'is_confidential' then excluded.confidential_reason_detail else a.confidential_reason_detail end;
 end loop;
 delete from public.meeting_package_agendas where package_id=p_package_id and coop_id=c and not(id=any(ids));
 return query select * from public.meeting_package_agendas where package_id=p_package_id and coop_id=c order by sort_order;
end;$function$;

-- Public text is always rebuilt from explicitly scoped fields, never redacted
-- out of the editable/signed HTML. Only the original readers receive that HTML.
create function private.board_public_text(value text)
returns text language sql immutable set search_path='' as $fn$
  select replace(replace(replace(replace(replace(coalesce(value,''),'&','&amp;'),'<','&lt;'),'>','&gt;'),'"','&quot;'),chr(39),'&#39;');
$fn$;

create function private.board_frozen_member_html(p_id uuid,p_basis jsonb,p_kind text)
returns text language sql stable set search_path='' as $fn$
  select '<article class="board-one-paper">'||
    case when p_kind='NOTICE' then '' else '<h1>'||private.board_public_text(p_basis->>'title')||'</h1>' end||
    concat_ws('',case when p_basis->>'day' is not null then '<p>일시: '||private.board_public_text(p_basis->>'day')||
      coalesce(' '||private.board_public_text(left(p_basis->>'at',5)),'')||'</p>' end,
      case when nullif(p_basis->>'place','') is not null then '<p>장소: '||private.board_public_text(p_basis->>'place')||'</p>' end)||
    coalesce(string_agg(content,'' order by rank),'')||'</article>'
  from (
    select k.rank,'<h2>'||k.title||'</h2>'||string_agg(
      '<div class="source-agenda-row"><strong>'||private.board_public_text(coalesce(t.public_title,x->>'public_title',x->>'title'))||'</strong>'||
      case when coalesce(t.reason,x->>'reason') is not null then '<p class="board-agenda-private-label">비공개 안건 (사유: '||
        private.board_public_text(coalesce(t.reason,x->>'reason'))||')</p>'
      when p_kind='NOTICE' then ''
      else concat_ws('',
        case when nullif(x->>'summary','') is not null then '<p>'||replace(private.board_public_text(x->>'summary'),chr(10),'<br>')||'</p>' end,
        case when nullif(x->>'proposal','') is not null then '<p>'||replace(private.board_public_text(x->>'proposal'),chr(10),'<br>')||'</p>' end,
        case when nullif(x->>'discussion','') is not null then '<p>'||replace(private.board_public_text(x->>'discussion'),chr(10),'<br>')||'</p>' end,
        case when nullif(x->>'result','') is not null then '<p>결과: '||replace(private.board_public_text(x->>'result'),chr(10),'<br>')||'</p>' end)
      end||'</div>','' order by n) as content
    from jsonb_array_elements(coalesce(p_basis->'agendas','[]')) with ordinality r(x,n)
    join (values (1,'REPORT','가. 보고 안건'),(2,'DECISION','나. 의결 안건'),
      (3,'DISCUSSION','다. 토의 안건'),(4,'OTHER','라. 기타 안건')) k(rank,kind,title) on k.kind=x->>'kind'
    left join private.board_privacy_original_labels t on t.minute_id=p_id and t.agenda_id=(x->>'id')::uuid
    group by k.rank,k.title
  ) body;
$fn$;

create function private.board_agenda_member_html(p public.meeting_packages,p_kind text,p_saved_material_html text)
returns text language sql stable set search_path='' as $fn$
  with saved_public_rows as (
    select hit[1] as agenda_id, min(private.board_material_title_token(substring(hit[2] from '<span[^>]*>(.*?)</span>'))) as title,
      min(nullif(private.board_material_title_token(substring(hit[2] from '<small[^>]*>(.*?)</small>')),'')) as note
    from regexp_matches(coalesce(p_saved_material_html,''),
      '<div class="source-agenda-row" data-board-source-agenda-id="([a-f0-9-]{36})">((?:(?!</div>).)*)</div>','g') hit
    group by hit[1] having count(*)=1
  )
  select '<article class="board-one-paper"><h1>'||private.board_public_text(p.title)||'</h1>'||
    concat_ws('',case when p.meeting_date is not null then '<p>일시: '||p.meeting_date||
      coalesce(' '||to_char(p.start_time,'HH24:MI'),'')||'</p>' end,
      case when nullif(p.location,'') is not null then '<p>장소: '||private.board_public_text(p.location)||'</p>' end)||
    coalesce(string_agg(content,'' order by rank),'')||'</article>'
  from (
    select k.rank, '<h2>'||k.title||'</h2>'||string_agg(
      '<div class="source-agenda-row"><strong>'||private.board_public_text(
        case when a.is_confidential then coalesce(a.public_title,'비공개 안건') else a.title end)||'</strong>'||
      case when a.is_confidential then '<p class="board-agenda-private-label">비공개 안건 (사유: '||
        private.board_public_text(case when a.confidential_reason_code='기타' then a.confidential_reason_detail else a.confidential_reason_code end)||')</p>'
      when p_kind='NOTICE' then ''
      else concat_ws('',
        case when nullif(coalesce(s.note,a.summary),'') is not null then '<p>'||replace(private.board_public_text(coalesce(s.note,a.summary)),chr(10),'<br>')||'</p>' end,
        case when nullif(a.proposal_text,'') is not null then '<p>'||replace(private.board_public_text(a.proposal_text),chr(10),'<br>')||'</p>' end,
        case when p_kind='MINUTES' and nullif(a.discussion_notes,'') is not null then '<p>'||
          replace(private.board_public_text(a.discussion_notes),chr(10),'<br>')||'</p>' end,
        case when p_kind='MINUTES' and nullif(a.decision_result,'') is not null then '<p>결과: '||
          replace(private.board_public_text(a.decision_result),chr(10),'<br>')||'</p>' end) end||'</div>',
        '' order by a.sort_order,a.id) as content
    from (values (1,'REPORT','가. 보고 안건'),(2,'DECISION','나. 의결 안건'),
      (3,'DISCUSSION','다. 토의 안건'),(4,'OTHER','라. 기타 안건')) k(rank,kind,title)
    join public.meeting_package_agendas a on a.package_id=p.id and a.coop_id=p.coop_id and a.agenda_kind=k.kind
    left join saved_public_rows s on s.agenda_id=a.id::text and s.title=private.board_material_title_token(private.board_public_text(a.title))
    group by k.rank,k.title
  ) body;
$fn$;

create function private.board_member_annex_entries(p public.meeting_packages,p_source jsonb)
returns table(entry_key text,scope text,title text,file jsonb,body text,rank bigint)
language sql stable set search_path='' as $fn$
  with blocks as (
    -- Markers are persisted at the time the saved document is edited. Their
    -- contents are never served as HTML. Unknown/ambiguous relationships are
    -- withheld, not treated as common annexes.
    select t[1] as header,t[2] as html,n
    from regexp_matches(coalesce(p_source->>'content',''),
      '<section\M([^>]*\mboard-(?:text|pdf)-annex\M[^>]*)>((?:(?!</?section[[:space:]>]).)*)</section[[:space:]]*>','gi')
      with ordinality m(t,n)
  ), tags as (
    select b.*,substring(header from 'data-board-pdf-id="([^"]*)"') as pdf_id,
      substring(header from 'data-board-agenda-id="([^"]*)"') as agenda,
      substring(header from 'data-board-annex-id="([^"]*)"') as annex_id
    from blocks b
  ), pdfs as (
    select 'pdf:'||(f->>'id') as entry_key,coalesce(f->>'title',f->>'original_filename','첨부 PDF') as title,
      f as file,null::text as body,coalesce(t.n,1000000+fpos) as rank,t.agenda,
      (select count(*) from tags x where x.pdf_id=f->>'id')>1
      or (
        -- If an ID appears in unrecognized raw markup, resolve no attachment.
        coalesce(t.pdf_id,'')='' and strpos(lower(p_source->>'content'),lower(f->>'id'))>0
      ) as ambiguous
    from jsonb_array_elements(p_source->'files') with ordinality q(f,fpos)
    left join lateral (select x.n,x.agenda,x.pdf_id from tags x where x.pdf_id=f->>'id' order by x.n limit 1) t on true
  ), text_annexes as (
    select 'text:'||coalesce(nullif(annex_id,''),n::text) as entry_key,
      nullif(private.board_material_title_token(substring(html from '<h1[^>]*>(.*?)</h1>')),'') as title,
      null::jsonb as file,
      private.board_material_title_token(substring(html from '<div[^>]*\mboard-annex-body\M[^>]*>(.*)</div>')) as body,
      n as rank,agenda,(select count(*) from tags x where x.annex_id=t.annex_id)>1 as ambiguous
    from tags t where t.pdf_id is null and t.header~'\mboard-text-annex\M'
  ), items as (select * from pdfs union all select * from text_annexes)
  select i.entry_key,case when i.ambiguous or (i.agenda is not null and i.agenda not in ('','common') and a.id is null) then 'UNKNOWN'
    when a.is_confidential then 'PRIVATE' when a.id is not null then 'PUBLIC' else 'COMMON' end,
    i.title,i.file,i.body,i.rank
  from items i left join public.meeting_package_agendas a on a.package_id=p.id and a.coop_id=p.coop_id and a.id::text=i.agenda
  where i.title is not null and (i.file is not null or nullif(i.body,'') is not null);
$fn$;

create function private.board_member_material_preview(p public.meeting_packages,p_source jsonb,p_common_public text[])
returns jsonb language sql stable set search_path='' as $fn$
  with entries as materialized (
    select a.*,a.scope='PUBLIC' or (a.scope='COMMON' and a.entry_key=any(coalesce(p_common_public,'{}'))) as included
    from private.board_member_annex_entries(p,p_source) a
  ), snapshot as (
    select private.board_agenda_member_html(p,'BOARD_MATERIAL',p_source->>'content')||
      coalesce(string_agg('<section class="board-text-annex"><header class="board-annex-heading"><h1>'||
        private.board_public_text(title)||'</h1></header><div class="board-annex-body"><p>'||
        private.board_public_text(body)||'</p></div></section>','' order by e.rank)
        filter(where included and body is not null),'') as content,
      coalesce(jsonb_agg(file order by e.rank) filter(where included and file is not null),'[]') as files,
      coalesce(jsonb_agg(jsonb_build_object('key',entry_key,'scope',scope,'title',title,'included',included)
        order by e.rank),'[]') as annexes,
      coalesce(array_agg(entry_key order by entry_key) filter(where scope='COMMON' and included),'{}') as common_public
    from entries e
  )
  select jsonb_build_object('title',p_source->>'title','content',content,'files',files,'annexes',annexes,
    'common_public',common_public,
    'original_revision',private.board_material_preview_revision(p_source),
    'revision',private.board_material_preview_revision(jsonb_build_object('source',p_source,
      'content',content,'files',files,'annexes',annexes,'common_public',common_public,
      'previous_copy',(select jsonb_build_array(x.minute_id,x.source_revision,x.is_current)
        from private.board_member_material_copies x where x.package_id=p.id and x.coop_id=p.coop_id),
      'original_published_at',(select m.published_at from public.minutes m
        where m.id=p.published_materials_minute_id and m.coop_id=p.coop_id))))
  from snapshot;
$fn$;

create function private.preview_board_meeting_member_materials(p_package_id uuid,p_common_public text[])
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare p public.meeting_packages; src jsonb; preview jsonb;
begin
  select * into p from public.meeting_packages x where x.id=p_package_id and x.meeting_type='BOARD'
    and x.status in ('DRAFT','READY') and private.board_material_manager(x.coop_id);
  if not found then raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501'; end if;
  src:=private.board_material_source(p.id);
  if src is null then raise exception 'BOARD_MATERIAL_MISSING' using errcode='22023'; end if;
  preview:=private.board_member_material_preview(p,src,p_common_public);
  return jsonb_set(preview,'{files}',private.board_material_public_file_list(preview->'files'));
end;
$fn$;

create function private.publish_board_meeting_member_materials(p_package_id uuid,p_preview_revision text,p_common_public text[])
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare p public.meeting_packages; src jsonb; preview jsonb; result jsonb;
begin
  p:=private.lock_board_material_publication(p_package_id);
  src:=private.board_material_source(p.id);
  if src is null then raise exception 'BOARD_MATERIAL_MISSING' using errcode='22023'; end if;
  preview:=private.board_member_material_preview(p,src,p_common_public);
  if p_preview_revision is null or preview->>'revision' is distinct from p_preview_revision then
    raise exception 'BOARD_MATERIAL_PREVIEW_CHANGED' using errcode='PT409';
  end if;
  result:=private.write_board_material_snapshot(p,src,true);
  insert into private.board_member_material_copies as m(minute_id,package_id,coop_id,content,files,common_public,source_revision,is_current)
    values ((result->>'minute_id')::uuid,p.id,p.coop_id,preview->>'content',preview->'files',
      array(select jsonb_array_elements_text(preview->'common_public')),p_preview_revision,true)
    on conflict(minute_id) do update set content=excluded.content,files=excluded.files,
      common_public=excluded.common_public,source_revision=excluded.source_revision,is_current=true;
  return result||jsonb_build_object('member_visible',true,'member_revision',p_preview_revision);
end;
$fn$;

-- Officers' existing saved-copy refresh remains unchanged. The member version
-- is withdrawn when its reviewed sources change; it needs a fresh preview.
create function private.board_member_material_changed()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare p uuid;
begin
  if tg_table_name='meeting_package_documents' then
    if tg_op='DELETE' then
      if old.document_type<>'MATERIALS' then return null; end if;
    elsif new.document_type<>'MATERIALS' then return null; end if;
  end if;
  if tg_op='DELETE' then p:=old.package_id; else p:=new.package_id; end if;
  update private.board_member_material_copies set is_current=false where package_id=p and is_current;
  return null;
end;
$fn$;
create trigger zz_board_member_material_document_changed after insert or update or delete on public.meeting_package_documents
for each row execute function private.board_member_material_changed();
create trigger zz_board_member_material_pdf_changed after insert or update or delete on public.meeting_package_pdf_attachments
for each row execute function private.board_member_material_changed();

create or replace function public.board_meeting_material_publication(p_package_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
  select jsonb_build_object('minute_id',m.id,'published_at',m.published_at,'title',m.title,'editable',p.status in ('DRAFT','READY'),
    'member_visible',coalesce(v.is_current and m.published_at<=now(),false),
    'member_revision',v.source_revision,'common_public',coalesce(v.common_public,'{}'))
  from public.meeting_packages p left join public.minutes m
    on m.id=p.published_materials_minute_id and m.coop_id=p.coop_id and m.doc_type='BOARD_MATERIAL'
  left join private.board_member_material_copies v on v.minute_id=m.id and v.coop_id=p.coop_id
  where p.id=p_package_id and p.meeting_type='BOARD' and private.board_material_manager(p.coop_id);
$fn$;

create function private.board_member_document_coop()
returns uuid language sql stable set search_path='' as $fn$
  with c as materialized (select private.member_portal_overview_coop() as id)
  select c.id from c
  where c.id is not null and not exists(select 1 from public.coop_modules m
    where m.coop_id=c.id and m.module_key='documents' and not m.is_enabled);
$fn$;
revoke all on function private.board_member_document_coop() from public,anon,authenticated,service_role;

create function private.list_member_board_document_copies(p_minute_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c uuid:=private.board_member_document_coop();
begin
  if c is null or private.board_privileged_reader(c) then return '[]'::jsonb; end if;
  return coalesce((
    with candidates as (
      select m.id,m.title,m.doc_type,m.status,m.doc_no,m.created_at,m.published_at,m.coop_id,
        case when p_minute_id is not null then private.board_frozen_member_html(m.id,x.member_basis,m.doc_type) end as content,
        '[]'::text as file_urls,m.meeting_outcome,m.receiver,m.via
      from private.board_privacy_minutes x join public.minutes m on m.id=x.minute_id and m.coop_id=x.coop_id
      join public.meeting_packages p on p.id=x.package_id and p.coop_id=x.coop_id and p.meeting_type='BOARD'
      where x.coop_id=c and x.member_basis is not null and m.doc_type in ('NOTICE','MINUTES') and m.published_at<=now()
        and m.visibility in ('PUBLIC','MEMBERS') and (p_minute_id is null or m.id=p_minute_id)
      union all
      select m.id,m.title,m.doc_type,m.status,m.doc_no,m.created_at,m.published_at,m.coop_id,
        case when p_minute_id is not null then v.content end,
        (select coalesce(jsonb_agg('board-pdf/'||(f->>'id')),'[]')::text from jsonb_array_elements(v.files) f),
        m.meeting_outcome,null::text,null::text
      from private.board_member_material_copies v join public.minutes m
        on m.id=v.minute_id and m.coop_id=v.coop_id and m.doc_type='BOARD_MATERIAL' and m.published_at<=now()
      where v.coop_id=c and v.is_current and (p_minute_id is null or m.id=p_minute_id)
    )
    select jsonb_agg(to_jsonb(d)||jsonb_build_object('visibility','MEMBERS','board_member_copy',true)
      order by d.created_at desc,d.id) from candidates d
  ),'[]'::jsonb);
end;
$fn$;

create function private.get_board_original_confidential_agendas(p_minute_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c uuid:=public.get_visible_coop_id(); p uuid;
begin
  if p_minute_id is null or not private.board_privileged_reader(c) then return '[]'::jsonb; end if;
  select x.package_id into p from private.board_privacy_minutes x where x.coop_id=c and x.minute_id=p_minute_id;
  if found then
    return coalesce((select jsonb_agg(jsonb_build_object('title',r.value->>'title',
      'reason',coalesce(t.reason,r.value->>'reason')) order by r.ordinality)
      from private.board_privacy_minutes x
      cross join lateral jsonb_array_elements(x.member_basis->'agendas') with ordinality r(value,ordinality)
      left join private.board_privacy_original_labels t on t.minute_id=x.minute_id and t.agenda_id=(r.value->>'id')::uuid
      where x.minute_id=p_minute_id and x.coop_id=c and coalesce(t.reason,r.value->>'reason') is not null),'[]');
  end if;
  select x.id into p from public.meeting_packages x where x.coop_id=c and x.published_materials_minute_id=p_minute_id;
  if p is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('title',a.title,'reason',
    case when a.confidential_reason_code='기타' then a.confidential_reason_detail else a.confidential_reason_code end)
    order by a.sort_order,a.id)
    from public.meeting_package_agendas a where a.package_id=p and a.coop_id=c and a.is_confidential),'[]');
end;
$fn$;

CREATE OR REPLACE FUNCTION public.get_board_meeting_material_files(p_minute_id uuid, p_attachment_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare files jsonb;
begin
  select f.files into files from public.minutes m
  join public.meeting_packages p on p.published_materials_minute_id=m.id and p.coop_id=m.coop_id
  join private.board_material_publication_files f on f.minute_id=m.id
  where m.id=p_minute_id and m.doc_type='BOARD_MATERIAL' and m.visibility='EXECUTIVES'
    -- The document-box PDF gateway does not serve withdrawn copies, even to managers.
    and m.published_at is not null and m.published_at<=now()
    and m.coop_id=coalesce(public.get_request_public_coop_id(),public.get_request_erp_coop_id())
    and private.board_privileged_reader(m.coop_id);
  if not found then
    select v.files into files from private.board_member_material_copies v join public.minutes m
      on m.id=v.minute_id and m.coop_id=v.coop_id and m.doc_type='BOARD_MATERIAL' and m.published_at<=now()
    where v.minute_id=p_minute_id and v.is_current and v.coop_id=private.board_member_document_coop()
      and v.coop_id=coalesce(public.get_request_public_coop_id(),public.get_request_erp_coop_id());
  end if;
  if not found then raise exception 'BOARD_MATERIAL_NOT_VISIBLE' using errcode='42501'; end if;
  if p_attachment_id is null then return private.board_material_public_file_list(files); end if;
  -- Metadata is not authorization to use Storage directly. Only a linked row can be resolved.
  return (select item - array['updated_at','rank'] from jsonb_array_elements(files) as f(item)
    where item->>'id'=p_attachment_id::text);
end;
$function$;

CREATE OR REPLACE FUNCTION public.participation_member_document_preview(p_member_uuid uuid, p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_member_uuid uuid;
  v_actor_profile_uuid uuid := public.get_my_member_profile_id();
  v_actor_is_admin boolean := false;
  v_actor_is_official boolean := false;
  v_event record;
  v_doc record;
  v_signature_signed_at timestamptz;
  v_can_view boolean := false;
  v_can_open_signature boolean := false;
begin
  if auth.uid() is null or v_coop_id is null then
    raise exception 'PARTICIPATION_AUTH_REQUIRED' using errcode = '42501';
  end if;

  v_member_uuid := public.dividend_resolve_visible_member_uuid(p_member_uuid, v_coop_id);
  if v_member_uuid is null then
    raise exception 'PARTICIPATION_PROFILE_NOT_VISIBLE' using errcode = '42501';
  end if;

  select
    e.source_minute_id,
    e.event_type,
    a.official_id_snapshot,
    a.signature_required_snapshot
    into v_event
    from public.coop_participation_attendees a
    join public.coop_participation_events e
      on e.coop_id = a.coop_id
     and e.id = a.event_id
   where a.coop_id = v_coop_id
     and a.member_id = v_member_uuid
     and e.id = p_event_id
     and e.event_type in ('BOARD', 'DELEGATE_ASSEMBLY')
   limit 1;

  if not found then
    raise exception 'PARTICIPATION_EVENT_NOT_VISIBLE' using errcode = '42501';
  end if;

  if v_event.source_minute_id is null then
    return jsonb_build_object('available', false);
  end if;

  select
    m.id,
    m.title,
    m.content,
    m.created_at,
    m.status,
    m.doc_type,
    m.visibility,
    m.requires_sign,
    m.published_at,
    m.signer_ids
    into v_doc
    from public.minutes m
   where m.coop_id = v_coop_id
     and m.id = v_event.source_minute_id
   limit 1;

  if not found or v_doc.doc_type = 'BOARD_MATERIAL' or v_doc.visibility = 'EXECUTIVES' then
    return jsonb_build_object('available', false);
  end if;

  if exists(select 1 from private.board_privacy_minutes x where x.minute_id=v_doc.id and x.coop_id=v_coop_id)
    and not private.board_privileged_reader(v_coop_id) then
    -- The document box has the scoped member copy; attendance must not return
    -- the original through its broader official/delegate predicate.
    return jsonb_build_object('available', false);
  end if;

  select exists (
    select 1
      from public.coop_admins ca
     where ca.coop_id = v_coop_id
       and ca.id = auth.uid()
  ) or exists (
    select 1
      from public.coop_members cm
     where cm.coop_id = v_coop_id
       and cm.id = v_actor_profile_uuid
       and cm.role = 'admin'
  )
    into v_actor_is_admin;

  select exists (
    select 1
      from public.coop_members cm
      join public.coop_officials co
        on co.coop_id = cm.coop_id
       and co.member_id = cm.member_id
       and co.status = 'active'
     where cm.coop_id = v_coop_id
       and cm.id = v_actor_profile_uuid
  )
    into v_actor_is_official;

  v_can_view := v_actor_is_admin
    or v_actor_is_official
    or (
      v_doc.published_at is not null
      and (
        v_doc.visibility = 'PUBLIC'
        or (v_doc.visibility = 'MEMBERS' and v_actor_profile_uuid is not null)
      )
    );

  if not v_can_view then
    return jsonb_build_object('available', false);
  end if;

  select min(ds.signed_at)
    into v_signature_signed_at
    from public.doc_signatures ds
   where ds.coop_id = v_coop_id
     and ds.minute_id = v_doc.id
     and (
       ds.official_id = v_event.official_id_snapshot
       or ds.member_uuid = v_member_uuid
     );

  if v_member_uuid = v_actor_profile_uuid
     and v_event.signature_required_snapshot
     and v_doc.requires_sign
     and v_doc.status = 'OPEN'
     and v_signature_signed_at is null then
    select exists (
      select 1
        from public.coop_members cm
        join public.coop_officials co
          on co.coop_id = cm.coop_id
         and co.member_id = cm.member_id
         and co.status = 'active'
       where cm.coop_id = v_coop_id
         and cm.id = v_actor_profile_uuid
         and (
           (coalesce(cardinality(v_doc.signer_ids), 0) > 0 and co.id = any(v_doc.signer_ids))
           or (
             coalesce(cardinality(v_doc.signer_ids), 0) = 0
             and (
               (v_doc.doc_type = 'MINUTES' and lower(co.category) = 'executive')
               or (v_doc.doc_type = 'GENERAL_ASSEMBLY' and lower(co.category) = 'delegate')
               or v_doc.doc_type not in ('MINUTES', 'GENERAL_ASSEMBLY')
             )
           )
         )
    ) into v_can_open_signature;
  end if;

  return jsonb_build_object(
    'available', true,
    'document_id', v_doc.id,
    'title', v_doc.title,
    'content', coalesce(v_doc.content, ''),
    'created_at', v_doc.created_at,
    'status', v_doc.status,
    'doc_type', v_doc.doc_type,
    'visibility', v_doc.visibility,
    'requires_sign', v_doc.requires_sign,
    'published_at', v_doc.published_at,
    'signature_signed_at', v_signature_signed_at,
    'can_open_signature', v_can_open_signature
  );
end;
$function$;

revoke all on function private.board_privacy_mark_attachment_refs(uuid,text),
  private.board_notice_package_match(uuid,text,bigint),private.board_privacy_approval_match(uuid,text,bigint),private.board_privacy_record_minute(public.minutes,uuid),
  private.board_member_document_basis(uuid,uuid),private.capture_board_member_notice_basis(),private.board_frozen_member_html(uuid,jsonb,text),
  private.board_member_minute_basis(uuid,uuid,text),
  private.board_privacy_record_notice(public.coop_notices),private.board_privacy_capture_package(uuid,uuid),
  private.normalize_board_agenda_privacy(),private.board_privacy_agenda_changed(),private.board_privacy_original_changed(),
  private.board_public_text(text),private.board_agenda_member_html(public.meeting_packages,text,text),
  private.board_member_annex_entries(public.meeting_packages,jsonb),
  private.board_member_material_preview(public.meeting_packages,jsonb,text[]),private.board_member_material_changed()
  from public,anon,authenticated,service_role;
create function public.preview_board_meeting_member_materials(p_package_id uuid,p_common_public text[] default '{}')
returns jsonb language sql stable set search_path='' as $fn$
  select private.preview_board_meeting_member_materials(p_package_id,p_common_public);
$fn$;
create function public.publish_board_meeting_member_materials(p_package_id uuid,p_preview_revision text,p_common_public text[])
returns jsonb language sql set search_path='' as $fn$
  select private.publish_board_meeting_member_materials(p_package_id,p_preview_revision,p_common_public);
$fn$;
create function public.list_member_board_document_copies(p_minute_id uuid default null)
returns jsonb language sql stable set search_path='' as $fn$
  select private.list_member_board_document_copies(p_minute_id);
$fn$;
create function public.get_board_original_confidential_agendas(p_minute_id uuid)
returns jsonb language sql stable set search_path='' as $fn$
  select private.get_board_original_confidential_agendas(p_minute_id);
$fn$;
revoke all on function public.preview_board_meeting_member_materials(uuid,text[]),
  public.publish_board_meeting_member_materials(uuid,text,text[]),
  public.list_member_board_document_copies(uuid),public.get_board_original_confidential_agendas(uuid),
  private.preview_board_meeting_member_materials(uuid,text[]),private.publish_board_meeting_member_materials(uuid,text,text[]),
  private.list_member_board_document_copies(uuid),private.get_board_original_confidential_agendas(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.preview_board_meeting_member_materials(uuid,text[]),
  public.publish_board_meeting_member_materials(uuid,text,text[]),
  public.list_member_board_document_copies(uuid),public.get_board_original_confidential_agendas(uuid),
  private.preview_board_meeting_member_materials(uuid,text[]),private.publish_board_meeting_member_materials(uuid,text,text[]),
  private.list_member_board_document_copies(uuid),private.get_board_original_confidential_agendas(uuid) to authenticated;

create or replace function private.member_portal_schedule(p_coop uuid)
returns jsonb language sql stable set search_path='' as $fn$
  with bounds as (select (now() at time zone 'Asia/Seoul')::date as d,not exists(
    select 1 from public.coop_modules cm where cm.coop_id=p_coop and cm.module_key='documents' and not cm.is_enabled) as documents),
  published as materialized (
    select m.id,m.title,m.doc_no,m.doc_type from public.minutes m
    where m.coop_id=p_coop and m.doc_type in ('NOTICE','ASSEMBLY_MATERIAL')
      and m.visibility in ('PUBLIC','MEMBERS') and m.published_at<=now()
  ), notices as (
    select distinct on (a.meeting_package_id) a.meeting_package_id,p.id
    from public.ref_approval a join published p on p.doc_no=a.doc_no and p.doc_type='NOTICE'
    where a.coop_id=p_coop and a.doc_type='공문' and a.status in ('완료','실물결재완료')
      and a.meeting_package_id is not null
    order by a.meeting_package_id,a.id desc
  ), meetings as (
    select p.id::text as id,case when p.meeting_type='BOARD' then '이사회'
      when p.meeting_type='DELEGATE_ASSEMBLY' then '대의원총회' else '총회' end as category,
      p.title,p.meeting_date as day,p.start_time as at,p.location,
      case when bounds.documents then n.id end as notice_id,
      case when bounds.documents then coalesce(member_material.minute_id,mat.id) end as material_id
    from public.meeting_packages p cross join bounds
    left join notices n on n.meeting_package_id=p.id
    left join published mat on mat.id=p.published_materials_minute_id and mat.doc_type='ASSEMBLY_MATERIAL'
    left join private.board_member_material_copies member_material on member_material.coop_id=p.coop_id
      and member_material.package_id=p.id and member_material.is_current
    where p.coop_id=p_coop and p.status not in ('DRAFT','CANCELLED') and p.member_schedule_visible
      and p.meeting_date>=bounds.d and p.meeting_type in ('BOARD','GENERAL_ASSEMBLY','DELEGATE_ASSEMBLY')
      and (p.meeting_type='BOARD' or n.id is not null)
      and not exists(select 1 from public.coop_modules m where m.coop_id=p_coop and m.module_key='minutes' and not m.is_enabled)
  ), education as (
    -- A scheduled admin-only event is not a publication. Require its actual
    -- published member/public source before exposing any metadata.
    select e.id::text,case when e.event_type='EDUCATION' then '교육' else '행사' end,n.title,
      (e.starts_at at time zone 'Asia/Seoul')::date,(e.starts_at at time zone 'Asia/Seoul')::time,
      null::text,n.id,null::uuid
    from public.coop_participation_events e join published n on n.id=e.source_minute_id and n.doc_type='NOTICE'
    cross join bounds
    where e.coop_id=p_coop and e.event_type in ('EDUCATION','EVENT')
      and (e.starts_at at time zone 'Asia/Seoul')::date>=bounds.d
      and not exists(select 1 from public.coop_modules m where m.coop_id=p_coop and m.module_key='education' and not m.is_enabled)
  ), vote_times as (
    select e.id,e.title,coalesce(e.vote_start_at,e.start_at) as starts_at,coalesce(e.vote_end_at,e.end_at) as ends_at
    from public.elections e
    where e.coop_id=p_coop and e.status in ('READY','OPEN')
      and not exists(select 1 from public.coop_modules m where m.coop_id=p_coop and m.module_key='vote' and not m.is_enabled)
  ), votes as (
    select v.id::text,'투표'::text,v.title,greatest(bounds.d,(v.starts_at at time zone 'Asia/Seoul')::date),
      (v.starts_at at time zone 'Asia/Seoul')::time,null::text,null::uuid,null::uuid
    from vote_times v cross join bounds
    where v.starts_at is not null and v.ends_at>now()
  )
  select coalesce(jsonb_agg(to_jsonb(l) order by l.day,l.at nulls last,l.id),'[]'::jsonb)
  from (select * from (select * from meetings union all select * from education union all select * from votes) x
    order by day,at nulls last,id limit 4) l;
$fn$;

-- Preserve the original signing source for eligible board and assembly signers.
CREATE OR REPLACE FUNCTION private.my_signature_context(p_minute_id uuid, p_official_id bigint, p_lock boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_uid uuid := auth.uid();
 v_coop uuid := coalesce(public.get_request_public_coop_id(),public.get_request_erp_coop_id());
 v_doc public.minutes%rowtype;
 v_seal text;
BEGIN
 IF v_uid IS NULL OR v_coop IS NULL OR private.erp_demo_is_actor()
    OR private.service_contract_closed(v_coop)
    OR NOT EXISTS(SELECT 1 FROM public.coops c WHERE c.id=v_coop AND coalesce(c.is_active,true)) THEN
  RAISE EXCEPTION 'SIGNATURE_ACCESS_DENIED' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.coop_officials o
  WHERE o.id=p_official_id AND o.coop_id=v_coop AND o.status='active'
   AND ((v_coop=public.get_my_coop_id() AND public.has_current_member_or_staff_access() AND EXISTS(
     SELECT 1 FROM public.coop_members m WHERE m.coop_id=o.coop_id AND m.member_id=o.member_id
      AND (m.auth_user_id=v_uid OR m.id=v_uid)))
    OR public.external_director_owns_official(o.id,v_coop))
 ) THEN RAISE EXCEPTION 'SIGNATURE_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 IF p_lock THEN
  SELECT * INTO v_doc FROM public.minutes m WHERE m.id=p_minute_id AND m.coop_id=v_coop FOR UPDATE;
 ELSE
  SELECT * INTO v_doc FROM public.minutes m WHERE m.id=p_minute_id AND m.coop_id=v_coop;
 END IF;
 IF v_doc.id IS NOT NULL AND v_doc.doc_type='MINUTES'
  AND private.board_privacy_is_registered(v_doc.id,v_coop) AND NOT private.board_privileged_reader(v_coop) THEN
  RAISE EXCEPTION 'SIGNATURE_ACCESS_DENIED' USING ERRCODE='42501';
 END IF;
 IF v_doc.id IS NULL OR NOT v_doc.requires_sign OR NOT (p_official_id=ANY(coalesce(v_doc.signer_ids,'{}'::bigint[]))) THEN
  RAISE EXCEPTION 'SIGNATURE_ACCESS_DENIED' USING ERRCODE='42501';
 END IF;
 SELECT o.seal_url INTO v_seal FROM public.coop_officials o WHERE o.id=p_official_id AND o.coop_id=v_coop;
 IF nullif(v_seal,'') IS NULL THEN
  SELECT o.seal_url INTO v_seal FROM public.coop_officials o WHERE o.coop_id=v_coop AND o.status='active'
   AND nullif(o.seal_url,'') IS NOT NULL AND (
    EXISTS(SELECT 1 FROM public.coop_members m WHERE m.coop_id=o.coop_id AND m.member_id=o.member_id
      AND (m.auth_user_id=v_uid OR m.id=v_uid)) OR public.external_director_owns_official(o.id,v_coop))
   ORDER BY o.id LIMIT 1;
 END IF;
 RETURN jsonb_build_object('coop_id',v_coop,'status',v_doc.status,'seal_url',nullif(v_seal,''),
  'snapshot',jsonb_build_object('id',v_doc.id,'title',v_doc.title,'content',v_doc.content,
   'status',v_doc.status,'doc_type',v_doc.doc_type,'requires_sign',v_doc.requires_sign,'signer_ids',v_doc.signer_ids));
END; $function$;

CREATE OR REPLACE FUNCTION public.get_member_audit_portal_records(p_coop_id uuid, p_section text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 5000);
  v_items jsonb := '[]'::jsonb;
begin
  if not public.can_view_member_audit_portal(p_coop_id) then
    raise exception 'AUDIT_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_section = 'ledger' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_items
      from (
        select j."Date" as entry_date, j."Trans_ID" as transaction_id,
               j."Account" as account, j."Description" as description,
               j."Debit" as debit, j."Credit" as credit,
               j."Project" as project, j."Evidence_Type" as evidence_type,
               j."Evidence" as evidence
          from public.ac_journal j
         where j.coop_id = p_coop_id
         order by j."Date" desc nulls last, j."Trans_ID" desc
         limit v_limit offset v_offset
      ) r;
  elsif p_section = 'closing' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_items
      from (
        select s.id, s.fiscal_year, s.period_start, s.period_end,
               s.generated_at, s.report_payload
          from public.accounting_closing_report_snapshots s
         where s.coop_id = p_coop_id
         order by s.fiscal_year desc, s.generated_at desc
         limit v_limit offset v_offset
      ) r;
  elsif p_section = 'approvals' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_items
      from (
        select a.id, a.created_at, a.processed_at, a.doc_type,
               a.title, a.amount, a.status, a.content,
               a.file_links, a.signed_doc_url
          from public.ref_approval a
         where a.coop_id = p_coop_id
           and a.status in ('완료', '실물결재완료')
           and (a.meeting_package_id is null or private.board_privileged_reader(p_coop_id)
             or not exists(select 1 from private.board_privacy_packages x where x.coop_id=p_coop_id and x.package_id=a.meeting_package_id))
         order by coalesce(a.processed_at, a.created_at) desc, a.id desc
         limit v_limit offset v_offset
      ) r;
  elsif p_section = 'minutes' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_items
      from (
        select m.id, m.title, m.doc_type, m.created_at, m.published_at,
               m.content, m.doc_no
          from public.minutes m
         where m.coop_id = p_coop_id
           and m.status = 'CLOSED'
           and (private.board_privileged_reader(p_coop_id) or (m.doc_type<>'BOARD_MATERIAL'
             and not private.board_privacy_is_registered(m.id,m.coop_id)))
         order by coalesce(m.published_at, m.created_at) desc, m.id desc
         limit v_limit offset v_offset
      ) r;
  elsif p_section = 'rules' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_items
      from (
        select d.id, d.title, d.version, d.event_date, d.updated_at,
               d.content, d.file_url, d.revision_summary
          from public.site_documents d
         where d.coop_id = p_coop_id
           and d.category = 'doc'
           and d.is_current is true
           and d.is_active is true
           and d.title ~ '(정관|규약|규정)'
         order by d.title, d.updated_at desc
         limit v_limit offset v_offset
      ) r;
  else
    raise exception 'AUDIT_SECTION_INVALID' using errcode = '22023';
  end if;

  return jsonb_build_object('items', v_items, 'limit', v_limit, 'offset', v_offset);
end;
$function$;

-- Even a promo administrator must not import a protected board original into a public channel.
CREATE OR REPLACE FUNCTION public.coopco_promo_admin_enqueue_from_notice(p_notice_id bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n public.coop_notices; v_post jsonb;
begin
  select * into n from public.coop_notices where id=p_notice_id;
  if not found or n.coop_id is distinct from public.get_request_erp_coop_id()
     or not private.coopco_promo_can_manage(n.coop_id) or n.is_members_only is distinct from false
     or exists(select 1 from private.board_privacy_notices z where z.notice_id=n.id and z.coop_id=n.coop_id)
     or n.status is distinct from 'published' then raise insufficient_privilege; end if;
  v_post:=public.coopco_promo_admin_save_post(jsonb_build_object('coop_id',n.coop_id,'category','기타',
    'title',coalesce(nullif(left(private.coopco_promo_plain(n.title),200),''),'공지'),
    'summary',coalesce(nullif(left(private.coopco_promo_plain(n.content),240),''),left(n.title,200)),
    'body_blocks',jsonb_build_array(jsonb_build_object('type','paragraph','text',left(private.coopco_promo_plain(n.content),6000))),
    'is_published',false,'source_kind','coop_notice','source_ref_id',n.id::text));
  return (v_post->>'id')::uuid;
end;
$function$;

notify pgrst,'reload schema';

commit;
