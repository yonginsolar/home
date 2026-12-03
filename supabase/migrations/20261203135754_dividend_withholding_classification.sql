-- Tax treatment is independent of gross allocation and bank file format.
-- Existing items keep NULL classification; never backfill finalized amounts.
-- Reject replacing a concurrently changed production function.
do $$
declare f record;
begin
  for f in select * from (values
    ('public.calculate_capital_dividend_batch(uuid,boolean,text[])', '517c37444b8d3a30bf43258a15eb3a67'),
    ('public.calculate_usage_dividend_batch(uuid,boolean)', 'd0f79ab6d38763ea0addfcb38f3076bb'),
    ('public.finalize_dividend_batch_with_payment_policy(uuid,date,timestamp with time zone)', '50d0e25ae08d5d26f100b4bae4ca4be6'),
    ('public.finalize_dividend_batch(uuid,date)', 'c0795bc854aec49ae7feebb2d4f7fd84'),
    ('public.get_dividend_bank_transfer_rows(uuid,text,text)', 'd09fb699b90fe65df62abaea6e0f1500'),
    ('public.get_dividend_payment_run_rows(uuid)', 'b3627a2c06bc181b82a5bf1d44bb4c81'),
    ('public.get_dividend_tax_ledger_rows(uuid)', '297ab9a62889fadf4f60c12dd5d667ba'),
    ('public.get_dividend_withholding_summary(uuid)', '4582fe6e4911fc96188f54c7e1ff3dc5'),
    ('public.prepare_dividend_payment_run(uuid,text,text,text,text)', 'dad9fb2694232b9cd2c5884965512d46')
  ) as expected(signature,digest) loop
    if md5(pg_get_functiondef(to_regprocedure(f.signature))) is distinct from f.digest then
      raise exception 'DIVIDEND_FUNCTION_BASE_CHANGED: %', f.signature;
    end if;
  end loop;
end
$$;

alter table public.coop_dividend_batch_items
  add column member_type_snapshot text,
  add column business_number_snapshot text,
  add column biz_middle_code_snapshot text,
  add column tax_classification text,
  add column withholding_required boolean,
  add column withholding_review_required boolean not null default false,
  add column withholding_override_applied boolean not null default false,
  add column withholding_override_reason text,
  add column withholding_override_by uuid,
  add column withholding_override_at timestamptz,
  add column withholding_small_amount boolean not null default false;

-- Only an explicit, evidenced confirmation by a dividend administrator is used.
-- No inference of residency from nationality, name, or identification number.
create table private.coop_dividend_nonresident_reviews (
  coop_id uuid not null,
  member_uuid uuid not null references public.coop_members(id) on delete cascade,
  is_nonresident boolean not null,
  reason text not null check (char_length(reason) between 2 and 300),
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default now(),
  primary key (coop_id, member_uuid)
);
alter table private.coop_dividend_nonresident_reviews enable row level security;
revoke all on private.coop_dividend_nonresident_reviews from public, anon, authenticated, service_role;

create function public.dividend_classify_withholding(p_member_type text, p_business_number text)
returns table(member_type_snapshot text, business_number_snapshot text, biz_middle_code_snapshot text,
              tax_classification text, withholding_required boolean, review_required boolean)
language sql immutable security invoker set search_path = pg_catalog as $$
  with input as (
    select coalesce(nullif(btrim(p_member_type), ''), '개인') as member_type,
           case when btrim(p_business_number) ~ '^[0-9]{10}$|^[0-9]{3}-[0-9]{2}-[0-9]{5}$'
                then replace(btrim(p_business_number), '-', '') end as digits
  ), code as (
    select member_type, case when member_type = '단체' then digits end as digits,
           case when member_type = '단체' then substr(digits, 4, 2) end as middle
    from input
  ), classified as (
    select *, case
      when member_type = '개인' then 'individual'
      when middle in ('80', '89') then 'unincorporated_group'
      when middle in ('81', '85', '86', '87', '88') then 'domestic_for_profit_corp'
      when middle = '82' then 'nonprofit_or_deemed_corp'
      when middle = '83' then 'government_entity'
      when middle = '84' then 'foreign_corp_review'
      when middle between '01' and '79' or middle between '90' and '99' then 'sole_proprietor'
      else 'missing_or_invalid_biz_no' end as tax_class
    from code
  )
  select member_type, digits, middle, tax_class,
    case when tax_class in ('foreign_corp_review', 'missing_or_invalid_biz_no') then null
         else tax_class in ('individual', 'unincorporated_group', 'sole_proprietor') end,
    tax_class in ('foreign_corp_review', 'missing_or_invalid_biz_no')
  from classified;
$$;
revoke all on function public.dividend_classify_withholding(text,text) from public, anon, authenticated, service_role;
grant execute on function public.dividend_classify_withholding(text,text) to authenticated, service_role;

create function private.dividend_withholding_amounts(
  p_gross numeric, p_apply boolean, p_rate numeric, p_local_rate numeric, p_rounding text
)
returns table(income_tax numeric, local_tax numeric, small_amount boolean)
language sql immutable security invoker set search_path = pg_catalog as $$
  -- Income Tax Act §86: test the income tax, not gross or combined tax.
  with computed as (
    select p_gross * p_rate as computed_income
  )
  select case when p_apply is true and computed_income >= 1000
              then public.dividend_apply_rounding(computed_income, p_rounding) else 0 end,
         case when p_apply is true and computed_income >= 1000
              then public.dividend_apply_rounding(p_gross * p_local_rate, p_rounding) else 0 end,
         p_apply is true and computed_income < 1000
  from computed;
$$;

create function private.dividend_withholding_lock(p_coop uuid)
returns void language sql volatile security invoker set search_path = pg_catalog as $$
  select pg_advisory_xact_lock(hashtextextended('dividend_withholding:' || p_coop::text, 0));
$$;

create function private.dividend_withholding_choices(p_coop uuid, p_batch uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_uuid', i.member_uuid, 'type', i.member_type_snapshot, 'number', i.business_number_snapshot,
    'decision', i.withholding_required, 'reason', i.withholding_override_reason,
    'actor', i.withholding_override_by, 'stamp', i.withholding_override_at)), '[]'::jsonb)
  from public.coop_dividend_batch_items i
  where i.coop_id = p_coop and i.batch_id = p_batch and i.withholding_override_applied;
$$;

create function private.refresh_dividend_withholding(
  p_coop uuid, p_batch uuid, p_choices jsonb, p_member uuid default null
)
returns void language sql volatile security invoker set search_path = pg_catalog as $$
  with assigned as (
    select i.id, i.gross_amount, b.income_tax_rate, b.local_income_tax_rate, b.rounding_rule,
      c.member_type_snapshot, c.business_number_snapshot, c.biz_middle_code_snapshot,
      case when c.tax_classification <> 'foreign_corp_review' and r.is_nonresident is true
           then 'nonresident_review' else c.tax_classification end as tax_classification,
      case when c.tax_classification = 'foreign_corp_review' or r.is_nonresident is true then null
           when o.member_uuid is not null then o.decision else c.withholding_required end as apply,
      case when c.tax_classification = 'foreign_corp_review' or r.is_nonresident is true then true
           when o.member_uuid is not null then false else c.review_required end as review,
      o.member_uuid is not null and c.tax_classification <> 'foreign_corp_review'
           and r.is_nonresident is not true as manual, o.reason, o.actor, o.stamp
    from public.coop_dividend_batch_items i
    join public.coop_dividend_batches b on b.id = i.batch_id and b.coop_id = i.coop_id
    left join public.coop_members m on m.id = i.member_uuid and m.coop_id = i.coop_id
    left join private.coop_dividend_nonresident_reviews r on r.coop_id = i.coop_id and r.member_uuid = i.member_uuid
    cross join lateral public.dividend_classify_withholding(
      case when m.id is null then '단체' else m.member_type end, m.business_number) c
    left join jsonb_to_recordset(p_choices) o(member_uuid uuid, type text, number text,
         decision boolean, reason text, actor uuid, stamp timestamptz)
      on o.member_uuid = i.member_uuid and o.type is not distinct from c.member_type_snapshot
       and o.number is not distinct from c.business_number_snapshot
    where i.coop_id = p_coop and i.batch_id = p_batch and (p_member is null or i.member_uuid = p_member)
      and b.status in ('DRAFT','CALCULATED','REVIEW_READY','REVISION_REQUIRED','GENERAL_MEETING_APPROVED') and b.finalized_at is null
  )
  update public.coop_dividend_batch_items i set
    member_type_snapshot = a.member_type_snapshot, business_number_snapshot = a.business_number_snapshot,
    biz_middle_code_snapshot = a.biz_middle_code_snapshot, tax_classification = a.tax_classification,
    withholding_required = a.apply, withholding_review_required = a.review,
    withholding_override_applied = a.manual, withholding_override_reason = case when a.manual then a.reason end,
    withholding_override_by = case when a.manual then a.actor end,
    withholding_override_at = case when a.manual then a.stamp end, withholding_small_amount = t.small_amount,
    income_tax_amount = t.income_tax, local_income_tax_amount = t.local_tax,
    net_amount = a.gross_amount - t.income_tax - t.local_tax, updated_at = now()
  from assigned a
  cross join lateral private.dividend_withholding_amounts(a.gross_amount, a.apply, a.income_tax_rate,
                                                        a.local_income_tax_rate, a.rounding_rule) t
  where i.id = a.id;
