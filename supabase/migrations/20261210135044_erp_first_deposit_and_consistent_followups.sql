set local lock_timeout='4s';
set local statement_timeout='20s';

do $preflight$
begin
  if md5(pg_get_functiondef('public.get_board_meeting_material_files(uuid,uuid)'::regprocedure)) is distinct from 'd7db57ad60db674ba6d5e43cf3384e1d'
    or md5(pg_get_functiondef('private.list_member_board_document_copies(uuid)'::regprocedure)) is distinct from '0717247beac0e2dd48d83c7a8c20816b'
    or md5(pg_get_functiondef('private.erp_capture_approval_undo_origin()'::regprocedure)) is distinct from 'dde456669e3d972b6b09e5c8603e8645'
    or md5(pg_get_functiondef('public.admin_apply_member_fund_secure(uuid,text,text,bigint,jsonb,jsonb,uuid)'::regprocedure)) is distinct from '5d0c453afd71e89c529fa0ba56d219a0'
    or md5(pg_get_functiondef('public.admin_activate_member_after_first_capital_secure(text)'::regprocedure)) is distinct from '6809fcbbb148bef3ac7c2c05b1b42b55'
    or md5(pg_get_functiondef('public.admin_activate_member_after_first_capital_secure(text,bigint)'::regprocedure)) is distinct from '810c6a89c3c8b73732caa804d58362fe'
    or md5(pg_get_functiondef('public.admin_manage_capital_with_notification_secure(bigint,text,bigint,date,text,text)'::regprocedure)) is distinct from '74bfb43d5378d05ffb46a114afb6a1d6'
    or md5(pg_get_functiondef('public.admin_manage_capital_without_notification_secure(bigint,text,bigint,date,text,text)'::regprocedure)) is distinct from 'be4de1da24c1795a2e1d54eed0a61748' then
    raise exception 'ERP_FOLLOWUP_BASE_CHANGED';
  end if;
end
$preflight$;

-- A STABLE read uses one MVCC snapshot for the body, annex list and rules.
-- Keep the original viewer and member-copy permissions; return only what the
-- old detail path exposed, plus its opaque revision. File lookups require it.
create function private.erp_board_material_read(p_minute_id uuid,p_attachment_id uuid,p_revision text)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
  c uuid:=coalesce((select public.get_request_public_coop_id()),(select public.get_request_erp_coop_id()));
  d jsonb;
  files jsonb;
  version text;
  as_board boolean;
  members_visible boolean;
  file jsonb;
begin
  if p_minute_id is null or (select auth.uid()) is null or c is null then
    raise exception 'BOARD_MATERIAL_NOT_VISIBLE' using errcode='42501';
  end if;
  as_board:=private.board_privileged_reader(c);
  if as_board then
    select jsonb_build_object('id',m.id,'coop_id',c,'title',m.title,'content',m.content,'doc_type',m.doc_type,
        'created_at',m.created_at,'published_at',m.published_at,'visibility',m.visibility,'board_member_copy',false),
      coalesce(f.files,'[]'::jsonb),
      private.board_material_preview_revision(jsonb_build_array(c,m.id,'board',m.xmin::text,f.xmin::text,m.published_at)),
      coalesce(v.is_current,false)
      into d,files,version,members_visible
    from public.minutes m join public.meeting_packages p on p.published_materials_minute_id=m.id and p.coop_id=c
    left join private.board_material_publication_files f on f.minute_id=m.id
    left join private.board_member_material_copies v on v.minute_id=m.id and v.coop_id=c
    where m.id=p_minute_id and m.coop_id=c and m.doc_type='BOARD_MATERIAL' and m.visibility='EXECUTIVES'
      and m.published_at<=now() and public.can_read_board_materials(c,m.published_at);
  elsif private.board_member_document_coop()=c then
    select jsonb_build_object('id',m.id,'coop_id',c,'title',m.title,'content',v.content,'doc_type',m.doc_type,
        'created_at',m.created_at,'published_at',m.published_at,'visibility','MEMBERS','board_member_copy',true),
      coalesce(v.files,'[]'::jsonb),
      private.board_material_preview_revision(jsonb_build_array(c,m.id,'members',m.xmin::text,v.xmin::text,m.published_at)),
      true
      into d,files,version,members_visible
    from private.board_member_material_copies v join public.minutes m on m.id=v.minute_id and m.coop_id=v.coop_id
    where v.minute_id=p_minute_id and v.coop_id=c and v.is_current and m.doc_type='BOARD_MATERIAL' and m.published_at<=now();
  end if;
  if d is null then raise exception 'BOARD_MATERIAL_NOT_VISIBLE' using errcode='42501'; end if;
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
create function public.erp_board_material_read(p_minute_id uuid,p_attachment_id uuid default null,p_revision text default null)
returns jsonb language sql stable security invoker set search_path=''
as $function$
  select private.erp_board_material_read(p_minute_id,p_attachment_id,p_revision);
