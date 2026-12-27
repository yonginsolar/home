// Shared by the authenticated signup and public direct application. Only static markup is parsed.
(function mountSignup(){
// Only the embedded read-only entry uses this channel. Never accept a route,
// member, or form data from the embedding page.
if(window !== window.top && location.hash==='#erp-signup-preview'){
  document.body.inert=true;
  for(const name of ['click','submit'])document.addEventListener(name,e=>{
    e.preventDefault();e.stopImmediatePropagation();
  },true);
  let complete;
  const result=new Promise(resolve=>{complete=resolve;});
  window.CoopSignupPreview=Object.freeze({finish:coop=>complete(coop||null)});
  const connect=e=>{
    if(e.source!==window.parent||e.data!=='erp-signup-preview'||!e.ports[0])return;
    window.removeEventListener('message',connect);
    const port=e.ports[0];
    result.then(coop=>{port.postMessage({coop});port.close();});
  };
  window.addEventListener('message',connect);
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.referrer)window.parent.postMessage('erp-signup-close',new URL(document.referrer).origin);
  });
}
const slot=document.getElementById('signup-form-slot');
const template=document.createElement('template');
template.innerHTML=String.raw`<form id="joinForm" onsubmit="handleFormSubmit(event, this)" novalidate>
<p class="signup-form-intro">약 2분 소요 · 출자금은 신청 완료 후 안내되는 계좌로 입금</p>
<h5 class="signup-form-heading signup-form-heading--first">1. 기본정보</h5>

<div class="col-12 mb-3" id="signup-email-field-row">
<label class="form-label fw-bold small" id="lbl-email">이메일 (인증됨)</label>
<div class="input-group">
<input type="email" id="verifiedEmail" class="form-control bg-light" readonly style="color:#555; font-weight:bold;" oninput="handleDeferredSignupEmailChanged(this)">
<button type="button" class="btn btn-outline-success" id="btnDeferredSignupOtp" onclick="sendDeferredSignupOtp()" data-new-signup-choice hidden>인증코드 받기</button>
</div>
<div id="deferred-signup-otp-area" class="mt-2" hidden>
<div class="input-group">
<input type="text" id="deferred-signup-otp-input" class="form-control" placeholder="이메일로 받은 인증코드" inputmode="numeric" autocomplete="one-time-code" onkeyup="if(event.key==='Enter') verifyDeferredSignupOtp()">
<button type="button" class="btn btn-dark" id="btnVerifyDeferredSignupOtp" onclick="verifyDeferredSignupOtp()">코드 확인</button>
</div>
</div>
<p id="deferred-signup-email-status" class="small mt-2 mb-0" hidden></p>
</div>

<div class="btn-group w-100 mb-4" role="group">
<input type="radio" class="btn-check" name="userType" id="t-indi" value="개인" checked onchange="toggleType('개인')">
<label class="btn btn-outline-success" for="t-indi">👤 개인</label>
<input type="radio" class="btn-check" name="userType" id="t-org" value="단체" onchange="toggleType('단체')">
<label class="btn btn-outline-success" for="t-org">🏢 단체</label>
</div>

<div class="row g-3">
<div class="col-12">
<label class="form-label fw-bold small" id="lbl-name">이름 (실명)</label>
<input type="text" id="userName" class="form-control" placeholder="성함을 입력하세요" required
oninput="clearFieldWarning(this); syncAccountHolder(); resetMsg('nameMsg');"
onblur="validateName()">
<div id="nameMsg" class="msg-box"></div>
</div>

<div class="col-12" id="group-contact-fields" style="display:none;">
<div class="border rounded-4 p-3 bg-light-subtle">
<div class="fw-bold small text-success mb-3">단체 대표자·담당자</div>
<div class="row g-3">
<div class="col-12 col-md-6">
<label class="form-label fw-bold small" for="representativeName">대표자명</label>
<input type="text" id="representativeName" class="form-control" maxlength="100" placeholder="단체 대표자 이름"
oninput="clearFieldWarning(this); syncGroupContactFromRepresentative();">
</div>
<div class="col-12 col-md-6">
<label class="form-label fw-bold small" for="contactName">담당자명</label>
<input type="text" id="contactName" class="form-control" maxlength="100" placeholder="가입 및 연락 담당자 이름"
oninput="clearFieldWarning(this);">
</div>
<div class="col-12 col-md-6">
<label class="form-label fw-bold small" for="contactPosition">담당자 직함/역할</label>
<input type="text" id="contactPosition" class="form-control" maxlength="100" placeholder="예: 대표, 사무국장, 회계담당"
oninput="clearFieldWarning(this);">
</div>
<div class="col-12 col-md-6 d-flex align-items-end">
<div class="form-check mb-2">
<input class="form-check-input" type="checkbox" id="contactSameAsRepresentative" onchange="syncGroupContactFromRepresentative()">
<label class="form-check-label small" for="contactSameAsRepresentative">대표자와 담당자가 같습니다</label>
</div>
</div>
</div>
<div class="form-text mt-2">담당자 정보는 연락 용도이며, 단체 계정 관리자 연결과는 별개입니다.</div>
</div>
</div>

<div class="col-12">
<label class="form-label fw-bold small" id="lbl-id">주민등록번호</label>

<div id="box-rrn" class="d-flex gap-2 align-items-center">
<input data-number-parts="rrn1 rrn2" inputmode="numeric" autocomplete="off" type="text" id="rrn1" maxlength="6" class="form-control text-center" placeholder="앞 6자리" required
oninput="onlyNum(this); autoMove(this,'rrn2',6); resetMsg('rrnMsg'); clearFieldWarning(this);">
<span>-</span>
<input data-number-parts="rrn1 rrn2" inputmode="numeric" autocomplete="off" type="password" id="rrn2" maxlength="7" class="form-control text-center" placeholder="뒤 7자리" required
oninput="onlyNum(this); resetMsg('rrnMsg'); clearFieldWarning(this);"
onblur="checkRRNFinal()">
</div>
<div id="box-corp" class="d-flex gap-2 align-items-center mb-2" style="display:none;">
<input type="text" id="corp1" maxlength="6" class="form-control text-center" placeholder="법인번호 앞 6자리 (법인인 경우)"
oninput="onlyNum(this); autoMove(this,'corp2',6); resetSignupCorpValidationState(); clearFieldWarning(this);">
<span>-</span>
<input type="text" id="corp2" maxlength="7" class="form-control text-center" placeholder="뒤 7자리"
oninput="onlyNum(this); resetSignupCorpValidationState(); clearFieldWarning(this);"
onblur="validateCorpNo()">
</div>
<div id="corpMsg" class="msg-box" style="display:none;"></div>
<input type="hidden" id="finalCorpNo">

<div id="box-biz" class="d-flex gap-2 align-items-center" style="display:none;">
<input type="text" id="biz1" data-business-parts="biz1 biz2 biz3" maxlength="3" class="form-control text-center" placeholder="3자리"
oninput="onlyNum(this); autoMove(this,'biz2',3); resetSignupBizValidationState(); clearFieldWarning(this);">
<span>-</span>
<input type="text" id="biz2" data-business-parts="biz1 biz2 biz3" maxlength="2" class="form-control text-center" placeholder="2자리"
oninput="onlyNum(this); autoMove(this,'biz3',2); resetSignupBizValidationState(); clearFieldWarning(this);">
<span>-</span>
<input type="text" id="biz3" data-business-parts="biz1 biz2 biz3" maxlength="5" class="form-control text-center" placeholder="5자리"
oninput="onlyNum(this); resetSignupBizValidationState(); clearFieldWarning(this);"
onblur="validateBizNo()">
</div>

<div id="rrnMsg" class="msg-box"></div>
<div id="bizMsg" class="msg-box" style="display:none;"></div>
<input type="hidden" id="orgNo">
</div>

<div class="col-12" id="signup-phone-field-row">
<label class="form-label fw-bold small" id="lbl-phone">연락처</label>
<div class="d-flex gap-2">
<input data-number-parts="p1 p2 p3" inputmode="tel" type="text" id="p1" value="010" class="form-control text-center" maxlength="3" required oninput="onlyNum(this); autoMove(this,'p2',3);">
<span class="align-self-center" aria-hidden="true">-</span>
<input data-number-parts="p1 p2 p3" inputmode="tel" type="text" id="p2" class="form-control text-center" maxlength="4" required oninput="onlyNum(this); autoMove(this,'p3',4); clearFieldWarning(this);">
<span class="align-self-center" aria-hidden="true">-</span>
<input data-number-parts="p1 p2 p3" inputmode="tel" type="text" id="p3" class="form-control text-center" maxlength="4" required
oninput="onlyNum(this); resetMsg('phoneMsg'); clearFieldWarning(this);"
onblur="checkPhoneDuplicateServer()">
</div>
<div id="phoneMsg" class="msg-box"></div>
</div>

<div class="col-12">
<label class="form-label fw-bold small">주소</label>
<div class="postcode-group mb-2">
<input type="text" id="postcode" class="form-control bg-white" placeholder="우편번호" readonly onclick="openPostcodeSheet(this)" required style="cursor:pointer;">
<button type="button" class="btn btn-secondary" onclick="openPostcodeSheet(this)" aria-label="주소 검색">검색</button>
</div>
<p id="signupPostcodeStatus" class="form-text mt-0 mb-2" role="status" hidden></p>
<input type="text" id="roadAddress" class="form-control mb-2 bg-light" readonly placeholder="기본 주소">
<input type="text" id="detailAddress" class="form-control" placeholder="상세주소를 입력해주세요" required oninput="clearFieldWarning(this)">
</div>

<div class="col-12">
<h5 class="signup-form-heading">2. 출자금·추천인</h5>
<label class="form-label fw-bold small" for="recommender" id="signup-referral-label">추천인 (선택사항)</label>
<div class="flex-wrap align-items-start gap-2" id="signup-referral-entry">
 <input type="text" id="recommender" class="form-control" style="flex:1 1 10rem;min-width:0;width:auto" placeholder="추천인 이름을 입력해주세요">
 <div id="signup-referral-search" hidden>
  <button id="signup-referral-check" type="button" class="btn btn-outline-success" aria-controls="signup-referral-options">검색</button>
 </div>
</div>
<div class="flex-wrap gap-2 mt-2" id="signup-referral-chips" hidden aria-label="선택한 추천인"></div>
<button id="signup-referral-add" type="button" class="btn btn-sm btn-outline-success mt-2" hidden>+ 추천인 추가</button>
<div id="signup-referral-options" class="mt-2 gap-2" style="grid-template-columns:minmax(0,1fr)" hidden aria-label="추천인 검색 결과"></div>
<style>#signup-referral-entry:not([hidden]),#signup-referral-chips:not([hidden]){display:flex}#signup-referral-options:not([hidden]){display:grid}#signup-referral-options [aria-pressed="true"]{box-shadow:inset 0 0 0 2px currentColor;font-weight:700}</style>
<p id="signup-referral-status" class="form-text my-1" role="status"></p>
<button id="signup-referral-receipt" type="button" class="btn btn-sm btn-outline-secondary mt-1" hidden>이전 접수 확인</button>
</div>

<div class="col-12">
<label class="form-label fw-bold small" id="signupCapitalLabel">출자금 약정</label>
<input type="text" inputmode="numeric" data-number-group="won" id="money" class="form-control" placeholder="출자 기준 확인 중" disabled oninput="updateMoneyHint(); clearFieldWarning(this)" required>
<div id="moneyHint" class="small mt-1" aria-live="polite"></div>
</div>

<div class="col-12" id="signupDepositGuide" hidden>
<div class="border rounded-4 p-3" style="background:#f6fbf7; border-color:#cfe8d4 !important;">
<div class="fw-bold small text-success mb-1"><i class="bi bi-bank me-1"></i>조합 출자금 입금 계좌</div>
<div id="signupDepositAccountLine" class="fw-semibold"></div>
<div id="signupDepositHolderLine" class="small text-muted mt-1"></div>
</div>
</div>

<div class="col-12 bg-light p-3 rounded-4 mt-2">
<label class="fw-bold small mb-2">배당금 계좌</label>
<select id="bankName" class="form-select mb-2" onchange="handleBankChange(this); clearFieldWarning(this)" required>
<option value="" disabled selected>은행을 선택해주세요</option>
<option value="농협">농협</option><option value="국민">국민</option><option value="신한">신한</option><option value="우리">우리</option>
<option value="하나">하나</option><option value="기업">기업</option><option value="카카오뱅크">카카오뱅크</option><option value="토스뱅크">토스뱅크</option>
<option value="새마을">새마을</option><option value="신협">신협</option><option value="우체국">우체국</option><option value="SC제일">SC제일</option>
<option value="부산">부산</option><option value="대구">대구</option><option value="광주">광주</option><option value="전북">전북</option><option value="수협">수협</option>
<option value="경남">경남</option><option value="제주">제주</option><option value="씨티">씨티</option><option value="케이뱅크">케이뱅크</option><option value="산림조합">산림조합</option><option value="저축은행">저축은행</option>
<option value="직접입력">직접 입력</option>
</select>
<input type="text" id="bankDirectInput" class="form-control mb-2" placeholder="은행명 입력" style="display:none;" oninput="clearFieldWarning(this)">

<input type="text" id="accountNo" data-bank-account="6:30" class="form-control mb-2" placeholder="계좌번호 (-없이 숫자만)" required
oninput="onlyNum(this); clearFieldWarning(this)">
<input type="text" id="accountHolder" class="form-control" placeholder="예금주" required
oninput="clearFieldWarning(this)">
</div>

<div class="mt-4">
<h5 class="signup-form-heading">3. 약관 동의</h5>
<div class="signup-consent-row">
<div class="signup-consent-choice">
<input class="form-check-input" type="checkbox" id="agree1" required>
<label class="form-check-label small" for="agree1">[필수] 개인정보 수집·이용에 동의합니다.</label>
</div>
<button type="button" class="signup-term-open" data-signup-term="privacy" aria-label="개인정보 수집·이용 내용 보기" aria-haspopup="dialog" aria-controls="signupTermDialog" onclick="openTermSheet('privacy',this)">내용 보기</button>
</div>
<div class="signup-consent-row" id="agreeRrnWrap">
<div class="signup-consent-choice">
<input class="form-check-input" type="checkbox" id="agreeRrn" required>
<label class="form-check-label small" for="agreeRrn">[필수] 주민등록번호 처리 안내를 확인했습니다.</label>
</div>
<button type="button" class="signup-term-open" data-signup-term="rrn" aria-label="주민등록번호 처리 안내 보기" aria-haspopup="dialog" aria-controls="signupTermDialog" onclick="openTermSheet('rrn',this)">내용 보기</button>
</div>
<div class="signup-consent-row">
<div class="signup-consent-choice">
<input class="form-check-input" type="checkbox" id="agree2" required>
<label class="form-check-label small" for="agree2">[필수] 조합의 설립목적에 동의하고 의무를 다하겠습니다.</label>
</div>
<button type="button" class="signup-term-open" data-signup-term="purpose" aria-label="조합의 설립목적 내용 보기" aria-haspopup="dialog" aria-controls="signupTermDialog" onclick="openTermSheet('purpose',this)">내용 보기</button>
</div>
<div class="signup-consent-row">
<div class="signup-consent-choice">
<input class="form-check-input" type="checkbox" id="agree3" required>
<label class="form-check-label small" for="agree3">[필수] 출자금 손실 위험 및 환급 제한 등에 동의합니다.</label>
</div>
<button type="button" class="signup-term-open" data-signup-term="risk" aria-label="출자금 손실 위험 및 환급 제한 내용 보기" aria-haspopup="dialog" aria-controls="signupTermDialog" onclick="openTermSheet('risk',this)">내용 보기</button>
</div>
<div id="educationQrSignupConsent" class="border-top mt-3 pt-3" style="display:none;">
<div class="small text-success fw-bold mb-2"><i class="bi bi-qr-code-scan me-1"></i>교육 QR 가입·출석</div>
<div class="form-check mb-2">
<input class="form-check-input" type="checkbox" id="agreeEducationAge">
<label class="form-check-label small" for="agreeEducationAge">[필수] 만 14세 이상입니다.</label>
</div>
<div class="signup-consent-row">
<div class="signup-consent-choice">
<input class="form-check-input" type="checkbox" id="agreeEducationAttendance">
<label class="form-check-label small" for="agreeEducationAttendance">[필수] 가입 신청과 함께 해당 교육의 출석을 기록하는 데 동의합니다.</label>
</div>
<button type="button" class="signup-term-open" data-signup-term="educationAttendance" aria-label="교육 QR 가입·출석 기록 내용 보기" aria-haspopup="dialog" aria-controls="signupTermDialog" onclick="openTermSheet('educationAttendance',this)">내용 보기</button>
</div>
<div class="small text-muted">가입 신청 시 해당 교육 출석이 함께 접수되며, 승인 후 조합원 참여 이력으로 자동 전환됩니다.</div>
</div>
<div class="small text-muted mt-2" id="signup-privacy-policy-link">자세한 내용은 <a href="privacy.html" target="_blank" rel="noopener">개인정보 처리방침</a>에서 언제든지 확인할 수 있습니다.</div>
</div>

<section id="guardianSignupFields" class="border rounded-4 p-3 mt-4" hidden>
<h5 class="fw-bold">법정대리인 동의</h5>
<p class="small">만 14~18세는 법정대리인의 동의가 필요합니다. 부모님 등 법정대리인에게 먼저 말씀드린 뒤, 안내를 받으실 이름과 휴대전화번호를 입력해 주세요.</p>
<label for="signupGuardianName" class="form-label small fw-bold">법정대리인 이름</label>
<input id="signupGuardianName" class="form-control mb-3" maxlength="60" autocomplete="off">
<label for="signupGuardianPhone" class="form-label small fw-bold">법정대리인 휴대전화번호</label>
<input data-phone id="signupGuardianPhone" class="form-control" type="tel" inputmode="tel" maxlength="13" autocomplete="off" placeholder="010-0000-0000">
<p class="small text-muted mt-2 mb-0">가입 신청 후 이 번호로 동의 요청 알림톡을 보냅니다. 동의와 사무국 확인이 끝난 뒤 가입 승인이 진행됩니다.</p>
<p class="small mb-0 mt-2" id="signupGuardianOffice" hidden></p>
</section>
<p id="signupApplicationNotice" class="small text-muted mt-4 mb-0" hidden></p>
<button type="submit" id="btnSubmit" class="btn btn-success w-100 py-3 mt-4 rounded-4 fw-bold fs-5">가입 신청하기 ☀️</button>
</form>`;
const form=template.content.querySelector('form');
if(slot.hasAttribute('data-direct')){
 form.autocomplete='off';
 form.querySelectorAll('.signup-form-intro,.signup-form-heading,#btnDeferredSignupOtp,#deferred-signup-otp-area,#deferred-signup-email-status,#signupDepositGuide,#guardianSignupFields,#signupApplicationNotice,#signup-privacy-policy-link').forEach(el=>el.remove());
 form.querySelectorAll('[onblur]').forEach(el=>el.removeAttribute('onblur'));
 const email=form.querySelector('#verifiedEmail');
 email.readOnly=false;email.classList.remove('bg-light');email.removeAttribute('oninput');
}
slot.replaceWith(form);
document.currentScript.insertAdjacentHTML('beforebegin',String.raw`<div id="sheet-terms" class="bottom-sheet-overlay" onclick="closeSheet('sheet-terms')">
<div id="signupTermDialog" class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="termTitle" tabindex="-1" onclick="event.stopPropagation()">
<div class="sheet-header">
<h2 class="sheet-title m-0" id="termTitle" tabindex="-1">약관 제목</h2>
<button type="button" id="signupTermClose" aria-label="약관창 닫기" onclick="closeSheet('sheet-terms')"><span aria-hidden="true">×</span></button>
</div>
<div id="signupTermBody" tabindex="0" role="document" aria-labelledby="termTitle">
<div id="termContent"></div>
</div>
<div class="signup-term-footer"><button type="button" id="signupTermConfirm" onclick="closeSheet('sheet-terms',{confirm:true})">확인했어요</button></div>
</div>
</div>

<div id="sheet-postcode" class="bottom-sheet-overlay" onclick="closeSheet('sheet-postcode')">
<div class="bottom-sheet" onclick="event.stopPropagation()" style="height: 70vh;" role="dialog" aria-modal="true" aria-labelledby="signupPostcodeTitle">
<div class="sheet-header">
<span class="sheet-title" id="signupPostcodeTitle">주소 검색</span>
<button type="button" class="btn-close" onclick="closeSheet('sheet-postcode')" aria-label="주소 검색 닫기"></button>
</div>
<div id="postcode-layer" style="width:100%; height:100%; -webkit-overflow-scrolling:touch;"></div>
</div>
</div>`);
})();
let currentTermType = null;
function signupMinorAge() {
return MinorSignup.ageFromRrn(document.getElementById('rrn1').value+document.getElementById('rrn2').value);
}
function signupDepositReady(guide) {
 return typeof guide?.bank==='string' && !!guide.bank.trim() &&
   typeof guide.holder==='string' && !!guide.holder.trim() &&
   typeof guide.account==='string' && /^[0-9 -]+$/.test(guide.account) && /\d/.test(guide.account);
}
// Both submission RPCs confirm registration with the member UUID.
function confirmedSignupReceipt(result) {
 return !result?.error && typeof result?.member_id==='string' &&
   /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(result.member_id);
}
// A repeated receipt can confirm the application without repeating the QR result.
function signupAttendanceState(result) {
 const status=result?.status;
 if (['GUEST_RECORDED','ALREADY_RECORDED'].includes(status)) return 'recorded';
 if (['INVALID','NOT_OPEN','CLOSED','NOT_REQUESTED','SIGNUP_MEMBER_NOT_FOUND',
      'AGE_CONFIRMATION_REQUIRED','ATTENDANCE_CONSENT_REQUIRED'].includes(status)) return 'unrecorded';
 return 'unknown';
}
async function callSignupAlert(memberUuid,opts={},parentSignal=null) {
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),10000);
    const abort=()=>controller.abort();
    parentSignal?.addEventListener('abort',abort,{once:true});
    try {
        if(parentSignal?.aborted)throw Error('SIGNUP_ALERT_CONTEXT_CHANGED');
        const {data,error}=await _supabase.functions.invoke('erp-member-request-alert',{
            body:{eventType:'signup',memberUuid,...opts},signal:controller.signal
        });
        if(error||data?.ok!==true)throw Error('NOTICE_RECEIPT_UNAVAILABLE');
        return data;
    }finally{window.clearTimeout(timeout);parentSignal?.removeEventListener('abort',abort);}
}
function applyTenantTerms() {
if (!signupTenant?.coop_name) return;
Object.keys(termsData).forEach((key) => {
// Only the built-in purpose template contains presentation markup.
const name = document.createElement('span');
name.textContent = signupTenant.coop_name;
termsData[key].content = termsData[key].content.replaceAll('{{coopName}}', () => key==='purpose' ? name.innerHTML : name.textContent);
});
if (isDeferredSignupProfile()) {
termsData.privacy.content = termsData.privacy.content.replace('\n3. 선택 항목: 추천인, 선택한 간편로그인 식별정보', '\n3. 선택 항목: 추천인');
}
for(const key of ['purpose','privacy']) {
if(signupLegalDocuments?.[key]?.content)termsData[key].content=String(signupLegalDocuments[key].content);
}
}
const SIGNUP_RRN_NOTICE_VERSION = 'signup-rrn-2026.10.28';
const termsData = {
privacy: {
title: "개인정보 수집·이용 동의",
content: "{{coopName}}은 다음과 같이 일반 개인정보를 수집·이용합니다.\n\n1. 목적: 가입 신청과 자격 심사, 조합원 명부·출자·배당·계좌 관리, 본인 확인, 업무 연락과 법령상 의무 이행\n2. 필수 항목\n- 공통: 이름 또는 단체명, 전화번호, 이메일, 주소, 출자금, 은행·계좌번호·예금주, 가입경로\n- 단체: 사업자(고유)번호, 법인번호, 대표자와 담당자 이름·직책\n3. 선택 항목: 추천인, 선택한 간편로그인 식별정보\n4. 보유기간: 가입 심사와 조합원 관계가 유지되는 기간. 관계가 끝난 뒤 회계·세무·권리분쟁 관련 최소 정보는 관계 법령과 소멸시효에 따른 기간까지 보관합니다.\n5. 동의 거부: 동의를 거부할 수 있으나 필수 정보 처리가 불가능해 온라인 가입 신청을 할 수 없습니다. 선택 항목은 입력하지 않아도 가입할 수 있습니다.\n\n제3자 제공이 필요한 기능은 별도로 고지하고 동의를 받습니다."
},
rrn: {
title: "주민등록번호 처리 안내",
content: "1. 법적 근거: 개인정보 보호법 제24조의2, 소득세법 제164조 등 배당·이자소득 지급명세서와 원천징수 신고 관련 규정\n2. 목적: 조합원 식별, 배당·이자소득 지급명세서 작성, 원천징수와 법정 세무 신고\n3. 처리 항목: 주민등록번호\n4. 보유기간: 조합원 관계가 유지되는 기간과 관계 종료 뒤 세무 신고·증빙에 필요한 법정기간\n5. 안전조치: HTTPS로 전송하고 데이터베이스 서버에서 암호화해 저장하며, 전체 번호 조회·복호화 권한을 해당 업무에 필요한 관리자로 제한합니다.\n\n주민등록번호를 제공하지 않으면 개인 조합원 가입과 배당·세무 처리가 어렵습니다."
},
purpose: {
title: "조합의 설립목적 동의",
content: "<b>제2조(목적)</b> {{coopName}}(이하 ‘조합’이라 한다)은 자주적·자립적·자치적인 협동조합 활동을 통하여 시민참여형 태양광 발전소를 설립·운영하고, 햇빛을 닮아 모든 생명이 공평한 삶을 누릴 수 있도록 지역공동체를 중심으로 상호부조의 가치를 실천함으로써 기후위기에 대응하고, 에너지 전환을 실현하며, 취약계층에게 일자리와 사회서비스를 제공하는 등 지역사회에 기여함을 목적으로 한다."
},
risk: {
title: "출자금 및 배당 관련 중요 고지",
content: "1. 출자금은 예금자보호 대상이 아니며 원금 손실 가능성이 있음을 확인했습니다.\n\n2. 탈퇴(또는 제명) 전 중도 환급이 제한될 수 있음을 확인했습니다.\n\n3. 환급은 결산 및 총회 승인 등 절차 후 가능하며 지연·분할 지급될 수 있음을 확인했습니다.\n\n4. 배당은 총회 의결 및 경영성과에 따라 결정되며 없을 수 있음을 확인했습니다."
},
educationAttendance: {
title: "교육 QR 가입·출석 기록 동의",
content: "가입 신청 완료 시 현재 QR의 교육 출석도 함께 접수됩니다.\n\n1. 이용 목적: 해당 교육 출석 기록 및 조합원 승인 후 참여 이력 자동 연결\n2. 이용 항목: 가입 신청서에 입력한 이름과 휴대전화번호, 교육명, 출석일시\n3. 보유기간: 가입 신청과 연결된 별도 출석 전화번호는 즉시 삭제합니다. 가입이 완료되지 않은 비조합원 기록은 전화번호 30일, 이름 6개월 뒤 삭제하고 익명 참석 통계만 유지합니다. 조합원으로 전환된 참여 이력은 조합원 관계와 기록 목적에 필요한 기간 보관합니다.\n4. 동의 거부: 동의를 거부할 수 있으나 가입 신청과 동시에 해당 교육 출석을 기록하는 기능은 이용할 수 없습니다.\n\n만 14세 미만은 교육 QR 가입·출석 접수를 이용할 수 없습니다."
}
};

