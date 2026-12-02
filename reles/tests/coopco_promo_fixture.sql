create schema auth;
create schema storage;
create schema private;
do $$begin
  begin
    if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
  end;
end$$;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.actor',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
create table public.coops(id uuid primary key,is_active boolean default true,coop_code text,runtime_profile text default 'legacy_full');
create table public.coopco_partner_coops(coop_id uuid primary key references public.coops,
  is_enabled boolean default true,display_name text,portal_origin text,display_order integer);
create table public.coop_members(id uuid primary key default gen_random_uuid(),coop_id uuid,auth_user_id uuid,status text,name text,phone text);
create table public.coop_modules(coop_id uuid,module_key text,is_enabled boolean);
create table public.coop_boards(id bigint primary key,coop_id uuid,author_id uuid,category text,title text,content text,
  created_at timestamptz default now());
create table public.coop_notices(id bigint primary key,coop_id uuid,is_members_only boolean,status text,title text,content text,
  created_at timestamptz default now());
create table public.site_external_news(id uuid primary key,title text,summary text,published_at timestamptz,
  external_link text,is_visible boolean,removed_at timestamptz);
create table public.coop_participation_events(id uuid primary key,coop_id uuid,event_type text,title text,
  starts_at timestamptz,education_guest_registration boolean);
create table private.education_flow_codes(event_id uuid,purpose text,token uuid);
create table public.erp_audit_logs(coop_id uuid,action text,entity_type text,entity_id text,summary text,detail jsonb);
create function private.erp_demo_is_actor() returns boolean language sql stable as $$select false$$;
create function public.is_platform_admin() returns boolean language sql stable as $$select current_setting('test.role',true)='platform'$$;
create function public.get_my_coop_id() returns uuid language sql stable as $$
  select nullif(current_setting('test.coop',true),'')::uuid
$$;
create function public.get_request_erp_coop_id() returns uuid language sql stable as $$select public.get_my_coop_id()$$;
create function public.erp_can_access(text) returns boolean language sql stable as $$
  select current_setting('test.role',true)= $1
$$;
create function public.platform_write_audit_log(uuid,text,text,text,text,jsonb)
returns void language sql as $$insert into public.erp_audit_logs values ($1,$2,$3,$4,$5,$6);$$;
create table storage.objects (bucket_id text,name text,metadata jsonb,user_metadata jsonb);
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated;
grant select,insert,update,delete on storage.objects to anon,authenticated;
create policy legacy_attachment_read on storage.objects for all using (true) with check (true);
insert into public.coops values
  ('a0000000-0000-0000-0000-000000000000',true,'yongin-modu-sunlight','legacy_full'),
  ('b0000000-0000-0000-0000-000000000000',true,'coop-f93054e50c63','legacy_full'),
  ('c0000000-0000-0000-0000-000000000000',true,'test-lite','site_member');
insert into public.coopco_partner_coops values
  ('a0000000-0000-0000-0000-000000000000',true,'가상 조합 A','https://www.yonginsolar.kr',1),
  ('b0000000-0000-0000-0000-000000000000',true,'가상 조합 B','https://hcrec.kr',2),
  ('c0000000-0000-0000-0000-000000000000',true,'가상 최소 조합','https://example.test',3);
insert into auth.users values ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000003'),('10000000-0000-0000-0000-000000000004');
insert into public.coop_members(coop_id,auth_user_id,status,name,phone) values
  ('a0000000-0000-0000-0000-000000000000','10000000-0000-0000-0000-000000000001','정상','가상 A','010-0000-0001'),
  ('b0000000-0000-0000-0000-000000000000','10000000-0000-0000-0000-000000000002','active','가상 B','010-0000-0002'),
  ('a0000000-0000-0000-0000-000000000000','10000000-0000-0000-0000-000000000003','승인대기','가상 C','010-0000-0003');
insert into public.coop_notices values
  (1,'a0000000-0000-0000-0000-000000000000',false,'published','가상 공지','<p>원문</p>'),
  (2,'a0000000-0000-0000-0000-000000000000',true,'published','가상 내부 공지','보호');
