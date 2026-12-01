-- Phase 3 is installed dark. Neither existing membership nor tenant permissions change.
create table private.coopco_external_launch (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  phone_otp_enabled boolean not null default false,
  check (not enabled or phone_otp_enabled)
);
insert into private.coopco_external_launch default values;

create table private.coopco_phone_otp_challenges (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  phone_sha256 bytea not null check (octet_length(phone_sha256)=32),
  phone_key bytea not null check (octet_length(phone_key)=32),
  phone_last4 text not null check (phone_last4 ~ '^[0-9]{4}$'),
  code_hash bytea not null check (octet_length(code_hash)=32),
  attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  expires_at timestamptz not null,
  delivered_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index coopco_otp_by_user on private.coopco_phone_otp_challenges(user_id,created_at desc);
create index coopco_otp_by_phone on private.coopco_phone_otp_challenges(phone_key,created_at desc);
create index coopco_otp_by_expiry on private.coopco_phone_otp_challenges(expires_at);

create table private.coopco_verified_phones (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_key bytea not null check (octet_length(phone_key)=32),
  phone_last4 text not null check (phone_last4 ~ '^[0-9]{4}$'),
  identity_version uuid not null default gen_random_uuid(),
  verified_at timestamptz not null default now(),
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);
create index coopco_verified_phones_active_key_ix on private.coopco_verified_phones(phone_key) where revoked_at is null;

create table public.coopco_external_coops (
  id uuid primary key default gen_random_uuid(),
  coop_code text not null unique check (coop_code ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  coop_name text not null,
  region_label text,
  short_summary text,
  homepage_url text check (homepage_url is null or (homepage_url ~ '^https://[^/[:space:]?#@]+([/?#][^[:space:]]*)?$' and strpos(homepage_url,chr(92))=0)),
  contact_info text,
  accent_color text check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$'),
  share_unit_won numeric(18,2) check (share_unit_won>0),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.coopco_external_coop_admins (
  external_coop_id uuid not null references public.coopco_external_coops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  is_active boolean not null default true,
  granted_by uuid,
  created_at timestamptz not null default now(),
  primary key (external_coop_id,user_id)
);
create table public.coopco_external_member_consents (
  user_id uuid not null references auth.users(id) on delete cascade,
  external_coop_id uuid not null references public.coopco_external_coops(id) on delete cascade,
  status text not null check (status in ('active','revoked')),
  identity_version uuid not null,
  consented_at timestamptz not null default now(),
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id,external_coop_id)
);
create index coopco_ext_active_consents on public.coopco_external_member_consents(external_coop_id,user_id) where status='active';

create table public.coopco_external_upload_batches (
  id uuid primary key default gen_random_uuid(),
  external_coop_id uuid not null references public.coopco_external_coops(id) on delete cascade,
  upload_mode text not null check (upload_mode in ('summary','ledger')),
  ledger_scope text check (ledger_scope in ('full','partial')),
  as_of_date date not null,
  matched_count integer not null check (matched_count between 0 and 5000),
  partial_requested_count integer not null check (partial_requested_count between 0 and 5000),
  unmatched_discarded_count integer not null check (unmatched_discarded_count between 0 and 5000),
  missing_existing_policy text not null default 'keep' check (missing_existing_policy in ('keep','deactivate')),
  status text not null check (status in ('active','superseded','rolled_back')),
  previous_batch_id uuid,
  rollback_used boolean not null default false,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (id,external_coop_id),
  foreign key (previous_batch_id,external_coop_id) references public.coopco_external_upload_batches(id,external_coop_id),
  check ((upload_mode='ledger')=(ledger_scope is not null))
);
create unique index coopco_ext_batches_one_active_ix on public.coopco_external_upload_batches(external_coop_id) where status='active';
create index coopco_ext_batch_history on public.coopco_external_upload_batches(external_coop_id,created_at desc);

create table public.coopco_external_member_snapshots (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  external_coop_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  identity_version uuid not null,
  capital_amount numeric(18,2) not null check (capital_amount>=0),
  opening_capital_amount numeric(18,2) check (opening_capital_amount>=0),
  shares numeric(18,4) check (shares>=0),
  latest_dividend_amount numeric(18,2) check (latest_dividend_amount>=0),
  dividend_fiscal_year integer check (dividend_fiscal_year between 2000 and 2100),
  estimated_kwh numeric(18,4) check (estimated_kwh>=0),
  generation_fiscal_year integer check (generation_fiscal_year between 2000 and 2100),
  as_of_date date not null,
  match_type text not null check (match_type in ('exact','member_confirmed')),
  admin_edited boolean not null default false,
  carried_forward boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (batch_id,external_coop_id) references public.coopco_external_upload_batches(id,external_coop_id) on delete cascade,
  unique (batch_id,user_id)
);
create index coopco_ext_snapshots_by_actor on public.coopco_external_member_snapshots(user_id,external_coop_id,as_of_date desc);

create table public.coopco_external_ledger_items (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.coopco_external_member_snapshots(id) on delete cascade,
  tx_date date not null,
  category text not null check (category in ('출자','증좌','감좌','환급','배당','기타')),
  amount numeric(18,2) not null,
  shares numeric(18,4),
  created_at timestamptz not null default now()
);
create index coopco_ext_ledger_by_snapshot on public.coopco_external_ledger_items(snapshot_id,tx_date,id);

create table private.coopco_external_preview_tokens (
  token_hash bytea primary key check (octet_length(token_hash)=32),
  external_coop_id uuid not null references public.coopco_external_coops(id) on delete cascade,
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  identity_version uuid not null,
  preview_id uuid not null,
  row_index integer not null check (row_index between 1 and 5001),
  base_batch_id uuid,
  match_status text not null check (match_status in ('exact','partial_name_only','partial_phone_only')),
  source_phone_key bytea not null check (octet_length(source_phone_key)=32),
  source_name_key bytea not null check (octet_length(source_name_key)=32),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index coopco_ext_preview_expires on private.coopco_external_preview_tokens(expires_at);
create table private.coopco_external_preview_quota (
  admin_user_id uuid references auth.users(id) on delete cascade,
  external_coop_id uuid references public.coopco_external_coops(id) on delete cascade,
  quota_date date not null,
  rows_count integer not null check (rows_count between 0 and 25000),
  primary key (admin_user_id,external_coop_id,quota_date)
);

create table public.coopco_external_member_confirmations (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  external_coop_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  identity_version uuid not null,
  origin_row_index integer not null check (origin_row_index between 1 and 5001),
  match_reason text not null check (match_reason in ('partial_name_only','partial_phone_only')),
  as_of_date date not null,
  verify_code_hash bytea not null check (octet_length(verify_code_hash)=32),
  verify_attempts integer not null default 0 check (verify_attempts between 0 and 5),
  code_verified_at timestamptz,
  pending_capital_amount numeric(18,2) not null check (pending_capital_amount>=0),
  pending_opening_capital_amount numeric(18,2),
  pending_shares numeric(18,4),
  pending_dividend_amount numeric(18,2),
  pending_dividend_fiscal_year integer,
  pending_estimated_kwh numeric(18,4),
  pending_generation_fiscal_year integer,
  pending_ledger_items jsonb not null default '[]',
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','expired')),
  expires_at timestamptz not null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (batch_id,external_coop_id) references public.coopco_external_upload_batches(id,external_coop_id) on delete cascade,
  unique(batch_id,user_id)
);
create index coopco_ext_confirm_by_actor on public.coopco_external_member_confirmations(user_id,external_coop_id) where status='pending';
create index coopco_ext_confirm_by_batch on public.coopco_external_member_confirmations(batch_id) where status='pending';

do $ddl$
declare t regclass;
begin
  foreach t in array array[
    'private.coopco_external_launch','private.coopco_phone_otp_challenges','private.coopco_verified_phones',
    'private.coopco_external_preview_tokens','private.coopco_external_preview_quota','public.coopco_external_coops',
    'public.coopco_external_coop_admins','public.coopco_external_member_consents','public.coopco_external_upload_batches',
    'public.coopco_external_member_snapshots','public.coopco_external_ledger_items','public.coopco_external_member_confirmations'
  ]::regclass[] loop
    execute format('alter table %s enable row level security',t);
    execute format('revoke all on table %s from public, anon, authenticated, service_role',t);
  end loop;
end $ddl$;

create function private.coopco_p3_member(p_user uuid)
returns boolean language sql stable set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from public.coop_members m join public.coops c on c.id=m.coop_id and c.is_active
    join public.coopco_partner_coops p on p.coop_id=c.id and p.is_enabled
    where m.auth_user_id=p_user and m.status in ('정상','active')
  )
$$;

create function private.coopco_p3_admin(p_user uuid,p_coop uuid)
returns boolean language sql stable set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from public.coopco_external_coops c,private.coopco_external_launch l
    where l.enabled and c.is_active and c.id=p_coop and (
      exists(select 1 from public.platform_admins a where a.auth_user_id=p_user and a.is_active)
      or exists(select 1 from public.coopco_external_coop_admins a
                where a.external_coop_id=c.id and a.user_id=p_user and a.is_active)))
$$;

create function private.coopco_p3_verified(p_user uuid,p_coop uuid,p_version uuid)
returns boolean language sql stable set search_path = '' as $$
  select private.coopco_p3_member(p_user) and exists(
    select 1 from private.coopco_external_launch l,public.coopco_external_coops c
    join public.coopco_external_member_consents k on k.external_coop_id=c.id and k.status='active'
    join private.coopco_verified_phones v on v.user_id=k.user_id and v.identity_version=k.identity_version
    where l.enabled and c.is_active and c.id=p_coop and v.user_id=p_user and v.revoked_at is null
      and (p_version is null or v.identity_version=p_version)
  )
$$;

create function private.coopco_p3_assert_session(p_user uuid,p_session uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id where s.id=p_session and s.user_id=p_user
    and (s.not_after is null or s.not_after>now()) and (u.banned_until is null or u.banned_until<=now())) then
    raise exception 'COOPCO_SESSION_REQUIRED' using errcode='42501';
  end if;
end
$$;

-- Shared short lock makes consent/number rotation and financial activation mutually exclusive.
create function private.coopco_p3_lock() returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('coopco:external:phase3:write',0))
$$;

