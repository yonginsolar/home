\set ON_ERROR_STOP on
begin;
do $$begin
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
end$$;
create schema private;
create schema auth;
create schema storage;
grant usage on schema private,auth,storage to authenticated;
create table public.coops(id uuid primary key,is_active boolean);
create table public.coop_officials(id bigint primary key,coop_id uuid,member_id text,name text,role text,category text,is_registered boolean,status text,
 term_start_date date,term_end_date date,real_end_date date,term_count integer,end_reason text,end_note text,
 resignation_document_path text,resignation_document_name text,ended_at timestamptz,ended_by uuid,record_revision bigint default 0);
create table public.minutes(id bigint primary key,coop_id uuid,requires_sign boolean,status text,signer_ids bigint[]);
create table public.doc_signatures(id bigint primary key,coop_id uuid,official_id bigint);
create table public.ref_employees(coop_id uuid,auth_user_id uuid,emp_id text,emp_name text);
create table public.erp_audit_logs(coop_id uuid,actor_emp_id text,actor_name text,action text,entity_type text,entity_id text,summary text,detail jsonb);
create table storage.objects (id uuid primary key,bucket_id text,name text,owner_id text,metadata jsonb);
alter table storage.objects enable row level security;
grant select,update,delete on storage.objects to authenticated;
create policy test_admin on storage.objects for all to authenticated using(true) with check(true);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
create function public.get_my_coop_id() returns uuid language sql stable as $$select nullif(current_setting('test.coop',true),'')::uuid$$;
create function public.get_request_erp_coop_id() returns uuid language sql stable as $$select nullif(current_setting('test.host',true),'')::uuid$$;
create function public.erp_can_access(text) returns boolean language sql stable as $$select current_setting('test.allow',true)='yes'$$;
create function private.can_manage_member_admin_for_coop(uuid) returns boolean language sql stable as $$select public.erp_can_access('member.admin')$$;
create function private.erp_demo_is_actor() returns boolean language sql stable as $$select false$$;
create function private.service_contract_closed(uuid) returns boolean language sql stable as $$select false$$;
create function public.get_my_erp_runtime() returns jsonb language sql stable as $$
 select jsonb_build_object('coop_id',public.get_my_coop_id(),'runtime_profile','erp','is_active',true,'modules',jsonb_build_object('member_admin',true))
$$;
create function public.end_official_secure(p_official_id bigint,p_end_reason text,p_real_end_date date,p_end_note text,
 p_resignation_document_path text default null,p_resignation_document_name text default null)
returns jsonb language sql as $$select '{"changed":false}'::jsonb$$;
revoke all on function public.end_official_secure(bigint,text,date,text,text,text) from public,anon;
grant execute on function public.end_official_secure(bigint,text,date,text,text,text) to authenticated;
\ir ../../supabase/migrations/20261203015124_registry_resignation_completion.sql
select set_config('test.actor','10000000-0000-0000-0000-000000000001',true);
select set_config('test.coop','20000000-0000-0000-0000-000000000001',true);
select set_config('test.host',current_setting('test.coop'),true);
select set_config('test.allow','yes',true);
insert into public.coops values (public.get_my_coop_id(),true),('20000000-0000-0000-0000-000000000002',true);
insert into public.coop_officials(id,coop_id,member_id,name,role,category,is_registered,status,term_start_date,term_end_date,term_count)
 select i,case when i=3 then '20000000-0000-0000-0000-000000000002'::uuid else public.get_my_coop_id() end,
 'member'||i,'합성'||i,'이사','executive',true,'active',current_date-30,current_date+30,1 from generate_series(1,4) i;
insert into public.minutes values(1,public.get_my_coop_id(),true,'OPEN','{1}'),(2,public.get_my_coop_id(),true,'DRAFT','{1}');
insert into public.doc_signatures values(1,public.get_my_coop_id(),1);
do $$
declare c uuid:=public.get_my_coop_id(); a uuid:=auth.uid();
 d date:=(clock_timestamp() at time zone 'Asia/Seoul')::date; r jsonb; stamp uuid;
 path text:=c||'/resignations/1/registry-00000000-0000-0000-0000-000000000010.pdf';
 f uuid:='00000000-0000-0000-0000-000000000010'; num int;
