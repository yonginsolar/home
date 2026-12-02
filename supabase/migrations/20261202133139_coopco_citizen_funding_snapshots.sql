set local lock_timeout='5s';

-- Funding-only uploads have their own active chain. A six-column workbook can
-- replace funding data without replacing or zeroing the capital ledger.
alter table public.coopco_external_upload_batches drop constraint coopco_external_upload_batches_upload_mode_check,
  add constraint coopco_external_upload_batches_upload_mode_check check(upload_mode in ('summary','ledger','funding'));
drop index public.coopco_ext_batches_one_active_ix;
create unique index coopco_ext_batches_one_active_ix on public.coopco_external_upload_batches(external_coop_id)
  where status='active' and upload_mode<>'funding';
create unique index coopco_ext_funding_one_active_ix on public.coopco_external_upload_batches(external_coop_id)
  where status='active' and upload_mode='funding';
alter table public.coopco_external_member_snapshots alter column capital_amount drop not null;
alter table public.coopco_external_member_confirmations alter column pending_capital_amount drop not null,
  add column pending_funding_items jsonb not null default '[]' check(jsonb_typeof(pending_funding_items)='array');
alter table private.coopco_external_preview_tokens add column funding_mode boolean not null default false;
alter table public.coopco_external_member_snapshots add constraint coopco_external_snapshots_id_batch_key unique(id,batch_id);
create table public.coopco_external_funding_items (
  snapshot_id uuid not null,
  batch_id uuid not null,
  row_no integer not null check(row_no between 1 and 5001),
  external_contract_key text check(length(external_contract_key) between 1 and 100),
  product_name text not null check(length(btrim(product_name)) between 1 and 160),
  remaining_principal bigint not null check(remaining_principal>=0),
  annual_rate_pct numeric(5,2) not null check(annual_rate_pct between 0 and 20),
  maturity_date date not null check(maturity_date>=date '1900-01-01'),
  repayment_method text check(repayment_method in ('bullet','equal_pi','equal_p')),
  status text not null check(status in ('active','extended','repaid','cancelled')),
  cumulative_interest_net bigint check(cumulative_interest_net>=0),
  fiscal_year_interest_net bigint check(fiscal_year_interest_net>=0),
  interest_fiscal_year integer check(interest_fiscal_year between 1900 and 9999),
  primary key(snapshot_id,row_no),
  foreign key(snapshot_id,batch_id) references public.coopco_external_member_snapshots(id,batch_id) on delete cascade,
  unique(batch_id,external_contract_key),
  check((fiscal_year_interest_net is null)=(interest_fiscal_year is null)),
  check(cumulative_interest_net is null or fiscal_year_interest_net is null or fiscal_year_interest_net<=cumulative_interest_net),
  check(status in ('active','extended') or remaining_principal=0)
);
alter table public.coopco_external_funding_items enable row level security;
revoke all on public.coopco_external_funding_items from public,anon,authenticated,service_role;

