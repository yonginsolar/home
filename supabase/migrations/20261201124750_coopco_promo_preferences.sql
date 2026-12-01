create table public.coopco_user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  promo_opt_in boolean not null default false,
  promo_consented_at timestamptz,
  promo_revoked_at timestamptz,
  updated_at timestamptz not null default now()
);
create table public.coopco_promo_posts (
  id uuid primary key default gen_random_uuid(),
  coop_id uuid references public.coops(id),
  category text not null check (length(category) between 1 and 80),
  title text not null check (length(title) between 1 and 200),
  summary text not null check (length(summary) between 1 and 2000),
  target_url text check (target_url ~ '^https://[^/[:space:]?#@]+([/?#][^[:space:]]*)?$' and strpos(target_url,chr(92))=0),
  starts_at date,
  ends_at date,
  is_published boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at is null or ends_at is null or starts_at<=ends_at)
);
alter table public.coopco_user_preferences enable row level security;
alter table public.coopco_promo_posts enable row level security;
revoke all on public.coopco_user_preferences,public.coopco_promo_posts from public,anon,authenticated,service_role;
grant select on public.coopco_user_preferences to authenticated;
create policy coopco_read_own_preferences on public.coopco_user_preferences
  for select to authenticated using (user_id=(select auth.uid()));

-- Admin-only source management; normal Data API callers have no list policy.
grant select,delete on public.coopco_promo_posts to authenticated;
grant insert (coop_id,category,title,summary,target_url,starts_at,ends_at,is_published),
 update (category,title,summary,target_url,starts_at,ends_at,is_published)
 on public.coopco_promo_posts to authenticated;
create policy coopco_promo_posts_manage on public.coopco_promo_posts
  for all to authenticated
  using ((select public.is_platform_admin()) or
    (coop_id=(select public.get_my_coop_id()) and coop_id=(select public.get_request_erp_coop_id())
      and ((select public.erp_can_access('site.admin')) or (select public.erp_can_access('member.admin')))))
  with check ((select public.is_platform_admin()) or
    (coop_id=(select public.get_my_coop_id()) and coop_id=(select public.get_request_erp_coop_id())
      and ((select public.erp_can_access('site.admin')) or (select public.erp_can_access('member.admin')))));

create function public.coopco_get_promo_preference()
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('opt_in',coalesce(p.promo_opt_in,false),'consented_at',p.promo_consented_at,
    'revoked_at',p.promo_revoked_at)
  from (select auth.uid() id) u
  left join public.coopco_user_preferences p on p.user_id=u.id
    and not coalesce(auth.jwt()->>'is_anonymous'='true',false);
$$;

create function public.coopco_set_promo_opt_in(p_opt_in boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) then
    raise exception 'COOPCO_AUTH_REQUIRED' using errcode='42501';
  end if;
  if p_opt_in is null then raise exception 'COOPCO_INVALID_OPT_IN' using errcode='22023'; end if;
  insert into public.coopco_user_preferences(user_id,promo_opt_in,promo_consented_at,promo_revoked_at)
  values (v_actor,p_opt_in,case when p_opt_in then now() end,case when not p_opt_in then now() end)
  on conflict(user_id) do update
    set promo_opt_in=p_opt_in,updated_at=now(),
      promo_consented_at=case when p_opt_in then now() else public.coopco_user_preferences.promo_consented_at end,
      promo_revoked_at=case when not p_opt_in then now() else public.coopco_user_preferences.promo_revoked_at end
    where public.coopco_user_preferences.promo_opt_in is distinct from p_opt_in;
  return public.coopco_get_promo_preference();
end;
$$;

create function public.coopco_list_promo_posts()
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  with pref as materialized (
    select (p->>'opt_in')::boolean enabled,p->'consented_at' consented_at from public.coopco_get_promo_preference() p
  ), day as (select (now() at time zone 'Asia/Seoul')::date today)
  select jsonb_build_object('opt_in',f.enabled,'consented_at',case when f.enabled then f.consented_at end,'items',coalesce((
    select jsonb_agg(to_jsonb(x) order by x.starts_at desc nulls last,x.created_at desc) from (
      select n.id,n.coop_id,n.category,n.title,n.summary,n.target_url,n.starts_at,n.ends_at,n.created_at,p.display_name
      from public.coopco_promo_posts n
      left join public.coopco_partner_coops p on p.coop_id=n.coop_id
      left join public.coops c on c.id=n.coop_id
      cross join day d
      where f.enabled and n.is_published and (n.starts_at is null or n.starts_at<=d.today)
        and (n.ends_at is null or n.ends_at>=d.today)
        and (n.coop_id is null or (p.is_enabled and c.is_active and c.coop_code in ('yongin-modu-sunlight','coop-f93054e50c63')))
      order by n.starts_at desc nulls last,n.created_at desc limit 50
    ) x
  ),'[]'::jsonb)) from pref f;
$$;

revoke all on function public.coopco_get_promo_preference(),public.coopco_set_promo_opt_in(boolean),
  public.coopco_list_promo_posts() from public,anon,authenticated,service_role;
grant execute on function public.coopco_get_promo_preference(),public.coopco_set_promo_opt_in(boolean),
  public.coopco_list_promo_posts() to authenticated;
notify pgrst,'reload schema';
