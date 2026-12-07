begin;
set local lock_timeout='3s';

do $$
begin
 if md5(pg_get_functiondef(to_regprocedure('private.hr_extra_leave_guard()'))) is distinct from '350e6ca037f2c2bb1f50fb89d5555c4d'
   or md5(pg_get_functiondef(to_regprocedure('private.erp_ordinary_submission_request(uuid,text,text,jsonb)'))) is distinct from '5389ef5c5c2218f8ae4c04c7d9ae05d2'
   or md5(pg_get_functiondef(to_regprocedure('public.erp_commit_ordinary_submission(uuid,uuid,uuid,text)'))) is distinct from '47b6210211e5c228b4d92c1a5518ef71'
 then raise exception 'EVENT_LEAVE_BASELINE_CHANGED'; end if;
end $$;

alter table public.ref_approval add column event_leave_snapshot jsonb;
alter table public.hr_leave_adj add column event_leave_info jsonb;

create table private.erp_event_leave_batches (
 coop_id uuid not null references public.coops(id), event_key text not null,
 title text not null, dates date[] not null, revision integer not null default 0,
 state text not null default 'open' check(state in ('open','pending_approval','granted','no_leave')),
 origin text check(origin in ('hr','approval')), original_approval_id bigint,
 pending_approval_id bigint, latest_approval_id bigint,
 entries jsonb not null default '[]', updated_at timestamptz not null default now(),
 primary key(coop_id,event_key), unique(coop_id,pending_approval_id),
 check((state='pending_approval')=(pending_approval_id is not null)),
 check(cardinality(dates) between 1 and 366 and length(title) between 1 and 120)
);
create index erp_event_leave_history_idx on private.erp_event_leave_batches(coop_id,(dates[1]) desc,event_key);

create table private.erp_event_leave_moves (
 id uuid primary key default gen_random_uuid(), coop_id uuid not null, event_key text not null,
 emp_id text not null, parent_id uuid references private.erp_event_leave_moves(id),
 minutes integer not null check(minutes<>0), dates date[] not null, title text not null,
 day_minutes integer not null check(day_minutes between 1 and 1440), approval_id bigint, doc_no text,
 adjustment_id bigint unique, actor uuid not null default auth.uid(), created_at timestamptz not null default now(),
 foreign key(coop_id,event_key) references private.erp_event_leave_batches(coop_id,event_key),
 check((minutes<0)=(parent_id is not null))
);
create index erp_event_leave_moves_parent_idx on private.erp_event_leave_moves(parent_id) where parent_id is not null;
create index erp_event_leave_moves_source_idx on private.erp_event_leave_moves(coop_id,emp_id,adjustment_id);

create table private.erp_event_leave_receipts (
 coop_id uuid not null, actor uuid not null, request_id uuid not null,
 input jsonb not null, result jsonb not null, primary key(coop_id,actor,request_id)
);
alter table private.erp_event_leave_batches enable row level security;
alter table private.erp_event_leave_moves enable row level security;
alter table private.erp_event_leave_receipts enable row level security;
revoke all on private.erp_event_leave_batches, private.erp_event_leave_moves, private.erp_event_leave_receipts
 from public, anon, authenticated, service_role;

-- Leave adjustments continue to debit/credit the existing minutes-based balance.
-- The additive branch exists only for server-proven event moves; the old shapes are unchanged.
alter table public.hr_leave_adj drop constraint hr_leave_extra_shape;
alter table public.hr_leave_adj add constraint hr_leave_extra_shape check (
 (event_leave_info is null and ((leave_kind='annual' and work_dates is null) or
   (leave_kind='extra' and adj_type='지급' and work_date is not null
     and worked_minutes is not null and granted_minutes is not null
     and (work_dates is null or (array_ndims(work_dates)=1 and array_lower(work_dates,1)=1
       and cardinality(work_dates) between 2 and 366 and work_dates[1]=work_date and array_position(work_dates,null::date) is null))
     and worked_minutes between 1 and 1440*coalesce(cardinality(work_dates),1)
     and granted_minutes between 1 and 2880 and request_key is not null
     and days is not null and days=granted_minutes::numeric/480)))
 or (event_leave_info is not null and leave_kind='extra' and adj_type in ('지급','차감')
   and request_key is not null and work_date is not null and work_dates is not null
   and work_date=work_dates[1] and cardinality(work_dates) between 1 and 366
   and granted_minutes>0 and days=granted_minutes::numeric/480 and worked_minutes=granted_minutes)
) not valid;

create function private.erp_event_leave_lock_employee(c uuid,e text) returns void
language sql security definer set search_path='' as $$
 insert into private.erp_annual_leave_overlap_locks as l(coop_id,drafter_id) values(c,e)
 on conflict(coop_id,drafter_id) do update set turn=not l.turn;
$$;

create function private.erp_event_leave_info(m private.erp_event_leave_moves) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('event_key',m.event_key,'title',m.title,'day_minutes',m.day_minutes,
   'approval_id',m.approval_id,'doc_no',m.doc_no,'parent_id',m.parent_id);
$$;

create function private.erp_event_leave_adjustment_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare m private.erp_event_leave_moves;
begin
 if tg_op<>'INSERT' then
   if old.event_leave_info is not null then raise exception 'EVENT_LEAVE_LEDGER_IMMUTABLE' using errcode='PT409'; end if;
   if old.coop_id is not null and old.emp_id is not null then
     perform private.erp_event_leave_lock_employee(old.coop_id,old.emp_id);
   end if;
   if tg_op='DELETE' then return old; end if;
 end if;
 if new.event_leave_info is not null then
   if tg_op<>'INSERT' then raise exception 'EVENT_LEAVE_LEDGER_FORBIDDEN' using errcode='42501'; end if;
   select * into m from private.erp_event_leave_moves where id=new.request_key and adjustment_id is null;
   if not found or (new.coop_id,new.emp_id,new.granted_minutes,new.work_dates,new.event_leave_info,new.adj_type)
     is distinct from (m.coop_id,m.emp_id,abs(m.minutes),m.dates,private.erp_event_leave_info(m),case when m.minutes>0 then '지급' else '차감' end)
   then raise exception 'EVENT_LEAVE_LEDGER_FORBIDDEN' using errcode='42501'; end if;
 else
   if new.coop_id is not null and new.emp_id is not null and
      (tg_op='INSERT' or (new.coop_id,new.emp_id) is distinct from (old.coop_id,old.emp_id)) then
     perform private.erp_event_leave_lock_employee(new.coop_id,new.emp_id);
   end if;
 end if;
 return new;
