set local lock_timeout='4s';
set local statement_timeout='30s';
do $$
begin
  if md5(pg_get_functiondef('public.admin_apply_member_fund_secure(uuid,text,text,bigint,jsonb,jsonb,uuid)'::regprocedure))
       <> '1aca860baa369c79ba895b1984fc4ee9'
     or md5(pg_get_functiondef('public.erp_member_capital_result(uuid,uuid,uuid)'::regprocedure))
       <> '252d27825a926aa355c2fcf79aa13c91'
  then raise exception 'MEMBER_FUND_RECOVERY_BASE_CHANGED'; end if;
end
$$;

-- Bind ordinary existing-row intents to the current writer's transaction and
-- receipt lock. Existing/new-deposit receipts and their ACL remain unchanged.
alter table private.member_fund_receipts
  add column existing_kind text,
  add column existing_row_id bigint,
  add column existing_operation text,
  add constraint existing_fund_receipt_scope check (
    (existing_kind is null and existing_row_id is null and existing_operation is null)
    or (existing_kind is not null and existing_kind in ('capital','donation') and existing_row_id is not null
        and existing_row_id>0 and existing_operation is not null and existing_operation in ('save','delete'))
  );

create function private.existing_member_fund_request(p_mode text,p_coop uuid,p_member uuid,p_kind text,p_row bigint,
  p_operation text,p_request uuid,p_values jsonb,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  c uuid:=(select public.get_my_coop_id()); actor uuid:=(select auth.uid());
  receipt private.member_fund_receipts%rowtype;
  req_lock bigint; stored jsonb; join_day date;
begin
  if c is null or actor is null or p_coop is distinct from c or (select private.erp_demo_is_actor())
     or (case when p_kind='capital' then private.can_manage_member_admin_for_coop(c)
              when p_kind='donation' then private.can_register_member_donation(c) else false end) is not true
  then raise exception 'MEMBER_FUND_RESULT_FORBIDDEN' using errcode='42501'; end if;
  if p_kind='capital' then perform private.capital_import_scope(c); end if;
  if p_member is null or p_row is null or p_row<=0 or p_request is null
    or p_mode is null or p_mode not in ('write','result')
    or p_operation is null or p_operation not in ('save','delete')
  then raise exception 'MEMBER_FUND_RESULT_INVALID' using errcode='22023'; end if;
  select m.join_date into join_day from public.coop_members m where (m.coop_id,m.id)=(c,p_member);
  if not found then raise exception 'MEMBER_FUND_RESULT_FORBIDDEN' using errcode='42501'; end if;
  req_lock:=hashtextextended(c::text||':'||actor::text||':member-fund:'||p_request::text,0);
  if p_mode='result' then
    if p_values is not null or p_expected is not null then
      raise exception 'MEMBER_FUND_RESULT_INVALID' using errcode='22023'; end if;
    if not pg_try_advisory_xact_lock(req_lock) then return jsonb_build_object('state','processing');end if;
  else
    perform pg_advisory_xact_lock(req_lock);
  end if;
  select * into receipt from private.member_fund_receipts r where (r.coop_id,r.actor_uid,r.request_key)=(c,actor,p_request);
  if found then
    if (receipt.member_uid,receipt.existing_kind,receipt.existing_row_id,receipt.existing_operation)
       is distinct from (p_member,p_kind,p_row,p_operation)
    then raise exception 'MEMBER_FUND_RESULT_FORBIDDEN' using errcode='42501';end if;
    if receipt.result->>'outcome'='not_received' then return jsonb_build_object('state','not_received');end if;
    stored:=receipt.result;
  elsif p_mode='result' then
    -- This is a sealed negative result, not an inference from a missing row.
    -- A delayed earlier writer uses the same lock and sees the sealed key.
    insert into private.member_fund_receipts(coop_id,actor_uid,request_key,payload_hash,result,member_uid,
      existing_kind,existing_row_id,existing_operation) values
      (c,actor,p_request,'',jsonb_build_object('outcome','not_received'),p_member,p_kind,p_row,p_operation);
    return jsonb_build_object('state','not_received');
  end if;

  if p_mode='write' then
    begin
      stored:=public.admin_apply_member_fund_secure(p_member,p_kind,p_operation,p_row,p_values,p_expected,p_request);
    exception when no_data_found then
      raise exception 'MEMBER_FUND_NOT_FOUND' using errcode='PT409';
    end;
    if stored->>'outcome'='conflict' then
      return jsonb_build_object('state','conflict','current',stored->'current');
    end if;
    if stored->>'outcome' is distinct from (case when p_operation='delete' then 'deleted' else 'saved' end)
    then raise exception 'MEMBER_FUND_RESULT_INVALID' using errcode='PT409';end if;
    update private.member_fund_receipts r set existing_kind=p_kind,existing_row_id=p_row,existing_operation=p_operation
      where (r.coop_id,r.actor_uid,r.request_key)=(c,actor,p_request);
    if not found then raise exception 'MEMBER_FUND_RESULT_INVALID' using errcode='PT409';end if;
    if p_kind='capital' and p_operation='save' then
      select m.join_date into join_day from public.coop_members m where (m.coop_id,m.id)=(c,p_member);
    end if;
  end if;
  if stored->>'outcome' is distinct from (case when p_operation='delete' then 'deleted' else 'saved' end)
  then raise exception 'MEMBER_FUND_RESULT_INVALID' using errcode='PT409';end if;
  return jsonb_build_object('state','saved','operation',p_operation,'row_id',p_row,
    'member_uid',p_member,'kind',p_kind,'member_join_date',case when p_kind='capital' and p_operation='save' then join_day end);
end
$$;
create function public.erp_existing_member_fund_request(p_mode text,p_coop uuid,p_member uuid,p_kind text,p_row bigint,
  p_operation text,p_request uuid,p_values jsonb default null,p_expected jsonb default null)
returns jsonb language sql security invoker set search_path=''
as $$select private.existing_member_fund_request(p_mode,p_coop,p_member,p_kind,p_row,p_operation,p_request,p_values,p_expected);$$;
revoke all on function private.existing_member_fund_request(text,uuid,uuid,text,bigint,text,uuid,jsonb,jsonb),
  public.erp_existing_member_fund_request(text,uuid,uuid,text,bigint,text,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.existing_member_fund_request(text,uuid,uuid,text,bigint,text,uuid,jsonb,jsonb),
  public.erp_existing_member_fund_request(text,uuid,uuid,text,bigint,text,uuid,jsonb,jsonb)
  to authenticated;
