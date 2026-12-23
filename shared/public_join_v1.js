'use strict';
const SUPABASE_URL = 'https://ifdqlwxgqgsvnawmhlfc.supabase.co';
const SUPABASE_KEY = 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
const _supabase=supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
 auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{headers:{'x-public-host':location.hostname}}
});
const byId=id=>document.getElementById(id);
const joinSession=crypto.randomUUID(),signupValidationErrors=new Set();
let signupTenant,signupCapitalRules,signupLegalDocuments,signupPrivacyConsentVersion,signupReferralController;
let signupLegalRecovery=false,finished=false,busy=false,discarded=false;
const signupIdentityScope=()=>joinSession;
const isCurrentSignupIdentity=scope=>scope===joinSession&&!finished&&!discarded;
const getSignupEducationQrToken=()=>null;
const isDeferredSignupProfile=()=>true;
function updateSignupEmailLabel(){byId('lbl-email').textContent='이메일 (선택)';}
function refreshGuardianFields(){
 const age=byId('t-indi').checked?signupMinorAge():null;
 const minor=age!=null&&age<19;
 const msg=byId('rrnMsg');
 msg.textContent=minor?'만 19세 미만은 보호자 동의 절차가 필요합니다. 조합 사무국으로 문의해 주세요.':'';
 msg.style.display=minor?'block':'none';
 return minor;
}
function openResultModal(message){
 const row=byId('feedback');if(!row)return;
 row.textContent=message;
 if(!document.querySelector('.is-invalid-field'))row.focus();
}
function positionForm(){
 const form=byId('joinForm');
 const title=content=>{const h=document.createElement('h2');h.className='sec-title';h.textContent=content;return h};
 byId('signup-phone-field-row').after(byId('signup-email-field-row'));
 byId('signup-email-field-row').classList.remove('mb-3');
 form.prepend(title('1. 신청인 정보'));
 byId('t-indi').nextElementSibling.textContent='개인';
 byId('t-org').nextElementSibling.textContent='법인·단체';
 byId('signupCapitalLabel').before(title('2. 출자금 및 배당 계좌'));
 byId('signupCapitalLabel').textContent='출자 약정 금액';
 byId('accountHolder').parentElement.after(byId('recommender').closest('.col-12'));
 const terms=byId('agree1').closest('.signup-consent-row');
 terms.before(title('3. 약관 동의'));
 terms.insertAdjacentHTML('beforebegin','<label class="agree-all"><input id="agreeAll" type="checkbox"> 필수 항목 모두 동의</label>');
 const checks=[...form.querySelectorAll('.signup-consent-choice input')];
 const sync=()=>{byId('agreeAll').checked=checks.every(box=>!box.required||box.checked)};
 byId('agreeAll').onchange=e=>{
   const on=e.target.checked;
   for(const input of checks)if(input.required){input.checked=on;input.dispatchEvent(new Event('change',{bubbles:true}))}
 };
 form.addEventListener('change',sync);
 form.querySelectorAll('.signup-term-open').forEach(button=>button.textContent='보기');
 byId('btnSubmit').textContent='가입신청서 제출';
 byId('btnSubmit').insertAdjacentHTML('beforebegin','<div id="feedback" role="alert" tabindex="-1"></div>');
 byId('rrn2').addEventListener('input',refreshGuardianFields);
 byId('rrn1').addEventListener('input',refreshGuardianFields);
 form.addEventListener('input',e=>{clearFieldWarning(e.target);byId('feedback').textContent=''});
 byId('money').before(Object.assign(document.createElement('div'),{className:'preset-row',id:'presets'}));
 toggleType('개인');
}