create function private.coopco_p3_actor()
returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid:=auth.uid();
begin
  if v is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) then
    raise exception 'COOPCO_SESSION_REQUIRED' using errcode='42501';
  end if;
  perform private.coopco_p3_assert_session(v,nullif(auth.jwt()->>'session_id','')::uuid);
  return v;
end
$$;

create function private.coopco_p3_expire_identity(p_user uuid)
returns void language plpgsql set search_path='' as $$
begin
  update public.coopco_external_member_consents set status='revoked',revoked_at=now(),updated_at=now()
    where user_id=p_user and status='active';
  update public.coopco_external_member_confirmations set status='expired',responded_at=now()
    where user_id=p_user and status='pending';
end
$$;

create function public.coopco_phone_otp_internal(p_user uuid,p_session uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t timestamptz; v private.coopco_phone_otp_challenges%rowtype; changed boolean; challenge uuid;
begin
  perform private.coopco_p3_lock();
  perform private.coopco_p3_assert_session(p_user,p_session);
  t:=clock_timestamp();
  if p_action='revoke' then
    update private.coopco_verified_phones set revoked_at=t,updated_at=t where user_id=p_user and revoked_at is null;
    update private.coopco_phone_otp_challenges set consumed_at=t where user_id=p_user and consumed_at is null;
    perform private.coopco_p3_expire_identity(p_user);
    return '{"ok":true}';
  end if;
  if not exists(select 1 from private.coopco_external_launch where phone_otp_enabled)
      or not private.coopco_p3_member(p_user) then return '{"ok":false,"code":"PHONE_OTP_NOT_ENABLED"}'; end if;
  challenge:=(p_data->>'id')::uuid;
  if p_action='reserve' then
    if coalesce(p_data->>'phone_key','')!~'^[a-f0-9]{64}$' or coalesce(p_data->>'phone_sha256','')!~'^[a-f0-9]{64}$'
       or coalesce(p_data->>'phone_last4','')!~'^[0-9]{4}$' or coalesce(p_data->>'code_hash','')!~'^[a-f0-9]{64}$'
       or challenge is null then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
    if exists(select 1 from private.coopco_phone_otp_challenges where user_id=p_user and created_at>t-interval '60 seconds')
      or (select count(*) from private.coopco_phone_otp_challenges where user_id=p_user and created_at>t-interval '24 hours')>=5
      or (select count(*) from private.coopco_phone_otp_challenges where phone_key=decode(p_data->>'phone_key','hex') and created_at>t-interval '24 hours')>=5
    then return '{"ok":false,"code":"OTP_RATE_LIMIT"}';end if;
    delete from private.coopco_phone_otp_challenges p
    where p.id in (select x.id from private.coopco_phone_otp_challenges x where x.expires_at<t-interval '24 hours'
      order by x.expires_at limit 250 for update skip locked);
    update private.coopco_phone_otp_challenges set consumed_at=t where user_id=p_user and consumed_at is null;
    insert into private.coopco_phone_otp_challenges(id,user_id,phone_sha256,phone_key,phone_last4,code_hash,expires_at,created_at)
    values(challenge,p_user,decode(p_data->>'phone_sha256','hex'),decode(p_data->>'phone_key','hex'),p_data->>'phone_last4',
      decode(p_data->>'code_hash','hex'),t+interval '5 minutes',t);
    return '{"ok":true}';
  end if;
  if p_action='delivered' then
    update private.coopco_phone_otp_challenges set delivered_at=t
    where id=challenge and user_id=p_user and expires_at>t and consumed_at is null and delivered_at is null;
    return jsonb_build_object('ok',found);
  end if;
  if p_action<>'confirm' or coalesce(p_data->>'code_hash','')!~'^[a-f0-9]{64}$' then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  select * into v from private.coopco_phone_otp_challenges where id=challenge and user_id=p_user for update;
  if not found or v.expires_at<=t or v.consumed_at is not null or v.delivered_at is null or v.attempt_count>=5 then
    return '{"ok":false,"code":"OTP_INVALID_OR_EXPIRED"}';
  end if;
  if v.code_hash<>decode(p_data->>'code_hash','hex') then
    update private.coopco_phone_otp_challenges set attempt_count=attempt_count+1,
      consumed_at=case when attempt_count>=4 then t end where id=challenge;
    return '{"ok":false,"code":"OTP_INVALID_OR_EXPIRED"}';
  end if;
  select exists(select 1 from private.coopco_verified_phones p where p.user_id=p_user
    and (p.revoked_at is not null or p.phone_key<>v.phone_key)) into changed;
  update private.coopco_phone_otp_challenges set consumed_at=t where id=challenge;
  insert into private.coopco_verified_phones as p(user_id,phone_key,phone_last4,verified_at,updated_at)
    values(p_user,v.phone_key,v.phone_last4,t,t)
  on conflict(user_id) do update set phone_key=excluded.phone_key,phone_last4=excluded.phone_last4,
    verified_at=t,revoked_at=null,updated_at=t,identity_version=case when changed then gen_random_uuid() else p.identity_version end;
  if changed then perform private.coopco_p3_expire_identity(p_user); end if;
  return jsonb_build_object('ok',true,'phone_last4',v.phone_last4,'verified_at',t);
end
$$;

create function public.coopco_get_phone_verification_status()
returns jsonb language sql stable security definer set search_path='' as $$
  with root as materialized(select private.coopco_p3_actor() as uid)
  select jsonb_build_object('verified',p.user_id is not null,'phone_last4',p.phone_last4,'verified_at',p.verified_at,
    'phone_otp_enabled',l.phone_otp_enabled,'external_enabled',l.enabled)
  from root r cross join private.coopco_external_launch l
  left join private.coopco_verified_phones p on p.user_id=r.uid and p.revoked_at is null
$$;

create function public.coopco_discover_external_coops()
returns jsonb language sql stable security definer set search_path='' as $$
  with root as materialized(select private.coopco_p3_actor() as uid)
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.coop_name,'region_label',c.region_label,
    'consent_active',private.coopco_p3_verified(r.uid,c.id,null)) order by c.coop_name,c.id),'[]'::jsonb)
  from root r cross join private.coopco_external_launch l cross join public.coopco_external_coops c
  where l.enabled and c.is_active and private.coopco_p3_member(r.uid)
