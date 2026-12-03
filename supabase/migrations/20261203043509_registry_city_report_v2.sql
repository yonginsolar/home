begin;
alter table private.coop_registry_resignations
 add column document_output_at timestamptz,
 add column document_output_by uuid,
 add column successor_id bigint,
 add column authority_ended_at timestamptz,
 add column continuation_created_id bigint,
 add column continuation_created_revision bigint,
 add column paired_official_id bigint;

create or replace function public.erp_list_official_resignation_requests(p_coop uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if private.member_official_admin(p_coop) is distinct from true then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'official',r.official_id::text,
  'name',o.name,'role',r.role_snapshot,'scope',r.chair_resign_scope,'requested_on',r.requested_effective_date,
  'term_start_date',o.term_start_date,'term_end_date',o.term_end_date,'document',r.document_path,'registered',r.is_registered_snapshot and o.category='executive',
  'boundary',private.member_official_boundary(p_coop,r.role_snapshot,(now() at time zone 'Asia/Seoul')::date),
  'election_open',o.category='election_comm' and exists(select from public.elections e where e.coop_id=p_coop and e.status='OPEN'),
  'status',r.status) order by r.submitted_at desc),'[]'::jsonb)
  from (select * from public.coop_official_resignation_requests r where r.coop_id=p_coop
        and r.status='submitted' order by r.submitted_at desc limit 200) r
  join public.coop_officials o on o.coop_id=r.coop_id and o.id=r.official_id);
end $$;

-- A future nonregistered resignation is already accepted, but the old active row
-- remains authoritative until the Korean effective date.
create table private.registry_scheduled_official_end(
 coop_id uuid not null,
 official_id bigint primary key references public.coop_officials(id),
 official_identity jsonb not null,
 effective_on date not null,
 reason text not null,
 end_kind text not null check(end_kind in ('resignation','early_end')),
 document_path text,
 document_name text,
 approved_by uuid not null,
 applied_at timestamptz
);
alter table private.registry_scheduled_official_end enable row level security;
create policy registry_scheduled_official_end_private on private.registry_scheduled_official_end as restrictive for all to public using(false) with check(false);
revoke all on private.registry_scheduled_official_end from public,anon,authenticated;
create index registry_scheduled_official_end_due on private.registry_scheduled_official_end(effective_on,coop_id) where applied_at is null;
create index registry_resignation_due on private.coop_registry_resignations(effective_on,coop_id) where completed_on is null;

create function private.registry_case_audit(c uuid,a uuid,n text,oid bigint,details jsonb)
returns void language sql security definer set search_path='' as $$
 insert into public.erp_audit_logs(coop_id,actor_emp_id,actor_name,action,entity_type,entity_id,summary,detail)
 select c,e.emp_id,e.emp_name,n,'coop_officials',oid::text,n,details
 from (select 1) base left join lateral
 (select emp_id,emp_name from public.ref_employees where coop_id=c and auth_user_id=a order by emp_id limit 1)e on true
$$;

create function private.registry_current_successors(c uuid,former bigint,as_of date)
returns bigint[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(o.id order by o.id),'{}'::bigint[]) from public.coop_officials o
 where o.coop_id=c and o.id<>former and o.role='이사장' and o.status='active'
 and as_of between o.term_start_date and o.term_end_date and (o.real_end_date is null or o.real_end_date>as_of)
 and not exists(select from private.coop_registry_resignations r where r.coop_id=c and r.official_id=o.id and r.completed_on is null
  and (r.effective_on<=as_of or r.authority_ended_at is not null))
$$;

create or replace function private.member_official_appointment_snapshot()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  new.appointment_basis_article:=old.appointment_basis_article;
  new.appointment_issuer_chair_name:=old.appointment_issuer_chair_name;
  return new;
 end if;
 -- The predecessor row supplies the two original values, never a client-supplied replacement.
 if new.role='이사' and new.record_origin='legacy' and exists(
  select from public.coop_official_resignation_requests q join public.coop_officials o on o.coop_id=q.coop_id and o.id=q.official_id
  join private.coop_registry_resignations d on d.coop_id=o.coop_id and d.official_id=o.id
  where q.coop_id=new.coop_id and q.member_id=new.member_id and q.chair_resign_scope='chair_only'
   and q.status='linked_registry' and q.director_continuation_id is null and d.completed_on is null
   and o.status='resignation_pending' and d.authority_ended_at is not null and new.term_end_date=o.term_end_date
   and new.term_start_date=greatest(o.term_start_date,least(d.effective_on,(d.authority_ended_at at time zone 'Asia/Seoul')::date))
   and new.appointment_basis_article is not distinct from o.appointment_basis_article
   and new.appointment_issuer_chair_name is not distinct from o.appointment_issuer_chair_name) then return new;end if;
 new.appointment_basis_article:=private.member_official_appointment_basis(private.member_official_charter(new.coop_id),new.role);
 new.appointment_issuer_chair_name:=private.member_official_chair_name(new.coop_id,(now() at time zone 'Asia/Seoul')::date);
 return new;
end $$;

create function private.registry_continue_chair_director(c uuid,former bigint,start_on date)
returns bigint language plpgsql security definer set search_path='' as $$
declare o public.coop_officials; r public.coop_official_resignation_requests; next_id bigint; next_revision bigint;
begin
 select * into o from public.coop_officials where id=former and coop_id=c for update;
 select * into r from public.coop_official_resignation_requests q where q.coop_id=c and q.official_id=former and q.status='linked_registry'
  and q.chair_resign_scope='chair_only' order by q.processed_at desc,q.id limit 1 for update;
 if o.role is distinct from '이사장' or o.status is distinct from 'resignation_pending' or r.id is null
  or r.official_identity is distinct from private.registry_resignation_identity(o) or start_on>o.term_end_date then return null;end if;
 if r.director_continuation_id is not null then return r.director_continuation_id;end if;
 select d.id into next_id from public.coop_officials d where d.coop_id=c and d.member_id=o.member_id and d.role='이사' and d.status='active'
  and d.real_end_date is null and start_on between d.term_start_date and d.term_end_date order by d.id limit 1 for update;
 if next_id is null then
  -- The private case is the source of authority; the origin marker lets other
  -- consumers distinguish continuity from a new appointment. Use the existing
  -- legacy insertion shape for audited server-derived records, not a client grant.
  insert into public.coop_officials(coop_id,member_id,category,role,term_start_date,term_end_date,term_count,name,is_registered,
   official_member_type,official_identity_code,official_identity_kind,record_origin,status,appointment_basis_article,appointment_issuer_chair_name)
  values(c,o.member_id,'executive','이사',greatest(start_on,o.term_start_date),o.term_end_date,
   (select coalesce(max(term_count),0)+1 from public.coop_officials where coop_id=c and member_id=o.member_id and role='이사'),
   o.name,o.is_registered,o.official_member_type,o.official_identity_code,o.official_identity_kind,'legacy','active',o.appointment_basis_article,o.appointment_issuer_chair_name)
  returning id,record_revision into next_id,next_revision;
  update private.coop_registry_resignations set continuation_created_id=next_id,continuation_created_revision=next_revision
   where coop_id=c and official_id=former;
  perform private.registry_case_audit(c,coalesce(auth.uid(),r.processed_by),'registry.chair_director_continuation',next_id,
   jsonb_build_object('former_chair_id',former,'from',start_on));
 end if;
 update public.coop_official_resignation_requests set director_continuation_id=next_id where id=r.id;
 return next_id;