end $$;
create trigger aa_event_leave_adjustment_guard before insert or update or delete on public.hr_leave_adj
 for each row execute function private.erp_event_leave_adjustment_guard();

create or replace function private.hr_extra_leave_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.event_leave_info is not null then return new; end if; -- verified by aa_event_leave_adjustment_guard
 if new.leave_kind='extra' or (tg_op='UPDATE' and old.leave_kind='extra') then
  if private.erp_setting_scope(true) is distinct from new.coop_id or not coalesce(public.is_erp_privileged(),false) then raise exception 'LEAVE_ADMIN_REQUIRED' using errcode='42501';end if;
  if not exists(select 1 from public.ref_employees where coop_id=new.coop_id and emp_id=new.emp_id) then raise exception 'EMPLOYEE_NOT_FOUND' using errcode='PT404';end if;
 end if;return new;
end $$;

create function private.erp_event_leave_scope(p_mode text) returns uuid
language plpgsql stable security definer set search_path='' as $$
declare c uuid;
begin
 if private.erp_demo_is_actor() is not false then raise exception 'EVENT_LEAVE_FORBIDDEN' using errcode='42501'; end if;
 if p_mode='hr' then
   c:=private.erp_setting_scope(true);
   if public.is_erp_privileged() is not true or private.service_contract_closed(c) then raise exception 'EVENT_LEAVE_FORBIDDEN' using errcode='42501'; end if;
 elsif p_mode='approval' then c:=private.erp_approval_v2_scope(true);
 else raise exception 'EVENT_LEAVE_FORBIDDEN' using errcode='42501'; end if;
 return c;
end $$;