$$;

create function public.coopco_save_external_coop_consents(p_external_coop_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; version uuid;
begin
  perform private.coopco_p3_lock();
  u:=private.coopco_p3_actor();
  if not private.coopco_p3_member(u) or not exists(select 1 from private.coopco_external_launch where enabled) then
    raise exception 'COOPCO_EXTERNAL_NOT_ENABLED' using errcode='42501';
  end if;
  if p_external_coop_ids is null or cardinality(p_external_coop_ids)>200 or exists(
    select 1 from unnest(p_external_coop_ids) x(id) where not exists(
      select 1 from public.coopco_external_coops c where c.id=x.id and c.is_active)) then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  select identity_version into version from private.coopco_verified_phones where user_id=u and revoked_at is null;
  if cardinality(p_external_coop_ids)>0 and version is null then raise exception 'COOPCO_PHONE_REQUIRED' using errcode='42501'; end if;
  update public.coopco_external_member_consents set status='revoked',revoked_at=now(),updated_at=now()
    where user_id=u and status='active' and not(external_coop_id=any(p_external_coop_ids));
  update public.coopco_external_member_confirmations set status='expired',responded_at=now()
    where user_id=u and status='pending' and not(external_coop_id=any(p_external_coop_ids));
  delete from private.coopco_external_preview_tokens
    where target_user_id=u and consumed_at is null and not(external_coop_id=any(p_external_coop_ids));
  insert into public.coopco_external_member_consents as c(user_id,external_coop_id,status,identity_version)
    select u,x.id,'active',version from (select distinct unnest(p_external_coop_ids) id) x
  on conflict(user_id,external_coop_id) do update set status='active',identity_version=excluded.identity_version,
    consented_at=now(),revoked_at=null,updated_at=now()
  where c.status<>'active' or c.identity_version<>excluded.identity_version;
  return public.coopco_discover_external_coops();
end
$$;

create function public.coopco_list_admin_external_coops()
returns jsonb language sql stable security definer set search_path='' as $$
  with root as materialized(select private.coopco_p3_actor() as uid)
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.coop_name) order by c.coop_name,c.id),'[]'::jsonb)
  from root r cross join public.coopco_external_coops c
  where private.coopco_p3_admin(r.uid,c.id)
$$;

create function private.coopco_p3_name_key(p_name text,p_pepper bytea)
returns bytea language sql strict immutable set search_path='' as $$
  select extensions.hmac(extensions.digest(convert_to(
    lower(regexp_replace(pg_catalog.normalize(p_name,'NFC'),'[[:space:] ]+','','g')),'UTF8'),'sha256'),p_pepper,'sha256')
