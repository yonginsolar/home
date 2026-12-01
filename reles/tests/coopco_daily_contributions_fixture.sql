create role anon;
create role authenticated;
create role service_role;
create schema private;
create schema cron;
create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
create table public.coops (id uuid primary key);
create table public.coopco_partner_coops (
  coop_id uuid primary key, is_enabled boolean, display_name text, portal_origin text, display_order int,
  share_unit_won numeric, co2_kg_per_kwh numeric
);
create table public.coop_members (id uuid primary key, coop_id uuid, member_id text, member_number text, join_date date);
create table public.ref_members (id bigint generated always as identity, coop_id uuid,member_id text,amount numeric,deposit_date date);
create table public.power_monitor_dashboards(id uuid primary key,coop_id uuid);
create table public.power_monitor_plants (id uuid primary key,dashboard_id uuid,is_active boolean,is_completed boolean,site_power_plant_id uuid);
create table public.site_power_plants (id uuid primary key,coop_id uuid,built_date date,completion_date date,project_type text,participation_share_percent numeric);
create table public.power_monitor_daily_generation (plant_id uuid,local_date date,kwh numeric,primary key(plant_id,local_date));
create table public.coop_points (coop_id uuid,member_uid uuid,change_amount numeric);
create table public.coop_officials (coop_id uuid,member_id text,id integer,status text);
create table public.minutes (id uuid,coop_id uuid,title text,published_at timestamptz,doc_type text,requires_sign boolean,status text,visibility text,signer_ids integer[]);
create table public.doc_signatures (id uuid,coop_id uuid,minute_id uuid,official_id int,member_uuid uuid,signed_at timestamptz);
create table public.coop_participation_events (id uuid,coop_id uuid,event_type text,starts_at timestamptz);
create table public.coop_participation_attendees (coop_id uuid,event_id uuid,member_id uuid,attendance_status text);
create function private.coopco_subjects(f boolean,o boolean) returns table(coop_id uuid,id uuid,member_id text)
language sql stable as $$
 select m.coop_id,m.id,m.member_id from public.coop_members m
 where m.id::text=current_setting('test.actor',true)
    or (current_setting('test.actor',true)='11000000-0000-0000-0000-000000000001' and
      ((f and m.member_id='F') or (o and m.member_id='O')))
$$;
create function private.coopco_roots() returns table(coop_id uuid,id uuid,member_id text)
language sql stable as $$ select * from private.coopco_subjects(false,false) $$;
create function private.coopco_capital(f boolean,o boolean,c date) returns table(coop_id uuid,amount numeric)
language sql stable as $$
 select s.coop_id,sum(m.amount) from private.coopco_subjects(f,o) s
 left join public.ref_members m on m.coop_id=s.coop_id and m.member_id=s.member_id and (c is null or m.deposit_date<=c)
 group by s.coop_id
$$;
create function private.coopco_dividends(f boolean,o boolean)
returns table(coop_id uuid,fiscal_year int,net_amount numeric,gross_amount numeric,paid_at timestamptz)
language sql as $$select null::uuid,null::int,null::numeric,null::numeric,null::timestamptz where false$$;
create function private.member_capital_rules(uuid) returns jsonb language sql as $$select '{"unit":100}'::jsonb$$;
create function private.coopco_public_schedule(uuid,date) returns jsonb language sql as $$select '[]'::jsonb$$;

insert into public.coops values ('10000000-0000-0000-0000-000000000001'),('20000000-0000-0000-0000-000000000001');
insert into public.coopco_partner_coops values
 ('10000000-0000-0000-0000-000000000001',true,'Synthetic H','https://hcrec.kr',1,100,null),
 ('20000000-0000-0000-0000-000000000001',true,'Synthetic Y','https://www.yonginsolar.kr',0,100,null);
insert into public.coop_members values
 ('11000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','M','TEST-1','2026-09-01'),
 ('11000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','F','TEST-2','2026-09-01'),
 ('11000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','O','TEST-3','2026-09-01'),
 ('11000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','NEW','TEST-4','2026-09-02'),
 ('22000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','M','TEST-5','2026-09-01');
insert into public.ref_members(coop_id,member_id,amount,deposit_date) values
 ('10000000-0000-0000-0000-000000000001','M',100,null),
 ('10000000-0000-0000-0000-000000000001','F',30,'2026-09-01'),
 ('10000000-0000-0000-0000-000000000001','O',70,'2026-09-01'),
 ('20000000-0000-0000-0000-000000000001','M',500,'2026-09-01');
insert into public.power_monitor_dashboards values ('31000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');
insert into public.site_power_plants values
 ('41000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','2026-09-01',null,'direct',null),
 ('41000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','2026-09-01',null,'participation',50);
insert into public.power_monitor_plants values
 ('51000000-0000-0000-0000-000000000001','31000000-0000-0000-0000-000000000001',true,true,'41000000-0000-0000-0000-000000000001'),
 ('51000000-0000-0000-0000-000000000002','31000000-0000-0000-0000-000000000001',true,true,'41000000-0000-0000-0000-000000000002'),
 ('51000000-0000-0000-0000-000000000003','31000000-0000-0000-0000-000000000001',true,false,null);
insert into public.power_monitor_daily_generation values
 ('51000000-0000-0000-0000-000000000001','2026-09-01',40),
 ('51000000-0000-0000-0000-000000000002','2026-09-01',40),
 ('51000000-0000-0000-0000-000000000003','2026-09-01',400),
 ('51000000-0000-0000-0000-000000000001','2026-09-02',40);