create function private.erp_event_leave_dates(j jsonb) returns date[]
language plpgsql immutable set search_path='' as $$
declare result date[];
begin
 if jsonb_typeof(j) is distinct from 'array' or jsonb_array_length(j) not between 1 and 366
 or exists(select 1 from jsonb_array_elements_text(j) d(value) where value is null or value!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$')
 then raise exception 'EVENT_LEAVE_DATES_INVALID' using errcode='22023'; end if;
 select array_agg(distinct value::date order by value::date) into result from jsonb_array_elements_text(j) d(value);
 if cardinality(result)<>jsonb_array_length(j) then raise exception 'EVENT_LEAVE_DATES_INVALID' using errcode='22023'; end if;
 return result;
end $$;

create function private.erp_event_leave_source(c uuid,p_key text) returns table(event_key text,title text,dates date[])
language sql stable set search_path='' as $$
 select 'festival:'||f.id, left(f.event_name,120),array[f.event_date]
 from private.erp_festival_events f where f.coop_id=c and f.is_active and f.event_date is not null
   and (p_key is null or p_key='festival:'||f.id)
 union all
 select 'participation:'||e.id,left(e.title,120),d.dates
 from public.coop_participation_events e cross join lateral (
   select array_agg(x::date order by x) as dates from generate_series(
     timezone('Asia/Seoul',e.starts_at)::date::timestamp,
     least(timezone('Asia/Seoul',coalesce(e.ends_at,e.starts_at))::date,timezone('Asia/Seoul',e.starts_at)::date+365)::timestamp,
     interval '1 day') t(x)) d
 where e.coop_id=c and e.event_type in ('EDUCATION','EVENT','FESTIVAL') and d.dates is not null
   and (p_key is null or p_key='participation:'||e.id);
$$;

-- Only the unconsumed minutes of each positive lot may be recovered.
-- The canonical replay debits accrued first-year monthly leave before returning fiscal usage.
create function private.erp_event_leave_lots(c uuid,e text,p_today date)
returns table(move_id uuid,available integer,recorded_at timestamptz)
language sql stable set search_path='' as $$
 with y as (select make_date(extract(year from p_today)::int,1,1) as start_day),
 context as materialized (
   select y.start_day,private.erp_leave_fifo_balance(c,e,r.hire_date,private.contract_leave_periods(c,e),
     p_today,extract(year from y.start_day)::int,(y.start_day+interval '1 year - 1 day')::date,true) as balance
   from public.ref_employees r cross join y where r.coop_id=c and r.emp_id=e and r.hire_date is not null
 ), adjustments as materialized (
   select a.id,a.adj_type,round(a.days*480)::int amt,a.created_at,a.event_leave_info,
     m.id as move,m.minutes as signed_minutes
   from context k join public.hr_leave_adj a on a.coop_id=c and a.emp_id=e
     and a.created_at>=k.start_day::timestamp at time zone 'Asia/Seoul'
     and a.created_at<(k.start_day+interval '1 year') at time zone 'Asia/Seoul'
   left join private.erp_event_leave_moves m on m.adjustment_id=a.id and m.coop_id=c and m.emp_id=e
 ), debits as (
   select coalesce((k.balance->>'fiscal_spent_minutes')::int,0)+
     coalesce((select sum(a.amt) from adjustments a where a.event_leave_info is null and a.adj_type not in ('지급','포상')),0) as used from context k
 ), positives as (
   select null::uuid as move,(k.balance->>'fiscal_granted_minutes')::int as amt,
     k.start_day::timestamp at time zone 'Asia/Seoul' as created_at,0::bigint as id from context k
   union all
   select a.move, a.amt+coalesce((select sum(m.minutes)::int from private.erp_event_leave_moves m
       where m.parent_id=a.move and m.adjustment_id is not null),0),a.created_at,a.id
   from adjustments a where a.adj_type in ('지급','포상')
 ), fifo as (
   select p.*,sum(amt) over(order by created_at,id rows unbounded preceding) as cumulative
   from positives p
 )
 select f.move,greatest(0,least(f.amt,f.cumulative-d.used))::int,f.created_at from fifo f cross join debits d where f.move is not null;
$$;

create function private.erp_event_leave_changes(c uuid,k text,old_rows jsonb,new_rows jsonb,p_today date)
returns table(emp_id text,emp_name text,dates date[],day_minutes integer,delta integer,available integer)
language sql stable set search_path='' as $$
 with o as (select * from jsonb_to_recordset(old_rows) x(emp_id text,name text,dates date[],basis int,minutes int)),
 n as (select * from jsonb_to_recordset(new_rows) x(emp_id text,name text,dates date[],basis int,minutes int)),
 changes as materialized (
   select coalesce(n.emp_id,o.emp_id) emp_id,coalesce(n.name,o.name) emp_name,
     case when coalesce(n.minutes,0)<coalesce(o.minutes,0) then o.dates else n.dates end dates,
     case when coalesce(n.minutes,0)<coalesce(o.minutes,0) then o.basis else n.basis end basis,
     coalesce(n.minutes,0)-coalesce(o.minutes,0) delta
   from o full join n using(emp_id) where coalesce(n.minutes,0)<>coalesce(o.minutes,0)
 )
 select ch.emp_id,ch.emp_name,ch.dates,ch.basis,ch.delta,
   case when ch.delta<0 then coalesce((select sum(l.available)::int
     from private.erp_event_leave_lots(c,ch.emp_id,p_today) l
     join private.erp_event_leave_moves m on m.id=l.move_id where m.coop_id=c and m.event_key=k),0) else null end
 from changes ch;
$$;

create function private.erp_event_leave_build(c uuid,p_mode text,p_input jsonb,p_today date) returns jsonb
language plpgsql stable set search_path='' as $$
declare k text:=nullif(p_input->>'key',''); title_value text; event_dates date[];
 b private.erp_event_leave_batches; s record; x jsonb; target record; worked date[];
 day_count numeric; basis int; new_rows jsonb:='[]'; ids text[]:='{}';
 old_rows jsonb; deltas jsonb; amend boolean; blocked boolean;
begin
 if jsonb_typeof(p_input) is distinct from 'object' or pg_column_size(p_input)>200000
   or coalesce(p_input->>'revision','') !~ '^[0-9]{1,9}$' or jsonb_typeof(p_input->'rows') is distinct from 'array'
   or jsonb_array_length(p_input->'rows')>250 then raise exception 'EVENT_LEAVE_INPUT_INVALID' using errcode='22023'; end if;
 event_dates:=private.erp_event_leave_dates(p_input->'dates');
 if k is null then
   title_value:=btrim(regexp_replace(coalesce(p_input->>'title',''),'[[:space:]]+',' ','g'));
   if length(title_value) not between 1 and 120 then raise exception 'EVENT_LEAVE_TITLE_REQUIRED' using errcode='22023'; end if;
   k:='custom:'||md5(lower(title_value)||'|'||event_dates[1]::text);
 end if;
 select * into b from private.erp_event_leave_batches where coop_id=c and event_key=k;
 if found then title_value:=b.title;
 elsif k like 'custom:%' and title_value is null then
   title_value:=btrim(regexp_replace(coalesce(p_input->>'title',''),'[[:space:]]+',' ','g'));
   if length(title_value) not between 1 and 120 or k is distinct from 'custom:'||md5(lower(title_value)||'|'||event_dates[1]::text)
   then raise exception 'EVENT_LEAVE_NOT_FOUND' using errcode='PT404'; end if;
 elsif title_value is null then
   select * into s from private.erp_event_leave_source(c,k);
   if not found then raise exception 'EVENT_LEAVE_NOT_FOUND' using errcode='PT404'; end if;
   title_value:=s.title;
 end if;
 if coalesce(b.revision,0)<>(p_input->>'revision')::integer or b.state in ('pending_approval','no_leave')
 then raise exception 'EVENT_LEAVE_CHANGED' using errcode='PT409'; end if;
 amend:=coalesce(b.state='granted',false);
 if amend and b.origin is distinct from p_mode then raise exception 'EVENT_LEAVE_CHANNEL_CHANGED' using errcode='PT409'; end if;
 if amend and p_mode='approval' and not exists(select 1 from public.ref_approval a
   where a.coop_id=c and a.id=b.original_approval_id and a.status in ('완료','실물결재완료')
     and (a.drafter_id=public.get_my_emp_id() or public.is_erp_privileged()))
 then raise exception 'EVENT_LEAVE_FORBIDDEN' using errcode='42501'; end if;
 old_rows:=coalesce(b.entries,'[]');
 for x in select value from jsonb_array_elements(p_input->'rows') order by value->>'emp_id' loop
   if btrim(coalesce(x->>'emp_id',''))='' or (x->>'emp_id')=any(ids) or coalesce(x->>'days','') !~ '^[0-9]{1,3}([.][0-9]{1,3})?$'
   then raise exception 'EVENT_LEAVE_STAFF_INVALID' using errcode='22023'; end if;
   ids:=array_append(ids,x->>'emp_id');
   worked:=private.erp_event_leave_dates(x->'dates'); day_count:=(x->>'days')::numeric;
   if day_count<=0 or day_count>366 or worked[cardinality(worked)]>p_today or not (worked<@event_dates)
   then raise exception 'EVENT_LEAVE_DATES_INVALID' using errcode='22023'; end if;
   select e.emp_id,e.emp_name,e.hire_date,e.is_active,e.resign_date,
     private.contract_leave_minutes(private.contract_leave_periods(c,e.emp_id),worked[1]) as basis into target
   from public.ref_employees e where e.coop_id=c and e.emp_id=x->>'emp_id';
   if not found or target.hire_date is null or target.hire_date>worked[1]
     or target.resign_date<worked[cardinality(worked)] or (target.is_active is not true and not exists(
       select 1 from jsonb_array_elements(old_rows) o where o->>'emp_id'=x->>'emp_id'))
   then raise exception 'EVENT_LEAVE_STAFF_INVALID' using errcode='22023'; end if;
   -- Keep the recognized basis of an existing grant; edits never revalue prior days after a contract change.
   select (o->>'basis')::int into basis from jsonb_array_elements(old_rows) o where o->>'emp_id'=target.emp_id;
   basis:=coalesce(basis,target.basis,480);
   if round(day_count*basis)<1 then raise exception 'EVENT_LEAVE_DAYS_INVALID' using errcode='22023'; end if;
   if exists(select 1 from public.hr_leave_adj a where a.coop_id=c and a.emp_id=target.emp_id and a.leave_kind='extra'
      and a.event_leave_info is null and coalesce(a.work_dates,array[a.work_date])&&worked)
   then raise exception 'EVENT_LEAVE_LEGACY_OVERLAP' using errcode='PT409',detail=target.emp_name; end if;
   new_rows:=new_rows||jsonb_build_array(jsonb_build_object('emp_id',target.emp_id,'name',target.emp_name,
     'dates',worked,'days',day_count,'basis',basis,'minutes',round(day_count*basis)::int));
 end loop;
 select coalesce(jsonb_agg(to_jsonb(d) order by d.emp_id),'[]'),coalesce(bool_or(d.delta<0 and -d.delta>d.available),false)
 into deltas,blocked from private.erp_event_leave_changes(c,k,old_rows,new_rows,p_today) d;
 return jsonb_build_object('key',k,'title',title_value,'dates',event_dates,'revision',coalesce(b.revision,0),
   'related_doc_id',case when amend then b.original_approval_id end,'old_rows',old_rows,'rows',new_rows,
   'deltas',deltas,'blocked',blocked);
end $$;

create function private.erp_event_leave_insert_move(b private.erp_event_leave_batches,e text,v int,d date[],basis int,
  parent uuid,a bigint,number text) returns void
language plpgsql security definer set search_path='' as $$
declare m private.erp_event_leave_moves; lid bigint;
begin
 insert into private.erp_event_leave_moves(coop_id,event_key,emp_id,minutes,dates,title,day_minutes,parent_id,approval_id,doc_no)
 values(b.coop_id,b.event_key,e,v,d,b.title,basis,parent,a,number) returning * into m;
 insert into public.hr_leave_adj(coop_id,emp_id,leave_kind,adj_type,reason,days,work_date,work_dates,
   worked_minutes,granted_minutes,request_key,event_leave_info)
 values(b.coop_id,e,'extra',case when v>0 then '지급' else '차감' end,b.title,abs(v)::numeric/480,
   d[1],d,abs(v),abs(v),m.id,private.erp_event_leave_info(m)) returning id into lid;
 update private.erp_event_leave_moves set adjustment_id=lid where id=m.id;
end $$;

create function private.erp_event_leave_apply(b private.erp_event_leave_batches,p_rows jsonb,p_mode text,
  p_approval bigint,p_doc_no text,p_dates date[]) returns void
language plpgsql security definer set search_path='' as $$
declare e text; d record; lot record; need int; amount int; today date;
begin
 -- Match leave submissions and HR adjustments: one lock per employee, in a fixed order.
 for e in select distinct x->>'emp_id' from jsonb_array_elements(b.entries||p_rows) a(x) order by 1 loop
   perform private.erp_event_leave_lock_employee(b.coop_id,e);
 end loop;
 today:=timezone('Asia/Seoul',clock_timestamp())::date;
 for d in select * from private.erp_event_leave_changes(b.coop_id,b.event_key,b.entries,p_rows,today) order by emp_id loop
   if d.delta<0 and -d.delta>d.available then
      raise exception 'EVENT_LEAVE_RECOVERY_TOO_LARGE' using errcode='PT409',
        detail=jsonb_build_object('name',d.emp_name,'minutes',d.available,'basis',d.day_minutes)::text;
   end if;
   if d.delta>0 then
     if exists(select 1 from public.hr_leave_adj h where h.coop_id=b.coop_id and h.emp_id=d.emp_id and h.leave_kind='extra'
       and h.event_leave_info is null and coalesce(h.work_dates,array[h.work_date])&&d.dates)
     then raise exception 'EVENT_LEAVE_LEGACY_OVERLAP' using errcode='PT409',detail=d.emp_name; end if;
     perform private.erp_event_leave_insert_move(b,d.emp_id,d.delta,d.dates,d.day_minutes,null,p_approval,p_doc_no);
   elsif d.delta<0 then
     need:=-d.delta;
     for lot in select l.*,m.dates from private.erp_event_leave_lots(b.coop_id,d.emp_id,today) l
       join private.erp_event_leave_moves m on m.id=l.move_id
       where m.event_key=b.event_key and m.coop_id=b.coop_id and l.available>0 order by l.recorded_at,m.adjustment_id loop
       amount:=least(need,lot.available);
       perform private.erp_event_leave_insert_move(b,d.emp_id,-amount,lot.dates,d.day_minutes,lot.move_id,p_approval,p_doc_no);
       need:=need-amount; exit when need=0;
     end loop;
     if need<>0 then raise exception 'EVENT_LEAVE_RECOVERY_TOO_LARGE' using errcode='PT409';end if;
   end if;
 end loop;
 update private.erp_event_leave_batches set dates=p_dates,entries=p_rows,
   state=case when p_rows='[]'::jsonb then 'open' else 'granted' end,revision=revision+1,updated_at=clock_timestamp(),
   origin=case when p_rows='[]'::jsonb then null else p_mode end,
   original_approval_id=case when p_rows='[]'::jsonb then null else coalesce(original_approval_id,p_approval) end,
   latest_approval_id=p_approval,pending_approval_id=null
 where coop_id=b.coop_id and event_key=b.event_key;
end $$;

-- Ordinary submission and stale-draft handling use the existing receipt and
-- commit transaction; no second upload/insert path and no pre-insert event lock.
CREATE OR REPLACE FUNCTION private.erp_ordinary_submission_request(p_request uuid, p_action text, p_fingerprint text DEFAULT NULL::text, p_payload jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid:=private.erp_ordinary_submission_scope(p_request);
  u uuid:=auth.uid(); e text:=public.get_my_emp_id();
  r private.erp_ordinary_submission_requests;
begin
  if p_action<>'status' then
    perform pg_advisory_xact_lock(hashtextextended('ordinary-approval|'||c::text||'|'||p_request::text,0));
  end if;
  select * into r from private.erp_ordinary_submission_requests where coop_id=c and request_id=p_request;
  if found and (r.auth_id is distinct from u or r.emp_id is distinct from e) then
    raise exception 'APPROVAL_SUBMISSION_FORBIDDEN' using errcode='42501';
  end if;
  if r.document_id is not null then
    if p_action='stage' and r.fingerprint is distinct from p_fingerprint then
      raise exception 'APPROVAL_SUBMISSION_INPUT_CHANGED' using errcode='22023';
    end if;
    return jsonb_build_object('state','saved','request_id',p_request,'id',r.document_id,'doc_no',r.document_no,'notification_id',r.notification_id);
  end if;
  if r.dismissed then return jsonb_build_object('state','dismissed','request_id',p_request);end if;
  if p_action='stage' then
    if p_fingerprint is null or p_fingerprint!~'^[0-9a-f]{64}$' or jsonb_typeof(p_payload) is distinct from 'object'
      or pg_column_size(p_payload)>2097152 or nullif(p_payload->>'drafter_id','') is null
      or nullif(p_payload->>'title','') is null
      or (case when p_payload->>'doc_type'='업무연락' then
        p_payload->>'status' is distinct from '회람' or p_payload->>'current_approver' is not null
        or p_payload->'approval_line' is distinct from '[]'::jsonb
        or p_payload->>'drafter_id' is distinct from e or private.erp_approval_v2_scope(true) is distinct from c
        else nullif(p_payload->>'current_approver','') is null
        or p_payload->'approval_line'->0->>'emp_id' is distinct from p_payload->>'current_approver'
        or coalesce(p_payload->>'status','') not in ('가승인','진행중')
        or not exists(select 1 from public.ref_employees e where e.coop_id=c and e.emp_id=p_payload->>'current_approver')
        end)
      or p_payload - array['doc_type','title','content','amount','drafter_id','drafter_name','approval_line','ref_line',
        'file_links','current_approver','status','related_doc_id','receiver','via','notice_usage','meeting_package_id',
        'meeting_agenda_fingerprint','leave_snapshot','attendance_snapshot','business_trip_snapshot','expense_snapshot',
        'salary_ledger_snapshot','service_contract_snapshot','event_leave_snapshot','confirm_board_materials_revision'] <> '{}'::jsonb
      or (p_payload ? 'confirm_board_materials_revision' and (coalesce(p_payload->>'confirm_board_materials_revision','') !~ '^[0-9a-f]{32}$'
        or p_payload->>'doc_type' is distinct from '공문' or p_payload->>'notice_usage' is distinct from 'INTERNAL'
        or nullif(p_payload->>'meeting_package_id','') is null or nullif(p_payload->>'meeting_agenda_fingerprint','') is null))
    then raise exception 'APPROVAL_SUBMISSION_INPUT_INVALID' using errcode='22023';end if;
    if r.request_id is not null and r.fingerprint is distinct from p_fingerprint then
      raise exception 'APPROVAL_SUBMISSION_INPUT_CHANGED' using errcode='22023';
    end if;
    if r.request_id is null then
      insert into private.erp_ordinary_submission_requests(coop_id,request_id,auth_id,emp_id,fingerprint,payload)
      values(c,p_request,u,e,p_fingerprint,p_payload);
      return jsonb_build_object('state','ready','request_id',p_request,'new_stage',true);
    end if;
    return jsonb_build_object('state','ready','request_id',p_request,'new_stage',false,
      'same_files',(r.payload->'file_links') is not distinct from (p_payload->'file_links'));
  elsif p_action='dismiss' then
    -- A durable tombstone prevents a delayed preparation from reviving it.
    insert into private.erp_ordinary_submission_requests(coop_id,request_id,auth_id,emp_id,fingerprint,dismissed)
    values(c,p_request,u,e,coalesce(r.fingerprint,''),true)
    on conflict(coop_id,request_id) do update set dismissed=true,payload=null;
    return jsonb_build_object('state','dismissed','request_id',p_request);
  elsif p_action='commit' then
    if r.payload is null then return jsonb_build_object('state','missing','request_id',p_request);end if;
    return jsonb_build_object('state','ready','request_id',p_request,'payload',r.payload);
  elsif p_action='status' then
    return jsonb_build_object('state',case when r.payload is null then 'missing' else 'ready' end,'request_id',p_request);
  end if;
  raise exception 'APPROVAL_SUBMISSION_INPUT_INVALID' using errcode='22023';
end
$function$
;
CREATE OR REPLACE FUNCTION public.erp_commit_ordinary_submission(p_request uuid, p_coop uuid, p_actor uuid, p_doc_no text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c uuid:=private.erp_ordinary_submission_scope(p_request);
  s jsonb; d public.ref_approval;
begin
  if p_actor is distinct from auth.uid() or p_coop is distinct from c
  then raise exception 'APPROVAL_SUBMISSION_FORBIDDEN' using errcode='42501';end if;
  s:=private.erp_ordinary_submission_request(p_request,'commit');
  if s->>'state'<>'ready' then return s;end if;
  d:=jsonb_populate_record(null::public.ref_approval,s->'payload');
  if d.doc_type='업무연락' then
    if p_doc_no is not null then raise exception 'APPROVAL_V2_CIRCULAR_INVALID' using errcode='22023';end if;
  elsif nullif(btrim(p_doc_no),'') is null then raise exception 'APPROVAL_DOC_NO_REQUIRED' using errcode='22023';end if;
  insert into public.ref_approval(coop_id,doc_no,created_at,submission_request_id,doc_type,title,content,amount,
    drafter_id,drafter_name,approval_line,ref_line,file_links,current_approver,status,related_doc_id,receiver,via,
    notice_usage,meeting_package_id,meeting_agenda_fingerprint,leave_snapshot,attendance_snapshot,
    business_trip_snapshot,expense_snapshot,salary_ledger_snapshot,service_contract_snapshot,event_leave_snapshot)
  values(c,p_doc_no,clock_timestamp(),p_request,d.doc_type,d.title,d.content,d.amount,d.drafter_id,d.drafter_name,
    d.approval_line,d.ref_line,d.file_links,d.current_approver,d.status,d.related_doc_id,d.receiver,d.via,
    d.notice_usage,d.meeting_package_id,d.meeting_agenda_fingerprint,d.leave_snapshot,d.attendance_snapshot,
    d.business_trip_snapshot,d.expense_snapshot,d.salary_ledger_snapshot,d.service_contract_snapshot,d.event_leave_snapshot);
  return private.erp_ordinary_submission_request(p_request,'status');
end
$function$
;

create function private.erp_event_leave_manage(p_mode text,p_action text,p_input jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c uuid:=private.erp_event_leave_scope(p_mode); u uuid:=auth.uid();
 today date:=timezone('Asia/Seoul',statement_timestamp())::date; k text;
 b private.erp_event_leave_batches; r private.erp_event_leave_receipts;
 safe jsonb; result jsonb; fingerprint jsonb; yy integer; off integer; search text; period_start date;
 begin
 if p_action='preview' then return private.erp_event_leave_build(c,p_mode,p_input,today); end if;
 if p_action='form' then
   return jsonb_build_object('events',(
     with combined as (
       select s.event_key,s.title,s.dates,coalesce(saved.revision,0) revision
       from private.erp_event_leave_source(c,null) s
       left join private.erp_event_leave_batches saved on saved.coop_id=c and saved.event_key=s.event_key
       where (saved.state is null or saved.state='open') and s.dates[1]<=today
       union all
       select saved.event_key,saved.title,saved.dates,saved.revision from private.erp_event_leave_batches saved
       where saved.coop_id=c and saved.state='open' and saved.dates[1]<=today and not exists(
         select 1 from private.erp_event_leave_source(c,saved.event_key))
     )
     select coalesce(jsonb_agg(jsonb_build_object('key',f.event_key,'title',f.title,'dates',f.dates,'revision',f.revision)
       order by f.dates[1] desc,f.title,f.event_key),'[]')
     from combined f),'employees',(
     select coalesce(jsonb_agg(jsonb_build_object('emp_id',e.emp_id,'name',e.emp_name) order by e.emp_name,e.emp_id),'[]')
     from public.ref_employees e where e.coop_id=c and e.is_active is true and e.hire_date<=today
       and (e.resign_date is null or e.resign_date>=today)));
 end if;
 if p_action in ('history','get') then
   yy:=case when coalesce(p_input->>'year','')~'^20[0-9]{2}$' then (p_input->>'year')::int else extract(year from today)::int end;
   off:=case when coalesce(p_input->>'offset','')~'^[0-9]{1,6}$' then (p_input->>'offset')::int else 0 end;
   search:=lower(left(btrim(coalesce(p_input->>'search','')),120));period_start:=make_date(yy,1,1);
   select coalesce(jsonb_agg(jsonb_build_object('key',h.event_key,'title',h.title,'dates',h.dates,'revision',h.revision,
     'state',h.state,'origin',h.origin,'related_doc_id',h.original_approval_id,'latest_approval_id',h.latest_approval_id,
     'entries',h.entries) order by h.dates[1] desc,h.event_key),'[]') into result
   from (select b1.* from private.erp_event_leave_batches b1
     where b1.coop_id=c and b1.state<>'open'
       and (p_mode='hr' or (b1.origin='approval' or (b1.origin is null and b1.pending_approval_id is not null))
           and exists(select 1 from public.ref_approval a where a.coop_id=c and a.id=coalesce(b1.original_approval_id,b1.pending_approval_id)
             and (a.drafter_id=public.get_my_emp_id() or public.is_erp_privileged())))
       and ((p_action='get' and b1.event_key=p_input->>'key') or
         (p_action='history' and b1.dates[1]>=period_start and b1.dates[1]<(period_start+interval '1 year')
           and (search='' or strpos(lower(b1.title),search)>0 or exists(
             select 1 from jsonb_array_elements(b1.entries) x where strpos(lower(x->>'name'),search)>0))))
     order by b1.dates[1] desc,b1.event_key offset off limit 26) h;
   return result;
 end if;
 if p_mode<>'hr' or p_request is null or p_action not in ('save','close','reopen','cancel','status')
 then raise exception 'EVENT_LEAVE_FORBIDDEN' using errcode='42501'; end if;
 if p_action='status' then
   select * into r from private.erp_event_leave_receipts where coop_id=c and actor=u and request_id=p_request;
   if found then return r.result; end if;
   if not pg_try_advisory_xact_lock(hashtextextended('event-leave-request|'||c||'|'||u||'|'||p_request,0))
   then return jsonb_build_object('state','processing');end if;
   select * into r from private.erp_event_leave_receipts where coop_id=c and actor=u and request_id=p_request;
   if found then return r.result; end if;
   -- Once "not saved" is shown, a delayed first request may no longer start.
   result:=jsonb_build_object('state','missing');
   insert into private.erp_event_leave_receipts values(c,u,p_request,'null'::jsonb,result);
   return result;
 end if;
 fingerprint:=jsonb_build_array(p_action,p_input);
 perform pg_advisory_xact_lock(hashtextextended('event-leave-request|'||c||'|'||u||'|'||p_request,0));
 select * into r from private.erp_event_leave_receipts where coop_id=c and actor=u and request_id=p_request;
 if found then
   if r.input is distinct from fingerprint then raise exception 'EVENT_LEAVE_REQUEST_CHANGED' using errcode='PT409'; end if;
   return r.result;
 end if;
 if p_action='reopen' then
   update private.erp_event_leave_batches set state='open',revision=revision+1,updated_at=clock_timestamp()
    where coop_id=c and event_key=p_input->>'key' and revision=(p_input->>'revision')::integer and state='no_leave'
    returning * into b;
   if not found then raise exception 'EVENT_LEAVE_CHANGED' using errcode='PT409'; end if;
 else
   safe:=private.erp_event_leave_build(c,'hr',p_input,today);k:=safe->>'key';
   insert into private.erp_event_leave_batches(coop_id,event_key,title,dates)
   values(c,k,safe->>'title',private.erp_event_leave_dates(safe->'dates')) on conflict do nothing;
   select * into strict b from private.erp_event_leave_batches where coop_id=c and event_key=k for update;
   if b.revision<>(safe->>'revision')::int or b.state not in ('open','granted')
     or (b.state='granted' and b.origin<>'hr')
   then raise exception 'EVENT_LEAVE_CHANGED' using errcode='PT409'; end if;
   if p_action='close' and b.state='open' and safe->'rows'='[]'::jsonb then
     update private.erp_event_leave_batches set state='no_leave',dates=private.erp_event_leave_dates(safe->'dates'),
         revision=revision+1,updated_at=clock_timestamp()
       where coop_id=c and event_key=k;
   elsif (p_action='save' and (safe->'rows'<>'[]'::jsonb or b.state='granted'))
       or (p_action='cancel' and b.state='granted' and safe->'rows'='[]'::jsonb) then
     perform private.erp_event_leave_apply(b,safe->'rows','hr',null,null,private.erp_event_leave_dates(safe->'dates'));
   else raise exception 'EVENT_LEAVE_INPUT_INVALID' using errcode='22023'; end if;
   select * into strict b from private.erp_event_leave_batches where coop_id=c and event_key=k;
 end if;
 result:=jsonb_build_object('state','saved','key',b.event_key,'revision',b.revision,'event_state',b.state);
 insert into private.erp_event_leave_receipts values(c,u,p_request,fingerprint,result);
 return result;
end $$;

create function public.erp_event_leave(p_mode text,p_action text,p_input jsonb default '{}'::jsonb,p_request uuid default null)
returns jsonb language sql set search_path='' as $$
 select private.erp_event_leave_manage(p_mode,p_action,p_input,p_request);
$$;

create function private.erp_event_leave_approval_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare c uuid; a text; safe jsonb; stage integer; count_stages integer; next_emp text;
  can_process boolean; can_physical boolean; delegate_ok boolean; position_name text;
begin
 if tg_op='DELETE' then
   if old.event_leave_snapshot is not null and (old.status is distinct from '결재취소' or exists(
      select 1 from private.erp_event_leave_batches b where b.coop_id=old.coop_id
        and (b.pending_approval_id=old.id or b.original_approval_id=old.id or b.latest_approval_id=old.id)))
   then raise exception 'EVENT_LEAVE_APPROVAL_IMMUTABLE' using errcode='PT409'; end if;
   return old;
 end if;
 if tg_op='INSERT' then
   if new.event_leave_snapshot is null then return new; end if;
   c:=private.erp_event_leave_scope('approval');
   if new.coop_id is distinct from c or new.doc_type is distinct from '일반품의'
     or new.drafter_id is distinct from public.get_my_emp_id() or new.submission_request_id is null
     or new.status not in ('가승인','진행중') or new.status is null or new.current_approver is null
     or new.processed_at is not null or new.physical_approved_at is not null or new.physical_approved_by is not null
     or jsonb_typeof(new.approval_line) is distinct from 'array' or jsonb_array_length(new.approval_line) not between 1 and 100
     or (new.approval_line->0->>'emp_id') is distinct from new.current_approver
     or exists(select 1 from jsonb_array_elements(new.approval_line) v
       where v->>'status' is distinct from '대기' or coalesce(v->>'emp_id','')='' or nullif(v->>'processed_at','') is not null)
   then raise exception 'EVENT_LEAVE_APPROVAL_INVALID' using errcode='PT409'; end if;
   safe:=private.erp_event_leave_build(c,'approval',new.event_leave_snapshot,timezone('Asia/Seoul',statement_timestamp())::date);
   if (safe->>'related_doc_id' is not null and new.related_doc_id is distinct from (safe->>'related_doc_id')::bigint)
     or (safe->'rows'='[]'::jsonb and safe->'old_rows'='[]'::jsonb)
   then raise exception 'EVENT_LEAVE_APPROVAL_INVALID' using errcode='PT409'; end if;
   if (safe->>'blocked')::boolean then raise exception 'EVENT_LEAVE_RECOVERY_TOO_LARGE' using errcode='PT409'; end if;
   new.event_leave_snapshot:=(safe-'blocked')||jsonb_build_object('deltas',(
     select coalesce(jsonb_agg(x-'available'),'[]') from jsonb_array_elements(safe->'deltas') x));
   return new;
 end if;
 if old.event_leave_snapshot is null and new.event_leave_snapshot is null then return new; end if;
 if old.event_leave_snapshot is null or
     (new.id,new.coop_id,new.drafter_id,new.doc_type,new.event_leave_snapshot,new.related_doc_id,new.title,new.content,new.amount,new.file_links)
       is distinct from (old.id,old.coop_id,old.drafter_id,old.doc_type,old.event_leave_snapshot,old.related_doc_id,old.title,old.content,old.amount,old.file_links)
 then raise exception 'EVENT_LEAVE_APPROVAL_IMMUTABLE' using errcode='PT409'; end if;
 if (new.status,new.approval_line,new.current_approver,new.processed_at,new.physical_approved_at,new.physical_approved_by,new.signed_doc_url)
   is not distinct from (old.status,old.approval_line,old.current_approver,old.processed_at,old.physical_approved_at,old.physical_approved_by,old.signed_doc_url) then return new; end if;

 -- No unchecked "final status" writer can credit the leave ledger. Retain
 -- the existing route/delegation/physical gates on the same approval row.
 c:=old.coop_id; a:=public.get_my_emp_id();
 if auth.uid() is null or a is null or c is distinct from public.get_request_erp_coop_id()
   or c is distinct from public.get_my_coop_id() or private.erp_demo_is_actor() is not false
   or old.status not in ('가승인','진행중','증빙확인중','실물결재대기') or not exists (
       select 1 from private.erp_event_leave_batches s where s.coop_id=c
         and s.event_key=old.event_leave_snapshot->>'key' and s.pending_approval_id=old.id)
 then raise exception 'EVENT_LEAVE_APPROVAL_FORBIDDEN' using errcode='42501'; end if;
 select position into position_name from public.ref_employees e where e.coop_id=c and e.emp_id=a
  and e.auth_user_id=auth.uid() and e.is_active is true
  and (e.resign_date is null or e.resign_date>timezone('Asia/Seoul',statement_timestamp())::date);
 if not found then raise exception 'EVENT_LEAVE_APPROVAL_FORBIDDEN' using errcode='42501'; end if;
 can_process:=coalesce(public.has_erp_permission('approval.process'),false);
 can_physical:=coalesce(public.has_erp_permission('approval.physical'),false);
 if jsonb_typeof(new.approval_line) is distinct from 'array' or
   (select jsonb_agg(jsonb_build_array(x->>'emp_id',coalesce(x->>'step_kind','approve')) order by n)
     from jsonb_array_elements(new.approval_line) with ordinality v(x,n)) is distinct from
   (select jsonb_agg(jsonb_build_array(x->>'emp_id',coalesce(x->>'step_kind','approve')) order by n)
     from jsonb_array_elements(old.approval_line) with ordinality v(x,n))
 then raise exception 'EVENT_LEAVE_APPROVAL_LINE_CHANGED' using errcode='PT409'; end if;

 if new.status='결재취소' and new.current_approver is null and new.approval_line is not distinct from old.approval_line
     and (a=old.drafter_id or can_process or can_physical) then return new; end if;
 if new.status='실물결재대기' and old.status='진행중' and can_physical and new.current_approver is null
     and new.approval_line is not distinct from old.approval_line then return new; end if;
 if new.status='실물결재완료' and old.status='실물결재대기' and can_physical and new.current_approver is null
     and new.physical_approved_by=a and new.physical_approved_at is not null and new.processed_at is not null
     and nullif(btrim(new.signed_doc_url),'') is not null then return new; end if;
 if new.status='반려' and old.status='실물결재대기' and can_physical and new.current_approver is null then return new; end if;

 next_emp:=old.current_approver;
 if old.status='실물결재대기' then
   if coalesce(position_name,'') not like '%이사장%' then raise exception 'EVENT_LEAVE_APPROVAL_FORBIDDEN' using errcode='42501';end if;
   next_emp:=a;
 end if;
 delegate_ok:=next_emp=a or exists(select 1 from public.erp_approval_delegations d
   where d.coop_id=c and d.delegator_emp_id=next_emp and d.delegate_emp_id=a and d.is_enabled
     and d.start_at<=statement_timestamp() and (d.end_at is null or d.end_at>=statement_timestamp()));
 if not can_process or delegate_ok is not true then raise exception 'EVENT_LEAVE_APPROVAL_FORBIDDEN' using errcode='42501'; end if;
 select n::integer-1 into stage from jsonb_array_elements(old.approval_line) with ordinality s(x,n)
   where x->>'emp_id'=next_emp and x->>'status'='대기' limit 1;
 count_stages:=jsonb_array_length(old.approval_line);
 if stage is not null and not exists(select 1 from jsonb_array_elements(old.approval_line) with ordinality s(x,n)
      where n<=stage and x->>'status' is distinct from '승인')
   and (new.approval_line-stage) is not distinct from (old.approval_line-stage)
   and ((new.status='반려' and new.approval_line->stage->>'status'='반려' and new.current_approver is null)
     or (new.approval_line->stage->>'status'='승인' and
       ((stage+1=count_stages and new.status='완료' and new.current_approver is null and new.processed_at is not null)
         or (stage+1<count_stages and new.status='진행중' and new.current_approver=new.approval_line->(stage+1)->>'emp_id'))))
 then return new; end if;
 raise exception 'EVENT_LEAVE_APPROVAL_FORBIDDEN' using errcode='42501';
end $$;

create function private.erp_event_leave_approval_effect() returns trigger
language plpgsql security definer set search_path='' as $$
declare c uuid:=new.coop_id; s jsonb:=new.event_leave_snapshot; k text:=s->>'key'; b private.erp_event_leave_batches;
begin
 if s is null then return new; end if;
 if tg_op='INSERT' then
   insert into private.erp_event_leave_batches(coop_id,event_key,title,dates)
   values(c,k,s->>'title',private.erp_event_leave_dates(s->'dates')) on conflict do nothing;
   update private.erp_event_leave_batches set state='pending_approval',pending_approval_id=new.id,updated_at=clock_timestamp()
     where coop_id=c and event_key=k and revision=(s->>'revision')::int and state in ('open','granted');
   if not found then raise exception 'EVENT_LEAVE_CHANGED' using errcode='PT409'; end if;
 elsif new.status is distinct from old.status and new.status in ('완료','실물결재완료','반려','결재취소') then
   select * into b from private.erp_event_leave_batches where coop_id=c and event_key=k and state='pending_approval'
      and pending_approval_id=new.id for update;
   if not found then raise exception 'EVENT_LEAVE_CHANGED' using errcode='PT409'; end if;
   if new.status in ('완료','실물결재완료') then
     perform private.erp_event_leave_apply(b,s->'rows','approval',new.id,new.doc_no,private.erp_event_leave_dates(s->'dates'));
   else
     update private.erp_event_leave_batches set state=case when original_approval_id is null then 'open' else 'granted' end,
       pending_approval_id=null,revision=revision+1,updated_at=clock_timestamp() where coop_id=c and event_key=k;
   end if;
 end if;
 return new;
end $$;

create trigger zzz_event_leave_approval_guard before insert or update or delete on public.ref_approval
 for each row execute function private.erp_event_leave_approval_guard();
create trigger zzz_event_leave_approval_effect after insert or update of status on public.ref_approval
 for each row when (new.event_leave_snapshot is not null) execute function private.erp_event_leave_approval_effect();

alter table public.hr_leave_adj validate constraint hr_leave_extra_shape;

-- Neither the ledger writer nor its helpers are callable directly by API roles.
do $$
declare sig regprocedure;
begin
 for sig in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.proname like 'erp_event_leave_%'
 loop
   execute format('revoke all on function %s from public, anon, authenticated, service_role',sig);
 end loop;
end $$;
revoke all on function public.erp_event_leave(text,text,jsonb,uuid) from public, anon, authenticated, service_role;
grant execute on function public.erp_event_leave(text,text,jsonb,uuid) to authenticated;
-- The public wrapper is invoker-only; the narrow private entry point still
-- checks host, role, module and actor for each read and receipt.
grant execute on function private.erp_event_leave_manage(text,text,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
