-- Separate board notice identity from later working material content; keep legacy links valid.

begin;

CREATE OR REPLACE FUNCTION private.meeting_board_notice_fingerprint(p_id uuid)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select encode(sha256(convert_to(jsonb_build_object(
 'scope_version','board-notice-1',
 'basic',jsonb_build_array(p.meeting_type,p.assembly_kind,p.fiscal_year,p.meeting_number,p.title,p.notice_date,p.meeting_date,
 p.start_time,p.end_time,p.location,p.chair_official_id,p.facilitator_name,p.eligible_count),
 'agendas',coalesce((select jsonb_agg(jsonb_build_array(a.id,a.agenda_kind,a.title,a.sort_order) order by a.sort_order,a.id)
 from public.meeting_package_agendas a where a.package_id=p.id and a.coop_id=p.coop_id),'[]'::jsonb))::text,'UTF8')),'hex')
 from public.meeting_packages p where p.id=p_id and p.meeting_type='BOARD'
  and exists(select 1 from public.meeting_package_agendas a where a.package_id=p.id and a.coop_id=p.coop_id and nullif(btrim(a.title),'') is not null)
$function$
;

revoke all on function private.meeting_board_notice_fingerprint(uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_meeting_agenda_state(p_package_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid:=public.get_my_coop_id(); r jsonb; board boolean; saved_plan text;
begin
 if auth.uid() is null or c is null or public.get_request_erp_coop_id() is distinct from c or not public.erp_can_access('minutes.manage')
 then raise exception 'MEETING_ACCESS_DENIED' using errcode='42501';end if;
 if not exists(select 1 from public.meeting_packages where id=p_package_id and coop_id=c)
 then raise exception 'MEETING_NOT_AVAILABLE' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_package_id::text,2701));
 select jsonb_build_object('fingerprint',private.meeting_agenda_fingerprint(p_package_id),'locked',l.package_id is not null,
  'locked_at',l.locked_at,'approval_id',l.approval_id), p.meeting_type='BOARD', l.board_plan_fingerprint
 into r,board,saved_plan from (select p_package_id as id) k
 left join private.meeting_agenda_locks l on l.package_id=k.id
 left join public.meeting_packages p on p.id=k.id and p.coop_id=c;
 if board then
  r:=r||jsonb_build_object('notice_fingerprint',private.meeting_board_notice_fingerprint(p_package_id));
 end if;
 if board and (r->>'locked')::boolean then
  r:=r||jsonb_build_object('board_plan_review',case when saved_plan is null then 'compare'
   when private.board_plan_fingerprint(p_package_id,c) is distinct from saved_plan then 'changed' else 'aligned' end);
 end if;
 return r;
end;$function$
;

