set local lock_timeout = '5s';
set local statement_timeout = '120s';

create table private.coopco_daily_generation_rates (
  coop_id uuid not null references public.coops(id),
  local_date date not null check (local_date >= date '2026-09-01'),
  total_kwh numeric(18,4) check (total_kwh >= 0),
  total_coop_capital numeric(18,2) not null default 0,
  kwh_per_won numeric(24,12) not null default 0 check (kwh_per_won >= 0),
  data_status text not null check (data_status in ('confirmed','zero_confirmed','incomplete_missing_source')),
  missing_plant_count integer not null default 0 check (missing_plant_count >= 0),
  expected_plant_ids uuid[] not null default '{}',
  finalized boolean not null default false,
  finalized_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (coop_id,local_date),
  check ((data_status = 'incomplete_missing_source') = (missing_plant_count > 0)),
  check (not finalized or missing_plant_count = 0),
  check (finalized = (finalized_at is not null)),
  check (data_status <> 'zero_confirmed' or total_kwh is not distinct from 0::numeric),
  check (data_status <> 'confirmed' or (total_kwh is not null and total_kwh > 0))
);

create table private.coopco_member_daily_contributions (
  coop_id uuid not null references public.coops(id),
  member_uuid uuid not null references public.coop_members(id) on delete cascade,
  local_date date not null check (local_date >= date '2026-09-01'),
  capital_snapshot numeric(18,2) not null default 0 check (capital_snapshot >= 0),
  kwh_per_won numeric(24,12) not null default 0 check (kwh_per_won >= 0),
  contributed_kwh numeric(18,4) not null default 0 check (contributed_kwh >= 0),
  finalized boolean not null default false,
  finalized_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (coop_id,member_uuid,local_date),
  foreign key (coop_id,local_date) references private.coopco_daily_generation_rates(coop_id,local_date),
  check (finalized = (finalized_at is not null))
);
create index coopco_member_generation_day_idx
  on private.coopco_member_daily_contributions(coop_id,local_date);
create index coopco_member_generation_member_idx
  on private.coopco_member_daily_contributions(member_uuid);
create index coopco_generation_pending_idx
  on private.coopco_daily_generation_rates(coop_id,local_date) where not finalized;

alter table private.coopco_daily_generation_rates enable row level security;
alter table private.coopco_member_daily_contributions enable row level security;
revoke all on private.coopco_daily_generation_rates,private.coopco_member_daily_contributions
  from public,anon,authenticated,service_role;

-- Both snapshots share one statement-level view of the source ledger and meter data.
-- All writers go through this private entry point and serialize before reading work.
create function private.coopco_refresh_generation_days(
  p_from date,p_to date,p_coop uuid,p_mode text,p_today date
) returns integer language plpgsql set search_path = '' as $$
declare
  v record;
  v_first date := date '2026-09-01';
  v_recent date := p_today-7;
  v_applied integer := 0;
  v_rows integer;
