-- Keep the pre-existing public portal RPC shape compatible during rollout.
alter table public.coopco_promo_posts
  add column sub_tag text check (sub_tag is null or
    (category='조합원 소식' and sub_tag in ('인터뷰','가게·행사 홍보','경조사','나눔·소식'))),
  add column member_intro_label text check (length(member_intro_label)<=120),
  add column member_contact_note text check (length(member_contact_note)<=200),
  add column is_pinned boolean not null default false,
  add column cover_image_path text,
  add column body_blocks jsonb not null default '[]',
  add column cta_preset text not null default 'none' check (cta_preset in ('none','signup','extra_capital','event','external')),
  add column cta_label text check (length(cta_label)<=60),
  add column cta_event_id uuid references public.coop_participation_events(id) on delete set null,
  add column apply_enabled boolean not null default false,
  add column apply_has_fee boolean not null default false,
  add column apply_fee_amount integer check (apply_fee_amount>=0),
  add column apply_fee_guide text check (length(apply_fee_guide)<=300),
  add column apply_capacity integer check (apply_capacity>=0),
  add column apply_deadline date,
  add column apply_extra_question text check (length(apply_extra_question)<=160),
  add column source_kind text check (source_kind in ('coop_notice','coop_board','external_news')),
  add column source_ref_id text,
  add column view_count bigint not null default 0 check (view_count>=0),
  add column click_count bigint not null default 0 check (click_count>=0),
  add column updated_by uuid,
  add constraint coopco_promo_source_shape check ((source_kind is null and source_ref_id is null) or
    (source_kind is not null and length(source_ref_id) between 1 and 80));

update public.coopco_promo_posts
set category=case when coop_id is null then '공동 캠페인'
  when category in ('조합원 모집','추가출자 모집','교육·행사·견학','조합원 소식','공동 캠페인','홍보','기타') then category
  when category in ('출자 모집','추가출자') then '추가출자 모집'
  when category in ('교육','행사','견학') then '교육·행사·견학' else '홍보' end,
  cta_preset=case when target_url is null then 'none' else 'external' end;
alter table public.coopco_promo_posts add constraint coopco_promo_categories
  check (category in ('조합원 모집','추가출자 모집','교육·행사·견학','조합원 소식','공동 캠페인','홍보','기타'));
create unique index coopco_promo_import_once on public.coopco_promo_posts
  (coop_id,source_kind,source_ref_id) nulls not distinct where source_kind is not null;
revoke all on public.coopco_promo_posts from public,anon,authenticated,service_role;
revoke insert (coop_id,category,title,summary,target_url,starts_at,ends_at,is_published),
  update (category,title,summary,target_url,starts_at,ends_at,is_published)
  on public.coopco_promo_posts from authenticated;
drop policy coopco_promo_posts_manage on public.coopco_promo_posts;

create table public.coopco_promo_applications (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.coopco_promo_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  applicant_name text not null,
  applicant_coop_name text not null,
  applicant_phone text,
  extra_answer text check (length(extra_answer)<=300),
  info_consent_at timestamptz not null,
  status text not null default 'applied' check (status in ('applied','cancelled')),
  fee_paid boolean,
  fee_paid_at timestamptz,
  fee_paid_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(post_id,user_id)
);
alter table public.coopco_promo_applications enable row level security;
revoke all on public.coopco_promo_applications from public,anon,authenticated,service_role;
create index coopco_promo_application_active_idx on public.coopco_promo_applications(post_id, created_at)
  where status='applied';
create index coopco_promo_application_user_idx on public.coopco_promo_applications(user_id);
alter table public.coop_boards add column promo_share_consent boolean not null default false;

create function private.coopco_promo_has_actor() returns boolean
  language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and not coalesce((auth.jwt()->>'is_anonymous')='true',false)
    and not private.erp_demo_is_actor()
$$;
create function private.coopco_promo_partner(p_coop uuid) returns boolean
  language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.coopco_partner_coops p join public.coops c on c.id=p.coop_id
    where p.coop_id=p_coop and p.is_enabled and c.is_active
      and c.runtime_profile not in ('site_member','workforce_lite'))
$$;
create function private.coopco_promo_can_manage(p_coop uuid) returns boolean
  language sql stable security definer set search_path='' as $$
  select private.coopco_promo_has_actor() and
    case when coalesce(public.is_platform_admin(),false)
      then p_coop is null or private.coopco_promo_partner(p_coop)
      else p_coop is not null and private.coopco_promo_partner(p_coop)
        and coalesce(p_coop=public.get_my_coop_id() and p_coop=public.get_request_erp_coop_id(),false)
        and coalesce(public.erp_can_access('site.admin') or public.erp_can_access('member.admin'),false) end
$$;
create function private.coopco_promo_opted_in() returns boolean
  language sql stable security definer set search_path='' as $$
  select private.coopco_promo_has_actor() and exists(select 1 from public.coopco_user_preferences
    where user_id=auth.uid() and promo_opt_in)
$$;
create function private.coopco_promo_day() returns date
  language sql stable set search_path='' as $$select (statement_timestamp() at time zone 'Asia/Seoul')::date$$;