// [3] UI 제어 함수
const signupSheetContexts=new Map(),signupSheetRevisions=new Map();
let signupTermFocusContext=null;
function isSignupTermFocusActive(context) {
return signupTermFocusContext===context&&isCurrentSignupIdentity(context.scope)
 && document.getElementById('sheet-terms').style.display!=='none'
 && !['failModal','successModal','alreadyMemberModal'].some(id=>document.getElementById(id)?.style.display==='flex');
}
function signupTermFocusable() {
return [...document.querySelectorAll('#signupTermDialog button:not([disabled]),#signupTermDialog [tabindex="0"],#signupTermDialog a[href]')]
 .filter(node=>!node.hidden&&!node.closest('[hidden],[inert]')&&node.offsetParent!==null);
}
function releaseSignupTermFocus(context,restore=false) {
if(!context||signupTermFocusContext!==context)return;
signupTermFocusContext=null;
for(const [node,wasInert] of context.background||[])if(!wasInert)node.removeAttribute('inert');
const active=document.activeElement,overlay=document.getElementById('sheet-terms');
const canReturn=active===document.body||overlay.contains(active);
const opener=context.opener;
if(restore&&canReturn&&isCurrentSignupIdentity(context.scope)&&opener?.isConnected&&!opener.disabled
 && !opener.closest('[hidden],[inert]')&&opener.offsetParent!==null
 && !['failModal','successModal','alreadyMemberModal'].some(id=>document.getElementById(id)?.style.display==='flex'))opener.focus();
}
function activateSignupTermFocus(context,opener) {
releaseSignupTermFocus(signupTermFocusContext);
context.opener=opener||document.querySelector(`[data-signup-term="${context.type}"]`);
context.background=['step-form','step-gate','sheet-postcode'].map(id=>document.getElementById(id)).filter(Boolean).map(node=>[node,node.hasAttribute('inert')]);
signupTermFocusContext=context;
for(const [node] of context.background)node.setAttribute('inert','');
document.getElementById('signupTermDialog').scrollTop=0;
document.getElementById('signupTermBody').scrollTop=0;
document.getElementById('termTitle').focus({preventScroll:true});
}
document.addEventListener('keydown',event=>{
const context=signupTermFocusContext;if(!context||!isSignupTermFocusActive(context))return;
if(event.key==='Escape'){
 event.preventDefault();event.stopPropagation();if(!context.closing)closeSheet('sheet-terms');return;
}
if(event.key!=='Tab')return;
const nodes=signupTermFocusable(),first=nodes[0],last=nodes.at(-1),active=document.activeElement;
if(!first){event.preventDefault();document.getElementById('termTitle').focus();return;}
if(event.shiftKey&&(active===first||!nodes.includes(active))){event.preventDefault();last.focus();}
else if(!event.shiftKey&&(active===last||!document.getElementById('signupTermDialog').contains(active))){event.preventDefault();first.focus();}
},true);
document.addEventListener('focusin',event=>{
const context=signupTermFocusContext;
if(context&&isSignupTermFocusActive(context)&&!document.getElementById('signupTermDialog').contains(event.target))document.getElementById('termTitle').focus();
},true);
function nextSignupSheetRevision(id) {
const revision=(signupSheetRevisions.get(id)||0)+1;signupSheetRevisions.set(id,revision);return revision;
}
function isCurrentSignupSheet(context) {
return !!context&&signupSheetContexts.get(context.id)===context&&isCurrentSignupIdentity(context.scope);
}
const signupConsentFields={privacy:'agree1',purpose:'agree2',rrn:'agreeRrn',risk:'agree3',educationAttendance:'agreeEducationAttendance'};
function signupTermFingerprint(type) {
const document=signupLegalDocuments?.[type];
return JSON.stringify([signupTenant?.coop_id,type,document?.content??termsData[type]?.content,document?.effective_date??null,
 ['privacy','purpose'].includes(type)?signupLegalDocuments?.ready:type==='rrn'?SIGNUP_RRN_NOTICE_VERSION:null]);
}
function captureSignupConsentState() {
return Object.fromEntries(Object.entries(signupConsentFields).map(([type,id])=>[type,{checked:document.getElementById(id)?.checked===true,fingerprint:signupTermFingerprint(type)}]));
}
function reconcileSignupConsentState(previous) {
for(const [type,id] of Object.entries(signupConsentFields)){
const input=document.getElementById(id);
if(input?.checked&&previous?.[type]?.fingerprint!==signupTermFingerprint(type))input.checked=false;
}
}
function openSheet(id) {
if(id!=='sheet-terms'&&signupTermFocusContext){
 releaseSignupTermFocus(signupTermFocusContext);
 nextSignupSheetRevision('sheet-terms');signupSheetContexts.delete('sheet-terms');currentTermType=null;
 const previous=document.getElementById('sheet-terms');previous.style.display='none';previous.querySelector('.bottom-sheet').classList.remove('show');
}
const overlay = document.getElementById(id);
const sheet = overlay.querySelector('.bottom-sheet');
const context={id,revision:nextSignupSheetRevision(id),scope:signupIdentityScope()};
signupSheetContexts.set(id,context);
document.body.classList.add('signup-sheet-open');
overlay.style.display = 'block';
setTimeout(() => { if(isCurrentSignupSheet(context))sheet.classList.add('show'); }, 10);
return context;
}
function closeSheet(id,options={}) {
const context=signupSheetContexts.get(id);
if(!context)return;
const overlay = document.getElementById(id);
const sheet = overlay.querySelector('.bottom-sheet');
const valid=isCurrentSignupSheet(context);
signupSheetContexts.delete(id);
const revision=nextSignupSheetRevision(id);
sheet.classList.remove('show');
if(id==='sheet-terms')context.closing=true;
setTimeout(() => {
 if(signupSheetRevisions.get(id)!==revision)return;
 const returnFocus=valid&&isCurrentSignupIdentity(context.scope);
 overlay.style.display='none';
 if(!signupSheetContexts.size)document.body.classList.remove('signup-sheet-open');
 if(id==='sheet-terms')releaseSignupTermFocus(context,returnFocus);
 if(id==='sheet-postcode'){
  document.getElementById('postcode-layer').replaceChildren();
  const active=document.activeElement,opener=context.opener;
  if(returnFocus&&!options.selected&&(active===document.body||overlay.contains(active))
     &&opener?.isConnected&&!opener.disabled&&!opener.closest('[inert]')&&opener.getClientRects().length)opener.focus({preventScroll:true});
 }
},300);

// Viewing or cancelling never changes consent. Only an explicit current-document
// acknowledgement uses the existing per-owner/document confirmation guard.
if (id === 'sheet-terms' && currentTermType) {
const map = { 'privacy': 'agree1', 'rrn': 'agreeRrn', 'purpose': 'agree2', 'risk': 'agree3', 'educationAttendance': 'agreeEducationAttendance' };
const boxId = map[currentTermType];
if (options.confirm===true&&valid&&context.type===currentTermType&&context.fingerprint===signupTermFingerprint(currentTermType)&&boxId){
 const input=document.getElementById(boxId);
 if(!input.checked){input.checked=true;input.dispatchEvent(new Event('change',{bubbles:true}));}
}
currentTermType = null; // 초기화
}
}

