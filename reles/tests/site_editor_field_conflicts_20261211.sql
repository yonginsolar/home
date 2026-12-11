-- Only for the socket-only fixture with the production function definitions and synthetic Auth.
\set ON_ERROR_STOP 1
do $$
begin
 if current_setting('listen_addresses') <> '' or not exists(select 1 from pg_settings where name='unix_socket_directories' and setting like '/private/tmp/coop-home-edits.%') then
  raise exception 'ISOLATED_FIXTURE_REQUIRED';
 end if;
end $$;

create function pg_temp.assert_ok(v boolean, label text) returns void language plpgsql as $$
begin if v is not true then raise exception 'failed: %',label; end if; end $$;
create function pg_temp.edit(path text[], a jsonb,b jsonb) returns jsonb language sql as $$
 select jsonb_build_object('path',path,'before',a,'after',b)
$$;
create function pg_temp.switch_fixture(c uuid,actor text default '00000000-0000-4000-9000-000000000099')
returns void language plpgsql as $$
begin
 perform set_config('fixture.coop',c::text,false);
 perform set_config('fixture.request',c::text,false);
 perform set_config('fixture.actor',actor,false);
 perform set_config('fixture.admin','true',false);
end $$;
create function pg_temp.synthetic_asset(c uuid, name text) returns text language sql immutable as $$
 select 'https://ifdqlwxgqgsvnawmhlfc.supabase.co/storage/v1/object/public/assets/site-home/'||c::text||'/'||name
$$;
insert into public.coops
select ('00000000-0000-4000-8000-00000000000'||i)::uuid,'합성 조합 '||i,case when i=2 then 'legacy_full' else 'site_member' end,true
from generate_series(1,9) i;
insert into public.site_sections
select id,'impact','참여 안내',true,3 from public.coops;
insert into storage.objects
select 'assets','site-home/'||c.id::text||'/'||p.name,'{"mimetype":"image/png"}'::jsonb from public.coops c
cross join (values('pc1.png'),('pc2.png'),('mobile1.png'),('new.png'),('about/old.screen.webp'),('about/new.screen.webp')) p(name);
insert into public.site_about(coop_id,title,subtitle,content,list_items,image_url,presentation)
select id,'이전 제목','부제','<p>이전 본문</p>','<li><strong>목록</strong></li>',
pg_temp.synthetic_asset(id,'about/old.screen.webp'),case when id::text like '%001' then '{"photo":"right","title_size":"large"}'::jsonb else '{}'::jsonb end
from public.coops where id::text not like '%009';
insert into public.site_home_settings(coop_id,hero_title,hero_slides_enabled,hero_slides,home_display_options)
select id,'한 장 배너',true,jsonb_build_array(
 jsonb_build_object('title','첫 배너','subtitle','첫 설명','overlay',35,'image_url',pg_temp.synthetic_asset(id,'pc1.png'),
 'mobile_image_url',pg_temp.synthetic_asset(id,'mobile1.png')),
 jsonb_build_object('title','둘째 배너','subtitle','둘째 설명','overlay',35,'image_url',pg_temp.synthetic_asset(id,'pc2.png'),'mobile_image_url','')),
 '{"slides":[{"mobile_fit":"contain","desktop_fit":"cover"},{}]}'::jsonb
from public.coops where id::text not like '%009';

