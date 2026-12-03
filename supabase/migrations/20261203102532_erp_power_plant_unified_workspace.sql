-- Additive photo preferences; existing records retain their original image and progress.
set local lock_timeout = '4s';
alter table public.site_power_plants
 add column image_fit text not null default 'cover'
   constraint site_power_plants_image_fit_check check (image_fit in ('cover','contain')),
 add column image_focus text not null default 'center center'
   constraint site_power_plants_image_focus_check check (image_focus in (
    'left top','center top','right top','left center','center center','right center','left bottom','center bottom','right bottom'));

create function private.erp_power_plant_photo_owned(p_coop uuid,p_url text)
 returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from storage.objects o where o.bucket_id='assets'
  and o.name ~ ('^site-home/'||p_coop::text||'/power-plants/[0-9a-f-]{36}[.](jpg|jpeg|png|webp|heic|heif)([.]screen[.]webp)?$')
  and p_url='https://ifdqlwxgqgsvnawmhlfc.supabase.co/storage/v1/object/public/assets/'||o.name)
$$;
revoke all on function private.erp_power_plant_photo_owned(uuid,text) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.coop_power_plant_access()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select c.id from public.coops c
 where c.id=public.get_my_coop_id() and c.id=public.get_request_erp_coop_id()
  and c.is_active is true and not private.service_contract_closed(c.id) and not private.erp_demo_is_actor()
  and auth.uid() is not null and public.erp_can_access('site.admin') is true
  and exists(select 1 from public.ref_employees e where e.coop_id=c.id and e.auth_user_id=auth.uid() and e.is_active is true)
$function$;

-- Dashboard -> monitor row -> site row is the same lock order as the legacy writer.
create function private.erp_power_plant_row_visibility(p_dashboard uuid,p_coop uuid,p_id uuid,p_visible boolean,p_expected boolean,p_platform boolean,p_expected_site uuid)
 returns jsonb language plpgsql set search_path='' as $$
declare d public.power_monitor_dashboards; m public.power_monitor_plants;
begin
 if p_visible is null or p_expected is null then raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 if p_platform then d:=private.power_monitor_lock_dashboard(p_dashboard);
 else
  if p_coop is null or p_coop is distinct from private.coop_power_plant_access() then
   raise exception 'COOP_POWER_PLANT_DENIED' using errcode='42501';end if;
  select * into d from public.power_monitor_dashboards where id=p_dashboard and coop_id=p_coop for update;
 end if;
 if d.id is null or d.coop_id is distinct from p_coop then
  raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';end if;
 select * into m from public.power_monitor_plants where dashboard_id=d.id and id=p_id and is_active for update;
 if not found or m.site_power_plant_id is null or m.site_power_plant_id is distinct from p_expected_site
   then raise exception 'MONITOR_LINK_REQUIRED' using errcode='PT409';end if;
 if p_visible and not exists(select 1 from public.site_power_plants s where s.id=m.site_power_plant_id and s.coop_id=p_coop and s.status='운영중') then
  raise exception 'MONITOR_NOT_OPERATING' using errcode='22023';end if;
 if m.is_completed is distinct from p_visible then
  if m.is_completed is distinct from p_expected then raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';end if;
  update public.power_monitor_plants set is_completed=p_visible,updated_at=clock_timestamp() where id=m.id;
  if p_platform then
   perform public.platform_write_audit_log(p_coop,'platform.power_monitor.visibility','power_monitor_plant',m.id::text,
      '발전소 모니터 공개 변경',jsonb_build_object('previous',m.is_completed,'visible',p_visible));
  else
   perform private.coop_power_plant_audit(p_coop,'site.power_plant.monitor_visibility','site_power_plant',m.site_power_plant_id,
      jsonb_build_object('monitor_id',m.id,'previous',m.is_completed,'visible',p_visible));
  end if;
 end if;
 return jsonb_build_object('visible',p_visible,'changed',m.is_completed is distinct from p_visible,
   'settings_revision',private.power_monitor_revision(private.power_monitor_settings_state(d.id)));
end;$$;
revoke all on function private.erp_power_plant_row_visibility(uuid,uuid,uuid,boolean,boolean,boolean,uuid) from public,anon,authenticated;

create function public.platform_power_plant_visibility(p_dashboard uuid,p_coop uuid,p_plant uuid,p_visible boolean,p_expected boolean,p_expected_site uuid)
 returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare d public.power_monitor_dashboards;
