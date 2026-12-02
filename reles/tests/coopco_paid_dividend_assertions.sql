\set ON_ERROR_STOP on
select set_config('test.actor','11000000-0000-0000-0000-000000000001',false);
update public.coop_dividend_batches set status='PAYMENT_READY' where status='DRAFT';
update public.coop_dividend_batches set member_visible_at=now()-interval '1 day' where status='FINALIZED';
update public.coop_dividend_batch_items set paid_at=now()+interval '1 day'
  where batch_id='55000000-0000-0000-0000-000000000003';
create temp table last_readings as
select public.coopco_get_my_dashboard(true,true) as dashboard,public.coopco_get_annual_report(2025,true,true) as annual;
\i :migration
do $test$
declare result jsonb; prior record; legacy jsonb;
begin
  select * into prior from last_readings;
  result:=public.coopco_get_my_dashboard(true,true);
  assert (result->0->>'cumulative_dividend_amount')::numeric=1470,'unpaid and future payouts excluded';
  assert (public.coopco_get_my_dashboard(false,false)->0->>'cumulative_dividend_amount')::numeric=990,'self only';
  select jsonb_agg(x-'cumulative_dividend_amount' order by n) into legacy from jsonb_array_elements(result) with ordinality t(x,n);
  assert legacy=(select jsonb_agg(x-'cumulative_dividend_amount' order by n)
    from jsonb_array_elements(prior.dashboard) with ordinality t(x,n));
  assert public.coopco_get_annual_report(2025,true,true)=prior.annual;
  update public.coop_dividend_batch_items set paid_at=now()
    where batch_id='55000000-0000-0000-0000-000000000002';
  assert (public.coopco_get_my_dashboard(false,false)->0->>'cumulative_dividend_amount')::numeric=8790;
  perform set_config('test.actor','22000000-0000-0000-0000-000000000001',false);
  assert (public.coopco_get_my_dashboard(true,true)->0->>'cumulative_dividend_amount')::numeric=800;
end $test$;
select 'PASS: payout-dated rows only; future/unpaid excluded; scope, latest/history and fiscal report preserved';