function getSignupEducationQrToken() {
try {
const token = String(new URLSearchParams(window.location.search || '').get('education_checkin') || '').trim().toLowerCase();
return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token) ? token : '';
} catch (_) {
return '';
}
} // End of getSignupEducationQrToken

function applySignupEducationQrContext() {
const token = getSignupEducationQrToken();
const section = document.getElementById('educationQrSignupConsent');
const age = document.getElementById('agreeEducationAge');
const attendance = document.getElementById('agreeEducationAttendance');
if (section) section.style.display = token ? '' : 'none';
if (age) age.required = !!token;
if (attendance) attendance.required = !!token;
} // End of applySignupEducationQrContext

function openTermSheet(type,opener) {
if(['privacy','purpose'].includes(type)&&signupLegalRecovery)return openResultModal('신청서의 「약관 다시 확인」을 눌러 주세요.',true);
if(['privacy','purpose'].includes(type)&&signupLegalDocuments?.ready!==true)return openResultModal('가입 안내를 준비하고 있습니다. 조합 담당자에게 문의해 주세요.',true);
currentTermType = type; // privacy, purpose, risk 중 하나
document.getElementById('termTitle').innerText = termsData[type].title;
const content=termsData[type].content;
if(type==='purpose'&&!signupLegalDocuments?.purpose?.content)document.getElementById('termContent').innerHTML=content.replace(/\n/g,'<br>');
else document.getElementById('termContent').textContent=content;
const context=openSheet('sheet-terms');
context.type=type;context.fingerprint=signupTermFingerprint(type);
activateSignupTermFocus(context,opener);
}

