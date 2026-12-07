-- Synthetic test fixture. No operating data, credentials or network access.
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private; create schema storage;
grant usage on schema auth,private,storage to authenticated,anon;
create table private.meeting_carry_pdf_refs (target_package uuid, attachment_id uuid, coop_id uuid);
create table public.coop_admins (id uuid, coop_id uuid);
create table public.coop_applications (id bigint, member_uid uuid, member_id text, name text, type text, amount numeric, reason text, status text, admin_memo text, created_at timestamp with time zone, updated_at timestamp with time zone, coop_id uuid, rejection_reason text);
create table public.coop_members (id uuid primary key, member_id text, status text, role text, coop_id uuid, auth_user_id uuid);
create table public.coop_modules (coop_id uuid, module_key text, is_enabled boolean);
create table public.coop_notices (id bigint primary key, content text, file_urls text[], status text, file_url text, doc_no text, source_approval_id bigint, coop_id uuid);
create table public.coop_officials (id bigint, member_id text, category text, role text, term_start_date date, term_end_date date, status text, seal_url text, coop_id uuid);
create table public.coop_participation_attendees (coop_id uuid, event_id uuid, member_id uuid, official_id_snapshot bigint, signature_required_snapshot boolean);
create table public.coop_participation_event_files (id uuid, coop_id uuid, external_url text, source_site_document_id uuid, source_storage_path text);
create table public.coop_participation_events (id uuid, coop_id uuid, event_type text, source_minute_id uuid, starts_at timestamp with time zone);
create table public.coop_participation_humanities_links (event_id uuid, coop_id uuid, status text);
create table public.coops (id uuid primary key, is_active boolean);
create table public.doc_signatures (id uuid, minute_id uuid, member_uuid uuid, signature_url text, signed_at timestamp with time zone, ip_address text, official_id bigint, coop_id uuid);
create table public.elections (id uuid, title text, start_at timestamp with time zone, end_at timestamp with time zone, status text, vote_start_at timestamp with time zone, vote_end_at timestamp with time zone, coop_id uuid);
create table public.meeting_package_agendas (id uuid primary key default gen_random_uuid(), package_id uuid, coop_id uuid, agenda_kind text, title text, summary text, background text, proposal_text text, office_report text, scenario_notes text, decision_draft text, decision_result text, discussion_notes text, private_notes text, sort_order integer, created_at timestamp with time zone, updated_at timestamp with time zone, document_notes text, requires_article_comparison boolean);
create table public.meeting_package_documents (id uuid primary key, package_id uuid, coop_id uuid, document_type text, title text, content_html text, version integer, manually_edited boolean, generated_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.meeting_package_pdf_attachments (id uuid primary key, package_id uuid, coop_id uuid, title text, insert_after_chapter_id text, storage_path text, original_filename text, file_size bigint, page_count integer, sort_order integer, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.meeting_packages (id uuid primary key, coop_id uuid, meeting_type text, title text, meeting_number text, notice_date date, meeting_date date, start_time time without time zone, end_time time without time zone, location text, chair_official_id bigint, facilitator_name text, eligible_count integer, attendee_official_ids bigint[], signer_official_ids bigint[], observers text, opening_message text, closing_message text, private_notes text, status text, published_minute_id uuid, created_by uuid, updated_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, document_notes text, fiscal_year integer, audit_report_minute_id uuid, assembly_kind text, assembly_booklet_data jsonb);
create table public.minutes (id uuid primary key default gen_random_uuid(), title text, content text, created_at timestamp with time zone, status text, author_id uuid, doc_type text, visibility text, requires_sign boolean, published_at timestamp with time zone, published_by uuid, doc_no text, receiver text, via text, file_urls text, signer_ids bigint[], coop_id uuid, meeting_outcome text);
create table public.power_monitor_dashboards (id uuid, is_public boolean, coop_id uuid, public_url text);
create table public.power_monitor_plants (id uuid, dashboard_id uuid, provider_key text, is_active boolean, site_power_plant_id uuid, is_completed boolean);
create table public.power_monitor_snapshots (plant_id uuid, operational_state text, communication_state text, data_state text);
create table public.power_monitor_source_states (dashboard_id uuid, provider_key text, sync_state text);
create table public.ref_approval (id bigint primary key, created_at timestamp with time zone, doc_type text, title text, content text, amount numeric, file_links jsonb, status text, processed_at timestamp with time zone, signed_doc_url text, doc_no text, coop_id uuid, meeting_package_id uuid);
create table public.site_power_plants (id uuid, name text, capacity numeric, status text, display_order integer, progress_rate integer, coop_id uuid, project_type text, participation_capacity numeric, participation_share_percent numeric);
create table storage.objects (id uuid primary key, bucket_id text, name text);
create table public.ref_members(coop_id uuid,member_id text,amount numeric);
create table private.meeting_agenda_locks(package_id uuid,coop_id uuid,approval_id bigint);
create table public.ac_journal("Date" date,coop_id uuid,"Trans_ID" bigint,"Account" text,"Description" text,"Debit" numeric,"Credit" numeric,"Project" text,"Evidence_Type" text,"Evidence" text);
create table public.accounting_closing_report_snapshots(id uuid,coop_id uuid,fiscal_year int,period_start date,period_end date,report_payload jsonb);
create table public.site_documents(id uuid,coop_id uuid,title text,version text,event_date date,updated_at timestamptz);
create index on public.meeting_package_agendas (package_id,coop_id,sort_order);
create index on public.site_power_plants (coop_id);
create index on public.ref_approval (coop_id,doc_no);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.uid',true),'')::uuid$$;
create function public.get_my_coop_id() returns uuid language sql stable as $$select nullif(current_setting('qa.coop',true),'')::uuid$$;
create function public.get_visible_coop_id() returns uuid language sql stable as $$select public.get_my_coop_id()$$;
create function public.get_request_public_coop_id() returns uuid language sql stable as $$select public.get_my_coop_id()$$;
create function public.get_request_erp_coop_id() returns uuid language sql stable as $$
   select case when current_setting('qa.admin',true)='1' then public.get_my_coop_id() end$$;
create function public.erp_can_access(text) returns boolean language sql stable as $$select $1='minutes.manage' and coalesce(current_setting('qa.admin',true)='1',false)$$;
create function public.get_my_member_profile_id() returns uuid language sql stable security definer set search_path='' as $$
  select id from public.coop_members m where m.coop_id=public.get_my_coop_id() and m.auth_user_id=auth.uid() limit 1$$;
create function public.is_member() returns boolean language sql stable as $$select public.get_my_member_profile_id() is not null$$;
create function public.is_official() returns boolean language sql stable as $$select coalesce(current_setting('qa.official',true)='1',false)$$;
create function public.has_current_member_or_staff_access() returns boolean language sql stable as $$select public.is_member() or public.erp_can_access('minutes.manage')$$;
create function public.external_director_owns_official(bigint,uuid) returns boolean language sql stable as $$
  select coalesce(current_setting('qa.external_id',true),'')=$1::text and $2=public.get_my_coop_id()$$;
create function private.erp_demo_is_actor() returns boolean language sql stable as $$select false$$;
create function private.service_contract_closed(uuid) returns boolean language sql stable as $$select false$$;
create function public.get_meeting_agenda_state(uuid) returns jsonb language sql stable as $$select '{"locked":false}'::jsonb$$;
create function private.member_capital_rules(uuid) returns jsonb language sql stable as $$select '{"minimum":10000,"unit":5000}'::jsonb$$;
create function public.dividend_resolve_visible_member_uuid(uuid,uuid) returns uuid language sql stable as $$select $1$$;
create function public.participation_member_history_page(uuid,text,integer,timestamptz,uuid) returns jsonb language sql stable as $$select '{"events":[]}'::jsonb$$;
create function public.can_view_member_audit_portal(uuid) returns boolean language sql stable as $$select false$$;
create function private.meeting_material_agenda_parts(text) returns jsonb language sql immutable as $f$
  select coalesce(jsonb_agg(jsonb_build_array('agenda-span',r[1])),'[]') from regexp_matches($1,'<span>([^<]+)</span>','g') r
$f$;
alter table public.minutes add constraint minutes_doc_type_check check (true),add constraint minutes_visibility_check check (true);
alter table public.minutes alter column created_at set default now();
alter table public.meeting_package_agendas alter column id set default gen_random_uuid();
alter table public.meeting_package_agendas alter column sort_order set default 0;
alter table public.meeting_package_documents alter column id set default gen_random_uuid();
alter table public.meeting_package_documents alter column version set default 1;
alter table public.minutes enable row level security;
create policy minutes_secure_select on public.minutes for select using (coop_id=get_visible_coop_id());
create policy minutes_qa_write on public.minutes for all to authenticated using (erp_can_access('minutes.manage')) with check (erp_can_access('minutes.manage'));
-- Model the existing broad positive storage permission; the new fence must still block.
alter table storage.objects enable row level security;
create policy qa_storage_allow on storage.objects for select using (true);
alter table public.coop_notices enable row level security;
create policy qa_notices_allow on public.coop_notices for select using (coop_id=public.get_visible_coop_id());
alter table public.meeting_package_agendas enable row level security;
alter table public.meeting_package_documents enable row level security;
alter table public.meeting_package_pdf_attachments enable row level security;
create policy meeting_package_agendas_admin_select on public.meeting_package_agendas for select using (true);
create policy meeting_package_documents_admin_select on public.meeting_package_documents for select using (true);
create policy meeting_package_pdf_attachments_admin_select on public.meeting_package_pdf_attachments for select using (true);
create policy qa_agendas_write on public.meeting_package_agendas for all to authenticated using (erp_can_access('minutes.manage')) with check (erp_can_access('minutes.manage'));
grant select on public.minutes,public.coop_notices,public.meeting_packages,public.meeting_package_agendas,
  public.meeting_package_documents,public.meeting_package_pdf_attachments,storage.objects to authenticated,anon;
grant insert,update,delete on public.minutes,public.meeting_package_agendas to authenticated;
