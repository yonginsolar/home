create schema meeting_participation_v1;
alter table public.coopco_partner_coops add column display_name text,add column portal_origin text;
alter table public.coop_members add column member_id text;
create table public.coopco_member_consents(user_id uuid,coop_id uuid,consent_status text);
create table public.coop_officials(id bigint,coop_id uuid,member_id text,status text);
create table public.minutes(id uuid primary key,coop_id uuid,title text,status text,requires_sign boolean,doc_type text,
  signer_ids bigint[],created_at timestamptz default now());
create table public.doc_signatures(coop_id uuid,minute_id uuid,member_uuid uuid,official_id bigint,signed_at timestamptz);
create table public.meeting_packages(coop_id uuid,id uuid,published_minute_id uuid,status text);
create table public.coop_modules(coop_id uuid,module_key text,is_enabled boolean);
create table meeting_participation_v1.member_signature_assignment(coop uuid,person uuid,minute uuid,meeting uuid,doc_revision text);
create table meeting_participation_v1.proxy(coop uuid,meeting uuid,principal uuid,withdrawn_at timestamptz);
create function meeting_participation_v1.member_minute_revision(m public.minutes) returns text language sql stable
  as $$ select m.id::text $$;
create function private.service_contract_closed(c uuid) returns boolean language sql stable as $$
  select c::text like 'eeeeeeee-%'
$$;
create function private.erp_demo_is_actor() returns boolean language sql stable as $$
  select coalesce(current_setting('test.coopco_demo',true)='yes',false)
$$;
create function private.coopco_subjects(f boolean,o boolean) returns table(coop_id uuid,id uuid,member_id text)
language sql stable as $$
 select m.coop_id,m.id,m.member_id from public.coop_members m
 join public.coopco_member_consents c on c.coop_id=m.coop_id and c.user_id=auth.uid() and c.consent_status='active'
 where m.status in ('정상','active') and (m.auth_user_id=auth.uid() or ((f or o) and m.member_id='family'))
$$;
