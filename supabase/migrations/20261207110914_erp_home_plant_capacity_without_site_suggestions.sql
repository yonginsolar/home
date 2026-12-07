begin;
set local lock_timeout='3s';

-- Scope, volatility, owner and function privileges stay as on the installed release.
do $$
begin
  if md5(pg_get_functiondef(to_regprocedure('private.erp_home_project(uuid,jsonb,jsonb)'))) is distinct from 'd32903d58730dd2b05e452ab7194e556'
    or md5(pg_get_functiondef(to_regprocedure('public.erp_get_home_dashboard_snapshot()'))) is distinct from '1bbd8992e1ea5bcd2ade75684e45e8d9'
  then
    raise exception 'ERP_HOME_PLANT_CAPACITY_BASELINE_CHANGED';
  end if;
end $$;

-- Sum the same permission-scoped, deduplicated plant set before selecting
-- the preview rows. Unknown capacity must not be presented as a complete total.
CREATE OR REPLACE FUNCTION private.erp_home_project(p_coop uuid, p_runtime jsonb, allow_keys jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  c uuid := p_coop;
  rt jsonb := p_runtime;
  d date := (now() at time zone 'Asia/Seoul')::date;
  m date := date_trunc('month',d)::date;
  y date := date_trunc('year',d)::date;
  rights jsonb := coalesce(rt->'effective_permissions','[]'::jsonb);
  mods jsonb := coalesce(rt->'modules','{}'::jsonb);
  narrow boolean := rt->>'runtime_profile' = 'site_member';
  member_ok boolean := mods->'member_admin' = 'true'::jsonb and rights ? 'member.admin'
    and (allow_keys ? 'member.admin')
    and (not narrow or rt#>'{module_access,member_admin}' = 'true'::jsonb);
  accounting_ok boolean := not narrow and mods->'accounting' = 'true'::jsonb
    and rights ? 'accounting.view' and (allow_keys ? 'accounting.view');
  approval_ok boolean := not narrow and mods->'approval' = 'true'::jsonb
    and rights ? 'approval.view' and (allow_keys ? 'approval.view');
  education_ok boolean := mods->'education' = 'true'::jsonb and public.is_erp_member_site_admin()
    and ((rights ? 'education.manage' and (allow_keys ? 'education.manage'))
      or member_ok);
  demo boolean := private.erp_demo_is_actor();
  v jsonb;
  result jsonb := '{}'::jsonb;
  n bigint;
  a bigint;
  cap numeric;
  delta numeric;
begin
  if member_ok then
    select jsonb_build_object(
      'active', count(*) filter (where status in ('정상','active')),
      'joined', count(*) filter (where status in ('정상','active') and join_date between m and d),
      'withdrawn', count(*) filter (where status = '탈퇴'))
      into v from public.coop_members where coop_id=c;
    select count(*) filter (where workflow_status='refund_calculation_pending'), count(*)
      into n,a from public.coop_member_withdrawals
      where coop_id=c and workflow_status in ('refund_calculation_pending','refund_payment_pending');
    v := v || jsonb_build_object('withdrawal_review',n,'withdrawals_open',a);
    -- Aggregate only the capital account, including reductions and refunds.
    -- A coop without a posted capital balance has no known ledger figure.
    if not demo or private.erp_demo_table_scope('ac_journal',c,false) then
      select sum(coalesce(j."Credit",0)-coalesce(j."Debit",0)),
        sum(coalesce(j."Credit",0)-coalesce(j."Debit",0)) filter (where j."Date">=m)
        into cap,delta from public.ac_journal j where j.coop_id=c and j."Account"='출자금' and j."Date"<=d;
      v := v || jsonb_build_object('capital',cap,'capital_delta',case when cap is not null then coalesce(delta,0) end);
    end if;
    if not narrow and not demo and mods->'hr'='true'::jsonb and rights ? 'hr.admin' and (allow_keys ? 'hr.admin') then
      select count(*) into n from public.ref_employees e where e.coop_id=c and coalesce(e.is_active,true)
        and (e.hire_date is null or e.hire_date<=d) and (e.resign_date is null or e.resign_date>=d);
      v := v||jsonb_build_object('staff',n);
    end if;
    result := result||jsonb_build_object('members',v);
  end if;

  if accounting_ok and (not demo or private.erp_demo_table_scope('ac_journal',c,false)) then
    -- A net cash movement per voucher counts once. Transfers between cash
    -- accounts never inflate income and spending. Keep both legacy counts.
    select jsonb_build_object('month_entries',count(*) filter (where j.in_month),
      'year_entries',count(*),'month_cash_entries',count(*) filter (where j.cash_net<>0),
      'month_inflow',coalesce(sum(j.cash_net) filter (where j.cash_net>0),0),
      'month_outflow',coalesce(sum(-j.cash_net) filter (where j.cash_net<0),0))
    into v from (
      select bool_or(a."Date">=m) as in_month,
        sum(coalesce(a."Debit",0)::numeric-coalesce(a."Credit",0)::numeric)
          filter (where a."Date">=m and a."Account" in ('현금','보통예금')) as cash_net
      from public.ac_journal a where a.coop_id=c and a."Date" between y and d
        and a."Trans_ID" is not null group by a."Trans_ID"
    ) j;
    -- Use the accounting screen's policy, holiday adjustment and saved completion
    -- (including saved snapshots from an earlier tax cycle). Strip its approval and state payloads.
    with tax as materialized (
      select row->>'kind' as kind,(row->>'due_month')::date as due_month,(row->>'complete')::boolean as done,
        least(case when (row->>'filing_required')::boolean then (row->>'filing_due')::date end,
          (row->>'payment_due')::date) as due
      from private.erp_tax_schedule_rows(c,m,(m+interval '6 months')::date,false) row
      where row->>'kind' in ('withholding','local_withholding','vat','vat_notice')
    ), next_due as (
      select kind,due from tax where not done and due>=d order by due,kind limit 1
    )
    select v||jsonb_build_object('tax_total',count(*) filter (where due_month=m),
      'tax_done',count(*) filter (where due_month=m and done),
      'tax_completed',coalesce(jsonb_agg(kind order by kind) filter (where due_month=m and done),'[]'::jsonb),
      'next_tax',(select jsonb_build_object('kind',kind,'date',due) from next_due))
    into v from tax;
    result := result||jsonb_build_object('accounting',v);
  end if;

  if approval_ok and rights ? 'approval.submit' and (allow_keys ? 'approval.submit')
    and (not rt ? 'base_effective_permissions' or (rt->'base_effective_permissions') ? 'approval.submit') then
    -- Exactly the four existing approval options and their existing off switches.
    select coalesce(jsonb_agg(keys.form order by keys.n),'[]'::jsonb) into v
      from (values ('expense','approval_doc_expense_enabled',1),('leave','approval_doc_leave_enabled',2),
        ('proposal','approval_doc_general_proposal_enabled',3),('notice','approval_doc_notice_enabled',4)) keys(form,setting,n)
      where not exists(select 1 from public.ref_company_info f where f.coop_id=c and f.key=keys.setting
        and lower(btrim(f.value)) in ('false','f','0','no','n','off'));
    result := result||jsonb_build_object('forms',v);
  end if;

  if approval_ok then
    select to_jsonb((allow_keys ? 'approval.process') or exists(
      select 1 from public.erp_approval_delegations g where g.coop_id=c
        and g.delegate_emp_id=public.get_my_emp_id() and g.is_enabled and now() between g.start_at and g.end_at
    )) into v;
    result := result||jsonb_build_object('approval_inbox',v);
  end if;

  if education_ok and not demo then
    select coalesce(jsonb_agg(jsonb_build_object('kind','education','date',x.day,'title',left(x.title,150),
      'ended',x.ended,'id',x.id) order by x.ended,x.day,x.id),'[]'::jsonb) into v
    from (
      (select e.id,e.title,(e.starts_at at time zone 'Asia/Seoul')::date as day,false as ended
        from public.coop_participation_events e where e.coop_id=c and e.event_type='EDUCATION'
        and coalesce(e.ends_at,e.starts_at)>=now() order by e.starts_at,e.id limit 5)
      union all
      (select e.id,e.title,(coalesce(e.ends_at,e.starts_at) at time zone 'Asia/Seoul')::date as day,true as ended
        from public.coop_participation_events e where e.coop_id=c and e.event_type='EDUCATION'
        and coalesce(e.ends_at,e.starts_at)<now()
        and coalesce(e.ends_at,e.starts_at)>=((d-30)::timestamp at time zone 'Asia/Seoul')
        order by coalesce(e.ends_at,e.starts_at) desc,e.id limit 5)
    ) x;
    result := result||jsonb_build_object('education',v);
  end if;

  if not demo and (mods->'site_admin'='true'::jsonb or mods->'power_monitor'='true'::jsonb) then
    -- The same explicit access used by the plant screen and monitor menu, NOT a platform-admin bypass.
    declare
      -- This private projection is reached only after the active tenant,
      -- authenticated actor and matching ERP host have been checked.
      editor boolean := coalesce((rights ? 'site.admin') and (allow_keys ? 'site.admin')
        and not private.service_contract_closed(c) and exists (
          select 1 from public.ref_employees e where e.coop_id=c and e.auth_user_id=auth.uid()
            and e.is_active is true),false);
      monitor boolean := not narrow and mods->'power_monitor' is distinct from 'false'::jsonb
        and rt->>'runtime_profile'='legacy_full' and rights ?| array['accounting.view','site.admin']
        and exists (select 1 from public.ref_employees e where e.coop_id=c and e.auth_user_id=auth.uid()
          and coalesce(e.is_active,true) and (e.resign_date is null or e.resign_date>=current_date))
        and exists (select 1 from public.power_monitor_dashboards b where b.coop_id=c
          and b.is_public and b.public_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^?#]*)?$');
    begin
      if editor or monitor then
        with monitored as materialized (
          select p.id,p.site_power_plant_id,p.full_name,p.short_name,p.capacity_kw,p.is_completed,p.display_order,
            case when p.is_completed is not true then null
              when snap.communication_state='offline' then 'communication'
              when snap.operational_state in ('offline','fault','error')
                or snap.data_state in ('stale','error') or source.sync_state='error' then 'check'
              when snap.communication_state='normal' and snap.operational_state not in ('offline','fault','error','unknown')
                and snap.data_state='live' and source.sync_state='success' then 'ok'
              else null end as health
          from public.power_monitor_dashboards b join public.power_monitor_plants p on p.dashboard_id=b.id
          left join public.power_monitor_snapshots snap on snap.plant_id=p.id
          left join public.power_monitor_source_states source on source.dashboard_id=b.id and source.provider_key=p.provider_key
          where b.coop_id=c and p.is_active and (editor or (b.is_public and p.is_completed))
            and mods->'power_monitor' is distinct from 'false'::jsonb
        ), by_site as (
          select site_power_plant_id,bool_or(is_completed) as operating,
            case when bool_or(health='communication') then 'communication'
              when bool_or(health='check') then 'check'
              when bool_and(coalesce(health='ok',false)) filter(where is_completed) then 'ok'
              else null end health
          from monitored where site_power_plant_id is not null group by site_power_plant_id
        ), plants as materialized (
          select s.id,case when editor then s.id end as site_id,left(s.name,120) as name,s.capacity as kw,
            s.status,s.display_order,coalesce(b.operating,false) as operating,b.health
          from public.site_power_plants s left join by_site b on b.site_power_plant_id=s.id
          where s.coop_id=c and (editor or b.site_power_plant_id is not null)
          union all
          select p.id,null,left(coalesce(nullif(p.full_name,''),p.short_name),120),p.capacity_kw,
            case when p.is_completed then '운영중' end,p.display_order,p.is_completed,p.health
          from monitored p
          where not exists(select 1 from public.site_power_plants s where s.coop_id=c and s.id=p.site_power_plant_id)
        ), summary as (
          select count(*) total,count(*) filter(where operating) operating,
            case when count(kw)=count(*) then sum(kw) end as total_capacity_kw,
            count(*) filter(where health='ok') normal,
            count(*) filter(where health in ('communication','check')) alerts,
            count(*) filter(where not operating and status in ('준비중','공사중','건설중','건설 중','설치중')) preparing
          from plants
        ), sample as (
          select * from plants order by coalesce(health in ('communication','check'),false) desc,display_order nulls last,id limit 8
        )
        select jsonb_build_object('count',summary.total,'can_edit',editor,
          'operating',summary.operating,'normal',summary.normal,'alerts',summary.alerts,'preparing',summary.preparing,
          'total_capacity_kw',summary.total_capacity_kw,
          'list',coalesce((select jsonb_agg(jsonb_build_object('site_id',site_id,'name',name,'kw',kw,'status',status,
            'health',case when health in ('communication','check') then 'alert' else health end,
            'reason',health) order by coalesce(health in ('communication','check'),false) desc,display_order nulls last,id)
            from sample),'[]'::jsonb)) into v from summary;
        result := result||jsonb_build_object('plants',v);
      end if;
    end;
  end if;
  return result;
end;
$function$;

-- The proposal list and its permissions are untouched; this home read
-- no longer looks at that table.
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

  if result ? 'plants' and coalesce((result#>>'{plants,count}')::bigint,0)=0 then
    result := result-'plants';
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
