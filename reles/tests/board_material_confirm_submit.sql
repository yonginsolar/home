\set ON_ERROR_STOP on
-- Disposable PostgreSQL. Production commit and markup parser with minimal fixture tables and identity.
begin;
create schema auth;
create schema private;
create table public.meeting_packages(id uuid primary key,coop_id uuid,status text,meeting_type text,title text,meeting_date date,
 start_time time,location text,updated_at timestamptz,updated_by uuid,published_minute_id uuid);
create table public.meeting_package_documents(id uuid default gen_random_uuid(),coop_id uuid,package_id uuid,document_type text,
 version int,updated_at timestamptz,content_html text);
create table public.meeting_package_agendas(id uuid default gen_random_uuid(),coop_id uuid,package_id uuid,agenda_kind text,
 title text,sort_order int,updated_at timestamptz);
create table private.meeting_document_edit_leases(coop_id uuid,package_id uuid,document_type text,expires_at timestamptz);
create table public.ref_approval(id bigint generated always as identity,coop_id uuid,doc_no text,created_at timestamptz,
 submission_request_id uuid,doc_type text,title text check(title<>'fail-insert'),content text,amount numeric,
 drafter_id text,drafter_name text,approval_line jsonb,ref_line jsonb,file_links jsonb,current_approver text,status text,
 related_doc_id bigint,receiver text,via text,notice_usage text,meeting_package_id uuid,meeting_agenda_fingerprint text,
 leave_snapshot jsonb,attendance_snapshot jsonb,business_trip_snapshot jsonb,expense_snapshot jsonb,salary_ledger_snapshot jsonb,
 service_contract_snapshot jsonb,unique(coop_id,doc_no));
create table public.ref_employees(coop_id uuid,emp_id text);
create table private.erp_ordinary_submission_requests(coop_id uuid,request_id uuid,auth_id uuid,emp_id text,
 fingerprint text,payload jsonb,document_id bigint,document_no text,notification_id bigint,dismissed boolean default false,
 primary key(coop_id,request_id));
create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000005'::uuid$$;
create function public.get_my_coop_id() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000006'::uuid$$;
create function public.get_request_erp_coop_id() returns uuid language sql as $$select public.get_my_coop_id()$$;
create function public.get_my_emp_id() returns text language sql as $$select '1'::text$$;
create function public.erp_can_access(p text) returns boolean language sql as $$
 select p='approval.submit' or (p='minutes.manage' and current_setting('test.minutes',true) is distinct from 'no')
