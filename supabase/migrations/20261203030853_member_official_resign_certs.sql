begin;

alter table public.coop_officials
  add column appointment_basis_article text,
  add column appointment_issuer_chair_name text;

create function private.member_official_charter(c uuid)
returns text language sql stable security definer set search_path='' as $$
 select regexp_replace(regexp_replace(regexp_replace(s.content,'<[^>]+>',' ','g'),'&nbsp;|&#160;',' ','g'),'[[:space:]]+',' ','g')
 from public.site_documents s where s.coop_id=c and s.category='doc' and btrim(s.title)='정관'
   and coalesce(s.is_active,true) and coalesce(s.is_current,true)
 order by s.updated_at desc nulls last,s.id limit 1
$$;

create function private.member_official_appointment_basis(charter text,office text)
returns text language sql immutable set search_path='' as $$
 select '정관 제'||(regexp_match(charter, '제\s*([0-9]{1,3})\s*조\s*\(\s*'||
 case when office in ('이사장','이사','감사') then '임원의\s*선임'
      when office='대의원' then '대의원총회'
      when office in ('선관위원장','선관위원','선거관리위원장','선거관리위원') then '선거관리위원회의\s*구성'
 end||'[^)]*\)'))[1]||'조'
$$;

create function private.member_official_chair_name(c uuid, as_of date)
returns text language sql stable security definer set search_path='' as $$
 select case when count(*)=1 then max(nullif(btrim(o.name),'')) end
 from public.coop_officials o where o.coop_id=c and o.role='이사장' and o.status='active'
   and as_of between o.term_start_date and o.term_end_date and (o.real_end_date is null or as_of<o.real_end_date)
$$;

-- One-time baseline requested for existing active positions. Other official fields are not written here.
with orgs as materialized (
 select c.id,private.member_official_charter(c.id) charter,
  private.member_official_chair_name(c.id,(now() at time zone 'Asia/Seoul')::date) issuer
 from public.coops c where c.is_active is true
), snapshots as (
 select o.id,private.member_official_appointment_basis(orgs.charter,o.role) basis,orgs.issuer
 from public.coop_officials o join orgs on orgs.id=o.coop_id where o.status='active'
)
update public.coop_officials o set appointment_basis_article=s.basis,appointment_issuer_chair_name=s.issuer
from snapshots s where o.id=s.id and (s.basis is not null or s.issuer is not null);

create table public.coop_official_resignation_requests(
 id uuid primary key,
 coop_id uuid not null references public.coops(id),
 official_id bigint not null references public.coop_officials(id),
 member_id text not null,
 member_uuid uuid not null,
 role_snapshot text not null,
 is_registered_snapshot boolean not null,
 chair_resign_scope text check (chair_resign_scope in ('chair_only','chair_and_director')),
 check ((role_snapshot='이사장')=(chair_resign_scope is not null)),
 requested_effective_date date not null,
 reason text not null check (char_length(btrim(reason)) between 1 and 300),
 document_path text not null unique,
 document_name text not null check (char_length(document_name) between 1 and 255),
 document_object_id uuid not null unique,
 document_version text not null,
 document_intent text not null,
 official_identity jsonb not null,
 acting_chair_name_snapshot text,
 status text not null default 'submitted' check (status in ('submitted','withdrawn','applied','linked_registry','rejected')),
 submitted_by uuid not null,
 submitted_at timestamptz not null default clock_timestamp(),
 withdrawn_at timestamptz, processed_by uuid, processed_at timestamptz, process_note text,
 director_continuation_id bigint references public.coop_officials(id)
);
alter table public.coop_official_resignation_requests enable row level security;
revoke all on public.coop_official_resignation_requests from public,anon,authenticated;
create unique index coop_official_resignation_pending_once on public.coop_official_resignation_requests(coop_id,official_id)
 where status='submitted';
create index coop_official_resignation_queue on public.coop_official_resignation_requests(coop_id,status,submitted_at);
create index coop_official_resignation_self on public.coop_official_resignation_requests(coop_id,member_uuid,submitted_at);

-- The only source of acting-chair authority here is a verified board decision, never age alone.
create table private.member_official_acting_order(
 coop_id uuid not null references public.coops(id),
 official_id bigint not null references public.coop_officials(id),
 decision_id uuid not null,
 priority smallint not null check(priority>0),
 primary key(coop_id,official_id)
);
alter table private.member_official_acting_order enable row level security;
revoke all on private.member_official_acting_order from public,anon,authenticated;

