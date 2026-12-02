set local lock_timeout = '5s';

-- Use the current approved document's published_at without mutating the locked meeting draft.

CREATE OR REPLACE FUNCTION private.guard_official_notice_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare source public.ref_approval; published boolean; meeting_day date; notice_at timestamptz;
begin
  if tg_table_name = 'coop_notices' then
    if tg_op = 'UPDATE' and old.source_approval_id is not null
      and new.source_approval_id is distinct from old.source_approval_id then
      raise exception 'NOTICE_SOURCE_IMMUTABLE' using errcode='42501';
    end if;
    if new.source_approval_id is null then return new; end if;
    select * into source from public.ref_approval where id=new.source_approval_id;
    if source.id is null or source.coop_id is distinct from new.coop_id or source.doc_type is distinct from '공문' then
      raise exception 'NOTICE_SOURCE_ACCESS_DENIED' using errcode='42501';
    end if;
    published := new.status = 'published';
  else
    if new.doc_type is distinct from 'NOTICE' or new.doc_no is null then return new; end if;
    select * into source from public.ref_approval
      where coop_id=new.coop_id and doc_type='공문' and doc_no=new.doc_no;
    if source.id is null then
      -- Some older approved notices get their document number from the linked portal notice.
      select a.* into source from public.ref_approval a join public.coop_notices n
        on n.coop_id=a.coop_id and n.source_approval_id=a.id
      where a.coop_id=new.coop_id and a.doc_type='공문' and a.meeting_package_id is not null
        and nullif(btrim(a.doc_no),'') is null and n.doc_no=new.doc_no;
    end if;
    if source.id is null then return new; end if; -- Preserve independent legacy NOTICE records.
    published := new.published_at is not null;
  end if;
  if published and source.notice_usage = 'EXTERNAL' then
    raise exception 'EXTERNAL_NOTICE_NOT_PUBLISHABLE' using errcode='42501';
  end if;
  if published and source.notice_usage is not null and (source.status is null or source.status not in ('완료','실물결재완료')) then
    raise exception 'NOTICE_APPROVAL_NOT_COMPLETED' using errcode='42501';
  end if;
  if published and source.meeting_package_id is not null then
    if source.status is null or source.status not in ('완료','실물결재완료') then
      raise exception 'NOTICE_APPROVAL_NOT_COMPLETED' using errcode='42501';
    end if;
    if tg_table_name='minutes' then
      if tg_op='UPDATE' then
        if old.coop_id=new.coop_id and old.doc_type=new.doc_type and old.doc_no=new.doc_no and old.published_at is not null then
          new.published_at:=old.published_at;
          return new;
        end if;
      end if;
    else
      if tg_op='UPDATE' then
        if old.status='published' and old.source_approval_id=new.source_approval_id then return new; end if;
      end if;
      -- A secondary portal channel can be enabled after a valid document-box publication.
      if exists(select 1 from public.minutes m where m.coop_id=new.coop_id and m.doc_type='NOTICE'
        and m.doc_no=coalesce(nullif(btrim(source.doc_no),''),new.doc_no) and m.published_at is not null) then
        return new;
      end if;
    end if;
    select p.meeting_date into meeting_day from public.meeting_packages p
      where p.id=source.meeting_package_id and p.coop_id=new.coop_id and p.meeting_type in ('BOARD','GENERAL_ASSEMBLY');
    notice_at:=clock_timestamp();
    if meeting_day is null or meeting_day < (notice_at at time zone 'Asia/Seoul')::date + 7 then
      raise exception 'MEETING_NOTICE_TOO_LATE' using errcode='22023';
    end if;
    if tg_table_name='minutes' then new.published_at:=notice_at; end if;
  end if;
  return new;
end; $function$;