create function private.coopco_p3_funding_values(items jsonb, as_of date) returns jsonb
language plpgsql set search_path='' as $$
declare i jsonb; st text; k text; term date; rate numeric; n numeric; cumulative numeric; yearly numeric; yr integer;
  out jsonb:='[]';
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 5000 then
    raise exception 'COOPCO_INVALID_FUNDING' using errcode='22023';end if;
  for i in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(i) is distinct from 'object'
      or i-array['row_no','external_contract_key','product_name','remaining_principal','annual_rate_pct','maturity_date',
        'repayment_method','status','cumulative_interest_net','fiscal_year_interest_net','interest_fiscal_year']<>'{}'
      or coalesce(i->>'row_no','') !~ '^[1-9][0-9]{0,3}$' or (i->>'row_no')::integer>5001
      or length(btrim(coalesce(i->>'product_name',''))) not between 1 and 160
      or length(i->>'external_contract_key')>100 or coalesce(i->>'maturity_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      then raise exception 'COOPCO_INVALID_FUNDING' using errcode='22023';end if;
    st:=coalesce(i->>'status','active'); k:=nullif(btrim(i->>'external_contract_key'),'');
    term:=(i->>'maturity_date')::date;
    rate:=private.coopco_p3_numeric(i->'annual_rate_pct',2);
    n:=private.coopco_p3_numeric(i->'remaining_principal',0);
    cumulative:=private.coopco_p3_numeric(i->'cumulative_interest_net',0);
    yearly:=private.coopco_p3_numeric(i->'fiscal_year_interest_net',0);
    yr:=private.coopco_p3_year(i->'interest_fiscal_year',as_of);
    if n is null or rate is null or rate>20 or term<date '1900-01-01'
      or st not in ('active','extended','repaid','cancelled') or (st in ('repaid','cancelled') and n<>0)
      or (i->>'repayment_method' is not null and i->>'repayment_method' not in ('bullet','equal_pi','equal_p'))
      or (yearly is null)<>(yr is null) or yearly>cumulative then
      raise exception 'COOPCO_INVALID_FUNDING' using errcode='22023';end if;
    out:=out||jsonb_build_array(jsonb_build_object('row_no',(i->>'row_no')::integer,'external_contract_key',k,
      'product_name',btrim(i->>'product_name'),'remaining_principal',n,'annual_rate_pct',rate,'maturity_date',term,
      'repayment_method',i->>'repayment_method','status',st,'cumulative_interest_net',cumulative,
      'fiscal_year_interest_net',yearly,'interest_fiscal_year',yr));
  end loop;
  if exists(select 1 from jsonb_array_elements(out) x group by x->>'row_no' having count(*)>1)
    or exists(select 1 from jsonb_array_elements(out) x where x->>'external_contract_key' is not null
      group by x->>'external_contract_key' having count(*)>1) then
    raise exception 'COOPCO_DUPLICATE_FUNDING' using errcode='22023';end if;
  return out;
end $$;
revoke all on function private.coopco_p3_funding_values(jsonb,date) from public,anon,authenticated,service_role;

create or replace function private.coopco_p3_preview_by_kind(p_user uuid,p_coop uuid,p_rows jsonb,p_pepper bytea,p_funding boolean)
returns jsonb language plpgsql set search_path='' as $$
declare v_preview uuid:=gen_random_uuid(); v_base uuid; t timestamptz:=clock_timestamp(); v_count integer; v_result jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>5000
    or octet_length(p_pepper) is distinct from 32 then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_rows) x(j) where jsonb_typeof(j)<>'object'
     or (j-ARRAY['row_index','phone_key','name_key'])<>'{}'::jsonb
     or coalesce(j->>'row_index','')!~'^[1-9][0-9]{0,3}$' or (j->>'row_index')::int>5001
     or coalesce(j->>'phone_key','')!~'^[a-f0-9]{64}$' or coalesce(j->>'name_key','')!~'^[a-f0-9]{64}$')
   or (select count(distinct j->>'row_index') from jsonb_array_elements(p_rows) x(j))<>jsonb_array_length(p_rows) then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  v_count:=jsonb_array_length(p_rows);
  insert into private.coopco_external_preview_quota as q(admin_user_id,external_coop_id,quota_date,rows_count)
  values(p_user,p_coop,(t at time zone 'Asia/Seoul')::date,v_count)
  on conflict(admin_user_id,external_coop_id,quota_date) do update set rows_count=q.rows_count+excluded.rows_count
    where q.rows_count+excluded.rows_count<=25000;
  if not found then return '{"ok":false,"code":"COOPCO_PREVIEW_LIMIT"}'; end if;
  delete from private.coopco_external_preview_tokens p where p.token_hash in (
    select x.token_hash from private.coopco_external_preview_tokens x where x.expires_at<t
    order by x.expires_at limit 5000 for update skip locked);
  select id into v_base from public.coopco_external_upload_batches where external_coop_id=p_coop and status='active' and (upload_mode='funding')=p_funding;
  with eligible as materialized (
    select v.user_id,v.phone_key,v.identity_version
    from public.coopco_external_member_consents c
    join private.coopco_verified_phones v on v.user_id=c.user_id and v.identity_version=c.identity_version
    where c.external_coop_id=p_coop and c.status='active' and v.revoked_at is null
      and private.coopco_p3_member(v.user_id)
  ), names as materialized (
    select distinct e.user_id,private.coopco_p3_name_key(m.name,p_pepper) as name_key
    from eligible e join public.coop_members m on m.auth_user_id=e.user_id and m.status in ('정상','active')
    join public.coops c on c.id=m.coop_id and c.is_active
    join public.coopco_partner_coops p on p.coop_id=c.id and p.is_enabled
    where m.name is not null
  ), lookups as (
    select (j->>'row_index')::int as idx, ph.users as phones, nh.users as persons,
      decode(j->>'phone_key','hex') source_phone,decode(j->>'name_key','hex') source_name
    from jsonb_array_elements(p_rows) x(j)
    cross join lateral (
      select array_agg(e.user_id) users from eligible e where e.phone_key=decode(j->>'phone_key','hex')
    ) ph
    cross join lateral (
      select array_agg(n.user_id) users from names n where n.name_key=decode(j->>'name_key','hex')
    ) nh
  ), candidates as (
    select idx,case when cardinality(phones)>1 then 'shared_phone_conflict'
      when cardinality(phones)=1 and phones[1]=any(persons) then 'exact'
      when cardinality(phones)=1 then 'partial_phone_only'
      when cardinality(persons)=1 then 'partial_name_only' else 'unmatched' end as status,
      case when cardinality(phones)=1 then phones[1] when phones is null and cardinality(persons)=1 then persons[1] end as uid,
      source_phone,source_name
    from lookups
  ), matched as materialized (
    select c.*,e.identity_version,
      case when c.status in ('exact','partial_name_only','partial_phone_only') then encode(extensions.gen_random_bytes(32),'hex') end as token,
      case when c.status='exact' then s.capital_amount end as previous_amount
    from candidates c left join eligible e on e.user_id=c.uid
    left join public.coopco_external_member_snapshots s on s.batch_id=v_base and s.user_id=e.user_id and s.identity_version=e.identity_version
  ), inserted as (
    insert into private.coopco_external_preview_tokens(token_hash,external_coop_id,admin_user_id,target_user_id,identity_version,
      preview_id,row_index,base_batch_id,match_status,source_phone_key,source_name_key,expires_at,created_at,funding_mode)
    select extensions.digest(token,'sha256'),p_coop,p_user,uid,identity_version,v_preview,idx,v_base,status,source_phone,source_name,
      t+interval '30 minutes',t,p_funding
    from matched where token is not null
  )
  select jsonb_build_object('ok',true,'preview_id',v_preview,'base_batch_id',v_base,'missing_existing_count',
    (select count(*) from public.coopco_external_member_snapshots s where s.batch_id=v_base
     and private.coopco_p3_verified(s.user_id,p_coop,s.identity_version)
     and not exists(select 1 from matched m where m.uid=s.user_id and m.status='exact')),
    'rows',coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('row_index',m.idx,'status',m.status,
      'opaque_match_token',m.token,'previous_capital_amount',m.previous_amount)) order by m.idx),'[]'::jsonb))
  into v_result from matched m;
  return v_result;
end
$$;

revoke all on function private.coopco_p3_preview_by_kind(uuid,uuid,jsonb,bytea,boolean) from public,anon,authenticated,service_role;

