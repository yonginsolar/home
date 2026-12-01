select set_config('test.actor','11000000-0000-0000-0000-000000000001',false);
do $$
declare h uuid:='10000000-0000-0000-0000-000000000001'; y uuid:='20000000-0000-0000-0000-000000000001';
begin
  if (select total_kwh from private.coopco_daily_generation_rates where coop_id=h and local_date='2026-09-01') is distinct from 60 then
    raise exception 'commissioning or participation weights failed'; end if;
  if (select data_status from private.coopco_daily_generation_rates where coop_id=h and local_date='2026-09-02') is distinct from 'incomplete_missing_source' then
    raise exception 'missing source was confirmed'; end if;
  if exists (select 1 from private.coopco_member_daily_contributions where coop_id=y) or exists
    (select 1 from private.coopco_daily_generation_rates where coop_id=y and data_status<>'zero_confirmed') then
    raise exception 'no-plant cooperative failed'; end if;
  if (select contributed_kwh from private.coopco_member_daily_contributions where coop_id=h and member_uuid=current_setting('test.actor')::uuid
    and local_date='2026-09-01' and finalized and capital_snapshot=100) is distinct from 30 then raise exception 'initial snapshot failed'; end if;
  if (select estimated_kwh from private.coopco_generation(h,'2026-09-01','2026-09-01',true,true)) is distinct from 60 then
    raise exception 'family and organization scope failed'; end if;
  if (select estimated_kwh from private.coopco_generation(y,'2026-09-01','2026-09-01',true,true)) is distinct from 0 then
    raise exception 'cross-tenant data'; end if;
  update public.ref_members set amount=120,deposit_date='2026-09-02' where coop_id=h and member_id='M';
  insert into public.ref_members(coop_id,member_id,amount,deposit_date) values (h,'NEW',200,'2026-09-02'),(h,'M',-20,'2026-09-03');
  perform private.coopco_refresh_generation_days('2026-09-01','2026-09-02',h,'refresh','2026-12-01');
  if (select estimated_kwh from private.coopco_generation(h,'2026-09-01','2026-09-01',false,false)) is distinct from 30 then
    raise exception 'finalized snapshot changed on correction'; end if;
  update public.power_monitor_plants set is_active=false where id='51000000-0000-0000-0000-000000000002';
  perform private.coopco_refresh_generation_days('2026-09-01','2026-09-02',h,'reconcile','2026-12-01');
  if (select finalized from private.coopco_daily_generation_rates where coop_id=h and local_date='2026-09-02') then
    raise exception 'hiding a plant finalized missing records'; end if;
  update public.power_monitor_plants set is_active=true where id='51000000-0000-0000-0000-000000000002';
  insert into public.power_monitor_daily_generation values
    ('51000000-0000-0000-0000-000000000002','2026-09-02',40),
    ('51000000-0000-0000-0000-000000000001','2026-12-31',40),
    ('51000000-0000-0000-0000-000000000002','2026-12-31',40),
    ('51000000-0000-0000-0000-000000000001','2027-01-01',20),
    ('51000000-0000-0000-0000-000000000002','2027-01-01',20);
  perform private.coopco_refresh_generation_days('2026-09-01','2026-09-02',h,'reconcile','2026-12-01');
  if (select contributed_kwh from private.coopco_member_daily_contributions where coop_id=h and member_uuid=current_setting('test.actor')::uuid
    and local_date='2026-09-02' and finalized and capital_snapshot=120) is distinct from 17.1429 then
    raise exception 'late reconciliation or day-specific capital failed'; end if;
  perform private.coopco_refresh_generation_days('2026-12-31','2027-01-01',h,'refresh','2027-01-09');
  if (select capital_snapshot from private.coopco_member_daily_contributions where coop_id=h and member_uuid=current_setting('test.actor')::uuid
    and local_date='2027-01-01' and finalized) is distinct from 100 then raise exception 'capital reduction not reflected'; end if;
  if (select sum(contributed_kwh) from private.coopco_member_daily_contributions where coop_id=h and member_uuid=current_setting('test.actor')::uuid)
    is distinct from (select sum(amt) from (
      select sum(contributed_kwh) amt from private.coopco_member_daily_contributions where coop_id=h and member_uuid=current_setting('test.actor')::uuid
      group by extract(year from local_date)) x)
  then raise exception 'raw cross-year split failure';end if;
  if (select estimated_kwh from private.coopco_generation(h,'2026-01-01','2026-12-31',true,true)) =
     (select estimated_kwh from private.coopco_generation(h,'2027-01-01','2027-12-31',true,true)) then
    raise exception 'year boundaries mixed'; end if;
  if has_table_privilege('authenticated','private.coopco_member_daily_contributions','SELECT')
    or has_function_privilege('anon','private.coopco_generation(uuid,date,date,boolean,boolean)','EXECUTE') then
    raise exception 'private member contributions accessible';end if;
end $$;
select 'daily coverage, sealed source, release boundary, two scopes and private ACL passed' as result;