$function$;
revoke all on function private.erp_board_material_read(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.erp_board_material_read(uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.erp_board_material_read(uuid,uuid,text) to authenticated;
grant execute on function public.erp_board_material_read(uuid,uuid,text) to authenticated;

-- Use original posting evidence, not a guess from amounts or a transport
-- error. For payroll-tagged receipts without an ordinary origin, the exact
-- rows can also be matched against verified date-change history.
create function private.erp_accounting_corrected_approval_posting(p_coop uuid,p_origin uuid,p_ids text[])
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
  caller_id uuid:=(select auth.uid());
  origin jsonb;
  reply jsonb;
begin
  perform private.accounting_manual_delete_actor(p_coop,caller_id);
  if (select private.erp_demo_is_actor()) or coalesce(cardinality(p_ids),0) not between 1 and 1000
    or exists(select 1 from unnest(p_ids) i where i is null or i !~ '^[A-Za-z0-9_-]{1,180}$') then
    raise exception 'ACCOUNTING_CORRECTION_REVIEW_INVALID' using errcode='22023';
  end if;
  if p_origin is not null then
    select z.result into origin from private.erp_atomic_write_receipts z
    where (z.coop_id,z.actor,z.kind,z.request_id)=(p_coop,caller_id,'approval_ordinary_origin',p_origin)
      and z.result->>'state'='original';
  end if;
  select coalesce(jsonb_agg(jsonb_build_array(q.id,origin->'journals'->q.id->0,coalesce(corrections.days,'[]'))),'[]')
  into reply
  from (select distinct unnest(p_ids) as id) q
  left join lateral (
    select jsonb_agg(distinct h.old_date) as days from (
      select x.old_date from private.accounting_journal_date_changes x
      where x.coop_id=p_coop and x.trans_id=q.id order by x.id desc limit 16
    ) h
  ) corrections on true;
  return jsonb_build_object('coop_id',p_coop,'groups',reply);
end
$function$;
create function public.erp_accounting_corrected_approval_posting(p_coop uuid,p_origin uuid,p_ids text[])
returns jsonb language sql stable security invoker set search_path=''
as $function$
  select private.erp_accounting_corrected_approval_posting(p_coop,p_origin,p_ids);
$function$;
revoke all on function private.erp_accounting_corrected_approval_posting(uuid,uuid,text[]) from public,anon,authenticated;
revoke all on function public.erp_accounting_corrected_approval_posting(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function private.erp_accounting_corrected_approval_posting(uuid,uuid,text[]) to authenticated;
grant execute on function public.erp_accounting_corrected_approval_posting(uuid,uuid,text[]) to authenticated;

-- One first-deposit source per admission, not one per click, amount or operator.
-- No update/backfill of existing source records; old periods remain intact.
alter table private.member_fund_receipts add column member_uid uuid;
create table private.member_admission_capital(
  coop_id uuid not null, member_uid uuid not null, previous_term bigint not null, capital_id bigint not null,
  primary key(coop_id,member_uid,previous_term),
  foreign key(coop_id,member_uid) references public.coop_members(coop_id,id) on update cascade on delete cascade
);
alter table private.member_admission_capital enable row level security;
revoke all on table private.member_admission_capital from public,anon,authenticated;

-- Same lock as the writer. A negative result seals that request so that a
-- delayed old HTTP request cannot be inserted after a new attempt begins.
create function public.erp_member_capital_result(p_coop uuid,p_member uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  c uuid:=(select public.get_my_coop_id());
  actor uuid:=(select auth.uid());
  receipt private.member_fund_receipts%rowtype;
  saved jsonb;
begin
  if actor is null or c is null or p_coop is distinct from c
    or not coalesce(private.can_manage_member_admin_for_coop(c),false)
    or (select private.erp_demo_is_actor()) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  perform private.capital_import_scope(c);
  if p_member is null or p_request is null then raise exception 'INVALID_FUND_REQUEST' using errcode='22023';end if;
  if not exists(select 1 from public.coop_members m where m.id=p_member and m.coop_id=c) then
    raise exception 'MEMBER_NOT_FOUND' using errcode='P0002';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(c::text||':'||actor::text||':member-fund:'||p_request::text,0)) then
    return jsonb_build_object('outcome','processing');
  end if;
  select r.* into receipt from private.member_fund_receipts r where (r.coop_id,r.actor_uid,r.request_key)=(c,actor,p_request);
  if not found then
    saved:=jsonb_build_object('outcome','not_received');
    insert into private.member_fund_receipts(coop_id,actor_uid,request_key,payload_hash,result,member_uid)
      values(c,actor,p_request,'',saved,p_member);
    return saved;
  end if;
  if receipt.member_uid is distinct from p_member then raise exception 'FORBIDDEN' using errcode='42501';end if;
  if receipt.result->>'outcome'='not_received' then return receipt.result;end if;
  if receipt.result->>'outcome'<>'saved' or not exists(
     select 1 from public.ref_members r join public.coop_members m on m.coop_id=r.coop_id and m.member_id=r.member_id
      where r.coop_id=c and m.id=p_member and r.id=(receipt.result->>'capital_id')::bigint
  ) then return jsonb_build_object('outcome','changed');end if;
  return receipt.result||jsonb_build_object('requires_activation',
      (receipt.result->>'requires_activation')='true' and exists(
        select 1 from public.coop_members m where m.coop_id=c and m.id=p_member and coalesce(btrim(m.status),'') in ('','승인대기')));
end
$function$;
revoke all on function public.erp_member_capital_result(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.erp_member_capital_result(uuid,uuid,uuid) to authenticated;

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
   THEN jsonb_build_object('member_name',m.name,'member_text_id',m.member_id,'member_uid',m.id) ELSE '{}'::jsonb END;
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
$function$
;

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
     and status is not distinct from v_member.status;
  if not found then raise exception 'MEMBER_ACTIVATION_NOT_APPLIED' using errcode='PT409';end if;

  if v_rejoin_app is not null then
    update public.coop_membership_terms
      set source_application_id=v_rejoin_app
      where coop_id=v_coop_id and member_profile_id=v_member.id and ended_at is null and source_application_id is null;
  end if;
  if exists(select 1 from public.coops c where c.id=v_coop_id and c.runtime_profile='site_member') then
    return v_payload||jsonb_build_object('success',true,'activated',true,'current_status','정상',
      'capital_id',v_capital.id,'notification_available',false,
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
    'paid_total', v_paid_total,
    'capital_id', p_capital_id,
    'delivery_id', v_delivery_id,
    'notification_available', v_delivery_id is not null,
    'notification_event_type', 'capital_membership_complete',
    'notification_status', v_delivery_status,
    'message', '조합원 상태를 정상(정조합원)으로 변경했습니다.'
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_activate_member_after_first_capital_secure(p_member_text_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_catalog'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_coop_id uuid := public.get_my_coop_id();
  v_member record;
  v_paid_total numeric := 0;
  v_ended date;
  v_previous bigint;
  v_selected bigint;
  v_linked bigint;
begin
  if v_actor is null then
    raise exception 'AUTH_REQUIRED'
      using errcode = 'P0001', hint = '로그인 후 다시 시도하세요.';
  end if;
  if v_coop_id is null or not private.can_manage_member_admin_for_coop(v_coop_id) then
    raise exception 'ADMIN_REQUIRED'
      using errcode = '42501', hint = '현재 조합의 조합원 관리 담당자만 처리할 수 있습니다.';
  end if;
  if nullif(btrim(p_member_text_id), '') is null then
    raise exception 'MEMBER_ID_REQUIRED'
      using errcode = 'P0001', hint = '조합원 번호가 필요합니다.';
  end if;

  select m.id, m.coop_id, m.member_id, m.name, m.status
    into v_member
    from public.coop_members as m
   where m.coop_id = v_coop_id
     and m.member_id = btrim(p_member_text_id)
   limit 1
   for update;

  if not found then
    raise exception 'MEMBER_NOT_FOUND_IN_ADMIN_COOP'
      using errcode = 'P0001', hint = '현재 조합에서 관리 가능한 조합원을 찾을 수 없습니다.';
  end if;

  select coalesce(sum(r.amount), 0)
    into v_paid_total
    from public.ref_members as r
   where r.coop_id = v_member.coop_id
     and r.member_id = v_member.member_id;

  if coalesce(v_paid_total, 0) <= 0 then
    return jsonb_build_object(
      'success', false, 'activated', false,
      'member_id', v_member.member_id,
      'current_status', v_member.status,
      'paid_total', coalesce(v_paid_total, 0),
      'message', '납입 출자금 합계가 0원 이하라 상태를 변경하지 않았습니다.'
    );
  end if;

  if v_member.status = '정상' then
    return jsonb_build_object(
      'success', true, 'activated', false,
      'member_id', v_member.member_id,
      'current_status', v_member.status,
      'paid_total', v_paid_total,
      'message', '이미 정상 조합원입니다.'
    );
  end if;

  if coalesce(btrim(v_member.status),'') not in ('','승인대기') then
    return jsonb_build_object(
      'success', false, 'activated', false,
      'member_id', v_member.member_id,
      'current_status', v_member.status,
      'paid_total', v_paid_total,
      'message', '승인대기 상태가 아니라 자동 상태 변경 대상이 아닙니다.'
    );
  end if;

  select t.id,t.ended_at into v_previous,v_ended from public.coop_membership_terms t
    where t.coop_id=v_coop_id and t.member_profile_id=v_member.id and t.ended_at is not null
    order by t.term_number desc limit 1;
  if v_ended is not null then
    select a.capital_id into v_linked from private.member_admission_capital a
      where (a.coop_id,a.member_uid,a.previous_term)=(v_coop_id,v_member.id,v_previous);
    select r.id into v_selected from public.ref_members r
      where r.coop_id=v_coop_id and r.member_id=v_member.member_id and r.amount>0
        and r.status in ('완료','전표완료') and r.deposit_date<=(now() at time zone 'Asia/Seoul')::date
        and ((v_linked is not null and r.id=v_linked) or (v_linked is null and r.deposit_date>v_ended))
      order by r.deposit_date,r.id limit 1;
    if v_selected is null then
      raise exception 'MEMBER_FIRST_CAPITAL_NOT_VERIFIED' using errcode='PT409';
    end if;
    return public.admin_activate_member_after_first_capital_secure(p_member_text_id,v_selected);
  end if;

  update public.coop_members
     set status = '정상', updated_at = now()
   where id = v_member.id
     and coop_id = v_coop_id
     and status is not distinct from v_member.status;
  if not found then raise exception 'MEMBER_ACTIVATION_NOT_APPLIED' using errcode='PT409';end if;

  return jsonb_build_object(
    'success', true, 'activated', true,
    'member_id', v_member.member_id,
    'previous_status', v_member.status,
    'current_status', '정상',
    'paid_total', v_paid_total,
    'notification_available', false,
    'message', '조합원 상태를 정상(정조합원)으로 변경했습니다.'
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_manage_capital_without_notification_secure(p_id bigint, p_member_text_id text, p_amount bigint, p_date date, p_note text, p_depositor text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_runtime_profile text;
  v_member_uid uuid;
  v_member_name text;
  v_member_status text;
  v_capital_id bigint;
  v_balance_after bigint := 0;
  v_effective_join_date date;
  v_is_new boolean := p_id is null;
  v_requires_activation boolean := false;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if v_coop_id is null or not private.can_manage_member_admin_for_coop(v_coop_id) then
    raise exception 'ADMIN_REQUIRED';
  end if;
  if nullif(btrim(coalesce(p_member_text_id, '')), '') is null then
    raise exception 'MEMBER_ID_REQUIRED';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'CAPITAL_AMOUNT_INVALID';
  end if;
  if p_date is null then
    raise exception 'CAPITAL_DATE_REQUIRED';
  end if;

  select c.runtime_profile
    into v_runtime_profile
    from public.coops as c
   where c.id = v_coop_id;

  select m.id, m.name, m.status
    into v_member_uid, v_member_name, v_member_status
    from public.coop_members as m
   where m.coop_id = v_coop_id
     and m.member_id = btrim(p_member_text_id)
   for update;

  if v_member_uid is null then
    raise exception 'MEMBER_NOT_FOUND_IN_COOP';
  end if;

  v_requires_activation := v_is_new and v_member_status = '승인대기';

  if v_is_new then
    insert into public.ref_members (
      coop_id, member_id, amount, deposit_date, note, depositor, status
    ) values (
      v_coop_id,
      btrim(p_member_text_id),
      p_amount,
      p_date,
      nullif(btrim(coalesce(p_note, '')), ''),
      nullif(btrim(coalesce(p_depositor, '')), ''),
      '완료'
    ) returning id into v_capital_id;
  else
    update public.ref_members
       set amount = p_amount,
           deposit_date = p_date,
           note = nullif(btrim(coalesce(p_note, '')), ''),
           depositor = nullif(btrim(coalesce(p_depositor, '')), '')
     where id = p_id
       and coop_id = v_coop_id
       and member_id = btrim(p_member_text_id)
    returning id into v_capital_id;

    if v_capital_id is null then
      raise exception 'CAPITAL_ROW_NOT_FOUND_IN_COOP';
    end if;
  end if;

  select coalesce(sum(coalesce(r.amount, 0)), 0)::bigint,
         min(r.deposit_date)
    into v_balance_after, v_effective_join_date
    from public.ref_members as r
   where r.coop_id = v_coop_id
     and r.member_id = btrim(p_member_text_id);

  if exists(select 1 from public.coop_membership_terms t
      where t.coop_id=v_coop_id and t.member_profile_id=v_member_uid and t.ended_at is not null) then
    select m.join_date into v_effective_join_date from public.coop_members m
      where m.id=v_member_uid and m.coop_id=v_coop_id;
  elsif v_runtime_profile = 'site_member' and v_effective_join_date is not null then
    update public.coop_members as m
       set join_date = v_effective_join_date
     where m.id = v_member_uid
       and m.coop_id = v_coop_id
       and m.join_date is distinct from v_effective_join_date;
  end if;

  return jsonb_build_object(
    'capital_id', v_capital_id,
    'member_uid', v_member_uid,
    'member_name', coalesce(nullif(btrim(v_member_name), ''), '조합원'),
    'member_text_id', btrim(p_member_text_id),
    'member_status', v_member_status,
    'member_join_date', v_effective_join_date,
    'reflection_date', p_date,
    'reflection_amount', p_amount,
    'balance_after', v_balance_after,
    'is_new', v_is_new,
    'requires_activation', v_requires_activation,
    'notification_event_type', null,
    'notification_status', null
  );
end;
$function$
;
