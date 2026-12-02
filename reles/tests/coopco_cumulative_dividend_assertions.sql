\set ON_ERROR_STOP on
insert into public.coop_dividends
select '10000000-0000-0000-0000-000000000001','M',y,make_date(y+1,6,1),2,1,1,10,2,0
from generate_series(1950,2004) y;
-- The preceding fixture starts without the initial production RPC ACL.
revoke all on function public.coopco_get_my_dashboard(boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.coopco_get_my_dashboard(boolean,boolean) to authenticated;
select set_config('test.actor','11000000-0000-0000-0000-000000000001',false);
create temp table before_rpc as
select f,o,public.coopco_get_my_dashboard(f,o) as dashboard,public.coopco_get_annual_report(2025,f,o) as annual
from (values (false,false),(true,false),(false,true),(true,true)) plan(f,o);
\i :migration
do $assertions$
declare prior record; result jsonb; old_shape jsonb; cumulative numeric;
begin
  for prior in select * from before_rpc loop
    result:=public.coopco_get_my_dashboard(prior.f,prior.o);
    select jsonb_agg(x-'cumulative_dividend_amount' order by n) into old_shape
    from jsonb_array_elements(result) with ordinality t(x,n);
    assert old_shape=prior.dashboard,'the new field must be the only dashboard change';
    assert public.coopco_get_annual_report(2025,prior.f,prior.o)=prior.annual,'year filter must remain unchanged';
    cumulative:=(result->0->>'cumulative_dividend_amount')::numeric;
    assert cumulative=1045+case when prior.f then 130 else 0 end+case when prior.o then 350 else 0 end;
    assert jsonb_array_length(result->0->'dividend_history')=50;
    assert cumulative>(select sum((x->>'net_amount')::numeric) from jsonb_array_elements(result->0->'dividend_history') x);
  end loop;
  perform set_config('test.actor','22000000-0000-0000-0000-000000000001',false);
  assert (public.coopco_get_my_dashboard(true,true)->0->>'cumulative_dividend_amount')::numeric=800;
  assert not has_function_privilege('anon','public.coopco_get_my_dashboard(boolean,boolean)','EXECUTE');
  assert has_function_privilege('authenticated','public.coopco_get_my_dashboard(boolean,boolean)','EXECUTE');
  assert not has_function_privilege('service_role','public.coopco_get_my_dashboard(boolean,boolean)','EXECUTE');
end $assertions$;
select 'PASS: full-history net total beyond 50, both scopes, no draft/hidden/other-tenant dividends, unchanged annual RPC and ACL';
