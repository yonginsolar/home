begin;
set local test.coop='11111111-1111-4111-8111-111111111111';
set local test.host_coop='11111111-1111-4111-8111-111111111111';
set local test.actor='11111111-1111-4111-8111-000000000001';
set local test.permissions='hr.admin,permission.manage';
insert into public.coops values
 ('11111111-1111-4111-8111-111111111111','가상 A',true,'legacy_full'),
 ('22222222-2222-4222-8222-222222222222','가상 B',true,'workforce_lite');
insert into public.ref_employees values
 ('11111111-1111-4111-8111-111111111111','ADMIN','가상 관리자','admin_all','관리','true',null,'11111111-1111-4111-8111-000000000001'),
 ('11111111-1111-4111-8111-111111111111','STAFF','가상 직원','staff','팀원','true',null,'11111111-1111-4111-8111-000000000002'),
 ('11111111-1111-4111-8111-111111111111','LEAVE','가상 퇴직','staff','팀원','false',null,'11111111-1111-4111-8111-000000000003'),
 ('22222222-2222-4222-8222-222222222222','OTHER','타조합','staff','팀원','true',null,'11111111-1111-4111-8111-000000000004');
insert into public.coop_modules values ('11111111-1111-4111-8111-111111111111','education',false);
insert into public.erp_role_permissions values ('11111111-1111-4111-8111-111111111111','role','staff','approval.view',true,now());
insert into private.erp_approved_employee_permissions values ('11111111-1111-4111-8111-111111111111','STAFF','approval.process',true);
do $$
declare trail jsonb;old_rev text;rev text;
begin
 if md5(pg_get_functiondef('private.erp_permission_config(text,text,text,jsonb,jsonb,jsonb,text)'::regprocedure))<>'9195371f49894bffde0202c2eafb23bc'
 then raise exception 'fixture function not same as production';end if;
 trail:=public.erp_permission_config();
 if jsonb_array_length(trail->'employees')<>2 or trail->>'can_admins'<>'true' then raise exception 'bad admin / roster isolation';end if;
 old_rev:=trail->>'revision';
 trail:=public.erp_permission_config(p_action=>'bulk',p_targets=>'["STAFF"]',p_access=>'{"approval":false}',p_revision=>old_rev);
 if not (select (e->'permissions') ? 'approval.process' and not ((e->'permissions') ? 'approval.view') from jsonb_array_elements(trail->'employees') e where e->>'id'='STAFF')
 then raise exception 'temporary and module rights conflated';end if;
 rev:=trail->>'revision';
 begin perform public.erp_permission_config(p_action=>'defaults',p_scope=>'role',p_role=>'staff',p_rules=>'{"approval.view":null}',p_revision=>old_rev);
  raise exception 'stale write accepted';exception when sqlstate 'PT409' then null;end;
 begin perform public.erp_permission_config(p_action=>'bulk',p_targets=>'["STAFF"]',p_access=>'{"education":true}',p_revision=>rev);
  raise exception 'disabled module accepted';exception when insufficient_privilege then null;end;
 begin perform public.erp_permission_config(p_action=>'admins',p_targets=>'["STAFF","OTHER"]',p_revision=>rev);
  raise exception 'cross-coop admin grant accepted';exception when insufficient_privilege then null;end;
 trail:=public.erp_permission_config(p_action=>'admins',p_targets=>'["STAFF"]',p_revision=>rev);
 if not (select e->>'role'='admin_all' and e->>'can_admin_target'='false' from jsonb_array_elements(trail->'employees')e where e->>'id'='STAFF')
 then raise exception 'full administrator not granted';end if;
 perform set_config('test.actor','11111111-1111-4111-8111-000000000005',true);
 begin perform public.erp_permission_config();raise exception 'unregistered user allowed';exception when insufficient_privilege then null;end;
 perform set_config('test.actor','11111111-1111-4111-8111-000000000001',true);
 perform set_config('test.permissions','',true);
 if (public.erp_permission_config()->>'can_admins')<>'true' then raise exception 'full administrator recovery lost';end if;
 perform set_config('test.host_coop','22222222-2222-4222-8222-222222222222',true);
 begin perform public.erp_permission_config();raise exception 'different request host allowed';exception when insufficient_privilege then null;end;
end $$;
rollback;