CREATE OR REPLACE FUNCTION public.get_meeting_call_notice_source_v2(p_package_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
    agenda_state jsonb;
    result jsonb;
begin
    agenda_state := public.get_meeting_agenda_state(p_package_id);
    select jsonb_build_object(
        'meeting', jsonb_build_object(
            'id', p.id, 'coop_id', p.coop_id, 'title', p.title, 'meeting_type', p.meeting_type,
            'meeting_date', p.meeting_date, 'start_time', p.start_time, 'location', p.location
        ),
        'notice_fingerprint', agenda_state->>'notice_fingerprint',
        'board_materials_revision',case when p.meeting_type='BOARD' then (
            select md5(jsonb_build_array(p.id,p.coop_id,p.updated_at,d.id,d.version,d.updated_at,d.content_html)::text)
            from public.meeting_package_documents d
            where d.coop_id=p.coop_id and d.package_id=p.id and d.document_type='MATERIALS'
              and nullif(btrim(d.content_html),'') is not null
        ) end,
        'agendas', coalesce((
            select jsonb_agg(jsonb_build_object('agenda_kind', a.agenda_kind,
                'title', a.title, 'sort_order', a.sort_order) order by a.sort_order, a.id)
            from public.meeting_package_agendas a
            where a.package_id = p.id and a.coop_id = p.coop_id
        ), '[]'::jsonb),
        'agenda_state', jsonb_build_object(
            'fingerprint', agenda_state->>'fingerprint', 'locked', agenda_state->'locked'
        )
    ) into result
    from public.meeting_packages p
    where p.id = p_package_id and p.coop_id = public.get_my_coop_id();
    return result;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.guard_meeting_notice_agenda()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid; attaching boolean;
begin
 if tg_op='UPDATE' and old.meeting_package_id is not null and
  (new.meeting_package_id is distinct from old.meeting_package_id or new.meeting_agenda_fingerprint is distinct from old.meeting_agenda_fingerprint
   or new.coop_id is distinct from old.coop_id or new.doc_type is distinct from old.doc_type)
 then raise exception 'MEETING_NOTICE_LINK_IMMUTABLE' using errcode='42501';end if;
 if new.meeting_package_id is null then return new;end if;
 attaching:=tg_op='INSERT';
 if tg_op='UPDATE' then attaching:=old.meeting_package_id is null;end if;
 c:=public.get_my_coop_id();
 if attaching and (auth.uid() is null or c is null or new.coop_id is distinct from c
  or public.get_request_erp_coop_id() is distinct from c or not public.erp_can_access('minutes.manage'))
 then raise exception 'MEETING_ACCESS_DENIED' using errcode='42501';end if;
 if new.doc_type is distinct from '공문' or not exists(select 1 from public.meeting_packages where id=new.meeting_package_id and coop_id=new.coop_id)
 then raise exception 'MEETING_NOTICE_TARGET_INVALID' using errcode='23514';end if;
 perform pg_advisory_xact_lock(hashtextextended(new.meeting_package_id::text,2701));
 if attaching or (new.status in ('완료','실물결재완료') and (tg_op='INSERT' or old.status is distinct from new.status)) then
  if exists(select 1 from private.meeting_package_delete_claims where package_id=new.meeting_package_id and expires_at>clock_timestamp())
  then raise exception 'MEETING_PACKAGE_DELETE_IN_PROGRESS' using errcode='PT409';end if;
  if private.meeting_agenda_fingerprint(new.meeting_package_id) is distinct from new.meeting_agenda_fingerprint
    and not coalesce(private.meeting_board_notice_fingerprint(new.meeting_package_id)=new.meeting_agenda_fingerprint,false)
  then raise exception 'MEETING_AGENDA_CHANGED_RELOAD_NOTICE' using errcode='PT409';end if;
 end if;
 return new;
end;$function$
;

CREATE OR REPLACE FUNCTION public.meeting_guided_state(p_package_id uuid, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 row_state jsonb; c uuid; doc text; doc_posted boolean:=false; has_materials boolean; past_day boolean;
 notice_at timestamptz; assembly_html text; has_assembly_plan boolean:=true; legacy_default_agenda boolean:=false;
begin
 if p_kind='BOARD' then row_state:=public.board_meeting_flow_state(p_package_id);
 elsif p_kind='GENERAL_ASSEMBLY' then row_state:=public.assembly_meeting_flow_state(p_package_id);
 else raise exception 'MEETING_FLOW_TYPE_INVALID' using errcode='22023'; end if;
 c:=(row_state->>'coopId')::uuid;
 past_day:=coalesce((row_state->>'date')::date<(statement_timestamp() at time zone 'Asia/Seoul')::date,false);
 if p_kind='BOARD' then
  select exists(select from public.meeting_package_documents d
    where d.coop_id=c and d.package_id=p_package_id and d.document_type='MATERIALS' and nullif(btrim(d.content_html),'') is not null) into has_materials;
 else
  select d.content_html into assembly_html from public.meeting_package_documents d
   where d.coop_id=c and d.package_id=p_package_id and d.document_type='MATERIALS';
  has_materials:=nullif(btrim(assembly_html),'') is not null;
  has_assembly_plan:=coalesce(assembly_html ~ 'data-assembly-plan="[0-9a-f]+"',false);
  legacy_default_agenda:=coalesce((row_state->>'regular')::boolean,false) and (
    coalesce(assembly_html ~ '<(article|section)[^>]+chapter-bill',false)
    or exists(select 1 from public.meeting_packages p where p.id=p_package_id and p.coop_id=c
      and p.assembly_booklet_data->'assembly_agendas_confirmed'='true'::jsonb));
 end if;
 if row_state->>'approvalStatus' in ('완료','실물결재완료') then
  select coalesce(nullif(btrim(a.doc_no),''),(
    select nullif(btrim(n.doc_no),'') from public.coop_notices n where n.coop_id=c and n.source_approval_id=a.id limit 1
  )) into doc from public.ref_approval a
   where a.id=(row_state->>'approvalId')::bigint and a.coop_id=c and a.meeting_package_id=p_package_id
     and a.doc_type='공문' and a.status in ('완료','실물결재완료');
  select min(m.published_at) into notice_at from public.minutes m
   where m.coop_id=c and m.doc_type='NOTICE' and m.doc_no=doc and m.published_at is not null;
  doc_posted:=notice_at is not null;
 end if;
 row_state:=row_state || jsonb_build_object('materialsSaved',has_materials,
  'agendaReady',coalesce((row_state->>'agendaReady')::boolean,false) or legacy_default_agenda,
  'materialsReady',has_materials and has_assembly_plan and row_state->>'status' in ('READY','FINAL'),'documentPublished',doc_posted,'noticeDate',(notice_at at time zone 'Asia/Seoul')::date,'meetingDatePassed',past_day,
  'canRecordOutcome',coalesce(row_state->>'status'='READY' and has_materials and has_assembly_plan and nullif(row_state->>'minuteId','') is null and doc_posted and past_day,false));
 return row_state||meeting_participation_v1.guided_addon(p_package_id,p_kind,row_state);
end;$function$
;

-- Preserve the exact existing invoker authentication and old revision responses.
-- Only add a branch after those checks; no grants or capture assets change.
do $migration$
declare
  definition text;
  updated text;
begin
  definition:=pg_get_functiondef('public.erp_get_meeting_workflow_manual(text)'::regprocedure);
  updated:=replace(definition, $old$  if p_revision is distinct from '2026-11-19.2' then$old$, $new$  if p_revision='2026-12-03.1' then
    return jsonb_build_object('scope',current_coop,'guide',
      jsonb_build_object('version',p_revision,'sections',$new_sections$[{"label":"이사회 준비","steps":[{"title":"회의 기본정보 저장","path":"회의·문서 → 회의 진행 → 대상 회의 선택 → 기본정보","lines":["회의일·시각·장소를 입력하고 기본정보를 저장합니다. 공고일은 실제 공문 게시일이 표시됩니다."]},{"title":"안건 저장","path":"기본정보 → 안건","lines":["보고·의결·토의 안건의 제목과 순서를 확인하고 저장합니다. 자료를 만들기 전에도 소집 공문 결재로 이동할 수 있습니다."]},{"title":"소집 공문 결재와 공고","path":"안건 → 소집 공문 결재 → 소집 공고","lines":["저장한 안건으로 공문을 상신합니다. 결재가 끝난 뒤 소집 공고 탭에서 게시합니다."]},{"title":"회의자료·진행 시나리오 보완","path":"소집 공고 → 회의자료","lines":["이사회 회의자료를 처음 만들거나 본문과 별첨을 고쳐 저장한 뒤 자료를 확정합니다. 공문에서 확정된 안건 제목과 순서는 유지합니다.","의장용 시나리오와 실무자용 시나리오를 각각 열어 생성·편집·저장하고 출력합니다."]}]},{"label":"총회 준비","steps":[{"title":"총회 종류와 기본정보 저장","path":"회의·문서 → 회의 진행 → 대상 총회 선택 → 기본정보","lines":["정기총회 또는 임시총회를 골라 회계연도·회의일·장소를 저장합니다."]},{"title":"안건과 감사보고서 확인","path":"기본정보 → 안건 → 감사보고서(정기총회)","lines":["저장된 안건을 확인합니다. 정기총회는 감사보고서를 검토·서명하고, 임시총회는 바로 소집 공문 결재로 이동합니다."]},{"title":"소집 공문 결재와 공고","path":"소집 공문 결재 → 소집 공고","lines":["안건을 불러와 상신합니다. 결재를 마친 공문을 소집 공고 탭에서 게시합니다."]},{"title":"자료집 확정과 시나리오 출력","path":"소집 공고 → 총회 자료집","lines":["안건 제목과 순서는 유지하면서 자료집 본문·별첨을 보완하고 자료를 확정합니다.","총회 진행 시나리오 탭에서 생성·편집·저장하고 출력합니다."]}]},{"label":"결재·게시","steps":[{"title":"저장한 안건을 공문에 연결하고 상신","path":"회의 진행 → 소집 공문 결재","lines":["저장한 안건으로 회의 내용을 불러와 대상·결재선을 확인하고 상신합니다. 이사회 회의자료나 총회 자료집을 먼저 확정할 필요는 없습니다."]},{"title":"소집 공문을 게시","path":"소집 공문 결재 → 소집 공고","lines":["결재가 끝난 공문을 확인하고 홈페이지·문서함에 게시합니다. 공고일은 실제 게시일입니다."]},{"title":"자료와 진행 시나리오 마무리","path":"소집 공고 → 회의자료 / 총회 자료집","lines":["확정된 안건 제목과 순서는 유지하고 자료 본문·별첨과 시나리오를 보완합니다. 회의 전 자료를 확정하고 필요한 시나리오를 출력합니다."]}]},{"label":"의사록·서명","steps":[{"title":"회의 결과·의사록 기록","path":"회의자료 / 총회 자료집 → 회의 결과·의사록","lines":["실제 회의가 끝나면 참석자와 안건별 결과를 기록하고 의사록을 저장합니다."]},{"title":"서명과 마감","path":"회의 결과·의사록 → 서명","lines":["서명 개시 후 서명 현황을 확인합니다. 필요한 서명이 끝난 의사록을 마감합니다."]},{"title":"의사록 공개와 후속 업무","path":"서명 → 의사록 공개 → 의결 후 할 일(총회)","lines":["마감된 의사록을 문서함에 공개합니다. 총회 의결 사항 중 신고·등기 등 후속 업무가 필요한 항목을 확인합니다."]}]}]$new_sections$::jsonb));
  end if;
  if p_revision is distinct from '2026-11-19.2' then$new$);
  if updated=definition then raise exception 'Unexpected meeting manual version'; end if;
  execute updated;

  definition:=pg_get_functiondef('public.erp_get_assembly_workflow_guide(text)'::regprocedure);
  updated:=replace(definition,$old$  requested := case when p_step='start' then 'basics' else p_step end;$old$, $new$  if p_step like '2026-12-03.1:%' then
    requested:=substring(p_step from length('2026-12-03.1:')+1);
    step_payload:=$assembly_steps${"basics":{"id":"basics","title":"총회 기본정보 저장","path":"회의·문서 → 회의 진행 → 대상 총회 선택 → 기본정보","lines":["정기총회 또는 임시총회를 골라 회계연도·회의일·장소를 저장합니다."],"tip":"","links":[]},"agenda":{"id":"agenda","title":"안건 고르고 저장하기","path":"회의 진행 → 안건","lines":["정기총회는 필요한 기본 안건을 골라 순서를 맞춥니다. 임시총회는 다룰 안건만 추가합니다.","의결 안건의 종류를 확인하고 저장합니다."],"tip":"","links":[]},"audit-reminder":{"id":"audit-reminder","title":"정기총회 감사 제출 마감 확인","path":"오늘 할 일 → 감사에게 결산보고서 제출","lines":["정기총회에서만 감사보고서 단계가 열립니다.","총회 14일 전부터 결산보고서 제출 안내를 확인합니다."],"tip":"","links":[]},"audit-delivery":{"id":"audit-delivery","title":"정기총회 감사보고서 검토·서명","path":"정기총회 → 감사보고서","lines":["확정 결산보고서를 감사에게 전달한 실제 날짜를 기록합니다.","감사보고서를 검토하고 전자서명을 마칩니다. 임시총회는 이 단계 없이 공문 결재로 이동합니다."],"tip":"","links":[]},"notice-approval":{"id":"notice-approval","title":"소집 공문 상신","path":"회의 진행 → 소집 공문 결재","lines":["저장한 안건으로 회의 내용을 불러와 대상·결재선을 확인하고 상신합니다. 이사회 회의자료나 총회 자료집을 먼저 확정할 필요는 없습니다."],"tip":"","links":[]},"notice-publication":{"id":"notice-publication","title":"소집 공고 게시","path":"소집 공문 결재 → 소집 공고","lines":["결재가 끝난 공문을 확인하고 홈페이지·문서함에 게시합니다. 공고일은 실제 게시일입니다."],"tip":"","links":[]},"materials":{"id":"materials","title":"총회 자료집·진행 시나리오 완성","path":"소집 공고 → 총회 자료집","lines":["안건 제목과 순서는 유지하면서 자료집 본문·별첨을 보완하고 자료를 확정합니다.","총회 진행 시나리오 탭에서 생성·편집·저장하고 출력합니다."],"tip":"","links":[]},"import-minutes":{"id":"import-minutes","title":"회의 결과·의사록 열기","path":"총회 자료집 → 회의 결과·의사록","lines":["자료집을 확정한 총회에서 회의 결과·의사록을 엽니다.","실제 회의 일시·장소와 가져온 안건을 확인합니다."],"tip":"","links":[]},"vote-results":{"id":"vote-results","title":"참석을 체크하고 안건 결과 기록","path":"회의 결과·의사록 → 참석자와 결과","lines":["실제로 참석한 대의원을 체크합니다. 단체 대의원은 실제 참석자 이름도 입력합니다.","안건 옆의 필요한 찬성 수를 확인합니다. 찬성 인원 표시만으로 결과가 가결되지는 않습니다.","결과에서 가결·부결·보류를 고르고, 보고 안건은 확인 또는 보류를 기록합니다. 기명날인인은 기존 방식대로 정합니다."],"tip":"","links":[]},"close-minutes":{"id":"close-minutes","title":"전자서명 마감과 의사록 공개","path":"회의 결과·의사록 → 서명 → 의사록 공개","lines":["본문과 의결 결과를 대조해 저장한 뒤 서명을 개시합니다.","필요한 서명을 모두 확인하고 마감한 의사록을 공개합니다."],"tip":"","links":[]}}$assembly_steps$::jsonb->(case when requested='start' then 'basics' else requested end);
    if step_payload is not null then
      return jsonb_build_object('scope',current_coop,'version','2026-12-03.1','step',step_payload) ||
        case when requested='start' then jsonb_build_object('index',$assembly_index$[{"id":"basics","title":"총회 기본정보 저장"},{"id":"agenda","title":"안건 고르고 저장하기"},{"id":"audit-reminder","title":"정기총회 감사 제출 마감 확인"},{"id":"audit-delivery","title":"정기총회 감사보고서 검토·서명"},{"id":"notice-approval","title":"소집 공문 상신"},{"id":"notice-publication","title":"소집 공고 게시"},{"id":"materials","title":"총회 자료집·진행 시나리오 완성"},{"id":"import-minutes","title":"회의 결과·의사록 열기"},{"id":"vote-results","title":"참석을 체크하고 안건 결과 기록"},{"id":"close-minutes","title":"전자서명 마감과 의사록 공개"},{"id":"follow-ups","title":"가결된 안건만 후속 업무로 연결"},{"id":"registry","title":"신고·등기와 발전소 정정 확인"}]$assembly_index$::jsonb) else '{}'::jsonb end;
    end if;
    if requested not in ('follow-ups','registry') then
      raise exception 'ASSEMBLY_GUIDE_STEP_UNAVAILABLE' using errcode='22023';
    end if;
    -- These two steps and captures are unchanged; keep the authorized legacy data.
  else
    requested := case when p_step='start' then 'basics' else p_step end;
  end if;$new$);
  if updated=definition then raise exception 'Unexpected assembly guide version'; end if;
  definition:=updated;
  updated:=replace(definition,$old$'scope',current_coop,'version','2026-11-26.1','step',step_payload$old$,
    $new$'scope',current_coop,'version',case when p_step like '2026-12-03.1:%' then '2026-12-03.1' else '2026-11-26.1' end,'step',step_payload$new$);
  if updated=definition then raise exception 'Unexpected assembly guide response'; end if;
  execute updated;
end
$migration$;

commit;
