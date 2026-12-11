-- Compare editor deltas under the same tenant lock as the existing homepage writer.
-- No backfill or change to public settings/read contracts.
alter table public.site_home_settings add column hero_edit_keys jsonb;

create table private.site_editor_about_patch_state (
  coop_id uuid primary key references public.coops(id) on delete cascade
);
alter table private.site_editor_about_patch_state enable row level security;
revoke all on table private.site_editor_about_patch_state from public,anon,authenticated,service_role;

create function private.site_editor_coop() returns uuid
language plpgsql stable set search_path = '' as $$
declare c uuid := public.get_my_coop_id();
begin
  if auth.uid() is null or c is null or public.get_request_erp_coop_id() is distinct from c
    or public.is_home_admin() is not true
    or not exists (select 1 from public.coops where id = c and is_active) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return c;
end $$;

-- Missing optional keys use JSON null on the wire. Do not replace sibling keys.
create function private.site_editor_put(doc jsonb, path text[], value jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text := path[1]; child jsonb;
begin
  if cardinality(path) = 1 then
    return case when value = 'null'::jsonb then doc - k else doc || jsonb_build_object(k, value) end;
  end if;
  child := private.site_editor_put(coalesce(doc->k, '{}'::jsonb), path[2:cardinality(path)], value);
  return case when child = '{}'::jsonb then doc - k else doc || jsonb_build_object(k, child) end;
end $$;

create function private.site_editor_slide_id(k text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(k ~ '^(s-[0-9a-f]{32}-[1-4]|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$', false)
$$;

create function private.site_editor_merge(kind text, live jsonb, edits jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare e jsonb; path text[]; k text; n integer; before_value jsonb; after_value jsonb; actual jsonb;
  value jsonb := live; conflicts jsonb := '[]'; visited jsonb := '[]';
begin
  if jsonb_typeof(edits) is distinct from 'array' or octet_length(edits::text) > 1000000
    or jsonb_array_length(edits) > 220 then raise exception 'SITE_EDITOR_EDITS_INVALID' using errcode = '22023'; end if;
  for e in select a.value from jsonb_array_elements(edits) a loop
    if jsonb_typeof(e) is distinct from 'object' or not (e ?& array['path','before','after'])
      or e - array['path','before','after'] <> '{}'::jsonb
      or jsonb_typeof(e->'path') is distinct from 'array'
      or exists (select 1 from jsonb_array_elements(e->'path') a where jsonb_typeof(a.value) is distinct from 'string') then
      raise exception 'SITE_EDITOR_EDITS_INVALID' using errcode = '22023';
    end if;
    path := array(select jsonb_array_elements_text(e->'path')); n := cardinality(path); k := path[1];
    if n < 1 or n > 5 or exists (select 1 from unnest(path) x where x !~ '^[A-Za-z0-9_-]{1,80}$')
      or visited @> jsonb_build_array(e->'path') then raise exception 'SITE_EDITOR_PATH_INVALID' using errcode = '22023'; end if;
    visited := visited || jsonb_build_array(e->'path');
    before_value := e->'before'; after_value := e->'after';
    if not coalesce(case kind
      when 'about' then
        (n = 1 and k in ('title','subtitle','content','list_items','image_url'))
        or (n = 2 and k = 'presentation' and path[2] in ('title_size','body_size','title_align','body_align','photo','alt'))
      when 'home' then
        (n = 1 and k = 'slide_order' and jsonb_typeof(after_value) = 'array')
        or (n = 2 and k = 'home' and (live->'home') ? path[2] and path[2] <> 'home_display_options')
        or (n between 3 and 5 and k = 'home' and path[2] = 'home_display_options' and path[3] in ('text','hero','enhancements'))
        or (k = 'slides' and private.site_editor_slide_id(path[2]) and (
          (n = 2 and (before_value = 'null'::jsonb or after_value = 'null'::jsonb))
          or (n = 3 and path[3] in ('image_url','mobile_image_url','title','subtitle','button_label','button_url','link_url','image_position','text_align','text_position','overlay'))
          or (n between 4 and 5 and path[3] = 'presentation' and path[4] <> 'text_styles')
        ))
      else false end,false) then raise exception 'SITE_EDITOR_PATH_INVALID' using errcode = '22023'; end if;
    if before_value = after_value then continue; end if;
    actual := coalesce(live #> path, 'null'::jsonb);
    if kind = 'home' and k = 'slides' and n >= 3 and not ((live->'slides') ? path[2]) then
      conflicts := conflicts || jsonb_build_array(jsonb_build_object('path', path, 'latest', null, 'missing_slide', true));
    elsif actual = after_value then
      continue; -- A previously committed (or identical concurrent) edit is not a second write.
    elsif actual is distinct from before_value then
      conflicts := conflicts || jsonb_build_array(jsonb_build_object('path', path, 'latest', actual));
    else
      value := private.site_editor_put(value, path, after_value);
    end if;
  end loop;
  return jsonb_build_object('value', value, 'conflicts', conflicts);
end $$;

create function private.site_editor_caption(value text, runs jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('value', coalesce(value, ''), 'runs', coalesce(runs, '[]'::jsonb))
$$;

create function private.site_editor_about_model(a jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'title', private.site_editor_caption(a->>'title', a#>'{text_styles,aboutTitle}'),
    'subtitle', private.site_editor_caption(a->>'subtitle', a#>'{text_styles,aboutSubtitle}'),
    'list_items', private.site_editor_caption(a->>'list_items', a#>'{text_styles,aboutList}'),
    'content', coalesce(a->>'content', ''), 'image_url', coalesce(a->>'image_url', ''),
    'presentation', coalesce(a->'presentation', '{}'::jsonb))
$$;

create function private.patch_site_editor_about(p_edits jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.site_editor_coop(); row_data jsonb; live jsonb; merged jsonb; v jsonb; styles jsonb;
  style_key text; field_key text; next_photo text; existed boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('site.about.edit:' || c::text, 0));
  select to_jsonb(a) into row_data from public.site_about a where a.coop_id = c for update;
  existed := found;
  live := private.site_editor_about_model(row_data);
  if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_edits) = 'array' then p_edits else '[]'::jsonb end) e
      where e#>>'{path,0}' = 'presentation')
    and private.platform_features(c)->'about_presentation' is distinct from 'true'::jsonb then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  merged := private.site_editor_merge('about', live, p_edits); v := merged->'value';
  if merged->'conflicts' <> '[]'::jsonb then
    return jsonb_build_object('status','conflict','latest',coalesce(row_data,'{}'::jsonb),'conflicts',merged->'conflicts');
  elsif v = live then
    return jsonb_build_object('status','unchanged','latest',coalesce(row_data,'{}'::jsonb));
  end if;
  styles := coalesce(row_data->'text_styles', '{}'::jsonb);
  for field_key, style_key in select * from (values ('title','aboutTitle'),('subtitle','aboutSubtitle'),('list_items','aboutList')) f loop
    if jsonb_typeof(v#>array[field_key,'value']) is distinct from 'string'
      or jsonb_typeof(v#>array[field_key,'runs']) is distinct from 'array'
      or (v->field_key) - array['value','runs'] <> '{}'::jsonb then raise exception 'ABOUT_VALUE_INVALID' using errcode = '22023'; end if;
    if v->field_key is distinct from live->field_key then
      styles := styles - style_key;
      if v#>array[field_key,'runs'] <> '[]'::jsonb then styles := styles || jsonb_build_object(style_key,v#>array[field_key,'runs']); end if;
    end if;
  end loop;
  styles := public.validate_site_text_styles(styles,jsonb_build_object('aboutTitle',v#>>'{title,value}','aboutSubtitle',v#>>'{subtitle,value}','aboutList',v#>>'{list_items,value}'));
  if jsonb_typeof(v->'content') is distinct from 'string' or jsonb_typeof(v->'image_url') is distinct from 'string' then
    raise exception 'ABOUT_VALUE_INVALID' using errcode = '22023';
  end if;
  next_photo := v->>'image_url';
  if v->'image_url' is distinct from live->'image_url' and next_photo <> '' then
    perform private.validate_hero_mobile_image(c, next_photo);
  end if;
  if not existed then
    insert into public.site_about as a (coop_id, id, title, subtitle, content, list_items, image_url, text_styles, presentation)
    values(c,1,v#>>'{title,value}',v#>>'{subtitle,value}',v->>'content',v#>>'{list_items,value}', next_photo,styles,coalesce(v->'presentation','{}'::jsonb))
    on conflict (coop_id) do nothing returning to_jsonb(a) into row_data;
    if not found then
      -- An old insert outside this advisory lock cannot be overwritten.
      select to_jsonb(a) into row_data from public.site_about a where a.coop_id = c;
      return jsonb_build_object('status','conflict','latest',coalesce(row_data,'{}'::jsonb),'conflicts',
        jsonb_build_array(jsonb_build_object('path',array['about_created'],'latest',private.site_editor_about_model(row_data))));
    end if;
  else
    update public.site_about a set
      title = case when v#>'{title,value}' is distinct from live#>'{title,value}' then v#>>'{title,value}' else a.title end,
      subtitle = case when v#>'{subtitle,value}' is distinct from live#>'{subtitle,value}' then v#>>'{subtitle,value}' else a.subtitle end,
      list_items = case when v#>'{list_items,value}' is distinct from live#>'{list_items,value}' then v#>>'{list_items,value}' else a.list_items end,
      content = case when v->'content' is distinct from live->'content' then v->>'content' else a.content end,
      image_url = case when v->'image_url' is distinct from live->'image_url' then next_photo else a.image_url end,
      text_styles = styles, presentation = coalesce(v->'presentation','{}'::jsonb), updated_at = clock_timestamp()
    where a.coop_id = c returning to_jsonb(a) into row_data;
  end if;
  insert into private.site_editor_about_patch_state(coop_id) values(c) on conflict do nothing;
  return jsonb_build_object('status','saved','latest',row_data);
end $$;

create function public.patch_site_editor_about(p_edits jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.patch_site_editor_about(p_edits)
$$;

-- Keys are private editor metadata, not included in the public JSON/renderer.
-- If an old writer changes the deck without these keys, invalidate the mapping
-- and fail closed for stale edits. Unchanged legacy decks get deterministic IDs.
create function private.site_editor_deck_fingerprint(slides jsonb, options jsonb) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_array(slides, options->'slides')::text,'UTF8')),'hex')
$$;

create function private.site_editor_home_snapshot(p_coop uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare raw jsonb; k jsonb; ids jsonb; sig text;
begin
  select jsonb_build_object(
    'coop_name', c.coop_name,
    'runtime_profile', c.runtime_profile,
    'public_home_url', coalesce(route.public_home_url, ''),
    'home_template', coalesce(s.home_template, case when c.runtime_profile = 'legacy_full' then 'community' else 'simple' end),
    'home_layout_mode', coalesce(s.home_layout_mode, 'existing'),
    'home_title_font', coalesce(s.home_title_font, 'legacy'),
    'home_body_font', coalesce(s.home_body_font, 'legacy'),
    'home_external_fonts', coalesce(s.home_external_fonts, '{}'::jsonb), 'text_styles', s.text_styles,
    'external_font_rights_confirmed', s.home_external_font_ack is not null,
    'updated_at', s.updated_at,
    'hero_content_visible', coalesce(s.hero_content_visible, true),
    'hero_text_position', coalesce(s.hero_text_position,'center'),
    'home_display_options', coalesce(s.home_display_options,'{}'::jsonb),
    'hero_slides', coalesce(s.hero_slides, '[]'::jsonb), 'hero_slides_enabled', coalesce(s.hero_slides_enabled,false), 'hero_autoplay', coalesce(s.hero_autoplay,true), 'hero_banner_link', coalesce(s.hero_banner_link, ''),
    'hero_title', coalesce(s.hero_title, ''),
    'hero_highlight', coalesce(s.hero_highlight, ''),
    'hero_subtitle', coalesce(s.hero_subtitle, ''),
    'hero_image_url', s.hero_image_url,
    'hero_mobile_image_url', coalesce(s.hero_mobile_image_url,''),
    'hero_image_position', coalesce(s.hero_image_position, 'center'),
    'hero_overlay_percent', coalesce(s.hero_overlay_percent, 50),
    'hero_text_align', coalesce(s.hero_text_align, 'center'),
    'hero_cta_label', coalesce(s.hero_cta_label, ''),
    'hero_cta_url', coalesce(s.hero_cta_url, '#about'),
    'impact_kicker', coalesce(s.impact_kicker, ''),
    'impact_title', coalesce(s.impact_title, ''),
    'impact_description', coalesce(s.impact_description, ''),
    'impact_image_url', s.impact_image_url,
    'impact_image_position', coalesce(s.impact_image_position, 'center'),
    'impact_cta_label', coalesce(s.impact_cta_label, ''),
    'impact_cta_url', coalesce(s.impact_cta_url, '#contact'),
    'impact_display_mode', coalesce(s.impact_display_mode, 'total'),
    'impact_regions', coalesce(s.impact_regions, '[]'::jsonb),
    'impact_visible', coalesce(section.is_visible, true),
    'contact_name', coalesce(s.contact_name, ''),
    'contact_role', coalesce(s.contact_role, ''),
    'contact_phone', coalesce(s.contact_phone, ''),
    'contact_email', coalesce(s.contact_email, ''),
    'contact_address', coalesce(s.contact_address, ''),
    'show_external_news', case when c.runtime_profile = 'site_member' then false else coalesce(s.show_external_news, true) end,
    'show_partner_badges', case when c.runtime_profile = 'site_member' then false else coalesce(s.show_partner_badges, true) end
  ), s.hero_edit_keys
    into raw, k
    from public.coops c
    left join public.site_home_settings s on s.coop_id = c.id
    left join public.site_sections section on section.coop_id = c.id and section.id = 'impact'
    left join lateral (
      select 'https://' || public.normalize_hostname(r.hostname) || '/' as public_home_url
      from public.coop_domain_routes r
      where r.coop_id = c.id
        and r.is_active
        and r.verified_at is not null
        and public.normalize_hostname(r.hostname) !~ '^erp\.'
      order by r.is_primary desc, public.normalize_hostname(r.hostname)
      limit 1
    ) route on true
   where c.id = p_coop
     and c.is_active = true
   limit 1;
  sig := private.site_editor_deck_fingerprint(raw->'hero_slides',raw->'home_display_options');
  if k->>'fingerprint' = sig and jsonb_array_length(k->'ids') = jsonb_array_length(raw->'hero_slides') then
    ids := k->'ids';
  else
    select coalesce(jsonb_agg('s-'||substr(md5(p_coop::text||sig),1,32)||'-'||i::text order by i),'[]'::jsonb)
    into ids from generate_series(1,jsonb_array_length(raw->'hero_slides')) i;
  end if;
  return raw || jsonb_build_object('hero_edit_ids',ids);
end $$;

create function private.get_site_editor_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.site_editor_home_snapshot(private.site_editor_coop())
$$;

create function public.get_site_editor_home() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.get_site_editor_home()
$$;

create function private.site_editor_home_styles() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"hero_title":"heroTitle","hero_subtitle":"heroSubtitle","hero_cta_label":"heroButton",
    "impact_title":"impactTitle","impact_description":"impactDescription","impact_kicker":"impactKicker",
    "impact_cta_label":"impactButton","contact_phone":"contactPhone","contact_email":"contactEmail","contact_address":"contactAddress"}'::jsonb
$$;

create function private.site_editor_home_model(raw jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare h jsonb; deck jsonb := '{}'; r jsonb; p jsonb; k text; s text; i integer := 0;
begin
  select jsonb_object_agg(key,value) into h from jsonb_each(raw)
    where key = any(array['home_template','home_layout_mode','home_title_font','home_body_font','home_external_fonts',
      'hero_content_visible','hero_text_position','hero_slides_enabled','hero_autoplay','hero_banner_link','hero_title','hero_highlight',
      'hero_subtitle','hero_image_url','hero_mobile_image_url','hero_image_position','hero_overlay_percent','hero_text_align',
      'hero_cta_label','hero_cta_url','impact_kicker','impact_title','impact_description','impact_image_url','impact_image_position',
      'impact_cta_label','impact_cta_url','impact_display_mode','impact_regions','impact_visible',
      'contact_name','contact_role','contact_phone','contact_email','contact_address']);
  h := h || jsonb_build_object('hero_image_url',coalesce(raw->>'hero_image_url',''),'impact_image_url',coalesce(raw->>'impact_image_url',''),
    'home_display_options',coalesce(raw->'home_display_options','{}'::jsonb)-'slides');
  for k,s in select key,value from jsonb_each_text(private.site_editor_home_styles()) loop
    h := h || jsonb_build_object(k,private.site_editor_caption(raw->>k,raw#>array['text_styles',s]));
  end loop;
  for r in select value from jsonb_array_elements(raw->'hero_slides') loop
    p := coalesce(raw#>array['home_display_options','slides',i::text],'{}'::jsonb);
    deck := deck || jsonb_build_object(raw#>>array['hero_edit_ids',i::text],
      r || jsonb_build_object('presentation',p-'text_styles',
      'title',private.site_editor_caption(r->>'title',p#>'{text_styles,heroTitle}'),
      'subtitle',private.site_editor_caption(r->>'subtitle',p#>'{text_styles,heroSubtitle}'),
      'button_label',private.site_editor_caption(r->>'button_label',p#>'{text_styles,heroButton}')));
    i := i + 1;
  end loop;
  return jsonb_build_object('home',h,'slides',deck,'slide_order',raw->'hero_edit_ids');
end $$;

create function private.patch_site_editor_home(p_edits jsonb,p_font_rights boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.site_editor_coop(); raw jsonb; live jsonb; merged jsonb; v jsonb; h jsonb; lp jsonb;
  delta jsonb := '{}'; styles jsonb; caption_values jsonb; r jsonb; p jsonb; slides jsonb := '[]'; presets jsonb := '[]';
  display jsonb; k text; s text; sid text; slide_styles jsonb; d jsonb; region text; regions jsonb := '[]';
  slide_change boolean; layout_change boolean; section_change boolean; existed boolean; mode text; cols text; vals text;
begin
  perform pg_advisory_xact_lock(hashtextextended('site.home.design:'||c::text,0));
  perform 1 from public.site_home_settings where coop_id=c for update;
  existed := found;
  perform 1 from public.site_sections where coop_id=c and site_sections.id='impact' for update;
  raw := private.site_editor_home_snapshot(c);
  live := private.site_editor_home_model(raw);
  merged := private.site_editor_merge('home',live,p_edits); v := merged->'value';
  if merged->'conflicts' <> '[]'::jsonb then
    return jsonb_build_object('status','conflict','latest',raw,'conflicts',merged->'conflicts');
  elsif v = live then return jsonb_build_object('status','unchanged','latest',raw); end if;
  h := v->'home'; lp := live->'home';
  if (lp - 'home_display_options') - array(select jsonb_object_keys(h)) <> '{}'::jsonb then
    raise exception 'HOME_VALUE_INVALID' using errcode='22023';
  end if;
  styles := coalesce(raw->'text_styles','{}'::jsonb); styles := coalesce(nullif(styles,'null'::jsonb),'{}'::jsonb);
  caption_values := '{}';
  for k,d in select key,value from jsonb_each(h) loop
    s := private.site_editor_home_styles()->>k;
    if s is not null then
      if jsonb_typeof(d->'value') is distinct from 'string' or jsonb_typeof(d->'runs') is distinct from 'array'
        or d - array['value','runs'] <> '{}'::jsonb then raise exception 'HOME_VALUE_INVALID' using errcode='22023'; end if;
      caption_values := caption_values || jsonb_build_object(s,d->'value');
      if d is distinct from lp->k then
        styles := styles - s;
        if d->'runs' <> '[]'::jsonb then styles := styles || jsonb_build_object(s,d->'runs'); end if;
        if d->'value' is distinct from lp#>array[k,'value'] then delta := delta || jsonb_build_object(k,d->'value'); end if;
      end if;
    elsif k not in ('home_display_options','impact_visible') and d is distinct from lp->k then
      if jsonb_typeof(d) is distinct from jsonb_typeof(lp->k) then raise exception 'HOME_VALUE_INVALID' using errcode='22023'; end if;
      delta := delta || jsonb_build_object(k,case when k in ('hero_image_url','impact_image_url') and d = '""'::jsonb then 'null'::jsonb
        when k='contact_email' then to_jsonb(lower(d#>>'{}')) else d end);
    end if;
  end loop;
  styles := public.validate_site_text_styles(styles,caption_values);
  if styles is distinct from coalesce(nullif(raw->'text_styles','null'::jsonb),'{}'::jsonb) then delta := delta || jsonb_build_object('text_styles',styles); end if;
  if delta ?| array['home_external_fonts','home_title_font','home_body_font'] then
    if not public.validate_home_external_fonts(h->'home_external_fonts') then raise exception 'INVALID_EXTERNAL_FONT' using errcode='22023'; end if;
    if (h->>'home_title_font'='external' and not ((h->'home_external_fonts') ? 'title'))
      or (h->>'home_body_font'='external' and not ((h->'home_external_fonts') ? 'body')) then raise exception 'EXTERNAL_FONT_REQUIRED' using errcode='22023'; end if;
    if (h->>'home_title_font'='external' or h->>'home_body_font'='external') and p_font_rights is not true then raise exception 'EXTERNAL_FONT_RIGHTS_REQUIRED' using errcode='22023'; end if;
    delta := delta || jsonb_build_object('home_external_font_ack',case when h->>'home_title_font'='external' or h->>'home_body_font'='external'
      then jsonb_build_object('user_id',auth.uid(),'confirmed_at',clock_timestamp(),'notice_version','20261009.1') end);
  end if;
  if delta ? 'hero_mobile_image_url' then perform private.validate_hero_mobile_image(c,h->>'hero_mobile_image_url'); end if;
  if delta ? 'hero_text_position' and h->>'hero_text_position' not in ('top','center','bottom') then raise exception 'HERO_POSITION_INVALID' using errcode='22023'; end if;
  if delta ?| array['impact_display_mode','impact_regions'] then
    mode := h->>'impact_display_mode';
    if mode = 'village' and lp->>'impact_display_mode' <> 'village' then raise exception 'CUSTOM_IMPACT_SETUP_REQUIRED' using errcode='42501'; end if;
    if mode not in ('total','regions','village') or jsonb_array_length(h->'impact_regions') > 8 then raise exception 'INVALID_IMPACT_REGIONS' using errcode='22023'; end if;
    for region in select btrim(value) from jsonb_array_elements_text(h->'impact_regions') loop
      if char_length(region) not between 1 and 30 or exists(select 1 from jsonb_array_elements_text(regions) t where lower(t.value)=lower(region))
        then raise exception 'INVALID_IMPACT_REGIONS' using errcode='22023'; end if;
      regions := regions || jsonb_build_array(region);
    end loop;
    if mode='regions' and regions='[]'::jsonb then raise exception 'IMPACT_REGION_REQUIRED' using errcode='22023'; end if;
    if delta ? 'impact_regions' then delta := delta || jsonb_build_object('impact_regions',regions); end if;
  end if;
  slide_change := (v->'slide_order',coalesce(v->'slides','{}'::jsonb)) is distinct from (live->'slide_order',live->'slides');
  layout_change := coalesce(h->'home_display_options','{}'::jsonb) is distinct from lp->'home_display_options';
  display := coalesce(h->'home_display_options','{}'::jsonb);
  if slide_change then
    if jsonb_typeof(v->'slide_order') is distinct from 'array' or jsonb_array_length(v->'slide_order') > 4
      or exists (select 1 from jsonb_array_elements_text(v->'slide_order') t group by t.value having count(*) > 1)
      or coalesce(v->'slides','{}'::jsonb) - array(select jsonb_array_elements_text(v->'slide_order')) <> '{}'::jsonb
      then raise exception 'HERO_SLIDE_COUNT_INVALID' using errcode='22023'; end if;
    for sid in select jsonb_array_elements_text(v->'slide_order') loop
      r := v#>array['slides',sid]; p := coalesce(r->'presentation','{}'::jsonb);
      if not private.site_editor_slide_id(sid) or jsonb_typeof(r) is distinct from 'object'
        or jsonb_typeof(p) is distinct from 'object' or p ? 'text_styles' then raise exception 'HERO_SLIDE_INVALID' using errcode='22023'; end if;
      slide_styles := '{}';
      for k,s in select * from (values('title','heroTitle'),('subtitle','heroSubtitle'),('button_label','heroButton')) f loop
        d := r->k;
        if jsonb_typeof(d->'value') is distinct from 'string' or jsonb_typeof(d->'runs') is distinct from 'array'
          or d-array['value','runs'] <> '{}'::jsonb then raise exception 'HERO_SLIDE_INVALID' using errcode='22023'; end if;
        if d->'runs' <> '[]'::jsonb then slide_styles := slide_styles || jsonb_build_object(s,d->'runs'); end if;
        r := r || jsonb_build_object(k,d->'value');
      end loop;
      slides := slides || jsonb_build_array(r-'presentation');
      presets := presets || jsonb_build_array(case when slide_styles='{}'::jsonb then p else p||jsonb_build_object('text_styles',slide_styles) end);
    end loop;
    display := display || jsonb_build_object('slides',presets);
    delta := delta || jsonb_build_object('hero_slides',slides,'hero_edit_keys',jsonb_build_object(
      'ids',v->'slide_order','fingerprint',private.site_editor_deck_fingerprint(slides,display)));
  else
    slides := raw->'hero_slides';
    if (raw->'home_display_options') ? 'slides' then display := display || jsonb_build_object('slides',raw#>'{home_display_options,slides}'); end if;
  end if;
  if slide_change or delta ?| array['hero_slides_enabled','hero_autoplay','hero_banner_link'] then
    perform private.validate_hero_banner_settings(c,jsonb_build_object('p_hero_slides',slides,
      'p_hero_slides_enabled',h->'hero_slides_enabled','p_hero_autoplay',h->'hero_autoplay','p_hero_banner_link',h->'hero_banner_link'));
  end if;
  if slide_change or layout_change then
    perform private.validate_home_display_options(display,slides);
    d := display#>'{enhancements,comparison,0}';
    if d is not null and d is distinct from raw#>'{home_display_options,enhancements,comparison,0}' then
      if not exists(select 1 from public.site_power_plants t where t.coop_id=c and t.id=(d->>'plant_id')::uuid and t.status='운영중')
        then raise exception 'HOME_COMPARISON_PLANT_FORBIDDEN' using errcode='42501'; end if;
      perform private.validate_hero_mobile_image(c,d->>'before_url');
      perform private.validate_hero_mobile_image(c,d->>'after_url');
    end if;
    if display is distinct from raw->'home_display_options' then delta := delta || jsonb_build_object('home_display_options',display); end if;
  end if;
  section_change := h->'impact_visible' is distinct from lp->'impact_visible';
  if section_change and jsonb_typeof(h->'impact_visible') is distinct from 'boolean' then raise exception 'HOME_VALUE_INVALID' using errcode='22023'; end if;
  if not existed and (delta <> '{}'::jsonb or section_change) then
    insert into public.site_home_settings(coop_id,home_template) values(c,raw->>'home_template') on conflict(coop_id) do nothing;
    if not found then
      return jsonb_build_object('status','conflict','latest',private.site_editor_home_snapshot(c),'conflicts',
        jsonb_build_array(jsonb_build_object('path',array['home_created'],'latest',null)));
    end if;
  end if;
  -- Only whitelisted keys derived from the merge above reach this UPDATE.
  if delta <> '{}'::jsonb then
    select string_agg(format('%I',x),',' order by x),string_agg(format('n.%I',x),',' order by x)
      into cols,vals from jsonb_object_keys(delta) x;
    execute format('update public.site_home_settings set (%s,updated_at,updated_by)=(select %s,clock_timestamp(),auth.uid() from jsonb_populate_record(null::public.site_home_settings,$2) n) where coop_id=$1',cols,vals) using c,delta;
  elsif section_change then
    update public.site_home_settings set updated_at=clock_timestamp(),updated_by=auth.uid() where coop_id=c;
  end if;
  if section_change then
    insert into public.site_sections(coop_id,id,name,is_visible,display_order)
    values(c,'impact','참여 안내',(h->>'impact_visible')::boolean,3) on conflict(coop_id,id) do update set is_visible=excluded.is_visible;
  end if;
  insert into public.erp_audit_logs(actor_emp_id,actor_name,action,entity_type,entity_id,summary,detail,coop_id)
  select re.emp_id,coalesce(nullif(btrim(re.emp_name),''),'홈페이지 관리자'),'site.home_settings.update','site_home_settings',
    c::text,'홈페이지 설정 수정',jsonb_build_object('changed_field_count',jsonb_array_length(p_edits)),c
  from (select 1) seed left join public.ref_employees re on re.coop_id=c and re.auth_user_id=auth.uid() limit 1;
  return jsonb_build_object('status','saved','latest',private.site_editor_home_snapshot(c));
end $$;

create function public.patch_site_editor_home(p_edits jsonb,p_font_rights boolean) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.patch_site_editor_home(p_edits,p_font_rights)
$$;

-- Retain legacy signatures and grants. After the new editor has saved, an
-- already-open old editor must not replace its settings with a full old copy.
CREATE OR REPLACE FUNCTION public.upsert_about_secure(p_title text, p_subtitle text, p_content text, p_list_items text, p_image_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001', hint = '로그인 후 다시 시도하세요.';
  end if;
  if not public.is_home_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = '관리자만 수정 가능합니다.';
  end if;

  -- An editor opened before rollout cannot undo a new patch save. Other
  -- noninteractive callers keep the existing signature and authority checks.
  perform pg_advisory_xact_lock(hashtextextended('site.about.edit:' || v_coop_id::text, 0));
  if current_setting('role',true) = 'authenticated' and exists (
    select 1 from private.site_editor_about_patch_state s where s.coop_id = v_coop_id
  ) then
    raise exception '조합 소개 편집 화면이 업데이트되었습니다. 초안을 복사해 둔 뒤 화면을 다시 열어 주세요.' using errcode = 'PT409';
  end if;

  insert into public.site_about (coop_id, id, title, subtitle, content, list_items, image_url)
  values (v_coop_id, 1, p_title, p_subtitle, p_content, p_list_items, p_image_url)
  on conflict (coop_id) do update
    set id = excluded.id,
        title = excluded.title,
        subtitle = excluded.subtitle,
        content = excluded.content,
        list_items = excluded.list_items,
        image_url = excluded.image_url,
        updated_at = now();
end;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_site_home_settings_v6(p_settings jsonb, p_text_styles jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare s jsonb:=p_settings; c uuid:=public.get_my_coop_id(); styles jsonb; result jsonb;
begin
 if auth.uid() is null or c is null or not public.is_home_admin() or public.get_request_erp_coop_id() is distinct from c then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if s ? 'p_hero_content_visible' and jsonb_typeof(s->'p_hero_content_visible') is distinct from 'boolean' then raise exception 'HOME_CONTENT_VISIBILITY_INVALID' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('site.home.design:'||c::text,0)); s:=private.preserve_hero_mobile_images(c,s);
 if current_setting('role',true) = 'authenticated' and exists (
  select 1 from public.site_home_settings h where h.coop_id=c and h.hero_edit_keys is not null and (
   (s ? 'p_hero_slides' and s->'p_hero_slides' is distinct from h.hero_slides) or
   (s ? 'p_home_display_options' and s#>'{p_home_display_options,slides}' is distinct from h.home_display_options->'slides') or
   (s ? 'p_hero_slides_enabled' and s->'p_hero_slides_enabled' is distinct from to_jsonb(h.hero_slides_enabled))
  )
 ) then
  raise exception '배너 편집 화면이 업데이트되었습니다. 초안을 복사해 둔 뒤 화면을 다시 열어 주세요.' using errcode='PT409';
 end if;
 perform private.validate_hero_banner_settings(c,s);
 if s ? 'p_hero_text_position' and (jsonb_typeof(s->'p_hero_text_position') is distinct from 'string' or s->>'p_hero_text_position' not in('top','center','bottom')) then raise exception 'HERO_POSITION_INVALID' using errcode='22023';end if;
 if s ? 'p_home_display_options' then perform private.validate_home_display_options(s->'p_home_display_options',coalesce(s->'p_hero_slides',(select h.hero_slides from public.site_home_settings h where h.coop_id=c),'[]'::jsonb));end if;
 if s ? 'p_hero_mobile_image_url' then if jsonb_typeof(s->'p_hero_mobile_image_url') is distinct from 'string' then raise exception 'HERO_MOBILE_IMAGE_INVALID' using errcode='22023';end if;perform private.validate_hero_mobile_image(c,s->>'p_hero_mobile_image_url');end if;
 if s#>'{p_home_display_options,enhancements,comparison,0}' is not null
  and s#>'{p_home_display_options,enhancements,comparison,0}' is distinct from (select h.home_display_options#>'{enhancements,comparison,0}' from public.site_home_settings h where h.coop_id=c) then
   if not exists(select 1 from public.site_power_plants p where p.coop_id=c and p.id=(s#>>'{p_home_display_options,enhancements,comparison,0,plant_id}')::uuid and p.status='운영중') then raise exception 'HOME_COMPARISON_PLANT_FORBIDDEN' using errcode='42501';end if;
   perform private.validate_hero_mobile_image(c,s#>>'{p_home_display_options,enhancements,comparison,0,before_url}');
   perform private.validate_hero_mobile_image(c,s#>>'{p_home_display_options,enhancements,comparison,0,after_url}');
 end if;
 styles:=public.validate_site_text_styles(p_text_styles,jsonb_build_object('heroTitle',s->>'p_hero_title','heroSubtitle',s->>'p_hero_subtitle','heroButton',s->>'p_hero_cta_label','impactTitle',s->>'p_impact_title','impactDescription',s->>'p_impact_description','impactKicker',s->>'p_impact_kicker','impactButton',s->>'p_impact_cta_label','contactPhone',s->>'p_contact_phone','contactEmail',s->>'p_contact_email','contactAddress',s->>'p_contact_address'));
 result:=public.upsert_site_home_settings_v5(s->>'p_home_template',s->>'p_hero_title',s->>'p_hero_highlight',s->>'p_hero_subtitle',s->>'p_hero_image_url',s->>'p_hero_image_position',(s->>'p_hero_overlay_percent')::integer,s->>'p_hero_text_align',s->>'p_hero_cta_label',s->>'p_hero_cta_url',s->>'p_impact_kicker',s->>'p_impact_title',s->>'p_impact_description',s->>'p_impact_image_url',s->>'p_impact_image_position',s->>'p_impact_cta_label',s->>'p_impact_cta_url',s->>'p_impact_display_mode',s->'p_impact_regions',(s->>'p_impact_visible')::boolean,s->>'p_contact_name',s->>'p_contact_role',s->>'p_contact_phone',s->>'p_contact_email',s->>'p_contact_address',s->>'p_home_layout_mode',s->>'p_home_title_font',s->>'p_home_body_font',(s->>'p_expected_updated_at')::timestamptz,s->'p_home_external_fonts',(s->>'p_external_font_rights_confirmed')::boolean);
 update public.site_home_settings set text_styles=styles, hero_content_visible=case when s ? 'p_hero_content_visible' then (s->>'p_hero_content_visible')::boolean else hero_content_visible end where coop_id=c;
 update public.site_home_settings set hero_slides=case when s ? 'p_hero_slides' then s->'p_hero_slides' else hero_slides end, hero_slides_enabled=coalesce((s->>'p_hero_slides_enabled')::boolean,hero_slides_enabled),hero_autoplay=coalesce((s->>'p_hero_autoplay')::boolean,hero_autoplay),hero_banner_link=coalesce(s->>'p_hero_banner_link',hero_banner_link) where coop_id=c;
 update public.site_home_settings set hero_text_position=coalesce(s->>'p_hero_text_position',hero_text_position) where coop_id=c;
 if s ? 'p_home_display_options' then update public.site_home_settings set home_display_options=s->'p_home_display_options' where coop_id=c;end if;
 if s ? 'p_hero_mobile_image_url' then update public.site_home_settings set hero_mobile_image_url=s->>'p_hero_mobile_image_url' where coop_id=c;end if;
 return public.get_my_home_settings();
end; $function$;

revoke all on function private.site_editor_coop(), private.site_editor_put(jsonb,text[],jsonb),
  private.site_editor_slide_id(text), private.site_editor_merge(text,jsonb,jsonb), private.site_editor_caption(text,jsonb),
  private.site_editor_about_model(jsonb), private.site_editor_deck_fingerprint(jsonb,jsonb), private.site_editor_home_snapshot(uuid),
  private.site_editor_home_styles(), private.site_editor_home_model(jsonb),
  public.patch_site_editor_about(jsonb), private.patch_site_editor_about(jsonb), public.get_site_editor_home(),
  private.get_site_editor_home(), public.patch_site_editor_home(jsonb,boolean), private.patch_site_editor_home(jsonb,boolean)
from public,anon,authenticated,service_role;
grant execute on function public.patch_site_editor_about(jsonb),private.patch_site_editor_about(jsonb),
  public.get_site_editor_home(),private.get_site_editor_home(),
  public.patch_site_editor_home(jsonb,boolean),private.patch_site_editor_home(jsonb,boolean) to authenticated;
notify pgrst, 'reload schema';
