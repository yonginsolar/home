set local lock_timeout = '5s';

-- W describes domestic companies outside ordinary dividend withholding. A zero tax
-- alone (small-amount withholding, an override on a person, or legacy data) is not W.
create function private.dividend_is_corporate_full_payment(p_class text,p_required boolean,p_income numeric,p_local numeric)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(p_class in ('domestic_for_profit_corp','nonprofit_or_deemed_corp')
   and p_required is false and p_income=0 and p_local=0,false)
$$;

create function private.dividend_normalize_statement_number(p_value text,p_corporate boolean)
returns text language sql immutable security invoker set search_path='' as $$
 select case when p_corporate and btrim(p_value) ~ '^([0-9]{13}|[0-9]{6}-[0-9]{7})$'
                 or not p_corporate and btrim(p_value) ~ '^([0-9]{10}|[0-9]{3}-[0-9]{2}-[0-9]{5})$'
             then replace(btrim(p_value),'-','') end
$$;

-- Same-scope direct or root-manager access. Do not fall back to a UUID
-- coincidence, email match, a delegate chain, or an inactive manager.
create function private.member_dividend_certificate_target(p_coop uuid,p_member uuid,p_actor uuid)
returns public.coop_members language sql stable security invoker set search_path='' as $$
 select m from public.coop_members m join public.coops c on c.id=m.coop_id
 where p_actor is not null and p_coop=public.get_request_public_coop_id() and c.is_active
   and m.coop_id=p_coop and m.id=p_member and m.status in ('정상','active') and m.member_type in ('개인','단체')
   and (m.auth_user_id=p_actor or exists(
     select 1 from public.coop_members root
     where root.id=m.manager_id and root.coop_id=p_coop and root.auth_user_id=p_actor
       and root.manager_id is null and root.status in ('정상','active')
   ))
$$;

create function private.member_dividend_certificate_rows(m public.coop_members)
returns table(fiscal_year integer,paid_on date,gross numeric,tax numeric,net numeric,
              withholding_required boolean,tax_classification text,income_tax numeric,local_tax numeric,
              domestic_corp_excluded boolean)
language sql stable security invoker set search_path='' as $$
 with modern as (
   select b.fiscal_year,(i.paid_at at time zone 'Asia/Seoul')::date as paid_on,
     i.gross_amount as gross,i.income_tax_amount+i.local_income_tax_amount as tax,i.net_amount as net,
     i.withholding_required,i.tax_classification,i.income_tax_amount,i.local_income_tax_amount,
     private.dividend_is_corporate_full_payment(i.tax_classification,i.withholding_required,i.income_tax_amount,i.local_income_tax_amount)
   from public.coop_dividend_batch_items i
   join public.coop_dividend_batches b on b.coop_id=i.coop_id and b.id=i.batch_id
   where i.coop_id=m.coop_id and i.member_uuid=m.id and i.payment_status='PAID' and i.paid_at<=now()
     and b.status in ('PAID','PARTIALLY_PAID') and b.member_visible_at<=now()
     and i.gross_amount>0 and i.income_tax_amount>=0 and i.local_income_tax_amount>=0
     and i.net_amount>=0 and i.gross_amount=i.income_tax_amount+i.local_income_tax_amount+i.net_amount
 )
 select * from modern
 union all
 -- The old portal treats paid legacy ledger rows as visible. No guessed split or W.
 select d.fiscal_year,d.paid_at,d.total_amount::numeric,d.tax_amount::numeric,d.net_amount::numeric,
   null::boolean,null::text,null::numeric,null::numeric,false
 from public.coop_dividends d
 where d.coop_id=m.coop_id and d.member_id=m.member_id and upper(d.status)='PAID'
   and d.paid_at<=(now() at time zone 'Asia/Seoul')::date and d.total_amount>0 and d.tax_amount>=0 and d.net_amount>=0
   and d.total_amount=d.tax_amount+d.net_amount
   and not exists(select from modern z where z.fiscal_year=d.fiscal_year and z.paid_on=d.paid_at
     and z.gross=d.total_amount and z.tax=d.tax_amount and z.net=d.net_amount)
$$;

