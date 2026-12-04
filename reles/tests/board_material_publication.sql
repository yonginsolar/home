-- Isolated PostgreSQL fixture only. The test harness maps qa.* settings to
-- auth.uid(), the visible coop, and membership of the minutes.manage role.
begin;
set local timezone='Asia/Seoul';
create function pg_temp.ok(pass boolean, label text) returns text language plpgsql as $$
begin
  if pass is not true then raise exception 'Failed: %',label; end if;
  return label;
end;$$;
\set coop 'ca000000-0000-4000-8000-000000000001'
\set other 'ca000000-0000-4000-8000-000000000002'
\set pack 'cb000000-0000-4000-8000-000000000001'
\set assembly 'cb000000-0000-4000-8000-000000000002'
\set a1 'cd000000-0000-4000-8000-000000000001'
\set a2 'cd000000-0000-4000-8000-000000000002'
\set mgr 'ce000000-0000-4000-8000-000000000001'
select set_config('qa.uid',:'mgr',true), set_config('qa.coop',:'coop',true), set_config('qa.admin','1',true);
insert into public.coop_members(id,coop_id,member_id,auth_user_id,status)
select ('cf000000-0000-4000-8000-00000000000'||i)::uuid,
  case when i=7 then :'other'::uuid else :'coop'::uuid end,
  'TEST-'||i,('ce000000-0000-4000-8000-00000000000'||i)::uuid,'active'
from generate_series(1,9) g(i);
insert into public.coop_officials(id,member_id,category,role,status,term_start_date,term_end_date,coop_id)
select i, 'TEST-'||i,case i when 4 then 'delegate' when 5 then 'election_comm' else 'executive' end,
  case i when 2 then '이사장' when 3 then '감사' when 4 then '대의원' when 5 then '선거관리위원' else '이사' end,
  case i when 8 then 'resignation_pending' else 'active' end,'2026-01-01','2027-01-01',
  case i when 7 then :'other'::uuid else :'coop'::uuid end
from unnest(array[2,3,4,5,7,8,9]) g(i);
insert into public.meeting_packages(id,coop_id,meeting_type,title,meeting_date,status,created_by,updated_by)
values (:'pack',:'coop','BOARD','가상 이사회','2026-12-20','READY',:'mgr',:'mgr'),
       (:'assembly',:'coop','GENERAL_ASSEMBLY','가상 총회','2026-12-21','DRAFT',:'mgr',:'mgr');
insert into public.meeting_package_agendas(package_id,coop_id,agenda_kind,title)
values (:'pack',:'coop','DECISION','사업 목록 추가의 건'),(:'pack',:'coop','REPORT','내용 "A" & ''B'' <다> '||chr(160)||' 예시');
\set older '<article class="board-one-paper" data-chapter-id="board-materials"><div class="source-agenda-row"><span>사업 추가의 건</span></div><div class="source-agenda-row"><span>내용 &quot;A&quot; &amp; &#039;B&#039; &lt;다&gt;&nbsp;예시</span></div></article><section class="board-text-annex"><p>규정 초안</p></section>'
\set correct '<article class="board-one-paper" data-chapter-id="board-materials"><div class="source-agenda-row"><span>사업 목록 추가의 건</span></div><div class="source-agenda-row"><span>내용 "A" &amp; &#39;B&#39; &lt;다&gt; 예시</span></div></article><section class="board-text-annex"><p>규정 초안</p></section>'
insert into public.meeting_package_documents(package_id,coop_id,document_type,title,content_html)
values (:'pack',:'coop','MATERIALS','가상 이사회 회의자료',:'older'),
       (:'assembly',:'coop','MATERIALS','가상 총회 자료집','<section class="chapter-bill"><h2>총회 안건</h2></section>');