end $$;

create function private.registry_pause_case(c uuid,former bigint,as_of date,p_successor bigint default null)
returns void language plpgsql security definer set search_path='' as $$
declare o public.coop_officials; r private.coop_registry_resignations; successor_name text;
begin
 select * into o from public.coop_officials where id=former and coop_id=c for update;
 select * into r from private.coop_registry_resignations where coop_id=c and official_id=former for update;
 if r.official_id is null or r.completed_on is not null or o.status not in ('active','resignation_pending')
  or r.official_identity is distinct from private.registry_resignation_identity(o) then return;end if;
 if p_successor is not null and o.role='이사장' then
  if r.successor_id is null then update private.coop_registry_resignations set successor_id=p_successor,
   authority_ended_at=coalesce(authority_ended_at,clock_timestamp()) where coop_id=c and official_id=former;end if;
  select btrim(name) into successor_name from public.coop_officials where id=p_successor and coop_id=c;
  if nullif(successor_name,'') is null then raise exception 'REGISTRY_RESIGNATION_SUCCESSOR_REQUIRED' using errcode='PT409';end if;
  -- Other ERP templates still use the stored name aliases. Leave approved documents intact.
  insert into public.ref_company_info(coop_id,key,value) values(c,'chairman_name',successor_name)
  on conflict(coop_id,key) do update set value=excluded.value where public.ref_company_info.value is distinct from excluded.value;
  update public.ref_company_info set value=successor_name
   where coop_id=c and key='ceoName' and value is distinct from successor_name;
 elsif r.effective_on>as_of and r.authority_ended_at is null then return;
 end if;
 if o.status='active' then update public.coop_officials set status='resignation_pending' where coop_id=c and id=former;end if;
 if o.role='이사장' then
  perform private.registry_continue_chair_director(c,former,least(r.effective_on,as_of));
 end if;
 if p_successor is not null and r.paired_official_id is not null then
  update private.coop_registry_resignations set authority_ended_at=coalesce(authority_ended_at,clock_timestamp())
   where coop_id=c and official_id=r.paired_official_id and completed_on is null;
  perform private.registry_pause_case(c,r.paired_official_id,as_of,null);
 end if;
end $$;

create function private.registry_on_successor_active()
returns trigger language plpgsql security definer set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'Asia/Seoul')::date; previous record;
begin
 if new.role is distinct from '이사장' or new.status is distinct from 'active'
  or not coalesce(d between new.term_start_date and new.term_end_date,false)
  or coalesce(new.real_end_date,d+1)<=d
  or exists(select from private.coop_registry_resignations r where r.coop_id=new.coop_id and r.official_id=new.id and r.completed_on is null)
 then return new;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('official-workbook-coop:'||new.coop_id::text,0)) then
  raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
 for previous in select r.official_id from private.coop_registry_resignations r join public.coop_officials o
  on o.coop_id=r.coop_id and o.id=r.official_id
  where r.coop_id=new.coop_id and r.official_id<>new.id and r.completed_on is null
   and o.role='이사장' and o.status in ('active','resignation_pending') order by r.official_id
 loop
  perform private.registry_pause_case(new.coop_id,previous.official_id,d,new.id);
 end loop;
 return new;
end $$;
create trigger registry_successor_activation after insert or update of status,role,term_start_date,term_end_date,real_end_date
 on public.coop_officials for each row execute function private.registry_on_successor_active();

create function private.registry_refresh_due_officers(p_day date default null)
returns void language plpgsql security definer set search_path='' as $$
declare d date:=coalesce(p_day,(clock_timestamp() at time zone 'Asia/Seoul')::date);
 c uuid; item record; successors bigint[];
begin
 for c in select distinct coop_id from (
   select r.coop_id from private.coop_registry_resignations r join public.coop_officials o
    on o.id=r.official_id and o.coop_id=r.coop_id where r.completed_on is null
   and (o.status='active' or o.role='이사장' and r.successor_id is null)
   union all select q.coop_id from private.registry_scheduled_official_end q where q.applied_at is null and q.effective_on<=d
 ) seq order by 1 loop
  if not pg_try_advisory_xact_lock(hashtextextended('official-workbook-coop:'||c::text,0)) then continue;end if;
  for item in select r.official_id,r.effective_on,o.role,o.status from private.coop_registry_resignations r
   join public.coop_officials o on o.id=r.official_id and o.coop_id=r.coop_id
   where r.coop_id=c and r.completed_on is null and (o.status='active' or o.role='이사장' and r.successor_id is null) order by r.official_id
  loop
   begin
    successors:=case when item.role='이사장' then private.registry_current_successors(c,item.official_id,d) else '{}'::bigint[] end;
    if cardinality(successors)=1 or (item.status='active' and item.effective_on<=d) then
     perform private.registry_pause_case(c,item.official_id,d,case when cardinality(successors)=1 then successors[1] end);
    end if;
   exception when others then raise warning 'registry deferred transition could not run for officer %: %',item.official_id,sqlstate;end;
  end loop;
  for item in select * from private.registry_scheduled_official_end q where q.coop_id=c and q.applied_at is null
   and q.effective_on<=d order by q.official_id
  loop
   begin
    update public.coop_officials o set status='inactive',real_end_date=item.effective_on,end_reason=item.end_kind,
     end_note=item.reason,resignation_document_path=item.document_path,resignation_document_name=item.document_name,
     ended_by=item.approved_by,ended_at=clock_timestamp()
    where o.coop_id=c and o.id=item.official_id and o.status='active' and o.real_end_date is null
     and private.registry_resignation_identity(o)=item.official_identity;
    if found then
     update private.registry_scheduled_official_end set applied_at=clock_timestamp() where official_id=item.official_id;
     perform private.registry_case_audit(c,item.approved_by,'registry.scheduled_official_end',item.official_id,jsonb_build_object('effective_on',item.effective_on));
    end if;
   exception when others then raise warning 'registry scheduled end could not run for officer %: %',item.official_id,sqlstate;end;
  end loop;
 end loop;