let signupPostcodeAsset = null, signupPostcodeOpening = null;
const signupPostcodeConstructor = () => window.kakao?.Postcode || window.daum?.Postcode;
function setSignupPostcodeStatus(message) {
const row=document.getElementById('signupPostcodeStatus');
row.textContent=message;row.hidden=!message;
}
function loadSignupPostcode() {
if(typeof signupPostcodeConstructor()==='function')return Promise.resolve();
if(!signupPostcodeAsset)signupPostcodeAsset=new Promise((resolve,reject)=>{
 const script=document.createElement('script');
 const finish=ok=>{clearTimeout(timer);script.onload=script.onerror=null;if(ok)resolve();else{script.remove();reject(new Error('SIGNUP_POSTCODE_UNAVAILABLE'));}};
 const timer=setTimeout(()=>finish(false),12000);
 // The approved Kakao HTTPS script is rolling and does not provide the CORS required for SRI.
 script.src='https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
 script.onload=()=>finish(typeof signupPostcodeConstructor()==='function');script.onerror=()=>finish(false);
 document.head.append(script);
}).finally(()=>{signupPostcodeAsset=null;});
return signupPostcodeAsset;
}
async function openPostcodeSheet(opener=document.activeElement) {
const ownsForm=()=>document.getElementById('step-form').getClientRects().length>0
 && !signupTermFocusContext&&!window.frameElement?.hidden;
if(!ownsForm()||signupPostcodeOpening||signupSheetContexts.has('sheet-postcode'))return;
const intent={scope:signupIdentityScope()};signupPostcodeOpening=intent;
const current=()=>signupPostcodeOpening===intent&&isCurrentSignupIdentity(intent.scope)&&ownsForm();
setSignupPostcodeStatus('주소 검색을 불러오는 중입니다.');
let context;
try {
await loadSignupPostcode();
if(!current())return;
const Postcode=signupPostcodeConstructor();
context=openSheet('sheet-postcode');context.opener=opener;
const overlay=document.getElementById('sheet-postcode');
const layer=document.getElementById('postcode-layer');layer.replaceChildren();
overlay.querySelector('.btn-close').focus({preventScroll:true});
new Postcode({
oncomplete: function(data) {
if(!isCurrentSignupSheet(context))return;
const active=document.activeElement,moveFocus=active===document.body||document.getElementById('sheet-postcode').contains(active);
var addr = data.roadAddress;
if(data.buildingName) addr += " ("+data.buildingName+")";
document.getElementById('postcode').value = data.zonecode;
document.getElementById('roadAddress').value = addr;
closeSheet('sheet-postcode',{selected:true});
if(moveFocus)document.getElementById('detailAddress').focus();
},
width: '100%', height: '100%'
}).embed(layer);
setSignupPostcodeStatus('');
} catch (_) {
if(!current())return;
if(isCurrentSignupSheet(context))closeSheet('sheet-postcode');
setSignupPostcodeStatus('주소 검색을 불러오지 못했습니다. 검색을 다시 눌러 주세요.');
} finally {if(signupPostcodeOpening===intent){if(!current())setSignupPostcodeStatus('');signupPostcodeOpening=null;}}
}
document.addEventListener('keydown',event=>{
if(event.key!=='Escape'||!isCurrentSignupSheet(signupSheetContexts.get('sheet-postcode')))return;
event.preventDefault();closeSheet('sheet-postcode');
});