insert into private.meeting_agenda_locks values (:'pack',:'coop'),(:'assembly',:'coop');
update public.meeting_package_documents set content_html=replace(content_html,'규정 초안','기존 제목으로 별첨 수정')
where package_id=:'pack';
update public.meeting_package_documents set content_html=:'correct' where package_id=:'pack';
select pg_temp.ok((select content_html like '%사업 목록 추가의 건%규정 초안%' from public.meeting_package_documents where package_id=:'pack'), '잠긴 이사회 최신 안건·별첨 보존');
do $$
begin
  begin
    update public.meeting_package_documents set content_html=replace(content_html,'사업 목록 추가의 건','임의 수정')
      where title='가상 이사회 회의자료';
    raise exception 'arbitrary change accepted';
  exception when insufficient_privilege then
    perform pg_temp.ok(sqlerrm='MEETING_AGENDA_MATERIALS_MISMATCH','잠긴 이사회 임의 제목 거부');
  end;
  begin
    update public.meeting_package_documents set content_html=replace(content_html,'총회 안건','총회 안건 변경')
      where title='가상 총회 자료집';
    raise exception 'assembly lock lost';
  exception when insufficient_privilege then
    perform pg_temp.ok(sqlerrm='MEETING_AGENDA_LOCKED','총회 잠금 보존');
  end;
end$$;

insert into public.meeting_package_pdf_attachments
  (id,package_id,coop_id,title,insert_after_chapter_id,storage_path,original_filename,file_size,page_count)
values (:'a1',:'pack',:'coop','규정 별첨 PDF','board-materials',:'coop'||'/'||:'pack'||'/'||:'a1'||'.pdf','가상 규정.pdf',5000,2);
insert into public.minutes (coop_id,title,doc_type,visibility,status,requires_sign,published_at)
  values (:'coop','기존 공개 공문','NOTICE','PUBLIC','CLOSED',false,now()),
         (:'coop','기존 총회 자료집','ASSEMBLY_MATERIAL','MEMBERS','CLOSED',false,now()),
         (:'coop','기존 임원 자료','AUDIT_REPORT','OFFICIALS','CLOSED',false,now());
set local role authenticated;
select pg_temp.ok((select count(*)=0 from public.minutes where doc_type='BOARD_MATERIAL'),'최초 미리보기 전 공개 없음');
select public.preview_board_meeting_materials(:'pack')->>'revision' as old_preview \gset
select pg_temp.ok((select count(*)=0 from public.minutes where doc_type='BOARD_MATERIAL'),'미리보기는 공개하지 않음');
reset role;
update public.meeting_package_pdf_attachments set sort_order=7 where id=:'a1';
set local role authenticated;
select set_config('qa.old_revision',:'old_preview',true), set_config('qa.pack',:'pack',true);
do $$begin
  begin
    perform public.publish_board_meeting_materials(current_setting('qa.pack')::uuid,current_setting('qa.old_revision'));
    raise exception 'stale preview accepted';
  exception when sqlstate 'PT409' then
    perform pg_temp.ok(sqlerrm='BOARD_MATERIAL_PREVIEW_CHANGED','별첨 변경 후 오래된 미리보기 거부');
  end;
end$$;
select public.preview_board_meeting_materials(:'pack')->>'revision' as revision \gset
select pg_temp.ok(public.preview_board_meeting_material_pdf_path(:'pack',:'a1',:'revision')=
  :'coop'||'/'||:'pack'||'/'||:'a1'||'.pdf','미리보기 PDF는 확인한 저장본 기준');
select public.publish_board_meeting_materials(:'pack',:'revision')->>'minute_id' as mid \gset
select set_config('qa.mid',:'mid',true);
select pg_temp.ok((select count(*)=1 from public.minutes where id=:'mid' and not requires_sign and published_at is not null),'공개 1행·서명 없음');
select pg_temp.ok(jsonb_array_length(public.get_board_meeting_material_files(:'mid'))=1,'공개 PDF 한 건');
select pg_temp.ok(not (public.get_board_meeting_material_files(:'mid')->0 ? 'storage_path'),'목록에 Storage 경로 미포함');
reset role;
update public.meeting_package_documents set content_html=replace(content_html,'규정 초안','최신 규정') where package_id=:'pack';
insert into public.meeting_package_pdf_attachments
  (id,package_id,coop_id,title,insert_after_chapter_id,storage_path,original_filename,file_size,page_count,sort_order)
