-- ERP home 1-B: retain the single public INVOKER RPC and its original RLS body.
-- Abort before DDL if the reviewed production tax/access definitions have drifted.
do $verify$
declare source record;
begin
  for source in select * from (values
    ('public.erp_get_home_dashboard_snapshot()','c1689059bb57fbe8240d4aec08b33946'),
    ('private.erp_home_overview_base(text,uuid,jsonb,jsonb)','c00938f80320d48c05e1872a2ce7423a'),
    ('private.erp_home_overview_summary(uuid,jsonb,jsonb)','9384398d85c8595e24dd27846dfafd34'),
    ('private.erp_home_project(uuid,jsonb,jsonb)','286aa2ee5e6650718de49dee7d936b97'),
    ('private.erp_home_snapshot_context()','a708619e5455ec7cb9d4e6249c463701'),
    ('private.erp_tax_schedule_rows(uuid,date,date,boolean)','e82f2e01464fd66a89168f545df8ee21')
  ) as v(signature,definition_hash) loop
    if to_regprocedure(source.signature) is null
      or md5(pg_get_functiondef(to_regprocedure(source.signature))) is distinct from source.definition_hash then
      raise exception 'ERP_HOME_1B_BASELINE_CHANGED: %',source.signature;
    end if;
  end loop;
end;
$verify$;

create function private.erp_home_tax_pair(c uuid,d date,m date,first_month date,last_day date)
returns table(project_tax jsonb, overview_tax jsonb)
language plpgsql stable set search_path to ''
as $home_tax_pair$
declare
  future_month date := (m+interval '6 months')::date;
begin
  -- A saved task can replace a generated row by SQL period_end, yet itself
  -- report a different JSON due_month. A widened range may also suppress
  -- replay of that saved task. Leave non-canonical records on the original
  -- window algorithms instead of guessing their origin from returned JSON.
  if exists (
    select 1 from private.accounting_tax_tasks t
    where t.coop_id=c and (
      extract(day from t.period_end+1)<>1
      or t.snapshot->>'due_month' is distinct from to_char(t.period_end+1,'YYYY-MM-DD')
      or t.snapshot->>'period_end' is distinct from to_char(t.period_end,'YYYY-MM-DD')
      or t.snapshot->>'kind' is distinct from t.kind
    )
  ) then return; end if;
  return query
    with schedule as materialized (
      select v->>'kind' as kind,(v->>'due_month')::date as due_month,
        (v->>'period_end')::date as period_end,(v->>'complete')::boolean as done,
        least(case when (v->>'filing_required')::boolean then (v->>'filing_due')::date end,
          (v->>'payment_due')::date) as due
      from private.erp_tax_schedule_rows(c,least(first_month,m),greatest(last_day,future_month),false) v
    ), next_due as (
      select s.kind,s.due from schedule s
      where s.kind in ('withholding','local_withholding','vat','vat_notice')
        and s.due_month between m and future_month and not s.done and s.due>=d
      order by s.due,s.kind limit 1
    )
    select jsonb_build_object(
      'tax_total',count(*) filter (where s.due_month=m and s.kind in ('withholding','local_withholding','vat','vat_notice')),
      'tax_done',count(*) filter (where s.due_month=m and s.done and s.kind in ('withholding','local_withholding','vat','vat_notice')),
      'tax_completed',coalesce(jsonb_agg(s.kind order by s.kind) filter
        (where s.due_month=m and s.done and s.kind in ('withholding','local_withholding','vat','vat_notice')),'[]'::jsonb),
      'next_tax',(select jsonb_build_object('kind',n.kind,'date',n.due) from next_due n)),
    jsonb_build_object('key','tax','count',count(*) filter
      (where s.due_month between first_month and last_day and not s.done and s.period_end<d and s.due<=last_day),
      'configured',coalesce((select p.vat<>'unset' and p.withholding<>'unset' and p.local_withholding<>'unset'
        from private.accounting_tax_policies p where p.coop_id=c order by p.effective_month desc limit 1),false))
    from schedule s;
