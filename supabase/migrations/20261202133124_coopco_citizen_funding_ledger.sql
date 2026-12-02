set local lock_timeout = '5s';

alter table public.coops add column coop_legal_type text not null default 'general'
  check (coop_legal_type in ('general','social'));
alter table public.coopco_external_coops add column coop_legal_type text not null default 'general'
  check (coop_legal_type in ('general','social'));

-- Only the operator responsible for approving the legal classification can change
-- it. Adding a column must not give existing row editors that authority.
create function private.coop_funding_guard_legal_type() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.coop_legal_type=new.coop_legal_type then return new; end if;
  elsif new.coop_legal_type='general' then
    return new;
  end if;
  if current_user not in ('postgres','service_role','supabase_admin')
     and not coalesce(public.is_platform_admin(),false) then raise insufficient_privilege; end if;
  return new;
end $$;
revoke all on function private.coop_funding_guard_legal_type() from public,anon,authenticated,service_role;
create trigger coop_funding_guard_legal_type before insert or update on public.coops
  for each row execute function private.coop_funding_guard_legal_type();
create trigger coop_funding_guard_legal_type before insert or update on public.coopco_external_coops
  for each row execute function private.coop_funding_guard_legal_type();

create table public.coop_funding_products (
  id uuid primary key default gen_random_uuid(),
  coop_id uuid not null references public.coops(id),
  product_name text not null check(length(btrim(product_name)) between 1 and 160),
  annual_rate_pct numeric(5,2) not null check(annual_rate_pct between 0 and 20),
  term_years integer not null check(term_years between 1 and 30),
  repayment_method text not null check(repayment_method in ('bullet','equal_pi','equal_p')),
  payout_cycle text not null check(payout_cycle in ('annual','semiannual','monthly','maturity')),
  early_cancel_policy_note text check(length(early_cancel_policy_note)<=1000),
  is_active boolean not null default true,
  created_by uuid not null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  check(payout_cycle<>'maturity' or repayment_method='bullet'),
  unique(coop_id,id)
);
create table public.coop_funding_contracts (
  id uuid primary key default gen_random_uuid(),
  coop_id uuid not null references public.coops(id),
  product_id uuid not null,
  member_id uuid not null references public.coop_members(id),
  contract_code text not null check(length(btrim(contract_code)) between 1 and 100),
  principal_amount bigint not null check(principal_amount between 1 and 99999999999999),
  remaining_principal bigint not null check(remaining_principal between 0 and principal_amount),
  annual_rate_pct numeric(5,2) not null check(annual_rate_pct between 0 and 20),
  term_years integer not null check(term_years between 1 and 30),
  repayment_method text not null check(repayment_method in ('bullet','equal_pi','equal_p')),
  payout_cycle text not null check(payout_cycle in ('annual','semiannual','monthly','maturity')),
  early_cancel_policy_note text check(length(early_cancel_policy_note)<=1000),
  start_date date not null,
  maturity_date date not null check(maturity_date>=start_date),
  opening_principal_paid bigint not null default 0 check(opening_principal_paid between 0 and principal_amount),
  opening_paid_installments integer check(opening_paid_installments between 0 and 3600),
  opening_last_payment_date date check(opening_last_payment_date>=start_date),
  opening_paid_interest_net bigint check(opening_paid_interest_net between 0 and 99999999999999),
  opening_verified_note text check(length(opening_verified_note) between 1 and 1000),
  extension_count integer not null default 0 check(extension_count>=0),
  status text not null default 'active' check(status in ('active','extended','repaid','cancelled')),
  closed_at date check(closed_at>=start_date),
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key(coop_id,product_id) references public.coop_funding_products(coop_id,id),
  unique(coop_id,id),
  unique(coop_id,contract_code),
  check(payout_cycle<>'maturity' or repayment_method='bullet'),
  check((status in ('repaid','cancelled') and remaining_principal=0 and closed_at is not null)
     or (status in ('active','extended') and remaining_principal>0 and closed_at is null)),
  check((opening_paid_installments is not null and opening_last_payment_date is not null
        and opening_paid_interest_net is not null and opening_verified_note is not null)
    or (opening_paid_installments is null and opening_last_payment_date is null and opening_paid_interest_net is null
        and opening_verified_note is null and opening_principal_paid=0))
);
create index coop_funding_contract_member_index on public.coop_funding_contracts(coop_id,member_id,start_date);
create index coop_funding_contract_list_index on public.coop_funding_contracts(coop_id,created_at desc,id);
create table public.coop_funding_payments (
  id uuid primary key default gen_random_uuid(),
  coop_id uuid not null,
  contract_id uuid not null,
  idempotency_key uuid not null,
  payment_date date not null,
  payment_kind text not null check(payment_kind in ('interest','installment','principal','early_cancel')),
  installment_no integer check(installment_no between 1 and 3600),
  principal_paid bigint not null check(principal_paid between 0 and 99999999999999),
  gross_interest bigint not null check(gross_interest between 0 and 99999999999999),
  national_income_tax bigint not null check(national_income_tax between 0 and 99999999999999),
  local_income_tax bigint not null check(local_income_tax between 0 and 99999999999999),
  prior_interest_deduction bigint not null default 0 check(prior_interest_deduction between 0 and principal_paid),
  net_amount bigint not null check(net_amount>=0),
  agreement_confirmed boolean not null check(agreement_confirmed),
  tax_confirmed_note text not null check(length(btrim(tax_confirmed_note)) between 1 and 1000),
  early_cancel_rate_pct numeric(5,2) check(early_cancel_rate_pct between 0 and 20),
  prior_interest_settlement text check(prior_interest_settlement in
    ('none','keep_prior_pay_remaining','deduct_excess_from_principal','separate_settlement')),
  settlement_note text check(length(settlement_note)<=1000),
  basis_note text check(length(basis_note)<=1000),
  created_by uuid not null,
  created_at timestamptz not null default statement_timestamp(),
  foreign key(coop_id,contract_id) references public.coop_funding_contracts(coop_id,id),
  unique(coop_id,contract_id,idempotency_key),
  check(national_income_tax+local_income_tax<=gross_interest),
  check(net_amount=principal_paid+gross_interest-national_income_tax-local_income_tax-prior_interest_deduction),
  check((payment_kind in ('interest','installment'))=(installment_no is not null)),
  check(payment_kind<>'interest' or principal_paid=0),
  check(payment_kind not in ('principal','installment','early_cancel') or principal_paid>0),
  check((payment_kind='early_cancel' and early_cancel_rate_pct is not null and prior_interest_settlement is not null
         and length(btrim(coalesce(basis_note,'')))>0)
    or (payment_kind<>'early_cancel' and early_cancel_rate_pct is null and prior_interest_settlement is null)),
  check((prior_interest_settlement is not distinct from 'deduct_excess_from_principal')=(prior_interest_deduction>0)),
  check(prior_interest_settlement is distinct from 'separate_settlement' or length(btrim(coalesce(settlement_note,'')))>0)
);
-- One scheduled installment per contract, even if a stale client changes the kind.
create unique index coop_funding_payments_installment_unique on public.coop_funding_payments(contract_id,installment_no)
  where installment_no is not null;