create function private.member_official_admin(c uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and c=public.get_my_coop_id() and c=public.get_request_erp_coop_id()
  and public.erp_can_access('member.admin') is true and private.can_manage_member_admin_for_coop(c) is true
  and not private.erp_demo_is_actor() and not private.service_contract_closed(c)
  and exists(select from public.coops where id=c and is_active)
  and public.get_my_erp_runtime()#>'{modules,member_admin}'='true'::jsonb
$$;

create function private.member_official_self(c uuid, member uuid, actor uuid)
returns public.coop_members language sql stable security definer set search_path='' as $$
 select m from public.coop_members m join public.coops x on x.id=m.coop_id
 where actor is not null and c=public.get_request_public_coop_id() and m.coop_id=c and m.id=member
   and m.auth_user_id=actor and m.status in ('정상','active') and m.member_type='개인'
   and m.manager_id is null and x.is_active
$$;

create function private.member_official_acting(c uuid, requester text)
returns text language sql stable security definer set search_path='' as $$
 with eligible as (
   select o.name,a.priority,m.birth_date
   from private.member_official_acting_order a
   join public.minutes doc on doc.id=a.decision_id and doc.coop_id=a.coop_id
   join public.coop_officials o on o.coop_id=a.coop_id and o.id=a.official_id
   left join public.coop_members m on m.coop_id=o.coop_id and m.member_id=o.member_id
   where a.coop_id=c and doc.status in ('PUBLISHED','CLOSED') and doc.doc_type='MINUTES'
     and exists(select from public.meeting_packages p where p.coop_id=c and p.published_minute_id=doc.id and p.meeting_type='BOARD')
     and o.status='active' and o.role='이사' and o.member_id is distinct from requester
     and (now() at time zone 'Asia/Seoul')::date between o.term_start_date and o.term_end_date
     and (o.real_end_date is null or o.real_end_date>(now() at time zone 'Asia/Seoul')::date)
 ), top_group as (
   select * from eligible where priority=(select min(priority) from eligible)
 )
 select case when count(*)=1 then max(name)
  when count(birth_date)=count(*) and count(*) filter(where birth_date=(select min(birth_date) from top_group))=1
  then max(name) filter(where birth_date=(select min(birth_date) from top_group)) end from top_group
$$;

create function private.member_official_boundary(c uuid,office text,day date)
returns jsonb language sql stable security definer set search_path='' as $$
 with family as (
 select case when office in ('이사장','이사') then array['이사장','이사'] when office='감사' then array['감사']
      when office in ('선관위원장','선관위원','선거관리위원장','선거관리위원')
      then array['선관위원장','선관위원','선거관리위원장','선거관리위원'] end roles,
      (regexp_match(private.member_official_charter(c),'제\s*[0-9]+\s*조\s*\(\s*임원의\s*정수\s*\)(.*?)(?:제\s*[0-9]+\s*조\s*\(|$)'))[1] clause
 )
 select jsonb_build_object('active_count',count(distinct coalesce(o.member_id,o.id::text)),
  'min_count',case when office in ('이사장','이사') then greatest(3,coalesce((regexp_match(f.clause,'이사\s*([0-9]{1,2})\s*[명인]'))[1]::int,3))
  when office='감사' then greatest(1,coalesce((regexp_match(f.clause,'감사\s*([0-9]{1,2})\s*[명인]'))[1]::int,1))
  when f.roles is not null then 3 else 0 end)
 from family f left join public.coop_officials o on o.coop_id=c and o.role=any(f.roles) and o.status='active'
  and day between o.term_start_date and o.term_end_date and (o.real_end_date is null or day<o.real_end_date)
 group by f.roles,f.clause
$$;

create function private.member_official_appointment_snapshot()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior public.coop_officials;
begin
 if tg_op='UPDATE' then
   new.appointment_basis_article:=old.appointment_basis_article;
   new.appointment_issuer_chair_name:=old.appointment_issuer_chair_name;
   return new;
 end if;
 -- A chair-only continuation is not a new appointment. Preserve both original fields.
 if new.role='이사' then
  select o.* into prior from public.coop_official_resignation_requests r
   join public.coop_officials o on o.coop_id=r.coop_id and o.id=r.official_id
   join private.coop_registry_resignations d on d.coop_id=r.coop_id and d.official_id=o.id
   where r.coop_id=new.coop_id and r.member_id=new.member_id and r.chair_resign_scope='chair_only'
     and r.status='linked_registry' and r.director_continuation_id is null and d.completed_on is null
     and o.status='resignation_pending' and r.processed_by=auth.uid()
     and r.processed_at>=transaction_timestamp()
     and new.term_start_date=d.effective_on and new.term_end_date=o.term_end_date limit 1;
 end if;
 if prior.id is not null then
   new.appointment_basis_article:=prior.appointment_basis_article;
   new.appointment_issuer_chair_name:=prior.appointment_issuer_chair_name;
 else
   new.appointment_basis_article:=private.member_official_appointment_basis(private.member_official_charter(new.coop_id),new.role);
   new.appointment_issuer_chair_name:=private.member_official_chair_name(new.coop_id,(now() at time zone 'Asia/Seoul')::date);
 end if;
 return new;
end $$;
create trigger a_member_official_appointment_snapshot before insert or update on public.coop_officials
 for each row execute function private.member_official_appointment_snapshot();

create function private.member_official_certificate_rows(m public.coop_members)
returns table(fiscal_year integer,paid_on date,gross numeric,tax numeric,net numeric)
language sql stable set search_path='' as $$
 with modern as (
  select b.fiscal_year,(i.paid_at at time zone 'Asia/Seoul')::date paid_on,i.gross_amount gross,
   i.income_tax_amount+i.local_income_tax_amount tax,i.net_amount net
  from public.coop_dividend_batch_items i join public.coop_dividend_batches b on b.coop_id=i.coop_id and b.id=i.batch_id
  where i.coop_id=m.coop_id and i.member_uuid=m.id and i.payment_status='PAID' and i.paid_at<=now()
   and b.status in ('PAID','PARTIALLY_PAID') and b.member_visible_at<=now()
   and i.gross_amount>0 and i.income_tax_amount>=0 and i.local_income_tax_amount>=0
   and i.net_amount>=0 and i.gross_amount=i.income_tax_amount+i.local_income_tax_amount+i.net_amount
 )
 select * from modern
 union all
 select d.fiscal_year,d.paid_at,d.total_amount::numeric,d.tax_amount::numeric,d.net_amount::numeric
 from public.coop_dividends d where d.coop_id=m.coop_id and d.member_id=m.member_id and upper(d.status)='PAID'
   and d.paid_at<=(now() at time zone 'Asia/Seoul')::date and d.total_amount>0 and d.tax_amount>=0 and d.net_amount>=0
   and d.total_amount=d.tax_amount+d.net_amount
   and not exists(select from modern z where z.fiscal_year=d.fiscal_year and z.paid_on=d.paid_at
    and z.gross=d.total_amount and z.tax=d.tax_amount and z.net=d.net_amount)
$$;

create function private.member_official_positions(c uuid,member uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m public.coop_members:=private.member_official_self(c,member,auth.uid());
begin
 if m.id is null then return '[]'::jsonb;end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',o.id::text,'role',o.role,'registered',coalesce(o.is_registered,false),
  'status',o.status,'term_start',o.term_start_date,'term_end',o.term_end_date,'effective_on',d.effective_on,
  'appointment',o.role in ('이사장','이사','감사','대의원','선관위원장','선관위원','선거관리위원장','선거관리위원'),
  'request',case when r.id is not null then jsonb_build_object('id',r.id,'date',r.requested_effective_date,'scope',r.chair_resign_scope) end
 ) order by (o.status='resignation_pending'),o.category,o.role,o.id),'[]'::jsonb)
 from public.coop_officials o
 left join private.coop_registry_resignations d on d.coop_id=o.coop_id and d.official_id=o.id
 left join public.coop_official_resignation_requests r on r.coop_id=o.coop_id and r.official_id=o.id and r.status='submitted'
  and r.member_uuid=m.id and r.submitted_by=auth.uid()
 where o.coop_id=c and o.member_id=m.member_id and o.status in ('active','resignation_pending'));