end $$;

create function private.registry_guard_deferred_end()
returns trigger language plpgsql security definer set search_path='' as $$
declare q private.registry_scheduled_official_end;
begin
 select * into q from private.registry_scheduled_official_end s where s.coop_id=old.coop_id and s.official_id=old.id and s.applied_at is null;
 if q.official_id is null then if tg_op='DELETE' then return old;end if;return new;end if;
 if tg_op='DELETE' then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
 if private.registry_resignation_identity(new) is distinct from q.official_identity or new.coop_id is distinct from old.coop_id
 or (new.status is distinct from old.status and not (
  new.status='inactive' and new.real_end_date=q.effective_on and new.ended_by=q.approved_by and new.end_reason=q.end_kind
  and new.end_note=q.reason and new.resignation_document_path is not distinct from q.document_path
  and q.effective_on<=(clock_timestamp() at time zone 'Asia/Seoul')::date))
 then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
 return new;
end $$;
create trigger registry_deferred_end_guard before update or delete on public.coop_officials
 for each row execute function private.registry_guard_deferred_end();

revoke execute on function private.registry_case_audit(uuid,uuid,text,bigint,jsonb),
 private.registry_current_successors(uuid,bigint,date),private.registry_continue_chair_director(uuid,bigint,date),
 private.registry_pause_case(uuid,bigint,date,bigint),private.registry_on_successor_active(),
 private.registry_refresh_due_officers(date),private.registry_guard_deferred_end() from public,anon,authenticated;

create function private.registry_portal_waiting(c uuid,office_id bigint)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',id,'requested_effective_date',requested_effective_date,'chair_resign_scope',chair_resign_scope,
 'reason',reason,'submitted_at',submitted_at)
 from public.coop_official_resignation_requests
 where coop_id=c and official_id=office_id and status='submitted' order by submitted_at desc,id limit 1
$$;

create function private.registry_case_cancel(c uuid,r private.coop_registry_resignations,o public.coop_officials,day date)
returns void language plpgsql security definer set search_path='' as $$
declare d public.coop_officials; linked public.coop_official_resignation_requests; link_case private.coop_registry_resignations; result jsonb;
begin
 if o.role='이사장' and cardinality(private.registry_current_successors(c,o.id,day))>0 then
  raise exception 'REGISTRY_RESIGNATION_SUCCESSOR_ACTIVE' using errcode='PT409';end if;
 select * into linked from public.coop_official_resignation_requests q where q.coop_id=c and q.official_id=o.id
  and q.status='linked_registry' order by q.processed_at desc,q.id limit 1 for update;
 if r.paired_official_id is not null then
  select * into link_case from private.coop_registry_resignations z where z.coop_id=c and z.official_id=r.paired_official_id for update;
  if link_case.official_id is null or link_case.signed_at is not null or link_case.completed_on is not null or link_case.document_output_at is not null
   then raise exception 'REGISTRY_RESIGNATION_LOCKED' using errcode='PT409';end if;
  perform 1 from public.coop_officials x where x.coop_id=c and x.id=link_case.official_id and x.status in ('active','resignation_pending')
   and private.registry_resignation_identity(x)=link_case.official_identity for update;
  if not found then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
  delete from private.coop_registry_resignations where coop_id=c and official_id=link_case.official_id;
  update public.coop_officials set status='active' where coop_id=c and id=link_case.official_id and status='resignation_pending';
 end if;
 if r.continuation_created_id is not null then
  select * into d from public.coop_officials where coop_id=c and id=r.continuation_created_id for update;
  if linked.director_continuation_id is distinct from d.id or d.status is distinct from 'active' or d.real_end_date is not null
   or d.record_revision is distinct from r.continuation_created_revision
   or exists(select from public.minutes m where m.coop_id=c and d.id=any(m.signer_ids))
   or exists(select from public.doc_signatures s where s.coop_id=c and s.official_id=d.id)
   or exists(select from public.meeting_packages p where p.coop_id=c and (p.chair_official_id=d.id or d.id=any(p.attendee_official_ids) or d.id=any(p.signer_official_ids)))
   or exists(select from public.coop_official_resignation_requests q where q.coop_id=c and q.official_id=d.id)
   or exists(select from private.member_official_acting_order a where a.coop_id=c and a.official_id=d.id)
   or exists(select from private.coop_registry_resignations z where z.coop_id=c and z.official_id=d.id)
   then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
  result:=public.void_official_record(d.id,d.record_revision,'이사장 사임 등록 취소에 따른 이사 연속 기록 정리');
  if result->>'status' is distinct from 'voided' then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
 end if;
 delete from private.coop_registry_resignations where coop_id=c and official_id=o.id;
 update public.coop_officials set status='active' where coop_id=c and id=o.id and status='resignation_pending';
 if linked.id is not null then update public.coop_official_resignation_requests
  set status='submitted',processed_by=null,processed_at=null,process_note=null,director_continuation_id=null where id=linked.id;end if;
 perform private.registry_case_audit(c,auth.uid(),'registry.resignation_cancel',o.id,jsonb_build_object('effective_on',r.effective_on));
end $$;