$$;

create function private.coopco_p3_preview(p_user uuid,p_coop uuid,p_rows jsonb,p_pepper bytea)
returns jsonb language plpgsql set search_path='' as $$
declare v_preview uuid:=gen_random_uuid(); v_base uuid; t timestamptz:=clock_timestamp(); v_count integer; v_result jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>5000
    or octet_length(p_pepper) is distinct from 32 then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_rows) x(j) where jsonb_typeof(j)<>'object'
     or (j-ARRAY['row_index','phone_key','name_key'])<>'{}'::jsonb
     or coalesce(j->>'row_index','')!~'^[1-9][0-9]{0,3}$' or (j->>'row_index')::int>5001
     or coalesce(j->>'phone_key','')!~'^[a-f0-9]{64}$' or coalesce(j->>'name_key','')!~'^[a-f0-9]{64}$')
   or (select count(distinct j->>'row_index') from jsonb_array_elements(p_rows) x(j))<>jsonb_array_length(p_rows) then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  v_count:=jsonb_array_length(p_rows);
  insert into private.coopco_external_preview_quota as q(admin_user_id,external_coop_id,quota_date,rows_count)
  values(p_user,p_coop,(t at time zone 'Asia/Seoul')::date,v_count)
  on conflict(admin_user_id,external_coop_id,quota_date) do update set rows_count=q.rows_count+excluded.rows_count
    where q.rows_count+excluded.rows_count<=25000;
  if not found then return '{"ok":false,"code":"COOPCO_PREVIEW_LIMIT"}'; end if;
  delete from private.coopco_external_preview_tokens p where p.token_hash in (
    select x.token_hash from private.coopco_external_preview_tokens x where x.expires_at<t
    order by x.expires_at limit 5000 for update skip locked);
  select id into v_base from public.coopco_external_upload_batches where external_coop_id=p_coop and status='active';
  with eligible as materialized (
    select v.user_id,v.phone_key,v.identity_version
    from public.coopco_external_member_consents c
    join private.coopco_verified_phones v on v.user_id=c.user_id and v.identity_version=c.identity_version
    where c.external_coop_id=p_coop and c.status='active' and v.revoked_at is null
      and private.coopco_p3_member(v.user_id)
  ), names as materialized (
    select distinct e.user_id,private.coopco_p3_name_key(m.name,p_pepper) as name_key
    from eligible e join public.coop_members m on m.auth_user_id=e.user_id and m.status in ('정상','active')
    join public.coops c on c.id=m.coop_id and c.is_active
    join public.coopco_partner_coops p on p.coop_id=c.id and p.is_enabled
    where m.name is not null
  ), lookups as (
    select (j->>'row_index')::int as idx, ph.users as phones, nh.users as persons,
      decode(j->>'phone_key','hex') source_phone,decode(j->>'name_key','hex') source_name
    from jsonb_array_elements(p_rows) x(j)
    cross join lateral (
      select array_agg(e.user_id) users from eligible e where e.phone_key=decode(j->>'phone_key','hex')
    ) ph
    cross join lateral (
      select array_agg(n.user_id) users from names n where n.name_key=decode(j->>'name_key','hex')
    ) nh
  ), candidates as (
    select idx,case when cardinality(phones)>1 then 'shared_phone_conflict'
      when cardinality(phones)=1 and phones[1]=any(persons) then 'exact'
      when cardinality(phones)=1 then 'partial_phone_only'
      when cardinality(persons)=1 then 'partial_name_only' else 'unmatched' end as status,
      case when cardinality(phones)=1 then phones[1] when phones is null and cardinality(persons)=1 then persons[1] end as uid,
      source_phone,source_name
    from lookups
  ), matched as materialized (
    select c.*,e.identity_version,
      case when c.status in ('exact','partial_name_only','partial_phone_only') then encode(extensions.gen_random_bytes(32),'hex') end as token,
      case when c.status='exact' then s.capital_amount end as previous_amount
    from candidates c left join eligible e on e.user_id=c.uid
    left join public.coopco_external_member_snapshots s on s.batch_id=v_base and s.user_id=e.user_id and s.identity_version=e.identity_version
  ), inserted as (
    insert into private.coopco_external_preview_tokens(token_hash,external_coop_id,admin_user_id,target_user_id,identity_version,
      preview_id,row_index,base_batch_id,match_status,source_phone_key,source_name_key,expires_at,created_at)
    select extensions.digest(token,'sha256'),p_coop,p_user,uid,identity_version,v_preview,idx,v_base,status,source_phone,source_name,
      t+interval '30 minutes',t
    from matched where token is not null
  )
  select jsonb_build_object('ok',true,'preview_id',v_preview,'base_batch_id',v_base,'missing_existing_count',
    (select count(*) from public.coopco_external_member_snapshots s where s.batch_id=v_base
     and private.coopco_p3_verified(s.user_id,p_coop,s.identity_version)
     and not exists(select 1 from matched m where m.uid=s.user_id and m.status='exact')),
    'rows',coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('row_index',m.idx,'status',m.status,
      'opaque_match_token',m.token,'previous_capital_amount',m.previous_amount)) order by m.idx),'[]'::jsonb))
  into v_result from matched m;
  return v_result;
end
$$;

create function private.coopco_p3_numeric(p_value jsonb,p_scale int,p_signed boolean default false)
returns numeric language plpgsql immutable set search_path='' as $$
declare s text;
begin
  if p_value is null or p_value='null'::jsonb then return null; end if;
  s:=p_value#>>'{}';
  if jsonb_typeof(p_value) not in ('number','string') or s!~'^-?[0-9]{1,14}(\.[0-9]{1,4})?$'
      or (not p_signed and s like '-%') or scale(s::numeric)>p_scale then
    raise exception 'COOPCO_INVALID_AMOUNT' using errcode='22023';
  end if;
  return s::numeric;
end
$$;

create function private.coopco_p3_year(p_value jsonb,p_as_of date)
returns int language plpgsql immutable set search_path='' as $$
declare n numeric:=private.coopco_p3_numeric(p_value,0);
begin
  if n is not null and (n<2000 or n>extract(year from p_as_of)) then
    raise exception 'COOPCO_INVALID_YEAR' using errcode='22023';
  end if;
  return n::int;
end
$$;