$$;

create function private.assert_dividend_withholding_ready(p_coop uuid, p_batch uuid, p_legacy_allowed boolean)
returns void language plpgsql stable security invoker set search_path = pg_catalog as $$
declare v_review integer; v_stale integer;
begin
  select count(*) filter (where i.withholding_review_required or
      (i.tax_classification is not null and (
         i.tax_classification in ('foreign_corp_review','nonresident_review')
         or r.is_nonresident is true or i.withholding_required is null))),
    count(*) filter (where i.tax_classification is null or
      (not p_legacy_allowed and (m.id is null or
        i.member_type_snapshot is distinct from c.member_type_snapshot or
        i.business_number_snapshot is distinct from c.business_number_snapshot)))
  into v_review, v_stale
  from public.coop_dividend_batch_items i
  left join private.coop_dividend_nonresident_reviews r on r.coop_id = i.coop_id and r.member_uuid = i.member_uuid
  left join public.coop_members m on not p_legacy_allowed and m.id=i.member_uuid and m.coop_id=i.coop_id
  cross join lateral public.dividend_classify_withholding(m.member_type,m.business_number)c
  where i.coop_id = p_coop and i.batch_id = p_batch and i.gross_amount > 0 and i.payment_status <> 'CANCELED';
  if v_review > 0 then
    raise exception using errcode='PT409', message=format(
      '원천징수 확인 또는 별도 처리가 필요한 조합원이 %s명 있습니다.', v_review),
      detail='DIVIDEND_WITHHOLDING_REVIEW_REQUIRED';
  end if;
  if v_stale > 0 and not p_legacy_allowed then
    raise exception using errcode='PT409', message='미리보기에서 원천징수 다시 판별을 실행해 주세요.',
      detail='DIVIDEND_WITHHOLDING_RECALCULATION_REQUIRED';
  end if;
end;
$$;

-- The active clients only read item rows; calculation and payment already use RPCs.
-- In particular, raw updates cannot clear review, change tax or fabricate legacy rows.
revoke insert, update, delete on public.coop_dividend_batch_items from authenticated;
revoke update on public.coop_dividend_batches from authenticated;
create function private.guard_dividend_draft_insert()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
begin
  if current_user in ('anon','authenticated') and
     (new.status <> 'DRAFT' or new.finalized_at is not null or new.finalized_by is not null
      or new.member_visible_at is not null or new.payment_accounts_locked_at is not null
      or new.payment_approval_id is not null or new.accrual_journal_trans_id is not null) then
    raise exception using errcode='42501', message='DIVIDEND_DRAFT_INSERT_ONLY';
  end if;
  return new;
end;
$$;
create trigger guard_dividend_draft_insert before insert on public.coop_dividend_batches
  for each row execute function private.guard_dividend_draft_insert();