create function private.member_dividend_certificate_payload(p_coop uuid,p_member uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare m public.coop_members:=private.member_dividend_certificate_target(p_coop,p_member,auth.uid());
  d date:=(now() at time zone 'Asia/Seoul')::date; divs jsonb;
begin
 if m.id is null then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 select jsonb_agg(to_jsonb(v) order by v.fiscal_year desc,v.paid_on desc,v.gross desc,v.tax desc)
 into divs from private.member_dividend_certificate_rows(m) v;
 return jsonb_build_object('coop',p_coop,'member',p_member,'name',m.name,
  'member_no',coalesce(nullif(btrim(m.member_number),''),m.member_id),
  'coop_name',(select coop_name from public.coops where id=p_coop),'today',d,
  'member_type',m.member_type,'rows',coalesce(divs,'[]'::jsonb),
  'chair',private.member_official_chair_name(p_coop,d))
  || case when m.member_type='단체' then jsonb_build_object(
     'business_number',private.dividend_normalize_statement_number(m.business_number,false),
     'corp_number',private.dividend_normalize_statement_number(m.corp_number,true)) else '{}'::jsonb end;
end $$;

revoke all on function private.dividend_is_corporate_full_payment(text,boolean,numeric,numeric),
 private.dividend_normalize_statement_number(text,boolean), private.member_dividend_certificate_target(uuid,uuid,uuid),
 private.member_dividend_certificate_rows(public.coop_members), private.member_dividend_certificate_payload(uuid,uuid)
 from public,anon,authenticated,service_role;

-- Exact markers from the published member-only workbooks and the two deployed example IDs.
-- Other names containing “예시”, phone/ID digit patterns, and notes are not sample markers.
create function private.reject_member_workbook_examples(p_rows jsonb)
returns void language plpgsql immutable security invoker set search_path='' as $$
begin
 if jsonb_typeof(p_rows)='array' and exists (
   select from jsonb_array_elements(p_rows) r
   where regexp_replace(coalesce(r->>'name',''),'[[:space:] 　]+','','g') in ('예시개인','예시단체')
     or regexp_replace(coalesce(r->>'member_id',''),'[[:space:] 　-]+','','g') in ('274367567117','896009243251')
 ) then
   raise exception 'MEMBER_WORKBOOK_TEMPLATE_EXAMPLE' using errcode='22023',hint='양식 예시 행 (자동 제외)';
 end if;
end $$;
revoke all on function private.reject_member_workbook_examples(jsonb) from public,anon,authenticated,service_role;
-- Protect checked-in replacements against an unrelated production change.
do $$
declare r record;
begin
 for r in select * from (values
   ('public.member_official_dividend_available(uuid,uuid)','e29ed472b3ac5216c3009152492840e0'),
   ('private.member_official_payload(uuid,uuid,bigint,text)','fec87ef8dda87c6d9824d9c541b51b49'),
   ('public.member_official_private_asset(uuid,uuid,uuid,bigint,text)','b4043561a88997a3b55daf16d51fc20c'),
   ('public.get_dividend_tax_ledger_rows(uuid)','2895ab4c4b1e33eb40659790213db5b4'),
   ('public.get_dividend_withholding_summary(uuid)','4824eb99561baf3482a4742b6cecff77'),
   ('public.create_members_secure_batch(text,jsonb)','d6da37aa257ea3b93c06e3809935ad6f'),
   ('private.capital_import_api(text,uuid,jsonb,uuid)','aeb7ff1111e15b637b5f4e59119a2195'),
   ('private.member_workbook_api(text,uuid,jsonb,uuid)','b3e76e8abda203acf4a86ee7edb699e9'),
   ('private.capital_member_matching_api(text,uuid,text,jsonb,uuid)','4245fb11895bc784da52cc9bf62585b2'),
   ('private.member_bank_fill_api(text,uuid,uuid,jsonb,uuid)','37ffe3b32c77ccb0416d5dc79551a392'),
   ('private.member_bank_import_api(text,uuid,uuid,jsonb,uuid)','2a94227d8fd980e664d2a1fc8f00a689')
 ) expected(signature,digest) loop
   if md5(pg_get_functiondef(to_regprocedure(r.signature))) is distinct from r.digest then
     raise exception 'DIVIDEND_AND_WORKBOOK_BASE_CHANGED: %',r.signature;
   end if;
 end loop;
end $$;

CREATE OR REPLACE FUNCTION public.member_official_dividend_available(p_coop uuid, p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select from private.member_dividend_certificate_rows(private.member_dividend_certificate_target(p_coop,p_member,auth.uid())))
$function$;

CREATE OR REPLACE FUNCTION private.member_official_payload(c uuid, member uuid, office_id bigint, kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.coop_members;
 o public.coop_officials; d date:=(now() at time zone 'Asia/Seoul')::date; core jsonb;
begin
 if kind='dividend' then return private.member_dividend_certificate_payload(c,member);end if;
 m:=private.member_official_self(c,member,auth.uid());
 if m.id is null then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
 core:=jsonb_build_object('coop',c,'member',member,'name',m.name,'member_no',coalesce(nullif(btrim(m.member_number),''),m.member_id),
  'coop_name',(select coop_name from public.coops where id=c),'today',d);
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
end $function$;

CREATE OR REPLACE FUNCTION public.member_official_private_asset(p_coop uuid, p_member uuid, p_actor uuid, p_official bigint, p_kind text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.coop_members;
begin
 if p_kind='dividend_seal' then
  if p_official is not null then raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';end if;
  m:=private.member_dividend_certificate_target(p_coop,p_member,p_actor);
  if m.id is null or not exists(select from private.member_dividend_certificate_rows(m)) then
    raise exception 'OFFICIAL_PORTAL_FORBIDDEN' using errcode='42501';
  end if;
  return (select i.value from public.ref_company_info i where i.coop_id=p_coop and i.key='seal_url'
   and split_part(i.value,'/',1)='company-seals' and split_part(i.value,'/',2)=p_coop::text limit 1);
 end if;
 m:=private.member_official_self(p_coop,p_member,p_actor);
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
end $function$;

drop function public.get_dividend_tax_ledger_rows(uuid);
CREATE OR REPLACE FUNCTION public.get_dividend_tax_ledger_rows(p_batch_id uuid)
 RETURNS TABLE(item_id uuid, member_uuid uuid, member_no text, member_name text, tax_year integer, payment_month text, payment_base_date date, payment_due_date date, paid_at timestamp with time zone, recipient_identifier_status text, resident_registration_encrypted_ref text, capital_dividend_gross numeric, usage_dividend_gross numeric, gross_amount numeric, income_tax_amount numeric, local_income_tax_amount numeric, net_amount numeric, payment_status text, batch_title text, fiscal_year integer, member_type_snapshot text, biz_middle_code_snapshot text, tax_classification text, withholding_required boolean, withholding_override_applied boolean, withholding_override_reason text, withholding_small_amount boolean,
 member_type text,business_number text,corp_number text,biz_middle_code text,hometax_recipient_type text,hometax_tax_code_guide text)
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
    extract(year from payment_day.date_value)::integer as tax_year,
    to_char(payment_day.date_value, 'YYYY-MM') as payment_month,
    payment_day.date_value as payment_base_date,
    coalesce(i.payment_due_date, v_batch.payment_due_date) as payment_due_date,
    i.paid_at,
    case
      when identity_info.member_type='단체' then
        case when identity_info.biz is not null and substr(identity_info.biz,4,2)<>'00'
             then 'BUSINESS_NUMBER_ON_FILE' else 'BUSINESS_NUMBER_CONFIRMATION_REQUIRED' end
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
    i.withholding_small_amount,
    identity_info.member_type,
    identity_info.biz,
    case when identity_info.member_type='단체'
          and (i.business_number_snapshot is null or i.business_number_snapshot=current_id.biz)
         then private.dividend_normalize_statement_number(m.corp_number,true) end,
    case when identity_info.member_type='단체' then substr(identity_info.biz,4,2) end,
    case
      when effective_kind.code='foreign_corp_review' then '외국법인·확인'
      when effective_kind.code in ('nonresident_review','missing_or_invalid_biz_no','government_entity') then '확인 필요'
      when effective_kind.code in ('domestic_for_profit_corp','nonprofit_or_deemed_corp') then '내국법인'
      when effective_kind.code in ('individual','sole_proprietor','unincorporated_group') then '거주자'
    end,
    case
      when private.dividend_is_corporate_full_payment(i.tax_classification,i.withholding_required,i.income_tax_amount,i.local_income_tax_amount)
        then 'W(원천징수 제외 법인 · 0원)'
      when i.withholding_small_amount then '일반(소액부징수)'
      when i.withholding_required is true and effective_kind.code in ('individual','sole_proprietor','unincorporated_group') then
        format('일반(원천징수 %s%%)',trim_scale((v_batch.income_tax_rate+v_batch.local_income_tax_rate)*100))
      else '확인 필요'
    end
  from public.coop_dividend_batch_items i
  left join public.coop_members m on m.coop_id=i.coop_id and m.id=i.member_uuid
  cross join lateral (
    select coalesce((i.paid_at at time zone 'Asia/Seoul')::date,i.payment_due_date,v_batch.payment_due_date,v_batch.period_end) as date_value
  ) payment_day
  cross join lateral (
    select private.dividend_normalize_statement_number(m.business_number,false) as biz
  ) current_id
  cross join lateral (
    select coalesce(i.member_type_snapshot,m.member_type) as member_type,
      case when coalesce(i.member_type_snapshot,m.member_type)='단체'
           then case when i.business_number_snapshot is null then current_id.biz
                     else private.dividend_normalize_statement_number(i.business_number_snapshot,false) end end as biz
  ) identity_info
  cross join lateral public.dividend_classify_withholding(identity_info.member_type,identity_info.biz) classified
  cross join lateral (
    select coalesce(i.tax_classification,case when identity_info.member_type is not null then classified.tax_classification end) as code
  ) effective_kind
  where i.coop_id = v_coop_id
    and i.batch_id = p_batch_id
    and i.gross_amount > 0
    and i.payment_status <> 'CANCELED'
  order by i.member_no_snapshot nulls last, i.member_name_snapshot, i.created_at;
end;
$function$;
revoke all on function public.get_dividend_tax_ledger_rows(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_dividend_tax_ledger_rows(uuid) to authenticated,service_role;

drop function public.get_dividend_withholding_summary(uuid);
CREATE OR REPLACE FUNCTION public.get_dividend_withholding_summary(p_batch_id uuid)
 RETURNS TABLE(payment_month text, tax_year integer, recipient_count integer, gross_total numeric, income_tax_total numeric, local_income_tax_total numeric, tax_total numeric, net_total numeric, withholding_due_date date, payment_statement_due_date date, withholding_recipient_count integer, withholding_gross_total numeric, excluded_recipient_count integer, excluded_gross_total numeric, small_amount_count integer, small_amount_gross_total numeric, legacy_recipient_count integer, excluded_corporate_count integer, excluded_corporate_gross_total numeric, exempt_corp_recipient_count integer, exempt_corp_gross_total numeric)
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
      coalesce((i.paid_at at time zone 'Asia/Seoul')::date, i.payment_due_date, v_batch.payment_due_date, v_batch.period_end) as payment_base_date,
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
        ('domestic_for_profit_corp','nonprofit_or_deemed_corp','government_entity')),0) as gross_corporate_full,
      count(*) filter (where private.dividend_is_corporate_full_payment(tax_classification,withholding_required,income_tax_amount,local_income_tax_amount))::integer as n_exempt,
      coalesce(sum(net_amount) filter (where private.dividend_is_corporate_full_payment(tax_classification,withholding_required,income_tax_amount,local_income_tax_amount)),0) as gross_exempt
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
    g.n_legacy, g.n_corporate_full, g.gross_corporate_full, g.n_exempt, g.gross_exempt
  from grouped g
  order by g.payment_month;
end;
$function$;
revoke all on function public.get_dividend_withholding_summary(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_dividend_withholding_summary(uuid) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.create_members_secure_batch(p_request_key text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_request_id uuid;
  v_payload_hash text;
  v_existing_hash text;
  v_existing_result jsonb;
  v_item jsonb;
  v_ordinality bigint;
  v_member_uuid uuid;
  v_items jsonb := '[]'::jsonb;
  v_result jsonb;
  v_success integer := 0;
  v_failed integer := 0;
  v_item_count integer;
  v_sqlstate text;
  v_message text;
  v_hint text;
begin
  if auth.uid() is null and v_role <> 'service_role' and session_user <> 'postgres' then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if v_coop_id is null then
    raise exception 'COOP_NOT_FOUND';
  end if;
  if v_role <> 'service_role'
     and session_user <> 'postgres'
     and not public.is_erp_privileged()
     and not public.has_erp_permission('member.admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_request_key, '')), '') is null or length(p_request_key) > 200 then
    raise exception 'INVALID_REQUEST_KEY';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'INVALID_BATCH_ROWS';
  end if;

  v_item_count := jsonb_array_length(p_rows);
  if v_item_count < 1 or v_item_count > 500 then
    raise exception 'INVALID_BATCH_SIZE';
  end if;


  -- Check present-day capital authority before both a new write and receipt replay.
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE coalesce(x->>'capital_amount','') NOT IN('','0') OR nullif(btrim(x->>'capital_date'),'') IS NOT NULL) THEN
   PERFORM private.capital_import_scope(v_coop_id);
   IF EXISTS(SELECT 1 FROM public.erp_batch_requests WHERE coop_id=v_coop_id AND operation_type='MEMBER_CREATE' AND request_key=btrim(p_request_key) AND requested_by IS DISTINCT FROM auth.uid())
   THEN RAISE EXCEPTION 'MEMBER_CAPITAL_RECEIPT_FORBIDDEN' USING ERRCODE='42501';END IF;
  END IF;
  v_payload_hash := encode(digest(p_rows::text, 'sha256'), 'hex');

  -- Name/phone matches are allowed; repeat of an already successful exact batch is not.
  perform pg_advisory_xact_lock(hashtextextended('member-import:'||v_coop_id::text,0));
  if not exists(select 1 from public.erp_batch_requests where coop_id=v_coop_id and operation_type='MEMBER_CREATE' and request_key=btrim(p_request_key))
  and exists(select 1 from public.erp_batch_requests where coop_id=v_coop_id and operation_type='MEMBER_CREATE' and payload_hash=v_payload_hash and coalesce((result->>'success_count')::integer,0)>0) then
    return jsonb_build_object('request_key',btrim(p_request_key),'success_count',0,'failure_count',v_item_count,
      'items',(select jsonb_agg(jsonb_build_object('row_no',coalesce((x->>'row_no')::integer,n::integer),'ok',false,'hint','이미 처리한 파일입니다. 실패 행을 내려받아 수정한 뒤 다시 올려 주세요.')) from jsonb_array_elements(p_rows) with ordinality as rows(x,n)));
  end if;

  insert into public.erp_batch_requests (
    coop_id, operation_type, request_key, payload_hash, item_count, requested_by
  ) values (
    v_coop_id, 'MEMBER_CREATE', btrim(p_request_key), v_payload_hash, v_item_count, auth.uid()
  )
  on conflict (coop_id, operation_type, request_key) do nothing
  returning id into v_request_id;

  if v_request_id is null then
    select r.payload_hash, r.result
      into v_existing_hash, v_existing_result
      from public.erp_batch_requests r
     where r.coop_id = v_coop_id
       and r.operation_type = 'MEMBER_CREATE'
       and r.request_key = btrim(p_request_key);
    if v_existing_hash is distinct from v_payload_hash then
      raise exception 'REQUEST_KEY_PAYLOAD_MISMATCH';
    end if;
    if v_existing_result is null then
      raise exception 'BATCH_REQUEST_IN_PROGRESS';
    end if;
    return v_existing_result || jsonb_build_object('replayed', true);
  end if;

  for v_item, v_ordinality in
    select value, ordinality
      from jsonb_array_elements(p_rows) with ordinality
  loop
    begin
      perform private.reject_member_workbook_examples(jsonb_build_array(v_item));
      v_member_uuid := private.import_member_optional_row(v_item);
      v_success := v_success + 1;
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'row_no', coalesce((v_item->>'row_no')::integer, v_ordinality::integer),
        'ok', true,
        'member_uuid', v_member_uuid
      ));
    exception when others then
      get stacked diagnostics
        v_sqlstate = returned_sqlstate,
        v_message = message_text,
        v_hint = pg_exception_hint;
      v_failed := v_failed + 1;
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'row_no', coalesce((v_item->>'row_no')::integer, v_ordinality::integer),
        'ok', false,
        'sqlstate', v_sqlstate,
        'message', v_message,
        'hint', v_hint
      ));
    end;
  end loop;

  v_result := jsonb_build_object(
    'operation_type', 'MEMBER_CREATE',
    'request_key', btrim(p_request_key),
    'success_count', v_success,
    'failure_count', v_failed,
    'items', v_items,
    'replayed', false
  );

  update public.erp_batch_requests
     set status = 'COMPLETED', result = v_result, completed_at = now()
   where id = v_request_id
     and coop_id = v_coop_id;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION private.capital_import_api(p_action text, p_coop_id uuid, p_rows jsonb, p_request_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 c uuid:=private.capital_import_scope(p_coop_id); actor uuid:=auth.uid(); reviewed jsonb; item jsonb; raw jsonb;
 prior private.capital_import_receipts%rowtype; fingerprint text; written jsonb; ids jsonb:='[]'; total numeric:=0;
 pending integer:=0; result jsonb; join_payment_days jsonb; prior_join date;
BEGIN
 IF p_action NOT IN ('preview','apply') OR p_action IS NULL
 THEN RAISE EXCEPTION 'CAPITAL_IMPORT_ACTION_INVALID' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500
 OR octet_length(p_rows::text)>6000000
 THEN RAISE EXCEPTION 'CAPITAL_IMPORT_ROWS_INVALID' USING ERRCODE='22023'; END IF;
 IF p_action='preview' THEN
  PERFORM private.reject_member_workbook_examples(p_rows);
  RETURN jsonb_build_object('outcome','preview','rows',private.capital_import_review(c,p_rows));
 END IF;
 IF p_request_key IS NULL THEN RAISE EXCEPTION 'CAPITAL_IMPORT_KEY_REQUIRED' USING ERRCODE='22023'; END IF;
 fingerprint:=encode(public.digest(p_rows::text,'sha256'),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('capital-import:'||c::text,0));
 SELECT * INTO prior FROM private.capital_import_receipts WHERE coop_id=c AND actor_uid=actor AND request_key=p_request_key;
 IF FOUND THEN
  IF prior.payload_hash<>fingerprint THEN RAISE EXCEPTION 'CAPITAL_IMPORT_REQUEST_CHANGED' USING ERRCODE='PT409'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 PERFORM private.reject_member_workbook_examples(p_rows);
 reviewed:=private.capital_import_review(c,p_rows);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(reviewed) x WHERE x->>'status'<>'ready')
 THEN RAISE EXCEPTION 'CAPITAL_IMPORT_RECHECK_REQUIRED' USING ERRCODE='PT409',HINT='내역이 달라졌습니다. 다시 검사해 주세요.'; END IF;
 -- Same member row lock as the existing individual writer, in deterministic order.
 PERFORM m.id FROM public.coop_members m WHERE m.coop_id=c
  AND m.id IN (SELECT (x->>'member_uuid')::uuid FROM jsonb_array_elements(reviewed) x) ORDER BY m.id FOR UPDATE;
 reviewed:=private.capital_import_review(c,p_rows);
 FOR item IN SELECT value FROM jsonb_array_elements(reviewed) LOOP
  SELECT value INTO raw FROM jsonb_array_elements(p_rows) WHERE value->>'row_no'=item->>'row_no';
  IF item->>'status'<>'ready' OR nullif(raw->>'expected','') IS NULL OR raw->>'expected' IS DISTINCT FROM item->>'expected'
  THEN RAISE EXCEPTION 'CAPITAL_IMPORT_RECHECK_REQUIRED' USING ERRCODE='PT409',HINT='내역이 달라졌습니다. 다시 검사해 주세요.'; END IF;
 END LOOP;
 select coalesce(jsonb_object_agg(x.member_uuid,x.earliest),'{}'::jsonb) into join_payment_days
 from (
   select v->>'member_uuid' member_uuid,min((v->>'date')::date) earliest
   from jsonb_array_elements(reviewed) v
   where v->>'status'='ready' and (v->>'amount')::bigint>0
     and (v->>'date')::date between date '1900-01-01' and timezone('Asia/Seoul',now())::date
   group by v->>'member_uuid'
 ) x;
 FOR item IN SELECT value FROM jsonb_array_elements(reviewed) LOOP
  select m.join_date into strict prior_join from public.coop_members m where m.coop_id=c and m.id=(item->>'member_uuid')::uuid;
  -- Reuse the retired-to-owner-only writer. Never queue/send a historical import notification.
  written:=public.admin_manage_capital_without_notification_secure(NULL,item->>'member_id',(item->>'amount')::bigint,
   (item->>'date')::date,item->>'note',item->>'depositor');
  IF written->>'capital_id' IS NULL THEN RAISE EXCEPTION 'CAPITAL_IMPORT_WRITE_UNCONFIRMED'; END IF;
  perform private.fill_import_join_date(c,(item->>'member_uuid')::uuid,prior_join,(join_payment_days->>(item->>'member_uuid'))::date);
  PERFORM private.activate_imported_member_after_capital(c,(item->>'member_uuid')::uuid,(written->>'capital_id')::bigint);
  ids:=ids||jsonb_build_array(written->'capital_id');total:=total+(item->>'amount')::numeric;
  IF written->'requires_activation'='true'::jsonb AND EXISTS(SELECT 1 FROM public.coop_members m WHERE m.coop_id=c AND m.id=(item->>'member_uuid')::uuid AND m.status IS DISTINCT FROM '정상') THEN pending:=pending+1; END IF;
 END LOOP;
 result:=jsonb_build_object('outcome','saved','count',jsonb_array_length(reviewed),'total',total,'pending_activation_count',pending,'capital_ids',ids);
 INSERT INTO private.capital_import_receipts(coop_id,actor_uid,request_key,payload_hash,result) VALUES(c,actor,p_request_key,fingerprint,result);
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION private.member_workbook_api(p_action text, p_coop uuid, p_data jsonb, p_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c uuid:=private.member_workbook_scope(p_coop,p_data);actor uuid:=auth.uid();reviewed jsonb;old private.member_workbook_receipts%rowtype;
 fingerprint text;file_hash text;g text;bundle jsonb;one jsonb;res jsonb;members jsonb:='[]';payments jsonb:='[]';
 member_count integer:=0;payment_count integer:=0;total numeric:=0;subkey uuid;
BEGIN
 IF p_action='status' THEN
  IF p_key IS NULL THEN RAISE EXCEPTION 'WORKBOOK_KEY_REQUIRED' USING ERRCODE='22023';END IF;
  fingerprint:=encode(public.digest(p_data::text,'sha256'),'hex');
  -- Result-only: do not preview, match, write, or wait behind an active import.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('member-import:'||c::text,0))
   OR NOT pg_try_advisory_xact_lock(hashtextextended('capital-import:'||c::text,0))
  THEN RETURN jsonb_build_object('outcome','pending');END IF;
  SELECT * INTO old FROM private.member_workbook_receipts WHERE coop_id=c AND actor_uid=actor AND request_key=p_key;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome','not_found');END IF;
  IF old.payload_hash<>fingerprint THEN RAISE EXCEPTION 'WORKBOOK_REQUEST_CHANGED' USING ERRCODE='PT409';END IF;
  RETURN old.result||jsonb_build_object('replayed',true);
 END IF;
 IF p_action IN ('preview','apply') THEN
  PERFORM private.reject_member_workbook_examples(p_data->'members');
  PERFORM private.reject_member_workbook_examples(p_data->'payments');
 END IF;
 IF p_data->>'protocol'='existing-capital-1' THEN RETURN private.member_workbook_existing_api(p_action,p_coop,p_data,p_key); END IF;
 IF p_action IS NULL OR p_action NOT IN ('preview','apply') OR (p_data ? 'mode' AND p_data->>'mode' IS DISTINCT FROM 'groups') THEN RAISE EXCEPTION 'WORKBOOK_ACTION_INVALID' USING ERRCODE='22023';END IF;
 IF p_action='preview' THEN
  RETURN CASE WHEN p_data->>'mode'='groups' THEN private.member_workbook_group_review(c,p_data) ELSE private.member_workbook_review(c,p_data) END||jsonb_build_object('outcome','preview');
 END IF;
 IF p_key IS NULL THEN RAISE EXCEPTION 'WORKBOOK_KEY_REQUIRED' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('member-import:'||c::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('capital-import:'||c::text,0));
 fingerprint:=encode(public.digest(p_data::text,'sha256'),'hex');
 SELECT * INTO old FROM private.member_workbook_receipts WHERE coop_id=c AND actor_uid=actor AND request_key=p_key;
 IF FOUND THEN
  IF old.payload_hash<>fingerprint THEN RAISE EXCEPTION 'WORKBOOK_REQUEST_CHANGED' USING ERRCODE='PT409';END IF;
  RETURN old.result||jsonb_build_object('replayed',true);
 END IF;
 reviewed:=CASE WHEN p_data->>'mode'='groups' THEN private.member_workbook_group_review(c,p_data) ELSE private.member_workbook_review(c,p_data) END;
 file_hash:=private.member_workbook_file_hash(p_data);
 IF EXISTS(SELECT 1 FROM private.member_import_files f WHERE f.coop_id=c AND f.kind='workbook' AND f.fingerprint=file_hash) THEN
  RAISE EXCEPTION 'WORKBOOK_FILE_ALREADY_APPLIED' USING ERRCODE='PT409',HINT='이미 처리한 파일입니다. 남은 행 다운로드로 수정한 파일을 사용해 주세요.';
 END IF;
 IF p_data->>'mode' IS DISTINCT FROM 'groups' THEN
  res:=private.member_workbook_apply_atomic(p_action,c,p_data,p_key);
  INSERT INTO private.member_import_files(coop_id,kind,fingerprint) VALUES(c,'workbook',file_hash);
  RETURN res;
 END IF;
 -- Lock existing targets in the canonical member/capital order, then recheck the whole preview.
 PERFORM id FROM public.coop_members WHERE coop_id=c AND id IN
  (SELECT substr(x->>'target',10)::uuid FROM jsonb_array_elements(reviewed->'payments') x WHERE x->>'target' LIKE 'existing:%') ORDER BY id FOR UPDATE;
 reviewed:=private.member_workbook_group_review(c,p_data);
 IF nullif(p_data->>'expected','') IS NULL OR p_data->>'expected'<>reviewed->>'expected' THEN
  RAISE EXCEPTION 'WORKBOOK_RECHECK_REQUIRED' USING ERRCODE='PT409',HINT='내역이 달라졌습니다. 다시 검사해 주세요.';
 END IF;
 FOR g IN SELECT DISTINCT x->>'group' FROM (SELECT value x FROM jsonb_array_elements(reviewed->'members') UNION ALL SELECT value FROM jsonb_array_elements(reviewed->'payments')) s WHERE x->'eligible'='true'::jsonb ORDER BY 1 LOOP
  SELECT jsonb_build_object('members',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(p_data->'members') x WHERE 'new:'||(x->>'row_no')=g),'[]'),
   'payments',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(p_data->'payments') x WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(reviewed->'payments') y WHERE y->'row_no'=x->'row_no' AND y->>'group'=g)),'[]')) INTO bundle;
  BEGIN
   one:=private.member_workbook_review(c,bundle);
   subkey:=md5(p_key::text||':'||g)::uuid;
   res:=private.member_workbook_apply_atomic('apply',c,bundle||jsonb_build_object('expected',one->>'expected'),subkey);
   member_count:=member_count+(res->>'member_count')::integer;payment_count:=payment_count+(res->>'payment_count')::integer;total:=total+coalesce((res->>'total')::numeric,0);
   SELECT members||coalesce(jsonb_agg(jsonb_build_object('row_no',x->'row_no','ok',true)),'[]') INTO members FROM jsonb_array_elements(bundle->'members') x;
   SELECT payments||coalesce(jsonb_agg(jsonb_build_object('row_no',x->'row_no','ok',true)),'[]') INTO payments FROM jsonb_array_elements(bundle->'payments') x;
  EXCEPTION WHEN SQLSTATE '42501' THEN RAISE;
   WHEN OTHERS THEN
    SELECT members||coalesce(jsonb_agg(jsonb_build_object('row_no',x->'row_no','ok',false,'reason','등록하지 못했습니다. 다시 검사해 주세요.')),'[]') INTO members FROM jsonb_array_elements(bundle->'members') x;
    SELECT payments||coalesce(jsonb_agg(jsonb_build_object('row_no',x->'row_no','ok',false,'reason','연결된 묶음을 등록하지 못했습니다. 다시 검사해 주세요.')),'[]') INTO payments FROM jsonb_array_elements(bundle->'payments') x;
  END;
 END LOOP;
 SELECT members||coalesce(jsonb_agg(jsonb_build_object('row_no',x->'row_no','ok',false,'reason',coalesce(nullif(x->>'reason',''),'확인 필요'))),'[]') INTO members FROM jsonb_array_elements(reviewed->'members') x WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(members) y WHERE y->'row_no'=x->'row_no');
 SELECT payments||coalesce(jsonb_agg(jsonb_build_object('row_no',x->'row_no','ok',false,'reason',coalesce(nullif(x->>'reason',''),'확인 필요'))),'[]') INTO payments FROM jsonb_array_elements(reviewed->'payments') x WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(payments) y WHERE y->'row_no'=x->'row_no');
 res:=jsonb_build_object('outcome',CASE WHEN member_count+payment_count=jsonb_array_length(p_data->'members')+jsonb_array_length(p_data->'payments') THEN 'saved' ELSE 'partial' END,'member_count',member_count,'payment_count',payment_count,'members',members,'payments',payments,'total',total);
 IF member_count+payment_count>0 THEN INSERT INTO private.member_import_files(coop_id,kind,fingerprint) VALUES(c,'workbook',file_hash);END IF;
 INSERT INTO private.member_workbook_receipts(coop_id,actor_uid,request_key,payload_hash,result) VALUES(c,actor,p_key,fingerprint,res);
 RETURN res;