create index coop_funding_payment_date_index on public.coop_funding_payments(coop_id,contract_id,payment_date);
create table public.coop_funding_contract_events (
  id uuid primary key default gen_random_uuid(),
  coop_id uuid not null,
  contract_id uuid not null,
  event_kind text not null check(event_kind='extension'),
  idempotency_key uuid not null,
  previous_maturity_date date not null,
  new_maturity_date date not null check(new_maturity_date>previous_maturity_date),
  previous_rate_pct numeric(5,2) not null check(previous_rate_pct between 0 and 20),
  applied_rate_pct numeric(5,2) not null check(applied_rate_pct between 0 and 20),
  basis_note text not null check(length(btrim(basis_note)) between 1 and 1000),
  recorded_by uuid not null,
  recorded_at timestamptz not null default statement_timestamp(),
  foreign key(coop_id,contract_id) references public.coop_funding_contracts(coop_id,id),
  unique(coop_id,contract_id,idempotency_key)
);
alter table public.coop_funding_products enable row level security;
alter table public.coop_funding_contracts enable row level security;
alter table public.coop_funding_payments enable row level security;
alter table public.coop_funding_contract_events enable row level security;
revoke all on public.coop_funding_products,public.coop_funding_contracts,public.coop_funding_payments,
  public.coop_funding_contract_events from public,anon,authenticated,service_role;

