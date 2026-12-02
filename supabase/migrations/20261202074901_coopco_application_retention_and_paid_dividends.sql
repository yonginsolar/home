set local lock_timeout='5s';

-- An application can end without changing a confirmed payment.
alter table public.coopco_promo_applications
  add column application_post_title text check(length(application_post_title)<=200),
  drop constraint coopco_promo_applications_post_id_fkey,
  add constraint coopco_promo_applications_post_id_fkey
    foreign key (post_id) references public.coopco_promo_posts(id) on delete restrict;

create table private.coopco_promo_fee_events(
  id bigint generated always as identity primary key,
  post_id uuid not null references public.coopco_promo_posts(id) on delete restrict,
  application_id uuid not null,
  paid boolean not null,
  fee_amount integer check(fee_amount>=0),
  changed_by uuid,
  changed_at timestamptz not null default clock_timestamp()
);
alter table private.coopco_promo_fee_events enable row level security;
revoke all on private.coopco_promo_fee_events from public,anon,authenticated,service_role;
create index coopco_promo_fee_post_app_idx on private.coopco_promo_fee_events(post_id,application_id,id);
insert into private.coopco_promo_fee_events(post_id,application_id,paid,changed_by,changed_at)
  select post_id,id,true,fee_paid_by,coalesce(fee_paid_at,updated_at)
  from public.coopco_promo_applications where fee_paid is true;

create function private.coopco_promo_protect_application_history() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    if exists(select 1 from public.coopco_promo_applications x where x.post_id=old.id)
       or exists(select 1 from private.coopco_promo_fee_events x where x.post_id=old.id) then
      raise exception 'COOPCO_APPLICATION_HISTORY_EXISTS' using errcode='22023';
    end if;
    return old;
  end if;
  if (new.apply_fee_amount is distinct from old.apply_fee_amount or new.apply_has_fee is distinct from old.apply_has_fee)
    and exists(select 1 from public.coopco_promo_applications a where a.post_id=old.id and a.fee_paid is true) then
    raise exception 'COOPCO_APPLICATIONS_EXIST' using errcode='22023';
  end if;
  return new;
end
$$;
revoke all on function private.coopco_promo_protect_application_history() from public,anon,authenticated,service_role;
create trigger coopco_promo_keep_application_history before delete or update of apply_fee_amount,apply_has_fee
  on public.coopco_promo_posts for each row execute function private.coopco_promo_protect_application_history();

create function public.coopco_list_my_promo_applications() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]') from (
    select a.id,coalesce(a.application_post_title,'신청한 게시글') as title,a.created_at,a.fee_paid
    from public.coopco_promo_applications a
    where private.coopco_promo_has_actor() and a.user_id=auth.uid() and a.status='applied'
  ) x;
