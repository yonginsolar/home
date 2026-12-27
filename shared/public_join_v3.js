'use strict';
const SUPABASE_URL = 'https://ifdqlwxgqgsvnawmhlfc.supabase.co';
const SUPABASE_KEY = 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { headers: { 'x-public-host': location.hostname } }
});
const byId = id => document.getElementById(id);
const joinSession = crypto.randomUUID(), signupValidationErrors = new Set();
let signupTenant, signupCapitalRules, signupLegalDocuments, signupPrivacyConsentVersion, signupReferralController;
let signupLegalRecovery = false, finished = false, busy = false, discarded = false;
const signupIdentityScope = () => joinSession;
const isCurrentSignupIdentity = scope => scope === joinSession && !finished && !discarded;

const isDeferredSignupProfile = () => true;

function updateSignupEmailLabel() { byId('lbl-email').textContent = '이메일 (선택)'; }

function safeBrandAsset(value) {
  try {
    const u = new URL(String(value || ''));
    return u.protocol === 'https:' && u.hostname === 'ifdqlwxgqgsvnawmhlfc.supabase.co'
      && !u.username && !u.password && !u.search && !u.hash
      && u.pathname.startsWith('/storage/v1/object/public/assets/') ? u.href : '';
  } catch (_) { return ''; }
}

function applyBrandLogo(branding) {
  const wrap = byId('orgLogoWrap'), img = byId('orgLogo'), brand = byId('orgBrand');
  if (!wrap || !img || !brand) return;
  const horizontal = safeBrandAsset(branding?.display_url);
  if (horizontal) {
    wrap.classList.remove('is-icon');
    img.onload = () => {
      wrap.hidden = false;
      brand.classList.add('has-wordmark');
    };
    img.onerror = () => {
      wrap.classList.add('is-icon');
      brand.classList.remove('has-wordmark');
      img.onload = null;
      img.onerror = () => { wrap.hidden = true; };
      img.src = '/coop-logo-icon.png';
    };
    img.src = horizontal;
    return;
  }
  wrap.classList.add('is-icon');
  brand.classList.remove('has-wordmark');
  img.onload = () => { wrap.hidden = false; };
  img.onerror = () => { wrap.hidden = true; };
  img.src = '/coop-logo-icon.png';
}

function setMsg(id, text, kind = '') {
  const el = byId(id);
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('is-error', kind === 'error');
  el.classList.toggle('is-ok', kind === 'ok');
  el.style.display = text ? 'block' : 'none';
}

function validateRrnChecksum(d13, year, month) {
  // 2020년 10월 이후 출생자(신규 임의번호 체계)는 구형 검증번호 제외
  if (year > 2020 || (year === 2020 && month >= 10)) return true;
  if (/^([0-9])\1{5}$/.test(d13.slice(7))) return false;
  const weights = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(d13[i]) * weights[i];
  const foreign = '5678'.includes(d13[6]);
  const expected = ((foreign ? 13 : 11) - (sum % 11)) % 10;
  return expected === Number(d13[12]);
}

