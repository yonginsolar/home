\set ON_ERROR_STOP on
-- Run only against the isolated meeting fixture schema with production functions installed.
begin;
create function pg_temp.id(n int) returns uuid language sql as $$
 select ('a0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
select set_config('fixture.actor',pg_temp.id(101)::text,true),
 set_config('fixture.coop',pg_temp.id(100)::text,true), set_config('fixture.request_coop',pg_temp.id(100)::text,true),
 set_config('fixture.permit','on',true);
insert into public.meeting_packages(id,coop_id,meeting_type,title,meeting_date,start_time,location,status,assembly_kind,assembly_booklet_data)
values (pg_temp.id(1),pg_temp.id(100),'BOARD','이사회 A','2027-01-02','10:00','가상 회의실','DRAFT',null,'{}'),
 (pg_temp.id(2),pg_temp.id(100),'BOARD','이사회 B','2027-01-02','10:00','가상 회의실','DRAFT',null,'{}'),
 (pg_temp.id(3),pg_temp.id(100),'GENERAL_ASSEMBLY','정기총회','2027-01-02','10:00','가상 회의실','DRAFT','REGULAR','{"assembly_agendas_confirmed":true}'),
 (pg_temp.id(4),pg_temp.id(100),'GENERAL_ASSEMBLY','임시총회','2027-01-02','10:00','가상 회의실','DRAFT','EXTRAORDINARY','{}');
insert into public.meeting_package_agendas
values (pg_temp.id(11),pg_temp.id(1),pg_temp.id(100),'안건 A','DECISION',1),
 (pg_temp.id(21),pg_temp.id(2),pg_temp.id(100),'안건 B','DECISION',1),
 (pg_temp.id(41),pg_temp.id(4),pg_temp.id(100),'안건 C','DECISION',1);
do $test$
declare
 a uuid:=pg_temp.id(1); b uuid:=pg_temp.id(2); regular uuid:=pg_temp.id(3); extra uuid:=pg_temp.id(4); c uuid:=pg_temp.id(100);
 digest text; hash_original text; content text;
 html text:='<article class="board-one-paper" data-chapter-id="board-materials"><h1>가상 이사회</h1><div class="source-agenda-row"><strong>제1호</strong><span>제목</span><p>본문</p></div></article>';
 booklet text:='<section class="meeting-chapter chapter-bill"><h2>제1호 의안</h2><p>설명</p></section>';
 g jsonb; idx jsonb;
begin
 assert public.meeting_guided_state(a,'BOARD')->>'agendaReady'='true';
 assert public.meeting_guided_state(a,'BOARD')->>'materialsReady'='false';
 assert public.meeting_guided_state(regular,'GENERAL_ASSEMBLY')->>'agendaReady'='true';
 assert public.meeting_guided_state(extra,'GENERAL_ASSEMBLY')->>'agendaReady'='true';
 assert public.get_meeting_call_notice_source_v2(extra)->>'notice_fingerprint' is null;
 digest:=public.get_meeting_call_notice_source_v2(a)->>'notice_fingerprint';
 assert digest~'^[0-9a-f]{64}$' and digest<>private.meeting_agenda_fingerprint(a);
 insert into public.ref_approval values(1,c,a,'공문','대기','CONVENING-1',digest);
 update public.ref_approval set status='완료' where id=1;
 insert into public.minutes(coop_id,doc_type,doc_no,published_at) values(c,'NOTICE','CONVENING-1',clock_timestamp());
 assert public.meeting_guided_state(a,'BOARD')->>'documentPublished'='true';
 insert into public.meeting_package_documents(package_id,coop_id,document_type,content_html)
 values(a,c,'MATERIALS',replace(html,'제목','안건 A')),(a,c,'SCENARIO','<p>의장용</p>'),(a,c,'SCENARIO_SECRETARIAT','<p>실무자용</p>');
 update public.meeting_package_documents set content_html=replace(content_html,'본문','설명 보완') where package_id=a and document_type='MATERIALS';
 update public.meeting_packages set status='READY' where id=a;
 assert public.meeting_guided_state(a,'BOARD')->>'materialsReady'='true';
 begin
  update public.meeting_package_documents set content_html=replace(content_html,'안건 A','확정 제목 바꿈') where package_id=a and document_type='MATERIALS';
  raise exception 'protected title edit was accepted';
 exception when insufficient_privilege then assert SQLERRM='MEETING_AGENDA_MATERIALS_MISMATCH'; end;
 begin
  delete from public.meeting_package_agendas where package_id=a;
  raise exception 'protected agenda delete was accepted';
 exception when insufficient_privilege then assert SQLERRM='MEETING_AGENDA_LOCKED'; end;

 digest:=public.get_meeting_call_notice_source_v2(b)->>'notice_fingerprint';
 insert into public.ref_approval values(2,c,b,'공문','대기','CONVENING-2',digest);
 hash_original:=private.meeting_agenda_fingerprint(b);
 insert into public.meeting_package_documents(package_id,coop_id,document_type,content_html)
 values(b,c,'MATERIALS',replace(html,'제목','안건 B'));
 assert hash_original<>private.meeting_agenda_fingerprint(b);
 assert digest=public.get_meeting_call_notice_source_v2(b)->>'notice_fingerprint';
 update public.meeting_package_agendas set title='임의 수정' where package_id=b;
 begin
  update public.ref_approval set status='완료' where id=2;
  raise exception 'outdated notice was accepted';
 exception when sqlstate 'PT409' then assert SQLERRM='MEETING_AGENDA_CHANGED_RELOAD_NOTICE'; end;
 update public.meeting_package_agendas set title='안건 B' where package_id=b;
 update public.ref_approval set status='완료' where id=2;

 -- An existing materials-bound assembly notice and its protected headings still work.
 insert into public.meeting_package_documents(package_id,coop_id,document_type,content_html) values(extra,c,'MATERIALS',booklet);
 insert into public.ref_approval values(3,c,extra,'공문','대기','CONVENING-3',private.meeting_agenda_fingerprint(extra));
 update public.ref_approval set status='완료' where id=3;
 update public.meeting_package_documents set content_html=replace(content_html,'설명','보완') where package_id=extra;
 begin
  update public.meeting_package_documents set content_html=replace(content_html,'제1호 의안','다른 제목') where package_id=extra;
  raise exception 'protected assembly agenda edit was accepted';
 exception when insufficient_privilege then assert SQLERRM='MEETING_AGENDA_LOCKED'; end;

 g:=public.erp_get_meeting_workflow_manual('2026-12-03.1');
 assert jsonb_array_length(g#>'{guide,sections}')=4 and g#>>'{guide,version}'='2026-12-03.1';
 assert public.erp_get_meeting_workflow_manual('2026-11-19.2')#>>'{guide,version}'='2026-11-19.2';
 assert public.erp_get_meeting_workflow_manual() is not null;
 g:=public.erp_get_assembly_workflow_guide('2026-12-03.1:start'); idx:=g->'index';
 assert idx#>>'{4,id}'='notice-approval' and idx#>>'{5,id}'='notice-publication' and idx#>>'{6,id}'='materials';
 assert public.erp_get_assembly_workflow_guide('2026-12-03.1:materials')#>>'{step,title}'=idx#>>'{6,title}';
 assert public.erp_get_assembly_workflow_guide('2026-12-03.1:follow-ups')->>'version'='2026-12-03.1';
 assert public.erp_get_assembly_workflow_guide('start')->>'version'='2026-11-26.1';
 assert not has_function_privilege('anon','public.erp_get_meeting_workflow_manual(text)','execute');
 assert not has_function_privilege('authenticated','private.meeting_board_notice_fingerprint(uuid)','execute');
 perform set_config('fixture.request_coop',pg_temp.id(999)::text,true);
 begin
  perform public.get_meeting_call_notice_source_v2(a);
  raise exception 'a nonmatching cooperative could request a notice';
 exception when insufficient_privilege then assert SQLERRM='MEETING_ACCESS_DENIED'; end;
 begin
  perform public.erp_get_assembly_workflow_guide('2026-12-03.1:start');
  raise exception 'a nonmatching cooperative could request the guide';
 exception when insufficient_privilege then assert SQLERRM='MEETING_MANUAL_ACCESS_DENIED'; end;
end
$test$;
rollback;
