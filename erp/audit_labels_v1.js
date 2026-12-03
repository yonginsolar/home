(() => {
  'use strict';
  const AUDIT_ACTION_LABELS = new Map(Object.entries({
    'member.dashboard.view':'조합원 대시보드 조회','member.join_date_filled':'가입일 보완','member.roster.download':'조합원 명부 다운로드',
    'member.application.purge':'가입 신청 정리','member.application.review':'가입 신청 검토','member.capital_rules.update':'출자 기준 변경','member.admission.policy':'가입 승인 기준 변경',
    MEMBER_REQUEST_TELEGRAM_ALERT:'가입 신청 텔레그램 알림',MEMBER_KAKAO_ALERT:'조합원 카카오 알림',SITE_PARTNER_REQUEST_ALERT:'단체 요청 알림',TELEGRAM_DEBUG:'텔레그램 연결 점검',
    'approval.submit':'결재 상신','approval.process':'결재 승인·반려','approval.physical_print':'실물결재 출력','approval.physical_complete':'실물결재 완료',
    'approval.cancel':'결재 취소·회수','approval.delete':'결재 삭제','approval.submit_blocked':'결재 상신 차단','approval.evidence':'결재 증빙 제출',
    'approval.physical_reject':'실물결재 반려','approval.secretary_decision':'간사 결재 처리',
    'accounting.submit':'전표 등록','accounting.date.update':'전표 일자 수정','accounting.card_cashback':'법인카드 캐시백',
    'accounting.insurance_auto_debit_discount_backfill':'4대보험 자동이체 감면 반영','accounting.bank_interest.submit':'은행 이자 전표 등록',
    'accounting.delete':'전표 삭제','accounting.insurance_pending_settle':'4대보험 정산','accounting.duplicate_prepay_cleanup':'중복 선급금 정리',
    'accounting.salary_accrual_repair':'급여 미지급 전표 정정','accounting.tax_account_reclassification':'세금 계정 재분류','accounting.journal.typo':'전표 오기 정정',
    'accounting.donation_to_capital_conversion':'기부금을 출자금으로 전환','accounting.donation_duplicate_cleanup':'중복 기부금 정리',
    'accounting.manual_transfer_pair':'수동 이체 전표 연결','accounting.bank_reconciliation':'은행 거래 대조',BULK_RECLASS:'계정 일괄 재분류',
    'employee.create':'직원 등록','employee.module_access.update':'직원 업무 접근 변경','employee.notification_assignments.update':'직원 알림 담당 변경',
    'payroll.durunuri.support':'두루누리 지원 반영','hr.durunuri.eligibility_update':'두루누리 대상 수정','hr.insurance.save':'4대보험 신고 저장',
    'hr.insurance.pdf':'4대보험 서류 출력','hr.insurance.submitted':'4대보험 제출 기록','hr.extra_leave.grant':'추가 휴가 부여',
    'hr.employee.resign':'직원 퇴사 처리','hr.employee.delete_permanent':'직원 정보 영구 삭제',
    'employment_contract.create_draft':'근로계약 초안 생성','employment_contract.update_draft':'근로계약 초안 수정',
    'employment_contract.submit':'근로계약 전송','employment_contract.sign_employer':'근로계약 사용자 서명','employment_contract.sign_employee':'근로계약 근로자 서명',
    'site.home_settings.update':'홈페이지 설정 변경','site.home_design.update':'홈페이지 디자인 변경','site.home_settings.hero_cta.update':'메인 배너 버튼 변경',
    'site.power_plant.edit':'발전소 정보 수정','site.power_plant.monitor_visibility':'발전소 모니터 공개 변경',
    'site.legal_document.draft':'약관·규정 초안 저장','site.legal_document.publish':'약관·규정 게시','site.legal_document.update':'약관·규정 수정',
    'platform.power_monitor.update':'모니터링 설정 변경','platform.power_monitor.site_plant.update':'모니터링 발전소 정보 수정',
    'platform.power_monitor.visibility':'모니터 공개 변경','platform.power_monitor.integrated_link':'발전소 모니터 연결 변경',
    'coop.profile.save':'조합 기본정보 저장','coop.certificate.setup':'출자금 납입 안내·직인 설정','company_profile_corrected':'조합 기본정보 정정',
    'site_member.org_settings.update':'조합 설정 변경','erp.menu_order.update':'ERP 메뉴 순서 변경','permission.toggle':'업무 권한 변경',
    'platform.coop.modules.update':'조합 제공 업무 변경','platform.coop.admin_modules.update':'조합 관리 업무 변경','platform.coop.domain_route.upsert':'조합 도메인 저장',
    'platform.coop.domain_route.delete':'조합 도메인 삭제','platform.coop.primary_admin.update':'대표 관리자 변경','platform.coop.module_admin.update':'업무 관리자 변경',
    'platform.coop.admin.create':'조합 관리자 등록','platform.coop.active.update':'조합 운영 상태 변경','platform.repair_admin_permissions':'관리자 권한 정정',
    'platform.coop.create':'조합 등록','platform.create_coop':'조합 등록','sun_village.create_cooperative':'햇빛소득마을 조합 등록',
    'sun_village.village_managers.set':'햇빛소득마을 관리자 지정','sun_village.operator_onboarding.set':'햇빛소득마을 운영 설정',
    'sun_village.total_manager.grant':'햇빛소득마을 총괄 권한 부여','registry.resignation_output':'임원 사임 신고 서류 출력',
    'minutes.agenda_carry':'회의 안건 이월','minutes.not_held':'회의 미개최 기록','festival.income.create':'행사 수입 등록','festival.income.link':'행사 수입 연결',
    'festival.income.receive':'행사 수입 입금 반영',HUMANITIES_MANUAL_CONSENT_CONFIRMED:'인문학 교육 수기 동의 확인',
    'expo-2026-11.workspace.bulk-retire':'박람회 업무공간 일괄 종료',update:'정보 변경',VIEW:'플랫폼 조회',DOWNLOAD:'플랫폼 자료 다운로드'
  }));
  const AUDIT_ENTITY_LABELS = new Map(Object.entries({
    ref_approval:'전자결재',coop_members:'조합원',member_admin:'조합원 관리',member_signup:'가입 신청',member_application:'가입 신청',
    application_batch:'가입 신청',capital_ledger:'출자 원장',ac_journal:'회계 전표',accounting:'회계 전표',ref_employees:'직원',
    erp_employment_contracts:'근로계약',hr_insurance:'4대보험',durunuri_support:'두루누리',site_home_settings:'홈페이지 설정',
    site_legal_documents:'약관·규정',site_power_plant:'발전소',site_power_plants:'발전소',power_monitor_dashboard:'발전소 모니터',
    power_monitor_plant:'발전소 모니터',coop_officials:'임원·사임',coop_official_resignation_requests:'임원·사임',
    ref_company_info:'조합 기본정보',erp_role_permissions:'업무 권한',erp_menu_order:'ERP 메뉴',
    telegram_connect:'텔레그램',telegram_self_test:'텔레그램',coops:'조합 운영',coop_module:'조합 운영',coop_domain_route:'조합 운영',
    festival_income:'행사 수입',festival_cash_sale:'행사 현금 매출',coop_admin:'조합 관리자',coop_module_admin:'업무 관리자',
    meeting_packages:'회의자료',leave_adjustment:'휴가 조정',EDUCATION_ATTENDANCE:'교육 출석',coop:'조합',cooperative:'조합',
    fund_conversion:'자금 전환',site_partner_request:'단체 요청',erp_demo_workspaces:'ERP 체험 공간',
    sun_village_village_managers:'햇빛소득마을 관리자',sun_village_operator_onboarding:'햇빛소득마을 운영 설정',sun_village_total_managers:'햇빛소득마을 총괄 관리자',admin_logs:'플랫폼 운영'
  }));
  const areas = [
    ['approval','전자결재',/^(approval\.)/i,/^(ref_approval)$/i],
    ['member','조합원',/^(member\.|capital\.|dividend\.|points\.)/i,/^(coop_members|member_|application_batch|capital_ledger)/i],
    ['accounting','회계',/^(accounting\.|festival\.|BULK_RECLASS$)/i,/^(ac_journal|accounting|festival_|fund_conversion)/i],
    ['hr','인사·급여',/^(hr\.|employee\.|payroll\.|employment_contract\.)/i,/^(ref_employees|erp_employment_contracts|hr_insurance|durunuri_support|leave_adjustment)/i],
    ['site','홈페이지·발전소',/^(site\.|platform\.power_monitor\.)/i,/^(site_|power_monitor_)/i],
    ['officials','임원·등기',/^(officials\.|registry\.|minutes\.)/i,/^(coop_official|meeting_packages)/i],
    ['settings','권한·설정',/^(permission\.|platform\.|erp\.|site_member\.|coop\.|sun_village\.|company_profile_corrected$)/i,/^(coops?$|cooperative$|coop_(module|domain_route|admin)|ref_company_info|erp_(role_permissions|menu_order|demo_workspaces)|sun_village_|admin_logs$)/i],
    ['notifications','알림',/^(telegram[._]|notification[._]|.*_(?:ALERT|SMS)$)/i,/^(telegram_|notification_)/i]
  ];
  const verbLabels=new Map(Object.entries({create:'등록',insert:'등록',grant:'부여',approve:'승인',cancel:'취소',reject:'반려',
    update:'변경',edit:'수정',save:'저장',delete:'삭제',remove:'삭제',set:'설정',upsert:'저장',publish:'게시',
    view:'조회',list:'조회',print:'출력',output:'출력',submit:'제출',finish:'완료',complete:'완료',download:'다운로드',resign:'사임 처리'}));
  const tidy=value=>String(value??'').trim();
  function area(action,entity){
    const preferred=areas.find(([key,,re])=>key==='notifications'&&re.test(action));
    return preferred||areas.find(([, ,re])=>re.test(action))||areas.find(([, , ,re])=>re.test(entity));
  }
  function describeAction(value,entityValue){
    const action=tidy(value), entity=tidy(entityValue), group=area(action,entity), verb=verbLabels.get(action.split('.').at(-1).toLowerCase());
    if(!action)return '작업 코드 미기록';
    return AUDIT_ACTION_LABELS.get(action) || (/^officials\./i.test(action)&&/resign/i.test(action)?'임원 사임 처리':
      group?`${group[1]} ${verb||'작업'}`: /[가-힣]/.test(action)?action:'기타 작업');
  }
  function describeEntity(value,actionValue){
    const entity=tidy(value), group=area('',entity)||area(tidy(actionValue),entity);
    return !entity?'':AUDIT_ENTITY_LABELS.get(entity)||(/[가-힣]/.test(entity)?entity:group?`${group[1]} 대상`:'기타 대상');
  }
  function matches(row,group,hideSystem){
    const action=tidy(row.action),entity=tidy(row.entity_type);
    if(hideSystem&&(/^(TELEGRAM_DEBUG|TELEGRAM_SELF_TEST|SYSTEM_DEBUG)$/i.test(action)||entity==='telegram_self_test'))return false;
    return !group||area(action,entity)?.[0]===group;
  }
  window.ErpAuditLabels=Object.freeze({describeAction,describeEntity,matches,areas:areas.map(([key,label])=>Object.freeze([key,label]))});
})();