function validateJoinRrn({ onBlur = false, onSubmit = false } = {}) {
  const indi = byId('t-indi')?.checked;
  const r1 = byId('rrn1'), r2 = byId('rrn2');
  if (!indi || !r1 || !r2) {
    setMsg('rrnMsg', '');
    return { ok: true };
  }
  const a = String(r1.value || '').replace(/\D/g, '');
  const b = String(r2.value || '').replace(/\D/g, '');
  if (!a && !b && !onSubmit) {
    r1.classList.remove('is-invalid-field');
    r2.classList.remove('is-invalid-field');
    setMsg('rrnMsg', '');
    return { ok: false, incomplete: true };
  }
  if (a.length < 6 || b.length < 7) {
    if (!onBlur && !onSubmit) {
      r1.classList.remove('is-invalid-field');
      r2.classList.remove('is-invalid-field');
      setMsg('rrnMsg', '');
      return { ok: false, incomplete: true };
    }
    const target = a.length < 6 ? r1 : r2;
    if (a.length < 6) r1.classList.add('is-invalid-field');
    if (b.length < 7) r2.classList.add('is-invalid-field');
    const msg = '주민등록번호 앞 6자리와 뒤 7자리를 모두 입력해 주세요.';
    setMsg('rrnMsg', msg, 'error');
    return { ok: false, field: target, message: msg };
  }
  const full = a + b;
  if (!'12345678'.includes(full[6])) {
    r2.classList.add('is-invalid-field');
    const msg = '주민등록번호 뒷자리 첫 숫자가 올바르지 않습니다.';
    setMsg('rrnMsg', msg, 'error');
    return { ok: false, field: r2, message: msg };
  }
  const age = MinorSignup.ageFromRrn(full);
  const year = Number(a.slice(0, 2)) + ('1256'.includes(full[6]) ? 1900 : 2000);
  const month = Number(a.slice(2, 4));
  if (age == null || age > 125) {
    r1.classList.add('is-invalid-field');
    const msg = '주민등록번호 생년월일이 올바르지 않습니다. 다시 확인해 주세요.';
    setMsg('rrnMsg', msg, 'error');
    return { ok: false, field: r1, message: msg };
  }
  if (!validateRrnChecksum(full, year, month)) {
    r1.classList.add('is-invalid-field');
    r2.classList.add('is-invalid-field');
    const msg = '유효하지 않은 주민등록번호입니다. 오타가 없는지 확인해 주세요.';
    setMsg('rrnMsg', msg, 'error');
    return { ok: false, field: r2, message: msg };
  }
  if (age < 19) {
    r1.classList.add('is-invalid-field');
    const msg = '만 19세 미만은 보호자 동의 절차가 필요합니다. 조합 사무국으로 문의해 주세요.';
    setMsg('rrnMsg', msg, 'error');
    return { ok: false, field: r1, message: msg, minor: true };
  }
  r1.classList.remove('is-invalid-field');
  r2.classList.remove('is-invalid-field');
  setMsg('rrnMsg', '');
  return { ok: true };
}

function refreshGuardianFields() {
  const res = validateJoinRrn({ onBlur: false, onSubmit: false });
  return res.minor === true;
}

function validateJoinPhone({ onBlur = false, onSubmit = false } = {}) {
  const p1 = byId('p1'), p2 = byId('p2'), p3 = byId('p3');
  if (!p1 || !p2 || !p3) return { ok: true };
  const v1 = p1.value.replace(/\D/g, ''), v2 = p2.value.replace(/\D/g, ''), v3 = p3.value.replace(/\D/g, '');
  if (!v2 && !v3 && !onSubmit) {
    setMsg('phoneMsg', '');
    return { ok: false, incomplete: true };
  }
  const valid = /^0\d{1,2}$/.test(v1) && /^\d{3,4}$/.test(v2) && /^\d{4}$/.test(v3);
  if (!valid) {
    if (!onBlur && !onSubmit) { setMsg('phoneMsg', ''); return { ok: false, incomplete: true }; }
    const target = !/^0\d{1,2}$/.test(v1) ? p1 : !/^\d{3,4}$/.test(v2) ? p2 : p3;
    target.classList.add('is-invalid-field');
    const msg = '연락처 형식을 확인해 주세요. (예: 010-1234-5678)';
    setMsg('phoneMsg', msg, 'error');
    return { ok: false, field: target, message: msg };
  }
  p1.classList.remove('is-invalid-field');
  p2.classList.remove('is-invalid-field');
  p3.classList.remove('is-invalid-field');
  setMsg('phoneMsg', '');
  return { ok: true };
}

function openResultModal(message) {
  const row = byId('feedback');
  if (!row) return;
  row.textContent = message;
  const firstBad = document.querySelector('#joinForm .is-invalid-field');
  if (firstBad) {
    firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    firstBad.focus({ preventScroll: true });
  } else {
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.focus({ preventScroll: true });
  }
}

