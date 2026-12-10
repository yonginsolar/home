set local lock_timeout='4s';
set local statement_timeout='30s';

do $preflight$
begin
  if md5(pg_get_functiondef('private.sync_rejoin_date_from_capital()'::regprocedure)) <> '68272128019202b2f12b2e3b72f42121'
    or md5(pg_get_functiondef('private.sync_member_membership_term()'::regprocedure)) <> '42be4e1510e95980b732ebef2f49a879'
    or md5(pg_get_functiondef('public.issue_contribution_certificate(text,numeric)'::regprocedure)) <> '45e0871aacaddcf99485450098525eeb'
  then raise exception 'ERP_REJOIN_CERTIFICATE_BASE_CHANGED'; end if;
end
$preflight$;

-- No existing admissions, ledger rows, terms, certificates, or deliveries are
-- mutated by the migration. The source row and open term may be voided only
-- together in the dedicated operation; the evidence is retained privately.
create table private.erp_rejoin_capital_requests(
  coop_id uuid not null, actor_uid uuid not null, request_id uuid not null,
  member_uid uuid not null, capital_id bigint not null, fingerprint text,
  operation text check(operation in ('correct','cancel')),
  applying_xid xid8, before_record jsonb, reason text,
  result jsonb not null, created_at timestamptz not null default now(),
  primary key(coop_id,actor_uid,request_id)
);
alter table private.erp_rejoin_capital_requests enable row level security;
revoke all on private.erp_rejoin_capital_requests from public,anon,authenticated,service_role;
create index erp_rejoin_capital_applying_idx on private.erp_rejoin_capital_requests(coop_id,capital_id,applying_xid)
  where applying_xid is not null;
create index erp_rejoin_capital_cancellations_idx on private.erp_rejoin_capital_requests(coop_id,member_uid)
  where operation='cancel' and result->>'state'='saved';

create function private.rejoin_capital_basis_id(r public.ref_members)
returns bigint language plpgsql stable security definer set search_path=''
as $$
declare basis bigint;
begin
  select a.previous_term into basis from private.member_admission_capital a
   where a.coop_id=r.coop_id and a.capital_id=r.id and a.previous_term>0 limit 1;
  if found then return basis; end if;

  -- Historic rows without an explicit source link cannot safely be paired by
  -- date alone. Protect plausible same-day sources without selecting one.
  if r.amount>0 and r.deposit_date is not null and exists(
    select 1 from public.coop_members m
    join public.coop_membership_terms t on t.coop_id=m.coop_id and t.member_profile_id=m.id
    join public.coop_membership_terms prev on prev.coop_id=t.coop_id and prev.member_profile_id=t.member_profile_id
      and prev.term_number=t.term_number-1 and prev.ended_at is not null
    where m.coop_id=r.coop_id and m.member_id=r.member_id and t.joined_at=r.deposit_date
      and not exists(select 1 from private.member_admission_capital a
        where (a.coop_id,a.member_uid,a.previous_term)=(m.coop_id,m.id,prev.id))
  ) then return -1; end if;
  return null;
end
$$;

create function private.guard_rejoin_capital_source()
returns trigger language plpgsql security definer set search_path=''
as $$
declare basis bigint; held uuid;
begin
  if tg_op='UPDATE' and new.coop_id is not distinct from old.coop_id and new.id=old.id
     and new.member_id is not distinct from old.member_id and new.deposit_date is not distinct from old.deposit_date
     and new.amount is not distinct from old.amount and new.note is not distinct from old.note
     and new.depositor is not distinct from old.depositor
     and (new.status is not distinct from old.status or old.status in ('완료','전표완료') and new.status in ('완료','전표완료'))
  then return new; end if;
  basis:=private.rejoin_capital_basis_id(old);
  if basis is not null then
    -- Same member-first lock order as admission. A row-first legacy writer
    -- must fail promptly rather than wait while holding the source row.
    select m.id into held from public.coop_members m
      where m.coop_id=old.coop_id and m.member_id=old.member_id for update nowait;
    if held is null or not exists(
      select 1 from private.erp_rejoin_capital_requests a
      where a.coop_id=old.coop_id and a.capital_id=old.id and a.member_uid=held
        and a.applying_xid=pg_current_xact_id_if_assigned()
        and a.actor_uid=(select auth.uid())
        and a.operation=case when tg_op='DELETE' then 'cancel' else 'correct' end
    ) then raise exception 'REJOIN_CAPITAL_USE_CORRECTION_OR_CANCEL' using errcode='PT409';end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end