create function private.coopco_promo_is_live(p public.coopco_promo_posts) returns boolean
  language sql stable security definer set search_path='' as $$
  select p.is_published and (p.coop_id is null or private.coopco_promo_partner(p.coop_id))
   and (p.starts_at is null or p.starts_at<=private.coopco_promo_day())
   and (p.ends_at is null or p.ends_at>=private.coopco_promo_day())
   and (p.source_kind is distinct from 'coop_board' or exists(
     select 1 from public.coop_boards b join public.coop_members m on m.coop_id=b.coop_id and m.auth_user_id=b.author_id
     where b.id::text=p.source_ref_id and b.coop_id=p.coop_id and b.category='free' and b.promo_share_consent
       and m.status in ('정상','active')))
$$;
create function private.coopco_promo_lock(p_id uuid) returns void
  language sql volatile set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended('coopco-promo-apply:'||p_id::text,0))
$$;

-- Consent is a per-post opt-in from the author, never a backfill by staff.
create function private.coopco_promo_guard_board_consent() returns trigger
  language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if not (old.promo_share_consent or new.promo_share_consent) then return new; end if;
    if new.title is distinct from old.title or new.content is distinct from old.content then
      new.promo_share_consent:=false;
      return new;
    end if;
    if new.promo_share_consent is not distinct from old.promo_share_consent
       and new.author_id is not distinct from old.author_id
       and new.coop_id is not distinct from old.coop_id
       and new.category is not distinct from old.category then return new; end if;
    if old.author_id is distinct from auth.uid() then raise insufficient_privilege; end if;
  end if;
  if new.promo_share_consent and (
     not private.coopco_promo_has_actor() or new.author_id is distinct from auth.uid()
     or new.category is distinct from 'free' or not private.coopco_promo_partner(new.coop_id)
     or not exists(select 1 from public.coop_members m where m.coop_id=new.coop_id
       and m.auth_user_id=auth.uid() and m.status in ('정상','active'))) then
    raise insufficient_privilege;
  end if;
  return new;
end;
$$;
create trigger zz_coopco_promo_board_consent before insert or update on public.coop_boards
  for each row execute function private.coopco_promo_guard_board_consent();

