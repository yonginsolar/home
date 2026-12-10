set local lock_timeout='4s';
set local statement_timeout='30s';

do $preflight$
begin
  if md5(pg_get_functiondef('public.admin_activate_member_after_first_capital_secure(text,bigint)'::regprocedure)) is distinct from 'ec7562fd6fffce3ac05e62d972edc86e'
    or md5(pg_get_functiondef('public.admin_apply_member_fund_secure(uuid,text,text,bigint,jsonb,jsonb,uuid)'::regprocedure)) is distinct from '0c973efc8d2e83ac8446068158ff8398'
    or md5(pg_get_functiondef('public.issue_contribution_certificate(text,numeric)'::regprocedure)) is distinct from '3dbb336a3f08c10c3d90295c766d253f'
    or md5(pg_get_functiondef('public.get_accounting_closing_report_source(uuid,integer,date)'::regprocedure)) is distinct from 'bf9bbf0ed7f03f58e34deeb667246477'
    or md5(pg_get_functiondef('public.save_accounting_closing_report_snapshot(integer,date,date,jsonb)'::regprocedure)) is distinct from '07a64e837c122ad2994e243285c11c04'
    or md5(pg_get_functiondef('private.erp_board_material_read(uuid,uuid,text)'::regprocedure)) is distinct from '30d5c4ab13eeb4576e48f5609252bba4' then
    raise exception 'ERP_FOLLOWUP_BASE_CHANGED';
  end if;
end
$preflight$;

-- No backfill: only a future correction to a linked admission may move its
-- current open period; archived terms are not modified.
create index member_admission_capital_ledger_idx on private.member_admission_capital(coop_id,capital_id) where previous_term>0;

create function private.sync_rejoin_date_from_capital()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare
  m record;
  previous_term record;
  active_id bigint;
  basis bigint;
begin
  select a.member_uid,a.previous_term into m from private.member_admission_capital a
    where a.coop_id=new.coop_id and a.capital_id=new.id and a.previous_term>0;
  if not found then return new;end if;
  basis:=m.previous_term;
  -- Standard writers already own the member lock. Direct writes must not
  -- wait after locking the ledger row while an activation is in flight.
  select p.id,p.status into m from public.coop_members p
    join private.member_admission_capital a on a.member_uid=p.id and a.coop_id=p.coop_id
    where p.coop_id=new.coop_id and p.member_id=new.member_id and a.previous_term=basis and a.capital_id=new.id
    for update of p nowait;
  if not found then return new;end if;
  select t.term_number,t.ended_at into previous_term from public.coop_membership_terms t
    where t.coop_id=new.coop_id and t.member_profile_id=m.id and t.id=basis and t.ended_at is not null;
  if not found then return new;end if;
  select t.id into active_id from public.coop_membership_terms t
    where t.coop_id=new.coop_id and t.member_profile_id=m.id and t.term_number=previous_term.term_number+1
      and t.ended_at is null for update;
  if active_id is null and not (
      coalesce(btrim(m.status),'') in ('','승인대기') and not exists(
        select 1 from public.coop_membership_terms t
          where t.coop_id=new.coop_id and t.member_profile_id=m.id and t.term_number>previous_term.term_number)
    ) then return new;end if;
  if new.deposit_date is null or new.deposit_date<previous_term.ended_at
     or new.deposit_date>(now() at time zone 'Asia/Seoul')::date then
    raise exception 'REJOIN_CAPITAL_DATE_OUTSIDE_ADMISSION' using errcode='22023';
  end if;
  if active_id is not null then
    update public.coop_membership_terms set joined_at=new.deposit_date,updated_at=now()
      where id=active_id and joined_at is distinct from new.deposit_date;
    update public.coop_members set join_date=new.deposit_date,updated_at=now()
      where id=m.id and coop_id=new.coop_id and join_date is distinct from new.deposit_date;
  end if;
  return new;
end
$function$;
revoke all on function private.sync_rejoin_date_from_capital() from public,anon,authenticated;
create trigger sync_rejoin_date_from_capital after update of deposit_date on public.ref_members
  for each row when (old.deposit_date is distinct from new.deposit_date)
  execute function private.sync_rejoin_date_from_capital();

-- Return only the published balance and join date for an already entitled
-- certificate requester. Aggregate in one snapshot without REST row limits.
create function private.contribution_certificate_basis(p_member_id text)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
  c uuid:=(select public.get_my_coop_id());
  mid text:=nullif(btrim(p_member_id),'');
  basis jsonb;
begin
  if (select auth.uid()) is null or c is null or mid is null
     or not coalesce(private.can_issue_member_contribution_certificate(mid),false) then
    raise exception 'CONTRIBUTION_CERTIFICATE_NOT_VISIBLE' using errcode='42501';
  end if;
  select jsonb_build_object('coop_id',c,'member_id',mid,'member_join_date',m.join_date,'amount',
      (select coalesce(sum(r.amount),0) from public.ref_members r where r.coop_id=c and r.member_id=mid))
  into basis from public.coop_members m where m.coop_id=c and m.member_id=mid;
  return basis;
