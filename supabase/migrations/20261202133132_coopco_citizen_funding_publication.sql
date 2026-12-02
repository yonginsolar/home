set local lock_timeout='5s';

create table public.coop_funding_publish_configs (
  coop_id uuid primary key references public.coops(id),
  approved_basis_note text not null check(length(btrim(approved_basis_note)) between 1 and 2000),
  approved_at timestamptz not null,
  approved_by uuid not null,
  member_join_url text not null,
  funding_apply_url text not null,
  is_publish_enabled boolean not null default false,
  check(member_join_url<>funding_apply_url)
);
alter table public.coop_funding_publish_configs enable row level security;
revoke all on public.coop_funding_publish_configs from public,anon,authenticated,service_role;

create function private.coop_funding_verified_url(p_url text) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(length(p_url)<=1200 and p_url ~ '^https://([a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+(/[^\s[:cntrl:]]*)?$'
   and strpos(p_url,chr(92))=0 and split_part(lower(p_url),'/',3)
      !~ '(^|[.])(localhost|invalid|test|example|example[.](kr|com|net|org))$',false)
$$;
create function private.coop_funding_publish_config(p_coop uuid) returns public.coop_funding_publish_configs
language sql stable set search_path='' as $$
  select p.* from public.coop_funding_publish_configs p
  join public.coops c on c.id=p.coop_id and c.is_active and c.coop_legal_type='social'
  where p.coop_id=p_coop and p.is_publish_enabled and p.approved_at<=statement_timestamp()
    and private.coop_funding_verified_url(p.member_join_url)
    and private.coop_funding_verified_url(p.funding_apply_url)