$$;
create function public.coopco_cancel_my_promo_application(p_application_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_post uuid;
begin
  if not private.coopco_promo_has_actor() then raise insufficient_privilege; end if;
  select post_id into v_post from public.coopco_promo_applications where id=p_application_id and user_id=auth.uid();
  if not found then raise insufficient_privilege; end if;
  perform private.coopco_promo_lock(v_post);
  update public.coopco_promo_applications set status='cancelled',applicant_phone=null,updated_at=clock_timestamp()
    where id=p_application_id and user_id=auth.uid() and status='applied';
  return true;
end
$$;
revoke all on function public.coopco_list_my_promo_applications(),public.coopco_cancel_my_promo_application(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.coopco_list_my_promo_applications(),public.coopco_cancel_my_promo_application(uuid) to authenticated;

create or replace function public.coopco_promo_admin_set_fee_paid(p_application_id uuid,p_paid boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_post uuid; a public.coopco_promo_applications; p public.coopco_promo_posts; t timestamptz;
begin
  if p_paid is null then raise exception 'COOPCO_INVALID_FEE' using errcode='22023'; end if;
  select post_id into v_post from public.coopco_promo_applications where id=p_application_id;
  perform private.coopco_promo_lock(v_post);
  select * into p from public.coopco_promo_posts where id=v_post and private.coopco_promo_can_manage(coop_id);
  if not found or not p.apply_has_fee then raise insufficient_privilege; end if;
  select * into a from public.coopco_promo_applications where id=p_application_id and post_id=v_post for update;
  if not found or (a.status<>'applied' and p_paid) then raise insufficient_privilege; end if;
  if a.fee_paid is not distinct from p_paid then return true; end if;
  t:=clock_timestamp();
  update public.coopco_promo_applications set fee_paid=p_paid,fee_paid_at=case when p_paid then t end,
    fee_paid_by=case when p_paid then auth.uid() end,updated_at=t where id=a.id;
  insert into private.coopco_promo_fee_events(post_id,application_id,paid,fee_amount,changed_by,changed_at)
    values(v_post,a.id,p_paid,p.apply_fee_amount,auth.uid(),t);
  return true;
end
$$;

create or replace function public.coopco_promo_admin_list_applications(p_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.coopco_promo_posts where id=p_post_id and private.coopco_promo_can_manage(coop_id))
    then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg((to_jsonb(a)-array['user_id','fee_paid_by','application_post_title'])||
    jsonb_build_object('fee_history',coalesce((
      select jsonb_agg(jsonb_build_object('paid',e.paid,'fee_amount',e.fee_amount,'changed_at',e.changed_at) order by e.id desc)
      from private.coopco_promo_fee_events e where e.post_id=a.post_id and e.application_id=a.id
    ),'[]'::jsonb)) order by a.status,a.created_at,a.id),'[]')
    into result from public.coopco_promo_applications a where a.post_id=p_post_id;
  return result;
end
$$;

create or replace function public.coopco_submit_promo_application(p_post_id uuid,p_info_consent boolean,p_extra_answer text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.coopco_promo_posts; m record; a public.coopco_promo_applications;
begin
  if not private.coopco_promo_opted_in() or p_info_consent is distinct from true then raise insufficient_privilege; end if;
  perform private.coopco_promo_lock(p_post_id);
  select * into p from public.coopco_promo_posts where id=p_post_id for update;
  if not found or not private.coopco_promo_is_live(p) or not p.apply_enabled
    or (p.apply_deadline is not null and p.apply_deadline<(clock_timestamp() at time zone 'Asia/Seoul')::date)
    or (p.ends_at is not null and p.ends_at<(clock_timestamp() at time zone 'Asia/Seoul')::date)
    or not private.coopco_promo_opted_in() then raise insufficient_privilege; end if;
  select * into m from private.coopco_promo_member(p.coop_id);
  if not found then raise insufficient_privilege; end if;
  select * into a from public.coopco_promo_applications where post_id=p_post_id and user_id=auth.uid();
  if a.status='applied' then
    return jsonb_build_object('applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at);
  end if;
  if coalesce(p.apply_capacity,0)>0 and p.apply_capacity <= (select count(*) from public.coopco_promo_applications
       where post_id=p_post_id and status='applied') then raise exception 'COOPCO_PROMO_FULL' using errcode='22023'; end if;
  insert into public.coopco_promo_applications(post_id,user_id,applicant_name,applicant_coop_name,applicant_phone,
    extra_answer,info_consent_at,fee_paid,application_post_title)
  values(p_post_id,auth.uid(),m.name,m.coop_name,m.phone,
    case when p.apply_extra_question is not null then nullif(btrim(p_extra_answer),'') end,
    clock_timestamp(),case when p.apply_has_fee then false end,p.title)
  on conflict (post_id,user_id) do update set applicant_name=excluded.applicant_name,
    applicant_coop_name=excluded.applicant_coop_name,applicant_phone=excluded.applicant_phone,
    extra_answer=excluded.extra_answer,info_consent_at=excluded.info_consent_at,status='applied',
    fee_paid=case when coopco_promo_applications.fee_paid is true then true else excluded.fee_paid end,
    application_post_title=excluded.application_post_title,created_at=clock_timestamp(),updated_at=clock_timestamp()
  returning * into a;
  return jsonb_build_object('applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at);
end;
$$;

create or replace function public.coopco_list_promo_posts()
returns jsonb language sql stable security definer set search_path='' as $$
  with pref as materialized (
    select private.coopco_promo_opted_in() enabled,public.coopco_get_promo_preference()->'consented_at' consented_at
  )
  select jsonb_build_object('opt_in',f.enabled,'consented_at',case when f.enabled then f.consented_at end,
    'items',coalesce((
      select jsonb_agg(to_jsonb(x) order by x.is_pinned desc,x.starts_at desc nulls last,x.created_at desc,x.id) from (
        select n.id,n.coop_id,n.category,n.title,n.summary,n.starts_at,n.ends_at,n.created_at,p.display_name,
          n.sub_tag,n.member_intro_label,n.member_contact_note,n.is_pinned,n.cover_image_path,n.body_blocks,n.cta_preset,
          n.cta_label,case n.cta_preset when 'external' then n.target_url when 'event'
             then (select e.url from private.coopco_promo_event(n.coop_id,n.cta_event_id) e limit 1) end as target_url,
          p.portal_origin post_coop_portal_origin,
          exists(select 1 from public.coop_members m where m.coop_id=n.coop_id and m.auth_user_id=auth.uid()
            and m.status in ('정상','active')) is_member_of_post_coop,
          n.apply_enabled,n.apply_has_fee,n.apply_fee_amount,n.apply_fee_guide,n.apply_capacity,n.apply_deadline,n.apply_extra_question,
          n.apply_enabled and (n.apply_deadline is null or n.apply_deadline>=private.coopco_promo_day()) application_open,
          (select count(*) from public.coopco_promo_applications a where a.post_id=n.id and a.status='applied') applied_count,
          (select jsonb_build_object('id',a.id,'applied',true,'fee_paid',a.fee_paid,'created_at',a.created_at) from public.coopco_promo_applications a
            where a.post_id=n.id and a.user_id=auth.uid() and a.status='applied') my_application,
          (select jsonb_build_object('name',m.name,'coop_name',m.coop_name,'phone_masked',
            case when length(regexp_replace(coalesce(m.phone,''),'[^0-9]','','g'))>=7
             then '***-****-'||right(regexp_replace(m.phone,'[^0-9]','','g'),4) end)
            from private.coopco_promo_member(n.coop_id) m where n.apply_enabled) my_applicant_preview
        from public.coopco_promo_posts n left join public.coopco_partner_coops p on p.coop_id=n.coop_id
        where f.enabled and private.coopco_promo_is_live(n)
        order by n.is_pinned desc,n.starts_at desc nulls last,n.created_at desc,n.id limit 50
      ) x
    ),'[]')) from pref f
$$;

create or replace function public.coopco_promo_admin_list_posts() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.is_pinned desc,x.updated_at desc,x.id),'[]') from (
    select p.*,c.display_name,(select count(*) from public.coopco_promo_applications a where a.post_id=p.id
      and a.status='applied') applied_count,
      exists(select 1 from public.coopco_promo_applications a where a.post_id=p.id) has_application_records,
      (exists(select 1 from public.coopco_promo_applications a where a.post_id=p.id)
       or exists(select 1 from private.coopco_promo_fee_events e where e.post_id=p.id)) has_application_history,
      case when private.coopco_promo_is_live(p) then '게시 중' when not p.is_published then '임시저장'
        when p.starts_at>private.coopco_promo_day() then '게시 예정' else '게시 종료' end status_label
    from public.coopco_promo_posts p left join public.coopco_partner_coops c on c.coop_id=p.coop_id
    where private.coopco_promo_can_manage(p.coop_id)
    order by p.is_pinned desc,p.updated_at desc,p.id
  ) x
$$;

create or replace function public.coopco_get_my_dashboard(p_include_family boolean,p_include_organization boolean)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with subjects as materialized (select * from private.coopco_subjects(p_include_family,p_include_organization)),
 today as (select (now() at time zone 'Asia/Seoul')::date as day),
 capital as (select * from private.coopco_capital(p_include_family,p_include_organization,null)),
 dividends as materialized (select * from private.coopco_dividends_with_breakdown(p_include_family,p_include_organization))
 select coalesce(jsonb_agg(to_jsonb(a) order by a.display_order),'[]'::jsonb) from (
  select p.coop_id,p.display_name,p.portal_origin,p.display_order,c.amount as capital_amount,
    c.amount/nullif(coalesce(p.share_unit_won,(private.member_capital_rules(p.coop_id)->>'unit')::numeric),0) as shares,
    d.amount as dividend_amount,d.fiscal_year as dividend_year,
    coalesce(d.cumulative_amount,0)::text as cumulative_dividend_amount,
    points.amount as points,
    gen.estimated_kwh,gen.estimated_co2_kg,gen.estimated_trees,date '2026-09-01' as generation_since_date,
    me.member_number,me.join_date,
    private.coopco_public_schedule(p.coop_id,t.day) as schedule,
    notices.items as notices,
    history.items as capital_history, div_history.items as dividend_history
  from capital c
  join public.coopco_partner_coops p on p.coop_id=c.coop_id
  cross join today t
  cross join lateral private.coopco_generation(p.coop_id,date '2026-09-01',t.day-1,p_include_family,p_include_organization) gen
  left join lateral (
    select coalesce(nullif(btrim(m.member_number::text),''),m.member_id) as member_number,m.join_date
    from private.coopco_roots() root
    join public.coop_members m on m.coop_id=root.coop_id and m.id=root.id
    where m.coop_id=p.coop_id order by m.id limit 1
  ) me on true
  left join lateral (
    select v.fiscal_year,sum(v.net_amount) amount,sum(sum(v.net_amount) filter (where v.paid_at<=statement_timestamp())) over () cumulative_amount
    from dividends v
    where v.coop_id=p.coop_id
    group by v.fiscal_year order by v.fiscal_year desc nulls last limit 1
  ) d on true
  cross join lateral (
    select sum(v.change_amount) amount from subjects s
    join public.coop_points v on v.coop_id=s.coop_id and v.member_uid=s.id
    where s.coop_id=p.coop_id
  ) points
  cross join lateral (
    select coalesce(jsonb_agg(to_jsonb(h) order by h.deposit_date desc nulls last),'[]'::jsonb) items
    from (
      select l.deposit_date,l.amount from public.ref_members l
      where l.coop_id=p.coop_id and exists (
        select 1 from subjects s where s.coop_id=l.coop_id and s.member_id=l.member_id
      )
      order by l.deposit_date desc nulls last,l.id desc limit 50
    ) h
  ) history
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('fiscal_year',v.fiscal_year,
      'gross_amount',v.gross_amount,'net_amount',v.net_amount,'paid_at',v.paid_at,
      'capital_dividend_gross',v.capital_dividend_gross,'usage_dividend_gross',v.usage_dividend_gross)
      order by v.fiscal_year desc nulls last,v.paid_at desc nulls last),'[]'::jsonb) items
    from (select * from dividends v where v.coop_id=p.coop_id
      order by v.fiscal_year desc nulls last,v.paid_at desc nulls last limit 50) v
  ) div_history
  cross join lateral (
    select coalesce(jsonb_agg(to_jsonb(n) order by n.published_at desc,n.id),'[]'::jsonb) items
    from (
      select m.id,m.title,m.published_at,m.doc_type,
        (m.requires_sign is true and exists (
          select 1 from subjects s
          join public.coop_officials o on o.coop_id=s.coop_id and o.member_id=s.member_id and o.status='active'
          where s.coop_id=m.coop_id and o.id=any(m.signer_ids)
            and not exists (select 1 from public.doc_signatures f where f.coop_id=s.coop_id and f.minute_id=m.id
              and (f.official_id=o.id or f.member_uuid=s.id))
        )) as pending_signature
      from public.minutes m
      where m.coop_id=p.coop_id and m.status in ('PUBLISHED','CLOSED') and m.visibility in ('PUBLIC','MEMBERS')
        and m.published_at<=now() and (m.doc_type='NOTICE' or m.requires_sign)
      order by pending_signature desc,m.published_at desc,m.id limit 50
    ) n
  ) notices
 ) a;
$$;

notify pgrst,'reload schema';
