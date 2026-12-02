-- Run after coopco_promo_fixture.sql in a fresh disposable PostgreSQL database.
-- Only deliberately small stand-ins are used for pre-existing ERP foundation tables.
alter table public.coop_members add column member_id text,add column member_number text;
alter table public.coop_members add column join_date date default '2025-01-01';
alter table public.coopco_partner_coops add column share_unit_won numeric default 10000;
update public.coop_members set member_id=right(id::text,8),member_number=right(id::text,8);
alter table auth.users add column banned_until timestamptz;
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
create table public.platform_admins(auth_user_id uuid primary key,is_active boolean);
create schema extensions;
create extension pgcrypto with schema extensions;
create function private.service_contract_closed(uuid) returns boolean language sql as $$select false$$;
create function public.get_my_erp_runtime() returns jsonb language sql as $$
  select jsonb_build_object('coop_id',public.get_my_coop_id(),'is_active',true,'modules',jsonb_build_object('accounting',true))
$$;
create function private.coopco_subjects(boolean,boolean) returns table(id uuid,coop_id uuid,member_id text)
language sql stable as $$ select id,coop_id,member_id from public.coop_members where auth_user_id=auth.uid() and status in ('정상','active') $$;
create function public.coopco_get_my_dashboard(p_include_family boolean,p_include_organization boolean) returns jsonb
language sql stable as $$select coalesce(jsonb_agg(jsonb_build_object('coop_id',c.coop_id,'capital_amount',1000)),'[]') from private.coopco_subjects(false,false) c$$;
create function public.coopco_get_annual_report(p_fiscal_year integer,p_include_family boolean,p_include_organization boolean) returns jsonb
language sql stable as $$select coalesce(jsonb_agg(jsonb_build_object('coop_id',c.coop_id,'capital_amount',1000)),'[]') from private.coopco_subjects(false,false) c$$;
create function private.coopco_dividends_with_breakdown(boolean,boolean)
returns table(coop_id uuid,fiscal_year int,gross_amount numeric,net_amount numeric,paid_at timestamptz,capital_dividend_gross numeric,usage_dividend_gross numeric)
language sql stable as $$select null::uuid,null::int,null::numeric,null::numeric,null::timestamptz,null::numeric,null::numeric where false$$;
create function private.coopco_capital(boolean,boolean,date) returns table(coop_id uuid,amount numeric)
language sql stable as $$select distinct s.coop_id,1000::numeric from private.coopco_subjects(false,false) s$$;
create function private.coopco_roots() returns table(coop_id uuid,id uuid)
language sql stable as $$select s.coop_id,s.id from private.coopco_subjects(false,false) s$$;
create function private.member_capital_rules(uuid) returns jsonb language sql as $$select '{"unit":10000}'::jsonb$$;
create function private.coopco_public_schedule(uuid,date) returns jsonb language sql as $$select '[]'::jsonb$$;
create function private.coopco_generation(uuid,date,date,boolean,boolean)
returns table(estimated_kwh numeric,estimated_co2_kg numeric,estimated_trees numeric) language sql as $$select 0::numeric,0::numeric,0::numeric$$;
create table public.coop_points(coop_id uuid,member_uid uuid,change_amount numeric);
create table public.ref_members(id uuid,coop_id uuid,member_id text,deposit_date date,amount numeric);
create table public.coop_officials(id bigint,coop_id uuid,member_id text,status text);
create table public.doc_signatures(coop_id uuid,minute_id uuid,official_id bigint,member_uuid uuid);
create table public.minutes(id uuid,coop_id uuid,title text,published_at timestamptz,doc_type text,requires_sign boolean,
 signer_ids bigint[],status text,visibility text);
