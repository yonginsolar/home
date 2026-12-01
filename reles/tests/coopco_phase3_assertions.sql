\set ON_ERROR_STOP on
begin;
create function pg_temp.uid(i int) returns uuid language sql as $$
  select ('00000000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.sid(i int) returns uuid language sql as $$
  select replace(pg_temp.uid(i)::text,'00000000-','aaaaaaaa-')::uuid
$$;
create function pg_temp.actor(i int) returns void language plpgsql as $$
begin perform set_config('jwt.uid',pg_temp.uid(i)::text,true);perform set_config('jwt.sid',pg_temp.sid(i)::text,true);end
$$;
create function pg_temp.coop(i int) returns uuid language sql as $$
  select ('cccccccc-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.key(s text) returns bytea language sql as $$
  select extensions.hmac(extensions.digest(s,'sha256'),decode(repeat('01',32),'hex'),'sha256')
$$;
create function pg_temp.row_key(p_row int,p_phone text,p_name text) returns jsonb language sql as $$
  select jsonb_build_object('row_index',p_row,'phone_key',encode(pg_temp.key(p_phone),'hex'),
    'name_key',encode(private.coopco_p3_name_key(p_name,decode(repeat('01',32),'hex')),'hex'))
$$;
create function pg_temp.admin(p_operation text,p_body jsonb,p_admin int default 1,p_coop int default 1)
returns jsonb language sql as $$
  select public.coopco_external_upload_internal(pg_temp.uid(p_admin),pg_temp.sid(p_admin),pg_temp.coop(p_coop),
    p_operation,p_body,repeat('01',32))
$$;
create function pg_temp.row_data(p_preview jsonb,p_idx int,p_values jsonb) returns jsonb language sql as $$
  select jsonb_build_object('token',r->>'opaque_match_token','row_index',p_idx)||p_values
  from jsonb_array_elements(p_preview->'rows') r where (r->>'row_index')::int=p_idx
$$;
create function pg_temp.payload(p_preview jsonb,p_exact jsonb,p_partial jsonb default '[]',p_mode text default 'summary',p_scope text default null)
returns jsonb language sql as $$
  select jsonb_build_object('preview_id',p_preview->'preview_id','base_batch_id',p_preview->'base_batch_id',
   'upload_mode',p_mode,'ledger_scope',p_scope,'as_of_date','2026-11-30','unmatched_discarded_count',50,
   'missing_existing_policy','keep','exact_items',p_exact,'partial_requests',p_partial)
$$;
insert into public.coopco_external_coops(id,coop_code,coop_name,is_active) values
  (pg_temp.coop(1),'fixture-coop','가상 외부 협동조합',true),(pg_temp.coop(2),'other-fixture','다른 가상 외부 협동조합',true);
insert into public.coopco_external_coop_admins(external_coop_id,user_id) values(pg_temp.coop(1),pg_temp.uid(1)),(pg_temp.coop(2),pg_temp.uid(8));
do $$ begin
  perform pg_temp.actor(1);
  assert public.coopco_list_admin_external_coops()='[]'::jsonb,'disabled list';
  assert public.coopco_discover_external_coops()='[]'::jsonb,'disabled discovery';
  assert public.coopco_get_my_external_snapshots()='[]'::jsonb,'disabled financial reads';
  assert (public.coopco_phone_otp_internal(pg_temp.uid(2),pg_temp.sid(2),'reserve','{}')->>'code')='PHONE_OTP_NOT_ENABLED';
  assert not has_function_privilege('authenticated','public.coopco_external_upload_internal(uuid,uuid,uuid,text,jsonb,text)','execute');
  assert not has_function_privilege('anon','public.coopco_list_pending_external_confirmations()','execute');
  assert not has_table_privilege('authenticated','public.coopco_external_member_confirmations','select');
  assert not has_table_privilege('service_role','private.coopco_verified_phones','select');
end $$;
update private.coopco_external_launch set enabled=true,phone_otp_enabled=true;
insert into private.coopco_verified_phones(user_id,phone_key,phone_last4)
  select pg_temp.uid(i),pg_temp.key('010900000'||lpad((case when i=6 then 5 else i end)::text,2,'0')),
    lpad((case when i=6 then 5 else i end)::text,4,'0') from unnest(array[2,3,4,5,6,9,10]) i;
do $$ declare i int;begin
  foreach i in array array[2,3,4,5,6,9,10] loop
    perform pg_temp.actor(i);
    perform public.coopco_save_external_coop_consents(array[pg_temp.coop(1)]);
  end loop;
end $$;

do $tests$
declare p jsonb; d jsonb; d2 jsonb; safe jsonb; r jsonb; a jsonb; b jsonb;
  c3 uuid; c4 uuid; v3 text; v4 text; i int; op text; o jsonb; ch uuid; ch2 uuid;
  h text:=repeat('a3',32); h2 text:=repeat('b7',32); req jsonb; n int;
begin
  foreach op in array array['preview','commit','rollback'] loop
    begin perform pg_temp.admin(op,'{}',2);raise exception 'ordinary user write';exception when insufficient_privilege then null;end;
    begin perform pg_temp.admin(op,'{}',8);raise exception 'different cooperative';exception when insufficient_privilege then null;end;
  end loop;
  perform pg_temp.actor(1);
  assert jsonb_array_length(public.coopco_list_admin_external_coops())=1;
  p:=pg_temp.admin('preview',jsonb_build_object('rows',jsonb_build_array(
    pg_temp.row_key(2,'01090000002','정상 일치'),pg_temp.row_key(3,'01099999999','이름 일치'),
    pg_temp.row_key(4,'01090000004','다른 사람'),pg_temp.row_key(5,'01090000005','공용 하나'),pg_temp.row_key(6,'01000001234','미인증'),
    pg_temp.row_key(7,'01090000009','합성9'),pg_temp.row_key(8,'01090000010','합성10'))
      ||(select jsonb_agg(pg_temp.row_key(k,'01000000000','다른파일행')) from generate_series(9,58) k)));
  assert p->'rows'->0->>'status'='exact',p::text;
  assert p->'rows'->1->>'status'='partial_name_only',p::text;
  assert p->'rows'->2->>'status'='partial_phone_only',p::text;
  assert p->'rows'->3->>'status'='shared_phone_conflict' and not (p->'rows'->3 ? 'opaque_match_token');
  assert (select count(*) from jsonb_array_elements(p->'rows') x where x->>'status'='unmatched')=51;
  assert p::text !~ '01090000002|정상 일치|@|합성9|미인증';
  select count(*) into n from private.coopco_external_preview_tokens where preview_id=(p->>'preview_id')::uuid;
  assert n=5,'no unmatched persisted';
  d:=pg_temp.row_data(p,2,'{"capital_amount":"1234","shares":"3.5","latest_dividend_amount":"125","dividend_fiscal_year":2025,"estimated_kwh":"2.25","generation_fiscal_year":2026,"admin_edited":true}');
  a:=pg_temp.row_data(p,3,'{"capital_amount":"4444"}'); b:=pg_temp.row_data(p,4,'{"capital_amount":"5666"}');
  begin perform pg_temp.admin('commit',pg_temp.payload(p,jsonb_build_array(a)));
    raise exception 'partial promoted by admin';exception when insufficient_privilege then null;end;
  -- A later consent with a shared number invalidates an exact token before financial activation.
  update private.coopco_verified_phones set phone_key=pg_temp.key('01090000002') where user_id=pg_temp.uid(6);
  begin perform pg_temp.admin('commit',pg_temp.payload(p,jsonb_build_array(d)));
    raise exception 'stale token shared';exception when insufficient_privilege then null;end;
  update private.coopco_verified_phones set phone_key=pg_temp.key('01090000005') where user_id=pg_temp.uid(6);
  d2:=pg_temp.row_data(p,7,'{"capital_amount":"10","latest_dividend_amount":"7","estimated_kwh":"9"}');
  r:=pg_temp.admin('commit',pg_temp.payload(p,jsonb_build_array(d,d2),jsonb_build_array(a,b)));
  assert (r->>'ok')::boolean,r::text;
  assert jsonb_array_length(r->'confirmation_codes')=2;
  select id into c3 from public.coopco_external_member_confirmations where user_id=pg_temp.uid(3);
  select id into c4 from public.coopco_external_member_confirmations where user_id=pg_temp.uid(4);
  v3:=r->'confirmation_codes'->0->>'code'; v4:=r->'confirmation_codes'->1->>'code';
  assert v3~'^[a-f0-9]{24}$' and v3<>v4;
  assert (select count(*) from public.coopco_external_member_snapshots)=2,'unchecked exact and partial not financial';
  perform pg_temp.actor(3);
  safe:=public.coopco_list_pending_external_confirmations()->0;
  assert safe->>'coop_name'='가상 외부 협동조합' and not (safe ?| array['amounts','as_of_date','capital_amount','pending_ledger_items']),safe::text;
  assert public.coopco_get_my_external_snapshots()='[]';
  begin perform public.coopco_respond_external_confirmation(c3,true);raise exception 'code-less acceptance';exception when insufficient_privilege then null;end;
  assert not (public.coopco_verify_external_confirmation_code(c4,v4)->>'ok')::boolean;
  assert (public.coopco_verify_external_confirmation_code(c3,v3)->'amounts'->>'capital_amount')::numeric=4444;
  assert not (public.coopco_verify_external_confirmation_code(c3,v3)->>'ok')::boolean,'replay';
  assert (public.coopco_list_pending_external_confirmations()->0->'amounts'->>'capital_amount')::numeric=4444;
  assert (public.coopco_respond_external_confirmation(c3,true)->>'ok')::boolean;
  assert public.coopco_get_my_external_snapshots()->0->>'match_type'='member_confirmed';
  assert public.coopco_list_pending_external_confirmations()='[]';
  perform pg_temp.actor(4);
  update public.coopco_external_member_confirmations set expires_at=clock_timestamp()-interval '1 second' where id=c4;
  assert not (public.coopco_verify_external_confirmation_code(c4,v4)->>'ok')::boolean;
  assert public.coopco_list_pending_external_confirmations()='[]';
  update public.coopco_external_member_confirmations set expires_at=clock_timestamp()+interval '14 days' where id=c4;
  for i in 1..5 loop
    assert not (public.coopco_verify_external_confirmation_code(c4,repeat('f',24))->>'ok')::boolean;
  end loop;
  assert (public.coopco_list_pending_external_confirmations()->0->>'locked')::boolean;
  assert not (public.coopco_verify_external_confirmation_code(c4,v4)->>'ok')::boolean;
  assert (public.coopco_respond_external_confirmation(c4,false)->>'ok')::boolean;
  assert public.coopco_get_my_external_snapshots()='[]';
  perform pg_temp.actor(2);
  assert (public.coopco_get_my_external_snapshots(2025)->0->>'dividend_amount')::numeric=125;
  assert public.coopco_get_my_external_snapshots(2025)->0->>'capital_amount' is null;
  assert public.coopco_get_my_external_snapshots(2026)->0->>'dividend_amount' is null;
  assert (public.coopco_get_my_external_snapshots(2026)->0->>'estimated_kwh')::numeric=2.25;
  assert (public.coopco_get_my_external_snapshots()->0->>'capital_amount')::numeric=1234;
  perform pg_temp.actor(9);
  assert public.coopco_get_my_external_snapshots(2025)='[]';
  assert public.coopco_get_my_external_snapshots(2026)->0->>'dividend_amount' is null;
  assert public.coopco_get_my_external_snapshots(2026)->0->>'estimated_kwh' is null;
  assert (public.coopco_get_my_external_snapshots()->0->>'dividend_amount')::numeric=7;
  p:=pg_temp.admin('preview',jsonb_build_object('rows',jsonb_build_array(pg_temp.row_key(2,'01090000002','정상 일치'),
    pg_temp.row_key(4,'01090000004','다른 사람'))));
  a:=pg_temp.row_data(p,2,'{"ledger_items":[{"tx_date":"2026-11-01","category":"출자","amount":"200"},
    {"tx_date":"2026-11-02","category":"감좌","amount":"-30"},{"tx_date":"2026-11-04","category":"배당","amount":"100"}]}');
  begin perform pg_temp.admin('commit',pg_temp.payload(p,jsonb_build_array(a),'[]','ledger','partial'));
    raise exception 'missing opening accepted';exception when invalid_parameter_value then
      assert sqlerrm='COOPCO_OPENING_REQUIRED';end;
  b:=pg_temp.row_data(p,4,'{"opening_capital_amount":"0","ledger_items":[{"tx_date":"2026-11-01","category":"출자","amount":"100"}]}');
  o:=pg_temp.payload(p,jsonb_build_array(a||'{"opening_capital_amount":"500"}'),jsonb_build_array(b),'ledger','partial');
  r:=pg_temp.admin('commit',o);
  assert (r->>'ok')::boolean;
  assert pg_temp.admin('commit',o)->>'code'='COOPCO_SNAPSHOT_CHANGED';
  perform pg_temp.actor(2);
  assert (public.coopco_get_my_external_snapshots()->0->>'capital_amount')::numeric=670;
  assert jsonb_array_length(public.coopco_get_my_external_snapshots()->0->'ledger_items')=3;
  ch:=gen_random_uuid();ch2:=gen_random_uuid();
  req:=jsonb_build_object('id',ch,'phone_sha256',h,'phone_key',h2,'phone_last4','0000','code_hash',h);
  assert (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'reserve',req)->>'ok')::boolean;
  assert public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'reserve',req)->>'code'='OTP_RATE_LIMIT';
  assert not (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'confirm',req)->>'ok')::boolean;
  assert (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'delivered',req)->>'ok')::boolean;
  for i in 1..5 loop
    assert not (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'confirm',req||jsonb_build_object('code_hash',h2))->>'ok')::boolean;
  end loop;
  assert not (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'confirm',req)->>'ok')::boolean;
  update private.coopco_phone_otp_challenges set created_at=created_at-interval '61 seconds' where id=ch;
  req:=req||jsonb_build_object('id',ch2);
  assert (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'reserve',req)->>'ok')::boolean;
  assert (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'delivered',req)->>'ok')::boolean;
  assert (public.coopco_phone_otp_internal(pg_temp.uid(4),pg_temp.sid(4),'confirm',req)->>'ok')::boolean;
  assert exists(select from public.coopco_external_member_confirmations where user_id=pg_temp.uid(4) and batch_id=(r->>'batch_id')::uuid and status='expired');
  assert exists(select from public.coopco_external_member_consents where user_id=pg_temp.uid(4) and status='revoked');
  assert (pg_temp.admin('rollback',jsonb_build_object('batch_id',r->>'batch_id'))->>'ok')::boolean;
  assert (public.coopco_get_my_external_snapshots()->0->>'capital_amount')::numeric=1234;
  assert not (pg_temp.admin('rollback',jsonb_build_object('batch_id',r->>'batch_id'))->>'ok')::boolean;
  assert (select count(*) from public.coopco_external_upload_batches where status='active')=1;
end $tests$;
rollback;
select 'phase3 SQL assertions passed';