create function private.coop_funding_scope(p_write boolean) returns uuid
language plpgsql stable set search_path='' as $$
declare c uuid:=public.get_request_erp_coop_id(); r jsonb;
begin
  if c is null or c is distinct from public.get_my_coop_id() or not private.coopco_promo_has_actor()
     or private.service_contract_closed(c) or not exists(select 1 from public.coops
       where id=c and is_active and coop_legal_type='social' and runtime_profile not in ('site_member','workforce_lite')) then
    raise insufficient_privilege; end if;
  r:=public.get_my_erp_runtime();
  if r->>'coop_id' is distinct from c::text or r->'is_active' is distinct from 'true'::jsonb
     or r->'modules'->'accounting' is distinct from 'true'::jsonb
     or (not coalesce(public.erp_can_access('accounting.edit'),false)
          and (p_write or not coalesce(public.erp_can_access('accounting.view'),false)))
     then raise insufficient_privilege; end if;
  return c;
end $$;
create function private.coop_funding_amount(p_data jsonb,p_key text) returns bigint
language plpgsql immutable set search_path='' as $$
declare raw text:=p_data->>p_key;
begin
  if raw is null or raw !~ '^[0-9]{1,14}$' then
    raise exception 'FUNDING_INVALID_AMOUNT' using errcode='22023'; end if;
  return raw::bigint;
end $$;
create function private.coop_funding_kst_date() returns date language sql stable set search_path='' as $$
  select (statement_timestamp() at time zone 'Asia/Seoul')::date
$$;

create function public.coop_funding_list_products() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(false);
begin
  return jsonb_build_object('coop_id',c,'can_edit',coalesce(public.erp_can_access('accounting.edit'),false),
   'items',(select coalesce(jsonb_agg(to_jsonb(p)-'created_by' order by p.created_at desc,p.id),'[]')
      from public.coop_funding_products p where coop_id=c));
end $$;

create function public.coop_funding_context() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c uuid;
begin
  c:=private.coop_funding_scope(false);
  return jsonb_build_object('allowed',true,'coop_id',c,'can_edit',coalesce(public.erp_can_access('accounting.edit'),false));
exception when insufficient_privilege then
  return '{"allowed":false}';
end $$;
revoke all on function public.coop_funding_context() from public,anon,authenticated,service_role;
grant execute on function public.coop_funding_context() to authenticated;

create function public.coop_funding_save_product(p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(true); p public.coop_funding_products;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>8000
     or p_data->>'annual_rate_pct' !~ '^[0-9]{1,2}([.][0-9]{1,2})?$'
     then raise exception 'FUNDING_INVALID_TERMS' using errcode='22023'; end if;
  insert into public.coop_funding_products(coop_id,product_name,annual_rate_pct,term_years,repayment_method,payout_cycle,early_cancel_policy_note,created_by)
  values(c,btrim(p_data->>'product_name'),(p_data->>'annual_rate_pct')::numeric,(p_data->>'term_years')::integer,
    p_data->>'repayment_method',p_data->>'payout_cycle',nullif(btrim(p_data->>'early_cancel_policy_note'),''),auth.uid()) returning * into p;
  return to_jsonb(p)-'created_by';
end $$;

create function public.coop_funding_find_members(p_search text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(true); q text:=btrim(p_search);
begin
  if length(q) not between 1 and 80 then return '[]'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(m)),'[]') from (
    select id,name,coalesce(nullif(btrim(member_number::text),''),member_id) as member_no
    from public.coop_members where coop_id=c and status in ('active','정상')
      and (strpos(name,q)>0 or coalesce(nullif(btrim(member_number::text),''),member_id)=q)
    order by name,id limit 30) m);
end $$;

