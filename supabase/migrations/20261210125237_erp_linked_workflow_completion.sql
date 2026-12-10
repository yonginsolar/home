set local lock_timeout='4s';
set local statement_timeout='15s';

do $preflight$
begin
  if pg_catalog.md5(pg_catalog.pg_get_functiondef('public.board_meeting_material_publication(uuid)'::regprocedure)) is distinct from '372f86bd5df06a3894d7145a7efebee2'
    or pg_catalog.md5(pg_catalog.pg_get_functiondef('public.unpublish_board_meeting_materials(uuid)'::regprocedure)) is distinct from '9a2bd6e7ad775b62786f06bd4da50863'
    or pg_catalog.md5(pg_catalog.pg_get_functiondef('public.publish_board_materials_audience(uuid,boolean,jsonb,text)'::regprocedure)) is distinct from '2bb37fb8e2bd9406a7f769a016aee346'
    or pg_catalog.md5(pg_catalog.pg_get_functiondef('private.lock_board_material_publication(uuid)'::regprocedure)) is distinct from '7f84cef655d68b81b7b2bbc0d09ecafb'
    or pg_catalog.md5(pg_catalog.pg_get_functiondef('private.erp_link_request_receipt(uuid,uuid,text,uuid,boolean)'::regprocedure)) is distinct from 'f4e4a3edeedcc233b1031985c96a8478' then
    raise exception 'BOARD_PUBLICATION_BASE_CHANGED';
  end if;
end
$preflight$;