// [4] 로직: 개인/단체 토글
function toggleType(type) {
if(typeof invalidateSignupFieldChecks==='function')invalidateSignupFieldChecks();
const isInd = (type === '개인');
document.getElementById('lbl-name').innerText = isInd ? "이름 (실명)" : "단체명 (법인/고유명)";
document.getElementById('lbl-id').innerText = isInd ? "주민등록번호" : "사업자(고유)번호";
updateSignupEmailLabel(isInd);
document.getElementById('lbl-phone').innerText = isInd ? "연락처" : "담당자 연락처";
document.getElementById('userName').placeholder = isInd ? "성함을 입력하세요" : "단체명을 입력하세요";

const boxRRN = document.getElementById('box-rrn');
const boxCorp = document.getElementById('box-corp'); // ★ 추가된 제어
const boxBiz = document.getElementById('box-biz');
boxBiz.querySelectorAll('input').forEach(input => { input.required = !isInd; });
const groupContactFields = document.getElementById('group-contact-fields');
const representativeName = document.getElementById('representativeName');
const contactName = document.getElementById('contactName');
const contactPosition = document.getElementById('contactPosition');
const agreeRrnWrap = document.getElementById('agreeRrnWrap');
const agreeRrn = document.getElementById('agreeRrn');

// 메시지 박스도 토글
const rrnMsg = document.getElementById('rrnMsg');
const corpMsg = document.getElementById('corpMsg'); // ★ 추가된 제어
const bizMsg = document.getElementById('bizMsg');

if(isInd) {
boxRRN.style.setProperty('display', 'flex', 'important');
boxCorp.style.setProperty('display', 'none', 'important'); // ★ 숨김
boxBiz.style.setProperty('display', 'none', 'important');
groupContactFields.style.display = 'none';
rrnMsg.style.display = 'block';
corpMsg.style.display = 'none'; // ★ 숨김
bizMsg.style.display = 'none';

document.getElementById('rrn1').required = true; document.getElementById('rrn2').required = true;
document.getElementById('corp1').required = false; document.getElementById('corp2').required = false;
representativeName.required = false;
contactName.required = false;
contactPosition.required = false;
agreeRrnWrap.style.display = '';
agreeRrn.required = true;
} else {
boxRRN.style.setProperty('display', 'none', 'important');
boxCorp.style.setProperty('display', 'flex', 'important'); // ★ 보임
boxBiz.style.setProperty('display', 'flex', 'important');
groupContactFields.style.display = 'block';
rrnMsg.style.display = 'none';
corpMsg.style.display = 'block'; // ★ 보임
bizMsg.style.display = 'block';

document.getElementById('rrn1').required = false; document.getElementById('rrn2').required = false;
document.getElementById('corp1').required = false; document.getElementById('corp2').required = false;
representativeName.required = true;
contactName.required = true;
contactPosition.required = true;
agreeRrnWrap.style.display = 'none';
agreeRrn.required = false;
agreeRrn.checked = false;
}

document.getElementById('orgNo').value = '';
document.getElementById('finalCorpNo').value = '';
resetMsg('bizMsg');
resetMsg('corpMsg');
if(!isInd)resetMsg('phoneMsg');

syncAccountHolder();
// 버튼 상태 초기화 (토글 시 잘못된 비활성화 풀기)
refreshGuardianFields();
}