create function public.coop_funding_list_contracts(p_before timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(false);
begin
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]') from (
    select f.id,f.contract_code,f.created_at,f.updated_at,f.product_id,p.product_name,m.name member_name,
      coalesce(nullif(btrim(m.member_number::text),''),m.member_id) member_no,
      f.principal_amount,f.remaining_principal,f.annual_rate_pct,f.term_years,f.repayment_method,f.payout_cycle,
      f.start_date,f.maturity_date,f.status,f.early_cancel_policy_note,
      greatest(coalesce(f.opening_paid_installments,0),coalesce(pay.last_installment,0))+1 next_installment,
      case when f.opening_last_payment_date is null then coalesce(pay.interest_gross,0) end prior_gross_interest,
      coalesce(f.opening_paid_interest_net,0)+coalesce(pay.interest_net,0) prior_net_interest
    from public.coop_funding_contracts f
    join public.coop_funding_products p on p.coop_id=f.coop_id and p.id=f.product_id
    join public.coop_members m on m.coop_id=f.coop_id and m.id=f.member_id
    cross join lateral (select max(installment_no) last_installment, sum(gross_interest) interest_gross,
      sum(gross_interest-national_income_tax-local_income_tax) interest_net
      from public.coop_funding_payments where coop_id=c and contract_id=f.id) pay
    where f.coop_id=c and (p_before is null or (f.created_at,f.id)<(p_before,p_before_id))
    order by f.created_at desc,f.id desc limit 100
  ) x);
end $$;

