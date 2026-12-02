\set ON_ERROR_STOP on
begin;
create function pg_temp.actor(n int) returns uuid language plpgsql as $$
declare u uuid:=('00000000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;
begin
  perform set_config('jwt.uid',u::text,true);
  perform set_config('jwt.sid',replace(u::text,'00000000-','aaaaaaaa-'),true);
  return u;
end $$;

update public.coopco_partner_coops set display_name='가상 조합',portal_origin='https://hcrec.kr';
update public.coop_members set member_id=right(auth_user_id::text,2);
update public.coop_members set member_id='family' where right(auth_user_id::text,2)='04';
insert into public.coopco_member_consents select auth_user_id,coop_id,'active' from public.coop_members;
insert into public.coop_officials select v.id,m.coop_id,m.member_id,v.status from public.coop_members m join
  (values (11,'02','active'),(22,'03','active'),(33,'family','active'),(44,'02','inactive')) v(id,k,status) on v.k=m.member_id;
insert into public.minutes(id,coop_id,title,status,requires_sign,doc_type,signer_ids)
  select ('cccccccc-0000-4000-a000-'||lpad(v.id::text,12,'0'))::uuid,c.id,v.title,v.status,true,v.type,v.signers
  from public.coops c cross join (values
   (1,'본인 열린 문서','OPEN','MINUTES',array[11]::bigint[]),
   (2,'이미 한 문서','OPEN','MINUTES',array[11]::bigint[]),
   (3,'마감 문서','CLOSED','MINUTES',array[11]::bigint[]),
   (4,'다른 사람 문서','OPEN','MINUTES',array[22]::bigint[]),
   (5,'가족 문서','OPEN','MINUTES',array[33]::bigint[]),
   (6,'비활성 임원 문서','OPEN','MINUTES',array[44]::bigint[]),
   (7,'본인 총회 배정','OPEN','GENERAL_ASSEMBLY',null),
   (8,'위임 총회','OPEN','GENERAL_ASSEMBLY',null),
   (9,'문서 바뀐 총회','OPEN','GENERAL_ASSEMBLY',null),
   (10,'이미 한 총회','OPEN','GENERAL_ASSEMBLY',null),
   (11,'취소 총회','OPEN','GENERAL_ASSEMBLY',null),
   (12,'게시만 된 문서','PUBLISHED','MINUTES',array[11]::bigint[])
  ) v(id,title,status,type,signers);
insert into public.doc_signatures
  select coop_id,id,(select pg_temp.actor(2)),case when right(id::text,2)='02' then 11 end,now()
  from public.minutes where right(id::text,2) in ('02','10');
insert into public.meeting_packages select coop_id,id,id,case when right(id::text,2)='11' then 'CANCELLED' else 'OPEN' end
  from public.minutes where doc_type='GENERAL_ASSEMBLY';
insert into meeting_participation_v1.member_signature_assignment
  select d.coop_id,m.id,d.id,d.id,case when right(d.id::text,2)='09' then 'old' else d.id::text end
  from public.minutes d join public.coop_members m on m.coop_id=d.coop_id and m.member_id='02' where d.doc_type='GENERAL_ASSEMBLY';
insert into meeting_participation_v1.proxy
  select a.coop,a.meeting,a.person,null from meeting_participation_v1.member_signature_assignment a where right(a.minute::text,2)='08';

do $$
begin
  assert not has_table_privilege('authenticated','private.coopco_personal_coop_records','select');
  assert not has_table_privilege('service_role','private.coopco_personal_coop_records','update');
  assert not has_function_privilege('anon','public.coopco_list_my_personal_records(uuid)','execute');
  assert not has_function_privilege('anon','public.coopco_list_my_pending_signatures()','execute');
end
$$;
grant execute on function pg_temp.actor(integer) to authenticated;
set local role authenticated;
do $tests$
declare a uuid:=pg_temp.actor(2); b uuid; candidate uuid:=gen_random_uuid(); rev timestamptz; changed timestamptz; own jsonb; docs jsonb;
begin
  assert public.coopco_list_my_personal_records(a)='[]';
  own:=public.coopco_save_my_personal_record(a,candidate,null,'  같은  가상 조합  ',1234,date '2025-01-02',date '2026-12-01');
  assert own->>'coop_name'='같은 가상 조합' and (own->>'capital_amount')::int=1234;
  assert not (own?'user_id');
  rev:=(own->>'updated_at')::timestamptz;
  assert public.coopco_save_my_personal_record(a,candidate,null,'같은 가상 조합',1234,date '2025-01-02',date '2026-12-01')=own;
  assert jsonb_array_length(public.coopco_list_my_personal_records(a))=1;
  docs:=public.coopco_list_my_pending_signatures();
  assert jsonb_array_length(docs)=2,docs::text;
  assert docs @> '[{"title":"본인 열린 문서"},{"title":"본인 총회 배정"}]',docs::text;
  perform set_config('test.coopco_demo','yes',true);
  assert public.coopco_list_my_pending_signatures()='[]';
  perform set_config('test.coopco_demo','no',true);
  b:=pg_temp.actor(3);
  assert public.coopco_list_my_personal_records(b)='[]';
  begin perform public.coopco_list_my_personal_records(a);raise exception 'cross-read';exception when insufficient_privilege then null;end;
  begin perform public.coopco_save_my_personal_record(a,gen_random_uuid(),null,'가상',100,null,null);
    raise exception 'stale account write';exception when insufficient_privilege then null;end;
  begin perform public.coopco_delete_my_personal_record(b,candidate,rev);
    raise exception 'cross delete';exception when raise_exception then assert sqlerrm='COOPCO_PERSONAL_RECORD_CHANGED';end;
  begin perform public.coopco_save_my_personal_record(b,candidate,rev,'가상',100,null,null);
    raise exception 'cross edit';exception when raise_exception then assert sqlerrm='COOPCO_PERSONAL_RECORD_CHANGED';end;
  assert jsonb_array_length(public.coopco_list_my_pending_signatures())=1;
  assert public.coopco_list_my_pending_signatures()->0->>'title'='다른 사람 문서';
  perform pg_temp.actor(2);
  own:=public.coopco_save_my_personal_record(a,candidate,rev,'조합 변경',0,null,null);
  assert (own->>'capital_amount')::int=0;
  changed:=(own->>'updated_at')::timestamptz;
  assert changed>rev;
  begin perform public.coopco_delete_my_personal_record(a,candidate,rev);
    raise exception 'stale delete';exception when raise_exception then assert sqlerrm='COOPCO_PERSONAL_RECORD_CHANGED';end;
  begin perform public.coopco_save_my_personal_record(a,candidate,changed,'가상',-10,null,null);
    raise exception 'negative amount';exception when invalid_parameter_value then null;end;
  begin perform public.coopco_save_my_personal_record(a,candidate,changed,'가상',100,
    (now() at time zone 'Asia/Seoul')::date+1,null);
    raise exception 'bad date';exception when invalid_parameter_value then null;end;
  assert public.coopco_delete_my_personal_record(a,candidate,changed);
  assert public.coopco_list_my_personal_records(a)='[]';
end $tests$;
reset role;
insert into public.coop_modules select id,'signature',false from public.coops;
select pg_temp.actor(2);
do $$ begin assert jsonb_array_length(public.coopco_list_my_pending_signatures())=1;end $$;
delete from auth.sessions where user_id=pg_temp.actor(2);
do $$ begin
  begin perform public.coopco_list_my_pending_signatures();raise exception 'invalid session';exception when insufficient_privilege then null;end;
end $$;
rollback;
select 'personal record CRUD, session isolation and pending signatures passed';