create or replace function private.guard_pending_registry_resignation()
returns trigger language plpgsql security definer set search_path='' as $$
declare pending private.coop_registry_resignations;
begin
 if tg_op='INSERT' then
  if new.status='resignation_pending' then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409';end if;
  return new;
 end if;
 select * into pending from private.coop_registry_resignations where coop_id=old.coop_id and official_id=old.id and completed_on is null;
 if not found then
  if tg_op='DELETE' then return old;end if;
  if new.status='resignation_pending' then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409';end if;
  return new;
 end if;
 if tg_op='DELETE' then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409';end if;
 if ((old.status='active' and new.status='resignation_pending')
    or (old.status='resignation_pending' and new.status='active' and pending.effective_on>(clock_timestamp() at time zone 'Asia/Seoul')::date
     and pending.authority_ended_at is null and pending.document_output_at is null and pending.signed_at is null))
  and (to_jsonb(new)-array['status','record_revision']) is not distinct from (to_jsonb(old)-array['status','record_revision'])
 then return new;end if;
 if new.status is distinct from old.status or new.real_end_date is distinct from old.real_end_date
  or new.coop_id is distinct from old.coop_id or new.id is distinct from old.id
  or private.registry_resignation_identity(new) is distinct from pending.official_identity
 then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409';end if;
 return new;
end $$;

create function private.registry_signer_unavailable(c uuid,office_id bigint,d date)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.coop_registry_resignations r where r.coop_id=c and r.official_id=office_id
  and (r.effective_on<=d or r.authority_ended_at is not null))
  or exists(select from private.registry_scheduled_official_end e where e.coop_id=c and e.official_id=office_id and e.effective_on<=d)
$$;
revoke execute on function private.registry_portal_waiting(uuid,bigint),
 private.registry_case_cancel(uuid,private.coop_registry_resignations,public.coop_officials,date),
 private.registry_signer_unavailable(uuid,bigint,date) from public,anon,authenticated;

create function private.registry_remove_unused_continuation(c uuid,r private.coop_registry_resignations)
returns void language plpgsql security definer set search_path='' as $$
declare d public.coop_officials; result jsonb;
begin
 if r.continuation_created_id is not null then
  select * into d from public.coop_officials where coop_id=c and id=r.continuation_created_id for update;
  if not exists(select from public.coop_official_resignation_requests x where x.coop_id=c and x.official_id=r.official_id and x.status='linked_registry' and x.director_continuation_id=d.id) or d.status is distinct from 'active' or d.real_end_date is not null
   or d.record_revision is distinct from r.continuation_created_revision
   or exists(select from public.minutes m where m.coop_id=c and d.id=any(m.signer_ids))
   or exists(select from public.doc_signatures s where s.coop_id=c and s.official_id=d.id)
   or exists(select from public.meeting_packages p where p.coop_id=c and (p.chair_official_id=d.id or d.id=any(p.attendee_official_ids) or d.id=any(p.signer_official_ids)))
   or exists(select from public.coop_official_resignation_requests q where q.coop_id=c and q.official_id=d.id)
   or exists(select from private.member_official_acting_order a where a.coop_id=c and a.official_id=d.id)
   or exists(select from private.coop_registry_resignations z where z.coop_id=c and z.official_id=d.id)
   then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
  result:=public.void_official_record(d.id,d.record_revision,'이사장 사임 등록 취소에 따른 이사 연속 기록 정리');
  if result->>'status' is distinct from 'voided' then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
 end if;
  update public.coop_official_resignation_requests set director_continuation_id=null
   where coop_id=c and official_id=r.official_id and status='linked_registry';
  update private.coop_registry_resignations set continuation_created_id=null,continuation_created_revision=null
   where coop_id=c and official_id=r.official_id;
end $$;
revoke execute on function private.registry_remove_unused_continuation(uuid,private.coop_registry_resignations) from public,anon,authenticated;