create function public.coop_funding_create_contract(p_product_id uuid,p_member_id uuid,p_principal_amount bigint,
  p_start_date date,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(true); p public.coop_funding_products; f public.coop_funding_contracts;
begin
  if p_request_id is null or p_principal_amount is null or p_start_date is null or p_start_date>private.coop_funding_kst_date()
    then raise exception 'FUNDING_INVALID_CONTRACT' using errcode='22023'; end if;
  select * into p from public.coop_funding_products where coop_id=c and id=p_product_id and is_active;
  if not found or not exists(select 1 from public.coop_members
    where coop_id=c and id=p_member_id and status in ('active','정상')) then raise insufficient_privilege; end if;
  insert into public.coop_funding_contracts(coop_id,product_id,member_id,contract_code,principal_amount,remaining_principal,
    annual_rate_pct,term_years,repayment_method,payout_cycle,early_cancel_policy_note,start_date,maturity_date,created_by,updated_by)
  values(c,p.id,p_member_id,p_request_id::text,p_principal_amount,p_principal_amount,p.annual_rate_pct,p.term_years,
    p.repayment_method,p.payout_cycle,p.early_cancel_policy_note,p_start_date,
    (p_start_date+make_interval(years=>p.term_years)-interval '1 day')::date,auth.uid(),auth.uid())
  on conflict(coop_id,contract_code) do nothing returning * into f;
  if not found then
    select * into f from public.coop_funding_contracts where coop_id=c and contract_code=p_request_id::text;
    if (f.product_id,f.member_id,f.principal_amount,f.start_date) is distinct from (p_product_id,p_member_id,p_principal_amount,p_start_date)
      then raise exception 'FUNDING_CONTRACT_EXISTS' using errcode='23505'; end if;
  end if;
  return jsonb_build_object('id',f.id,'contract_code',f.contract_code,'maturity_date',f.maturity_date);
end $$;

create function public.coop_funding_record_payment(p_contract_id uuid,p_idempotency_key uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  c uuid:=private.coop_funding_scope(true); f public.coop_funding_contracts; x public.coop_funding_payments;
  k text:=p_data->>'payment_kind'; d date:=(p_data->>'payment_date')::date; no integer:=(p_data->>'installment_no')::integer;
  paid bigint; gross bigint; nat bigint; loc bigint; net bigint; deduction bigint;
  prior bigint; next_no integer; mode text:=p_data->>'prior_interest_settlement'; after_principal bigint;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>12000 or p_idempotency_key is null
     then raise exception 'FUNDING_INVALID_PAYMENT' using errcode='22023'; end if;
  select * into f from public.coop_funding_contracts where coop_id=c and id=p_contract_id for update;
  if not found then raise insufficient_privilege; end if;
  select * into x from public.coop_funding_payments where coop_id=c and contract_id=f.id and idempotency_key=p_idempotency_key;
  if found then return jsonb_build_object('id',x.id,'remaining_principal',f.remaining_principal,'status',f.status); end if;
  if f.status not in ('active','extended') then raise exception 'FUNDING_CONTRACT_CLOSED' using errcode='22023'; end if;
  if (p_data->>'expected_updated_at')::timestamptz is distinct from f.updated_at
     then raise exception 'FUNDING_CONTRACT_CHANGED' using errcode='40001'; end if;
  if k is null or k not in ('interest','installment','principal','early_cancel') or d is null
     or d<f.start_date or d>private.coop_funding_kst_date()
     or p_data->'agreement_confirmed' is distinct from 'true'::jsonb
     or length(btrim(coalesce(p_data->>'tax_confirmed_note','')))=0 then
    raise exception 'FUNDING_PAYMENT_CONFIRMATION_REQUIRED' using errcode='22023'; end if;
  paid:=private.coop_funding_amount(p_data,'principal_paid');
  gross:=private.coop_funding_amount(p_data,'gross_interest');
  nat:=private.coop_funding_amount(p_data,'national_income_tax');
  loc:=private.coop_funding_amount(p_data,'local_income_tax');
  net:=private.coop_funding_amount(p_data,'net_amount');
  deduction:=case when p_data?'prior_interest_deduction' then private.coop_funding_amount(p_data,'prior_interest_deduction') else 0 end;
  after_principal:=f.remaining_principal-paid;
  if after_principal<0 or (k in ('principal','early_cancel') and after_principal<>0)
     or (k='principal' and d<f.maturity_date)
     or (f.opening_last_payment_date is not null and d<f.opening_last_payment_date)
     or exists(select 1 from public.coop_funding_payments where coop_id=c and contract_id=f.id and payment_date>d) then
    raise exception 'FUNDING_INVALID_BALANCE_OR_DATE' using errcode='22023'; end if;
  if k in ('interest','installment') then
    select greatest(coalesce(f.opening_paid_installments,0),coalesce(max(installment_no),0))+1
      into next_no from public.coop_funding_payments where coop_id=c and contract_id=f.id;
    if no is distinct from next_no or k<>(case when f.repayment_method='bullet' then 'interest' else 'installment' end)
       or (f.payout_cycle='maturity' and (d<f.maturity_date or (no>1 and f.extension_count=0))) then
      raise exception 'FUNDING_INVALID_INSTALLMENT' using errcode='22023'; end if;
  end if;
  if k='early_cancel' then
    select coalesce(f.opening_paid_interest_net,0)+coalesce(sum(gross_interest-national_income_tax-local_income_tax),0) into prior
      from public.coop_funding_payments where coop_id=c and contract_id=f.id;
    if (prior>0 and (mode is null or mode='none')) or (prior=0 and mode is distinct from 'none')
       or deduction>prior then raise exception 'FUNDING_PRIOR_INTEREST_REQUIRED' using errcode='22023'; end if;
  end if;
  insert into public.coop_funding_payments(coop_id,contract_id,idempotency_key,payment_date,payment_kind,installment_no,
    principal_paid,gross_interest,national_income_tax,local_income_tax,prior_interest_deduction,net_amount,
    agreement_confirmed,tax_confirmed_note,early_cancel_rate_pct,prior_interest_settlement,settlement_note,basis_note,created_by)
  values(c,f.id,p_idempotency_key,d,k,no,paid,gross,nat,loc,deduction,net,true,btrim(p_data->>'tax_confirmed_note'),
    (p_data->>'early_cancel_rate_pct')::numeric,mode,nullif(btrim(p_data->>'settlement_note'),''),nullif(btrim(p_data->>'basis_note'),''),auth.uid())
  returning * into x;
  update public.coop_funding_contracts set remaining_principal=after_principal,
    status=case when k='early_cancel' then 'cancelled' when after_principal=0 then 'repaid' else f.status end,
    closed_at=case when after_principal=0 then d end,updated_at=clock_timestamp(),updated_by=auth.uid()
  where coop_id=c and id=f.id returning * into f;
  return jsonb_build_object('id',x.id,'remaining_principal',f.remaining_principal,'status',f.status);
end $$;

create function public.coop_funding_update_status(p_contract_id uuid,p_idempotency_key uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(true); f public.coop_funding_contracts; e public.coop_funding_contract_events;
  d date:=(p_data->>'new_maturity_date')::date; rate numeric:=(p_data->>'applied_annual_rate_pct')::numeric;
begin
  if p_idempotency_key is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>8000
    then raise exception 'FUNDING_INVALID_EXTENSION' using errcode='22023'; end if;
  select * into f from public.coop_funding_contracts where coop_id=c and id=p_contract_id for update;
  if not found then raise insufficient_privilege; end if;
  select * into e from public.coop_funding_contract_events where coop_id=c and contract_id=f.id and idempotency_key=p_idempotency_key;
  if found then return jsonb_build_object('id',e.id,'maturity_date',e.new_maturity_date); end if;
  if (p_data->>'expected_updated_at')::timestamptz is distinct from f.updated_at
    then raise exception 'FUNDING_CONTRACT_CHANGED' using errcode='40001'; end if;
  if f.status not in ('active','extended') or d is null or d<=f.maturity_date
     or rate is null or rate not between 0 and 20 or rate<>round(rate,2) then
    raise exception 'FUNDING_INVALID_EXTENSION' using errcode='22023'; end if;
  insert into public.coop_funding_contract_events(coop_id,contract_id,idempotency_key,event_kind,previous_maturity_date,
    new_maturity_date,previous_rate_pct,applied_rate_pct,basis_note,recorded_by)
  values(c,f.id,p_idempotency_key,'extension',f.maturity_date,d,f.annual_rate_pct,rate,btrim(p_data->>'extension_basis_note'),auth.uid())
  returning * into e;
  update public.coop_funding_contracts set annual_rate_pct=rate,maturity_date=d,extension_count=extension_count+1,
    status='extended',updated_at=clock_timestamp(),updated_by=auth.uid() where coop_id=c and id=f.id;
  return jsonb_build_object('id',e.id,'maturity_date',d);
end $$;

revoke all on function private.coop_funding_scope(boolean),private.coop_funding_amount(jsonb,text),
  private.coop_funding_kst_date() from public,anon,authenticated,service_role;
revoke all on function public.coop_funding_list_products(),public.coop_funding_save_product(jsonb),
  public.coop_funding_list_contracts(timestamptz,uuid),public.coop_funding_find_members(text),
  public.coop_funding_create_contract(uuid,uuid,bigint,date,uuid),public.coop_funding_record_payment(uuid,uuid,jsonb),
  public.coop_funding_update_status(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.coop_funding_list_products(),public.coop_funding_save_product(jsonb),
  public.coop_funding_list_contracts(timestamptz,uuid),public.coop_funding_find_members(text),
  public.coop_funding_create_contract(uuid,uuid,bigint,date,uuid),public.coop_funding_record_payment(uuid,uuid,jsonb),
  public.coop_funding_update_status(uuid,uuid,jsonb) to authenticated;

create function private.coop_funding_import_member(c uuid, p jsonb) returns uuid
language plpgsql stable set search_path='' as $$
declare v_number text:=nullif(btrim(p->>'member_no'),''); nm text:=nullif(btrim(p->>'name'),'');
  v_phone text:=regexp_replace(coalesce(p->>'phone',''),'[^0-9]','','g'); ids uuid[];
begin
  if v_phone ~ '^10[0-9]{8}$' then v_phone:='0'||v_phone; end if;
  select array_agg(m.id) into ids from public.coop_members m where m.coop_id=c and m.status in ('정상','active')
    and (case when v_number is not null then coalesce(nullif(btrim(m.member_number::text),''),m.member_id)=v_number
         else v_phone ~ '^010[0-9]{8}$' and btrim(m.name)=nm
           and regexp_replace(coalesce(m.phone,''),'[^0-9]','','g')=v_phone end);
  if coalesce(cardinality(ids),0)<>1 then raise exception 'FUNDING_MEMBER_NOT_UNIQUE' using errcode='22023'; end if;
  return ids[1];
end $$;

create function private.coop_funding_import_one(c uuid,p public.coop_funding_products,r jsonb,hist jsonb,source_note text) returns uuid
language plpgsql set search_path='' as $$
declare
  v_contract_id uuid; code text:=btrim(r->>'contract_code'); member uuid;
  amount bigint:=private.coop_funding_amount(r,'principal_amount'); balance bigint:=private.coop_funding_amount(r,'remaining_principal');
  started date:=(r->>'start_date')::date; mature date:=(r->>'maturity_date')::date; st text:=r->>'status';
  op_no integer:=(r->>'opening_paid_installments')::integer; op_date date:=(r->>'opening_last_payment_date')::date;
  op_net bigint; op_note text:=nullif(btrim(r->>'opening_verified_note'),'');
  summed bigint:=0; last_on date; h jsonb; kind text; day date; pp bigint; early_count int:=0; last_kind text;
begin
  member:=private.coop_funding_import_member(c,r);
  if started is null or started>private.coop_funding_kst_date() or mature is null or mature<started
     or balance>amount or st is null or st not in ('active','extended','repaid','cancelled') then
    raise exception 'FUNDING_INVALID_CONTRACT' using errcode='22023'; end if;
  if r ? 'opening_paid_interest_net' then op_net:=private.coop_funding_amount(r,'opening_paid_interest_net');end if;
  if jsonb_array_length(hist)>0 then
    if length(coalesce(source_note,''))=0 or num_nonnulls(op_no,op_date,op_net,op_note)>0
      then raise exception 'FUNDING_IMPORT_HISTORY_CONFIRMATION' using errcode='22023';end if;
    for h in select value from jsonb_array_elements(hist) order by (value->>'payment_date')::date,value->>'installment_no'
    loop
      day:=(h->>'payment_date')::date;
      kind:=h->>'payment_kind';
      pp:=private.coop_funding_amount(h,'principal_paid');
      if day is null or day<started or day>private.coop_funding_kst_date() or summed=amount then
        raise exception 'FUNDING_IMPORT_INVALID_HISTORY' using errcode='22023';end if;
      if kind='early_cancel' then early_count:=early_count+1;end if;
      if kind in ('interest','installment') and kind<>(case when p.repayment_method='bullet' then 'interest' else 'installment' end) then
        raise exception 'FUNDING_IMPORT_INVALID_HISTORY' using errcode='22023';end if;
      summed:=summed+pp; last_on:=day;last_kind:=kind;
    end loop;
    if summed<>amount-balance or (st='cancelled') is distinct from (early_count=1 and last_kind='early_cancel') then
      raise exception 'FUNDING_IMPORT_INVALID_HISTORY' using errcode='22023';end if;
  elsif balance<>amount or num_nonnulls(op_no,op_date,op_net,op_note)>0 or st in ('repaid','cancelled') then
    if num_nonnulls(op_no,op_date,op_net,op_note)<>4 or op_date<started or op_date>private.coop_funding_kst_date()
      then raise exception 'FUNDING_IMPORT_OPENING_REQUIRED' using errcode='22023'; end if;
    last_on:=op_date;
  end if;
  insert into public.coop_funding_contracts(coop_id,product_id,member_id,contract_code,principal_amount,remaining_principal,
    annual_rate_pct,term_years,repayment_method,payout_cycle,early_cancel_policy_note,start_date,maturity_date,
    opening_paid_installments,opening_last_payment_date,opening_paid_interest_net,opening_verified_note,opening_principal_paid,
    status,closed_at,created_by,updated_by)
  values(c,p.id,member,code,amount,balance,p.annual_rate_pct,p.term_years,p.repayment_method,p.payout_cycle,p.early_cancel_policy_note,
    started,mature,op_no,op_date,op_net,op_note,case when op_date is null then 0 else amount-balance end,
    st,case when balance=0 then last_on end,auth.uid(),auth.uid()) returning id into v_contract_id;
  if jsonb_array_length(hist)>0 then
    insert into public.coop_funding_payments(coop_id,contract_id,idempotency_key,payment_date,payment_kind,installment_no,
      principal_paid,gross_interest,national_income_tax,local_income_tax,net_amount,prior_interest_deduction,
      agreement_confirmed,tax_confirmed_note,early_cancel_rate_pct,prior_interest_settlement,settlement_note,basis_note,created_by)
    select c,v_contract_id,gen_random_uuid(),(j->>'payment_date')::date,j->>'payment_kind',(j->>'installment_no')::int,
      private.coop_funding_amount(j,'principal_paid'),private.coop_funding_amount(j,'gross_interest'),
      private.coop_funding_amount(j,'national_income_tax'),private.coop_funding_amount(j,'local_income_tax'),
      private.coop_funding_amount(j,'net_amount'),
      case when j?'prior_interest_deduction' then private.coop_funding_amount(j,'prior_interest_deduction') else 0 end,
      true,source_note,(j->>'early_cancel_rate_pct')::numeric,j->>'prior_interest_settlement',
      j->>'settlement_note',j->>'basis_note',auth.uid()
    from jsonb_array_elements(hist) j;
    if exists(select 1 from (select count(*) cnt,max(installment_no) last_no from public.coop_funding_payments pay
      where pay.contract_id=v_contract_id and installment_no is not null) x where cnt<>last_no)
      then raise exception 'FUNDING_IMPORT_HISTORY_SEQUENCE' using errcode='22023'; end if;
  end if;
  return v_contract_id;
end $$;

create function public.coop_funding_bulk_import(p_product_id uuid,p_rows jsonb,p_history jsonb default '[]',
  p_history_basis_note text default null,p_preview boolean default true) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c uuid:=private.coop_funding_scope(true); p public.coop_funding_products; r record; code text;
  h jsonb; out jsonb:='[]'; reason text; n int:=0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(p_history) is distinct from 'array'
     or octet_length(p_rows::text)+octet_length(p_history::text)>1500000 or p_preview is null then
    raise exception 'FUNDING_IMPORT_INVALID' using errcode='22023'; end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or jsonb_array_length(p_history)>5000
     or exists(select 1 from jsonb_array_elements(p_history) x where not exists(
          select 1 from jsonb_array_elements(p_rows) y where btrim(x->>'contract_code')=btrim(y->>'contract_code'))) then
    raise exception 'FUNDING_IMPORT_INVALID' using errcode='22023'; end if;
  select * into p from public.coop_funding_products where coop_id=c and id=p_product_id and is_active;
  if not found then raise insufficient_privilege; end if;
  if not p_preview then perform pg_advisory_xact_lock(hashtextextended('coop-funding-import:'||c,0));end if;
  for r in select value,row_number from jsonb_array_elements(p_rows) with ordinality t(value,row_number) loop
    code:=btrim(r.value->>'contract_code');reason:=null;
    if code is null or length(code) not between 1 and 100 then reason:='FUNDING_CODE_REQUIRED';
    elsif (select count(*) from jsonb_array_elements(p_rows) x where btrim(x->>'contract_code')=code)>1 then
      reason:='FUNDING_DUPLICATE_CODE';
    elsif exists(select 1 from public.coop_funding_contracts where coop_id=c and contract_code=code) then
      out:=out||jsonb_build_array(jsonb_build_object('row',r.row_number,'status','exists'));
      continue;
    else
      select coalesce(jsonb_agg(x),'[]') into h from jsonb_array_elements(p_history) x where btrim(x->>'contract_code')=code;
      begin
        perform private.coop_funding_import_one(c,p,r.value,h,nullif(btrim(p_history_basis_note),''));
        if p_preview then raise sqlstate 'P7001'; end if;
      exception when sqlstate 'P7001' then null; -- preview rolls back the row and its history
      when integrity_constraint_violation or data_exception then
        get stacked diagnostics reason=message_text;
        if reason not like 'FUNDING_%' then reason:='FUNDING_IMPORT_INVALID_ROW';end if;
      end;
    end if;
    if reason is not null and not p_preview then raise exception '% (row %)',reason,r.row_number using errcode='22023';end if;
    if reason is null and not p_preview then n:=n+1;end if;
    out:=out||jsonb_build_array(jsonb_build_object('row',r.row_number,'status',case when reason is null then 'valid' else 'invalid' end,'reason',reason));
  end loop;
  return jsonb_build_object('rows',out,'applied_count',n);
end $$;
revoke all on function private.coop_funding_import_member(uuid,jsonb),
  private.coop_funding_import_one(uuid,public.coop_funding_products,jsonb,jsonb,text),
  public.coop_funding_bulk_import(uuid,jsonb,jsonb,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.coop_funding_bulk_import(uuid,jsonb,jsonb,text,boolean) to authenticated;
