/* Workflow help 2.0.0. Contextual explanations only; business behavior is unchanged. */
(function(root){
 'use strict';
 if(root.CoopWorkflowHelp)return;
 const doc=root.document,KEY='coop_workflow_help_visible_v1',CLASS='coop-workflow-help',seen=new WeakMap();
 const pages={
  "admin_employee": [
    "직원 관리",
    "직원 등록, 근로계약, 급여 계산, 휴가·연차를 관리합니다.\n순서: 직원 등록 → 근로계약 확정 → 급여 계산 → 전자결재(급여대장 불러오기)로 지급을 올리세요. 메뉴 접근 권한은 '권한 관리'에서 따로 줍니다."
  ],
  "village_company_info": [
    "조합 기본 설정",
    "조합 법인정보, 로고·직인, 출자 기준, 출자금 입금 계좌를 설정합니다.\n여기서 넣은 직인·법인정보가 출자증서·재직증명서·공문에 자동으로 들어갑니다."
  ],
  "accounting": [
    "회계 관리",
    "전자결재로 올린 지출과 조합원 입금은 '결재·입금 가져오기'에서 먼저 처리하세요. ('수입·지출 입력'에 또 넣으면 중복됩니다.) 배당·포인트 지급 완료 시 출금 전표도 자동 생성되므로 '수입·지출 입력'에 따로 넣지 마세요.\n카드대금 출금·캐시백·이체는 '업무별 입력·카드 환급'을 쓰고, 원천세·부가세·결산은 '신고·결산 매뉴얼' 탭을 따라가면 됩니다."
  ],
  "approval": [
    "전자결재",
    "결재 구분부터 고르면 휴가·지출·급여·공문·회의 소집에 맞는 양식이 열립니다.\n승인이 끝나면 휴가는 연차·전사 일정에 자동 반영되고, 지출은 회계 '결재·입금 가져오기'로 넘어갑니다.\n포인트 정산은 '지출결의 → 포인트 정산'에서 확정 배치를 불러와 올릴 수 있습니다."
  ],
  "mypage": [
    "마이페이지",
    "직원 본인의 연차·급여명세서·근로계약서·재직증명서를 확인하는 곳입니다. (조합원 출자금은 홈페이지 '내 정보'에서 봅니다.)\n전사 일정 탭에서 캘린더 자동 구독을 켜 두면 회의·휴가 일정이 내 폰·PC 캘린더에 자동 반영됩니다."
  ],
  "employment_contracts": [
    "근로계약서",
    "ERP에서 전자서명을 받을 계약은 직접 작성, 이미 종이로 서명한 계약은 외부 원본 등록을 선택하세요.\n계약이 확정되면 적용일부터 급여·연차 계산 기준으로 자동 쓰입니다."
  ],
  "hr_insurance": [
    "4대보험 서류",
    "직원 입사(취득)·퇴사(상실) 신고용 공식 서식을 만들어 출력하는 화면입니다.\n출력한 서식을 건강보험·국민연금 등 기관 포털에 제출하면 끝납니다."
  ],
  "governance": [
    "회의·문서",
    "새 회의를 준비한다면 '회의 꾸러미'부터 만드세요. 안건·자료집·소집 공문·의사록이 한 묶음으로 이어집니다.\n처음이시라면 화면 안의 '회의 업무 가이드'를 누르면 단계별 캡처와 함께 바로 따라 할 수 있습니다."
  ],
  "meeting_workspace": [
    "회의 꾸러미",
    "한 회의의 일정·안건·자료집·감사보고서·의사록을 순서대로 준비합니다.\n참석자에게 보여 줄 설명은 '자료집 메모'에, 내부 준비 내용은 '비공개 준비 메모'에 나눠 적으세요."
  ],
  "admin_minutes": [
    "의사록·자료집 관리",
    "회의가 끝난 뒤 실제 의사록을 작성하고 전자서명을 진행합니다.\n저장만 하면 서명이 안 갑니다. 목록에서 '서명 개시'를 눌러야 요청이 가고, 전원 서명 후 '마감하기 → 공개하기' 순으로 끝냅니다."
  ],
  "minutes_view": [
    "문서함",
    "공개된 공지·정관·회의 자료집·의사록을 찾아 읽고 첨부를 내려받는 곳입니다.\n문서별 열람 범위(공개·조합원·임원)에 따라 내 계정에 허용된 문서만 보입니다."
  ],
  "officials_admin": [
    "임원·위원회 관리",
    "이사장·이사·감사·대의원 등 직책과 임기, 등기 여부를 관리합니다.\n선거로 뽑힌 당선인은 '선거 당선자 불러오기'로 바로 등록할 수 있습니다."
  ],
  "officials_signature_admin": [
    "임원 서명 이미지 관리",
    "임원·대의원이 의사록 전자서명에 쓸 서명 이미지를 등록·교체합니다.\n여기에 올려 두면 전자서명 화면에서 본인이 클릭 한 번으로 서명할 수 있습니다."
  ],
  "participation": [
    "교육·행사 관리",
    "교육·행사 등록부터 신청자 관리, 당일 출석 체크, 사후 자료·사진 정리까지 한곳에서 합니다.\n내용 확인은 '상세 보기', 출석 변경은 '확인·수정'으로 들어가세요."
  ],
  "participation_analytics": [
    "조합원 참여 현황",
    "교육·회의·퀴즈·투표에 조합원이 얼마나 참여했는지 기간별로 비교합니다.\n연인원(참여 횟수)은 한 사람이 여러 번 참여한 횟수를 다 더한 값이고, 실인원은 중복을 뺀 사람 수입니다."
  ],
  "vote_hub": [
    "선거·투표 관리",
    "임원·대의원을 뽑을 때는 '선거 관리', 안건 의견·설문을 모을 때는 '일반 투표'를 선택하세요."
  ],
  "admin": [
    "선거 관리",
    "선거구·후보·선거인 명부 준비 → 후보 확정 → 투표 → 개표 → 당선 공포 순서로 진행합니다.\n개표가 끝나도 '당선 공포'를 눌러야 결과가 확정·공개됩니다."
  ],
  "admin_setup": [
    "선거 설정",
    "선거 일정·당선인 임기·선거구별 선출 정원을 설정합니다.\n정기선거·결선·보궐에 따라 임기 계산이 다르니 선거 유형부터 먼저 고르세요."
  ],
  "poll_admin": [
    "일반 투표 관리",
    "선택한 투표의 참여 현황과 결과를 확인합니다.\n결과를 참여자에게 보여 줄지 관리자만 볼지 공개 설정을 확인하세요."
  ],
  "poll_setup": [
    "일반 투표 설정",
    "질문·선택지·투표 기간을 만듭니다.\n하나만 고르는 투표는 최소·최대 선택 수를 1로, 복수 선택은 허용할 개수로 넣으세요."
  ],
  "quiz_admin": [
    "퀴즈 관리",
    "조합원 참여용 퀴즈의 문제·선택지·정답·해설을 등록합니다.\n선택지 순서를 바꾸거나 삭제하면 정답 표시가 그대로 맞는지 한 번 확인하세요."
  ],
  "festival_receipts": [
    "현금매출·재고·영수증",
    "행사·축제 현장의 판매 매출, 쿠폰 정산, 현금영수증, 물품 입출고 재고를 관리합니다.\n무료 증정·불량 폐기·실사 조정은 판매와 구분해 입력해야 매출과 재고가 안 꼬입니다."
  ],
  "service_contracts": [
    "이용계약·청구서",
    "내부 초안 → 상대 검토 요청 → 내부 결재 → 대표자 서명 순서로 계약을 진행합니다.\n청구서를 발행한 뒤 통장에 돈이 들어오면 납부 완료로 체크해 주세요."
  ],
  "permissions": [
    "권한 관리",
    "직원별로 어느 ERP 메뉴를 쓸 수 있는지 정합니다.\n조합 전체 관리자가 역할/직급별 기본 권한을 잡아 두고, 예외 직원만 '사용' 또는 '사용 안 함'으로 바꾼 뒤 저장하면 적용됩니다."
  ],
  "initial_setup": [
    "조합 초기 설정",
    "새 조합 오픈 때 홈페이지·기본정보·출자 기준을 세팅하도록 최대 30일간 한시 권한을 주는 화면입니다.\n세팅이 끝나면 '초기 설정 완료'를 누르세요. 권한이 만료돼도 입력해 둔 자료는 그대로 남습니다."
  ],
  "audit_logs": [
    "감사 로그",
    "누가 언제 어떤 중요 작업을 처리했는지 추적합니다.\n기간부터 좁힌 뒤 업무 종류나 담당자로 검색하면 빨리 찾습니다."
  ],
  "power_monitor_admin": [
    "발전소 모니터링",
    "발전소별 데이터 수집 연결과 홈페이지 공개 여부를 관리합니다.\n'미연결'·'조회 실패'는 발전량이 0이라는 뜻이 아니라 수집 연동 확인이 필요하다는 뜻입니다."
  ],
  "village_energy_monthly": [
    "발전·정산 현황",
    "발전소별 월간 발전량과 전력판매 정산 내역을 기록·비교합니다.\n발전한 달과 정산금이 통장에 들어온 달이 다를 수 있으니 정산 기준월을 맞춰 보세요."
  ],
  "sun_income_village": [
    "햇빛소득마을",
    "여러 마을조합의 운영 현황을 한곳에서 모아 봅니다.\n입력하거나 조회하기 전에 상단에서 현재 선택된 마을이 맞는지 먼저 확인하세요."
  ],
  "platform_admin": [
    "통합 관리자",
    "새 조합을 만들고 사용할 기능 모듈을 켜고 끄는 플랫폼 운영 화면입니다.\n여기서 조합 기능을 켠 뒤, 각 조합의 '권한 관리'에서 직원별 사용 권한을 주어야 메뉴가 보입니다."
  ],
  "proposal_builder": [
    "제안서 만들기",
    "대상지·설치 용량·사업비·판매단가를 넣으면 18쪽 사업 제안서를 자동 생성해 PDF로 저장합니다."
  ],
  "ai_connect": [
    "AI 연결",
    "승인한 조합·분야의 자료를 AI 도구에서 안전하게 조회하도록 연결합니다.\n실제 저장·결재·승인은 기존 ERP 화면에서 처리하고, 안 쓰는 연결은 바로 해제하세요."
  ],
  "membermanage": [
    "내 정보와 조합원 활동",
    "상단에서 현재 프로필(나·자녀·단체)을 먼저 확인하세요. 선택한 명의의 출자금과 신청 내역이 표시됩니다.\n추가 출자·감자·탈퇴는 '업무 신청'에서, 출자증서·조합원 확인서는 '증명서 발급'에서 바로 인쇄·PDF 저장할 수 있습니다."
  ]
};
 const memberModes={
  "조합원 관리": [
    "조합원 관리",
    "조합원 명부, 가입·탈퇴 신청, 출자금 입금 매칭과 환급을 처리하는 곳입니다.\n순서: 가입 신청 확인 → 입금 매칭 → 승인 완료되면 조합원이 출자증서를 바로 뽑을 수 있습니다.\n포인트 정산은 '정산 확정 → 지출결의 → 회계 확정(지급 준비) → 실제 입금 일괄 지급 완료' 순서로 처리합니다."
  ],
  "홈페이지 관리": [
    "홈페이지 관리",
    "방문자에게 보이는 메인 배너·조합 소개·소식·FAQ·가입 약관을 편집합니다.\n배너·소개는 저장하면 바로 반영되지만, 가입 안내·약관은 '등록·적용'까지 눌러야 홈페이지에 바뀝니다."
  ]
};
 const fields={
  "inputDesc": "나중에 통장과 맞춰 볼 때 찾는 메모입니다. [상대방/행사명] + [내용]으로 적으세요. (예: 정기총회 다과 구입 - OO마트)",
  "inputAmount": "영수증·통장에 찍힌 총 결제 금액(부가세 포함 합계)을 넣으세요. 공급가액과 부가세는 아래 체크에 따라 자동 분리됩니다.",
  "vatCheck": "영수증이나 세금계산서에 부가세(10%)가 붙어 있으면 체크, 면세·간이영수증·인건비·출자금처럼 부가세가 없으면 해제하세요.",
  "projectSelect": "특정 사업·행사의 수입과 지출만 따로 모아 보고 싶을 때 고릅니다. 일반 운영비라면 비워 두셔도 됩니다.",
  "advModeToggle": "차변·대변 계정을 직접 골라 넣고 싶을 때만 켜세요. 일반 지출·수입은 끈 상태가 훨씬 빠르고 실수가 적습니다.",
  "cardManageAlias": "전표 입력할 때 고르기 쉬운 이름을 붙이세요. (예: 사무국 법인카드-1234)",
  "cardManagePaymentDay": "통장에서 카드대금이 빠져나가는 날입니다. 카드 사용은 ‘비용’, 결제일 통장 출금은 ‘업무별 입력’에서 카드대금 결제로 나눠 넣습니다.",
  "cashbackCardSelect": "캐시백이 입금된 법인카드를 고르면 해당 카드의 환급 수입으로 정리됩니다.",
  "prepayUseMonth": "돈은 먼저 냈지만 실제 비용으로 잡을 달을 고르세요. (예: 12월에 낸 내년 1월 임대료 → 1월)",
  "receivableUseMonth": "돈은 나중에 받지만 실제 매출·수익이 생긴 달을 고르세요. (예: 12월 발전 정산금을 1월에 받음 → 12월)",
  "closingTaxBase": "결산 참고용 법인세 모의 계산에 넣을 과세표준 금액입니다. 모르면 비워 두셔도 결산보고서 생성엔 지장 없습니다.",
  "approvalQuickTypes": "올릴 문서 종류를 먼저 고르세요. 휴가·지출·공문·회의 소집에 맞는 입력 칸이 자동으로 열립니다.",
  "chkProxy": "다른 직원 이름으로 대신 결재를 올릴 때만 체크하세요. 체크 후 실제 대상자를 꼭 고르세요.",
  "expensePrepaidDate": "결재 전에 돈을 이미 먼저 썼다면 실제로 결제한 날짜를 넣으세요. (오늘 날짜 아님)",
  "inventoryPurchaseEnabled": "사무용품 같은 소모품이 아니라 판매·행사 재고로 수량을 셀 물품을 살 때만 체크하세요.",
  "noticeUsage": "내부 게시는 홈페이지·문서함 공지용, 외부 발송은 PDF로 뽑아 외부 기관에 보내는 공문용입니다.",
  "insuranceBillingMonth": "고지서가 나온 달이 아니라 어느 달 월급에 대한 보험료인지(귀속월)를 고르세요.",
  "withholdingPaymentConfirmed": "급여 결재가 승인된 것만이 아니라 실제로 직원 통장에 월급을 보낸 뒤 체크하세요.",
  "newRole": "직원의 기본 역할입니다. '권한 관리'에서 정해 둔 역할별 기본 메뉴 권한이 자동으로 따라옵니다.",
  "newAuthLevel": "전자결재 결재선 순서를 정하는 숫자입니다. 메뉴를 열고 닫는 '업무 권한'과는 별개입니다.",
  "viewAuthLevel": "전자결재 결재선 순서를 정하는 숫자입니다. 메뉴를 열고 닫는 '업무 권한'과는 별개입니다.",
  "salaryMonth": "월급을 준 날이 아니라 일한 달을 고르세요. (예: 3월 일한 월급을 4월 5일에 줘도 귀속월은 3월)",
  "payTotalFixed": "매달 고정으로 주는 급여 합계입니다. 식대 등 수당을 넣으면 기본급이 자동으로 맞춰집니다. 상여금은 아래 별도 칸에 넣으세요.",
  "payBasic": "매달 고정으로 주는 급여 합계입니다. 식대 등 수당을 넣으면 기본급이 자동으로 맞춰집니다. 상여금은 아래 별도 칸에 넣으세요.",
  "salaryContractPaidUnits": "이번 달에 돈을 줄 시간(또는 일수)을 넣으세요. 계약 시급·일급에 이 값을 곱해 급여를 계산합니다.",
  "workHours": "급여대장에 기록할 이번 달 실제 일한 시간입니다. (위 지급 시간/일수와 다를 수 있음)",
  "salaryContractReviewed": "월 중간에 계약이 바뀐 직원이라면 기간별 계산 금액이 맞는지 보고 체크하세요.",
  "salaryTaxFamilyCount": "근로소득 간이세액표 계산 기준입니다. 직원이 신청한 부양가족 수(본인 포함)와 비율(80%·100%·120%)을 선택하세요.",
  "salaryTaxWithholdingRate": "근로소득 간이세액표 계산 기준입니다. 직원이 신청한 부양가족 수(본인 포함)와 비율(80%·100%·120%)을 선택하세요.",
  "extraLeaveWorkHours": "추가 근로시간을 넣는다고 휴가가 자동 지급되지 않습니다. 실제로 줄 휴가시간을 아래 칸에 직접 입력하세요.",
  "extraLeaveGrantHours": "추가 근로시간을 넣는다고 휴가가 자동 지급되지 않습니다. 실제로 줄 휴가시간을 아래 칸에 직접 입력하세요.",
  "extraLeaveReason": "언제 무슨 일로 대체휴가를 줬는지 남기는 메모입니다. (예: 5/10 정기총회 주말 근무 대체)",
  "payrollImportFile": "직원 여러 명의 월급을 한 번에 올립니다. 업로드 후 미리보기에서 빨간 오류 행만 정리하고 저장하세요.",
  "uploadEffectiveDate": "확정 계약 조건을 적용하기 시작하는 날짜입니다. 서명일과 다르면 실제 적용일을 적으세요.",
  "uploadFile": "이미 양쪽이 서명한 외부 계약서 원본을 올립니다. 급여·근로시간 조건도 원본대로 입력해야 다음 급여 계산에 쓰입니다.",
  "member-capital-unit": "정관에 적힌 1좌당 금액입니다. (예: 1좌 10,000원) 출자증서의 좌수 계산에 바로 쓰입니다.",
  "set_memberShareUnitAmount": "정관에 적힌 1좌당 금액입니다. (예: 1좌 10,000원) 출자증서의 좌수 계산에 바로 쓰입니다.",
  "member-capital-minimum": "조합원이 가입할 때 최소한 내야 하는 금액입니다. (예: 1좌 1만원이지만 최소 5좌 가입이면 50,000원)",
  "create-member-type": "개인인지 법인·단체인지 고릅니다. 단체라면 대표자 개인 이름과 단체명을 각각 적으세요.",
  "create-status": "출자금 입금까지 확인됐으면 정조합원, 아직 확인 전이면 비워 두고 나중에 바꿀 수 있습니다.",
  "create-member-id": "기존에 쓰던 번호가 있으면 넣고, 새 조합원이면 비워 두세요. 동명이인 구분에 쓰입니다.",
  "member-import-file": "개인·단체를 한 파일에 같이 넣어 올릴 수 있습니다. 업로드 미리보기에서 빨간 오류 행만 정리한 뒤 등록하세요.",
  "md-bank-account": "다른 정보만 고칠 때는 비워 두고 저장하면 기존 값이 그대로 유지됩니다. 바꿀 때만 새로 넣으세요.",
  "md-email": "다른 정보만 고칠 때는 비워 두고 저장하면 기존 값이 그대로 유지됩니다. 바꿀 때만 새로 넣으세요.",
  "md-preferred-name": "활동 화면에서 본명 앞이나 뒤에 함께 보여 줄 별칭입니다. 입금·증명서에는 본명이 그대로 쓰입니다.",
  "md-preferred-name-position": "활동 화면에서 본명 앞이나 뒤에 함께 보여 줄 별칭입니다. 입금·증명서에는 본명이 그대로 쓰입니다.",
  "fund-journal-status": "이 출자금·후원금이 회계 전표에 반영됐는지 표시합니다. 이미 반영된 건은 회계에 또 넣지 마세요.",
  "withdrawalDecisionAmount": "총회 의결로 확정된 실제 돌려줄 금액과 산정 메모, 그리고 통장에서 실제로 송금한 날짜를 입력하세요.",
  "withdrawalDecisionCalculationNote": "총회 의결로 확정된 실제 돌려줄 금액과 산정 메모, 그리고 통장에서 실제로 송금한 날짜를 입력하세요.",
  "withdrawalPaymentDate": "총회 의결로 확정된 실제 돌려줄 금액과 산정 메모, 그리고 통장에서 실제로 송금한 날짜를 입력하세요.",
  "issue-cutoff-date": "특정 과거 날짜 기준의 출자금을 뽑고 싶을 때 기준일을 바꿉니다. 평소엔 오늘 날짜 그대로 두세요.",
  "issue-manual-amount": "특정 과거 날짜 기준의 출자금을 뽑고 싶을 때 기준일을 바꿉니다. 평소엔 오늘 날짜 그대로 두세요.",
  "dividendCalculationMethod": "이번 회차 출자배당을 계산할 기준과 규약 근거를 남깁니다.",
  "dividendCalculationRule": "이번 회차 출자배당을 계산할 기준과 규약 근거를 남깁니다.",
  "documentNotes": "자료집 메모는 참석자에게 배포되는 문서에 들어가고, 비공개 준비 메모는 실무자 화면에만 남습니다.",
  "privateNotes": "자료집 메모는 참석자에게 배포되는 문서에 들어가고, 비공개 준비 메모는 실무자 화면에만 남습니다.",
  "material-visibility": "공개로 두면 로그인 안 한 외부 방문자도 볼 수 있습니다. 내부 문서라면 조합원이나 임원으로 제한하세요.",
  "doc-access-scope": "공개로 두면 로그인 안 한 외부 방문자도 볼 수 있습니다. 내부 문서라면 조합원이나 임원으로 제한하세요.",
  "notice-public": "공개로 두면 로그인 안 한 외부 방문자도 볼 수 있습니다. 내부 문서라면 조합원이나 임원으로 제한하세요.",
  "signer-list": "임원 전체가 아니라 이 회의에 실제로 참석한 이사·기명날인인만 체크하세요.",
  "officialIsRegistered": "선임됐더라도 법원 등기가 끝나야 등기 완료로 체크합니다. 임기 종료일을 넣어 두면 만료 예정 알림을 받을 수 있습니다.",
  "officialTermEnd": "선임됐더라도 법원 등기가 끝나야 등기 완료로 체크합니다. 임기 종료일을 넣어 두면 만료 예정 알림을 받을 수 있습니다.",
  "dist-quota": "후보자 수가 아니라 이 선거구에서 뽑을 인원수를 넣으세요. (예: 3명 선출이면 3)",
  "pollMinChoices": "한 가지만 고르게 하려면 둘 다 1, 최대 3개까지 복수 선택이면 최소 1 · 최대 3으로 넣으세요.",
  "pollMaxChoices": "한 가지만 고르게 하려면 둘 다 1, 최대 3개까지 복수 선택이면 최소 1 · 최대 3으로 넣으세요.",
  "doc-date": "수정 후 '초안 저장'만 하면 홈페이지에 안 바뀝니다. 시행일을 적고 '등록·적용'을 눌러야 실제 가입 화면에 반영됩니다.",
  "doc-current": "수정 후 '초안 저장'만 하면 홈페이지에 안 바뀝니다. 시행일을 적고 '등록·적용'을 눌러야 실제 가입 화면에 반영됩니다.",
  "activity-history-milestone": "조합의 큰 이정표 소식이라면 체크해 홈페이지 연혁에도 같이 띄웁니다. 연혁 제목은 짧게 따로 적을 수 있습니다.",
  "activity-history-title": "조합의 큰 이정표 소식이라면 체크해 홈페이지 연혁에도 같이 띄웁니다. 연혁 제목은 짧게 따로 적을 수 있습니다.",
  "site-certification-featured": "체크하면 인증 목록뿐 아니라 홈페이지 메인 배너에도 대표 인증으로 함께 표시됩니다.",
  "ptLogoFile": "가로형 600×300px(최소 300×150px)을 권장합니다. 투명 배경이 필요하면 PNG로 올리세요.",
  "pt-member-id": "함께하는 단체를 이미 등록된 단체 조합원 정보와 연결합니다.",
  "publicToggle": "공개를 켜면 홈페이지 실시간 발전 현황에 뜹니다. 지분 참여 발전소라면 조합 몫 계산 기준을 맞춰 선택하세요.",
  "plant-generation-calc-method": "공개를 켜면 홈페이지 실시간 발전 현황에 뜹니다. 지분 참여 발전소라면 조합 몫 계산 기준을 맞춰 선택하세요.",
  "expandedKw": "새로 설치할 용량(kW)과 하루 평균 발전시간(보통 3.2~3.8시간)을 넣으면 예상 발전량과 수익이 자동 계산됩니다.",
  "sunHours": "새로 설치할 용량(kW)과 하루 평균 발전시간(보통 3.2~3.8시간)을 넣으면 예상 발전량과 수익이 자동 계산됩니다.",
  "myMemberId": "직원 계정과 본인 조합원 정보를 연결하는 조합원번호입니다. (직원번호와 다름)",
  "humanitiesTelegramRecipient": "교육 참가자가 아니라 운영 알림을 받을 담당자를 고릅니다.",
  "profileBankLabel": "배당이나 출자금 반환을 받을 본인(자녀는 자녀 본인) 계좌입니다. 다른 정보만 바꿀 땐 비워 두면 기존 계좌가 유지됩니다.",
  "childBankLabel": "배당이나 출자금 반환을 받을 본인(자녀는 자녀 본인) 계좌입니다. 다른 정보만 바꿀 땐 비워 두면 기존 계좌가 유지됩니다.",
  "exAmount": "기존 출자금 합계가 아니라 이번에 새로 더 낼 금액만 적으세요.",
  "redAmount": "출자금 중 줄여서 돌려받을 금액을 적으세요.",
  "wdReason": "탈퇴 신청은 로그인한 본인(개인) 프로필에서만 가능합니다. 자녀·단체 탈퇴는 조합 사무국에 문의해 주세요.",
  "newFamId": "자녀에게 부여되는 별도 조합원번호·이메일(없으면 비움)·출자 약정 금액입니다.",
  "newFamEmail": "자녀에게 부여되는 별도 조합원번호·이메일(없으면 비움)·출자 약정 금액입니다.",
  "newFamCapital": "자녀에게 부여되는 별도 조합원번호·이메일(없으면 비움)·출자 약정 금액입니다."
};
 const contracts={
  "effectiveDate": "계약을 언제부터 적용할지 정하는 날짜입니다. 작성일과 다를 수 있습니다.",
  "contractStart": "근로를 시작하는 날입니다. 근로조건 변경합의서의 적용일과 구분하세요.",
  "parentContract": "변경할 조건이 들어 있는 확정 계약을 고르면 기존 조건을 불러옵니다.",
  "workScheduleType": "일정한 시각에 일하면 정해진 시각을, 날짜마다 달라지면 근무·휴게시간을 정하는 방법을 적으세요.",
  "breakStart": "휴게는 근로 도중에 둡니다. 4시간 근로에는 30분 이상, 8시간에는 1시간 이상입니다.",
  "dailyWorkHours": "휴게시간을 뺀 하루 약정 근로시간입니다. 일급을 시급으로 환산할 때 사용합니다.",
  "wageBasis": "월급·연봉은 매월 지급하는 임금 항목의 합계로 비교합니다. 명절 상여, 실비, 연장근로수당은 최저임금 비교에 넣지 않습니다.",
  "monthlyOtherFixedAllowance": "매월 정기적으로 지급하는 임금만 적으세요. 실비 변상과 연장근로수당은 여기에 넣지 않습니다.",
  "payDay": "매월 정해진 급여일을 적으세요. 휴일이면 전날 지급하는 등 별도 약속이 있으면 함께 쓰세요.",
  "annualLeave": "4주 평균 주 소정근로 15시간 미만에는 법정 연차 규정이 적용되지 않습니다. 약정한 별도 휴가는 적을 수 있습니다.",
  "uploadSourceFile": "이미 양쪽이 서명한 원본을 올립니다. 새 서명이 필요하면 ERP에서 직접 작성하세요."
};
 const jokes={
  "writeTitle": [
    "정말로 제목을 넣는 칸입니다. 설마 여기까지 눌러보실 줄은 몰랐습니다. 어그로보다는 내용 요약이 좋습니다.",
    "방금 잘못 누르신 거죠? 진짜로 그냥 제목 쓰는 곳 맞습니다.",
    "세 번째 확인 중이시네요. 여기에 숨겨진 비밀 기능은 없고 정말 제목 칸입니다."
  ],
  "writeContent": [
    "하고 싶은 말씀을 자유롭게 적어 주세요. 엔터만 치고 올리시면 아무도 뜻을 못 알아듣습니다.",
    "맞아요, 그 본문 쓰는 칸입니다. 너무 고민하지 마시고 편하게 쓰세요.",
    "여기 계속 누르실 시간에 한 줄만 쓰셔도 벌써 반은 끝났습니다."
  ],
  "faq-question": [
    "사람들이 자꾸 물어보는 질문을 적으세요. 똑같은 전화 10통 받기 전에 여기 한 줄 써 두면 평화가 옵니다.",
    "진짜로 자주 오는 질문을 적는 곳입니다. 아무도 안 궁금한 질문은 안 쓰셔도 됩니다.",
    "팁: 어제 전화로 똑같이 두 번 설명하신 그 내용, 바로 그거 적으세요."
  ],
  "faq-answer": [
    "위 질문의 정답입니다. 여기에 ‘전화 주세요’라고만 적으시면 FAQ를 만든 의미가 사라집니다.",
    "네, 답 쓰는 칸 맞습니다. 방문자가 읽고 바로 해결할 수 있게 적어 주세요.",
    "답변이 길어질 것 같으면 핵심 결론부터 첫 줄에 적으면 훨씬 잘 읽힙니다."
  ],
  "ptName": [
    "함께하는 단체의 이름입니다. 혹시 몰라 말씀드리는데 우리 조합 이름 말고 그쪽 단체 이름입니다.",
    "정말 그 단체 이름만 적으시면 됩니다. 줄임말보다 정식 이름이 보기 좋습니다.",
    "단체 이름을 또 확인하러 오셨네요. 오타만 없게 적어 주세요."
  ],
  "ptDesc": [
    "그 단체가 무슨 일을 하는 곳인지 짧게 소개해 주세요. 너무 칭찬만 길게 쓰시면 홍보대사처럼 보입니다.",
    "한두 줄이면 충분합니다. 논문처럼 길게 쓰시면 아무도 끝까지 안 읽습니다.",
    "그냥 ‘OO 분야에서 함께 활동하는 단체입니다’ 정도로 깔끔하게 적으세요."
  ],
  "ptLink": [
    "눌렀을 때 이동할 홈페이지 주소입니다. 오타가 나면 방문자가 404 우주로 떠납니다.",
    "브라우저 주소창에서 그대로 복사해 붙여 넣는 게 제일 안전합니다.",
    "주소 넣으신 뒤 실제로 열리는지 한 번만 눌러 보시면 우주 미아를 막을 수 있습니다."
  ],
  "site-home-contact-phone": [
    "방문자가 전화를 걸 번호입니다. 담당자 개인 번호 말고 사무국 번호를 넣으세요. 퇴근은 소중합니다.",
    "다시 말씀드리지만 개인 번호 넣으시면 주말에도 전화 옵니다. 진심으로 말립니다.",
    "그래도 개인 번호를 넣으시겠다면… 용기에 박수를 보냅니다."
  ],
  "site-home-contact-email": [
    "문의 메일을 받을 주소입니다. 비밀번호 잊어버린 옛날 메일 말고, 실제로 열어 보는 주소를 넣으세요.",
    "안 열어 보는 메일을 적어 두시면 문의하신 분이 하염없이 기다립니다.",
    "오타 한 글자만 틀려도 엉뚱한 사람에게 메일이 갑니다. 골뱅이(@) 뒤까지 확인하세요."
  ],
  "md-memo": [
    "우리끼리만 보는 메모입니다. 조합원에게는 안 보이지만, 나중에 다른 직원이 봐도 민망하지 않게 적으세요.",
    "다시 알려 드리지만 다른 직원들도 다 읽을 수 있습니다. 속마음 일기장은 아닙니다.",
    "상담 날짜와 핵심 내용만 짧게 남겨 두시면 다음 담당자가 감동합니다."
  ],
  "myAccount": [
    "월급이 들어올 소중한 계좌입니다. 여기서만큼은 오타를 내시면 정말 슬퍼집니다. 두 번 확인하세요.",
    "진짜로 본인 계좌 맞는지 끝자리까지 꼭 확인하세요. 딴 사람 통장으로 가면 못 돌려받습니다.",
    "확인 또 확인. 월급날 웃으려면 지금 3초만 집중하세요."
  ],
  "newFamName": [
    "가입시킬 자녀의 이름입니다. 집에서 부르는 애칭 말고 주민등록상 본명으로 적으세요.",
    "진짜로 아이 이름 적는 칸입니다. 부모님 이름 적으시면 안 됩니다.",
    "형제·자매가 여러 명이면 한 명씩 따로 등록해 주세요."
  ],
  "displayOrder": [
    "숫자가 작을수록 위에 보입니다. 1등이 먼저 나오는 건 세상 어디나 같습니다.",
    "1, 2, 3 대신 10, 20, 30으로 넣으면 나중에 중간에 끼워 넣기 편합니다. 이건 진짜 꿀팁입니다.",
    "같은 숫자를 넣으면 누가 먼저 나올지 눈치 게임을 하게 됩니다."
  ],
  "refreshSelect": [
    "화면을 몇 분마다 새로고침할지 고릅니다. 1분마다 새로고침해도 해가 더 빨리 뜨지는 않습니다.",
    "아직도 누르고 계신가요? 구름도 새로고침으로는 안 걷힙니다.",
    "전기 많이 나오길 바라는 마음은 알지만, 5분이나 10분이면 충분합니다."
  ],
  "explanationInput": [
    "왜 이게 정답인지 알려 주는 칸입니다. ‘그냥 이게 맞습니다’라고 적으시면 조합원들이 억울해합니다.",
    "틀린 사람이 읽고 ‘아 그렇구나!’ 할 수 있게 한두 줄만 적어 주세요.",
    "정답 문구를 그대로 복사해 넣지 마시고 이유를 살짝 덧붙여 주세요."
  ]
};
 const removed=new Set(["dashboardPeriod","profilePhoneLabel","newFamRelSelect","site-home-hero-subtitle","site-home-impact-title","site-home-impact-description","site-home-impact-visible","site-home-contact-name","site-home-contact-role","site-home-contact-address","doc-version","doc-revision-summary","activity-visible","faq-visible","site-certification-visible","site-certification-public-url","dn-method","fund-method","sourceNumber","sourceAsOfInput","siteProposalNote","salePriceWon"]);
 const topics=[
  [/적요/,"나중에 통장과 맞춰 볼 때 찾는 메모입니다. [상대방/행사명] + [내용]으로 적으세요. (예: 정기총회 다과 구입 - OO마트)"],
  [/부가세.*포함|부가세포함/,"영수증이나 세금계산서에 부가세(10%)가 붙어 있으면 체크, 면세·간이영수증·인건비·출자금처럼 부가세가 없으면 해제하세요."],
  [/공문 용도/,"내부 게시는 홈페이지·문서함 공지용, 외부 발송은 PDF로 뽑아 외부 기관에 보내는 공문용입니다."],
  [/귀속월/,"월급을 준 날이 아니라 일한 달을 고르세요. (예: 3월 일한 월급을 4월 5일에 줘도 귀속월은 3월)"],
  [/출자\s*1좌|1좌 금액/,"정관에 적힌 1좌당 금액입니다. (예: 1좌 10,000원) 출자증서의 좌수 계산에 바로 쓰입니다."],
  [/최소 출자금|최소출자금/,"조합원이 가입할 때 최소한 내야 하는 금액입니다. (예: 1좌 1만원이지만 최소 5좌 가입이면 50,000원)"],
  [/공개 범위|열람 범위|홈페이지에 공개/,"공개로 두면 로그인 안 한 외부 방문자도 볼 수 있습니다. 내부 문서라면 조합원이나 임원으로 제한하세요."],
  [/기본 권한|전체 관리자|개별.*권한|업무 권한/,"'기본 권한 따름'은 역할/직급 공통 기준을 따르고, '사용'·'사용 안 함'은 이 직원만 예외로 켜거나 끕니다. 바꾼 뒤 아래 저장을 눌러야 적용됩니다."],
  [/납입기한|납입 기한|계산 기준일/,"가입 신청 후 며칠 안에 출자금을 내야 하는지 정합니다. 0은 기한 없음, 비워 두면 미설정입니다. 바꾼 기준은 새 신청부터 적용됩니다."],
  [/초기 설정/,"새 조합 세팅을 위해 최대 30일간 부여하는 한시 권한입니다. 끝나면 '초기 설정 완료'를 누르세요."],
  [/직인/,"증명서·공문에 자동으로 찍히는 조합 직인입니다."],
  [/파비콘/,"브라우저 탭에 뜨는 작은 아이콘입니다. 글자 없는 512×512 정사각형 이미지를 권장합니다."],
  [/가로형 로고|문서.*로고|조합 로고/,"ERP 로그인 화면과 증명서·문서 상단에 쓰이는 조합 로고입니다."],
  [/전일제|시간제|1일.*근로시간|주당.*근로시간/,"연차 계산 기준입니다. 하루 4시간 계약 직원은 전일 휴가 4시간, 반차 2시간으로 차감됩니다."],
  [/통장.*대조/,"통장 거래내역 엑셀을 올리면 날짜·금액이 비슷한 장부 전표를 자동으로 짝지어 줍니다."],
  [/보안.*PIN|다운로드 PIN/,"주민번호·계좌 등 민감한 자료를 열거나 내려받을 때 쓰는 별도 번호입니다. 로그인 비밀번호와 다릅니다."],
  [/Telegram 연결|텔레그램 연결|메시지 설정|카카오.*사용/,"본인이 텔레그램을 연결해 두면 텔레그램으로 먼저 오고, 연결이 없을 때만 조합의 카카오 알림 설정을 따릅니다."],
  [/재고.*수량|구입 수량|입고.*수량|판매 수량|사용 수량/,"판매·무료 증정·폐기·실사 조정을 구분해 입력해야 남은 재고가 정확합니다."],
  [/쿠폰.*정산|쿠폰.*금액/,"현장 결제와 쿠폰 발행처에서 나중에 정산받을 금액을 나눠 관리하는 항목입니다."]
 ];
 const prefixes=[
  [/^site-legal-/,"수정 후 '초안 저장'만 하면 홈페이지에 안 바뀝니다. 시행일을 적고 '등록·적용'을 눌러야 실제 가입 화면에 반영됩니다."],
  [/^(?:member-org-deposit-|set_.*[Dd]eposit|setupDeposit)/,"신규 가입자가 출자금을 보낼 조합 공식 계좌입니다. 가입 완료 안내 화면에 그대로 표시됩니다."],
  [/^permission-(?:default|bulk)-/,"'기본 권한 따름'은 역할/직급 공통 기준을 따르고, '사용'·'사용 안 함'은 이 직원만 예외로 켜거나 끕니다. 바꾼 뒤 아래 저장을 눌러야 적용됩니다."],
  [/^power-generation-.+(?:api-key|access-token|system-code)$/,"공급사 연동용 비밀 인증값입니다. 공개 홈페이지나 메모에 적지 마세요."],
  [/^dividendBatch/,"이번 배당 회차에서 결산·출자금·이용실적을 집계할 기간입니다."],
  [/^(?:withholding|insurance|durunuri)/,"근로자 부담·사업주 부담·지원금을 고지서 항목에 맞춰 각각 입력하세요."]
 ];
 const pageKey=()=>{const leaf=location.pathname.replace(/\.html$/,'').replace(/\/$/,'').split('/').pop();return leaf==='erp'?'index':leaf;};
 const excluded='[contenteditable="true"],.coop-dialog,dialog[data-workflow-help-dialog],.home-preview-frame,.note-editor,.ql-editor,#viewContent,.detail-content,.post-view-content,[data-workflow-help-ignore]';
 function labelText(label){const c=label.cloneNode(true);c.querySelectorAll('button,input,select,textarea,.badge').forEach(n=>n.remove());return c.textContent.replace(/\s+/g,' ').trim().replace(/[＊*：:]\s*$/,'');}
 const hidden={
  "5": "죄송한데 정말 심심하신가요. 이사장님께 이를겁니다.",
  "6": "이사장님께 누가 많이 눌렀는지 보고가 됩니다.",
  "7": "뻥입니다.",
  "8": "진짜 뻥일까요?",
  "9": "근데 사실 뻥이에요.",
  "10": "[임명장 - 월급루팡]\n\n귀하는 월급을 어쩌고 저쩌고 하여 이에 월급루팡으로 임명합니다.",
  "15": "이제 더 없어요. 진짜 끝이에요."
};
 function pageInfo(){
  if(pageKey()!=='admin_member')return pages[pageKey()];
  const query=new URLSearchParams(location.search);
  return memberModes[query.get('scope')==='site_admin'||query.get('tab')==='site'?'홈페이지 관리':'조합원 관리'];
 }
 const TOTAL='coop_help_joke_total_v2', ITEMS='coop_help_joke_item_v2';
 let total=0, counts=Object.create(null), useSession=true;
 function nextJoke(key){
  if(useSession)try{
   const stored=JSON.parse(root.sessionStorage.getItem(ITEMS)||'{}');
   if(stored&&typeof stored==='object')counts=Object.assign(Object.create(null),stored);
  }catch(_){useSession=false;}
  const count=counts[key]=(Number(counts[key])||0)+1;
  if(pageKey()!=='membermanage'){
   if(useSession)try{const stored=root.sessionStorage.getItem(TOTAL);if(stored!==null)total=Number(stored)||0;}catch(_){useSession=false;}
   total++;
   if(useSession)try{root.sessionStorage.setItem(TOTAL,String(total));}catch(_){useSession=false;}
   if(useSession)try{root.sessionStorage.setItem(ITEMS,JSON.stringify(counts));}catch(_){useSession=false;}
   if(hidden[total])return hidden[total];
  }else if(useSession){
   try{root.sessionStorage.setItem(ITEMS,JSON.stringify(counts));}catch(_){useSession=false;}
  }
  return jokes[key][(count-1)%jokes[key].length];
 }
 function message(control,label){
  const id=control?.id||'', labelId=label.id||'', text=labelText(label);
  if(removed.has(id)||removed.has(labelId)||/공식 전화번호|공식 이메일|공식 담당자|원본 의사록|참고 자료 주소/.test(text))return '';
  if(pageKey()==='employment_contracts')return contracts[id]||'';
  const normalized=key=>key==='pt-link'?'ptLink':key;
  const joke=[normalized(id),normalized(labelId),/표시 순서|표시순서/.test(text)?'displayOrder':''].find(key=>Object.hasOwn(jokes,key));
  if(joke)return ()=>nextJoke(joke);
  if(Object.hasOwn(fields,id)||Object.hasOwn(fields,labelId))return fields[id]||fields[labelId];
  for(const [pattern,value] of prefixes){
   if([id,labelId].some(key=>pattern.test(key))&&(!/^(?:withholding|insurance|durunuri)/.test(id)||/금액|보험료|지원금|지원분|지원합계|세액/.test(text)))return value;
  }
  return topics.find(([pattern])=>pattern.test(text))?.[1]||'';
 }
 function decorateQuickTypes(){
  if(pageKey()!=='approval')return;
  const quick=doc.getElementById('approvalQuickTypes'), label=doc.querySelector('label[for="appCategory"]');
  const target=label||quick;
  if(!target||seen.get(target)?.isConnected)return;
  const help=button(label?labelText(label):quick.getAttribute('aria-label'),fields.approvalQuickTypes);
  help.dataset.workflowHelpField='approvalQuickTypes';
  target.after(help);seen.set(target,help);
 }

 const mobile=root.matchMedia?.('(max-width:767.98px)');
 function read(){try{const stored=root.localStorage.getItem(KEY);if(stored==='0'||stored==='1')return stored==='1';}catch(_){}return !mobile?.matches;}
 let enabled=read(),running=false;
 function apply(value){enabled=value;doc.documentElement.toggleAttribute('data-workflow-help-off',!value);doc.querySelectorAll('[data-workflow-help-toggle]').forEach(b=>{b.setAttribute('aria-pressed',String(value));b.textContent=value?'켜짐':'꺼짐';});}
 function children(){return [...doc.querySelectorAll('iframe')].flatMap(f=>{try{return f.contentWindow.location.origin===location.origin&&f.contentWindow.CoopWorkflowHelp?[f.contentWindow.CoopWorkflowHelp]:[];}catch(_){return [];}});}
 function sync(value){apply(value);children().forEach(api=>api.refresh(value));}
 function setVisible(value){const v=value===true;try{root.localStorage.setItem(KEY,v?'1':'0');}catch(_){void root.CoopDialog?.alert('표시 설정을 저장하지 못했습니다. 이 화면에만 적용합니다.');}sync(v);try{if(root.parent!==root&&root.parent.location.origin===location.origin)root.parent.CoopWorkflowHelp?.refresh(v);}catch(_){}root.dispatchEvent(new CustomEvent('coop-workflow-help-change',{detail:{enabled:v}}));}
 function format(text){return String(text??'').trim();}
 function button(title,text){const b=doc.createElement('button');b.type='button';b.className=CLASS;b.textContent='?';b.setAttribute('aria-label',title+' 도움말');b.setAttribute('title',title+' 도움말');b.setAttribute('aria-haspopup','dialog');b.dataset.workflowHelpOptional='';b.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();if(!enabled)return;b.focus({preventScroll:true});void root.CoopDialog?.alert(format(typeof text==='function'?text():text),{title:title+' 도움말'});});return b;}
 function decorateLabel(label){
  if(!label.isConnected||label.closest(excluded)||label.closest('a,button')||label.dataset.workflowHelpToggleLabel!==undefined)return;
  const control=label.htmlFor?doc.getElementById(label.htmlFor):label.querySelector('input,select,textarea')||(['INPUT','SELECT','TEXTAREA'].includes(label.nextElementSibling?.tagName)?label.nextElementSibling:label.nextElementSibling?.querySelector('input,select,textarea'));
  if(control?.type==='hidden'||control?.dataset.permissionTarget)return;
  const hiddenLabel=label.matches('.visually-hidden,.sr-only');
  if(hiddenLabel&&!['writeTitle','writeContent'].includes(control?.id))return;
  const text=message(control,label),prior=seen.get(label);
  if(prior?.isConnected)return;
  if(!text||label.nextElementSibling?.matches('.home-field-help,.'+CLASS))return;
  const title=labelText(label);if(!title||title.length>90)return;
  const b=button(title,text);if(control?.id)b.dataset.workflowHelpField=control.id;
  (hiddenLabel?control:label).after(b);seen.set(label,b);
  // Keep the original label/input nodes and handlers. Do not move fields or invent for/id bindings.
 }
 function preference(){
  const target=pageKey()==='mypage'?doc.querySelector('#tabInfo'):pageKey()==='membermanage'?doc.querySelector('#dashboardSection'):null;
  if(!target||doc.getElementById('workflowHelpPreference'))return;
  const section=doc.createElement('section');section.id='workflowHelpPreference';section.className='coop-help-preference';section.dataset.erpQueryControl='';
  const text=doc.createElement('div'),title=doc.createElement('strong'),p=doc.createElement('p');title.textContent='도움말 표시';p.textContent='작업·설정 옆 [?]를 표시합니다. 모바일은 기본으로 숨기며, 선택한 설정은 이 브라우저에 적용됩니다.';text.append(title,p);
  const toggle=doc.createElement('button');toggle.type='button';toggle.dataset.workflowHelpToggle='';toggle.setAttribute('aria-label','도움말 전체 표시');toggle.setAttribute('aria-pressed',String(enabled));toggle.textContent=enabled?'켜짐':'꺼짐';toggle.addEventListener('click',()=>setVisible(!enabled));section.append(text,toggle);
  if(pageKey()==='membermanage'){const heading=target.querySelector('.profile-action-bar');const row=heading?.closest('.d-flex.flex-column');if(row)row.after(section);else target.append(section);}else target.prepend(section);
 }
 function decorateMemberPageHelp(){
  const main=doc.querySelector('#main-system > .main-content'), info=pageInfo();
  if(!main||!info)return;
  const tab=main.querySelector(':scope > .tab-pane.active');
  const heading=tab?.querySelector('.erp-page-title,#site-content-title')
   ||main.querySelector('#memberBasicSettingsEntry:not(.hidden) h3');
  if(!heading)return;
  let help=main.querySelector('[data-workflow-page-help]');
  if(help&&help.getAttribute('aria-label')!==info[0]+' 도움말'){help.remove();help=null;}
  if(!help){help=button(info[0],info[1]);help.dataset.workflowPageHelp='';}
  if(help.parentNode!==heading)heading.append(help);
 }
 function decorate(container=doc){
  // The full-menu landing page is intentionally help-free; child task pages keep their help.
  if(pageKey()==='index')return;
  if(running)return;running=true;
  try{
   if(container.matches?.('label'))decorateLabel(container);
   container.querySelectorAll?.('label').forEach(decorateLabel);preference();
   decorateQuickTypes();
   if(pageKey()==='admin_member'){decorateMemberPageHelp();return;}
   const info=pageInfo();if(info&&!doc.querySelector('[data-workflow-page-help]')){
    const selector=pageKey()==='minutes_view'?'.library-header-title':'h1,h2,h3,h4,h5,.page-title';
    const heading=[...doc.querySelectorAll(selector)].find(n=>!n.closest('.modal,dialog,'+excluded)&&!n.closest('#mypageLoadingScreen,#hrLoadingScreen,#adminLoadingScreen'));
    if(heading){const b=button(info[0],info[1]);b.dataset.workflowPageHelp='';heading.append(b);}
   }
  }finally{running=false;}
 }
 function start(){
  const style=doc.createElement('style');style.id='workflow-help-style';style.textContent=`
   .${CLASS}{display:inline-flex!important;align-items:center;justify-content:center;flex:0 0 24px;box-sizing:border-box;width:24px;height:24px;min-width:24px!important;max-width:24px!important;min-height:24px!important;max-height:24px!important;padding:0!important;margin:0 0 0 6px!important;border:1px solid #64748b!important;border-radius:50%;background:#fff!important;color:#334155!important;font:700 14px/1 sans-serif!important;vertical-align:middle;cursor:pointer;text-decoration:none!important;box-shadow:none!important}
   .${CLASS}:hover{background:#e2e8f0!important;color:#0f172a!important}.${CLASS}:focus-visible{outline:3px solid #2563eb!important;outline-offset:3px}
   label:has(+.${CLASS}){display:inline-flex!important;align-items:center;max-width:calc(100% - 32px);vertical-align:middle;margin-bottom:0!important}h1>.${CLASS},h2>.${CLASS},h3>.${CLASS}{font-size:14px!important}
   .coop-help-preference{display:flex;align-items:center;justify-content:space-between;gap:16px;max-width:100%;padding:14px 16px;margin:0 0 20px;border:1px solid #94a3b8;border-radius:10px;background:#f8fafc;color:#172033;font-size:14px;word-break:keep-all}.coop-help-preference p{margin:4px 0 0;color:#475569}.coop-help-preference button{flex-shrink:0;min-width:68px;min-height:36px;border:1px solid #64748b;border-radius:8px;background:#fff;color:#334155;font:inherit;cursor:pointer}.coop-help-preference button[aria-pressed=true]{background:#166534;border-color:#166534;color:#fff}.coop-help-preference button:focus-visible{outline:3px solid #2563eb;outline-offset:3px}
   [data-workflow-help-off] .${CLASS},[data-workflow-help-off] .home-field-help,[data-workflow-help-off] #site-home-task-help{display:none!important}
   [data-workflow-help-off] label:has(+.${CLASS}){max-width:100%}
   @media print{.${CLASS},.home-field-help,#site-home-task-help,.coop-help-preference{display:none!important}}
  `;doc.head.append(style);apply(read());decorate();
  if(pageKey()==='admin_member'){
   const main=doc.querySelector('#main-system > .main-content');
   if(main){
    const tabs=new MutationObserver(decorateMemberPageHelp);
    main.querySelectorAll(':scope > .tab-pane,:scope > #memberBasicSettingsEntry').forEach(tab=>
     tabs.observe(tab,{attributes:true,attributeFilter:['class','hidden']}));
   }
  }
  // Only new subtrees/changed labels; never rescan the whole business form on every keystroke.
  const pending=new Set();let queued=false;
  new MutationObserver(records=>{for(const r of records){if(r.target.closest?.('.'+CLASS+',.coop-help-preference,.coop-dialog'))continue;for(const n of r.addedNodes)if(n.nodeType===1&&!n.matches('.'+CLASS+',.coop-help-preference,.coop-dialog')&&!n.closest('.'+CLASS+',.coop-help-preference,.coop-dialog'))pending.add(n);if(r.target.matches?.('label'))pending.add(r.target);}if(!pending.size||queued)return;queued=true;queueMicrotask(()=>{queued=false;const nodes=[...pending];pending.clear();nodes.forEach(decorate);});}).observe(doc.body,{subtree:true,childList:true});
 }
 root.CoopWorkflowHelp=Object.freeze({version:'2.0.0',setVisible,refresh:sync,visible:()=>enabled,decorate,format});
 root.addEventListener('storage',e=>{if(e.key===KEY||e.key===null)sync(read());});root.addEventListener('pageshow',()=>sync(read()));
 mobile?.addEventListener?.('change',()=>sync(read()));
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
