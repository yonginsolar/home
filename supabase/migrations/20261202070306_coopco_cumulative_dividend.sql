-- Add a full-history net dividend total without changing scope, latest amount,
-- history pagination, annual reporting, or the existing RPC grants.
create or replace function public.coopco_get_my_dashboard(p_include_family boolean,p_include_organization boolean)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with subjects as materialized (select * from private.coopco_subjects(p_include_family,p_include_organization)),
 today as (select (now() at time zone 'Asia/Seoul')::date as day),
 capital as (select * from private.coopco_capital(p_include_family,p_include_organization,null)),
 dividends as materialized (select * from private.coopco_dividends_with_breakdown(p_include_family,p_include_organization))
 select coalesce(jsonb_agg(to_jsonb(a) order by a.display_order),'[]'::jsonb) from (
  select p.coop_id,p.display_name,p.portal_origin,p.display_order,c.amount as capital_amount,
    c.amount/nullif(coalesce(p.share_unit_won,(private.member_capital_rules(p.coop_id)->>'unit')::numeric),0) as shares,
    d.amount as dividend_amount,d.fiscal_year as dividend_year,
    coalesce(d.cumulative_amount,0)::text as cumulative_dividend_amount,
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
    select v.fiscal_year,sum(v.net_amount) amount,sum(sum(v.net_amount)) over () cumulative_amount
    from dividends v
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
      'gross_amount',v.gross_amount,'net_amount',v.net_amount,'paid_at',v.paid_at,
      'capital_dividend_gross',v.capital_dividend_gross,'usage_dividend_gross',v.usage_dividend_gross)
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
notify pgrst,'reload schema';