end $$;

create function private.member_official_payload(c uuid,member uuid,office_id bigint,kind text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m public.coop_members:=private.member_official_self(c,member,auth.uid());
 o public.coop_officials; d date:=(now() at time zone 'Asia/Seoul')::date; core jsonb; divs jsonb;
begin
 if m.id is null then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 core:=jsonb_build_object('coop',c,'member',member,'name',m.name,'member_no',coalesce(nullif(btrim(m.member_number),''),m.member_id),
  'coop_name',(select coop_name from public.coops where id=c),'today',d);
 if kind='dividend' then
  select jsonb_agg(to_jsonb(v) order by v.fiscal_year desc,v.paid_on desc) into divs from private.member_official_certificate_rows(m) v;
  return core||jsonb_build_object('rows',coalesce(divs,'[]'::jsonb),'chair',private.member_official_chair_name(c,d));
 end if;
 select o1.* into o from public.coop_officials o1
 where o1.coop_id=c and o1.member_id=m.member_id and o1.id=office_id and o1.status='active';
 if not found then raise exception 'OFFICIAL_PORTAL_UNAVAILABLE' using errcode='PT409';end if;
 core:=core||jsonb_build_object('office',o.id::text,'role',o.role,'term_start',o.term_start_date,'term_end',o.term_end_date,
  'registered',o.is_registered,'identity',private.registry_resignation_identity(o));
 if kind='appointment' and o.role in ('이사장','이사','감사','대의원','선관위원장','선관위원','선거관리위원장','선거관리위원') then
  return core||jsonb_build_object('basis',o.appointment_basis_article,'chair',o.appointment_issuer_chair_name);
 end if;
 if kind='resign' and d between o.term_start_date and o.term_end_date and o.real_end_date is null
   and not exists(select from public.coop_official_resignation_requests r where r.coop_id=c and r.official_id=o.id and r.status='submitted')
 then return core||jsonb_build_object('birth',m.birth_date,'signature_available',
   coalesce(split_part(o.seal_url,'/',1)='official_seals' and split_part(o.seal_url,'/',2)=o.member_id,false),
  'acting_chair',case when o.role='이사장' then private.member_official_acting(c,m.member_id) end,
  'boundary',private.member_official_boundary(c,o.role,d));
 end if;
 raise exception 'OFFICIAL_PORTAL_UNAVAILABLE' using errcode='PT409';
end $$;

create function public.member_list_my_official_positions(p_coop uuid,p_member uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.member_official_positions(p_coop,p_member)
$$;
create function public.member_get_dividend_payment_certificate(p_coop uuid,p_member uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.member_official_payload(p_coop,p_member,null,'dividend')
$$;
create function public.member_get_official_document_payload(p_coop uuid,p_member uuid,p_official bigint,p_kind text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.member_official_payload(p_coop,p_member,p_official,p_kind)
$$;
create function public.member_official_dividend_available(p_coop uuid,p_member uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.member_official_certificate_rows(private.member_official_self(p_coop,p_member,auth.uid())))
$$;

create function private.member_official_portal_path(path text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(path~'^[0-9a-f-]{36}/resignations/[0-9]+/portal-[0-9a-f-]{36}\.pdf$',false)
$$;

create function private.member_official_file_access(path text,object_id uuid,object_version text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.coop_official_resignation_requests r
  where r.document_path=path and r.document_object_id=object_id and r.document_version=object_version
   and (private.member_official_admin(r.coop_id)
     or (r.submitted_by=auth.uid() and (private.member_official_self(r.coop_id,r.member_uuid,auth.uid())).id is not null)))
$$;
-- No user can upload, replace or delete a portal PDF. Only the PDF generator can write the namespace.
create policy member_official_portal_read on storage.objects for select to authenticated
 using (bucket_id='official-documents' and private.member_official_portal_path(name)
  and private.member_official_file_access(name,id,version));
create policy member_official_portal_select_scope on storage.objects as restrictive for select to authenticated
 using (bucket_id<>'official-documents' or not private.member_official_portal_path(name)
  or private.member_official_file_access(name,id,version));
create policy member_official_portal_insert_scope on storage.objects as restrictive for insert to authenticated,anon
 with check (bucket_id<>'official-documents' or not private.member_official_portal_path(name));
create policy member_official_portal_update_scope on storage.objects as restrictive for update to authenticated,anon
 using (bucket_id<>'official-documents' or not private.member_official_portal_path(name))
 with check (bucket_id<>'official-documents' or not private.member_official_portal_path(name));
create policy member_official_portal_delete_scope on storage.objects as restrictive for delete to authenticated,anon
 using (bucket_id<>'official-documents' or not private.member_official_portal_path(name));
create policy member_official_portal_anon_scope on storage.objects as restrictive for select to anon
 using (bucket_id<>'official-documents' or not private.member_official_portal_path(name));

create function public.member_official_resignation_document(p_coop uuid,p_member uuid,p_id uuid)
returns text language sql stable security definer set search_path='' as $$
 select r.document_path from public.coop_official_resignation_requests r
 where r.id=p_id and r.coop_id=p_coop and r.member_uuid=p_member
   and r.submitted_by=auth.uid() and (private.member_official_self(p_coop,p_member,auth.uid())).id is not null
$$;

-- Privileged asset lookup for the PDF generator only. Never return a raw stamp or signature to browsers.
create function public.member_official_private_asset(p_coop uuid,p_member uuid,p_actor uuid,p_official bigint,p_kind text)
returns text language plpgsql stable security definer set search_path='' as $$
declare m public.coop_members:=private.member_official_self(p_coop,p_member,p_actor);
begin
 if m.id is null then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 if p_kind='signature' then
  return (select o.seal_url from public.coop_officials o where o.id=p_official and o.member_id=m.member_id
   and o.coop_id=p_coop and o.status='active' and split_part(o.seal_url,'/',1)='official_seals'
   and split_part(o.seal_url,'/',2)=m.member_id and not exists(
     select from public.coop_officials x where x.coop_id<>p_coop and x.seal_url=o.seal_url));
 elsif p_kind='seal' then
  return (select i.value from public.ref_company_info i where i.coop_id=p_coop and i.key='seal_url'
   and split_part(i.value,'/',1)='company-seals' and split_part(i.value,'/',2)=p_coop::text limit 1);
 end if;
 return null;
end $$;

create function public.member_submit_official_resignation(
 p_coop uuid,p_member uuid,p_actor uuid,p_official bigint,p_id uuid,p_date date,p_reason text,p_scope text,
 p_acting text,p_identity jsonb,p_name text,p_intent text)
returns uuid language plpgsql security definer set search_path='' as $$
declare m public.coop_members; o public.coop_officials; prior public.coop_official_resignation_requests;
 f storage.objects; path text; day date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
begin
 m:=private.member_official_self(p_coop,p_member,p_actor);
 if m.id is null or p_id is null or p_official is null then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 select * into o from public.coop_officials where id=p_official and coop_id=p_coop and member_id=m.member_id for update;
 if not found then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 select * into prior from public.coop_official_resignation_requests where id=p_id;
 if prior.id is not null then
  if prior.submitted_by=p_actor and prior.member_uuid=p_member and prior.coop_id=p_coop and prior.official_id=p_official
     and prior.document_intent=p_intent then return prior.id;end if;
  raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';
 end if;
 if o.status is distinct from 'active' or o.real_end_date is not null or not coalesce(day between o.term_start_date and o.term_end_date,false)
  or p_identity is distinct from private.registry_resignation_identity(o) or m.name is distinct from p_name
  or exists(select from public.coop_official_resignation_requests q where q.coop_id=p_coop and q.official_id=o.id and q.status='submitted')
  or not coalesce(p_date between o.term_start_date and o.term_end_date,false)
 then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 if not coalesce(length(btrim(p_reason)) between 1 and 300,false)
  or not coalesce(p_intent ~ '^[0-9a-f]{64}$',false)
  or (o.role='이사장' and (not coalesce(p_scope in ('chair_only','chair_and_director'),false)
   or p_acting is distinct from private.member_official_acting(p_coop,m.member_id)))
  or (o.role<>'이사장' and (p_scope is not null or p_acting is not null))
 then raise exception 'OFFICIAL_PORTAL_INVALID' using errcode='22023';end if;
 path:=p_coop||'/resignations/'||p_official||'/portal-'||p_id||'.pdf';
 select * into f from storage.objects s where s.bucket_id='official-documents' and s.name=path
  and s.version is not null and s.owner_id is null and s.metadata->>'mimetype'='application/pdf'
  and case when s.metadata->>'size' ~ '^[0-9]{1,8}$' then (s.metadata->>'size')::int between 6 and 5000000 else false end
  and s.user_metadata->>'portal_intent'=p_intent for key share;
 if not found then raise exception 'OFFICIAL_PORTAL_DOCUMENT' using errcode='PT409';end if;
 insert into public.coop_official_resignation_requests(id,coop_id,official_id,member_id,member_uuid,role_snapshot,is_registered_snapshot,
  chair_resign_scope,requested_effective_date,reason,document_path,document_name,document_object_id,document_version,document_intent,
  official_identity,acting_chair_name_snapshot,submitted_by)
 values(p_id,p_coop,o.id,m.member_id,m.id,o.role,coalesce(o.is_registered,false),p_scope,p_date,btrim(p_reason),path,'사임서.pdf',f.id,f.version,
   p_intent,p_identity,p_acting,p_actor);
 return p_id;
end $$;

create function public.member_withdraw_official_resignation(p_coop uuid,p_member uuid,p_request_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); office_id bigint;
begin
 if (private.member_official_self(p_coop,p_member,actor)).id is null then
  raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';
 end if;
 select official_id into office_id from public.coop_official_resignation_requests
 where id=p_request_id and coop_id=p_coop and member_uuid=p_member and submitted_by=actor;
 if not found then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 perform 1 from public.coop_officials where id=office_id and coop_id=p_coop for update;
 update public.coop_official_resignation_requests set status='withdrawn',withdrawn_at=clock_timestamp()
  where id=p_request_id and coop_id=p_coop and member_uuid=p_member and submitted_by=actor and status='submitted';
 if found then return true;end if;
 if exists(select from public.coop_official_resignation_requests where id=p_request_id and status='withdrawn') then return true;end if;
 raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';
end $$;

create function private.guard_unprocessed_official_resignation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Do not let a legacy end/void leave a submitted request stranded or silently reverse chair-only scope.
 if (new.status is distinct from old.status or private.registry_resignation_identity(new) is distinct from private.registry_resignation_identity(old))
  and exists(select from public.coop_official_resignation_requests r where r.coop_id=old.coop_id
    and r.official_id=old.id and r.status='submitted')
 then raise exception 'OFFICIAL_PORTAL_REQUEST_PENDING' using errcode='PT409';end if;
 return new;
end $$;
create trigger guard_unprocessed_official_resignation before update on public.coop_officials
 for each row execute function private.guard_unprocessed_official_resignation();

create function public.erp_list_official_resignation_requests(p_coop uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if private.member_official_admin(p_coop) is distinct from true then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'official',r.official_id::text,
  'name',o.name,'role',r.role_snapshot,'scope',r.chair_resign_scope,'requested_on',r.requested_effective_date,
  'document',r.document_path,'registered',r.is_registered_snapshot and o.category='executive',
  'boundary',private.member_official_boundary(p_coop,r.role_snapshot,(now() at time zone 'Asia/Seoul')::date),
  'election_open',o.category='election_comm' and exists(select from public.elections e where e.coop_id=p_coop and e.status='OPEN'),
  'status',r.status) order by r.submitted_at desc),'[]'::jsonb)
  from (select * from public.coop_official_resignation_requests r where r.coop_id=p_coop
        and r.status='submitted' order by r.submitted_at desc limit 200) r
  join public.coop_officials o on o.coop_id=r.coop_id and o.id=r.official_id);
end $$;

create function public.erp_process_official_resignation_request(p_coop uuid,p_request_id uuid,p_action text,p_effective date,p_rejection text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.coop_officials; r public.coop_official_resignation_requests; actor uuid:=auth.uid(); office_id bigint;
 day date:=(clock_timestamp() at time zone 'Asia/Seoul')::date; result jsonb; next_status text; kept bigint; emp record;
begin
 if private.member_official_admin(p_coop) is distinct from true then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 if p_action not in ('apply','link','reject') or p_action is null then raise exception 'OFFICIAL_PORTAL_INVALID' using errcode='22023';end if;
 select official_id into office_id from public.coop_official_resignation_requests where id=p_request_id and coop_id=p_coop;
 if not found then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 -- Match the existing workbook lock for the only path that may insert a director.
 perform pg_advisory_xact_lock(hashtextextended('official-workbook-coop:'||p_coop::text,0));
 select * into o from public.coop_officials where id=office_id and coop_id=p_coop for update;
 select * into r from public.coop_official_resignation_requests where id=p_request_id and coop_id=p_coop for update;
 next_status:=case p_action when 'apply' then 'applied' when 'link' then 'linked_registry' else 'rejected' end;
 if r.status=next_status then return jsonb_build_object('status',r.status,'official',o.id::text);end if;
 if r.status is distinct from 'submitted' or o.id is null then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 if p_action='reject' then
  if not coalesce(length(btrim(p_rejection)) between 1 and 300,false) then raise exception 'OFFICIAL_PORTAL_INVALID' using errcode='22023';end if;
 else
  if not coalesce(p_effective between o.term_start_date and least(o.term_end_date,day),false)
   or o.status is distinct from 'active' or o.real_end_date is not null
   or private.registry_resignation_identity(o) is distinct from r.official_identity
   or (p_action='link') is distinct from (o.category='executive' and coalesce(o.is_registered,false))
  then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
  perform 1 from storage.objects f where f.bucket_id='official-documents' and f.id=r.document_object_id
   and f.name=r.document_path and f.version=r.document_version and f.user_metadata->>'portal_intent'=r.document_intent for key share;
  if not found then raise exception 'OFFICIAL_PORTAL_DOCUMENT' using errcode='PT409';end if;
 end if;
 update public.coop_official_resignation_requests set status=next_status,processed_by=actor,processed_at=clock_timestamp(),
  process_note=case when p_action='reject' then btrim(p_rejection) end where id=r.id;
 if p_action='link' then
  result:=public.erp_registry_resignation('register',p_coop,o.id,null,jsonb_build_object('effective_on',p_effective,'reason',r.reason));
  if result->>'revision' is null then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 elsif p_action='apply' then
  result:=public.end_official_secure(o.id,case when o.category='executive' then 'resignation' else 'early_end' end,
   p_effective,r.reason,r.document_path,r.document_name);
  if result->'changed' is distinct from 'true'::jsonb then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 end if;
 if p_action in ('link','apply') and r.chair_resign_scope is not null then
  select id into kept from public.coop_officials
   where coop_id=p_coop and member_id=o.member_id and role='이사' and status='active' and real_end_date is null
   order by id limit 1 for update;
  if r.chair_resign_scope='chair_only' and kept is null then
   if o.term_end_date<day then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
   insert into public.coop_officials(coop_id,member_id,category,role,term_start_date,term_end_date,term_count,name,is_registered,record_origin,status)
   values(p_coop,o.member_id,'executive','이사',p_effective,o.term_end_date,1,o.name,o.is_registered,'manual','active') returning id into kept;
  elsif r.chair_resign_scope='chair_and_director' and kept is not null then
   -- Rare coops keep the two roles as distinct rows: close both, then independently require
   -- the original paper on each registered case. Never silently leave an active director.
   if p_action='link' and exists(select from public.coop_officials where id=kept and is_registered) then
    result:=public.erp_registry_resignation('register',p_coop,kept,null,jsonb_build_object('effective_on',p_effective,'reason',r.reason));
    if result->>'revision' is null then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
   elsif exists(select from public.coop_officials where id=kept and not is_registered) then
    result:=public.end_official_secure(kept,'resignation',p_effective,r.reason,null,null);
    if result->'changed' is distinct from 'true'::jsonb then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
   else raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';
   end if;
   kept:=null;
  end if;
  if kept is not null then update public.coop_official_resignation_requests set director_continuation_id=kept where id=r.id;end if;
 end if;
 select e.emp_id,e.emp_name into emp from public.ref_employees e where e.coop_id=p_coop and e.auth_user_id=actor order by e.emp_id limit 1;
 insert into public.erp_audit_logs(coop_id,actor_emp_id,actor_name,action,entity_type,entity_id,summary,detail)
 values(p_coop,emp.emp_id,emp.emp_name,'officials.portal_'||next_status,'coop_official_resignation_requests',r.id::text,
  r.role_snapshot||' 포털 사임 요청 처리',jsonb_build_object('official_id',o.id,'scope',r.chair_resign_scope,
   'effective_on',p_effective,'continuation_id',kept));
 return jsonb_build_object('status',next_status,'official',o.id::text,'continuation',kept::text);
end $$;

-- Board resolution is confirmed by the same ERP administrators who manage offices.
-- Require a published/closed board minute ID and exact active director IDs. A ranking
-- (including equal ranks) is stored only from that affirmative selection.
create function public.erp_set_official_acting_chair_order(p_coop uuid,p_minutes uuid,p_ranks jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'Asia/Seoul')::date; actor uuid:=auth.uid(); emp record;
begin
 if private.member_official_admin(p_coop) is distinct from true then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 if jsonb_typeof(p_ranks) is distinct from 'array' or pg_column_size(p_ranks)>4000 then raise exception 'OFFICIAL_PORTAL_INVALID' using errcode='22023';end if;
 if jsonb_array_length(p_ranks)=0 or jsonb_array_length(p_ranks)>25 then raise exception 'OFFICIAL_PORTAL_INVALID' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('official-workbook-coop:'||p_coop::text,0));
 if not exists(select from public.minutes m join public.meeting_packages p on p.coop_id=m.coop_id and p.published_minute_id=m.id
     where m.coop_id=p_coop and m.id=p_minutes and m.doc_type='MINUTES' and p.meeting_type='BOARD'
     and m.status in ('PUBLISHED','CLOSED') and coalesce(m.meeting_outcome,'')<>'NOT_HELD')
  or exists(select from jsonb_array_elements(p_ranks) j where not coalesce(j->>'official'~'^[0-9]{1,15}$' and j->>'priority'~'^([1-9]|1[0-9]|2[0-5])$',false))
 then raise exception 'OFFICIAL_PORTAL_INVALID' using errcode='22023';end if;
 if exists(select from jsonb_array_elements(p_ranks) j where not exists(
  select from public.coop_officials o where o.coop_id=p_coop and o.id=(j->>'official')::bigint and o.role='이사' and o.status='active'
   and d between o.term_start_date and o.term_end_date and o.real_end_date is null))
 then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 delete from private.member_official_acting_order where coop_id=p_coop;
 insert into private.member_official_acting_order(coop_id,official_id,decision_id,priority)
  select p_coop,(j->>'official')::bigint,p_minutes,(j->>'priority')::smallint from jsonb_array_elements(p_ranks) j;
 select e.emp_id,e.emp_name into emp from public.ref_employees e where e.coop_id=p_coop and e.auth_user_id=actor order by e.emp_id limit 1;
 insert into public.erp_audit_logs(coop_id,actor_emp_id,actor_name,action,entity_type,entity_id,summary,detail)
 values(p_coop,emp.emp_id,emp.emp_name,'officials.acting_chair_order','minutes',p_minutes::text,'이사회 직무대행 순서 확인',p_ranks);
 return true;
end $$;

create function public.erp_get_official_acting_chair_options(p_coop uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare day date:=(now() at time zone 'Asia/Seoul')::date;
begin
 if private.member_official_admin(p_coop) is distinct from true then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 return jsonb_build_object(
  'minutes',coalesce((select jsonb_agg(to_jsonb(t) order by t.meeting_date desc,t.title) from (
    select distinct m.id,m.title,p.meeting_date from public.meeting_packages p join public.minutes m on m.coop_id=p.coop_id
     and m.id=p.published_minute_id where p.coop_id=p_coop and p.meeting_type='BOARD' and m.doc_type='MINUTES'
     and m.status in ('PUBLISHED','CLOSED') and coalesce(m.meeting_outcome,'')<>'NOT_HELD'
     order by p.meeting_date desc,m.title limit 100)t),'[]'::jsonb),
  'directors',coalesce((select jsonb_agg(jsonb_build_object('id',o.id::text,'name',o.name,'priority',a.priority,'decision',a.decision_id) order by o.name,o.id)
    from public.coop_officials o left join private.member_official_acting_order a on a.coop_id=o.coop_id and a.official_id=o.id
    where o.coop_id=p_coop and o.role='이사' and o.status='active' and day between o.term_start_date and o.term_end_date
    and (o.real_end_date is null or o.real_end_date>day)),'[]'::jsonb));
end $$;

revoke execute on function private.member_official_charter(uuid),private.member_official_appointment_basis(text,text),
 private.member_official_chair_name(uuid,date),private.member_official_admin(uuid),private.member_official_self(uuid,uuid,uuid),
 private.member_official_acting(uuid,text),private.member_official_boundary(uuid,text,date),private.member_official_appointment_snapshot(),
 private.member_official_certificate_rows(public.coop_members),private.member_official_positions(uuid,uuid),
 private.member_official_payload(uuid,uuid,bigint,text),private.guard_unprocessed_official_resignation(),
 private.member_official_portal_path(text),private.member_official_file_access(text,uuid,text)
from public,anon,authenticated;
grant execute on function private.member_official_positions(uuid,uuid),private.member_official_payload(uuid,uuid,bigint,text),
 private.member_official_file_access(text,uuid,text) to authenticated;
grant execute on function private.member_official_portal_path(text) to anon,authenticated;
revoke execute on function public.member_list_my_official_positions(uuid,uuid),public.member_get_dividend_payment_certificate(uuid,uuid),
 public.member_get_official_document_payload(uuid,uuid,bigint,text),public.member_official_dividend_available(uuid,uuid),
 public.member_official_resignation_document(uuid,uuid,uuid),public.member_withdraw_official_resignation(uuid,uuid,uuid),
 public.erp_list_official_resignation_requests(uuid),public.erp_process_official_resignation_request(uuid,uuid,text,date,text),
 public.erp_set_official_acting_chair_order(uuid,uuid,jsonb),public.erp_get_official_acting_chair_options(uuid),
 public.member_official_private_asset(uuid,uuid,uuid,bigint,text),
 public.member_submit_official_resignation(uuid,uuid,uuid,bigint,uuid,date,text,text,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.member_list_my_official_positions(uuid,uuid),public.member_get_dividend_payment_certificate(uuid,uuid),
 public.member_get_official_document_payload(uuid,uuid,bigint,text),public.member_official_dividend_available(uuid,uuid),
 public.member_official_resignation_document(uuid,uuid,uuid),public.member_withdraw_official_resignation(uuid,uuid,uuid),
 public.erp_list_official_resignation_requests(uuid),public.erp_process_official_resignation_request(uuid,uuid,text,date,text),
 public.erp_set_official_acting_chair_order(uuid,uuid,jsonb),public.erp_get_official_acting_chair_options(uuid) to authenticated;
grant execute on function public.member_official_private_asset(uuid,uuid,uuid,bigint,text),
 public.member_submit_official_resignation(uuid,uuid,uuid,bigint,uuid,date,text,text,text,jsonb,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