create function public.coopco_promo_board_consent_available(p_coop uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.coopco_promo_has_actor() and private.coopco_promo_partner(p_coop)
    and p_coop=public.get_my_coop_id() and exists(select 1 from public.coop_members
      where coop_id=p_coop and auth_user_id=auth.uid() and status in ('정상','active'))
$$;
create function public.coopco_promo_board_set_consent(p_post_id bigint,p_allow boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_allow is null or not public.coopco_promo_board_consent_available(public.get_my_coop_id()) then raise insufficient_privilege; end if;
  update public.coop_boards set promo_share_consent=p_allow
    where id=p_post_id and coop_id=public.get_my_coop_id() and author_id=auth.uid() and category='free';
  if not found then raise insufficient_privilege; end if;
  return p_allow;
end;
$$;
revoke all on function public.coopco_promo_board_consent_available(uuid),public.coopco_promo_board_set_consent(bigint,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.coopco_promo_board_consent_available(uuid),public.coopco_promo_board_set_consent(bigint,boolean)
 to authenticated;

-- These uploads are kept in the pre-existing private, checked-upload protected bucket.
create function private.coopco_promo_image_path(p_path text,p_scope text) returns boolean
  language sql immutable set search_path='' as $$
  select p_path ~ ('^coopco-promo/'||p_scope||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
$$;
create function private.coopco_promo_images_manage(p_path text,p_meta jsonb default null) returns boolean
  language plpgsql stable security definer set search_path='' as $$
declare v_scope text:=split_part(p_path,'/',2);
begin
  if v_scope !~ '^(shared|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
     or not private.coopco_promo_image_path(p_path,v_scope)
     or not private.coopco_promo_can_manage(nullif(v_scope,'shared')::uuid) then return false; end if;
  if p_meta is null then return true; end if;
  return coalesce((case when p_meta->>'size' ~ '^[0-9]{1,8}$' then (p_meta->>'size')::integer end)
    between 1 and 5*1024*1024 and
    p_meta->>'mimetype'=case split_part(p_path,'.',2)
      when 'jpg' then 'image/jpeg' when 'png' then 'image/png' when 'webp' then 'image/webp' end,false);
end;
$$;
create function private.coopco_promo_images_read(p_path text) returns boolean
  language sql stable security definer set search_path='' as $$
  select private.coopco_promo_images_manage(p_path) or
    (private.coopco_promo_opted_in() and exists(
      select 1 from public.coopco_promo_posts p where private.coopco_promo_is_live(p)
       and (p.cover_image_path=p_path or p.body_blocks @> jsonb_build_array(jsonb_build_object('type','image','path',p_path)))))
$$;
create index coopco_promo_cover_idx on public.coopco_promo_posts(cover_image_path) where cover_image_path is not null;
create index coopco_promo_block_images_idx on public.coopco_promo_posts using gin(body_blocks jsonb_path_ops);
create table private.coopco_promo_retired_images (path text primary key,retired_at timestamptz not null default now());
alter table private.coopco_promo_retired_images enable row level security;
revoke all on private.coopco_promo_retired_images from public,anon,authenticated,service_role;
-- Restrictive policies intersect every broad legacy attachments policy.
create policy coopco_promo_attachments_read_guard on storage.objects as restrictive for select
  using (bucket_id<>'attachments' or split_part(name,'/',1)<>'coopco-promo');
create policy coopco_promo_attachments_insert_guard on storage.objects as restrictive for insert
  with check (bucket_id<>'attachments' or split_part(name,'/',1)<>'coopco-promo'
    or private.coopco_promo_images_manage(name,metadata));
create policy coopco_promo_attachments_insert on storage.objects for insert to authenticated
  with check (bucket_id='attachments' and split_part(name,'/',1)='coopco-promo'
    and private.coopco_promo_images_manage(name,metadata));
create policy coopco_promo_attachments_update_guard on storage.objects as restrictive for update
  using (bucket_id<>'attachments' or split_part(name,'/',1)<>'coopco-promo')
  with check (bucket_id<>'attachments' or split_part(name,'/',1)<>'coopco-promo');
create policy coopco_promo_attachments_delete_guard on storage.objects as restrictive for delete
  using (bucket_id<>'attachments' or split_part(name,'/',1)<>'coopco-promo');
-- Storage SELECT would also authorize minting signed URLs. Read by the Edge gate instead.
create function public.coopco_promo_image_access(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.coopco_promo_has_actor() and private.coopco_promo_images_read(p_path)
$$;
revoke all on function public.coopco_promo_image_access(text) from public,anon,authenticated,service_role;
grant execute on function public.coopco_promo_image_access(text) to authenticated;
create function public.coopco_promo_retire_image(p_path text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not private.coopco_promo_images_manage(p_path) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('coopco-promo-image:'||p_path,0));
  if exists(select 1 from public.coopco_promo_posts p where p.cover_image_path=p_path
    or p.body_blocks @> jsonb_build_array(jsonb_build_object('type','image','path',p_path))) then return false; end if;
  insert into private.coopco_promo_retired_images(path) values(p_path) on conflict do nothing;
  return true;
end;
$$;
revoke all on function public.coopco_promo_retire_image(text) from public,anon,authenticated,service_role;
grant execute on function public.coopco_promo_retire_image(text) to authenticated;

create function private.coopco_promo_validate_blocks(p_blocks jsonb,p_scope text) returns void
  language plpgsql stable security definer set search_path='' as $$
declare b jsonb; k text; v text; a text[]; images integer:=0;
begin
  if jsonb_typeof(p_blocks) is distinct from 'array' then raise exception 'COOPCO_INVALID_BLOCKS' using errcode='22023'; end if;
  if jsonb_array_length(p_blocks)>30 then raise exception 'COOPCO_INVALID_BLOCKS' using errcode='22023'; end if;
  for b in select value from jsonb_array_elements(p_blocks) loop
    if jsonb_typeof(b) is distinct from 'object' then raise exception 'COOPCO_INVALID_BLOCKS' using errcode='22023'; end if;
    v:=b->>'type';
    a:=case when v='qa' then array['type','q','a'] when v='image' then array['type','path','caption']
            when v='divider' then array['type'] when v in ('heading','paragraph','callout','list') then array['type','text'] end;
    if a is null then raise exception 'COOPCO_INVALID_BLOCKS' using errcode='22023'; end if;
    for k in select jsonb_object_keys(b) loop
      if not (k=any(a)) or jsonb_typeof(b->k) is distinct from 'string'
          or length(b->>k)>6000 or (b->>k) ~ '<[[:space:]]*[/!?]?[a-zA-Z]' then
        raise exception 'COOPCO_INVALID_BLOCKS' using errcode='22023';
      end if;
    end loop;
    if v='image' then
      images:=images+1;
      if images>5 or not coalesce(private.coopco_promo_image_path(b->>'path',p_scope),false)
          or not exists(select 1 from storage.objects where bucket_id='attachments' and name=b->>'path') then
        raise exception 'COOPCO_INVALID_IMAGE' using errcode='22023';
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function private.coopco_promo_has_actor(),private.coopco_promo_partner(uuid),
  private.coopco_promo_can_manage(uuid),private.coopco_promo_opted_in(),private.coopco_promo_day(),
  private.coopco_promo_is_live(public.coopco_promo_posts),private.coopco_promo_lock(uuid),
  private.coopco_promo_guard_board_consent(),private.coopco_promo_image_path(text,text),
  private.coopco_promo_images_manage(text,jsonb),private.coopco_promo_images_read(text),
  private.coopco_promo_validate_blocks(jsonb,text) from public,anon,authenticated,service_role;
grant execute on function private.coopco_promo_images_manage(text,jsonb),private.coopco_promo_images_read(text)
  to anon,authenticated;

create function private.coopco_promo_event(p_coop uuid,p_event uuid default null)
returns table(id uuid,title text, starts_at timestamptz,url text)
language sql stable security definer set search_path='' as $$
  select e.id,e.title,e.starts_at,p.portal_origin||'/education_response_v1.html?purpose=application&qr='||q.token::text
  from public.coop_participation_events e
  join private.education_flow_codes q on q.event_id=e.id and q.purpose='application'
  join public.coopco_partner_coops p on p.coop_id=e.coop_id
  where e.coop_id=p_coop and (p_event is null or e.id=p_event)
    and e.event_type='EDUCATION' and e.education_guest_registration and e.starts_at>statement_timestamp()
    and private.coopco_promo_partner(e.coop_id) and p.portal_origin ~ '^https://[a-z0-9.-]+$'
    and not exists(select 1 from public.coop_modules m where m.coop_id=e.coop_id and m.module_key='education' and not m.is_enabled)
  order by e.starts_at,e.id limit 60
$$;

create function public.coopco_promo_admin_context(p_include_events boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('allowed',a.allowed,'platform',a.platform,'current_coop',a.coop,
   'can_enqueue', a.coop is not null and private.coopco_promo_partner(a.coop)
      and a.coop=public.get_request_erp_coop_id() and private.coopco_promo_can_manage(a.coop),
   'coops',case when not a.allowed then '[]'::jsonb else coalesce((
     select jsonb_agg(jsonb_build_object('id',p.coop_id,'name',p.display_name,'portal_origin',p.portal_origin,
      'events',case when p_include_events then (select coalesce(jsonb_agg(e),'[]') from private.coopco_promo_event(p.coop_id) e) else '[]' end)
        order by p.display_order,p.coop_id)
     from public.coopco_partner_coops p where private.coopco_promo_can_manage(p.coop_id)
   ),'[]') end)
  from (select public.get_request_erp_coop_id() coop,private.coopco_promo_can_manage(null) platform,
    private.coopco_promo_can_manage(null) or private.coopco_promo_can_manage(public.get_request_erp_coop_id()) allowed) a
$$;

create function private.coopco_promo_audit(p_post public.coopco_promo_posts,p_action text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.coopco_promo_can_manage(null) or
     (p_post.coop_id is not null and p_post.coop_id=public.get_my_coop_id()) then return; end if;
  if p_post.coop_id is null then
    insert into public.erp_audit_logs(coop_id,action,entity_type,entity_id,summary,detail)
    values(null,p_action,'coopco_promo_posts',p_post.id::text,'공동 캠페인 변경',
      jsonb_build_object('actor_user_id',auth.uid()));
  else
    perform public.platform_write_audit_log(p_post.coop_id,p_action,'coopco_promo_posts',p_post.id::text,
      '통합 소식·모집 관리',jsonb_build_object('actor_user_id',auth.uid()));
  end if;
end;
$$;

create function private.coopco_promo_board_shareable(p_coop uuid,p_ref text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.coop_boards b
    where b.id::text=p_ref and b.coop_id=p_coop and b.category='free' and b.promo_share_consent
    and exists(select 1 from public.coop_members m where m.coop_id=b.coop_id
      and m.auth_user_id=b.author_id and m.status in ('정상','active')))
$$;

create function private.coopco_promo_guard_post() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_platform boolean:=private.coopco_promo_can_manage(null);
begin
  if tg_op='DELETE' then
    if not private.coopco_promo_can_manage(old.coop_id) then raise insufficient_privilege; end if;
    perform private.coopco_promo_audit(old,'DELETE');
    return old;
  end if;
  -- The counter RPC alone writes counters; it cannot change other fields.
  if tg_op='UPDATE' then
    -- RI cleanup must not block the existing education event deletion workflow.
    if pg_trigger_depth()>1 and old.cta_event_id is not null and new.cta_event_id is null
       and (to_jsonb(old)-'cta_event_id')=(to_jsonb(new)-'cta_event_id')
       and not exists(select 1 from public.coop_participation_events e where e.id=old.cta_event_id) then
      return new;
    end if;
    if old.view_count is distinct from new.view_count or old.click_count is distinct from new.click_count then
      if (to_jsonb(old)-array['view_count','click_count']) is not distinct from
         (to_jsonb(new)-array['view_count','click_count']) and private.coopco_promo_opted_in()
         and private.coopco_promo_is_live(old)
         and ((new.view_count=old.view_count+1 and new.click_count=old.click_count)
           or (new.click_count=old.click_count+1 and new.view_count=old.view_count)) then return new; end if;
      raise insufficient_privilege;
    end if;
    if not private.coopco_promo_can_manage(old.coop_id) or new.coop_id is distinct from old.coop_id
       or new.id<>old.id or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at
       or new.source_kind is distinct from old.source_kind or new.source_ref_id is distinct from old.source_ref_id
       or (not v_platform and new.is_pinned is distinct from old.is_pinned)
    then raise insufficient_privilege; end if;
  elsif new.view_count<>0 or new.click_count<>0 or (not v_platform and new.is_pinned)
  then raise insufficient_privilege; end if;
  if not private.coopco_promo_can_manage(new.coop_id) then raise insufficient_privilege; end if;
  if new.source_kind='coop_board' and new.is_published
     and not private.coopco_promo_board_shareable(new.coop_id,new.source_ref_id) then raise insufficient_privilege; end if;
  new.updated_at=clock_timestamp();
  new.updated_by=auth.uid();
  if tg_op='UPDATE' then
    perform private.coopco_promo_audit(old,case when old.is_published and not new.is_published then 'UNPUBLISH' else 'UPDATE' end);
  end if;
  return new;
end;
$$;
create trigger zz_coopco_promo_post_guard before insert or update or delete on public.coopco_promo_posts
for each row execute function private.coopco_promo_guard_post();

create function public.coopco_promo_admin_save_post(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_id uuid:=(p_payload->>'id')::uuid;
  v_prior public.coopco_promo_posts;
  v_post public.coopco_promo_posts;
  v_scope text;
  v_saved public.coopco_promo_posts;
  v_data jsonb;
  v_image text;
begin
  if not private.coopco_promo_has_actor() then raise insufficient_privilege; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>210000 then
    raise exception 'COOPCO_INVALID_POST' using errcode='22023'; end if;
  if v_id is not null then
    perform private.coopco_promo_lock(v_id);
    select * into v_prior from public.coopco_promo_posts where id=v_id for update;
    if not found or not private.coopco_promo_can_manage(v_prior.coop_id) then raise insufficient_privilege; end if;
    if (p_payload->>'expected_updated_at')::timestamptz is distinct from v_prior.updated_at then
      raise exception 'COOPCO_POST_CHANGED' using errcode='40001'; end if;
  end if;
  if exists(select 1 from jsonb_object_keys(p_payload) k where k not in
    ('id','expected_updated_at','coop_id','category','sub_tag','member_intro_label','member_contact_note','is_pinned',
     'cover_image_path','body_blocks','cta_preset','cta_label','cta_event_id','target_url','apply_enabled','apply_has_fee',
     'apply_fee_amount','apply_fee_guide','apply_capacity','apply_deadline','apply_extra_question','title','summary','starts_at',
     'ends_at','is_published','source_kind','source_ref_id')) then
    raise exception 'COOPCO_INVALID_POST' using errcode='22023';
  end if;
  v_data:=coalesce(to_jsonb(v_prior),'{}')||p_payload;
  select * into v_post from jsonb_populate_record(null::public.coopco_promo_posts,v_data);
  if not private.coopco_promo_can_manage(v_post.coop_id) then raise insufficient_privilege; end if;
  if v_id is null and v_post.source_kind is not null then
    if v_post.source_kind='coop_board' then
      if not private.coopco_promo_board_shareable(v_post.coop_id,v_post.source_ref_id) then raise insufficient_privilege; end if;
    elsif v_post.source_kind='coop_notice' then
      if not exists(select 1 from public.coop_notices n where n.id::text=v_post.source_ref_id and n.coop_id=v_post.coop_id
            and n.is_members_only is false and n.status='published') then raise insufficient_privilege; end if;
    elsif v_post.source_kind='external_news' then
      if v_post.coop_id is not null or not private.coopco_promo_can_manage(null)
         or not exists(select 1 from public.site_external_news n where n.id::text=v_post.source_ref_id
           and n.is_visible and n.removed_at is null) then raise insufficient_privilege; end if;
    end if;
  end if;
  v_scope:=coalesce(v_post.coop_id::text,'shared');
  v_post.category:=case when v_post.coop_id is null then '공동 캠페인' else v_post.category end;
  if v_post.category is distinct from '조합원 소식' then
    v_post.sub_tag:=null;v_post.member_intro_label:=null;v_post.member_contact_note:=null;
  end if;
  v_post.body_blocks:=coalesce(v_post.body_blocks,'[]');
  perform private.coopco_promo_validate_blocks(v_post.body_blocks,v_scope);
  for v_image in
    select distinct path from (
      select v_post.cover_image_path path union all
      select b->>'path' from jsonb_array_elements(v_post.body_blocks) b where b->>'type'='image'
    ) s where path is not null order by path
  loop
    perform pg_advisory_xact_lock(hashtextextended('coopco-promo-image:'||v_image,0));
    if exists(select 1 from private.coopco_promo_retired_images where path=v_image)
      then raise exception 'COOPCO_INVALID_IMAGE' using errcode='22023'; end if;
  end loop;
  if v_post.cover_image_path is not null and (not private.coopco_promo_image_path(v_post.cover_image_path,v_scope)
    or not exists(select 1 from storage.objects where bucket_id='attachments' and name=v_post.cover_image_path)) then
      raise exception 'COOPCO_INVALID_IMAGE' using errcode='22023'; end if;
  v_post.cta_preset:=coalesce(v_post.cta_preset,'none');
  if v_post.cta_preset<>'external' then v_post.target_url:=null;
  elsif v_post.target_url is null or v_post.target_url !~ '^https://([a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]]*)?$'
     or strpos(v_post.target_url,chr(92))>0 then raise exception 'COOPCO_INVALID_URL' using errcode='22023'; end if;
  if v_post.cta_preset<>'event' then v_post.cta_event_id:=null;
  elsif (v_id is null or v_post.cta_event_id is distinct from v_prior.cta_event_id or v_prior.cta_preset<>'event')
    and (v_post.cta_event_id is null or not exists(select 1 from private.coopco_promo_event(v_post.coop_id,v_post.cta_event_id))) then
    raise exception 'COOPCO_EVENT_NOT_AVAILABLE' using errcode='22023'; end if;
  if v_post.coop_id is null and v_post.cta_preset in ('signup','extra_capital','event') then
    raise exception 'COOPCO_INVALID_URL' using errcode='22023'; end if;
  v_post.apply_enabled:=coalesce(v_post.apply_enabled,false);
  v_post.apply_has_fee:=v_post.apply_enabled and coalesce(v_post.apply_has_fee,false);
  if v_post.apply_has_fee and coalesce(v_post.apply_fee_amount,0)<=0 then
    raise exception 'COOPCO_INVALID_FEE' using errcode='22023'; end if;
  if not v_post.apply_has_fee then v_post.apply_fee_amount:=null; v_post.apply_fee_guide:=null; end if;
  if v_id is not null and (v_post.apply_has_fee is distinct from v_prior.apply_has_fee
       or v_post.apply_fee_amount is distinct from v_prior.apply_fee_amount
       or (v_post.apply_capacity>0 and v_post.apply_capacity<
         (select count(*) from public.coopco_promo_applications x where x.post_id=v_id and x.status='applied')))
     and exists(select 1 from public.coopco_promo_applications x where x.post_id=v_id and x.status='applied') then
    raise exception 'COOPCO_APPLICATIONS_EXIST' using errcode='22023'; end if;
  v_post.title:=btrim(v_post.title);
  v_post.summary:=btrim(v_post.summary);
  if v_id is null then
    insert into public.coopco_promo_posts(coop_id,category,title,summary,starts_at,ends_at,is_published,sub_tag,
       member_intro_label,member_contact_note,is_pinned,cover_image_path,body_blocks,cta_preset,cta_label,cta_event_id,
       target_url,apply_enabled,apply_has_fee,apply_fee_amount,apply_fee_guide,apply_capacity,apply_deadline,apply_extra_question,
       source_kind,source_ref_id)
    values(v_post.coop_id,v_post.category,v_post.title,v_post.summary,v_post.starts_at,v_post.ends_at,coalesce(v_post.is_published,false),
       v_post.sub_tag,v_post.member_intro_label,v_post.member_contact_note,coalesce(v_post.is_pinned,false),v_post.cover_image_path,
       v_post.body_blocks,v_post.cta_preset,v_post.cta_label,v_post.cta_event_id,v_post.target_url,v_post.apply_enabled,v_post.apply_has_fee,
       v_post.apply_fee_amount,v_post.apply_fee_guide,v_post.apply_capacity,v_post.apply_deadline,v_post.apply_extra_question,
       v_post.source_kind,v_post.source_ref_id)
    on conflict (coop_id,source_kind,source_ref_id) where source_kind is not null do nothing
    returning * into v_saved;
    if not found then
      select * into v_saved from public.coopco_promo_posts
      where coop_id is not distinct from v_post.coop_id and source_kind=v_post.source_kind and source_ref_id=v_post.source_ref_id;
    end if;
  else
    update public.coopco_promo_posts set category=v_post.category,title=v_post.title,summary=v_post.summary,starts_at=v_post.starts_at,
      ends_at=v_post.ends_at,is_published=v_post.is_published,sub_tag=v_post.sub_tag,member_intro_label=v_post.member_intro_label,
      member_contact_note=v_post.member_contact_note,is_pinned=v_post.is_pinned,cover_image_path=v_post.cover_image_path,
      body_blocks=v_post.body_blocks,cta_preset=v_post.cta_preset,cta_label=v_post.cta_label,cta_event_id=v_post.cta_event_id,
      target_url=v_post.target_url,apply_enabled=v_post.apply_enabled,apply_has_fee=v_post.apply_has_fee,apply_fee_amount=v_post.apply_fee_amount,
      apply_fee_guide=v_post.apply_fee_guide,apply_capacity=v_post.apply_capacity,apply_deadline=v_post.apply_deadline,
      apply_extra_question=v_post.apply_extra_question where id=v_id returning * into v_saved;
  end if;
  return to_jsonb(v_saved);
end;
$$;

create function public.coopco_promo_admin_delete_post(p_post_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.coopco_promo_lock(p_post_id);
  delete from public.coopco_promo_posts p where p.id=p_post_id and private.coopco_promo_can_manage(p.coop_id);
  if not found then raise insufficient_privilege; end if;
  return true;
end;
$$;

create function public.coopco_promo_admin_list_posts() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.is_pinned desc,x.updated_at desc,x.id),'[]') from (
    select p.*,c.display_name,(select count(*) from public.coopco_promo_applications a where a.post_id=p.id
      and a.status='applied') applied_count,
      case when private.coopco_promo_is_live(p) then '게시 중' when not p.is_published then '임시저장'
        when p.starts_at>private.coopco_promo_day() then '게시 예정' else '게시 종료' end status_label
    from public.coopco_promo_posts p left join public.coopco_partner_coops c on c.coop_id=p.coop_id
    where private.coopco_promo_can_manage(p.coop_id)
    order by p.is_pinned desc,p.updated_at desc,p.id
  ) x
$$;

create function private.coopco_promo_plain(t text) returns text
language sql immutable set search_path='' as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(t,''),'<(script|style)([^>]*)>.*?</\1[[:space:]]*>','','gis'),
    '</(p|li|h[1-6])\s*>|<br\s*/?\s*>',chr(10),'gi'),'<[^>]*>','','g'))
$$;

create function public.coopco_promo_admin_list_import_sources(p_kind text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
  if not (private.coopco_promo_can_manage(null) or private.coopco_promo_can_manage(public.get_request_erp_coop_id()))
     or (p_kind='external_news' and not private.coopco_promo_can_manage(null)) then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.date desc nulls last,q.source_ref_id),'[]') into v_result from (
    select s.source_kind,s.source_ref_id,s.coop_id,left(private.coopco_promo_plain(s.title),200) title,
      left(private.coopco_promo_plain(s.content),240) summary,left(private.coopco_promo_plain(s.content),6000) body,s.date,s.target_url
    from (
      select 'coop_notice' source_kind,n.id::text source_ref_id,n.coop_id,n.title,n.content,n.created_at date,null::text target_url
      from public.coop_notices n where p_kind='coop_notice' and n.is_members_only is false
        and n.status='published' and private.coopco_promo_can_manage(n.coop_id)
      union all
      select 'coop_board',b.id::text,b.coop_id,b.title,b.content,b.created_at,null::text
      from public.coop_boards b where p_kind='coop_board' and b.category='free' and b.promo_share_consent
        and private.coopco_promo_can_manage(b.coop_id) and private.coopco_promo_board_shareable(b.coop_id,b.id::text)
      union all
      select 'external_news',s.id::text,null::uuid,s.title,s.summary,s.published_at,s.external_link
      from public.site_external_news s where p_kind='external_news' and private.coopco_promo_can_manage(null)
        and s.is_visible and s.removed_at is null
    ) s order by s.date desc nulls last,s.source_ref_id limit 30
  ) q;
  return v_result;
end;
$$;

create function public.coopco_promo_admin_enqueue_from_notice(p_notice_id bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare n public.coop_notices; v_post jsonb;
begin
  select * into n from public.coop_notices where id=p_notice_id;
  if not found or n.coop_id is distinct from public.get_request_erp_coop_id()
     or not private.coopco_promo_can_manage(n.coop_id) or n.is_members_only is distinct from false
     or n.status is distinct from 'published' then raise insufficient_privilege; end if;
  v_post:=public.coopco_promo_admin_save_post(jsonb_build_object('coop_id',n.coop_id,'category','기타',
    'title',coalesce(nullif(left(private.coopco_promo_plain(n.title),200),''),'공지'),
    'summary',coalesce(nullif(left(private.coopco_promo_plain(n.content),240),''),left(n.title,200)),
    'body_blocks',jsonb_build_array(jsonb_build_object('type','paragraph','text',left(private.coopco_promo_plain(n.content),6000))),
    'is_published',false,'source_kind','coop_notice','source_ref_id',n.id::text));
  return (v_post->>'id')::uuid;
end;
$$;

create function private.coopco_promo_member(p_coop uuid default null)
returns table(name text,coop_name text,phone text)
language sql stable security definer set search_path='' as $$
  select m.name,p.display_name,m.phone from public.coop_members m
  join public.coopco_partner_coops p on p.coop_id=m.coop_id
  where private.coopco_promo_has_actor() and m.auth_user_id=auth.uid() and m.status in ('정상','active')
    and private.coopco_promo_partner(m.coop_id) and nullif(btrim(m.name),'') is not null
  order by (m.coop_id=p_coop) desc nulls last,p.display_order,m.coop_id,m.id limit 1
$$;

create or replace function public.coopco_list_promo_posts()
returns jsonb language sql stable security definer set search_path='' as $$
  with pref as materialized (
    select private.coopco_promo_opted_in() enabled,public.coopco_get_promo_preference()->'consented_at' consented_at
  )
  select jsonb_build_object('opt_in',f.enabled,'consented_at',case when f.enabled then f.consented_at end,
    'items',coalesce((
      select jsonb_agg(to_jsonb(x) order by x.is_pinned desc,x.starts_at desc nulls last,x.created_at desc,x.id) from (
        select n.id,n.coop_id,n.category,n.title,n.summary,n.starts_at,n.ends_at,n.created_at,p.display_name,
          n.sub_tag,n.member_intro_label,n.member_contact_note,n.is_pinned,n.cover_image_path,n.body_blocks,n.cta_preset,
          n.cta_label,case n.cta_preset when 'external' then n.target_url when 'event'
             then (select e.url from private.coopco_promo_event(n.coop_id,n.cta_event_id) e limit 1) end as target_url,
          p.portal_origin post_coop_portal_origin,
          exists(select 1 from public.coop_members m where m.coop_id=n.coop_id and m.auth_user_id=auth.uid()
            and m.status in ('정상','active')) is_member_of_post_coop,
          n.apply_enabled,n.apply_has_fee,n.apply_fee_amount,n.apply_fee_guide,n.apply_capacity,n.apply_deadline,n.apply_extra_question,
          n.apply_enabled and (n.apply_deadline is null or n.apply_deadline>=private.coopco_promo_day()) application_open,
          (select count(*) from public.coopco_promo_applications a where a.post_id=n.id and a.status='applied') applied_count,
          (select jsonb_build_object('applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at) from public.coopco_promo_applications a
            where a.post_id=n.id and a.user_id=auth.uid() and a.status='applied') my_application,
          (select jsonb_build_object('name',m.name,'coop_name',m.coop_name,'phone_masked',
            case when length(regexp_replace(coalesce(m.phone,''),'[^0-9]','','g'))>=7
             then '***-****-'||right(regexp_replace(m.phone,'[^0-9]','','g'),4) end)
            from private.coopco_promo_member(n.coop_id) m where n.apply_enabled) my_applicant_preview
        from public.coopco_promo_posts n left join public.coopco_partner_coops p on p.coop_id=n.coop_id
        where f.enabled and private.coopco_promo_is_live(n)
        order by n.is_pinned desc,n.starts_at desc nulls last,n.created_at desc,n.id limit 50
      ) x
    ),'[]')) from pref f
$$;

create function public.coopco_submit_promo_application(p_post_id uuid,p_info_consent boolean,p_extra_answer text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.coopco_promo_posts; m record; a public.coopco_promo_applications;
begin
  if not private.coopco_promo_opted_in() or p_info_consent is distinct from true then raise insufficient_privilege; end if;
  perform private.coopco_promo_lock(p_post_id);
  select * into p from public.coopco_promo_posts where id=p_post_id for update;
  if not found or not private.coopco_promo_is_live(p) or not p.apply_enabled
    or (p.apply_deadline is not null and p.apply_deadline<(clock_timestamp() at time zone 'Asia/Seoul')::date)
    or (p.ends_at is not null and p.ends_at<(clock_timestamp() at time zone 'Asia/Seoul')::date)
    or not private.coopco_promo_opted_in() then raise insufficient_privilege; end if;
  select * into m from private.coopco_promo_member(p.coop_id);
  if not found then raise insufficient_privilege; end if;
  select * into a from public.coopco_promo_applications where post_id=p_post_id and user_id=auth.uid();
  if a.status='applied' then
    return jsonb_build_object('applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at);
  end if;
  if coalesce(p.apply_capacity,0)>0 and p.apply_capacity <= (select count(*) from public.coopco_promo_applications
       where post_id=p_post_id and status='applied') then raise exception 'COOPCO_PROMO_FULL' using errcode='22023'; end if;
  insert into public.coopco_promo_applications(post_id,user_id,applicant_name,applicant_coop_name,applicant_phone,
    extra_answer,info_consent_at,fee_paid)
  values(p_post_id,auth.uid(),m.name,m.coop_name,m.phone,
    case when p.apply_extra_question is not null then nullif(btrim(p_extra_answer),'') end,
    clock_timestamp(),case when p.apply_has_fee then false end)
  on conflict (post_id,user_id) do update set applicant_name=excluded.applicant_name,
    applicant_coop_name=excluded.applicant_coop_name,applicant_phone=excluded.applicant_phone,
    extra_answer=excluded.extra_answer,info_consent_at=excluded.info_consent_at,status='applied',
    fee_paid=excluded.fee_paid,fee_paid_at=null,fee_paid_by=null,created_at=clock_timestamp(),updated_at=clock_timestamp()
  returning * into a;
  return jsonb_build_object('applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at);
end;
$$;

create function public.coopco_cancel_promo_application(p_post_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not private.coopco_promo_has_actor() then raise insufficient_privilege; end if;
  perform private.coopco_promo_lock(p_post_id);
  update public.coopco_promo_applications set status='cancelled',applicant_phone=null,updated_at=clock_timestamp()
    where post_id=p_post_id and user_id=auth.uid() and status='applied';
  return true;
end;
$$;

create function public.coopco_promo_admin_list_applications(p_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.coopco_promo_posts where id=p_post_id and private.coopco_promo_can_manage(coop_id))
    then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(to_jsonb(a)-array['user_id','fee_paid_by'] order by a.status,a.created_at,a.id),'[]')
    into result from public.coopco_promo_applications a where a.post_id=p_post_id;
  return result;
end;
$$;
create function public.coopco_promo_admin_set_fee_paid(p_application_id uuid,p_paid boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_post uuid;
begin
  if p_paid is null then raise exception 'COOPCO_INVALID_FEE' using errcode='22023'; end if;
  select post_id into v_post from public.coopco_promo_applications where id=p_application_id;
  perform private.coopco_promo_lock(v_post);
  update public.coopco_promo_applications a set fee_paid=p_paid,fee_paid_at=case when p_paid then clock_timestamp() end,
    fee_paid_by=case when p_paid then auth.uid() end,updated_at=clock_timestamp()
    from public.coopco_promo_posts p where a.id=p_application_id and a.post_id=p.id and a.status='applied'
      and p.apply_has_fee and private.coopco_promo_can_manage(p.coop_id);
  if not found then raise insufficient_privilege; end if;
  return true;
end;
$$;

create function public.coopco_record_promo_metric(p_post_id uuid,p_metric text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not private.coopco_promo_opted_in() or not coalesce(p_metric in ('view','click'),false)
     then raise insufficient_privilege; end if;
  update public.coopco_promo_posts p set view_count=view_count+case when p_metric='view' then 1 else 0 end,
    click_count=click_count+case when p_metric='click' then 1 else 0 end
  where p.id=p_post_id and private.coopco_promo_is_live(p);
  return found;
end;
$$;
revoke all on function private.coopco_promo_event(uuid,uuid),private.coopco_promo_audit(public.coopco_promo_posts,text),
 private.coopco_promo_board_shareable(uuid,text),private.coopco_promo_guard_post(),private.coopco_promo_plain(text),
 private.coopco_promo_member(uuid) from public,anon,authenticated,service_role;
revoke all on function public.coopco_promo_admin_context(boolean),public.coopco_promo_admin_list_posts(),
 public.coopco_promo_admin_save_post(jsonb),public.coopco_promo_admin_delete_post(uuid),public.coopco_promo_admin_list_import_sources(text),
 public.coopco_promo_admin_enqueue_from_notice(bigint),public.coopco_submit_promo_application(uuid,boolean,text),
 public.coopco_cancel_promo_application(uuid),public.coopco_promo_admin_list_applications(uuid),
 public.coopco_promo_admin_set_fee_paid(uuid,boolean),public.coopco_record_promo_metric(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.coopco_promo_admin_context(boolean),public.coopco_promo_admin_list_posts(),
 public.coopco_promo_admin_save_post(jsonb),public.coopco_promo_admin_delete_post(uuid),public.coopco_promo_admin_list_import_sources(text),
 public.coopco_promo_admin_enqueue_from_notice(bigint),public.coopco_submit_promo_application(uuid,boolean,text),
 public.coopco_cancel_promo_application(uuid),public.coopco_promo_admin_list_applications(uuid),
 public.coopco_promo_admin_set_fee_paid(uuid,boolean),public.coopco_record_promo_metric(uuid,text) to authenticated;
notify pgrst,'reload schema';