create function private.coopco_p3_values(p_row jsonb,p_mode text,p_scope text,p_as_of date)
returns jsonb language plpgsql set search_path='' as $$
declare
 c numeric; opening numeric; units numeric; dividend numeric; gen numeric; dy int; gy int;
 move numeric:=0; tx jsonb; clean jsonb:='[]'; day date; amount numeric; kind text;
begin
  if jsonb_typeof(p_row) is distinct from 'object' or p_row-ARRAY['row_index','token','capital_amount',
    'opening_capital_amount','shares','latest_dividend_amount','dividend_fiscal_year','estimated_kwh','generation_fiscal_year',
    'admin_edited','ledger_items']<>'{}'::jsonb then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  c:=private.coopco_p3_numeric(p_row->'capital_amount',2);
  opening:=private.coopco_p3_numeric(p_row->'opening_capital_amount',2);
  units:=private.coopco_p3_numeric(p_row->'shares',4);
  dividend:=private.coopco_p3_numeric(p_row->'latest_dividend_amount',2);
  gen:=private.coopco_p3_numeric(p_row->'estimated_kwh',4);
  dy:=private.coopco_p3_year(p_row->'dividend_fiscal_year',p_as_of);
  gy:=private.coopco_p3_year(p_row->'generation_fiscal_year',p_as_of);
  if p_mode='ledger' then
    if p_scope='partial' and opening is null then raise exception 'COOPCO_OPENING_REQUIRED' using errcode='22023';end if;
    if p_scope='full' and coalesce(opening,0)<>0 then raise exception 'COOPCO_INVALID_OPENING' using errcode='22023';end if;
    if jsonb_typeof(p_row->'ledger_items') is distinct from 'array' or jsonb_array_length(p_row->'ledger_items') not between 1 and 5000 then
      raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';
    end if;
    for tx in select value from jsonb_array_elements(p_row->'ledger_items') loop
      if jsonb_typeof(tx)<>'object' or tx-ARRAY['tx_date','category','amount','shares']<>'{}'::jsonb
        or coalesce(tx->>'tx_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';
      end if;
      day:=(tx->>'tx_date')::date; kind:=tx->>'category'; amount:=private.coopco_p3_numeric(tx->'amount',2,true);
      if day>p_as_of or day<date '1900-01-01' or amount is null or kind is null
        or kind not in ('출자','증좌','감좌','환급','배당','기타')
        or (kind in ('감좌','환급') and amount>0) or (kind in ('출자','증좌','배당') and amount<0)
      then raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';end if;
      if kind in ('출자','증좌','감좌','환급') then move:=move+amount;end if;
      clean:=clean||jsonb_build_array(jsonb_build_object('tx_date',day,'category',kind,'amount',amount,
        'shares',private.coopco_p3_numeric(tx->'shares',4,true)));
    end loop;
    if c is not null and c<>move+coalesce(opening,0) then raise exception 'COOPCO_BALANCE_MISMATCH' using errcode='22023';end if;
    c:=move+coalesce(opening,0);
  elsif opening is not null or p_row ? 'ledger_items' then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  if c is null or c<0 or c>=100000000000000 then raise exception 'COOPCO_INVALID_AMOUNT' using errcode='22023';end if;
  return jsonb_build_object('capital_amount',c,'opening_capital_amount',opening,'shares',units,
    'latest_dividend_amount',dividend,'dividend_fiscal_year',dy,'estimated_kwh',gen,'generation_fiscal_year',gy,
    'admin_edited',p_row->'admin_edited'='true'::jsonb,'ledger_items',clean);
end
$$;

create function private.coopco_p3_store_snapshot(
  p_batch uuid,p_coop uuid,p_user uuid,p_version uuid,p_day date,p_match text,p_value jsonb,p_forward boolean
) returns uuid language plpgsql set search_path='' as $$
declare s uuid;
begin
  insert into public.coopco_external_member_snapshots(batch_id,external_coop_id,user_id,identity_version,capital_amount,
    opening_capital_amount,shares,latest_dividend_amount,dividend_fiscal_year,estimated_kwh,generation_fiscal_year,
    as_of_date,match_type,admin_edited,carried_forward)
  values(p_batch,p_coop,p_user,p_version,(p_value->>'capital_amount')::numeric,(p_value->>'opening_capital_amount')::numeric,
    (p_value->>'shares')::numeric,(p_value->>'latest_dividend_amount')::numeric,(p_value->>'dividend_fiscal_year')::int,
    (p_value->>'estimated_kwh')::numeric,(p_value->>'generation_fiscal_year')::int,p_day,p_match,
    coalesce((p_value->>'admin_edited')::boolean,false),p_forward)
  returning id into s;
  insert into public.coopco_external_ledger_items(snapshot_id,tx_date,category,amount,shares)
  select s,t.tx_date,t.category,t.amount,t.shares
  from jsonb_to_recordset(coalesce(p_value->'ledger_items','[]'::jsonb)) t(tx_date date,category text,amount numeric,shares numeric);
  return s;
end
$$;

create function private.coopco_p3_commit(p_user uuid,p_coop uuid,p_data jsonb,p_pepper bytea)
returns jsonb language plpgsql set search_path='' as $$
declare
 t timestamptz:=clock_timestamp(); v_base uuid; v_base_day date; v_preview uuid;
 v_batch uuid; v_mode text:=p_data->>'upload_mode'; v_scope text:=p_data->>'ledger_scope';
 v_policy text:=p_data->>'missing_existing_policy'; v_day date; v_count int; v_target uuid;
 v_old public.coopco_external_member_snapshots%rowtype;
 v_tok private.coopco_external_preview_tokens%rowtype;
 v_items jsonb; v_code text; v_id uuid; v_out jsonb:='[]'; v_val jsonb;
 v_exact jsonb:=p_data->'exact_items'; v_partial jsonb:=p_data->'partial_requests';
 rec record; v_seen uuid[]:='{}'; v_ledgers integer:=0; v_phones uuid[]; v_names uuid[];
begin
  if octet_length(p_pepper) is distinct from 32 or p_data-ARRAY['external_coop_id','preview_id','base_batch_id','upload_mode','ledger_scope','as_of_date',
    'unmatched_discarded_count','missing_existing_policy','exact_items','partial_requests']<>'{}'::jsonb
    or v_mode is null or v_mode not in ('summary','ledger')
    or (v_mode='ledger' and (v_scope is null or v_scope not in ('full','partial'))) or (v_mode='summary' and v_scope is not null)
    or v_policy is null or v_policy not in ('keep','deactivate')
    or jsonb_typeof(v_exact) is distinct from 'array' or jsonb_typeof(v_partial) is distinct from 'array'
    or coalesce(p_data->>'as_of_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  v_day:=(p_data->>'as_of_date')::date; v_preview:=(p_data->>'preview_id')::uuid;
  v_count:=private.coopco_p3_numeric(p_data->'unmatched_discarded_count',0);
  if v_day<date '2000-01-01' or v_day>(t at time zone 'Asia/Seoul')::date or v_preview is null
    or v_count is null or v_count>5000 or jsonb_array_length(v_exact)+jsonb_array_length(v_partial) not between 1 and 5000
  then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
  select id,as_of_date into v_base,v_base_day from public.coopco_external_upload_batches
  where external_coop_id=p_coop and status='active' for update;
  if v_base is distinct from (p_data->>'base_batch_id')::uuid or v_day<v_base_day then
    return '{"ok":false,"code":"COOPCO_SNAPSHOT_CHANGED"}';
  end if;

  -- Validate all rows first. A duplicate destination may not silently overwrite a member.
  v_items:='[]';
  for rec in
    select a.value j,true is_exact from jsonb_array_elements(v_exact) a
    union all select a.value,false from jsonb_array_elements(v_partial) a
  loop
    if coalesce(rec.j->>'token','')!~'^[a-f0-9]{64}$'
      or coalesce(rec.j->>'row_index','')!~'^[1-9][0-9]{0,3}$' then
      raise exception 'COOPCO_INVALID_TOKEN' using errcode='22023';end if;
    select * into v_tok from private.coopco_external_preview_tokens x
    where x.token_hash=extensions.digest(rec.j->>'token','sha256') and x.admin_user_id=p_user
      and x.external_coop_id=p_coop and x.preview_id=v_preview and x.base_batch_id is not distinct from v_base
      and x.row_index=(rec.j->>'row_index')::int and x.expires_at>t and x.consumed_at is null for update;
    if not found or (v_tok.match_status='exact')<>rec.is_exact or v_tok.target_user_id=any(v_seen)
       or not private.coopco_p3_verified(v_tok.target_user_id,p_coop,v_tok.identity_version) then
      raise exception 'COOPCO_INVALID_TOKEN' using errcode='42501';
    end if;
    select array_agg(v.user_id) into v_phones from private.coopco_verified_phones v
      where v.phone_key=v_tok.source_phone_key and private.coopco_p3_verified(v.user_id,p_coop,v.identity_version);
    select array_agg(distinct m.auth_user_id) into v_names from public.coop_members m
      join public.coops c on c.id=m.coop_id and c.is_active
      join public.coopco_partner_coops p on p.coop_id=c.id and p.is_enabled
      where m.status in ('정상','active')
        and (v_tok.match_status='partial_name_only' or m.auth_user_id=v_tok.target_user_id)
        and private.coopco_p3_name_key(m.name,p_pepper)=v_tok.source_name_key
        and private.coopco_p3_verified(m.auth_user_id,p_coop,null);
    if not coalesce(case v_tok.match_status
      when 'exact' then v_phones=array[v_tok.target_user_id] and v_tok.target_user_id=any(v_names)
      when 'partial_name_only' then v_phones is null and v_names=array[v_tok.target_user_id]
      when 'partial_phone_only' then v_phones=array[v_tok.target_user_id] and v_names is null
      else false end,false) then
      raise exception 'COOPCO_INVALID_TOKEN' using errcode='42501';
    end if;
    v_seen:=array_append(v_seen,v_tok.target_user_id);
    v_val:=private.coopco_p3_values(rec.j,v_mode,v_scope,v_day);
    v_ledgers:=v_ledgers+jsonb_array_length(v_val->'ledger_items');
    if v_ledgers>5000 then raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';end if;
    v_items:=v_items||jsonb_build_array(jsonb_build_object('uid',v_tok.target_user_id,'version',v_tok.identity_version,
      'status',v_tok.match_status,'row_index',v_tok.row_index,'value',v_val));
    update private.coopco_external_preview_tokens set consumed_at=t where token_hash=v_tok.token_hash;
  end loop;
  if v_base is not null then
    update public.coopco_external_upload_batches set status='superseded' where id=v_base and status='active';
    update public.coopco_external_member_confirmations set status='expired',responded_at=t where batch_id=v_base and status='pending';
  end if;
  insert into public.coopco_external_upload_batches(external_coop_id,upload_mode,ledger_scope,as_of_date,matched_count,
    partial_requested_count,unmatched_discarded_count,missing_existing_policy,status,previous_batch_id,uploaded_by,created_at)
  values(p_coop,v_mode,v_scope,v_day,jsonb_array_length(v_exact),jsonb_array_length(v_partial),v_count,v_policy,'active',v_base,p_user,t)
  returning id into v_batch;

  for rec in select value from jsonb_array_elements(v_items) loop
    v_target:=(rec.value->>'uid')::uuid;v_val:=rec.value->'value';
    if rec.value->>'status'='exact' then
      perform private.coopco_p3_store_snapshot(v_batch,p_coop,v_target,(rec.value->>'version')::uuid,v_day,'exact',v_val,false);
    else
      v_id:=gen_random_uuid();v_code:=encode(extensions.gen_random_bytes(12),'hex');
      insert into public.coopco_external_member_confirmations(id,batch_id,external_coop_id,user_id,identity_version,
        origin_row_index,match_reason,as_of_date,verify_code_hash,pending_capital_amount,pending_opening_capital_amount,
        pending_shares,pending_dividend_amount,pending_dividend_fiscal_year,pending_estimated_kwh,pending_generation_fiscal_year,
        pending_ledger_items,expires_at,created_at)
      values(v_id,v_batch,p_coop,v_target,(rec.value->>'version')::uuid,(rec.value->>'row_index')::int,
        rec.value->>'status',v_day,extensions.digest(v_id::text||':'||v_code,'sha256'),
        (v_val->>'capital_amount')::numeric,(v_val->>'opening_capital_amount')::numeric,(v_val->>'shares')::numeric,
        (v_val->>'latest_dividend_amount')::numeric,(v_val->>'dividend_fiscal_year')::int,(v_val->>'estimated_kwh')::numeric,
        (v_val->>'generation_fiscal_year')::int,v_val->'ledger_items',t+interval '14 days',t);
      -- Only the submitting administrator receives the code, once. No destination
      -- contact or member identity is used or returned by this RPC.
      v_out:=v_out||jsonb_build_array(jsonb_build_object('row_index',(rec.value->>'row_index')::int,'code',v_code));
    end if;
  end loop;
  if v_policy='keep' and v_base is not null then
    for v_old in select * from public.coopco_external_member_snapshots s where s.batch_id=v_base
      and private.coopco_p3_verified(s.user_id,p_coop,s.identity_version)
      and not exists(select 1 from public.coopco_external_member_snapshots n where n.batch_id=v_batch and n.user_id=s.user_id)
    loop
      v_val:=to_jsonb(v_old)||jsonb_build_object('ledger_items',coalesce((select jsonb_agg(jsonb_build_object(
        'tx_date',l.tx_date,'category',l.category,'amount',l.amount,'shares',l.shares) order by l.tx_date,l.id)
        from public.coopco_external_ledger_items l where l.snapshot_id=v_old.id),'[]'::jsonb));
      perform private.coopco_p3_store_snapshot(v_batch,p_coop,v_old.user_id,v_old.identity_version,v_old.as_of_date,v_old.match_type,v_val,true);
    end loop;
  end if;
  return jsonb_build_object('ok',true,'batch_id',v_batch,'confirmation_codes',v_out);
end
$$;

create function private.coopco_p3_rollback(p_coop uuid,p_batch uuid)
returns jsonb language plpgsql set search_path='' as $$
declare b public.coopco_external_upload_batches%rowtype;
begin
  select * into b from public.coopco_external_upload_batches where external_coop_id=p_coop and status='active' for update;
  if not found or b.id is distinct from p_batch or b.rollback_used or not exists(
    select 1 from public.coopco_external_upload_batches p where p.id=b.previous_batch_id and p.external_coop_id=p_coop and p.status='superseded')
    then return '{"ok":false,"code":"COOPCO_ROLLBACK_NOT_AVAILABLE"}';end if;
  update public.coopco_external_upload_batches set status='rolled_back',rollback_used=true where id=b.id;
  update public.coopco_external_upload_batches set status='active',rollback_used=true where id=b.previous_batch_id;
  update public.coopco_external_member_confirmations set status='expired',responded_at=now()
    where batch_id=b.id and status='pending';
  return jsonb_build_object('ok',true,'batch_id',b.previous_batch_id);
end
$$;

create function public.coopco_external_upload_internal(p_user uuid,p_session uuid,p_coop uuid,p_action text,p_data jsonb,p_pepper text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.coopco_p3_lock();
  perform private.coopco_p3_assert_session(p_user,p_session);
  perform pg_advisory_xact_lock(hashtextextended('coopco-ext-commit:'||p_coop::text,0));
  if not private.coopco_p3_admin(p_user,p_coop) then raise exception 'COOPCO_EXTERNAL_ADMIN_REQUIRED' using errcode='42501';end if;
  if p_action='preview' then
    if coalesce(p_pepper,'')!~'^[0-9a-f]{64}$' then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
    return private.coopco_p3_preview(p_user,p_coop,p_data->'rows',decode(p_pepper,'hex'));
  elsif p_action='commit' then
    if coalesce(p_pepper,'')!~'^[0-9a-f]{64}$' then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
    return private.coopco_p3_commit(p_user,p_coop,p_data,decode(p_pepper,'hex'));
  elsif p_action='rollback' then
    return private.coopco_p3_rollback(p_coop,(p_data->>'batch_id')::uuid);
  elsif p_action='history' then
    return (select jsonb_build_object('ok',true,'batches',coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb))
      from (select b.id,b.as_of_date,b.upload_mode,b.matched_count,b.partial_requested_count,b.unmatched_discarded_count,
        b.status,b.uploaded_by,b.created_at,b.status='active' and b.previous_batch_id is not null and not b.rollback_used as can_rollback
        from public.coopco_external_upload_batches b where b.external_coop_id=p_coop order by b.created_at desc,b.id limit 20) x);
  end if;
  raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
end
$$;

create function private.coopco_p3_confirmation_amounts(c public.coopco_external_member_confirmations)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('capital_amount',c.pending_capital_amount,'opening_capital_amount',c.pending_opening_capital_amount,
    'shares',c.pending_shares,'latest_dividend_amount',c.pending_dividend_amount,'dividend_fiscal_year',c.pending_dividend_fiscal_year,
    'estimated_kwh',c.pending_estimated_kwh,'generation_fiscal_year',c.pending_generation_fiscal_year,
    'ledger_items',c.pending_ledger_items)
$$;

create function public.coopco_list_pending_external_confirmations()
returns jsonb language sql stable security definer set search_path='' as $$
  with root as materialized(select private.coopco_p3_actor() uid)
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'coop_name',e.coop_name,
    'code_verified',c.code_verified_at is not null,'locked',c.verify_attempts>=5)
    || case when c.code_verified_at is not null then jsonb_build_object('as_of_date',c.as_of_date,
      'amounts',private.coopco_p3_confirmation_amounts(c)) else '{}'::jsonb end order by c.created_at,c.id),'[]'::jsonb)
  from root r join public.coopco_external_member_confirmations c on c.user_id=r.uid
  join public.coopco_external_upload_batches b on b.id=c.batch_id and b.status='active'
  join public.coopco_external_coops e on e.id=c.external_coop_id
  where c.status='pending' and c.expires_at>now() and private.coopco_p3_verified(r.uid,e.id,c.identity_version)