begin
 if p_plant is not null then
  return private.erp_power_plant_row_visibility(p_dashboard,p_coop,p_plant,p_visible,p_expected,true,p_expected_site);
 end if;
 if p_visible is null or p_expected is null then raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 d:=private.power_monitor_lock_dashboard(p_dashboard);
 if d.coop_id is distinct from p_coop then raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';end if;
 if d.is_public is distinct from p_visible then
  if d.is_public is distinct from p_expected then raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';end if;
  update public.power_monitor_dashboards set is_public=p_visible,updated_at=clock_timestamp(),updated_by=auth.uid() where id=d.id;
  if p_coop is not null then
   perform public.platform_write_audit_log(p_coop,'platform.power_monitor.visibility','power_monitor_dashboard',d.id::text,
      '홈페이지 공개 모니터 변경',jsonb_build_object('previous',d.is_public,'visible',p_visible));
  end if;
 end if;
 return jsonb_build_object('visible',p_visible,'changed',d.is_public is distinct from p_visible,
   'settings_revision',private.power_monitor_revision(private.power_monitor_settings_state(d.id)));
end;$$;
revoke all on function public.platform_power_plant_visibility(uuid,uuid,uuid,boolean,boolean,uuid) from public,anon,authenticated;
grant execute on function public.platform_power_plant_visibility(uuid,uuid,uuid,boolean,boolean,uuid) to authenticated;

-- Delegate existing site-field validation and permissions to the deployed writer.
-- Linking, photo settings and the visibility choice are part of that same transaction.
create function public.platform_save_unified_power_plant(p_coop uuid,p_dashboard uuid,p_monitor uuid,p_plant jsonb)
 returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare d public.power_monitor_dashboards; prior public.power_monitor_plants; picked public.power_monitor_plants;
 s public.site_power_plants; site_id uuid; result jsonb;
 expected text:=p_plant->>'monitor_revision';
 fit text:=p_plant->>'image_fit'; focus text:=p_plant->>'image_focus';
 next_status text:=p_plant->>'status'; requested boolean;
begin
 if auth.uid() is null or not coalesce(public.is_platform_admin(),false) or private.erp_demo_is_actor() then
   raise exception 'PLATFORM_ADMIN_REQUIRED' using errcode='42501';end if;
 if p_coop is null or not exists(select 1 from public.coops c where c.id=p_coop and c.is_active) then
   raise exception 'COOP_NOT_FOUND' using errcode='42501';end if;
 if jsonb_typeof(p_plant) is distinct from 'object' or fit is null or focus is null then
   raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 site_id:=nullif(p_plant->>'site_power_plant_id','')::uuid;
 if p_dashboard is not null then
  d:=private.power_monitor_lock_dashboard(p_dashboard);
  if d.coop_id is distinct from p_coop or expected is distinct from private.power_monitor_revision(private.power_monitor_settings_state(d.id)) then
   raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';end if;
  select * into prior from public.power_monitor_plants where dashboard_id=d.id and site_power_plant_id=site_id;
  if p_monitor is not null then
   select * into picked from public.power_monitor_plants where dashboard_id=d.id and id=p_monitor and is_active;
   if not found or (picked.site_power_plant_id is not null and picked.site_power_plant_id is distinct from site_id) then
     raise exception 'POWER_MONITOR_MAPPING_CONFLICT' using errcode='PT409';end if;
  end if;
 elsif p_monitor is not null or exists(select 1 from public.power_monitor_dashboards dash where dash.coop_id=p_coop) then
  raise exception 'POWER_MONITOR_SETTINGS_CHANGED' using errcode='PT409';
 end if;
 if p_plant?'monitor_public' and jsonb_typeof(p_plant->'monitor_public') is distinct from 'boolean' then
  raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 select * into s from public.site_power_plants where id=site_id and coop_id=p_coop;
 requested:=case when next_status is distinct from '운영중' then false
   when p_plant?'monitor_public' then (p_plant->>'monitor_public')::boolean
   when p_monitor is distinct from prior.id or s.status is distinct from next_status then true else coalesce(prior.is_completed,false) end;
 if next_status='운영중' and s.status is distinct from next_status then
  p_plant:=jsonb_set(p_plant,'{progress_rate}','100');
 end if;
 result:=public.platform_upsert_power_monitor_site_plant(p_coop,null,null,p_plant);
 site_id:=(result->>'site_power_plant_id')::uuid;
 update public.site_power_plants set image_fit=fit,image_focus=focus where coop_id=p_coop and id=site_id;
 if prior.id is not null and prior.id is distinct from p_monitor then
  update public.power_monitor_plants set site_power_plant_id=null,is_completed=false,updated_at=clock_timestamp()
   where dashboard_id=d.id and id=prior.id;
 end if;
 if picked.id is not null and (picked.site_power_plant_id,picked.is_completed) is distinct from (site_id,requested) then
  update public.power_monitor_plants set site_power_plant_id=site_id,is_completed=requested,updated_at=clock_timestamp()
   where dashboard_id=d.id and id=picked.id;
 end if;
 if d.id is not null and (prior.id,prior.is_completed) is distinct from (picked.id,case when picked.id is not null then requested end) then
  perform public.platform_write_audit_log(p_coop,'platform.power_monitor.integrated_link','site_power_plant',site_id::text,
   '발전소 모니터 연결 및 공개 변경',jsonb_build_object('previous_monitor_id',prior.id,'monitor_id',picked.id,'visible',picked.id is not null and requested));
 end if;
 return result||jsonb_build_object('settings_revision',private.power_monitor_revision(private.power_monitor_settings_state(d.id)));