end
$function$;
create function public.get_contribution_certificate_basis(p_member_id text)
returns jsonb language sql stable security invoker set search_path=''
as $function$ select private.contribution_certificate_basis(p_member_id); $function$;
revoke all on function private.contribution_certificate_basis(text),public.get_contribution_certificate_basis(text)
  from public,anon,authenticated;
grant execute on function private.contribution_certificate_basis(text),public.get_contribution_certificate_basis(text) to authenticated;

-- One opaque comparison of trusted sources and the currently attached copy.
-- Only an authorized user in the same tenant can obtain this digest. The
-- source reader itself keeps its existing row permissions.
create function private.accounting_closing_report_version(c uuid,y integer,cutoff date)
returns text language plpgsql stable security definer set search_path=''
as $function$
declare answer text;
begin
  if (select auth.uid()) is null or c is null or c is distinct from (select public.get_my_coop_id())
     or c is distinct from (select public.get_request_erp_coop_id())
     or not coalesce(((select public.erp_can_access('accounting.view')) or (select public.erp_can_access('accounting.edit'))),false)
     or y is null or cutoff is null or extract(year from cutoff)::integer<>y then
    raise exception 'ACCOUNTING_REPORT_VERSION_FORBIDDEN' using errcode='42501';
  end if;
  select encode(sha256(convert_to(jsonb_build_array(c,y,cutoff,
    (select jsonb_agg(to_jsonb(j) order by to_jsonb(j)::text collate "C") from (
      select t."Date",t."Type",t."Account",t."Description",t."Debit",t."Credit",t."Trans_ID"
      from public.ac_journal t where t.coop_id=c and t."Date"<=cutoff) j),
    (select jsonb_agg(jsonb_build_array(t.key,t.value) order by t.key,t.value) from public.ref_company_info t where t.coop_id=c),
    (select jsonb_agg(to_jsonb(i) order by to_jsonb(i)::text collate "C") from (
      select t."Type",t."Standard",t."Item",t."Code" from public.ac_master t where t.coop_id=c) i),
    (select jsonb_agg(to_jsonb(s) order by to_jsonb(s)::text collate "C") from (
      select t.year_month,t.ded_pension,t.ded_health,t.ded_care,t.ded_employ,t.ded_income,t.ded_local,t.ded_advance,t.ded_capital,t.ded_total
      from public.hr_salary t where t.coop_id=c and t.year_month<=to_char(cutoff,'YYYY-MM')) s),
    (select count(*) from public.coop_members t where t.coop_id=c and t.status='정상'),
    (select jsonb_build_array(t.id,t.updated_at,t.xmin::text) from public.accounting_closing_report_snapshots t
      where t.coop_id=c and t.fiscal_year=y)
  )::text,'UTF8')),'hex') into answer;
  return answer;