const won=n=>Number(n).toLocaleString('ko-KR')+'원';
function updateMoneyHint(){
 const amount=Number(ERPNumberInput.raw(byId('money').value));
 const {unit}=signupCapitalRules;
 const valid=CoopMemberCapital.valid(amount,signupCapitalRules);
 byId('moneyHint').textContent=!valid?CoopMemberCapital.guidance(signupCapitalRules):
   !CoopMemberCapital.withinLimit(amount,signupCapitalRules)?CoopMemberCapital.limitWarning(signupCapitalRules):
   (amount/unit).toLocaleString('ko-KR')+'구좌 · '+won(amount);
 for(const b of byId('presets').children){
   const chosen=Number(b.value)===amount;
   b.classList.toggle('active',chosen);b.setAttribute('aria-pressed',String(chosen));
 }
}
function renderPresets(keep=false){
 const {unit,minimum}=signupCapitalRules,base=Math.ceil(minimum/unit)*unit;
 const input=byId('money');
 input.disabled=false;CoopMemberCapital.applyInput(input,signupCapitalRules);
 ERPNumberInput.refresh();
 byId('presets').replaceChildren();
 for(const i of [1,2,5,10,0]){
   const value=base*i;
   if(value&&!CoopMemberCapital.withinLimit(value,signupCapitalRules))continue;
   const btn=document.createElement('button');btn.type='button';btn.value=value;btn.className='preset-btn';
   btn.textContent=i?(value%10000===0?value/10000+'만 원':won(value)):'직접 입력';
   btn.onclick=()=>{input.value=value?String(value):'';input.dispatchEvent(new Event('input',{bubbles:true}));if(!value)input.focus()};
   byId('presets').append(btn);
 }
 if(!keep)input.value=String(base);
 updateMoneyHint();
}
async function rpc(name,params={}){
 const {data,error}=await _supabase.rpc(name,params);
 if(error)throw Error('READ_FAILED');
 return Array.isArray(data)?data[0]:data;
}
async function legal(tenant){
 const docs=await rpc('get_public_signup_documents',{p_coop_code:tenant.coop_code});
 if(!docs?.ready||!docs.version)throw Error('NOT_READY');
 signupLegalDocuments=docs;signupPrivacyConsentVersion=docs.version;
 applyTenantTerms();
}
async function start(){
 const [context,guide,rules]=await Promise.all([rpc('get_public_platform_context'),rpc('get_public_capital_deposit_guide'),CoopMemberCapital.load(_supabase)]);
 if(!context?.coop_code||!context.coop_id||!context.coop_name||context.coop_id!==guide?.coop_id||
    context.hostname!==location.hostname)throw Error('NOT_READY');
 signupTenant=context;signupCapitalRules=rules;
 byId('org').textContent=context.coop_name;
 document.title='조합원 가입신청서 · '+context.coop_name;
 byId('headline').textContent=guide.headline?.trim()||context.coop_name+'과 함께해 주세요';
 const phone=guide.contact_phone?.trim()||(await rpc('get_public_home_settings'))?.contact_phone;
 byId('contact').textContent=[context.coop_name,phone&&'문의 '+phone].filter(Boolean).join(' · ');
 if(!guide.bank||!guide.holder||!guide.account?.replace(/[^0-9]/g,''))throw Error('NOT_READY');
 await legal(context);
 if(discarded)return;
 positionForm();
 renderPresets();
 signupReferralController=CoopSignupReferral.bind(_supabase,()=>({actor:joinSession,session:joinSession,coop:context.coop_id,context}),{direct:true});
 byId('loading').hidden=true;byId('step-form').hidden=false;
}
function receipt(payload,guide){
 finished=true;
 const amount=payload.p_pledge_amount;
 byId('rName').textContent=payload.p_name+' ('+payload.p_member_type+')';
 byId('rAmount').textContent=won(amount)+' ('+Number(amount/signupCapitalRules.unit).toLocaleString('ko-KR')+'구좌)';
 byId('rBank').textContent=guide.bank+' · 예금주 '+guide.holder;
 byId('rNumber').textContent=guide.account;
 byId('rPayAmount').textContent=won(amount);
 byId('copyAccount').onclick=async()=>{
   const digits=guide.account.replace(/\D/g,'');
   try{await navigator.clipboard.writeText(digits);byId('copyStatus').textContent='계좌번호를 복사했습니다.'}
   catch{const t=document.createElement('textarea');t.value=digits;t.readOnly=true;document.body.append(t);t.select();
    const ok=document.execCommand('copy');t.remove();byId('copyStatus').textContent=ok?'계좌번호를 복사했습니다.':digits}
 };
 const mobile=matchMedia('(max-width: 767px)');
 const show=()=>byId('tossBtn').hidden=!(mobile.matches&&CoopCapitalToss.url(guide,amount));
 show();mobile.addEventListener('change',show);
 byId('tossBtn').onclick=()=>{
  const url=CoopCapitalToss.url(guide,amount);if(mobile.matches&&url)location.assign(url)
 };
 byId('joinForm').reset();byId('step-form').replaceChildren();byId('step-form').hidden=true;
 signupReferralController=null;
 byId('receiptCard').hidden=false;byId('receiptCard').focus();scrollTo(0,0);
}

