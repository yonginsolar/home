\set ON_ERROR_STOP on
begin;
create or replace function auth.jwt() returns jsonb language sql stable as $$
 select jsonb_build_object('session_id',nullif(current_setting('test.session',true),''))
$$;
create function pg_temp.uid(n integer) returns uuid language sql as $$
 select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.sid(n integer) returns uuid language sql as $$
 select ('20000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.actor(n integer) returns void language plpgsql as $$
begin
 perform set_config('test.actor', pg_temp.uid(n)::text,true);
 perform set_config('test.session', pg_temp.sid(n)::text,true);
end $$;
create function pg_temp.phone(s text) returns bytea language sql as $$
 select extensions.hmac(extensions.digest(s,'sha256'),decode(repeat('01',32),'hex'),'sha256')
$$;
create function pg_temp.admin(p_action text,p_data jsonb) returns jsonb language sql as $$
 select public.coopco_external_upload_internal(pg_temp.uid(1),pg_temp.sid(1),'cc000000-0000-4000-8000-000000000001',
  p_action,p_data,repeat('01',32))
$$;
create function pg_temp.preview(p_mode text) returns jsonb language sql as $$
 select pg_temp.admin('preview',jsonb_build_object('upload_mode',p_mode,'rows',jsonb_build_array(jsonb_build_object(
 'row_index',2,'phone_key',encode(pg_temp.phone('01090000002'),'hex'),
 'name_key',encode(private.coopco_p3_name_key((select m.name from public.coop_members m where m.auth_user_id=pg_temp.uid(2)),
  decode(repeat('01',32),'hex')),'hex')))))
$$;
create function pg_temp.payload(p_preview jsonb,p_mode text,p_values jsonb,p_day date) returns jsonb language sql as $$
 select jsonb_build_object('preview_id',p_preview->'preview_id','base_batch_id',p_preview->'base_batch_id',
 'upload_mode',p_mode,'as_of_date',p_day,'unmatched_discarded_count',0,'missing_existing_policy','keep',
 'exact_items',jsonb_build_array(jsonb_build_object('row_index',2,'token',p_preview->'rows'->0->>'opaque_match_token')||p_values),
 'partial_requests','[]'::jsonb)
$$;
insert into auth.sessions(id,user_id) select pg_temp.sid(n),pg_temp.uid(n) from generate_series(1,4) n;
update private.coopco_external_launch set enabled=true,phone_otp_enabled=true;
select pg_temp.actor(1);
set local test.role='platform';
insert into public.coopco_external_coops(id,coop_code,coop_name,is_active,coop_legal_type)
 values('cc000000-0000-4000-8000-000000000001','funding-fixture','합성 사회적협동조합',true,'social');
insert into public.coopco_external_coop_admins(external_coop_id,user_id)
 values('cc000000-0000-4000-8000-000000000001',pg_temp.uid(1));
insert into private.coopco_verified_phones(user_id,phone_key,phone_last4)
 values(pg_temp.uid(2),pg_temp.phone('01090000002'),'0002');
select pg_temp.actor(2);
select public.coopco_save_external_coop_consents(array['cc000000-0000-4000-8000-000000000001']::uuid[]);
do $$
declare p jsonb; original uuid; latest uuid; v jsonb; rec jsonb; first jsonb;
 d date:=private.coop_funding_kst_date(); y integer:=extract(year from d)::int;
begin
 p:=pg_temp.preview('summary');
 assert p->'rows'->0->>'status'='exact',p::text;
 original:=(pg_temp.admin('commit',pg_temp.payload(p,'summary','{"capital_amount":"54000"}',d))->>'batch_id')::uuid;
 assert original is not null;
 v:='{"funding_items":[{"row_no":2,"product_name":"같은 합성 펀드","remaining_principal":"300000","annual_rate_pct":"3.5","maturity_date":"2030-01-01"},{"row_no":3,"product_name":"같은 합성 펀드","remaining_principal":"100000","annual_rate_pct":"4.5","maturity_date":"2030-01-01"}]}';
 p:=pg_temp.preview('funding');
 begin
   assert pg_temp.admin('commit',pg_temp.payload(p,'summary','{"capital_amount":"1"}',d))->>'ok'='false',
    'mode mixing permitted';
 exception when insufficient_privilege or serialization_failure then null;
 end;
 first:=pg_temp.admin('commit',pg_temp.payload(p,'funding',v,d));
 assert (first->>'ok')::boolean,first::text;
 rec:=public.coopco_get_my_external_snapshots()->0;
 assert (rec->>'capital_amount')::numeric=54000,rec::text;
 assert rec->>'funding_balance'='400000' and rec->>'active_funding_count'='2',rec::text;
 assert jsonb_array_length(rec->'funding_contracts')=2, rec::text;
 assert rec->>'funding_interest_net' is null and rec->'funding_contracts'->0->>'cumulative_interest_net' is null,rec::text;
 assert not (rec->'funding_contracts'->0 ? 'next_payment'),rec::text;
 rec:=public.coopco_get_my_external_snapshots(y-1)->0;
 assert rec->>'funding_balance' is null and rec->>'funding_interest_net' is null,rec::text;
 v:=jsonb_set(jsonb_set(jsonb_set(v,'{funding_items,0,cumulative_interest_net}','"12000"'),
   '{funding_items,0,fiscal_year_interest_net}','"3500"'),'{funding_items,0,interest_fiscal_year}',to_jsonb(y));
 p:=pg_temp.preview('funding');
 assert (p->>'base_batch_id')::uuid=(first->>'batch_id')::uuid,p::text;
 latest:=(pg_temp.admin('commit',pg_temp.payload(p,'funding',v,d))->>'batch_id')::uuid;
 assert latest is not null and latest<>(first->>'batch_id')::uuid;
 assert (select count(*) from public.coopco_external_funding_items where batch_id=latest)=2;
 assert (select status from public.coopco_external_upload_batches where id=original)='active';
 rec:=public.coopco_get_my_external_snapshots()->0;
 assert rec->>'funding_interest_net'='12000',rec::text;
 rec:=public.coopco_get_my_external_snapshots(y)->0;
 assert rec->>'funding_interest_net'='3500',rec::text;
 perform pg_temp.actor(4);
 begin
   assert public.coopco_get_my_external_snapshots()='[]';
 exception when insufficient_privilege then null;
 end;
 assert pg_temp.admin('rollback',jsonb_build_object('batch_id',latest))->>'ok'='true';
 perform pg_temp.actor(2);
 assert public.coopco_get_my_external_snapshots()->0->>'funding_interest_net' is null;
end $$;
rollback;
\echo PASS external funding batch isolation, two contracts, idempotent replacement, null history, paid year and rollback