begin
 if jsonb_array_length(public.erp_registry_resignation('list',c)->'officials')<>3 then raise exception 'list crosses tenant';end if;
 if public.erp_registry_resignation('get',c,1)->>'revision' is not null then raise exception 'read wrote';end if;
 if (select status from public.coop_officials where id=1)<>'active' then raise exception 'selection changed authority';end if;
 begin perform public.erp_registry_resignation('get',c,3);
   raise exception 'foreign official read was allowed'; exception when sqlstate 'PT409' then null; end;
 perform set_config('test.allow','no',true);
 begin perform public.erp_registry_resignation('register',c,1,null,jsonb_build_object('effective_on',d,'reason','합성'));
   raise exception 'permission absent'; exception when insufficient_privilege then null; end;
 perform set_config('test.allow','yes',true);
 begin perform public.erp_registry_resignation('register',c,1,null,jsonb_build_object('effective_on',d+1,'reason','합성'));
   raise exception 'future date was allowed'; exception when invalid_parameter_value then null; end;
 r:=public.erp_registry_resignation('register',c,1,null,jsonb_build_object('effective_on',d-1,'reason','합성 사임 사유'));
 stamp:=(r->>'revision')::uuid;
 if stamp is null or (select status from public.coop_officials where id=1)<>'resignation_pending' or
   (select real_end_date from public.coop_officials where id=1) is not null then raise exception 'immediate authority registration';end if;
 if (public.erp_registry_resignation('register',c,1,null,jsonb_build_object('effective_on',d-1,'reason','합성 사임 사유'))->>'revision')::uuid<>stamp
   then raise exception 'register retry';end if;
 begin perform public.end_official_secure(1,'resignation',d-1,'합성 사임 사유',path,'signed.pdf');
   raise exception 'old end bypass'; exception when sqlstate 'PT409' then null; end;
 begin update public.coop_officials set status='active' where id=1;
   raise exception 'direct restore was allowed'; exception when sqlstate 'PT409' then null; end;
 begin insert into public.minutes values(3,c,true,'OPEN','{1}');
   raise exception 'new signer was allowed'; exception when sqlstate 'PT409' then null; end;
 begin update public.minutes set status='OPEN' where id=2;
   raise exception 'draft signing was allowed'; exception when sqlstate 'PT409' then null; end;
 begin insert into public.doc_signatures values(2,c,1);
   raise exception 'signature was allowed'; exception when sqlstate 'PT409' then null; end;
 update public.minutes set status='PUBLISHED' where id=1;
 if not exists(select from public.doc_signatures where id=1) then raise exception 'old signature was removed';end if;
 insert into public.minutes values(4,c,true,'OPEN','{2}');
 begin perform public.erp_registry_resignation('complete',c,1,stamp,jsonb_build_object('completed_on',d));
   raise exception 'completion without attachment was allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.erp_registry_resignation('attach',c,1,stamp,jsonb_build_object('path',path,'filename','signed.pdf'));
   raise exception 'missing file was allowed'; exception when sqlstate 'PT409' then null; end;
 insert into storage.objects values(f,'official-documents',path,a::text,'{"size":123,"mimetype":"application/pdf"}');
 r:=public.erp_registry_resignation('attach',c,1,stamp,jsonb_build_object('path',path,'filename','signed.pdf'));
 stamp:=(r->>'revision')::uuid;
 if r->>'signed_at' is null then raise exception 'attach failed';end if;
 set local role authenticated;
 delete from storage.objects where id=f;
 get diagnostics num=row_count;
 reset role;
 if num<>0 then raise exception 'referenced file deleted';end if;
 begin perform public.erp_registry_resignation('complete',c,1,stamp,jsonb_build_object('completed_on',d-2));
   raise exception 'completion earlier than effective date'; exception when invalid_parameter_value then null; end;
 r:=public.erp_registry_resignation('complete',c,1,stamp,jsonb_build_object('completed_on',d));
 if r->>'completed_on'<>d::text or (select status from public.coop_officials where id=1)<>'inactive' or
 (select real_end_date from public.coop_officials where id=1)<>d-1 then raise exception 'actual date and completion not separated';end if;
 perform public.erp_registry_resignation('complete',c,1,stamp,jsonb_build_object('completed_on',d));
 if (select count(*) from public.erp_audit_logs where entity_id='1')<>1 then raise exception 'duplicate audit';end if;
 if has_table_privilege('authenticated','private.coop_registry_resignations','SELECT') or
   has_function_privilege('anon','public.erp_registry_resignation(text,uuid,bigint,uuid,jsonb)','EXECUTE')
  then raise exception 'permission expanded';end if;
 -- Legacy historical workflow is preserved when there is no registry case.
 insert into storage.objects values(gen_random_uuid(),'official-documents',c||'/resignations/4/old.pdf',a::text,'{}');
 r:=public.end_official_secure(4,'resignation',d,'기존 합성 처리',c||'/resignations/4/old.pdf','old.pdf');
 if r->'changed'<>'true'::jsonb then raise exception 'legacy regressed'; end if;
end $$;
rollback;
\echo PASS registry resignation dates, access, immediate deactivation, preserved signatures, attachment, rollback, audit and legacy
