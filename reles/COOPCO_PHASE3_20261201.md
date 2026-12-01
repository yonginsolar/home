# coopco.kr Phase 3 — 외부 조합 준비 배포

- 기존 운영본: `f6229258`. 기존 조합원 원장, 용인·화성 권한과 RLS, Phase 1~2 조회 및 연결 로그인은 수정하지 않음.
- 운영 설치 마이그레이션: `20261201135602`. `coopco-phone-verify`와 `coopco-external-upload`는 자체 세션 검증 및 coopco.kr 출처 검사 사용. 인증된 사용자에게도 서버 내부 RPC 및 신규 저장 테이블의 직접 접근은 허용되지 않음.
- 운영 비활성: DB `private.coopco_external_launch`의 두 게이트는 false, 외부 조합 등록 0건, Worker `COOPCO_EXTERNAL_MEMBER_UI=false`. 이 배포에서 Solapi 발신 설정·운영 자료 업로드·외부 조합 등록을 하지 않음.
- 나중에 운영 개방할 때는 별도 승인 후 외부 조합과 담당자 범위 등록, 발신번호 및 두 독립 HMAC 키 검증, 운영 게이트 순서 확인이 필요. 부분 일치 코드는 업로드 담당자가 외부 조합이 별도로 확인해 둔 연락처로 직접 전달하며, 파일의 입력값이나 조회 후보의 연락처로 자동 전송하지 않음.

## 합성 검증

로컬 PostgreSQL에서 `reles/tests/coopco_phase3_fixture.sql`, 마이그레이션, `reles/tests/coopco_phase3_assertions.sql` 순서로 확인. 경합 시험 `reles/tests/coopco_phase3_concurrency.cjs`는 별도 격리 DB `phase3race`에서 같은 픽스처와 마이그레이션을 설치한 뒤 실행한다. 포트는 `COOPCO_PHASE3_TEST_PORT`(기본 55494).

- 코드 확인 전 부분 일치의 금액 비노출, 임의 수락 거부, 타인·만료·오입력·재사용 차단, 확인 후 반영, 거절, 번호 변경 시 동의 및 미처리 요청 만료.
- 요약 및 일부 기간 거래, 기초 출자금 누락 차단, 음수 감좌 적용 및 배당의 출자 합계 제외, 서로 다른 연도·미기재 연도, 스냅샷 원복 1회 및 2세션 동시 확정.
- `deno test --no-lock reles/tests/coopco_phase3_edge_test.ts`: 운영 게이트와 모의 전송, 해시 값 및 API 요청·권한 경계.
- `reles/tests/coopco_phase3_browser.cjs`: Chrome 1280/390, 두 XLSX 형식·서식 다운로드, 검토/수정/삭제, 해시 요청과 미전송 확인, 본인 확인·달력 연도·가족/단체 합계, 12건 SRI. 브라우저의 API 응답은 합성이고 DB 규칙은 별도 PostgreSQL 시험에서 검증.
- `reles/tests/coopco_portal_browser.cjs`: 기존 포털·리포트·옵트인·서명 및 연결 로그인 회귀.
