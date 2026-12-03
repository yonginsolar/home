-- Private plant details, tenant-scoped work history and ordinary ERP plant management.
set local lock_timeout='4s';
set local statement_timeout='60s';

create table private.coop_power_plant_ops (
 plant_id uuid primary key, coop_id uuid not null,
 area text, landlord_name text, landlord_contact text, lease_start_date date, lease_end_date date, lease_fee_note text,
 install_type text, module_spec text, inverter_spec text, inverter_warranty_end_date date,
 safety_manager_company text, safety_manager_contact text, epc_om_company text, epc_om_contact text,
 insurance_company text, insurance_end_date date, kepco_customer_no text, license_no text, rec_facility_code text,
 internal_memo text, updated_by uuid, updated_at timestamptz not null default clock_timestamp(),
 foreign key (plant_id,coop_id) references public.site_power_plants(id,coop_id) on delete cascade,
 check(lease_end_date is null or lease_start_date is null or lease_end_date>=lease_start_date)
);
alter table private.coop_power_plant_ops enable row level security;
revoke all on table private.coop_power_plant_ops from public,anon,authenticated,service_role;

-- Close the write window before moving any legacy public area values.
lock table public.site_power_plants in share row exclusive mode;
insert into private.coop_power_plant_ops(plant_id,coop_id,area)
 select id,coop_id,area from public.site_power_plants where area is not null;
update public.site_power_plants set area=null where area is not null;
alter table public.site_power_plants add constraint site_power_plants_area_is_private check(area is null);

alter table private.plant_work_records
 add column equipment_part text check(equipment_part in ('inverter','module','combiner','meter_comm','structure','other')),
 add column outcome_status text check(outcome_status in ('normal','watch','action_needed','resolved'));

create function private.coop_plant_ops_fields()
 returns text[] language sql immutable set search_path='' as $$
 select array['area','landlord_name','landlord_contact','lease_start_date','lease_end_date','lease_fee_note',
   'install_type','module_spec','inverter_spec','inverter_warranty_end_date','safety_manager_company',
   'safety_manager_contact','epc_om_company','epc_om_contact','insurance_company','insurance_end_date',
   'kepco_customer_no','license_no','rec_facility_code','internal_memo']::text[]
$$;
revoke all on function private.coop_plant_ops_fields() from public,anon,authenticated,service_role;

create function private.coop_plant_write_ops(p_coop uuid,p_plant uuid,p_expected timestamptz,p_values jsonb)
 returns jsonb language plpgsql set search_path='' as $$
