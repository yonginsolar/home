\set ON_ERROR_STOP on
-- Disposable database only. No production writes.
begin;
create schema private;
create schema meeting_participation_v1;
create table public.meeting_packages(id uuid primary key,coop_id uuid,meeting_type text,title text,meeting_date date,notice_date date,
  start_time time,end_time time,location text,status text,published_minute_id uuid,updated_at timestamptz default now(),assembly_booklet_data jsonb default '{}');
create table public.ref_approval(id bigint primary key,coop_id uuid,meeting_package_id uuid,doc_type text,status text,doc_no text,notice_usage text);
create table public.coop_notices(id bigint generated always as identity,coop_id uuid,source_approval_id bigint,doc_no text,status text);
create table public.minutes(id bigint generated always as identity,coop_id uuid,doc_type text,doc_no text,published_at timestamptz);
create table public.meeting_package_documents(package_id uuid,coop_id uuid,document_type text,content_html text,updated_at timestamptz default now());
create table public.meeting_package_agendas(id uuid,package_id uuid,coop_id uuid,title text,agenda_kind text,sort_order int);
create table private.meeting_agenda_locks(package_id uuid,approval_id bigint);
create function public.board_meeting_flow_state(uid uuid) returns jsonb language sql as $$
 select jsonb_build_object('id',p.id,'coopId',p.coop_id,'date',p.meeting_date,'status',p.status,'agendaReady',true,'regular',true,
 'noticeDate',p.notice_date,'approvalId',r.id,'approvalStatus',r.status)
 from public.meeting_packages p left join public.ref_approval r on r.meeting_package_id=p.id and r.coop_id=p.coop_id where p.id=uid
$$;
create function public.assembly_meeting_flow_state(uid uuid) returns jsonb language sql as $$select public.board_meeting_flow_state(uid)$$;
create function meeting_participation_v1.guided_addon(uuid,text,jsonb) returns jsonb language sql as $$select '{"addon":true}'::jsonb$$;
create function private.assembly_plan_marker(text) returns text language sql as $$select substring($1 from 'data-assembly-plan="([0-9a-f]+)"')$$;

\ir ../../supabase/migrations/20261202222808_meeting_linked_notice_publication_date.sql