begin
  if p_today is null or p_from is null or p_to is null or p_from>p_to
     or p_mode is null or p_mode not in ('refresh','reconcile') then
    raise exception 'COOPCO_GENERATION_INVALID_WINDOW' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('coopco:daily-generation:v1',0));
  for v in
    with requested as (
      select p.coop_id,g.day::date as day
      from public.coopco_partner_coops p
      cross join lateral pg_catalog.generate_series(
        greatest(v_first,p_from)::timestamp,least(p_to,p_today-1)::timestamp,interval '1 day') g(day)
      where p.is_enabled and (p_coop is null or p.coop_id=p_coop)
      union
      select r.coop_id,r.local_date
      from private.coopco_daily_generation_rates r join public.coopco_partner_coops p on p.coop_id=r.coop_id and p.is_enabled
      where p_mode='refresh' and not r.finalized and r.local_date<v_recent
        and r.data_status<>'incomplete_missing_source' and (p_coop is null or r.coop_id=p_coop)
    )
    select q.* from requested q
    left join private.coopco_daily_generation_rates r on r.coop_id=q.coop_id and r.local_date=q.day
    where not coalesce(r.finalized,false)
      and (case when p_mode='reconcile' then q.day<v_recent and r.data_status='incomplete_missing_source'
        else q.day>=v_recent or r.local_date is null or r.data_status<>'incomplete_missing_source' end)
    order by q.coop_id,q.day
  loop
    with current_plants as materialized (
      select pm.id,case when sp.project_type='direct' or sp.participation_share_percent is null then 1::numeric
        else greatest(least(sp.participation_share_percent,100),0)/100::numeric end as stake
      from public.power_monitor_dashboards b
      join public.power_monitor_plants pm on pm.dashboard_id=b.id and pm.is_active and pm.is_completed
      left join public.site_power_plants sp on sp.id=pm.site_power_plant_id and sp.coop_id=b.coop_id
      where b.coop_id=v.coop_id and (pm.site_power_plant_id is null or sp.id is not null)
        and coalesce(sp.built_date,sp.completion_date,v_first)<=v.day
    ), plants as materialized (
      select * from current_plants
      union all
      select expected.id,null::numeric
      from private.coopco_daily_generation_rates existing
      cross join lateral unnest(existing.expected_plant_ids) expected(id)
      where p_mode='reconcile' and existing.coop_id=v.coop_id and existing.local_date=v.day
        and not exists(select 1 from current_plants p where p.id=expected.id)
    ), coverage as (
      select case when count(p.id)=0 then 0::numeric else sum(d.kwh*p.stake) end as measured,
        count(*) filter (where d.plant_id is null)::integer as missing,
        coalesce(array_agg(p.id order by p.id),'{}'::uuid[]) as expected
      from plants p
      left join public.power_monitor_daily_generation d on d.plant_id=p.id and d.local_date=v.day
        and p.stake is not null
        and d.kwh>=0 and d.kwh::text not in ('NaN','Infinity','-Infinity')
    ), ledger as materialized (
      select m.id as member_uuid,sum(r.amount) as amount
      from public.ref_members r
      left join lateral (
        select c.id,c.join_date from public.coop_members c
        where c.coop_id=r.coop_id and c.member_id=r.member_id
        order by c.id limit 1
      ) m on true
      where r.coop_id=v.coop_id and coalesce(r.deposit_date,m.join_date,v_first)<=v.day
      group by m.id
    ), basis as (
      select c.*,coalesce((select sum(amount) from ledger),0) as capital,
        c.missing=0 and v.day<v_recent as is_final
      from coverage c
    ), saved_rate as (
      insert into private.coopco_daily_generation_rates as target
        (coop_id,local_date,total_kwh,total_coop_capital,kwh_per_won,data_status,missing_plant_count,expected_plant_ids,finalized,finalized_at)
      select v.coop_id,v.day,b.measured,b.capital,
        case when b.capital>0 then coalesce(b.measured,0)/b.capital else 0 end,
        case when b.missing>0 then 'incomplete_missing_source' when b.measured=0 then 'zero_confirmed' else 'confirmed' end,
        b.missing,b.expected,b.is_final,case when b.is_final then pg_catalog.statement_timestamp() end
      from basis b
      on conflict (coop_id,local_date) do update set
        total_kwh=excluded.total_kwh,total_coop_capital=excluded.total_coop_capital,kwh_per_won=excluded.kwh_per_won,
        data_status=excluded.data_status,missing_plant_count=excluded.missing_plant_count,expected_plant_ids=excluded.expected_plant_ids,
        finalized=excluded.finalized,finalized_at=excluded.finalized_at,updated_at=pg_catalog.statement_timestamp()
      where not target.finalized
        and (p_mode<>'reconcile' or excluded.missing_plant_count<target.missing_plant_count)
      returning *
    ), allocations as (
      select s.*,m.id as member_uuid,greatest(coalesce(l.amount,0),0) as member_capital
      from saved_rate s join public.coop_members m on m.coop_id=s.coop_id
      left join ledger l on l.member_uuid=m.id
      where s.total_kwh>0 and (l.member_uuid is not null or exists (
        select 1 from private.coopco_member_daily_contributions old
        where old.coop_id=s.coop_id and old.member_uuid=m.id and old.local_date=s.local_date))
    ), saved_members as (
      insert into private.coopco_member_daily_contributions as target
        (coop_id,member_uuid,local_date,capital_snapshot,kwh_per_won,contributed_kwh,finalized,finalized_at)
      select s.coop_id,s.member_uuid,s.local_date,s.member_capital,s.kwh_per_won,
        s.member_capital*s.kwh_per_won,s.finalized,s.finalized_at
      from allocations s
      on conflict (coop_id,member_uuid,local_date) do update set
        capital_snapshot=excluded.capital_snapshot,kwh_per_won=excluded.kwh_per_won,contributed_kwh=excluded.contributed_kwh,
        finalized=excluded.finalized,finalized_at=excluded.finalized_at,updated_at=pg_catalog.statement_timestamp()
      where not target.finalized
    )
    select count(*)::integer into v_rows from saved_rate;

    if v_rows>0 then
      delete from private.coopco_member_daily_contributions m
      using private.coopco_daily_generation_rates r
      where r.coop_id=v.coop_id and r.local_date=v.day and coalesce(r.total_kwh,0)=0
        and m.coop_id=r.coop_id and m.local_date=r.local_date and not m.finalized;
      v_applied:=v_applied+v_rows;
    end if;
  end loop;
  return v_applied;
