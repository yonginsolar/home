create schema auth;
create table auth.users (id uuid primary key);
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('test.auth_user',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{"is_anonymous":false}'::jsonb$$;
grant usage on schema auth to authenticated;
alter table public.coops add column is_active boolean default true,add column coop_code text;
update public.coops set coop_code=case when id::text like '1%' then 'coop-f93054e50c63' else 'yongin-modu-sunlight' end;
alter table public.coop_members add column auth_user_id uuid,add column status text default '정상';
update public.coop_members set auth_user_id=id;
create function public.is_platform_admin() returns boolean language sql as $$select false$$;
create function public.get_my_coop_id() returns uuid language sql as $$
 select nullif(current_setting('test.coop',true),'')::uuid
$$;
create function public.get_request_erp_coop_id() returns uuid language sql as $$select public.get_my_coop_id()$$;
create function public.erp_can_access(text) returns boolean language sql as $$
 select coalesce(current_setting('test.can_manage',true),'')='yes'
$$;
insert into auth.users select id from public.coop_members;
insert into auth.sessions values
 ('60000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',null);