create trigger notice_guard before insert or update on public.minutes for each row execute function private.guard_official_notice_publication();
create trigger notice_guard before insert or update on public.coop_notices for each row execute function private.guard_official_notice_publication();
create function pg_temp.id(n integer) returns uuid language sql as $$select ('a0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function pg_temp.day() returns date language sql as $$select (now() at time zone 'Asia/Seoul')::date$$;
insert into public.meeting_packages(id,coop_id,meeting_type,title,meeting_date,notice_date,start_time,location,status)
values(pg_temp.id(1),pg_temp.id(100),'BOARD','일반 이사회',pg_temp.day()+7,null,'10:00','가상','READY'),
      (pg_temp.id(2),pg_temp.id(100),'BOARD','6일 이사회',pg_temp.day()+6,null,'10:00','가상','READY'),
      (pg_temp.id(3),pg_temp.id(100),'GENERAL_ASSEMBLY','가상 총회',pg_temp.day()+7,null,'10:00','가상','READY'),
      (pg_temp.id(4),pg_temp.id(100),'GENERAL_ASSEMBLY','이전 기록',pg_temp.day()+15,pg_temp.day()-2,'10:00','가상','READY'),
      (pg_temp.id(5),pg_temp.id(200),'BOARD','다른 조합',pg_temp.day()+7,null,'10:00','가상','READY'),
      (pg_temp.id(6),pg_temp.id(100),'BOARD','미승인 이사회',pg_temp.day()+31,null,'10:00','가상','READY'),
      (pg_temp.id(7),pg_temp.id(100),'BOARD','이전 소집 공문',pg_temp.day()+7,null,'10:00','가상','READY');
insert into public.ref_approval values
 (1,pg_temp.id(100),pg_temp.id(1),'공문','완료','A-01','MEMBERS'),
 (2,pg_temp.id(100),pg_temp.id(2),'공문','완료','A-02','MEMBERS'),
 (3,pg_temp.id(100),pg_temp.id(3),'공문','실물결재완료',null,'MEMBERS'),
 (5,pg_temp.id(200),pg_temp.id(5),'공문','완료','A-01','MEMBERS'),
 (6,pg_temp.id(100),pg_temp.id(6),'공문','대기','A-06',null),
 (7,pg_temp.id(100),pg_temp.id(7),'공문','완료','A-07','MEMBERS');
insert into public.coop_notices(coop_id,source_approval_id,doc_no,status) values(pg_temp.id(100),3,'A-03','draft');
insert into public.meeting_package_documents(package_id,coop_id,document_type,content_html)
 select id,coop_id,'MATERIALS','<main data-assembly-plan="'||encode(convert_to('[{"id":"open","title":"가상 보고","kind":"REPORT"}]','UTF8'),'hex')||'"></main>'
 from public.meeting_packages;
-- Historical 15:01 UTC is the next calendar day in Seoul.
alter table public.minutes disable trigger notice_guard;
insert into public.minutes(coop_id,doc_type,doc_no,published_at)
 values(pg_temp.id(100),'NOTICE','A-07','2026-11-20 15:01:00+00'),(pg_temp.id(200),'NOTICE','A-01','2026-11-22 15:01:00+00');
alter table public.minutes enable trigger notice_guard;
do $$
declare ts timestamptz; ts_same timestamptz; s jsonb; msg text;
begin
 s:=public.meeting_guided_state(pg_temp.id(1),'BOARD');
 assert s->>'noticeDate' is null and s->>'documentPublished'='false' and s->>'addon'='true';
 assert public.meeting_guided_state(pg_temp.id(7),'BOARD')->>'noticeDate'='2026-11-21';
 assert private.assembly_packet(pg_temp.id(3),pg_temp.id(100)) is null;
 assert (private.assembly_packet(pg_temp.id(4),pg_temp.id(100))->>'notice_date')::date=pg_temp.day()-2;
 -- Forged client dates are replaced by the actual server timestamp.
 insert into public.minutes(coop_id,doc_type,doc_no,published_at)
  values(pg_temp.id(100),'NOTICE','A-01','2026-11-10T21:00:00Z') returning published_at into ts;
 assert (ts at time zone 'Asia/Seoul')::date=pg_temp.day() and ts>'2026-11-10';
 update public.minutes set published_at='2099-01-01' where coop_id=pg_temp.id(100) and doc_no='A-01' returning published_at into ts_same;
 assert ts_same=ts;
 assert public.meeting_guided_state(pg_temp.id(1),'BOARD')->>'noticeDate'=pg_temp.day()::text;
 assert public.meeting_guided_state(pg_temp.id(5),'BOARD')->>'noticeDate'='2026-11-23';
 assert (select notice_date is null from public.meeting_packages where id=pg_temp.id(1));
 begin
   insert into public.minutes(coop_id,doc_type,doc_no,published_at) values(pg_temp.id(100),'NOTICE','A-02',now());
   raise exception 'six days publication accepted';
 exception when invalid_parameter_value then
   get stacked diagnostics msg=message_text;assert msg='MEETING_NOTICE_TOO_LATE';
 end;
 begin
   insert into public.coop_notices(coop_id,source_approval_id,doc_no,status) values(pg_temp.id(100),2,'A-02','published');
   raise exception 'six days portal publication accepted';
 exception when invalid_parameter_value then
   get stacked diagnostics msg=message_text;assert msg='MEETING_NOTICE_TOO_LATE';
 end;
 begin
   insert into public.minutes(coop_id,doc_type,doc_no,published_at) values(pg_temp.id(100),'NOTICE','A-06',now());
   raise exception 'unapproved notice';
 exception when insufficient_privilege then null;
 end;
 insert into public.minutes(coop_id,doc_type,doc_no,published_at) values(pg_temp.id(100),'NOTICE','A-03',now());
 assert (private.assembly_packet(pg_temp.id(3),pg_temp.id(100))->>'notice_date')::date=pg_temp.day();
 assert private.assembly_packet(pg_temp.id(3),pg_temp.id(200)) is null;
 update public.minutes set published_at=null where coop_id=pg_temp.id(100) and doc_no='A-03';
 assert public.meeting_guided_state(pg_temp.id(3),'GENERAL_ASSEMBLY')->>'noticeDate' is null;
 assert private.assembly_packet(pg_temp.id(3),pg_temp.id(100)) is null;
 insert into public.minutes(coop_id,doc_type,doc_no,published_at)
  values(pg_temp.id(100),'NOTICE','LEGACY','2024-01-01') returning published_at into ts;
 assert ts='2024-01-01';
end$$;
rollback;
\echo PASS first publication / hold time / 7-day boundary / KST / approval and tenant scope / assembly packet / legacy