end
$$;

create function private.coopco_sync_daily_generation_rates(p_from_date date,p_to_date date)
returns integer language sql set search_path='' as $$
  select private.coopco_refresh_generation_days(p_from_date,p_to_date,null,'refresh',(now() at time zone 'Asia/Seoul')::date)
$$;

create function private.coopco_reconcile_missing_generation_days(p_coop_id uuid,p_from_date date,p_to_date date)
returns integer language sql set search_path='' as $$
  select private.coopco_refresh_generation_days(p_from_date,p_to_date,p_coop_id,'reconcile',(now() at time zone 'Asia/Seoul')::date)
  where p_coop_id is not null
$$;

create function private.coopco_generation(
  p_coop uuid,p_from date,p_to date,p_family boolean,p_organization boolean
) returns table (estimated_kwh numeric,estimated_co2_kg numeric,estimated_trees numeric)
language sql stable set search_path='' as $$
  with k as (
    select round(coalesce(sum(m.contributed_kwh),0),2) as kwh
    from private.coopco_subjects(p_family,p_organization) s
    join private.coopco_member_daily_contributions m on m.coop_id=s.coop_id and m.member_uuid=s.id
      and m.local_date between p_from and p_to
    where s.coop_id=p_coop
  ), c as (
    select kwh,round(kwh*coalesce(p.co2_kg_per_kwh,0.459),2) as kg
    from k join public.coopco_partner_coops p on p.coop_id=p_coop and p.is_enabled
  )
  select kwh,kg,round(kg/6.6,1) from c
$$;

revoke all on function private.coopco_refresh_generation_days(date,date,uuid,text,date),
  private.coopco_sync_daily_generation_rates(date,date),
  private.coopco_reconcile_missing_generation_days(uuid,date,date),
  private.coopco_generation(uuid,date,date,boolean,boolean)
from public,anon,authenticated,service_role;

create or replace function public.coopco_get_my_dashboard(p_include_family boolean,p_include_organization boolean)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with subjects as materialized (select * from private.coopco_subjects(p_include_family,p_include_organization)),
 today as (select (now() at time zone 'Asia/Seoul')::date as day),
 capital as (select * from private.coopco_capital(p_include_family,p_include_organization,null)),
 dividends as materialized (select * from private.coopco_dividends(p_include_family,p_include_organization))
 select coalesce(jsonb_agg(to_jsonb(a) order by a.display_order),'[]'::jsonb) from (
  select p.coop_id,p.display_name,p.portal_origin,p.display_order,c.amount as capital_amount,
    c.amount/nullif(coalesce(p.share_unit_won,(private.member_capital_rules(p.coop_id)->>'unit')::numeric),0) as shares,
    d.amount as dividend_amount,d.fiscal_year as dividend_year,
    points.amount as points,
    gen.estimated_kwh,gen.estimated_co2_kg,gen.estimated_trees,date '2026-09-01' as generation_since_date,
    me.member_number,me.join_date,
    private.coopco_public_schedule(p.coop_id,t.day) as schedule,
    notices.items as notices,
    history.items as capital_history, div_history.items as dividend_history
  from capital c
  join public.coopco_partner_coops p on p.coop_id=c.coop_id
  cross join today t
  cross join lateral private.coopco_generation(p.coop_id,date '2026-09-01',t.day-1,p_include_family,p_include_organization) gen
  left join lateral (
    select coalesce(nullif(btrim(m.member_number::text),''),m.member_id) as member_number,m.join_date
    from private.coopco_roots() root
    join public.coop_members m on m.coop_id=root.coop_id and m.id=root.id
    where m.coop_id=p.coop_id order by m.id limit 1
  ) me on true
  left join lateral (
    select v.fiscal_year,sum(v.net_amount) amount from dividends v
    where v.coop_id=p.coop_id
    group by v.fiscal_year order by v.fiscal_year desc nulls last limit 1
  ) d on true
  cross join lateral (
    select sum(v.change_amount) amount from subjects s
    join public.coop_points v on v.coop_id=s.coop_id and v.member_uid=s.id
    where s.coop_id=p.coop_id
  ) points
  cross join lateral (
    select coalesce(jsonb_agg(to_jsonb(h) order by h.deposit_date desc nulls last),'[]'::jsonb) items
    from (
      select l.deposit_date,l.amount from public.ref_members l
      where l.coop_id=p.coop_id and exists (
        select 1 from subjects s where s.coop_id=l.coop_id and s.member_id=l.member_id
      )
      order by l.deposit_date desc nulls last,l.id desc limit 50
    ) h
  ) history
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('fiscal_year',v.fiscal_year,
      'gross_amount',v.gross_amount,'net_amount',v.net_amount,'paid_at',v.paid_at)
      order by v.fiscal_year desc nulls last,v.paid_at desc nulls last),'[]'::jsonb) items
    from (select * from dividends v where v.coop_id=p.coop_id
      order by v.fiscal_year desc nulls last,v.paid_at desc nulls last limit 50) v
  ) div_history
  cross join lateral (
    select coalesce(jsonb_agg(to_jsonb(n) order by n.published_at desc,n.id),'[]'::jsonb) items
    from (
      select m.id,m.title,m.published_at,m.doc_type,
        (m.requires_sign is true and exists (
          select 1 from subjects s
          join public.coop_officials o on o.coop_id=s.coop_id and o.member_id=s.member_id and o.status='active'
          where s.coop_id=m.coop_id and o.id=any(m.signer_ids)
            and not exists (select 1 from public.doc_signatures f where f.coop_id=s.coop_id and f.minute_id=m.id
              and (f.official_id=o.id or f.member_uuid=s.id))
        )) as pending_signature
      from public.minutes m
      where m.coop_id=p.coop_id and m.status in ('PUBLISHED','CLOSED') and m.visibility in ('PUBLIC','MEMBERS')
        and m.published_at<=now() and (m.doc_type='NOTICE' or m.requires_sign)
      order by pending_signature desc,m.published_at desc,m.id limit 50
    ) n
  ) notices
 ) a;