end;
$home_tax_pair$;
revoke all on function private.erp_home_tax_pair(uuid,date,date,date,date) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.erp_home_project(p_coop uuid, p_runtime jsonb, allow_keys jsonb, p_tax jsonb)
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
    -- Confirmed member ledger, including negative reductions/refunds, as of the KST date.
    if not demo or private.erp_demo_table_scope('ref_members',c,false) then
      v := v || private.erp_member_capital_totals(c,d);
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
    if p_tax is not null then
      v := v||p_tax;
    else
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
    end if;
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
        and exists (select 1 from private.platform_public_monitors(c));
    begin
      if editor or monitor then
        with monitored as materialized (
          select p.id,p.site_power_plant_id,p.full_name,p.short_name,p.capacity_kw,p.is_completed,p.display_order,
            case when p.is_completed then private.platform_monitor_health(
              snap.communication_state,snap.operational_state,snap.data_state,source.sync_state) end as health
          from public.power_monitor_dashboards b join public.power_monitor_plants p on p.dashboard_id=b.id
          left join public.power_monitor_snapshots snap on snap.plant_id=p.id
          left join public.power_monitor_source_states source on source.dashboard_id=b.id and source.provider_key=p.provider_key
          where b.coop_id=c and p.is_active and (editor or (p.is_completed and exists(
            select 1 from private.platform_public_monitors(c) d where d.id=b.id)))
            and mods->'power_monitor' is distinct from 'false'::jsonb
        ), by_site as (
          select site_power_plant_id,bool_or(is_completed) as operating,
            case when bool_or(health='communication') then 'communication'
              when bool_or(health='check') then 'check'
              when bool_and(coalesce(health='ok',false)) filter(where is_completed) then 'ok'
              else null end health
          from monitored where site_power_plant_id is not null group by site_power_plant_id
        ), plants as materialized (
          select s.id,case when editor then s.id end as site_id,left(s.name,120) as name,
            case when s.project_type='participation' then
              case
                when s.participation_capacity>0 and s.participation_capacity<'Infinity'::numeric
                  then s.participation_capacity
                when s.participation_share_percent>0 and s.participation_share_percent<=100
                  and s.capacity>0 and s.capacity<'Infinity'::numeric
                  then s.capacity*s.participation_share_percent/100::numeric
              end
              else s.capacity end as kw,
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
revoke all on function private.erp_home_project(uuid,jsonb,jsonb,jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.erp_home_overview_summary(c uuid, rt jsonb, allow_keys jsonb, p_tax_item jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  result jsonb := private.erp_home_overview_base('summary',c,rt,allow_keys);
  n bigint;
  first_month date;
  last_day date := (date_trunc('month',now() at time zone 'Asia/Seoul')+interval '1 month - 1 day')::date;
  today date := (now() at time zone 'Asia/Seoul')::date;
  items jsonb;
  audit jsonb;
begin
  if rt->>'runtime_profile'<>'site_member' and rt#>'{modules,accounting}'='true'::jsonb
    and (allow_keys ? 'accounting.view' or allow_keys ? 'accounting.edit') then
    if p_tax_item is not null then
      items:=jsonb_build_array(p_tax_item);
    else
      -- The overview scope, accounting module and exact existing access gate
      -- were checked from this request, so no second runtime or document read.
      select min(effective_month) into first_month from private.accounting_tax_policies where coop_id=c;
      n:=0;
      if first_month<=last_day then
        select count(*) into n from private.erp_tax_schedule_rows(c,first_month,last_day,false) v
          where not (v->>'complete')::boolean and (v->>'period_end')::date<today and least(
            case when (v->>'filing_required')::boolean then (v->>'filing_due')::date end,
            (v->>'payment_due')::date)<=last_day;
      end if;
      items:=jsonb_build_array(jsonb_build_object('key','tax','count',n,'configured',coalesce(
        (select vat<>'unset' and withholding<>'unset' and local_withholding<>'unset'
           from private.accounting_tax_policies where coop_id=c order by effective_month desc limit 1),false)));
    end if;
    result:=jsonb_set(result,'{items}',result->'items'||items);
  end if;
  if rt->>'runtime_profile'<>'site_member' and rt#>'{modules,hr}'='true'::jsonb and allow_keys ? 'hr.admin' then
    -- The home context already verified the same active actor, ERP host and hr.admin gate.
    select jsonb_agg(jsonb_build_object('key',k,'count',qty) order by k) into items from (
      select keys.k,count(f.emp_id) as qty
      from unnest(array['contract_target','contract_missing','contract_terms','contract_signatures']) keys(k)
      left join private.erp_contract_followup_rows(c) f on f.task=keys.k group by keys.k
    ) v;
    result:=jsonb_set(result,'{items}',result->'items'||items);
  end if;
  n:=0;
  -- Same exact site.admin check used by the standalone counter. Keep the
  -- actor, non-anonymous, non-demo and unseen-own-reply boundaries.
  if auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')='false'
    and not coalesce(private.erp_demo_is_actor(),false) and (allow_keys ? 'site.admin')
    and not private.service_contract_closed(c) then
    select count(*) into n from private.badge_suggestions s
    where s.coop_id=c and s.author=auth.uid() and s.replied_at is not null
      and not exists(select 1 from private.badge_suggestion_reply_seen x where x.suggestion_id=s.id);
  end if;
  if n>0 then result:=jsonb_set(result,'{items}',result->'items'||jsonb_build_array(jsonb_build_object('key','badge_reply','count',n))); end if;
  -- Exact assembly_agenda_scope checks that are not already entailed by
  -- the authenticated tenant/host invariant and active runtime.
  if allow_keys ? 'minutes.manage' and rt#>'{modules,minutes}'='true'::jsonb
    and nullif(rt->>'runtime_profile','') is not null
    and (rt->>'runtime_profile'<>'site_member' or rt#>'{module_access,minutes}'='true'::jsonb) then
    audit:=private.erp_home_assembly_audit(c);
    if audit is not null then result:=jsonb_set(result,'{items}',result->'items'||jsonb_build_array(audit));end if;
  end if;
  return result;
end;
$function$;
revoke all on function private.erp_home_overview_summary(uuid,jsonb,jsonb,jsonb) from public, anon, authenticated, service_role;

-- Legacy internal callers keep the same signature, ACL and unmerged behavior.
create or replace function private.erp_home_project(p_coop uuid,p_runtime jsonb,allow_keys jsonb)
returns jsonb language sql stable set search_path to ''
as $function$ select private.erp_home_project(p_coop,p_runtime,allow_keys,null::jsonb) $function$;

create or replace function private.erp_home_overview_summary(c uuid,rt jsonb,allow_keys jsonb)
returns jsonb language sql stable set search_path to ''
as $function$ select private.erp_home_overview_summary(c,rt,allow_keys,null::jsonb) $function$;

CREATE OR REPLACE FUNCTION private.erp_home_snapshot_context()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  c uuid := public.get_my_coop_id();
  rt jsonb := private.erp_home_runtime_projection(c,actor);
  rights jsonb := coalesce(rt->'effective_permissions','[]'::jsonb);
  mods jsonb := coalesce(rt->'modules','{}'::jsonb);
  narrow boolean := rt->>'runtime_profile'='site_member';
  allow_keys jsonb;
  r jsonb;
  tasks jsonb;
  d date := (now() at time zone 'Asia/Seoul')::date;
  m date := date_trunc('month',d)::date;
  last_day date := (m+interval '1 month - 1 day')::date;
  first_month date;
  project_tax jsonb;
  overview_tax jsonb;
  keys text[] := array['member.admin','site.admin','audit.view','education.manage','hr.admin','accounting.view','accounting.edit','approval.view','approval.submit','approval.process','mypage.view','minutes.manage'];
begin
  if actor is null or c is null or c is distinct from public.get_request_erp_coop_id()
    or rt->>'coop_id' is distinct from c::text or rt->'is_active' is distinct from 'true'::jsonb then
    raise exception 'ERP_HOME_FORBIDDEN' using errcode='42501';
  end if;
  if not exists(select 1 from public.coops where id=c and is_active) then
    raise exception 'ERP_OVERVIEW_FORBIDDEN' using errcode='42501';
  end if;
  -- erp_can_access first checks WHETHER a staff row exists (not whether it
  -- is active), so neither inactive nor differently scoped staff fall back
  -- to is_admin(). The runtime's effective_permissions is precisely the
  -- same array used by has_erp_permission() under the existing staff branch.
  if exists(select 1 from public.ref_employees e where e.coop_id=c and e.auth_user_id=actor) then
    select coalesce(jsonb_agg(k),'[]'::jsonb) into allow_keys from unnest(keys) k
      where private.erp_permission_module_key(k) is not null and rights ? k;
  elsif coalesce(public.is_admin(),false) then
    select coalesce(jsonb_agg(k),'[]'::jsonb) into allow_keys from unnest(keys) k
      where private.erp_permission_module_key(k) is not null and not exists(
        select 1 from public.coop_modules m where m.coop_id=c and m.module_key=private.erp_permission_module_key(k) and m.is_enabled=false);
  else
    allow_keys:='[]'::jsonb;
  end if;
  -- Canonical overview scope, including narrow non-employee assignments.
  if narrow then
    if not (allow_keys ?| array['member.admin','site.admin','audit.view']) then
      raise exception 'ERP_OVERVIEW_FORBIDDEN' using errcode='42501';
    end if;
  elsif not exists(select 1 from public.ref_employees e where e.coop_id=c and e.auth_user_id=actor
    and coalesce(e.is_active,true) and (e.resign_date is null or e.resign_date>=(now() at time zone 'Asia/Seoul')::date)) then
    raise exception 'ERP_OVERVIEW_FORBIDDEN' using errcode='42501';
  end if;
  -- The projection's narrower gate implies the overview accounting gate.
  if not narrow and mods->'accounting'='true'::jsonb
    and rights ? 'accounting.view' and allow_keys ? 'accounting.view'
    and (not private.erp_demo_is_actor() or private.erp_demo_table_scope('ac_journal',c,false)) then
    select min(effective_month) into first_month from private.accounting_tax_policies where coop_id=c;
    if first_month is null then
      -- No policy: return the original overview result without a second
      -- policy lookup. The projection still reads saved tasks as before.
      overview_tax:=jsonb_build_object('key','tax','count',0,'configured',false);
    elsif first_month<=last_day then
      select t.project_tax,t.overview_tax into project_tax,overview_tax
      from private.erp_home_tax_pair(c,d,m,first_month,last_day) t;
    end if;
  end if;
  r:=private.erp_home_project(c,rt,allow_keys,project_tax);
  tasks:=private.erp_home_overview_summary(c,rt,allow_keys,overview_tax);
  return jsonb_build_object('coop_id',c,'projection',r,'overview',tasks- 'total' - 'generated_at',
    'calendar_ok',not narrow and mods->'mypage'='true'::jsonb and rights ? 'mypage.view' and allow_keys ? 'mypage.view',
    'meeting_ok',mods->'minutes'='true'::jsonb and rights ? 'minutes.manage' and allow_keys ? 'minutes.manage',
    'approval_ok',not narrow and mods->'approval'='true'::jsonb and rights ? 'approval.view' and allow_keys ? 'approval.view');
end;
$function$;

-- Home boot uses the original authorized tenant-level interfaces.
do $check_home_boot$
declare source record;
begin
  for source in select * from (values
    ('private.erp_landing_favorites_read()','aea336f96f7e8c63700575522377ea21'),
    ('public.erp_get_bound_login_employee()','8b9f88c744e1efcef11476c0b873b487'),
    ('public.erp_get_landing_runtime()','2261be8b42935735b8a9d6ba104d52d9'),
    ('public.erp_service_access_state()','47a1c49da5a6a48b7deb9e5329c948e6'),
    ('public.get_my_erp_runtime()','370a3077bcec1949e2db2c6dd67004cb'),
    ('public.sun_village_workspace_context()','ddccf44c6d8eb0c082ee6eca9ddb3da2')
  ) as v(signature,definition_hash) loop
    if to_regprocedure(source.signature) is null
      or md5(pg_get_functiondef(to_regprocedure(source.signature))) is distinct from source.definition_hash then
      raise exception 'ERP_HOME_BOOT_BASELINE_CHANGED: %',source.signature;
    end if;
  end loop;
end;
$check_home_boot$;

create function public.erp_get_home_boot_context()
returns jsonb
language plpgsql stable security invoker
set search_path to ''
as $home_boot$
declare
  v_service jsonb;
  v_landing jsonb;
  v_workspace jsonb;
  v_workspace_error jsonb;
begin
  v_service := public.erp_service_access_state();
  if coalesce((v_service->>'closed')::boolean,false) then
    return jsonb_build_object('service_access',v_service);
  end if;

  -- Includes the original runtime and actor/host-scoped favorites checks.
  v_landing := public.erp_get_landing_runtime();
  begin
    v_workspace := public.sun_village_workspace_context();
  exception when insufficient_privilege then
    v_workspace_error:=jsonb_build_object('code',SQLSTATE,'message',SQLERRM);
  end;
  -- Do not call erp_get_bound_login_employee(): it can update the member link.
  return jsonb_build_object(
    'service_access',v_service,'runtime',v_landing->'runtime',
    'favorites',v_landing->'favorites','workspace_context',v_workspace,
    'workspace_error',v_workspace_error
  );
end;
$home_boot$;
revoke all on function public.erp_get_home_boot_context() from public, anon, authenticated, service_role;
grant execute on function public.erp_get_home_boot_context() to authenticated;
