\set ON_ERROR_STOP on
begin;
set local timezone to 'America/Los_Angeles';
create function pg_temp.actor(n int) returns uuid language plpgsql as $$
declare u uuid:=('00000000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;
begin
  perform set_config('jwt.uid',u::text,true);
  perform set_config('jwt.sid',replace(u::text,'00000000-','aaaaaaaa-'),true);
  return u;
end $$;
grant execute on function pg_temp.actor(integer) to authenticated;
do $$ begin
  assert not has_function_privilege('anon','public.coopco_save_my_personal_record_v2(uuid,uuid,timestamptz,text,bigint,date,jsonb)','execute');
  assert not has_function_privilege('authenticated','private.coopco_save_personal_record(uuid,uuid,timestamptz,text,bigint,date,jsonb)','execute');
  assert not has_table_privilege('authenticated','private.coopco_personal_coop_records','select');
end $$;
set local role authenticated;
do $test$
declare
  a uuid:=pg_temp.actor(2); b uuid;
  r jsonb; d date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
  id1 uuid:='dddddddd-0000-4000-a000-000000000001'; id2 uuid:='dddddddd-0000-4000-a000-000000000002';
  data jsonb:='[{"fiscal_year":2024,"amount":1800},{"fiscal_year":2025,"amount":2500}]'; invalid jsonb;
begin
  r:=public.coopco_save_my_personal_record_v2(a,id1,null,'합성 조합',1234,null,data);
  assert (r->>'as_of_date')::date=d,'official date follows Seoul, independent of SQL timezone';
  assert r->'dividends'='[{"fiscal_year":2025,"amount":2500},{"fiscal_year":2024,"amount":1800}]';
  assert not(r?'user_id');
  assert public.coopco_save_my_personal_record_v2(a,id1,null,'합성 조합',1234,null,r->'dividends')=r;
  r:=public.coopco_save_my_personal_record(a,id2,null,'구버전 기록',80,null,date '2000-01-01');
  assert (r->>'as_of_date')::date=d;
  assert r->'dividends'='[]';
  for invalid in select value from jsonb_array_elements('[
    null, {}, [{"fiscal_year":2025}], [{"amount":20}], [{"fiscal_year":2025,"amount":-10}],
    [{"fiscal_year":2025,"amount":1.25}], [{"fiscal_year":2025,"amount":"20"}],
    [{"fiscal_year":2025,"amount":2000000000000}], [{"fiscal_year":2200,"amount":200}],
    [{"fiscal_year":2025,"amount":1},{"fiscal_year":2025,"amount":2}]]') loop
    begin perform public.coopco_save_my_personal_record_v2(a,gen_random_uuid(),null,'가상',100,null,invalid);
      raise exception 'invalid dividend accepted';exception when invalid_parameter_value then
        assert sqlerrm='COOPCO_INVALID_PERSONAL_DIVIDENDS';end;
  end loop;
  assert jsonb_array_length(public.coopco_list_my_personal_records(a))=2;
  b:=pg_temp.actor(3);
  assert public.coopco_list_my_personal_records(b)='[]';
  begin perform public.coopco_save_my_personal_record_v2(a,id1,null,'합성 조합',1234,null,data);
    raise exception 'cross-account';exception when insufficient_privilege then null;end;
end $test$;
reset role;
-- Simulate a record saved yesterday without changing the DB clock or the deployed function.
update private.coopco_personal_coop_records set as_of_date=(clock_timestamp() at time zone 'Asia/Seoul')::date-1
  where id='dddddddd-0000-4000-a000-000000000001';
set local role authenticated;
do $test$
declare a uuid:=pg_temp.actor(2); r jsonb; old_date date; id1 uuid:='dddddddd-0000-4000-a000-000000000001';
begin
  r:=public.coopco_save_my_personal_record_v2(a,id1,null,'합성 조합',1234,null,
    '[{"fiscal_year":2024,"amount":1800},{"fiscal_year":2025,"amount":2500}]');
  old_date:=(r->>'as_of_date')::date;
  assert old_date=(clock_timestamp() at time zone 'Asia/Seoul')::date-1,'creation retry must keep the saved day';
  r:=public.coopco_save_my_personal_record_v2(a,id1,(r->>'updated_at')::timestamptz,'이름 수정',1234,null,
    '[{"fiscal_year":2025,"amount":3000}]');
  assert (r->>'as_of_date')::date=old_date,'dividend/name change is not a capital change';
  assert r->'dividends'='[{"fiscal_year":2025,"amount":3000}]';
  r:=public.coopco_save_my_personal_record(a,id1,(r->>'updated_at')::timestamptz,'이름 수정',4321,null,date '2000-01-01');
  assert (r->>'as_of_date')::date=(clock_timestamp() at time zone 'Asia/Seoul')::date;
  assert r->'dividends'='[{"fiscal_year":2025,"amount":3000}]','old client must not erase dividends';
  r:=public.coopco_save_my_personal_record_v2(a,id1,(r->>'updated_at')::timestamptz,'이름 수정',4321,null,'[]');
  assert r->'dividends'='[]';
  assert public.coopco_delete_my_personal_record(a,id1,(r->>'updated_at')::timestamptz);
end $test$;
rollback;
select 'Seoul dates; personal dividend entry, privacy, compatibility and deletion passed';