$$;

create function public.coopco_verify_external_confirmation_code(p_confirmation_id uuid,p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; c public.coopco_external_member_confirmations%rowtype; t timestamptz;
begin
  perform private.coopco_p3_lock();u:=private.coopco_p3_actor();t:=clock_timestamp();
  select x.* into c
  from public.coopco_external_member_confirmations x join public.coopco_external_upload_batches b on b.id=x.batch_id and b.status='active'
  where x.id=p_confirmation_id and x.user_id=u and x.status='pending' and x.expires_at>t for update of x;
  if not found or c.verify_attempts>=5 or c.code_verified_at is not null or not private.coopco_p3_verified(u,c.external_coop_id,c.identity_version)
    then return '{"ok":false,"code":"COOPCO_CODE_INVALID"}';end if;
  if coalesce(p_code,'')!~'^[0-9a-fA-F]{24}$' or c.verify_code_hash<>extensions.digest(c.id::text||':'||lower(p_code),'sha256') then
    update public.coopco_external_member_confirmations set verify_attempts=verify_attempts+1 where id=c.id;
    return '{"ok":false,"code":"COOPCO_CODE_INVALID"}';
  end if;
  update public.coopco_external_member_confirmations set code_verified_at=t where id=c.id;
  return jsonb_build_object('ok',true,'amounts',private.coopco_p3_confirmation_amounts(c));
end
$$;

create function public.coopco_respond_external_confirmation(p_confirmation_id uuid,p_accept boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; c public.coopco_external_member_confirmations%rowtype; t timestamptz;
begin
  perform private.coopco_p3_lock();u:=private.coopco_p3_actor();t:=clock_timestamp();
  if p_accept is null then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
  select x.* into c
  from public.coopco_external_member_confirmations x join public.coopco_external_upload_batches b on b.id=x.batch_id and b.status='active'
  where x.id=p_confirmation_id and x.user_id=u and x.status='pending' and x.expires_at>t for update of x;
  if not found or not private.coopco_p3_verified(u,c.external_coop_id,c.identity_version)
    then raise exception 'COOPCO_CONFIRMATION_UNAVAILABLE' using errcode='42501';end if;
  if p_accept then
    if c.code_verified_at is null then raise exception 'COOPCO_CONFIRMATION_CODE_REQUIRED' using errcode='42501';end if;
    delete from public.coopco_external_member_snapshots s where s.batch_id=c.batch_id and s.user_id=u and s.carried_forward;
    perform private.coopco_p3_store_snapshot(c.batch_id,c.external_coop_id,u,c.identity_version,c.as_of_date,'member_confirmed',
      private.coopco_p3_confirmation_amounts(c),false);
  end if;
  update public.coopco_external_member_confirmations set status=case when p_accept then 'confirmed' else 'rejected' end,
    responded_at=t where id=c.id;
  return '{"ok":true}';
end
$$;

-- Separate member-only projection: the Phase 1/2 RPC shape, scopes and origins are unchanged.
create function public.coopco_get_my_external_snapshots(p_fiscal_year integer default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=private.coopco_p3_actor(); cutoff date; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if p_fiscal_year is not null and p_fiscal_year not between 1900 and extract(year from today) then
    raise exception 'COOPCO_INVALID_YEAR' using errcode='22023';end if;
  cutoff:=case when p_fiscal_year is null then today else least(today,make_date(p_fiscal_year,12,31)) end;
  return (
    with recursive scope as materialized (
      select b.id,b.external_coop_id,b.previous_batch_id,s.identity_version,b.created_at
      from public.coopco_external_upload_batches b join public.coopco_external_member_snapshots s on s.batch_id=b.id and s.user_id=u
      where b.status='active' and private.coopco_p3_verified(u,b.external_coop_id,s.identity_version)
    ), chain as (
      select * from scope
      union all
      select b.id,b.external_coop_id,b.previous_batch_id,c.identity_version,b.created_at from chain c
      join public.coopco_external_upload_batches b on b.id=c.previous_batch_id and b.external_coop_id=c.external_coop_id
      where b.status='superseded' and p_fiscal_year is not null
    ), available as materialized (
      select s.*,b.created_at as batch_time from chain b
      join public.coopco_external_member_snapshots s on s.batch_id=b.id and s.user_id=u and s.identity_version=b.identity_version
      where s.as_of_date<=today
    ), projected as (
      select e.id as coop_id,e.id as external_coop_id,e.coop_name as display_name,e.homepage_url,e.accent_color,
        'external_excel'::text as source_type,c.as_of_date,c.capital_amount,c.shares,coalesce(c.match_type,d.match_type,k.match_type) as match_type,
        d.latest_dividend_amount as dividend_amount,d.dividend_fiscal_year as dividend_year,
        k.estimated_kwh, round(k.estimated_kwh*0.459,2) as estimated_co2_kg,
        round(round(k.estimated_kwh*0.459,2)/6.6,1) as estimated_trees,
        case when p_fiscal_year is null then (
          select coalesce(jsonb_agg(jsonb_build_object('tx_date',l.tx_date,'category',l.category,'amount',l.amount,'shares',l.shares)
            order by l.tx_date desc,l.id),'[]'::jsonb)
          from public.coopco_external_ledger_items l where l.snapshot_id=c.id
        ) else '[]'::jsonb end as ledger_items
      from scope current_branch join public.coopco_external_coops e on e.id=current_branch.external_coop_id
      left join lateral (
        select s.* from available s where s.external_coop_id=e.id and s.as_of_date<=cutoff
        order by s.as_of_date desc,s.batch_time desc,s.id limit 1
      ) c on true
      left join lateral (
        select s.* from available s where s.external_coop_id=e.id
          and (p_fiscal_year is null or s.dividend_fiscal_year=p_fiscal_year)
        order by s.as_of_date desc,s.batch_time desc,s.id limit 1
      ) d on true
      left join lateral (
        select s.* from available s where s.external_coop_id=e.id
          and (p_fiscal_year is null or s.generation_fiscal_year=p_fiscal_year)
        order by s.as_of_date desc,s.batch_time desc,s.id limit 1
      ) k on true
      where c.id is not null or d.latest_dividend_amount is not null or k.estimated_kwh is not null
    )
    select coalesce(jsonb_agg(to_jsonb(a) order by a.display_name,a.coop_id),'[]'::jsonb) from projected a
  );
end
$$;

do $grants$
declare f record;
begin
  for f in select p.oid::regprocedure as signature,n.nspname,p.proname
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and p.proname like 'coopco_p3_%')
     or (n.nspname='public' and p.proname in ('coopco_phone_otp_internal','coopco_external_upload_internal',
      'coopco_get_phone_verification_status','coopco_discover_external_coops','coopco_save_external_coop_consents',
      'coopco_list_admin_external_coops','coopco_list_pending_external_confirmations','coopco_verify_external_confirmation_code',
      'coopco_respond_external_confirmation','coopco_get_my_external_snapshots'))
  loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
    if f.nspname='public' then
      if f.proname in ('coopco_phone_otp_internal','coopco_external_upload_internal') then
        execute format('grant execute on function %s to service_role',f.signature);
      else
        execute format('grant execute on function %s to authenticated',f.signature);
      end if;
    end if;
  end loop;
end $grants$;
notify pgrst,'reload schema';