END $function$;

CREATE OR REPLACE FUNCTION private.capital_member_matching_api(p_action text, p_coop uuid, p_kind text, p_data jsonb, p_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid:=private.capital_import_scope(p_coop);actor uuid:=auth.uid();source jsonb:=p_data->'source';choices jsonb:=coalesce(p_data->'choices','{}');
 projected jsonb;matches jsonb:='{}';rows jsonb;outrows jsonb;matchrows jsonb;r jsonb;choice jsonb;matched jsonb;key_name text;res jsonb;
 fingerprint text;prior private.capital_matching_receipts%rowtype;blocked boolean;original_row jsonb;
begin
 if p_action not in('preview','apply','status') or p_action is null or p_kind not in('capital','workbook') or p_kind is null
 or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>6500000
 or exists(select 1 from jsonb_object_keys(p_data) k where k not in('source','choices')) then raise exception 'CAPITAL_MATCH_DATA_INVALID' using errcode='22023';end if;
 if jsonb_typeof(choices) is distinct from 'object' then raise exception 'CAPITAL_MATCH_CHOICES_INVALID' using errcode='22023';end if;
 if p_action in ('preview','apply') then
  if p_kind='workbook' then
   perform private.member_workbook_scope(c,source);
   perform private.reject_member_workbook_examples(source->'members');
   perform private.reject_member_workbook_examples(source->'payments');
  else perform private.reject_member_workbook_examples(source);end if;
 end if;
 if p_action='status' then
  if p_kind<>'workbook' then raise exception 'CAPITAL_MATCH_DATA_INVALID' using errcode='22023';end if;
  perform private.member_workbook_scope(c,source);
  if p_key is null then raise exception 'CAPITAL_MATCH_KEY_REQUIRED' using errcode='22023';end if;
  fingerprint:=encode(public.digest(p_data::text,'sha256'),'hex');
  -- Same envelope/owner as apply. No rematching and no business writes.
  if not pg_try_advisory_xact_lock(hashtextextended('capital-matching:'||c::text||':'||actor::text||':'||p_key::text,0))
   or not pg_try_advisory_xact_lock(hashtextextended('member-import:'||c::text,0))
   or not pg_try_advisory_xact_lock(hashtextextended('capital-import:'||c::text,0))
  then return jsonb_build_object('outcome','pending');end if;
  select * into prior from private.capital_matching_receipts where coop_id=c and actor_uid=actor and request_key=p_key;
  if not found then return jsonb_build_object('outcome','not_found');end if;
  if prior.kind<>p_kind or prior.payload_hash<>fingerprint then raise exception 'CAPITAL_MATCH_REQUEST_CHANGED' using errcode='PT409';end if;
  return prior.result||jsonb_build_object('replayed',true);
 end if;
 if p_action='apply' then
  if p_key is null then raise exception 'CAPITAL_MATCH_KEY_REQUIRED' using errcode='22023';end if;
  fingerprint:=encode(public.digest(p_data::text,'sha256'),'hex');
  perform pg_advisory_xact_lock(hashtextextended('capital-matching:'||c::text||':'||actor::text||':'||p_key::text,0));
  select * into prior from private.capital_matching_receipts where coop_id=c and actor_uid=actor and request_key=p_key;
  if found then if prior.kind<>p_kind or prior.payload_hash<>fingerprint then raise exception 'CAPITAL_MATCH_REQUEST_CHANGED' using errcode='PT409';end if;return prior.result||jsonb_build_object('replayed',true);end if;
  -- Use the canonical lock order BEFORE row locks; old and new writers must not deadlock.
  if p_kind='workbook' then perform pg_advisory_xact_lock(hashtextextended('member-import:'||c::text,0));end if;
  perform pg_advisory_xact_lock(hashtextextended('capital-import:'||c::text,0));
 end if;
 projected:=source;
 for key_name in select unnest(case when p_kind='capital' then array['rows'] else array['members','payments'] end) loop
  rows:=case when p_kind='capital' then source else source->key_name end;
  if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows)>500 then raise exception 'CAPITAL_MATCH_ROWS_INVALID' using errcode='22023';end if;
  if jsonb_typeof(coalesce(choices->key_name,'[]')) is distinct from 'array' or jsonb_array_length(coalesce(choices->key_name,'[]'))>500
  or exists(select 1 from jsonb_array_elements(coalesce(choices->key_name,'[]')) x group by x->>'row_no' having count(*)>1)
  then raise exception 'CAPITAL_MATCH_CHOICES_INVALID' using errcode='22023';end if;
  outrows:='[]';matchrows:='[]';
  for original_row in select value from jsonb_array_elements(rows) loop
   r:=original_row;select value into choice from jsonb_array_elements(coalesce(choices->key_name,'[]')) x where x->>'row_no'=r->>'row_no';choice:=coalesce(choice,'{}');
   matched:=private.capital_matching_target(c,r,choice,key_name='members');
   if p_kind='workbook' and key_name='payments' and matched->>'state'='choose' and nullif(btrim(r->>'member_id'),'') is null
    and exists(select 1 from jsonb_array_elements(source->'members') mm join jsonb_array_elements(matches->'members') mt on mm->>'row_no'=mt->>'row_no'
     where mt->>'state'='original' and mm->>'member_type'=r->>'member_type' and btrim(mm->>'name')=btrim(r->>'name'))
   then matched:=jsonb_build_object('state','original','row_no',r->'row_no');end if;
   if p_action='apply' and matched->>'state'<>'original' then
    if nullif(matched->>'member_uuid','') is not null then
     perform id from public.coop_members where coop_id=c and id=(matched->>'member_uuid')::uuid for update;
     matched:=private.capital_matching_target(c,r,choice,key_name='members');
    end if;
    if choice->>'expected_match' is distinct from matched->>'expected_match' then raise exception 'CAPITAL_MATCH_RECHECK_REQUIRED' using errcode='PT409',hint='연결 대상이 달라졌습니다. 다시 검사해 주세요.';end if;
   end if;
   if matched->>'state'='matched' then r:=r||jsonb_build_object('member_id',matched->>'member_id','name',matched->>'name');
   elsif matched->>'state'='choose' then
    if p_kind='capital' and p_action='apply' then raise exception 'CAPITAL_MATCH_RECHECK_REQUIRED' using errcode='PT409';end if;
    if p_kind='workbook' then r:=r||jsonb_build_object('_issues',coalesce(r->'_issues','[]')||jsonb_build_array(matched->>'reason'));end if;
   end if;
   if key_name<>'members' then r:=r-'phone';end if;
   outrows:=outrows||jsonb_build_array(r);matchrows:=matchrows||jsonb_build_array(matched);
  end loop;
  matches:=matches||jsonb_build_object(key_name,matchrows);
  if p_kind='capital' then projected:=outrows;else projected:=jsonb_set(projected,array[key_name],outrows);end if;
 end loop;
 if p_kind='capital' then res:=private.capital_import_api(p_action,c,projected,p_key);
 else res:=private.member_workbook_api(p_action,c,projected,p_key);end if;
 if p_action='preview' then
  if p_kind='capital' then
   select jsonb_agg(case when mt->>'state'='choose' then x||jsonb_build_object('status','error','reason',mt->>'reason','expected',null) else x end order by ord) into outrows
    from jsonb_array_elements(res->'rows') with ordinality z(x,ord) left join lateral(select value mt from jsonb_array_elements(matches->'rows') y where y->>'row_no'=x->>'row_no') q on true;
   res:=jsonb_set(res,'{rows}',coalesce(outrows,'[]'));
  end if;
  return res||jsonb_build_object('matches',matches);
 end if;
 insert into private.capital_matching_receipts(coop_id,actor_uid,request_key,kind,payload_hash,result) values(c,actor,p_key,p_kind,fingerprint,res);
 return res;