$$;
create function private.erp_ordinary_submission_scope(uuid) returns uuid language sql as $$select public.get_my_coop_id()$$;
create function private.meeting_agenda_fingerprint(uuid) returns text language sql as $$select repeat('c',64)$$;
create function public.get_meeting_agenda_state(p_package_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('fingerprint',private.meeting_agenda_fingerprint(p_package_id),'locked',false)
$$;

CREATE OR REPLACE FUNCTION private.meeting_material_agenda_parts(p_html text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare h text:=coalesce(p_html,''); m text[]; token text; tag text; attrs text; cls text;
 pos integer:=1; at_pos integer; stack text[]:='{}'; depth integer:=0;
 root_depth integer:=0; board_depth integer:=0; row_depth integer:=0; bill_depth integer:=0; cover_depth integer:=0;
 part text:=''; part_kind text; candidate_kind text; result jsonb:='[]'; closing boolean; void_tag boolean;
begin
 if length(h)>4000000 then raise exception 'MEETING_MATERIALS_TOO_LARGE';end if;
 for m in select regexp_matches(h,$re$<!--.*?-->|<(?:[^"'<>]|"[^"]*"|'[^']*')+>$re$,'gs') loop
  token:=m[1]; at_pos:=strpos(substr(h,pos),token)+pos-1;
  if root_depth>0 then part:=part||substr(h,pos,at_pos-pos);end if;
  pos:=at_pos+length(token);
  if token like '<!--%' or token like '<!%' then continue;end if;
  tag:=lower(substring(token from '^</?\s*([a-zA-Z][a-zA-Z0-9:-]*)'));
  if tag is null then raise exception 'MEETING_MATERIALS_FORMAT_REQUIRED';end if;
  closing:=token ~ '^</';
  if closing then
   if depth=0 or stack[depth]<>tag then raise exception 'MEETING_MATERIALS_FORMAT_REQUIRED';end if;
   if root_depth>0 then part:=part||token;end if;
   if root_depth=depth then result:=result||jsonb_build_array(jsonb_build_array(part_kind,part));part:='';root_depth:=0;end if;
   if board_depth=depth then board_depth:=0;end if;
   if row_depth=depth then row_depth:=0;end if;
   if bill_depth=depth then bill_depth:=0;end if;
   if cover_depth=depth then cover_depth:=0;end if;
   stack:=stack[1:depth-1];depth:=depth-1;
  else
   attrs:=substring(token from length(tag)+2);
   if attrs ~* $re$(?:^|\s)class\s*=$re$ and attrs !~* $re$(?:^|\s)class\s*=\s*(?:"[^"]*"|'[^']*')$re$
   then raise exception 'MEETING_MATERIALS_FORMAT_REQUIRED';end if;
   cls:=coalesce(substring(attrs from $re$(?i)(?:^|\s)class\s*=\s*"([^"]*)"$re$),substring(attrs from $re$(?i)(?:^|\s)class\s*=\s*'([^']*)'$re$),'');
   if cls like '%&%' then raise exception 'MEETING_MATERIALS_FORMAT_REQUIRED';end if;
   cls:=regexp_replace(cls,'[[:space:]]+',' ','g');
   void_tag:=tag=any(array['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']) or token ~ '/\s*>$';
   if not void_tag then depth:=depth+1;stack[depth]:=tag;end if;
   if (' '||cls||' ') like '% board-one-paper %' then board_depth:=depth;end if;
   if (' '||cls||' ') like '% source-agenda-row %' then row_depth:=depth;end if;
   if (' '||cls||' ') like '% chapter-bill %' then bill_depth:=depth;end if;
   if (' '||cls||' ') like '% assembly-cover %' then cover_depth:=depth;end if;
   candidate_kind:=case
    when board_depth>0 and depth=board_depth+1 and (tag='h1' or (' '||cls||' ') like '% meeting-meta %') then 'board-info'
    when board_depth>0 and depth=board_depth+1 and tag='h2' and substr(h,pos) ~ '^\s*[1-4][.]\s*' then 'agenda-kind'
    when row_depth>0 and depth=row_depth+1 and tag in ('strong','span') then 'agenda-'||tag
    when bill_depth>0 and depth=bill_depth+1 and tag in ('h1','h2') then 'bill-'||tag
    when cover_depth>0 and depth=cover_depth+1 and tag in ('h1','dl') then 'assembly-info'
    else null end;
   if root_depth=0 and candidate_kind is not null then root_depth:=depth;part_kind:=candidate_kind;part:=token;
   elsif root_depth>0 then part:=part||token;end if;
  end if;
 end loop;
 if root_depth<>0 or depth<>0 then raise exception 'MEETING_MATERIALS_FORMAT_REQUIRED';end if;
 return result;
end;$function$;

\ir ../../supabase/migrations/20261202235450_board_material_confirmation_on_submit.sql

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
  if nullif(btrim(p_doc_no),'') is null then raise exception 'APPROVAL_DOC_NO_REQUIRED' using errcode='22023';end if;
  d:=jsonb_populate_record(null::public.ref_approval,s->'payload');
  insert into public.ref_approval(coop_id,doc_no,created_at,submission_request_id,doc_type,title,content,amount,
    drafter_id,drafter_name,approval_line,ref_line,file_links,current_approver,status,related_doc_id,receiver,via,
    notice_usage,meeting_package_id,meeting_agenda_fingerprint,leave_snapshot,attendance_snapshot,
    business_trip_snapshot,expense_snapshot,salary_ledger_snapshot,service_contract_snapshot)
  values(c,p_doc_no,clock_timestamp(),p_request,d.doc_type,d.title,d.content,d.amount,d.drafter_id,d.drafter_name,
    d.approval_line,d.ref_line,d.file_links,d.current_approver,d.status,d.related_doc_id,d.receiver,d.via,
    d.notice_usage,d.meeting_package_id,d.meeting_agenda_fingerprint,d.leave_snapshot,d.attendance_snapshot,
    d.business_trip_snapshot,d.expense_snapshot,d.salary_ledger_snapshot,d.service_contract_snapshot);
  return private.erp_ordinary_submission_request(p_request,'status');
end
$function$;

create function private.fixture_receipt() returns trigger language plpgsql as $$
begin
 update private.erp_ordinary_submission_requests set document_id=new.id,document_no=new.doc_no,payload=null
  where request_id=new.submission_request_id and coop_id=new.coop_id;return new;
end$$;
create trigger existing_request_check before insert on public.ref_approval for each row
 when (new.submission_request_id is not null) execute function private.erp_check_ordinary_submission_insert();
create trigger existing_receipt after insert on public.ref_approval for each row execute function private.fixture_receipt();
create function pg_temp.id(i int) returns uuid language sql as $$
 select ('11111111-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.stage(i int,p int,n text) returns jsonb language plpgsql as $$
declare x jsonb;
begin
  x:=jsonb_build_object('doc_type',case when p is null then '일반품의' else '공문' end,'title',n,'current_approver','1',
      'drafter_id','1','status','진행중','approval_line',jsonb_build_array(jsonb_build_object('emp_id','1')));
  if p is not null then x:=x||jsonb_build_object('notice_usage','INTERNAL','meeting_package_id',pg_temp.id(p),
    'meeting_agenda_fingerprint',repeat('c',64),'confirm_board_materials_revision',
    public.get_meeting_call_notice_source_v2(pg_temp.id(p))->>'board_materials_revision');end if;
  return private.erp_ordinary_submission_request(pg_temp.id(i),'stage',repeat('a',64),x);
end$$;
create function pg_temp.finish(i int) returns jsonb language sql as $$
 select public.erp_commit_ordinary_submission(pg_temp.id(i),public.get_my_coop_id(),auth.uid(),'DOC-'||i)
$$;
insert into public.ref_employees values(public.get_my_coop_id(),'1');
insert into public.meeting_packages(id,coop_id,status,meeting_type,title,meeting_date,start_time,location,updated_at)
 select pg_temp.id(i),public.get_my_coop_id(),'DRAFT',case when i=7 then 'GENERAL_ASSEMBLY' else 'BOARD' end,
   '합성 회의',date '2026-12-12',time '10:00','회의실',now()-interval '2 minutes' from generate_series(1,7)i;
insert into public.meeting_package_agendas(coop_id,package_id,agenda_kind,title,sort_order,updated_at)
 select public.get_my_coop_id(),pg_temp.id(i),'DECISION',case when i=3 then '변경 안건' else 'A & B' end,
  1,now()-interval '1 minute' from generate_series(1,7)i;
insert into public.meeting_package_documents(coop_id,package_id,document_type,version,updated_at,content_html)
 select public.get_my_coop_id(),pg_temp.id(i),'MATERIALS',1,now(),
  '<article class="board-one-paper"><h1>회의 제목</h1><h2>2. 의결 안건</h2><div class="source-agenda-row"><strong>의결 제1호</strong><span>A &amp; B</span></div></article>'
  from generate_series(1,7)i;
do $$
declare state jsonb; msg text;
begin
  assert pg_temp.stage(20,1,'가상 상신')->>'new_stage'='true';
  assert pg_temp.stage(21,1,'중복 가상 상신')->>'new_stage'='true';
  assert (select status='DRAFT' from public.meeting_packages where id=pg_temp.id(1));
  state:=pg_temp.finish(20);
  assert state->>'state'='saved';
  assert pg_temp.finish(20)->>'id'=state->>'id','replay uses the same receipt';
  assert (select status='READY' from public.meeting_packages where id=pg_temp.id(1));
  begin perform pg_temp.finish(21);raise exception 'duplicate accepted';
    exception when sqlstate 'PT409' then null;end;
  assert (select count(*)=1 from public.ref_approval where meeting_package_id=pg_temp.id(1));

  perform pg_temp.stage(22,2,'fail-insert');
  begin perform pg_temp.finish(22);raise exception 'invalid approval accepted';
    exception when check_violation then null;end;
  assert (select status='DRAFT' from public.meeting_packages where id=pg_temp.id(2)),'failed insert must roll back material confirmation';

  perform pg_temp.stage(23,3,'반영 전');
  begin perform pg_temp.finish(23);raise exception 'stale agenda accepted';
    exception when sqlstate 'PT409' then get stacked diagnostics msg=message_text;assert msg='MEETING_MATERIALS_REFRESH_REQUIRED';end;
  perform pg_temp.stage(24,4,'도중 변경');
  update public.meeting_package_documents set content_html=content_html||'<p>뒤늦은 수정</p>',version=2 where package_id=pg_temp.id(4);
  begin perform pg_temp.finish(24);raise exception 'changed material accepted';
    exception when sqlstate 'PT409' then get stacked diagnostics msg=message_text;assert msg='MEETING_MATERIALS_CONFIRM_CHANGED';end;
  perform pg_temp.stage(25,5,'다른 편집');
  insert into private.meeting_document_edit_leases values(public.get_my_coop_id(),pg_temp.id(5),'MATERIALS',now()+interval '1 minute');
  begin perform pg_temp.finish(25);raise exception 'edit conflict accepted';
    exception when sqlstate 'PT409' then get stacked diagnostics msg=message_text;assert msg='MEETING_MATERIALS_CONFIRM_BUSY';end;
  perform pg_temp.stage(26,6,'권한 없음');
  perform set_config('test.minutes','no',true);
  begin perform pg_temp.finish(26);raise exception 'unprivileged confirm accepted';exception when insufficient_privilege then null;end;
  perform set_config('test.minutes','yes',true);
  begin perform pg_temp.stage(27,7,'총회');raise exception 'shortcut accepted for assembly';
    exception when invalid_parameter_value then null;end;
  perform pg_temp.stage(28,null,'일반 경로');
  assert pg_temp.finish(28)->>'state'='saved';
  assert (select count(*)=2 from public.ref_approval);
  assert (select count(*)=6 from public.meeting_packages where status='DRAFT');
end$$;
rollback;
\echo PASS confirmation + submission atomic rollback, retry, duplicate, stale agenda/edition, and permissions