create function pg_temp.test_case(c uuid) returns text language plpgsql as $$
declare r jsonb; latest jsonb; a jsonb; b jsonb; q jsonb; h jsonb; id1 text; id2 text; new_id text := '00000000-0000-4000-9100-000000000001';
begin
 perform pg_temp.switch_fixture(c);
 h:=public.get_site_editor_home(); id1:=h#>>'{hero_edit_ids,0}'; id2:=h#>>'{hero_edit_ids,1}';
 perform pg_temp.assert_ok(id1 is not null and id1<>id2,'deterministic legacy slide ids');
 a:=jsonb_build_array(pg_temp.edit(array['content'],'"<p>이전 본문</p>"','"<p>새 본문</p>"'),
      pg_temp.edit(array['image_url'],to_jsonb(pg_temp.synthetic_asset(c,'about/old.screen.webp')),to_jsonb(pg_temp.synthetic_asset(c,'about/new.screen.webp'))));
 r:=public.patch_site_editor_about(a);
 perform pg_temp.assert_ok(r->>'status'='saved','intro body + photo');
 perform pg_temp.switch_fixture(c,'00000000-0000-4000-9000-000000000098');
 b:=jsonb_build_array(pg_temp.edit(array['title'],'{"value":"이전 제목","runs":[]}','{"value":"제목만 수정","runs":[]}'));
 r:=public.patch_site_editor_about(b);latest:=r->'latest';
 perform pg_temp.assert_ok(r->>'status'='saved' and latest->>'content'='<p>새 본문</p>'
  and latest->>'image_url'=pg_temp.synthetic_asset(c,'about/new.screen.webp') and latest->>'list_items'='<li><strong>목록</strong></li>','same coop: no photo/body/format overwrite');
 r:=public.patch_site_editor_about(a);
 perform pg_temp.assert_ok(r->>'status'='unchanged','already applied edit not repeated');
 q:=jsonb_build_array(pg_temp.edit(array['title'],'{"value":"이전 제목","runs":[]}','{"value":"충돌 제목","runs":[]}'),
       pg_temp.edit(array['content'],'"<p>새 본문</p>"','"<p>미저장</p>"'));
 r:=public.patch_site_editor_about(q);
 perform pg_temp.assert_ok(r->>'status'='conflict' and r#>>'{conflicts,0,latest,value}'='제목만 수정' and r#>>'{latest,content}'='<p>새 본문</p>','overlap: atomic conflict with current value');
 if c::text like '%001' then
  r:=public.patch_site_editor_about(jsonb_build_array(pg_temp.edit(array['presentation','photo'],'"right"','"top"')));
  perform pg_temp.assert_ok(r#>>'{latest,presentation,photo}'='top' and r#>>'{latest,presentation,title_size}'='large','presentation field delta');
 else
  begin perform public.patch_site_editor_about(jsonb_build_array(pg_temp.edit(array['presentation','photo'],'null','"top"')));
   raise exception 'unexpected enhanced write'; exception when insufficient_privilege then null; end;
 end if;
 a:=jsonb_build_array(pg_temp.edit(array['slides',id1,'image_url'],to_jsonb(pg_temp.synthetic_asset(c,'pc1.png')),to_jsonb(pg_temp.synthetic_asset(c,'new.png'))),
       pg_temp.edit(array['slides',id1,'presentation','mobile_fit'],'"contain"','"cover"'));
 r:=public.patch_site_editor_home(a,false);latest:=r->'latest';
 perform pg_temp.assert_ok(r->>'status'='saved' and latest#>>'{hero_edit_ids,0}'=id1 and latest#>>'{hero_slides,0,mobile_image_url}'=pg_temp.synthetic_asset(c,'mobile1.png'),'save slide picture without losing mobile');
 b:=jsonb_build_array(pg_temp.edit(array['slides',id2,'title'],'{"value":"둘째 배너","runs":[]}','{"value":"둘째만 수정","runs":[]}'),
       pg_temp.edit(array['slides',id1,'subtitle'],'{"value":"첫 설명","runs":[]}','{"value":"첫 설명만 수정","runs":[]}'));
 r:=public.patch_site_editor_home(b,false);latest:=r->'latest';
 perform pg_temp.assert_ok(r->>'status'='saved' and latest#>>'{hero_slides,0,image_url}'=pg_temp.synthetic_asset(c,'new.png')
  and latest#>>'{home_display_options,slides,0,mobile_fit}'='cover' and latest#>>'{hero_slides,0,subtitle}'='첫 설명만 수정'
  and latest#>>'{hero_slides,1,title}'='둘째만 수정' and latest->>'hero_title'='한 장 배너','different slides and different fields in same slide preserved');
 q:=jsonb_build_array(pg_temp.edit(array['slides',id1,'image_url'],to_jsonb(pg_temp.synthetic_asset(c,'pc1.png')),to_jsonb(pg_temp.synthetic_asset(c,'pc2.png'))));
 r:=public.patch_site_editor_home(q,false);
 perform pg_temp.assert_ok(r->>'status'='conflict' and r#>>'{conflicts,0,latest}'=pg_temp.synthetic_asset(c,'new.png'),'photo overlap returns latest URL');
 r:=public.patch_site_editor_home(jsonb_build_array(pg_temp.edit(array['slide_order'],jsonb_build_array(id1,id2),jsonb_build_array(id2,id1))),false);
 perform pg_temp.assert_ok(r#>>'{latest,hero_edit_ids,0}'=id2 and r#>>'{latest,hero_slides,1,image_url}'=pg_temp.synthetic_asset(c,'new.png')
  and r#>>'{latest,home_display_options,slides,1,mobile_fit}'='cover','reorder carries exact photo and presentation');
 r:=public.patch_site_editor_home(jsonb_build_array(pg_temp.edit(array['slides',id1,'title'],'{"value":"첫 배너","runs":[]}','{"value":"위치와 무관","runs":[]}')),false);
 perform pg_temp.assert_ok(r#>>'{latest,hero_slides,1,title}'='위치와 무관','edit after other tab reorders tracks logical slide');
 q:=jsonb_build_array(pg_temp.edit(array['slide_order'],jsonb_build_array(id2,id1),jsonb_build_array(id2)),
  pg_temp.edit(array['slides',id1],private.site_editor_home_model(r->'latest')#>array['slides',id1],'null'));
 r:=public.patch_site_editor_home(q,false);
 perform pg_temp.assert_ok(r->>'status'='saved' and jsonb_array_length(r#>'{latest,hero_slides}')=1,'remove one slide');
 r:=public.patch_site_editor_home(jsonb_build_array(pg_temp.edit(array['slides',id1,'presentation','mobile_position'],'null','"top"')),false);
 perform pg_temp.assert_ok(r->>'status'='conflict' and r#>>'{conflicts,0,missing_slide}'='true','removed slide not recreated by an optional field');
 q:=jsonb_build_array(pg_temp.edit(array['slide_order'],jsonb_build_array(id2),jsonb_build_array(id2,new_id)),
  pg_temp.edit(array['slides',new_id],'null',jsonb_build_object('image_url',pg_temp.synthetic_asset(c,'pc1.png'),'title','{"value":"추가","runs":[]}'::jsonb,
   'subtitle','{"value":"","runs":[]}'::jsonb,'button_label','{"value":"","runs":[]}'::jsonb,'overlay',35,'presentation','{}'::jsonb)));
 r:=public.patch_site_editor_home(q,false);
 perform pg_temp.assert_ok(r->>'status'='saved' and r#>>'{latest,hero_edit_ids,1}'=new_id,'add + persist slide identity');
 r:=public.patch_site_editor_home(q,false);perform pg_temp.assert_ok(r->>'status'='unchanged','repeated add not duplicated');
 begin perform public.patch_site_editor_home(jsonb_build_array(pg_temp.edit(array['home','updated_at'],'null','"2026-12-01"')),false);
  raise exception 'invalid key accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.patch_site_editor_about(jsonb_build_array(pg_temp.edit(array['image_url'],to_jsonb(pg_temp.synthetic_asset(c,'about/new.screen.webp')),
  to_jsonb(pg_temp.synthetic_asset('00000000-0000-4000-8000-000000000009','about/new.screen.webp')))));
  raise exception 'foreign photo accepted'; exception when insufficient_privilege then null; end;
 perform set_config('fixture.request','00000000-0000-4000-8000-000000000009',false);
 begin perform public.patch_site_editor_home('[]',false);raise exception 'cross coop permitted'; exception when insufficient_privilege then null; end;
 begin perform public.patch_site_editor_about('[]');raise exception 'cross coop permitted'; exception when insufficient_privilege then null; end;
 perform pg_temp.switch_fixture(c); perform set_config('fixture.admin','false',false);
 begin perform public.get_site_editor_home();raise exception 'non-admin permitted'; exception when insufficient_privilege then null; end;
 perform pg_temp.switch_fixture(c);perform set_config('fixture.closed','true',false);
 begin perform public.patch_site_editor_about(jsonb_build_array(pg_temp.edit(array['subtitle'],'{"value":"부제","runs":[]}','{"value":"저장차단","runs":[]}')));
  raise exception 'closed coop allowed'; exception when insufficient_privilege then null; end;
 perform set_config('fixture.closed','false',false);
 return 'PASS '||c::text;
end $$;
-- The private model is only used here to build the deletion fixture before acting as an API caller.
select pg_temp.test_case(id) from public.coops where substring(id::text from 36)::int between 1 and 3 order by id;
select pg_temp.assert_ok(not has_function_privilege('anon','public.get_site_editor_home()','EXECUTE')
 and not has_function_privilege('anon','public.patch_site_editor_about(jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','private.site_editor_home_snapshot(uuid)','EXECUTE')
 and has_function_privilege('authenticated','public.patch_site_editor_home(jsonb,boolean)','EXECUTE'),'RPC ACL');
set role authenticated;
select pg_temp.switch_fixture('00000000-0000-4000-8000-000000000001');
select pg_temp.assert_ok(public.get_site_editor_home()-'hero_edit_ids'=public.get_my_home_settings(),'existing settings response parity');
do $$
begin
 begin perform public.upsert_about_with_text_styles('과거 창','부제','과거 글','','','{}');
  raise exception 'stale legacy introduction write accepted'; exception when sqlstate 'PT409' then null; end;
 begin perform public.upsert_site_home_settings_v6('{"p_hero_slides":[]}','{}');
  raise exception 'stale legacy slide write accepted'; exception when sqlstate 'PT409' then null; end;
end $$;
select pg_temp.switch_fixture('00000000-0000-4000-8000-000000000009');
select pg_temp.assert_ok(public.patch_site_editor_home('[{"path":["home","hero_title"],"before":{"value":"","runs":[]},"after":{"value":"첫 저장","runs":[]}}]',false)->>'status'='saved',
  'first settings write from authenticated');
select pg_temp.assert_ok(public.patch_site_editor_about('[{"path":["title"],"before":{"value":"","runs":[]},"after":{"value":"첫 소개","runs":[]}}]')->>'status'='saved',
  'first about write from authenticated');
explain (analyze,buffers) select public.get_site_editor_home();
reset role;
explain (analyze,buffers) select * from public.site_home_settings where coop_id='00000000-0000-4000-8000-000000000009' for update;