$$;

create or replace function public.coopco_get_annual_report(p_fiscal_year integer,p_include_family boolean,p_include_organization boolean)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_end date;
  v_start date;
  v_next date;
  v_result jsonb;
begin
  if p_fiscal_year is null or p_fiscal_year<1900 or p_fiscal_year>extract(year from now() at time zone 'Asia/Seoul') then
    raise exception 'COOPCO_INVALID_YEAR' using errcode='22023';
  end if;
  v_start:=make_date(p_fiscal_year,1,1);
  v_end:=least(make_date(p_fiscal_year,12,31),(now() at time zone 'Asia/Seoul')::date);
  v_next:=v_end+1;
  with subjects as materialized (select * from private.coopco_subjects(p_include_family,p_include_organization))
  select coalesce(jsonb_agg(to_jsonb(a) order by a.display_order),'[]'::jsonb) into v_result from (
    select p.coop_id,p.display_name,p.display_order,c.amount as capital_amount,
      (select sum(d.net_amount) from private.coopco_dividends(p_include_family,p_include_organization) d
        where d.coop_id=p.coop_id and d.fiscal_year=p_fiscal_year) as dividend_amount,
      (select count(distinct e.id) from subjects s
       join public.coop_participation_attendees x on x.coop_id=s.coop_id and x.member_id=s.id
       join public.coop_participation_events e on e.coop_id=x.coop_id and e.id=x.event_id
       where s.coop_id=p.coop_id and x.attendance_status='ATTENDED'
         and e.event_type in ('GENERAL_ASSEMBLY','DELEGATE_ASSEMBLY','EDUCATION')
         and e.starts_at>=v_start::timestamp at time zone 'Asia/Seoul'
         and e.starts_at<v_next::timestamp at time zone 'Asia/Seoul') as attended_count,
      (select count(distinct f.id) from subjects s
       join public.doc_signatures f on f.coop_id=s.coop_id and (f.member_uuid=s.id or exists (
         select 1 from public.coop_officials o where o.coop_id=s.coop_id and o.member_id=s.member_id and o.id=f.official_id
       ))
       where s.coop_id=p.coop_id and f.signed_at>=v_start::timestamp at time zone 'Asia/Seoul'
         and f.signed_at<v_next::timestamp at time zone 'Asia/Seoul') as signed_count,
      k.estimated_kwh,k.estimated_co2_kg,k.estimated_trees,date '2026-09-01' as generation_since_date
    from private.coopco_capital(p_include_family,p_include_organization,v_end) c
    join public.coopco_partner_coops p on p.coop_id=c.coop_id
    cross join lateral private.coopco_generation(p.coop_id,greatest(v_start,date '2026-09-01'),
      least(v_end,(now() at time zone 'Asia/Seoul')::date-1),p_include_family,p_include_organization) k
  ) a;
  return v_result;
end;
$$;

-- Daily run after the monitoring providers' morning imports, using KST date bounds.
select private.coopco_sync_daily_generation_rates(date '2026-09-01',(now() at time zone 'Asia/Seoul')::date-1)
where (now() at time zone 'Asia/Seoul')::date > date '2026-09-01';

select cron.schedule('coopco-daily-generation-v1','28 0 * * *',$job$
  select private.coopco_sync_daily_generation_rates(
    (now() at time zone 'Asia/Seoul')::date-7,(now() at time zone 'Asia/Seoul')::date-1);
$job$);