function syncGroupContactFromRepresentative() {
const sameCheckbox = document.getElementById('contactSameAsRepresentative');
const representativeInput = document.getElementById('representativeName');
const contactInput = document.getElementById('contactName');
if (!sameCheckbox || !representativeInput || !contactInput) return;

const isSame = sameCheckbox.checked;
contactInput.readOnly = isSame;
contactInput.classList.toggle('bg-light', isSame);
if (isSame) {
contactInput.value = representativeInput.value;
clearFieldWarning(contactInput);
}
} // End of syncGroupContactFromRepresentative

// [5] 입력 검증 및 유틸
function onlyNum(el) { el.value = el.value.replace(/[^0-9]/g, ''); }
function autoMove(curr, next, len) { if(curr.value.length >= len) document.getElementById(next).focus(); }

// [수정 5] 예금주 동기화 시 빨간 테두리(경고)도 같이 제거
function syncAccountHolder() {
const nameVal = document.getElementById('userName').value;
const holderInput = document.getElementById('accountHolder');

holderInput.value = nameVal;

// 값이 들어갔으니 빨간 테두리가 있다면 제거
if(nameVal) {
clearFieldWarning(holderInput);
}
}

function handleBankChange(el) {
const directInput = document.getElementById('bankDirectInput');
if(el.value === '직접입력') {
directInput.style.display = 'block'; directInput.required = true; directInput.focus();
} else {
directInput.style.display = 'none'; directInput.required = false;
}
}

