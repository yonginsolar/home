do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon;end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated;end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role;end if;
end $$;
create schema private;
create schema auth;
create schema extensions;
create extension pgcrypto with schema extensions;
create table auth.users(id uuid primary key,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('jwt.uid',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select jsonb_build_object('session_id',nullif(current_setting('jwt.sid',true),''))
$$;
create table public.platform_admins(auth_user_id uuid primary key,is_active boolean);
create table public.coops(id uuid primary key,is_active boolean);
create table public.coopco_partner_coops(coop_id uuid primary key,is_enabled boolean);
create table public.coop_members(id uuid primary key default gen_random_uuid(),auth_user_id uuid references auth.users(id),coop_id uuid references public.coops(id),
  status text,name text,phone text);
insert into auth.users(id) select ('00000000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,11)i;
insert into auth.sessions(id,user_id) select replace(u.id::text,'00000000-','aaaaaaaa-')::uuid,u.id from auth.users u;
insert into public.coops values('bbbbbbbb-0000-4000-a000-000000000001',true);
insert into public.coopco_partner_coops values('bbbbbbbb-0000-4000-a000-000000000001',true);
insert into public.coop_members(auth_user_id,coop_id,status,name,phone)
select u.id,'bbbbbbbb-0000-4000-a000-000000000001','정상',
 case extract_number when 1 then '담당자' when 2 then '정상 일치' when 3 then '이름 일치' when 4 then '번호 일치'
   when 5 then '공용 하나' when 6 then '공용 둘' when 7 then '미인증' else '합성'||extract_number end,
 '01000001234'
from auth.users u cross join lateral(select right(u.id::text,2)::integer extract_number) x;