create or replace function private.registry_resignation_workflow(p_action text,p_coop uuid,p_official bigint,p_revision uuid,p_values jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c uuid:=public.get_my_coop_id(); actor uuid:=auth.uid(); runtime jsonb;
  day date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
  o public.coop_officials; r private.coop_registry_resignations;
  effective date; completion date; why text; path text; filename text; object_id uuid;
  result jsonb; identity jsonb; eligible boolean; portal jsonb; successors bigint[]; blocked boolean; linked_case private.coop_registry_resignations;
begin
  if actor is null or c is null or c is distinct from p_coop or c is distinct from public.get_request_erp_coop_id()
     or private.erp_demo_is_actor() or private.service_contract_closed(c)
     or public.erp_can_access('member.admin') is distinct from true
     or private.can_manage_member_admin_for_coop(c) is distinct from true
     or not exists(select from public.coops where id=c and coalesce(is_active,true))
  then raise exception 'REGISTRY_RESIGNATION_DENIED' using errcode='42501'; end if;
  runtime:=public.get_my_erp_runtime();
  if runtime is null or runtime->>'coop_id' is distinct from c::text or runtime->'is_active'='false'::jsonb
     or runtime#>'{modules,member_admin}' is distinct from 'true'::jsonb or nullif(runtime->>'runtime_profile','') is null
     or (runtime->>'runtime_profile'='site_member' and runtime#>'{module_access,member_admin}' is distinct from 'true'::jsonb)
  then raise exception 'REGISTRY_RESIGNATION_DENIED' using errcode='42501'; end if;
  if p_action='list' then
    return jsonb_build_object('coop_id',c,'officials',coalesce((
      select jsonb_agg(jsonb_build_object('id',o1.id::text,'name',o1.name,'role',o1.role,'term_count',o1.term_count,
        'term_start_date',o1.term_start_date,'term_end_date',o1.term_end_date,'real_end_date',o1.real_end_date,
        'document_output_at',r1.document_output_at,'portal_request',private.registry_portal_waiting(c,o1.id),
        'stage',case when r1.completed_on is not null then 'completed' when r1.signed_at is not null then 'signed'
          when r1.official_id is not null then 'registered' when o1.end_reason='resignation' then 'legacy' else 'eligible' end)
        order by (r1.completed_on is not null or o1.end_reason='resignation'),o1.name,o1.id)
      from public.coop_officials o1 left join private.coop_registry_resignations r1 on r1.coop_id=c and r1.official_id=o1.id
      where o1.coop_id=c and o1.is_registered and o1.category='executive' and o1.role in ('이사장','이사','감사')
         and (r1.official_id is not null or (o1.status='active' and day between o1.term_start_date and o1.term_end_date
           and o1.real_end_date is null) or (o1.status='inactive' and o1.end_reason='resignation' and o1.real_end_date is not null))
    ),'[]'::jsonb));
  end if;
  if p_action not in ('get','register','update','cancel','lock_output','attach','complete') or p_official is null or p_official<=0
     or jsonb_typeof(p_values) is distinct from 'object' or pg_column_size(p_values)>8000
  then raise exception 'REGISTRY_RESIGNATION_INVALID' using errcode='22023'; end if;
  -- Same lock order as end_official_secure and the officer trigger: officer first.
  if p_action='get' then
    select * into o from public.coop_officials where coop_id=c and id=p_official;
  else
    perform pg_advisory_xact_lock(hashtextextended('official-workbook-coop:'||c::text,0));
    select * into o from public.coop_officials where coop_id=c and id=p_official for update;
  end if;
  if not found or o.category is distinct from 'executive' or o.is_registered is distinct from true
     or o.role not in ('이사장','이사','감사') or nullif(btrim(o.name),'') is null
  then raise exception 'REGISTRY_RESIGNATION_OFFICIAL' using errcode='PT409'; end if;
  select * into r from private.coop_registry_resignations where coop_id=c and official_id=p_official;
  identity:=private.registry_resignation_identity(o);
  portal:=private.registry_portal_waiting(c,p_official);
  successors:=case when o.role='이사장' then private.registry_current_successors(c,p_official,day) else '{}'::bigint[] end;
  blocked:=r.document_output_at is not null or r.signed_at is not null or r.completed_on is not null;
  eligible:=coalesce(o.real_end_date is null and day>=o.term_start_date
    and ((r.official_id is null and o.status='active' and day<=o.term_end_date)
      or (r.official_id is not null and o.status in ('active','resignation_pending'))),false);
  if p_action='register' and portal is not null then raise exception 'OFFICIAL_PORTAL_REQUEST_PENDING' using errcode='PT409';end if;
  if p_action in ('update','cancel') and blocked then raise exception 'REGISTRY_RESIGNATION_LOCKED' using errcode='PT409';end if;
  if p_action in ('update','cancel','lock_output') and r.official_id is null then
   raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
  if p_action in ('update','cancel') and exists(select from private.coop_registry_resignations parent where parent.coop_id=c and parent.paired_official_id=p_official) then
   raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409';end if;
  if p_action='get' then
    if p_revision is not null and (r.revision is distinct from p_revision or r.official_identity is distinct from identity
      or (r.completed_on is null and not eligible))
    then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
  elsif p_action='lock_output' and r.completed_on is not null and r.revision=p_revision and r.official_identity=identity then
    -- Older completed cases are already irrevocable; do not create a second finalization.
    if o.role='이사장' and (cardinality(successors)<>1 or successors[1]::text is distinct from p_values->>'successor_id') then
     raise exception 'REGISTRY_RESIGNATION_SUCCESSOR_REQUIRED' using errcode='PT409';end if;
  elsif p_action='complete' and r.completed_on is not null
      and r.completed_on::text=p_values->>'completed_on' then
    -- Exact completed retry: an interrupted response never makes a second entry.
    null;
  elsif p_action='attach' and r.signed_path is not null and r.signed_path=p_values->>'path'
      and r.signed_name=btrim(p_values->>'filename') then
    null;
  elsif p_action='register' and eligible and r.official_id is not null
      and r.effective_on::text=p_values->>'effective_on' and r.reason=btrim(p_values->>'reason') then
    null;
  else
    if r.revision is distinct from p_revision or r.completed_on is not null
       or not eligible or (r.official_id is not null and r.official_identity is distinct from identity)
    then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
    if p_action='register' then
      why:=btrim(coalesce(p_values->>'reason',''));
      if r.official_id is not null or length(why) not between 1 and 300 or coalesce(p_values->>'effective_on','') !~ '^\d{4}-\d{2}-\d{2}$'
      then raise exception 'REGISTRY_RESIGNATION_DRAFT' using errcode='22023'; end if;
      effective:=(p_values->>'effective_on')::date;
      if o.term_end_date is null or effective<o.term_start_date or effective>o.term_end_date
      then raise exception 'REGISTRY_RESIGNATION_DATE' using errcode='22023'; end if;
      insert into private.coop_registry_resignations(coop_id,official_id,official_identity,effective_on,reason,updated_by)
      values(c,p_official,identity,effective,why,actor)
      returning * into r;
      if cardinality(successors)>1 then raise exception 'REGISTRY_RESIGNATION_SUCCESSOR_REQUIRED' using errcode='PT409';end if;
      perform private.registry_pause_case(c,p_official,day,successors[1]);
      select * into r from private.coop_registry_resignations where coop_id=c and official_id=p_official;
    elsif p_action='update' then
      why:=btrim(coalesce(p_values->>'reason',''));
      if length(why) not between 1 and 300 or coalesce(p_values->>'effective_on','') !~ '^\d{4}-\d{2}-\d{2}$'
       then raise exception 'REGISTRY_RESIGNATION_DRAFT' using errcode='22023';end if;
      effective:=(p_values->>'effective_on')::date;
      if not coalesce(effective between o.term_start_date and o.term_end_date,false) then
       raise exception 'REGISTRY_RESIGNATION_DATE' using errcode='22023';end if;
      if effective>day and o.status='resignation_pending' and r.successor_id is null
       and cardinality(successors)=0 then perform private.registry_remove_unused_continuation(c,r);end if;
      if r.paired_official_id is not null then
       select * into linked_case from private.coop_registry_resignations where coop_id=c and official_id=r.paired_official_id for update;
       if linked_case.official_id is null or linked_case.document_output_at is not null or linked_case.signed_at is not null or linked_case.completed_on is not null then
        raise exception 'REGISTRY_RESIGNATION_LOCKED' using errcode='PT409';end if;
       perform 1 from public.coop_officials d where d.coop_id=c and d.id=r.paired_official_id
        and effective between d.term_start_date and d.term_end_date for update;
       if not found then raise exception 'REGISTRY_RESIGNATION_DATE' using errcode='22023';end if;
       update private.coop_registry_resignations set effective_on=effective,reason=why,revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor,
        authority_ended_at=case when effective>day and r.successor_id is null and cardinality(successors)=0 then null else authority_ended_at end
        where coop_id=c and official_id=r.paired_official_id;
       if effective>day and r.successor_id is null and cardinality(successors)=0 then
        update public.coop_officials set status='active' where coop_id=c and id=r.paired_official_id and status='resignation_pending';
       else perform private.registry_pause_case(c,r.paired_official_id,day,null);end if;
      end if;
      update private.coop_registry_resignations set effective_on=effective,reason=why,revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor,
       authority_ended_at=case when effective>day and successor_id is null and cardinality(successors)=0 then null else authority_ended_at end
       where coop_id=c and official_id=p_official returning * into r;
      if effective>day and r.authority_ended_at is null and cardinality(successors)=0 then
       update public.coop_officials set status='active' where coop_id=c and id=p_official and status='resignation_pending';
      else perform private.registry_pause_case(c,p_official,day,case when cardinality(successors)=1 then successors[1] end);end if;
      select * into r from private.coop_registry_resignations where coop_id=c and official_id=p_official;
      perform private.registry_case_audit(c,actor,'registry.resignation_update',p_official,jsonb_build_object('effective_on',effective));
    elsif p_action='cancel' then
      perform private.registry_case_cancel(c,r,o,day);
      r:=null;blocked:=false;portal:=private.registry_portal_waiting(c,p_official);
    elsif p_action='lock_output' then
      if o.role='이사장' and (cardinality(successors)<>1 or successors[1]::text is distinct from p_values->>'successor_id')
       then raise exception 'REGISTRY_RESIGNATION_SUCCESSOR_REQUIRED' using errcode='PT409';end if;
      if r.document_output_at is null then
       update private.coop_registry_resignations set document_output_at=clock_timestamp(),document_output_by=actor
        where coop_id=c and official_id=p_official returning * into r;
       if r.paired_official_id is not null then
        update private.coop_registry_resignations set document_output_at=coalesce(document_output_at,r.document_output_at),
         document_output_by=coalesce(document_output_by,actor) where coop_id=c and official_id=r.paired_official_id;
       end if;
       perform private.registry_case_audit(c,actor,'registry.resignation_output',p_official,jsonb_build_object('revision',r.revision));
      end if;
    elsif p_action='attach' then
      path:=p_values->>'path'; filename:=btrim(coalesce(p_values->>'filename',''));
      if r.official_id is null or r.signed_at is not null or length(filename) not between 1 and 255
         or not coalesce(path ~ ('^'||c::text||'/resignations/'||p_official::text||'/registry-[0-9a-f-]{36}\.(pdf|png|jpg)$'),false)
      then raise exception 'REGISTRY_RESIGNATION_DOCUMENT' using errcode='22023'; end if;
      select s.id into object_id from storage.objects s where s.bucket_id='official-documents' and s.name=path and s.owner_id=actor::text
        and (s.metadata->>'size') ~ '^[0-9]{1,8}$' and (s.metadata->>'size')::numeric between 1 and 10485760
        and s.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png') for key share;
      if not found then raise exception 'REGISTRY_RESIGNATION_DOCUMENT' using errcode='PT409'; end if;
      update private.coop_registry_resignations set signed_path=path,signed_name=filename,signed_object_id=object_id,
        signed_at=clock_timestamp(),signed_by=actor,revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor
      where coop_id=c and official_id=p_official returning * into r;
    elsif p_action='complete' then
      if r.signed_at is null or coalesce(p_values->>'completed_on','') !~ '^\d{4}-\d{2}-\d{2}$'
      then raise exception 'REGISTRY_RESIGNATION_COMPLETION' using errcode='22023'; end if;
      completion:=(p_values->>'completed_on')::date;
      if completion<r.effective_on or completion>day
      then raise exception 'REGISTRY_RESIGNATION_COMPLETION_DATE' using errcode='22023'; end if;
      perform 1 from storage.objects s where s.bucket_id='official-documents' and s.name=r.signed_path
        and s.id=r.signed_object_id for key share;
      if not found then raise exception 'REGISTRY_RESIGNATION_DOCUMENT' using errcode='PT409'; end if;
      update private.coop_registry_resignations set completed_on=completion,completed_at=clock_timestamp(),completed_by=actor,
        revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor
      where coop_id=c and official_id=p_official returning * into r;
      result:=public.end_official_secure(p_official,'resignation',r.effective_on,r.reason,r.signed_path,r.signed_name);
      if result->'changed' is distinct from 'true'::jsonb then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
    end if;
  end if;
  return jsonb_build_object('coop_id',c,'official_id',p_official::text,'name',o.name,'role',o.role,
    'term_count',o.term_count,'term_start_date',o.term_start_date,'term_end_date',o.term_end_date,
    'legacy',r.official_id is null and o.status='inactive' and o.end_reason='resignation',
    'real_end_date',o.real_end_date,'eligible',eligible,'revision',r.revision,'effective_on',r.effective_on,
    'reason',r.reason,'signed_at',r.signed_at,'signed_name',r.signed_name,'completed_on',r.completed_on,
    'officer_status',(select status from public.coop_officials where coop_id=c and id=p_official),
    'document_output_at',r.document_output_at,'authority_ended_at',r.authority_ended_at,
    'successor_required',o.role='이사장' and cardinality(successors)<>1,
    'successor_id',case when cardinality(successors)=1 then successors[1]::text end,
    'cancel_blocked',o.role='이사장' and cardinality(successors)>0,
    'portal_request',portal,
    'chair_scope',(select q.chair_resign_scope from public.coop_official_resignation_requests q
      where q.coop_id=c and q.official_id=p_official and q.status='linked_registry' order by q.processed_at desc,q.id limit 1));
end $$;

create or replace function private.guard_new_registry_resigned_signers()
returns trigger language plpgsql security definer set search_path='' as $$
declare ids bigint[]; day date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
begin
  if new.requires_sign is not true or coalesce(cardinality(new.signer_ids),0)=0 then return new; end if;
  if tg_op='INSERT' then ids:=new.signer_ids;
  elsif old.requires_sign is not true or old.coop_id is distinct from new.coop_id
    or (new.status='OPEN' and old.status is distinct from 'OPEN')
    or (new.status='PUBLISHED' and coalesce(old.status,'') not in ('OPEN','PUBLISHED'))
  then ids:=new.signer_ids;
  else
    ids:=array(select i from unnest(new.signer_ids) i where not (i=any(coalesce(old.signer_ids,'{}'::bigint[]))));
  end if;
  if cardinality(ids)=0 then return new; end if;
  perform 1 from public.coop_officials where coop_id=new.coop_id and id=any(ids) order by id for key share;
  if exists(select from unnest(ids) as x(official_id) where private.registry_signer_unavailable(new.coop_id,x.official_id,day))
  then raise exception 'REGISTRY_RESIGNATION_SIGNER_INELIGIBLE' using errcode='PT409'; end if;
  return new;
end $$;
create or replace function private.guard_registry_resigned_signature_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.official_id is null then return new; end if;
  perform 1 from public.coop_officials where coop_id=new.coop_id and id=new.official_id for key share;
  if private.registry_signer_unavailable(new.coop_id,new.official_id,(clock_timestamp() at time zone 'Asia/Seoul')::date)
  then raise exception 'REGISTRY_RESIGNATION_SIGNER_INELIGIBLE' using errcode='PT409'; end if;
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.end_official_secure(p_official_id bigint, p_end_reason text, p_real_end_date date, p_end_note text, p_resignation_document_path text DEFAULT NULL::text, p_resignation_document_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'storage'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_coop_id uuid := public.get_my_coop_id();
  v_official public.coop_officials%rowtype;
  v_expected_reason text;
  v_end_note text := nullif(btrim(coalesce(p_end_note, '')), '');
  v_document_path text := nullif(btrim(coalesce(p_resignation_document_path, '')), '');
  v_document_name text := nullif(btrim(coalesce(p_resignation_document_name, '')), '');
  v_document_prefix text;
  v_document_required boolean := false;
  v_actor_emp_id text;
  v_actor_name text;
  v_registry_apply boolean:=false;
begin
  if v_actor is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if v_coop_id is null or not public.erp_can_access('member.admin') then
    raise exception 'OFFICIAL_END_FORBIDDEN';
  end if;
  if p_official_id is null then
    raise exception 'OFFICIAL_ID_REQUIRED';
  end if;
  if p_real_end_date is null then
    raise exception 'OFFICIAL_END_DATE_REQUIRED';
  end if;
  if v_end_note is null then
    raise exception 'OFFICIAL_END_NOTE_REQUIRED';
  end if;
  if char_length(v_end_note) > 2000 then
    raise exception 'OFFICIAL_END_NOTE_TOO_LONG';
  end if;
  if v_document_name is not null and char_length(v_document_name) > 255 then
    raise exception 'OFFICIAL_DOCUMENT_NAME_TOO_LONG';
  end if;

  select o.*
    into v_official
    from public.coop_officials as o
   where o.id = p_official_id
     and o.coop_id = v_coop_id
   for update;

  if not found then
    raise exception 'OFFICIAL_NOT_FOUND';
  end if;

  if v_official.status = 'voided' then
    raise exception '이미 오기로 삭제된 임원 기록입니다.' using errcode='PT409';
  end if;
  -- Only the case completion transaction can authorize a pending end.
  if v_official.status='resignation_pending' then
    select exists(select from private.coop_registry_resignations x
      where x.coop_id=v_coop_id and x.official_id=v_official.id and x.completed_on is not null
        and x.completed_by=v_actor and x.effective_on=p_real_end_date and x.reason=v_end_note
        and x.signed_path=v_document_path and x.signed_name=v_document_name
        and x.official_identity=private.registry_resignation_identity(v_official))
    into v_registry_apply;
    if not v_registry_apply then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409'; end if;
  end if;
  if coalesce(v_official.status, 'active') <> 'active' and not v_registry_apply then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'official_id', v_official.id,
      'status', v_official.status,
      'end_reason', v_official.end_reason,
      'real_end_date', v_official.real_end_date
    );
  end if;

  v_expected_reason := case
    when v_official.category = 'executive' then 'resignation'
    else 'early_end'
  end;

  if nullif(btrim(coalesce(p_end_reason, '')), '') is distinct from v_expected_reason then
    raise exception 'OFFICIAL_END_REASON_MISMATCH';
  end if;
  if p_real_end_date < v_official.term_start_date then
    raise exception 'OFFICIAL_END_DATE_BEFORE_TERM';
  end if;

  v_document_required := (
    v_official.category = 'executive'
    and coalesce(v_official.is_registered, false) = true
  );
  v_document_prefix := v_coop_id::text || '/resignations/' || v_official.id::text || '/';

  if v_document_required and v_document_path is null then
    raise exception 'REGISTERED_OFFICIAL_RESIGNATION_DOCUMENT_REQUIRED';
  end if;

  if v_document_path is not null then
    if left(v_document_path, char_length(v_document_prefix)) <> v_document_prefix
       or position('..' in v_document_path) > 0 then
      raise exception 'OFFICIAL_DOCUMENT_PATH_INVALID';
    end if;
    if v_document_name is null then
      raise exception 'OFFICIAL_DOCUMENT_NAME_REQUIRED';
    end if;
    if not exists (
      select 1
        from storage.objects as so
       where so.bucket_id = 'official-documents'
         and so.name = v_document_path
    ) then
      raise exception 'OFFICIAL_DOCUMENT_NOT_FOUND';
    end if;
  elsif v_document_name is not null then
    raise exception 'OFFICIAL_DOCUMENT_PATH_REQUIRED';
  end if;

  if p_real_end_date > (clock_timestamp() at time zone 'Asia/Seoul')::date then
    if v_document_required or not coalesce(p_real_end_date<=v_official.term_end_date,false)
      or v_coop_id is distinct from public.get_request_erp_coop_id()
      or not exists(select from public.coop_official_resignation_requests r where r.coop_id=v_coop_id
       and r.official_id=v_official.id and r.status='applied' and r.processed_by=v_actor
       and r.document_path=v_document_path and r.reason=v_end_note)
    then raise exception 'OFFICIAL_END_DATE_IN_FUTURE';end if;
    insert into private.registry_scheduled_official_end(coop_id,official_id,official_identity,effective_on,reason,end_kind,
     document_path,document_name,approved_by)
     values(v_coop_id,v_official.id,private.registry_resignation_identity(v_official),p_real_end_date,v_end_note,v_expected_reason,
      v_document_path,v_document_name,v_actor);
    return jsonb_build_object('ok',true,'changed',true,'official_id',v_official.id,'status','scheduled','real_end_date',p_real_end_date);
  end if;

  update public.coop_officials
     set status = 'inactive',
         real_end_date = p_real_end_date,
         end_reason = v_expected_reason,
         end_note = v_end_note,
         resignation_document_path = v_document_path,
         resignation_document_name = v_document_name,
         ended_at = clock_timestamp(),
         ended_by = v_actor
   where id = v_official.id
     and coop_id = v_coop_id
     and (coalesce(status, 'active') = 'active' or (v_registry_apply and status='resignation_pending'));

  if not found then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'official_id', v_official.id,
      'status', 'inactive'
    );
  end if;

  select re.emp_id, re.emp_name
    into v_actor_emp_id, v_actor_name
    from public.ref_employees as re
   where re.coop_id = v_coop_id
     and re.auth_user_id = v_actor
   order by re.emp_id asc
   limit 1;

  insert into public.erp_audit_logs (
    coop_id,
    actor_emp_id,
    actor_name,
    action,
    entity_type,
    entity_id,
    summary,
    detail
  )
  values (
    v_coop_id,
    v_actor_emp_id,
    v_actor_name,
    case when v_expected_reason = 'resignation' then 'officials.resign' else 'officials.early_end' end,
    'coop_officials',
    v_official.id::text,
    coalesce(v_official.name, v_official.member_id, '-') || ' ' || v_official.role ||
      case when v_expected_reason = 'resignation' then ' 사임' else ' 중도 종료' end,
    jsonb_build_object(
      'member_id', v_official.member_id,
      'role', v_official.role,
      'category', v_official.category,
      'is_registered', coalesce(v_official.is_registered, false),
      'real_end_date', p_real_end_date,
      'end_reason', v_expected_reason,
      'end_note', v_end_note,
      'resignation_document_name', v_document_name,
      'has_resignation_document', v_document_path is not null
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'official_id', v_official.id,
    'status', 'inactive',
    'end_reason', v_expected_reason,
    'real_end_date', p_real_end_date,
    'document_required', v_document_required,
    'has_document', v_document_path is not null
  );
end;
$function$;

create or replace function public.erp_process_official_resignation_request(p_coop uuid,p_request_id uuid,p_action text,p_effective date,p_rejection text)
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
  if not coalesce(p_effective between o.term_start_date and o.term_end_date,false)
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
 if p_action='link' and r.chair_resign_scope='chair_only' then
  select director_continuation_id into kept from public.coop_official_resignation_requests where id=r.id;
 elsif p_action in ('link','apply') and r.chair_resign_scope is not null then
  select id into kept from public.coop_officials
   where coop_id=p_coop and member_id=o.member_id and role='이사' and status='active' and real_end_date is null
   order by id limit 1 for update;
  if r.chair_resign_scope='chair_only' and kept is null and p_effective<=day then
   if o.term_end_date<day then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
   insert into public.coop_officials(coop_id,member_id,category,role,term_start_date,term_end_date,term_count,name,is_registered,record_origin,status)
   values(p_coop,o.member_id,'executive','이사',p_effective,o.term_end_date,1,o.name,o.is_registered,'manual','active') returning id into kept;
  elsif r.chair_resign_scope='chair_and_director' and kept is not null then
   -- Rare coops keep the two roles as distinct rows: close both, then independently require
   -- the original paper on each registered case. Never silently leave an active director.
   if p_action='link' and exists(select from public.coop_officials where id=kept and is_registered) then
    result:=public.erp_registry_resignation('register',p_coop,kept,null,jsonb_build_object('effective_on',p_effective,'reason',r.reason));
    if result->>'revision' is null then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
    update private.coop_registry_resignations set paired_official_id=kept where coop_id=p_coop and official_id=o.id;
    if exists(select from private.coop_registry_resignations z where z.coop_id=p_coop and z.official_id=o.id and z.authority_ended_at is not null) then
     update private.coop_registry_resignations set authority_ended_at=clock_timestamp() where coop_id=p_coop and official_id=kept;
     perform private.registry_pause_case(p_coop,kept,day,null);
    end if;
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

create function private.registry_deny_duplicate_portal_schedule()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='submitted' and (
  exists(select from private.coop_registry_resignations r where r.coop_id=new.coop_id and r.official_id=new.official_id and r.completed_on is null)
  or exists(select from private.registry_scheduled_official_end d where d.coop_id=new.coop_id and d.official_id=new.official_id and d.applied_at is null)
 ) then raise exception 'OFFICIAL_PORTAL_CHANGED' using errcode='PT409';end if;
 return new;
end $$;
create trigger registry_duplicate_portal_schedule before insert on public.coop_official_resignation_requests
 for each row execute function private.registry_deny_duplicate_portal_schedule();
revoke execute on function private.registry_deny_duplicate_portal_schedule() from public,anon,authenticated;

create function private.registry_source_continuation_ids(c uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if private.member_official_admin(c) is distinct from true then raise exception 'REGISTRY_RESIGNATION_DENIED' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(distinct q.director_continuation_id::text),'[]'::jsonb)
  from public.coop_official_resignation_requests q join private.coop_registry_resignations r
   on r.coop_id=q.coop_id and r.official_id=q.official_id
  where q.coop_id=c and q.chair_resign_scope='chair_only' and q.status='linked_registry' and q.director_continuation_id is not null);
end $$;
revoke execute on function private.registry_source_continuation_ids(uuid) from public,anon,authenticated;
grant execute on function private.registry_source_continuation_ids(uuid) to authenticated;
create function public.erp_registry_source_continuation_ids(p_coop uuid)
returns jsonb language sql security invoker set search_path='' as $$select private.registry_source_continuation_ids(p_coop)$$;
revoke execute on function public.erp_registry_source_continuation_ids(uuid) from public,anon;
grant execute on function public.erp_registry_source_continuation_ids(uuid) to authenticated;

do $$begin
 if exists(select from pg_extension where extname='pg_cron') then
  perform cron.schedule('registry-official-effective-date-kst','* * * * *','select private.registry_refresh_due_officers()');
 end if;
end $$;
notify pgrst,'reload schema';
commit;