// 사업자번호 검증 (원 코드 로직 복구)
function signupBusinessNumber(parts) {
const [b1,b2,b3]=parts;
if(!/^\d{3}$/.test(b1)||!/^\d{2}$/.test(b2)||!/^\d{5}$/.test(b3))return '';
const bizNo=b1+b2+b3;

// 국세청 알고리즘
var checkID = [1, 3, 7, 1, 3, 7, 1, 3, 5];
var i, chkSum=0, c2, remander;
for (i=0; i<=7; i++) chkSum += checkID[i] * bizNo.charAt(i);
c2 = "0" + (checkID[8] * bizNo.charAt(8)); c2 = c2.substring(c2.length - 2);
chkSum += Math.floor(c2.charAt(0)) + Math.floor(c2.charAt(1));
remander = (10 - (chkSum % 10)) % 10 ;

return Number(bizNo[9])===remander?parts.join('-'):'';
}
function setMsg(elId, text, isError, retryable=false) {
const el = document.getElementById(elId);
if(el) {
el.innerText = text;
el.className = isError ? "msg-box msg-error" : "msg-box msg-success";
el.style.display = 'block';
}
// 에러면 가입 버튼 비활성화
const btn = document.getElementById('btnSubmit');
if(isError&&!retryable) signupValidationErrors.add(elId); else signupValidationErrors.delete(elId);
refreshGuardianFields();
}

// [신규] 메시지 초기화 및 버튼 활성화 (다시 입력 시 호출)
function resetMsg(elId) {
const el = document.getElementById(elId);
if(el) {
el.innerText = "";
el.style.display = 'none';
}
signupValidationErrors.delete(elId);
refreshGuardianFields();
}

function resetSignupBizValidationState() {
document.getElementById('orgNo').value = '';
resetMsg('bizMsg');
} // End of resetSignupBizValidationState

function resetSignupCorpValidationState() {
document.getElementById('finalCorpNo').value = '';
resetMsg('corpMsg');
} // End of resetSignupCorpValidationState

async function runSignupDuplicateCheck(checkField, checkValue) {
const { data, error } = await _supabase.rpc('check_duplicate_signup', {
check_field: checkField,
check_value: checkValue,
p_coop_code: signupTenant?.coop_code || ''
});
if (error) throw error;
return data === true;
}

// [신규] 빨간 테두리 제거 (다시 입력 시 호출)
function clearFieldWarning(el) {
el.classList.remove('is-invalid-field');
}
function normalizeSignupCorpNo(corpPart1, corpPart2) {
const digits = String(corpPart1 || '').replace(/\D/g, '') + String(corpPart2 || '').replace(/\D/g, '');
if (digits.length !== 13) return '';
return digits.slice(0, 6) + '-' + digits.slice(6);
}

