-- Personal notes stay separate from verified dividends and reports.
alter table private.coopco_personal_coop_records
  add column dividends jsonb not null default '[]'::jsonb
  check (jsonb_typeof(dividends)='array');

create function private.coopco_save_personal_record(p_expected_user_id uuid,p_id uuid,p_updated_at timestamptz,
  p_coop_name text,p_capital_amount bigint,p_joined_on date,p_dividends jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  u uuid:=private.coopco_p3_actor();
  r private.coopco_personal_coop_records%rowtype;
  v_name text:=btrim(regexp_replace(p_coop_name,'[[:space:]]+',' ','g'));
  saved_at timestamptz:=clock_timestamp();
  today date:=(saved_at at time zone 'Asia/Seoul')::date;
  entry jsonb; fiscal int; years int[]:='{}'; sorted_dividends jsonb;
begin
  if u is distinct from p_expected_user_id then raise exception 'COOPCO_SESSION_CHANGED' using errcode='42501';end if;
  if p_id is null or v_name is null or char_length(v_name) not between 1 and 120 or v_name ~ '[[:cntrl:]]'
    or p_capital_amount is null or p_capital_amount not between 0 and 999999999999
    or (p_joined_on is not null and (not isfinite(p_joined_on) or p_joined_on<date '1900-01-01' or p_joined_on>today))
  then raise exception 'COOPCO_INVALID_PERSONAL_RECORD' using errcode='22023';end if;
  -- NULL is reserved for older deployed clients: update the record without clearing its dividends.
  if p_dividends is not null then
    if jsonb_typeof(p_dividends) is distinct from 'array' then
      raise exception 'COOPCO_INVALID_PERSONAL_DIVIDENDS' using errcode='22023';
    end if;
    if jsonb_array_length(p_dividends)>extract(year from today)-1899 then
      raise exception 'COOPCO_INVALID_PERSONAL_DIVIDENDS' using errcode='22023';
    end if;
    for entry in select value from jsonb_array_elements(p_dividends) loop
      if jsonb_typeof(entry) is distinct from 'object' then
        raise exception 'COOPCO_INVALID_PERSONAL_DIVIDENDS' using errcode='22023';
      end if;
      if entry - array['fiscal_year','amount'] <> '{}'::jsonb
        or jsonb_typeof(entry->'fiscal_year') is distinct from 'number'
        or (entry->>'fiscal_year') !~ '^[0-9]{4}$'
        or jsonb_typeof(entry->'amount') is distinct from 'number'
        or (entry->>'amount') !~ '^[0-9]{1,12}$'
      then raise exception 'COOPCO_INVALID_PERSONAL_DIVIDENDS' using errcode='22023';end if;
      fiscal:=(entry->>'fiscal_year')::int;
      if fiscal<1900 or fiscal>extract(year from today) or fiscal=any(years) then
        raise exception 'COOPCO_INVALID_PERSONAL_DIVIDENDS' using errcode='22023';
      end if;
      years:=array_append(years,fiscal);
    end loop;
    select coalesce(jsonb_agg(x order by (x->>'fiscal_year')::int desc),'[]'::jsonb) into sorted_dividends
      from jsonb_array_elements(p_dividends) x;
  end if;

  if p_updated_at is null then
    insert into private.coopco_personal_coop_records(id,user_id,coop_name,capital_amount,joined_on,as_of_date,dividends)
    values(p_id,u,v_name,p_capital_amount,p_joined_on,today,coalesce(sorted_dividends,'[]'::jsonb))
    on conflict(id) do nothing returning * into r;
    -- Retry the same successful creation without changing even yesterday's input date.
    if not found then select * into r from private.coopco_personal_coop_records
      where id=p_id and user_id=u and coop_name=v_name and capital_amount=p_capital_amount
      and joined_on is not distinct from p_joined_on
      and (sorted_dividends is null or dividends=sorted_dividends);
    end if;
  else
    update private.coopco_personal_coop_records
    set coop_name=v_name,capital_amount=p_capital_amount,joined_on=p_joined_on,
      as_of_date=case when capital_amount is distinct from p_capital_amount then today else as_of_date end,
      dividends=coalesce(sorted_dividends,dividends),
      updated_at=greatest(saved_at,updated_at+interval '1 microsecond')
    where id=p_id and user_id=u and updated_at=p_updated_at returning * into r;
  end if;
  if r.id is null then raise exception 'COOPCO_PERSONAL_RECORD_CHANGED' using errcode='P0001';end if;
  return to_jsonb(r)-'user_id';
end
$$;
revoke execute on function private.coopco_save_personal_record(uuid,uuid,timestamptz,text,bigint,date,jsonb)
  from public,anon,authenticated,service_role;

create or replace function public.coopco_list_my_personal_records(p_expected_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=private.coopco_p3_actor();
begin
  if u is distinct from p_expected_user_id then raise exception 'COOPCO_SESSION_CHANGED' using errcode='42501';end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb)
    from (select id,coop_name,capital_amount,joined_on,as_of_date,dividends,created_at,updated_at
      from private.coopco_personal_coop_records where user_id=u) x);
end
$$;

-- Old clients can still save during rollout. Their date is ignored and their saved
-- dividends are preserved; the new editor neither sends nor accepts a capital date.
create or replace function public.coopco_save_my_personal_record(p_expected_user_id uuid,p_id uuid,p_updated_at timestamptz,
  p_coop_name text,p_capital_amount bigint,p_joined_on date,p_as_of_date date)
returns jsonb language sql security definer set search_path='' as $$
  select private.coopco_save_personal_record(p_expected_user_id,p_id,p_updated_at,p_coop_name,p_capital_amount,p_joined_on,null)
$$;

create function public.coopco_save_my_personal_record_v2(p_expected_user_id uuid,p_id uuid,p_updated_at timestamptz,
  p_coop_name text,p_capital_amount bigint,p_joined_on date,p_dividends jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select private.coopco_save_personal_record(p_expected_user_id,p_id,p_updated_at,p_coop_name,p_capital_amount,p_joined_on,
    coalesce(p_dividends,'null'::jsonb))
$$;
revoke execute on function public.coopco_save_my_personal_record_v2(uuid,uuid,timestamptz,text,bigint,date,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.coopco_save_my_personal_record_v2(uuid,uuid,timestamptz,text,bigint,date,jsonb) to authenticated;
notify pgrst,'reload schema';