$$;
create trigger a2_rejoin_capital_source_guard before delete or update on public.ref_members
  for each row execute function private.guard_rejoin_capital_source();

-- Generic profile edits must not reopen a cancelled term without a new
-- confirmed deposit, or make an active linked term diverge from its ledger.
create function private.guard_rejoin_profile_basis()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  was_active boolean:=coalesce(old.status,'') in ('정상','active','normal');
  prev_id bigint; expected_date date;
begin
  if coalesce(new.status,'') not in ('정상','active','normal')
     or (was_active and new.join_date is not distinct from old.join_date) then return new; end if;
  select t.id into prev_id from public.coop_membership_terms t
    where (t.coop_id,t.member_profile_id)=(old.coop_id,old.id) and t.ended_at is not null
    order by t.term_number desc limit 1;
  if prev_id is null then return new; end if;
  select r.deposit_date into expected_date
    from private.member_admission_capital a join public.ref_members r on (r.coop_id,r.id)=(a.coop_id,a.capital_id)
    where (a.coop_id,a.member_uid,a.previous_term)=(old.coop_id,old.id,prev_id)
      and r.member_id=old.member_id and r.amount>0 and r.status in ('완료','전표완료');
  if expected_date is not null then
    if new.join_date is distinct from expected_date then
      raise exception 'REJOIN_PROFILE_DATE_FOLLOWS_DEPOSIT' using errcode='PT409';
    end if;
  elsif not was_active and exists(
    select from private.erp_rejoin_capital_requests q where (q.coop_id,q.member_uid)=(old.coop_id,old.id)
      and q.operation='cancel' and q.result->>'state'='saved'
  ) then raise exception 'REJOIN_PROFILE_NEEDS_NEW_DEPOSIT' using errcode='PT409';
  end if;
  return new;
end
$$;
create trigger a2_rejoin_profile_basis_guard before update of status,join_date on public.coop_members
  for each row when (old.status is distinct from new.status or old.join_date is distinct from new.join_date)
  execute function private.guard_rejoin_profile_basis();

create function private.get_rejoin_capital_control(p_member uuid,p_capital bigint)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare c uuid:=(select public.get_my_coop_id()); r public.ref_members%rowtype; basis bigint;
  m uuid; former_no int; term_relation text;
begin
  perform private.capital_import_scope(c);
  if (select private.erp_demo_is_actor()) then raise exception 'REJOIN_CAPITAL_FORBIDDEN' using errcode='42501'; end if;
  select p.id into m from public.coop_members p where p.coop_id=c and p.id=p_member;
  if m is null or p_capital is null or p_capital<=0 then
    raise exception 'REJOIN_CAPITAL_NOT_FOUND' using errcode='42501';
  end if;
  select z.* into r from public.ref_members z join public.coop_members p
    on p.coop_id=z.coop_id and p.member_id=z.member_id
    where (p.coop_id,p.id,z.id)=(c,m,p_capital);
  if not found then return jsonb_build_object('kind','missing');end if;
  basis:=private.rejoin_capital_basis_id(r);
  if basis is null then return jsonb_build_object('kind','ordinary');end if;
  if basis<0 then return jsonb_build_object('kind','review');end if;
  select t.term_number into former_no from public.coop_membership_terms t
    where (t.coop_id,t.member_profile_id,t.id)=(c,m,basis) and t.ended_at is not null;
  select case when p.status='승인대기' and not exists(
      select from public.coop_membership_terms t where (t.coop_id,t.member_profile_id)=(c,m) and t.term_number>former_no
    ) then 'pending' when p.status in ('정상','active','normal') and exists(
      select from public.coop_membership_terms t where (t.coop_id,t.member_profile_id,t.term_number)=(c,m,former_no+1)
        and t.ended_at is null and t.joined_at=r.deposit_date
    ) then 'active' else 'archived' end into term_relation from public.coop_members p where p.id=m and p.coop_id=c;
  return jsonb_build_object('kind','linked','term',term_relation,'posted',r.status is distinct from '완료'
    or coalesce(r.note,'') like '%[전표완료]%');