function readSignupFields(form){
let hasError = false;
let firstErrorInput = null;

// (1) 에러 표시 헬퍼 함수
const setError = (el) => {
el.classList.add('is-invalid-field');
hasError = true;
if (!firstErrorInput) firstErrorInput = el;
};

// (2) 화면에 보이는 필수 입력창(required) 빈 값 체크
const visibleInputs = Array.from(
form.querySelectorAll('input[required], select[required]')
).filter((el) => el.offsetParent !== null);

visibleInputs.forEach((input) => {
if (input.type !== 'checkbox' && !input.value.trim()) {
setError(input);
}
});

// (3) 특정 로직 검증 (이름, 전화번호 길이 등)
const userType = document.querySelector('input[name="userType"]:checked').value;
const nameInput = document.getElementById('userName');
const bizCheck=userType==='단체'?signupBusinessNumber(['biz1','biz2','biz3'].map(id=>document.getElementById(id).value)):'';
const corpCheck=userType==='단체'?normalizeSignupCorpNo(document.getElementById('corp1').value,document.getElementById('corp2').value):'';

// 3-1. 이름/단체명 2글자 미만 체크
if (nameInput.value.trim().length < 2) {
setError(nameInput);
}

// 3-2. 단체일 경우 사업자번호 및 법인번호 체크
if (userType === '단체') {
if (!bizCheck) {
setMsg('bizMsg','❌ 유효하지 않은 사업자(고유)번호입니다.',true);
setError(document.getElementById('biz1'));
setError(document.getElementById('biz2'));
setError(document.getElementById('biz3'));
}

// 법인번호 체크
const finalCorp = corpCheck;
if ((document.getElementById('corp1').value + document.getElementById('corp2').value).trim() && (!finalCorp || finalCorp.replace(/\D/g,'').length !== 13)) {
setError(document.getElementById('corp1'));
setError(document.getElementById('corp2'));
}
}

// 3-3. 전화번호 길이 체크
const p2 = document.getElementById('p2');
const p3 = document.getElementById('p3');
if (p2.value.length < 3) setError(p2);
if (p3.value.length < 4) setError(p3);

// (4) 약관 동의 체크
const educationQrToken = getSignupEducationQrToken();
const agrees = ['agree1', 'agree2', 'agree3'];
if (userType === '개인') agrees.push('agreeRrn');
if (educationQrToken) agrees.push('agreeEducationAge', 'agreeEducationAttendance');
agrees.forEach((id) => {
const chk = document.getElementById(id);
const label = chk.nextElementSibling;

if (!chk.checked) {
hasError = true;
label.classList.add('text-danger-label');

chk.addEventListener(
'change',
function () {
if (this.checked) label.classList.remove('text-danger-label');
},
{ once: true }
);
}
});
return {hasError,firstErrorInput,userType,nameInput,bizCheck,corpCheck,p2,p3,educationQrToken,setError};
}
function readSignupBank({setError,userType,bizCheck}){
let fullID = '';
if (userType === '개인') {
fullID =
document.getElementById('rrn1').value +
'-' +
document.getElementById('rrn2').value;
} else {
fullID = bizCheck;
}

// 은행 처리
let bank = document.getElementById('bankName').value;
if (bank === '직접입력') {
bank = document.getElementById('bankDirectInput').value;
if (!bank) {
setError(document.getElementById('bankDirectInput'));
openResultModal(
"❌ 은행명을 입력해 주세요.\n빨간 표시된 항목을 수정한 뒤 다시 시도해 주세요.",
true
);
return;
}
}
return {fullID,bank};
}
function readSignupAmount(setError){
const moneyField = document.getElementById('money');
const moneyVal = moneyField.validity.valid ? window.ERPNumberInput?.raw(moneyField.value) ?? '' : '';
if (!signupCapitalRules || !CoopMemberCapital.valid(moneyVal, signupCapitalRules)) {
setError(document.getElementById('money'));
openResultModal(
signupCapitalRules ? CoopMemberCapital.guidance(signupCapitalRules) : '출자 기준을 확인하지 못했습니다. 다시 시도해주세요.',
true
);
return;
}

// 가입 경로 및 SNS ID 확인
if (!CoopMemberCapital.withinLimit(moneyVal, signupCapitalRules)) {
setError(document.getElementById('money'));
openResultModal(CoopMemberCapital.limitWarning(signupCapitalRules), true);
return;
}
return moneyVal;
}
function signupPayload({nameInput,userType,bizCheck,corpCheck,p2,p3,educationQrToken},{fullID,bank},moneyVal,joinPath,kakaoId){
const insertData = {
coop_id: signupTenant.coop_id,
name: nameInput.value,
member_type: userType,
rrn_encrypted: userType === '개인' ? fullID : null,
business_number: userType === '단체' ? bizCheck : null,
corp_number: userType === '단체' ? corpCheck : null,
representative_name: userType === '단체' ? document.getElementById('representativeName').value.trim() : null,
contact_name: userType === '단체' ? document.getElementById('contactName').value.trim() : null,
contact_position: userType === '단체' ? document.getElementById('contactPosition').value.trim() : null,
phone: document.getElementById('p1').value + '-' + p2.value + '-' + p3.value,
email: document.getElementById('verifiedEmail').value,
address:
document.getElementById('roadAddress').value +
' ' +
document.getElementById('detailAddress').value,
pledge_amount: Number(moneyVal),
recommender: document.getElementById('recommender').value,
bank_name: bank,
account_number: document.getElementById('accountNo').value,
account_holder: document.getElementById('accountHolder').value,

join_path: joinPath,
kakao_id: kakaoId,

//  status: '정상',
payment_status: '미납',
is_agreed: true
};

// Supabase 전송
const signupArguments = {
  p_coop_code: signupTenant.coop_code,
  p_name: insertData.name,
  p_member_type: insertData.member_type,
  p_rrn_encrypted: insertData.rrn_encrypted,
  p_business_number: insertData.business_number,
  p_corp_number: insertData.corp_number,
  p_phone: insertData.phone,
  p_email: insertData.email,
  p_address: insertData.address,
  p_pledge_amount: insertData.pledge_amount,
  p_recommender: insertData.recommender,
  p_bank_name: insertData.bank_name,
  p_account_number: insertData.account_number,
  p_account_holder: insertData.account_holder,
  p_join_path: insertData.join_path,
  p_kakao_id: insertData.kakao_id,
  p_representative_name: insertData.representative_name,
  p_contact_name: insertData.contact_name,
  p_contact_position: insertData.contact_position,
  p_is_agreed: insertData.is_agreed,
  p_privacy_consent_version: signupPrivacyConsentVersion,
  p_rrn_notice_confirmed: userType === '개인' ? document.getElementById('agreeRrn').checked : false,
  p_rrn_notice_version: userType === '개인' ? SIGNUP_RRN_NOTICE_VERSION : null,
  p_education_qr_token: educationQrToken || null,
  p_education_age_confirmed: educationQrToken ? document.getElementById('agreeEducationAge').checked : false,
  p_education_attendance_consent: educationQrToken ? document.getElementById('agreeEducationAttendance').checked : false
};
return {insertData,signupArguments};
}