create or replace function private.coopco_p3_preview(p_user uuid,p_coop uuid,p_rows jsonb,p_pepper bytea)
returns jsonb language sql set search_path='' as $$
 select private.coopco_p3_preview_by_kind(p_user,p_coop,p_rows,p_pepper,false)
$$;

create or replace function private.coopco_p3_values(p_row jsonb,p_mode text,p_scope text,p_as_of date)
returns jsonb language plpgsql set search_path='' as $$
declare
 c numeric; opening numeric; units numeric; dividend numeric; gen numeric; dy int; gy int;
 move numeric:=0; tx jsonb; clean jsonb:='[]'; day date; amount numeric; kind text;
begin
  if p_mode='funding' then
    if jsonb_typeof(p_row) is distinct from 'object' or p_row-array['row_index','token','funding_items','admin_edited']<>'{}'
      then raise exception 'COOPCO_INVALID_FUNDING' using errcode='22023';end if;
    return jsonb_build_object('funding_items',private.coopco_p3_funding_values(p_row->'funding_items',p_as_of),'ledger_items','[]'::jsonb);
  end if;
  if jsonb_typeof(p_row) is distinct from 'object' or p_row-ARRAY['row_index','token','capital_amount',
    'opening_capital_amount','shares','latest_dividend_amount','dividend_fiscal_year','estimated_kwh','generation_fiscal_year',
    'admin_edited','ledger_items']<>'{}'::jsonb then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  c:=private.coopco_p3_numeric(p_row->'capital_amount',2);
  opening:=private.coopco_p3_numeric(p_row->'opening_capital_amount',2);
  units:=private.coopco_p3_numeric(p_row->'shares',4);
  dividend:=private.coopco_p3_numeric(p_row->'latest_dividend_amount',2);
  gen:=private.coopco_p3_numeric(p_row->'estimated_kwh',4);
  dy:=private.coopco_p3_year(p_row->'dividend_fiscal_year',p_as_of);
  gy:=private.coopco_p3_year(p_row->'generation_fiscal_year',p_as_of);
  if p_mode='ledger' then
    if p_scope='partial' and opening is null then raise exception 'COOPCO_OPENING_REQUIRED' using errcode='22023';end if;
    if p_scope='full' and coalesce(opening,0)<>0 then raise exception 'COOPCO_INVALID_OPENING' using errcode='22023';end if;
    if jsonb_typeof(p_row->'ledger_items') is distinct from 'array' or jsonb_array_length(p_row->'ledger_items') not between 1 and 5000 then
      raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';
    end if;
    for tx in select value from jsonb_array_elements(p_row->'ledger_items') loop
      if jsonb_typeof(tx)<>'object' or tx-ARRAY['tx_date','category','amount','shares']<>'{}'::jsonb
        or coalesce(tx->>'tx_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';
      end if;
      day:=(tx->>'tx_date')::date; kind:=tx->>'category'; amount:=private.coopco_p3_numeric(tx->'amount',2,true);
      if day>p_as_of or day<date '1900-01-01' or amount is null or kind is null
        or kind not in ('출자','증좌','감좌','환급','배당','기타')
        or (kind in ('감좌','환급') and amount>0) or (kind in ('출자','증좌','배당') and amount<0)
      then raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';end if;
      if kind in ('출자','증좌','감좌','환급') then move:=move+amount;end if;
      clean:=clean||jsonb_build_array(jsonb_build_object('tx_date',day,'category',kind,'amount',amount,
        'shares',private.coopco_p3_numeric(tx->'shares',4,true)));
    end loop;
    if c is not null and c<>move+coalesce(opening,0) then raise exception 'COOPCO_BALANCE_MISMATCH' using errcode='22023';end if;
    c:=move+coalesce(opening,0);
  elsif opening is not null or p_row ? 'ledger_items' then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  if c is null or c<0 or c>=100000000000000 then raise exception 'COOPCO_INVALID_AMOUNT' using errcode='22023';end if;
  return jsonb_build_object('capital_amount',c,'opening_capital_amount',opening,'shares',units,
    'latest_dividend_amount',dividend,'dividend_fiscal_year',dy,'estimated_kwh',gen,'generation_fiscal_year',gy,
    'admin_edited',p_row->'admin_edited'='true'::jsonb,'ledger_items',clean);
end
$$;

create or replace function private.coopco_p3_store_snapshot(
  p_batch uuid,p_coop uuid,p_user uuid,p_version uuid,p_day date,p_match text,p_value jsonb,p_forward boolean
) returns uuid language plpgsql set search_path='' as $$
declare s uuid;
begin
  insert into public.coopco_external_member_snapshots(batch_id,external_coop_id,user_id,identity_version,capital_amount,
    opening_capital_amount,shares,latest_dividend_amount,dividend_fiscal_year,estimated_kwh,generation_fiscal_year,
    as_of_date,match_type,admin_edited,carried_forward)
  values(p_batch,p_coop,p_user,p_version,(p_value->>'capital_amount')::numeric,(p_value->>'opening_capital_amount')::numeric,
    (p_value->>'shares')::numeric,(p_value->>'latest_dividend_amount')::numeric,(p_value->>'dividend_fiscal_year')::int,
    (p_value->>'estimated_kwh')::numeric,(p_value->>'generation_fiscal_year')::int,p_day,p_match,
    coalesce((p_value->>'admin_edited')::boolean,false),p_forward)
  returning id into s;
  insert into public.coopco_external_ledger_items(snapshot_id,tx_date,category,amount,shares)
  select s,t.tx_date,t.category,t.amount,t.shares
  from jsonb_to_recordset(coalesce(p_value->'ledger_items','[]'::jsonb)) t(tx_date date,category text,amount numeric,shares numeric);
  insert into public.coopco_external_funding_items(snapshot_id,batch_id,row_no,external_contract_key,product_name,remaining_principal,
    annual_rate_pct,maturity_date,repayment_method,status,cumulative_interest_net,fiscal_year_interest_net,interest_fiscal_year)
  select s,p_batch,f.row_no,f.external_contract_key,f.product_name,f.remaining_principal,f.annual_rate_pct,f.maturity_date,
    f.repayment_method,f.status,f.cumulative_interest_net,f.fiscal_year_interest_net,f.interest_fiscal_year
  from jsonb_to_recordset(coalesce(p_value->'funding_items','[]')) f(row_no integer,external_contract_key text,product_name text,
    remaining_principal bigint,annual_rate_pct numeric,maturity_date date,repayment_method text,status text,
    cumulative_interest_net bigint,fiscal_year_interest_net bigint,interest_fiscal_year integer);
  return s;
end
$$;

create or replace function private.coopco_p3_commit(p_user uuid,p_coop uuid,p_data jsonb,p_pepper bytea)
returns jsonb language plpgsql set search_path='' as $$
declare
 t timestamptz:=clock_timestamp(); v_base uuid; v_base_day date; v_preview uuid;
 v_batch uuid; v_mode text:=p_data->>'upload_mode'; v_scope text:=p_data->>'ledger_scope';
 v_policy text:=p_data->>'missing_existing_policy'; v_day date; v_count int; v_target uuid;
 v_old public.coopco_external_member_snapshots%rowtype;
 v_tok private.coopco_external_preview_tokens%rowtype;
 v_items jsonb; v_code text; v_id uuid; v_out jsonb:='[]'; v_val jsonb;
 v_exact jsonb:=p_data->'exact_items'; v_partial jsonb:=p_data->'partial_requests';
 rec record; v_seen uuid[]:='{}'; v_ledgers integer:=0; v_phones uuid[]; v_names uuid[];
begin
  if octet_length(p_pepper) is distinct from 32 or p_data-ARRAY['external_coop_id','preview_id','base_batch_id','upload_mode','ledger_scope','as_of_date',
    'unmatched_discarded_count','missing_existing_policy','exact_items','partial_requests']<>'{}'::jsonb
    or v_mode is null or v_mode not in ('summary','ledger','funding')
    or (v_mode='funding' and not exists(select 1 from public.coopco_external_coops where id=p_coop and coop_legal_type='social'))
    or (v_mode='ledger' and (v_scope is null or v_scope not in ('full','partial'))) or (v_mode<>'ledger' and v_scope is not null)
    or v_policy is null or v_policy not in ('keep','deactivate')
    or jsonb_typeof(v_exact) is distinct from 'array' or jsonb_typeof(v_partial) is distinct from 'array'
    or coalesce(p_data->>'as_of_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
  end if;
  v_day:=(p_data->>'as_of_date')::date; v_preview:=(p_data->>'preview_id')::uuid;
  v_count:=private.coopco_p3_numeric(p_data->'unmatched_discarded_count',0);
  if v_day<date '2000-01-01' or v_day>(t at time zone 'Asia/Seoul')::date or v_preview is null
    or v_count is null or v_count>5000 or jsonb_array_length(v_exact)+jsonb_array_length(v_partial) not between 1 and 5000
  then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
  select id,as_of_date into v_base,v_base_day from public.coopco_external_upload_batches
  where external_coop_id=p_coop and status='active' and (upload_mode='funding')=(v_mode='funding') for update;
  if v_base is distinct from (p_data->>'base_batch_id')::uuid or v_day<v_base_day then
    return '{"ok":false,"code":"COOPCO_SNAPSHOT_CHANGED"}';
  end if;

  -- Validate all rows first. A duplicate destination may not silently overwrite a member.
  v_items:='[]';
  for rec in
    select a.value j,true is_exact from jsonb_array_elements(v_exact) a
    union all select a.value,false from jsonb_array_elements(v_partial) a
  loop
    if coalesce(rec.j->>'token','')!~'^[a-f0-9]{64}$'
      or coalesce(rec.j->>'row_index','')!~'^[1-9][0-9]{0,3}$' then
      raise exception 'COOPCO_INVALID_TOKEN' using errcode='22023';end if;
    select * into v_tok from private.coopco_external_preview_tokens x
    where x.token_hash=extensions.digest(rec.j->>'token','sha256') and x.admin_user_id=p_user
      and x.external_coop_id=p_coop and x.preview_id=v_preview and x.base_batch_id is not distinct from v_base
      and x.funding_mode=(v_mode='funding') and x.row_index=(rec.j->>'row_index')::int and x.expires_at>t and x.consumed_at is null for update;
    if not found or (v_tok.match_status='exact')<>rec.is_exact or v_tok.target_user_id=any(v_seen)
       or not private.coopco_p3_verified(v_tok.target_user_id,p_coop,v_tok.identity_version) then
      raise exception 'COOPCO_INVALID_TOKEN' using errcode='42501';
    end if;
    select array_agg(v.user_id) into v_phones from private.coopco_verified_phones v
      where v.phone_key=v_tok.source_phone_key and private.coopco_p3_verified(v.user_id,p_coop,v.identity_version);
    select array_agg(distinct m.auth_user_id) into v_names from public.coop_members m
      join public.coops c on c.id=m.coop_id and c.is_active
      join public.coopco_partner_coops p on p.coop_id=c.id and p.is_enabled
      where m.status in ('정상','active')
        and (v_tok.match_status='partial_name_only' or m.auth_user_id=v_tok.target_user_id)
        and private.coopco_p3_name_key(m.name,p_pepper)=v_tok.source_name_key
        and private.coopco_p3_verified(m.auth_user_id,p_coop,null);
    if not coalesce(case v_tok.match_status
      when 'exact' then v_phones=array[v_tok.target_user_id] and v_tok.target_user_id=any(v_names)
      when 'partial_name_only' then v_phones is null and v_names=array[v_tok.target_user_id]
      when 'partial_phone_only' then v_phones=array[v_tok.target_user_id] and v_names is null
      else false end,false) then
      raise exception 'COOPCO_INVALID_TOKEN' using errcode='42501';
    end if;
    v_seen:=array_append(v_seen,v_tok.target_user_id);
    v_val:=private.coopco_p3_values(rec.j,v_mode,v_scope,v_day);
    v_ledgers:=v_ledgers+jsonb_array_length(v_val->'ledger_items');
    if v_ledgers>5000 then raise exception 'COOPCO_INVALID_LEDGER' using errcode='22023';end if;
    v_items:=v_items||jsonb_build_array(jsonb_build_object('uid',v_tok.target_user_id,'version',v_tok.identity_version,
      'status',v_tok.match_status,'row_index',v_tok.row_index,'value',v_val));
    update private.coopco_external_preview_tokens set consumed_at=t where token_hash=v_tok.token_hash;
  end loop;
  if v_mode='funding' and exists(select 1 from jsonb_array_elements(v_items) i
    cross join lateral jsonb_array_elements(i->'value'->'funding_items') f
    where f->>'external_contract_key' is not null group by f->>'external_contract_key' having count(*)>1) then
    raise exception 'COOPCO_DUPLICATE_FUNDING' using errcode='22023';end if;
  if v_base is not null then
    update public.coopco_external_upload_batches set status='superseded' where id=v_base and status='active';
    update public.coopco_external_member_confirmations set status='expired',responded_at=t where batch_id=v_base and status='pending';
  end if;
  insert into public.coopco_external_upload_batches(external_coop_id,upload_mode,ledger_scope,as_of_date,matched_count,
    partial_requested_count,unmatched_discarded_count,missing_existing_policy,status,previous_batch_id,uploaded_by,created_at)
  values(p_coop,v_mode,v_scope,v_day,jsonb_array_length(v_exact),jsonb_array_length(v_partial),v_count,v_policy,'active',v_base,p_user,t)
  returning id into v_batch;

  for rec in select value from jsonb_array_elements(v_items) loop
    v_target:=(rec.value->>'uid')::uuid;v_val:=rec.value->'value';
    if rec.value->>'status'='exact' then
      perform private.coopco_p3_store_snapshot(v_batch,p_coop,v_target,(rec.value->>'version')::uuid,v_day,'exact',v_val,false);
    else
      v_id:=gen_random_uuid();v_code:=encode(extensions.gen_random_bytes(12),'hex');
      insert into public.coopco_external_member_confirmations(id,batch_id,external_coop_id,user_id,identity_version,
        origin_row_index,match_reason,as_of_date,verify_code_hash,pending_capital_amount,pending_opening_capital_amount,
        pending_shares,pending_dividend_amount,pending_dividend_fiscal_year,pending_estimated_kwh,pending_generation_fiscal_year,
        pending_ledger_items,pending_funding_items,expires_at,created_at)
      values(v_id,v_batch,p_coop,v_target,(rec.value->>'version')::uuid,(rec.value->>'row_index')::int,
        rec.value->>'status',v_day,extensions.digest(v_id::text||':'||v_code,'sha256'),
        (v_val->>'capital_amount')::numeric,(v_val->>'opening_capital_amount')::numeric,(v_val->>'shares')::numeric,
        (v_val->>'latest_dividend_amount')::numeric,(v_val->>'dividend_fiscal_year')::int,(v_val->>'estimated_kwh')::numeric,
        (v_val->>'generation_fiscal_year')::int,v_val->'ledger_items',coalesce(v_val->'funding_items','[]'),t+interval '14 days',t);
      -- Only the submitting administrator receives the code, once. No destination
      -- contact or member identity is used or returned by this RPC.
      v_out:=v_out||jsonb_build_array(jsonb_build_object('row_index',(rec.value->>'row_index')::int,'code',v_code));
    end if;
  end loop;
  if v_policy='keep' and v_base is not null then
    for v_old in select * from public.coopco_external_member_snapshots s where s.batch_id=v_base
      and private.coopco_p3_verified(s.user_id,p_coop,s.identity_version)
      and not exists(select 1 from public.coopco_external_member_snapshots n where n.batch_id=v_batch and n.user_id=s.user_id)
    loop
      v_val:=to_jsonb(v_old)||jsonb_build_object('ledger_items',coalesce((select jsonb_agg(jsonb_build_object(
        'tx_date',l.tx_date,'category',l.category,'amount',l.amount,'shares',l.shares) order by l.tx_date,l.id)
        from public.coopco_external_ledger_items l where l.snapshot_id=v_old.id),'[]'::jsonb));
      if v_mode='funding' then v_val:=v_val||jsonb_build_object('funding_items',coalesce((select
        jsonb_agg(to_jsonb(f)-array['snapshot_id','batch_id'] order by f.row_no) from public.coopco_external_funding_items f where f.snapshot_id=v_old.id),'[]'));
      end if;
      perform private.coopco_p3_store_snapshot(v_batch,p_coop,v_old.user_id,v_old.identity_version,v_old.as_of_date,v_old.match_type,v_val,true);
    end loop;
  end if;
  return jsonb_build_object('ok',true,'batch_id',v_batch,'confirmation_codes',v_out);
end
$$;

create or replace function private.coopco_p3_rollback(p_coop uuid,p_batch uuid)
returns jsonb language plpgsql set search_path='' as $$
declare b public.coopco_external_upload_batches%rowtype;
begin
  select * into b from public.coopco_external_upload_batches where external_coop_id=p_coop and status='active' and id=p_batch for update;
  if not found or b.id is distinct from p_batch or b.rollback_used or not exists(
    select 1 from public.coopco_external_upload_batches p where p.id=b.previous_batch_id and p.external_coop_id=p_coop and p.status='superseded')
    then return '{"ok":false,"code":"COOPCO_ROLLBACK_NOT_AVAILABLE"}';end if;
  update public.coopco_external_upload_batches set status='rolled_back',rollback_used=true where id=b.id;
  update public.coopco_external_upload_batches set status='active',rollback_used=true where id=b.previous_batch_id;
  update public.coopco_external_member_confirmations set status='expired',responded_at=now()
    where batch_id=b.id and status='pending';
  return jsonb_build_object('ok',true,'batch_id',b.previous_batch_id);
end
$$;

create or replace function public.coopco_external_upload_internal(p_user uuid,p_session uuid,p_coop uuid,p_action text,p_data jsonb,p_pepper text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.coopco_p3_lock();
  perform private.coopco_p3_assert_session(p_user,p_session);
  perform pg_advisory_xact_lock(hashtextextended('coopco-ext-commit:'||p_coop::text,0));
  if not private.coopco_p3_admin(p_user,p_coop) then raise exception 'COOPCO_EXTERNAL_ADMIN_REQUIRED' using errcode='42501';end if;
  if p_action='preview' then
    if coalesce(p_pepper,'')!~'^[0-9a-f]{64}$' then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
    if p_data->>'upload_mode'='funding' and not exists(select 1 from public.coopco_external_coops
       where id=p_coop and coop_legal_type='social') then raise insufficient_privilege;end if;
    return private.coopco_p3_preview_by_kind(p_user,p_coop,p_data->'rows',decode(p_pepper,'hex'),coalesce(p_data->>'upload_mode'='funding',false));
  elsif p_action='commit' then
    if coalesce(p_pepper,'')!~'^[0-9a-f]{64}$' then raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';end if;
    return private.coopco_p3_commit(p_user,p_coop,p_data,decode(p_pepper,'hex'));
  elsif p_action='rollback' then
    return private.coopco_p3_rollback(p_coop,(p_data->>'batch_id')::uuid);
  elsif p_action='history' then
    return (select jsonb_build_object('ok',true,'batches',coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb))
      from (select b.id,b.as_of_date,b.upload_mode,b.matched_count,b.partial_requested_count,b.unmatched_discarded_count,
        b.status,b.uploaded_by,b.created_at,b.status='active' and b.previous_batch_id is not null and not b.rollback_used as can_rollback
        from public.coopco_external_upload_batches b where b.external_coop_id=p_coop order by b.created_at desc,b.id limit 20) x);
  end if;
  raise exception 'COOPCO_INVALID_REQUEST' using errcode='22023';
end
$$;

create or replace function private.coopco_p3_confirmation_amounts(c public.coopco_external_member_confirmations)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('capital_amount',c.pending_capital_amount,'opening_capital_amount',c.pending_opening_capital_amount,
    'shares',c.pending_shares,'latest_dividend_amount',c.pending_dividend_amount,'dividend_fiscal_year',c.pending_dividend_fiscal_year,
    'estimated_kwh',c.pending_estimated_kwh,'generation_fiscal_year',c.pending_generation_fiscal_year,
    'ledger_items',c.pending_ledger_items)||case when jsonb_array_length(c.pending_funding_items)>0
    then jsonb_build_object('funding_items',c.pending_funding_items) else '{}'::jsonb end
$$;

create or replace function private.coopco_get_my_external_capital_snapshots(p_fiscal_year integer default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=private.coopco_p3_actor(); cutoff date; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if p_fiscal_year is not null and p_fiscal_year not between 1900 and extract(year from today) then
    raise exception 'COOPCO_INVALID_YEAR' using errcode='22023';end if;
  cutoff:=case when p_fiscal_year is null then today else least(today,make_date(p_fiscal_year,12,31)) end;
  return (
    with recursive scope as materialized (
      select b.id,b.external_coop_id,b.previous_batch_id,s.identity_version,b.created_at
      from public.coopco_external_upload_batches b join public.coopco_external_member_snapshots s on s.batch_id=b.id and s.user_id=u
      where b.status='active' and b.upload_mode<>'funding' and private.coopco_p3_verified(u,b.external_coop_id,s.identity_version)
    ), chain as (
      select * from scope
      union all
      select b.id,b.external_coop_id,b.previous_batch_id,c.identity_version,b.created_at from chain c
      join public.coopco_external_upload_batches b on b.id=c.previous_batch_id and b.external_coop_id=c.external_coop_id
      where b.status='superseded' and p_fiscal_year is not null
    ), available as materialized (
      select s.*,b.created_at as batch_time from chain b
      join public.coopco_external_member_snapshots s on s.batch_id=b.id and s.user_id=u and s.identity_version=b.identity_version
      where s.as_of_date<=today
    ), projected as (
      select e.id as coop_id,e.id as external_coop_id,e.coop_name as display_name,e.homepage_url,e.accent_color,
        'external_excel'::text as source_type,c.as_of_date,c.capital_amount,c.shares,coalesce(c.match_type,d.match_type,k.match_type) as match_type,
        d.latest_dividend_amount as dividend_amount,d.dividend_fiscal_year as dividend_year,
        k.estimated_kwh, round(k.estimated_kwh*0.459,2) as estimated_co2_kg,
        round(round(k.estimated_kwh*0.459,2)/6.6,1) as estimated_trees,
        case when p_fiscal_year is null then (
          select coalesce(jsonb_agg(jsonb_build_object('tx_date',l.tx_date,'category',l.category,'amount',l.amount,'shares',l.shares)
            order by l.tx_date desc,l.id),'[]'::jsonb)
          from public.coopco_external_ledger_items l where l.snapshot_id=c.id
        ) else '[]'::jsonb end as ledger_items
      from scope current_branch join public.coopco_external_coops e on e.id=current_branch.external_coop_id
      left join lateral (
        select s.* from available s where s.external_coop_id=e.id and s.as_of_date<=cutoff
        order by s.as_of_date desc,s.batch_time desc,s.id limit 1
      ) c on true
      left join lateral (
        select s.* from available s where s.external_coop_id=e.id
          and (p_fiscal_year is null or s.dividend_fiscal_year=p_fiscal_year)
        order by s.as_of_date desc,s.batch_time desc,s.id limit 1
      ) d on true
      left join lateral (
        select s.* from available s where s.external_coop_id=e.id
          and (p_fiscal_year is null or s.generation_fiscal_year=p_fiscal_year)
        order by s.as_of_date desc,s.batch_time desc,s.id limit 1
      ) k on true
      where c.id is not null or d.latest_dividend_amount is not null or k.estimated_kwh is not null
    )
    select coalesce(jsonb_agg(to_jsonb(a) order by a.display_name,a.coop_id),'[]'::jsonb) from projected a
  );
end
$$;

revoke all on function private.coopco_get_my_external_capital_snapshots(integer) from public,anon,authenticated,service_role;

create or replace function public.coopco_get_my_external_snapshots(p_fiscal_year integer default null)
returns jsonb language sql stable security definer set search_path='' as $$
  with recursive actor as materialized (select private.coopco_p3_actor() uid,private.coop_funding_kst_date() today),
    capital as materialized (select x from jsonb_array_elements(private.coopco_get_my_external_capital_snapshots(p_fiscal_year)) x),
    chain as (
      select b.id,b.external_coop_id,b.previous_batch_id,s.identity_version
      from actor a
      join public.coopco_external_upload_batches b on b.status='active' and b.upload_mode='funding'
      join public.coopco_external_member_snapshots s on s.batch_id=b.id and s.user_id=a.uid
      where private.coopco_p3_verified(a.uid,b.external_coop_id,s.identity_version)
      union all
      select b.id,b.external_coop_id,b.previous_batch_id,c.identity_version from chain c
      join public.coopco_external_upload_batches b on b.id=c.previous_batch_id and b.external_coop_id=c.external_coop_id
      where b.status='superseded' and b.upload_mode='funding' and p_fiscal_year is not null
    ), snapshots as materialized (
      select s.id,s.as_of_date,s.external_coop_id,b.created_at from chain c cross join actor a
      join public.coopco_external_member_snapshots s on s.user_id=a.uid
      join public.coopco_external_upload_batches b on b.id=s.batch_id
      where s.batch_id=c.id and s.identity_version=c.identity_version and s.as_of_date<=a.today
    ), ids as (
      select (x->>'coop_id')::uuid id from capital
      union select external_coop_id from snapshots
    ), rows as (
      select e.coop_name,
        coalesce(c.x,jsonb_build_object('coop_id',e.id,'external_coop_id',e.id,'display_name',e.coop_name,
          'source_type','external_excel','as_of_date',s.as_of_date))
        || jsonb_build_object('coop_legal_type',e.coop_legal_type)
        || case when e.coop_legal_type='social' then jsonb_build_object(
          'funding_as_of_date',s.as_of_date,
          'funding_balance',b.balance,'active_funding_count',b.active_count,
          'funding_interest_net',i.interest_net,
          'funding_contracts',b.items,'funding_payments','[]'::jsonb,
          'dividend_amount',null,'latest_dividend_amount',null)
        else '{}'::jsonb end x
      from ids join public.coopco_external_coops e on e.id=ids.id
      left join capital c on c.x->>'coop_id'=e.id::text
      cross join actor a
      left join lateral (select x.* from snapshots x where x.external_coop_id=e.id
        and (p_fiscal_year is null or x.as_of_date=least(a.today,make_date(p_fiscal_year,12,31)))
        order by x.created_at desc,x.id limit 1) s on true
      left join lateral (select x.id from snapshots x where x.external_coop_id=e.id and
        (case when p_fiscal_year is null then x.id=s.id else exists(select 1 from public.coopco_external_funding_items f
          where f.snapshot_id=x.id and f.interest_fiscal_year=p_fiscal_year) end)
        order by x.as_of_date desc,x.created_at desc,x.id limit 1) si on true
      cross join lateral (select case when s.id is not null then coalesce(sum(remaining_principal) filter(where status in ('active','extended')),0) end balance,
        count(*) filter(where status in ('active','extended')) active_count,
        coalesce(jsonb_agg(to_jsonb(f)-array['snapshot_id','batch_id'] order by f.row_no),'[]') items
        from public.coopco_external_funding_items f where f.snapshot_id=s.id) b
      cross join lateral (select sum(case when p_fiscal_year is null then cumulative_interest_net
          when interest_fiscal_year=p_fiscal_year then fiscal_year_interest_net end) interest_net
        from public.coopco_external_funding_items f where f.snapshot_id=si.id) i
      where c.x is not null or (e.coop_legal_type='social' and (s.id is not null or si.id is not null))
    )
    select coalesce(jsonb_agg(x order by coop_name),'[]') from rows
$$;

create function private.coopco_funding_member_projection(p_coop uuid,p_family boolean,p_org boolean,p_year integer) returns jsonb
language sql stable set search_path='' as $$
 with span as (
  select private.coop_funding_kst_date() today,
    case when p_year is null then private.coop_funding_kst_date() else least(make_date(p_year,12,31),private.coop_funding_kst_date()) end cutoff
 ), contracts as materialized (
   select f.*,p.product_name from public.coop_funding_contracts f
   join public.coop_funding_products p on p.id=f.product_id and p.coop_id=f.coop_id
   join (select distinct s.id from private.coopco_subjects(p_family,p_org) s where s.coop_id=p_coop) s on s.id=f.member_id
   cross join span where f.coop_id=p_coop and f.start_date<=span.cutoff
 ), all_payments as materialized (
   select q.*,f.product_name from public.coop_funding_payments q join contracts f on f.id=q.contract_id and f.coop_id=q.coop_id
   cross join span where q.payment_date<=span.cutoff
 ), period_payments as materialized (
   select * from all_payments q where p_year is null or q.payment_date>=make_date(p_year,1,1)
 ), balances as (
   select c.id,c.status,case
     when p_year is null then case when c.status in ('active','extended') then c.remaining_principal else 0 end
     when c.opening_last_payment_date is not null and c.opening_principal_paid>0 and span.cutoff<c.opening_last_payment_date then null
     else c.principal_amount-case when c.opening_last_payment_date<=span.cutoff then c.opening_principal_paid else 0 end
        -coalesce((select sum(p.principal_paid) from all_payments p where p.contract_id=c.id),0)
   end amount from contracts c cross join span
 ), tax as (
   select coalesce(sum(gross_interest),0) gross,coalesce(sum(national_income_tax),0) nat,coalesce(sum(local_income_tax),0) loc
   from period_payments
 ), opening as (
   select coalesce(sum(opening_paid_interest_net),0) net
   from contracts where p_year is null
 )
 select jsonb_build_object('funding_balance',(select case when count(*) filter(where amount is null)=0 then coalesce(sum(amount),0) end from balances),
  'active_funding_count',(select count(*) from balances where status in ('active','extended')),
  'funding_interest_net',tax.gross-tax.nat-tax.loc+opening.net,
  'funding_interest_gross',tax.gross,'funding_national_tax',tax.nat,'funding_local_tax',tax.loc,
  'funding_interest_year_incomplete',p_year is not null and exists(select 1 from contracts where opening_paid_interest_net>0
    and opening_last_payment_date>=make_date(p_year,1,1)),
  'funding_contracts',case when p_year is null then coalesce((select jsonb_agg(to_jsonb(c)-
     array['coop_id','member_id','created_by','updated_by','early_cancel_policy_note','opening_verified_note',
       'opening_paid_installments','opening_last_payment_date','opening_principal_paid','opening_paid_interest_net'])
     from (select * from contracts order by start_date desc,id limit 100) c),'[]') else '[]'::jsonb end,
  'funding_payments',case when p_year is null then coalesce((select jsonb_agg(to_jsonb(q)-
     array['coop_id','idempotency_key','created_by','basis_note','tax_confirmed_note','settlement_note','agreement_confirmed'])
     from (select * from period_payments order by payment_date desc,id limit 100) q),'[]') else '[]'::jsonb end)
 from tax cross join opening
$$;
revoke all on function private.coopco_funding_member_projection(uuid,boolean,boolean,integer) from public,anon,authenticated,service_role;

alter function public.coopco_get_my_dashboard(boolean,boolean) rename to coopco_funding_dashboard_base;
alter function public.coopco_funding_dashboard_base(boolean,boolean) set schema private;
alter function public.coopco_get_annual_report(integer,boolean,boolean) rename to coopco_funding_report_base;
alter function public.coopco_funding_report_base(integer,boolean,boolean) set schema private;
revoke all on function private.coopco_funding_dashboard_base(boolean,boolean),private.coopco_funding_report_base(integer,boolean,boolean)
 from public,anon,authenticated,service_role;

create function public.coopco_get_my_dashboard(p_include_family boolean,p_include_organization boolean)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(x||jsonb_build_object('coop_legal_type',c.coop_legal_type)||
   case when c.coop_legal_type='social' then
    private.coopco_funding_member_projection(c.id,p_include_family,p_include_organization,null)||
    '{"dividend_amount":null,"cumulative_dividend_amount":"0","dividend_history":[]}'::jsonb
   else '{}'::jsonb end order by o),'[]')
 from jsonb_array_elements(private.coopco_funding_dashboard_base(p_include_family,p_include_organization)) with ordinality r(x,o)
 join public.coops c on c.id=(x->>'coop_id')::uuid
$$;
create function public.coopco_get_annual_report(p_fiscal_year integer,p_include_family boolean,p_include_organization boolean)
returns jsonb language sql stable security definer set search_path='' as $$
 with paid as materialized (
   select d.coop_id,sum(d.gross_amount) gross,sum(d.net_amount) net
   from private.coopco_dividends_with_breakdown(p_include_family,p_include_organization) d
   where d.paid_at<=statement_timestamp() and extract(year from d.paid_at at time zone 'Asia/Seoul')=p_fiscal_year
   group by d.coop_id
 )
 select coalesce(jsonb_agg(x||jsonb_build_object('coop_legal_type',c.coop_legal_type,
    'dividend_amount',case when c.coop_legal_type='general' then d.net end,
    'dividend_paid_gross',case when c.coop_legal_type='general' then d.gross end)||
   case when c.coop_legal_type='social' then
    private.coopco_funding_member_projection(c.id,p_include_family,p_include_organization,p_fiscal_year)
   else '{}'::jsonb end order by o),'[]')
 from jsonb_array_elements(private.coopco_funding_report_base(p_fiscal_year,p_include_family,p_include_organization)) with ordinality r(x,o)
 join public.coops c on c.id=(x->>'coop_id')::uuid left join paid d on d.coop_id=c.id
$$;
revoke all on function public.coopco_get_my_dashboard(boolean,boolean),public.coopco_get_annual_report(integer,boolean,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.coopco_get_my_dashboard(boolean,boolean),public.coopco_get_annual_report(integer,boolean,boolean)
  to authenticated;
notify pgrst,'reload schema';