create function public.set_dividend_item_withholding_override(
  p_batch_id uuid, p_item_id uuid, p_withholding_required boolean, p_reason text,
  p_tax_residency text default null
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_coop uuid := public.get_my_coop_id(); v_actor uuid := auth.uid();
  v_batch public.coop_dividend_batches%rowtype; v_item public.coop_dividend_batch_items%rowtype;
  v_reason text := btrim(p_reason); v_choices jsonb;
  v_type text; v_number text; v_class text;
begin
  if v_actor is null or v_coop is null or not coalesce(public.is_dividend_admin(),false) then
    raise exception using errcode='42501', message='DIVIDEND_ADMIN_REQUIRED';
  end if;
  perform private.assert_cooperative_dividends(v_coop);
  select * into v_batch from public.coop_dividend_batches b where b.id = p_batch_id and b.coop_id = v_coop for update;
  if not found then
    raise exception using errcode='42501', message='DIVIDEND_BATCH_NOT_FOUND';
  end if;
  if v_batch.status not in ('DRAFT','CALCULATED','REVIEW_READY','REVISION_REQUIRED','GENERAL_MEETING_APPROVED')
     or v_batch.finalized_at is not null or v_batch.draft_archived_at is not null then
    raise exception using errcode='PT409', message='미확정 배당 회차만 원천징수를 변경할 수 있습니다.';
  end if;
  perform private.dividend_withholding_lock(v_coop);
  v_choices := private.dividend_withholding_choices(v_coop,p_batch_id);
  if p_item_id is null then
    if p_withholding_required is not null or p_tax_residency is not null or nullif(v_reason,'') is not null then
      raise exception using errcode='22023', message='DIVIDEND_ITEM_REQUIRED';
    end if;
    perform private.refresh_dividend_withholding(v_coop,p_batch_id,v_choices);
  else
    select * into v_item from public.coop_dividend_batch_items i
    where i.coop_id = v_coop and i.batch_id = p_batch_id and i.id = p_item_id
      and i.payment_status = 'NOT_READY' and i.gross_amount > 0;
    if not found then raise exception using errcode='42501', message='DIVIDEND_ITEM_NOT_FOUND'; end if;
    if (p_withholding_required is not null or p_tax_residency is not null)
       and coalesce(char_length(v_reason),0) not between 2 and 300 then
      raise exception using errcode='22023', message='사유를 2~300자로 입력해 주세요.';
    end if;
    select c.member_type_snapshot, c.business_number_snapshot, c.tax_classification into v_type,v_number,v_class
    from public.coop_members m cross join lateral public.dividend_classify_withholding(m.member_type,m.business_number)c
    where m.id = v_item.member_uuid and m.coop_id = v_coop for share of m;
    if not found then raise exception using errcode='PT409', message='조합원 정보를 먼저 확인해 주세요.'; end if;
    if p_tax_residency is not null then
      if p_tax_residency not in ('nonresident','resident') or p_withholding_required is not null
         or v_type <> '개인' then
        raise exception using errcode='22023', message='DIVIDEND_RESIDENCY_CONFIRMATION_INVALID';
      end if;
      insert into private.coop_dividend_nonresident_reviews(coop_id,member_uuid,is_nonresident,reason,confirmed_by)
      values(v_coop,v_item.member_uuid,p_tax_residency='nonresident',v_reason,v_actor)
      on conflict(coop_id,member_uuid) do update set is_nonresident=excluded.is_nonresident,
        reason=excluded.reason,confirmed_by=excluded.confirmed_by,confirmed_at=now();
    elsif p_withholding_required is not null and (v_class = 'foreign_corp_review' or exists (
        select 1 from private.coop_dividend_nonresident_reviews r
        where r.coop_id=v_coop and r.member_uuid=v_item.member_uuid and r.is_nonresident)) then
      raise exception using errcode='PT409', message='외국법인·비거주자의 배당은 별도 처리 대상입니다.';
    end if;
    select coalesce(jsonb_agg(c.value),'[]'::jsonb) into v_choices
    from jsonb_array_elements(v_choices)c where c.value->>'member_uuid' <> v_item.member_uuid::text;
    if p_withholding_required is not null then
      v_choices := v_choices || jsonb_build_array(jsonb_build_object(
        'member_uuid',v_item.member_uuid,'type',v_type,'number',v_number,'decision',p_withholding_required,
        'reason',v_reason,'actor',v_actor,'stamp',now()));
    end if;
    perform private.refresh_dividend_withholding(v_coop,p_batch_id,v_choices,v_item.member_uuid);
  end if;
  update public.coop_dividend_batches set updated_at=now() where id=p_batch_id and coop_id=v_coop;
  return jsonb_build_object('batch_id',p_batch_id,'item_id',p_item_id);
end;
$$;

revoke all on function private.dividend_withholding_amounts(numeric,boolean,numeric,numeric,text),
 private.dividend_withholding_lock(uuid), private.dividend_withholding_choices(uuid,uuid),
 private.refresh_dividend_withholding(uuid,uuid,jsonb,uuid), private.assert_dividend_withholding_ready(uuid,uuid,boolean),
 private.guard_dividend_draft_insert() from public, anon, authenticated, service_role;
revoke all on function public.set_dividend_item_withholding_override(uuid,uuid,boolean,text,text)
 from public, anon, authenticated, service_role;
grant execute on function public.set_dividend_item_withholding_override(uuid,uuid,boolean,text,text) to authenticated;

-- Current production definitions with only the tax-calculation/export hooks changed.

CREATE OR REPLACE FUNCTION public.calculate_capital_dividend_batch(p_batch_id uuid, p_confirm_replace boolean DEFAULT true, p_capital_statuses text[] DEFAULT ARRAY['완료'::text, '전표완료'::text])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_batch public.coop_dividend_batches%rowtype;
  v_total_days integer;
  v_settings jsonb;
  v_capital_pool_won numeric;
  v_paid_total numeric;
  v_weight_total numeric;
  v_annual_rate_basis_total numeric;
  v_legal_cap numeric;
  v_inserted_count integer := 0;
  v_capital_gross_total numeric := 0;
  v_income_tax_total numeric := 0;
  v_local_tax_total numeric := 0;
  v_net_total numeric := 0;
  v_withholding_choices jsonb;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if v_coop_id is null then
    raise exception '현재 조합을 확인할 수 없습니다.';
  end if;

  if not public.is_dividend_admin() then
    raise exception '배당금을 계산할 권한이 없습니다.';
  end if;

  if p_capital_statuses is distinct from array['완료','전표완료']::text[] then
    raise exception '배당 계산에는 납입 완료된 출자금만 사용할 수 있습니다.';
  end if;

  if p_batch_id is null then
    raise exception '배당 회차 ID가 필요합니다.';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches
   where id = p_batch_id
     and coop_id = v_coop_id
   for update;

  if not found then
    raise exception '배당 회차를 찾을 수 없거나 현재 조합 권한이 없습니다.';
  end if;

  if v_batch.status in ('GENERAL_MEETING_APPROVED', 'FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID', 'PAID') then
    raise exception '확정 또는 지급 단계의 배당 회차는 다시 계산할 수 없습니다. 현재 상태: %', v_batch.status;
  end if;

  if v_batch.draft_archived_at is not null or v_batch.finalized_at is not null
      or v_batch.status not in ('DRAFT','CALCULATED','REVIEW_READY','REVISION_REQUIRED') then
    raise exception using errcode='PT409', message='미확정 배당 회차만 다시 계산할 수 있습니다.';
  end if;
  perform private.dividend_withholding_lock(v_coop_id);
  v_withholding_choices := private.dividend_withholding_choices(v_coop_id, p_batch_id);

  if v_batch.capital_basis_start is null or v_batch.capital_basis_end is null then
    raise exception '출자금 계산기간이 필요합니다.';
  end if;

  if v_batch.capital_basis_end < v_batch.capital_basis_start then
    raise exception '출자금 계산 종료일은 시작일보다 빠를 수 없습니다.';
  end if;

  if v_batch.capital_calculation_method is null then
    v_settings := private.dividend_settings();
    if not (v_settings->>'configured')::boolean then raise exception '배당 산출 방법을 먼저 설정해 주세요.';end if;
    update public.coop_dividend_batches set capital_calculation_method=v_settings->>'method' where id=p_batch_id and coop_id=v_coop_id returning * into v_batch;
  end if;

  v_total_days := v_batch.capital_basis_end - v_batch.capital_basis_start + 1;
  if v_total_days <= 0 then
    raise exception '출자금 보유일수 계산기간이 올바르지 않습니다.';
  end if;

  v_capital_pool_won := public.dividend_apply_rounding(v_batch.capital_dividend_pool, v_batch.rounding_rule);
  if v_capital_pool_won <= 0 then
    raise exception '출자금 배당 재원은 0보다 커야 합니다.';
  end if;

  if exists (
    select 1
      from public.coop_dividend_batch_items i
     where i.coop_id = v_coop_id
       and i.batch_id = p_batch_id
  ) and not p_confirm_replace then
    raise exception '이미 계산된 배당 항목이 있습니다. 재계산하려면 p_confirm_replace=true로 호출하세요.';
  end if;

  drop table if exists pg_temp.tmp_capital_basis;
  drop table if exists pg_temp.tmp_capital_distribution;

  create temporary table tmp_capital_basis on commit drop as
  select *
    from private.dividend_capital_basis(
      v_coop_id, v_batch.capital_basis_start, v_batch.capital_basis_end,
      v_batch.capital_calculation_method, v_batch.capital_share_unit_snapshot
    );

  select
    coalesce(sum(paid_amount), 0),
    coalesce(sum(weighted_amount_days), 0),
    coalesce(sum(annual_rate_basis_amount), 0)
    into v_paid_total, v_weight_total, v_annual_rate_basis_total
    from tmp_capital_basis;

  if v_paid_total <= 0 or v_weight_total <= 0 or v_annual_rate_basis_total <= 0 then
    raise exception '출자금 배당 계산 대상 납입 원장이 없습니다.';
  end if;

  v_legal_cap := floor(v_paid_total * 0.10);
  if v_capital_pool_won > v_legal_cap then
    raise exception
      '출자금 배당 재원이 납입출자금 10%% 한도를 초과했습니다. 재원: %, 한도: %',
      v_capital_pool_won,
      v_legal_cap;
  end if;

  delete from public.coop_dividend_batch_items
   where coop_id = v_coop_id
     and batch_id = p_batch_id;

  create temporary table tmp_capital_distribution on commit drop as
  with raw_distribution as (
    select
      b.*,
      (
        v_capital_pool_won
        * b.annual_rate_basis_amount
        / nullif(v_annual_rate_basis_total, 0)
      ) as raw_gross
    from tmp_capital_basis b
  ),
  floored as (
    select
      r.*,
      floor(r.raw_gross) as base_gross,
      r.raw_gross - floor(r.raw_gross) as remainder_fraction
    from raw_distribution r
  ),
  ranked as (
    select
      f.*,
      row_number() over (
        order by
          f.remainder_fraction desc,
          f.annual_rate_basis_amount desc,
          f.weighted_amount_days desc,
          f.member_no asc
      ) as remainder_rank,
      (v_capital_pool_won - sum(f.base_gross) over ())::integer as remainder_won
    from floored f
  )
  select
    member_uuid,
    member_no,
    member_name,
    rrn_encrypted_ref,
    bank_name,
    bank_account,
    bank_holder,
    paid_amount,
    weighted_amount_days,
    average_amount,
    annual_rate_basis_amount,
    monthly_shares,
    base_gross
      + case
          when remainder_rank <= greatest(remainder_won, 0) then 1
          else 0
        end as capital_gross
  from ranked;

  insert into public.coop_dividend_batch_items (
    coop_id,
    batch_id,
    member_uuid,
    member_no_snapshot,
    member_name_snapshot,
    resident_registration_encrypted_ref,
    bank_name_snapshot,
    bank_account_snapshot,
    bank_holder_snapshot,
    capital_paid_amount_snapshot,
    capital_weighted_amount_days,
    capital_average_amount,
    capital_annual_rate_basis_amount,
    capital_monthly_share_total,
    capital_dividend_gross,
    usage_reward_amount,
    usage_dividend_gross,
    gross_amount,
    income_tax_amount,
    local_income_tax_amount,
    net_amount,
    payment_status
  )
  select
    v_coop_id,
    p_batch_id,
    d.member_uuid,
    d.member_no,
    d.member_name,
    d.rrn_encrypted_ref,
    d.bank_name,
    d.bank_account,
    d.bank_holder,
    d.paid_amount,
    d.weighted_amount_days,
    d.average_amount,
    d.annual_rate_basis_amount,
    d.monthly_shares,
    d.capital_gross,
    0,
    0,
    d.capital_gross,
    0,
    0,
    d.capital_gross,
    'NOT_READY'
  from tmp_capital_distribution d
  where d.capital_gross > 0;

  get diagnostics v_inserted_count = row_count;

  insert into public.coop_dividend_item_sources (
    coop_id,
    batch_id,
    item_id,
    source_kind,
    source_text_key,
    amount,
    note
  )
  select
    v_coop_id,
    p_batch_id,
    i.id,
    'CAPITAL_LEDGER',
    'ref_members:' || rm.id::text,
    rm.amount::numeric,
    concat_ws(
      ' / ',
      'deposit_date=' || rm.deposit_date::text,
      'status=' || coalesce(rm.status, ''),
      nullif(rm.note, '')
    )
  from public.ref_members rm
  join public.coop_dividend_batch_items i
    on i.coop_id = rm.coop_id
   and i.batch_id = p_batch_id
   and i.member_no_snapshot = rm.member_id
  where rm.coop_id = v_coop_id
    and rm.deposit_date is not null
    and rm.deposit_date <= v_batch.capital_basis_end
    and rm.amount is not null
    and (
      p_capital_statuses is null
      or cardinality(p_capital_statuses) = 0
      or rm.status = any(p_capital_statuses)
    );

  perform private.refresh_dividend_withholding(v_coop_id, p_batch_id, v_withholding_choices);

  select
    coalesce(sum(capital_dividend_gross), 0),
    coalesce(sum(income_tax_amount), 0),
    coalesce(sum(local_income_tax_amount), 0),
    coalesce(sum(net_amount), 0)
    into
      v_capital_gross_total,
      v_income_tax_total,
      v_local_tax_total,
      v_net_total
    from public.coop_dividend_batch_items
   where coop_id = v_coop_id
     and batch_id = p_batch_id;

  update public.coop_dividend_batches
     set capital_dividend_pool = v_capital_gross_total,
         total_gross_amount = v_capital_gross_total + usage_dividend_pool,
         status = case
           when status in ('DRAFT', 'CALCULATED') then 'CALCULATED'
           else status
         end,
         updated_at = now()
   where id = p_batch_id
     and coop_id = v_coop_id;

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'status', 'CALCULATED',
    'basis_start', v_batch.capital_basis_start,
    'basis_end', v_batch.capital_basis_end,
    'basis_days_inclusive', v_total_days,
    'member_count', v_inserted_count,
    'paid_capital_total', v_paid_total,
    'weighted_amount_days_total', v_weight_total,
    'annual_rate_basis_total', v_annual_rate_basis_total,
    'calculation_method', v_batch.capital_calculation_method,
    'legal_capital_dividend_limit', v_legal_cap,
    'capital_dividend_gross_total', v_capital_gross_total,
    'income_tax_total', v_income_tax_total,
    'local_income_tax_total', v_local_tax_total,
    'net_total', v_net_total
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.calculate_usage_dividend_batch(p_batch_id uuid, p_confirm_replace boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_batch public.coop_dividend_batches%rowtype;
  v_usage_basis_total numeric := 0;
  v_usage_pool_won numeric := 0;
  v_inserted_count integer := 0;
  v_usage_gross_total numeric := 0;
  v_total_gross numeric := 0;
  v_income_tax_total numeric := 0;
  v_local_tax_total numeric := 0;
  v_net_total numeric := 0;
  v_withholding_choices jsonb;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if v_coop_id is null then
    raise exception '현재 조합을 확인할 수 없습니다.';
  end if;

  if not public.is_dividend_admin() then
    raise exception '이용실적 배당을 계산할 권한이 없습니다.';
  end if;

  if p_batch_id is null then
    raise exception '배당 회차 ID가 필요합니다.';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches
   where id = p_batch_id
     and coop_id = v_coop_id
   for update;

  if not found then
    raise exception '배당 회차를 찾을 수 없거나 현재 조합 권한이 없습니다.';
  end if;

  if v_batch.status in ('GENERAL_MEETING_APPROVED', 'FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID', 'PAID') then
    raise exception '확정 또는 지급 단계의 배당 회차는 다시 계산할 수 없습니다. 현재 상태: %', v_batch.status;
  end if;

  if v_batch.draft_archived_at is not null or v_batch.finalized_at is not null
      or v_batch.status not in ('DRAFT','CALCULATED','REVIEW_READY','REVISION_REQUIRED') then
    raise exception using errcode='PT409', message='미확정 배당 회차만 다시 계산할 수 있습니다.';
  end if;
  perform private.dividend_withholding_lock(v_coop_id);
  v_withholding_choices := private.dividend_withholding_choices(v_coop_id, p_batch_id);

  if v_batch.usage_basis_start is null or v_batch.usage_basis_end is null then
    raise exception '이용실적 계산기간이 필요합니다.';
  end if;

  if v_batch.usage_basis_end < v_batch.usage_basis_start then
    raise exception '이용실적 계산 종료일은 시작일보다 빠를 수 없습니다.';
  end if;

  if exists (
    select 1
      from public.coop_dividend_item_sources s
     where s.coop_id = v_coop_id
       and s.batch_id = p_batch_id
       and s.source_kind = 'REWARD_LEDGER'
  ) and not p_confirm_replace then
    raise exception '이미 이용실적 배당 계산 내역이 있습니다. 재계산하려면 p_confirm_replace=true로 호출하세요.';
  end if;

  drop table if exists tmp_usage_basis;
  drop table if exists tmp_usage_distribution;

  update public.coop_reward_ledger
     set status = 'APPROVED',
         settled_batch_id = null,
         settled_item_id = null,
         updated_at = now()
   where coop_id = v_coop_id
     and settled_batch_id = p_batch_id
     and status = 'SETTLED';

  delete from public.coop_dividend_item_sources
   where coop_id = v_coop_id
     and batch_id = p_batch_id
     and source_kind = 'REWARD_LEDGER';

  update public.coop_dividend_batch_items i
     set usage_reward_amount = 0,
         usage_dividend_gross = 0,
         gross_amount = capital_dividend_gross,
         income_tax_amount = 0,
         local_income_tax_amount = 0,
         net_amount = capital_dividend_gross,
         updated_at = now()
   where i.coop_id = v_coop_id
     and i.batch_id = p_batch_id;

  delete from public.coop_dividend_batch_items i
   where i.coop_id = v_coop_id
     and i.batch_id = p_batch_id
     and i.capital_dividend_gross = 0
     and i.usage_dividend_gross = 0;

  create temporary table tmp_usage_basis on commit drop as
  with ledger_rows as (
    select
      l.id,
      l.member_uuid,
      l.member_no_snapshot,
      l.member_name_snapshot,
      case
        when l.entry_direction = 'DEDUCT' then -1 * l.eligible_amount
        else l.eligible_amount
      end as signed_amount
    from public.coop_reward_ledger l
    where l.coop_id = v_coop_id
      and l.status = 'APPROVED'
      and l.occurred_at::date between v_batch.usage_basis_start and v_batch.usage_basis_end
      and l.eligible_amount > 0
  )
  select
    lr.member_uuid,
    coalesce(max(cm.member_id), max(lr.member_no_snapshot)) as member_no,
    coalesce(max(cm.name), max(lr.member_name_snapshot)) as member_name,
    max(cm.rrn_encrypted) as rrn_encrypted_ref,
    max(cm.bank_name) as bank_name,
    max(coalesce(cm.account_number, cm.account_num_display)) as bank_account,
    max(cm.account_holder) as bank_holder,
    sum(lr.signed_amount) as usage_basis_amount
  from ledger_rows lr
  join public.coop_members cm
    on cm.coop_id = v_coop_id
   and cm.id = lr.member_uuid
  group by lr.member_uuid
  having sum(lr.signed_amount) > 0;

  select coalesce(sum(usage_basis_amount), 0)
    into v_usage_basis_total
    from tmp_usage_basis;

  if v_usage_basis_total <= 0 then
    raise exception '이용실적 배당 계산 대상 APPROVED 원장이 없습니다.';
  end if;

  v_usage_pool_won := public.dividend_apply_rounding(v_batch.usage_dividend_pool, v_batch.rounding_rule);
  if v_usage_pool_won <= 0 then
    v_usage_pool_won := public.dividend_apply_rounding(v_usage_basis_total, v_batch.rounding_rule);
  end if;

  create temporary table tmp_usage_distribution on commit drop as
  with raw_distribution as (
    select
      b.*,
      (v_usage_pool_won * b.usage_basis_amount / nullif(v_usage_basis_total, 0)) as raw_gross
    from tmp_usage_basis b
  ),
  floored as (
    select
      r.*,
      floor(r.raw_gross) as base_gross,
      r.raw_gross - floor(r.raw_gross) as remainder_fraction
    from raw_distribution r
  ),
  ranked as (
    select
      f.*,
      row_number() over (
        order by f.remainder_fraction desc, f.usage_basis_amount desc, f.member_no asc
      ) as remainder_rank,
      (v_usage_pool_won - sum(f.base_gross) over ())::integer as remainder_won
    from floored f
  )
  select
    member_uuid,
    member_no,
    member_name,
    rrn_encrypted_ref,
    bank_name,
    bank_account,
    bank_holder,
    usage_basis_amount,
    base_gross
      + case
          when remainder_rank <= greatest(remainder_won, 0) then 1
          else 0
        end as usage_gross
  from ranked;

  insert into public.coop_dividend_batch_items (
    coop_id,
    batch_id,
    member_uuid,
    member_no_snapshot,
    member_name_snapshot,
    resident_registration_encrypted_ref,
    bank_name_snapshot,
    bank_account_snapshot,
    bank_holder_snapshot,
    capital_paid_amount_snapshot,
    capital_weighted_amount_days,
    capital_average_amount,
    capital_dividend_gross,
    usage_reward_amount,
    usage_dividend_gross,
    gross_amount,
    income_tax_amount,
    local_income_tax_amount,
    net_amount,
    payment_status
  )
  select
    v_coop_id,
    p_batch_id,
    d.member_uuid,
    d.member_no,
    d.member_name,
    d.rrn_encrypted_ref,
    d.bank_name,
    d.bank_account,
    d.bank_holder,
    0,
    0,
    0,
    0,
    d.usage_basis_amount,
    d.usage_gross,
    d.usage_gross,
    0,
    0,
    d.usage_gross,
    'NOT_READY'
  from tmp_usage_distribution d
  where d.usage_gross > 0
  on conflict (batch_id, member_uuid)
  do update
     set member_no_snapshot = excluded.member_no_snapshot,
         member_name_snapshot = excluded.member_name_snapshot,
         resident_registration_encrypted_ref = coalesce(
           public.coop_dividend_batch_items.resident_registration_encrypted_ref,
           excluded.resident_registration_encrypted_ref
         ),
         bank_name_snapshot = coalesce(public.coop_dividend_batch_items.bank_name_snapshot, excluded.bank_name_snapshot),
         bank_account_snapshot = coalesce(public.coop_dividend_batch_items.bank_account_snapshot, excluded.bank_account_snapshot),
         bank_holder_snapshot = coalesce(public.coop_dividend_batch_items.bank_holder_snapshot, excluded.bank_holder_snapshot),
         usage_reward_amount = excluded.usage_reward_amount,
         usage_dividend_gross = excluded.usage_dividend_gross,
         gross_amount = public.coop_dividend_batch_items.capital_dividend_gross + excluded.usage_dividend_gross,
         income_tax_amount = 0,
         local_income_tax_amount = 0,
         net_amount = public.coop_dividend_batch_items.capital_dividend_gross + excluded.usage_dividend_gross,
         updated_at = now();

  get diagnostics v_inserted_count = row_count;

  insert into public.coop_dividend_item_sources (
    coop_id,
    batch_id,
    item_id,
    source_kind,
    source_id,
    amount,
    note
  )
  select
    v_coop_id,
    p_batch_id,
    i.id,
    'REWARD_LEDGER',
    l.id,
    case when l.entry_direction = 'DEDUCT' then -1 * l.eligible_amount else l.eligible_amount end,
    concat_ws(
      ' / ',
      'source_kind=' || l.source_kind,
      'source_event_key=' || coalesce(l.source_event_key, ''),
      nullif(l.note, '')
    )
  from public.coop_reward_ledger l
  join public.coop_dividend_batch_items i
    on i.coop_id = l.coop_id
   and i.batch_id = p_batch_id
   and i.member_uuid = l.member_uuid
  where l.coop_id = v_coop_id
    and l.status = 'APPROVED'
    and l.occurred_at::date between v_batch.usage_basis_start and v_batch.usage_basis_end
    and l.eligible_amount > 0;

  update public.coop_reward_ledger l
     set status = 'SETTLED',
         settled_batch_id = p_batch_id,
         settled_item_id = i.id,
         updated_at = now()
    from public.coop_dividend_batch_items i
   where l.coop_id = v_coop_id
     and i.coop_id = l.coop_id
     and i.batch_id = p_batch_id
     and i.member_uuid = l.member_uuid
     and l.status = 'APPROVED'
     and l.occurred_at::date between v_batch.usage_basis_start and v_batch.usage_basis_end
     and l.eligible_amount > 0;

  perform private.refresh_dividend_withholding(v_coop_id, p_batch_id, v_withholding_choices);

  select
    coalesce(sum(usage_dividend_gross), 0),
    coalesce(sum(gross_amount), 0),
    coalesce(sum(income_tax_amount), 0),
    coalesce(sum(local_income_tax_amount), 0),
    coalesce(sum(net_amount), 0)
    into
      v_usage_gross_total,
      v_total_gross,
      v_income_tax_total,
      v_local_tax_total,
      v_net_total
    from public.coop_dividend_batch_items
   where coop_id = v_coop_id
     and batch_id = p_batch_id;

  update public.coop_dividend_batches
     set usage_dividend_pool = v_usage_gross_total,
         total_gross_amount = v_total_gross,
         status = case
           when status in ('DRAFT', 'CALCULATED') then 'CALCULATED'
           else status
         end,
         updated_at = now()
   where id = p_batch_id
     and coop_id = v_coop_id;

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'status', 'CALCULATED',
    'basis_start', v_batch.usage_basis_start,
    'basis_end', v_batch.usage_basis_end,
    'usage_basis_total', v_usage_basis_total,
    'usage_dividend_gross_total', v_usage_gross_total,
    'total_gross', v_total_gross,
    'income_tax_total', v_income_tax_total,
    'local_income_tax_total', v_local_tax_total,
    'net_total', v_net_total,
    'affected_item_count', v_inserted_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_dividend_batch(p_batch_id uuid, p_payment_due_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_actor uuid := auth.uid();
  v_batch public.coop_dividend_batches%rowtype;
  v_existing_due_date date;
  v_locked_payment_count integer := 0;
  v_item_count integer := 0;
  v_item_total numeric(14,2) := 0;
  v_ready_count integer := 0;
  v_total_net numeric(14,2) := 0;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  if v_coop_id is null then
    raise exception 'COOP_CONTEXT_REQUIRED';
  end if;

  if not public.is_dividend_admin() then
    raise exception 'DIVIDEND_ADMIN_REQUIRED';
  end if;

  if p_batch_id is null then
    raise exception 'BATCH_REQUIRED';
  end if;

  if p_payment_due_date is null then
    raise exception 'PAYMENT_DUE_DATE_REQUIRED';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches b
   where b.id = p_batch_id
     and b.coop_id = v_coop_id
   for update;

  if not found then
    raise exception '현재 조합의 배당 회차를 찾을 수 없습니다: %', p_batch_id;
  end if;

  if v_batch.status in ('PARTIALLY_PAID', 'PAID', 'CANCELED') then
    raise exception '지급 진행 또는 취소된 배당 회차는 확정 상태를 변경할 수 없습니다. 현재 상태: %', v_batch.status;
  end if;

  if v_batch.status not in ('GENERAL_MEETING_APPROVED', 'FINALIZED', 'PAYMENT_READY') then
    raise exception '총회 승인 완료 후에만 최종 확정할 수 있습니다. 현재 상태: %', v_batch.status;
  end if;

  perform private.dividend_withholding_lock(v_coop_id);
  perform private.assert_dividend_withholding_ready(v_coop_id,p_batch_id,v_batch.status <> 'GENERAL_MEETING_APPROVED');

  if v_batch.minutes_doc_id is null
     or v_batch.general_meeting_date is null
     or v_batch.approved_at is null then
    raise exception '총회 승인 근거가 없는 배당 회차는 최종 확정할 수 없습니다.';
  end if;

  perform public.dividend_validate_general_meeting_minutes(v_coop_id, v_batch.minutes_doc_id);

  select count(*),
         coalesce(sum(i.gross_amount), 0)
    into v_item_count,
         v_item_total
    from public.coop_dividend_batch_items i
   where i.coop_id = v_coop_id
     and i.batch_id = p_batch_id;

  if v_item_count = 0 or v_item_total <= 0 then
    raise exception '조합원별 배당 확정 항목이 없는 회차는 최종 확정할 수 없습니다.';
  end if;

  if abs(v_item_total - v_batch.total_gross_amount) > 0.01 then
    raise exception '배당 회차 총액(%)과 조합원별 합계(%)가 일치하지 않습니다.', v_batch.total_gross_amount, v_item_total;
  end if;

  v_existing_due_date := v_batch.payment_due_date;

  select count(*)
    into v_locked_payment_count
    from public.coop_dividend_batch_items i
   where i.coop_id = v_coop_id
     and i.batch_id = p_batch_id
     and i.payment_status in ('FILE_EXPORTED', 'PAID');

  if v_existing_due_date is not null
     and v_existing_due_date <> p_payment_due_date
     and v_locked_payment_count > 0 then
    raise exception '이체 파일 생성 또는 지급 처리된 항목이 있어 지급예정일을 변경할 수 없습니다.';
  end if;

  update public.coop_dividend_batches
     set status = case
           when status = 'PAYMENT_READY' then 'PAYMENT_READY'
           else 'FINALIZED'
         end,
         payment_due_date = p_payment_due_date,
         finalized_at = coalesce(finalized_at, now()),
         finalized_by = coalesce(finalized_by, v_actor),
         member_visible_at = coalesce(member_visible_at, now()),
         updated_at = now()
   where id = p_batch_id
     and coop_id = v_coop_id;

  update public.coop_dividend_batch_items
     set payment_due_date = p_payment_due_date,
         payment_status = case
           when net_amount > 0 and payment_status = 'NOT_READY' then 'READY'
           else payment_status
         end,
         updated_at = now()
   where coop_id = v_coop_id
     and batch_id = p_batch_id
     and payment_status not in ('FILE_EXPORTED', 'PAID', 'CANCELED');

  select count(*),
         coalesce(sum(net_amount), 0)
    into v_ready_count,
         v_total_net
    from public.coop_dividend_batch_items
   where coop_id = v_coop_id
     and batch_id = p_batch_id
     and payment_status in ('READY', 'FILE_EXPORTED', 'PAID');

  return jsonb_build_object(
    'ok', true,
    'batch_id', p_batch_id,
    'status', (
      select status
        from public.coop_dividend_batches
       where id = p_batch_id
    ),
    'payment_due_date', p_payment_due_date,
    'member_visible_at', (
      select member_visible_at
        from public.coop_dividend_batches
       where id = p_batch_id
    ),
    'ready_item_count', v_ready_count,
    'total_net_amount', v_total_net
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_dividend_payment_run(p_batch_id uuid, p_adapter_key text DEFAULT 'bank_bulk_transfer_sample_xlsx'::text, p_debit_memo text DEFAULT '배당금'::text, p_credit_memo text DEFAULT '배당금'::text, p_request_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_actor uuid := auth.uid();
  v_batch public.coop_dividend_batches%rowtype;
  v_run public.coop_dividend_payment_runs%rowtype;
  v_existing public.coop_dividend_payment_runs%rowtype;
  v_secret_key text;
  v_request_key text;
  v_ready_count integer := 0;
  v_held_count integer := 0;
  v_ready_total numeric(14,2) := 0;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if v_actor is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if v_coop_id is null or not public.is_dividend_admin() then
    raise exception 'DIVIDEND_ADMIN_REQUIRED';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches
   where id = p_batch_id
     and coop_id = v_coop_id
     and status in ('FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID')
   for update;
  if not found then
    raise exception 'DIVIDEND_PAYMENT_BATCH_NOT_FOUND_OR_NOT_READY';
  end if;
  perform private.dividend_withholding_lock(v_coop_id);
  perform private.assert_dividend_withholding_ready(v_coop_id,p_batch_id,true);
  if v_batch.account_change_deadline is null then
    raise exception 'ACCOUNT_CHANGE_DEADLINE_NOT_SET';
  end if;
  if now() < v_batch.account_change_deadline then
    raise exception 'ACCOUNT_CHANGE_DEADLINE_NOT_REACHED';
  end if;

  v_request_key := coalesce(
    nullif(btrim(p_request_key), ''),
    p_batch_id::text || ':' || coalesce(nullif(btrim(p_adapter_key), ''), 'bank_bulk_transfer_sample_xlsx') || ':' || v_batch.account_change_deadline::text
  );

  select *
    into v_existing
    from public.coop_dividend_payment_runs r
   where r.coop_id = v_coop_id
     and r.batch_id = p_batch_id
     and r.adapter_key = coalesce(nullif(btrim(p_adapter_key), ''), 'bank_bulk_transfer_sample_xlsx')
     and r.file_format = 'XLSX'
     and r.request_key = v_request_key
   limit 1;

  if found then
    if v_existing.status = 'CANCELED' then
      v_request_key := v_request_key || ':retry:' || gen_random_uuid()::text;
    else
    select
      count(*) filter (where status = 'READY'),
      count(*) filter (where status = 'HELD'),
      coalesce(sum(transfer_amount) filter (where status = 'READY'), 0)
      into v_ready_count, v_held_count, v_ready_total
      from public.coop_dividend_payment_run_items
     where coop_id = v_coop_id
       and payment_run_id = v_existing.id;

    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'payment_run_id', v_existing.id,
      'status', v_existing.status,
      'ready_count', v_ready_count,
      'held_count', v_held_count,
      'total_net_amount', v_ready_total
    );
    end if;
  end if;

  if exists (
    select 1
      from public.coop_dividend_payment_runs r
     where r.coop_id = v_coop_id
       and r.batch_id = p_batch_id
       and r.status = 'EXPORTED'
  ) then
    raise exception 'ACTIVE_DIVIDEND_PAYMENT_RUN_EXISTS';
  end if;

  select s.secret_value
    into v_secret_key
    from private.app_secrets s
   where s.secret_name = 'rrn_encrypt_key';
  if v_secret_key is null then
    raise exception 'ACCOUNT_ENCRYPTION_KEY_MISSING';
  end if;

  insert into public.coop_dividend_payment_runs (
    coop_id,
    batch_id,
    file_format,
    adapter_key,
    item_count,
    total_net_amount,
    exported_at,
    exported_by,
    status,
    request_key,
    account_change_deadline_snapshot,
    debit_memo,
    credit_memo,
    locked_at,
    locked_by
  )
  values (
    v_coop_id,
    p_batch_id,
    'XLSX',
    coalesce(nullif(btrim(p_adapter_key), ''), 'bank_bulk_transfer_sample_xlsx'),
    0,
    0,
    now(),
    v_actor,
    'EXPORTED',
    v_request_key,
    v_batch.account_change_deadline,
    coalesce(nullif(btrim(p_debit_memo), ''), '배당금'),
    coalesce(nullif(btrim(p_credit_memo), ''), '배당금'),
    now(),
    v_actor
  )
  returning * into v_run;

  insert into public.coop_dividend_payment_run_items (
    coop_id,
    payment_run_id,
    batch_id,
    dividend_item_id,
    member_uuid,
    account_history_id,
    member_no_snapshot,
    member_name_snapshot,
    bank_name_snapshot,
    bank_account_encrypted_snapshot,
    bank_holder_snapshot,
    transfer_amount,
    status,
    failure_reason
  )
  select
    i.coop_id,
    v_run.id,
    i.batch_id,
    i.id,
    i.member_uuid,
    h.id,
    i.member_no_snapshot,
    i.member_name_snapshot,
    h.bank_name,
    h.account_number_encrypted,
    h.account_holder,
    i.net_amount,
    case
      when h.id is not null
       and nullif(btrim(coalesce(h.bank_name, '')), '') is not null
       and nullif(btrim(coalesce(h.account_holder, '')), '') is not null
       and nullif(btrim(coalesce(public.safe_decrypt_rrn(h.account_number_encrypted, v_secret_key), '')), '') is not null
        then 'READY'
      else 'HELD'
    end,
    case
      when h.id is null then 'BANK_ACCOUNT_NOT_REGISTERED_BY_DEADLINE'
      when nullif(btrim(coalesce(h.bank_name, '')), '') is null
        or nullif(btrim(coalesce(h.account_holder, '')), '') is null
        or nullif(btrim(coalesce(public.safe_decrypt_rrn(h.account_number_encrypted, v_secret_key), '')), '') is null
        then 'BANK_ACCOUNT_INCOMPLETE_BY_DEADLINE'
      else null
    end
  from public.coop_dividend_batch_items i
  left join lateral (
    select bh.*
      from public.coop_member_bank_account_history bh
     where bh.coop_id = i.coop_id
       and bh.member_uuid = i.member_uuid
       and bh.effective_at <= v_batch.account_change_deadline
     order by bh.effective_at desc, bh.created_at desc
     limit 1
  ) h on true
  where i.coop_id = v_coop_id
    and i.batch_id = p_batch_id
    and i.net_amount > 0
    and i.payment_status not in ('PAID', 'CANCELED');

  update public.coop_dividend_batch_items i
     set bank_name_snapshot = ri.bank_name_snapshot,
         bank_account_snapshot = ri.bank_account_encrypted_snapshot,
         bank_holder_snapshot = ri.bank_holder_snapshot,
         payment_status = case when ri.status = 'READY' then 'FILE_EXPORTED' else 'HELD' end,
         payment_hold_reason = ri.failure_reason,
         updated_at = now()
    from public.coop_dividend_payment_run_items ri
   where ri.payment_run_id = v_run.id
     and i.id = ri.dividend_item_id
     and i.coop_id = v_coop_id;

  select
    count(*) filter (where status = 'READY'),
    count(*) filter (where status = 'HELD'),
    coalesce(sum(transfer_amount) filter (where status = 'READY'), 0)
    into v_ready_count, v_held_count, v_ready_total
    from public.coop_dividend_payment_run_items
   where coop_id = v_coop_id
     and payment_run_id = v_run.id;

  update public.coop_dividend_payment_runs
     set item_count = v_ready_count,
         total_net_amount = v_ready_total,
         updated_at = now()
   where id = v_run.id
     and coop_id = v_coop_id;

  update public.coop_dividend_batches
     set status = 'PAYMENT_READY',
         payment_accounts_locked_at = now(),
         payment_accounts_locked_by = v_actor,
         updated_at = now()
   where id = p_batch_id
     and coop_id = v_coop_id;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'payment_run_id', v_run.id,
    'status', 'EXPORTED',
    'ready_count', v_ready_count,
    'held_count', v_held_count,
    'total_net_amount', v_ready_total,
    'account_change_deadline', v_batch.account_change_deadline
  );
end;
$function$;

drop function public.get_dividend_bank_transfer_rows(uuid,text,text);
CREATE OR REPLACE FUNCTION public.get_dividend_bank_transfer_rows(p_batch_id uuid, p_debit_memo text DEFAULT NULL::text, p_credit_memo text DEFAULT NULL::text)
 RETURNS TABLE(item_id uuid, member_uuid uuid, member_no text, member_name text, bank_name text, bank_account text, bank_holder text, transfer_amount numeric, debit_memo text, credit_memo text, payment_due_date date, payment_status text, tax_classification text, biz_middle_code_snapshot text, withholding_required boolean, withholding_small_amount boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_batch public.coop_dividend_batches%rowtype;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if v_coop_id is null or not public.is_dividend_admin() then
    raise exception 'DIVIDEND_ADMIN_REQUIRED';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches
   where id = p_batch_id
     and coop_id = v_coop_id
     and status in ('FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID', 'PAID');

  if not found then
    raise exception 'DIVIDEND_EXPORT_BATCH_NOT_FOUND_OR_NOT_FINALIZED';
  end if;

  perform private.assert_dividend_withholding_ready(v_coop_id,p_batch_id,true);

  return query
  select
    i.id as item_id,
    i.member_uuid,
    i.member_no_snapshot as member_no,
    i.member_name_snapshot as member_name,
    i.bank_name_snapshot as bank_name,
    i.bank_account_snapshot as bank_account,
    i.bank_holder_snapshot as bank_holder,
    i.net_amount as transfer_amount,
    coalesce(nullif(btrim(p_debit_memo), ''), '배당금') as debit_memo,
    coalesce(nullif(btrim(p_credit_memo), ''), '배당금') as credit_memo,
    coalesce(i.payment_due_date, v_batch.payment_due_date) as payment_due_date,
    i.payment_status,
    i.tax_classification,
    i.biz_middle_code_snapshot,
    i.withholding_required,
    i.withholding_small_amount
  from public.coop_dividend_batch_items i
  where i.coop_id = v_coop_id
    and i.batch_id = p_batch_id
    and i.net_amount > 0
    and i.payment_status in ('READY', 'FILE_EXPORTED', 'FAILED')
  order by i.member_no_snapshot nulls last, i.member_name_snapshot, i.created_at;
end;
$function$;
revoke all on function public.get_dividend_bank_transfer_rows(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.get_dividend_bank_transfer_rows(uuid,text,text) to authenticated, service_role;

drop function public.get_dividend_tax_ledger_rows(uuid);
CREATE OR REPLACE FUNCTION public.get_dividend_tax_ledger_rows(p_batch_id uuid)
 RETURNS TABLE(item_id uuid, member_uuid uuid, member_no text, member_name text, tax_year integer, payment_month text, payment_base_date date, payment_due_date date, paid_at timestamp with time zone, recipient_identifier_status text, resident_registration_encrypted_ref text, capital_dividend_gross numeric, usage_dividend_gross numeric, gross_amount numeric, income_tax_amount numeric, local_income_tax_amount numeric, net_amount numeric, payment_status text, batch_title text, fiscal_year integer, member_type_snapshot text, biz_middle_code_snapshot text, tax_classification text, withholding_required boolean, withholding_override_applied boolean, withholding_override_reason text, withholding_small_amount boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_batch public.coop_dividend_batches%rowtype;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if v_coop_id is null or not public.is_dividend_admin() then
    raise exception 'DIVIDEND_ADMIN_REQUIRED';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches
   where id = p_batch_id
     and coop_id = v_coop_id
     and status in ('FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID', 'PAID');

  if not found then
    raise exception 'DIVIDEND_EXPORT_BATCH_NOT_FOUND_OR_NOT_FINALIZED';
  end if;

  perform private.assert_dividend_withholding_ready(v_coop_id,p_batch_id,true);

  return query
  select
    i.id as item_id,
    i.member_uuid,
    i.member_no_snapshot as member_no,
    i.member_name_snapshot as member_name,
    extract(year from coalesce(i.paid_at::date, i.payment_due_date, v_batch.payment_due_date, v_batch.period_end))::integer as tax_year,
    to_char(coalesce(i.paid_at::date, i.payment_due_date, v_batch.payment_due_date, v_batch.period_end), 'YYYY-MM') as payment_month,
    coalesce(i.paid_at::date, i.payment_due_date, v_batch.payment_due_date, v_batch.period_end) as payment_base_date,
    coalesce(i.payment_due_date, v_batch.payment_due_date) as payment_due_date,
    i.paid_at,
    case
      when i.member_type_snapshot = '단체' and i.business_number_snapshot is not null
       and i.tax_classification <> 'missing_or_invalid_biz_no' then 'BUSINESS_NUMBER_ON_FILE'
      when btrim(coalesce(i.resident_registration_encrypted_ref, '')) = '' then 'PLAINTEXT_ID_REQUIRED'
      else 'ENCRYPTED_REFERENCE_PRESENT'
    end as recipient_identifier_status,
    i.resident_registration_encrypted_ref,
    i.capital_dividend_gross,
    i.usage_dividend_gross,
    i.gross_amount,
    i.income_tax_amount,
    i.local_income_tax_amount,
    i.net_amount,
    i.payment_status,
    v_batch.title as batch_title,
    v_batch.fiscal_year,
    i.member_type_snapshot,
    i.biz_middle_code_snapshot,
    i.tax_classification,
    i.withholding_required,
    i.withholding_override_applied,
    i.withholding_override_reason,
    i.withholding_small_amount
  from public.coop_dividend_batch_items i
  where i.coop_id = v_coop_id
    and i.batch_id = p_batch_id
    and i.gross_amount > 0
    and i.payment_status <> 'CANCELED'
  order by i.member_no_snapshot nulls last, i.member_name_snapshot, i.created_at;
end;
$function$;
revoke all on function public.get_dividend_tax_ledger_rows(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_dividend_tax_ledger_rows(uuid) to authenticated, service_role;

drop function public.get_dividend_withholding_summary(uuid);
CREATE OR REPLACE FUNCTION public.get_dividend_withholding_summary(p_batch_id uuid)
 RETURNS TABLE(payment_month text, tax_year integer, recipient_count integer, gross_total numeric, income_tax_total numeric, local_income_tax_total numeric, tax_total numeric, net_total numeric, withholding_due_date date, payment_statement_due_date date, withholding_recipient_count integer, withholding_gross_total numeric, excluded_recipient_count integer, excluded_gross_total numeric, small_amount_count integer, small_amount_gross_total numeric, legacy_recipient_count integer, excluded_corporate_count integer, excluded_corporate_gross_total numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_batch public.coop_dividend_batches%rowtype;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if v_coop_id is null or not public.is_dividend_admin() then
    raise exception 'DIVIDEND_ADMIN_REQUIRED';
  end if;

  select *
    into v_batch
    from public.coop_dividend_batches
   where id = p_batch_id
     and coop_id = v_coop_id
     and status in ('FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID', 'PAID');

  if not found then
    raise exception 'DIVIDEND_EXPORT_BATCH_NOT_FOUND_OR_NOT_FINALIZED';
  end if;

  perform private.assert_dividend_withholding_ready(v_coop_id,p_batch_id,true);

  return query
  with ledger as (
    select
      coalesce(i.paid_at::date, i.payment_due_date, v_batch.payment_due_date, v_batch.period_end) as payment_base_date,
      i.*
    from public.coop_dividend_batch_items i
    where i.coop_id = v_coop_id
      and i.batch_id = p_batch_id
      and i.gross_amount > 0
      and i.payment_status <> 'CANCELED'
  ),
  grouped as (
    select
      to_char(payment_base_date, 'YYYY-MM') as payment_month,
      extract(year from payment_base_date)::integer as tax_year,
      date_trunc('month', payment_base_date)::date as payment_month_start,
      count(*)::integer as recipient_count,
      coalesce(sum(gross_amount), 0)::numeric as gross_total,
      coalesce(sum(income_tax_amount), 0)::numeric as income_tax_total,
      coalesce(sum(local_income_tax_amount), 0)::numeric as local_income_tax_total,
      coalesce(sum(net_amount), 0)::numeric as net_total,
      count(*) filter (where withholding_required and not withholding_small_amount)::integer as n_withholding,
      coalesce(sum(gross_amount) filter (where withholding_required and not withholding_small_amount),0) as gross_withholding,
      count(*) filter (where withholding_required is false)::integer as n_excluded,
      coalesce(sum(net_amount) filter (where withholding_required is false),0) as gross_excluded,
      count(*) filter (where withholding_small_amount)::integer as n_small_amount,
      coalesce(sum(net_amount) filter (where withholding_small_amount),0) as gross_small_amount,
      count(*) filter (where tax_classification is null)::integer as n_legacy,
      count(*) filter (where withholding_required is false and tax_classification in
        ('domestic_for_profit_corp','nonprofit_or_deemed_corp','government_entity'))::integer as n_corporate_full,
      coalesce(sum(net_amount) filter (where withholding_required is false and tax_classification in
        ('domestic_for_profit_corp','nonprofit_or_deemed_corp','government_entity')),0) as gross_corporate_full
    from ledger
    group by
      to_char(payment_base_date, 'YYYY-MM'),
      extract(year from payment_base_date)::integer,
      date_trunc('month', payment_base_date)::date
  )
  select
    g.payment_month,
    g.tax_year,
    g.recipient_count,
    g.gross_total,
    g.income_tax_total,
    g.local_income_tax_total,
    (g.income_tax_total + g.local_income_tax_total)::numeric as tax_total,
    g.net_total,
    (g.payment_month_start + interval '1 month' + interval '9 days')::date as withholding_due_date,
    (make_date(g.tax_year + 1, 3, 1) - interval '1 day')::date as payment_statement_due_date,
    g.n_withholding, g.gross_withholding, g.n_excluded, g.gross_excluded, g.n_small_amount, g.gross_small_amount,
    g.n_legacy, g.n_corporate_full, g.gross_corporate_full
  from grouped g
  order by g.payment_month;
end;
$function$;
revoke all on function public.get_dividend_withholding_summary(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_dividend_withholding_summary(uuid) to authenticated, service_role;

drop function public.get_dividend_payment_run_rows(uuid);
CREATE OR REPLACE FUNCTION public.get_dividend_payment_run_rows(p_payment_run_id uuid)
 RETURNS TABLE(payment_run_id uuid, run_item_id uuid, dividend_item_id uuid, member_uuid uuid, member_no text, member_name text, bank_name text, bank_account text, bank_holder text, transfer_amount numeric, debit_memo text, credit_memo text, payment_due_date date, payment_status text, tax_classification text, biz_middle_code_snapshot text, withholding_required boolean, withholding_small_amount boolean, gross_amount numeric, income_tax_amount numeric, local_income_tax_amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_secret_key text;
  v_batch_id uuid;
begin
 perform private.assert_cooperative_dividends(public.get_my_coop_id());
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if v_coop_id is null or not public.is_dividend_admin() then
    raise exception 'DIVIDEND_ADMIN_REQUIRED';
  end if;

  select r.batch_id into v_batch_id
  from public.coop_dividend_payment_runs r
  where r.id=p_payment_run_id and r.coop_id=v_coop_id;
  if found then perform private.assert_dividend_withholding_ready(v_coop_id,v_batch_id,true); end if;

  select s.secret_value
    into v_secret_key
    from private.app_secrets s
   where s.secret_name = 'rrn_encrypt_key';
  if v_secret_key is null then
    raise exception 'ACCOUNT_ENCRYPTION_KEY_MISSING';
  end if;

  return query
  select
    r.id,
    ri.id,
    ri.dividend_item_id,
    ri.member_uuid,
    ri.member_no_snapshot,
    ri.member_name_snapshot,
    ri.bank_name_snapshot,
    public.safe_decrypt_rrn(ri.bank_account_encrypted_snapshot, v_secret_key),
    ri.bank_holder_snapshot,
    ri.transfer_amount,
    coalesce(r.debit_memo, '배당금'),
    coalesce(r.credit_memo, '배당금'),
    b.payment_due_date,
    ri.status, i.tax_classification, i.biz_middle_code_snapshot, i.withholding_required, i.withholding_small_amount,
    i.gross_amount, i.income_tax_amount, i.local_income_tax_amount
  from public.coop_dividend_payment_runs r
  join public.coop_dividend_payment_run_items ri
    on ri.payment_run_id = r.id
   and ri.coop_id = r.coop_id
  join public.coop_dividend_batches b
    on b.id = r.batch_id
   and b.coop_id = r.coop_id
  join public.coop_dividend_batch_items i
    on i.id=ri.dividend_item_id and i.coop_id=r.coop_id and i.batch_id=r.batch_id
  where r.id = p_payment_run_id
    and r.coop_id = v_coop_id
    and r.status = 'EXPORTED'
    and ri.status = 'READY'
  order by ri.member_no_snapshot nulls last, ri.member_name_snapshot, ri.created_at;
end;
$function$;
revoke all on function public.get_dividend_payment_run_rows(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_dividend_payment_run_rows(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
