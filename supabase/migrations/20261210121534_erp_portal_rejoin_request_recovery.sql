-- Extend the existing receipt, not the public interface or the application data.
set local lock_timeout='4s';
set local statement_timeout='15s';
do $preflight$
begin
  if md5(pg_get_functiondef('private.erp_portal_application_request(text,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure)) is distinct from '2feb85438c38f860ee6be5fa6316b66b'
    or md5(pg_get_functiondef('public.request_member_rejoin(bigint,text)'::regprocedure)) is distinct from '81d5f4e206d487b6803c91e4a5efef61'
    or md5(pg_get_functiondef('private.erp_link_request_receipt(uuid,uuid,text,uuid,boolean)'::regprocedure)) is distinct from 'f4e4a3edeedcc233b1031985c96a8478' then
    raise exception 'PORTAL_REJOIN_BASE_CHANGED';
  end if;
end
$preflight$;

create or replace function private.erp_portal_application_request(
  p_operation text, p_coop uuid, p_member uuid, p_action text,
  p_application bigint, p_request uuid, p_payload jsonb
) returns jsonb language plpgsql volatile security definer
set search_path='' set lock_timeout='4s'
as $function$
declare
  actor uuid := (select auth.uid());
  receipt_kind text;
  result jsonb;
  application_result jsonb;
  target bigint;
  applied boolean := false;
  amount numeric;
  member_number text;
  member_name text;
  payload_version text;
  receipt_scope jsonb;
  constraint_name text;
begin
  -- Match the existing portal's own-profile and tenant conditions. The
  -- administrator allowance of the table policies is not a portal allowance.
  if actor is null or p_coop is null or p_member is null
    or p_coop is distinct from (select public.get_my_coop_id())
    or p_member is distinct from (case when p_action='rejoin'
      then (select private.get_my_linked_member_profile_id())
      else (select public.get_my_member_profile_id()) end)
    or (select private.erp_demo_is_actor()) then
    raise exception 'PORTAL_APPLICATION_SCOPE' using errcode='42501';
  end if;
  if p_request is null or p_operation is null or p_operation not in ('commit','result')
    or p_action is null or p_action not in ('extra','reduction','withdraw','cancel','rejoin')
    or (p_action='cancel' and (p_application is null or p_application<1))
    or (p_action<>'cancel' and p_application is not null)
    or jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'PORTAL_APPLICATION_REQUEST_INVALID' using errcode='22023';
  end if;
  receipt_kind := 'member_portal_application:' || p_member::text;
  receipt_scope := jsonb_build_object('verified',true,'request_id',p_request,
    'member_id',p_member,'action',p_action,'target_id',p_application::text);
  if p_operation='commit' then payload_version := md5(p_payload::text); end if;

  result := private.erp_link_request_receipt(p_coop,actor,receipt_kind,p_request,p_operation='result');
  if result is not null then
    if result->>'state'='saved' and (
      result->>'action' is distinct from p_action
      or result->>'target_id' is distinct from p_application::text
      or (p_operation='commit' and result->>'payload_version' is distinct from payload_version)) then
      raise exception 'PORTAL_APPLICATION_REQUEST_CHANGED' using errcode='PT409';
    end if;
    return (result-'payload_version') || receipt_scope;
  end if;
  if private.service_contract_closed(p_coop) then
    raise exception 'PORTAL_APPLICATION_SCOPE' using errcode='42501';
  end if;

  if p_action='cancel' then
    update public.coop_applications a set status='cancelled',updated_at=clock_timestamp()
    where a.id=p_application and a.coop_id=p_coop and a.member_uid=p_member and a.status='pending'
    returning a.id into target;
    applied := target is not null;
  elsif p_action in ('withdraw','rejoin') then
    if p_action='rejoin' then
      if coalesce(p_payload->>'amount','') !~ '^[1-9][0-9]{0,14}$' then
        raise exception 'PORTAL_APPLICATION_AMOUNT_INVALID' using errcode='22023';
      end if;
      -- The original writer locks the profile and enforces former-member,
      -- completed refund, capital and duplicate-pending requirements.
      application_result := public.request_member_rejoin((p_payload->>'amount')::bigint,p_payload->>'reason');
    else
      application_result := public.request_member_withdrawal_for_profile(p_member,p_payload->>'reason');
    end if;
    if application_result->'success' is distinct from 'true'::jsonb
        or coalesce(application_result->>'application_id','') !~ '^[1-9][0-9]*$' then
      raise exception 'PORTAL_APPLICATION_RESULT_INVALID' using errcode='40001';
    end if;
    target := (application_result->>'application_id')::bigint;
    applied := application_result->'replayed' is distinct from 'true'::jsonb;
  else
    if coalesce(p_payload->>'amount','') !~ '^[1-9][0-9]{0,14}$' then
      raise exception 'PORTAL_APPLICATION_AMOUNT_INVALID' using errcode='22023';
    end if;
    amount := (p_payload->>'amount')::numeric;
    select m.member_id,m.name into member_number,member_name
    from public.coop_members m where m.id=p_member and m.coop_id=p_coop for update;
    if not found then raise exception 'PORTAL_APPLICATION_SCOPE' using errcode='42501'; end if;
    select a.id into target from public.coop_applications a
    where a.coop_id=p_coop and a.member_uid=p_member and a.type=p_action and a.status='pending'
    order by a.id desc limit 1;

    if target is null then
      begin
        insert into public.coop_applications(coop_id,member_uid,member_id,name,type,amount,reason,status)
        values(p_coop,p_member,member_number,member_name,p_action,amount,'','pending')
        returning id into target;
        applied := true;
      exception when unique_violation then
        get stacked diagnostics constraint_name = CONSTRAINT_NAME;
        if constraint_name is distinct from 'coop_applications_one_pending_capital_kind' then raise; end if;
        select a.id into target from public.coop_applications a
        where a.coop_id=p_coop and a.member_uid=p_member and a.type=p_action and a.status='pending'
        order by a.id desc limit 1;
        if target is null then
          raise exception 'PORTAL_APPLICATION_PENDING_CHANGED' using errcode='PT409';
        end if;
      end;
    end if;
  end if;

  result := jsonb_build_object('state','saved','action',p_action,'target_id',p_application::text,
    'application_id',target::text,'applied',applied,'payload_version',payload_version);
  insert into private.erp_atomic_write_receipts(coop_id,actor,kind,request_id,result)
  values (p_coop,actor,receipt_kind,p_request,result);
  return (result-'payload_version') || receipt_scope;
exception when lock_not_available then
  return jsonb_build_object('state','processing') || receipt_scope;
end;
$function$;


-- Keep both sides of the posting check on the saved document type.
do $accounting_preflight$
begin
  if md5(pg_get_functiondef('private.accounting_is_initial_expense(public.ref_approval)'::regprocedure)) is distinct from 'ffa3a3568afc808f7cfaaf4861bbd83a'
    or md5(pg_get_functiondef('private.erp_get_approval_insurance_basis(uuid,bigint[])'::regprocedure)) is distinct from '58ef602a2f71d50d41a59d942b483753'
    or md5(pg_get_functiondef('private.erp_guard_insurance_payment_entry()'::regprocedure)) is distinct from 'fd3a52c5af06c9f6faa54fa25e71fa89' then
    raise exception 'ACCOUNTING_APPROVAL_CLASSIFICATION_BASE_CHANGED';
  end if;
end
$accounting_preflight$;


create function private.accounting_approval_is_insurance(d public.ref_approval) returns boolean
language sql immutable set search_path=''
as $function$
 select case
   when d.doc_type='지출결의(4대보험)' then true
   when d.doc_type in ('지출결의(일반)','지출결의(급여)','지출결의(원천세)','강사비 원천세 결의','강사비 지급결의')
     or d.salary_ledger_snapshot is not null then false
   when nullif(btrim(d.expense_snapshot->>'expense_sub_type'),'') is not null
     then btrim(d.expense_snapshot->>'expense_sub_type')='4대보험'
   when coalesce(jsonb_typeof(d.expense_snapshot->'withholding_tax'),'null')<>'null'
     or coalesce(jsonb_typeof(d.expense_snapshot->'instructor_tax'),'null')<>'null' then false
   when jsonb_typeof(d.expense_snapshot->'insurance')='object' then true
   when d.expense_snapshot ? 'items' or d.expense_snapshot->'inventory_purchase'->>'enabled'='true'
     or coalesce(jsonb_typeof(d.expense_snapshot->'payout'),'null')<>'null' then false
   else concat_ws(' ',d.doc_type,d.title,d.content) like '%4대보험%'
 end;
$function$;
revoke all on function private.accounting_approval_is_insurance(public.ref_approval) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.accounting_is_initial_expense(d public.ref_approval)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select d.doc_type = '지출결의' and d.salary_ledger_snapshot is null
  and coalesce(d.expense_snapshot->>'expense_sub_type','') in ('','일반')
  and coalesce(d.expense_snapshot->>'adjustment_type','') in ('','new')
  and coalesce(d.expense_snapshot->>'original_approval_id','') in ('','0')
  and coalesce(jsonb_typeof(d.expense_snapshot->'payout'),'null')='null'
  and coalesce(jsonb_typeof(d.expense_snapshot->'insurance'),'null')='null'
  and coalesce(jsonb_typeof(d.expense_snapshot->'withholding_tax'),'null')='null'
  and d.expense_snapshot->'inventory_purchase'->>'enabled' is distinct from 'true'
  and (d.expense_snapshot->>'expense_sub_type'='일반' or d.expense_snapshot ? 'items'
    or concat_ws(' ',d.title,d.content) !~* '급여|salary|퇴직연금|인건비|4대보험|원천세|근로소득세');
$function$;

CREATE OR REPLACE FUNCTION private.erp_get_approval_insurance_basis(p_coop uuid, p_approval_ids bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.accounting_manual_delete_actor(p_coop,(select auth.uid()));
 if coalesce(cardinality(p_approval_ids),0) not between 1 and 100 or array_position(p_approval_ids,null) is not null then
   raise exception 'INSURANCE_APPROVAL_SCOPE_INVALID' using errcode='22023';end if;
 return (select jsonb_build_object('coop_id',p_coop,'rows',coalesce(jsonb_agg(
   case when x.months is null then jsonb_build_object('id',d.id::text,'billing_months',null)
        else private.erp_approval_insurance_snapshot(p_coop,d,x.months,null) end order by d.id),'[]'::jsonb))
   from public.ref_approval d
   cross join lateral (select private.erp_insurance_approval_period(d.expense_snapshot,d.title,d.content) months) x
   where d.coop_id=p_coop and d.id=any(p_approval_ids) and d.status in ('완료','실물결재완료')
      and private.accounting_approval_is_insurance(d));
end
$function$;

CREATE OR REPLACE FUNCTION private.erp_guard_insurance_payment_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 approval public.ref_approval%rowtype;
 months text[];
 tag text[];
 headers jsonb;
 expected text;
 snapshot jsonb;
 permitted numeric;
 already numeric;
begin
 if exists(select 1 from private.erp_insurance_manual_payments p where p.coop_id=new.coop_id and p.transaction_id=new."Trans_ID" and p.journal_hash='in_transaction') then
   return new;
 end if;
 if new."Trans_ID" !~ '^APR-[0-9]{1,18}$' or new."Trans_ID" is null then
   raise exception 'INSURANCE_PAYMENT_USE_CURRENT_FORM' using errcode='PT409';
 end if;
 select d.* into approval from public.ref_approval d where d.coop_id=new.coop_id and d.id=substr(new."Trans_ID",5)::bigint;
 if not found or coalesce(approval.status,'') not in ('완료','실물결재완료') then
   raise exception 'INSURANCE_PAYMENT_USE_CURRENT_FORM' using errcode='PT409';end if;
 if approval.doc_type in ('지출결의(증액)','지출결의(감액)')
   or coalesce(approval.expense_snapshot->>'adjustment_type',approval.expense_snapshot->'insurance'->>'adjustment_type') in ('increase','decrease') then
   return new;
 end if;
 if not private.accounting_approval_is_insurance(approval) then
   raise exception 'INSURANCE_PAYMENT_USE_CURRENT_FORM' using errcode='PT409';end if;
 months:=private.erp_insurance_approval_period(approval.expense_snapshot,approval.title,approval.content);
 tag:=case when new."Description" like '[4대보험 귀속 %' then private.erp_insurance_period(null,new."Description") end;
 if months is null or tag is null or tag is distinct from months then
   raise exception 'INSURANCE_PAYMENT_PERIOD_CHANGED' using errcode='PT409',
     hint='결재와 전표의 귀속월을 확인해 주세요. 회계 미리보기부터 다시 확인해 주세요.';
 end if;

 perform pg_advisory_xact_lock(private.erp_insurance_lock(new.coop_id));
 -- Read the approval again after acquiring the period lock.
 select d.* into approval from public.ref_approval d where d.coop_id=new.coop_id
   and d.id=approval.id and d.status in ('완료','실물결재완료');
 if not found or not private.accounting_approval_is_insurance(approval) or months is distinct from private.erp_insurance_approval_period(approval.expense_snapshot,approval.title,approval.content) then
   raise exception 'INSURANCE_PAYMENT_PERIOD_CHANGED' using errcode='PT409';end if;
 headers:=coalesce(nullif(current_setting('request.headers',true),'')::jsonb,'{}'::jsonb);
 expected:=(headers->>'x-coop-insurance-basis')::jsonb->>approval.id::text;
 snapshot:=private.erp_approval_insurance_snapshot(new.coop_id,approval,months,new."Trans_ID");
 if exists(select 1 from jsonb_array_elements(snapshot->'basis'->'rows') r
      where (r->>'closed')::boolean or (r->>'review')::boolean or not (r->>'accounted')::boolean or (r->>'corrections')::bigint>0)
      or (snapshot->>'paid_gross')::numeric>=coalesce(approval.amount,0) then
   raise exception 'INSURANCE_PAYMENT_ALREADY_CLOSED_OR_REVIEW' using errcode='PT409',
     hint='기납부 또는 확인이 필요한 보험 전표가 있습니다.';
 end if;
 if (expected is not null or (snapshot->>'paid_gross')::numeric>0)
     and expected is distinct from snapshot->>'version' then
   raise exception 'INSURANCE_PAYMENT_BASIS_CHANGED' using errcode='PT409',
     hint='납부 내역이 바뀌었습니다. 회계 미리보기부터 다시 확인해 주세요.';
 end if;
 if (snapshot->>'paid_gross')::numeric>0 then
   select sum(case new."Account" when '예수금' then (r->>'employee_ceiling')::numeric-(r->>'employee')::numeric
                 else (r->>'company_ceiling')::numeric-(r->>'company')::numeric end) into permitted
   from jsonb_array_elements(snapshot->'basis'->'rows') r;
   select coalesce(sum(j."Debit"),0) into already from public.ac_journal j
    where j.coop_id=new.coop_id and j."Trans_ID"=new."Trans_ID" and j."Account"=new."Account";
   if new."Debit"+already>coalesce(permitted,0) then raise exception 'INSURANCE_PAYMENT_REMAINING_CHANGED' using errcode='PT409';end if;
 end if;
 return new;
end
$function$;

-- The existing grants and the public SECURITY INVOKER wrapper are unchanged.
notify pgrst, 'reload schema';