end
$function$;
revoke all on function private.accounting_closing_report_version(uuid,integer,date) from public,anon,authenticated;
grant execute on function private.accounting_closing_report_version(uuid,integer,date) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_activate_member_after_first_capital_secure(p_member_text_id text, p_capital_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_member public.coop_members%rowtype;
  v_capital public.ref_members%rowtype;
  v_paid_total bigint := 0;
  v_template_id text;
  v_delivery_id bigint;
  v_delivery_status text;
  v_payload jsonb;
  v_ended date;
  v_previous bigint;
  v_linked bigint;
  v_rejoin_app bigint;
  v_join_date date;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  perform private.capital_import_scope(v_coop_id);
  if nullif(btrim(coalesce(p_member_text_id, '')), '') is null then
    raise exception 'MEMBER_ID_REQUIRED';
  end if;
  if p_capital_id is null or p_capital_id <= 0 then
    raise exception 'CAPITAL_ID_REQUIRED';
  end if;

  select m.*
    into v_member
    from public.coop_members m
   where m.coop_id = v_coop_id
     and m.member_id = btrim(p_member_text_id)
   for update;

  if v_member.id is null then
    raise exception 'MEMBER_NOT_FOUND_IN_ADMIN_COOP';
  end if;

  select r.*
    into v_capital
    from public.ref_members r
   where r.id = p_capital_id
     and r.coop_id = v_coop_id
     and r.member_id = v_member.member_id
   for update;

  if v_capital.id is null then
    raise exception 'CAPITAL_ROW_NOT_FOUND_IN_COOP';
  end if;
  if v_capital.amount is null or v_capital.amount <= 0 or v_capital.deposit_date is null then
    raise exception 'CAPITAL_NOTIFICATION_SOURCE_INVALID';
  end if;

  select coalesce(sum(coalesce(r.amount, 0)), 0)::bigint
    into v_paid_total
    from public.ref_members r
   where r.coop_id = v_coop_id
     and r.member_id = v_member.member_id;

  if v_paid_total <= 0 then
    return jsonb_build_object(
      'success', false,
      'activated', false,
      'member_id', v_member.member_id,
      'current_status', v_member.status,
      'paid_total', v_paid_total,
      'notification_available', false,
      'message', '납입 출자금 합계가 0원 이하라 상태를 변경하지 않았습니다.'
    );
  end if;

  v_payload := jsonb_build_object(
    'member_name', coalesce(nullif(btrim(v_member.name), ''), '조합원'),
    'member_text_id', v_member.member_id,
    'reflection_date', v_capital.deposit_date,
    'reflection_amount', v_capital.amount,
    'balance_after', v_paid_total,
    'event_type', 'capital_membership_complete'
  );

  if v_member.status = '정상' then
    select d.id, d.status
      into v_delivery_id, v_delivery_status
      from public.member_notification_deliveries d
     where d.coop_id = v_coop_id
       and d.channel = 'kakao_alimtalk'
       and d.event_type = 'capital_membership_complete'
       and d.source_table = 'ref_members'
       and d.source_id = p_capital_id::text;

    return v_payload || jsonb_build_object(
      'success', true,
      'activated', false,
      'member_id', v_member.member_id,
      'member_uid', v_member.id,
      'current_status', v_member.status,
      'member_join_date', v_member.join_date,
      'paid_total', v_paid_total,
      'capital_id', p_capital_id,
      'delivery_id', v_delivery_id,
      'notification_available', v_delivery_id is not null,
      'notification_event_type', case when v_delivery_id is not null then 'capital_membership_complete' else null end,
      'notification_status', v_delivery_status,
      'message', '이미 정상 조합원입니다.'
    );
  end if;

  if coalesce(btrim(v_member.status),'') not in ('','승인대기') then
    return jsonb_build_object(
      'success', false,
      'activated', false,
      'member_id', v_member.member_id,
      'current_status', v_member.status,
      'paid_total', v_paid_total,
      'notification_available', false,
      'message', '승인대기 상태가 아니라 자동 상태 변경 대상이 아닙니다.'
    );
  end if;

  select t.id,t.ended_at into v_previous,v_ended from public.coop_membership_terms t
    where t.coop_id=v_coop_id and t.member_profile_id=v_member.id and t.ended_at is not null
    order by t.term_number desc limit 1;
  select a.capital_id into v_linked from private.member_admission_capital a
    where (a.coop_id,a.member_uid,a.previous_term)=(v_coop_id,v_member.id,coalesce(v_previous,0));
  if v_capital.status not in ('완료','전표완료') or v_capital.status is null
     or v_capital.deposit_date>(now() at time zone 'Asia/Seoul')::date
     or (v_linked is not null and v_linked<>v_capital.id)
     or (v_ended is not null and (v_capital.deposit_date<v_ended or
         (v_linked is null and v_capital.deposit_date=v_ended))) then
    raise exception 'MEMBER_FIRST_CAPITAL_NOT_VERIFIED' using errcode='PT409';
  end if;
  if v_ended is not null then
    -- Anchor a verified legacy first deposit too, without changing any old term.
    insert into private.member_admission_capital(coop_id,member_uid,previous_term,capital_id)
      values(v_coop_id,v_member.id,v_previous,v_capital.id)
      on conflict(coop_id,member_uid,previous_term) do nothing;
    select a.id into v_rejoin_app from public.coop_applications a
      where a.coop_id=v_coop_id and a.member_uid=v_member.id and a.type='rejoin' and a.status='approved'
        and (a.updated_at at time zone 'Asia/Seoul')::date>=v_ended
      order by a.created_at desc,a.id desc limit 1;
  end if;

  update public.coop_members
     set status = '정상',
         join_date = case when v_ended is not null then v_capital.deposit_date else v_member.join_date end,
         updated_at = now()
   where id = v_member.id
     and coop_id = v_coop_id
     and status is not distinct from v_member.status
   returning join_date into v_join_date;
  if not found then raise exception 'MEMBER_ACTIVATION_NOT_APPLIED' using errcode='PT409';end if;

  if v_rejoin_app is not null then
    update public.coop_membership_terms
      set source_application_id=v_rejoin_app
      where coop_id=v_coop_id and member_profile_id=v_member.id and ended_at is null and source_application_id is null;
  end if;
  if exists(select 1 from public.coops c where c.id=v_coop_id and c.runtime_profile='site_member') then
    return v_payload||jsonb_build_object('success',true,'activated',true,'current_status','정상',
      'capital_id',v_capital.id,'member_join_date',v_join_date,'notification_available',false,
      'message','조합원 상태를 정상(정조합원)으로 변경했습니다.');
  end if;

  select nullif(btrim(i.value), '')
    into v_template_id
    from public.ref_company_info i
   where i.coop_id = v_coop_id
     and i.key = 'kakao_first_capital_template_id';

  insert into public.member_notification_deliveries (
    coop_id,
    channel,
    event_type,
    source_table,
    source_id,
    recipient_member_uid,
    provider,
    template_id,
    status,
    payload_snapshot,
    error_code,
    error_detail
  )
  values (
    v_coop_id,
    'kakao_alimtalk',
    'capital_membership_complete',
    'ref_members',
    p_capital_id::text,
    v_member.id,
    'solapi',
    v_template_id,
    'deferred',
    v_payload,
    'ADMIN_DEFERRED',
    '정상 조합원 전환 완료 후 관리자 발송 확인 대기'
  )
  on conflict (coop_id, channel, event_type, source_table, source_id) do nothing;

  select d.id, d.status
    into v_delivery_id, v_delivery_status
    from public.member_notification_deliveries d
   where d.coop_id = v_coop_id
     and d.channel = 'kakao_alimtalk'
     and d.event_type = 'capital_membership_complete'
     and d.source_table = 'ref_members'
     and d.source_id = p_capital_id::text;

  return v_payload || jsonb_build_object(
    'success', true,
    'activated', true,
    'member_id', v_member.member_id,
    'member_uid', v_member.id,
    'previous_status', v_member.status,
    'current_status', '정상',
    'member_join_date', v_join_date,
    'paid_total', v_paid_total,
    'capital_id', p_capital_id,
    'delivery_id', v_delivery_id,
    'notification_available', v_delivery_id is not null,
    'notification_event_type', 'capital_membership_complete',
    'notification_status', v_delivery_status,
    'message', '조합원 상태를 정상(정조합원)으로 변경했습니다.'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_apply_member_fund_secure(p_member_uuid uuid, p_kind text, p_action text, p_row_id bigint, p_values jsonb, p_expected jsonb, p_request_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
 c uuid:=public.get_my_coop_id(); actor uuid:=auth.uid(); m public.coop_members%rowtype;
 profile text; fingerprint text; prior private.member_fund_receipts%rowtype;
 r public.ref_members%rowtype; d public.coop_donations%rowtype; current_source jsonb;
 amount bigint; effective_date date; method text; result jsonb; legacy_result jsonb; donation_id bigint;
 v_ended date; v_previous bigint; v_first boolean; v_linked bigint; v_selected bigint;
BEGIN
 IF actor IS NULL OR c IS NULL OR (CASE
   WHEN p_kind='donation' THEN private.can_register_member_donation(c) IS NOT TRUE
   ELSE private.can_manage_member_admin_for_coop(c) IS NOT TRUE
  END)
 THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF p_kind='capital' THEN SELECT runtime_profile INTO profile FROM public.coops WHERE id=c; END IF;
 IF p_kind IS NULL OR p_kind NOT IN('capital','donation') OR p_action IS NULL OR p_action NOT IN('save','delete')
 OR p_request_key IS NULL OR p_member_uuid IS NULL OR jsonb_typeof(p_values) IS DISTINCT FROM 'object'
 OR (p_action='delete' AND (p_row_id IS NULL OR p_values<>'{}'::jsonb))
 OR (p_row_id IS NOT NULL AND p_row_id<=0)
 THEN RAISE EXCEPTION 'INVALID_FUND_REQUEST' USING ERRCODE='22023'; END IF;
 IF p_kind='capital' THEN PERFORM private.capital_import_scope(c); END IF;
 SELECT * INTO m FROM public.coop_members WHERE id=p_member_uuid AND coop_id=c;
 IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
 fingerprint:=encode(public.digest(jsonb_build_object('member',p_member_uuid,'kind',p_kind,'action',p_action,
  'row',p_row_id,'values',p_values,'expected',p_expected)::text,'sha256'),'hex');
 -- One short database transaction: serialize the same actor/key, with no provider call.
 PERFORM pg_advisory_xact_lock(hashtextextended(c::text||':'||actor::text||':member-fund:'||p_request_key::text,0));
 SELECT * INTO prior FROM private.member_fund_receipts WHERE coop_id=c AND actor_uid=actor AND request_key=p_request_key;
 IF FOUND THEN
  IF prior.member_uid is not null and prior.member_uid<>p_member_uuid THEN
    RAISE EXCEPTION 'REQUEST_KEY_PAYLOAD_MISMATCH' USING ERRCODE='PT409';
  END IF;
  IF prior.result->>'outcome'='not_received' THEN RETURN prior.result; END IF;
  IF prior.payload_hash<>fingerprint THEN RAISE EXCEPTION 'REQUEST_KEY_PAYLOAD_MISMATCH' USING ERRCODE='PT409'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true)||CASE WHEN p_kind='capital' AND p_action='save'
   THEN jsonb_build_object('member_name',m.name,'member_text_id',m.member_id,'member_uid',m.id,'member_join_date',m.join_date) ELSE '{}'::jsonb END;
 END IF;
 -- Match legacy capital lock order, then compare the original mutable source fields.
 SELECT * INTO m FROM public.coop_members WHERE id=p_member_uuid AND coop_id=c FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p_kind='capital' OR p_row_id IS NULL) AND nullif(btrim(m.member_id),'') IS NULL
 THEN RAISE EXCEPTION 'MEMBER_TEXT_ID_REQUIRED' USING ERRCODE='22023'; END IF;
 IF p_kind='capital' AND p_action='save' AND p_row_id IS NULL THEN
   SELECT t.id,t.ended_at INTO v_previous,v_ended FROM public.coop_membership_terms t
    WHERE t.coop_id=c AND t.member_profile_id=m.id AND t.ended_at IS NOT NULL ORDER BY t.term_number DESC LIMIT 1;
   v_first:=coalesce(btrim(m.status),'') IN ('','승인대기') OR p_values->'first_deposit'='true'::jsonb;
   IF v_first THEN
     SELECT a.capital_id INTO v_linked FROM private.member_admission_capital a
       WHERE (a.coop_id,a.member_uid,a.previous_term)=(c,m.id,coalesce(v_previous,0));
     SELECT ledger.id INTO v_selected FROM public.ref_members ledger
       WHERE ledger.coop_id=c AND ledger.member_id=m.member_id AND ledger.amount>0 AND ledger.status IN ('완료','전표완료')
         AND ((v_linked IS NOT NULL AND ledger.id=v_linked) OR (v_linked IS NULL AND
           (v_ended IS NULL OR ledger.deposit_date>v_ended)))
         AND ledger.deposit_date<=(now() AT TIME ZONE 'Asia/Seoul')::date
       ORDER BY ledger.deposit_date,ledger.id LIMIT 1;
     IF v_selected IS NOT NULL THEN
       result:=jsonb_build_object('outcome','saved','capital_id',v_selected,'existing_first',true,
         'requires_activation',coalesce(btrim(m.status),'') IN ('','승인대기'));
       INSERT INTO private.member_fund_receipts(coop_id,actor_uid,request_key,payload_hash,result,member_uid)
         VALUES(c,actor,p_request_key,fingerprint,result,m.id);
       RETURN result;
     END IF;
     IF coalesce(btrim(m.status),'') NOT IN ('','승인대기') THEN
       RAISE EXCEPTION 'MEMBER_FIRST_CAPITAL_CONTEXT_CHANGED' USING ERRCODE='PT409';
     END IF;
   END IF;
 END IF;
 IF p_row_id IS NOT NULL THEN
  IF p_kind='capital' THEN
   SELECT * INTO r FROM public.ref_members WHERE id=p_row_id AND coop_id=c AND member_id=m.member_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_FUND_NOT_FOUND' USING ERRCODE='P0002'; END IF;
   current_source:=jsonb_build_object('amount',r.amount,'date',r.deposit_date,'note',r.note,'depositor',r.depositor,'status',r.status);
  ELSE
   SELECT * INTO d FROM public.coop_donations WHERE id=p_row_id AND coop_id=c
    AND (member_id=m.member_id OR (member_id IS NULL AND member_uid=m.id)) FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_FUND_NOT_FOUND' USING ERRCODE='P0002'; END IF;
   current_source:=jsonb_build_object('amount',d.amount,'date',d.donation_date,'note',d.note,'method',d.type);
  END IF;
  IF p_expected IS DISTINCT FROM current_source THEN
   RETURN jsonb_build_object('outcome','conflict','current',current_source);
  END IF;
 ELSIF p_expected IS NOT NULL AND p_expected<>'null'::jsonb THEN
  RAISE EXCEPTION 'INVALID_FUND_EXPECTED' USING ERRCODE='22023';
 END IF;
 IF p_action='save' THEN
  IF EXISTS(SELECT FROM jsonb_object_keys(p_values) k WHERE k NOT IN('amount','date','note','depositor','method','first_deposit'))
  OR (p_values ? 'first_deposit' AND (p_kind<>'capital' OR p_row_id IS NOT NULL
      OR jsonb_typeof(p_values->'first_deposit') IS DISTINCT FROM 'boolean'))
  OR jsonb_typeof(p_values->'amount') IS DISTINCT FROM 'number' OR (p_values->>'amount') !~ '^[0-9]+$'
  OR jsonb_typeof(p_values->'date') IS DISTINCT FROM 'string' OR (p_values->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  OR (p_values->'note' IS NOT NULL AND jsonb_typeof(p_values->'note') NOT IN('string','null'))
  OR (p_values->'depositor' IS NOT NULL AND jsonb_typeof(p_values->'depositor') NOT IN('string','null'))
  OR (p_values->'method' IS NOT NULL AND jsonb_typeof(p_values->'method') NOT IN('string','null'))
  THEN RAISE EXCEPTION 'INVALID_FUND_VALUES' USING ERRCODE='22023'; END IF;
  amount:=(p_values->>'amount')::bigint; effective_date:=(p_values->>'date')::date; method:=p_values->>'method';
  IF amount<=0 OR amount>9007199254740991 THEN RAISE EXCEPTION 'INVALID_FUND_AMOUNT' USING ERRCODE='22023'; END IF;
  IF p_kind='capital' THEN
   IF v_first IS TRUE AND (effective_date>(now() AT TIME ZONE 'Asia/Seoul')::date OR effective_date<v_ended) THEN
     RAISE EXCEPTION 'FIRST_CAPITAL_DATE_INVALID' USING ERRCODE='22023';
   END IF;
   IF profile='site_member' THEN
    legacy_result:=public.admin_manage_capital_without_notification_secure(p_row_id,m.member_id,amount,effective_date,p_values->>'note',p_values->>'depositor');
   ELSE
    legacy_result:=public.admin_manage_capital_with_notification_secure(p_row_id,m.member_id,amount,effective_date,p_values->>'note',p_values->>'depositor');
   END IF;
   -- Keep the existing prompt contract; no name/contact text is copied into retry receipts.
   result:=legacy_result-'member_name'-'member_text_id'-'member_uid';
   IF p_row_id IS NOT NULL THEN
     result:=result||jsonb_build_object('member_join_date',
       (SELECT profile_row.join_date FROM public.coop_members profile_row WHERE profile_row.id=m.id AND profile_row.coop_id=c));
   END IF;
   IF v_first IS TRUE THEN
     INSERT INTO private.member_admission_capital(coop_id,member_uid,previous_term,capital_id)
       VALUES(c,m.id,coalesce(v_previous,0),(result->>'capital_id')::bigint)
       ON CONFLICT(coop_id,member_uid,previous_term) DO UPDATE SET capital_id=excluded.capital_id;
     result:=result||jsonb_build_object('requires_activation',true);
   END IF;
  ELSE
   IF (method IS NULL OR method NOT IN('transfer','cash','card','etc'))
    AND (p_row_id IS NULL OR method IS DISTINCT FROM d.type) THEN
    RAISE EXCEPTION 'INVALID_FUND_METHOD' USING ERRCODE='22023';
   END IF;
   PERFORM public.manage_donation_secure(p_row_id,NULL,m.member_id,amount,effective_date,method,p_values->>'note');
   result:='{}'::jsonb;
  END IF;
 ELSE
  IF p_kind='capital' THEN PERFORM public.delete_capital_secure(p_row_id);
  ELSE PERFORM public.delete_donation_secure(p_row_id); END IF;
  result:=jsonb_build_object('deleted_id',p_row_id);
 END IF;
 result:=result||jsonb_build_object('outcome',CASE WHEN p_action='delete' THEN 'deleted' ELSE 'saved' END);
 INSERT INTO private.member_fund_receipts(coop_id,actor_uid,request_key,payload_hash,result,member_uid)
 VALUES(c,actor,p_request_key,fingerprint,result,m.id);
 RETURN result||CASE WHEN p_kind='capital' AND p_action='save'
  THEN jsonb_build_object('member_name',m.name,'member_text_id',m.member_id,'member_uid',m.id) ELSE '{}'::jsonb END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.issue_contribution_certificate(p_member_id text, p_amount numeric)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_year_str text;
  v_year_int integer;
  v_cert_num text;
  v_last_record public.coop_certificates%rowtype;
  v_next_seq integer;
  v_result json;
  v_is_admin boolean := false;
  v_member_join_date date;
  v_total_capital numeric := 0;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED'
      using errcode = 'P0001', hint = '로그인 후 다시 시도하세요.';
  end if;
  if v_coop_id is null then
    raise exception 'COOP_CONTEXT_REQUIRED'
      using errcode = 'P0001', hint = '현재 조합을 확인할 수 없습니다.';
  end if;
  if nullif(btrim(coalesce(p_member_id, '')), '') is null then
    raise exception 'MEMBER_ID_REQUIRED'
      using errcode = 'P0001', hint = '조합원 번호가 필요합니다.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'INVALID_AMOUNT'
      using errcode = '22003', hint = '금액을 확인해주세요.';
  end if;

  v_is_admin := private.can_manage_member_admin_for_coop(v_coop_id);

  if not private.can_issue_member_contribution_certificate(p_member_id) then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = '본인 또는 등록된 단체 관리자의 발급 권한이 필요합니다.';
  end if;
  select m.join_date into v_member_join_date from public.coop_members m
    where m.coop_id = v_coop_id and m.member_id = btrim(p_member_id) for share;
  if not found then raise exception 'MEMBER_NOT_FOUND_IN_COOP' using errcode='P0001';end if;
  if not private.can_issue_member_contribution_certificate(p_member_id) then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = '발급 권한이 변경되었습니다. 다시 확인해주세요.';
  end if;

  if not v_is_admin then


    select coalesce(sum(coalesce(r.amount, 0)), 0)
      into v_total_capital
      from public.ref_members as r
     where r.coop_id = v_coop_id
       and r.member_id = btrim(p_member_id);

    if p_amount <> v_total_capital then
      raise exception 'CERTIFICATE_AMOUNT_MISMATCH'
        using errcode = 'P0001', hint = '현재 납입 출자금과 발급 금액이 일치하지 않습니다.';
    end if;
  end if;

  v_year_str := to_char(now(), 'YYYY');
  v_year_int := v_year_str::integer;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_coop_id::text || ':' || v_year_str, 0)
  );

  select c.*
    into v_last_record
    from public.coop_certificates as c
   where c.coop_id = v_coop_id
     and c.member_id = btrim(p_member_id)
   order by c.id desc
   limit 1;

  if found and v_last_record.amount = p_amount and v_last_record.issue_year = v_year_int then
    select json_build_object(
      'cert_number', v_last_record.cert_number,
      'issued_at', v_last_record.created_at,
      'member_join_date',v_member_join_date,
      'amount', v_last_record.amount,
      'is_new', false
    ) into v_result;
    return v_result;
  end if;

  select coalesce(max(
    case
      when c.cert_number ~ '^[0-9]{4}-[0-9]+$'
        then split_part(c.cert_number, '-', 2)::integer
      else 0
    end
  ), 0) + 1
    into v_next_seq
    from public.coop_certificates as c
   where c.coop_id = v_coop_id
     and c.issue_year = v_year_int;

  v_cert_num := v_year_str || '-' || lpad(v_next_seq::text, 4, '0');

  insert into public.coop_certificates (
    coop_id, member_id, cert_number, amount, issue_year
  ) values (
    v_coop_id, btrim(p_member_id), v_cert_num, p_amount, v_year_int
  );

  select json_build_object(
    'cert_number', v_cert_num,
    'issued_at', now(),
    'member_join_date',v_member_join_date,
    'amount', p_amount,
    'is_new', true
  ) into v_result;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_accounting_closing_report_source(p_coop_id uuid, p_fiscal_year integer, p_period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare c uuid:=public.get_my_coop_id();result jsonb;
begin
 if auth.uid() is null or c is null or c is distinct from p_coop_id
  or c is distinct from public.get_request_erp_coop_id()
  or not (coalesce(public.erp_can_access('accounting.view'),false) or coalesce(public.erp_can_access('accounting.edit'),false))
 then raise exception 'ACCOUNTING_REPORT_SOURCE_FORBIDDEN' using errcode='42501';end if;
 if p_fiscal_year is null or p_fiscal_year not between 1900 and 2100 or p_period_end is null
  or extract(year from p_period_end)::integer<>p_fiscal_year
 then raise exception 'ACCOUNTING_REPORT_PERIOD_INVALID' using errcode='22023';end if;
 with journal as materialized (
  select "Date","Type","Account","Description","Debit","Credit","Trans_ID"
  from public.ac_journal where coop_id=c and "Date"<=p_period_end
 ), company as materialized (
  select key,value from public.ref_company_info where coop_id=c
 ), master as materialized (
  select "Type","Standard","Item","Code" from public.ac_master where coop_id=c
 ), salary as materialized (
  select year_month,ded_pension,ded_health,ded_care,ded_employ,ded_income,ded_local,ded_advance,ded_capital,ded_total
  from public.hr_salary where coop_id=c and year_month<=to_char(p_period_end,'YYYY-MM')
 )
 select jsonb_build_object(
  'schema_version',1,'coop_id',c,'fiscal_year',p_fiscal_year,'period_end',p_period_end,
  'journal_rows',coalesce((select jsonb_agg(to_jsonb(j) order by "Date","Trans_ID","Account","Description","Debit","Credit") from journal j),'[]'::jsonb),
  'company_rows',coalesce((select jsonb_agg(to_jsonb(i) order by key) from company i),'[]'::jsonb),
  'master_rows',coalesce((select jsonb_agg(to_jsonb(m) order by "Type","Code","Item") from master m),'[]'::jsonb),
  'salary_rows',coalesce((select jsonb_agg(to_jsonb(s) order by year_month) from salary s),'[]'::jsonb),
  'member_count',(select count(*) from public.coop_members where coop_id=c and status='정상'),
  'proof',jsonb_build_object('journal_count',(select count(*) from journal),
   'period_count',(select count(*) from journal where "Date">=make_date(p_fiscal_year,1,1)),
   'debit',(select coalesce(sum("Debit"),0) from journal),'credit',(select coalesce(sum("Credit"),0) from journal),
   'company_count',(select count(*) from company),'master_count',(select count(*) from master),'salary_count',(select count(*) from salary),
   'version',private.accounting_closing_report_version(c,p_fiscal_year,p_period_end))
 ) into result;
 return result;
end;$function$;

CREATE OR REPLACE FUNCTION public.save_accounting_closing_report_snapshot(p_fiscal_year integer, p_period_start date, p_period_end date, p_report_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_coop_id uuid := public.get_my_coop_id();
  v_row public.accounting_closing_report_snapshots%rowtype;
begin
  if v_uid is null or v_coop_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not (
    public.erp_can_access('accounting.edit')
    or coalesce(public.has_erp_permission('accounting.edit'), false)
  ) then
    raise exception 'ACCOUNTING_EDIT_REQUIRED' using errcode = '42501';
  end if;
  if p_fiscal_year is null or p_fiscal_year not between 1900 and 2100 then
    raise exception 'INVALID_FISCAL_YEAR' using errcode = '22023';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start then
    raise exception 'INVALID_REPORT_PERIOD' using errcode = '22023';
  end if;
  if p_report_payload is null
     or jsonb_typeof(p_report_payload) <> 'object'
     or jsonb_typeof(p_report_payload->'summary') <> 'object'
     or jsonb_typeof(p_report_payload->'sections') <> 'object'
     or coalesce(p_report_payload->>'source', '') <> 'accounting_closing_report'
     or coalesce((p_report_payload->>'schema_version')::integer, 0) <> 1 then
    raise exception 'INVALID_REPORT_PAYLOAD' using errcode = '22023';
  end if;
  if octet_length(p_report_payload::text) > 2097152 then
    raise exception 'REPORT_PAYLOAD_TOO_LARGE' using errcode = '22001';
  end if;

  -- Journal corrections share this fence. A competing report save must also
  -- complete before its replacement can compare the source and current copy.
  perform private.erp_annual_closing_take_lock(v_coop_id);
  if p_report_payload->>'source_revision' is null
    or (p_report_payload->>'source_revision') is distinct from
      private.accounting_closing_report_version(v_coop_id,p_fiscal_year,p_period_end) then
    raise exception 'ACCOUNTING_REPORT_SOURCE_CHANGED' using errcode='PT409';
  end if;

  insert into public.accounting_closing_report_snapshots (
    coop_id, fiscal_year, period_start, period_end, report_payload,
    generated_at, generated_by, updated_at
  ) values (
    v_coop_id, p_fiscal_year, p_period_start, p_period_end, p_report_payload,
    now(), v_uid, now()
  )
  on conflict (coop_id, fiscal_year) do update
    set period_start = excluded.period_start,
        period_end = excluded.period_end,
        report_payload = excluded.report_payload,
        generated_at = excluded.generated_at,
        generated_by = excluded.generated_by,
        updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'fiscal_year', v_row.fiscal_year,
    'generated_at', v_row.generated_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.erp_board_material_read(p_minute_id uuid, p_attachment_id uuid, p_revision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c uuid:=coalesce((select public.get_request_public_coop_id()),(select public.get_request_erp_coop_id()));
  d jsonb;
  files jsonb;
  version text;
  as_board boolean;
  members_visible boolean;
  file jsonb;
  checking boolean:=p_attachment_id is null and p_revision is not null;
begin
  if p_minute_id is null or (select auth.uid()) is null or c is null then
    raise exception 'BOARD_MATERIAL_NOT_VISIBLE' using errcode='42501';
  end if;
  as_board:=private.board_privileged_reader(c);
  if as_board then
    select case when checking then '{}'::jsonb else jsonb_build_object('id',m.id,'coop_id',c,'title',m.title,'content',m.content,'doc_type',m.doc_type,
        'created_at',m.created_at,'published_at',m.published_at,'visibility',m.visibility,'board_member_copy',false) end,
      case when not checking then coalesce(f.files,'[]'::jsonb) end,
      private.board_material_preview_revision(jsonb_build_array(c,m.id,'board',m.xmin::text,f.xmin::text,m.published_at)),
      coalesce(v.is_current,false)
      into d,files,version,members_visible
    from public.minutes m join public.meeting_packages p on p.published_materials_minute_id=m.id and p.coop_id=c
    left join private.board_material_publication_files f on f.minute_id=m.id
    left join private.board_member_material_copies v on v.minute_id=m.id and v.coop_id=c
    where m.id=p_minute_id and m.coop_id=c and m.doc_type='BOARD_MATERIAL' and m.visibility='EXECUTIVES'
      and m.published_at<=now() and public.can_read_board_materials(c,m.published_at);
  elsif private.board_member_document_coop()=c then
    select case when checking then '{}'::jsonb else jsonb_build_object('id',m.id,'coop_id',c,'title',m.title,'content',v.content,'doc_type',m.doc_type,
        'created_at',m.created_at,'published_at',m.published_at,'visibility','MEMBERS','board_member_copy',true) end,
      case when not checking then coalesce(v.files,'[]'::jsonb) end,
      private.board_material_preview_revision(jsonb_build_array(c,m.id,'members',m.xmin::text,v.xmin::text,m.published_at)),
      true
      into d,files,version,members_visible
    from private.board_member_material_copies v join public.minutes m on m.id=v.minute_id and m.coop_id=v.coop_id
    where v.minute_id=p_minute_id and v.coop_id=c and v.is_current and m.doc_type='BOARD_MATERIAL' and m.published_at<=now();
  end if;
  if d is null then raise exception 'BOARD_MATERIAL_NOT_VISIBLE' using errcode='42501'; end if;
  if checking then
    if p_revision is distinct from version then raise exception 'BOARD_MATERIAL_REVISION_CHANGED' using errcode='PT409';end if;
    return jsonb_build_object('minute_id',p_minute_id,'coop_id',c,'revision',version);
  end if;
  if p_attachment_id is not null then
    if p_revision is distinct from version then raise exception 'BOARD_MATERIAL_REVISION_CHANGED' using errcode='PT409'; end if;
    select item-array['updated_at','rank'] into file from jsonb_array_elements(files) x(item)
      where item->>'id'=p_attachment_id::text;
    return file;
  end if;
  return jsonb_build_object('doc',d,'revision',version,'member_visible',members_visible,
    'files',private.board_material_public_file_list(files),
    'privacy',case when as_board then public.get_board_original_annex_privacy(p_minute_id) else '[]'::jsonb end,
    'agendas',case when as_board then private.get_board_original_confidential_agendas(p_minute_id) else '[]'::jsonb end);
end
$function$;