end;$$;
revoke all on function public.platform_save_unified_power_plant(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.platform_save_unified_power_plant(uuid,uuid,uuid,jsonb) to authenticated;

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
begin
 if p_action='access' then return jsonb_build_object('allowed',c is not null);end if;
 if c is null then raise exception 'COOP_POWER_PLANT_DENIED' using errcode='42501';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>12000 then
  raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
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
   'import_allowed',exists(select 1 from public.power_monitor_dashboards dash where dash.id=d and dash.public_slug='hwaseong-renewable-energy'),
   'plants',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'capacity',t.capacity,'status',t.status,
    'location',t.location,'progress',t.progress_rate,'image_url',t.image_url,'image_fit',t.image_fit,'image_focus',t.image_focus) order by t.display_order,t.name,t.id) from public.site_power_plants t where t.coop_id=c),'[]'),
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
 if p_action is null or p_action not in ('read','save') then raise exception 'INVALID_PLANT_ACTION' using errcode='22023';end if;
 chosen:=nullif(p_payload->>'id','')::uuid;
 if p_action='read' and p_payload-array['id']='{}' then
  select * into s from public.site_power_plants where id=chosen and coop_id=c;
  if not found then raise exception 'COOP_PLANT_NOT_FOUND' using errcode='42501';end if;
  return jsonb_build_object('id',s.id,'name',s.name,'status',s.status,'capacity',s.capacity,'progress',s.progress_rate,
   'location',s.location,'completion_date',s.completion_date,'area',s.area,'note',s.public_note,'revision',s.updated_at,'image_url',s.image_url,'image_fit',s.image_fit,'image_focus',s.image_focus);
 end if;
 if p_action<>'save' or not (p_payload ?& array['id','revision','name','status','capacity','progress','location','completion_date','area','note'])
  or p_payload-array['id','revision','name','status','capacity','progress','location','completion_date','area','note','image_url','image_fit','image_focus']<>'{}' then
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
 if name_value is null or length(name_value)>120
  or (status_value is distinct from s.status and (status_value is null or status_value not in ('준비중','공사중','운영중','중단')))
  or capacity_value<0 or capacity_value::text in ('NaN','Infinity','-Infinity') or progress_value not between 0 and 100
  or length(location_value)>300 or length(p_payload->>'area')>120 or length(note_value)>2000
 then raise exception 'INVALID_PLANT_INPUT' using errcode='22023';end if;
 if (s.name,s.status,s.capacity,s.progress_rate,s.location,s.completion_date,s.area,s.public_note,s.image_url,s.image_fit,s.image_focus)
    is not distinct from (name_value,status_value,capacity_value,progress_value,location_value,
     (p_payload->>'completion_date')::date,nullif(btrim(p_payload->>'area'),''),note_value,photo_url,fit,focus) then
   return jsonb_build_object('id',s.id,'revision',s.updated_at,'changed',false);
 end if;
 update public.site_power_plants set name=name_value,status=status_value,capacity=capacity_value,progress_rate=progress_value,
  location=location_value,completion_date=(p_payload->>'completion_date')::date,area=nullif(btrim(p_payload->>'area'),''),
  public_note=note_value,image_url=photo_url,image_fit=fit,image_focus=focus,updated_at=clock_timestamp() where id=chosen and coop_id=c returning updated_at into next_revision;
 if d is not null and status_value is distinct from s.status then
  update public.power_monitor_plants set is_completed=(status_value='운영중'),updated_at=clock_timestamp()
   where dashboard_id=d and site_power_plant_id=chosen and is_active and is_completed is distinct from (status_value='운영중');
 end if;
 perform private.coop_power_plant_audit(c,'site.power_plant.edit','site_power_plant',chosen,
  jsonb_build_object('previous_status',s.status,'status',status_value));
 return jsonb_build_object('id',chosen,'revision',next_revision,'changed',true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
 raise exception 'INVALID_PLANT_INPUT' using errcode='22023';
end;$function$;

CREATE OR REPLACE FUNCTION public.platform_get_power_monitor_admin_v3(p_scope_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb:=public.platform_get_power_monitor_admin_v2(p_scope_key);
begin
 v:=jsonb_set(v,'{available_homepage_plants}',coalesce((
  select jsonb_agg(item.value||jsonb_build_object('image_fit',s.image_fit,'image_focus',s.image_focus,'progress_rate',s.progress_rate) order by item.ordinality)
  from jsonb_array_elements(coalesce(v->'available_homepage_plants','[]')) with ordinality item(value,ordinality)
  left join public.site_power_plants s on s.id=(item.value->>'id')::uuid and s.coop_id=(item.value->>'coop_id')::uuid
 ),'[]'),true);
 return v||jsonb_build_object('settings_revision',private.power_monitor_revision(
   private.power_monitor_settings_state(nullif(v#>>'{dashboard,id}','')::uuid)));
end;$function$;

CREATE OR REPLACE FUNCTION public.platform_get_site_power_plant_editor(p_coop_id uuid, p_site_power_plant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_platform_admin() then
    raise exception 'PLATFORM_ADMIN_REQUIRED';
  end if;

  if p_coop_id is null or p_site_power_plant_id is null then
    raise exception 'REQUIRED_FIELD_MISSING';
  end if;

  select jsonb_build_object(
      'id', sp.id,
      'name', sp.name,
      'capacity_kw', sp.capacity,
      'status', sp.status,
      'display_order', sp.display_order,
      'progress_rate', sp.progress_rate,
      'location', sp.location,
      'area', sp.area,
      'completion_date', sp.completion_date,
      'image_url', sp.image_url, 'image_fit', sp.image_fit, 'image_focus', sp.image_focus,
      'monitor_url', sp.monitor_url,
      'project_type', sp.project_type,
      'participation_method', sp.participation_method,
      'project_owner_name', sp.project_owner_name,
      'participation_capacity', sp.participation_capacity,
      'participation_share_percent', sp.participation_share_percent,
      'generation_calc_method', sp.generation_calc_method,
      'public_note', sp.public_note,
      'updated_at', sp.updated_at
  )
    into v_result
  from public.site_power_plants sp
  where sp.id = p_site_power_plant_id
    and sp.coop_id = p_coop_id;

  if v_result is null then
    raise exception 'SITE_POWER_PLANT_COOP_MISMATCH';
  end if;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_power_monitor_home(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with scope as (
  select id,coop_id,date_trunc('month',now() at time zone 'Asia/Seoul')::date as this_month
  from public.power_monitor_dashboards
  where is_public and public_slug=p_slug and public_slug='hwaseong-renewable-energy'
 ), base as (
  select d.*,public.get_public_power_monitor(p_slug) as report from scope d
 ), history as (
  select m.month_start,sum(m.kwh) kwh,count(*) num_sources
  from scope d join public.power_monitor_plants p on p.dashboard_id=d.id and p.is_active
  join public.power_monitor_monthly_generation m on m.plant_id=p.id
  where m.month_start>=d.this_month-interval '11 months' and m.month_start<d.this_month
    and m.kwh>=0 and m.kwh::text not in ('NaN','Infinity','-Infinity')
    and (p.is_completed or (
      m.fetched_at>=((m.month_start+interval '1 month') at time zone 'Asia/Seoul')
      and exists(select 1 from public.site_power_plants s where s.id=p.site_power_plant_id and s.coop_id=d.coop_id)))
  group by m.month_start
 )
 select coalesce((
  select b.report||jsonb_build_object(
   'history_closed',coalesce((select jsonb_agg(jsonb_build_object('month',h.month_start,'kwh',h.kwh,'sources',h.num_sources)
    order by h.month_start) from history h),'[]'),
   'plants',coalesce((
    select jsonb_agg(row.value||jsonb_build_object('site_plant_id',s.id,'image_url',s.image_url,'image_fit',s.image_fit,'image_focus',s.image_focus,'confirmed_month',m.month_start,
     'current_kw',ss.current_kw,'today_kwh',ss.today_kwh,'lifetime_kwh',ss.lifetime_kwh,
     'confirmed_month_kwh',case when m.kwh>=0 and m.kwh::text not in ('NaN','Infinity','-Infinity') then m.kwh end)
      order by row.ordinality)
    from jsonb_array_elements(coalesce(b.report->'plants','[]')) with ordinality as row(value,ordinality)
    join public.power_monitor_plants p on p.dashboard_id=b.id and p.display_order=(row.value->>'display_order')::integer
      and p.is_active and p.is_completed
    left join public.site_power_plants s on s.id=p.site_power_plant_id and s.coop_id=b.coop_id
    left join public.power_monitor_snapshots ss on ss.plant_id=p.id
    left join public.power_monitor_monthly_generation m on m.plant_id=p.id and m.month_start=b.this_month
   ),'[]'))
  from base b
 ),'{}'::jsonb)
$function$;