function positionForm() {
  applySignupEducationQrContext();
  const form = byId('joinForm');
  const title = content => { const h = document.createElement('h2'); h.className = 'sec-title'; h.textContent = content; return h; };
  byId('signup-phone-field-row').after(byId('signup-email-field-row'));
  byId('signup-email-field-row').classList.remove('mb-3');
  form.prepend(title('1. 신청인 정보'));
  byId('t-indi').nextElementSibling.textContent = '개인';
  byId('t-org').nextElementSibling.textContent = '법인·단체';
  byId('signupCapitalLabel').before(title('2. 출자금 및 배당 계좌'));
  byId('signupCapitalLabel').textContent = '출자 약정 금액';
  byId('accountHolder').parentElement.after(byId('recommender').closest('.col-12'));
  const terms = byId('agree1').closest('.signup-consent-row');
  terms.before(title('3. 약관 동의'));
  terms.insertAdjacentHTML('beforebegin', '<label class="agree-all"><input id="agreeAll" type="checkbox"> 필수 항목 모두 동의</label>');
  const checks = [...form.querySelectorAll('.signup-consent-choice input,#agreeEducationAge')];
  const sync = () => { byId('agreeAll').checked = checks.every(box => !box.required || box.checked); };
  byId('agreeAll').onchange = e => {
    const on = e.target.checked;
    for (const input of checks) if (input.required) { input.checked = on; input.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  form.addEventListener('change', sync);
  form.querySelectorAll('.signup-term-open').forEach(button => { button.textContent = '보기'; });
  byId('btnSubmit').textContent = '가입신청서 제출';
  byId('btnSubmit').insertAdjacentHTML('beforebegin', '<div id="feedback" role="alert" tabindex="-1"></div>');

  // 실시간 & blur 검증 연결
  const onRrnInput = () => validateJoinRrn({ onBlur: false });
  const onRrnBlur = () => {
    setTimeout(() => {
      if (document.activeElement !== byId('rrn1') && document.activeElement !== byId('rrn2')) {
        validateJoinRrn({ onBlur: true });
      }
    }, 0);
  };
  byId('rrn1').addEventListener('input', onRrnInput);
  byId('rrn2').addEventListener('input', onRrnInput);
  byId('rrn1').addEventListener('blur', onRrnBlur);
  byId('rrn2').addEventListener('blur', onRrnBlur);

  const onPhoneBlur = () => {
    setTimeout(() => {
      if (![byId('p1'), byId('p2'), byId('p3')].includes(document.activeElement)) {
        validateJoinPhone({ onBlur: true });
      }
    }, 0);
  };
  for (const id of ['p1', 'p2', 'p3']) byId(id).addEventListener('blur', onPhoneBlur);

  byId('money').addEventListener('input', () => updateMoneyHint(false));
  byId('money').addEventListener('blur', () => updateMoneyHint(true));
  byId('accountNo').addEventListener('blur', () => {
    const el = byId('accountNo');
    const v = el.value.replace(/\D/g, '');
    if (v && !/^\d{6,30}$/.test(v)) el.classList.add('is-invalid-field');
  });

  form.addEventListener('input', e => {
    if (e.target.id !== 'money' && e.target.id !== 'rrn1' && e.target.id !== 'rrn2') clearFieldWarning(e.target);
    byId('feedback').textContent = '';
  });
  byId('money').before(Object.assign(document.createElement('div'), { className: 'preset-row', id: 'presets' }));
  toggleType('개인');
}

const won = n => Number(n).toLocaleString('ko-KR') + '원';

function updateMoneyHint(showEmptyError = false) {
  const input = byId('money'), hint = byId('moneyHint');
  if (!input || !hint || !signupCapitalRules) return false;
  const rawStr = String(ERPNumberInput.raw(input.value) || '').trim();
  const amount = rawStr ? Number(rawStr) : 0;
  const { unit } = signupCapitalRules;
  const maxAllowed = CoopMemberCapital.maximum(signupCapitalRules);
  const maxSuffix = maxAllowed !== null ? ' · 최대 ' + won(maxAllowed) : '';
  const valid = !!rawStr && CoopMemberCapital.valid(amount, signupCapitalRules);
  const within = valid && CoopMemberCapital.withinLimit(amount, signupCapitalRules);

  if (!rawStr && !showEmptyError) {
    hint.textContent = CoopMemberCapital.guidance(signupCapitalRules) + (maxAllowed !== null ? ' (최대 ' + won(maxAllowed) + ')' : '');
    hint.classList.remove('is-error');
    input.classList.remove('is-invalid-field');
  } else if (!valid) {
    hint.textContent = CoopMemberCapital.guidance(signupCapitalRules) + (maxAllowed !== null ? ' (최대 ' + won(maxAllowed) + ')' : '');
    hint.classList.add('is-error');
    input.classList.add('is-invalid-field');
  } else if (!within) {
    hint.textContent = CoopMemberCapital.limitWarning(signupCapitalRules);
    hint.classList.add('is-error');
    input.classList.add('is-invalid-field');
  } else {
    hint.textContent = (amount / unit).toLocaleString('ko-KR') + '구좌 · ' + won(amount) + maxSuffix;
    hint.classList.remove('is-error');
    input.classList.remove('is-invalid-field');
  }

  for (const b of byId('presets').children) {
    const chosen = (Number(b.value) === amount && !!rawStr) || (Number(b.value) === 0 && !rawStr && document.activeElement === input);
    b.classList.toggle('active', chosen);
    b.setAttribute('aria-pressed', String(chosen));
  }
  return valid && within;
}

function renderPresets(keep = false) {
  const { unit, minimum } = signupCapitalRules, base = Math.ceil(minimum / unit) * unit;
  const input = byId('money');
  input.disabled = false;
  CoopMemberCapital.applyInput(input, signupCapitalRules);
  input.placeholder = '최소 ' + Number(minimum).toLocaleString('ko-KR') + '원';
  ERPNumberInput.refresh();
  byId('presets').replaceChildren();
  for (const i of [1, 2, 5, 10, 0]) {
    const value = base * i;
    if (value && !CoopMemberCapital.withinLimit(value, signupCapitalRules)) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.value = value;
    btn.className = 'preset-btn';
    btn.textContent = i ? (value % 10000 === 0 ? (value / 10000) + '만 원' : won(value)) : '직접 입력';
    btn.onclick = () => {
      input.value = value ? String(value) : '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (!value) input.focus();
    };
    byId('presets').append(btn);
  }
  if (!keep) {
    input.value = String(base);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  updateMoneyHint(false);
}

async function rpc(name, params = {}) {
  const { data, error } = await _supabase.rpc(name, params);
  if (error) throw Error('READ_FAILED');
  return Array.isArray(data) ? data[0] : data;
}

// A rejected version invalidates the previous confirmations. Allow a new
// confirmation only after the replacement documents are available.
function setJoinLegalRecovery(blocked) {
  signupLegalRecovery = blocked;
  byId('joinForm')?.querySelectorAll('.signup-consent-choice input,#agreeEducationAge,#agreeAll').forEach(box => {
    box.checked = false;
    box.disabled = blocked;
  });
}

async function legal(tenant) {
  const docs = await rpc('get_public_signup_documents', { p_coop_code: tenant.coop_code });
  if (docs?.ready !== true || !docs.version) throw Error('NOT_READY');
  signupLegalDocuments = docs;
  signupPrivacyConsentVersion = docs.version;
  applyTenantTerms();
  if (signupLegalRecovery) setJoinLegalRecovery(false);
}

function matchesDepositGuide(guide, context) {
  return !!context?.coop_id && context.hostname === location.hostname &&
    guide?.coop_id === context.coop_id && guide.business_host === context.hostname &&
    (!guide.business_coop_id || guide.business_coop_id === context.coop_id);
}

// Only keep the rendered defaults. Read current values at navigation time,
// including programmatic presets, address lookup and referral chips.
function guardJoinDraft() {
  const controls = () => document.querySelectorAll('#joinForm input,#joinForm select,#joinForm textarea');
  const value = el => /^(checkbox|radio)$/.test(el.type) ? el.checked : el.value;
  const defaults = new WeakMap(Array.from(controls(), el => [el, value(el)]));
  const initial = el => defaults.get(el) ?? (/^(checkbox|radio)$/.test(el.type) ? el.defaultChecked : el.defaultValue || '');
  const changed = () => !finished && !discarded && (busy ||
    !!signupReferralController?.selectionKey?.() ||
    Array.from(controls()).some(el => value(el) !== initial(el)));

  let leavingHome = false;
  byId('orgBrand')?.addEventListener('click', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !changed()) return;
    if (!window.confirm('작성 중인 내용이 사라집니다. 홈페이지로 이동할까요?')) {
      event.preventDefault();
      return;
    }
    leavingHome = true;
    // Re-arm if another handler cancels navigation.
    setTimeout(() => { leavingHome = false; }, 1000);
  });
  addEventListener('beforeunload', event => {
    if (leavingHome) { leavingHome = false; return; }
    if (!changed()) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

async function start() {
  const brandingReq = fetch('/coop-branding.json', { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000) })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [context, guide, rules, branding] = await Promise.all([
    rpc('get_public_platform_context'),
    rpc('get_public_capital_deposit_guide'),
    CoopMemberCapital.load(_supabase),
    brandingReq
  ]);
  if (!context?.coop_code || !context.coop_name || !matchesDepositGuide(guide,context)) throw Error('NOT_READY');
  signupTenant = context;
  signupCapitalRules = rules;
  applyBrandLogo(branding);
  byId('org').textContent = context.coop_name;
  const orgLink = byId('orgBrand');
  if (orgLink) {
    orgLink.setAttribute('aria-label', context.coop_name + ' 홈페이지로 이동');
  }
  document.title = '조합원 가입신청서 · ' + context.coop_name;
  byId('headline').textContent = (typeof guide.headline==='string' && guide.headline.trim()) || context.coop_name + '과 함께해 주세요';
  window.CoopBusinessFooter?.render(guide);
  if (!signupDepositReady(guide)) throw Error('NOT_READY');
  await legal(context);
  if (discarded) return;
  positionForm();
  renderPresets();
  signupReferralController = CoopSignupReferral.bind(_supabase, () => ({ actor: joinSession, session: joinSession, coop: context.coop_id, context }), { direct: true });
  if (!window.CoopSignupPreview) guardJoinDraft();
  byId('loading').hidden = true;
  byId('step-form').hidden = false;
  window.CoopSignupPreview?.finish(context.coop_id);
}

function receipt(payload, guide, education) {
  if(payload.p_education_qr_token){
    const notice=byId('joinEducationReceipt');
    const attendance=signupAttendanceState(education);
    notice.textContent=attendance==='unknown'
      ? '교육 출석 결과를 확인하지 못했습니다. 교육 관리자에게 출석 여부를 확인해 주세요.'
      : attendance==='recorded'
      ? '교육 출석도 접수되었습니다. 조합원 승인 후 참여 이력으로 자동 연결됩니다.'
      : '교육 출석은 접수되지 않았습니다. 교육 관리자에게 출석 여부를 확인해 주세요.';
    notice.hidden=false;
  }
  finished = true;
  const amount = payload.p_pledge_amount;
  byId('rName').textContent = payload.p_name + ' (' + payload.p_member_type + ')';
  byId('rAmount').textContent = won(amount) + ' (' + Number(amount / signupCapitalRules.unit).toLocaleString('ko-KR') + '구좌)';
  const valid = matchesDepositGuide(guide,signupTenant) && signupDepositReady(guide);
  if (!valid) {
    byId('rBank').textContent = '입금 계좌를 확인할 수 없습니다. 조합 사무국에 문의해 주세요.';
    byId('rNumber').textContent = '';
    byId('copyAccount').hidden = byId('tossBtn').hidden = true;
  } else {
    setupDeposit(guide,amount);
  }
  byId('rPayAmount').textContent = won(amount);
  if(payload.p_member_type==='단체'){
    const portal=byId('receiptPortal');
    if(String(payload.p_email || '').trim()){
      portal.querySelector('span').textContent='가입 신청서에 적은 단체 이메일로 로그인해 주세요.';
      const link=portal.querySelector('a');
      link.href='/membermanage?connect=org';
      link.textContent='단체 이메일로 로그인';
    } else {
      portal.textContent='조합원 포털 연결은 조합 사무국에 문의해 주세요.';
    }
  }
  finishReceipt();
}

function setupDeposit(guide,amount) {
  byId('rBank').textContent = guide.bank + ' · 예금주 ' + guide.holder;
  byId('rNumber').textContent = guide.account;
  byId('copyAccount').onclick = async () => {
    const digits = guide.account.replace(/\D/g, '');
    try { await navigator.clipboard.writeText(digits); byId('copyStatus').textContent = '계좌번호를 복사했습니다.'; }
    catch {
      const t = document.createElement('textarea'); t.value = digits; t.readOnly = true; document.body.append(t); t.select();
      const ok = document.execCommand('copy'); t.remove();
      byId('copyStatus').textContent = ok ? '계좌번호를 복사했습니다.' : digits;
    }
  };
  const mobile = matchMedia('(max-width: 767px)');
  const show = () => { byId('tossBtn').hidden = !(mobile.matches && CoopCapitalToss.url(guide, amount)); };
  show();
  mobile.addEventListener('change', show);
  byId('tossBtn').onclick = () => {
    const url = CoopCapitalToss.url(guide, amount);
    if (mobile.matches && url) location.assign(url);
  };
}

function finishReceipt() {
  byId('joinForm').reset();
  byId('step-form').replaceChildren();
  byId('step-form').hidden = true;
  signupReferralController = null;
  byId('receiptCard').hidden = false;
  byId('receiptCard').focus();
  scrollTo(0, 0);
}

// A rules rejection is a definite non-submission, even if the follow-up read fails.
let mustRefreshCapital = false;
async function refreshJoinCapitalRules(form) {
  mustRefreshCapital = true;
  form.inert = true;
  try {
    const rules = await CoopMemberCapital.load(_supabase, true);
    if (discarded) return false;
    signupCapitalRules = rules;
    renderPresets(true);
    mustRefreshCapital = false;
    return true;
  } catch {
    if (!discarded) {
      form.inert = false;
      openResultModal('접수되지 않았습니다. 출자 기준을 불러오지 못했습니다. 가입 신청을 다시 눌러 주세요.');
    }
    return false;
  } finally {
    if (!discarded) form.inert = false;
  }
}

async function handleFormSubmit(event, form) {
  event.preventDefault();
  if (busy || finished || discarded) return;
  busy = true;
  byId('btnSubmit').disabled = true;
  try {
    if (!signupLegalDocuments?.ready) {
      try { await legal(signupTenant); byId('btnSubmit').textContent = '가입신청서 제출'; return openResultModal('최신 약관을 확인해 주세요.'); }
      catch { return openResultModal('최신 약관을 불러오지 못했습니다.'); }
    }
    if (mustRefreshCapital && !await refreshJoinCapitalRules(form)) return;
    byId('feedback').textContent = '';
    form.querySelectorAll('.is-invalid-field').forEach(clearFieldWarning);
    const fields = readSignupFields(form);
    if (fields.hasError) {
      openResultModal('빨간 표시된 필수 항목과 약관 동의를 확인해 주세요.');
      return;
    }
    const bad = (field, msg) => {
      const target = typeof field === 'string' ? byId(field) : field;
      if (target) fields.setError(target);
      openResultModal(msg);
    };
    if (!byId('verifiedEmail').checkValidity() || (byId('verifiedEmail').value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(byId('verifiedEmail').value))) {
      return bad('verifiedEmail', '이메일 주소를 확인해 주세요.');
    }
    if (fields.userType === '개인') {
      const rrnCheck = validateJoinRrn({ onSubmit: true });
      if (!rrnCheck.ok) return bad(rrnCheck.field || 'rrn1', rrnCheck.message || '주민등록번호를 확인해 주세요.');
    }
    const phoneCheck = validateJoinPhone({ onSubmit: true });
    if (!phoneCheck.ok) return bad(phoneCheck.field || 'p1', phoneCheck.message);
    if (!updateMoneyHint(true)) {
      return bad('money', byId('moneyHint').textContent || CoopMemberCapital.guidance(signupCapitalRules));
    }
    if (!/^\d{6,30}$/.test(byId('accountNo').value)) return bad('accountNo', '계좌번호를 숫자 6~30자리로 입력해 주세요.');
    const bank = readSignupBank(fields), amount = readSignupAmount(fields.setError);
    if (!bank || !amount) return;

    const { signupArguments: p_signup } = signupPayload(fields, bank, amount, 'direct_join', null);
    const ref = signupReferralController?.prepare(p_signup.p_recommender);
    if (ref?.blocked) return openResultModal(ref.blocked);
    const p_choices = ref?.proofs || (ref?.proof ? [ref.proof] : []);
    p_signup.p_purpose_agreed = byId('agree2').checked;
    p_signup.p_risk_agreed = byId('agree3').checked;
    const args = { p_signup, p_session: joinSession, p_choices };
    form.inert = true;
    const { data, error } = await _supabase.rpc('submit_public_join_v1', args);
    if (error || !data) throw Error('SUBMIT_FAILED');
    if (discarded) return;
    form.inert = false;
    if (confirmedSignupReceipt(data)) {
      void callSignupAlert(data.member_id).catch(() => {});
      receipt(p_signup, data.guide, data.education);
      return;
    }
    if (data.member_id || !data.error) throw Error('JOIN_RECEIPT_UNAVAILABLE');
    if (data.error === 'PRIVACY_CONSENT_VERSION_INVALID') {
      setJoinLegalRecovery(true);
      signupLegalDocuments = null;
      try { await legal(signupTenant); } catch { byId('btnSubmit').textContent = '약관 다시 확인'; return openResultModal('최신 약관을 불러오지 못했습니다.'); }
      return openResultModal('약관이 변경됐습니다. 새 내용을 확인한 뒤 동의해 주세요.');
    }
    if (/^CAPITAL_/.test(data.error)) {
      if (!await refreshJoinCapitalRules(form)) return;
      if (updateMoneyHint(true)) return bad('money', '접수되지 않았습니다. 출자금 약정액을 다시 확인해 주세요.');
      return bad('money', byId('moneyHint').textContent);
    }
    const errors = {
      EDUCATION_CONSENT_REQUIRED:'교육 QR 가입·출석 동의를 확인해 주세요.',
      GUARDIAN_SIGNUP_REQUIRED: '만 19세 미만은 보호자 동의 절차가 필요합니다. 조합 사무국으로 문의해 주세요.',
      RATE_LIMITED: '신청 시도가 많습니다. 잠시 후 다시 시도해 주세요.',
      REFERRAL_SELECTION_CHANGED: '추천인을 다시 확인해 주세요.',
      INVALID_SIGNUP_INPUT: '신청인 정보와 계좌번호를 확인해 주세요.',
      INVALID_BIRTH_DATE: '주민등록번호를 확인해 주세요.'
    };
    openResultModal(/_ALREADY_EXISTS$/.test(data.error) ? '이미 가입했거나 접수된 정보입니다. 조합 사무국에 문의해 주세요.' : errors[data.error] || '신청서를 접수하지 못했습니다. 조합 사무국으로 문의해 주세요.');
  } catch {
    openResultModal('접수 여부를 확인하지 못했습니다. 조합 사무국에 문의해 주세요.');
  } finally {
    busy = false;
    if (!finished && !discarded) { form.inert = false; byId('btnSubmit').disabled = false; }
  }
}

addEventListener('pagehide', () => {
  discarded = true;
  byId('joinForm')?.reset();
  document.body.replaceChildren();
});
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
start().catch(e => {
  if (window.CoopSignupPreview) return window.CoopSignupPreview.finish(null);
  const area = byId('loading');
  if (!area) return;
  area.textContent = e.message === 'NOT_READY' ? '가입 신청 준비 중입니다. 조합 사무국에 문의해 주세요.' : '가입 안내를 불러오지 못했습니다. ';
  if (e.message !== 'NOT_READY') {
    const retry = document.createElement('button');
    retry.className = 'btn btn-outline-success mt-2';
    retry.textContent = '다시 시도';
    retry.onclick = () => location.reload();
    area.append(document.createElement('br'), retry);
  }
});