declare prior private.coop_power_plant_ops; nxt private.coop_power_plant_ops; k text; v jsonb; data jsonb:='{}';
begin
 if p_coop is null or p_coop is distinct from private.coop_power_plant_access() then
   raise exception 'COOP_POWER_PLANT_DENIED' using errcode='42501';end if;
 -- Callers lock the site row before this write, including the first write with no ops row.
 if jsonb_typeof(p_values) is distinct from 'object' or p_values-private.coop_plant_ops_fields()<>'{}' then
   raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 select * into prior from private.coop_power_plant_ops where plant_id=p_plant and coop_id=p_coop for update;
 if p_expected is distinct from prior.updated_at then
   raise exception 'POWER_MONITOR_EDITOR_CHANGED' using errcode='PT409';end if;
 for k,v in select key,value from jsonb_each(p_values) loop
  if jsonb_typeof(v) not in ('string','null') or length(v#>>'{}')>(case when k='internal_memo' then 2000
   when k in ('lease_fee_note','module_spec','inverter_spec') then 500 else 200 end) then
    raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
  if right(k,5)='_date' and nullif(btrim(v#>>'{}'),'') is not null and v#>>'{}' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
  data:=data||jsonb_build_object(k,nullif(btrim(v#>>'{}'),''));
 end loop;
 nxt:=jsonb_populate_record(prior,data);
 if (to_jsonb(nxt)-array['coop_id','plant_id','updated_by','updated_at']) is not distinct from
    (to_jsonb(prior)-array['coop_id','plant_id','updated_by','updated_at']) then
   return jsonb_build_object('id',p_plant,'ops_revision',prior.updated_at,'changed',false);end if;
 nxt.plant_id:=p_plant;nxt.coop_id:=p_coop;nxt.updated_by:=auth.uid();nxt.updated_at:=clock_timestamp();
 -- Only the internal row changes; the public row and its revision are untouched.
 insert into private.coop_power_plant_ops select (nxt).*
 on conflict (plant_id) do update set
  area=excluded.area,landlord_name=excluded.landlord_name,landlord_contact=excluded.landlord_contact,
  lease_start_date=excluded.lease_start_date,lease_end_date=excluded.lease_end_date,lease_fee_note=excluded.lease_fee_note,
  install_type=excluded.install_type,module_spec=excluded.module_spec,inverter_spec=excluded.inverter_spec,
  inverter_warranty_end_date=excluded.inverter_warranty_end_date,safety_manager_company=excluded.safety_manager_company,
  safety_manager_contact=excluded.safety_manager_contact,epc_om_company=excluded.epc_om_company,epc_om_contact=excluded.epc_om_contact,
  insurance_company=excluded.insurance_company,insurance_end_date=excluded.insurance_end_date,kepco_customer_no=excluded.kepco_customer_no,
  license_no=excluded.license_no,rec_facility_code=excluded.rec_facility_code,internal_memo=excluded.internal_memo,
  updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 perform private.coop_power_plant_audit(p_coop,'site.power_plant.ops_edit','site_power_plant',p_plant,'{}'::jsonb);
 return jsonb_build_object('id',p_plant,'ops_revision',nxt.updated_at,'changed',true);
end;$$;
revoke all on function private.coop_plant_write_ops(uuid,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;

-- One scoped index range per plant; exclude superseded reminders from earlier completed inspections.
create function private.coop_plant_management_summary(p_coop uuid,p_plant uuid)
 returns jsonb language sql stable set search_path='' as $$
 with settings as (select (statement_timestamp() at time zone 'Asia/Seoul')::date today),
 history as materialized (
   select r.work_date,r.kind,r.next_date,r.state,r.cost,r.outcome_status
   from private.plant_work_records r where r.coop_id=p_coop and r.plant_id=p_plant
 ), inspected as (
   select max(work_date) filter(where kind='inspection' and state='completed') last_inspection from history
 ), stats as (
   select min(case when h.kind='inspection' and h.state='planned' then h.work_date else h.next_date end)
     filter(where (h.kind='inspection' and h.state='planned') or
     (h.next_date is not null and (i.last_inspection is null or h.work_date>=i.last_inspection) and h.next_date>coalesce(i.last_inspection,'-infinity'::date))) next_inspection,
     count(*) filter(where h.outcome_status='action_needed') action_needed,
     count(*) filter(where h.outcome_status='action_needed' or h.state='in_progress') open_count,
     count(*) filter(where h.kind='incident' and h.state='in_progress') incidents,
     sum(h.cost) filter(where h.state='completed' and h.work_date>=make_date(extract(year from s.today)::int,1,1) and h.work_date<=s.today) annual_cost
   from history h cross join inspected i cross join settings s
 )
 select jsonb_build_object('last_inspection',i.last_inspection,'next_inspection',s.next_inspection,
   'inspection_days',s.next_inspection-t.today,'action_needed',s.action_needed,'open_count',s.open_count,
   'incidents',s.incidents,'annual_cost',s.annual_cost,
   'lease_expiring',coalesce(o.lease_end_date between t.today and t.today+90,false),
   'insurance_expiring',coalesce(o.insurance_end_date between t.today and t.today+90,false),
   'warranty_expiring',coalesce(o.inverter_warranty_end_date between t.today and t.today+90,false))
 from stats s cross join settings t cross join inspected i
 left join private.coop_power_plant_ops o on o.plant_id=p_plant and o.coop_id=p_coop
$$;
revoke all on function private.coop_plant_management_summary(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function private.plant_work_file_allowed(p_path text,p_write boolean)
 returns boolean language plpgsql stable security definer set search_path='' as $$
declare c uuid:=private.coop_power_plant_access();plant uuid;record_id uuid;
begin
 if c is null or p_path is null or split_part(p_path,'/',1)<>c::text
  or p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp|pdf|docx|xlsx)$' then return false;end if;
 plant:=split_part(p_path,'/',2)::uuid;record_id:=split_part(p_path,'/',3)::uuid;
 if not exists(select 1 from public.site_power_plants where id=plant and coop_id=c) then return false;end if;
 if p_write then
   return split_part(p_path,'/',4)=auth.uid()::text and not exists(
    select 1 from private.plant_work_records where id=record_id and (coop_id,plant_id) is distinct from (c,plant));
 end if;
 return exists(select 1 from private.plant_work_records r where r.coop_id=c and r.plant_id=plant and r.id=record_id
   and exists(select 1 from jsonb_array_elements(r.files) f where f->>'path'=p_path));
exception when invalid_text_representation then return false;
end;$$;

CREATE OR REPLACE FUNCTION private.plant_work_api(p_action text, p_coop uuid, p_actor uuid, p_data jsonb, p_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_id uuid;v_plant uuid;v_record private.plant_work_records%rowtype;v_result jsonb;v_receipt private.plant_work_receipts%rowtype;
 v_hash text;v_expected bigint;v_date date;v_kind text;v_title text;v_body text;v_state text;v_vendor text;v_cost bigint;v_next date;
 v_start timestamptz;v_end timestamptz;v_files jsonb;v_file jsonb;v_path text;v_cursor jsonb;v_query text;
 v_part text;v_outcome text;v_filter_kind text;v_filter_part text;v_filter_outcome text;v_filter_state text;v_summary jsonb;
begin
 if p_coop is null or p_coop is distinct from private.coop_power_plant_access() or p_actor is distinct from auth.uid() then raise exception 'PLANT_WORK_FORBIDDEN' using errcode='42501';end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>80000 then raise exception 'INVALID_PLANT_WORK_INPUT' using errcode='22023';end if;
 if p_action='status' then
  if p_key is null then raise exception 'REQUEST_KEY_REQUIRED' using errcode='22023';end if;
  select result into v_result from private.plant_work_receipts where coop_id=p_coop and actor_id=p_actor and request_key=p_key;
  return coalesce(v_result,jsonb_build_object('outcome','not_found'));
 end if;
 if p_action='plants' then
  return jsonb_build_object('outcome','plants','rows',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'capacity',capacity,'status',status,'location',location,'completion_date',completion_date) order by display_order,name,id) from public.site_power_plants where coop_id=p_coop),'[]'::jsonb));
 end if;
 v_plant:=nullif(p_data->>'plant_id','')::uuid;
 if v_plant is null or not exists(select 1 from public.site_power_plants where id=v_plant and coop_id=p_coop) then raise exception 'PLANT_WORK_PLANT_MISMATCH' using errcode='42501';end if;
 if p_action in ('list','get') then v_summary:=private.coop_plant_management_summary(p_coop,v_plant);end if;
 if p_action='list' then
  v_query:=btrim(coalesce(p_data->>'query',''));if length(v_query)>200 then raise exception 'INVALID_SEARCH' using errcode='22023';end if;
  v_cursor:=p_data->'cursor';
  v_filter_kind:=nullif(p_data->>'kind','');v_filter_part:=nullif(p_data->>'equipment_part','');
  v_filter_outcome:=nullif(p_data->>'outcome_status','');v_filter_state:=nullif(p_data->>'state','');
  if v_filter_kind not in ('inspection','repair','cleaning','replacement','incident','other')
    or v_filter_part not in ('inverter','module','combiner','meter_comm','structure','other')
    or v_filter_outcome not in ('normal','watch','action_needed','resolved')
    or v_filter_state not in ('planned','in_progress','completed') then
    raise exception 'INVALID_PLANT_WORK_INPUT' using errcode='22023';end if;
  return jsonb_build_object('outcome','list','summary',v_summary,'rows',coalesce((select jsonb_agg(x.row_data order by x.work_date desc,x.id desc) from (
   select r.work_date,r.id,jsonb_build_object('id',r.id,'plant_id',r.plant_id,'work_date',r.work_date,'kind',r.kind,'title',r.title,'state',r.state,'cost',r.cost,'next_date',r.next_date,'revision',r.revision,
    'equipment_part',r.equipment_part,'outcome_status',r.outcome_status,'files',r.files,
    'outage_minutes',floor(extract(epoch from r.outage_end-r.outage_start)/60)) row_data
   from private.plant_work_records r where r.coop_id=p_coop and r.plant_id=v_plant
    and (v_filter_kind is null or r.kind=v_filter_kind)
    and (v_filter_part is null or r.equipment_part=v_filter_part)
    and (v_filter_outcome is null or r.outcome_status=v_filter_outcome)
    and (v_filter_state is null or r.state=v_filter_state)
    and (v_query='' or position(lower(v_query) in lower(r.title||' '||r.body||' '||r.vendor))>0)
    and (v_cursor is null or v_cursor='null'::jsonb or (r.work_date,r.id)<((v_cursor->>'work_date')::date,(v_cursor->>'id')::uuid))
   order by r.work_date desc,r.id desc limit 21
  ) x),'[]'::jsonb));
 end if;
 v_id:=nullif(p_data->>'id','')::uuid;if v_id is null then raise exception 'RECORD_ID_REQUIRED' using errcode='22023';end if;
 if p_action='get' then
  select * into v_record from private.plant_work_records where id=v_id and coop_id=p_coop and plant_id=v_plant;
  if not found then raise exception 'PLANT_WORK_NOT_FOUND' using errcode='P0002';end if;
  return jsonb_build_object('outcome','record','summary',v_summary,'record',to_jsonb(v_record));
 end if;
 if p_action<>'save' or p_key is null then raise exception 'INVALID_PLANT_WORK_ACTION' using errcode='22023';end if;
 v_hash:=md5(p_data::text);
 perform pg_advisory_xact_lock(hashtextextended('plant-work:'||p_actor||':'||p_coop||':'||p_key,0));
 select * into v_receipt from private.plant_work_receipts where coop_id=p_coop and actor_id=p_actor and request_key=p_key;
 if found then
  if v_receipt.payload_hash<>v_hash then raise exception 'REQUEST_PAYLOAD_CHANGED' using errcode='22023';end if;
  return v_receipt.result||jsonb_build_object('replayed',true);
 end if;
 v_expected:=coalesce((p_data->>'revision')::bigint,0);
 select * into v_record from private.plant_work_records where id=v_id for update;
 if found then
  if v_record.coop_id<>p_coop or v_record.plant_id<>v_plant then raise exception 'PLANT_WORK_SCOPE_MISMATCH' using errcode='42501';end if;
  if v_record.revision<>v_expected then return jsonb_build_object('outcome','conflict','revision',v_record.revision);end if;
 elsif v_expected<>0 then return jsonb_build_object('outcome','conflict');end if;
 -- Recheck authority before modifying records and before referencing newly uploaded objects.
 if p_coop is distinct from private.coop_power_plant_access() then
   raise exception 'PLANT_WORK_FORBIDDEN' using errcode='42501';end if;
 v_part:=case when p_data?'equipment_part' then nullif(p_data->>'equipment_part','') else v_record.equipment_part end;
 v_outcome:=case when p_data?'outcome_status' then nullif(p_data->>'outcome_status','') else v_record.outcome_status end;
 v_date:=(p_data->>'work_date')::date;v_kind:=p_data->>'kind';v_title:=btrim(p_data->>'title');v_body:=btrim(p_data->>'body');v_state:=p_data->>'state';
 v_vendor:=btrim(coalesce(p_data->>'vendor',''));v_cost:=nullif(p_data->>'cost','')::bigint;v_next:=nullif(p_data->>'next_date','')::date;
 v_start:=nullif(p_data->>'outage_start','')::timestamptz;v_end:=nullif(p_data->>'outage_end','')::timestamptz;v_files:=coalesce(p_data->'files','[]'::jsonb);
 if v_date is null or v_kind is null or v_state is null or v_title is null or v_body is null or jsonb_typeof(v_files)<>'array' or jsonb_array_length(v_files)>6 then raise exception 'PLANT_WORK_FIELDS_REQUIRED' using errcode='22023';end if;
 for v_file in select value from jsonb_array_elements(v_files) loop
  v_path:=v_file->>'path';
  if v_path is null or split_part(v_path,'/',1)<>p_coop::text or split_part(v_path,'/',2)<>v_plant::text or split_part(v_path,'/',3)<>v_id::text
   or v_path~'(^|/)\.\.(/|$)' or length(coalesce(v_file->>'name','')) not between 1 and 240
   or not exists(select 1 from storage.objects o where o.bucket_id='plant-work-private' and o.name=v_path and coalesce((o.metadata->>'size')::bigint,0)<=8388608)
   or (split_part(v_path,'/',4)<>p_actor::text and not exists(select 1 from jsonb_array_elements(coalesce(v_record.files,'[]'::jsonb)) old_file where old_file->>'path'=v_path)) then
    raise exception 'INVALID_PLANT_WORK_ATTACHMENT' using errcode='22023';end if;
 end loop;
 if v_record.id is null then
  insert into private.plant_work_records(id,coop_id,plant_id,work_date,kind,title,body,state,vendor,cost,next_date,outage_start,outage_end,files,created_by,updated_by,equipment_part,outcome_status)
   values(v_id,p_coop,v_plant,v_date,v_kind,v_title,v_body,v_state,v_vendor,v_cost,v_next,v_start,v_end,v_files,p_actor,p_actor,v_part,v_outcome) returning * into v_record;
 else
  insert into private.plant_work_revisions(record_id,revision,snapshot,changed_by) values(v_id,v_record.revision,to_jsonb(v_record),p_actor);
  update private.plant_work_records set work_date=v_date,kind=v_kind,title=v_title,body=v_body,state=v_state,vendor=v_vendor,cost=v_cost,next_date=v_next,
   outage_start=v_start,outage_end=v_end,files=v_files,equipment_part=v_part,outcome_status=v_outcome,revision=revision+1,updated_by=p_actor,updated_at=clock_timestamp() where id=v_id returning * into v_record;
 end if;
 v_result:=jsonb_build_object('outcome','saved','id',v_id,'revision',v_record.revision,'summary',private.coop_plant_management_summary(p_coop,v_plant));
 insert into private.plant_work_receipts(coop_id,actor_id,request_key,payload_hash,result) values(p_coop,p_actor,p_key,v_hash,v_result);
 return v_result;
end;$function$;

CREATE OR REPLACE FUNCTION public.coop_power_plants(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '4s'
 SET statement_timeout TO '20s'
AS $function$
declare c uuid:=private.coop_power_plant_access(); d uuid; chosen uuid; s public.site_power_plants; plan jsonb;
 name_value text; status_value text; capacity_value numeric; progress_value integer; location_value text; note_value text;
 expected timestamptz; next_revision timestamptz; fit text; focus text; photo_url text;
 ops private.coop_power_plant_ops; ops_reply jsonb:='{}';
 project text; method text; owner_name text; part_capacity numeric; share_pct numeric; generation text; monitor_url_value text; order_value integer;
 prior public.power_monitor_plants; picked public.power_monitor_plants; monitor_id uuid; publish_monitor boolean; touched_monitor boolean:=false;

begin
 if p_action='access' then return jsonb_build_object('allowed',c is not null,'coop_id',c);end if;
 if c is null then raise exception 'COOP_POWER_PLANT_DENIED' using errcode='42501';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>20000 then
  raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 if p_payload?'coop_id' then
   if p_payload->>'coop_id' is distinct from c::text then raise exception 'COOP_POWER_PLANT_DENIED' using errcode='42501';end if;
   p_payload:=p_payload-'coop_id';
 end if;
 select id into d from public.power_monitor_dashboards where coop_id=c;
 if p_action in ('preview','apply','visibility') and d is null then
  raise exception 'COOP_POWER_PLANT_MONITOR_REQUIRED' using errcode='42501';end if;
 if p_action='visibility' and p_payload ?& array['id','visible','expected','site_id']
    and p_payload-array['id','visible','expected','site_id']='{}' then
  if jsonb_typeof(p_payload->'visible')<>'boolean' or jsonb_typeof(p_payload->'expected')<>'boolean' then
   raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
  return private.erp_power_plant_row_visibility(d,c,(p_payload->>'id')::uuid,
    (p_payload->>'visible')::boolean,(p_payload->>'expected')::boolean,false,(p_payload->>'site_id')::uuid);
 end if;
 if p_action='list' and p_payload='{}' then
  return jsonb_build_object('coop_id',c,'dashboard_id',d,
   'dashboard_public',(select jsonb_build_object('visible',dash.is_public,'url',dash.public_url) from public.power_monitor_dashboards dash where dash.id=d),
   'import_allowed',exists(select 1 from public.power_monitor_dashboards dash where dash.id=d and dash.public_slug='hwaseong-renewable-energy'),
   'plants',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'capacity',t.capacity,'status',t.status,
    'location',t.location,'progress',t.progress_rate,'image_url',t.image_url,'image_fit',t.image_fit,'image_focus',t.image_focus,
    'display_order',t.display_order,'project_type',t.project_type,'summary',private.coop_plant_management_summary(c,t.id)) order by t.display_order,t.name,t.id) from public.site_power_plants t where t.coop_id=c),'[]'),
   'monitor',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'site_id',p.site_power_plant_id,'name',p.full_name,'capacity',p.capacity_kw,'linked',p.site_power_plant_id is not null,
    'completed',p.is_completed,'provider',p.provider_key,'current_kw',snap.current_kw,'today_kwh',snap.today_kwh,'fetched_at',snap.fetched_at,'data_state',snap.data_state,
    'is_active',p.is_active) order by p.display_order,p.id) from public.power_monitor_plants p
     left join public.power_monitor_snapshots snap on snap.plant_id=p.id where p.dashboard_id=d and p.is_active),'[]'));
 end if;
 if p_action='preview' and p_payload='{}' then
  plan:=private.power_monitor_import_plan(d,c);
  return jsonb_build_object('rows',plan,'revision',private.power_monitor_revision(jsonb_build_array(d,c,plan)));
 end if;
 if p_action='apply' and p_payload-array['revision']='{}' then
  return private.power_monitor_apply_for_scope(d,c,p_payload->>'revision',true);
 end if;
 if p_action is null or p_action not in ('read','save','save_ops') then raise exception 'INVALID_PLANT_ACTION' using errcode='22023';end if;
 chosen:=nullif(p_payload->>'id','')::uuid;
 if p_action='save_ops' and p_payload ?& array['id','ops_revision','ops'] and p_payload-array['id','ops_revision','ops']='{}' then
   perform id from public.site_power_plants where id=chosen and coop_id=c for update;
   if not found then raise exception 'COOP_PLANT_NOT_FOUND' using errcode='42501';end if;
   ops_reply:=private.coop_plant_write_ops(c,chosen,(p_payload->>'ops_revision')::timestamptz,p_payload->'ops');
   return ops_reply||jsonb_build_object('summary',private.coop_plant_management_summary(c,chosen));
 end if;
 if p_action='read' and p_payload-array['id','public_only']='{}' then
  select * into s from public.site_power_plants where id=chosen and coop_id=c;
  if not found then raise exception 'COOP_PLANT_NOT_FOUND' using errcode='42501';end if;
  select * into prior from public.power_monitor_plants where dashboard_id=d and site_power_plant_id=chosen;
  if p_payload->'public_only' is distinct from 'true'::jsonb then
    select * into ops from private.coop_power_plant_ops where plant_id=s.id and coop_id=c;
    ops_reply:=jsonb_build_object('ops',coalesce(to_jsonb(ops)-array['plant_id','coop_id','updated_at','updated_by'],'{}'),
      'ops_revision',ops.updated_at,'area',ops.area);
  end if;
  return jsonb_build_object('id',s.id,'name',s.name,'status',s.status,'capacity',s.capacity,'progress',s.progress_rate,
   'location',s.location,'completion_date',s.completion_date,'note',s.public_note,'revision',s.updated_at,
   'image_url',s.image_url,'image_fit',s.image_fit,'image_focus',s.image_focus,'display_order',s.display_order,'project_type',s.project_type,
   'participation_method',s.participation_method,'project_owner_name',s.project_owner_name,'participation_capacity',s.participation_capacity,
   'participation_share_percent',s.participation_share_percent,'generation_calc_method',s.generation_calc_method,'monitor_url',s.monitor_url,
   'monitor_id',prior.id,'monitor_public',coalesce(prior.is_completed,false),'monitor_active',coalesce(prior.is_active,false),
   'summary',private.coop_plant_management_summary(c,s.id))||ops_reply;
 end if;
 if p_action<>'save' or not (p_payload ?& array['id','revision','name','status','capacity','progress','location','completion_date','note'])
  or p_payload-array['id','revision','name','status','capacity','progress','location','completion_date','area','note','image_url','image_fit','image_focus','display_order','project_type','participation_method','project_owner_name',
    'participation_capacity','participation_share_percent','generation_calc_method','monitor_url','monitor_id','monitor_public','monitor_expected','ops','ops_revision']<>'{}' then
  raise exception 'INVALID_PLANT_INPUT' using errcode='22023';
 end if;
 -- Serialize with platform settings and imports before locking the site row.
 if d is not null then
  perform id from public.power_monitor_dashboards where id=d and coop_id=c for update;
  if not found then raise exception 'POWER_MONITOR_EDITOR_CHANGED' using errcode='PT409';end if;
 end if;
 select * into s from public.site_power_plants where id=chosen and coop_id=c for update;
 if not found or c is distinct from private.coop_power_plant_access() then raise exception 'COOP_PLANT_NOT_FOUND' using errcode='42501';end if;
 expected:=(p_payload->>'revision')::timestamptz;
 if expected is distinct from s.updated_at then raise exception 'POWER_MONITOR_EDITOR_CHANGED' using errcode='PT409';end if;
 if nullif(btrim(p_payload->>'area'),'') is not null then
   raise exception 'PLANT_AREA_USE_PRIVATE_TAB' using errcode='22023';end if;
 if p_payload?'ops' then
   if not p_payload?'ops_revision' then raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
   ops_reply:=private.coop_plant_write_ops(c,chosen,(p_payload->>'ops_revision')::timestamptz,p_payload->'ops');
 end if;
 order_value:=case when p_payload?'display_order' then (p_payload->>'display_order')::int else s.display_order end;
 project:=coalesce(p_payload->>'project_type',s.project_type,'direct');
 method:=case when p_payload?'participation_method' then nullif(p_payload->>'participation_method','') else s.participation_method end;
 owner_name:=case when p_payload?'project_owner_name' then nullif(btrim(p_payload->>'project_owner_name'),'') else s.project_owner_name end;
 part_capacity:=case when p_payload?'participation_capacity' then (p_payload->>'participation_capacity')::numeric else s.participation_capacity end;
 share_pct:=case when p_payload?'participation_share_percent' then (p_payload->>'participation_share_percent')::numeric else s.participation_share_percent end;
 generation:=coalesce(p_payload->>'generation_calc_method',s.generation_calc_method,'direct_full');
 monitor_url_value:=case when p_payload?'monitor_url' then nullif(btrim(p_payload->>'monitor_url'),'') else s.monitor_url end;
 if project='direct' then method:=null;owner_name:=null;part_capacity:=null;share_pct:=null;generation:='direct_full';
 elsif project<>'participation' or generation not in ('excluded','share_percent','capacity_ratio','direct_input')
   or method not in ('equity','bond','fund','other') or (coalesce(part_capacity,0)<=0 and coalesce(share_pct,0)<=0)
   or part_capacity<0 or share_pct<=0 or share_pct>100
   or part_capacity::text in ('NaN','Infinity','-Infinity') or share_pct::text in ('NaN','Infinity','-Infinity')
   or (generation='share_percent' and coalesce(share_pct,0)<=0)
   or (generation='capacity_ratio' and (coalesce((p_payload->>'capacity')::numeric,0)<=0 or coalesce(part_capacity,0)<=0)) then
   raise exception 'INVALID_PLANT_PARTICIPATION' using errcode='22023';
 end if;
 if order_value not between 0 and 9999 or length(owner_name)>120 or length(monitor_url_value)>1000
   or (p_payload?'monitor_url' and monitor_url_value is distinct from s.monitor_url and
     (s.monitor_url is null or (monitor_url_value is not null and monitor_url_value !~ '^https?://[^[:space:]]+$'))) then
   raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 name_value:=nullif(btrim(p_payload->>'name'),'');
 status_value:=nullif(btrim(p_payload->>'status'),'');
 status_value:=case when status_value in ('건설중','건설 중','공사 중') then '공사중' else status_value end;
 capacity_value:=(p_payload->>'capacity')::numeric;
 progress_value:=(p_payload->>'progress')::integer;
 location_value:=nullif(btrim(p_payload->>'location'),'');
 note_value:=nullif(btrim(p_payload->>'note'),'');
 fit:=coalesce(p_payload->>'image_fit',s.image_fit);
 focus:=coalesce(p_payload->>'image_focus',s.image_focus);
 photo_url:=case when p_payload?'image_url' then nullif(btrim(p_payload->>'image_url'),'') else s.image_url end;
 if photo_url is not null and photo_url is distinct from s.image_url and not private.erp_power_plant_photo_owned(c,photo_url) then
   raise exception 'COOP_PLANT_IMAGE_UNAUTHORIZED' using errcode='42501';
 end if;
 if p_payload?'image_fit' and p_payload->>'image_fit' is null or p_payload?'image_focus' and p_payload->>'image_focus' is null then
   raise exception 'INVALID_PLANT_INPUT' using errcode='22023';
 end if;
 if status_value is distinct from s.status then
   if status_value='운영중' then progress_value:=100;
   elsif status_value in ('준비중','공사중') and progress_value=100 then
     progress_value:=case status_value when '준비중' then 40 else 60 end;
   end if;
 end if;
 if p_payload?|array['monitor_id','monitor_public','monitor_expected'] then
   if not p_payload?&array['monitor_id','monitor_public','monitor_expected'] or jsonb_typeof(p_payload->'monitor_public') is distinct from 'boolean'
     or jsonb_typeof(p_payload->'monitor_expected') is distinct from 'object' then
     raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
   monitor_id:=nullif(p_payload->>'monitor_id','')::uuid;
   select * into prior from public.power_monitor_plants where dashboard_id=d and site_power_plant_id=chosen for update;
   if p_payload->'monitor_expected' is distinct from jsonb_build_object('id',prior.id,'visible',coalesce(prior.is_completed,false)) then
     raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';end if;
   if monitor_id is not null then
    select * into picked from public.power_monitor_plants where id=monitor_id and dashboard_id=d and is_active for update;
    if not found or (picked.site_power_plant_id is not null and picked.site_power_plant_id<>chosen) then
      raise exception 'MONITOR_LINK_REQUIRED' using errcode='42501';end if;
   end if;
   publish_monitor:=picked.id is not null and status_value is not distinct from '운영중' and (p_payload->>'monitor_public')::boolean;
   if prior.id is distinct from picked.id and prior.id is not null then
     update public.power_monitor_plants set site_power_plant_id=null,is_completed=false,updated_at=clock_timestamp() where id=prior.id and dashboard_id=d;
     touched_monitor:=true;
   end if;
   if picked.id is not null and (picked.site_power_plant_id,picked.is_completed) is distinct from (chosen,publish_monitor) then
     update public.power_monitor_plants set site_power_plant_id=chosen,is_completed=publish_monitor,updated_at=clock_timestamp() where id=picked.id and dashboard_id=d;
     touched_monitor:=true;
   end if;
   if touched_monitor then perform private.coop_power_plant_audit(c,'site.power_plant.monitor_visibility','site_power_plant',chosen,
     jsonb_build_object('monitor_id',picked.id,'visible',publish_monitor));end if;
 end if;
 if name_value is null or length(name_value)>120
  or (status_value is distinct from s.status and (status_value is null or status_value not in ('준비중','공사중','운영중','중단')))
  or capacity_value<0 or capacity_value::text in ('NaN','Infinity','-Infinity') or progress_value not between 0 and 100
  or length(location_value)>300 or length(note_value)>2000
 then raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 if (s.name,s.status,s.capacity,s.progress_rate,s.location,s.completion_date,s.public_note,s.image_url,s.image_fit,s.image_focus,
     s.display_order,s.project_type,s.participation_method,s.project_owner_name,s.participation_capacity,s.participation_share_percent,s.generation_calc_method,s.monitor_url)
    is not distinct from (name_value,status_value,capacity_value,progress_value,location_value,
     (p_payload->>'completion_date')::date,note_value,photo_url,fit,focus,
     order_value,project,method,owner_name,part_capacity,share_pct,generation,monitor_url_value) then
   return ops_reply||jsonb_build_object('id',s.id,'revision',s.updated_at,'changed',touched_monitor or coalesce((ops_reply->>'changed')::boolean,false));
 end if;
 update public.site_power_plants set name=name_value,status=status_value,capacity=capacity_value,progress_rate=progress_value,
  location=location_value,completion_date=(p_payload->>'completion_date')::date,
  public_note=note_value,image_url=photo_url,image_fit=fit,image_focus=focus,display_order=order_value,
  project_type=project,participation_method=method,project_owner_name=owner_name,participation_capacity=part_capacity,
  participation_share_percent=share_pct,generation_calc_method=generation,monitor_url=monitor_url_value,updated_at=clock_timestamp() where id=chosen and coop_id=c returning updated_at into next_revision;
 if d is not null and not p_payload?'monitor_id' and status_value is distinct from s.status then
  update public.power_monitor_plants set is_completed=(status_value='운영중'),updated_at=clock_timestamp()
   where dashboard_id=d and site_power_plant_id=chosen and is_active and is_completed is distinct from (status_value='운영중');
 end if;
 perform private.coop_power_plant_audit(c,'site.power_plant.edit','site_power_plant',chosen,
  jsonb_build_object('previous_status',s.status,'status',status_value));
 return ops_reply||jsonb_build_object('id',chosen,'revision',next_revision,'changed',true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
 raise exception 'INVALID_PLANT_INPUT' using errcode='22023';
end;$function$;
revoke all on function public.coop_power_plants(text,jsonb) from public,anon,service_role;
grant execute on function public.coop_power_plants(text,jsonb) to authenticated;