-- The publication timestamp does not change when the approved draft refreshes
-- the published minutes/files. Version the rows, not the timestamp or draft.
-- Do not hash/build the (potentially large and private) published file bodies.
create or replace function public.board_meeting_material_publication(p_package_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $function$
  select jsonb_build_object('minute_id',m.id,'published_at',m.published_at,'title',m.title,'editable',p.status in ('DRAFT','READY'),
    'member_visible',coalesce(v.is_current and m.published_at<=now(),false),
    'member_revision',v.source_revision,'common_public',coalesce(v.common_public,'{}'),'publication_revision',r.publication_revision,
    'withdraw_revision',case when m.published_at is not null then private.board_material_preview_revision(
      jsonb_build_array(m.id,m.published_at,m.xmin::text,f.xmin::text,v.xmin::text,r.publication_revision)) end)
  from public.meeting_packages p left join public.minutes m
    on m.id=p.published_materials_minute_id and m.coop_id=p.coop_id and m.doc_type='BOARD_MATERIAL'
  left join private.board_member_material_copies v on v.minute_id=m.id and v.coop_id=p.coop_id
  left join private.board_material_annex_rules r on r.package_id=p.id and r.coop_id=p.coop_id
  left join private.board_material_publication_files f on f.minute_id=m.id
  where p.id=p_package_id and p.meeting_type='BOARD' and private.board_material_manager(p.coop_id);
$function$;

-- A parked browser from before this release cannot provide proof of the
-- version it confirmed. Keep the old signature but never remove a newer copy.
create or replace function public.unpublish_board_meeting_materials(p_package_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
begin
  if not exists (select 1 from public.meeting_packages p where p.id=p_package_id
    and p.meeting_type='BOARD' and private.board_material_manager(p.coop_id)) then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  raise exception 'BOARD_PUBLICATION_REFRESH_REQUIRED' using errcode='PT409';
end
$function$;

create function private.erp_board_material_publication_request(
  p_package_id uuid,p_request uuid,p_operation text,p_action text,p_members boolean,p_annex_rules jsonb,p_revision text
) returns jsonb language plpgsql volatile security definer
set search_path='' set lock_timeout='4s'
as $function$
declare
  actor uuid := (select auth.uid());
  coop uuid;
  p public.meeting_packages;
  proof jsonb;
  result jsonb;
  receipt_kind text;
  receipt_scope jsonb;
  request_version text;
begin
  select x.coop_id into coop from public.meeting_packages x
    where x.id=p_package_id and x.meeting_type='BOARD' and private.board_material_manager(x.coop_id);
  if actor is null or coop is null then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  if p_request is null or p_operation is null or p_operation not in ('commit','result')
     or p_action is null or p_action not in ('audience','withdraw')
     or (p_operation='commit' and (coalesce(p_revision,'') !~ '^[a-f0-9]{64}$'
       or (p_action='audience' and (p_members is null or
          (p_annex_rules is not null and (jsonb_typeof(p_annex_rules)<>'object' or octet_length(p_annex_rules::text)>96000))))
       or (p_action='withdraw' and (p_members is not null or p_annex_rules is not null)))) then
    raise exception 'BOARD_PUBLICATION_REQUEST_INVALID' using errcode='22023';
  end if;
  receipt_kind:='board_material_publication:'||p_package_id::text;
  receipt_scope:=jsonb_build_object('verified',true,'package_id',p_package_id,'request_id',p_request,'action',p_action);
  if p_operation='commit' then
    request_version:=private.board_material_preview_revision(jsonb_build_array(p_action,p_members,p_annex_rules,p_revision));
  end if;
  result:=private.erp_link_request_receipt(coop,actor,receipt_kind,p_request,p_operation='result');
  if result is not null then
    if result->>'state'='saved' and (result->>'action' is distinct from p_action
      or (p_operation='commit' and result->>'request_version' is distinct from request_version)) then
      raise exception 'BOARD_PUBLICATION_REQUEST_CHANGED' using errcode='PT409';
    end if;
    return (result-'request_version')||receipt_scope
      ||case when p_operation='result' then jsonb_build_object('publication',public.board_meeting_material_publication(p_package_id))
        else '{}'::jsonb end;
  end if;

  p:=private.lock_board_material_publication(p_package_id);
  if p.coop_id is distinct from coop then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  if p_action='audience' then
    -- Existing preview, permission and annex filtering stay the final authority.
    perform public.publish_board_materials_audience(p_package_id,p_members,p_annex_rules,p_revision);
  else
    proof:=public.board_meeting_material_publication(p_package_id);
    if proof->>'withdraw_revision' is distinct from p_revision then
      raise exception 'BOARD_PUBLICATION_CHANGED' using errcode='PT409';
    end if;
    update public.minutes set published_at=null
      where id=p.published_materials_minute_id and coop_id=coop and doc_type='BOARD_MATERIAL' and published_at is not null;
    if not found then raise exception 'BOARD_PUBLICATION_CHANGED' using errcode='PT409'; end if;
  end if;
  result:=jsonb_build_object('state','saved','action',p_action,'request_version',request_version);
  insert into private.erp_atomic_write_receipts(coop_id,actor,kind,request_id,result)
  values(coop,actor,receipt_kind,p_request,result);
  return (result-'request_version')||receipt_scope;
exception when lock_not_available then
  return jsonb_build_object('state','processing')||receipt_scope;
end
$function$;

create function public.erp_board_material_publication_request(
  p_package_id uuid,p_request uuid,p_operation text,p_action text,
  p_members boolean default null,p_annex_rules jsonb default null,p_revision text default null
) returns jsonb language sql volatile security invoker set search_path=''
as $function$
  select private.erp_board_material_publication_request(p_package_id,p_request,p_operation,p_action,p_members,p_annex_rules,p_revision);
$function$;
revoke all on function private.erp_board_material_publication_request(uuid,uuid,text,text,boolean,jsonb,text) from public,anon,authenticated;
revoke all on function public.erp_board_material_publication_request(uuid,uuid,text,text,boolean,jsonb,text) from public,anon,authenticated;
grant execute on function private.erp_board_material_publication_request(uuid,uuid,text,text,boolean,jsonb,text) to authenticated;
grant execute on function public.erp_board_material_publication_request(uuid,uuid,text,text,boolean,jsonb,text) to authenticated;

-- The audit insert still uses the existing RLS and monthly allocation guard.
-- On the post-journal path, verify the exact paid voucher in this transaction
-- as well; it may have been edited/undone after the browser's result read.
create function private.erp_guard_durunuri_journal_followup()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare
  headers jsonb := coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
  proof_text text := headers->>'x-coop-durunuri-journal-proof';
  proof jsonb;
  source_id text;
  transaction_id text;
  c uuid;
  approval public.ref_approval;
  months text[];
  voucher_rows integer;
  voucher_hash text;
begin
  if proof_text is null then return null; end if;
  if octet_length(proof_text)>160 then
    raise exception 'DURUNURI_FOLLOWUP_INVALID' using errcode='22023';
  end if;
  proof:=proof_text::jsonb;
  if jsonb_typeof(proof) is distinct from 'array' then
    raise exception 'DURUNURI_FOLLOWUP_INVALID' using errcode='22023';
  end if;
  transaction_id:=proof->>0;
  if jsonb_array_length(proof)<>3 or coalesce(transaction_id,'') !~ '^APR-[1-9][0-9]{0,17}$'
     or coalesce(proof->>1,'') !~ '^[1-9][0-9]{0,2}$' or coalesce(proof->>2,'') !~ '^[a-f0-9]{64}$' then
    raise exception 'DURUNURI_FOLLOWUP_INVALID' using errcode='22023';
  end if;

  c:=(select public.get_request_erp_coop_id());
  if c is null or (select auth.uid()) is null or c is distinct from (select public.get_my_coop_id())
    or (select public.erp_can_access('accounting.edit')) is not true
    or private.service_contract_closed(c) or (select private.erp_demo_is_actor()) then
    raise exception 'DURUNURI_FOLLOWUP_SCOPE' using errcode='42501';
  end if;
  source_id:=substr(transaction_id,5);
  select d.* into approval from public.ref_approval d
    where d.coop_id=c and d.id=source_id::bigint and d.status in ('완료','실물결재완료') for share nowait;
  if not found or private.accounting_approval_is_insurance(approval) is not true then
    raise exception 'DURUNURI_FOLLOWUP_APPROVAL_CHANGED' using errcode='PT409';
  end if;
  months:=private.erp_insurance_approval_period(approval.expense_snapshot,approval.title,approval.content);
  if cardinality(months) is distinct from 1 or exists (
    select 1 from new_durunuri_followup n where n.coop_id is distinct from c
      or n.action is distinct from 'payroll.durunuri.support'
      or n.entity_type is distinct from 'durunuri_support'
      or n.detail->>'origin' is distinct from 'approval_auto_sync'
      or n.detail->>'source_approval_id' is distinct from source_id
      or n.detail->>'source_month' is distinct from months[1]
      or n.detail->>'apply_month' is distinct from months[1]
      or split_part(n.entity_id,':',2) is distinct from months[1]
  ) then
    raise exception 'DURUNURI_FOLLOWUP_APPROVAL_CHANGED' using errcode='PT409';
  end if;
  -- Conflicting insurance inserts use the same per-coop lock. Row locks
  -- additionally cover direct correction/undo while recording this successor.
  if not pg_try_advisory_xact_lock(private.erp_insurance_lock(c)) then
    raise exception 'DURUNURI_FOLLOWUP_BUSY' using errcode='55P03';
  end if;
  select count(*),encode(sha256(convert_to('['||string_agg(to_json(j.line)::text,',' order by j.line collate "C")||']','UTF8')),'hex')
    into voucher_rows,voucher_hash
  from (
    select '['||coalesce(to_json(to_char(a."Date",'YYYY-MM-DD'))::text,'null')||','||
      coalesce(to_json(a."Type")::text,'null')||','||coalesce(to_json(a."Account")::text,'null')||','||
      coalesce(a."Debit",0)::text||','||coalesce(a."Credit",0)::text||']' as line
    from public.ac_journal a where a.coop_id=c and a."Trans_ID"=transaction_id for share nowait
  ) j;
  if voucher_rows is distinct from (proof->>1)::integer or voucher_hash is distinct from proof->>2 then
    raise exception 'DURUNURI_FOLLOWUP_JOURNAL_CHANGED' using errcode='PT409';
  end if;
  return null;
end
$function$;
revoke all on function private.erp_guard_durunuri_journal_followup() from public,anon,authenticated;
create trigger zz_erp_guard_durunuri_journal_followup after insert on public.erp_audit_logs
referencing new table as new_durunuri_followup for each statement
execute function private.erp_guard_durunuri_journal_followup();