CREATE OR REPLACE FUNCTION public.meeting_guided_state(p_package_id uuid, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 row_state jsonb; c uuid; doc text; doc_posted boolean:=false; has_materials boolean; past_day boolean;
 notice_at timestamptz; assembly_html text; has_assembly_plan boolean:=true; legacy_default_agenda boolean:=false;
begin
 if p_kind='BOARD' then row_state:=public.board_meeting_flow_state(p_package_id);
 elsif p_kind='GENERAL_ASSEMBLY' then row_state:=public.assembly_meeting_flow_state(p_package_id);
 else raise exception 'MEETING_FLOW_TYPE_INVALID' using errcode='22023'; end if;
 c:=(row_state->>'coopId')::uuid;
 past_day:=coalesce((row_state->>'date')::date<(statement_timestamp() at time zone 'Asia/Seoul')::date,false);
 if p_kind='BOARD' then
  select exists(select from public.meeting_package_documents d
    where d.coop_id=c and d.package_id=p_package_id and d.document_type='MATERIALS' and nullif(btrim(d.content_html),'') is not null) into has_materials;
 else
  select d.content_html into assembly_html from public.meeting_package_documents d
   where d.coop_id=c and d.package_id=p_package_id and d.document_type='MATERIALS';
  has_materials:=nullif(btrim(assembly_html),'') is not null;
  has_assembly_plan:=coalesce(assembly_html ~ 'data-assembly-plan="[0-9a-f]+"',false);
  legacy_default_agenda:=coalesce((row_state->>'regular')::boolean and assembly_html ~ '<(article|section)[^>]+chapter-bill',false);
 end if;
 if row_state->>'approvalStatus' in ('완료','실물결재완료') then
  select coalesce(nullif(btrim(a.doc_no),''),(
    select nullif(btrim(n.doc_no),'') from public.coop_notices n where n.coop_id=c and n.source_approval_id=a.id limit 1
  )) into doc from public.ref_approval a
   where a.id=(row_state->>'approvalId')::bigint and a.coop_id=c and a.meeting_package_id=p_package_id
     and a.doc_type='공문' and a.status in ('완료','실물결재완료');
  select min(m.published_at) into notice_at from public.minutes m
   where m.coop_id=c and m.doc_type='NOTICE' and m.doc_no=doc and m.published_at is not null;
  doc_posted:=notice_at is not null;
 end if;
 row_state:=row_state || jsonb_build_object('materialsSaved',has_materials,
  'agendaReady',coalesce((row_state->>'agendaReady')::boolean,false) or legacy_default_agenda,
  'materialsReady',has_materials and has_assembly_plan and row_state->>'status' in ('READY','FINAL'),'documentPublished',doc_posted,'noticeDate',(notice_at at time zone 'Asia/Seoul')::date,'meetingDatePassed',past_day,
  'canRecordOutcome',coalesce(row_state->>'status'='READY' and has_materials and has_assembly_plan and nullif(row_state->>'minuteId','') is null and doc_posted and past_day,false));
 return row_state||meeting_participation_v1.guided_addon(p_package_id,p_kind,row_state);
end;$function$;


CREATE OR REPLACE FUNCTION private.assembly_packet(p_id uuid, p_coop uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare p public.meeting_packages%rowtype; a jsonb; marker text; stamp timestamptz; notice_day date;
begin
 select * into p from public.meeting_packages where id=p_id and coop_id=p_coop and meeting_type='GENERAL_ASSEMBLY'
  and status='READY' and published_minute_id is null;
 if not found or p.meeting_date is null or p.start_time is null or nullif(btrim(p.location),'') is null
  then return null;end if;
 -- Use the active approval and publication in this same cooperative. Old, manually
 -- registered assemblies may still have only a separately recorded notice date.
 select (min(m.published_at) at time zone 'Asia/Seoul')::date into notice_day
 from (
   select r.id,r.status,r.doc_no from public.ref_approval r
   where r.coop_id=p.coop_id and r.meeting_package_id=p.id and r.doc_type='공문'
   order by (r.id=(select l.approval_id from private.meeting_agenda_locks l where l.package_id=p.id)) desc nulls last,r.id desc
   limit 1
 ) r join public.minutes m on m.coop_id=p.coop_id and m.doc_type='NOTICE'
   and m.doc_no=coalesce(nullif(btrim(r.doc_no),''),(select nullif(btrim(n.doc_no),'')
     from public.coop_notices n where n.coop_id=p.coop_id and n.source_approval_id=r.id limit 1))
 where r.status in ('완료','실물결재완료') and m.published_at is not null;
 notice_day:=coalesce(notice_day,p.notice_date);
 if notice_day is null then return null;end if;
 select private.assembly_plan_marker(d.content_html),d.updated_at into marker,stamp
 from public.meeting_package_documents d where d.package_id=p.id and d.coop_id=p.coop_id and d.document_type='MATERIALS';
 if marker is null or length(marker)>120000 or length(marker)%2<>0 then return null;end if;
 begin a:=convert_from(decode(marker,'hex'),'UTF8')::jsonb;
 exception when data_exception then return null;end;
 if jsonb_typeof(a) is distinct from 'array' then return null;end if;
 if jsonb_array_length(a) not between 1 and 100 then return null;end if;
 if exists(select from jsonb_array_elements(a) j where coalesce(j->>'id','') !~ '^[a-z0-9-]{1,70}$'
   or nullif(btrim(j->>'title'),'') is null or length(j->>'title')>300
   or coalesce(j->>'kind','') not in('DECISION','REPORT','DISCUSSION','OTHER')
   or (j->>'kind'='DECISION' and coalesce(j->>'type','') not in('ordinary','charter','charter_registry','charter_name','charter_purpose','office','officer','chair','expulsion','refund','merger','dissolve','suspend','priority')))
   or (select count(distinct j->>'id') from jsonb_array_elements(a) j)<>jsonb_array_length(a) then return null;end if;
 -- Document list/order came from the existing renderer. Do not offer obsolete manual agenda rows or categories.
 if exists(select 1 from public.meeting_package_agendas s where s.coop_id=p.coop_id and s.package_id=p.id
   and not exists(select 1 from jsonb_array_elements(a) j where j->>'id'=s.id::text and j->>'title'=btrim(s.title)
       and j->>'kind'=s.agenda_kind and (s.agenda_kind<>'DECISION' or j->>'type'=coalesce(p.assembly_booklet_data->'assembly_agenda_types'->>s.id::text,'ordinary'))))
   or exists(select 1 from jsonb_array_elements(a) j where j->>'id'~'^[0-9a-f-]{36}$'
      and not exists(select 1 from public.meeting_package_agendas s where s.coop_id=p.coop_id and s.package_id=p.id and s.id::text=j->>'id'))
   then return null;end if;
 if exists (
    select 1 from jsonb_array_elements(a) with ordinality x(j,n)
    join jsonb_array_elements(a) with ordinality y(k,m) on x.n<y.m
    join public.meeting_package_agendas s on s.id::text=x.j->>'id' and s.package_id=p.id and s.coop_id=p_coop
    join public.meeting_package_agendas t on t.id::text=y.k->>'id' and t.package_id=p.id and t.coop_id=p_coop
    where s.sort_order>t.sort_order
 ) then return null;end if;
 if jsonb_typeof(p.assembly_booklet_data->'assembly_agenda_order')='array'
    and exists (
      with configured as (
        select v,n from jsonb_array_elements_text(p.assembly_booklet_data->'assembly_agenda_order') with ordinality x(v,n)
      ), printed as (
        select case when j->>'id'~'^[0-9a-f-]{36}$' then 'additional' else j->>'id' end v,n
        from jsonb_array_elements(a) with ordinality x(j,n)
      )
      select 1 from printed x left join configured c on c.v=x.v
      where (c.n is null and x.v<>'additional')
         or exists(select from printed y join configured d on d.v=y.v where y.n>x.n and d.n<c.n)
    ) then return null;end if;
 return jsonb_build_object('id',p.id,'title',p.title,'meeting_date',p.meeting_date,'notice_date',notice_day,
  'location',btrim(p.location),'start_time',p.start_time,'end_time',p.end_time,'agendas',a,
  'revision',md5((case when notice_day is not distinct from p.notice_date then jsonb_build_array(p.updated_at,stamp,a)
                    else jsonb_build_array(p.updated_at,stamp,a,notice_day) end)::text));
end;$function$;