end;$function$;

CREATE OR REPLACE FUNCTION private.member_bank_fill_api(p_action text, p_coop_id uuid, p_actor_uid uuid, p_rows jsonb, p_request_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid;actor uuid:=auth.uid();h text;receipt private.member_bank_import_receipts%rowtype;review jsonb;r jsonb;src jsonb;m public.coop_members%rowtype;
 changes jsonb;written jsonb;rows jsonb:='[]';n integer:=0;ch text;rev text;
begin
 if actor is null or actor is distinct from p_actor_uid then raise exception 'BANK_IMPORT_ACTOR_CHANGED' using errcode='42501';end if;
 c:=private.member_workbook_scope(p_coop_id,jsonb_build_object('members','[]'::jsonb,'payments','[]'::jsonb));
 if p_action='preview' then
  perform private.reject_member_workbook_examples(p_rows);
  return private.member_bank_fill_review(c,p_rows);end if;
 if p_request_key is null then raise exception 'BANK_IMPORT_KEY_REQUIRED' using errcode='22023';end if;
 if p_action='status' then select * into receipt from private.member_bank_import_receipts where coop_id=c and actor_uid=actor and request_key=p_request_key;
  return case when found then receipt.result||jsonb_build_object('replayed',true) else jsonb_build_object('outcome','not_found') end;end if;
 if p_action<>'apply' or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 25 then raise exception 'BANK_IMPORT_ACTION_INVALID' using errcode='22023';end if;
 h:=encode(public.digest('fill-empty-v1:'||p_rows::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended('member-bank-import:'||c::text||':'||actor::text||':'||p_request_key::text,0));
 select * into receipt from private.member_bank_import_receipts where coop_id=c and actor_uid=actor and request_key=p_request_key;
 if found then if receipt.payload_hash<>h then raise exception 'BANK_IMPORT_KEY_REUSED' using errcode='PT409';end if;return receipt.result||jsonb_build_object('replayed',true);end if;
 perform private.reject_member_workbook_examples(p_rows);
 -- Lock only matched members in stable order; the bank writer rechecks authority/revision.
 review:=private.member_bank_fill_review(c,p_rows);
 perform 1 from public.coop_members x where x.coop_id=c and x.id in(select (v->>'target')::uuid from jsonb_array_elements(review->'rows')v where v->>'target' is not null) order by x.id for update;
 review:=private.member_bank_fill_review(c,p_rows);
 for r in select value from jsonb_array_elements(review->'rows') loop
  select value into src from jsonb_array_elements(p_rows)x where x->>'row_no'=r->>'row_no';
  if r->>'skipped'='true' then rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',true,'skipped',true));continue;end if;
  if r->>'eligible'<>'true' then rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',false,'reason',r->>'reason'));continue;end if;
  if nullif(src->>'expected','') is null or src->>'expected' is distinct from r->>'expected' then rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',false,'reason','검토 후 회원 정보가 바뀌었습니다. 다시 검사해 주세요.'));continue;end if;
  select * into m from public.coop_members where id=(r->>'target')::uuid and coop_id=c;
  changes:='{}';
  if (r->'fill_fields') ? 'bank_name' then changes:=changes||jsonb_build_object('bank_name',r->'bank'->>'value');end if;
  if (r->'fill_fields') ? 'account_holder' then changes:=changes||jsonb_build_object('account_holder',btrim(src->>'account_holder'));end if;
  if (r->'fill_fields') ? 'bank_account' then changes:=changes||jsonb_build_object('bank_account',regexp_replace(src->>'bank_account','[ -]','','g'));end if;
  begin
   written:=private.member_bank_write(c,m.id,changes,r->>'expected');
   if written->>'outcome'<>'saved' then raise exception 'BANK_IMPORT_CONFLICT' using errcode='PT409';end if;
   ch:=encode(public.digest(changes::text,'sha256'),'hex');select md5(jsonb_build_array(x.bank_name,x.account_holder,x.account_number)::text) into rev from public.coop_members x where x.id=m.id and x.coop_id=c;
   insert into private.member_bank_import_rows values(c,m.id,ch,rev,clock_timestamp()) on conflict(coop_id,member_uid,changes_hash) do update set bank_revision=excluded.bank_revision,processed_at=excluded.processed_at;
   n:=n+1;rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',true));
  exception when others then
   rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',false,'reason',case when sqlstate='42501' then '현재 권한으로는 반영할 수 없습니다. 권한을 다시 확인해 주세요.' when sqlstate='PT409' then '다른 수정과 겹쳤습니다. 다시 검사해 주세요.' else '계좌정보를 반영하지 못했습니다. 입력과 회원 상태를 확인해 주세요.' end));
  end;
 end loop;
 written:=jsonb_build_object('outcome','finished','saved_count',n,'rows',rows);
 insert into private.member_bank_import_receipts values(c,actor,p_request_key,h,written,clock_timestamp());return written;
end$function$;

CREATE OR REPLACE FUNCTION private.member_bank_import_api(p_action text, p_coop_id uuid, p_actor_uid uuid, p_rows jsonb, p_request_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid;actor uuid:=auth.uid();h text;receipt private.member_bank_import_receipts%rowtype;review jsonb;r jsonb;src jsonb;m public.coop_members%rowtype;
 changes jsonb;written jsonb;rows jsonb:='[]';n integer:=0;ch text;rev text;
begin
 if actor is null or actor is distinct from p_actor_uid then raise exception 'BANK_IMPORT_ACTOR_CHANGED' using errcode='42501';end if;
 c:=private.member_workbook_scope(p_coop_id,jsonb_build_object('members','[]'::jsonb,'payments','[]'::jsonb));
 if p_action='preview' then
  perform private.reject_member_workbook_examples(p_rows);
  return private.member_bank_review(c,p_rows);end if;
 if p_request_key is null then raise exception 'BANK_IMPORT_KEY_REQUIRED' using errcode='22023';end if;
 if p_action='status' then select * into receipt from private.member_bank_import_receipts where coop_id=c and actor_uid=actor and request_key=p_request_key;
  return case when found then receipt.result||jsonb_build_object('replayed',true) else jsonb_build_object('outcome','not_found') end;end if;
 if p_action<>'apply' or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 25 then raise exception 'BANK_IMPORT_ACTION_INVALID' using errcode='22023';end if;
 h:=encode(public.digest(p_rows::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended('member-bank-import:'||c::text||':'||actor::text||':'||p_request_key::text,0));
 select * into receipt from private.member_bank_import_receipts where coop_id=c and actor_uid=actor and request_key=p_request_key;
 if found then if receipt.payload_hash<>h then raise exception 'BANK_IMPORT_KEY_REUSED' using errcode='PT409';end if;return receipt.result||jsonb_build_object('replayed',true);end if;
 perform private.reject_member_workbook_examples(p_rows);
 -- Lock only matched members in stable order; the bank writer rechecks authority/revision.
 review:=private.member_bank_review(c,p_rows);
 perform 1 from public.coop_members x where x.coop_id=c and x.id in(select (v->>'target')::uuid from jsonb_array_elements(review->'rows')v where v->>'target' is not null) order by x.id for update;
 review:=private.member_bank_review(c,p_rows);
 for r in select value from jsonb_array_elements(review->'rows') loop
  select value into src from jsonb_array_elements(p_rows)x where x->>'row_no'=r->>'row_no';
  if r->>'skipped'='true' then rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',true,'skipped',true));continue;end if;
  if r->>'eligible'<>'true' then rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',false,'reason',r->>'reason'));continue;end if;
  if nullif(src->>'expected','') is null or src->>'expected' is distinct from r->>'expected' then rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',false,'reason','검토 후 회원 정보가 바뀌었습니다. 다시 검사해 주세요.'));continue;end if;
  select * into m from public.coop_members where id=(r->>'target')::uuid and coop_id=c;
  changes:='{}';
  if coalesce(r->'bank'->>'value','')<>'' then changes:=changes||jsonb_build_object('bank_name',r->'bank'->>'value');end if;
  if btrim(coalesce(src->>'account_holder',''))<>'' then changes:=changes||jsonb_build_object('account_holder',btrim(src->>'account_holder'));end if;
  if btrim(coalesce(src->>'bank_account',''))<>'' then changes:=changes||jsonb_build_object('bank_account',regexp_replace(src->>'bank_account','[ -]','','g'));end if;
  begin
   written:=private.member_bank_write(c,m.id,changes,r->>'expected');
   if written->>'outcome'<>'saved' then raise exception 'BANK_IMPORT_CONFLICT' using errcode='PT409';end if;
   ch:=encode(public.digest(changes::text,'sha256'),'hex');select md5(jsonb_build_array(x.bank_name,x.account_holder,x.account_number)::text) into rev from public.coop_members x where x.id=m.id and x.coop_id=c;
   insert into private.member_bank_import_rows values(c,m.id,ch,rev,clock_timestamp()) on conflict(coop_id,member_uid,changes_hash) do update set bank_revision=excluded.bank_revision,processed_at=excluded.processed_at;
   n:=n+1;rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',true));
  exception when others then
   rows:=rows||jsonb_build_array(jsonb_build_object('row_no',r->'row_no','ok',false,'reason',case when sqlstate='42501' then '현재 권한으로는 반영할 수 없습니다. 권한을 다시 확인해 주세요.' when sqlstate='PT409' then '다른 수정과 겹쳤습니다. 다시 검사해 주세요.' else '계좌정보를 반영하지 못했습니다. 입력과 회원 상태를 확인해 주세요.' end));
  end;
 end loop;
 written:=jsonb_build_object('outcome','finished','saved_count',n,'rows',rows);
 insert into private.member_bank_import_receipts values(c,actor,p_request_key,h,written,clock_timestamp());return written;
end$function$;

notify pgrst, 'reload schema';
