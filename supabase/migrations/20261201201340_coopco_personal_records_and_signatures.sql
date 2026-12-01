-- Personal notes are never a source for capital, dividend, generation or annual-report aggregates.
create table private.coopco_personal_coop_records (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  coop_name text not null check (char_length(coop_name) between 1 and 120 AND coop_name !~ '^[[:space:]]*$|[[:cntrl:]]'),
  capital_amount bigint not null check (capital_amount between 0 and 999999999999),
  joined_on date,
  as_of_date date,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index coopco_personal_records_by_owner on private.coopco_personal_coop_records (user_id,created_at desc,id);
alter table private.coopco_personal_coop_records enable row level security;
revoke all on private.coopco_personal_coop_records from public,anon,authenticated,service_role;

create function public.coopco_list_my_personal_records(p_expected_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=private.coopco_p3_actor();
begin
  if u is distinct from p_expected_user_id then raise exception 'COOPCO_SESSION_CHANGED' using errcode='42501';end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb)
    from (select id,coop_name,capital_amount,joined_on,as_of_date,created_at,updated_at
      from private.coopco_personal_coop_records where user_id=u) x);
end
$$;

create function public.coopco_save_my_personal_record(p_expected_user_id uuid,p_id uuid,p_updated_at timestamptz,
  p_coop_name text,p_capital_amount bigint,p_joined_on date,p_as_of_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=private.coopco_p3_actor();
  r private.coopco_personal_coop_records%rowtype;
  v_name text:=btrim(regexp_replace(p_coop_name,'[[:space:]]+',' ','g'));
  today date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if u is distinct from p_expected_user_id then raise exception 'COOPCO_SESSION_CHANGED' using errcode='42501';end if;
  if p_id is null or v_name is null or char_length(v_name) not between 1 and 120 or v_name ~ '[[:cntrl:]]'
    or p_capital_amount is null or p_capital_amount not between 0 and 999999999999
    or (p_joined_on is not null and (not isfinite(p_joined_on) or p_joined_on<date '1900-01-01' or p_joined_on>today))
    or (p_as_of_date is not null and (not isfinite(p_as_of_date) or p_as_of_date<date '1900-01-01' or p_as_of_date>today))
    or p_joined_on>p_as_of_date
  then raise exception 'COOPCO_INVALID_PERSONAL_RECORD' using errcode='22023';end if;

  if p_updated_at is null then
    insert into private.coopco_personal_coop_records(id,user_id,coop_name,capital_amount,joined_on,as_of_date)
    values(p_id,u,v_name,p_capital_amount,p_joined_on,p_as_of_date)
    on conflict(id) do nothing returning * into r;
    -- A retry of the identical creation after an interrupted response must not make a second row.
    if not found then select * into r from private.coopco_personal_coop_records
      where id=p_id and user_id=u and coop_name=v_name and capital_amount=p_capital_amount
      and joined_on is not distinct from p_joined_on and as_of_date is not distinct from p_as_of_date;
    end if;
  else
    update private.coopco_personal_coop_records
    set coop_name=v_name,capital_amount=p_capital_amount,joined_on=p_joined_on,as_of_date=p_as_of_date,
      updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond')
    where id=p_id and user_id=u and updated_at=p_updated_at returning * into r;
  end if;
  if r.id is null then raise exception 'COOPCO_PERSONAL_RECORD_CHANGED' using errcode='P0001';end if;
  return to_jsonb(r)-'user_id';
end
$$;

create function public.coopco_delete_my_personal_record(p_expected_user_id uuid,p_id uuid,p_updated_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=private.coopco_p3_actor();
begin
  if u is distinct from p_expected_user_id then raise exception 'COOPCO_SESSION_CHANGED' using errcode='42501';end if;
  delete from private.coopco_personal_coop_records where id=p_id and user_id=u and updated_at=p_updated_at;
  if not found then raise exception 'COOPCO_PERSONAL_RECORD_CHANGED' using errcode='P0001';end if;
  return true;
end
$$;

-- Independent of the household switches and the dashboard's published/closed notice list.
-- Uses the same open-doc, assigned signer, matching revision, and proxy checks as the signature screen.
create function public.coopco_list_my_pending_signatures()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=private.coopco_p3_actor();
begin
  if private.erp_demo_is_actor() then return '[]'::jsonb;end if;
  return (
    with mine as materialized (
      select s.coop_id,s.id,s.member_id,p.display_name,p.portal_origin
      from private.coopco_subjects(false,false) s
      join public.coopco_partner_coops p on p.coop_id=s.coop_id and p.is_enabled
      where not private.service_contract_closed(s.coop_id)
    ), assigned_members as materialized (
      select s.coop_id,s.id as person,a.meeting,m.id,m.title,m.created_at,s.display_name,s.portal_origin
      from mine s
      join meeting_participation_v1.member_signature_assignment a on a.coop=s.coop_id and a.person=s.id
      join public.minutes m on m.coop_id=s.coop_id and m.id=a.minute and m.status='OPEN' and m.requires_sign and m.doc_type='GENERAL_ASSEMBLY'
      join public.meeting_packages p on p.coop_id=a.coop and p.id=a.meeting and p.published_minute_id=m.id
      where p.status is distinct from 'CANCELLED' and a.doc_revision=meeting_participation_v1.member_minute_revision(m)
        and not exists (select 1 from public.coop_modules cm where cm.coop_id=s.coop_id and cm.module_key='signature' and not cm.is_enabled)
    ), eligible as (
      select s.coop_id,m.id,m.title,m.created_at,s.display_name,s.portal_origin
      from mine s
      join public.coop_officials o on o.coop_id=s.coop_id and o.member_id=s.member_id and o.status='active'
      join public.minutes m on m.coop_id=s.coop_id and m.status='OPEN' and m.requires_sign and o.id=any(m.signer_ids)
      where not exists (select 1 from public.doc_signatures f where f.coop_id=s.coop_id and f.minute_id=m.id
        and (f.official_id=o.id or f.member_uuid in (u,s.id)))
        and not exists (select 1 from assigned_members a where a.coop_id=s.coop_id and a.id=m.id)
      union
      select a.coop_id,a.id,a.title,a.created_at,a.display_name,a.portal_origin
      from assigned_members a
      where not exists (select 1 from meeting_participation_v1.proxy x where x.coop=a.coop_id and x.meeting=a.meeting
          and x.principal=a.person and x.withdrawn_at is null)
        and not exists (select 1 from public.doc_signatures f where f.coop_id=a.coop_id and f.minute_id=a.id
          and f.member_uuid=u and f.official_id is null and f.signed_at is not null)
    ), top_items as (
      select coop_id,id,title,display_name,portal_origin,created_at from eligible order by created_at desc nulls last,id limit 50
    )
    select coalesce(jsonb_agg(to_jsonb(x)-'created_at' order by x.created_at desc nulls last,x.id),'[]'::jsonb) from top_items x
  );
end
$$;

revoke execute on function public.coopco_list_my_personal_records(uuid),
  public.coopco_save_my_personal_record(uuid,uuid,timestamptz,text,bigint,date,date),
  public.coopco_delete_my_personal_record(uuid,uuid,timestamptz),
  public.coopco_list_my_pending_signatures() from public,anon,authenticated,service_role;
grant execute on function public.coopco_list_my_personal_records(uuid),
  public.coopco_save_my_personal_record(uuid,uuid,timestamptz,text,bigint,date,date),
  public.coopco_delete_my_personal_record(uuid,uuid,timestamptz),
  public.coopco_list_my_pending_signatures() to authenticated;
notify pgrst,'reload schema';