async function handleFormSubmit(event,form){
 event.preventDefault();
 if(busy||finished||discarded)return;
 busy=true;byId('btnSubmit').disabled=true;
 try{
  if(!signupLegalDocuments?.ready){
    try{await legal(signupTenant);byId('btnSubmit').textContent='가입신청서 제출';return openResultModal('최신 약관을 확인해 주세요.')}
    catch{return openResultModal('최신 약관을 불러오지 못했습니다.')}
  }
  byId('feedback').textContent='';
  form.querySelectorAll('.is-invalid-field').forEach(clearFieldWarning);
  const fields=readSignupFields(form);
  if(fields.hasError){
    openResultModal('필수 항목과 약관 동의를 확인해 주세요.');
    (fields.firstErrorInput||form.querySelector('input[required]:not(:checked)[type=checkbox]'))?.focus();return;
  }
  const bad=(field,msg)=>{fields.setError(byId(field));openResultModal(msg);byId(field).focus()};
  if(!byId('verifiedEmail').checkValidity()||(byId('verifiedEmail').value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(byId('verifiedEmail').value)))return bad('verifiedEmail','이메일 주소를 확인해 주세요.');
  if(fields.userType==='개인'){
    if(byId('rrn1').value.length!==6||byId('rrn2').value.length!==7||signupMinorAge()==null)return bad('rrn1','주민등록번호를 확인해 주세요.');
    if(refreshGuardianFields())return bad('rrn1',byId('rrnMsg').textContent);
  }
  if(!/^0\d{1,2}$/.test(byId('p1').value))return bad('p1','연락처를 확인해 주세요.');
  if(!/^\d{6,30}$/.test(byId('accountNo').value))return bad('accountNo','계좌번호를 확인해 주세요.');
  const bank=readSignupBank(fields),amount=readSignupAmount(fields.setError);
  if(!bank||!amount)return;

  const {signupArguments:p_signup}=signupPayload(fields,bank,amount,'direct_join',null);
  const ref=signupReferralController?.prepare(p_signup.p_recommender);
  if(ref?.blocked)return openResultModal(ref.blocked);
  const p_choices=ref?.proofs||(ref?.proof?[ref.proof]:[]);
  p_signup.p_purpose_agreed=byId('agree2').checked;p_signup.p_risk_agreed=byId('agree3').checked;
  const args={p_signup,p_session:joinSession,p_choices};
  form.inert=true;
  const {data,error}=await _supabase.rpc('submit_public_join_v1',args);
  if(error||!data)throw Error('SUBMIT_FAILED');
  if(discarded)return;
  form.inert=false;
  if(data.member_id){
   void callSignupAlert(data.member_id).catch(()=>{});
   receipt(p_signup,data.guide);return;
  }
  if(data.error==='PRIVACY_CONSENT_VERSION_INVALID'){
   form.querySelectorAll('.signup-consent-choice input,#agreeAll').forEach(el=>el.checked=false);
   signupLegalDocuments=null;
   try{await legal(signupTenant)}catch{byId('btnSubmit').textContent='약관 다시 확인';return openResultModal('최신 약관을 불러오지 못했습니다.')}
   return openResultModal('약관이 변경됐습니다. 새 내용을 확인한 뒤 동의해 주세요.');
  }
  if(/^CAPITAL_/.test(data.error)){
   signupCapitalRules=await CoopMemberCapital.load(_supabase,true);renderPresets(true);
   return bad('money',byId('moneyHint').textContent);
  }
  const errors={
   GUARDIAN_SIGNUP_REQUIRED:'만 19세 미만은 보호자 동의 절차가 필요합니다. 조합 사무국으로 문의해 주세요.',
   RATE_LIMITED:'신청 시도가 많습니다. 잠시 후 다시 시도해 주세요.',
   REFERRAL_SELECTION_CHANGED:'추천인을 다시 확인해 주세요.',
   INVALID_SIGNUP_INPUT:'신청인 정보와 계좌번호를 확인해 주세요.',
   INVALID_BIRTH_DATE:'주민등록번호를 확인해 주세요.'
  };
  openResultModal(/_ALREADY_EXISTS$/.test(data.error)?'이미 가입했거나 접수된 정보입니다. 조합 사무국에 문의해 주세요.':errors[data.error]||'신청서를 접수하지 못했습니다. 조합 사무국으로 문의해 주세요.');
 }catch{
  openResultModal('접수 여부를 확인하지 못했습니다. 조합 사무국에 문의해 주세요.');
 }finally{
  busy=false;
  if(!finished&&!discarded){form.inert=false;byId('btnSubmit').disabled=false}
 }
}
addEventListener('pagehide',()=>{
 discarded=true;
 byId('joinForm')?.reset();
 document.body.replaceChildren();
});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
start().catch(e=>{
 const area=byId('loading');if(!area)return;
 area.textContent=e.message==='NOT_READY'?'가입 신청 준비 중입니다. 조합 사무국에 문의해 주세요.':'가입 안내를 불러오지 못했습니다. ';
 if(e.message!=='NOT_READY'){
 const retry=document.createElement('button');retry.className='btn btn-outline-success';retry.textContent='다시 시도';retry.onclick=()=>location.reload();area.append(retry)
 }
});