end
$$;

create function public.erp_get_rejoin_capital_control(p_member uuid,p_capital bigint)
returns jsonb language sql stable security invoker set search_path=''
as $$ select private.get_rejoin_capital_control(p_member,p_capital); $$;

create function private.rejoin_capital_request(p_action text,p_coop uuid,p_member uuid,p_capital bigint,p_request uuid,
  p_expected jsonb,p_values jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  c uuid:=(select public.get_my_coop_id()); actor uuid:=(select auth.uid());
  m public.coop_members%rowtype; r public.ref_members%rowtype;
  prev public.coop_membership_terms%rowtype; open_term public.coop_membership_terms%rowtype;
  hold private.erp_rejoin_capital_requests%rowtype; prior_id bigint; app_id bigint;
  request_lock bigint; balance_lock bigint; h text; reason text; new_date date; new_amount bigint;
  expected jsonb; response jsonb; total numeric; linked_ids bigint[];
begin
  perform private.capital_import_scope(c);
  if (select private.erp_demo_is_actor()) or c is distinct from p_coop or actor is null or p_member is null or p_capital is null or p_capital<=0
     or p_request is null or p_action is null or p_action not in ('result','correct','cancel')
     or not exists(select from public.coop_members x where (x.coop_id,x.id)=(c,p_member))
  then raise exception 'REJOIN_CAPITAL_FORBIDDEN' using errcode='42501';end if;
  request_lock:=hashtextextended(c::text||':'||actor::text||':rejoin-capital:'||p_request::text,0);
  if p_action='result' then
    if not pg_try_advisory_xact_lock(request_lock) then return jsonb_build_object('state','processing');end if;
  else perform pg_advisory_xact_lock(request_lock);end if;
  if p_action<>'result' then
    h:=encode(sha256(convert_to(jsonb_build_array(p_action,p_member,p_capital,p_expected,p_values)::text,'UTF8')),'hex');
  end if;
  select a.* into hold from private.erp_rejoin_capital_requests a
    where (a.coop_id,a.actor_uid,a.request_id)=(c,actor,p_request);
  if found then
    if (hold.member_uid,hold.capital_id) is distinct from (p_member,p_capital)
       or (p_action<>'result' and hold.fingerprint is not null and hold.fingerprint<>h)
    then raise exception 'REJOIN_CAPITAL_REQUEST_MISMATCH' using errcode='PT409';end if;
    return hold.result;
  end if;
  if p_action='result' then
    response:=jsonb_build_object('state','not_received');
    insert into private.erp_rejoin_capital_requests(coop_id,actor_uid,request_id,member_uid,capital_id,result)
      values(c,actor,p_request,p_member,p_capital,response);
    return response;
  end if;

  if jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(p_values->'reason') is distinct from 'string'
  then raise exception 'REJOIN_CAPITAL_REASON_REQUIRED' using errcode='22023';end if;
  reason:=btrim(p_values->>'reason');
  if char_length(reason) not between 1 and 300 then raise exception 'REJOIN_CAPITAL_REASON_REQUIRED' using errcode='22023';end if;
  if (p_action='cancel' and p_values-'reason'<>'{}'::jsonb)
    or (p_action='correct' and exists(select from jsonb_object_keys(p_values) k where k not in ('amount','date','note','depositor','reason')))
  then raise exception 'REJOIN_CAPITAL_INVALID' using errcode='22023';end if;

  select * into m from public.coop_members x where (x.coop_id,x.id)=(c,p_member) for update;
  if not found then raise exception 'REJOIN_CAPITAL_FORBIDDEN' using errcode='42501';end if;
  balance_lock:=hashtextextended('erp-member-capital-balance|'||c::text||'|'||m.member_id,0);
  if not pg_try_advisory_xact_lock(balance_lock) then raise exception 'REJOIN_CAPITAL_BUSY' using errcode='55P03';end if;
  select * into r from public.ref_members z where (z.coop_id,z.member_id,z.id)=(c,m.member_id,p_capital) for update;
  if not found then raise exception 'REJOIN_CAPITAL_CHANGED' using errcode='PT409';end if;
  expected:=jsonb_build_object('amount',r.amount,'date',r.deposit_date,'note',r.note,'depositor',r.depositor,'status',r.status);
  if expected is distinct from p_expected then
    return jsonb_build_object('state','conflict','current',expected);
  end if;
  select a.previous_term into prior_id from private.member_admission_capital a
    where (a.coop_id,a.member_uid,a.capital_id)=(c,p_member,p_capital) and a.previous_term>0 for update;
  if not found then raise exception 'REJOIN_CAPITAL_BASIS_UNVERIFIED' using errcode='PT409';end if;
  select * into prev from public.coop_membership_terms t
    where (t.coop_id,t.member_profile_id,t.id)=(c,p_member,prior_id) and t.ended_at is not null;
  if not found then raise exception 'REJOIN_CAPITAL_BASIS_UNVERIFIED' using errcode='PT409';end if;
  select * into open_term from public.coop_membership_terms t
    where (t.coop_id,t.member_profile_id,t.term_number)=(c,p_member,prev.term_number+1) and t.ended_at is null for update;
  if (open_term.id is not null and (m.status not in ('정상','active','normal')
          or open_term.joined_at is distinct from r.deposit_date or m.join_date is distinct from r.deposit_date))
    or (open_term.id is null and (m.status is distinct from '승인대기' or exists(select from public.coop_membership_terms t
         where (t.coop_id,t.member_profile_id)=(c,p_member) and t.term_number>prev.term_number)))
  then raise exception 'REJOIN_CAPITAL_ARCHIVED' using errcode='PT409';end if;

  if r.status is distinct from '완료' or coalesce(r.note,'') like '%[전표완료]%'
     or exists(select from private.member_extra_capital_payment_links a where (a.coop_id,a.payment_id)=(c,p_capital))
     or exists(select from public.coop_member_withdrawals a where (a.coop_id,a.refund_ref_member_id)=(c,p_capital))
  then raise exception 'REJOIN_CAPITAL_POSTED_OR_LINKED' using errcode='PT409';end if;
  perform public.assert_accounting_source_period_open(c,r.deposit_date,'출자금 원장');
  select array_agg(s.id) into linked_ids from (
    select n.id from public.member_notification_deliveries n
    where n.coop_id=c and n.source_table='ref_members' and n.source_id=p_capital::text
      and n.channel='kakao_alimtalk' and n.event_type in ('capital_membership_complete','capital_reflection')
    order by n.id for update
  ) s;
  if p_action='cancel' then
    select a.id into app_id from public.coop_applications a
      where a.coop_id=c and a.member_uid=p_member and a.type='rejoin' and a.status='approved'
        and (a.updated_at at time zone 'Asia/Seoul')::date>=prev.ended_at
        and (open_term.source_application_id is null or a.id=open_term.source_application_id)
      order by a.created_at desc,a.id desc limit 1 for update;
    if app_id is null then raise exception 'REJOIN_CAPITAL_BASIS_UNVERIFIED' using errcode='PT409';end if;
    if exists(select from public.member_notification_deliveries n where n.id=any(linked_ids)
       and (n.status not in ('deferred','skipped') or n.attempt_count>0))
      or exists(select from public.ref_members z where (z.coop_id,z.member_id)=(c,m.member_id) and z.id<>p_capital
          and (z.deposit_date>prev.ended_at or z.deposit_date=prev.ended_at and z.amount>0 and z.id>p_capital))
      or exists(select from public.coop_applications a where (a.coop_id,a.member_uid)=(c,p_member) and a.id>app_id
         and a.status in ('pending','approved'))
      or (open_term.id is not null and (
        exists(select from public.coop_certificates q where (q.coop_id,q.member_id)=(c,m.member_id) and q.created_at>=open_term.created_at)
        or exists(select from public.coop_dividend_batch_items q where (q.coop_id,q.member_uuid)=(c,p_member) and q.created_at>=open_term.created_at)
        or exists(select from public.coop_officials q where (q.coop_id,q.member_id)=(c,m.member_id) and q.created_at>=open_term.created_at)
        or exists(select from public.election_voters q where (q.coop_id,q.member_uuid)=(c,p_member) and q.created_at>=open_term.created_at)))
    then raise exception 'REJOIN_CAPITAL_ALREADY_USED' using errcode='PT409';end if;
  else
    if jsonb_typeof(p_values->'amount') is distinct from 'number' or (p_values->>'amount') !~ '^[0-9]+$'
       or jsonb_typeof(p_values->'date') is distinct from 'string' or (p_values->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (p_values->'note' is not null and jsonb_typeof(p_values->'note') not in ('string','null'))
       or (p_values->'depositor' is not null and jsonb_typeof(p_values->'depositor') not in ('string','null'))
    then raise exception 'REJOIN_CAPITAL_INVALID' using errcode='22023';end if;
    new_amount:=(p_values->>'amount')::bigint;
    new_date:=(p_values->>'date')::date;
    if new_amount<=0 or new_amount>9007199254740991 or new_date<prev.ended_at or new_date>(now() at time zone 'Asia/Seoul')::date
    then raise exception 'REJOIN_CAPITAL_INVALID' using errcode='22023';end if;
    if coalesce(p_values->>'note','') like '%[전표완료]%' then raise exception 'REJOIN_CAPITAL_INVALID' using errcode='22023';end if;
    if exists(select from public.member_notification_deliveries n where n.id=any(linked_ids)
         and n.status in ('queued','processing','unknown')) then
      raise exception 'REJOIN_CAPITAL_NOTIFICATION_PENDING' using errcode='PT409';
    end if;
    perform public.assert_accounting_source_period_open(c,new_date,'출자금 원장');
  end if;

  insert into private.erp_rejoin_capital_requests(coop_id,actor_uid,request_id,member_uid,capital_id,operation,
    applying_xid,fingerprint,before_record,reason,result)
  values(c,actor,p_request,p_member,p_capital,p_action,pg_current_xact_id(),h,
    jsonb_build_object('prior_term',prior_id,'open_term',open_term.id,'open_term_number',open_term.term_number,
      'source_application',coalesce(open_term.source_application_id,app_id),'status',m.status,'join_date',m.join_date,
      'deposit_date',r.deposit_date,'amount',r.amount),reason,jsonb_build_object('state','processing'));

  if p_action='cancel' then
    delete from public.ref_members where (coop_id,id)=(c,p_capital);
    delete from private.member_admission_capital where (coop_id,member_uid,previous_term,capital_id)=(c,p_member,prior_id,p_capital);
    if open_term.id is not null then
      -- The cancelled erroneous opening is recorded above, not treated as a
      -- valid closed membership period or used as a future withdrawal date.
      delete from public.coop_membership_terms where (coop_id,member_profile_id,id)=(c,p_member,open_term.id);
      update public.coop_members set status='승인대기',join_date=prev.joined_at,updated_at=now()
        where (coop_id,id)=(c,p_member);
    end if;
    update public.member_notification_deliveries n set status='skipped',error_code='REJOIN_DEPOSIT_CANCELLED',
      error_detail=null,payload_snapshot=null,updated_at=now()
      where n.id=any(linked_ids) and n.status='deferred';
  else
    update public.ref_members set amount=new_amount,deposit_date=new_date,note=nullif(btrim(p_values->>'note'),''),
      depositor=nullif(btrim(p_values->>'depositor'),'') where (coop_id,id)=(c,p_capital);
    select coalesce(sum(z.amount),0) into total from public.ref_members z where (z.coop_id,z.member_id)=(c,m.member_id);
    if open_term.id is not null and total<=0 then raise exception 'REJOIN_CAPITAL_INVALID_BALANCE' using errcode='PT409';end if;
    update public.member_notification_deliveries n set payload_snapshot=coalesce(n.payload_snapshot,'{}'::jsonb)||
      jsonb_build_object('reflection_amount',new_amount,'reflection_date',new_date,'balance_after',total),updated_at=now()
      where n.id=any(linked_ids) and n.status='deferred';
  end if;
  select jsonb_build_object('state','saved','operation',p_action,'capital_id',p_capital,'member_uid',p_member,
      'member_status',x.status,'member_join_date',x.join_date) into response
    from public.coop_members x where (x.coop_id,x.id)=(c,p_member);
  update private.erp_rejoin_capital_requests a set result=response,applying_xid=null
    where (a.coop_id,a.actor_uid,a.request_id)=(c,actor,p_request);
  return response;
end
$$;

create function public.erp_rejoin_capital_request(p_action text,p_coop uuid,p_member uuid,p_capital bigint,p_request uuid,
  p_expected jsonb default null,p_values jsonb default null)
returns jsonb language sql security invoker set search_path=''
as $$ select private.rejoin_capital_request(p_action,p_coop,p_member,p_capital,p_request,p_expected,p_values); $$;

revoke all on function private.rejoin_capital_basis_id(public.ref_members), private.guard_rejoin_capital_source(), private.guard_rejoin_profile_basis(),
  private.get_rejoin_capital_control(uuid,bigint), public.erp_get_rejoin_capital_control(uuid,bigint),
  private.rejoin_capital_request(text,uuid,uuid,bigint,uuid,jsonb,jsonb),
  public.erp_rejoin_capital_request(text,uuid,uuid,bigint,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.get_rejoin_capital_control(uuid,bigint), public.erp_get_rejoin_capital_control(uuid,bigint),
  private.rejoin_capital_request(text,uuid,uuid,bigint,uuid,jsonb,jsonb), public.erp_rejoin_capital_request(text,uuid,uuid,bigint,uuid,jsonb,jsonb)
  to authenticated;

-- Actor/coop/key coordinates the initial issue and status reconciliation. A
-- negative receipt fences a request that was queued but never reached SQL.
-- Reconciliation never calls the issuer or advances numbering.
create table private.erp_contribution_certificate_requests(
  coop_id uuid not null, actor_uid uuid not null, request_id uuid not null, member_uid uuid not null,
  fingerprint text, certificate_id bigint, result jsonb not null, created_at timestamptz not null default now(),
  primary key(coop_id,actor_uid,request_id)
);
alter table private.erp_contribution_certificate_requests enable row level security;
revoke all on private.erp_contribution_certificate_requests from public,anon,authenticated,service_role;
create index coop_certificates_member_latest_idx on public.coop_certificates(coop_id,member_id,id desc);

create function private.contribution_certificate_request(p_action text,p_coop uuid,p_member uuid,p_request uuid,
  p_amount numeric,p_display_date date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  c uuid:=(select public.get_my_coop_id()); actor uuid:=(select auth.uid());
  mid text; request_lock bigint; h text; cert jsonb; cid bigint;
  existing private.erp_contribution_certificate_requests%rowtype; response jsonb;
begin
  if actor is null or c is null or p_coop is distinct from c or p_member is null or p_request is null
    or p_action is null or p_action not in ('issue','result')
  then raise exception 'CONTRIBUTION_CERTIFICATE_NOT_VISIBLE' using errcode='42501';end if;
  select p.member_id into mid from public.coop_members p where (p.coop_id,p.id)=(c,p_member);
  if mid is null or not coalesce(private.can_issue_member_contribution_certificate(mid),false)
  then raise exception 'CONTRIBUTION_CERTIFICATE_NOT_VISIBLE' using errcode='42501';end if;
  request_lock:=hashtextextended(c::text||':'||actor::text||':contribution-certificate:'||p_request::text,0);
  if p_action='result' then
    if p_amount is not null or p_display_date is not null then raise exception 'CERTIFICATE_REQUEST_INVALID' using errcode='22023';end if;
    if not pg_try_advisory_xact_lock(request_lock) then return jsonb_build_object('state','processing');end if;
  else
    if p_amount is null or p_amount<=0 or p_amount>9007199254740991 or trunc(p_amount)<>p_amount then
      raise exception 'CERTIFICATE_REQUEST_INVALID' using errcode='22023';
    end if;
    if p_display_date is not null and not coalesce(private.can_manage_member_admin_for_coop(c),false) then
      raise exception 'CONTRIBUTION_CERTIFICATE_NOT_VISIBLE' using errcode='42501';
    end if;
    h:=encode(sha256(convert_to(jsonb_build_array(p_member,p_amount,p_display_date)::text,'UTF8')),'hex');
    perform pg_advisory_xact_lock(request_lock);
  end if;

  if not exists(select from public.coop_members p where (p.coop_id,p.id,p.member_id)=(c,p_member,mid))
    or not coalesce(private.can_issue_member_contribution_certificate(mid),false)
  then raise exception 'CONTRIBUTION_CERTIFICATE_NOT_VISIBLE' using errcode='42501';end if;
  select * into existing from private.erp_contribution_certificate_requests q
    where (q.coop_id,q.actor_uid,q.request_id)=(c,actor,p_request);
  if found then
    if existing.member_uid<>p_member or (h is not null and existing.fingerprint is not null and existing.fingerprint<>h)
    then raise exception 'CERTIFICATE_REQUEST_MISMATCH' using errcode='PT409';end if;
    if existing.result->>'state'='saved' and not exists(
      select from public.coop_certificates q where (q.coop_id,q.member_id,q.id)=(c,mid,existing.certificate_id)
        and q.cert_number=existing.result->>'cert_number' and q.amount=(existing.result->>'amount')::numeric
    ) then return jsonb_build_object('state','changed');end if;
    return existing.result;
  end if;
  if p_action='result' then
    response:=jsonb_build_object('state','not_received');
  else
    cert:=public.issue_contribution_certificate(mid,p_amount)::jsonb;
    select q.id into cid from public.coop_certificates q where (q.coop_id,q.member_id,q.cert_number)=(c,mid,cert->>'cert_number')
      and q.amount=p_amount order by q.id desc limit 1;
    if cid is null or cert->>'cert_number' is null then raise exception 'CERTIFICATE_RESULT_INVALID';end if;
    response:=cert||jsonb_build_object('state','saved','display_date',coalesce(p_display_date,(now() at time zone 'Asia/Seoul')::date));
  end if;
  insert into private.erp_contribution_certificate_requests(coop_id,actor_uid,request_id,member_uid,fingerprint,certificate_id,result)
    values(c,actor,p_request,p_member,h,cid,response);
  return response;
end
$$;

create function public.erp_contribution_certificate_request(p_action text,p_coop uuid,p_member uuid,p_request uuid,
  p_amount numeric default null,p_display_date date default null)
returns jsonb language sql security invoker set search_path=''
as $$ select private.contribution_certificate_request(p_action,p_coop,p_member,p_request,p_amount,p_display_date); $$;
revoke all on function private.contribution_certificate_request(text,uuid,uuid,uuid,numeric,date),
  public.erp_contribution_certificate_request(text,uuid,uuid,uuid,numeric,date) from public,anon,authenticated,service_role;
grant execute on function private.contribution_certificate_request(text,uuid,uuid,uuid,numeric,date),
  public.erp_contribution_certificate_request(text,uuid,uuid,uuid,numeric,date) to authenticated;