values (:'a2',:'pack',:'coop','자료 PDF','board-materials',:'coop'||'/'||:'pack'||'/'||:'a2'||'.pdf','가상 자료.pdf',5000,2,9);
update public.meeting_package_pdf_attachments set sort_order=0 where id=:'a2';
set local role authenticated;
select pg_temp.ok((select count(*)=1 from public.minutes where doc_type='BOARD_MATERIAL' and id=:'mid' and content like '%최신 규정%'),'본문 저장 후 기존 공개본 갱신');
select pg_temp.ok(public.get_board_meeting_material_files(:'mid')->0->>'id'=:'a2','별첨 추가·순서 동일 공개본에 반영');
with bad as (delete from public.minutes where id=:'mid' returning id)
select pg_temp.ok((select count(*)=0 from bad),'직접 공개본 삭제 불가');
reset role;
delete from public.meeting_package_pdf_attachments where id=:'a2';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.get_board_meeting_material_files(:'mid'))=1,'PDF 삭제 즉시 공개본 반영');
select set_config('qa.admin','0',true),set_config('qa.official','1',true);
do $$
declare i int; mid uuid:=current_setting('qa.mid')::uuid; permitted boolean;
begin
 foreach i in array array[2,3,4,5,6,7,8,9] loop
  perform set_config('qa.uid','ce000000-0000-4000-8000-00000000000'||i,true);
  permitted:=i in(2,3,9);
  perform pg_temp.ok(public.is_executive()=permitted,'임원 자격 판별 '||i);
  perform pg_temp.ok(exists(select 1 from public.minutes m where m.id=mid)=permitted,'문서함 권한 '||i);
  if permitted then
    perform pg_temp.ok(jsonb_array_length(public.get_board_meeting_material_files(mid))=1,'PDF 읽기 '||i);
  else
    begin perform public.get_board_meeting_material_files(mid);raise exception 'unauthorized PDF';
    exception when insufficient_privilege then null; end;
  end if;
 end loop;
end$$;
select set_config('qa.uid','',true),set_config('qa.official','',true);
set local role anon;
select pg_temp.ok((select count(*)=0 from public.minutes where id=:'mid'),'비로그인 이사회 자료 비노출');
select pg_temp.ok((select count(*)=1 from public.minutes where title='기존 공개 공문'),'기존 공개 공문 유지');
set local role authenticated;
select set_config('qa.uid',:'mgr',true),set_config('qa.admin','1',true);
select pg_temp.ok(public.unpublish_board_meeting_materials(:'pack')->'published_at'='null'::jsonb,'공개 내리기');
reset role;
update public.meeting_package_documents set content_html=replace(content_html,'최신 규정','비공개 수정') where package_id=:'pack';
set local role authenticated;
select set_config('qa.admin','0',true),set_config('qa.uid','ce000000-0000-4000-8000-000000000002',true);
select pg_temp.ok((select count(*)=0 from public.minutes where id=:'mid'),'공개 내린 뒤 저장해도 임원에 비노출');
do $$begin
  begin perform public.get_board_meeting_material_files(current_setting('qa.mid')::uuid);
    raise exception 'unpublished PDF accessible';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('qa.uid',:'mgr',true),set_config('qa.admin','1',true);
select public.preview_board_meeting_materials(:'pack')->>'revision' as revision \gset
select pg_temp.ok(public.publish_board_meeting_materials(:'pack',:'revision')->>'minute_id'=:'mid','재공개 같은 ID');
reset role;
update public.meeting_packages set status='FINAL' where id=:'pack';
set local role authenticated;
do $$begin
  begin perform public.unpublish_board_meeting_materials(current_setting('qa.pack')::uuid);
    raise exception 'final publication editable';
  exception when insufficient_privilege then null; end;
end$$;
select pg_temp.ok((select count(*)=1 from public.minutes where id=:'mid' and published_at is not null),'종료 후 공개본 보존');
rollback;