$$;
create function public.coop_funding_confirm_publication(p_coop_id uuid,p_basis_note text,p_member_join_url text,
  p_funding_apply_url text,p_enabled boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not private.coopco_promo_has_actor() or not coalesce(public.is_platform_admin(),false)
    or not private.coopco_promo_partner(p_coop_id)
    or not exists(select 1 from public.coops where id=p_coop_id and coop_legal_type='social')
    then raise insufficient_privilege;end if;
  if p_enabled is false then
    update public.coop_funding_publish_configs set is_publish_enabled=false where coop_id=p_coop_id;
    return true;
  end if;
  if p_enabled is distinct from true or not private.coop_funding_verified_url(p_member_join_url)
    or not private.coop_funding_verified_url(p_funding_apply_url)
    or lower(p_funding_apply_url) ~ '(extra[-_]?capital|/signup([.]html)?([/?#]|$))'
    then raise exception 'FUNDING_PUBLICATION_CONFIG_REQUIRED' using errcode='22023';end if;
  insert into public.coop_funding_publish_configs(coop_id,approved_basis_note,approved_at,approved_by,
    member_join_url,funding_apply_url,is_publish_enabled)
  values(p_coop_id,btrim(p_basis_note),statement_timestamp(),auth.uid(),p_member_join_url,p_funding_apply_url,true)
  on conflict(coop_id) do update set approved_basis_note=excluded.approved_basis_note,approved_at=excluded.approved_at,
    approved_by=excluded.approved_by,member_join_url=excluded.member_join_url,funding_apply_url=excluded.funding_apply_url,
    is_publish_enabled=true;
  return true;
end $$;
revoke all on function private.coop_funding_verified_url(text),private.coop_funding_publish_config(uuid),
  public.coop_funding_confirm_publication(uuid,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.coop_funding_confirm_publication(uuid,text,text,text,boolean) to authenticated;

alter table public.coopco_promo_posts add column funding_terms jsonb,
  drop constraint coopco_promo_categories,drop constraint coopco_promo_posts_cta_preset_check,
  add constraint coopco_promo_categories check(category in
   ('조합원 모집','추가출자 모집','교육·행사·견학','조합원 소식','공동 캠페인','홍보','기타','시민펀딩 모집')),
  add constraint coopco_promo_posts_cta_preset_check check(cta_preset in ('none','signup','extra_capital','event','external','funding')),
  add constraint coopco_promo_funding_shape check(
    (category='시민펀딩 모집' and coop_id is not null and cta_preset='funding' and not apply_enabled
      and target_url is null and funding_terms is not null)
    or (category<>'시민펀딩 모집' and cta_preset<>'funding' and funding_terms is null));

create function private.coop_funding_guard_post() returns trigger
language plpgsql security definer set search_path='' as $$
declare t jsonb:=new.funding_terms;
begin
  if new.category<>'시민펀딩 모집' then return new;end if;
  if not exists(select 1 from public.coops where id=new.coop_id and coop_legal_type='social' and is_active)
    then raise exception 'FUNDING_SOCIAL_COOP_REQUIRED' using errcode='22023';end if;
  if jsonb_typeof(t) is distinct from 'object' or t-array['annual_rate_pct','term_years','repayment_method','payout_cycle','limit_note']<>'{}'
    or jsonb_typeof(t->'annual_rate_pct') is distinct from 'number' or jsonb_typeof(t->'term_years') is distinct from 'number'
    or (t->>'annual_rate_pct')::numeric not between 0 and 20 or (t->>'annual_rate_pct')::numeric<>round((t->>'annual_rate_pct')::numeric,2)
    or coalesce(t->>'term_years','') !~ '^([1-9]|[12][0-9]|30)$'
    or coalesce(t->>'repayment_method','') not in ('bullet','equal_pi','equal_p')
    or coalesce(t->>'payout_cycle','') not in ('annual','semiannual','monthly','maturity')
    or (t->>'payout_cycle'='maturity' and t->>'repayment_method'<>'bullet')
    or (t?'limit_note' and (jsonb_typeof(t->'limit_note') not in ('string','null') or length(t->>'limit_note')>180))
    then raise exception 'FUNDING_INVALID_TERMS' using errcode='22023';end if;
  if new.is_published and (private.coop_funding_publish_config(new.coop_id)).coop_id is null
    then raise exception 'FUNDING_PUBLICATION_CONFIG_REQUIRED' using errcode='22023'; end if;
  return new;
end $$;
revoke all on function private.coop_funding_guard_post() from public,anon,authenticated,service_role;
create trigger yy_coop_funding_guard_post before insert or update of category,coop_id,funding_terms,is_published,cta_preset,apply_enabled
  on public.coopco_promo_posts for each row execute function private.coop_funding_guard_post();

create or replace function private.coopco_promo_is_live(p public.coopco_promo_posts) returns boolean
  language sql stable security definer set search_path='' as $$
  select p.is_published and (p.coop_id is null or private.coopco_promo_partner(p.coop_id))
   and (p.category<>'시민펀딩 모집' or (private.coop_funding_publish_config(p.coop_id)).coop_id is not null)
   and (p.starts_at is null or p.starts_at<=private.coopco_promo_day())
   and (p.ends_at is null or p.ends_at>=private.coopco_promo_day())
   and (p.source_kind is distinct from 'coop_board' or exists(
     select 1 from public.coop_boards b join public.coop_members m on m.coop_id=b.coop_id and m.auth_user_id=b.author_id
     where b.id::text=p.source_ref_id and b.coop_id=p.coop_id and b.category='free' and b.promo_share_consent
       and m.status in ('정상','active')))
$$;

create or replace function public.coopco_promo_admin_context(p_include_events boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('allowed',a.allowed,'platform',a.platform,'current_coop',a.coop,
   'can_enqueue', a.coop is not null and private.coopco_promo_partner(a.coop)
      and a.coop=public.get_request_erp_coop_id() and private.coopco_promo_can_manage(a.coop),
   'coops',case when not a.allowed then '[]'::jsonb else coalesce((
     select jsonb_agg(jsonb_build_object('id',p.coop_id,'name',p.display_name,'portal_origin',p.portal_origin,
      'coop_legal_type',c.coop_legal_type,
      'funding_publish_ready',(private.coop_funding_publish_config(p.coop_id)).coop_id is not null,
      'events',case when p_include_events then (select coalesce(jsonb_agg(e),'[]') from private.coopco_promo_event(p.coop_id) e) else '[]' end)
        order by p.display_order,p.coop_id)
     from public.coopco_partner_coops p join public.coops c on c.id=p.coop_id where private.coopco_promo_can_manage(p.coop_id)
   ),'[]') end)
  from (select public.get_request_erp_coop_id() coop,private.coopco_promo_can_manage(null) platform,
    private.coopco_promo_can_manage(null) or private.coopco_promo_can_manage(public.get_request_erp_coop_id()) allowed) a
$$;

create or replace function public.coopco_promo_admin_save_post(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_id uuid:=(p_payload->>'id')::uuid;
  v_prior public.coopco_promo_posts;
  v_post public.coopco_promo_posts;
  v_scope text;
  v_saved public.coopco_promo_posts;
  v_data jsonb;
  v_image text;
begin
  if not private.coopco_promo_has_actor() then raise insufficient_privilege; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>210000 then
    raise exception 'COOPCO_INVALID_POST' using errcode='22023'; end if;
  if v_id is not null then
    perform private.coopco_promo_lock(v_id);
    select * into v_prior from public.coopco_promo_posts where id=v_id for update;
    if not found or not private.coopco_promo_can_manage(v_prior.coop_id) then raise insufficient_privilege; end if;
    if (p_payload->>'expected_updated_at')::timestamptz is distinct from v_prior.updated_at then
      raise exception 'COOPCO_POST_CHANGED' using errcode='40001'; end if;
  end if;
  if exists(select 1 from jsonb_object_keys(p_payload) k where k not in
    ('id','expected_updated_at','coop_id','category','sub_tag','member_intro_label','member_contact_note','is_pinned',
     'cover_image_path','body_blocks','cta_preset','cta_label','cta_event_id','target_url','apply_enabled','apply_has_fee',
     'apply_fee_amount','apply_fee_guide','apply_capacity','apply_deadline','apply_extra_question','title','summary','starts_at',
     'ends_at','is_published','source_kind','source_ref_id','funding_terms')) then
    raise exception 'COOPCO_INVALID_POST' using errcode='22023';
  end if;
  v_data:=coalesce(to_jsonb(v_prior),'{}')||p_payload;
  select * into v_post from jsonb_populate_record(null::public.coopco_promo_posts,v_data);
  if not private.coopco_promo_can_manage(v_post.coop_id) then raise insufficient_privilege; end if;
  if v_id is null and v_post.source_kind is not null then
    if v_post.source_kind='coop_board' then
      if not private.coopco_promo_board_shareable(v_post.coop_id,v_post.source_ref_id) then raise insufficient_privilege; end if;
    elsif v_post.source_kind='coop_notice' then
      if not exists(select 1 from public.coop_notices n where n.id::text=v_post.source_ref_id and n.coop_id=v_post.coop_id
            and n.is_members_only is false and n.status='published') then raise insufficient_privilege; end if;
    elsif v_post.source_kind='external_news' then
      if v_post.coop_id is not null or not private.coopco_promo_can_manage(null)
         or not exists(select 1 from public.site_external_news n where n.id::text=v_post.source_ref_id
           and n.is_visible and n.removed_at is null) then raise insufficient_privilege; end if;
    end if;
  end if;
  v_scope:=coalesce(v_post.coop_id::text,'shared');
  v_post.category:=case when v_post.coop_id is null then '공동 캠페인' else v_post.category end;
  if v_post.category='시민펀딩 모집' then
    if v_prior.id is not null and v_prior.category<>'시민펀딩 모집' and
       exists(select 1 from public.coopco_promo_applications a where a.post_id=v_prior.id) then
      raise exception 'COOPCO_APPLICATION_HISTORY_EXISTS' using errcode='22023';end if;
    v_post.cta_preset:='funding';v_post.apply_enabled:=false;v_post.cta_label:=null;
  else
    v_post.funding_terms:=null;
  end if;
  if v_post.category is distinct from '조합원 소식' then
    v_post.sub_tag:=null;v_post.member_intro_label:=null;v_post.member_contact_note:=null;
  end if;
  v_post.body_blocks:=coalesce(v_post.body_blocks,'[]');
  perform private.coopco_promo_validate_blocks(v_post.body_blocks,v_scope);
  for v_image in
    select distinct path from (
      select v_post.cover_image_path path union all
      select b->>'path' from jsonb_array_elements(v_post.body_blocks) b where b->>'type'='image'
    ) s where path is not null order by path
  loop
    perform pg_advisory_xact_lock(hashtextextended('coopco-promo-image:'||v_image,0));
    if exists(select 1 from private.coopco_promo_retired_images where path=v_image)
      then raise exception 'COOPCO_INVALID_IMAGE' using errcode='22023'; end if;
  end loop;
  if v_post.cover_image_path is not null and (not private.coopco_promo_image_path(v_post.cover_image_path,v_scope)
    or not exists(select 1 from storage.objects where bucket_id='attachments' and name=v_post.cover_image_path)) then
      raise exception 'COOPCO_INVALID_IMAGE' using errcode='22023'; end if;
  v_post.cta_preset:=coalesce(v_post.cta_preset,'none');
  if v_post.cta_preset<>'external' then v_post.target_url:=null;
  elsif v_post.target_url is null or v_post.target_url !~ '^https://([a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]]*)?$'
     or strpos(v_post.target_url,chr(92))>0 then raise exception 'COOPCO_INVALID_URL' using errcode='22023'; end if;
  if v_post.cta_preset<>'event' then v_post.cta_event_id:=null;
  elsif (v_id is null or v_post.cta_event_id is distinct from v_prior.cta_event_id or v_prior.cta_preset<>'event')
    and (v_post.cta_event_id is null or not exists(select 1 from private.coopco_promo_event(v_post.coop_id,v_post.cta_event_id))) then
    raise exception 'COOPCO_EVENT_NOT_AVAILABLE' using errcode='22023'; end if;
  if v_post.coop_id is null and v_post.cta_preset in ('signup','extra_capital','event') then
    raise exception 'COOPCO_INVALID_URL' using errcode='22023'; end if;
  v_post.apply_enabled:=coalesce(v_post.apply_enabled,false);
  v_post.apply_has_fee:=v_post.apply_enabled and coalesce(v_post.apply_has_fee,false);
  if v_post.apply_has_fee and coalesce(v_post.apply_fee_amount,0)<=0 then
    raise exception 'COOPCO_INVALID_FEE' using errcode='22023'; end if;
  if not v_post.apply_has_fee then v_post.apply_fee_amount:=null; v_post.apply_fee_guide:=null; end if;
  if v_id is not null and (v_post.apply_has_fee is distinct from v_prior.apply_has_fee
       or v_post.apply_fee_amount is distinct from v_prior.apply_fee_amount
       or (v_post.apply_capacity>0 and v_post.apply_capacity<
         (select count(*) from public.coopco_promo_applications x where x.post_id=v_id and x.status='applied')))
     and exists(select 1 from public.coopco_promo_applications x where x.post_id=v_id and x.status='applied') then
    raise exception 'COOPCO_APPLICATIONS_EXIST' using errcode='22023'; end if;
  v_post.title:=btrim(v_post.title);
  v_post.summary:=btrim(v_post.summary);
  if v_id is null then
    insert into public.coopco_promo_posts(coop_id,category,title,summary,starts_at,ends_at,is_published,sub_tag,
       member_intro_label,member_contact_note,is_pinned,cover_image_path,body_blocks,cta_preset,cta_label,cta_event_id,
       target_url,apply_enabled,apply_has_fee,apply_fee_amount,apply_fee_guide,apply_capacity,apply_deadline,apply_extra_question,
       source_kind,source_ref_id,funding_terms)
    values(v_post.coop_id,v_post.category,v_post.title,v_post.summary,v_post.starts_at,v_post.ends_at,coalesce(v_post.is_published,false),
       v_post.sub_tag,v_post.member_intro_label,v_post.member_contact_note,coalesce(v_post.is_pinned,false),v_post.cover_image_path,
       v_post.body_blocks,v_post.cta_preset,v_post.cta_label,v_post.cta_event_id,v_post.target_url,v_post.apply_enabled,v_post.apply_has_fee,
       v_post.apply_fee_amount,v_post.apply_fee_guide,v_post.apply_capacity,v_post.apply_deadline,v_post.apply_extra_question,
       v_post.source_kind,v_post.source_ref_id,v_post.funding_terms)
    on conflict (coop_id,source_kind,source_ref_id) where source_kind is not null do nothing
    returning * into v_saved;
    if not found then
      select * into v_saved from public.coopco_promo_posts
      where coop_id is not distinct from v_post.coop_id and source_kind=v_post.source_kind and source_ref_id=v_post.source_ref_id;
    end if;
  else
    update public.coopco_promo_posts set category=v_post.category,title=v_post.title,summary=v_post.summary,starts_at=v_post.starts_at,
      ends_at=v_post.ends_at,is_published=v_post.is_published,sub_tag=v_post.sub_tag,member_intro_label=v_post.member_intro_label,
      member_contact_note=v_post.member_contact_note,is_pinned=v_post.is_pinned,cover_image_path=v_post.cover_image_path,
      body_blocks=v_post.body_blocks,cta_preset=v_post.cta_preset,cta_label=v_post.cta_label,cta_event_id=v_post.cta_event_id,
      target_url=v_post.target_url,apply_enabled=v_post.apply_enabled,apply_has_fee=v_post.apply_has_fee,apply_fee_amount=v_post.apply_fee_amount,
      apply_fee_guide=v_post.apply_fee_guide,apply_capacity=v_post.apply_capacity,apply_deadline=v_post.apply_deadline,
      apply_extra_question=v_post.apply_extra_question,funding_terms=v_post.funding_terms where id=v_id returning * into v_saved;
  end if;
  return to_jsonb(v_saved);
end;
$$;

create or replace function public.coopco_list_promo_posts()
returns jsonb language sql stable security definer set search_path='' as $$
  with pref as materialized (
    select private.coopco_promo_opted_in() enabled,public.coopco_get_promo_preference()->'consented_at' consented_at
  )
  select jsonb_build_object('opt_in',f.enabled,'consented_at',case when f.enabled then f.consented_at end,
    'items',coalesce((
      select jsonb_agg(case when x.funding_apply_url is null then to_jsonb(x)-'funding_apply_url' else to_jsonb(x) end
        order by x.is_pinned desc,x.starts_at desc nulls last,x.created_at desc,x.id) from (
        select n.id,n.coop_id,n.category,n.title,n.summary,n.starts_at,n.ends_at,n.created_at,p.display_name,
          n.sub_tag,n.member_intro_label,n.member_contact_note,n.is_pinned,n.cover_image_path,n.body_blocks,n.cta_preset,
          n.funding_terms,c.coop_legal_type,member.approved as is_approved_member,
          cfg.member_join_url,
          case when member.approved and n.category='시민펀딩 모집' then cfg.funding_apply_url end funding_apply_url,
          n.cta_label,case n.cta_preset when 'external' then n.target_url when 'event'
             then (select e.url from private.coopco_promo_event(n.coop_id,n.cta_event_id) e limit 1) end as target_url,
          p.portal_origin post_coop_portal_origin,
          member.approved as is_member_of_post_coop,
          n.apply_enabled,n.apply_has_fee,n.apply_fee_amount,n.apply_fee_guide,n.apply_capacity,n.apply_deadline,n.apply_extra_question,
          n.apply_enabled and (n.apply_deadline is null or n.apply_deadline>=private.coopco_promo_day()) application_open,
          (select count(*) from public.coopco_promo_applications a where a.post_id=n.id and a.status='applied') applied_count,
          (select jsonb_build_object('id',a.id,'applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at) from public.coopco_promo_applications a
            where a.post_id=n.id and a.user_id=auth.uid() and a.status='applied') my_application,
          (select jsonb_build_object('name',m.name,'coop_name',m.coop_name,'phone_masked',
            case when length(regexp_replace(coalesce(m.phone,''),'[^0-9]','','g'))>=7
             then '***-****-'||right(regexp_replace(m.phone,'[^0-9]','','g'),4) end)
            from private.coopco_promo_member(n.coop_id) m where n.apply_enabled) my_applicant_preview
        from public.coopco_promo_posts n left join public.coopco_partner_coops p on p.coop_id=n.coop_id
        left join public.coops c on c.id=n.coop_id
        left join lateral private.coop_funding_publish_config(case when n.cta_preset='funding' then n.coop_id end) cfg on true
        cross join lateral (select exists(select 1 from public.coop_members m where m.coop_id=n.coop_id
          and m.auth_user_id=auth.uid() and m.status in ('정상','active')) approved) member
        where f.enabled and private.coopco_promo_is_live(n)
        order by n.is_pinned desc,n.starts_at desc nulls last,n.created_at desc,n.id limit 50
      ) x
    ),'[]')) from pref f
$$;

notify pgrst,'reload schema';
