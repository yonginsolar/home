\set ON_ERROR_STOP on
select set_config('test.actor','11000000-0000-0000-0000-000000000001',false);
create temp table baseline as
select f,o,public.coopco_get_my_dashboard(f,o) as dashboard,public.coopco_get_annual_report(2025,f,o) as annual
from (values (false,false),(true,false),(false,true),(true,true)) plan(f,o);
\i :migration
do $test$
declare j jsonb; stripped jsonb; d jsonb; b record;
begin
  assert not has_function_privilege('anon','private.coopco_dividends_with_breakdown(boolean,boolean)','execute');
  assert not has_function_privilege('authenticated','private.coopco_dividends_with_breakdown(boolean,boolean)','execute');
  assert not has_function_privilege('service_role','private.coopco_dividends_with_breakdown(boolean,boolean)','execute');
  for b in select * from baseline loop
    j:=public.coopco_get_my_dashboard(b.f,b.o);
    select jsonb_agg(jsonb_set(c,'{dividend_history}',(select
      coalesce(jsonb_agg(x-ARRAY['capital_dividend_gross','usage_dividend_gross'] order by k),'[]'::jsonb)
      from jsonb_array_elements(c->'dividend_history') with ordinality rows(x,k))) order by i)
    into stripped from jsonb_array_elements(j) with ordinality coops(c,i);
    assert stripped=b.dashboard,'existing dashboard totals or data changed';
    assert public.coopco_get_annual_report(2025,b.f,b.o)=b.annual,'annual report must remain unchanged';
  end loop;
  j:=public.coopco_get_my_dashboard(false,false)->0;
  d:=j->'dividend_history';
  assert jsonb_array_length(d)=2,'draft, unpublished, family and other cooperative data omitted';
  assert d @> '[{"fiscal_year":2023,"net_amount":90,"capital_dividend_gross":60,"usage_dividend_gross":40}]';
  assert d @> '[{"fiscal_year":2025,"net_amount":900,"capital_dividend_gross":400,"usage_dividend_gross":600}]';
  assert (j->>'points')::numeric=54321 and (j->>'dividend_amount')::numeric=900;
  assert d::text !~ '54321|5200|3800';
  d:=public.coopco_get_my_dashboard(true,true)->0->'dividend_history';
  assert d @> '[{"fiscal_year":2024,"capital_dividend_gross":null,"usage_dividend_gross":null}]';
  assert d @> '[{"fiscal_year":2025,"net_amount":350,"capital_dividend_gross":400,"usage_dividend_gross":0}]';
  perform set_config('test.actor','22000000-0000-0000-0000-000000000001',false);
  d:=public.coopco_get_my_dashboard(true,true)->0->'dividend_history';
  assert jsonb_array_length(d)=1 and d @> '[{"fiscal_year":2021,"net_amount":800,"usage_dividend_gross":350}]';
end $test$;
select 'official detail split, no points, unchanged totals and cooperative isolation passed';
