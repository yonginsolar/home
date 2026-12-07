begin;
set local lock_timeout='3s';
do $$
begin
 if md5(pg_get_functiondef(to_regprocedure('public.erp_get_home_dashboard_snapshot()'))) is distinct from '3282ee87544ebed47e3fc11768bc363b'
 then raise exception 'ERP_HOME_SCHEDULE_BASELINE_CHANGED'; end if;
end $$;

CREATE OR REPLACE FUNCTION public.erp_get_home_dashboard_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  ctx jsonb := private.erp_home_snapshot_context();
  c uuid := (ctx->>'coop_id')::uuid;
  d date := (now() at time zone 'Asia/Seoul')::date;
  result jsonb;
  overview jsonb;
  v jsonb;
  q jsonb;
  n bigint;
  events jsonb;
  m_events jsonb := '[]'::jsonb;
  c_events jsonb := '[]'::jsonb;
  calendar_ok boolean := (ctx->>'calendar_ok')::boolean;
  meeting_ok boolean := (ctx->>'meeting_ok')::boolean;
  approval_ok boolean := (ctx->>'approval_ok')::boolean;
  kinds text[] := array['withholding','local_withholding','vat','vat_notice'];
begin
  result := ctx->'projection';
  overview := ctx->'overview';
  if overview->>'coop_id' is distinct from c::text
    or jsonb_typeof(overview->'items') is distinct from 'array'
    or jsonb_typeof(overview->'setup') is distinct from 'object' then
    raise exception 'ERP_HOME_FORBIDDEN' using errcode='42501';
  end if;
  -- Preserve the task badge and setup contracts; no target or participant IDs in the summary.
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key',x->'key','count',x->'count',
    'configured',x->'configured')) order by ord),'[]'::jsonb) into v
    from jsonb_array_elements(overview->'items') with ordinality as i(x,ord);
  result := result||jsonb_build_object('coop_id',c,'section','summary','today',d,'items',v,'setup',overview->'setup',
    'calendar',calendar_ok);

  if result ? 'plants' then
    n := null;
    if result#>'{plants,can_edit}'='true'::jsonb and has_table_privilege('public.site_suggestions','SELECT') then
      -- Proposal visibility is independent of plant management; honor its own RLS.
      select count(*) into n from public.site_suggestions where coop_id=c;
      result := jsonb_set(result,'{plants,suggestions}',to_jsonb(n));
    end if;
    if coalesce((result#>>'{plants,count}')::bigint,0)=0 and coalesce(n,0)=0 then
      result := result-'plants';
    end if;
  end if;

  if meeting_ok then
    select coalesce(jsonb_agg(jsonb_build_object('kind','meeting','date',x.meeting_date,
      'title',left(x.title,150),'id',x.id) order by x.meeting_date,x.start_time nulls last,x.id),'[]'::jsonb)
    into m_events
    from (select id,title,meeting_date,start_time from public.meeting_packages
      where coop_id=c and meeting_date>=d and status is distinct from 'CANCELLED'
      order by meeting_date,start_time nulls last,id limit 5) x;
    -- Count documents with an outstanding assigned signer (not empty/no-signature documents).
    select count(*) into n from public.minutes a where a.coop_id=c and a.status='OPEN'
      and a.requires_sign and a.doc_type in ('MINUTES','GENERAL_ASSEMBLY') and exists (
        select 1
        from (
          select unnest(a.signer_ids)::bigint as id
          union all
          select o.id from public.coop_officials o where coalesce(cardinality(a.signer_ids),0)=0 and o.coop_id=c
            and o.status='active' and (
            (a.doc_type='MINUTES' and (o.role='이사' or o.role like '%이사장%'))
            or (a.doc_type='GENERAL_ASSEMBLY' and o.category='delegate'))
        ) signer
        where not exists(select 1 from public.doc_signatures s where s.coop_id=c and s.minute_id=a.id
          and s.official_id=signer.id));
    result := result||jsonb_build_object('meetings',jsonb_build_object('next',m_events->0,'unsigned',n));
  end if;
  if approval_ok or calendar_ok then
    -- Materialize the invoker-visible rows once, without reading a wider
    -- tenant set or weakening RLS on either the leave or cancellation side.
    with visible_approval as materialized (
      select id,drafter_id,status,doc_type,related_doc_id,leave_snapshot from public.ref_approval
      where coop_id=c and status in ('완료','실물결재완료','진행중','가승인','증빙확인중','실물결재대기')
    ), registered as (
      select id,greatest(start_date,d) as day,start_time,title from public.ref_calendar
      where calendar_ok and coop_id=c and start_date<=d+30 and coalesce(end_date,start_date)>=d and start_date is not null
      order by greatest(start_date,d),start_time nulls last,id limit 5
    ), vacation_audience as materialized (
      -- Calendar names follow the existing company-wide vs self-only RLS
      -- boundary. Involvement as someone else's approver isn't that permission.
      select public.get_my_emp_id() as emp_id,public.is_erp_privileged() as company_names
      where calendar_ok
    ), vacation_candidates as materialized (
      select greatest(parsed.starts,d) as day,a.drafter_id,
        a.status in ('완료','실물결재완료') as approved
      from visible_approval a cross join vacation_audience viewer
      cross join lateral jsonb_array_elements(case
        when jsonb_typeof(a.leave_snapshot->'items')='array' and a.leave_snapshot->'items'<>'[]'::jsonb then a.leave_snapshot->'items'
        else jsonb_build_array(a.leave_snapshot) end) parts(row)
      cross join lateral (select coalesce(row->>'leave_date',row->>'date',row->>'start_date') as starts,row->>'end_date' as ends) raw
      cross join lateral (select
        case when raw.starts ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(raw.starts,'date') then raw.starts::date end as starts,
        case when raw.ends ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(raw.ends,'date') then raw.ends::date end as ends) parsed
      where (viewer.company_names or a.drafter_id=viewer.emp_id)
        and btrim(a.doc_type) ~ '^휴가[[:space:]]*(\([^()]+\))?$'
        and parsed.starts<=d+30 and coalesce(parsed.ends,parsed.starts)>=greatest(d,parsed.starts)
        and not exists(select 1 from visible_approval cancelled where cancelled.related_doc_id=a.id
          and cancelled.drafter_id=a.drafter_id and cancelled.status in ('완료','실물결재완료')
          and btrim(cancelled.doc_type) ~ '^(휴가[[:space:]]*취소|취소[[:space:]]*휴가)[[:space:]]*(\([^()]+\))?$')
    ), vacation_days as materialized (
      select day,drafter_id,bool_or(approved) as approved
      from vacation_candidates group by day,drafter_id
    ), vacation_directory as materialized (
      -- Apply the unchanged employee RLS only to employees with an in-range,
      -- visible leave record. No directory scan on schedules with no leave.
      select staff.drafter_id,left(btrim(target.emp_name),90) as emp_name
      from (select distinct drafter_id from vacation_days) staff
      cross join lateral (
        select ep.emp_name from public.ref_employees ep
        where ep.coop_id=c and ep.emp_id=staff.drafter_id limit 1
      ) target
      where nullif(btrim(target.emp_name),'') is not null
    ), vacation as (
      select x.day,e.emp_name||case when x.approved then ' 휴가' else ' 휴가(예정)' end as title
      from vacation_days x join vacation_directory e using(drafter_id)
      order by x.day,e.emp_name,x.drafter_id limit 5
    ), calendar_cards as (
      select * from registered
      union all
      select null::bigint,day,null::time,title from vacation
    )
    select
      case when approval_ok then (
        select jsonb_build_object('can_inbox',result->'approval_inbox',
          'physical',count(*) filter (where status='실물결재대기'),
          'completed',count(*) filter (where status in ('완료','실물결재완료')),
          'pending',count(*) filter (where drafter_id=(select public.get_my_emp_id())
            and status in ('진행중','가승인','증빙확인중','실물결재대기')))
        from visible_approval
      ) end,
      coalesce((select jsonb_agg(jsonb_build_object('kind','calendar','date',x.day,'title',left(x.title,150))
        order by x.day,x.start_time nulls last,x.id,x.title) from calendar_cards x),'[]'::jsonb)
    into v,c_events;
    if approval_ok then result:=result||jsonb_build_object('approval',v);end if;
  end if;
  events := m_events||c_events||coalesce(result->'education','[]'::jsonb);
  q := result#>'{accounting,next_tax}';
  if q->>'kind'=any(kinds) then events := events||jsonb_build_array(q||jsonb_build_object('tax',q->'kind','kind','tax')); end if;
  -- Closest upcoming dates first; always allow the most recent ended education
  -- event (at most one if more than four upcoming) within the five slots.
  select coalesce(jsonb_agg(x.item order by x.ended,x.day,x.ord),'[]'::jsonb) into v from (
    select item,ord,(item->>'date')::date as day,coalesce((item->>'ended')::boolean,false) as ended
    from jsonb_array_elements(events) with ordinality as e(item,ord)
    order by case when coalesce((item->>'ended')::boolean,false) then 1 else 0 end,
      case when coalesce((item->>'ended')::boolean,false) then d-(item->>'date')::date else (item->>'date')::date-d end,ord
    limit case when jsonb_path_exists(events,'$[*] ? (@.ended == true)') then 4 else 5 end
  ) x;
  if jsonb_path_exists(events,'$[*] ? (@.ended == true)') and jsonb_array_length(v)<5 then
    select v||coalesce(jsonb_agg(item order by item->>'date',ord),'[]'::jsonb) into v from (
      select item,ord from jsonb_array_elements(events) with ordinality as e(item,ord)
      where (item->>'ended')::boolean and not (v @> jsonb_build_array(item))
      order by item->>'date' desc,ord limit (5-jsonb_array_length(v))
    ) x;
  end if;
  return (result - 'education' - 'approval_inbox')||jsonb_build_object('schedule',v);
end;
$function$;
commit;
