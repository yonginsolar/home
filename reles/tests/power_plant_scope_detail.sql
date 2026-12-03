-- Run only in the isolated plant scope fixture, using two synthetic coops.
begin;
set local role authenticated;
set local "test.uid"='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
set local "test.coop"='11111111-1111-4111-8111-111111111111';
set local "test.request"='11111111-1111-4111-8111-111111111111';
set local "test.can"='yes';
set local "test.platform"='no';
do $$
declare a uuid:='11111111-1111-4111-8111-111111111111';b uuid:='22222222-2222-4222-8222-222222222222';
 actor uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'; pa uuid:='aaaa0000-aaaa-4aaa-8aaa-000000000001';pb uuid:='bbbb0000-bbbb-4bbb-8bbb-000000000001';
 old_record uuid:='91000000-0000-4000-8000-000000000001';new_record uuid:='92000000-0000-4000-8000-000000000001';
 f text; today date:=(statement_timestamp() at time zone 'Asia/Seoul')::date;d jsonb;p jsonb;r jsonb;ev jsonb;
 req uuid:='ab000000-0000-4000-8000-000000000001';req_edit uuid:='ab000000-0000-4000-8000-000000000002';
begin
 assert public.coop_power_plants('access')->>'coop_id'=a::text;
 d:=public.coop_power_plants('list');
 assert jsonb_array_length(d->'plants')=1 and d#>>'{plants,0,id}'=pa::text;
 assert d#>>'{plants,0,summary,last_inspection}'=today::text;
 assert d#>>'{plants,0,summary,annual_cost}'='1000';
 assert d::text not like '%기존 내부 전환 면적%';
 d:=public.coop_power_plants('read',jsonb_build_object('id',pa));
 assert d#>>'{ops,area}'='기존 내부 전환 면적';
 assert not has_table_privilege(current_user,'private.coop_power_plant_ops','select');
 begin perform public.coop_power_plants('read',jsonb_build_object('id',pb));raise exception 'cross plant accepted';exception when insufficient_privilege then null;end;
 begin perform public.coop_power_plants('list',jsonb_build_object('coop_id',b));raise exception 'cross coop accepted';exception when insufficient_privilege then null;end;
 begin perform public.plant_work_admin('list',b,actor,jsonb_build_object('plant_id',pb));raise exception 'cross work accepted';exception when insufficient_privilege then null;end;
 begin perform public.plant_work_admin('list',a,actor,jsonb_build_object('plant_id',pb));raise exception 'foreign plant accepted';exception when insufficient_privilege then null;end;
 begin perform public.plant_work_admin('get',a,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',jsonb_build_object('plant_id',pa,'id',old_record));raise exception 'spoofed actor accepted';exception when insufficient_privilege then null;end;
 r:=public.coop_power_plants('save_ops',jsonb_build_object('id',pa,'ops_revision',d->'ops_revision','ops',jsonb_build_object(
   'area','가상 비공개 면적', 'kepco_customer_no','PRIVATE-KEPCO-001','internal_memo','PRIVATE-ENTRY-001','landlord_contact','PRIVATE-TEL-001',
   'lease_start_date',today,'lease_end_date',today+90,'insurance_end_date',today+91,'inverter_warranty_end_date',today+1)));
 assert r->>'changed'='true' and r#>>'{summary,lease_expiring}'='true' and r#>>'{summary,insurance_expiring}'='false' and r#>>'{summary,warranty_expiring}'='true';
 assert public.coop_power_plants('read',jsonb_build_object('id',pa,'public_only',true))::text not like '%PRIVATE-%';
 assert public.coop_power_plants('list')::text not like '%PRIVATE-%';
 begin perform public.coop_power_plants('save_ops',jsonb_build_object('id',pa,'ops_revision',d->'ops_revision','ops','{"area":"stale"}'::jsonb));raise exception 'stale ops accepted';exception when sqlstate 'PT409' then null;end;
 begin perform public.coop_power_plants('save_ops',jsonb_build_object('id',pa,'ops_revision',r->'ops_revision','ops','{"coop_id":"changed"}'::jsonb));raise exception 'injected column accepted';exception when invalid_parameter_value then null;end;
 p:=jsonb_build_object('id',pa,'revision',d->'revision','name','A Solar','status','운영중','capacity',100,'progress',100,'location','공개 위치',
    'completion_date',null,'note','공개 문구','project_type','participation','display_order',2,'participation_method','equity',
    'participation_share_percent',10,'generation_calc_method','share_percent','monitor_id','aa000000-0000-4000-8000-000000000001','monitor_public',true,
    'monitor_expected','{"id":null,"visible":false}'::jsonb);
 begin perform public.coop_power_plants('save',p||'{"monitor_id":"bb000000-0000-4000-8000-000000000001"}');raise exception 'foreign collector accepted';exception when insufficient_privilege then null;end;
 begin perform public.coop_power_plants('save',p||'{"area":"do not publish"}');raise exception 'public area accepted';exception when invalid_parameter_value then null;end;
 r:=public.coop_power_plants('save',p);
 assert r->>'changed'='true';
 d:=public.coop_power_plants('read',jsonb_build_object('id',pa,'public_only',true));
 assert d->>'project_type'='participation' and d->>'display_order'='2' and d->>'monitor_public'='true' and d->>'participation_share_percent'='10';
 begin perform public.coop_power_plants('save',p ||jsonb_build_object('revision',d->'revision'));raise exception 'stale collector accepted';exception when sqlstate 'PT409' then null;end;
 r:=public.coop_power_plants('save',(p-array['monitor_expected','monitor_id','monitor_public'])||jsonb_build_object('revision',d->'revision','status','중단'));
 assert public.coop_power_plants('read',jsonb_build_object('id',pa))->>'monitor_public'='false';
 d:=public.plant_work_admin('get',a,actor,jsonb_build_object('plant_id',pa,'id',old_record));
 assert d#>>'{record,title}'='기존 점검' and d#>>'{record,equipment_part}' is null;
 f:=a::text||'/'||pa::text||'/'||new_record::text||'/'||actor::text||'/93000000-0000-4000-8000-000000000001.png';
 begin insert into storage.objects(bucket_id,name) values('plant-work-private',replace(f,a::text,b::text));raise exception 'cross upload accepted';exception when insufficient_privilege then null;end;
 insert into storage.objects(bucket_id,name) values('plant-work-private',f);
 assert not exists(select 1 from storage.objects where name=f);
 ev:=jsonb_build_object('id',new_record,'plant_id',pa,'revision',0,'work_date',today,'kind','incident','equipment_part','inverter',
   'outcome_status','action_needed','title','가상 장애','body','가상 작업','state','in_progress','vendor','가상 업체','cost',2000,
   'next_date',today+3,'outage_start',today::text||'T09:00:00+09:00','outage_end',today::text||'T12:20:00+09:00','files',jsonb_build_array(jsonb_build_object('path',f,'name','fixture.png')));
 d:=public.plant_work_admin('save',a,actor,ev,req);
 assert d->>'outcome'='saved' and d#>>'{summary,action_needed}'='1' and d#>>'{summary,incidents}'='1' and d#>>'{summary,inspection_days}'='3';
 assert public.plant_work_admin('save',a,actor,ev,req)->>'replayed'='true';
 assert exists(select 1 from storage.objects where name=f);
 d:=public.plant_work_admin('list',a,actor,jsonb_build_object('plant_id',pa,'state','in_progress','kind','incident','equipment_part','inverter','outcome_status','action_needed','query','장애'));
 assert jsonb_array_length(d->'rows')=1 and d#>>'{rows,0,outage_minutes}'='200';
 d:=public.plant_work_admin('save',a,actor,ev||'{"revision":1,"outcome_status":"resolved","state":"completed"}',req_edit);
 assert d->>'revision'='2' and d#>>'{summary,action_needed}'='0' and d#>>'{summary,annual_cost}'='3000';
 perform set_config('test.platform','yes',true);
 begin perform public.coop_power_plants('read',jsonb_build_object('id',pb));raise exception 'platform bypass';exception when insufficient_privilege then null;end;
 begin perform public.plant_work_admin('get',b,actor,jsonb_build_object('plant_id',pb,'id',new_record));raise exception 'platform work bypass';exception when insufficient_privilege then null;end;
 perform set_config('test.request',b::text,true);
 assert public.coop_power_plants('access')->>'allowed'='false';
 assert not exists(select 1 from storage.objects where name=f);
 perform set_config('test.uid','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',true);
 perform set_config('test.coop',b::text,true);
 assert public.coop_power_plants('list')#>>'{plants,0,id}'=pb::text;
 assert not exists(select 1 from storage.objects where name=f);
 d:=public.coop_power_plants('read',jsonb_build_object('id',pb));
 assert d#>>'{ops,internal_memo}' is null and d->'ops_revision'='null'::jsonb;
 r:=public.coop_power_plants('save_ops',jsonb_build_object('id',pb,'ops_revision',null,'ops','{"internal_memo":"PRIVATE-NEW-ROW"}'::jsonb));
 assert r->>'changed'='true' and public.coop_power_plants('read',jsonb_build_object('id',pb))#>>'{ops,internal_memo}'='PRIVATE-NEW-ROW';
 perform set_config('test.can','no',true);
 assert public.coop_power_plants('access')->>'allowed'='false';
end $$;
reset role;
do $$
begin
 assert (select count(*) from private.plant_work_records)=2;
 assert (select count(*) from private.plant_work_revisions)=1;
 assert not exists(select 1 from public.site_power_plants where area is not null);
 begin update public.site_power_plants set area='attempted public field';raise exception 'public check missing';exception when check_violation then null;end;
end $$;
set local role anon;
select set_config('test.uid','',true);
do $$
begin
 assert not has_function_privilege(current_user,'public.coop_power_plants(text,jsonb)','execute');
 assert not has_table_privilege(current_user,'private.coop_power_plant_ops','select');
 assert not exists(select 1 from public.site_power_plants where to_jsonb(site_power_plants)::text like '%PRIVATE-%' or area is not null);
 assert not exists(select 1 from storage.objects where bucket_id='plant-work-private');
end $$;
rollback;
