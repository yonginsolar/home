// =========================================================================
// 1. Supabase 설정
// =========================================================================
const SUPABASE_URL = 'https://ifdqlwxgqgsvnawmhlfc.supabase.co';
const SUPABASE_KEY = 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
const SUPABASE_PROJECT_REF = 'ifdqlwxgqgsvnawmhlfc';
const SESSION_EXPIRED_NOTICE_KEY = 'member_session_expired_notice_v1';

let _supabase = null;
let curMem = null;
// Only the static, SRI-pinned template is trusted. Cache code readiness, never account data.
// Share in-flight files across entries; leave a failed file eligible for an explicit retry.
const loadPortalModules = (() => {
    const sources = Array.from(document.getElementById('portalMemberModules').content.querySelectorAll('[data-group]'));
    const pending = new Map();
    function load(source) {
        if (pending.has(source)) return pending.get(source);
        const task = new Promise((resolve, reject) => {
            const style = source.localName === 'link';
            const asset = document.createElement(source.localName);
            const ready = () => !source.dataset.export || !!window[source.dataset.export];
            const finish = ok => {
                clearTimeout(timer);
                asset.onload = asset.onerror = null;
                if (ok) resolve();
                else { asset.remove(); reject(new Error('PORTAL_MODULE_UNAVAILABLE')); }
            };
            const timer = setTimeout(() => finish(false), 10000);
            asset.integrity = source.integrity;
            asset.crossOrigin = 'anonymous';
            asset.onload = () => finish(ready());
            asset.onerror = () => finish(false);
            if (style) {
                asset.rel = 'stylesheet';
                asset.href = source.getAttribute('href');
                document.getElementById('portalWidgetStyleAnchor').before(asset);
            } else {
                asset.src = source.getAttribute('src');
                document.head.append(asset);
            }
        });
        pending.set(source, task);
        task.catch(() => pending.delete(source));
        return task;
    }
    return (...groups) => Promise.all(sources.filter(s => groups.includes(s.dataset.group)).map(load));
})();
let portalDirectRevision = 0, portalDocumentRoles = [], portalDeferredViews = null;
function initializeMemberPurposeLayout() {
if (!window.MemberPortalLayout || window.MemberPortalPurposeController) return;
window.MemberPortalPurposeController = MemberPortalLayout.create({
getContext: () => getFamilyRegistrationOwner(),
beforeChange: (from) => {
if (portalProfileSaving || portalApplicationWritePending || portalPartnerWritePending || window.PortalBoardEditor?.busy() || portalOfficialUi?.busy()
    || ['submitApplication','modifyApplication','cancelApplication','submitFamily','requestConnect','disconnectRelation','submitPost'].some(key => window.__memberAppLocks?.[key])) return false;
if (from === 'profile' && portalProfileEditor) delete portalProfileEditor.refundReturn;
++portalDirectRevision;
cancelPortalFamilyList();
loadMemberCapitalRules.cancel?.();
if (typeof invalidateExtraCapitalDepositAccountRead === 'function') invalidateExtraCapitalDepositAccountRead();
cancelPortalCoopOverview();
retainPortalProfileEdit();retainPortalApplicationDraft();retainPortalPartnerDraft();portalOfficialTab='';portalOfficialUi?.leave();
++portalProfileValidationRevision;
++portalApplicationRequest;++portalPartnerRequestRevision;
window.PortalLoginToolRecovery?.cancel();portalIdentityClaim?.suspend();portalLoginMethods?.suspend();
invalidatePortalAddressSearch();invalidatePortalModifyEditor();
closeParticipationHistory(false);
window.PortalBoardDetail?.close(false);window.PortalBoardEditor?.suspend();
memberInformationPortal?.suspend();closeFamilyRegistrationModal();
window.CoopDialog?.cancelAll(window);closeCustomModal();
document.getElementById('btnModalYes').onclick=null;document.getElementById('btnModalNo').onclick=null;
return true;
},
canSwitchFund: () => !(portalApplicationWritePending || window.__memberAppLocks?.submitApplication || window.__memberAppLocks?.modifyApplication || portalOfficialUi?.busy()),
isExtraApplicationReady: () => currentPortalApplicationState(),
isInitialContribution: () => needsInitialContribution(curMem),
initialContributionStatus: () => curMem?.initialContributionStatus,
openApplication: type => toggleTab(type,null,{direct:true}),
renderHistory: (type,title,summary,list) => renderMemberHistory(type,title,summary,list),
canViewDividends: () => canViewMemberDividends(),
isCertificateBusy: () => typeof contributionCertificateBusy !== 'undefined' && Boolean(contributionCertificateBusy),
openContributionCertificate: (trigger, button) => {
if (button && typeof button.onclick === 'function' && !String(button.onclick).includes('downloadCert')) { button.click(); return; }
if (typeof downloadCert === 'function') void downloadCert(trigger);
else button?.click();
},
getMemberCardSnapshot: () => {
const cardState = portalDashboardCardState;
if (cardState?.state === 'error') return { state: 'error' };
const owner = getFamilyRegistrationOwner();
if (!curMem || !owner || cardState?.state !== 'ready' || cardState.owner !== owner) return { state: 'loading' };
const coopName = String(
  (typeof currentMemberCoopName !== 'undefined' && currentMemberCoopName)
  || (typeof coopRuntimeFormalName !== 'undefined' && coopRuntimeFormalName)
  || window.__PUBLIC_SITE_COOP_NAME__
  || (typeof getMembermanageFallbackCoopName === 'function' ? getMembermanageFallbackCoopName() : '')
  || document.getElementById('headerCoopLink')?.textContent
  || '협동조합'
).trim();
const isGroup = typeof isMemberGroupRecord === 'function'
  ? isMemberGroupRecord(curMem)
  : (String(curMem.member_type || '').trim() === '단체' || String(curMem.member_type || '').trim() === 'organization');
const rootId = typeof getRootMemberProfileId === 'function' ? getRootMemberProfileId() : '';
const isOwnPersonal = !isGroup && !!rootId
  && String(curMem.id) === String(rootId)
  && (!curMem.auth_user_id || String(curMem.auth_user_id) === String(curAuth?.id || ''));
const isChild = !isOwnPersonal && !isGroup && (
  (typeof isMemberMinorRecord === 'function' && isMemberMinorRecord(curMem))
  || String(curMem.join_category || '').trim() === '가족'
);
const assetObj = typeof globalAssetSummary !== 'undefined' ? globalAssetSummary : null;
const rawCap = assetObj && 'total_capital' in assetObj ? assetObj.total_capital : curMem.total_capital;
const hasCapital = Boolean(cardState.hasCapital && rawCap !== null && rawCap !== undefined && Number.isFinite(Number(rawCap)));
const canDiv = canViewMemberDividends();
const rawDivNet = assetObj && 'total_dividend_net' in assetObj ? assetObj.total_dividend_net : null;
const hasDividend = Boolean(canDiv && (cardState.hasDividend || (rawDivNet !== null && rawDivNet !== undefined && Number.isFinite(Number(rawDivNet)))));
const overviewUnit=portalCoopOverview?.owner===portalHistoryOwner()?Number(portalCoopOverview.data?.share_unit):null;
const currentUnit=portalCapitalRules?.unit??overviewUnit;
const shareUnit=Number.isSafeInteger(currentUnit)&&currentUnit>0?currentUnit:null;
return {
  state: 'ready',
  coopName,
  displayName: getMemberPreferredDisplayName(curMem) || String(curMem.name || '').trim() || '이름 확인 필요',
  memberId: String(curMem.member_id || '').trim(),
  joinDate: String(curMem.join_date || '').trim(),
  isSiteMember: isSiteMemberPortalProfile(),
  isGroup,
  isOwnPersonal,
  isChild,
  hasCapital,
  totalCapital: hasCapital ? Number(rawCap) : null,
  shareUnit,
  canDividends: canDiv,
  hasDividend,
  dividendNet: hasDividend && rawDivNet !== null && rawDivNet !== undefined && Number.isFinite(Number(rawDivNet)) ? Number(rawDivNet) : null,
  dividendGross: hasDividend && assetObj && Number.isFinite(Number(assetObj.total_dividend_gross)) ? Number(assetObj.total_dividend_gross) : null
};
},
documents: {
getClient: () => _supabase,
onListed: confirmListedDocuments,
getContext: () => getFamilyRegistrationOwner() ? {owner:getFamilyRegistrationOwner(),actor:String(curAuth.id),coop:String(currentMemberCoopId),profile:String(curMem.id),role:curMem.role,officials:portalDocumentRoles,documents:isCoopRuntimeModuleEnabled('documents'),notices:isCoopRuntimeModuleEnabled('site_admin')} : null,
formatDate: value => formatMemberKstDate(value),
openFull: () => openDocumentBox('ALL', null, { full: true })
},
onEnter: (key,settings) => { void preparePortalDirectSections(key,settings); }
});
document.getElementById('portalActivityAccordion')?.addEventListener('toggle',event=>{
  if(event.currentTarget.open && portalDeferredViews)void loadPortalActivityHistory(portalDeferredViews);
});
}
async function preparePortalDirectSections(key,settings={}) {
const owner=getFamilyRegistrationOwner(),revision=++portalDirectRevision;
const current=()=>owner&&owner===getFamilyRegistrationOwner()&&revision===portalDirectRevision&&window.MemberPortalPurposeController?.getSelected()===key;
void loadPortalPurposeExtras(key);
if (key === 'activity' && portalDeferredViews && document.getElementById('portalActivityAccordion')?.open)
  void loadPortalActivityHistory(portalDeferredViews);
if (typeof syncMemberReferralPanels === 'function') syncMemberReferralPanels(key);
if(key==='funds') {
if(portalOfficialContext()?.key!==portalOfficialOwner)void loadPortalOfficialMenu().catch(()=>{});
syncWithdrawRefundAccountUi();
if(settings.reason==='extra-capital-link')await Promise.resolve();
else if(settings.reason!=='application') {
const activeFund = window.MemberPortalPurposeController?.getSelectedFund?.() || 'extra';
const activePanel = document.getElementById('tab'+activeFund.charAt(0).toUpperCase()+activeFund.slice(1));
// A same-profile layout refresh must not reopen the already visible form:
// toggleTab would invalidate a pending confirmation even without a user switch.
const sameForm = settings.reason === 'refresh' && currentPortalApplicationState()
    && activePanel && !activePanel.classList.contains('hidden');
if (current() && activeFund && !sameForm) await toggleTab(activeFund,null,{restore:true,direct:true});
}
} else if(key==='profile') {
if(current())syncHcrecReferralProfile();
setProfileDetailsExpanded(true);
if(current()&&canUsePortalPartner())void toggleTab('partner',null,{restore:true});
} else if(key==='summary') {
void readPortalCoopOverview();
}
}
let portalCoopOverview=null, portalPlantWidget=null;
// Only resume an interrupted, still-open detail. A completed read or a
// visible error must never trigger an automatic query on every tab switch.
function syncPortalPlantVisibility() {
if (!portalPlantWidget) return;
if (document.hidden || window.frameElement?.hidden) { portalPlantWidget.suspend(); return; }
syncPortalScheduleDay();
if (!document.querySelector('#portalPlantRows .member-widget-retry')) void portalPlantWidget.resume();
}
document.addEventListener('visibilitychange',syncPortalPlantVisibility);
window.addEventListener('focus',syncPortalScheduleDay);
function syncPortalScheduleDay(){
const state=portalCoopOverview;
if(!state?.data||document.hidden||window.frameElement?.hidden||
   state.owner!==portalHistoryOwner()||window.MemberPortalPurposeController?.getSelected()!=='summary')return;
const day=formatMemberKstDate(new Date());
if(state.day!==day)renderPortalSchedule(state.data,day);
}
function renderPortalSchedule(data,day=formatMemberKstDate(new Date())){
const widgets=window.CoopMemberPortalWidgets, schedule=widgets.currentSchedule(data.schedule,day);
widgets.renderSchedule(document.getElementById('portalScheduleRows'),schedule);
document.getElementById('portalScheduleCard').hidden=!schedule.length;
document.getElementById('portalCoopOverview').hidden=!schedule.length&&!data.plants?.count;
portalCoopOverview.day=day;
}
window.addEventListener('pagehide',()=>portalPlantWidget?.suspend());
window.addEventListener('pageshow',event=>{if(event.persisted)syncPortalPlantVisibility();});
if(window.frameElement)new MutationObserver(syncPortalPlantVisibility)
    .observe(window.frameElement,{attributes:true,attributeFilter:['hidden']});
function resetPortalCoopOverview() {
cancelPortalCoopOverview();
portalCoopOverview=null;
portalPlantWidget?.update(null,'');
const root=document.getElementById('portalCoopOverview');
if(root)root.hidden=true;
document.getElementById('portalScheduleRows')?.replaceChildren();
}
function cancelPortalCoopOverview() {
portalPlantWidget?.suspend();
portalCoopOverview?.run?.cancel();
if(portalCoopOverview)portalCoopOverview.run=null;
}
async function readPortalCoopOverview(force=false) {
const owner=portalHistoryOwner(), panel=window.MemberPortalPurposeController;
const target=document.getElementById('portalCoopOverview');
if(!owner||!target||panel?.getSelected()!=='summary')return;
const c=String(currentMemberCoopId);
if(portalCoopOverview?.owner!==owner)portalCoopOverview={owner,data:null,run:null};
const state=portalCoopOverview;
if(state.data&&!force){renderPortalCoopOverview(state.data,owner);return;}
if(state.run)return;
const controller=new AbortController(),run={};
let timer,finish;
const cancelled=new Promise(resolve=>{finish=resolve;});
run.cancel=()=>{finish(null);controller.abort();};
state.run=run;
const current=()=>state===portalCoopOverview&&state.run===run&&owner===portalHistoryOwner()&&panel?.getSelected()==='summary';
const retry=document.getElementById('portalOverviewRetry');
retry.hidden=true;
try{
const query=_supabase.rpc('get_member_portal_overview',{p_section:'summary'});
const result=await Promise.race([
Promise.all([query.abortSignal(controller.signal),loadPortalModules('overview')]).then(([data])=>data),cancelled,
new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('PORTAL_OVERVIEW_TIMEOUT'));},10000);})
]);
if(!current()||!result)return;
if(result.error||!window.CoopMemberPortalWidgets)throw result.error||Error('PORTAL_WIDGETS_UNAVAILABLE');
if(!result.data||result.data.coop_id!==c){target.hidden=true;return;}
state.data=result.data;
renderPortalCoopOverview(result.data,owner);
}catch(_){
if(!current())return;
retry.hidden=false;target.hidden=false;
retry.onclick=()=>void readPortalCoopOverview(true);
}finally{
clearTimeout(timer);
if(state.run===run)state.run=null;
}
}
function renderPortalCoopOverview(data,owner) {
const find=id=>document.getElementById(id), widgets=window.CoopMemberPortalWidgets;
window.MemberPortalPurposeController?.syncCard?.();
portalPlantWidget??=widgets.createPlantCard(find('portalPlantCard'),{
  prefix:'portalPlant',
  isCurrent:()=>!!portalCoopOverview&&portalCoopOverview.owner===portalHistoryOwner()
    &&window.MemberPortalPurposeController?.getSelected()==='summary'&&!document.hidden&&!window.frameElement?.hidden,
  async loadDetails(signal){
    const c=String(currentMemberCoopId);
    const {data,error}=await _supabase.rpc('get_member_portal_overview',{p_section:'plants'}).abortSignal(signal);
    if(error||data?.coop_id!==c)throw error||Error('PORTAL_PLANTS_SCOPE');
    return data.plants?.rows;
  }
});
portalPlantWidget.update(data.plants,owner);
renderPortalSchedule(data);
find('portalOverviewRetry').hidden=true;
}
function openHcrecCapitalShortcut(currentProfileLoad){
const shortcut=window.CoopHcrecCapitalShortcut,controller=window.MemberPortalPurposeController;
const access=memberAccessContext;
if(!shortcut?.hasIntent()||!controller?.isDirect||document.hidden||window.frameElement?.hidden||!currentPortalApplicationState())return false;
const active=document.activeElement;
const extraMenu=document.querySelector('.menu-btn[onclick*="toggleTab(\'extra\'"]');
return shortcut.enter({actor:curAuth?.id,coop:currentMemberCoopId,context:portalPlatformContext,member:curMem,rootProfile:getRootMemberProfileId(),mode:access?.access_mode,
eligible:access?.found===true && String(access.profile_id)===String(curMem?.id) && shortcut.isPortalCoop(access.coop_id,portalPlatformContext)
    && ['정상','active','normal'].includes(String(curMem?.status||'').trim().toLowerCase()) && !isSiteMemberPortalProfile()
    && !!extraMenu&&!extraMenu.hidden&&!extraMenu.classList.contains('hidden'),
current:currentProfileLoad,
consume(){try{history.replaceState(history.state,'', '/membermanage');}catch(_){}},
showFunds:()=>{controller.selectFund?.('extra',{invoke:false});return controller.show('funds',{reason:'extra-capital-link'});},
openExtra(){
controller.selectFund?.('extra',{invoke:false});
void toggleTab('extra',null,{direct:true});
const heading=document.getElementById('portalExtraCapitalHeading');
if(currentProfileLoad()&&heading?.isConnected&&!heading.closest('.portal-direct-card[hidden]')
  && (!active||active===document.body||active===document.documentElement||active.closest('#loginSection')))heading.focus();
}});
}
async function loadPortalPurposeExtras(key) {
const state=portalDeferredViews;
const current=()=>state&&state===portalDeferredViews&&state.owner===getFamilyRegistrationOwner()&&state.revision===portalProfileLoadRevision;
if(!current())return;
if(key==='activity'&&state.startCards){
  const start=state.startCards;state.startCards=null;start();
}
if(isSiteMemberPortalProfile())return;
if(key==='profile') {
if(!state.profile){state.profile=true;void refreshMemberInformation(curMem);}
if(!portalFamilyListView || portalFamilyListView.owner!==state.owner)void loadFamilyList(state.member);
else syncPortalFamilyListUi();
}
if(key!=='activity')return;
window.PortalBoardEditor?.ready();
if(!state.activity){state.activity=true;void loadQuizPilotEntry();void loadBoard('free',null,20);}
if(!state.badgeReady&&!state.badgeStage)await loadPortalBadges(state);
}
function resetPortalBadges() {
  window.Badges?.clearCatalog?.();
  document.getElementById('ptBadgePreview')?.replaceChildren();
  portalDeferredViews?.badgeStage?.remove();
  portalDeferredViews=null;
  document.getElementById('badgeContainer')?.replaceChildren();
  resetBadgeDetail();
}
function resetBadgeDetail() {
  const hint=document.createElement('span');
  hint.className='text-muted';
  hint.textContent='뱃지를 눌러 상세 정보를 확인하세요.';
  document.getElementById('selectedBadgeInfo')?.replaceChildren(hint);
}
async function loadPortalBadges(state) {
  const current=()=>state===portalDeferredViews&&state.owner===getFamilyRegistrationOwner()
    &&state.revision===portalProfileLoadRevision&&state.badgeStage===stage;
  state.badgeStage?.remove();
  const stage=document.createElement('div');
  stage.id='portalBadgeStage-'+state.revision;
  stage.hidden=true;stage.setAttribute('aria-hidden','true');
  state.badgeStage=stage;state.badgeReady=false;
  document.body.append(stage);
  const target=document.getElementById('badgeContainer');
  resetBadgeDetail();
  target.textContent='배지를 불러오는 중입니다.';
  try {
    await loadPortalModules('badges');
    if(!current())return;
    if(state.member===getRootMemberProfileId())await loginBadgeGrantRun?.promise;
    if(!current())return;
    await ensureProfileBadgesGranted(state.member);
    if(!current())return;
    await Badges.render(stage.id,state.member,_supabase);
    if(current()){target.replaceChildren(...stage.childNodes);state.badgeReady=true;}
  } catch(error) {
    if(current()){
      const note=document.createElement('div');
      note.className='small text-muted w-100 text-center py-3';
      target.replaceChildren(note);
      showHallRetry(note,'배지를 불러오지 못했습니다.',()=>{
        if(note.isConnected&&state===portalDeferredViews&&!state.badgeStage)void loadPortalBadges(state);
      });
    }
  } finally {
    stage.remove();
    if(state.badgeStage===stage)state.badgeStage=null;
  }
}
let portalIdentityClaim = null;
let portalLoginMethods = null;
const EXISTING_MEMBER_CONNECT_INTENT='member_existing_connect_intent_v1';
let organizationEmailEntry = new URLSearchParams(location.search).get('connect')==='org';
let portalConnectIntent=false,portalSignupEntryPath=null,retryPortalBranding=null;
function existingMemberConnectRequested(){
 if(organizationEmailEntry)return false;
 try{return portalConnectIntent||sessionStorage.getItem(EXISTING_MEMBER_CONNECT_INTENT)===location.hostname;}catch(_){return portalConnectIntent;}
}
function markPortalConnect(){
 portalConnectIntent=true;
 try{sessionStorage.setItem(EXISTING_MEMBER_CONNECT_INTENT,location.hostname);}catch(_){}
}
function clearPortalConnect(){
 portalConnectIntent=false;
 try{sessionStorage.removeItem(EXISTING_MEMBER_CONNECT_INTENT);}catch(_){}
 const banner=document.getElementById('portalConnectBanner');if(banner)banner.hidden=true;
 portalIdentityClaim?.discard();
 updatePortalLoginHelp();
}
function resetPortalLinkState(){
 clearPortalConnect();
 clearManualMatchState();
 if(document.getElementById('socialEmailVerifyModal')?.style.display==='flex')closeSocialEmailVerificationModal();
}
(function requestPortalConnection(){
 const url=new URL(location.href);
 if(organizationEmailEntry){
  try{sessionStorage.removeItem(EXISTING_MEMBER_CONNECT_INTENT);}catch(_){}
  document.getElementById('btnExistingMemberConnect').parentElement.hidden=true;
  document.getElementById('portalLoginEmailGuide').textContent='가입 신청서에 적은 단체 이메일을 입력해 주세요.';
 }
 if(url.searchParams.get('connect')==='1'){
  markPortalConnect();
  url.searchParams.delete('connect');
  history.replaceState(history.state,'',url.pathname+url.search+url.hash);
 }
 document.getElementById('portalConnectBanner').hidden=!existingMemberConnectRequested();
})();
function choosePortalConnection(user,message){
 if(organizationEmailEntry){
  curAuth=null;
  loginOtpFlow?.invalidate();
  showOnly('loginSection');
  showLoading(false);
  setLoginOtpStatus('단체 이메일을 확인해 주세요. 연결이 어려우면 조합 사무국에 문의해 주세요.');
  return;
 }
 if(isDirectSocialPortalSession(user)&&!user.email_confirmed_at){
   openSocialEmailVerificationModal();return;
 }
 if(message==='ambiguous_email'){
  document.getElementById('manualMatchModal').style.display='flex';
  void loadDuplicateEmailCandidates(user.email||'');return;
 }
 openPortalIdentityClaim();
}
function openExistingMemberConnect(){
const panel=document.getElementById('existingMemberConnectPanel'),button=document.getElementById('btnExistingMemberConnect');
panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));
if(!panel.hidden)panel.querySelector('button').focus({preventScroll:true});
}
// Both public branding and the signed-in portal snapshot already carry this setting.
function portalProviderEnabled(kind) {
    const keys=portalPlatformContext?.platform_features?.portal_login_providers;
    return !organizationEmailEntry && (kind==='kakao'||kind==='naver') && Array.isArray(keys) && keys.includes(kind)
        && (!currentMemberCoopId || currentMemberCoopId===portalPlatformContext.coop_id);
}
function canStartPortalProvider(kind) {
    return portalProviderEnabled(kind) && window.BrowserEnvGuard?.blockedProvider?.() !== kind;
}
function updatePortalLoginHelp() {
    window.BrowserEnvGuard?.showLoginHelp?.(document.getElementById('portalExternalHelp'),portalProviderEnabled,existingMemberConnectRequested());
}
function renderPortalProviders() {
    const kakao=canStartPortalProvider('kakao'),naver=canStartPortalProvider('naver');
    updatePortalLoginHelp();
    const config=window.__AUTH_BROKER_CONFIG__.enabledProviders;
    config.kakao=kakao;
    config['custom:naver']=naver;
    document.querySelectorAll('[data-portal-provider]').forEach(button=>{
        button.hidden=!canStartPortalProvider(button.dataset.portalProvider);
    });
    document.getElementById('portalSocialLogin').hidden=!kakao&&!naver;
    const label=document.getElementById('portalSocialHint');
    const providers=[kakao?'카카오':'',naver?'네이버':''].filter(Boolean).join('·');
    label.textContent=providers?'처음 방문한 조합원도 '+providers+'로 로그인 후 바로 연결할 수 있어요.':'';
    document.getElementById('portalConnectBanner').textContent='조합원 정보 연결을 시작합니다. '+(providers?'자주 쓰시는 '+providers+' 또는 이메일':'이메일')+'로 로그인해 주세요.';
}
function beginExistingMemberConnect(method){
if(method!=='email'&&!canStartPortalProvider(method))return;
markPortalConnect();
updatePortalLoginHelp();
if(method==='email'){document.getElementById('portalLoginEmailGuide').textContent='연결할 본인의 이메일을 입력해 주세요.';document.getElementById('emailInput').focus({preventScroll:true});return;}
if(method==='kakao')return startKakaoLogin();
if(method==='naver')return startNaverLogin();
}
function canManageActivePortalLoginMethods(){return (portalProviderEnabled('kakao')||portalProviderEnabled('naver'))&&canLinkActivePortalProfile()&&curMem?.member_type==='개인';}
const PortalLoginToolRecovery=(()=>{
 let dialog,notice,retry,close,owner=null,epoch=0,trigger=null;
 const key=()=>canManageActivePortalLoginMethods()?[curAuth?.id,currentMemberCoopId,curMem?.id].join('|'):'';
 function cancel(restore=false){++epoch;owner=null;if(!dialog?.open)return;const focus=document.activeElement,mayRestore=dialog.contains(focus)||focus===document.body;dialog.close();if(restore&&mayRestore&&trigger?.isConnected&&!trigger.disabled)trigger.focus({preventScroll:true});trigger=null;}
 async function ensure(){
  await loadPortalModules('methods');
  if(window.MemberLoginMethods?.version!=='1.0.7')throw Error('LOGIN_TOOL_VERSION');
 }
 function build(){if(dialog)return;
  dialog=document.createElement('dialog');dialog.className='portal-login-tool-recovery';dialog.setAttribute('aria-labelledby','portal-login-tool-title');
  const style=document.createElement('style');style.textContent='.portal-login-tool-recovery{box-sizing:border-box;width:min(520px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;border:1px solid var(--theme-border,#cbd5e1);border-radius:16px;padding:22px;background:var(--theme-surface,#fff);color:var(--theme-text,#172033);font:inherit;word-break:keep-all;overflow-wrap:anywhere}.portal-login-tool-recovery::backdrop{background:#0f172a75}.portal-login-tool-recovery h2{margin:0 0 14px;font-size:1.2em}.portal-login-tool-recovery footer{display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end}.portal-login-tool-recovery button{min-height:44px;max-width:100%;font:inherit;padding:9px 16px;border:1px solid #94a3b8;border-radius:9px;white-space:normal;background:var(--theme-surface,#fff);color:inherit}.portal-login-tool-recovery button:focus-visible{outline:3px solid #328a51;outline-offset:3px}';document.head.append(style);
  const title=document.createElement('h2');title.id='portal-login-tool-title';title.textContent='로그인 방법 관리';notice=document.createElement('p');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');close=document.createElement('button');close.type='button';close.textContent='닫기';close.onclick=()=>cancel(true);retry=document.createElement('button');retry.type='button';retry.textContent='다시 불러오기';retry.onclick=async()=>{
   if(retry.disabled||!owner)return;const current=owner,t=epoch;retry.disabled=true;notice.textContent='로그인 관리 화면을 불러오고 있어요…';
   const active=()=>dialog.open&&owner===current&&epoch===t&&current===key()&&!document.hidden;
   try{await ensure();if(!active())return;const focus=document.activeElement,mayOpen=dialog.contains(focus)||focus===document.body;cancel(false);if(mayOpen)openPortalLoginMethods();}
   catch{if(active())notice.textContent='로그인 관리 화면을 불러오지 못했어요. 연결 상태를 확인한 뒤 다시 불러와 주세요.';}
   finally{if(active())retry.disabled=false;}
  };
  const footer=document.createElement('footer');footer.append(close,retry);dialog.append(title,notice,footer);document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{e.preventDefault();cancel(true);});dialog.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Tab'){const nodes=[close,retry].filter(n=>!n.disabled);if((e.shiftKey&&document.activeElement===nodes[0])||(!e.shiftKey&&document.activeElement===nodes.at(-1))){e.preventDefault();(e.shiftKey?nodes.at(-1):nodes[0]).focus({preventScroll:true});}}});
  window.addEventListener('pagehide',()=>cancel());document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});new MutationObserver(()=>{if(owner&&owner!==key())cancel();}).observe(document.body,{childList:true,subtree:true});
 }
 function open(){
   const current=key();if(!current||document.hidden)return;
   build();if(dialog.open)return;
   owner=current;++epoch;trigger=document.activeElement;
   retry.disabled=false;dialog.showModal();close.focus({preventScroll:true});
   void retry.onclick();
 }
 return Object.freeze({open,cancel});
})();
window.PortalLoginToolRecovery=PortalLoginToolRecovery;
function openPortalLoginMethods(){
if(!canManageActivePortalLoginMethods())return;
if(!window.MemberLoginMethods)return PortalLoginToolRecovery.open();
if(!portalLoginMethods)portalLoginMethods=MemberLoginMethods.create({client:_supabase,
 providerEnabled:portalProviderEnabled,canStart:canStartPortalProvider,
 getContext:()=>({actor:curAuth?.id,coopId:currentMemberCoopId,memberId:curMem?.id,allowed:canManageActivePortalLoginMethods()}),
 onLink:kind=>kind==='kakao'?startKakaoLinking():startNaverLinking(),
 onUpdated:(kind,user)=>{if(!canManageActivePortalLoginMethods()||user?.id!==curAuth?.id)return;curMem[kind==='kakao'?'kakao_id':'naver_id']=null;curAuth=user;syncSocialLinkButtons();}
});
return portalLoginMethods.open();
}
function continueLinkedMember() {
 resetPortalLinkState();
 if(!curAuth?.id)return;
 // The claim has committed. Resolve permissions once and enter the owner's profile.
 try{sessionStorage.removeItem('lastActiveProfile');}catch(_){}
 portalPendingAccessActor=curAuth.id;
 return handleLoginSuccess(curAuth);
}
function openPortalIdentityClaim() {
if (document.getElementById('typePhone')?.checked && !ERPNumberInput.reportContacts('manualPhone')) return;
if(!window.MemberIdentityClaim)return showModal('연결 화면을 불러오지 못했어요. 잠시 후 다시 열어 주세요.');
if(!portalIdentityClaim)portalIdentityClaim=MemberIdentityClaim.create({client:_supabase,
canStart:canStartPortalProvider,login:kind=>kind==='kakao'?startKakaoLogin(true):startNaverLogin(true),
resume:async provider=>{try{await _supabase.auth.signOut({scope:'local'})}catch{}return provider==='kakao'?startKakaoLogin():startNaverLogin()},
getOwner:()=>curAuth?.id,getHost:()=>window.CoopRouteGuard?.getPublicRuntimeHost?.(window.location)||location.hostname,
getCoop:()=>currentMemberCoopId||portalPlatformContext?.coop_id,
portal:{email:returnToEmailOtpLogin,logout:returnToEmailOtpLogin,cancel:()=>{
 resetPortalLinkState();
 if(curAuth?.id)document.getElementById('manualMatchModal').style.display='flex';
}},
onContinue:continueLinkedMember});
document.getElementById('manualMatchModal').style.display='none';
return portalIdentityClaim.open({name:document.getElementById('manualName').value,phone:document.getElementById('manualPhone').value});
}
let curAuth = null;
// Personal drafts stay in this page's memory, keyed by authenticated owner/coop/profile.
let portalDashboardCardState = { state: 'loading', owner: '', hasCapital: false, hasDividend: false };
const portalProfileDrafts = new Map();
const portalProfileSubmitted = new Map(); // In-memory inputs tied to one unresolved, opaque receipt.
let portalProfileEditor = null;
let portalProfileDraftOwner = '';
let portalProfileSaving = false;
let portalProfileWriteAttempt = null;
let portalProfileLoadRevision = 0;
let portalProfileLoadController = null;
let portalIncomingConnectRequest = null;
let portalIncomingConnectAnswer = null;
let portalProfileValidationRevision = 0;
let portalProfileReadFailure = null;
let portalProfileRetryRevision = 0;
let portalProfileDirectoryRevision = 0;
let portalProfileDirectoryPending = null;
let portalProfileDirectoryFailure = null;
let portalAddressSearch = null;
let portalPublicBrandingRevision = 0;
let portalPlatformContext=null,portalPlatformRead=null;
let portalCertificateAssetIntent = null;
let portalConfettiPending = null;
const portalFeatureAssets = (() => {
const assets = {
fileRetry: ['/shared/file_retry_v2.js?v=cf-781c0715303c851f0133b07fc4e36732','sha384-I8yME3pufZoSIJKRBi23JKfDg8wogK8OPnucD2sIyOBtIKNOZrIzXCpQDRVBrAk6',()=>!!window.CoopFileRetry?.begin],
photoInput: ['/shared/photo_input_v1.js?v=cf-78562fd69c0b5aebf01027eae7df924d','sha384-0hqtjUHow5w71Vtj+2/MmG518H62hGpSThi485VG/dc3aMKIQfti5HOsNVq8ZjT1',()=>window.CoopPhotoInput?.version==='1.0.0'],
confetti: ['/shared/vendor/canvas-confetti-1.9.2/confetti.browser.min.js?v=1.9.2','sha384-xgNdoEQu0JeBEAN3/f7mrS+EPOsrmARCvhS7PEpk7QI2wvo4YOF3xY3EjQGKHAY9',()=>typeof window.confetti==='function'],
// The supported Kakao URL does not respond with CORS for a cross-origin SRI request.
postcode: ['https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js','',()=>typeof (window.kakao?.Postcode||window.daum?.Postcode)==='function'],
certificateTemplate: ['/shared/certificate_template_v1_3.js','sha384-hbU+QQmJMPZbS/hfuJjPqyFjH2Wr0UDkNS1k8ixxnimFhSTaz+jqvDLuYSWwM5fF',()=>typeof window.CoopCertificateTemplate?.paintContribution==='function'],
certificateGenerator: ['/cert_generator_print_v2.js','sha384-gkrKKIJ/NAACYBWbUOsLowl64dTt5QROXuexTr8XQm3Dn5zEPtquOh9q004B2GNU',()=>typeof generateContributionCert==='function'&&typeof prepareContributionCertCompanyProfile==='function'],
certificatePreview: ['/shared/contribution_cert_preview_v1_3_2.js?v=cf-c09001f374a85b1e7db0f22831d77b65','sha384-iPRqrNzx632HhqPon+iHRyupRs0FZ3mpySX3t4RCZ7jxlApPpCaOq9YueXHpuVJm',()=>typeof window.ContributionCertPreview?.start==='function'],
certificateRequest: ['/shared/erp_request_receipt_v1.js?v=cf-766776673f93edec9df1eb93ba021f78','sha384-u3qKgkf4XhKTzrobi0t24KGKGw4s/27aZxZuyYlTsZUoaqLirqPKrf6ziysdzuZM',()=>typeof window.CoopWriteReceipt?.certificate==='function'],
officialPortal: ['/shared/member_official_portal_v2.js?v=cf-4c696bfd2f4de9eef7badbabcbab3e90','sha384-B4+JwIeToilsBfePmuLkBMZ0duO8bxhT0uSYyTcKJgNq2tAmw8LB5liT3J8koOEb',()=>typeof window.MemberOfficialPortal?.attach==='function']
};
const pending = new Map();
function load(name) {
const [src,integrity,ready] = assets[name];
if (ready()) return Promise.resolve();
if (pending.has(name)) return pending.get(name);
const task = new Promise((resolve,reject)=>{
const script = document.createElement('script');
const finish = ok=>{
  clearTimeout(timer);
  script.onload=script.onerror=null;
  if (ok) resolve();
  else { script.remove(); reject(new Error('PORTAL_ASSET_UNAVAILABLE')); }
};
const timer = setTimeout(()=>finish(false),15000);
script.src=src;
if (integrity) { script.integrity=integrity;script.crossOrigin='anonymous'; }
script.onload=()=>finish(ready());
script.onerror=()=>finish(false);
document.head.append(script);
}).finally(()=>pending.delete(name));
pending.set(name,task);
return task;
}
const viewTools=['certificateTemplate','certificateGenerator','certificatePreview'];
const issueTools=[...viewTools,'certificateRequest'];
return {load,
  certificateView:()=>Promise.all(viewTools.map(load)),
  pdfOutput:()=>Promise.all([ensureCertPdfReady(),getCertPretendardFontBase64()]),
  certificateReady:()=>issueTools.every(name=>assets[name][2]()),
  certificate:()=>Promise.all(issueTools.map(load))
};
})();
let portalOfficialUi=null,portalOfficialRows=[],portalOfficialOwner='',portalOfficialTab='',portalOfficialRead=null;
function clearOfficialMenuError(){
 document.getElementById('portalOfficialMenuError')?.remove();
}
function showOfficialMenuError(){
 clearOfficialMenuError();
 const anchor=document.getElementById('portalFundTab-official')||document.getElementById('menuBtnOfficial');
 if(!anchor?.parentElement)return;
 const note=document.createElement('div'),retry=document.createElement('button');
 note.id='portalOfficialMenuError';note.className='small text-secondary my-2';note.setAttribute('role','status');
 note.textContent='내 직책을 확인하지 못했습니다. ';
 retry.type='button';retry.className='btn btn-sm btn-outline-secondary';retry.textContent='다시 확인';
 retry.onclick=()=>void loadPortalOfficialMenu();
 note.append(retry);anchor.parentElement.after(note);
}
function portalOfficialContext(){
const actor=curAuth?.id,member=curMem?.id,coop=currentMemberCoopId;
if(!actor||!member||!coop||!['개인','단체'].includes(curMem.member_type)
 || !['정상','active'].includes(curMem.status))return null;
const isOwnPerson=curMem.member_type==='개인'&&String(member)===getRootMemberProfileId();
const end=isOwnPerson&&curMem.manager_id ? guardianEndsAt(curMem) : 0;
const official=isOwnPerson&&(!curMem.manager_id || (curMem.auth_user_id===actor&&end>0&&end<=Date.now()));
return {actor,member,coop,official,key:JSON.stringify([actor,member,coop,portalProfileLoadRevision])};
}
function resetPortalOfficial(){
portalOfficialRead?.controller.abort();
portalOfficialRead=null;clearOfficialMenuError();
portalOfficialUi?.clear();portalOfficialRows=[];portalOfficialOwner='';portalOfficialTab='';
document.getElementById('portalOfficialCertificates')?.replaceChildren();
const button=document.getElementById('menuBtnOfficial');
if(button){button.hidden=true;button.classList.add('hidden');}
document.getElementById('tabOfficial')?.classList.add('hidden');
}
function updatePortalOfficialRows(rows,key){
const c=portalOfficialContext();if(c?.key!==key||!c.official)return;
if(!Array.isArray(rows))return;
clearOfficialMenuError();portalOfficialOwner=key;portalOfficialRows=rows;
const button=document.getElementById('menuBtnOfficial');
button.hidden=!portalOfficialRows.length;button.classList.toggle('hidden',button.hidden);
const portal=window.MemberPortalPurposeController;
// Do not restart an open contribution form when only the officer menu changed.
if(portal?.isDirect && portal.getSelected()==='funds' && portalOfficialTab==='extra') portal.syncFundOptions();
else portal?.refresh();
if(portalOfficialTab==='cert')portalOfficialUi?.activate(c,portalOfficialRows,'cert');
}
async function readPortalOfficeList(name,args,signal){
 const {data,error}=await readPortalEntryRpc(name,args,signal);
 if(error)throw Error('OFFICIAL_LIST');
 if(name==='member_list_my_official_positions'&&(!Array.isArray(data)||!data.every(row=>
   row?.id!=null&&String(row.id).trim()&&typeof row.role==='string'&&row.role.trim()&&
   ['active','resignation_pending'].includes(row.status))))throw Error('OFFICIAL_LIST');
 return data;
}
async function loadPortalOfficialMenu(){
 const c=portalOfficialContext();if(!c?.official)return;
 if(portalOfficialRead?.key===c.key)return portalOfficialRead.promise;
 clearOfficialMenuError();
 const job={key:c.key,controller:new AbortController()};portalOfficialRead=job;
 const current=()=>portalOfficialRead===job&&portalOfficialContext()?.key===c.key;
 job.promise=Promise.resolve().then(async()=>{
  if(!current())return;
  const rows=await readPortalOfficeList('member_list_my_official_positions',{p_coop:c.coop,p_member:c.member},job.controller.signal);
  if(current())updatePortalOfficialRows(rows,c.key);
 }).catch(()=>{if(current())showOfficialMenuError();})
   .finally(()=>{if(portalOfficialRead===job)portalOfficialRead=null;});
 return job.promise;
}
async function showPortalOfficialTab(type){
portalOfficialTab=type;
const c=portalOfficialContext();
if(!c||!['official','cert'].includes(type)||(type==='official'&&!c.official)){portalOfficialUi?.leave();return;}
try{
 await portalFeatureAssets.load('officialPortal');
 if(portalOfficialContext()?.key!==c.key||portalOfficialTab!==type)return;
 if(!portalOfficialUi)portalOfficialUi=window.MemberOfficialPortal.attach({
  positions:document.getElementById('tabOfficial'),certificates:document.getElementById('portalOfficialCertificates'),
  getContext:portalOfficialContext,
  read:async(name,args)=>{
   if(name==='member_list_my_official_positions'||name==='member_official_dividend_available')
    return readPortalOfficeList(name,args);
   const r=await _supabase.rpc(name,args);
   if(r.error)throw Error('현재 처리 상태를 확인해 주세요.');
   return r.data;
  },
  invoke:async body=>{
   const r=await _supabase.functions.invoke('member-official-document',{body});
   if(!r.error)return r.data;
   let code='';const response=r.error.context;
   try{code=(await response?.json())?.code||'';}catch(_){}
   const messages={BAD_INPUT:'사임 희망일과 사유를 확인해 주세요.',INVALID_SIGNATURE:'서명을 다시 확인해 주세요.',
    SEAL_UNAVAILABLE:'조합 직인이 등록되어 있는지 확인해 주세요.',UNAVAILABLE:'직책 또는 지급 내역이 변경되었습니다. 현재 상태를 확인해 주세요.'};
   const err=Error(messages[code]||'문서 처리 결과를 확인하지 못했습니다.');
   err.definite=(response?.status===400||response?.status===403);throw err;
  },
  file:async path=>{if(!path)throw Error('이 문서를 열 수 없습니다.');const r=await _supabase.storage.from('official-documents').download(path);if(r.error||!r.data)throw Error('사임서를 불러오지 못했습니다.');return r.data;},
  changed:rows=>{const verified=portalOfficialContext();if(verified)updatePortalOfficialRows(rows,verified.key);}
 });
 portalOfficialUi.activate(c,portalOfficialOwner===c.key?portalOfficialRows:[],type);
}catch(_){
 if(portalOfficialContext()?.key!==c.key||portalOfficialTab!==type)return;
 if(type==='official')document.getElementById('tabOfficial').textContent='내 직책을 불러오지 못했습니다. 메뉴에서 다시 열어 주세요.';
 else document.getElementById('portalOfficialCertificates').textContent='증명서를 불러오지 못했습니다. 메뉴에서 다시 열어 주세요.';
}
}
function setPortalCertificateAssetStatus(message='', retry=null) {
const status=document.getElementById('memberCertificateAssetStatus');
const button=document.getElementById('retryMemberCertificateAssets');
document.getElementById('memberCertificateAssetMessage').textContent=message;
status.hidden=!message;
button.hidden=!retry;
button.onclick=retry;
}
function invalidatePortalAddressSearch() {
portalAddressSearch?.opener?.removeAttribute('aria-busy');
portalAddressSearch = null;
const layer = document.getElementById('layer');
if (layer) layer.style.display = 'none';
}
for (const id of ['editAddrMain','editAddrDetail']) document.getElementById(id)?.addEventListener('input',invalidatePortalAddressSearch);

function setPortalProfileDirectoryStatus(message, busy = false) {
const panel = document.getElementById('profileDirectoryStatus');
const text = document.getElementById('profileDirectoryMessage');
const button = document.getElementById('btnRetryManagedProfiles');
if (text) text.textContent = message || '';
if (panel) panel.classList.toggle('hidden', !message);
if (button) {
button.disabled = busy;
button.textContent = busy ? '조회 중...' : '다시 시도';
}
}

function invalidatePortalProfileDirectoryRead(clear = false) {
const interrupted = portalProfileDirectoryPending;
++portalProfileDirectoryRevision;
portalProfileDirectoryPending = null;
if (clear) {
portalProfileDirectoryFailure = null;
setPortalProfileDirectoryStatus('');
document.getElementById('profileSwitcher')?.classList.add('hidden');
document.getElementById('profileListMenu')?.replaceChildren();
} else {
// The old read must stay invalid, but a current-owner refresh must not lose its retry path.
if (interrupted && interrupted.actor === String(curAuth?.id || '') && interrupted.coop === String(currentMemberCoopId || '')
    && interrupted.rootContext === String(getRootMemberProfileId() || '')) {
portalProfileDirectoryFailure = {actor:interrupted.actor,coop:interrupted.coop,root:interrupted.root,rootContext:interrupted.rootContext,interrupted:true};
}
const failed = portalProfileDirectoryFailure;
const owned = failed && failed.actor === String(curAuth?.id || '') && failed.coop === String(currentMemberCoopId || '')
    && failed.rootContext === String(getRootMemberProfileId() || '');
if (!owned) portalProfileDirectoryFailure = null;
setPortalProfileDirectoryStatus(owned ? (failed.interrupted ? '프로필 목록을 다시 확인해 주세요.' : '프로필 목록을 불러오지 못했습니다.') : '');
}
}

async function retryManagedProfiles() {
const failed = portalProfileDirectoryFailure;
if (portalProfileSaving || !failed || failed.actor !== String(curAuth?.id || '')
    || failed.coop !== String(currentMemberCoopId || '') || failed.rootContext !== String(getRootMemberProfileId() || '')) return;
return loadManagedProfiles(failed.root);
}

function getPortalProfileReadFailure() {
const failed = portalProfileReadFailure;
return failed && failed.actor === String(curAuth?.id || '')
    && failed.coop === String(currentMemberCoopId || '')
    && failed.revision === portalProfileLoadRevision ? failed : null;
}

function portalProfileFields() {
return ['editPhone','editAddrMain','editAddrDetail','editBankName','editAccountNo','editHolder',
    'editBizNo','editCorpNo','editRepresentativeName','editContactName','editContactPosition']
    .map(id => document.getElementById(id)).filter(Boolean);
}
function portalProfileSnapshot() {
return portalProfileFields().map(node => [node.id,node.value]).concat([
    ['detailDisplay',document.getElementById('editAddrDetail').style.display],
    ['bizErrorHidden',document.getElementById('bizNoError').classList.contains('hidden')],
    ['corpErrorHidden',document.getElementById('corpNoError').classList.contains('hidden')],
    ['bizErrorDisplay',document.getElementById('bizNoError').style.display],
    ['corpErrorDisplay',document.getElementById('corpNoError').style.display]
]);
}
function applyPortalProfileSnapshot(values) {
const snapshot = new Map(values);
portalProfileFields().forEach(node => { if (snapshot.has(node.id)) node.value = snapshot.get(node.id); });
window.CoopBankChoices?.refresh(document.getElementById('editBankName'));
document.getElementById('editAddrDetail').style.display = snapshot.get('detailDisplay') || 'none';
document.getElementById('bizNoError').classList.toggle('hidden',snapshot.get('bizErrorHidden') !== false);
document.getElementById('corpNoError').classList.toggle('hidden',snapshot.get('corpErrorHidden') !== false);
document.getElementById('bizNoError').style.display = snapshot.get('bizErrorDisplay') || '';
document.getElementById('corpNoError').style.display = snapshot.get('corpErrorDisplay') || '';
}
function portalProfileChanged(current, baseline) {
return portalProfileChangedInputs(current,baseline).size>0;
}
function portalProfileChangedInputs(current,baseline) {
const saved=new Map(baseline),values=new Map(current);
return new Set(portalProfileFields().filter(node=>{
    const value = values.get(node.id);
    if (node.id === 'editAccountNo' && (!String(value || '').trim() || String(value).includes('*'))) return false;
    return value !== saved.get(node.id);
}).map(node=>node.id));
}
function portalProfileControlGroups(isGroup) {
return {
    phone:['editPhone'],address:['editAddrMain','editAddrDetail'],bank_name:['editBankName'],
    account_number:['editAccountNo'],account_holder:['editHolder'],
    ...(isGroup?{business_number:['editBizNo'],corp_number:['editCorpNo'],representative_name:['editRepresentativeName'],
      contact_name:['editContactName'],contact_position:['editContactPosition']}:{})
};
}
const PORTAL_BANK_INPUTS=new Set(['editBankName','editAccountNo','editHolder']);
function hasPortalBankChanges(values) {
    return ['bank_name','account_number','account_holder'].some(key=>Object.hasOwn(values||{},key));
}
function portalProfilePatch(current,baseline,values,isGroup) {
const changed=portalProfileChangedInputs(current,baseline),patch={};
const controls=portalProfileControlGroups(isGroup);
for(const [key,ids] of Object.entries(controls))
    if(ids.some(id=>changed.has(id)))patch[key]=values[key];
return patch;
}
function clearPortalProfileEdits() {
if (humanitiesAccountLinkView) clearHumanitiesAccountLink();
syncPortalCoopcoBanner();
if (portalProfileWriteAttempt) finishPortalProfileWrite(portalProfileWriteAttempt);
portalProfileLoadController?.abort();
portalProfileLoadController=null;
resetMeetingQuickCards();
loadMemberCapitalRules.cancel?.();
window.PortalLoginToolRecovery?.cancel();
invalidateIncomingConnects();
closeParticipationHistory(false);
invalidatePortalAddressSearch();
window.PortalChildPreparation?.invalidate();
window.PortalChildDrafts?.clear();
window.PortalBoardDetail?.close(false);
window.PortalBoardEditor?.clear();
memberInformationPortal?.clear();
clearPortalApplicationDrafts();
clearPortalPartnerDrafts();
clearPortalConnectDrafts();
portalProfileDrafts.clear();
portalProfileSubmitted.clear();
portalProfileEditor = null;
portalProfileDraftOwner = '';
dismissEducationConsent();
++portalProfileLoadRevision;
resetPortalHall();
portalCertificateAssetIntent=null;
setPortalCertificateAssetStatus();
portalProfileReadFailure = null;
++portalProfileRetryRevision;
invalidatePortalProfileDirectoryRead(true);
const retryButton = document.getElementById('btnRetryPortalBoot');
if (retryButton) { retryButton.disabled = false; retryButton.textContent = '다시 시도'; }
portalProfileFields().forEach(node => { node.value = ''; node.readOnly = true; });
resetPortalIdentityLabels();
}
function portalProfileOwner(member = curMem) {
const actor = String(curAuth?.id || '');
const coop = String(member?.coop_id || currentMemberCoopId || '');
const owner = actor && coop ? JSON.stringify([actor,coop]) : '';
if (portalProfileDraftOwner !== owner) {
    portalProfileDrafts.clear();
    portalProfileSubmitted.clear();
    portalProfileEditor = null;
    portalProfileDraftOwner = owner;
}
return owner;
}
function retainPortalProfileEdit() {
const state = portalProfileEditor;
if (!state || state.owner !== portalProfileOwner() || portalProfileSaving) return;
const current = portalProfileSnapshot();
const changed=portalProfileChangedInputs(current,state.baseline);
if (state.editing && changed.size) {
    if(changed.has('editAddrMain')||changed.has('editAddrDetail'))
        ['editAddrMain','editAddrDetail','detailDisplay'].forEach(id=>changed.add(id));
    if(changed.has('editBizNo'))['bizErrorHidden','bizErrorDisplay'].forEach(id=>changed.add(id));
    if(changed.has('editCorpNo'))['corpErrorHidden','corpErrorDisplay'].forEach(id=>changed.add(id));
    const hasBankDraft=[...PORTAL_BANK_INPUTS].some(id=>changed.has(id));
    portalProfileDrafts.set(state.key,{patch:current.filter(([id])=>changed.has(id)),hasBankDraft,
        ...(hasBankDraft?{bankRevision:state.bankRevision,bankConflict:!!state.bankConflict}:{})});
} else portalProfileDrafts.delete(state.key);
}
function isCurrentPortalProfileEditor(state) {
return !!state && portalProfileEditor === state && state.owner === portalProfileOwner()
    && state.member === String(curMem?.id || '') && state.loadRevision === portalProfileLoadRevision;
}
function initializePortalProfileEdit(member) {
const owner = portalProfileOwner(member);
if (!owner || !member?.id) return;
const key = JSON.stringify([owner,String(member.id)]);
setPortalProfileEditMode(false);
document.getElementById('editAddrDetail').style.display = 'none';
['bizNoError','corpNoError'].forEach(id => document.getElementById(id).classList.add('hidden'));
const state = {key,owner,member:String(member.id),baseline:portalProfileSnapshot(),editing:false,loadRevision:portalProfileLoadRevision,
    bankRevision:member.portal_bank_revision??null,bankConflict:false,bankRefreshing:false};
portalProfileEditor = state;
const draft = portalProfileDrafts.get(key);
if (draft) {
    state.editing = true;
    if(draft.hasBankDraft){
      state.bankRevision=draft.bankRevision;
      state.bankConflict=!!draft.bankConflict||draft.bankRevision!==(member.portal_bank_revision??null);
    }
    setPortalProfileEditMode(true);
    applyPortalProfileSnapshot([...new Map([...state.baseline,...draft.patch])]);
    syncPortalProfileWriteButton(state);
}
syncPortalProfileBankConflict(state);
}
function syncPortalProfileBankConflict(state) {
    const panel=document.getElementById('profileBankConflict'),button=document.getElementById('profileBankReload');
    if(panel)panel.hidden=!isCurrentPortalProfileEditor(state)||!state.editing||!state.bankConflict;
    if(button)button.disabled=!!state?.bankRefreshing||portalProfileSaving;
}
async function reloadPortalProfileBank() {
    const state=portalProfileEditor;
    const current=()=>isCurrentPortalProfileEditor(state)&&state.editing&&!portalProfileSaving;
    if(!current()||!state.bankConflict||state.bankRefreshing)return;
    state.bankRefreshing=true;syncPortalProfileBankConflict(state);
    try{
      const [,coop]=JSON.parse(state.owner);
      const {data,error}=await ERPReadDeadline.run(signal=>ERPReadDeadline.query(_supabase.from('coop_members')
        .select('id,coop_id,bank_name,account_number,account_holder,portal_bank_revision')
        .eq('coop_id',coop).eq('id',state.member).maybeSingle(),signal));
      if(!current())return;
      if(error||data?.id!==state.member||String(data.coop_id)!==String(coop))throw Error('PROFILE_BANK_READ');
      const tracked=portalProfileSnapshot();
      showConfirmModal('최신 계좌를 불러올까요? 계좌 입력만 최신 정보로 바뀌고 나머지 초안은 남습니다.',()=>{
        if(!current()||JSON.stringify(tracked)!==JSON.stringify(portalProfileSnapshot()))return;
        const bankFields=[['editBankName',data.bank_name||''],['editAccountNo',''],['editHolder',data.account_holder||'']];
        for(const [id,value] of bankFields)document.getElementById(id).value=value;
        window.CoopBankChoices?.refresh(document.getElementById('editBankName'));
        state.baseline=[...new Map([...state.baseline,...bankFields])];
        state.bankRevision=data.portal_bank_revision??null;state.bankConflict=false;
        Object.assign(curMem,{portal_bank_revision:state.bankRevision,bank_name:data.bank_name,
          account_number:MemberInformation.bankAccountDisplay(data),account_holder:data.account_holder});
        const view=document.getElementById('viewBankBox');
        if(view)view.textContent=[curMem.bank_name,curMem.account_number,curMem.account_holder].filter(Boolean).join(' ')||'-';
        retainPortalProfileEdit();syncPortalProfileBankConflict(state);
      });
    }catch(_){if(current())showModal('최신 계좌를 불러오지 못했습니다. 입력은 그대로 남아 있습니다.');}
    finally{state.bankRefreshing=false;if(current())syncPortalProfileBankConflict(state);}
}
window.addEventListener('beforeunload', event => {
retainPortalProfileEdit();
if (portalProfileOwner() && (portalProfileSaving || portalProfileDrafts.size)) {
    event.preventDefault(); event.returnValue = '';
}
});
window.addEventListener('pagehide', clearPortalProfileEdits);

// Application drafts are memory-only, separate from personal-information editing.
const portalApplicationDrafts = new Map();
let portalApplicationState = null;
let portalApplicationGeneration = 0;
let portalApplicationRequest = 0;
let portalApplicationWritePending = false;
let portalApplicationWriteJob=null, portalApplicationWriteFeedback=null, portalApplicationSubmittedDraft=null;
const portalModifyDrafts = new Map();
let portalModifyEditor = null;
let portalModifyRevision = 0;
function retainPortalModifyDraft() {
const state = portalModifyEditor;
if (portalApplicationWritePending || state?.readOnly || !currentPortalModifyContext(state)) return;
const input = document.getElementById('modAmount'), amount = portalApplicationFieldValue(input);
if (amount === state.baseline) portalModifyDrafts.delete(state.key);
else portalModifyDrafts.set(state.key,{amount,baseline:state.baseline,error:input.validationMessage});
renderPortalModifyDrafts();
}
function formatPortalModifyDraftAmount(value) {
const raw = String(value ?? '');
if (!raw.trim()) return '미입력';
const number = Number(raw);
return (Number.isSafeInteger(number) && number >= 0 ? number.toLocaleString('ko-KR') : raw) + '원';
}
function renderPortalModifyDrafts() {
const list = document.getElementById('portalModifyDraftList');
if (!list) return;
const owner = portalApplicationOwner(), member = String(curMem?.id || '');
const visible = new Set();
if (currentPortalApplicationState()) for (const [key,draft] of portalModifyDrafts) {
const [draftOwner,draftMember,,type] = JSON.parse(key);
if (draftOwner !== owner || draftMember !== member) continue;
visible.add(key);
let button = [...list.children].find(node => node.dataset.portalModifyKey === key);
if (!button) {
button = document.createElement('button');button.dataset.portalModifyKey = key;
button.type = 'button';button.className = 'btn btn-sm btn-outline-secondary w-100 mb-2 text-start';
button.style.whiteSpace = 'pre-line';
button.onclick = () => openPortalModifyDraft(key);
list.append(button);
}
const label = type === 'reduction' ? '감자 신청' : '추가 출자';
const text = label + ' 수정 초안 보기\n기존 금액: ' + formatPortalModifyDraftAmount(draft.baseline)
    + ' · 작성 금액: ' + formatPortalModifyDraftAmount(draft.amount);
if (button.textContent !== text) button.textContent = text;
}
for (const node of [...list.children]) if (!visible.has(node.dataset.portalModifyKey)) node.remove();
list.classList.toggle('hidden',!list.childElementCount);
}
function openPortalModifyDraft(key) {
if (portalApplicationWritePending || !currentPortalApplicationState()) return;
retainPortalModifyDraft();
const draft = portalModifyDrafts.get(key);
if (!draft) return;
const [owner,member,id,type] = JSON.parse(key);
if (owner !== portalApplicationOwner() || member !== String(curMem?.id || '')) return;
const trigger = document.activeElement;
if (['extra','reduction'].includes(type) && window.MemberPortalPurposeController?.isDirect) {
window.MemberPortalPurposeController.selectFund?.(type, { invoke: false });
void toggleTab(type, null, { restore: true, direct: true });
}
openModifyModal(id,type,draft.baseline);
const state = portalModifyEditor;
if (!currentPortalModifyContext(state) || state.key !== key) return;
state.readOnly = true;state.returnFocus = trigger;
document.getElementById('modAmount').readOnly = true;
document.getElementById('modTitle').textContent = '신청 수정 초안';
document.getElementById('modLabelAmount').textContent = '작성 중이던 금액';
document.getElementById('modNotice').textContent = '보관 중인 초안입니다. 읽기 전용으로 확인할 수 있어요.';
document.getElementById('modSubmit').classList.add('hidden');
document.getElementById('modDiscard').classList.remove('hidden');
document.getElementById('modClose').textContent = '닫기';
document.getElementById('modAmount').focus({preventScroll:true});
}
async function discardPortalModifyDraft() {
const state = portalModifyEditor, draft = state && portalModifyDrafts.get(state.key);
const current = () => !!state?.readOnly && currentPortalModifyContext(state) && !document.hidden && !window.frameElement?.hidden
    && document.getElementById('modifyAppModal')?.style.display === 'flex';
if (!current() || !draft || state.discardPending || portalApplicationWritePending) return;
if (!window.CoopDialog?.confirm) { showModal('확인창을 열지 못했습니다. 다시 시도해 주세요.');return; }
const revision = ++portalModifyRevision, snapshot = JSON.stringify(portalModifySnapshot());
state.discardPending = true;
try {
const accepted = await window.CoopDialog.confirm('이 초안을 버릴까요?');
if (!accepted || !current() || revision !== portalModifyRevision || portalModifyDrafts.get(state.key) !== draft
    || snapshot !== JSON.stringify(portalModifySnapshot())) return;
portalModifyDrafts.delete(state.key);
closeModifyModal();renderPortalModifyDrafts();
const target = document.querySelector('#portalModifyDraftList button')
    || (window.MemberPortalPurposeController?.isDirect ? window.MemberPortalPurposeController.getFundButton?.(state.type) : null)
    || document.getElementById('actionArea');
if (target) { if (target.id === 'actionArea') target.tabIndex = -1;target.focus({preventScroll:true}); }
} catch (_) {
if (current()) showModal('확인창을 열지 못했습니다. 다시 시도해 주세요.');
} finally { state.discardPending = false; }
}
function invalidatePortalModifyEditor(retain = true) {
if (retain) retainPortalModifyDraft();
++portalModifyRevision;
portalModifyEditor = null;
const modal = document.getElementById('modifyAppModal');
if (modal) modal.style.display = 'none';
}
function portalModifySnapshot() {
return ['modAppId','modAppType','modAmount'].map(id => [id,document.getElementById(id)?.value || '']);
}
function currentPortalModifyContext(state) {
return !!state && state === portalModifyEditor && state.owner === portalApplicationOwner()
    && currentPortalApplicationState(state.application) && state.generation === portalApplicationGeneration
    && state.member === String(curMem?.id || '')
    && state.id === document.getElementById('modAppId')?.value
    && state.type === document.getElementById('modAppType')?.value;
}
function currentPortalModifyEditor(state) {
return !state?.readOnly && currentPortalModifyContext(state) && !document.hidden && !window.frameElement?.hidden
    && document.getElementById('modifyAppModal')?.style.display === 'flex';
}
document.getElementById('modifyAppModal')?.addEventListener('input', () => { ++portalModifyRevision; retainPortalModifyDraft(); });
document.getElementById('modifyAppModal')?.addEventListener('change', () => { ++portalModifyRevision; retainPortalModifyDraft(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) ++portalModifyRevision; });
document.getElementById('modifyAppModal')?.addEventListener('keydown', event => {
if (!currentPortalModifyContext(portalModifyEditor) || portalApplicationWritePending || window.CoopDialog?.hasPending()
    || document.getElementById('customModalOverlay')?.style.display === 'flex') return;
if (event.key === 'Escape') { event.preventDefault();closeModifyModal(); }
if (event.key !== 'Tab') return;
const nodes = [...document.querySelectorAll('#modifyAppModal input:not([type="hidden"]),#modifyAppModal button')]
    .filter(n => !n.disabled && !n.closest('.hidden') && n.offsetParent !== null);
if (!nodes.length) return;
const next = event.shiftKey ? nodes[nodes.length-1] : nodes[0];
if ((event.shiftKey && document.activeElement === nodes[0]) || (!event.shiftKey && document.activeElement === nodes[nodes.length-1])) {
event.preventDefault();next.focus();
}
});
function portalApplicationFields() {
return ['exAmount','redAmount','checkRedAgree','wdReason','checkWdAgree']
    .map(id => document.getElementById(id)).filter(Boolean);
}
function portalApplicationSnapshot() {
return portalApplicationFields().map(n => [n.id,portalApplicationFieldValue(n)]);
}
function portalApplicationFieldValue(input) {
if (input.type === 'checkbox') return input.checked;
if (input.hasAttribute('data-number-group')) return window.ERPNumberInput?.raw(input.value) ?? input.value;
return input.value;
}
function portalContributionAmount(input) {
const raw = portalApplicationFieldValue(input);
return /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
}
function portalApplicationOwner(member = curMem) {
const actor = String(curAuth?.id || ''), coop = String(currentMemberCoopId || member?.coop_id || '');
return actor && coop ? JSON.stringify([actor,coop]) : '';
}
function currentPortalApplicationState(state = portalApplicationState) {
return !!state && state === portalApplicationState && state.owner === portalApplicationOwner()
    && state.member === String(curMem?.id || '') && state.generation === portalApplicationGeneration;
}
// A rejected paste keeps the previous amount. Reassigning a restored draft and
// reapplying the capital rules must not turn that amount into a valid request.
for (const id of ['exAmount','redAmount']) {
const input = document.getElementById(id);
for (const name of ['paste','beforeinput','input','compositionend']) input.addEventListener(name,event=>{
    if (!currentPortalApplicationState() || event.isComposing) return;
    const errors = portalApplicationState.pasteErrors;
    if (name==='input' || name==='compositionend') errors.delete(id);
    else if ((name==='paste'||event.inputType==='insertFromPaste') && event.defaultPrevented && input.validity.customError)
        errors.set(id,input.validationMessage);
});
}
function validPortalApplicationAmount(type,report=false) {
const id = type==='extra'?'exAmount':type==='reduction'?'redAmount':null;
if (!id) return true;
const field = document.getElementById(id), error = portalApplicationState?.pasteErrors.get(id);
if (error) field.setCustomValidity(error);
return !field.disabled && (report?field.reportValidity():field.validity.valid);
}
function retainPortalApplicationDraft() {
const state = portalApplicationState;
if (!state || state.owner !== portalApplicationOwner() || state.member !== String(curMem?.id || '')) return;
const tab = ['extra','reduction','withdraw','cert'].find(type => !document.getElementById('tab'+type[0].toUpperCase()+type.slice(1))?.classList.contains('hidden')) || '';
portalApplicationDrafts.set(state.key,{values:portalApplicationSnapshot(),tab,pasteErrors:new Map(state.pasteErrors)});
}
function clearPortalApplicationDrafts() {
invalidatePortalModifyEditor(false);
portalModifyDrafts.clear();
portalApplicationDrafts.clear();portalApplicationState = null;
clearFormerMemberPortal();
portalApplicationWriteFeedback=null;portalApplicationSubmittedDraft=null;
++portalApplicationGeneration;++portalApplicationRequest;
portalApplicationFields().forEach(n => { if(n.type === 'checkbox') n.checked = false; else n.value = ''; });
renderPortalModifyDrafts();
renderPortalApplicationWriteResult();
}
function needsInitialContribution(member) {
return String(member?.status || '').trim() === '승인대기';
}
function syncPortalInitialCapital(member, assets) {
const first = needsInitialContribution(member);
const paid = assets?.initial_capital_paid;
const label = !first || paid === false ? '' : paid === true ? '승인 대기' : '납입 확인';
member.initialContributionStatus = label;
const accountCard = document.getElementById('extraCapitalAccountCard');
accountCard.classList.toggle('hidden', !!label);
if (label) {
    invalidateExtraCapitalDepositAccountRead();
    renderExtraCapitalDepositAccount(null,'idle');
}
document.getElementById('portalContributionLabel').textContent = label || (first ? '최초 납입' : '추가 출자');
document.getElementById('portalExtraCapitalHeading').textContent = label
    ? paid ? '첫 출자금이 반영되었습니다. 가입 승인 대기 중입니다.' : '최초 납입 여부를 확인하지 못했습니다.'
    : first ? '최초 출자금 납입 안내' : '추가 출자 신청';
}
function initializePortalApplicationDraft(member, assets) {
const first = needsInitialContribution(member);
document.getElementById('portalExtraApplication').hidden = first;
syncPortalInitialCapital(member,assets);
document.getElementById('portalContributionAccountLabel').textContent = first ? '최초 출자금 입금 계좌' : '추가 출자금 입금 계좌';
const owner = portalApplicationOwner(member);
if (portalApplicationState && portalApplicationState.owner !== owner) clearPortalApplicationDrafts();
const key = JSON.stringify([owner,String(member?.id || '')]);
const draft = portalApplicationDrafts.get(key),values = new Map(draft?.values || []);
window.ERPNumberInput?.refresh(document.getElementById('actionArea'));
portalApplicationFields().forEach(n => { if(n.type === 'checkbox') n.checked = values.get(n.id) === true; else n.value = values.get(n.id) || ''; });
const reduction = document.getElementById('redAmount');
if (reduction) { reduction.disabled = false; reduction.oninput = null; reduction.placeholder = '금액 입력'; }
const limit = document.getElementById('redLimitDisplay');if (limit) limit.textContent = '';
portalApplicationState = {owner,key,member:String(member?.id || ''),generation:portalApplicationGeneration,pasteErrors:new Map(draft?.pasteErrors)};
renderPortalApplicationWriteResult();
refreshPortalCapitalLimit();
renderPortalModifyDrafts();
const tab = draft?.tab || '';
['extra','reduction','withdraw','cert','partner'].forEach(type => document.getElementById('tab'+type[0].toUpperCase()+type.slice(1))?.classList.toggle('hidden',type !== tab));
document.getElementById('tabPlaceholder')?.classList.toggle('hidden',!!tab);
document.querySelectorAll('.menu-btn').forEach(n => n.classList.toggle('active',!!tab && n.getAttribute('onclick')?.includes("toggleTab('"+tab+"'")));
}
function capturePortalApplication(type) {
if (!currentPortalApplicationState() || !['extra','reduction','withdraw'].includes(type) || portalApplicationWritePending) return null;
return {state:portalApplicationState,revision:++portalApplicationRequest,type,
    values:JSON.stringify(portalApplicationSnapshot()),member:{id:curMem.id,member_id:curMem.member_id,name:curMem.name,total_capital:curMem.total_capital},coop:String(currentMemberCoopId)};
}
function currentPortalApplicationRequest(request,checkInput = true) {
return !!request && currentPortalApplicationState(request.state) && request.revision === portalApplicationRequest
    && (!checkInput || (request.values === JSON.stringify(portalApplicationSnapshot()) && validPortalApplicationAmount(request.type)));
}
function finishPortalApplicationDraft(request) {
if (!request || !currentPortalApplicationState(request.state)) return;
const submitted = new Map(JSON.parse(request.values));
const ids = request.type === 'extra' ? ['exAmount'] : request.type === 'reduction' ? ['redAmount','checkRedAgree'] : ['wdReason','checkWdAgree'];
portalApplicationFields().filter(n => ids.includes(n.id)).forEach(n => {
const value = portalApplicationFieldValue(n);
if(value === submitted.get(n.id) && !request.state.pasteErrors.has(n.id)) { if(n.type === 'checkbox') n.checked = false; else n.value = ''; }
});
retainPortalApplicationDraft();
}
function canLinkActivePortalProfile() {
if (!curMem || !curAuth?.id || isSiteMemberPortalProfile()) return false;
const owner = String(curMem.auth_user_id || '');
return String(curMem.id) === String(getRootMemberProfileId() || curAuth.id)
    && (!owner || owner === String(curAuth.id));
}
function hasActiveProfileSocialLink(provider,marker) {
const raw = String(marker || '').trim();
if (!raw) return false;
if(canLinkActivePortalProfile())return (Array.isArray(curAuth?.identities)?curAuth.identities:[]).some(identity=>window.AuthBrokerHelper?.providerMatches?AuthBrokerHelper.providerMatches(identity.provider,provider):identity.provider===provider);
// Old auth-user references are not proof that an OAuth identity is connected.
if (raw !== String(curMem?.auth_user_id || '') && raw !== String(curMem?.id || '')) return true;
if (!canLinkActivePortalProfile()) return false;
return (Array.isArray(curAuth?.identities) ? curAuth.identities : []).some(identity => {
const candidate = String(identity?.provider || '').toLowerCase();
return window.AuthBrokerHelper?.providerMatches ? window.AuthBrokerHelper.providerMatches(candidate,provider)
    : candidate === provider || (provider === 'custom:naver' && candidate === 'naver');
});
}
window.addEventListener('beforeunload',event => {
retainPortalApplicationDraft();
retainPortalModifyDraft();
const owner = portalApplicationOwner();
if (portalApplicationWritePending || (owner && ( [...portalModifyDrafts.keys()].some(key => JSON.parse(key)[0] === owner)
    || [...portalApplicationDrafts].some(([key,draft]) => JSON.parse(key)[0] === owner && draft.values.some(([,value]) => value !== '' && value !== false))))) {
event.preventDefault();event.returnValue = '';
}
});
// Partner text and exact Files stay in memory, scoped to the same authenticated owner/profile.
const portalPartnerDrafts = new Map();
let portalPartnerState = null, portalPartnerReadRevision = 0, portalPartnerRequestRevision = 0;
let portalPartnerWritePending = false;
let portalPartnerConfirmation = null;
function closePortalPartnerConfirmation(restore = false) { portalPartnerConfirmation?.(restore); }
function showPortalPartnerConfirmation(request, callback) {
closePortalPartnerConfirmation(false);
showModal.noticeCleanup?.(false);
const overlay = document.getElementById('customModalOverlay'),trigger = document.getElementById('partnerSubmitButton');
const message = '협력 단체 신청(수정)을 제출하시겠습니까?';
let active = true,observer;
const attrs = new Map(['role','aria-modal','aria-labelledby'].map(k=>[k,overlay.getAttribute(k)]));
const cleanup = restore => {
if(!active) return;active = false;observer?.disconnect();overlay.removeEventListener('keydown',keydown,true);
if(portalPartnerConfirmation === cleanup) portalPartnerConfirmation = null;
for(const [k,v] of attrs) { if(v === null) overlay.removeAttribute(k);else overlay.setAttribute(k,v); }
if(restore && currentPortalPartnerState(request.state) && canUsePortalPartner() && request.revision === portalPartnerRequestRevision
    && overlay.contains(document.activeElement) && trigger.isConnected && !trigger.disabled)
    trigger.focus({preventScroll:true});
};
const cancel = () => { cleanup(true);closeCustomModal(); };
const focusInside = node => {
node.focus({preventScroll:true});
const box = overlay.querySelector('.custom-modal-box'),item = node.getBoundingClientRect(),area = box.getBoundingClientRect();
if(item.bottom > area.bottom) box.scrollTop += item.bottom - area.bottom + 8;
else if(item.top < area.top) box.scrollTop -= area.top - item.top + 8;
};
const keydown = event => {
if(!active) return;
if(event.key === 'Escape') { event.preventDefault();event.stopImmediatePropagation();cancel(); }
if(event.key !== 'Tab') return;
const nodes = ['btnModalNo','btnModalYes'].map(id=>document.getElementById(id)).filter(n=>!n.disabled && n.style.display !== 'none');
const first = nodes[0],last = nodes.at(-1);
if(first && ((!event.shiftKey && document.activeElement === last) || (event.shiftKey && document.activeElement === first) || !overlay.contains(document.activeElement))) {
event.preventDefault();event.stopImmediatePropagation();focusInside(event.shiftKey ? last : first);
}
};
showConfirmModal(message,()=>{ if(!active) return;cleanup(false);return callback(); });
document.getElementById('btnModalNo').onclick = cancel;
overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','customModalMsg');
overlay.addEventListener('keydown',keydown,true);portalPartnerConfirmation = cleanup;
observer = new MutationObserver(()=>{
if(overlay.style.display !== 'flex' || document.getElementById('customModalMsg').textContent !== message) cleanup(false);
});observer.observe(overlay,{attributes:true,attributeFilter:['style'],childList:true,subtree:true});
focusInside(document.getElementById('btnModalNo'));
}
function currentPortalPartnerPhoto(state = portalPartnerState) {
return currentPortalPartnerState(state) ? state.photoTasks?.get(state.file) || null : null;
}
function renderPortalPartnerPhoto(task) {
if(currentPortalPartnerPhoto() === task) renderPortalPartnerState(portalPartnerState);
}
async function waitPortalPartnerPhoto(task) {
if(!task.pending) return task.result;
let timer;
try {
const result = await Promise.race([task.promise,new Promise(resolve=>{timer=setTimeout(()=>resolve({pending:true}),15000);})]);
if(result.pending) { task.offered = true;task.detached = true; }
return result;
} finally { clearTimeout(timer); }
}
async function preparePortalPartnerPhoto(request) {
const state = request.state,file = request.snapshot.file;
state.photoTasks ||= new Map();
for(const [previousFile,previous] of state.photoTasks) {
if(previousFile !== file && !previous.pending) state.photoTasks.delete(previousFile);
}
let task = state.photoTasks.get(file);
if(!task || (!task.pending && task.result.error)) {
task = {file,owner:state.owner,key:state.key,feedbackRevision:request.feedbackRevision,pending:true,offered:false,detached:false,checking:false,result:null};
state.photoTasks.set(file,task);
task.promise = Promise.resolve().then(()=>uploadPartnerLogoFile(file,request)).then(photo=>photo,error=>({error})).then(result=>{
task.pending = false;task.result = result;
const latest = portalPartnerDrafts.get(task.key);
if(latest?.photoTasks === state.photoTasks && latest.file !== file) state.photoTasks.delete(file);
// A detached photo preparation can update its inline status, never submit.
if(task.detached) renderPortalPartnerPhoto(task);
return result;
});
}
return waitPortalPartnerPhoto(task);
}
async function recheckPortalPartnerPhoto() {
const state = portalPartnerState,task = currentPortalPartnerPhoto(state);
if(!task || !task.offered || task.checking || !canUsePortalPartner() || portalPartnerWritePending) return;
const feedback = state.feedbackRevision || 0;
task.checking = true;renderPortalPartnerState(state);
try { await waitPortalPartnerPhoto(task); }
finally {
task.checking = false;
if(currentPortalPartnerPhoto() === task && (portalPartnerState.feedbackRevision || 0) === feedback) task.reviewRevision = feedback;
renderPortalPartnerPhoto(task);
}
}
function portalPartnerFields() { return ['ptName','ptDesc','ptLink','ptLogoUrl'].map(id => document.getElementById(id)); }
function portalPartnerSnapshot() {
return {values:portalPartnerFields().map(n => [n.id,n.value]),file:portalPartnerState?.file || null};
}
function samePortalPartnerSnapshot(a,b) { return !!a && !!b && a.file === b.file && JSON.stringify(a.values) === JSON.stringify(b.values); }
function currentPortalPartnerState(state = portalPartnerState) {
return !!state && state === portalPartnerState && state.owner === portalApplicationOwner() && state.member === String(curMem?.id || '');
}
function canUsePortalPartner() {
return curMem?.member_type === '단체' && !isSiteMemberPortalProfile() && isCoopRuntimeModuleEnabled('site_admin');
}
function retainPortalPartnerDraft() {
const state = portalPartnerState;
if (!currentPortalPartnerState(state)) return;
state.current = portalPartnerSnapshot();state.file = state.current.file;
portalPartnerDrafts.set(state.key,state);
}
function clearPortalPartnerDrafts() {
partnerPhotoChoice = null;
closePortalPartnerConfirmation(false);
for (const state of portalPartnerDrafts.values()) {
state.cancelRead?.();
if(state.previewUrl) URL.revokeObjectURL(state.previewUrl);
}
portalPartnerDrafts.clear();portalPartnerState = null;++portalPartnerReadRevision;++portalPartnerRequestRevision;
portalPartnerFields().forEach(n => { if(n) n.value = ''; });
const file = document.getElementById('ptLogoFile');if(file) file.value = '';
const preview = document.getElementById('ptLogoPreview');
preview?.querySelector('img')?.removeAttribute('src');
preview?.classList.add('hidden');
}
function restorePortalPartnerFileInput(file) {
const input = document.getElementById('ptLogoFile');input.value = '';
if(file && typeof DataTransfer === 'function') {
try { const files = new DataTransfer();files.items.add(file);input.files = files.files; } catch(_) { /* The memory File remains the submission source. */ }
}
}
function applyPortalPartnerSnapshot(snapshot) {
const values = new Map(snapshot.values);portalPartnerFields().forEach(n => { n.value = values.get(n.id) || ''; });
restorePortalPartnerFileInput(snapshot.file);
}
function getPortalPartnerFileError(file) {
if (!file) return '';
if (!file.size || !String(file.type || '').startsWith('image/')) return '이미지 파일만 선택해 주세요.';
if (Number(file.size || 0) > 5 * 1024 * 1024) return '로고 이미지는 5MB 이하로 선택해 주세요.';
return '';
}
let partnerPhotoChoice = null;
async function acceptPortalPartnerFile(input) {
if (!currentPortalPartnerState()) return;
portalPartnerState.fileChoiceRevision = (portalPartnerState.fileChoiceRevision || 0) + 1;
portalPartnerState.feedbackRevision = (portalPartnerState.feedbackRevision || 0) + 1;
const source = input.files?.[0] || null, state = portalPartnerState;
const choice = {state};
partnerPhotoChoice = null;
let file = null, error = '';
if (source) {
if (!window.CoopPhotoInput) {
partnerPhotoChoice = choice;
document.getElementById('partnerSubmitButton').disabled = true;
try { await portalFeatureAssets.load('photoInput'); }
catch (_) { error = '사진 처리 기능을 불러오지 못했습니다. 다시 선택해 주세요.'; }
if (partnerPhotoChoice !== choice) return;
partnerPhotoChoice = null;
if (!currentPortalPartnerState(state) || !canUsePortalPartner()) return;
}
if (!error) {
file = window.CoopPhotoInput.file(source);
error = getPortalPartnerFileError(file);
}
}
if (error) {
portalPartnerState.fileError = error + (portalPartnerState.file ? ' 이전에 선택한 사진은 유지했어요.' : ' 기존 작성 내용은 유지했어요.');
restorePortalPartnerFileInput(portalPartnerState.file);
} else {
portalPartnerState.fileError = '';
portalPartnerState.file = file;
}
retainPortalPartnerDraft();renderPortalPartnerState(portalPartnerState);
}
function initializePortalPartnerDraft(member) {
closePortalPartnerConfirmation(false);
portalPartnerState?.cancelRead?.();
const owner = portalApplicationOwner(member);
if (portalPartnerState && portalPartnerState.owner !== owner) clearPortalPartnerDrafts();
const key = JSON.stringify([owner,String(member?.id || '')]), old = portalPartnerDrafts.get(key);
const blank = {values:portalPartnerFields().map(n => [n.id,'']),file:null};
const state = {...(old || {}),owner,key,member:String(member?.id || ''),memberId:String(member?.member_id || ''),
    current:old?.current || blank,baseline:old?.baseline || blank,pending:null,cancelRead:null,badgeRead:null,badgeRetry:false};
portalPartnerState = state;portalPartnerDrafts.set(key,state);state.file = state.current.file;
document.getElementById('ptBadgePreview').textContent = '';
applyPortalPartnerSnapshot(state.current);renderPortalPartnerState(state);
}
function unchangedPartnerRequest(state,snapshot) {
if (!state.awaiting || snapshot.file) return false;
const baseline = new Map(state.baseline.values);
return snapshot.values.every(([key,value]) => value.trim() === (baseline.get(key) ?? '').trim());
}
function renderPortalPartnerState(state) {
if (!currentPortalPartnerState(state)) return;
const current = portalPartnerSnapshot(),unchanged = unchangedPartnerRequest(state,current);
const dirty = !unchanged && !samePortalPartnerSnapshot(current,state.baseline);
const status = document.getElementById('ptStatusMsg');
status.textContent = state.pending ? '불러오는 중...' : state.readError ? (state.readTimedOut ? '조회가 오래 걸리고 있어요. 작성 내용은 유지됩니다. 다시 확인해 주세요.' : '정보를 불러오지 못했습니다. 다시 확인해 주세요.') : (dirty ? '작성 중' : state.status || '');
if(state.checkWrite && !state.pending && !state.readError) status.textContent = '접수 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
const retry = document.getElementById('ptRetry');
retry.classList.toggle('hidden',!state.readError && !state.retryOffered && !state.checkWrite);
retry.textContent = state.pending ? '확인 중…' : '다시 확인';
retry.setAttribute('aria-disabled',String(!!state.pending || portalPartnerWritePending || !canUsePortalPartner()));
retry.setAttribute('aria-busy',String(!!state.pending));
const photo = currentPortalPartnerPhoto(state),photoStatus = document.getElementById('ptPhotoStatus'),photoRetry = document.getElementById('ptPhotoRetry');
photoStatus.hidden = !photo?.offered;photoRetry.hidden = !photo?.offered;
photoStatus.textContent = !photo?.offered ? '' : photo.pending
    ? '사진 전송 결과를 기다리고 있어요. 입력과 파일은 유지됩니다. 신청은 아직 제출하지 않았어요.'
    : photo.result.error ? ((photo.feedbackRevision === (state.feedbackRevision || 0) || photo.reviewRevision === (state.feedbackRevision || 0))
        ? '사진 준비가 완료되지 않았어요. 신청/수정 하기를 눌러 다시 시도해 주세요. 입력과 파일은 유지됩니다.'
        : '선택한 사진의 준비 상태를 다시 확인해 주세요. 입력과 파일은 유지됩니다. 신청은 아직 제출하지 않았어요.')
    : '사진 준비가 끝났어요. 신청은 아직 제출하지 않았어요. 내용을 확인한 뒤 신청/수정 하기를 눌러 주세요.';
photoRetry.setAttribute('aria-busy',String(!!photo?.checking));photoRetry.setAttribute('aria-disabled',String(!!photo?.checking || portalPartnerWritePending || !canUsePortalPartner()));
photoRetry.textContent = photo?.checking ? '사진 전송 확인 중…' : '사진 전송 다시 확인';
document.getElementById('partnerSubmitButton').disabled = partnerPhotoChoice?.state === state || !!state.pending || !!state.checkWrite || !state.loaded || unchanged || portalPartnerWritePending || !!photo?.pending || !canUsePortalPartner();
document.getElementById('ptSelectedFile').textContent = current.file ? '선택한 사진: '+current.file.name : '';
const fileError = document.getElementById('ptLogoFileError');
fileError.textContent = state.fileError || '';fileError.hidden = !state.fileError;
const preview = document.getElementById('ptLogoPreview');
if (state.previewFile !== current.file) {
if(state.previewUrl) URL.revokeObjectURL(state.previewUrl);
state.previewFile = current.file;state.previewUrl = current.file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(current.file) : '';
}
const storedUrl = new Map(current.values).get('ptLogoUrl');
const src = state.previewUrl || (storedUrl ? safeUrl(storedUrl) : '');
const logo = preview.querySelector('img');
if (!src) logo.removeAttribute('src');
else if (logo.getAttribute('src') !== src) logo.src = src;
preview.classList.toggle('hidden',!src);
}
function capturePortalPartnerRequest() {
if (partnerPhotoChoice?.state === portalPartnerState) return null;
if (!currentPortalPartnerState() || !canUsePortalPartner() || !portalPartnerState.loaded || portalPartnerState.pending || portalPartnerState.checkWrite || portalPartnerWritePending || currentPortalPartnerPhoto()?.pending) return null;
const snapshot = portalPartnerSnapshot();
if (unchangedPartnerRequest(portalPartnerState,snapshot)) return null;
return {state:portalPartnerState,revision:++portalPartnerRequestRevision,snapshot,
    memberId:portalPartnerState.memberId,member:portalPartnerState.member,coop:String(currentMemberCoopId),
    feedbackRevision:portalPartnerState.feedbackRevision || 0,fileChoiceRevision:portalPartnerState.fileChoiceRevision || 0};
}
function currentPortalPartnerRequest(request) {
return !!request && currentPortalPartnerState(request.state) && canUsePortalPartner()
    && request.revision === portalPartnerRequestRevision && samePortalPartnerSnapshot(request.snapshot,portalPartnerSnapshot());
}
document.addEventListener('input',event => {
if (!currentPortalPartnerState() || !['ptName','ptDesc','ptLink'].includes(event.target?.id)) return;
portalPartnerState.feedbackRevision = (portalPartnerState.feedbackRevision || 0) + 1;
retainPortalPartnerDraft();renderPortalPartnerState(portalPartnerState);
});
document.getElementById('ptLogoFile').addEventListener('change',event => {
acceptPortalPartnerFile(event.target);
});
window.addEventListener('beforeunload',event => {
retainPortalPartnerDraft();const owner = portalApplicationOwner();
if(portalPartnerWritePending || (owner && [...portalPartnerDrafts.values()].some(s => s.owner === owner && (!samePortalPartnerSnapshot(s.current,s.baseline) || [...(s.photoTasks?.values() || [])].some(task=>task.pending))))) {
event.preventDefault();event.returnValue = '';
}
});
// Connection search input is memory-only and belongs to one actor/cooperative/profile.
const portalConnectDrafts = new Map();
let portalConnectDraftOwner = '', portalConnectSearchRevision = 0, portalFamilyListRevision = 0;
let portalConnectPending = null, portalFamilyListPending = null;
let portalFamilyListView = null;
function syncPortalFamilyListUi() {
const view=portalFamilyListView;
const status=document.getElementById('familyListStatus'), retry=document.getElementById('familyListRetry');
if(status)status.textContent=view?.message||'';
if(retry){retry.hidden=!view;retry.setAttribute('aria-disabled',String(view?.status==='loading'));}
const area=document.getElementById('familyListArea');
if(area){area.inert=!!view&&view.status!=='ready';area.setAttribute('aria-busy',String(view?.status==='loading'));}
}
function cancelPortalFamilyList(reset = false) {
const request=portalFamilyListPending;portalFamilyListPending=null;++portalFamilyListRevision;
request?.cancel();
if(reset){portalFamilyListView=null;document.getElementById('familyListArea')?.replaceChildren();}
else if(portalFamilyListView?.status==='loading'){
portalFamilyListView.status='interrupted';portalFamilyListView.message='조회가 중단되었습니다. 다시 확인해 주세요.';
}
syncPortalFamilyListUi();
}
function retryPortalFamilyList() {
const view=portalFamilyListView;
if(!view||view.owner!==getFamilyRegistrationOwner()||isSiteMemberPortalProfile()
 || (window.MemberPortalPurposeController?.isDirect&&window.MemberPortalPurposeController.getSelected()!=='profile'))return;
return loadFamilyList(getActiveMemberProfileId());
}
window.addEventListener('pagehide',()=>cancelPortalFamilyList());
function retainPortalConnectDraft() {
const owner = getFamilyRegistrationOwner();
if(!owner || familyRegistrationOwner !== owner) return;
const keyword = document.getElementById('searchConnectInput'), identity = document.getElementById('searchConnectIdentityInput');
if(keyword) portalConnectDrafts.set(owner,{keyword:keyword.value,identity:identity?.value || ''});
}
function clearPortalConnectDrafts() {
portalConnectDrafts.clear();portalConnectDraftOwner = '';
++portalConnectSearchRevision;cancelPortalFamilyList(true);
portalConnectPending = null;
for(const id of ['searchConnectInput','searchConnectIdentityInput']) { const n = document.getElementById(id);if(n) n.value = ''; }
}
function restorePortalConnectDraft() {
const owner = getFamilyRegistrationOwner(), actor = portalProfileOwner();
if(portalConnectDraftOwner && portalConnectDraftOwner !== actor) clearPortalConnectDrafts();
portalConnectDraftOwner = actor;
const draft = portalConnectDrafts.get(owner);
if(!draft) return;
for(const [id,value] of [['searchConnectInput',draft.keyword],['searchConnectIdentityInput',draft.identity]]) {
const n = document.getElementById(id);if(n) n.value = value;
}
}
document.addEventListener('input',event => {
if(!['searchConnectInput','searchConnectIdentityInput'].includes(event.target?.id)) return;
retainPortalConnectDraft();++portalConnectSearchRevision;portalConnectPending = null;
const result = document.getElementById('connectResultArea');if(result) result.textContent = '검색 버튼을 눌러주세요.';
});
let familyRegistrationOwner = '';
let familyRegistrationRevision = 0;
let tempChildData = null;
let rootMemberProfileId = null;
let pendingLoginOtpEmail = '';
let loginOtpFlow = null, loginOtpCooldownUntil = 0, loginOtpCooldownTimer = null;
let currentBoardLimit = 20;
let isBoardLoading = false;
const portalBoardListState = { revision:0, pending:null, rows:[], offset:0, cursor:null, hasMore:false, owner:'', category:'' };
let suppressSessionExpiredHandling = false;
let portalBootInProgress = false;
let portalBootReadyUserId = '';
let portalBootGeneration = 0, portalBootRun = null, loginBadgeGrantRun = null;
let portalPendingAccessActor = '';
let memberAccessContext = null;
window.__memberAppLocks = { submitApplication: false, cancelApplication: false, modifyApplication: false, requestConnect: false, submitFamily: false, submitPost: false, disconnectRelation: false };
const KST_TZ_MEMBER = 'Asia/Seoul';
function formatMemberKstDate(value, fallback = '-') {
if (!value) return fallback;
const d = new Date(value);
if (Number.isNaN(d.getTime())) return fallback;
return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_MEMBER, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function formatMemberKstDateTime(value, fallback = '-') {
if (!value) return fallback;
const d = new Date(value);
if (Number.isNaN(d.getTime())) return fallback;
return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_MEMBER, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

const DEFAULT_DIVIDEND_TAX_RATE = 0.154;
const MEMBER_DASHBOARD_HISTORY_LIMIT = 100;
const MEMBER_DASHBOARD_SUMMARY_LIMIT = 20;
function toFiniteNumber(value) {
const num = Number(value);
return Number.isFinite(num) ? num : 0;
}
function readDividendAmount(value) {
if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
const amount = Number(value);
return Number.isFinite(amount) ? amount : null;
}
function getRecordedDividendTax(item = {}) {
const total = readDividendAmount(item.tax_amount);
if (total !== null) return total;
const income = readDividendAmount(item.income_tax_amount);
const localIncome = readDividendAmount(item.local_income_tax_amount);
return income === null && localIncome === null ? null : (income ?? 0) + (localIncome ?? 0);
}
function permitsLegacyDividendEstimate(item = {}) {
return (!item.source_type || item.source_type === 'LEGACY_DIVIDEND')
    && item.tax_amount == null && item.income_tax_amount == null && item.local_income_tax_amount == null;
}
function getDividendTaxRate(item = {}) {
if (getRecordedDividendTax(item) === 0) return 0;
const rawRate = readDividendAmount(item.tax_rate);
if (rawRate === null || rawRate < 0) return permitsLegacyDividendEstimate(item) ? DEFAULT_DIVIDEND_TAX_RATE : null;
return rawRate > 1 ? (rawRate / 100) : rawRate;
}
function getDividendGross(item = {}) {
const gross = readDividendAmount(item.total_amount);
if (gross !== null) return gross;
const net = toFiniteNumber(item.net_amount);
return net + (getRecordedDividendTax(item) ?? 0);
}
function getDividendTax(item = {}) {
const recorded = getRecordedDividendTax(item);
if (recorded !== null) return recorded;
if (!permitsLegacyDividendEstimate(item)) return null;
return Math.round(getDividendGross(item) * getDividendTaxRate(item));
}
function getDividendNet(item = {}) {
const recorded = readDividendAmount(item.net_amount);
if (recorded !== null) return recorded;
const tax = getDividendTax(item);
return tax === null ? null : getDividendGross(item) - tax;
}
function formatDividendMoney(value) {
return value === null ? '—' : `${value.toLocaleString('ko-KR')}원`;
}
function formatDividendTaxDetail(item = {}, includeRate = false) {
const amount = getDividendTax(item);
if (amount === null) return '확인 필요';
const label = formatDividendMoney(amount);
if (getRecordedDividendTax(item) === 0) {
  if (item.withholding_required === false) {
    const domesticCorporation = ['domestic_for_profit_corp', 'nonprofit_or_deemed_corp'].includes(item.tax_classification);
    return label + (domesticCorporation ? ' (법인 원천징수 제외)' : ' (원천징수 제외)');
  }
  return label + (item.withholding_small_amount === true ? ' (소액부징수 면제)' : '');
}
const rate = includeRate ? getDividendTaxRate(item) : null;
if (permitsLegacyDividendEstimate(item)) {
  return label + (rate > 0 ? ` (${(rate * 100).toFixed(1)}% 기준 추정)` : ' (추정)');
}
return label + (rate > 0 ? ` (${(rate * 100).toFixed(1)}%)` : '');
}
function getDividendDateValue(item = {}) {
return item.paid_at || item.payment_due_date || item.finalized_at || item.member_visible_at || item.approved_at || item.created_at || null;
}
function portalHistorySortTime(value) {
if (!value) return 0;
// A date-only entry starts at midnight in Korea, not midnight UTC.
const time = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00+09:00' : value).getTime();
return Number.isFinite(time) ? time : 0;
}
function getDividendSortTime(item = {}) {
return portalHistorySortTime(item.sort_at || getDividendDateValue(item));
}
function getDividendDisplayDate(item = {}, fallback = '-') {
return formatMemberKstDate(getDividendDateValue(item), fallback);
}
function getDividendDateLabel(item = {}) {
if (item.paid_at) return '지급일';
if (item.payment_due_date) return '지급예정일';
if (item.finalized_at || item.member_visible_at) return '확정일';
return '기록일';
}
function getDividendPaymentStatusLabel(item = {}) {
const status = String(item.payment_status || item.batch_status || '').toUpperCase();
if (item.paid_at && (!item.payment_status || status === 'PAID')) return '지급 완료';
if (status === 'FILE_EXPORTED') return '이체 파일 생성';
if (status === 'HELD') return '보류';
if (status === 'FAILED') return '지급 실패';
if (status === 'CANCELED' || status === 'CANCELLED') return '취소';
if (status === 'PAYMENT_READY') return '지급 준비';
if (status === 'READY' || item.payment_due_date) return '지급 예정';
if (status === 'FINALIZED') return '확정';
return item.member_visible_at || item.finalized_at ? '확정' : '-';
}
function getDividendTimelineTitle(item = {}) {
const status = String(item.payment_status || '').toUpperCase();
if (item.paid_at && (!item.payment_status || status === 'PAID')) return '배당금 지급';
if (status === 'HELD') return '배당금 지급 보류';
if (status === 'FAILED') return '배당금 지급 실패';
if (status === 'CANCELED' || status === 'CANCELLED') return '배당금 지급 취소';
if (status === 'FILE_EXPORTED') return '배당금 이체 파일 생성';
if (item.payment_due_date || status === 'READY') return '배당금 지급 예정';
return '배당금 확정';
}
function normalizeDividendHistoryRow(row = {}, sourceType = 'LEGACY_DIVIDEND') {
const normalized = { ...row, source_type: row.source_type || sourceType };
const gross = getDividendGross(normalized);
return {
...normalized,
total_amount: gross,
net_amount: getDividendNet({ ...normalized, total_amount: gross }),
paid_at: row.paid_at || null,
payment_due_date: row.payment_due_date || null,
created_at: row.created_at || row.finalized_at || row.member_visible_at || row.approved_at || null
};
}
function mergeDividendHistoryRows(legacyRows = [], confirmedRows = []) {
const merged = [];
const seen = new Set();
const addRow = (row, sourceType) => {
if (!row) return;
const normalized = normalizeDividendHistoryRow(row, sourceType);
const key = normalized.dividend_item_id
? `batch:${normalized.dividend_item_id}`
: (normalized.id ? `legacy:${normalized.id}` : `${normalized.source_type}:${normalized.fiscal_year}:${getDividendGross(normalized)}:${getDividendDateValue(normalized) || ''}`);
if (seen.has(key)) return;
seen.add(key);
merged.push(normalized);
};
(confirmedRows || []).forEach(row => addRow(row, 'DIVIDEND_BATCH'));
(legacyRows || []).forEach(row => addRow(row, 'LEGACY_DIVIDEND'));
merged.sort((a, b) => getDividendSortTime(b) - getDividendSortTime(a));
return merged;
}
async function fetchConfirmedDividendHistory(memberUuid) {
try {
if (!_supabase || !memberUuid || !canViewMemberDividends()) return [];
const { data: detailedData, error: detailedError } = await _supabase.rpc('list_my_dividend_history_v2', {
p_member_uuid: memberUuid
});
if (!detailedError) {
return Array.isArray(detailedData) ? detailedData.map(row => normalizeDividendHistoryRow(row, 'DIVIDEND_BATCH')) : [];
}

const { data, error } = await _supabase.rpc('list_my_dividend_history', {
p_member_uuid: memberUuid
});
if (error) {
CoopSafeLog.warn("confirmed dividend history rpc unavailable:", detailedError?.message || error.message || error);
return [];
}
return Array.isArray(data) ? data.map(row => normalizeDividendHistoryRow(row, 'DIVIDEND_BATCH')) : [];
} catch (e) {
CoopSafeLog.warn("confirmed dividend history load failed:", e);
return [];
}
}

function getSupabaseAuthStorageKeys() {
const prefix = `sb-${SUPABASE_PROJECT_REF}-auth-token`;
const matched = [];
[localStorage, sessionStorage].forEach((store) => {
for (let i = 0; i < store.length; i += 1) {
const key = store.key(i);
if (key && key.indexOf(prefix) === 0) matched.push([store, key]);
}
});
return matched;
}

function hasSupabaseAuthCache() {
return getSupabaseAuthStorageKeys().length > 0;
}

function clearSupabaseAuthCache() {
try {
getSupabaseAuthStorageKeys().forEach(([store, key]) => store.removeItem(key));
} catch (e) {
CoopSafeLog.error("Failed to clear Supabase auth cache:", e);
}
}

async function signOutSilently(client = _supabase) {
resetPortalLinkState();
portalPendingAccessActor = '';
clearManualMatchState();
window.ContributionCertPreview?.clear({restoreFocus:false});
clearPortalProfileEdits();
resetFamilyRegistrationDraft();
suppressSessionExpiredHandling = true;
try {
if (client && client.auth) await client.auth.signOut();
} catch (e) {
CoopSafeLog.error("Silent sign-out failed:", e);
} finally {
setTimeout(() => { suppressSessionExpiredHandling = false; }, 500);
}
}

function showSessionExpiredNoticeOnce() {
if (sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY) === '1') return;
sessionStorage.setItem(SESSION_EXPIRED_NOTICE_KEY, '1');
showModal("로그인 세션이 만료되었습니다.\n다시 로그인하면 이어서 이용할 수 있습니다.");
}

async function recoverFromExpiredSession() {
clearSupabaseAuthCache();
await signOutSilently(_supabase);
curAuth = null;
curMem = null;
portalBootReadyUserId = '';
hidePortalRetryState();
showOnly('loginSection');
showLoading(false);
showSessionExpiredNoticeOnce();
}

try {
_supabase = window.CoopRouteGuard?.createSupabaseClient
? window.CoopRouteGuard.createSupabaseClient(supabase, SUPABASE_URL, SUPABASE_KEY, {global:{fetch:window.CoopLoginRequestGuard.boundedFetch(window.fetch.bind(window),SUPABASE_URL)}})
: supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {global:{fetch:window.CoopLoginRequestGuard.boundedFetch(window.fetch.bind(window),SUPABASE_URL)}});
window._client = _supabase;
// [보안] 간단 HTML 이스케이프
function escapeHtml(value = '') {
return String(value)
.replace(/&/g, '&amp;')
.replace(/</g, '&lt;')
.replace(/>/g, '&gt;')
.replace(/\"/g, '&quot;')
.replace(/'/g, '&#39;');
}
function escapeJsString(value = '') {
return String(value ?? '')
.replace(/\\/g, '\\\\')
.replace(/'/g, '\\u0027')
.replace(/"/g, '\\u0022')
.replace(/&/g, '\\u0026')
.replace(/</g, '\\u003C')
.replace(/>/g, '\\u003E')
.replace(/\u2028/g, '\\u2028')
.replace(/\u2029/g, '\\u2029')
.replace(/\r/g, '\\r')
.replace(/\n/g, '\\n');
}
function encodeInlineArgument(value) {
return encodeURIComponent(String(value ?? '')).replace(/'/g, '%27');
}
function safeUrl(value = '') {
const raw = String(value || '').trim();
if (!raw) return '';
try {
const url = new URL(raw, window.location.origin);
if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
return url.href;
} catch (_) {
return '';
}
}
handleManualSession();
} catch (e) {
CoopSafeLog.error("Supabase Init Error", e);
showModal("시스템 연결 오류");
}

const EDUCATION_GUEST_CONSENT_VERSION = 'education-guest-v1-2026-08-04';
const HUMANITIES_INTEGRATION_URL = `${SUPABASE_URL}/functions/v1/erp-humanities-integration`;
const COOP_PUBLISHABLE_KEY = 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
const HUMANITIES_CHECKIN_URL = 'https://wmynvcuedusjnufmhdqv.supabase.co/functions/v1/course-checkin';
const HUMANITIES_PUBLISHABLE_KEY = 'sb_publishable_rXN3xjZ2aJGeb00QMEs1KQ_bChOdSRI';
const HUMANITIES_CHECKIN_TERMS_VERSION = 'course-checkin-v1-2026-08-04';
let educationQrContext = null;
let educationGuestPrivacyReturnFocus = null;
let educationGuestPrivacyPreviousBodyOverflow = '';
let pendingHumanitiesCourseCheckIn = false;
let humanitiesAccountLinkView = null;

function setEducationQrInlineStatus(message, type = 'info') {
const status = document.getElementById('educationQrInlineStatus');
if (!status) return;
status.textContent = String(message || '');
status.className = `education-qr-inline-status ${type} show`;
} // End of setEducationQrInlineStatus

function clearEducationQrInlineStatus() {
const status = document.getElementById('educationQrInlineStatus');
if (!status) return;
status.textContent = '';
status.className = 'education-qr-inline-status';
} // End of clearEducationQrInlineStatus

function getHumanitiesHandoffToken() {
try {
const token = String(new URLSearchParams(window.location.search || '').get('humanities_handoff') || '').trim().toLowerCase();
return /^[0-9a-f]{64}$/.test(token) ? token : '';
} catch (_) { return ''; }
} // End of getHumanitiesHandoffToken

function getHumanitiesAccountLinkToken() {
try {
const token = String(new URLSearchParams(window.location.search || '').get('humanities_account_link') || '').trim().toLowerCase();
return /^[0-9a-f]{64}$/.test(token) ? token : '';
} catch (_) { return ''; }
} // End of getHumanitiesAccountLinkToken

function getHumanitiesQrToken() {
try {
const token = String(new URLSearchParams(window.location.search || '').get('humanities_qr') || '').trim().toLowerCase();
return /^[0-9a-f]{64}$/.test(token) ? token : '';
} catch (_) { return ''; }
} // End of getHumanitiesQrToken

function getHumanitiesOptionalToken() {
try {
const token = String(new URLSearchParams(window.location.search || '').get('humanities_optional') || '').trim().toLowerCase();
return /^[0-9a-f]{64}$/.test(token) ? token : '';
} catch (_) { return ''; }
} // End of getHumanitiesOptionalToken

function humanitiesReturnUrl(params = {}) {
const qrToken = getHumanitiesQrToken();
const url = new URL('https://humanities.yll.or.kr/index.html');
if (qrToken) url.searchParams.set('checkin', qrToken);
Object.entries(params).forEach(([key, value]) => {
if (value !== undefined && value !== null && String(value) !== '') url.searchParams.set(key, String(value));
});
return url.toString();
} // End of humanitiesReturnUrl

function humanitiesAccountLinkReturnUrl(params = {}) {
const url = new URL('https://humanities.yll.or.kr/index.html');
Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
return url.toString();
} // End of humanitiesAccountLinkReturnUrl

async function callEducationIntegration(url, apiKey, payload, accessToken = '', signal) {
const response = await fetch(url, {
method:'POST', signal,
headers:{ apikey:apiKey, Authorization:`Bearer ${accessToken || apiKey}`, 'Content-Type':'application/json' },
body:JSON.stringify(payload)
});
const result = await response.json().catch(() => ({}));
if (!response.ok || result?.ok === false) {
const error = new Error(String(result?.error || (payload.action === 'complete_account_link' ? '계정 연동을 완료하지 못했습니다.' : '교육 출석 연동에 실패했습니다.')));
error.code = String(result?.code || 'INTEGRATION_FAILED');
error.fallback = result?.fallback === true;
throw error;
}
const handoff = payload.action === 'complete_member_handoff' || payload.action === 'complete_authenticated_member_handoff';
const checkin = payload.action === 'partner_checkin';
if ((handoff && (result?.ok !== true || typeof result.receipt_token !== 'string' || !result.receipt_token.trim()))
    || (checkin && (result?.ok !== true || !['CHECKED_IN', 'ALREADY_RECORDED'].includes(result.status)))) {
const error = new Error(checkin
    ? '출석 결과를 확인하지 못했어요. 교육 담당자에게 출석 여부를 확인해 주세요.'
    : '조합원 확인 결과를 받지 못했어요. QR을 다시 확인해 주세요.');
error.code = 'INTEGRATION_RESULT_UNCONFIRMED';
throw error;
}
return result;
} // End of callEducationIntegration

function syncEducationSignupLink() {
const link = document.getElementById('educationQrSignupLink');
if (!link || educationQrContext?.status !== 'OPEN') return;
const token = getPendingEducationQrToken();
const code = String(educationQrContext.coop_code || '').trim();
const mismatch = portalPlatformContext && (!code || code !== portalPlatformContext.coop_code);
link.removeAttribute('href');
link.onclick = null;
link.setAttribute('aria-disabled','true');
link.classList.add('disabled');
link.textContent = '조합원 가입';
if (!token || mismatch) {
link.textContent = '교육 조합의 QR을 확인해 주세요';
return;
}
if (!portalSignupEntryPath && !retryPortalBranding) return;
link.removeAttribute('aria-disabled');
link.classList.remove('disabled');
if (portalSignupEntryPath && code && code === portalPlatformContext?.coop_code) {
const url = new URL(portalSignupEntryPath, location.origin);
url.searchParams.set('coop', code);
url.searchParams.set('education_checkin', token);
link.href = url.href;
} else if (retryPortalBranding) {
link.textContent = '가입 설정 다시 확인';
link.href = '#';
link.onclick = e => { e.preventDefault(); retryPortalBranding?.(); };
}
}

function showEducationQrMode(mode) {
const quickForm = document.getElementById('educationQrQuickForm');
const guestForm = document.getElementById('educationQrGuestForm');
const loginArea = document.getElementById('educationQrLoginAuthArea');
if (quickForm) quickForm.classList.toggle('hidden', mode !== 'quick');
if (guestForm) guestForm.classList.toggle('hidden', mode !== 'guest');
if (loginArea) loginArea.classList.toggle('hidden', mode !== 'login');
clearEducationQrInlineStatus();
if (mode === 'quick') window.setTimeout(() => document.getElementById('educationQrQuickName')?.focus(), 0);
if (mode === 'guest') window.setTimeout(() => document.getElementById('educationQrGuestName')?.focus(), 0);
if (mode === 'login') window.setTimeout(() => document.getElementById('emailInput')?.focus(), 0);
} // End of showEducationQrMode

async function initializeEducationQrEntry() {
const token = getPendingEducationQrToken();
const humanitiesHandoff = getHumanitiesHandoffToken();
const panel = document.getElementById('educationQrEntryPanel');
const loginArea = document.getElementById('educationQrLoginAuthArea');
if (!panel || !loginArea) return;

if (humanitiesHandoff && getHumanitiesQrToken()) {
panel.classList.remove('hidden');
const title = document.getElementById('educationQrEntryTitle');
const meta = document.getElementById('educationQrEntryMeta');
const choices = document.getElementById('educationQrChoiceGrid');
if (title) title.textContent = '모두의 인문학 연동 교육';
if (meta) meta.textContent = (currentMemberCoopName || getMembermanageFallbackCoopName()) + ' 조합원 정보를 확인하면 같은 교육의 출석이 한 번 기록됩니다.';
if (choices) choices.classList.add('hidden');
document.getElementById('educationQrQuickAlternative')?.classList.add('hidden');
showEducationQrMode('login');
setEducationQrInlineStatus('조합원 계정으로 로그인하면 이름과 전화번호를 다시 입력하지 않고 출석합니다.', 'info');
return;
}

if (!token) {
panel.classList.add('hidden');
loginArea.classList.remove('hidden');
return;
}

panel.classList.remove('hidden');
loginArea.classList.add('hidden');
document.getElementById('educationQrQuickAlternative')?.classList.remove('hidden');
const title = document.getElementById('educationQrEntryTitle');
const meta = document.getElementById('educationQrEntryMeta');
const choices = document.getElementById('educationQrChoiceGrid');
if (title) title.textContent = '교육 정보를 확인하는 중...';
if (meta) meta.textContent = '';
if (choices) choices.classList.add('hidden');

try {
const { data, error } = await readPortalEntryRpc('participation_public_get_education_qr', { p_qr_token: token });
if (error) throw error;
const result = data || {};
if (!result.ok || result.status === 'INVALID') {
if (title) title.textContent = '유효하지 않은 교육 QR입니다.';
setEducationQrInlineStatus('새로 발급된 QR을 다시 스캔하거나 관리자에게 확인해주세요.', 'danger');
loginArea.classList.remove('hidden');
return;
}

educationQrContext = result;
if (title) title.textContent = String(result.title || '교육');
if (meta) {
const timeText = result.ends_at
? `${formatMemberKstDateTime(result.starts_at)} ~ ${formatMemberKstDateTime(result.ends_at)}`
: formatMemberKstDateTime(result.starts_at);
meta.textContent = `${String(result.coop_name || '')} · ${timeText} · ${String(result.location || '-')}`;
}

if (result.status === 'NOT_OPEN') {
setEducationQrInlineStatus(`출석 접수 전입니다. ${formatMemberKstDateTime(result.opens_at)}부터 접수할 수 있습니다.`, 'warning');
return;
}
if (result.status === 'CLOSED') {
setEducationQrInlineStatus(educationQrResultMessage(result), 'warning');
return;
}

if (choices) choices.classList.remove('hidden');
syncEducationSignupLink();
showEducationQrMode('choices');
} catch (error) {
CoopSafeLog.error("education QR public context failed:", error?.message || error);
if (title) title.textContent = '교육 정보를 불러오지 못했습니다.';
setEducationQrInlineStatus('연결 상태를 확인한 뒤 새로고침해주세요.', 'danger');
loginArea.classList.remove('hidden');
}
} // End of initializeEducationQrEntry

function educationQrDeadline(result) {
// Legacy responses carry the event end, not the end of the QR attendance window.
if (result.closes_at) return formatMemberKstDateTime(result.closes_at);
const end = Date.parse(result.ends_at);
return Number.isFinite(end) ? formatMemberKstDateTime(new Date(end + 60 * 60_000)) : '-';
}

function educationQrResultMessage(result, successLabel) {
const title = String(result?.title || educationQrContext?.title || '교육');
const status = String(result?.status || 'INVALID');
if (status === 'ALREADY_ATTENDED' || status === 'ALREADY_RECORDED') return `“${title}” 교육에 이미 참석 등록되어 있습니다.`;
if (status === 'CHECKED_IN' || status === 'GUEST_RECORDED') return `“${title}” ${successLabel}`;
if (status === 'NOT_OPEN') return `출석 접수 전입니다. ${formatMemberKstDateTime(result?.opens_at)}부터 접수할 수 있습니다.`;
if (status === 'CLOSED') return `출석 접수가 종료되었습니다. 출석 마감: ${educationQrDeadline(result)}`;
return '';
} // End of educationQrResultMessage

// Both public forms and the signed-in flow consume the same QR.
function setPublicEducationQrBusy(busy) {
pendingEducationQrCheckIn = busy;
for (const id of ['educationQrChoiceGrid','educationQrQuickForm','educationQrGuestForm']) {
const region = document.getElementById(id);
region.inert = busy;
region.setAttribute('aria-busy', String(busy));
}
}

function finishPublicEducationQr(message) {
clearPendingEducationQrToken();
document.getElementById('educationQrChoiceGrid').classList.add('hidden');
for (const id of ['educationQrQuickForm','educationQrGuestForm']) {
const form = document.getElementById(id);
form.classList.add('hidden');
form.reset();
}
setEducationQrInlineStatus(message, 'success');
}

async function submitEducationQrQuickCheckIn(event) {
event.preventDefault();
if (pendingEducationQrCheckIn) return;
const token = getPendingEducationQrToken();
const humanitiesHandoff = getHumanitiesHandoffToken();
const humanitiesQr = getHumanitiesQrToken();
const name = String(document.getElementById('educationQrQuickName')?.value || '').trim();
if (!ERPNumberInput.reportContacts('educationQrQuickPhone')) return;
const phone = String(document.getElementById('educationQrQuickPhone')?.value || '').trim();
const button = document.getElementById('educationQrQuickSubmit');
if ((!token && !(humanitiesHandoff && humanitiesQr)) || !name || !phone) return setEducationQrInlineStatus('이름과 휴대전화번호 전체를 입력해주세요.', 'warning');
if (button?.disabled) return;
setPublicEducationQrBusy(true);
if (button) button.disabled = true;
clearEducationQrInlineStatus();
try {
if (humanitiesHandoff && humanitiesQr) {
const partner = await callEducationIntegration(HUMANITIES_INTEGRATION_URL, COOP_PUBLISHABLE_KEY, {
action:'complete_member_handoff', handoff_token:humanitiesHandoff, participant_name:name, phone
});
const humanitiesResult = await callEducationIntegration(HUMANITIES_CHECKIN_URL, HUMANITIES_PUBLISHABLE_KEY, {
action:'partner_checkin', qr_token:humanitiesQr, partner_receipt:partner.receipt_token,
participant_name:name, phone, age_confirmed:true, privacy_consent:true,
terms_version:HUMANITIES_CHECKIN_TERMS_VERSION,
optional_handoff_token:getHumanitiesOptionalToken() || null
});
setEducationQrInlineStatus(humanitiesResult.status === 'ALREADY_RECORDED'
    ? '이미 출석한 교육입니다. 돌아가는 중입니다.'
    : '조합원 확인과 모두의 인문학 체크인이 완료되었습니다. 돌아가는 중입니다.', 'success');
window.location.replace(humanitiesReturnUrl({
partner_status:'success', optional_warning:humanitiesResult?.optional_info_save_failed === true ? '1' : null
}));
return;
}
const { data, error } = await _supabase.rpc('participation_public_education_quick_check_in', {
p_qr_token: token,
p_name: name,
p_phone: phone
});
if (error) throw error;
const result = data || {};
const message = educationQrResultMessage(result, '교육 참석이 등록되었습니다.');
if (result.ok && message) {
finishPublicEducationQr(message);
return;
}
if (result.status === 'AUTH_FAILED') {
showEducationQrMode('login');
setEducationQrInlineStatus('입력한 정보로 간편 인증을 완료하지 못했습니다. 로그인 인증을 이용해주세요.', 'warning');
return;
}
setEducationQrInlineStatus(message || '출석을 등록하지 못했습니다. QR과 입력값을 확인해주세요.', 'danger');
} catch (error) {
if (humanitiesHandoff && (error?.fallback === true || error?.code === 'MEMBER_NOT_FOUND')) {
setEducationQrInlineStatus('조합원 정보를 찾을 수 없어 일반 체크인으로 전환됩니다.', 'warning');
window.setTimeout(() => window.location.replace(humanitiesReturnUrl({
partner_fallback:'1', optional_handoff:getHumanitiesOptionalToken() || null
})), 700);
return;
}
CoopSafeLog.error("education QR quick check-in failed:", error?.message || error);
setEducationQrInlineStatus(error?.code === 'INTEGRATION_RESULT_UNCONFIRMED'
    ? error.message : '출석을 등록하지 못했습니다. 잠시 후 다시 시도해주세요.', 'danger');
} finally {
setPublicEducationQrBusy(false);
if (button) button.disabled = false;
}
} // End of submitEducationQrQuickCheckIn

async function currentCoopAccessToken(expectedActor) {
const { data, error } = await _supabase.auth.getSession();
if (error || !data?.session?.access_token || (expectedActor && data.session.user?.id !== expectedActor)) throw new Error('조합원 로그인이 필요합니다.');
return data.session.access_token;
} // End of currentCoopAccessToken

async function handlePendingHumanitiesCourseCheckIn(isCurrent = () => true) {
if (pendingHumanitiesCourseCheckIn || !isCurrent()) return;
const handoffToken = getHumanitiesHandoffToken();
const humanitiesQr = getHumanitiesQrToken();
if (!handoffToken || !humanitiesQr || !curAuth || !curMem) return;
pendingHumanitiesCourseCheckIn = true;
showLoading(true, '연동 교육 출석을 확인하는 중...');
try {
const accessToken = await currentCoopAccessToken();
if (!isCurrent()) return;
const partner = await callEducationIntegration(HUMANITIES_INTEGRATION_URL, COOP_PUBLISHABLE_KEY, {
action:'complete_authenticated_member_handoff', handoff_token:handoffToken
}, accessToken);
if (!isCurrent()) return;
const humanitiesResult = await callEducationIntegration(HUMANITIES_CHECKIN_URL, HUMANITIES_PUBLISHABLE_KEY, {
action:'partner_checkin', qr_token:humanitiesQr, partner_receipt:partner.receipt_token,
age_confirmed:true, privacy_consent:true, terms_version:HUMANITIES_CHECKIN_TERMS_VERSION,
optional_handoff_token:getHumanitiesOptionalToken() || null
});
if (!isCurrent()) return;
window.location.replace(humanitiesReturnUrl({
partner_status:'success', optional_warning:humanitiesResult?.optional_info_save_failed === true ? '1' : null
}));
} catch (error) {
if (!isCurrent()) return;
CoopSafeLog.error("authenticated humanities check-in failed:", error?.message || error);
if (error?.fallback === true || error?.code === 'MEMBER_NOT_FOUND') {
window.location.replace(humanitiesReturnUrl({
partner_fallback:'1', optional_handoff:getHumanitiesOptionalToken() || null
}));
return;
}
setEducationQrInlineStatus(error?.message || '연동 교육 출석을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.', 'danger');
} finally {
pendingHumanitiesCourseCheckIn = false;
if (isCurrent()) showLoading(false);
}
} // End of handlePendingHumanitiesCourseCheckIn

function clearHumanitiesAccountLink() {
const previous = humanitiesAccountLinkView;
humanitiesAccountLinkView = null;
previous?.controller?.abort();
const modal = document.getElementById('humanitiesAccountLinkModal');
modal.style.display = 'none';
modal.setAttribute('aria-hidden','true');
modal.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; input.disabled = false; });
document.getElementById('humanitiesAccountLinkStatus').textContent = '';
document.getElementById('humanitiesAccountLinkSubmit').disabled = false;
}

function currentHumanitiesAccountLink(view) {
return !!view && view === humanitiesAccountLinkView && view.owner === portalApplicationOwner()
    && view.member === curMem?.id && view.startToken === getHumanitiesAccountLinkToken();
}

function handlePendingHumanitiesAccountLink() {
if (currentHumanitiesAccountLink(humanitiesAccountLinkView)) return;
const startToken = getHumanitiesAccountLinkToken(), owner = portalApplicationOwner();
if (humanitiesAccountLinkView || startToken) clearHumanitiesAccountLink();
if (!startToken || !owner || !curMem?.id) return;
humanitiesAccountLinkView = {startToken, owner, member:curMem.id};
const modal = document.getElementById('humanitiesAccountLinkModal');
modal.style.display = 'flex';
modal.setAttribute('aria-hidden', 'false');
} // End of handlePendingHumanitiesAccountLink

async function completeHumanitiesAccountLink() {
const view = humanitiesAccountLinkView;
if (!currentHumanitiesAccountLink(view) || view.controller) return;
const button = document.getElementById('humanitiesAccountLinkSubmit');
const status = document.getElementById('humanitiesAccountLinkStatus');
const choices = document.querySelectorAll('#humanitiesAccountLinkModal input[type="checkbox"]');
const payload = {
action:'complete_account_link', start_token:view.startToken,
consent_birth_year:document.getElementById('humanitiesLinkBirthYear').checked,
consent_gender:document.getElementById('humanitiesLinkGender').checked,
consent_residence:document.getElementById('humanitiesLinkResidence').checked
};
const controller = view.controller = new AbortController();
const current = () => currentHumanitiesAccountLink(view) && controller === view.controller;
button.disabled = true;
choices.forEach(input => { input.disabled = true; });
status.textContent = '조합원 계정을 확인하는 중입니다.';
try {
const result = await ERPReadDeadline.run(async signal => {
const accessToken = await currentCoopAccessToken(curAuth.id);
if (!current() || signal.aborted) return;
return callEducationIntegration(HUMANITIES_INTEGRATION_URL, COOP_PUBLISHABLE_KEY, payload, accessToken, signal);
}, {signal:controller.signal,timeoutMs:15000});
if (!current()) return;
if (result?.ok !== true || typeof result.receipt_token !== 'string' || !/^[0-9a-f]{64}$/.test(result.receipt_token))
    throw new Error('계정 연동 결과를 확인하지 못했습니다. 다시 시도해 주세요.');
window.location.replace(humanitiesAccountLinkReturnUrl({ coop_link_receipt:result.receipt_token }));
clearHumanitiesAccountLink();
} catch (error) {
if (!current()) return;
view.controller = null;
status.textContent = error?.code === 'ERP_READ_TIMEOUT' ? '응답이 늦어지고 있습니다. 다시 시도해 주세요.'
    : error?.message || '계정 연동을 완료하지 못했습니다.';
button.disabled = false;
choices.forEach(input => { input.disabled = false; });
}
} // End of completeHumanitiesAccountLink

function cancelHumanitiesAccountLink() {
if (!humanitiesAccountLinkView) return;
clearHumanitiesAccountLink();
window.location.replace(humanitiesAccountLinkReturnUrl({ coop_link_cancelled:'1' }));
} // End of cancelHumanitiesAccountLink

async function submitEducationQrGuestCheckIn(event) {
event.preventDefault();
if (pendingEducationQrCheckIn) return;
const token = getPendingEducationQrToken();
const name = String(document.getElementById('educationQrGuestName')?.value || '').trim();
if (!ERPNumberInput.reportContacts('educationQrGuestPhone')) return;
const phone = String(document.getElementById('educationQrGuestPhone')?.value || '').trim();
const ageConfirmed = document.getElementById('educationQrGuestAge')?.checked === true;
const privacyConsent = document.getElementById('educationQrGuestPrivacy')?.checked === true;
const button = document.getElementById('educationQrGuestSubmit');
if (!token || !name || !phone) return setEducationQrInlineStatus('이름과 휴대전화번호 전체를 입력해주세요.', 'warning');
if (!ageConfirmed) return setEducationQrInlineStatus('만 14세 이상 확인이 필요합니다.', 'warning');
if (!privacyConsent) return setEducationQrInlineStatus('개인정보 수집·이용 동의가 필요합니다.', 'warning');
if (button?.disabled) return;
setPublicEducationQrBusy(true);
if (button) button.disabled = true;
clearEducationQrInlineStatus();
try {
const { data, error } = await _supabase.rpc('participation_public_education_guest_check_in', {
p_qr_token: token,
p_name: name,
p_phone: phone,
p_age_confirmed: ageConfirmed,
p_privacy_consent: privacyConsent,
p_consent_version: EDUCATION_GUEST_CONSENT_VERSION
});
if (error) throw error;
const result = data || {};
const message = educationQrResultMessage(result, '교육 출석이 비조합원으로 기록되었습니다.');
if (result.ok && message) {
finishPublicEducationQr(`${message}\n전화번호는 30일, 이름과 참석 기록은 6개월 이내 보관됩니다.`);
return;
}
if (result.status === 'MEMBER_AUTH_REQUIRED') {
showEducationQrMode('login');
setEducationQrInlineStatus('조합원 정보와 일치합니다. 간편 인증 또는 로그인 인증을 이용해주세요.', 'warning');
return;
}
setEducationQrInlineStatus(message || '출석을 기록하지 못했습니다. QR과 입력값을 확인해주세요.', 'danger');
} catch (error) {
CoopSafeLog.error("education QR guest check-in failed:", error?.message || error);
setEducationQrInlineStatus('출석을 기록하지 못했습니다. 잠시 후 다시 시도해주세요.', 'danger');
} finally {
setPublicEducationQrBusy(false);
if (button) button.disabled = false;
}
} // End of submitEducationQrGuestCheckIn

function openEducationGuestPrivacyModal() {
const modal = document.getElementById('educationGuestPrivacyModal');
if (!modal) return;
educationGuestPrivacyReturnFocus = document.activeElement;
educationGuestPrivacyPreviousBodyOverflow = document.body.style.overflow || '';
document.body.style.overflow = 'hidden';
modal.style.display = 'flex';
modal.setAttribute('aria-hidden', 'false');
document.getElementById('educationGuestPrivacyClose')?.focus();
} // End of openEducationGuestPrivacyModal

function closeEducationGuestPrivacyModal() {
const modal = document.getElementById('educationGuestPrivacyModal');
if (!modal) return;
modal.style.display = 'none';
modal.setAttribute('aria-hidden', 'true');
document.body.style.overflow = educationGuestPrivacyPreviousBodyOverflow;
if (educationGuestPrivacyReturnFocus && typeof educationGuestPrivacyReturnFocus.focus === 'function') educationGuestPrivacyReturnFocus.focus();
educationGuestPrivacyReturnFocus = null;
} // End of closeEducationGuestPrivacyModal

document.getElementById('educationGuestPrivacyModal')?.addEventListener('click', function(event) {
if (event.target === event.currentTarget) closeEducationGuestPrivacyModal();
});
document.addEventListener('keydown', function(event) {
const modal = document.getElementById('educationGuestPrivacyModal');
if (!modal || modal.style.display !== 'flex') return;
if (event.key === 'Escape') {
event.preventDefault();
event.stopImmediatePropagation();
closeEducationGuestPrivacyModal();
return;
}
if (event.key === 'Tab') {
event.preventDefault();
document.getElementById('educationGuestPrivacyClose')?.focus();
}
}, true);

// [신규] URL로 전달된 토큰을 낚아채서 세션 복구하기
async function handleManualSession() {
const params = new URLSearchParams(window.location.search);
const accessToken = params.get('at');
const refreshToken = params.get('rt');

if (accessToken && refreshToken) {
// 1. 수동으로 세션 설정
const { data, error } = await _supabase.auth.setSession({
access_token: accessToken,
refresh_token: refreshToken
});

if (!error && data.session) {
// 2. URL에서 토큰 흔적 지우기 (보안 및 미관상)
// 현재 페이지 주소에서 파라미터만 싹 제거해서 주소창 업데이트
const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
window.history.replaceState({}, document.title, cleanUrl);

// 3. (중요) 전역 변수 업데이트해주기
curAuth = data.session.user;

// 4. 원래 로직 실행 (handleLoginSuccess 등 호출 필요하면 여기서 호출)
// 하지만 보통 아래쪽 onAuthStateChange가 이걸 감지하고 알아서 실행함.
} else {
CoopSafeLog.error("세션 복구 실패:", error);
}
}
}
// [신규] 스마트 새로고침: 현재 보고 있는 프로필을 유지하며 데이터 갱신
async function reloadDashboard() {
// 1. 보고 있던 계정(curMem)이 있으면 그 ID, 없으면 로그인 계정(curAuth) ID 사용
const targetId = getPreferredDashboardProfileId();

if (targetId) {
await loadDashboardData(targetId);
} else {
location.reload(); // 최후의 수단 (아무 정보도 없으면 전체 새로고침)
}
}

// [신규] 친절한 에러 메시지 변환기
// [수정] 에러 메시지 번역기 (시간 제한 에러 감지 기능 추가)
// [수정] 더 똑똑해진 에러 번역기
function translateAuthError(errorMsg) {
if (!errorMsg) return '알 수 없는 오류가 발생했습니다.';

const msg = errorMsg.toLowerCase();

// 1. 발송 빈도 제한 (가장 흔한 원인)
// "security purposes", "after X seconds", "rate limit" 등이 포함되면 제한 걸림으로 판단
if (msg.includes('security purposes') || msg.includes('after') || msg.includes('rate limit')) {
const seconds = msg.match(/\d+/); // 초 단위 숫자 추출
if (seconds) {
return `메일 발송이 제한되었습니다.\n약 ${seconds[0]}초 뒤에 다시 시도해주세요.`;
}
return '너무 많은 요청이 감지되었습니다. 잠시 후(약 1분 뒤) 다시 시도해주세요.';
}

// 2. 진짜 이메일 형식 오류인 경우만 잡기
// "validation failed"나 "invalid email" 처럼 명확한 경우만 처리
if (msg.includes('validation failed') || msg.includes('invalid email')) {
return '이메일 주소 형식이 올바르지 않습니다. (예: user@example.com)';
}

// 3. 보안 코드/OTP 오류
if (msg.includes('token') || msg.includes('otp') || msg.includes('code')) {
return '보안 코드가 만료되었거나 틀렸습니다. 다시 로그인해주세요.';
}

// 4. 그 외 알 수 없는 오류는 원문 그대로 보여줘서 진짜 원인을 파악할 수 있게 함
return '시스템 오류: ' + errorMsg;
}

function showLoading(show, msg) {
document.getElementById('loadingOverlay').style.display = show ? 'flex' : 'none';
if(msg) document.getElementById('loadingMsg').innerText = msg;
}

function hasPortalAuthenticatedUser() {
return !!(curAuth && curAuth.id);
}

function showPortalRetryState(message) {
const panel = document.getElementById('portalRetryPanel');
const text = document.getElementById('portalRetryMessage');
if (!hasPortalAuthenticatedUser()) {
hidePortalRetryState();
showOnly('loginSection');
showLoading(false);
return;
}
if (text) {
text.textContent = message || '조합원 정보를 준비하지 못했습니다. 다시 시도해 주세요.';
}
if (panel) panel.classList.add('show');
showOnly('loginSection');
showLoading(false);
}

function hidePortalRetryState() {
const panel = document.getElementById('portalRetryPanel');
if (panel) panel.classList.remove('show');
}

function resetPortalRetryState() {
const text = document.getElementById('portalRetryMessage');
if (text) {
text.textContent = '잠시 후 다시 시도해 주세요.';
}
hidePortalRetryState();
}

// [수정 1] 초기화 로직: 보안 강화 및 화면 겹침 원천 차단
// [수정] 초기화 로직: 세션 상태에 따라 showOnly로 명확하게 분기
window.addEventListener('DOMContentLoaded', async () => {
// 1. 로딩바 표시 (HTML에 이미 hidden 클래스가 박혀있으므로 화면은 백지 상태임)
if (typeof showLoading === 'function') showLoading(true, '시스템 보안 확인 중...');
resetPortalRetryState();

// 2. Supabase 연결 체크
if(!_supabase) {
if (typeof showLoading === 'function') showLoading(false);
showModal("시스템 오류: DB 연결 실패");
return;
}

const revision=++portalPublicBrandingRevision;
void hydrateMembermanagePublicBranding(()=>revision===portalPublicBrandingRevision&&!curAuth?.id&&!portalBootInProgress);
await initializeEducationQrEntry();

// 3. 인증 상태 변경 감지
_supabase.auth.onAuthStateChange(applyPortalSession);
window.CoopSessionOwner?.watch(()=>curAuth?.id, replaced=>{
 void applyPortalSession('TAB_EXIT',null);
 if(replaced)setTimeout(()=>{if(!curAuth)void restorePortalSession();},0);
});
});

let portalRestorePending=null, portalRestoreRetry=false;
async function applyPortalSession(event, session) {
if(window.CoopSessionOwner?.current(event,session)===false)return;
if (event === 'SIGNED_OUT') session = null;
// The quick form is anonymous. An ambient session can belong to a different
// member. Only this page's completed email verification starts its first claim.
if (organizationEmailEntry && session?.user?.id && curAuth?.id!==session.user.id) {
 if(!curAuth?.id){
  showOnly('loginSection');
  showLoading(false);
  return;
 }
 // Another tab changed accounts during this claim. Reset the old boot,
 // but require a fresh verification here before starting a different one.
 session=null;
}
if (session?.user?.id && document.getElementById('findEmailModalOverlay')?.style.display === 'flex') closeFindEmailModal();
portalRestoreRetry=false;
const changingAccount = !!(curAuth?.id && curAuth.id !== session?.user?.id);
if(changingAccount || event==='SIGNED_OUT'){
 resetPortalLinkState();
 if(changingAccount)for(const id of ['emailInput','otpInput']) document.getElementById(id).value='';
}
if (!session || changingAccount) {
invalidatePortalBootIdentity();
if (changingAccount && session) showOnly('loginSection');
portalCertificateAssetIntent=null;
setPortalCertificateAssetStatus();
hcrecReferralProfile?.clear();
clearMemberReferralPanels();
window.ContributionCertPreview?.clear({restoreFocus:false});
window.MemberTelegramConnection?.clear();
clearPortalProfileEdits();
resetFamilyRegistrationDraft();
}
if (session) {
++portalPublicBrandingRevision;
sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
// A metadata refresh is not a successful retry of a failed member read.
if (changingAccount) hidePortalRetryState();
curAuth = session.user || curAuth;
loginOtpFlow?.authChanged();

// 토큰 갱신과 사용자 메타데이터 변경은 현재 세션 정보만 교체한다.
// 전체 조합원 대시보드는 최초 세션 또는 실제 로그인 때만 준비한다.
if (!changingAccount && (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
return;
}

const authUserId = String(session.user?.id || '').trim();
const shouldBootPortal = changingAccount || event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'PAGE_RESTORED';
if (!shouldBootPortal) return;
if (
authUserId &&
portalBootReadyUserId === authUserId &&
hasPortalAuthenticatedUser()
) {
return;
}
// [로그인 상태] -> 데이터 로드 시작
// 주의: 여기서 바로 showOnly('dashboardSection') 하지 않음.
// 데이터가 텅 빈 화면이 보일 수 있으므로 loadDashboardData 완료 후 보여줌.
if (changingAccount && event !== 'PAGE_RESTORED') {
 const generation=portalBootGeneration;
 setTimeout(()=>{
  if(generation===portalBootGeneration && curAuth?.id===authUserId && portalBootReadyUserId!==authUserId)
   void handleLoginSuccess(curAuth);
 },0);
} else handleLoginSuccess(session.user);
} else {
curAuth = null;
showLoading(false);
loginOtpFlow?.authChanged();
portalBootReadyUserId = '';
memberAccessContext = null;
const shouldRecover =
!suppressSessionExpiredHandling &&
(event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') &&
hasSupabaseAuthCache();

if (shouldRecover) {
await recoverFromExpiredSession();
return;
}

// [비로그인 상태] -> 로그인 화면 즉시 노출
hidePortalRetryState();
showOnly('loginSection'); 
}
}

function readPortalEntryRpc(name, params, signal) {
return ERPReadDeadline.run(deadline => ERPReadDeadline.query(_supabase.rpc(name, params), deadline), {signal});
}

function hasPortalHandoffEntry() {
const params = new URLSearchParams(location.search);
return ['education_checkin','humanities_handoff','humanities_qr','humanities_account_link','humanities_optional'].some(key=>params.has(key));
}

function invalidatePortalBootIdentity() {
if (humanitiesAccountLinkView) clearHumanitiesAccountLink();
dismissEducationConsent();
clearGuardianDeadlines();
syncPortalCoopcoBanner();
if (curAuth?.id || curMem?.id || portalBootRun) {
 window.CoopDialog?.cancelAll?.(window);
 showModal.noticeCleanup?.(false);
 closeCustomModal();
 document.getElementById('customModalMsg')?.replaceChildren();
 for (const id of ['btnModalYes','btnModalNo']) document.getElementById(id).onclick = null;
 clearPortalExpandedHistory();
 resetPortalCoopOverview();
 renderPortalPendingApplications([]);
 ++portalDirectRevision;
 portalDocumentRoles=[];
 resetPortalBadges();
 document.getElementById('profileListMenu')?.replaceChildren();
 document.getElementById('headerLogoutBtn')?.classList.add('hidden');
 try { sessionStorage.removeItem('lastActiveProfile');sessionStorage.removeItem('activeMemberType'); } catch {}
}
resetPortalHall();
resetMeetingQuickCards();
++portalBootGeneration;
portalPendingAccessActor = '';
clearManualMatchState();
++portalProfileLoadRevision;
portalBootRun = null;
portalBootInProgress = false;
portalBootReadyUserId = '';
loginBadgeGrantRun?.controller.abort();
loginBadgeGrantRun = null;
rootMemberProfileId = null;
memberAccessContext = null;
curMem = null;
currentMemberCoopId = null;
coopRuntimeModules = null;
coopRuntimeProfile = '';
coopRuntimeFormalName = '';
loadMemberCapitalRules.cancel?.();
invalidatePortalProfileDirectoryRead(true);
invalidateIncomingConnects();
}

// A cached document can miss the other tab's auth notification while frozen.
window.addEventListener('pagehide',event=>{
 if(!event.persisted)return;
 portalRestorePending=null;
 document.documentElement.hidden=true;
});
window.addEventListener('pageshow',event=>{
 if(event.persisted)void restorePortalSession();
});
async function restorePortalSession(){
 if(portalRestorePending)return;
 const request=portalRestorePending={generation:portalBootGeneration};
 const current=()=>request===portalRestorePending&&request.generation===portalBootGeneration;
 try{
  const {data,error}=await ERPReadDeadline.run(()=>_supabase.auth.getSession());
  if(!current())return;
  if(error)throw error;
  const session=data?.session;
  if(session?.user?.id&&session.user.id===curAuth?.id){
   if(curMem?.id || ['former','expelled'].includes(memberAccessContext?.access_mode)){
    if(formerMemberViewKey){
     formerMemberViewRead?.abort();formerMemberViewRead=null;
     resetFormerSummary();
    }
    clearPortalExpandedHistory();
    portalPendingAccessActor=session.user.id;
    await runPortalBoot(session.user);
   }
   return;
  }
  await applyPortalSession('PAGE_RESTORED',session?.user?.id?session:null);
 }catch(error){
  if(!current())return;
  await applyPortalSession('PAGE_RESTORED',null);
  if(request!==portalRestorePending||curAuth?.id)return;
  portalRestoreRetry=true;
  resetPortalRetryState();
  document.getElementById('portalRetryPanel')?.classList.add('show');
 }finally{
  if(request===portalRestorePending){
   portalRestorePending=null;
   document.documentElement.hidden=false;
  }
 }
}

// =========================================================================
// 2. 로그인 & 데이터 로드
// =========================================================================
// 기존 함수 -> 변경할 함수

function isLocalPortalServerRuntime() {
const host = String(window.location.hostname || '').trim().toLowerCase();
return (window.location.protocol === 'http:' || window.location.protocol === 'https:')
&& (host === 'localhost' || host === '127.0.0.1');
}

function isFilePortalRuntime() {
return window.location.protocol === 'file:';
}

function stripPortalHtmlExtension(pageName) {
return String(pageName || '').replace(/\.html(?=([?#]|$))/i, '');
}

function getPortalOAuthPageName(pageName) {
const normalized = String(pageName || '').replace(/^\/+/, '');
if (isFilePortalRuntime() || isLocalPortalServerRuntime()) return normalized;
return stripPortalHtmlExtension(normalized);
}

function buildAuthCallbackUrl(extraParams = {}) {
const params = Object.assign({}, extraParams || {});
if (isLocalPortalServerRuntime()) {
delete params.next;
}
const callbackPageName = getPortalOAuthPageName('auth_callback.html');
if (window.CoopRouteGuard?.buildSiblingPageUrl) {
return window.CoopRouteGuard.buildSiblingPageUrl(callbackPageName, params);
}
const url = new URL(callbackPageName, window.location.href);
Object.entries(params).forEach(([key, value]) => {
if (value === null || value === undefined || value === '') return;
url.searchParams.set(key, String(value));
});
return url.toString();
}

const PUBLIC_AUTH_DEST_KEY = 'public_auth_destination';

function normalizePortalProviderKey(value) {
return String(value || '').trim().toLowerCase();
}

function portalProviderMatches(candidate, providerKey) {
return AuthBrokerHelper.providerMatches(candidate, providerKey);
}

function hasPortalProvider(user, providerKey) {
const identities = Array.isArray(user?.identities) ? user.identities : [];
if (identities.some((identity) => portalProviderMatches(identity?.provider, providerKey))) return true;

const appProviders = Array.isArray(user?.app_metadata?.providers) ? user.app_metadata.providers : [];
if (appProviders.some((provider) => portalProviderMatches(provider, providerKey))) return true;

const rawAppProviders = Array.isArray(user?.raw_app_meta_data?.providers) ? user.raw_app_meta_data.providers : [];
if (rawAppProviders.some((provider) => portalProviderMatches(provider, providerKey))) return true;

return portalProviderMatches(user?.app_metadata?.provider, providerKey)
|| portalProviderMatches(user?.raw_app_meta_data?.provider, providerKey);
}

function getPrimaryPortalAuthProvider(user) {
return normalizePortalProviderKey(
user?.app_metadata?.provider
|| user?.raw_app_meta_data?.provider
|| ''
);
}

function isDirectSocialPortalSession(user) {
const provider = getPrimaryPortalAuthProvider(user);
return portalProviderMatches(provider, 'kakao')
|| portalProviderMatches(provider, 'custom:naver');
}

function getPortalIdentityProviderId(user, providerKey) {
const identities = Array.isArray(user?.identities) ? user.identities : [];
const matched = identities.find((identity) => portalProviderMatches(identity?.provider, providerKey));
if (!matched) return '';
return String(
matched.provider_id
|| matched.identity_data?.provider_id
|| matched.identity_data?.sub
|| ''
).trim();
}

function syncSocialLinkButtons() {
const kakaoBtn = document.getElementById('btnLinkKakao');
const naverBtn = document.getElementById('btnLinkNaver');
const kakaoBadge = document.getElementById('badgeKakaoLinked');
const naverBadge = document.getElementById('badgeNaverLinked');
const isKakaoLinked = hasActiveProfileSocialLink('kakao',curMem?.kakao_id);
const isNaverLinked = hasActiveProfileSocialLink('custom:naver',curMem?.naver_id);
const canShowSocialLinks = !isSiteMemberPortalProfile();
const canLinkProfile = canLinkActivePortalProfile();
document.getElementById('btnLoginMethods')?.classList.toggle('hidden',!canManageActivePortalLoginMethods());
if(!canManageActivePortalLoginMethods())portalLoginMethods?.suspend();

if (kakaoBtn) {
if (canShowSocialLinks && canStartPortalProvider('kakao') && canLinkProfile && !isKakaoLinked) kakaoBtn.classList.remove('hidden');
else kakaoBtn.classList.add('hidden');
}

if (naverBtn) {
if (canShowSocialLinks && canStartPortalProvider('naver') && canLinkProfile && !isNaverLinked) naverBtn.classList.remove('hidden');
else naverBtn.classList.add('hidden');
}

if (kakaoBadge) {
if (canShowSocialLinks && portalProviderEnabled('kakao') && isKakaoLinked) kakaoBadge.classList.remove('hidden');
else kakaoBadge.classList.add('hidden');
}

if (naverBadge) {
if (canShowSocialLinks && portalProviderEnabled('naver') && isNaverLinked) naverBadge.classList.remove('hidden');
else naverBadge.classList.add('hidden');
}
}

function translateSocialLinkError(providerLabel, errorMsg) {
const msg = String(errorMsg || '').trim();
const lowered = msg.toLowerCase();

if (!msg) return `${providerLabel} 연동 중 알 수 없는 오류가 발생했습니다.`;
if (lowered.includes('manual linking')) {
return `현재 인증 설정에서 ${providerLabel} 계정 연동이 비활성화되어 있습니다.\n관리자에게 문의해주세요.`;
}
if (lowered.includes('already linked') || lowered.includes('identity') && lowered.includes('linked')) {
return `이 ${providerLabel} 계정은 이미 다른 계정에 연결되어 있습니다.\n다른 ${providerLabel} 계정으로 시도하거나 관리자에게 문의해주세요.`;
}
if (lowered.includes('same identity')) {
return `이미 이 계정에 연결된 ${providerLabel} 계정입니다.`;
}
return `${providerLabel} 연동 오류: ${msg}`;
}

// [수정] 카카오톡 계정 연동 시작 (기존 세션에 OAuth identity를 정식 링크)
async function startKakaoLinking() {
if(!canStartPortalProvider('kakao'))return;
if (!canLinkActivePortalProfile()) return showModal('본인 프로필에서 계정을 연결해 주세요.');
showLoading(true, '카카오 연동을 시작합니다...');

if (isFilePortalRuntime()) {
showLoading(false);
return showModal('file:// 환경에서는 카카오 연동을 테스트할 수 없습니다.\n로컬 서버(http://localhost...)로 열어 다시 시도해 주세요.');
}

if (!curAuth || !curAuth.id) {
showLoading(false);
return showModal('로그인 세션 정보가 없어 연동을 시작할 수 없습니다.');
}

if (!_supabase || !_supabase.auth || typeof _supabase.auth.linkIdentity !== 'function') {
showLoading(false);
return showModal('현재 인증 버전에서는 카카오 계정 연동을 지원하지 않습니다.\n관리자에게 문의해주세요.');
}

try {
const nextTarget = window.location.href;
try { sessionStorage.setItem(PUBLIC_AUTH_DEST_KEY, nextTarget); } catch (_) {}
const redirectUrl = buildAuthCallbackUrl({ linking: 'true', next: nextTarget });

const { data, error } = await _supabase.auth.linkIdentity({
provider: AuthBrokerHelper.normalizeProvider("kakao"),
options: {
redirectTo: redirectUrl,
skipBrowserRedirect: true,
scopes: AuthBrokerHelper.socialScopes("kakao", "account_email phone_number profile_nickname")
}
});

if (error) throw error;

if (data && data.url) {
window.location.href = data.url;
return;
}
} catch (e) {
CoopSafeLog.error("Kakao Link Error:", e);
showModal(translateSocialLinkError('카카오', e && e.message ? e.message : e));
} finally {
showLoading(false);
}
}

async function startNaverLinking() {
if(!canStartPortalProvider('naver'))return;
if (!canLinkActivePortalProfile()) return showModal('본인 프로필에서 계정을 연결해 주세요.');
showLoading(true, '네이버 연동을 시작합니다...');

if (isFilePortalRuntime()) {
showLoading(false);
return showModal('file:// 환경에서는 네이버 연동을 테스트할 수 없습니다.\n로컬 서버(http://localhost...)로 열어 다시 시도해 주세요.');
}

if (!curAuth || !curAuth.id) {
showLoading(false);
return showModal('로그인 세션 정보가 없어 연동을 시작할 수 없습니다.');
}

if (!_supabase || !_supabase.auth || typeof _supabase.auth.linkIdentity !== 'function') {
showLoading(false);
return showModal('현재 인증 버전에서는 네이버 계정 연동을 지원하지 않습니다.\n관리자에게 문의해주세요.');
}

try {
const nextTarget = window.location.href;
try { sessionStorage.setItem(PUBLIC_AUTH_DEST_KEY, nextTarget); } catch (_) {}
const redirectUrl = buildAuthCallbackUrl({ linking: 'true', provider: 'naver', next: nextTarget });

const { data, error } = await _supabase.auth.linkIdentity({
provider: AuthBrokerHelper.normalizeProvider("custom:naver"),
options: {
redirectTo: redirectUrl,
skipBrowserRedirect: true,
scopes: AuthBrokerHelper.socialScopes("custom:naver", "openid profile")
}
});

if (error) throw error;

if (data && data.url) {
window.location.href = data.url;
return;
}
} catch (e) {
CoopSafeLog.error("Naver Link Error:", e);
showModal(translateSocialLinkError('네이버', e && e.message ? e.message : e));
} finally {
showLoading(false);
}
}

function setLoginOtpStatus(message) {
const status = document.getElementById('loginOtpStatus');
status.textContent = String(message || '');
status.hidden = !message;
}

function getLoginOtpFlow() {
if (!loginOtpFlow) loginOtpFlow = window.CoopLoginRequestGuard.create({
emailInput:document.getElementById('emailInput'), codeInput:document.getElementById('otpInput'),
getOwner:()=>curAuth?.id,
getScope:()=>window.CoopRouteGuard?.getPublicRuntimeHost(window.location) || window.location.host,
statusElement:document.getElementById('loginOtpStatus'),
readSession:()=>_supabase.auth.getSession(),
onResume:()=>{document.getElementById('sentMsgBox').classList.remove('hidden');document.getElementById('targetEmail').textContent='';document.getElementById('sentMsgBox').querySelector('h4').textContent='인증코드를 입력해 주세요';document.getElementById('targetEmail').parentElement.hidden=true;},
onVerified:async(user,isCurrent)=>{if(isCurrent())await handleLoginSuccess(user);},
onReset:reason=>{
pendingLoginOtpEmail = '';
document.getElementById('sentMsgBox').classList.add('hidden');
document.getElementById('targetEmail').textContent = '';
setLoginOtpStatus('');
document.getElementById('otpInput').value = '';
},
onStateChange:syncLoginOtpControls
});
return loginOtpFlow;
}

function syncLoginOtpControls() {
if (!loginOtpFlow) return;
const verifying = loginOtpFlow.isVerifying(), busy = loginOtpFlow.isBusy();
document.getElementById('emailInput').readOnly = verifying;
document.getElementById('otpInput').readOnly = verifying;
const verify = document.getElementById('btnVerifyOtp');
verify.disabled = busy || !loginOtpFlow.recipient();
verify.innerText = verifying ? '확인 중...' : '코드 확인';
const send = document.getElementById('btnSendLink');
const remaining = Math.max(0, loginOtpCooldownUntil - Date.now());
send.disabled = busy || remaining > 0;
send.innerText = busy ? loginOtpFlow.busyLabel()
: remaining > 0 ? `재전송 대기 ${Math.ceil(remaining / 1000)}초` : '코드 받기';
if (loginOtpCooldownTimer) clearTimeout(loginOtpCooldownTimer);
loginOtpCooldownTimer = remaining > 0 ? setTimeout(syncLoginOtpControls, Math.min(remaining,1000)) : null;
}

async function sendMagicLink() {
const flow = getLoginOtpFlow();
if (flow.isBusy() || loginOtpCooldownUntil > Date.now()) return;
const emailInput = document.getElementById('emailInput');
const email = emailInput.value.trim().toLowerCase();
if(!email.includes('@')) return showModal('이메일 주소 형식이 올바르지 않습니다.\n(@가 포함되어야 합니다)');
const request = flow.begin('send');
if (!request) return;
setLoginOtpStatus('이메일로 인증코드를 보내고 있습니다.');
try {
// A signed-out applicant has only a host-scoped connect intent. Signing out
// again would discard it before OTP verification and start an ordinary claim.
if (!organizationEmailEntry && (!existingMemberConnectRequested() || curAuth?.id || hasSupabaseAuthCache())) {
    await signOutSilently(_supabase);
}
if (!flow.current(request)) return;
loginOtpCooldownUntil = Date.now() + 60000;
const { error } = await _supabase.auth.signInWithOtp({
email: email,
options: { 
...window.CoopAuthEmail.withOtpOptions({ shouldCreateUser: true })
} 
});
if (!error) loginOtpCooldownUntil = Date.now() + 60000;
if (!flow.current(request)) return;
setLoginOtpStatus('');
if(error) {
if(flow.captureFailure(request,error))return;
if(error.status===422 && (error.code==='user_already_exists' || /^user already registered\.?$/i.test(String(error.message||'').trim()))){
    showModal('이 주소로는 인증코드를 보낼 수 없습니다. 기존 계정의 기본 이메일로 시도해 주세요. 가입 신청 이메일이 다르면 사무국에 확인해 주세요.');
    return;
}
showModal(translateAuthError(error.message));
}
else {
if (!flow.sent(request)) return;
pendingLoginOtpEmail = email;
document.getElementById('sentMsgBox').classList.remove('hidden');
document.getElementById('targetEmail').innerText = email;
document.getElementById('targetEmail').parentElement.hidden=false;
document.getElementById('sentMsgBox').querySelector('h4').textContent='메일함을 확인해주세요!';
}
} catch (error) {
if (flow.current(request)) {
if(flow.captureFailure(request,error))return;
setLoginOtpStatus('');
showModal(translateAuthError(error?.message || String(error)));
}
} finally {
flow.finish(request);
}
}

async function verifyLoginOtp() {
const flow = getLoginOtpFlow();
if (flow.isBusy()) return;
const email = flow.recipient();
const token = String(document.getElementById('otpInput')?.value || '').trim();
if (!email) return showModal('먼저 인증코드를 받아주세요.');
if (!token) return showModal('메일로 받은 인증코드를 입력해 주세요.');
const request = flow.begin('verify',token);
if (!request) return;
let verifiedUser = null;
setLoginOtpStatus('인증코드를 확인하고 있습니다.');
try {
const { data, error } = await _supabase.auth.verifyOtp({
email,
token,
type: 'email'
});
verifiedUser = data?.user || data?.session?.user || null;
if (!flow.current(request,verifiedUser)) return;
setLoginOtpStatus('');
if (error) {
if(flow.captureFailure(request,error))return;
showModal(translateAuthError(error.message));
return;
}
const session = data?.session;
verifiedUser = session?.user || verifiedUser;
if (!flow.current(request,verifiedUser)) return;
if (!session?.user?.id || String(session.user.email || '').trim().toLowerCase() !== email) {
showModal('인증은 완료되었지만 로그인 세션을 확인하지 못했습니다. 다시 시도해 주세요.');
return;
}
if (!flow.verified(request,session.user)) return;
await handleLoginSuccess(session.user);
} catch (error) {
if (flow.current(request,verifiedUser)) {
if(flow.captureFailure(request,error))return;
setLoginOtpStatus('');
showModal('시스템 오류: ' + (error?.message || error));
}
} finally {
flow.finish(request);
}
}

// [로그인 복귀] next 파라미터를 안전하게 검증하여 원래 페이지로 복귀
function getSafeLoginReturnUrl() {
const params = new URLSearchParams(window.location.search);
const raw = params.get('next') || '';
if (!raw || !window.CoopRoutes) return '';

const normalizeDest = candidate => CoopRouteGuard.tryNormalizeDestination(candidate, { returnFallback: false });
let dest = normalizeDest(raw);
for (let depth = 0; dest?.origin === window.location.origin && CoopRoutes.isMemberPortal(dest); depth++) {
const nested = new URLSearchParams(dest.search).get('next');
if (nested === null) {
// The clean and legacy portal paths are the same screen, not a next destination.
if (!dest.search || dest.search === window.location.search) return '';
break;
}
if (!nested || depth >= 4) return '';
dest = normalizeDest(nested);
}
return dest?.href || '';
}

function canonicalDocumentLoginReturnMode(returnUrl) {
if (!returnUrl) return '';
const dest = new URL(returnUrl);
if (dest.origin !== window.location.origin) return '';
const ref = CoopRoutes.readDocument(dest.search);
if (!ref) return '';
const mode = dest.searchParams.get('erpWorkspace') === 'documents'
  ? (dest.hash === '#board-material' ? 'executive' : 'erp') : 'direct';
return dest.pathname + dest.search + dest.hash === CoopRoutes.document({...ref, mode}) ? mode : '';
}

function resumePortalLogin(destination) {
try { sessionStorage.removeItem(PUBLIC_AUTH_DEST_KEY); } catch (_) { /* The verified URL is sufficient. */ }
window.history.replaceState({}, document.title, window.location.pathname);
window.location.replace(destination);
}

		// [수정] 로그인 성공 후 처리 (세션 스토리지를 확인하여 마지막 프로필 유지)
		// [신규] 로그인 시 뱃지 자동 지급 (서버에서 멱등 처리)
		async function ensureLoginBadgesGranted(currentBoot, runtime, signal) {
		  try {
		    const actor = String(curAuth?.id || '');
		    const access=memberAccessContext;
		    if (!_supabase || !actor || !currentBoot() || access?.access_mode!=='current' || !access.coop_id || !access.profile_id) return;
		    const key = `login_badges_granted:v2:${actor}:${access.coop_id}:${access.profile_id}`;
	    if (sessionStorage.getItem(key) === '1') return;
		    const scope = typeof runtime === 'function' ? await runtime() : runtime;
		    if (!currentBoot() || String(curAuth?.id || '') !== actor || !scope || scope.runtime_profile === 'site_member') return;

	    const request = _supabase.rpc('grant_login_badges');
	    const { data, error } = await (typeof request.abortSignal === 'function' ? request.abortSignal(signal) : request);
	    if (!currentBoot() || String(curAuth?.id || '') !== actor) return;
	    if (error) {
	      CoopSafeLog.warn("grant_login_badges error:", error);
	      return;
	    }

	    if (access !== memberAccessContext || data?.ok !== true || data.member_uid !== access.profile_id) return;

	    sessionStorage.setItem(key, '1');
	  } catch (e) {
	    if (currentBoot()) CoopSafeLog.warn("ensureLoginBadgesGranted failed:", e);
		  }
		}

		function startPortalLoginBadgeGrant(currentBoot, runtime) {
		  const controller = new AbortController();
		  const run = {controller,promise:ensureLoginBadgesGranted(currentBoot,runtime,controller.signal)};
		  loginBadgeGrantRun = run;
		  void run.promise.finally(() => { if (loginBadgeGrantRun === run) loginBadgeGrantRun = null; });
		  return run.promise;
		}

		// [신규] 프로필 전환(단체/가족 등) 시에도 뱃지 자동 지급
		// - 기존 grant_login_badges()는 auth.uid() 본인에게만 지급
		// - 전환된 프로필은 "로그인"이 아니라 "관리자 세션으로 접근"이므로 별도 RPC로 처리
		async function ensureProfileBadgesGranted(profileUid) {
		  try {
		    if (!_supabase || !curAuth || !curAuth.id || !profileUid) return;
		    const actor = curAuth.id, coop = currentMemberCoopId, revision = portalProfileLoadRevision;
		    const current = () => curAuth?.id === actor && currentMemberCoopId === coop
		      && portalProfileLoadRevision === revision && String(curMem?.id) === String(profileUid);
		    if (!current() || profileUid === getRootMemberProfileId() || curMem.status==='승인대기') return;
		    const runtime = coopRuntimeProfile || (await readCoopRuntimeModules())?.runtime_profile;
		    if (!current() || !runtime || runtime === 'site_member') return;

		    const key = `profile_badges_granted:v2:${actor}:${coop}:${profileUid}`;
		    if (sessionStorage.getItem(key) === '1') return;

		    const { data, error } = await _supabase.rpc('grant_login_badges_for_profile', {
		      p_member_uid: profileUid
		    });
		    if (!current()) return;
		    if (error) {
		      CoopSafeLog.warn("grant_login_badges_for_profile error:", error);
		      return;
		    }

		    if (data?.ok !== true || data.member_uid !== profileUid) return;

		    sessionStorage.setItem(key, '1');
		  } catch (e) {
		    CoopSafeLog.warn("ensureProfileBadgesGranted failed:", e);
		  }
		}

			function classifyPortalBootError(error) {
			return BootGuard.classifyError(error, {
			fatalCodes: ['PGRST301', '401', '403', 'PORTAL_AUTH_EXPIRED'],
			fatalMessages: ['PORTAL_AUTH_EXPIRED', '로그인 세션이 만료되었습니다.']
			});
			}

			function normalizePortalProfileId(value) {
			return String(value || '').trim();
			}

			function isRecoverableProfileLoadError(error) {
			const code = String(error?.code || error?.status || '').trim();
			const message = String(error?.message || error || '').trim();
			return code === 'PGRST116'
			|| code === 'PORTAL_PROFILE_NOT_FOUND'
			|| message.includes('회원 정보를 불러올 수 없습니다.');
			}

			function clearStaleActiveProfile(profileId) {
			if (humanitiesAccountLinkView) clearHumanitiesAccountLink();
			const staleId = normalizePortalProfileId(profileId);
			const storedId = normalizePortalProfileId(sessionStorage.getItem('lastActiveProfile'));
			if (!staleId || storedId === staleId) {
			sessionStorage.removeItem('lastActiveProfile');
			sessionStorage.removeItem('activeMemberType');
			}
			curMem = null;
			}

			async function loadDashboardDataWithProfileFallback(targetUuid, fallbackUuid, options) {
			const safeTargetUuid = normalizePortalProfileId(targetUuid);
			const safeFallbackUuid = normalizePortalProfileId(fallbackUuid);
			const firstUuid = safeTargetUuid || safeFallbackUuid;
			if (!firstUuid) throw new Error('회원 정보를 불러올 수 없습니다.');

			try {
			return await loadDashboardData(firstUuid, { ...options, rethrowOnError: true });
			} catch (error) {
			if (!options.currentBoot()) return;
			if (
			safeFallbackUuid &&
			firstUuid !== safeFallbackUuid &&
			isRecoverableProfileLoadError(error)
			) {
			CoopSafeLog.warn("active profile is unavailable; falling back to root member profile:", error);
			clearStaleActiveProfile(firstUuid);
			return await loadDashboardData(safeFallbackUuid, { ...options, rethrowOnError: true });
			}
			throw error;
			}
			}

			function runPortalBoot(user) {
			const actor = String(user?.id || '').trim();
			if (!actor) return;
			if (portalBootRun?.actor === actor) return portalBootRun.promise;
			if (curAuth?.id && curAuth.id !== actor) {
			invalidatePortalBootIdentity();
			showOnly('loginSection');
			}
			const generation = ++portalBootGeneration;
			const run = {actor, promise:null};
			portalBootRun = run;
			portalBootInProgress = true;
			curAuth = user;
			const currentBoot = () => generation === portalBootGeneration && curAuth?.id === actor;
			hidePortalRetryState();
			showLoading(true, '정보 확인 중...');

			run.promise = bootPortalForUser(user, currentBoot).finally(() => {
			if (portalBootRun !== run) return;
			portalBootRun = null;
			portalBootInProgress = false;
			if (currentBoot()) showLoading(false);
			});
			return run.promise;
			}

			async function bootPortalForUser(user, currentBoot) {
		try {
		const returnUrl = getSafeLoginReturnUrl();
		const handoff = hasPortalHandoffEntry();
		const connectRequested = existingMemberConnectRequested();
		const documentReturn = !handoff && !connectRequested ? canonicalDocumentLoginReturnMode(returnUrl) : '';
		if (documentReturn) {
		const {data, error} = await _supabase.auth.getSession();
		if (!currentBoot()) return;
		if (error) throw error;
		if (!data?.session?.user?.id) { showOnly('loginSection'); return; }
		if (data.session.user.id !== user?.id) return;
		// ERP-only routes do not need the portal member claim. The destination rechecks access.
		if (documentReturn !== 'direct') {
		resumePortalLogin(returnUrl);
		return;
		}
		}
		let connectedAccess=null;
		if(connectRequested){
		const linked=await readPortalEntryRpc('get_my_member_access_context');
		if(!currentBoot())return;
		if(linked.error)throw linked.error;
		if(typeof linked.data?.found!=='boolean')throw Error('MEMBER_CONTEXT_UNAVAILABLE');
        if(!linked.data.found){
		choosePortalConnection(user);
		return;
		}
		connectedAccess=linked.data;
		}
		// A confirmed claim is not a read. If the following read fails, repeat only that read.
		const resumeAccess = !documentReturn && !connectRequested && portalPendingAccessActor === user.id;
		if (!resumeAccess) {
			const { data: claimRes, error: claimErr } = await _supabase.rpc('claim_member_profile');
			if (!currentBoot()) return;
			if (claimErr) throw claimErr;
			// Preserve ordinary first-login member linking. A negative claim still allows the document
			// screen to apply its independent permissions (for example, an eligible external director).
			if (documentReturn === 'direct') {
			resumePortalLogin(returnUrl);
			return;
			}

			if(typeof claimRes?.success!=='boolean')throw Error('MEMBER_CLAIM_UNAVAILABLE');
            if (!claimRes.success) {
            if(['not_authenticated','public_coop_missing','link_failed'].includes(claimRes.message))throw Error('MEMBER_CLAIM_UNAVAILABLE');
            choosePortalConnection(user,claimRes.message);
			return;
			}

			rootMemberProfileId = claimRes.profile_id || null;
			if(claimRes.message!=='already_linked_pass'||!rootMemberProfileId||!claimRes.coop_id||
			   connectedAccess?.profile_id!==rootMemberProfileId||connectedAccess?.coop_id!==claimRes.coop_id) connectedAccess=null;
			clearPortalConnect();
			clearManualMatchState();
			portalPendingAccessActor = user.id;
		}

		const { data: accessContext, error: accessContextError } = connectedAccess ? {data:connectedAccess} : await readPortalEntryRpc('get_my_member_access_context');
		if (!currentBoot()) return;
		if (accessContextError) throw accessContextError;
		if (typeof accessContext?.found !== 'boolean' || !accessContext.access_mode ||
		    (accessContext.found && (!accessContext.profile_id || !accessContext.coop_id))) {
			throw new Error('MEMBER_CONTEXT_UNAVAILABLE');
		}
		portalPendingAccessActor = '';
		if (resumeAccess) rootMemberProfileId = accessContext.profile_id || null;
		if (formerMemberViewKey && !['former','expelled'].includes(accessContext.access_mode)) clearFormerMemberPortal();
		if (resumeAccess && !accessContext.found) {
			clearPortalProfileEdits();
			clearStaleActiveProfile();
			memberAccessContext = null;
			portalBootReadyUserId = '';
			showOnly('loginSection');
			choosePortalConnection(user);
			return;
		}
		memberAccessContext = accessContext;
		const platform=accessContext?.platform_context;
		portalPlatformContext=platform?.coop_id&&platform.coop_id===accessContext?.coop_id
			? {...(portalPlatformContext?.coop_id===platform.coop_id?portalPlatformContext:{}),...platform}
			: null;
		renderPortalProviders();

		if (['former', 'expelled'].includes(String(memberAccessContext?.access_mode || ''))) {
		if (curMem?.id) clearPortalProfileEdits();
		await loadPortalModules('capital');
		if (!currentBoot()) return;
		document.getElementById('headerLogoutBtn').classList.remove('hidden');
		await renderFormerMemberPortal(currentBoot);
		if (!currentBoot()) return;
		portalBootReadyUserId = String(user?.id || '').trim();
		return;
		}

		if (!['current', 'pending'].includes(String(memberAccessContext?.access_mode || ''))) {
		throw new Error('현재 이용 가능한 조합원 상태를 확인하지 못했습니다. 사무국에 문의해주세요.');
		}

		// The access context already resolved this member inside the server's active tenant.
		if (accessContext?.found === true && accessContext.coop_id) currentMemberCoopId = accessContext.coop_id;

		// QR handoff grants the login badge before opening the dashboard. Share only
		// this boot's verified tenant display settings, never rights or a session.
		let handoffScope = null;
		if (returnUrl || handoff) {
		await startPortalLoginBadgeGrant(currentBoot, async () => {
		    const scope = await readCoopRuntimeModules(accessContext.coop_id);
		    if (currentBoot() && !returnUrl && scope?.coop_id === accessContext.coop_id
		        && scope.runtime_profile && scope.modules && !Array.isArray(scope.modules)
		        && typeof scope.modules === 'object') {
		        const {coop_id,coop_name,runtime_profile,modules} = scope;
		        handoffScope = {value:{coop_id,coop_name,runtime_profile,modules},at:performance.now()};
		    }
		    return scope;
		});
		if (!currentBoot()) return;
		}
		if (returnUrl) {
		resumePortalLogin(returnUrl);
		return;
		}

		document.getElementById('headerLogoutBtn').classList.remove('hidden');

			const rootProfileUuid = normalizePortalProfileId(rootMemberProfileId || user.id);
			const lastProfileId = normalizePortalProfileId(sessionStorage.getItem('lastActiveProfile'));
			if (location.hash) {
				await loadPortalModules('shortcut');
				if (!currentBoot()) return;
			}
			const shortcut=window.CoopHcrecCapitalShortcut;
			const intent=shortcut?.hasIntent();
			const useRoot=intent&&memberAccessContext.access_mode==='current'&&shortcut.isPortalCoop(memberAccessContext.coop_id,portalPlatformContext);
			const targetUuid = useRoot || organizationEmailEntry ? rootProfileUuid : lastProfileId || rootProfileUuid;

			const loaded = await loadDashboardDataWithProfileFallback(targetUuid, rootProfileUuid, {
			currentBoot, releaseBootLoading: !handoff,
			takeHandoffScope: handoffScope && targetUuid === rootProfileUuid ? coopId => {
			    const saved = handoffScope;
			    handoffScope = null;
			    return saved && saved.value.coop_id === coopId && performance.now() - saved.at <= 8000
			        && currentBoot() && memberAccessContext === accessContext ? saved.value : null;
			} : undefined,
			onRuntimeReady: handoff ? undefined : runtime => { if (currentBoot()) void startPortalLoginBadgeGrant(currentBoot,runtime); }
			});
			if (!currentBoot() || !loaded?.ok || loaded.revision !== portalProfileLoadRevision) return;
			if(organizationEmailEntry){
			 organizationEmailEntry=false;
			 const url=new URL(location.href);
			 url.searchParams.delete('connect');
			 history.replaceState(history.state,'',url.pathname+url.search+url.hash);
			 document.getElementById('btnExistingMemberConnect').parentElement.hidden=false;
			 document.getElementById('portalLoginEmailGuide').textContent='가입 시 등록한 이메일을 입력해주세요.';
			 renderPortalProviders();
			}
			syncSocialLinkButtons();

		if (typeof loadManagedProfiles === 'function') {
		const directory = loadManagedProfiles(rootMemberProfileId || user.id, loaded);
		if (handoff) await directory;
		else void directory.catch(error => {
		if (currentBoot()) CoopSafeLog.warn('Profile directory read failed:', error);
		});
		}
		if (!currentBoot()) return;
		portalBootReadyUserId = String(user?.id || '').trim();
		} catch (error) {
		if (!currentBoot()) return;
		CoopSafeLog.error("handleLoginSuccess failed:", error);
		const kind = classifyPortalBootError(error);
		if (kind === 'fatal') {
		await recoverFromExpiredSession();
		return;
		}
		showPortalRetryState('조합원 정보를 불러오지 못했습니다. 다시 시도해 주세요.');
			}
			}

		async function handleLoginSuccess(user) {
		if (user?.id) ++portalPublicBrandingRevision;
		return runPortalBoot(user);
		}

		async function retryPortalBoot() {
if (portalRestoreRetry) return restorePortalSession();
if (portalProfileSaving) return;
const retryRevision = ++portalProfileRetryRevision;
const retryActor = String(curAuth?.id || '');
const retryCoop = String(currentMemberCoopId || '');
const retryValidation = portalProfileValidationRevision;
let retryLoadRevision = portalProfileLoadRevision;
let ownsLoading = true;
const currentRetry = () => retryRevision === portalProfileRetryRevision && retryActor === String(curAuth?.id || '')
    && retryCoop === String(currentMemberCoopId || '') && retryLoadRevision === portalProfileLoadRevision
    && retryValidation === portalProfileValidationRevision;
		const retryButton = document.getElementById('btnRetryPortalBoot');
		if (retryButton) {
		retryButton.disabled = true;
		retryButton.textContent = '다시 시도 중...';
		}

		try {
		hidePortalRetryState();
		showLoading(true, '조합원 화면을 다시 준비하는 중...');
		const user = curAuth || (await _supabase.auth.getUser()).data?.user || null;
		if (!user) {
		await recoverFromExpiredSession();
		return;
		}
const failedProfile = getPortalProfileReadFailure();
if (failedProfile) {
const reading = loadDashboardData(failedProfile.member,{profileSwitch:failedProfile.profileSwitch,releaseBootLoading:failedProfile.profileSwitch});
retryLoadRevision = portalProfileLoadRevision;
ownsLoading = false; // The scoped dashboard read owns its loader; directory reads never own it.
const loaded = await reading;
if (currentRetry() && loaded?.ok && loaded.revision === portalProfileLoadRevision && loaded.actor === String(curAuth?.id || '')) {
void loadManagedProfiles(getRootMemberProfileId() || user.id, loaded).catch(()=>{});
}
return;
}
ownsLoading = false; // Normal boot handles its own loading.
		await handleLoginSuccess(user);
		} catch (error) {
if (!currentRetry()) return;
		CoopSafeLog.error("retryPortalBoot failed:", error);
		showPortalRetryState('조합원 정보를 다시 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
		} finally {
		if (retryButton && retryRevision === portalProfileRetryRevision) {
		retryButton.disabled = false;
		retryButton.textContent = '다시 시도';
		}
		if (ownsLoading && currentRetry()) showLoading(false);
		}
		}
// [신규] 사업자등록번호 자동 하이픈 (000-00-00000)
function formatBizNo(target) {
let raw = target.value.replace(/[^0-9]/g, '');
let formatted = '';

// 3-2-5 자리 포맷 (총 10자리)
if(raw.length < 4) {
formatted = raw;
} else if(raw.length < 6) {
formatted = raw.substr(0, 3) + '-' + raw.substr(3);
} else {
formatted = raw.substr(0, 3) + '-' + raw.substr(3, 2) + '-' + raw.substr(5);
}

target.value = formatted;
}
// [신규] 전화번호 자동 하이픈 & 숫자 이외 차단
function isValidPortalProfilePhone(value) {
const phone = String(value || '').trim();
const digits = phone.replace(/[\s-]/g, '');
if (digits.startsWith('02')) return /^02[0-9]{7,8}$/.test(digits);
return phone.length >= 12; // Preserve the existing acceptance rule for other numbers.
}

// [신규] 라디오 버튼에 따라 입력창 교체
function toggleContactInput() {
const isPhone = document.getElementById('typePhone').checked;
const phoneGroup = document.getElementById('inputGroupPhone');
const emailGroup = document.getElementById('inputGroupEmail');

if (isPhone) {
phoneGroup.classList.remove('hidden');
emailGroup.classList.add('hidden');
document.getElementById('manualPhone').focus();
} else {
phoneGroup.classList.add('hidden');
emailGroup.classList.remove('hidden');
document.getElementById('manualEmail').focus();
}
}

let socialEmailVerifyPreviousBodyOverflow = '';

function openSocialEmailVerificationModal() {
const manualModal = document.getElementById('manualMatchModal');
const socialModal = document.getElementById('socialEmailVerifyModal');
if (!socialModal) return;
if (socialModal.style.display === 'flex') return;

if (manualModal) {
manualModal.style.display = 'none';
manualModal.classList.remove('modal-depth-back');
}
resetDuplicateEmailCandidates();
socialEmailVerifyPreviousBodyOverflow = document.body.style.overflow;
document.body.style.overflow = 'hidden';
socialModal.classList.remove('modal-depth-back');
socialModal.style.display = 'flex';
setTimeout(() => document.getElementById('btnSocialEmailOtp')?.focus(), 0);
}

function closeSocialEmailVerificationModal() {
const socialModal = document.getElementById('socialEmailVerifyModal');
if (socialModal) {
socialModal.style.display = 'none';
socialModal.classList.remove('modal-depth-back');
}
document.body.style.overflow = socialEmailVerifyPreviousBodyOverflow;
socialEmailVerifyPreviousBodyOverflow = '';
}

async function returnToEmailOtpLogin() {
const button = document.getElementById('btnSocialEmailOtp');
if (button?.disabled) return;
if (button) button.disabled = true;

showLoading(true, '이메일 인증 화면으로 이동합니다...');
clearSupabaseAuthCache();
await signOutSilently(_supabase);
clearSupabaseAuthCache();

curAuth = null;
curMem = null;
rootMemberProfileId = null;
pendingLoginOtpEmail = '';
closeSocialEmailVerificationModal();
resetDuplicateEmailCandidates();
hidePortalRetryState();

const sentMsgBox = document.getElementById('sentMsgBox');
const emailInput = document.getElementById('emailInput');
const otpInput = document.getElementById('otpInput');
if (sentMsgBox) sentMsgBox.classList.add('hidden');
if (emailInput) emailInput.value = '';
if (otpInput) otpInput.value = '';

showOnly('loginSection');
showLoading(false);
if (button) button.disabled = false;
setTimeout(() => emailInput?.focus(), 0);
}

let duplicateEmailCandidates = [];
let duplicateEmailRead = null;
let manualMatchConfirmation = null;

function clearManualMatchState() {
resetDuplicateEmailCandidates();
const modal = document.getElementById('manualMatchModal');
if (modal) modal.style.display = 'none';
for (const id of ['manualName','manualEmail','manualPhone']) {
const input = document.getElementById(id);
if (input) input.value = '';
}
}

function resetDuplicateEmailCandidates() {
duplicateEmailRead?.controller.abort();
duplicateEmailRead = null;
const yes = document.getElementById('btnModalYes');
if (manualMatchConfirmation && yes?.onclick === manualMatchConfirmation) {
yes.onclick = null;
closeCustomModal();
}
manualMatchConfirmation = null;
duplicateEmailCandidates = [];
const hint = document.getElementById('duplicateEmailHint');
const area = document.getElementById('duplicateEmailListArea');
if (hint) hint.classList.add('hidden');
if (area) {
area.classList.add('hidden');
area.innerHTML = '';
}
}

function normalizeEmailValue(value) {
return String(value || '').trim().toLowerCase();
}

function maskPhoneValue(phone) {
const raw = String(phone || '').replace(/[^0-9]/g, '');
if (raw.length < 4) return '';
return `***-${raw.slice(-4)}`;
}

function normalizePhoneDigits(value) {
return String(value || '').replace(/[^0-9]/g, '');
}

async function handleManualLinkFailure(contact, isPhone, result) {
const normalizedContact = String(contact || '').trim();
const serverMessage = String(result?.message || '').trim();
if (serverMessage === 'identity_required') {
 openPortalIdentityClaim();
 return;
}
if (serverMessage === 'already_claimed') {
 showModal('이미 연결된 로그인 계정이 있습니다. 기존 계정으로 로그인해 주세요.');
 return;
}

if (!isPhone && normalizedContact) {
if (!await loadDuplicateEmailCandidates(normalizedContact)) return;
if (duplicateEmailCandidates.length >= 2) {
showModal('같은 이메일로 등록된 조합원이 여러 명입니다.\n아래 목록에서 본인을 선택해 바로 연결해주세요.');
return;
}
}

if (serverMessage) {
if (serverMessage.indexOf('ambiguous') >= 0 && isPhone) {
showModal('같은 전화번호로 등록된 조합원이 여러 명일 수 있습니다.\n이메일이나 카카오 로그인으로 다시 시도해주세요.');
return;
}
if (serverMessage.indexOf('contact_mismatch') >= 0) {
showModal('일치하는 가입 정보를 찾지 못했습니다.\n이름과 연락처를 다시 확인해주세요.');
return;
}
if (serverMessage.indexOf('not_found') >= 0) {
showModal('일치하는 정보가 없습니다.\n이름이나 연락처를 다시 확인해주세요.');
return;
}
showModal('가입 정보를 찾지 못했습니다.\n입력한 정보를 다시 확인해주세요.');
return;
}

showModal('일치하는 정보가 없습니다.\n이름이나 연락처를 다시 확인해주세요.');
}

function loadDuplicateEmailCandidates(email) {
const actor = curAuth?.id, targetEmail = normalizeEmailValue(email);
if (duplicateEmailRead && duplicateEmailRead.actor === actor && duplicateEmailRead.email === targetEmail) {
return duplicateEmailRead.promise;
}
resetDuplicateEmailCandidates();
const modal = document.getElementById('manualMatchModal');
const hint = document.getElementById('duplicateEmailHint');
const area = document.getElementById('duplicateEmailListArea');
if (!actor || !hint || !area || !targetEmail || modal?.style.display !== 'flex') return false;
const run = {actor, email:targetEmail, controller:new AbortController()};
duplicateEmailRead = run;
const current = () => run === duplicateEmailRead && curAuth?.id === actor && modal.style.display === 'flex';
run.promise = (async () => {
try {
const { data: list, error } = await readPortalEntryRpc('search_profiles_for_connect', {keyword:email}, run.controller.signal);
if (!current()) return false;
if (error || !Array.isArray(list)) throw new Error('CANDIDATE_READ_FAILED');

const dedup = [];
const seen = new Set();
list.forEach((row) => {
if (!row || !row.id) return;
if (seen.has(row.id)) return;
const rowEmail = normalizeEmailValue(row.email);
if (!rowEmail || rowEmail !== targetEmail) return;
seen.add(row.id);
dedup.push(row);
});

if (dedup.length < 2) return true;

duplicateEmailCandidates = dedup;
let html = '<ul class="list-group list-group-flush small">';
duplicateEmailCandidates.forEach((m, idx) => {
const safeName = escapeHtml(m.name || '이름 미확인');
const safeType = escapeHtml(m.member_type || '');
const safeEmail = escapeHtml(m.email || '');
const safePhone = escapeHtml(maskPhoneValue(m.phone));
const typeBadge = safeType ? `<span class="badge bg-secondary me-1">${safeType}</span>` : '';
const phoneLine = safePhone ? `<br><span class="text-muted x-small">전화번호 끝자리: ${safePhone}</span>` : '';

html += `
<li class="list-group-item d-flex justify-content-between align-items-center p-2">
  <div>
    ${typeBadge}<b>${safeName}</b>
    <br><span class="text-muted x-small">${safeEmail}</span>
    ${phoneLine}
  </div>
  <button class="btn btn-sm btn-outline-primary" onclick="selectDuplicateEmailCandidate(${idx})">선택</button>
</li>`;
});
html += '</ul>';
area.innerHTML = html;
hint.classList.remove('hidden');
area.classList.remove('hidden');
return true;
} catch {
if (!current()) return false;
const retry = document.createElement('button');
retry.type = 'button';
retry.className = 'btn btn-sm btn-outline-primary';
retry.textContent = '다시 조회';
retry.onclick = () => {
if (curAuth?.id === actor && area.contains(retry)) void loadDuplicateEmailCandidates(email);
};
area.replaceChildren('조합원 목록을 불러오지 못했습니다. ', retry);
area.classList.remove('hidden');
return false;
} finally {
if (duplicateEmailRead === run) duplicateEmailRead = null;
}
})();
return run.promise;
}

async function selectDuplicateEmailCandidate(idx) {
const picked = duplicateEmailCandidates[idx];
if (!picked) return;
const pickedName = String(picked.name || '').trim();
const pickedEmail = String(picked.email || '').trim();
if (!pickedName || !pickedEmail) {
showModal('선택한 조합원 정보가 불완전합니다.\n이름/이메일을 직접 입력해 주세요.');
return;
}

document.getElementById('manualName').value = pickedName;
document.getElementById('manualEmail').value = pickedEmail;
document.getElementById('typeEmail').checked = true;
toggleContactInput();

showConfirmModal(`'${pickedName}' 님으로 계정을 연결할까요?`, async () => {
if (duplicateEmailCandidates[idx] !== picked) return;
await executeManualLink(pickedName, pickedEmail);
});
manualMatchConfirmation = document.getElementById('btnModalYes').onclick;
}

let manualLinkPending = null;
async function executeManualLink(name, contact) {
const actor = curAuth?.id, generation = portalBootGeneration;
const current = () => actor && curAuth?.id === actor && generation === portalBootGeneration;
if (!current() || manualLinkPending?.generation === generation) return;
const task = {generation};
manualLinkPending = task;
resetDuplicateEmailCandidates();
showLoading(true, '조합원 명부 검색 중...');
let result;
try {
 result = await _supabase.rpc('manual_claim_member', {p_name: name, p_contact: contact});
} catch {
 result = {error:true};
} finally {
 if (manualLinkPending === task) manualLinkPending = null;
 if (current()) showLoading(false);
}
if (!current()) return;
const { data, error } = result;
if (error || typeof data?.success !== 'boolean') {
 showModal('조합원 정보를 확인하지 못했습니다. 다시 시도해 주세요.');
} else if (data.success) {
 await continueLinkedMember();
 if (curAuth?.id === actor && portalBootReadyUserId === actor) {
  showModal("🎉 반갑습니다! 정보를 찾았습니다.\n계정이 성공적으로 연결되었습니다.");
 }
} else {
	await handleManualLinkFailure(contact, document.getElementById('typePhone').checked, data);
	}
	}

// [수정] 수동 매칭 실행 함수 (Alert 제거 -> showModal 적용)
async function tryManualLink() {
const name = document.getElementById('manualName').value.trim();
const isPhone = document.getElementById('typePhone').checked;

let contact = '';

// [유효성 검사] alert 대신 showModal 사용
if (isPhone) {
if (!ERPNumberInput.reportContacts('manualPhone')) return;
contact = document.getElementById('manualPhone').value.trim();
if (normalizePhoneDigits(contact).length < 10) return showModal("전화번호를 올바르게 입력해주세요.\n(숫자만 입력하면 됩니다)");
} else {
contact = document.getElementById('manualEmail').value.trim();
if (!contact.includes('@')) return showModal("올바른 이메일 형식이 아닙니다.");
}

if (!name) return showModal("이름을 입력해주세요.");

await executeManualLink(name, contact);
}



// [수정] 대시보드 데이터 로드 (세션 스토리지 저장 기능 추가)
let memberInformationPortal = null;
function refreshMemberInformation(member) {
if (!memberInformationPortal) {
memberInformationPortal = MemberInformation.createPortal({
client: _supabase, getOwner: () => curAuth?.id, getMember: () => curMem, isSiteMember: isSiteMemberPortalProfile,
onSaved: async () => { await reloadDashboard(); }
});
}
return memberInformationPortal.refresh(member);
}

const myReferralCount=(()=>{
let active='',pending=null;
const card=()=>document.getElementById('my-referral-count');
const value=()=>document.getElementById('my-referral-count-value');
const retry=()=>document.getElementById('my-referral-count-retry');
const owner=()=> {
 const actor=curAuth?.id,coop=currentMemberCoopId,profile=curMem?.id,access=memberAccessContext;
 if (!actor||!coop||!profile||!_supabase||document.hidden||window.frameElement?.hidden
     || document.getElementById('dashboardSection')?.classList.contains('hidden')
     || access?.access_mode!=='current'||access?.found!==true
     || String(access.profile_id)!==String(profile)||String(access.coop_id)!==String(coop)
     || String(getRootMemberProfileId()||'')!==String(profile)||String(curMem.coop_id)!==String(coop)
     || !['정상','active','normal'].includes(String(curMem.status||'').trim().toLowerCase())
     || !String(curMem.member_id||'').trim()) return '';
 return JSON.stringify([actor,coop,profile]);
};
const onProfile=()=>!window.MemberPortalPurposeController||window.MemberPortalPurposeController.getSelected()==='profile';
function clear(){
 const last=pending;pending=null;active='';last?.abort.abort();
 const panel=card();if(panel){panel.hidden=true;value().textContent='';retry().hidden=true;}
}
function sync(key,force=false){
 if(key!=='profile'||!onProfile()){clear();return;}
 const id=owner(),panel=card();
 if(!id||!panel){clear();return;}
 if(pending?.owner===id||(!force&&active===id))return;
 clear();
 active=id;panel.hidden=false;value().textContent='—';retry().hidden=true;
 const run={owner:id,abort:new AbortController()};pending=run;
 const isCurrent=()=>pending===run&&owner()===id&&onProfile();
 let timer;
 const timeout=new Promise((_,reject)=>{
  timer=setTimeout(()=>{run.abort.abort();reject(Error('REFERRAL_COUNT_TIMEOUT'));},10000);
 });
 void Promise.race([(async()=>{
  const call=_supabase.rpc('my_member_referral_count');
  const {data,error,status}=await (typeof call?.abortSignal==='function'?call.abortSignal(run.abort.signal):call);
  if(error)throw {...error,status};
  if(!Number.isInteger(data)||data<0)throw Error('INVALID_REFERRAL_COUNT');
  return data;
 })(),timeout]).then(total=>{
  if(isCurrent())value().textContent=total.toLocaleString('ko-KR')+'명';
 }).catch(e=>{
  if(!isCurrent())return;
  if(e?.code==='42501'||Number(e?.status)===401||Number(e?.status)===403){clear();return;}
  retry().hidden=false;
 }).finally(()=>{
  clearTimeout(timer);
  if(pending===run){if(!isCurrent())clear();else pending=null;}
 });
}
retry()?.addEventListener('click',()=>sync('profile',true));

return Object.freeze({sync,clear});
})();
function syncMyReferralCount(key){myReferralCount.sync(key);}
function clearMyReferralCount(){myReferralCount.clear();}

const myReferralScore=(()=>{
 const panel=document.getElementById('my-referral-score');
 const value=document.getElementById('my-referral-score-value');
 const retry=document.getElementById('my-referral-score-retry');
 const heading=document.getElementById('my-referral-score-label');
 let active='',pending=null;
 const onProfile=()=>!window.MemberPortalPurposeController||window.MemberPortalPurposeController.getSelected()==='profile';
 const target=()=>{
  const coop=String(currentMemberCoopId||'');
  if(!panel||coop!==portalPlatformContext?.coop_id||portalPlatformContext.platform_features?.referral_mode!=='joint')return '';
  const actor=curAuth?.id,profile=curMem?.id,access=memberAccessContext;
  if(!actor||!profile||!_supabase||document.hidden||window.frameElement?.hidden
   ||document.getElementById('dashboardSection')?.classList.contains('hidden')
   ||access?.access_mode!=='current'||access?.found!==true
   ||String(access.profile_id)!==String(profile)||String(access.coop_id)!==coop
   ||String(getRootMemberProfileId()||'')!==String(profile)||String(curMem.coop_id)!==coop
   ||!['정상','active','normal'].includes(String(curMem.status||'').trim().toLowerCase())
   ||!String(curMem.member_id||'').trim())return '';
  return JSON.stringify([actor,coop,profile]);
 };
 function clear(){
  const run=pending;pending=null;active='';run?.abort.abort();
  if(!panel)return;
  panel.hidden=true;panel.removeAttribute('aria-busy');value.textContent='';
  retry.hidden=true;retry.removeAttribute('aria-disabled');
 }
 function sync(key,force=false){
  if(key!=='profile'||!onProfile()){clear();return;}
  const id=target();if(!id){clear();return;}
  if(pending?.id===id||(!force&&active===id))return;
  const retryOwnsFocus=force&&active===id&&document.activeElement===retry;
  if(active!==id)clear();
  const run={id,abort:new AbortController()};pending=run;active=id;panel.hidden=false;
  value.textContent='—';panel.setAttribute('aria-busy','true');retry.setAttribute('aria-disabled','true');
  const current=()=>pending===run&&target()===id&&onProfile();
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{
   reject(Error('REFERRAL_SCORE_TIMEOUT'));run.abort.abort();
  },10000);});
  void Promise.race([(async()=>{
   const call=_supabase.rpc('my_member_referral_score');
   const {data,error,status}=await(typeof call?.abortSignal==='function'?call.abortSignal(run.abort.signal):call);
   if(error)throw {...error,status};
   if(typeof data!=='string'||!/^(?:0|[1-9][0-9]{0,18})$/.test(data))throw Error('INVALID_REFERRAL_SCORE');
   const rounded=(BigInt(data)*100n+30n)/60n;
   return (rounded/100n).toLocaleString('ko-KR')+'.'+String(rounded%100n).padStart(2,'0')+'점';
  })(),timeout]).then(score=>{
   if(!current())return;
   value.textContent=score;
   if(retryOwnsFocus&&document.activeElement===retry){heading.tabIndex=-1;heading.focus({preventScroll:true});}
   retry.hidden=true;
  }).catch(error=>{
   if(!current())return;
   if(error?.code==='42501'||[401,403].includes(Number(error?.status))){clear();return;}
   value.textContent='불러오지 못했어요.';retry.hidden=false;
  }).finally(()=>{
   clearTimeout(timer);
   if(pending!==run)return;
   if(!current()){clear();return;}
   pending=null;panel.removeAttribute('aria-busy');retry.removeAttribute('aria-disabled');
  });
 }
 retry?.addEventListener('click',()=>sync('profile',true));

 return Object.freeze({sync,clear});
})();
let referralResumeTimer;
function syncMemberReferralPanels(key){
 clearTimeout(referralResumeTimer);
 syncMyReferralCount(key);myReferralScore.sync(key);
 if(key==='profile'&&!document.hidden&&portalHwaseongPointsOwner())portalHwaseongPointsView?.resumeMember();
}
function suspendReferralReads(){
 clearTimeout(referralResumeTimer);
 clearMyReferralCount();myReferralScore.clear();
}
function clearMemberReferralPanels(){suspendReferralReads();hidePortalHwaseongPoints();}
function resumeReferralReads(){
 const visible=()=>!document.hidden&&!window.frameElement?.hidden&&
  (!window.MemberPortalPurposeController||window.MemberPortalPurposeController.getSelected()==='profile');
 if(!visible())return;
 clearTimeout(referralResumeTimer);
 // Collapse short-lived focus changes, not explicit tab selections or retries.
 referralResumeTimer=setTimeout(()=>{if(visible())syncMemberReferralPanels('profile');},100);
}
window.addEventListener('pagehide',suspendReferralReads);
window.addEventListener('pageshow',event=>{if(event.persisted)resumeReferralReads();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendReferralReads();else resumeReferralReads();});
if(window.frameElement)new MutationObserver(records=>{
 if(window.frameElement?.hidden||records.some(record=>record.oldValue===null))suspendReferralReads();
 resumeReferralReads();
}).observe(window.frameElement,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});

let portalHwaseongPointsView=null,portalHwaseongPointsAsset=null,portalHwaseongPointsRevision=0;
let portalHwaseongOfficeOpened=false;
const portalHwaseongOfficeLink=new URLSearchParams(location.search).get('points')==='office';
function portalActivityPointsProgram(){
 const coop=String(currentMemberCoopId||'');
 const program=coop&&coop===portalPlatformContext?.coop_id?portalPlatformContext.platform_features?.legacy_points_program:'';
 return program==='hcrec'||(program==='yongin'&&!isSiteMemberPortalProfile()&&isCoopRuntimeModuleEnabled('member_admin'))?program:'';
}
function portalHwaseongPointsIdentity(){
 const profile=String(curMem?.id||''),coop=String(currentMemberCoopId||''),actor=String(curAuth?.id||'');
 return actor&&profile&&portalActivityPointsProgram()
  && String(getRootMemberProfileId()||'')===profile && String(curMem?.coop_id||'')===coop
  && memberAccessContext?.found===true&&memberAccessContext.access_mode==='current'
  && String(memberAccessContext.profile_id||'')===profile&&String(memberAccessContext.coop_id||'')===coop
  && ['정상','active','normal'].includes(String(curMem.status||'').trim().toLowerCase())
  && !document.getElementById('dashboardSection')?.classList.contains('hidden')&&!window.frameElement?.hidden
  ? JSON.stringify([actor,coop,profile,portalProfileLoadRevision]) : '';
}
function portalHwaseongPointsOwner(){
 const box=document.getElementById('portal-hwaseong-points-panel');
 return box&&!box.hidden?portalHwaseongPointsIdentity():'';
}
function closePortalHwaseongPoints(){
 ++portalHwaseongPointsRevision;portalHwaseongPointsView?.leave();portalHwaseongPointsView=null;
 const panel=document.getElementById('portal-hwaseong-points-panel');
 if(panel){panel.hidden=true;panel.replaceChildren();}
 document.getElementById('portal-hwaseong-points-toggle')?.setAttribute('aria-expanded','false');
}
function hidePortalHwaseongPoints(){
 window.HwaseongActivityPoints?.clearPendingForOtherOwners?.('','member');
 closePortalHwaseongPoints();
 const section=document.getElementById('portal-hwaseong-points');if(section)section.hidden=true;
}
function loadPortalHwaseongPointsAsset(){
 if(window.HwaseongActivityPoints?.version==='11.0.0')return Promise.resolve(window.HwaseongActivityPoints);
 if(portalHwaseongPointsAsset)return portalHwaseongPointsAsset;
 portalHwaseongPointsAsset=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   const finish=()=>{
     window.clearTimeout(timer);script.onload=script.onerror=null;
     if(window.HwaseongActivityPoints?.version==='11.0.0')resolve(window.HwaseongActivityPoints);
     else {script.remove();reject(Error('POINTS_LOAD_FAILED'));}
   };
   const timer=window.setTimeout(finish,15000);
   script.src='/shared/activity_points_v11.js?v=cf-288df6f9e45ace29fa2a821d842d1371';script.integrity='sha384-sHJlVDpdCB3+zYpu2O8MYc8nQQW/W5Q7aBZUGMfiTUKZ+QoBxhzW8SDDtgOXbZS2';
   script.crossOrigin='anonymous';script.onload=finish;script.onerror=finish;document.head.append(script);
 }).catch(e=>{portalHwaseongPointsAsset=null;throw e;});
 return portalHwaseongPointsAsset;
}
async function togglePortalHwaseongPoints(){
 const identity=portalHwaseongPointsIdentity(), program=portalActivityPointsProgram(), panel=document.getElementById('portal-hwaseong-points-panel');
 if(!identity||!program||!panel)return;
 if(!panel.hidden){closePortalHwaseongPoints();return;}
 const revision=++portalHwaseongPointsRevision;
 panel.hidden=false;panel.textContent='포인트 화면을 준비하고 있어요.';
 document.getElementById('portal-hwaseong-points-toggle')?.setAttribute('aria-expanded','true');
 const valid=()=>revision===portalHwaseongPointsRevision&&portalHwaseongPointsOwner()===identity;
 try{
   const feature=await loadPortalHwaseongPointsAsset();
   if(!valid())return;
   portalHwaseongPointsView=feature.mount({mode:'member',program,panel,client:_supabase,owner:portalHwaseongPointsOwner,
     initialActivity:portalHwaseongOfficeLink?'office':undefined,
     confirm:async message=>valid()&&await confirmPortalAction(message)&&valid()});
   await portalHwaseongPointsView.enter();
 }catch(_){if(valid())panel.textContent='포인트 화면을 불러오지 못했어요. 닫았다 다시 열어 주세요.';}
}
function openPortalHwaseongOfficeLink(){
 if(!portalHwaseongOfficeLink||portalHwaseongOfficeOpened||portalActivityPointsProgram()!=='hcrec'||!portalHwaseongPointsIdentity())return;
 portalHwaseongOfficeOpened=true;
 const panel=document.getElementById('portal-hwaseong-points-panel');
 if(panel?.hidden)void togglePortalHwaseongPoints();
}
document.getElementById('portal-hwaseong-points-toggle')?.addEventListener('click',togglePortalHwaseongPoints);
window.addEventListener('pagehide',hidePortalHwaseongPoints);
if(window.frameElement)new MutationObserver(()=>{
 if(window.frameElement.hidden)closePortalHwaseongPoints();
}).observe(window.frameElement,{attributes:true,attributeFilter:['hidden']});

let hcrecReferralProfile=null;
function syncHcrecReferralProfile() {
const helper=window.CoopHcrecMemberReferral;
if(!hcrecReferralProfile&&helper?.isPublic(currentMemberCoopId,portalPlatformContext))hcrecReferralProfile=helper.bindProfile(_supabase,()=>({
 actor:curAuth?.id,coop:currentMemberCoopId,profile:curMem?.id,context:portalPlatformContext,
 allowed:memberAccessContext?.access_mode==='current'&&memberAccessContext?.found===true
  && String(memberAccessContext.profile_id)===String(curMem?.id)&&String(memberAccessContext.coop_id)===String(currentMemberCoopId)
  && String(getRootMemberProfileId()||'')===String(curMem?.id)&&String(curMem?.coop_id)===String(currentMemberCoopId)
  && ['정상','active','normal'].includes(String(curMem?.status||'').trim().toLowerCase())
  && !!String(curMem?.member_id||'').trim() && !document.getElementById('dashboardSection')?.classList.contains('hidden')
  && !window.frameElement?.hidden && portalDeferredViews?.owner===getFamilyRegistrationOwner()
}));
hcrecReferralProfile?.sync();
}
const YONGIN_COOP_ID = 'a4e65bb0-aa8e-4cef-a895-cd7865a67fef';
let memberEducationPilotOwner = null, memberEducationWindow = null;
function invalidateMemberEducationPilot() {
    memberEducationPilotOwner = null;
    document.getElementById('memberEducationPilotCard').classList.add('hidden');
    updateQuickLinksLayout();
    if(memberEducationWindow){
        memberEducationWindow.dialog.close();
        memberEducationWindow.dialog.remove();
        memberEducationWindow=null;
    }
}
function readMemberEducationAccess() {
    return _supabase.rpc('education_flow_manage_v1',{p_action:'available',p_membership:true});
}
async function syncMemberEducationPilot(currentProfileLoad) {
    const profile = getRootMemberProfileId(), actor = curAuth?.id, coop=currentMemberCoopId;
    const current = () => currentProfileLoad() && !!coop && currentMemberCoopId === coop
        && !!actor && curAuth?.id === actor && !!profile && curMem?.id === profile && getRootMemberProfileId() === profile
        && curMem?.auth_user_id === actor && isCoopRuntimeModuleEnabled('education');
    if (!current()) return;
    try {
        const {data,error}=await readMemberEducationAccess();
        if (error || !current() || data?.available !== true || data.coop_id!==coop || data.profile_id!==profile) return;
        memberEducationPilotOwner = {current,coop,profile};
        document.getElementById('memberEducationPilotCard').classList.remove('hidden');
        updateQuickLinksLayout();
    } catch (_) { /* No feature access on an unknown response. */ }
}
async function openMemberEducationPilot(trigger) {
    const owner=memberEducationPilotOwner;
    const current=()=>!!owner&&owner===memberEducationPilotOwner&&owner.current();
    if(!current()||trigger.disabled)return;
    trigger.disabled=true;
    try{
        const {data,error}=await readMemberEducationAccess();
        if(!current())return;
        if(error)throw error;
        if(data?.available!==true||data.coop_id!==owner.coop||data.profile_id!==owner.profile){
            invalidateMemberEducationPilot();return;
        }
        if(!memberEducationWindow){
            const dialog=document.createElement('dialog');
            dialog.className='portal-education-workbench border-0 rounded-4 shadow';
            const header=document.createElement('header');
            header.className='d-flex justify-content-between align-items-center px-3 py-2 border-bottom';
            const label=document.createElement('h2');
            label.textContent='교육 관리';label.id='memberEducationWindowTitle';label.className='h5 mb-0';
            dialog.setAttribute('aria-labelledby',label.id);
            const close=document.createElement('button');
            close.type='button';close.className='btn btn-outline-secondary btn-sm';close.textContent='닫기';
            close.onclick=()=>dialog.close();
            header.append(label,close);
            const frame=document.createElement('iframe');
            frame.title='교육·행사 관리';
            frame.referrerPolicy='no-referrer';
            frame.src='/erp/participation.html?view=education&embedded=1&educationPortal=1';
            dialog.append(header,frame);document.body.append(dialog);
            dialog.addEventListener('close',()=>{
                frame.hidden=true;
                if(current()&&trigger.isConnected)trigger.focus({preventScroll:true});
            });
            memberEducationWindow={dialog,frame};
        }
        memberEducationWindow.frame.hidden=false;
        if(!memberEducationWindow.dialog.open)memberEducationWindow.dialog.showModal();
    }catch(_){
        if(current())trigger.textContent='교육 관리 다시 열기';
    }finally{trigger.disabled=false;}
}
async function loadDashboardData(uuid, options = {}) {
hcrecReferralProfile?.clear();
if (typeof clearMemberReferralPanels === 'function') clearMemberReferralPanels();
window.PortalLoginToolRecovery?.cancel();
portalIdentityClaim?.suspend();
if (portalProfileSaving || portalApplicationWritePending || portalPartnerWritePending || window.PortalBoardEditor?.busy()) return false;
if(options.profileSwitch||curMem&&String(curMem.id)!==String(uuid))resetPortalLinkState();
if (options.profileSwitch || (curMem && String(curMem.id)!==String(uuid))) window.MemberTelegramConnection?.clear();
syncPortalCoopcoBanner();
resetMeetingQuickCards();
invalidateMemberEducationPilot();
loadMemberCapitalRules.cancel?.();
if (typeof invalidateExtraCapitalDepositAccountRead === 'function') invalidateExtraCapitalDepositAccountRead();
clearPortalExpandedHistory();
renderPortalPendingApplications([]);
resetPortalCoopOverview();
portalDashboardCardState = { state: 'loading', owner: '', hasCapital: false, hasDividend: false };
window.MemberPortalPurposeController?.suspend();++portalDirectRevision;
resetPortalBadges();
resetPortalHall();
resetPortalIdentityLabels();
if (typeof invalidateIncomingConnects === 'function') invalidateIncomingConnects();
closeParticipationHistory(false);
invalidatePortalAddressSearch();
invalidatePortalModifyEditor();
window.PortalChildPreparation?.invalidate();
window.PortalBoardDetail?.close(false);
window.PortalBoardEditor?.suspend();
memberInformationPortal?.suspend();
retainPortalProfileEdit();
retainPortalApplicationDraft();
retainPortalPartnerDraft();++portalPartnerReadRevision;++portalPartnerRequestRevision;
window.PortalChildDrafts?.retain();
retainPortalConnectDraft();++portalConnectSearchRevision;cancelPortalFamilyList(true);
portalConnectPending = null;
++portalApplicationGeneration;++portalApplicationRequest;
dismissEducationConsent();
const profileLoadRevision = ++portalProfileLoadRevision;
portalProfileLoadController?.abort();
const loadController=new AbortController();
portalProfileLoadController=loadController;
resetPortalOfficial();
portalCertificateAssetIntent=null;
setPortalCertificateAssetStatus();
const profileLoadActor = String(curAuth?.id || '');
const profileLoadCoop = currentMemberCoopId;
const currentProfileLoad = () => profileLoadRevision === portalProfileLoadRevision
    && (!profileLoadCoop || profileLoadCoop === currentMemberCoopId)
    && profileLoadActor === String(curAuth?.id || '') && (options.currentBoot?.() ?? true);
invalidatePortalProfileDirectoryRead();
portalProfileReadFailure = null;
hidePortalRetryState();
if (curMem?.id && String(curMem.id) !== String(uuid)) window.ContributionCertPreview?.clear({restoreFocus:false});
try {
const {profileCoopId,member,coopName,dashboardData,officials,runtime}=await ERPReadDeadline.run(async signal=>{
const profileCoopId = currentMemberCoopId || await getCurrentMemberCoopId();
signal.throwIfAborted();
if(!currentProfileLoad())throw new DOMException('이전 프로필 조회','AbortError');

// Fetch UI definitions alongside the authorized read chain, not between its two queries.
let assetsFailed=false;
const ui=loadPortalModules('capital','dashboard').catch(error=>{assetsFailed=true;throw error;});
async function readProfile(){
const { data: member, error: memErr } = await ERPReadDeadline.query(_supabase
.from('coop_members')
.select('*').eq('coop_id',profileCoopId)
.eq('id', uuid)
.maybeSingle(),signal);
if(assetsFailed || !currentProfileLoad())throw new DOMException('이전 프로필 조회','AbortError');
signal.throwIfAborted();
	if (memErr || !portalProfileSelectable(member) || String(member.id) !== String(uuid) || (member.coop_id && String(member.coop_id) !== String(profileCoopId))) {
	if (memErr && (memErr.code === 'PGRST301' || memErr.status === 403)) {
	const authError = new Error('로그인 세션이 만료되었습니다.');
	authError.code = 'PORTAL_AUTH_EXPIRED';
	throw authError;
	}
	const profileError = new Error('회원 정보를 불러올 수 없습니다.');
	profileError.code = memErr?.code || 'PORTAL_PROFILE_NOT_FOUND';
	profileError.status = memErr?.status || null;
	profileError.profile_id = uuid;
	throw profileError;
	}

const [coopName, {data:dashboardData,error:dashboardError}, officialRead, runtime] = await Promise.all([
loadMembermanageBranding(profileCoopId,()=>currentProfileLoad()&&!signal.aborted),
ERPReadDeadline.query(_supabase.rpc('get_member_portal_dashboard_data', {
    p_member_uuid:uuid,p_history_limit:MEMBER_DASHBOARD_SUMMARY_LIMIT
}),signal),
ERPReadDeadline.query(_supabase.from('coop_officials').select('id, category, status')
    .eq('coop_id',profileCoopId).eq('member_id',member.member_id).eq('status','active'),signal),
options.takeHandoffScope?.(profileCoopId) ?? readCoopRuntimeModules(profileCoopId)
]);
signal.throwIfAborted();
if (dashboardError?.message === 'PORTAL_PROFILE_NOT_VISIBLE') {
 throw Object.assign(new Error('PORTAL_PROFILE_NOT_VISIBLE'),{code:'PORTAL_PROFILE_NOT_FOUND'});
}
if(dashboardError)throw dashboardError;
const officials = !officialRead.error && Array.isArray(officialRead.data) ? officialRead.data : null;
return {profileCoopId,member,coopName,dashboardData,officials,runtime};
}
const [profile]=await Promise.all([readProfile(),ui]);
signal.throwIfAborted();
if(!portalProfileSelectable(profile.member))throw Object.assign(new Error('PORTAL_PROFILE_NOT_VISIBLE'),{code:'PORTAL_PROFILE_NOT_FOUND'});
return profile;
},{timeoutMs:10000,signal:loadController.signal});
if(!currentProfileLoad())return;

initializeMemberPurposeLayout();
void loadPortalModules('help','member-help').then(()=>window.MemberPortalHelp.start())
    .catch(()=>CoopSafeLog.warn('조합원 화면 도움말을 불러오지 못했습니다.'));
member.account_number = MemberInformation.bankAccountDisplay(member);
if (familyRegistrationOwner && familyRegistrationOwner !== getFamilyRegistrationOwner(member)) {
if (window.PortalChildDrafts) window.PortalChildDrafts.suspend();
else resetFamilyRegistrationDraft();
}
curMem = member;
if (getRootMemberProfileId() && member.id!==getRootMemberProfileId() && !isMemberGroupRecord(member)) {
 guardianDeadlines.set(member.id,guardianEndsAt(member));
 checkGuardianDeadlines();
 if(!currentProfileLoad())return;
}
currentMemberCoopId = profileCoopId;
if (humanitiesAccountLinkView && !currentHumanitiesAccountLink(humanitiesAccountLinkView)) clearHumanitiesAccountLink();
sessionStorage.setItem('lastActiveProfile', uuid);
initializePortalApplicationDraft(member,dashboardData?.assets);
initializePortalPartnerDraft(member);
window.PortalBoardEditor?.ready();

currentMemberCoopName = coopName;
if (coopName) writeMembermanageBrandingCache(coopName,profileCoopId);
applyMembermanageBranding();
sessionStorage.setItem('activeMemberType', member.member_type);
updateCurrentProfileSwitcherLabel(member);
coopRuntimeModules = runtime?.modules && typeof runtime.modules === 'object' ? runtime.modules : runtime ? {} : null;
coopRuntimeProfile = String(runtime?.runtime_profile || '').trim();
coopRuntimeFormalName = String(runtime?.coop_name || '').trim();
if (runtime) applyMemberPortalRuntimeUi();
else syncSocialLinkButtons();
options.onRuntimeReady?.(runtime);

const recent = dashboardData?.recent || {};
const ledger = Array.isArray(recent.ledger) ? recent.ledger : [];
const apps = Array.isArray(recent.applications) ? recent.applications : [];
const donations = Array.isArray(recent.donations) ? recent.donations : [];
const points = Array.isArray(recent.points) ? recent.points : [];
const dividends = mergeDividendHistoryRows(
Array.isArray(recent.legacy_dividends) ? recent.legacy_dividends : [],
Array.isArray(recent.confirmed_dividends) ? recent.confirmed_dividends : []
);
const rawAssets = dashboardData?.assets;
const hasConfirmedCapital = Boolean(rawAssets && rawAssets.total_capital !== null && rawAssets.total_capital !== undefined && Number.isFinite(Number(rawAssets.total_capital)));
const hasConfirmedDividend = Boolean(rawAssets && rawAssets.total_dividend_net !== null && rawAssets.total_dividend_net !== undefined && Number.isFinite(Number(rawAssets.total_dividend_net)));
const assets = {
total_capital: Number(dashboardData?.assets?.total_capital || 0),
total_donation: Number(dashboardData?.assets?.total_donation || 0),
current_points: Number(dashboardData?.assets?.current_points || 0),
total_dividend_gross: Number(dashboardData?.assets?.total_dividend_gross || 0),
total_dividend_tax: Number(dashboardData?.assets?.total_dividend_tax || 0),
total_dividend_net: Number(dashboardData?.assets?.total_dividend_net || 0)
};
const historyMeta = {
limit: Number(dashboardData?.history_limit || MEMBER_DASHBOARD_HISTORY_LIMIT),
counts: dashboardData?.counts || {}
};
curMem.total_capital = assets.total_capital;
refreshPortalCapitalLimit();

// 결과 예시: ['election_comm', 'auditor'] 등
const myRoles = officials ? officials.map(r => r.category) : [];
const officialIds = officials ? officials.map(r => r.id).filter(Boolean) : null;

// 5. 렌더링 호출
portalDeferredViews={owner:getFamilyRegistrationOwner(),member:String(uuid),revision:profileLoadRevision,profile:false,activity:false,badgeStage:null,currentProfileLoad};
portalDashboardCardState={owner:getFamilyRegistrationOwner(),state:'ready',hasCapital:hasConfirmedCapital,hasDividend:hasConfirmedDividend};
renderDashboard(curMem, apps, ledger, donations, points, dividends, assets, myRoles, officialIds, historyMeta);
const restoredApplicationTab = ['extra','reduction','withdraw','cert'].find(type => !document.getElementById('tab'+type[0].toUpperCase()+type.slice(1))?.classList.contains('hidden'));
if (restoredApplicationTab && typeof toggleTab === 'function') void toggleTab(restoredApplicationTab, null, {restore:true});

// [부가 기능 로드]
checkBirthday(curMem);
void checkElectionVisibility(curMem, myRoles, currentProfileLoad).catch(error => {
if (currentProfileLoad()) CoopSafeLog.warn('checkElectionVisibility failed:', error);
});

if (!isSiteMemberPortalProfile() && typeof checkIncomingConnects === 'function') checkIncomingConnects();
if(!window.MemberPortalPurposeController?.isDirect){void loadPortalPurposeExtras('profile');void loadPortalPurposeExtras('activity');}

	showOnly('dashboardSection');
	syncPortalCoopcoBanner(member,dashboardData?.coopco_portal_origin);
	if (options.releaseBootLoading) showLoading(false);
	if(!window.MemberPortalPurposeController?.isDirect)void loadPortalOfficialMenu().catch(()=>{});

	if (!window.MemberPortalPurposeController?.isDirect || window.MemberPortalPurposeController.getSelected() === 'profile') syncHcrecReferralProfile();
	document.getElementById('portal-hwaseong-points').hidden=!portalHwaseongPointsIdentity();
	document.getElementById('portal-hwaseong-points-toggle').textContent=portalActivityPointsProgram()==='yongin'?'내 포인트':'내 포인트·신청';
	openPortalHwaseongOfficeLink();
	if (typeof syncMemberReferralPanels === 'function') syncMemberReferralPanels(window.MemberPortalPurposeController?.getSelected() ?? 'profile');
	openHcrecCapitalShortcut(currentProfileLoad);
	const finishProfileExtras=async()=>{
	if (!currentProfileLoad() || isSiteMemberPortalProfile()) return;
	await handlePendingEducationQrCheckIn(uuid,currentProfileLoad);
	if (!currentProfileLoad()) return;
	await handlePendingHumanitiesCourseCheckIn(currentProfileLoad);
	if (currentProfileLoad()) await handlePendingHumanitiesAccountLink();
	};
	if (options.profileSwitch) void finishProfileExtras().catch(()=>{});
	else await finishProfileExtras();

if (!currentProfileLoad()) return false;
return {ok:true,revision:profileLoadRevision,actor:profileLoadActor,member:String(uuid)};

	} catch (e) {
if (!currentProfileLoad()) return;
portalDashboardCardState = { state: 'error', owner: '', hasCapital: false, hasDividend: false };
window.MemberPortalPurposeController?.syncCard?.();
CoopSafeLog.warn('조합원 화면 조회를 완료하지 못했습니다.');
if (options && options.rethrowOnError) {
if (e && (e.code === 'PGRST301' || e.status === 403)) {
const authError = new Error('로그인 세션이 만료되었습니다.');
authError.code = 'PORTAL_AUTH_EXPIRED';
throw authError;
}
throw (e instanceof Error ? e : new Error(String(e)));
}
const root = getRootMemberProfileId();
if (root && root !== String(uuid) && isRecoverableProfileLoadError(e)) {
    clearStaleActiveProfile(uuid);
    const restored = await loadDashboardData(root,{profileSwitch:true,releaseBootLoading:true});
    if (restored?.ok) void loadManagedProfiles(root,restored);
    return false;
}
if(e?.code==='PORTAL_AUTH_EXPIRED'){
    showModal('보안을 위해 다시 로그인해주세요.');
    logout();
    return false;
}
if (!['PGRST301','PORTAL_AUTH_EXPIRED','401','403','42501'].includes(String(e?.code || ''))
    && ![401,403].includes(Number(e?.status)) && profileLoadActor && currentMemberCoopId) {
portalProfileReadFailure = {actor:profileLoadActor,coop:String(currentMemberCoopId),member:String(uuid),revision:profileLoadRevision,
    profileSwitch:options.profileSwitch===true};
showPortalRetryState(e?.code==='ERP_READ_TIMEOUT'
    ?'프로필 조회 시간이 길어졌습니다. 다시 시도해 주세요.'
    :'프로필 정보를 불러오지 못했습니다. 다시 시도해 주세요.');
} else {
showOnly('loginSection');
}
return false;
} finally {
if(portalProfileLoadController===loadController)portalProfileLoadController=null;
if (currentProfileLoad()) showLoading(false);
}
}



// =========================================================================
// 3. 렌더링 & 내 정보 수정 (toggleEditMode 포함)
// =========================================================================





// [헬퍼] 자산 카드 추가 (사용자님 원본 스타일: col-6 col-md-3 유지)
function addAssetCard(row, title, val, unit='원') {
const col = document.createElement('div');
col.className = 'col-6 col-md-3';
col.innerHTML = `
       <div class="dashboard-card text-center p-3">
           <small class="text-muted d-block mb-1">${title}</small>
           <div class="fw-bold fs-5 text-primary">${Number(val).toLocaleString()}${unit}</div>
       </div>`;
row.appendChild(col);
}




function resetPortalIdentityLabels() {
document.getElementById('birthdayBanner')?.style.removeProperty('display');
document.getElementById('birthdayMsgName')?.replaceChildren();
for (const id of ['infoBirth','viewBizNoBox','viewCorpNoBox']) setText(id,'-');
}

function formatBirthDate(member) {
const day = getMemberBirthDateFromRecord(member);
return day ? `${day.getUTCFullYear()}년 ${day.getUTCMonth()+1}월 ${day.getUTCDate()}일` : '-';
}

const HOF_VIEW = Object.freeze({
QUIZ: 'QUIZ',
GAME: 'GAME'
});

const hallOfFameState = {
view: HOF_VIEW.GAME,
pilotAllowed: false,
requestId: 0,
isLoading: false
};

let quizContextRead = null;
function resetPortalHall() {
quizContextRead?.controller.abort();
quizContextRead = null;
hallOfFameState.controller?.abort();
hallOfFameState.controller = null;
hallOfFameState.requestId++;
hallOfFameState.isLoading = false;
setQuizPilotEntryVisible(false);
configureHallOfFameForPilot(false);
updateHallOfFameHeader(HOF_VIEW.GAME);
document.getElementById('hallOfFameList')?.replaceChildren();
const status = document.getElementById('quizContextStatus');
if (status) { status.hidden = true; status.replaceChildren(); }
}
function showHallRetry(root, message, retry) {
if (!root) return;
const button = document.createElement('button');
button.type = 'button';
button.className = 'btn btn-sm btn-outline-secondary ms-2';
button.textContent = '다시 조회';
button.onclick = () => {
if (root.contains(button) && !button.disabled) { button.disabled = true; retry(); }
};
root.hidden = false;
root.replaceChildren(message, button);
}

function updateQuickLinksLayout() {
const grid = document.getElementById('quickLinksRow');
if (!grid) return;
const visibleCount = Array.from(grid.children).filter(column => (
column.classList.contains('quick-col') && !column.classList.contains('hidden')
)).length;
grid.classList.toggle('quick-count-six', visibleCount === 6);
grid.dataset.visibleCount = String(visibleCount);
} // End of updateQuickLinksLayout

function setQuizPilotEntryVisible(visible, context = null) {
const card = document.getElementById('quizPilotCard');
if (!card) return;
const allowed = visible === true && context?.allowed === true;
const wrapper = card.parentElement;
if (wrapper) wrapper.classList.toggle('hidden', !allowed);
card.classList.toggle('hidden', !allowed);
card.setAttribute('aria-hidden', allowed ? 'false' : 'true');
updateQuickLinksLayout();
} // End of setQuizPilotEntryVisible

function configureHallOfFameForPilot(allowed) {
hallOfFameState.pilotAllowed = allowed === true;
const title = document.getElementById('hofTitleText');
const tabs = document.getElementById('hofTabs');
if (title) title.textContent = hallOfFameState.pilotAllowed ? '햇빛 명예의 전당' : '게임 명예의 전당';
if (tabs) tabs.classList.toggle('hidden', !hallOfFameState.pilotAllowed);
}

async function loadQuizPilotEntry() {
if (isSiteMemberPortalProfile()) {
resetPortalHall();
document.getElementById('hallOfFameCard')?.classList.add('hidden');
return;
}
const owner = curAuth?.id;
if (!_supabase || !owner) { resetPortalHall(); return; }
const revision = portalProfileLoadRevision;
if (quizContextRead?.owner === owner && quizContextRead.revision === revision) return quizContextRead.promise;
const status = document.getElementById('quizContextStatus');
if (status) { status.hidden = true; status.replaceChildren(); }
const run = quizContextRead = {owner, revision, controller:new AbortController()};
const current = () => quizContextRead === run && curAuth?.id === owner && portalProfileLoadRevision === revision;
run.promise = (async () => {
let context;
try {
const { data, error } = await readPortalEntryRpc('quiz_pilot_get_context', undefined, run.controller.signal);
if (!current()) return;
if (error || typeof data?.allowed !== 'boolean') throw new Error('QUIZ_CONTEXT_UNAVAILABLE');
context = data;
} catch {
if (!current()) return;
quizContextRead = null;
showHallRetry(status, '퀴즈 이용 여부를 확인하지 못했습니다.', () => void loadQuizPilotEntry());
}
const allowed = context?.allowed === true;
setQuizPilotEntryVisible(allowed, context);
configureHallOfFameForPilot(allowed);
await loadHallOfFame(allowed ? HOF_VIEW.QUIZ : HOF_VIEW.GAME);
})();
return run.promise;
}

function updateHallOfFameTabUi(view) {
const quizBtn = document.getElementById('hofTabQuiz');
const gameBtn = document.getElementById('hofTabGame');
if (quizBtn) quizBtn.classList.toggle('active', view === HOF_VIEW.QUIZ);
if (gameBtn) gameBtn.classList.toggle('active', view === HOF_VIEW.GAME);
}

function updateHallOfFameHeader(view) {
const seasonLabel = document.getElementById('hofSeasonLabel');
const actionLink = document.getElementById('hofActionLink');
if (seasonLabel) seasonLabel.textContent = view === HOF_VIEW.QUIZ ? '최근 달성 5명' : '기준: 전체 누적';
if (!actionLink) return;
const isQuiz = view === HOF_VIEW.QUIZ;
actionLink.href = isQuiz ? 'quiz.html?from=membermanage' : 'game.html';
actionLink.innerHTML = isQuiz
? '<i class="bi bi-sun-fill me-1" aria-hidden="true"></i><span>퀴즈 풀기</span>'
: '<i class="bi bi-controller me-1" aria-hidden="true"></i><span>게임 하러가기</span>';
}

function renderHallOfFamePlaceholder(message) {
const listEl = document.getElementById('hallOfFameList');
if (!listEl) return;
listEl.innerHTML = `<p class=\"text-muted small mb-0\">${escapeHtml(message || '랭킹을 불러올 수 없습니다.')}</p>`;
}

function renderGameHallOfFameRows(rows) {
const listEl = document.getElementById('hallOfFameList');
if (!listEl) return;
if (!rows || rows.length === 0) {
renderHallOfFamePlaceholder('전체 누적 기록이 아직 없습니다.');
return;
}

const html = rows.map((row, idx) => {
const rankNo = Number(row.rank_no || (idx + 1));
const name = escapeHtml(row.name_snapshot || '이름 미확인');
const memberId = escapeHtml(row.member_id_snapshot || '-');
const score = Number(row.score || 0).toLocaleString();
const panels = Number(row.panels_cleared || 0).toLocaleString();
const updated = formatMemberKstDateTime(row.updated_at, '-');
return `
<div class=\"hof-row\">
<div class=\"hof-rank\">#${rankNo}</div>
<div>
<div class=\"hof-name\">${name} <span class=\"hof-meta\">(${memberId})</span></div>
<div class=\"hof-meta\">패널 ${panels}개 · 업데이트 ${updated}</div>
</div>
<div class=\"hof-score\">${score}점</div>
</div>
`;
}).join('');

listEl.innerHTML = html;
}

function renderQuizHallOfFameRows(rows) {
const listEl = document.getElementById('hallOfFameList');
if (!listEl) return;
const visibleRows = Array.isArray(rows) ? rows.slice(0, 5) : [];
if (visibleRows.length === 0) {
renderHallOfFamePlaceholder('5문제를 모두 맞히고 공개에 동의한 축하 기록이 아직 없습니다.');
return;
}

listEl.innerHTML = visibleRows.map((row) => {
const isMe = row?.is_me === true;
const name = escapeHtml(row?.display_name || (isMe ? '내 기록' : '이름 미확인'));
const perfectCount = Math.max(1, Number(row?.perfect_count || 1));
const latest = formatMemberKstDateTime(row?.latest_perfect_at, '-');
return `
<div class="hof-row${isMe ? ' is-me' : ''}">
<div class="hof-rank hof-celebration">${isMe ? '나' : '☀️'}</div>
<div>
<div class="hof-name">${name}${isMe ? '<span class="hof-me-badge">내 기록</span>' : ''}</div>
<div class="hof-meta">만점 ${perfectCount.toLocaleString()}회 · 최근 달성 ${escapeHtml(latest)}</div>
</div>
<div class="hof-score">5/5 🎉</div>
</div>
`;
}).join('');
}

async function loadHallOfFame(view = hallOfFameState.view) {
if (!_supabase) return;
const nextView = view === HOF_VIEW.QUIZ && hallOfFameState.pilotAllowed ? HOF_VIEW.QUIZ : HOF_VIEW.GAME;
if (hallOfFameState.isLoading && hallOfFameState.view === nextView) return;
hallOfFameState.controller?.abort();
const controller = hallOfFameState.controller = new AbortController();
const requestId = ++hallOfFameState.requestId;
hallOfFameState.view = nextView;
hallOfFameState.isLoading = true;
updateHallOfFameTabUi(nextView);
updateHallOfFameHeader(nextView);

renderHallOfFamePlaceholder(nextView === HOF_VIEW.QUIZ ? '축하 기록을 불러오는 중...' : '랭킹을 불러오는 중...');

try {
if (nextView === HOF_VIEW.QUIZ) {
const { data, error } = await readPortalEntryRpc('quiz_pilot_get_hall_of_fame', undefined, controller.signal);
if (requestId !== hallOfFameState.requestId) return;
if (error || !Array.isArray(data?.rows)) throw new Error('QUIZ_LIST_UNAVAILABLE');
renderQuizHallOfFameRows(data.rows);
return;
}
const { data, error } = await ERPReadDeadline.run(signal => ERPReadDeadline.query(_supabase
.from('view_game_hall_of_fame_member')
.select('ranking_scope, season_key, rank_no, member_id_snapshot, name_snapshot, score, panels_cleared, updated_at')
.eq('ranking_scope', 'OVERALL')
.eq('season_key', 'ALL')
.order('rank_no', { ascending: true })
.limit(20), signal), {signal:controller.signal});
if (requestId !== hallOfFameState.requestId) return;
if (error || !Array.isArray(data)) throw new Error('GAME_LIST_UNAVAILABLE');
renderGameHallOfFameRows(data);
} catch {
if (requestId !== hallOfFameState.requestId) return;
showHallRetry(document.getElementById('hallOfFameList'),
nextView === HOF_VIEW.QUIZ ? '퀴즈 축하 기록을 불러오지 못했습니다.' : '랭킹 조회 중 오류가 발생했습니다.',
() => void loadHallOfFame(nextView));
} finally {
if (requestId === hallOfFameState.requestId) {
hallOfFameState.isLoading = false;
hallOfFameState.controller = null;
}
}
}

function switchHallOfFameTab(view) {
if (!hallOfFameState.pilotAllowed) return;
const nextView = view === HOF_VIEW.GAME ? HOF_VIEW.GAME : HOF_VIEW.QUIZ;
if (nextView === hallOfFameState.view) return;
void loadHallOfFame(nextView);
}

window.switchHallOfFameTab = switchHallOfFameTab;

// =========================================================================
// 4. 신청 및 타임라인
// =========================================================================

// 전역 변수로 상세 내역 모달에서 쓸 데이터를 담아둡니다.
let globalHistoryData = {};
let portalRecentApplications = [], portalExpandedHistory = null;
const portalHistoryViews = new WeakMap();

function canEditContributionRequest(type) {
return type !== 'withdraw' && !(type === 'extra' && needsInitialContribution(curMem));
}
function renderPortalPendingApplications(applications) {
const card = document.getElementById('portalPendingApplications'), list = document.getElementById('portalPendingApplicationsRows');
if (!card || !list) return;
const labels = {extra:'추가 출자 신청', reduction:'감자 신청', withdraw:'탈퇴 신청'};
const owner = portalApplicationState, revision = portalProfileLoadRevision;
const rows = applications.filter(a => a.status === 'pending' && Object.hasOwn(labels,a.type) && /^\d+$/.test(String(a.id)));
list.replaceChildren(...rows.map(app => {
const row = document.createElement('div');row.className = 'portal-pending-application';
const text = document.createElement('div'), title = document.createElement('strong');
title.textContent = labels[app.type];text.append(title);
const meta = document.createElement('p');meta.className = 'text-muted mb-0';
const amount = Number(app.amount);
meta.textContent = ['대기 중',Number.isFinite(amount) && amount > 0 ? amount.toLocaleString('ko-KR') + '원' : '',formatMemberKstDate(app.created_at,'')].filter(Boolean).join(' · ');
text.append(meta);
const actions = document.createElement('div');actions.className = 'd-flex flex-wrap gap-2';
const current = () => revision === portalProfileLoadRevision && currentPortalApplicationState(owner);
for (const action of canEditContributionRequest(app.type) ? ['수정','취소'] : ['취소']) {
const btn = document.createElement('button');
btn.type = 'button';btn.textContent = action;
btn.className = 'btn btn-sm ' + (action === '수정' ? 'btn-outline-success' : 'btn-outline-secondary');
btn.setAttribute('aria-label',labels[app.type] + ' ' + action);
btn.onclick = () => { if (current()) action === '수정' ? openModifyModal(app.id,app.type,app.amount) : cancelApp(app.id); };
actions.append(btn);
}
row.append(text,actions);return row;
}));
card.hidden = !rows.length;
}

function clearPortalExpandedHistory() {
portalDashboardCardState = {state:'loading',owner:'',hasCapital:false,hasDividend:false};
window.MemberPortalPurposeController?.syncCard?.();
for(const id of ['assetSummaryRow','timelineList'])document.getElementById(id)?.replaceChildren();
hidePortalHwaseongPoints();
document.getElementById('historyModalOverlay').style.display='none';
for(const id of ['historyModalList','historyModalTitle','historyModalSummary']){
 const node=document.getElementById(id);
 if(node){portalHistoryViews.delete(node);node.replaceChildren();}
}
globalHistoryData={};globalAssetSummary={};globalHistoryMeta={limit:MEMBER_DASHBOARD_HISTORY_LIMIT,counts:{}};
portalExpandedHistory?.cancel?.();
portalExpandedHistory = null;
portalRecentApplications = [];
}
function portalHistoryOwner() {
return curAuth?.id && curMem?.id && currentMemberCoopId
  ? JSON.stringify([curAuth.id,currentMemberCoopId,curMem.id,portalProfileLoadRevision]) : '';
}
function portalHistoryNeedsMore(type) {
const byType = {ledger:'ledger', donation:'donations', point:'points', dividend:'dividends', dividend_net:'dividends'};
const keys = type ? [byType[type]].filter(Boolean) : ['ledger'];
if (!type && !isSiteMemberPortalProfile()) keys.push('donations','points');
if (!type && canViewMemberDividends()) keys.push('dividends');
const counts = globalHistoryMeta.counts || {};
return Number(globalHistoryMeta.limit) < MEMBER_DASHBOARD_HISTORY_LIMIT &&
  (keys.some(k => Number(counts[k] || 0) > (globalHistoryData[k]?.length || 0))
    || !type && Number(counts.applications || 0) > portalRecentApplications.length);
}
async function readPortalExpandedHistory() {
const owner = portalHistoryOwner(), member = curMem?.id;
if (!owner) throw new Error('PORTAL_HISTORY_NOT_READY');
if (portalExpandedHistory?.owner === owner) return portalExpandedHistory.promise;
const controller = new AbortController();
const run = {owner,cancel:() => controller.abort()};
portalExpandedHistory = run;
run.promise = (async () => {
let timer;
try {
const query = _supabase.rpc('get_member_portal_dashboard_data',{p_member_uuid:member,p_history_limit:MEMBER_DASHBOARD_HISTORY_LIMIT});
const result = await Promise.race([
query.abortSignal(controller.signal),
new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('PORTAL_HISTORY_TIMEOUT'));},10000);})
]);
if (result.error) throw result.error;
if (portalExpandedHistory !== run || owner !== portalHistoryOwner()) throw new Error('PORTAL_HISTORY_STALE');
const recent = result.data?.recent;
if (!recent || typeof recent !== 'object') throw new Error('PORTAL_HISTORY_UNAVAILABLE');
const reduced = isSiteMemberPortalProfile();
const counts = result.data.counts || {};
const list = key => {
  const countKey = key.endsWith('_dividends') ? 'dividends' : key;
  const rows = recent[key];
  if (!Array.isArray(rows)) {
    if (Number(counts[countKey] ?? globalHistoryMeta.counts?.[countKey]) > 0) throw new Error('PORTAL_HISTORY_UNAVAILABLE');
    return [];
  }
  if (key === countKey && !rows.length && Number(counts[key]) > 0) throw new Error('PORTAL_HISTORY_UNAVAILABLE');
  return rows;
};
const applications = list('applications');
let dividends = [];
if (canViewMemberDividends()) {
  const legacy = list('legacy_dividends'), confirmed = list('confirmed_dividends');
  if (!legacy.length && !confirmed.length && Number(counts.dividends) > 0) throw new Error('PORTAL_HISTORY_UNAVAILABLE');
  dividends = mergeDividendHistoryRows(legacy, confirmed);
}
const history = {
ledger:list('ledger'), donations:reduced ? [] : list('donations'), points:reduced ? [] : list('points'), dividends
};
const assets={};
for(const key of ['total_capital','total_donation','current_points','total_dividend_gross','total_dividend_tax','total_dividend_net']){
  const value=readDividendAmount(result.data.assets?.[key]);
  if(value===null)throw new Error('PORTAL_HISTORY_UNAVAILABLE');
  assets[key]=value;
}
// Use a single snapshot for cards, open requests and the application limits.
globalHistoryData = history;
globalAssetSummary = assets;
portalRecentApplications = applications;
globalHistoryMeta = {limit:MEMBER_DASHBOARD_HISTORY_LIMIT,counts};
curMem.total_capital=assets.total_capital;
syncPortalInitialCapital(curMem, result.data.assets);
portalDashboardCardState={owner:getFamilyRegistrationOwner(),state:'ready',hasCapital:true,hasDividend:true};
renderPortalPendingApplications(applications);
renderPortalAssetCards(assets,history,reduced);
// The summary's three recent items also come from this list, even when a card triggered the read.
renderTimeline(history.ledger,applications,history.donations,history.points,history.dividends);
refreshPortalCapitalLimit();
if(portalCapitalRules&&!document.getElementById('tabReduction')?.classList.contains('hidden')){
  applyPortalReductionLimit(portalCapitalRules);
}
return globalHistoryData;
} catch (error) {
if (portalExpandedHistory === run) portalExpandedHistory = null;
throw error;
} finally { clearTimeout(timer); }
})();
return run.promise;
}
async function loadPortalActivityHistory(state) {
const notice = document.getElementById('portalActivityHistoryStatus');
const current = () => portalDeferredViews === state && state.owner === getFamilyRegistrationOwner()
  && window.MemberPortalPurposeController?.getSelected() === 'activity';
if (!current()) return;
if (!portalHistoryNeedsMore()) {
if (notice) notice.textContent = '';
return;
}
if (notice && current()) notice.textContent = '전체 내역을 불러오는 중…';
try {
await readPortalExpandedHistory();
if (notice && current()) notice.textContent = '';
} catch (_) {
if (!notice || !current()) return;
const retry = document.createElement('button');retry.type = 'button';retry.className = 'btn btn-sm btn-outline-secondary';retry.textContent = '다시 확인';
retry.onclick = () => { if (current()) void loadPortalActivityHistory(state); };
notice.replaceChildren(document.createTextNode('전체 내역을 불러오지 못했습니다. '),retry);
}
}
let globalAssetSummary = {};
let globalHistoryMeta = { limit: MEMBER_DASHBOARD_HISTORY_LIMIT, counts: {} };
let quickVoteActionUrl = 'vote/index.html?portal=1';
let coopRuntimeModules = null;
let coopRuntimeProfile = '';
let coopRuntimeFormalName = '';
let currentMemberCoopId = null;
const EXTRA_CAPITAL_ACCOUNT_KEYS = ['member_capital_deposit_bank', 'member_capital_deposit_account', 'member_capital_deposit_holder'];
let extraCapitalDepositAccountState = { owner:'', coopId:null, data:null, promise:null, run:null, status:'idle' };
let extraCapitalConfirmation = null;
const MEMBERMANAGE_BRANDING_CACHE_PREFIX = 'membermanage_branding_name_v2';
const PARTICIPATION_FILES_BUCKET = 'participation-files';

function getMembermanageBrandingHost() {
const routeHost = window.CoopRouteGuard?.getPublicRuntimeHost
? window.CoopRouteGuard.getPublicRuntimeHost(window.location)
: window.location.hostname;
return String(routeHost || '').trim().toLowerCase().replace(/\.$/, '');
}

function getMembermanageBrandingCacheKey(coopId = '') {
const host = getMembermanageBrandingHost() || 'unknown-host';
const tenant = String(coopId || '').trim() || 'public-host';
return `${MEMBERMANAGE_BRANDING_CACHE_PREFIX}:${host}:${tenant}`;
}

function readMembermanageBrandingCache(coopId = '') {
try {
return String(localStorage.getItem(getMembermanageBrandingCacheKey(coopId)) || '').trim();
} catch (_) {
return '';
}
}

function writeMembermanageBrandingCache(coopName, coopId = '') {
const safeName = String(coopName || '').trim();
if (!safeName) return;
try {
if (coopId) localStorage.setItem(getMembermanageBrandingCacheKey(coopId), safeName);
} catch (_) {}
}

function getMembermanageFallbackCoopName() {
const context = portalPlatformContext;
if (context?.hostname === getMembermanageBrandingHost() &&
    (!currentMemberCoopId || context.coop_id === currentMemberCoopId)) return context.coop_name || '협동조합';
return '협동조합';
}

let currentMemberCoopName = '';

function isMemberPortalAdmin(member) {
return !!(member && member.role === 'admin');
}

function shouldShowModuleEntryToMember(moduleKey, member) {
if (isSiteMemberPortalProfile()) return isCoopRuntimeModuleEnabled(moduleKey);
return isCoopRuntimeModuleEnabled(moduleKey) || isMemberPortalAdmin(member);
}

function setQuickCardButtonState(cardEl, options = {}) {
if (!cardEl) return;
const descEl = cardEl.querySelector('.quick-desc');
const btnEl = cardEl.querySelector('.quick-btn');
if (descEl && typeof options.descText === 'string') {
descEl.textContent = options.descText;
}
if (btnEl) {
if (typeof options.buttonText === 'string') btnEl.textContent = options.buttonText;
if (typeof options.buttonClassName === 'string' && options.buttonClassName.trim()) {
btnEl.className = options.buttonClassName.trim();
}
}
}

async function getCurrentMemberCoopId() {
if (currentMemberCoopId) return currentMemberCoopId;
const actor = curAuth?.id, generation = portalBootGeneration;
try {
const { data, error } = await _supabase.rpc('get_my_coop_id');
if (curAuth?.id !== actor || generation !== portalBootGeneration) return null;
if (error) throw error;
currentMemberCoopId ||= data || null;
return currentMemberCoopId;
} catch (e) {
CoopSafeLog.warn("getCurrentMemberCoopId failed:", e);
return null;
}
}

function scopeMemberTenant(query) {
const safeCoopId = String(currentMemberCoopId || '').trim();
return query.eq('coop_id', safeCoopId || '00000000-0000-0000-0000-000000000000');
}
function withMemberTenantPayload(payload) {
if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
const safeCoopId = String(currentMemberCoopId || '').trim();
if (!safeCoopId) return payload;
return { ...payload, coop_id: safeCoopId };
}

function getRootMemberProfileId() {
const raw = String(rootMemberProfileId || '').trim();
return raw || null;
}

function getActiveMemberProfileId() {
const fromMemory = String(curMem?.id || '').trim();
if (fromMemory) return fromMemory;
const fromSession = String(sessionStorage.getItem('lastActiveProfile') || '').trim();
if (fromSession) return fromSession;
return getRootMemberProfileId();
}

function getPreferredDashboardProfileId() {
return getActiveMemberProfileId() || getRootMemberProfileId() || (curAuth ? curAuth.id : null);
}

function isMemberGroupRecord(member) {
return String(member?.member_type || '').trim() === '단체'
|| String(member?.member_type || '').trim() === 'organization';
} // End of isMemberGroupRecord

function getMemberPreferredDisplayName(member) {
const name = String(member?.name || '').trim();
const preferredName = String(member?.preferred_name || '').trim();
if (!preferredName || isMemberGroupRecord(member)) return name;
return member?.preferred_name_position === 'after'
? `${name} ${preferredName}`.trim()
: `${preferredName} ${name}`.trim();
} // End of getMemberPreferredDisplayName

// Calendar dates only: the access boundary is midnight in Korea, regardless of the device zone.
function getMemberBirthDateFromRecord(member) {
 let day=String(member?.birth_date||'').trim();
 if (!day) {
  const d=String(member?.rrn_display||'').replace(/[^0-9]/g,'');
  if (d.length<7) return null;
  const century='1256'.includes(d[6])?'19':'3478'.includes(d[6])?'20':'18';
  day=century+d.slice(0,2)+'-'+d.slice(2,4)+'-'+d.slice(4,6);
 }
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
 const date=new Date(day+'T00:00:00Z');
 return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day) ? date : null;
}
function guardianEndsAt(member) {
 const birth=getMemberBirthDateFromRecord(member);
 if(!birth || birth.getTime()>Date.now()+9*3600000)return 0;
 return Date.UTC(birth.getUTCFullYear()+19,birth.getUTCMonth(),birth.getUTCDate())-9*3600000;
}
function isMemberMinorRecord(member) {
 return guardianEndsAt(member)>Date.now();
}

// Only managed minors need a deadline. No network call on idle, timeout or resume.
let guardianDeadlineTimer=0;
const guardianDeadlines=new Map();
function clearGuardianDeadlines(){
 clearTimeout(guardianDeadlineTimer);
 guardianDeadlines.clear();
}
function checkGuardianDeadlines(){
 clearTimeout(guardianDeadlineTimer);
 let next=Infinity;
 const now=Date.now();
 for(const [id,end] of guardianDeadlines){
  if(end>now){next=Math.min(next,end);continue;}
  guardianDeadlines.delete(id);
  if(id===getRootMemberProfileId())continue;
  if(id===curMem?.id){
   portalProfileLoadController?.abort();
   window.ContributionCertPreview?.clear({restoreFocus:false});
   invalidatePortalModifyEditor();
   cancelPortalFamilyList(true);
   clearPortalProfileEdits();
   invalidatePortalBootIdentity();
   showPortalRetryState('성인이 된 자녀의 관리 권한이 종료되었습니다. 본인 계정으로 다시 열어 주세요.');
   return;
  }
  for(const el of document.querySelectorAll('[data-managed-subject]')){
   if(el.dataset.managedSubject===id)el.remove();
  }
  if((document.getElementById('profileListMenu')?.childElementCount||0)<2)
   document.getElementById('profileSwitcher')?.classList.add('hidden');
 }
 if(next!==Infinity)guardianDeadlineTimer=setTimeout(checkGuardianDeadlines,Math.min(2147483647,next-now));
}
function trackGuardianDeadlines(profiles){
 clearGuardianDeadlines();
 const root=getRootMemberProfileId();
 for(const profile of [...profiles,curMem]){
  if(!root||!profile?.id||profile.id===root||isMemberGroupRecord(profile))continue;
  guardianDeadlines.set(profile.id,guardianEndsAt(profile));
 }
 checkGuardianDeadlines();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden && guardianDeadlines.size)checkGuardianDeadlines();});
window.addEventListener('pageshow',()=>{if(guardianDeadlines.size)checkGuardianDeadlines();});

function getProfileSwitcherLabel(member) {
if (!member) return '나(개인)';
const rootId = getRootMemberProfileId();
const memberId = String(member.id || '').trim();
const isRoot = rootId && memberId === rootId;
if (isRoot) return '나(개인)';
if (isMemberGroupRecord(member)) return `${member.name || '단체'}(단체)`;
const displayName = getMemberPreferredDisplayName(member);
if (isMemberMinorRecord(member) || String(member.join_category || '') === '가족') return `${displayName || '자녀'}(자녀)`;
return `${displayName || '개인'}(개인)`;
} // End of getProfileSwitcherLabel

function updateCurrentProfileSwitcherLabel(member = curMem) {
const label = document.getElementById('currentProfileName');
if (!label) return;
label.textContent = getProfileSwitcherLabel(member);
} // End of updateCurrentProfileSwitcherLabel

function setProfileDetailsExpanded(expanded) {
const section = document.getElementById('profileDetailsSection');
const label = document.getElementById('profileDetailsToggleLabel');
const icon = document.getElementById('profileDetailsToggleIcon');
if (!section || !label || !icon) return;
const open = !!expanded;
section.classList.toggle('hidden', !open);
label.textContent = open ? '상세 접기' : '상세 보기';
icon.className = open ? 'bi bi-chevron-up' : 'bi bi-chevron-down';
}

function toggleProfileDetails(forceExpanded) {
const section = document.getElementById('profileDetailsSection');
if (!section) return;
const next = typeof forceExpanded === 'boolean'
? forceExpanded
: section.classList.contains('hidden');
setProfileDetailsExpanded(next);
}

async function loadMembermanageBranding(coopId,currentProfileLoad) {
return readMembermanageCoopName(coopId,currentProfileLoad);
}

async function readMembermanageCoopName(coopId,currentProfileLoad) {
if (!coopId) return '';
const tenantCachedName = readMembermanageBrandingCache(coopId);
try {
const { data, error } = await _supabase
.from('ref_company_info')
.select('key,value')
.eq('coop_id', coopId)
.in('key', ['company_name', 'orgName']);
if (!currentProfileLoad()) return '';
if (error) throw error;
const rows = Array.isArray(data) ? data : [];
const infoMap = rows.reduce((acc, row) => {
const key = String(row?.key || '').trim();
if (!key) return acc;
acc[key] = String(row?.value || '').trim();
return acc;
}, {});
const name = String(infoMap.company_name || infoMap.orgName || '').trim();
if (name) return name;
const { data: coopRow, error: coopError } = await _supabase
    .from('coops')
    .select('coop_name')
    .eq('id', coopId)
    .limit(1)
    .maybeSingle();
if (!currentProfileLoad()) return '';
if (coopError) throw coopError;
return String(coopRow?.coop_name || '').trim();
} catch (e) {
if (currentProfileLoad()) CoopSafeLog.warn("loadMembermanageBranding failed:", e);
return tenantCachedName;
}
}

function applyMembermanageHomepagePalette(settings, coopName) {
const normalize = value => String(value || '').replace(/\s+/g, '');
if (!settings || !normalize(coopName) || normalize(settings.coop_name) !== normalize(coopName)) return;
const templates = ['community', 'simple', 'brand', 'editorial', 'campaign', 'sunlit'];
const fallback = settings.runtime_profile === 'site_member' ? 'simple' : 'community';
const template = templates.includes(settings.home_template) ? settings.home_template : fallback;
for (const name of templates) document.body.classList.toggle('home-template-' + name, name === template);
document.body.dataset.memberHomePaletteReady = 'true';
}

function readMemberPortalPlatform() {
if(portalPlatformContext?.coop_name && portalPlatformContext.hostname === getMembermanageBrandingHost())return Promise.resolve(portalPlatformContext);
if(portalPlatformRead)return portalPlatformRead;
const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),4500);
portalPlatformRead=(async()=>{
const {data,error}=await _supabase.rpc('get_public_platform_context').abortSignal(controller.signal);
if(error)throw error;
const context=Array.isArray(data)?data[0]:data;
if(!context?.coop_id || context.hostname !== getMembermanageBrandingHost())return null;
if(!curAuth?.id){
 if(portalPlatformContext?.coop_id&&portalPlatformContext.coop_id!==context.coop_id){portalSignupEntryPath=null;resetPortalLinkState();}
 portalPlatformContext=context;renderPortalProviders();
}
return context;
})().finally(()=>{clearTimeout(timer);portalPlatformRead=null;});
return portalPlatformRead;
}

async function hydrateMembermanagePublicBranding(isCurrent=()=>true) {
if (!_supabase) return currentMemberCoopName;
retryPortalBranding=null;
syncEducationSignupLink();
const retry = () => {
if (!isCurrent()) return;
const again = () => {
if (isCurrent() && retryPortalBranding === again) return hydrateMembermanagePublicBranding(isCurrent);
};
retryPortalBranding=again;
syncEducationSignupLink();
window.CoopBusinessFooter?.unavailable(undefined, again);
};
try {
const context = await readMemberPortalPlatform();
if (!isCurrent()) return currentMemberCoopName;
const coopName = String(context?.coop_name || '').trim();
if (!coopName || context.hostname !== getMembermanageBrandingHost()) { retry(); return currentMemberCoopName; }
currentMemberCoopName = coopName;
applyMembermanageBranding();
const { data: footerSettings, error: footerSettingsError } = await readPortalEntryRpc('get_public_home_settings');
if (!isCurrent()) return currentMemberCoopName;
if (footerSettingsError || !window.CoopBusinessFooter?.matches(footerSettings,context)) {
retry();
return currentMemberCoopName;
}
portalSignupEntryPath=footerSettings?.signup_entry_path==='join'?'/join':'/signup';
syncEducationSignupLink();
applyMembermanageHomepagePalette(footerSettings, coopName);
if (typeof window.applyFooterSiteProfile === 'function') {
window.applyFooterSiteProfile({ ...(footerSettings || {}), coop_name: coopName });
}
return currentMemberCoopName;
} catch (e) {
retry();
CoopSafeLog.warn("hydrateMembermanagePublicBranding failed:", e);
return currentMemberCoopName;
}
}

let portalCapitalRules = null;
function refreshPortalCapitalLimit(warn = false) {
refreshPortalCapitalKorean();
const rules = portalCapitalRules, hint = document.getElementById('extraCapitalLimitHint');
const input = document.getElementById('exAmount');
if (!rules || !hint || !input) return;
const existing = Math.max(Number(curMem?.total_capital || 0),0), amount = portalContributionAmount(input);
const maximum = CoopMemberCapital.maximum(rules,existing);
const exceeded = maximum !== null && amount > maximum;
if (warn && exceeded) {
input.value = maximum > 0 ? maximum.toLocaleString('ko-KR') : '';
refreshPortalCapitalKorean();
hint.textContent = CoopMemberCapital.limitGuidance(rules,existing,true);
hint.classList.remove('text-danger');
showModal(`최대 ${maximum.toLocaleString()}원까지만 가능합니다.`);
return;
}
hint.textContent = exceeded ? CoopMemberCapital.limitWarning(rules,existing,true) : CoopMemberCapital.limitGuidance(rules,existing,true);
hint.classList.toggle('text-danger',!!exceeded);
}
function refreshPortalCapitalKorean() {
for (const [id, outputId] of [['exAmount','extraCapitalKorean'],['redAmount','reductionCapitalKorean']]) {
const field = document.getElementById(id), output = document.getElementById(outputId);
if (!field || !output) continue;
const reading = (field.validity.valid && /^\d[\d,]*$/.test(field.value))
  ? window.ERPNumberInput?.wonInKorean(field.value) ?? ''
  : '';
if (output.textContent !== reading) output.textContent = reading;
}
}
document.addEventListener('input', event => {
if (!event.isComposing&&(event.target?.id === 'exAmount' || event.target?.id === 'redAmount')) refreshPortalCapitalKorean();
});
document.addEventListener('compositionend',event=>{
if(event.target?.id==='exAmount'||event.target?.id==='redAmount')refreshPortalCapitalKorean();
});
async function loadMemberCapitalRules() {
// Only the read is bounded/cancelled. Application writers and their locks are separate.
const context = () => JSON.stringify([String(curAuth?.id || ''),String(currentMemberCoopId || ''),String(curMem?.id || ''),
    portalProfileLoadRevision,portalDirectRevision,portalApplicationGeneration,window.MemberPortalPurposeController?.getSelected() || '']);
const key = context(), previous = loadMemberCapitalRules.read;
if (previous?.key === key && !previous.cancelled) return previous.promise;
previous?.cancel();
const cancelledError = () => Object.assign(new Error('CAPITAL_READ_CANCELLED'),{code:'CAPITAL_READ_CANCELLED'});
const run = {key,controller:new AbortController(),cancelled:false,promise:null,cancel:null};
let cancelRead;
const cancelled = new Promise(resolve => {cancelRead = () => resolve(null);});
run.cancel = () => {
if (run.cancelled) return;
run.cancelled = true;
cancelRead();run.controller.abort();
if (loadMemberCapitalRules.read === run) loadMemberCapitalRules.read = null;
};
loadMemberCapitalRules.read = run;
loadMemberCapitalRules.cancel = () => {loadMemberCapitalRules.read?.cancel();portalCapitalRules = null;};
const current = () => loadMemberCapitalRules.read === run && !run.cancelled && key === context();
run.promise = Promise.resolve().then(async () => {
let timer;
try {
if (!current()) throw cancelledError();
const query = _supabase.rpc('get_member_capital_rules');
const result = await Promise.race([
typeof query.abortSignal === 'function' ? query.abortSignal(run.controller.signal) : query,
new Promise((_,reject) => {timer = setTimeout(() => {
reject(Object.assign(new Error('CAPITAL_READ_TIMEOUT'),{code:'CAPITAL_READ_TIMEOUT'}));run.controller.abort();
},15000);}),cancelled
]);
if (!current()) throw cancelledError();
if (result.error) throw Object.assign(new Error('CAPITAL_READ_FAILED'),{code:result.error.code,status:result.status || result.error.status});
const rules = CoopMemberCapital.normalize(result.data);
portalCapitalRules = rules;
document.getElementById('childCapitalHint').textContent = [CoopMemberCapital.guidance(rules),CoopMemberCapital.limitGuidance(rules)].filter(Boolean).join(' ');
refreshPortalCapitalLimit();
document.getElementById('capitalReductionHint').textContent = `최소 ${rules.minimum.toLocaleString()}원 이상의 출자금은 유지해야 합니다.`;
CoopMemberCapital.applyInput(document.getElementById('newFamCapital'), rules);
CoopMemberCapital.applyInput(document.getElementById('formerRejoinAmount'), rules);
CoopMemberCapital.applyInput(document.getElementById('exAmount'), rules, false);
CoopMemberCapital.applyInput(document.getElementById('redAmount'), rules, false);
return rules;
} finally {
clearTimeout(timer);
if (loadMemberCapitalRules.read === run) loadMemberCapitalRules.read = null;
}
});
return run.promise;
}

function applyMembermanageBranding() {
const coopName = String(currentMemberCoopName || '').trim() || getMembermanageFallbackCoopName();
const pageTitle = coopName ? `내 정보 보기 - ${coopName}` : '내 정보 보기';
window.__PUBLIC_SITE_COOP_NAME__ = coopName;
document.title = pageTitle;
const headerCoopLink = document.getElementById('headerCoopLink');
if (headerCoopLink) headerCoopLink.textContent = coopName || '협동조합';
const qr = document.getElementById('educationQrEntryMeta');
if (qr && document.getElementById('educationQrEntryTitle')?.textContent === '모두의 인문학 연동 교육')
 qr.textContent = coopName + ' 조합원 정보를 확인하면 같은 교육의 출석이 한 번 기록됩니다.';
if (typeof window.applyFooterCoopName === 'function') {
window.applyFooterCoopName(coopName);
}
}

applyMembermanageBranding();

const VOTE_PHASE_PRIORITY = Object.freeze({
OPEN: 1,
NOMINATION: 2,
READY: 3,
PAUSED: 3,
CLOSED: 4,
PUBLISHED: 5,
ENDED: 6
});

const ELECTION_RESULT_PUBLIC_WINDOW_DAYS = 14;

function toValidDate(value) {
if (!value) return null;
const d = new Date(value);
return Number.isNaN(d.getTime()) ? null : d;
}

function getEffectiveVoteEndAt(election) {
if (!election) return null;
return election.actual_closed_at || election.vote_end_at || election.end_at || null;
}

function getElectionResultPublicDeadline(election) {
const closedAt = toValidDate(getEffectiveVoteEndAt(election));
if (!closedAt) return null;
return new Date(closedAt.getTime() + (ELECTION_RESULT_PUBLIC_WINDOW_DAYS * 24 * 60 * 60 * 1000));
}

function isElectionResultPubliclyVisible(election, now = new Date()) {
const deadline = getElectionResultPublicDeadline(election);
const current = now instanceof Date ? now : new Date(now);
if (!deadline || Number.isNaN(current.getTime())) return false;
return current.getTime() <= deadline.getTime();
}

function isUncontestedClosedElection(election) {
if (!election || !election.actual_closed_at) return false;
const closedAt = toValidDate(election.actual_closed_at);
const voteStart = toValidDate(election.vote_start_at || election.start_at);
if (!closedAt || !voteStart) return false;
return closedAt.getTime() <= voteStart.getTime();
}

function deriveElectionPhase(election, now = new Date()) {
const status = String(election?.status || '').toUpperCase();
const candStart = toValidDate(election?.candidacy_start_at);
const candEnd = toValidDate(election?.candidacy_end_at);
const voteStart = toValidDate(election?.vote_start_at || election?.start_at);
const voteEnd = toValidDate(getEffectiveVoteEndAt(election));

if (status === 'PUBLISHED' || status === 'ENDED') {
return isElectionResultPubliclyVisible(election, now) ? 'PUBLISHED' : 'ENDED';
}
if (status === 'CLOSED') return 'CLOSED';
if (status === 'OPEN') return 'OPEN';
if (status === 'NOMINATION') return 'NOMINATION';
if (status === 'PAUSED') {
if (voteStart && voteEnd && now >= voteStart && now <= voteEnd) return 'PAUSED';
return 'READY';
}
if (status === 'READY') return 'READY';
if (candStart && candEnd && now >= candStart && now <= candEnd) return 'NOMINATION';
if (voteStart && voteEnd && now >= voteStart && now <= voteEnd) return 'OPEN';
if (voteEnd && now > voteEnd) return 'CLOSED';
return 'READY';
}

function pickPrimaryElection(elections) {
if (!Array.isArray(elections) || elections.length === 0) return null;
const now = new Date();
const scored = elections.map(el => {
const phase = deriveElectionPhase(el, now);
const priority = VOTE_PHASE_PRIORITY[phase] || 99;
const refDate = toValidDate(
phase === 'NOMINATION' ? (el.candidacy_end_at || el.candidacy_start_at) : (getEffectiveVoteEndAt(el) || el.vote_start_at || el.start_at)
) || toValidDate(el.created_at) || new Date(0);
return { ...el, _phase: phase, _priority: priority, _refDate: refDate };
});

scored.sort((a, b) => {
if (a._priority !== b._priority) return a._priority - b._priority;
return b._refDate.getTime() - a._refDate.getTime();
});
return scored[0];
}

const MEMBER_PREFERENCE_POLL_PHASE_PRIORITY = Object.freeze({
OPEN: 0,
READY: 1,
CLOSED: 2,
SETTLED: 3
});

function getPreferencePollPhasePriority(phase) {
const key = String(phase || '').toUpperCase();
return Object.prototype.hasOwnProperty.call(MEMBER_PREFERENCE_POLL_PHASE_PRIORITY, key)
? MEMBER_PREFERENCE_POLL_PHASE_PRIORITY[key]
: 99;
}

function pickPrimaryPreferencePoll(rows) {
if (!Array.isArray(rows) || rows.length === 0) return null;
const normalized = rows.map((row) => ({
...row,
_phase: String(row?.phase || '').toUpperCase(),
_priority: getPreferencePollPhasePriority(row?.phase),
_refDate: toValidDate(row?.start_at || row?.end_at || row?.submitted_at) || new Date(0)
}));
normalized.sort((a, b) => {
if (a._priority !== b._priority) return a._priority - b._priority;
return b._refDate.getTime() - a._refDate.getTime();
});
return normalized[0];
}

async function listMemberPreferencePolls(memberUuid) {
if (!memberUuid) return [];
const { data, error } = await _supabase.rpc('preference_list_portal_polls', { p_member_uuid: memberUuid });
return !error && Array.isArray(data) ? data : null;
}

function hasPendingPreferencePollTasks(rows = []) {
return (Array.isArray(rows) ? rows : []).some((row) => {
const phase = String(row?.phase || '').toUpperCase();
return phase === 'OPEN' && !row?.is_submitted;
});
}

function portalElectionRound(election) {
const round = Number(election?.current_round ?? 1);
return Number.isInteger(round) && round > 0 ? round : null;
}

async function fetchElectionTurnoutStats(electionId, round) {
if (!electionId) return null;
try {
const [totalRes, votedRes] = await Promise.all([
scopeMemberTenant(_supabase.from('election_voters').select('*', { count: 'exact', head: true })).eq('election_id', electionId),
scopeMemberTenant(_supabase.from('vote_logs').select('*', { count: 'exact', head: true })).eq('election_id', electionId).eq('round', round)
]);
if (totalRes.error || votedRes.error) return null;
const total = totalRes.count, voted = votedRes.count;
if (!Number.isInteger(total) || !Number.isInteger(voted) || total < 1 || voted < 0 || voted > total) return null;
const percent = ((voted / total) * 100).toFixed(1);
return { total, voted, percent };
} catch (e) {
return null;
}
}

const MEMBER_DISTRICT_VOTE_STATE = Object.freeze({
BINARY: 'BINARY',
CONTESTED: 'CONTESTED',
UNCONTESTED: 'UNCONTESTED',
NO_CANDIDATE: 'NO_CANDIDATE'
});

function normalizeMemberVoteQuota(value) {
const parsed = Number(value);
if (!Number.isFinite(parsed) || parsed < 1) return 1;
return Math.floor(parsed);
}

function classifyMemberDistrictVoteState(voteType, candidateCount, quota) {
const type = String(voteType || '').toUpperCase();
if (type === 'BINARY') return MEMBER_DISTRICT_VOTE_STATE.BINARY;
if (!Number(candidateCount) || Number(candidateCount) <= 0) return MEMBER_DISTRICT_VOTE_STATE.NO_CANDIDATE;
if (Number(candidateCount) <= normalizeMemberVoteQuota(quota)) return MEMBER_DISTRICT_VOTE_STATE.UNCONTESTED;
return MEMBER_DISTRICT_VOTE_STATE.CONTESTED;
}

function isMemberDistrictVotingRequired(state) {
return state === MEMBER_DISTRICT_VOTE_STATE.BINARY || state === MEMBER_DISTRICT_VOTE_STATE.CONTESTED;
}

async function getElectionDistrictActionSummary(electionId, districtIds = []) {
if (!electionId || !Array.isArray(districtIds) || districtIds.length === 0) {
return {
actionableSet: new Set(),
binaryCount: 0,
contestedCount: 0,
uncontestedCount: 0,
noCandidateCount: 0
};
}

const uniqueDistrictIds = Array.from(new Set(districtIds.filter(Boolean)));
if (uniqueDistrictIds.length === 0) {
return {
actionableSet: new Set(),
binaryCount: 0,
contestedCount: 0,
uncontestedCount: 0,
noCandidateCount: 0
};
}

try {
const [distRes, candRes] = await Promise.all([
scopeMemberTenant(_supabase
.from('districts')
.select('id, vote_type, quota'))
.eq('election_id', electionId)
.in('id', uniqueDistrictIds),
scopeMemberTenant(_supabase
.from('candidates')
.select('district_id'))
.eq('election_id', electionId)
.eq('status', 'APPROVED')
.in('district_id', uniqueDistrictIds)
]);

if (distRes.error || candRes.error || !Array.isArray(distRes.data) || !Array.isArray(candRes.data)) return null;
const found = new Set(distRes.data.map(row => row.id));
if (!uniqueDistrictIds.every(id => found.has(id))) return null;

const candidateCountMap = new Map();
(candRes.data || []).forEach((row) => {
const districtId = row?.district_id;
if (!districtId) return;
candidateCountMap.set(districtId, (candidateCountMap.get(districtId) || 0) + 1);
});

const summary = {
actionableSet: new Set(),
binaryCount: 0,
contestedCount: 0,
uncontestedCount: 0,
noCandidateCount: 0
};

(distRes.data || []).forEach((dist) => {
const count = candidateCountMap.get(dist.id) || 0;
const state = classifyMemberDistrictVoteState(dist.vote_type, count, dist.quota);
if (state === MEMBER_DISTRICT_VOTE_STATE.BINARY) summary.binaryCount += 1;
else if (state === MEMBER_DISTRICT_VOTE_STATE.CONTESTED) summary.contestedCount += 1;
else if (state === MEMBER_DISTRICT_VOTE_STATE.UNCONTESTED) summary.uncontestedCount += 1;
else if (state === MEMBER_DISTRICT_VOTE_STATE.NO_CANDIDATE) summary.noCandidateCount += 1;
if (isMemberDistrictVotingRequired(state)) summary.actionableSet.add(dist.id);
});

return summary;
} catch (e) {
return null;
}
}

async function getMyVoteProgress(memberUuid, electionId, round) {
if (!memberUuid || !electionId || !round) return null;
try {
const { data: assigned, error: assErr } = await scopeMemberTenant(_supabase
.from('election_voters')
.select('district_id'))
.eq('member_uuid', memberUuid)
.eq('election_id', electionId);

if (assErr || !Array.isArray(assigned) || assigned.some(row => !row?.district_id)) return null;
if (assigned.length === 0) return { eligible: false, assigned: 0, voted: 0, pending: 0 };

const districtIds = Array.from(new Set(
assigned.map(row => row.district_id).filter(Boolean)
));
const districtSummary = await getElectionDistrictActionSummary(electionId, districtIds);
if (!districtSummary) return null;

const actionableDistrictIds = districtIds.filter((districtId) => districtSummary.actionableSet.has(districtId));
if (actionableDistrictIds.length === 0) {
return {
eligible: false,
assigned: 0,
voted: 0,
pending: 0,
actionableAssigned: 0,
totalAssigned: districtIds.length,
uncontestedCount: districtSummary.uncontestedCount,
noCandidateCount: districtSummary.noCandidateCount
};
}

const { data: votedRows, error: votedErr } = await scopeMemberTenant(_supabase
.from('vote_logs')
.select('district_id'))
.eq('member_uuid', memberUuid)
.eq('election_id', electionId)
.eq('round', round)
.in('district_id', actionableDistrictIds);

if (votedErr || !Array.isArray(votedRows)) return null;

const votedSet = new Set((votedRows || []).map(row => row.district_id).filter(Boolean));
const assignedCount = actionableDistrictIds.length;
const votedCount = votedSet.size;
const pendingCount = Math.max(0, assignedCount - votedCount);
return {
eligible: true,
assigned: assignedCount,
voted: votedCount,
pending: pendingCount,
actionableAssigned: assignedCount,
totalAssigned: districtIds.length,
uncontestedCount: districtSummary.uncontestedCount,
noCandidateCount: districtSummary.noCandidateCount
};
} catch (e) {
return null;
}
}

function buildPhaseBadgeText(phase) {
switch (phase) {
case 'NOMINATION': return '후보 등록중';
case 'READY': return '투표 대기';
case 'PAUSED': return '투표 일시정지';
case 'OPEN': return '투표 진행중';
case 'CLOSED': return '집계 중';
case 'PUBLISHED': return '결과 공개';
case 'ENDED': return '종료';
default: return '선거 진행';
}
}

function setVoteQuickCardContent(config = {}) {
const titleEl = document.getElementById('quickVoteElectionTitle');
const stageEl = document.getElementById('quickVoteStage');
const descEl = document.getElementById('quickVoteDesc');
const metaEl = document.getElementById('quickVoteMeta');
const btnEl = document.getElementById('quickVoteBtn');

if (titleEl) {
if (config.electionTitle) {
titleEl.textContent = config.electionTitle;
titleEl.classList.remove('hidden');
} else {
titleEl.textContent = '';
titleEl.classList.add('hidden');
}
}

if (stageEl) {
if (config.stageText) {
stageEl.textContent = config.stageText;
stageEl.classList.remove('hidden');
} else {
stageEl.classList.add('hidden');
}
}

if (descEl) {
const hasDescText = typeof config.descText === 'string';
const descText = hasDescText ? config.descText : '선거 진행 상황을 확인하세요';
descEl.textContent = descText;
descEl.classList.toggle('hidden', !descText.trim());
}

if (metaEl) {
const lines = Array.isArray(config.metaLines) ? config.metaLines.filter(Boolean) : [];
if (lines.length > 0) {
metaEl.innerHTML = '';
lines.forEach(line => {
const lineEl = document.createElement('div');
lineEl.textContent = line;
metaEl.appendChild(lineEl);
});
metaEl.classList.remove('hidden');
} else {
metaEl.innerHTML = '';
metaEl.classList.add('hidden');
}
}

if (btnEl) {
const btnType = config.buttonType || 'primary';
btnEl.className = `quick-btn btn btn-${btnType}`;
btnEl.textContent = config.buttonLabel || '투표소 입장';
}

quickVoteActionUrl = config.actionUrl || 'vote/index.html?portal=1';
}

async function readCoopRuntimeModules(coopId = currentMemberCoopId) {
try {
const { data, error } = await _supabase.rpc('get_my_erp_runtime');
if (error) throw error;
if (coopId && data?.coop_id && String(data.coop_id) !== String(coopId)) return null;
return data && typeof data === 'object' ? data : {};
} catch (e) {
CoopSafeLog.warn("readCoopRuntimeModules failed:", e);
return null;
}
}

function isSiteMemberPortalProfile() {
return coopRuntimeProfile === 'site_member';
}
function canViewMemberDividends() {
return !isSiteMemberPortalProfile() && window.CoopRules?.policy(coopRuntimeFormalName).dividends===true;
}

function applyMemberPortalRuntimeUi() {
const siteMemberProfile = isSiteMemberPortalProfile();
const profileBankLabel = document.getElementById('profileBankLabel');
if (profileBankLabel) profileBankLabel.textContent = curMem?.member_type === '단체' ? '단체 명의 계좌' : '본인 계좌';
const childBankLabel = document.getElementById('childBankLabel');
if (childBankLabel) {
childBankLabel.innerHTML = '<i class="bi bi-bank me-1"></i>자녀 계좌 정보 (미성년 자녀 본인 명의)';
}
const certificateTitle = document.getElementById('memberContributionCertificateTitle');
if (certificateTitle) certificateTitle.textContent = siteMemberProfile ? '출자증서' : '출자 증명서';
['memberBadgeCollectionCard', 'memberFamilyAccountCard', 'hallOfFameCard', 'memberFreeBoardCard'].forEach((id) => {
const element = document.getElementById(id);
if (element) element.classList.toggle('hidden', siteMemberProfile);
});
if (siteMemberProfile) document.getElementById('profileSwitcher')?.classList.add('hidden');
const partnerMenu = document.getElementById('menuBtnPartner');
if (partnerMenu && siteMemberProfile) partnerMenu.classList.add('hidden');
document.querySelectorAll('.social-link-state').forEach((element) => {
element.classList.toggle('hidden', siteMemberProfile);
});
['quickParticipationCard', 'quizPilotCard'].forEach((id) => {
const card = document.getElementById(id);
if (!card) return;
card.classList.toggle('hidden', siteMemberProfile);
if (card.parentElement) card.parentElement.classList.toggle('hidden', siteMemberProfile);
});
syncSocialLinkButtons();
updateQuickLinksLayout();
}

function isCoopRuntimeModuleEnabled(moduleKey) {
const key = String(moduleKey || '').trim();
if (!key) return true;
if (!coopRuntimeModules || typeof coopRuntimeModules !== 'object') return true;
if (!(key in coopRuntimeModules)) return true;
return coopRuntimeModules[key] !== false;
}

// [수정] 선거 버튼 노출 여부 결정 함수 (DB 구조 반영)
async function checkElectionVisibility(member, myRoles, currentProfileLoad) {
const voteCard = document.getElementById('quickVoteCard');
const voteBadge = document.getElementById('voteTodoBadge');
if (!voteCard || !currentProfileLoad()) return;
const setQuickCardVisible = (cardEl, visible) => {
    if (!cardEl) return;
    const wrapper = cardEl.parentElement;
    if (wrapper) wrapper.classList.toggle('hidden', !visible);
    cardEl.classList.toggle('hidden', !visible);
    updateQuickLinksLayout();
};

if (isSiteMemberPortalProfile()) {
setQuickCardVisible(voteCard, false);
setQuickCardTodoState(voteCard, voteBadge, false);
return;
}

const portalUrl = 'vote/index.html?portal=1';
const isAdmin = isMemberPortalAdmin(member);
const isCommittee = myRoles && myRoles.includes('election_comm');
const isPrivileged = !!(isAdmin || isCommittee);
const memberUuid = member && member.id ? member.id : null;

if (!isCoopRuntimeModuleEnabled('vote')) {
if (isAdmin) {
setQuickCardVisible(voteCard, true);
setQuickCardTodoState(voteCard, voteBadge, false);
setVoteQuickCardContent({
  electionTitle: '',
  stageText: '모듈 비활성',
  descText: '현재 조합에서 선거/투표 모듈이 꺼져 있습니다.',
  metaLines: ['ERP 모듈 설정에서 선거/투표 사용 여부를 확인하세요.'],
  buttonLabel: '모듈 상태 확인',
  actionUrl: portalUrl,
  buttonType: 'secondary'
});
} else {
setQuickCardVisible(voteCard, false);
setQuickCardTodoState(voteCard, voteBadge, false);
}
return;
}

setQuickCardVisible(voteCard, false);
setQuickCardTodoState(voteCard, voteBadge, false);
const targetStatuses = ['NOMINATION', 'READY', 'OPEN', 'PAUSED', 'CLOSED', 'PUBLISHED', 'ENDED'];
const [electionResult, pollResult] = await Promise.allSettled([
scopeMemberTenant(_supabase
.rpc('list_timed_elections', {}, !isPrivileged && memberUuid ? {count:'exact'} : {})
.select('id, title, status, current_round, candidacy_start_at, candidacy_end_at, vote_start_at, vote_end_at, actual_closed_at, start_at, end_at, created_at'))
.in('status', targetStatuses),
listMemberPreferencePolls(memberUuid)
]);
if (!currentProfileLoad()) return;

const electionRes = electionResult.value, preferencePolls = pollResult.value;
const electionFailed = !!electionRes?.error || !Array.isArray(electionRes?.data)
    || (electionRes.count != null && electionRes.count !== electionRes.data.length);
const elections = electionFailed ? [] : electionRes.data;

const now = new Date();
// Share only the complete, tenant-scoped response for this profile render.
// A capped result or missing count still needs the narrower OPEN query.
const openRows = !electionRes?.error && electionRes?.count === elections.length
    ? elections.filter(row => row.status === 'OPEN') : null;
const visibleElections = elections.filter((el) => {
const status = String(el?.status || '').toUpperCase();
if (isPrivileged) return true;
if (status === 'PUBLISHED' || status === 'ENDED') {
return isElectionResultPubliclyVisible(el, now);
}
return true;
});

const visiblePreferencePolls = (Array.isArray(preferencePolls) ? preferencePolls : []).filter((row) => {
const phase = String(row?.phase || '').toUpperCase();
return ['OPEN', 'READY', 'CLOSED', 'SETTLED'].includes(phase);
});

if (electionFailed || !Array.isArray(preferencePolls)) {
// Keep access to both lists, never invent a count or a task from a failed read.
const pending = !isPrivileged && (hasPendingPreferencePollTasks(visiblePreferencePolls)
    || (visibleElections.some(row => row.status === 'OPEN') && await hasPendingVoteTasks(memberUuid, openRows)));
if (!currentProfileLoad()) return;
const missing = electionFailed ? (!Array.isArray(preferencePolls) ? '선거·선호도 투표' : '선거') : '선호도 투표';
setVoteQuickCardContent({
  stageText: '조회 실패',
  descText: missing + ' 목록을 불러오지 못했습니다.',
  metaLines: [...visibleElections, ...visiblePreferencePolls].slice(0, 1).map(row => row.title),
  buttonLabel: '포털 열기',
  actionUrl: portalUrl
});
setQuickCardVisible(voteCard, true);
setQuickCardTodoState(voteCard, voteBadge, !!pending);
return;
}

if (visibleElections.length === 0 && visiblePreferencePolls.length === 0) {
setQuickCardVisible(voteCard, false);
setQuickCardTodoState(voteCard, voteBadge, false);
setVoteQuickCardContent({
stageText: '',
descText: '선거와 선호도 투표 진행 상황을 확인하세요',
metaLines: [],
buttonLabel: '포털 열기',
actionUrl: portalUrl,
buttonType: 'primary'
});
return;
}

const showProgressFailure = (url, pendingPoll = false, electionTitle = '') => {
setVoteQuickCardContent({
  electionTitle,
  stageText: '조회 실패',
  descText: '내 선거 참여 현황을 불러오지 못했습니다.',
  buttonLabel: url === portalUrl ? '포털 열기' : '투표 현황 보기',
  actionUrl: url
});
setQuickCardVisible(voteCard, true);
setQuickCardTodoState(voteCard, voteBadge, pendingPoll);
};

if (visibleElections.length > 0 && visiblePreferencePolls.length > 0) {
const primaryElection = pickPrimaryElection(visibleElections);
const primaryPoll = pickPrimaryPreferencePoll(visiblePreferencePolls);
const hasPendingVote = (!isPrivileged && memberUuid) ? await hasPendingVoteTasks(memberUuid, openRows) : false;
if (!currentProfileLoad()) return;
const hasPendingPoll = !isPrivileged && hasPendingPreferencePollTasks(visiblePreferencePolls);
if (hasPendingVote === null) return showProgressFailure(portalUrl, hasPendingPoll);
const metaLines = [`선거 ${visibleElections.length}건`, `선호도 투표 ${visiblePreferencePolls.length}건`];
if (primaryElection?.title) metaLines.push(`대표 선거: ${primaryElection.title}`);
if (primaryPoll?.title) metaLines.push(`대표 투표: ${primaryPoll.title}`);
setQuickCardVisible(voteCard, true);
setQuickCardTodoState(voteCard, voteBadge, !!(hasPendingVote || hasPendingPoll));
setVoteQuickCardContent({
  electionTitle: '',
  stageText: '선거/투표 선택',
  descText: '현재 선거와 선호도 투표가 함께 열려 있습니다. 포털에서 원하는 항목을 선택하세요.',
  metaLines,
  buttonLabel: '포털 열기',
  actionUrl: portalUrl,
  buttonType: 'primary'
});
return;
}

if (visibleElections.length === 0 && visiblePreferencePolls.length > 0) {
const primaryPoll = pickPrimaryPreferencePoll(visiblePreferencePolls);
if (!primaryPoll) {
setQuickCardVisible(voteCard, false);
setQuickCardTodoState(voteCard, voteBadge, false);
return;
}
const pollCount = visiblePreferencePolls.length;
const isMultiPoll = pollCount > 1;
const phase = String(primaryPoll._phase || primaryPoll.phase || '').toUpperCase();
const metaLines = [`선호도 투표 ${pollCount}건`];
if (primaryPoll.start_at || primaryPoll.end_at) {
metaLines.push(`기간: ${formatMemberKstDateTime(primaryPoll.start_at)} ~ ${formatMemberKstDateTime(primaryPoll.end_at)}`);
}
metaLines.push(`선택 규칙: 최소 ${Number(primaryPoll.min_choices || 1)}개 / 최대 ${Number(primaryPoll.max_choices || 1)}개`);
const pollActionUrl = isMultiPoll ? portalUrl : `vote/poll_vote.html?id=${primaryPoll.poll_id}`;
const hasPendingPoll = !isPrivileged && hasPendingPreferencePollTasks(visiblePreferencePolls);
setQuickCardVisible(voteCard, true);
setQuickCardTodoState(voteCard, voteBadge, hasPendingPoll);

if (isMultiPoll) {
setVoteQuickCardContent({
  electionTitle: '',
  stageText: '선호도 투표 선택',
  descText: '현재 참여 가능한 선호도 투표가 여러 건입니다. 포털에서 원하는 투표를 선택하세요.',
  metaLines,
  buttonLabel: '포털 열기',
  actionUrl: portalUrl,
  buttonType: 'primary'
});
return;
}

if (phase === 'READY') {
setVoteQuickCardContent({
  electionTitle: primaryPoll.title || '',
  stageText: '투표 시작 전',
  descText: '정해진 시작 시각이 되면 자동으로 열립니다.',
  metaLines,
  buttonLabel: '내용 확인',
  actionUrl: pollActionUrl,
  buttonType: 'info'
});
return;
}

if (phase === 'OPEN') {
setVoteQuickCardContent({
  electionTitle: primaryPoll.title || '',
  stageText: primaryPoll.is_submitted ? '참여 완료' : '참여 필요',
  descText: primaryPoll.is_submitted
    ? '이미 제출한 내용이 있습니다. 기간 안에는 다시 수정 제출할 수 있습니다.'
    : '지금 참여할 수 있습니다. 원하는 옵션을 고른 뒤 제출하세요.',
  metaLines,
  buttonLabel: primaryPoll.is_submitted ? '선택 수정하기' : '투표 참여하기',
  actionUrl: pollActionUrl,
  buttonType: primaryPoll.is_submitted ? 'secondary' : 'success'
});
return;
}

setVoteQuickCardContent({
  electionTitle: primaryPoll.title || '',
  stageText: '투표 종료',
  descText: '투표가 종료되었습니다. 결과는 관리자만 확인할 수 있습니다.',
  metaLines,
  buttonLabel: primaryPoll.is_submitted ? '내 제출 보기' : '상세 보기',
  actionUrl: pollActionUrl,
  buttonType: 'secondary'
});
return;
}

const targetElection = pickPrimaryElection(visibleElections);
if (!targetElection) {
setQuickCardVisible(voteCard, false);
setQuickCardTodoState(voteCard, voteBadge, false);
return;
}

const electionCount = visibleElections.length;
const isMultiElection = electionCount > 1;
const phase = targetElection._phase || deriveElectionPhase(targetElection, now);
const electionId = targetElection.id;
const singleElectionUrl = electionId ? `vote/vote_login.html?id=${electionId}` : portalUrl;
const listUrl = portalUrl;
const voteActionUrl = isMultiElection ? listUrl : singleElectionUrl;

// For one open election the badge and the card use exactly the same
// assignment, district and vote-log data. Keep multi-election checks separate.
const singleOpen = !isMultiElection && phase === 'OPEN';
const round = portalElectionRound(targetElection);
const myProgress = singleOpen ? await getMyVoteProgress(memberUuid, electionId, round) : null;
if (!currentProfileLoad()) return;
if (singleOpen && !myProgress) return showProgressFailure(voteActionUrl, false, targetElection.title);
if (!isPrivileged && memberUuid) {
const hasPendingVote = singleOpen && openRows?.length === 1 && openRows[0].id === electionId
    ? !!(myProgress?.eligible && myProgress.pending > 0)
    : await hasPendingVoteTasks(memberUuid, openRows);
if (!currentProfileLoad()) return;
if (hasPendingVote === null) return showProgressFailure(portalUrl);
setQuickCardTodoState(voteCard, voteBadge, hasPendingVote);
} else {
setQuickCardTodoState(voteCard, voteBadge, false);
}

if (isMultiElection) {
setQuickCardVisible(voteCard, true);
const multiMetaLines = [`현재 대상 선거 ${electionCount}건`];
if (targetElection.title) multiMetaLines.push(`대표 선거: ${targetElection.title}`);
setVoteQuickCardContent({
  electionTitle: '',
  stageText: '선거 선택',
  descText: '선거가 2개 이상입니다. 포털에서 원하는 선거 카드를 선택하세요.',
  metaLines: multiMetaLines,
  buttonLabel: '포털 열기',
  actionUrl: listUrl,
  buttonType: 'primary'
});
return;
}

const turnout = singleOpen && myProgress.actionableAssigned > 0
    ? await fetchElectionTurnoutStats(electionId, round) : null;
if (!currentProfileLoad()) return;
setQuickCardVisible(voteCard, true);
const metaLines = [];

const voteStart = toValidDate(targetElection.vote_start_at || targetElection.start_at);
const voteEnd = toValidDate(getEffectiveVoteEndAt(targetElection));
const candEnd = toValidDate(targetElection.candidacy_end_at);
const isUncontestedClosed = isUncontestedClosedElection(targetElection);

if (phase === 'NOMINATION') {
if (candEnd) metaLines.push(`등록 마감: ${formatMemberKstDateTime(candEnd)}`);
setVoteQuickCardContent({
  electionTitle: targetElection.title || '',
  stageText: buildPhaseBadgeText(phase),
  descText: '',
  metaLines,
  buttonLabel: '후보 등록하기',
  actionUrl: voteActionUrl,
  buttonType: 'primary'
});
return;
}

if (phase === 'READY' || phase === 'PAUSED') {
if (voteStart) metaLines.push(`투표 시작: ${formatMemberKstDateTime(voteStart)}`);
setVoteQuickCardContent({
  electionTitle: targetElection.title || '',
  stageText: buildPhaseBadgeText(phase),
  descText: '후보자 정보를 확인하고 투표를 준비하세요.',
  metaLines,
  buttonLabel: '후보자 확인하기',
  actionUrl: voteActionUrl,
  buttonType: 'info'
});
return;
}

if (phase === 'OPEN') {
const hasActionable = myProgress.actionableAssigned > 0;
const hasPending = myProgress.eligible && myProgress.pending > 0;
if (hasActionable && turnout) metaLines.push(`투표율 ${turnout.percent}% (${turnout.voted}/${turnout.total}명)`);
if (myProgress.eligible) {
metaLines.push(`내 상태: ${hasPending ? '미투표' : '투표 완료'} (${myProgress.voted}/${myProgress.assigned})`);
} else if (!hasActionable) {
if (myProgress.uncontestedCount > 0 || myProgress.noCandidateCount > 0) {
metaLines.push(`내 선거구: 무투표 ${myProgress.uncontestedCount || 0}개 / 후보 미등록 ${myProgress.noCandidateCount || 0}개`);
} else {
metaLines.push('내 선거구: 투표 대상 없음');
}
}
if (voteEnd) {
if (isUncontestedClosed) metaLines.push(`무투표 당선 확정일: ${formatMemberKstDateTime(voteEnd)}`);
else metaLines.push(`투표 마감: ${formatMemberKstDateTime(voteEnd)}`);
}
const openDesc = hasActionable
? '투표가 진행 중입니다.'
: myProgress.totalAssigned ? '내 선거구는 무투표/후보미등록으로 별도 투표가 필요하지 않습니다.' : '배정된 선거구가 없습니다.';
setVoteQuickCardContent({
  electionTitle: targetElection.title || '',
  stageText: buildPhaseBadgeText(phase),
  descText: openDesc,
  metaLines,
  buttonLabel: hasActionable ? (hasPending ? '투표 참여하기' : '투표 현황 보기') : '후보자/현황 보기',
  actionUrl: voteActionUrl,
  buttonType: hasActionable ? 'success' : 'secondary'
});
return;
}

if (phase === 'CLOSED') {
if (voteEnd) {
if (isUncontestedClosed) metaLines.push(`무투표 당선 확정일: ${formatMemberKstDateTime(voteEnd)}`);
else metaLines.push(`투표 마감: ${formatMemberKstDateTime(voteEnd)}`);
}
setVoteQuickCardContent({
  electionTitle: targetElection.title || '',
  stageText: isUncontestedClosed ? '확인 중' : buildPhaseBadgeText(phase),
  descText: isUncontestedClosed ? '무투표 당선 결과를 선관위에서 확인 중입니다.' : '투표가 마감되어 집계 중입니다.',
  metaLines,
  buttonLabel: '후보자/현황 보기',
  actionUrl: voteActionUrl,
  buttonType: 'secondary'
});
return;
}

setVoteQuickCardContent({
  electionTitle: targetElection.title || '',
  stageText: buildPhaseBadgeText(phase),
  descText: '선거 결과가 공개되었습니다.',
  metaLines,
  buttonLabel: '결과 보기',
  actionUrl: voteActionUrl,
  buttonType: 'secondary'
});
}

// [수정] 대시보드 렌더링: 자산 카드 동적 생성 및 타임라인 통합 + 단체 정보 처리
function renderDashboard(member, apps, ledger, donations, points, dividends, assets, myRoles, officialIds, historyMeta) {
retainPortalProfileEdit();
window.MemberTelegramConnection?.setContext(_supabase, {authUserId:curAuth?.id,coopId:currentMemberCoopId,
  profileId:member?.id,isOwn:!!member?.id && member.id===getRootMemberProfileId()});
// 1. 기본 정보 매핑 (기존 유지)
renderMemberStatusBadge(member?.status);
setText('infoMemberId', member.member_id || '-'); // 상단으로 이동된 조합원 번호

// [수정] 개인 vs 단체 정보 표시 분기 처리
const isGroup = (member.member_type === '단체'); // 단체 회원 여부 판단
const personalGroup = document.getElementById('personalInfoGroup'); // 개인용(생년월일)
const orgGroup = document.getElementById('orgInfoGroup');           // 단체용(사업자번호)
const orgContactGroup = document.getElementById('orgContactInfoGroup');
const summaryNameLabel = document.getElementById('summaryNameLabel');
const summaryEmailLabel = document.getElementById('summaryEmailLabel');
const profilePhoneLabel = document.getElementById('profilePhoneLabel');

if (summaryNameLabel) {
summaryNameLabel.textContent = isGroup ? '단체명' : '이름';
}
if (summaryEmailLabel) summaryEmailLabel.textContent = isGroup ? '담당자 이메일' : '이메일';
if (profilePhoneLabel) profilePhoneLabel.textContent = isGroup ? '담당자 연락처' : '전화번호';

if (isGroup) {
// [단체] 생년월일 숨기고 사업자/법인번호 표시
if (personalGroup) personalGroup.classList.add('hidden');
if (orgGroup) orgGroup.classList.remove('hidden');
if (orgContactGroup) orgContactGroup.classList.remove('hidden');

// DB에서 가져온 business_number, corp_number 값 표시
setText('viewBizNoBox', member.business_number || '-');
setVal('editBizNo', member.business_number); // 수정창에도 값 세팅

setText('viewCorpNoBox', member.corp_number || '-');
setVal('editCorpNo', member.corp_number);    // 수정창에도 값 세팅

setText('viewRepresentativeNameBox', member.representative_name || '미입력');
setVal('editRepresentativeName', member.representative_name || '');
setText('viewContactNameBox', member.contact_name || '미입력');
setVal('editContactName', member.contact_name || '');
setText('viewContactPositionBox', member.contact_position || '미입력');
setVal('editContactPosition', member.contact_position || '');

// 파트너 신청 버튼 노출: 일반 사용자는 모듈 켜진 경우만, 관리자는 비활성 상태도 확인 가능
const btnPartner = document.getElementById('menuBtnPartner');
const siteAdminEnabled = isCoopRuntimeModuleEnabled('site_admin');
if(btnPartner) {
const canShowPartner = !isSiteMemberPortalProfile() && !!(siteAdminEnabled || isMemberPortalAdmin(member));
btnPartner.classList.toggle('hidden', !canShowPartner);
if (canShowPartner && siteAdminEnabled && !window.MemberPortalPurposeController?.isDirect) {
loadPartnerInfo(member.member_id);
}
}
} else {
// [개인] 사업자번호 숨기고 생년월일 표시
if (personalGroup) personalGroup.classList.remove('hidden');
if (orgGroup) orgGroup.classList.add('hidden');
if (orgContactGroup) orgContactGroup.classList.add('hidden');

setText('viewRepresentativeNameBox', '미입력');
setVal('editRepresentativeName', '');
setText('viewContactNameBox', '미입력');
setVal('editContactName', '');
setText('viewContactPositionBox', '미입력');
setVal('editContactPosition', '');

setVal('editBizNo', '');
setVal('editCorpNo', '');
setText('infoBirth', formatBirthDate(member));

// 파트너 신청 버튼 숨기기
const btnPartner = document.getElementById('menuBtnPartner');
if(btnPartner) btnPartner.classList.add('hidden');
}

const preferredDisplayName = getMemberPreferredDisplayName(member);
setText('summaryName', preferredDisplayName || member.name);
if (!isGroup) setText('headerUserName', preferredDisplayName || member.name);
setText('summaryEmail', member.email || (isGroup ? '-' : (curAuth?.email || '-')));
const summaryEmailSource = document.getElementById('summaryEmailSource');
if (summaryEmailSource) summaryEmailSource.hidden = !!member.email || isGroup || !curAuth?.email;

// 공통 필드들
setVal('editPhone', member.phone);
setVal('editBankName', member.bank_name);
setVal('editAccountNo', MemberInformation.bankAccountDisplay(member));
MemberInformation.renderBankAccountStatus(document.getElementById('profileBankEntered'), member);
setVal('editHolder', member.account_holder);
setText('viewPhoneBox', member.phone);
setText('viewAddressBox', member.address);
setVal('editAddrMain', member.address);
setVal('editAddrDetail', '');
const bankText = (member.bank_name || '') + ' ' + MemberInformation.bankAccountDisplay(member) + ' (' + (member.account_holder || '') + ')';
setText('viewBankBox', bankText.trim() === '()' ? '-' : bankText);

// 게시판 탭 권한 처리
const tabExec = document.getElementById('tabExec');
const tabElec = document.getElementById('tabElec');
if (myRoles.includes('executive') && tabExec) tabExec.classList.remove('hidden');
if (myRoles.includes('election_comm') && tabElec) tabElec.classList.remove('hidden');


// ----------------------------------------------------
// [2] 자산 카드 동적 생성 (핵심 변경)
// ----------------------------------------------------

// 데이터 전역 저장 (모달용)
const siteMemberProfile = isSiteMemberPortalProfile();
const visibleDonations = siteMemberProfile ? [] : donations;
const visiblePoints = siteMemberProfile ? [] : points;
const visibleDividends = canViewMemberDividends() ? dividends : [];
globalHistoryData = { ledger, donations: visibleDonations, points: visiblePoints, dividends: visibleDividends };
globalAssetSummary = assets || {};
globalHistoryMeta = historyMeta || { limit: MEMBER_DASHBOARD_HISTORY_LIMIT, counts: {} };
portalRecentApplications = apps;
renderPortalPendingApplications(apps);

renderPortalAssetCards(globalAssetSummary,globalHistoryData,siteMemberProfile);

// [신규] 퀵 링크 카드 렌더링 (선거/태양광/회의록)
renderQuickLinks(member, officialIds);

// ----------------------------------------------------
// [3] 타임라인 렌더링 (통합)
// ----------------------------------------------------
renderTimeline(ledger, apps, visibleDonations, visiblePoints, visibleDividends);
initializePortalProfileEdit(member);
portalDocumentRoles = Array.isArray(myRoles) ? myRoles.slice() : [];
if (portalDashboardCardState.owner !== getFamilyRegistrationOwner()) {
portalDashboardCardState = {
  owner: getFamilyRegistrationOwner(),
  state: 'ready',
  hasCapital: Boolean(assets && assets.total_capital !== null && assets.total_capital !== undefined && Number.isFinite(Number(assets.total_capital))),
  hasDividend: Boolean(assets && assets.total_dividend_net !== null && assets.total_dividend_net !== undefined && Number.isFinite(Number(assets.total_dividend_net)))
};
}
window.MemberPortalPurposeController?.refresh();
}

function renderPortalAssetCards(assets,{donations:visibleDonations,points:visiblePoints,dividends:visibleDividends},siteMemberProfile){
const assetRow = document.getElementById('assetSummaryRow');
assetRow.innerHTML = ''; // 초기화

// 활성 자산 목록 만들기 (금액이 0이 아니거나, 내역이 있으면 표시)
const activeAssets = [];

// 1. 출자금 (항상 표시 권장)
activeAssets.push({ title: '총 납입 출자금', val: assets.total_capital, unit: '원', icon: 'bi-piggy-bank', color: '#2E7D32', type: 'ledger' });

// 2. 기부금
if(!siteMemberProfile && (assets.total_donation > 0 || visibleDonations.length > 0)) {
activeAssets.push({ title: '누적 기부금', val: assets.total_donation, unit: '원', icon: 'bi-heart-fill', color: '#E91E63', type: 'donation' });
}

// 3. 포인트
if(!siteMemberProfile && (assets.current_points !== 0 || visiblePoints.length > 0)) {
activeAssets.push({ title: portalActivityPointsProgram()?'기존 포인트':'보유 포인트', val: assets.current_points, unit: 'P', icon: 'bi-coin', color: '#FF9800', type: 'point' });
}

// 4. 배당금
if(canViewMemberDividends() && (assets.total_dividend_gross > 0 || assets.total_dividend_net > 0 || visibleDividends.length > 0)) {
activeAssets.push({ title: '배당금(세전)', val: assets.total_dividend_gross, unit: '원', icon: 'bi-graph-up-arrow', color: '#1976D2', type: 'dividend' });
activeAssets.push({ title: '배당금(세후)', val: assets.total_dividend_net, unit: '원', icon: 'bi-cash-coin', color: '#1565C0', type: 'dividend_net' });
}

// Grid 컬럼 계산 (1개면 12, 2개면 6, 3개면 4, 4개면 3)
const count = activeAssets.length;
let colClass = 'col-12';
if(count === 2) colClass = 'col-6';
else if(count === 3) colClass = 'col-md-4 col-6'; // 모바일은 2줄로
else if(count >= 4) colClass = 'col-md-3 col-6';

activeAssets.forEach(item => {
const div = document.createElement('div');
div.className = colClass;
const safeAssetType = escapeJsString(item.type || '');
// 클릭 시 openHistoryModal 호출
div.innerHTML = `
           <div class="dashboard-card text-center p-3 h-100" style="cursor:pointer; transition: transform 0.2s;"
                onclick="openHistoryModal('${safeAssetType}')" onmouseover="this.style.transform='translateY(-3px)'" onmouseout="this.style.transform='translateY(0)'">
               <i class="bi ${item.icon} count-icon" style="font-size: 2rem; color: ${item.color}; margin-bottom: 10px;"></i>
               <div class="count-title" style="color: #666; font-size: 0.9rem;">${item.title}</div>
               <div class="count-val" data-asset-amount="${safeAssetType}" style="font-family: 'GmarketSans'; font-weight: 700; font-size: 1.3rem; color: #333;">
                   ${Number(item.val).toLocaleString()}${item.unit}
               </div>
               <div class="text-muted x-small mt-1"><i class="bi bi-search"></i> 상세내역</div>
           </div>`;
assetRow.appendChild(div);
});
}

// [신규] 전자서명 요청 존재 여부 확인 (임원용)
async function hasPendingMinuteSigns(officialIds, assignedIds, current, signal) {
    try {
        if (!officialIds) return null;
        const myIds = new Set(officialIds.map(String).filter(id => /^\d+$/.test(id)));
        const actor = curAuth?.id;
        if (!myIds.size || !/^[0-9a-f-]{36}$/i.test(actor || '') || !current()) return false;
        const { data, error } = await ERPReadDeadline.query(_supabase.rpc('member_has_official_signature_work', {
            p_coop_id: currentMemberCoopId, p_assigned: [...assignedIds]
        }), signal);
        if (error || typeof data !== 'boolean') throw error || Error('SIGNATURE_CHECK_UNAVAILABLE');
        return current() && data;
    } catch (e) {
        return null;
    }
}

async function readMeetingQuickTask(action, id = null, fields = {}) {
    try {
        const { data, error } = await _supabase.rpc('meeting_member_portal', { p_action: action, p_id: id, p_fields: fields });
        return error ? null : data;
    } catch (_) {
        return null;
    }
}

async function hasPendingMeetingSign(officialIds, current) {
    return ERPReadDeadline.run(async signal => {
        const read = (action, id = null) => ERPReadDeadline.query(_supabase.rpc('meeting_member_portal',
            {p_action:action,p_id:id,p_fields:{}}), signal);
        const {data:rows,error} = await read('sign_list');
        if (!current() || signal.aborted || error || !Array.isArray(rows)) return null;
        const assignedIds = new Set(rows.map(row => row.id));
        let unavailable = false;
        for (const row of rows) {
            if (!current() || signal.aborted) return null;
            if (row.requires_sign !== true || row.status !== 'OPEN' || row.member_signed !== false) continue;
            // A live proxy or a completed assignment is not a failed read.
            const {data:eligible,error:reason} = await read('sign_prepare', row.id);
            if (reason?.message === 'SIGNATURE_NOT_OPEN') continue;
            if (!reason && current() && eligible?.person === curMem?.id && eligible.revision) return true;
            unavailable = true;
        }
        if (!current() || signal.aborted) return null;
        const official = await hasPendingMinuteSigns(officialIds, assignedIds, current, signal);
        return official === false && unavailable ? null : official;
    }).catch(() => null);
}

async function hasCurrentAssemblyProxy(current) {
    const rows = await readMeetingQuickTask('proxy_receipts');
    if (!current() || !Array.isArray(rows)) return false;
    for (const row of rows) {
        if (!current()) return false;
        // The picker also returns historical receipts. They are not a current
        // action and must not keep this shortcut permanently visible.
        if (row.status !== 'READY' || row.withdrawn === true) continue;
        if (row.proof_id) {
            const { proof } = (await readMeetingQuickTask('proxy_receipt_proof', row.id, { request: row.proof_id })) || {};
            const meeting = proof?.meeting;
            if (current() && proof && !proof.withdrawn_at && proof.meeting_status !== 'CANCELLED'
                && Date.parse(`${meeting?.date}T${meeting?.start}+09:00`) > Date.now()) return true;
        } else {
            const context = await readMeetingQuickTask('proxy_receipt_context', row.id);
            if (current() && context?.status === 'OPEN') return true;
        }
    }
    return false;
}

function resetMeetingQuickCards() {
    for (const id of ['quickMinutesSignCard', 'quickAssemblyProxyCard']) {
        const card = document.getElementById(id);
        if (!card) continue;
        card.hidden = true;
        card.classList.add('hidden');
        card.parentElement?.classList.add('hidden');
    }
    setQuickCardTodoState(document.getElementById('quickMinutesSignCard'), document.getElementById('signTodoBadge'), false);
    updateQuickLinksLayout();
}

function setQuickCardTodoState(cardEl, badgeEl, isOn) {
    const on = !!isOn;
    if (cardEl) cardEl.classList.toggle('needs-attention', on);
    if (badgeEl) badgeEl.classList.toggle('hidden', !on);
}

// Compare the publication timestamps received from Postgres (including sub-millisecond precision).
function documentBoxTime(value) {
    const t = Date.parse(value);
    return Number.isFinite(t) ? t * 1000 + Number((String(value).match(/\.(\d+)/)?.[1] || '').padEnd(6,'0').slice(3,6)) : 0;
}

let portalDocumentLatest = 0;
async function readDocumentBoxLatest() {
    const [minutes, notices] = await Promise.all([
        !isCoopRuntimeModuleEnabled('documents') ? {data:[]} : scopeMemberTenant(_supabase.from('minutes')
            .select('published_at')).not('published_at','is',null).order('published_at',{ascending:false}).limit(1),
        scopeMemberTenant(_supabase.from('coop_notices').select('created_at,updated_at'))
            .eq('status','published').is('source_approval_id',null).order('updated_at',{ascending:false}).limit(1)
    ]);
    return Math.max(documentBoxTime(minutes.data?.[0]?.published_at),
        documentBoxTime(notices.data?.[0]?.updated_at || notices.data?.[0]?.created_at));
}

const documentBoxReceipts = new WeakMap();
async function confirmListedDocuments(context, rows) {
    const member = curMem, revision = portalProfileLoadRevision;
    const current = () => member === curMem && revision === portalProfileLoadRevision &&
        context.owner === getFamilyRegistrationOwner() && context.coop === currentMemberCoopId;
    let stamp;
    for (const row of rows) if (documentBoxTime(row.published) > documentBoxTime(stamp)) stamp = row.published;
    const at = documentBoxTime(stamp);
    if (!at || !current() || at <= documentBoxTime(member.document_box_last_seen_at)) return true;
    const pending = documentBoxReceipts.get(member);
    if (pending && pending.at >= at) return pending.request;
    const request = (async () => {
        // Never advance past the last visible publication or move a newer marker backwards.
        const result = await scopeMemberTenant(_supabase.from('coop_members')
            .update({document_box_last_seen_at:stamp})).eq('id',context.profile)
            .or('document_box_last_seen_at.is.null,document_box_last_seen_at.lt."' + stamp + '"')
            .select('id,document_box_last_seen_at');
        if (!current()) return true;
        // An empty update can mean a newer receipt from another tab or a lost response.
        const { data, error } = !result.error && result.data?.length === 0
            ? await scopeMemberTenant(_supabase.from('coop_members').select('id,document_box_last_seen_at')).eq('id',context.profile)
            : result;
        if (!current()) return true;
        const saved = data?.[0]?.document_box_last_seen_at;
        if (error || data?.length !== 1 || data[0]?.id !== context.profile || documentBoxTime(saved) < at) return false;
        if (documentBoxTime(saved) > documentBoxTime(member.document_box_last_seen_at)) member.document_box_last_seen_at = saved;
        setQuickCardTodoState(document.getElementById('quickMinutesViewCard'), document.getElementById('docTodoBadge'),
            portalDocumentLatest > documentBoxTime(member.document_box_last_seen_at));
        return true;
    })();
    documentBoxReceipts.set(member,{at,request});
    try { return await request; }
    finally { if(documentBoxReceipts.get(member)?.request === request) documentBoxReceipts.delete(member); }
}

async function hasPendingVoteTasks(memberUuid, openRows = null) {
    try {
        if (!memberUuid) return false;

        const { data: openElections, error: openErr } = openRows !== null ? { data: openRows } : await scopeMemberTenant(_supabase
            .rpc('list_timed_elections')
            .select('id, current_round'))
            .eq('status', 'OPEN');

        if (openErr || !Array.isArray(openElections)) return null;
        if (openElections.length === 0) return false;
        const rounds = new Map(openElections.map(row => [row.id, portalElectionRound(row)]));
        if (openElections.some(row => !row.id || !rounds.get(row.id))) return null;
        const openElectionIds = Array.from(rounds.keys());

        const { data: assigned, error: assErr } = await scopeMemberTenant(_supabase
            .from('election_voters')
            .select('election_id, district_id'))
            .eq('member_uuid', memberUuid)
            .in('election_id', openElectionIds);

        if (assErr || !Array.isArray(assigned) || assigned.some(row => !row?.district_id || !rounds.has(row.election_id))) return null;
        if (assigned.length === 0) return false;

        const assignedMap = new Map();
        assigned.forEach((row) => {
            const electionId = row?.election_id;
            const districtId = row?.district_id;
            if (!electionId || !districtId) return;
            if (!assignedMap.has(electionId)) assignedMap.set(electionId, new Set());
            assignedMap.get(electionId).add(districtId);
        });
        if (assignedMap.size === 0) return false;

        const pendingKeys = new Set();
        let incomplete = false;
        for (const [electionId, districtSet] of assignedMap.entries()) {
            const districtIds = Array.from(districtSet);
            const districtSummary = await getElectionDistrictActionSummary(electionId, districtIds);
            if (!districtSummary) { incomplete = true; continue; }
            districtIds.forEach((districtId) => {
                if (districtSummary.actionableSet.has(districtId)) {
                    pendingKeys.add(`${electionId}::${districtId}`);
                }
            });
        }
        if (pendingKeys.size === 0) return incomplete ? null : false;

        const actionableDistrictIds = Array.from(new Set(
            Array.from(pendingKeys).map((key) => key.split('::')[1]).filter(Boolean)
        ));
        if (actionableDistrictIds.length === 0) return false;

        const { data: voted, error: votedErr } = await scopeMemberTenant(_supabase
            .from('vote_logs')
            .select('election_id, district_id, round'))
            .eq('member_uuid', memberUuid)
            .in('election_id', openElectionIds)
            .in('round', Array.from(new Set(rounds.values())))
            .in('district_id', actionableDistrictIds);

        if (votedErr || !Array.isArray(voted)) return null;

        voted.forEach(row => {
            if (Number(row.round) !== rounds.get(row.election_id)) return;
            pendingKeys.delete(`${row.election_id}::${row.district_id}`);
        });

        return pendingKeys.size > 0 ? true : incomplete ? null : false;
    } catch (e) {
        return null;
    }
}

let participationModalPreviousBodyOverflow = '';
const PARTICIPATION_HISTORY_PAGE_SIZE = 3;
let participationHistoryData = { events:[] };
let participationHistoryActiveTab = 'EDUCATION';
let participationThumbnails = null;
let participationImageRead = null;
let participationPendingOriginal = null;
let participationHistorySessionVersion = 0;
let participationHistoryInfiniteObserver = null;
let participationHistoryMemberUuid = null;
let participationHistoryCounts = { education:null, meeting:null, total:null, attended:null };
let participationHumanitiesPayload = null;
let participationHumanitiesRequest = null;
let participationHistoryPages = createEmptyParticipationHistoryPages();
let participationHistoryReturnFocus = null;
let participationDocumentReturnFocus = null;
let participationDocumentRequest = null;
let participationImageReturnFocus = null;
let participationImageGallery = [];
let participationImageIndex = -1;
let participationImageLoadVersion = 0;
let participationImageSwipeStart = null;
let pendingEducationQrCheckIn = false;
const participationSignedUrlCache = new Map();

function createParticipationHistoryPageState() {
return { events:[], loaded:false, loading:false, hasMore:false, cursor:null, request:null, failed:false };
} // End of createParticipationHistoryPageState

function createEmptyParticipationHistoryPages() {
return {
EDUCATION: createParticipationHistoryPageState(),
MEETING: createParticipationHistoryPageState()
};
} // End of createEmptyParticipationHistoryPages

let participationReads = null;
const participationAttachments = new Map();

function stopParticipationAttachments() {
for (const controller of participationAttachments.values()) controller.abort();
participationAttachments.clear();
}

function resetParticipationHistoryState(memberUuid) {
participationReads?.abort();
participationReads = memberUuid ? new AbortController() : null;
stopParticipationAttachments();
closeParticipationDocument(false);
closeParticipationImageLightbox();
participationSignedUrlCache.clear();
if (participationHistoryInfiniteObserver) {
participationHistoryInfiniteObserver.disconnect();
participationHistoryInfiniteObserver = null;
}
participationHistorySessionVersion += 1;
participationHistoryMemberUuid = memberUuid || null;
participationHistoryCounts = { education:null, meeting:null, total:null, attended:null };
participationHistoryPages = createEmptyParticipationHistoryPages();
participationHistoryData = { events:[] };
participationHumanitiesPayload = null;
participationHumanitiesRequest = null;
document.getElementById('participationResourcesFailure').hidden = true;
stopParticipationThumbnails();
} // End of resetParticipationHistoryState

function participationEventTypeLabel(type) {
if (type === 'BOARD') return '이사회';
if (type === 'DELEGATE_ASSEMBLY') return '대의원 총회';
return '교육';
} // End of participationEventTypeLabel

function participationAttendanceLabel(status, eventType, isTarget) {
if (status === 'ATTENDED' && eventType !== 'EDUCATION' && isTarget === false) return '배석';
if (status === 'ATTENDED') return '참석';
if (status === 'ABSENT') return '불참';
if (status === 'EXCUSED') return '사유 불참';
return '확인 전';
} // End of participationAttendanceLabel

function participationAttendanceClass(status, eventType, isTarget) {
if (status === 'ATTENDED' && eventType !== 'EDUCATION' && isTarget === false) return 'participation-status-observer';
if (status === 'ATTENDED') return 'participation-status-attended';
if (status === 'ABSENT') return 'participation-status-absent';
if (status === 'EXCUSED') return 'participation-status-excused';
return 'participation-status-pending';
} // End of participationAttendanceClass

async function loadParticipationCardSummary(memberUuid) {
const card = document.getElementById('quickParticipationCard');
const desc = document.getElementById('quickParticipationDesc');
const meta = document.getElementById('quickParticipationMeta');
if (!card || !desc || !meta || !memberUuid) return;
const revision = portalProfileLoadRevision, actor = curAuth?.id, coop = currentMemberCoopId;
const current = () => revision === portalProfileLoadRevision && actor === curAuth?.id
    && coop === currentMemberCoopId && curMem?.id === memberUuid;
if (isSiteMemberPortalProfile()) {
card.classList.add('hidden');
if (card.parentElement) card.parentElement.classList.add('hidden');
updateQuickLinksLayout();
return;
}
try {
const { data, error } = await readPortalEntryRpc('participation_member_history_page', {
p_member_uuid: memberUuid,
p_history_type: 'EDUCATION',
p_page_size: 1,
p_before_starts_at: null,
p_before_event_id: null
});
if (!current()) return;
if (error) throw error;
const total = Number(data?.total_count || 0);
const attended = Number(data?.attended_count || 0);
desc.textContent = total > 0 ? `등록된 교육·회의 ${total}건` : '아직 등록된 교육·회의 참여 이력이 없습니다.';
meta.textContent = total > 0 ? `참석 ${attended}건 · 전체 ${total}건` : '';
meta.classList.toggle('hidden', total === 0);
} catch (error) {
if (!current()) return;
CoopSafeLog.warn("loadParticipationCardSummary failed:", error);
desc.textContent = '회의·교육 참석 기록 확인';
meta.classList.add('hidden');
}
} // End of loadParticipationCardSummary

async function getParticipationSignedUrl(storagePath) {
const safePath = String(storagePath || '').trim();
if (!safePath) throw new Error('첨부파일 경로가 없습니다.');
    const inflight=participationSignedUrlCache.get(safePath);
    if(inflight)return inflight;
    const request=ERPReadDeadline.run(signal=>CoopPrivateFiles.imageData(_supabase,PARTICIPATION_FILES_BUCKET,safePath,signal));
    participationSignedUrlCache.set(safePath,request);
    try{return await request;}finally{if(participationSignedUrlCache.get(safePath)===request)participationSignedUrlCache.delete(safePath);}
} // End of getParticipationSignedUrl

async function loadMemberLinkedHumanitiesResources(memberUuid, signal) {
const coop = currentMemberCoopId;
const accessToken = await currentCoopAccessToken();
if (signal.aborted || !coop || currentMemberCoopId !== coop || String(curMem?.id) !== String(memberUuid)) throw new Error('HISTORY_CONTEXT_CHANGED');
const result = await callEducationIntegration(HUMANITIES_INTEGRATION_URL, COOP_PUBLISHABLE_KEY, {
action:'member_linked_resources', member_uuid:memberUuid
}, accessToken, signal);
const isMap = value => value && typeof value === 'object' && !Array.isArray(value);
if (result?.ok !== true || !isMap(result.resources_by_event) || !isMap(result.warnings_by_event))
    throw new Error('HISTORY_RESOURCES_UNAVAILABLE');
return {resourcesByEvent:result.resources_by_event, warningsByEvent:result.warnings_by_event};
} // End of loadMemberLinkedHumanitiesResources

function mergeMemberLinkedHumanitiesResources(history, linkedPayload) {
const resourcesByEvent = linkedPayload?.resourcesByEvent || {};
const warningsByEvent = linkedPayload?.warningsByEvent || {};
const events = (Array.isArray(history?.events) ? history.events : []).map(function(event) {
const eventId = String(event?.event_id || '');
const localFiles = Array.isArray(event?.files) ? event.files : [];
const linkedFiles = Array.isArray(resourcesByEvent[eventId]) ? resourcesByEvent[eventId] : [];
const seen = new Set();
const files = [...localFiles, ...linkedFiles].filter(function(file) {
const key = String(file?.external_url || file?.storage_path || file?.id || '').trim();
if (!key || seen.has(key)) return false;
seen.add(key);
return true;
});
return {
...event,
files,
humanities_source_warning: String(warningsByEvent[eventId] || '')
};
});
return { ...(history || {}), events };
} // End of mergeMemberLinkedHumanitiesResources

function updateParticipationHistoryCounts(data) {
if (!data || typeof data !== 'object') return;
const normalizeCount = function(value, fallback) {
const parsed = Number(value);
return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};
participationHistoryCounts = {
education: normalizeCount(data.education_count, participationHistoryCounts.education),
meeting: normalizeCount(data.meeting_count, participationHistoryCounts.meeting),
total: normalizeCount(data.total_count, participationHistoryCounts.total),
attended: normalizeCount(data.attended_count, participationHistoryCounts.attended)
};
} // End of updateParticipationHistoryCounts

function showParticipationPageFailure(list, state, append) {
const retry = document.createElement('button');
retry.className = 'btn btn-sm btn-outline-secondary ms-2';
retry.type = 'button';
retry.textContent = '다시 조회';
retry.onclick = () => {
if (state !== participationHistoryPages[participationHistoryActiveTab] || state.loading || !list.contains(retry)) return;
void loadParticipationHistoryPage(participationHistoryActiveTab, {append});
};
list.replaceChildren(append ? '다음 내역을 불러오지 못했습니다.' : '참여 이력을 불러오지 못했습니다.', retry);
}

function syncParticipationHistoryInfiniteScroll() {
const list = document.getElementById('participationHistoryList');
const state = participationHistoryPages[participationHistoryActiveTab];
if (!list || !state) return;
if (participationHistoryInfiniteObserver) {
participationHistoryInfiniteObserver.disconnect();
participationHistoryInfiniteObserver = null;
}
let sentinel = document.getElementById('participationHistoryInfiniteSentinel');
if (!participationReads || !state.loaded || (!state.hasMore && !state.loading)) {
sentinel?.remove();
return;
}
if (!sentinel) {
sentinel = document.createElement('div');
sentinel.id = 'participationHistoryInfiniteSentinel';
sentinel.className = 'participation-history-infinite-status';
sentinel.setAttribute('role', 'status');
sentinel.setAttribute('aria-live', 'polite');
list.appendChild(sentinel);
}
if (state.failed || (!state.loading && typeof IntersectionObserver !== 'function')) {
showParticipationPageFailure(sentinel, state, true);
if (!state.failed) {
sentinel.firstChild.remove();
sentinel.querySelector('button').textContent = '더 보기';
}
return;
}
sentinel.innerHTML = state.loading
? '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>다음 참여 이력을 불러오는 중...'
: '<span>아래로 스크롤하면 다음 참여 이력이 이어집니다.</span>';
if (!state.hasMore || state.loading || typeof IntersectionObserver !== 'function') return;
const root = getComputedStyle(list).overflowY === 'auto' ? list : null;
const observer = new IntersectionObserver(function(entries) {
if (observer !== participationHistoryInfiniteObserver || state !== participationHistoryPages[participationHistoryActiveTab]
    || !sentinel.isConnected || document.hidden || state.failed || !entries.some(entry => entry.isIntersecting)) return;
observer.disconnect();
participationHistoryInfiniteObserver = null;
void loadParticipationHistoryPage(participationHistoryActiveTab, { append:true });
}, { root, rootMargin:'160px 0px', threshold:0.01 });
participationHistoryInfiniteObserver = observer;
observer.observe(sentinel);
} // End of syncParticipationHistoryInfiniteScroll
document.addEventListener('visibilitychange', () => {
if (participationReads && !document.hidden && !participationHistoryPages[participationHistoryActiveTab].failed) {
syncParticipationHistoryInfiniteScroll();
}
});

function syncParticipationResourcesFailure() {
const notice = document.getElementById('participationResourcesFailure');
const retry = document.getElementById('participationResourcesRetry');
notice.hidden = participationHistoryActiveTab !== 'EDUCATION' || !participationHistoryPages.EDUCATION.resourcesFailed;
retry.setAttribute('aria-disabled', String(!!participationHumanitiesRequest));
retry.textContent = participationHumanitiesRequest ? '조회 중…' : '다시 조회';
}
document.getElementById('participationResourcesRetry').onclick = () => {
if (participationHistoryActiveTab === 'EDUCATION' && participationHistoryPages.EDUCATION.resourcesFailed)
    void ensureParticipationHumanitiesResources(participationHistoryMemberUuid);
};

async function ensureParticipationHumanitiesResources(memberUuid) {
if (!memberUuid || memberUuid !== participationHistoryMemberUuid || participationHumanitiesPayload) return participationHumanitiesPayload;
if (participationHumanitiesRequest) return participationHumanitiesRequest;
const sessionVersion = participationHistorySessionVersion;
const educationState = participationHistoryPages.EDUCATION;
participationHumanitiesRequest = ERPReadDeadline.run(signal => loadMemberLinkedHumanitiesResources(memberUuid, signal), {signal:participationReads.signal})
.then(function(payload) {
if (sessionVersion !== participationHistorySessionVersion || String(participationHistoryMemberUuid) !== String(memberUuid)) return null;
participationHumanitiesPayload = payload;
educationState.resourcesFailed = false;
educationState.events = mergeMemberLinkedHumanitiesResources({ events:educationState.events }, participationHumanitiesPayload).events;
if (participationHistoryActiveTab === 'EDUCATION' && educationState.loaded) {
renderParticipationHistory();
if (document.activeElement === document.getElementById('participationResourcesRetry'))
    document.getElementById('participationHistoryList').focus({preventScroll:true});
}
return participationHumanitiesPayload;
})
.catch(function() {
if (sessionVersion === participationHistorySessionVersion) educationState.resourcesFailed = true;
return null;
})
.finally(function() {
if (sessionVersion !== participationHistorySessionVersion) return;
participationHumanitiesRequest = null;
syncParticipationResourcesFailure();
});
syncParticipationResourcesFailure();
return participationHumanitiesRequest;
} // End of ensureParticipationHumanitiesResources

async function loadParticipationHistoryPage(historyType, { append = false } = {}) {
const safeType = historyType === 'MEETING' ? 'MEETING' : 'EDUCATION';
const state = participationHistoryPages[safeType];
const memberUuid = participationHistoryMemberUuid;
if (!state || !memberUuid || !participationReads) return false;
if (state.request) {
if (!state.loaded && participationHistoryActiveTab === safeType) {
stopParticipationThumbnails();
document.getElementById('participationHistoryList').textContent = '불러오는 중...';
syncParticipationHistoryInfiniteScroll();
}
return state.request;
}
state.failed = false;
if (append && !state.hasMore) return true;

const sessionVersion = participationHistorySessionVersion;
state.loading = true;
if (!append && participationHistoryActiveTab === safeType) {
const list = document.getElementById('participationHistoryList');
const summary = document.getElementById('participationHistorySummary');
if (summary) summary.textContent = '불러오는 중...';
if (list) list.innerHTML = '<div class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm me-2"></span>불러오는 중...</div>';
stopParticipationThumbnails();
}
syncParticipationHistoryInfiniteScroll();

state.request = (async function() {
try {
const cursor = append ? state.cursor : null;
const { data, error } = await readPortalEntryRpc('participation_member_history_page_v2', {
p_member_uuid: memberUuid,
p_history_type: safeType,
p_page_size: PARTICIPATION_HISTORY_PAGE_SIZE,
p_before_starts_at: cursor?.startsAt || null,
p_before_event_id: cursor?.eventId || null
}, participationReads.signal);
if (error) throw error;
if (sessionVersion !== participationHistorySessionVersion) return false;
if (!Array.isArray(data?.events)) throw new Error('HISTORY_READ_FAILED');

updateParticipationHistoryCounts(data);
let incomingEvents = Array.isArray(data?.events) ? data.events : [];
if (safeType === 'EDUCATION' && participationHumanitiesPayload) {
incomingEvents = mergeMemberLinkedHumanitiesResources({ events:incomingEvents }, participationHumanitiesPayload).events;
}
const existingEvents = append ? state.events : [];
const appendStartIndex = existingEvents.length;
const seen = new Set(existingEvents.map(function(event) { return String(event?.event_id || ''); }));
const mergedEvents = [...existingEvents];
incomingEvents.forEach(function(event) {
const eventId = String(event?.event_id || '');
if (!eventId || seen.has(eventId)) return;
seen.add(eventId);
mergedEvents.push(event);
});
// Do not re-arm the observer when the next page made no cursor progress.
if (data.has_more === true && mergedEvents.length === existingEvents.length) throw new Error('HISTORY_NO_PROGRESS');
state.events = mergedEvents;
state.loaded = true;
state.hasMore = data?.has_more === true;
const lastEvent = state.events[state.events.length - 1] || null;
state.cursor = lastEvent ? { startsAt:lastEvent.starts_at, eventId:lastEvent.event_id } : null;

if (participationHistoryActiveTab === safeType) {
participationHistoryData = { events:state.events };
await renderParticipationHistory({ append:append && appendStartIndex > 0, startIndex:appendStartIndex });
}
if (sessionVersion === participationHistorySessionVersion && safeType === 'EDUCATION' && !participationHumanitiesPayload && !state.resourcesFailed
    && incomingEvents.some(event => event?.has_linked_resources === true)) {
void ensureParticipationHumanitiesResources(memberUuid);
}
return true;
} catch (error) {
if (sessionVersion !== participationHistorySessionVersion) return false;
state.failed = true;
if (participationHistoryActiveTab === safeType && !state.loaded) {
const summary = document.getElementById('participationHistorySummary');
if (summary) summary.textContent = '조회 실패';
const list = document.getElementById('participationHistoryList');
if (list) showParticipationPageFailure(list, state, false);
}
return false;
} finally {
if (sessionVersion === participationHistorySessionVersion) {
state.loading = false;
state.request = null;
syncParticipationHistoryInfiniteScroll();
}
}
})();
return state.request;
} // End of loadParticipationHistoryPage

function syncParticipationHistoryTabs() {
syncParticipationResourcesFailure();
const educationTab = document.getElementById('participationEducationTab');
const meetingTab = document.getElementById('participationMeetingTab');
const educationActive = participationHistoryActiveTab === 'EDUCATION';
educationTab?.classList.toggle('active', educationActive);
educationTab?.setAttribute('aria-selected', educationActive ? 'true' : 'false');
educationTab?.setAttribute('tabindex', educationActive ? '0' : '-1');
meetingTab?.classList.toggle('active', !educationActive);
meetingTab?.setAttribute('aria-selected', educationActive ? 'false' : 'true');
meetingTab?.setAttribute('tabindex', educationActive ? '-1' : '0');
const list = document.getElementById('participationHistoryList');
list?.setAttribute('aria-labelledby', educationActive ? 'participationEducationTab' : 'participationMeetingTab');
} // End of syncParticipationHistoryTabs

async function switchParticipationHistoryTab(tab) {
if (tab !== participationHistoryActiveTab) {
stopParticipationThumbnails();
stopParticipationAttachments();
closeParticipationDocument(false);
closeParticipationImageLightbox();
}
participationHistoryActiveTab = tab === 'MEETING' ? 'MEETING' : 'EDUCATION';
syncParticipationHistoryTabs();
const state = participationHistoryPages[participationHistoryActiveTab];
if (state?.loaded) {
participationHistoryData = { events:state.events };
await renderParticipationHistory();
return;
}
await loadParticipationHistoryPage(participationHistoryActiveTab);
} // End of switchParticipationHistoryTab

async function handleParticipationHistoryTabKeydown(event) {
if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
event.preventDefault();
const tabs = [
document.getElementById('participationEducationTab'),
document.getElementById('participationMeetingTab')
].filter(Boolean);
if (!tabs.length) return;
const currentIndex = Math.max(0, tabs.indexOf(event.currentTarget));
const targetIndex = event.key === 'Home'
? 0
: event.key === 'End'
? tabs.length - 1
: (currentIndex + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
const useEducation = tabs[targetIndex]?.id === 'participationEducationTab';
const targetTab = useEducation ? 'EDUCATION' : 'MEETING';
const change = switchParticipationHistoryTab(targetTab);
tabs[targetIndex]?.focus();
await change;
} // End of handleParticipationHistoryTabKeydown

async function renderParticipationHistory({ append = false, startIndex = 0 } = {}) {
if (!append) stopParticipationThumbnails();
const list = document.getElementById('participationHistoryList');
const summary = document.getElementById('participationHistorySummary');
const state = participationHistoryPages[participationHistoryActiveTab] || createParticipationHistoryPageState();
const visibleEvents = Array.isArray(state.events) ? state.events : [];
const educationCount = participationHistoryCounts.education;
const meetingCount = participationHistoryCounts.meeting;
if (summary) summary.textContent = `교육 ${educationCount ?? '-'}건 · 회의 ${meetingCount ?? '-'}건`;
if (!list) return;
if (visibleEvents.length === 0) {
list.innerHTML = `<div class="text-center text-muted py-5">등록된 ${participationHistoryActiveTab === 'EDUCATION' ? '교육' : '회의'} 참여 이력이 없습니다.</div>`;
syncParticipationHistoryInfiniteScroll();
return;
}

const renderEvents = append ? visibleEvents.slice(Math.max(0, startIndex)) : visibleEvents;
document.getElementById('participationHistoryInfiniteSentinel')?.remove();

const historyCardsHtml = renderEvents.map(function(event) {
const files = Array.isArray(event.files) ? event.files : [];
const materials = event.event_type === 'EDUCATION'
? files.filter(function(file) { return file.file_kind === 'MATERIAL'; })
: [];
const photos = files.filter(function(file) { return file.file_kind === 'PHOTO'; });
const status = String(event.attendance_status || 'PENDING');
const timeText = event.ends_at
? `${formatMemberKstDateTime(event.starts_at)} ~ ${formatMemberKstDateTime(event.ends_at)}`
: formatMemberKstDateTime(event.starts_at);
let signatureHtml = '';
if (event.signature_required_snapshot) {
signatureHtml = event.signature_signed_at
? `<span class="badge bg-success-subtle text-success-emphasis border">서명 완료 · ${escapeHtml(formatMemberKstDateTime(event.signature_signed_at))}</span>`
: '<span class="badge bg-warning-subtle text-warning-emphasis border">미서명</span>';
}
const educationHtml = event.event_type === 'EDUCATION'
? `<div class="small text-secondary mt-2">${event.instructor ? `<strong>강사</strong> ${escapeHtml(event.instructor)}<br>` : ''}${event.education_content ? `<strong>교육 내용</strong> ${escapeHtml(event.education_content)}` : ''}</div>`
: '';
const actualAttendeeHtml = event.actual_attendee_name
? `<div class="small text-secondary mt-2"><strong>실제 참석자</strong> ${escapeHtml(event.actual_attendee_name)}</div>`
: '';
const materialsHtml = materials.length > 0
? `<div class="d-flex flex-wrap gap-2 mt-3">${materials.map(function(file) {
const externalUrl = safeUrl(file.external_url || '');
const resourceType = String(file.resource_type || 'file');
const resourceLabel = resourceType === 'video' ? '영상 보기' : resourceType === 'link' ? '관련 링크' : externalUrl ? '강의자료 열기' : '강의자료 다운로드';
const sourceLabel = file.source === 'HUMANITIES' ? '<span class="badge text-bg-light border ms-1">모두의 인문학</span>' : '';
if (externalUrl) {
return `<button type="button" class="btn btn-sm btn-outline-primary" data-participation-external-url="${escapeHtml(externalUrl)}"><i class="bi bi-box-arrow-up-right me-1" aria-hidden="true"></i>${escapeHtml(resourceLabel)} · ${escapeHtml(file.original_name)}${sourceLabel}</button>`;
}
return `<button type="button" class="btn btn-sm btn-outline-primary" data-participation-filename="${escapeHtml(file.original_name || '')}" data-participation-file="${escapeHtml(file.storage_path)}"><i class="bi bi-download me-1" aria-hidden="true"></i>${escapeHtml(resourceLabel)} · ${escapeHtml(file.original_name)}</button>`;
}).join('')}</div>`
: '';
const eventTypeLabel = participationEventTypeLabel(event.event_type);
const photoGalleryPayload = photos.map(function(file, index) {
return {
eventId:String(event.event_id || ''),
storagePath: String(file.storage_path || '').trim(),
externalUrl: safeUrl(file.external_url || ''),
alt: String(file.original_name || `${eventTypeLabel} 사진 ${index + 1}`).trim()
};
}).filter(function(item) { return item.storagePath || item.externalUrl; });
const firstPhoto = photoGalleryPayload[0] || null;
const firstPhotoKey = firstPhoto ? (firstPhoto.externalUrl || firstPhoto.storagePath) : '';
const hasPhoto = Boolean(firstPhoto);
const titleHtml = event.event_type !== 'EDUCATION' && event.document_available === true
? `<button type="button" class="participation-meeting-title" data-participation-document="${escapeHtml(event.event_id)}" aria-label="${escapeHtml(event.title)} 회의록 보기"><span>${escapeHtml(event.title)}</span><i class="bi bi-box-arrow-up-right small" aria-hidden="true"></i></button>`
: `<div class="fw-bold">${escapeHtml(event.title)}</div>`;
const photosHtml = firstPhoto
? `<div class="participation-photo-strip" aria-label="${escapeHtml(eventTypeLabel)} 사진 ${photoGalleryPayload.length}장">
<button type="button" class="participation-photo-thumb" data-participation-photo="${escapeHtml(firstPhotoKey)}" data-participation-gallery="${escapeHtml(JSON.stringify(photoGalleryPayload))}" title="${escapeHtml(firstPhoto.alt)}" aria-label="${escapeHtml(eventTypeLabel)} 사진 ${photoGalleryPayload.length}장 보기"><span class="d-flex w-100 h-100 align-items-center justify-content-center text-muted">사진 미리보기</span></button>
<span class="participation-photo-count">사진 ${photoGalleryPayload.length}장 · 눌러 보기${photos.some(function(file) { return file.source === 'HUMANITIES'; }) ? ' · 모두의 인문학' : ''}</span>
</div>`
: '';
const sourceWarningHtml = event.humanities_source_warning
? `<div class="small text-secondary mt-2"><i class="bi bi-info-circle me-1" aria-hidden="true"></i>${escapeHtml(event.humanities_source_warning)}</div>`
: '';
return `
<article class="participation-history-item${hasPhoto ? ' with-photo' : ''}">
<div class="participation-history-main">
<div class="d-flex justify-content-between align-items-start gap-2">
<div>
<div class="small text-muted mb-1">${escapeHtml(participationEventTypeLabel(event.event_type))}</div>
${titleHtml}
</div>
<span class="participation-status-chip ${participationAttendanceClass(status, event.event_type, event.is_target)}">${participationAttendanceLabel(status, event.event_type, event.is_target)}</span>
</div>
<div class="participation-history-meta"><span><i class="bi bi-calendar3 me-1"></i>${escapeHtml(timeText)}</span><span><i class="bi bi-geo-alt me-1"></i>${escapeHtml(event.location || '-')}</span></div>
${educationHtml}
${actualAttendeeHtml}
${signatureHtml ? `<div class="mt-2">${signatureHtml}</div>` : ''}
${materialsHtml}
${sourceWarningHtml}
</div>
${hasPhoto ? `<div class="participation-history-media">${photosHtml}</div>` : photosHtml}
</article>`;
}).join('');
if (append) list.insertAdjacentHTML('beforeend', historyCardsHtml);
else list.innerHTML = historyCardsHtml;
list.querySelectorAll('[data-participation-file]').forEach(function(button) {
button.onclick = function() {
openParticipationAttachment(button);
};
});
list.querySelectorAll('[data-participation-external-url]').forEach(function(button) {
button.onclick = function() {
const url = safeUrl(button.dataset.participationExternalUrl || '');
if (url) window.open(url, '_blank', 'noopener,noreferrer');
};
});
list.querySelectorAll('[data-participation-photo]').forEach(function(button) {
button.onclick = function() {
openParticipationImageLightbox(button.dataset.participationPhoto, button);
};
});
list.querySelectorAll('[data-participation-document]').forEach(function(button) {
button.onclick = function() {
openParticipationDocument(button.dataset.participationDocument, button);
};
});
observeParticipationThumbnails(list);
syncParticipationHistoryInfiniteScroll();
} // End of renderParticipationHistory

// Photo work belongs to this list, not to a page: appending keeps existing thumbnails alive.
function stopParticipationThumbnails() {
participationThumbnails?.disconnect();
participationThumbnails = null;
}

function observeParticipationThumbnails(list) {
if (!list.querySelector('[data-participation-gallery]')) return;
if (!participationThumbnails) {
    const queue = new Set(), seen = new WeakSet(), scope = participationReads;
    let active = 0;
    const current = button => participationThumbnails === group && scope === participationReads
        && !scope?.signal.aborted && list.contains(button);
    async function fill(button) {
        const [item] = JSON.parse(button.dataset.participationGallery);
        await loadPortalModules('photos');
        if (!item || !current(button)) return;
        if (document.hidden) { queue.add(button); return; }
        const external = safeUrl(item.externalUrl || '');
        let url = external && CoopParticipationImages.external(external, 'small');
        if (!url) {
            const path = external ? await CoopParticipationImages.linkedPath(currentMemberCoopId, item.eventId, external) : item.storagePath;
            if (!current(button)) return;
            if (document.hidden) { queue.add(button); return; }
            url = await getParticipationSignedUrl(CoopParticipationImages.path(path, 'small'));
        }
        if (!current(button)) return;
        if (document.hidden) { queue.add(button); return; }
        const img = new Image();
        img.alt = item.alt;
        img.onload = () => { if (current(button)) button.replaceChildren(img); };
        img.src = url;
    }
    function pump() {
        if (document.hidden || participationThumbnails !== group) return;
        while (active < 2 && queue.size) {
            const button = queue.values().next().value;
            queue.delete(button);
            if (!current(button)) continue;
            observer?.unobserve(button);
            active++;
            void fill(button).catch(() => { /* Keep the gallery button available. */ })
                .finally(() => { active--; pump(); });
        }
    }
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
        for (const {target, isIntersecting} of entries) {
            // A fast scroll can move a queued photo away before either worker is free.
            if (isIntersecting) queue.add(target); else queue.delete(target);
        }
        pump();
    }) : null;
    const group = participationThumbnails = {
        observe(button) {
            if (seen.has(button)) return;
            seen.add(button);
            if (observer) observer.observe(button); else queue.add(button);
        },
        pump,
        disconnect() {
            observer?.disconnect();
            queue.clear();
            document.removeEventListener('visibilitychange', pump);
        }
    };
    document.addEventListener('visibilitychange', pump);
}
list.querySelectorAll('[data-participation-gallery]').forEach(participationThumbnails.observe);
participationThumbnails.pump();
}

function participationDocumentTypeLabel(type) {
if (type === 'GENERAL_ASSEMBLY') return '총회 의사록';
if (type === 'MINUTES') return '회의록';
return '문서';
} // End of participationDocumentTypeLabel

function participationDocumentStatusLabel(status) {
if (status === 'OPEN') return '서명 진행 중';
if (status === 'CLOSED') return '완료';
return String(status || '상태 확인');
} // End of participationDocumentStatusLabel

function sanitizeParticipationDocumentHtml(rawHtml) {
const source = String(rawHtml || '');
const parser = new DOMParser();
const parsed = parser.parseFromString(source, 'text/html');
const allowedTags = new Set([
'A', 'B', 'BR', 'BLOCKQUOTE', 'DIV', 'EM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
'HR', 'I', 'LI', 'OL', 'P', 'SPAN', 'STRONG', 'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'U', 'UL'
]);
const blockedTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META']);
Array.from(parsed.body.querySelectorAll('*')).forEach(function(node) {
const tag = node.tagName;
if (!allowedTags.has(tag)) {
if (blockedTags.has(tag)) {
node.remove();
return;
}
const parent = node.parentNode;
if (!parent) return;
while (node.firstChild) parent.insertBefore(node.firstChild, node);
parent.removeChild(node);
return;
}
Array.from(node.attributes).forEach(function(attribute) {
const name = attribute.name.toLowerCase();
const allowed = tag === 'A'
? ['href', 'target', 'rel', 'title']
: (tag === 'TD' || tag === 'TH' ? ['colspan', 'rowspan'] : []);
if (!allowed.includes(name)) node.removeAttribute(attribute.name);
});
if (tag === 'A') {
const rawHref = String(node.getAttribute('href') || '').trim();
let safeHref = '';
if (/^(mailto:|tel:)/i.test(rawHref)) safeHref = rawHref;
else {
try {
const url = new URL(rawHref, window.location.origin);
if (url.protocol === 'http:' || url.protocol === 'https:') safeHref = url.href;
} catch (_) {}
}
if (safeHref) {
node.setAttribute('href', safeHref);
node.setAttribute('target', '_blank');
node.setAttribute('rel', 'noopener noreferrer');
} else {
node.removeAttribute('href');
node.removeAttribute('target');
node.removeAttribute('rel');
}
}
});
if (parsed.body.children.length === 0 && parsed.body.textContent.trim()) {
return `<p>${escapeHtml(parsed.body.textContent).replace(/\r?\n/g, '<br>')}</p>`;
}
return parsed.body.innerHTML;
} // End of sanitizeParticipationDocumentHtml

function currentParticipationDocumentRequest(request) {
return request === participationDocumentRequest &&
request.actor === String(curAuth?.id || '') &&
request.coop === String(currentMemberCoopId || '') &&
request.member === String(getActiveMemberProfileId() || '') &&
request.profileRevision === portalProfileLoadRevision &&
request.overlay === document.getElementById('participationDocumentModal') &&
request.overlay.isConnected && request.overlay.style.display === 'flex';
} // End of currentParticipationDocumentRequest

async function openParticipationDocument(eventId, trigger) {
const safeEventId = String(eventId || '').trim();
const memberUuid = getActiveMemberProfileId();
const overlay = document.getElementById('participationDocumentModal');
const title = document.getElementById('participationDocumentTitle');
const meta = document.getElementById('participationDocumentMeta');
const content = document.getElementById('participationDocumentContent');
const fullLink = document.getElementById('participationDocumentFullLink');
const signLink = document.getElementById('participationDocumentSignLink');
if (!overlay || !memberUuid || !/^[0-9a-f-]{36}$/i.test(safeEventId)) return;
closeParticipationDocument(false);
const request = {
controller:new AbortController(),
actor: String(curAuth?.id || ''), coop: String(currentMemberCoopId || ''),
member: String(memberUuid), profileRevision: portalProfileLoadRevision, overlay
};
participationDocumentRequest = request;
participationDocumentReturnFocus = trigger || document.activeElement;
document.getElementById('participationHistoryModal')?.classList.add('modal-depth-back');
overlay.style.display = 'flex';
overlay.setAttribute('aria-hidden', 'false');
if (title) title.textContent = '회의록';
if (meta) meta.textContent = '';
if (content) content.innerHTML = '<div class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm me-2"></span>회의록을 불러오는 중...</div>';
if (fullLink) { fullLink.hidden = true; fullLink.removeAttribute('href'); }
if (signLink) { signLink.hidden = true; signLink.removeAttribute('href'); }
document.getElementById('participationDocumentCloseBtn')?.focus();
try {
const { data, error } = await readPortalEntryRpc('participation_member_document_preview', {
p_member_uuid: memberUuid,
p_event_id: safeEventId
}, request.controller.signal);
if (!currentParticipationDocumentRequest(request)) return;
if (error) throw error;
if (data?.available === false) {
closeParticipationDocument();
showModal('연결된 회의록이 없거나 현재 열람할 수 없습니다.');
return;
}
if (data?.available !== true || typeof data.document_id !== 'string'
    || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.document_id)
    || typeof data.content !== 'string') throw Error('PARTICIPATION_DOCUMENT_INVALID');
if (title) title.textContent = data.title || '회의록';
const metaParts = [
participationDocumentTypeLabel(data.doc_type),
participationDocumentStatusLabel(data.status),
data.created_at ? `작성 ${formatMemberKstDateTime(data.created_at)}` : ''
].filter(Boolean);
if (data.signature_signed_at) metaParts.push(`서명 완료 ${formatMemberKstDateTime(data.signature_signed_at)}`);
if (meta) meta.textContent = metaParts.join(' · ');
const safeContent = sanitizeParticipationDocumentHtml(data.content || '');
if (content) content.innerHTML = safeContent || '<div class="text-muted">등록된 회의록 내용이 없습니다.</div>';
const id = String(data.document_id);
if (fullLink) {
const href = CoopRoutes.document({kind: 'minute', id, mode: 'direct'});
if (href) fullLink.href = href;
fullLink.hidden = !href;
}
if (signLink) {
const href = CoopRoutes.signature({id, mode: 'member'});
if (href && data.can_open_signature === true) {
signLink.href = href;
signLink.hidden = false;
}
}
} catch (error) {
if (!currentParticipationDocumentRequest(request)) return;
if (content) {
const retry = document.createElement('button');
retry.type = 'button';
retry.className = 'btn btn-sm btn-outline-secondary ms-2';
retry.textContent = '다시 조회';
retry.onclick = () => { if (currentParticipationDocumentRequest(request)) void openParticipationDocument(safeEventId, trigger); };
content.replaceChildren('회의록을 불러오지 못했습니다. ', retry);
}
}
} // End of openParticipationDocument

function closeParticipationDocument(restoreFocus = true) {
participationDocumentRequest?.controller?.abort();
participationDocumentRequest = null;
const overlay = document.getElementById('participationDocumentModal');
if (overlay) {
overlay.style.display = 'none';
overlay.setAttribute('aria-hidden', 'true');
}
const title = document.getElementById('participationDocumentTitle');
const meta = document.getElementById('participationDocumentMeta');
const content = document.getElementById('participationDocumentContent');
if (title) title.textContent = '회의록';
if (meta) meta.textContent = '';
if (content) content.replaceChildren();
['participationDocumentFullLink', 'participationDocumentSignLink'].forEach(id => {
const link = document.getElementById(id);
if (link) { link.hidden = true; link.removeAttribute('href'); }
});
document.getElementById('participationHistoryModal')?.classList.remove('modal-depth-back');
if (restoreFocus && participationDocumentReturnFocus?.isConnected && !participationDocumentReturnFocus.disabled && typeof participationDocumentReturnFocus.focus === 'function') participationDocumentReturnFocus.focus();
participationDocumentReturnFocus = null;
} // End of closeParticipationDocument

document.getElementById('participationDocumentModal')?.addEventListener('click', function(event) {
if (event.target === event.currentTarget) closeParticipationDocument();
});

async function openParticipationHistory() {
const overlay = document.getElementById('participationHistoryModal');
const list = document.getElementById('participationHistoryList');
const summary = document.getElementById('participationHistorySummary');
const memberUuid = getActiveMemberProfileId();
if (!overlay || !memberUuid) return showModal('현재 조합원 프로필을 확인하지 못했습니다.');
participationHistoryReturnFocus = document.activeElement;
participationModalPreviousBodyOverflow = document.body.style.overflow || '';
document.body.style.overflow = 'hidden';
overlay.style.display = 'flex';
overlay.classList.remove('modal-depth-back');
participationHistoryActiveTab = 'EDUCATION';
resetParticipationHistoryState(memberUuid);
syncParticipationHistoryTabs();
if (summary) summary.textContent = '불러오는 중...';
if (list) list.innerHTML = '<div class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm me-2"></span>불러오는 중...</div>';
document.getElementById('participationHistoryCloseBtn')?.focus();
try {
await loadParticipationHistoryPage('EDUCATION');
} catch (error) {
CoopSafeLog.error("openParticipationHistory failed:", error);
if (summary) summary.textContent = '조회 실패';
if (list) list.innerHTML = `<div class="text-center text-danger py-5">${escapeHtml(error?.message || '교육·회의 참여 이력을 불러오지 못했습니다.')}</div>`;
}
} // End of openParticipationHistory

function closeParticipationHistory(restoreFocus = true) {
const overlay = document.getElementById('participationHistoryModal');
const open = overlay?.style.display === 'flex';
if (!open && !participationReads) return;
resetParticipationHistoryState(null);
document.getElementById('participationHistoryList')?.replaceChildren();
document.getElementById('participationHistorySummary')?.replaceChildren();
if (overlay) overlay.style.display = 'none';
if (open) document.body.style.overflow = participationModalPreviousBodyOverflow;
if (restoreFocus && participationHistoryReturnFocus?.isConnected) participationHistoryReturnFocus.focus();
participationHistoryReturnFocus = null;
} // End of closeParticipationHistory

async function openParticipationAttachment(button) {
const safePath = String(button.dataset.participationFile || '').trim();
if (!safePath || !participationReads || participationAttachments.has(safePath)) return;
const controller = new AbortController();
participationAttachments.set(safePath,controller);
button.setAttribute('aria-busy','true');
try {
const data = await ERPReadDeadline.run(signal =>
    CoopPrivateFiles.read(_supabase,PARTICIPATION_FILES_BUCKET,safePath,signal),
    {signal:controller.signal,timeoutMs:120000});
if (controller.signal.aborted) return;
if (!data?.size) throw new Error('EMPTY_MATERIAL');
const a=document.createElement('a');
a.download=(button.dataset.participationFilename || safePath.split('/').pop()).replace(/[/\\\x00-\x1f\x7f]/g,'_');
const url=URL.createObjectURL(data);
try { a.href=url; document.body.append(a); a.click(); }
finally { a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000); }
} catch {
if (!controller.signal.aborted) showModal('강의자료를 다운로드하지 못했습니다. 다시 시도해 주세요.');
} finally {
if (participationAttachments.get(safePath)===controller) participationAttachments.delete(safePath);
button.removeAttribute('aria-busy');
}
} // End of openParticipationAttachment

function syncParticipationImageLightboxControls() {
const hasMultiple = participationImageGallery.length > 1;
const previousButton = document.getElementById('participationImageLightboxPrev');
const nextButton = document.getElementById('participationImageLightboxNext');
const meta = document.getElementById('participationImageLightboxMeta');
const image = document.getElementById('participationImageLightboxImage');
if (previousButton) previousButton.hidden = !hasMultiple;
if (nextButton) nextButton.hidden = !hasMultiple;
if (image) {
image.classList.toggle('has-navigation', hasMultiple);
image.title = hasMultiple ? '사진의 왼쪽 또는 오른쪽을 눌러 이동' : '';
}
if (meta) {
meta.hidden = !hasMultiple;
meta.textContent = hasMultiple
? `${participationImageIndex + 1} / ${participationImageGallery.length} · 좌우로 밀어 사진 넘기기`
: '';
}
} // End of syncParticipationImageLightboxControls

function preloadParticipationImage(url, signal) {
return new Promise(function(resolve, reject) {
    const probe = new Image();
    const finish = error => {
        signal.removeEventListener('abort', cancel);
        probe.onload = probe.onerror = null;
        if (error) { probe.removeAttribute('src'); reject(error); }
        else resolve(url);
    };
    const cancel = () => finish(new DOMException('조회가 중단됐습니다.', 'AbortError'));
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, {once:true});
    probe.onload = () => finish();
    probe.onerror = () => finish(new Error('사진 데이터를 불러오지 못했습니다.'));
    probe.src = url;
});
} // End of preloadParticipationImage

async function resolveParticipationGalleryUrl(item, forceRefresh, signal) {
const externalUrl = safeUrl(item?.externalUrl || '');
if (externalUrl) {
const display=CoopParticipationImages.external(externalUrl);if(display)return display;
const original=await CoopParticipationImages.linkedPath(currentMemberCoopId,item.eventId,externalUrl),displayPath=CoopParticipationImages.path(original);
if (signal.aborted) throw new DOMException('조회가 중단됐습니다.', 'AbortError');
if(forceRefresh)participationSignedUrlCache.delete(displayPath);
return getParticipationSignedUrl(displayPath);
}
    if(!item.storagePath&&item.signedUrl?.startsWith("data:"))return item.signedUrl;
const displayPath=CoopParticipationImages.path(item.storagePath);
if (forceRefresh) participationSignedUrlCache.delete(displayPath);
const signedUrl = await getParticipationSignedUrl(displayPath);
item.signedUrl = signedUrl;
return signedUrl;
} // End of resolveParticipationGalleryUrl

async function showParticipationImageAt(index) {
if (!participationImageGallery.length) return;
const normalizedIndex = (Number(index) + participationImageGallery.length) % participationImageGallery.length;
const item = participationImageGallery[normalizedIndex];
const image = document.getElementById('participationImageLightboxImage');
if (!image || !item) return;
cancelPendingPhotoOriginal();
participationImageIndex = normalizedIndex;
syncParticipationImageLightboxControls();
const loadVersion = ++participationImageLoadVersion;
participationImageRead?.abort();
const controller = participationImageRead = new AbortController();
image.removeAttribute('src');
document.getElementById('participationImageLightboxOriginal').disabled=false;
image.alt=item.alt || `행사 사진 ${normalizedIndex + 1}`;
image.classList.add('is-loading');
try {
const signedUrl = await ERPReadDeadline.run(async signal => {
    await loadPortalModules('photos');
    if (signal.aborted) return;
    const url = await resolveParticipationGalleryUrl(item, false, signal);
    if (signal.aborted) return;
    try {
        return await preloadParticipationImage(url, signal);
    } catch (firstError) {
        if (signal.aborted || url.startsWith('data:') || (item.externalUrl && CoopParticipationImages.external(item.externalUrl))) throw firstError;
        const fresh = await resolveParticipationGalleryUrl(item, true, signal);
        if (signal.aborted) return;
        return preloadParticipationImage(fresh, signal);
    }
}, {signal:controller.signal});
if (loadVersion !== participationImageLoadVersion) return;
item.signedUrl = signedUrl;
image.alt = item.alt || `행사 사진 ${normalizedIndex + 1}`;
image.src = signedUrl;
} catch (error) {
if (loadVersion !== participationImageLoadVersion) return;
image.removeAttribute('src');
const meta=document.getElementById('participationImageLightboxMeta');
meta.hidden=false;meta.textContent='미리보기를 불러오지 못했습니다. 원본 보기로 확인해 주세요.';
} finally {
if (participationImageRead === controller) participationImageRead = null;
if (loadVersion === participationImageLoadVersion) image.classList.remove('is-loading');
}
} // End of showParticipationImageAt

function cancelPendingPhotoOriginal() {
    const popup = participationPendingOriginal;
    participationPendingOriginal = null;
    try { if (popup && !popup.closed && popup.location.href === 'about:blank') popup.close(); } catch (_) {}
}

async function openParticipationPhotoOriginal() {
    const item = participationImageGallery[participationImageIndex];
    const version = participationImageLoadVersion, session = participationHistorySessionVersion;
    const button = document.getElementById('participationImageLightboxOriginal');
    if (!item || button.disabled) return;
    const current = () => version === participationImageLoadVersion &&
        session === participationHistorySessionVersion && participationImageGallery[participationImageIndex] === item;
    function hint(message) {
        const meta = document.getElementById('participationImageLightboxMeta');
        meta.hidden = false;
        meta.textContent = message;
    }
    let popup;
    try { popup = window.open('about:blank', '_blank'); } catch (_) {}
    if (!popup || popup.closed) {
        hint('팝업을 허용한 뒤 원본 보기를 다시 눌러 주세요.');
        return;
    }
    participationPendingOriginal = popup;
    button.disabled = true;
    syncParticipationImageLightboxControls();
    try {
        popup.opener = null;
        const external = safeUrl(item.externalUrl || '');
        let url;
        if (external) url = CoopDisplayImages.original(external) || external;
        else {
        url=await CoopPrivateFiles.image(_supabase,PARTICIPATION_FILES_BUCKET,item.storagePath);
        }
        if (current() && !popup.closed && popup.location.href === 'about:blank') {
        if(external)popup.location.replace(url);else CoopPrivateFiles.show(popup,url,item.storagePath.split('/').pop());
            participationPendingOriginal = null;
        }
    } catch (_) {
        if (current()) hint('원본 사진을 열지 못했습니다. 로그인과 열람 권한을 확인해 주세요.');
    } finally {
        if (participationPendingOriginal === popup) cancelPendingPhotoOriginal();
        if (current()) button.disabled = false;
    }
} // End of openParticipationPhotoOriginal

function stepParticipationImage(delta) {
if (participationImageGallery.length <= 1) return;
showParticipationImageAt(participationImageIndex + Number(delta || 0));
} // End of stepParticipationImage

function beginParticipationImageSwipe(event) {
if (participationImageGallery.length <= 1 || event.touches?.length !== 1) {
participationImageSwipeStart = null;
return;
}
const touch = event.touches[0];
participationImageSwipeStart = {
x: touch.clientX,
y: touch.clientY,
startedAt: Date.now()
};
} // End of beginParticipationImageSwipe

function endParticipationImageSwipe(event) {
const start = participationImageSwipeStart;
participationImageSwipeStart = null;
if (!start || participationImageGallery.length <= 1) return;
const touch = event.changedTouches?.[0];
if (!touch) return;
const deltaX = touch.clientX - start.x;
const deltaY = touch.clientY - start.y;
const elapsed = Date.now() - start.startedAt;
if (elapsed > 800 || Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;
stepParticipationImage(deltaX < 0 ? 1 : -1);
} // End of endParticipationImageSwipe

function cancelParticipationImageSwipe() {
participationImageSwipeStart = null;
} // End of cancelParticipationImageSwipe

async function openParticipationImageLightbox(storagePath, triggerElement) {
try {
const overlay = document.getElementById('participationImageLightbox');
const image = document.getElementById('participationImageLightboxImage');
if (!overlay || !image) return;
participationImageReturnFocus = triggerElement || document.activeElement;
const photoStrip = triggerElement?.closest?.('.participation-photo-strip');
let galleryPayload = [];
try {
galleryPayload = JSON.parse(String(triggerElement?.dataset?.participationGallery || '[]'));
} catch (_) {
galleryPayload = [];
}
if (!Array.isArray(galleryPayload)) galleryPayload = [];
const galleryButtons = photoStrip
? Array.from(photoStrip.querySelectorAll('button[data-participation-photo]'))
: (triggerElement ? [triggerElement] : []);
const thumbnail = triggerElement?.querySelector?.('img');
participationImageGallery = galleryPayload.length > 0
? galleryPayload.map(function(item, index) {
const storagePath = String(item?.storagePath || '').trim();
const externalUrl = safeUrl(item?.externalUrl || '');
const itemKey = externalUrl || storagePath;
return {
eventId:String(item?.eventId || ''),
storagePath,
externalUrl,
signedUrl: itemKey === String(triggerElement?.dataset?.participationPhoto || '').trim()
? String(thumbnail?.currentSrc || thumbnail?.src || '').trim()
: '',
alt: String(item?.alt || `행사 사진 ${index + 1}`).trim(),
trigger: triggerElement || null
};
}).filter(function(item) { return item.storagePath || item.externalUrl; })
: galleryButtons.map(function(button, index) {
const buttonThumbnail = button.querySelector('img');
const resourceKey = String(button.dataset.participationPhoto || '').trim();
const externalUrl = safeUrl(resourceKey);
return {
storagePath: externalUrl ? '' : resourceKey,
externalUrl,
signedUrl: String(buttonThumbnail?.currentSrc || buttonThumbnail?.src || '').trim(),
alt: String(button.title || buttonThumbnail?.alt || `행사 사진 ${index + 1}`).trim(),
trigger: button
};
}).filter(function(item) { return item.storagePath || item.externalUrl; });
if (!participationImageGallery.length) {
const fallbackKey = String(storagePath || '').trim();
const fallbackExternalUrl = safeUrl(fallbackKey);
participationImageGallery = [{
storagePath: fallbackExternalUrl ? '' : fallbackKey,
externalUrl: fallbackExternalUrl,
signedUrl: '',
alt: '행사 사진 크게 보기',
trigger: triggerElement || null
}].filter(function(item) { return item.storagePath || item.externalUrl; });
}
if (!participationImageGallery.length) return;
const requestedPath = String(storagePath || '').trim();
const requestedIndex = participationImageGallery.findIndex(function(item) {
return (item.externalUrl || item.storagePath) === requestedPath;
});
participationImageIndex = requestedIndex >= 0 ? requestedIndex : 0;
overlay.classList.add('show');
overlay.setAttribute('aria-hidden', 'false');
syncParticipationImageLightboxControls();
document.getElementById('participationImageLightboxClose')?.focus();
await showParticipationImageAt(participationImageIndex);
} catch (error) {
closeParticipationImageLightbox();
showModal('사진을 열지 못했습니다.\n' + (error?.message || '잠시 후 다시 시도해주세요.'));
}
} // End of openParticipationImageLightbox

function closeParticipationImageLightbox() {
const overlay = document.getElementById('participationImageLightbox');
const image = document.getElementById('participationImageLightboxImage');
if (!overlay || !overlay.classList.contains('show')) return;
overlay.classList.remove('show');
overlay.setAttribute('aria-hidden', 'true');
participationImageLoadVersion += 1;
cancelPendingPhotoOriginal();
participationImageRead?.abort();
participationImageRead = null;
image?.classList.remove('is-loading');
if (image) image.removeAttribute('src');
if (participationImageReturnFocus && typeof participationImageReturnFocus.focus === 'function') participationImageReturnFocus.focus();
participationImageReturnFocus = null;
participationImageGallery = [];
participationImageIndex = -1;
participationImageSwipeStart = null;
document.getElementById('participationImageLightboxOriginal').disabled=false;
syncParticipationImageLightboxControls();
} // End of closeParticipationImageLightbox

document.addEventListener('keydown', function(event) {
const documentOverlay = document.getElementById('participationDocumentModal');
if (documentOverlay && documentOverlay.style.display === 'flex') {
if (event.key === 'Escape') {
event.preventDefault();
event.stopImmediatePropagation();
closeParticipationDocument();
return;
}
if (event.key === 'Tab') {
const focusable = Array.from(documentOverlay.querySelectorAll('button:not([disabled]), a[href]:not([hidden])'));
if (focusable.length) {
const currentIndex = focusable.indexOf(document.activeElement);
const nextIndex = event.shiftKey
? (currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1)
: (currentIndex < 0 || currentIndex === focusable.length - 1 ? 0 : currentIndex + 1);
event.preventDefault();
event.stopImmediatePropagation();
focusable[nextIndex].focus();
}
}
return;
}
const imageOverlay = document.getElementById('participationImageLightbox');
if (imageOverlay && imageOverlay.classList.contains('show')) {
if (event.key === 'Tab') {
const focusable = [
document.getElementById('participationImageLightboxOriginal'),
document.getElementById('participationImageLightboxClose'),
document.getElementById('participationImageLightboxPrev'),
document.getElementById('participationImageLightboxNext')
].filter(function(element) { return element && !element.hidden && !element.disabled; });
if (focusable.length) {
event.preventDefault();
event.stopImmediatePropagation();
const currentIndex = focusable.indexOf(document.activeElement);
const nextIndex = event.shiftKey
? (currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1)
: (currentIndex < 0 || currentIndex === focusable.length - 1 ? 0 : currentIndex + 1);
focusable[nextIndex].focus();
}
return;
}
if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
event.preventDefault();
event.stopImmediatePropagation();
stepParticipationImage(event.key === 'ArrowLeft' ? -1 : 1);
return;
}
if (event.key !== 'Escape') return;
event.preventDefault();
event.stopImmediatePropagation();
closeParticipationImageLightbox();
return;
}
if (event.key !== 'Escape') return;
const overlay = document.getElementById('participationHistoryModal');
if (overlay && overlay.style.display === 'flex') closeParticipationHistory();
}, true);

document.getElementById('participationImageLightboxPrev')?.addEventListener('click', function() {
stepParticipationImage(-1);
});

document.getElementById('participationImageLightboxNext')?.addEventListener('click', function() {
stepParticipationImage(1);
});

document.getElementById('participationImageLightboxImage')?.addEventListener('click', function(event) {
if (participationImageGallery.length <= 1) return;
const rect = event.currentTarget.getBoundingClientRect();
stepParticipationImage(event.clientX < rect.left + (rect.width / 2) ? -1 : 1);
});

document.getElementById('participationImageLightbox')?.addEventListener('click', function(event) {
if (event.target === event.currentTarget) closeParticipationImageLightbox();
});

document.querySelector('.participation-image-lightbox-stage')?.addEventListener('touchstart', beginParticipationImageSwipe, { passive: true });
document.querySelector('.participation-image-lightbox-stage')?.addEventListener('touchend', endParticipationImageSwipe, { passive: true });
document.querySelector('.participation-image-lightbox-stage')?.addEventListener('touchcancel', cancelParticipationImageSwipe, { passive: true });

function getPendingEducationQrToken() {
try {
const token = String(new URLSearchParams(window.location.search || '').get('education_checkin') || '').trim().toLowerCase();
return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token) ? token : '';
} catch (_) {
return '';
}
} // End of getPendingEducationQrToken

function clearPendingEducationQrToken() {
try {
const url = new URL(window.location.href);
url.searchParams.delete('education_checkin');
window.history.replaceState({}, document.title, url.toString());
} catch (_) {}
} // End of clearPendingEducationQrToken

let pendingEducationConsent = null;
function dismissEducationConsent() {
  pendingEducationConsent?.close();
  pendingEducationConsent?.remove();
  pendingEducationConsent = null;
}
function requestEducationConsent(title,memberUuid,token,isCurrent) {
  dismissEducationConsent();
  const dialog = document.createElement('dialog');
  dialog.id='educationPendingConsent';
  dialog.className='custom-modal-box border-0 text-start';
  dialog.setAttribute('aria-labelledby','educationPendingTitle');
  dialog.innerHTML=`<form>
    <h4 class="h5 fw-bold mb-2" id="educationPendingTitle"></h4>
    <p class="small">가입 승인 후 조합원 참여 이력에 반영됩니다.</p>
    <div data-confirm></div>
    <details class="small mb-3"><summary>개인정보 수집·이용 자세히 보기</summary></details>
    <div class="small text-danger mb-2" role="alert"></div>
    <div class="d-flex gap-2"><button type="button" class="btn btn-light border flex-fill">취소</button>
    <button type="submit" class="btn btn-success flex-fill">출석 접수</button></div></form>`;
  const form=dialog.querySelector('form'),error=form.querySelector('[role=alert]');
  form.querySelector('h4').textContent=title+' 출석';
  for (const id of ['educationQrGuestAge','educationQrGuestPrivacy']) {
    const group=document.getElementById(id).closest('.form-check').cloneNode(true);
    group.querySelector('button')?.remove();
    const field=group.querySelector('input');
    field.id=id+'Pending';field.checked=false;
    group.querySelector('label').htmlFor=field.id;
    form.querySelector('[data-confirm]').append(group);
  }
  form.querySelector('details').append(document.querySelector('#educationGuestPrivacyModal dl').cloneNode(true));
  let busy=false;
  const owns=()=>dialog===pendingEducationConsent&&isCurrent()&&getPendingEducationQrToken()===token;
  const cancel=e=>{
    e.preventDefault();
    if(busy)return;
    if(owns())clearPendingEducationQrToken();
    dismissEducationConsent();
  };
  dialog.oncancel=cancel;form.querySelector('[type=button]').onclick=cancel;
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy||!owns()||!form.reportValidity())return;
    busy=true;error.textContent='';
    const controls=[...form.querySelectorAll('button,input')];
    controls.forEach(x=>x.disabled=true);
    try {
      const {data,error:problem}=await _supabase.rpc('participation_member_education_consent_v1',{
        p_qr_token:token,p_member_uuid:memberUuid,p_age_confirmed:form.querySelector('#educationQrGuestAgePending').checked,
        p_privacy_consent:form.querySelector('#educationQrGuestPrivacyPending').checked,p_consent_version:EDUCATION_GUEST_CONSENT_VERSION
      });
      if(!owns())return;
      if(problem||!data)throw problem||new Error();
      const message=educationQrResultMessage(data,'출석이 접수되었습니다. 가입 승인 후 참여 이력에 반영됩니다.');
      if(!message&&data.status!=='INVALID')throw new Error();
      clearPendingEducationQrToken();
      dismissEducationConsent();
      showModal(message||'유효하지 않거나 새로 발급된 QR로 교체된 링크입니다.');
    }catch(_){
      if(owns())error.textContent='출석 접수 결과를 확인하지 못했습니다. 다시 시도해 주세요.';
    }finally{busy=false;controls.forEach(x=>x.disabled=false)}
  };
  pendingEducationConsent=dialog;
  document.body.append(dialog);dialog.showModal();
}
async function handlePendingEducationQrCheckIn(memberUuid, isCurrent = () => true) {
if (pendingEducationQrCheckIn || !isCurrent()) return;
const rawToken = (() => {
try { return String(new URLSearchParams(window.location.search || '').get('education_checkin') || '').trim(); }
catch (_) { return ''; }
})();
if (!rawToken) return;
const token = getPendingEducationQrToken();
if (!token) {
clearPendingEducationQrToken();
showModal('올바르지 않은 교육 출석 QR입니다.');
return;
}

pendingEducationQrCheckIn = true;
showLoading(true, '교육 출석을 확인하는 중...');
try {
const { data, error } = await _supabase.rpc('participation_member_education_qr_check_in', {
p_qr_token: token,
p_member_uuid: memberUuid
});
if (!isCurrent()) return;
if (error) throw error;
const result = data || {};
const status = String(result.status || 'INVALID');
if (status === 'CONSENT_REQUIRED') {
requestEducationConsent(String(result.title||'교육'),memberUuid,token,isCurrent);
return;
}
if (status === 'ALREADY_RECORDED') {
clearPendingEducationQrToken();
showModal(educationQrResultMessage(result,''));
return;
}
if (status === 'CHECKED_IN' || status === 'ALREADY_ATTENDED') {
clearPendingEducationQrToken();
// An unopened activity tab will read both summaries on its first visit.
if (!portalDeferredViews?.startCards) await loadParticipationCardSummary(memberUuid);
if (!isCurrent()) return;
if (portalDeferredViews?.activity && portalDeferredViews.member === String(memberUuid)) await loadPortalBadges(portalDeferredViews);
if (!isCurrent()) return;
const title = String(result.title || '교육');
showModal(status === 'ALREADY_ATTENDED'
? `“${title}” 교육에 이미 참석 등록되어 있습니다.`
: `“${title}” 교육 참석이 등록되었습니다.`);
return;
}
if (status === 'NOT_OPEN') {
clearPendingEducationQrToken();
showModal(`“${String(result.title || '교육')}” 출석 QR은 아직 열리지 않았습니다.\n열림: ${formatMemberKstDateTime(result.opens_at)}`);
return;
}
if (status === 'CLOSED') {
clearPendingEducationQrToken();
showModal(`“${String(result.title || '교육')}” 출석 시간이 종료되었습니다.\n출석 마감: ${educationQrDeadline(result)}`);
return;
}
clearPendingEducationQrToken();
showModal('유효하지 않거나 새로 발급된 QR로 교체된 링크입니다.');
} catch (error) {
if (!isCurrent()) return;
CoopSafeLog.error("education QR check-in failed:", error);
showModal('교육 출석을 등록하지 못했습니다.\n연결 상태를 확인한 뒤 새로고침해 다시 시도해주세요.');
} finally {
pendingEducationQrCheckIn = false;
if (isCurrent()) showLoading(false);
}
} // End of handlePendingEducationQrCheckIn

// [신규] 퀵 링크 카드 노출 제어
function renderQuickLinks(member, officialIds) {
const isAdmin = isMemberPortalAdmin(member);
const revision = portalProfileLoadRevision, actor = curAuth?.id, coop = currentMemberCoopId;
const current = () => revision === portalProfileLoadRevision && actor === curAuth?.id
    && coop === currentMemberCoopId && curMem?.id === member.id;

const voteCard = document.getElementById('quickVoteCard');
const minutesSignCard = document.getElementById('quickMinutesSignCard');
const proxyCard = document.getElementById('quickAssemblyProxyCard');
const minutesViewCard = document.getElementById('quickMinutesViewCard');
const auditCard = document.getElementById('quickAuditCard');
const participationCard = document.getElementById('quickParticipationCard');
const signBadge = document.getElementById('signTodoBadge');
const docBadge = document.getElementById('docTodoBadge');
const minutesEnabled = isCoopRuntimeModuleEnabled('minutes');
const documentsEnabled = isCoopRuntimeModuleEnabled('documents');
const documentBoxEntryEnabled = documentsEnabled || isCoopRuntimeModuleEnabled('site_admin');
const signatureEnabled = isCoopRuntimeModuleEnabled('signature');

const setQuickCardVisible = (cardEl, visible) => {
    if (!cardEl || !current()) return;
    const wrapper = cardEl.parentElement;
    if (wrapper) wrapper.classList.toggle('hidden', !visible);
    if (cardEl === minutesSignCard || cardEl === proxyCard) cardEl.hidden = !visible;
    cardEl.classList.toggle('hidden', !visible);
    updateQuickLinksLayout();
};

resetMeetingQuickCards();
setQuickCardTodoState(minutesViewCard, docBadge, false);
setQuickCardVisible(participationCard, !isSiteMemberPortalProfile());
setQuickCardVisible(auditCard, false);
if (!isSiteMemberPortalProfile()) {
const desc = document.getElementById('quickParticipationDesc'), meta = document.getElementById('quickParticipationMeta');
if (desc) desc.textContent = '회의·교육 참석 기록 확인';
if (meta) { meta.textContent = '';meta.classList.add('hidden'); }

}

setQuickCardButtonState(minutesSignCard, {
descText: '서명 요청 확인',
buttonText: '서명하기',
buttonClassName: 'quick-btn btn btn-primary'
});
setQuickCardButtonState(minutesViewCard, {
descText: '공지·문서 보기',
buttonText: '문서함 열기',
buttonClassName: 'quick-btn btn btn-secondary'
});

if (!isSiteMemberPortalProfile() && !documentBoxEntryEnabled && isAdmin) {
setQuickCardVisible(minutesViewCard, true);
setQuickCardButtonState(minutesViewCard, {
descText: '현재 조합에서 문서함 모듈이 꺼져 있습니다.',
buttonText: '모듈 상태 확인',
buttonClassName: 'quick-btn btn btn-outline-secondary'
});
}

// Document box visibility is independent of the two actionable shortcuts.
setQuickCardVisible(minutesViewCard, documentBoxEntryEnabled || (!isSiteMemberPortalProfile() && isAdmin));
portalDocumentLatest = 0;
if (documentBoxEntryEnabled && minutesViewCard && docBadge && member?.id) {
    readDocumentBoxLatest().then(latest => {
        if (!current()) return;
        portalDocumentLatest = latest;
        setQuickCardTodoState(minutesViewCard, docBadge, latest > documentBoxTime(curMem.document_box_last_seen_at));
    }).catch(() => {});
}
// Both destinations act as the signed-in member, not a selected family profile.
const ownProfile = () => current() && !!actor && !!coop && getRootMemberProfileId() === member.id;
if (ownProfile()) {
    if (signatureEnabled && minutesSignCard) void hasPendingMeetingSign(officialIds, ownProfile).then(hasPending => {
        if (!ownProfile() || !isCoopRuntimeModuleEnabled('signature')) return;
        if (hasPending===null) setQuickCardButtonState(minutesSignCard, {
            descText:'서명 요청 조회 실패', buttonText:'서명함 확인'
        });
        setQuickCardVisible(minutesSignCard, hasPending!==false);
        setQuickCardTodoState(minutesSignCard, signBadge, hasPending===true);
    });
}
// Only vote, signature and document badges also appear on Summary.
const state=portalDeferredViews;
const startCards=()=>{
    if(!current() || state!==portalDeferredViews)return;
    void loadAuditPortalEntry(member, auditCard, setQuickCardVisible);
    if(!isSiteMemberPortalProfile())void loadParticipationCardSummary(member.id);
    void syncMemberEducationPilot(state?.currentProfileLoad || current);
    if (ownProfile() && minutesEnabled && proxyCard) void hasCurrentAssemblyProxy(ownProfile).then(hasPending => {
        if (ownProfile() && isCoopRuntimeModuleEnabled('minutes')) setQuickCardVisible(proxyCard, hasPending);
    });
};
if(state && window.MemberPortalPurposeController?.isDirect)state.startCards=startCards;
else startCards();

// 선거 노출은 기존 로직에서 제어 (카드 DOM만 여기서 초기화)
setQuickCardVisible(voteCard, false);
}

async function loadAuditPortalEntry(member, card, setVisible) {
    if (!card || !member) return;
    const rootProfileId = getRootMemberProfileId();
    if (rootProfileId && String(member.id) !== String(rootProfileId)) return;
    try {
        const coopId = await getCurrentMemberCoopId();
        if (!coopId) return;
        const { data, error } = await _supabase.rpc('can_view_member_audit_portal', { p_coop_id: coopId });
        if (error) throw error;
        if (curMem?.id === member.id) setVisible(card, data === true);
    } catch (error) {
        // 열람 권한 확인에 실패하면 카드를 숨긴 채 유지한다.
        CoopSafeLog.warn("audit portal access check failed:", error?.code || 'unavailable');
    }
}

function getHistoryModalRecentNotice(type, displayedCount) {
const countKeyMap = {
ledger: 'ledger',
donation: 'donations',
point: 'points',
dividend: 'dividends',
dividend_net: 'dividends'
};
const countKey = countKeyMap[type];
const totalCount = Number(globalHistoryMeta?.counts?.[countKey] || 0);
if (!countKey || totalCount <= Number(displayedCount || 0)) return '';
return `<div class="text-muted fw-normal mt-1" style="font-size:0.78rem;">전체 ${totalCount.toLocaleString()}건 중 최근 ${Number(displayedCount || 0).toLocaleString()}건을 표시합니다.</div>`;
}

// [수정] 상세 내역 모달 (디자인 개선: 글자 확대, 여백 추가, 기부금 '구분' 제거)
function capitalHistoryAmount(value) {
const amount = value == null || String(value).trim() === '' ? NaN : Number(value);
const text = Number.isFinite(amount) ? (amount > 0 ? '+' : '') + amount.toLocaleString('ko-KR') : '—';
return {text, amount, tone: amount < 0 ? 'text-danger' : amount > 0 ? 'text-success' : 'text-muted'};
}
function capitalRefundDetail(row) {
const paid = readDividendAmount(row.refund_paid);
return paid !== null && Number(row.amount)<0 ? '<div class="small text-muted">실지급 '+formatDividendMoney(paid)+'</div>' : '';
}
function openHistoryModal(type) {
if(['dividend','dividend_net'].includes(type)&&!canViewMemberDividends())return;
const titleEl = document.getElementById('historyModalTitle');
const summaryEl = document.getElementById('historyModalSummary');
const listEl = document.getElementById('historyModalList');
renderMemberHistory(type,titleEl,summaryEl,listEl);
setModalDepth(true);
document.getElementById('historyModalOverlay').style.display = 'flex';
listEl.scrollTop = 0;
}

function renderMemberHistory(type,titleEl,summaryEl,listEl) {
if(['dividend','dividend_net'].includes(type)&&!canViewMemberDividends())return;
const owner=portalHistoryOwner(), token={};
portalHistoryViews.set(listEl,token);
if (portalHistoryNeedsMore(type)) {
const label = {ledger:'출자금 변동 내역', donation:'기부금 납부 상세', point:'포인트 내역', dividend:'배당금 내역', dividend_net:'배당금 내역'};
titleEl.textContent = label[type] || '상세 내역';summaryEl.textContent = '';
listEl.textContent = '내역을 불러오는 중…';
const current = () => portalHistoryViews.get(listEl) === token && owner === portalHistoryOwner()
  && listEl.isConnected && listEl.getClientRects().length > 0;
void readPortalExpandedHistory().then(() => {
if (current()) renderMemberHistory(type,titleEl,summaryEl,listEl);
}, () => {
if (!current()) return;
const retry=document.createElement('button');retry.type='button';retry.className='btn btn-outline-secondary';retry.textContent='다시 확인';
retry.onclick=()=>renderMemberHistory(type,titleEl,summaryEl,listEl);
listEl.replaceChildren(document.createTextNode('내역을 불러오지 못했습니다. '),retry);
});
return;
}

let title = '';
let total = 0;

// [스타일 변경] table-sm 제거(여백 확보), small 제거(글자 확대), align-middle(수직 정렬)
let html = '<div class="table-responsive"><table class="table table-hover align-middle mb-0" style="font-size: 1rem;"><thead>';

// 데이터 소스 선택 및 테이블 구성
if(type === 'ledger') {
title = '💰 출자금 변동 내역';
// 날짜 - 금액 (심플 모드)
html += '<tr class="portal-capital-ledger-head"><th class="py-3 ps-3">날짜</th><th class="text-end py-3 pe-3">금액</th></tr></thead><tbody>';
const data = globalHistoryData.ledger || [];
total = Number(globalAssetSummary.total_capital || 0);

if(data.length === 0) html += '<tr><td colspan="2" class="text-center py-4 text-muted">내역이 없습니다.</td></tr>';
else {
data.forEach(item => {
const change = capitalHistoryAmount(item.amount);
html += `<tr>
                   <td class="py-3 ps-3">${formatMemberKstDate(item.deposit_date)}</td>
                   <td class="text-end fw-bold py-3 pe-3 ${change.tone}" style="font-size:1.1rem">${change.text}${capitalRefundDetail(item)}</td>
               </tr>`;
});
}
summaryEl.innerHTML = `출자금 잔액: <span class="text-success fs-5 fw-bold ms-2">${Number(total).toLocaleString()}</span>원${getHistoryModalRecentNotice(type, data.length)}`;

} else if(type === 'donation') {
title = '💖 기부금 납부 상세';
// [수정 완료] '구분' 칼럼 제거 -> 날짜 - 금액만 표시
html += '<tr class="table-danger"><th class="py-3 ps-3">날짜</th><th class="text-end py-3 pe-3">금액</th></tr></thead><tbody>';
const data = globalHistoryData.donations || [];
total = Number(globalAssetSummary.total_donation || 0);

if(data.length === 0) html += '<tr><td colspan="2" class="text-center py-4 text-muted">내역이 없습니다.</td></tr>';
else {
data.forEach(item => {
html += `<tr>
                   <td class="py-3 ps-3">${escapeHtml(item.donation_date || '')}</td>
                   <td class="text-end fw-bold py-3 pe-3 text-danger" style="font-size:1.1rem">${Number(item.amount).toLocaleString()}</td>
               </tr>`;
});
}
summaryEl.innerHTML = `총 기부액: <span class="text-danger fs-5 fw-bold ms-2">${Number(total).toLocaleString()}</span>원${getHistoryModalRecentNotice(type, data.length)}`;

} else if(type === 'point') {
title = portalActivityPointsProgram()?'🪙 기존 포인트 내역':'🪙 포인트 내역';
// 상세 모드: 날짜 - 내용 - 변동
html += '<tr class="table-warning"><th class="py-3 ps-3" style="width:30%">날짜</th><th class="py-3">내용</th><th class="text-end py-3 pe-3">변동</th></tr></thead><tbody>';
const data = globalHistoryData.points || [];
total = Number(globalAssetSummary.current_points || 0);

if(data.length === 0) html += '<tr><td colspan="3" class="text-center py-4 text-muted">내역이 없습니다.</td></tr>';
else {
data.forEach(item => {
const isPlus = item.change_amount > 0;
const style = isPlus ? 'text-primary' : 'text-danger';
const sign = isPlus ? '+' : '';
html += `<tr>
                   <td class="py-3 ps-3 text-muted" style="font-size:0.9rem">${formatMemberKstDate(item.created_at)}</td>
                   <td class="py-3 fw-bold text-dark">${escapeHtml(item.reason || item.transaction_type || '')}</td>
                   <td class="text-end fw-bold py-3 pe-3 ${style}" style="font-size:1.1rem">${sign}${Number(item.change_amount).toLocaleString()}</td>
               </tr>`;
});
}
summaryEl.innerHTML = `현재 잔액: <span class="text-dark fs-5 fw-bold ms-2">${Number(total).toLocaleString()}</span> P${getHistoryModalRecentNotice(type, data.length)}`;

} else if(type === 'dividend' || type === 'dividend_net') {
const showNet = type === 'dividend_net';
title = showNet ? '📉 배당금(세후) 내역' : '📈 배당금(세전) 내역';
const data = globalHistoryData.dividends || [];
const totalGross = Number(globalAssetSummary.total_dividend_gross || 0);
const totalTax = Number(globalAssetSummary.total_dividend_tax || 0);
const totalNet = Number(globalAssetSummary.total_dividend_net || 0);

html = '<div class="p-2 p-sm-3">';
if(data.length === 0) html += '<div class="text-center py-4 text-muted">내역이 없습니다.</div>';
else {
data.forEach(item => {
const gross = getDividendGross(item);
const tax = formatDividendTaxDetail(item);
const net = getDividendNet(item);
const capitalGross = readDividendAmount(item.capital_dividend_gross);
const usageGross = readDividendAmount(item.usage_dividend_gross);
const incomeTax = formatDividendMoney(readDividendAmount(item.income_tax_amount));
const localIncomeTax = formatDividendMoney(readDividendAmount(item.local_income_tax_amount));
const dateLabel = getDividendDateLabel(item);
const statusLabel = getDividendPaymentStatusLabel(item);
const accountDeadline = item.account_change_deadline ? formatMemberKstDateTime(item.account_change_deadline) : '-';
const accountDisplay = item.payment_account_display || '';
const safeAccountDisplay = escapeHtml(accountDisplay);
const accountWarning = accountDisplay === '미등록' && !item.paid_at && ['READY','HELD'].includes(item.payment_status) && (!item.account_change_deadline || Date.parse(item.account_change_deadline)>Date.now())
? '<div class="alert alert-warning py-2 px-3 small mt-3 mb-0">지급 계좌가 등록되지 않았습니다. 계좌 마감 전까지 내 정보에서 등록해 주세요.</div>'
: '';
html += `<section class="border rounded-3 p-3 mb-3 bg-white shadow-sm">
                   <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
                       <div>
                           <div class="fw-bold text-primary">${escapeHtml(String(item.fiscal_year ?? "—"))}년 배당금</div>
                           <div class="small text-muted">${dateLabel} ${getDividendDisplayDate(item)} · ${statusLabel}</div>
                       </div>
                       <div class="fw-bold ${showNet ? 'text-success' : 'text-primary'} text-end">${formatDividendMoney(showNet ? net : gross)}</div>
                   </div>
                   <div class="row g-2 small">
                       <div class="col-6"><div class="bg-light rounded p-2 h-100"><div class="text-muted">출자금 배당</div><div class="fw-bold">${formatDividendMoney(capitalGross)}</div></div></div>
                       <div class="col-6"><div class="bg-light rounded p-2 h-100"><div class="text-muted">이용실적 배당</div><div class="fw-bold">${formatDividendMoney(usageGross)}</div></div></div>
                       <div class="col-6"><div class="border rounded p-2 h-100"><div class="text-muted">세전 배당금</div><div class="fw-bold text-primary">${Number(gross).toLocaleString()}원</div></div></div>
                       <div class="col-6"><div class="border rounded p-2 h-100"><div class="text-muted">세후 배당금</div><div class="fw-bold text-success">${formatDividendMoney(net)}</div></div></div>
                       <div class="col-6"><div class="border rounded p-2 h-100"><div class="text-muted">소득세</div><div class="fw-bold text-danger">${incomeTax}</div></div></div>
                       <div class="col-6"><div class="border rounded p-2 h-100"><div class="text-muted">지방소득세</div><div class="fw-bold text-danger">${localIncomeTax}</div></div></div>
                   </div>
                   <div class="small mt-3 pt-3 border-top">
                       ${accountDisplay ? `<div class="d-flex justify-content-between gap-3"><span class="text-muted">지급 계좌</span><strong class="text-end">${safeAccountDisplay}</strong></div>` : ''}
                       ${item.account_change_deadline && !item.paid_at && item.payment_status!=='CANCELED' ? `<div class="d-flex justify-content-between gap-3 mt-1"><span class="text-muted">계좌 등록·변경 마감</span><strong class="text-end">${accountDeadline}</strong></div>` : ''}
                       <div class="d-flex justify-content-between gap-3 mt-1"><span class="text-muted flex-shrink-0">원천세</span><strong class="text-danger text-end">${tax}</strong></div>
                   </div>
                   ${accountWarning}
               </section>`;
});
}
html += '</div>';
summaryEl.innerHTML = `누적 세전: <span class="text-primary fs-6 fw-bold ms-2">${Number(totalGross).toLocaleString()}</span>원
 / 세액: <span class="text-danger fs-6 fw-bold ms-2">${Number(totalTax).toLocaleString()}</span>원
 / 세후: <span class="text-success fs-6 fw-bold ms-2">${Number(totalNet).toLocaleString()}</span>원${getHistoryModalRecentNotice(type, data.length)}`;
}

if(type !== 'dividend' && type !== 'dividend_net') html += '</tbody></table></div>';

titleEl.innerText = title;
listEl.innerHTML = html;

}

// [수정된 버전] 통합 타임라인 렌더링 (수정/취소 버튼 로직 포함)
function getApplicationReasonText(app, member = curMem) {
const reason = String(app?.reason || '').trim();
if (app?.type !== 'connect') return reason;
const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const target = reason.match(new RegExp('\\bTarget\\s*:\\s*\\[?(' + uuidPattern + ')\\]?', 'i'));
const namedTarget = target && String(member?.id || '').toLowerCase() === target[1].toLowerCase()
    ? String(member?.name || '').trim() : '';
if (namedTarget) return `${namedTarget} 계정 연결 신청`;
const readable = reason.replace(new RegExp('\\bTarget\\s*:\\s*\\[?' + uuidPattern + '\\]?', 'ig'), '')
    .replace(new RegExp(uuidPattern, 'ig'), '').replace(/^[\s\[\]:;,|\-]+|[\s\[\]:;,|\-]+$/g, '').trim();
if (readable && !/^Target\s*:/i.test(readable)) return readable;
return '계정 연결 신청(대상명 기록 없음)';
}

function renderTimeline(ledger, apps, donations, points, dividends) {
const list = document.getElementById('timelineList');
const items = [];

// ---------------------------------------------------------
// 1. 출자금 (Ledger)
// ---------------------------------------------------------
ledger.forEach(d => {
const change = capitalHistoryAmount(d.amount);
const isApprovedExtraCapitalDeposit = change.amount > 0 && d.note === '추가 출자 (신청 승인)';
const timelineItemClass = isApprovedExtraCapitalDeposit
    ? 'timeline-item timeline-item--capital-confirmation'
    : 'timeline-item';
const timelineTitle = isApprovedExtraCapitalDeposit
    ? '출자금 입금 확인'
    : change.amount < 0 ? '출자금 차감' : change.amount > 0 ? '출자금 입금' : '출자금 변동';

items.push({
ts: portalHistorySortTime(d.deposit_date),
dateStr: formatMemberKstDate(d.deposit_date),
html: `
               <div class="${timelineItemClass}">
                   <div class="timeline-date">${formatMemberKstDate(d.deposit_date)}</div>
                   <div class="timeline-content">
                       <h6 class="fw-bold ${change.tone}"><i class="bi bi-piggy-bank me-1"></i>${timelineTitle}</h6>
                       <p class="text-dark fw-bold">${change.text}${Number.isFinite(change.amount) ? '원' : ''}</p>${capitalRefundDetail(d)}
                   </div>
               </div>`
});
});

// ---------------------------------------------------------
// 2. 신청 내역 (Apps) - ★ 수정/취소 버튼 핵심 로직
// ---------------------------------------------------------
const appTypeMap = { 'extra': '추가출자', 'reduction': '감자신청', 'withdraw': '탈퇴신청', 'connect': '계정연결' };

apps.forEach(app => {
let statusBadge = '';
let actionBtns = '';
const safeApplicationReason = escapeHtml(getApplicationReasonText(app));
const safeRejectionReason = escapeHtml(app.rejection_reason || '');
const isBusinessApplication = ['extra', 'reduction', 'withdraw'].includes(app.type);

// (1) 상태 뱃지 결정
if (app.status === 'approved') {
statusBadge = '<span class="badge bg-success">승인</span>';
} else if (app.status === 'rejected') {
statusBadge = isBusinessApplication
? '<span class="badge bg-danger">신청 미승인</span>'
: '<span class="badge bg-danger">거절됨</span>';
} else if (app.status === 'cancelled') {
statusBadge = '<span class="badge bg-secondary">취소됨</span>';
} else {
// Pending(검토중) 상태일 때만 버튼 로직 진입
statusBadge = '<span class="badge bg-warning text-dark">검토중</span>';

// (2) 버튼 생성 로직
// 계정연결(connect)은 로직이 다르므로 제외
if (app.type !== 'connect') {
const canModify = canEditContributionRequest(app.type);

// 버튼 HTML 조립
const safeAppType = escapeJsString(app.type || '');
const safeApplicationId = /^[1-9][0-9]*$/.test(String(app.id)) ? String(app.id) : '';
if(safeApplicationId)
actionBtns = `
               <div class="mt-2 text-end">
                   ${canModify ? `<button class="btn btn-sm btn-outline-primary py-0 px-2 me-1" style="font-size:0.8rem;" onclick="openModifyModal(${app.id}, '${safeAppType}', ${app.amount})">수정</button>` : ''}
                   <button class="btn btn-sm btn-outline-secondary py-0 px-2" style="font-size:0.8rem;" onclick="cancelApp('${safeApplicationId}')">취소</button>
               </div>`;
}
}

items.push({
ts: app.created_at ? new Date(app.created_at).getTime() : 0,
dateStr: formatMemberKstDate(app.created_at),
html: `
               <div class="timeline-item" style="border-left-color: #ff9800;">
                   <div class="timeline-date">${formatMemberKstDate(app.created_at)}</div>
                   <div class="timeline-content">
                       <div class="d-flex justify-content-between align-items-start">
                           <span class="fw-bold">[신청] ${appTypeMap[app.type] || app.type}</span>
                           ${statusBadge}
                       </div>
                       <p class="small text-muted mb-0 mt-1">
                           ${app.amount > 0 ? Number(app.amount).toLocaleString()+'원' : ''} 
                           ${safeApplicationReason ? '<br>'+(app.type === 'connect' ? '신청 내용: ' : '신청 사유: ')+safeApplicationReason : ''}
                           ${app.status === 'rejected' && isBusinessApplication ? '<br><span class="text-danger">미승인 사유: '+(safeRejectionReason || '기존 처리 건으로 사유 기록 없음')+'</span>' : ''}
                       </p>
                       ${actionBtns}
                   </div>
               </div>`
});
});

// ---------------------------------------------------------
// 3. 기부금 (Donations)
// ---------------------------------------------------------
donations.forEach(d => {
items.push({
ts: portalHistorySortTime(d.donation_date),
dateStr: d.donation_date,
html: `
               <div class="timeline-item" style="border-left-color: #E91E63;">
                   <div class="timeline-date">${escapeHtml(d.donation_date || '')}</div>
                   <div class="timeline-content">
                       <h6 class="fw-bold" style="color:#E91E63"><i class="bi bi-heart-fill me-1"></i>기부금 납부</h6>
                       <p class="fw-bold">${Number(d.amount).toLocaleString()}원 <small class="fw-normal text-muted">(${escapeHtml(d.type || '일반')})</small></p>
                   </div>
               </div>`
});
});

// ---------------------------------------------------------
// 4. 포인트 (Points)
// ---------------------------------------------------------
points.forEach(p => {
const isPlus = p.change_amount > 0;
const color = isPlus ? '#FF9800' : '#757575';
items.push({
ts: p.created_at ? new Date(p.created_at).getTime() : 0,
dateStr: formatMemberKstDate(p.created_at),
html: `
               <div class="timeline-item" style="border-left-color: ${color};">
                   <div class="timeline-date">${formatMemberKstDate(p.created_at)}</div>
                   <div class="timeline-content">
                       <h6 class="fw-bold" style="color:${color}"><i class="bi bi-coin me-1"></i>${portalActivityPointsProgram()?'기존 포인트':'포인트'} ${escapeHtml(p.transaction_type || '')}</h6>
                       <p class="fw-bold">${isPlus?'+':''}${Number(p.change_amount).toLocaleString()}P <small class="fw-normal text-muted">(${escapeHtml(p.reason || '')})</small></p>
                   </div>
               </div>`
});
});

// ---------------------------------------------------------
// 5. 배당금 (Dividends)
// ---------------------------------------------------------
dividends.forEach(d => {
const gross = getDividendGross(d);
const tax = formatDividendTaxDetail(d, true);
const net = getDividendNet(d);
const displayDate = getDividendDisplayDate(d);
const dateLabel = getDividendDateLabel(d);
const statusLabel = getDividendPaymentStatusLabel(d);
const timelineTitle = getDividendTimelineTitle(d);
items.push({
ts: getDividendSortTime(d),
dateStr: displayDate,
html: `
               <div class="timeline-item" style="border-left-color: #1976D2;">
                   <div class="timeline-date">${displayDate}</div>
                   <div class="timeline-content">
                       <h6 class="fw-bold text-primary"><i class="bi bi-graph-up-arrow me-1"></i>${timelineTitle} (${d.fiscal_year}년도)</h6>
                       <p class="fw-bold mb-1">세전 ${Number(gross).toLocaleString()}원 / 세후 ${formatDividendMoney(net)}</p>
                       <p class="small text-muted mb-0">${dateLabel} ${displayDate} · ${statusLabel} · 원천세 ${tax}</p>
                   </div>
               </div>`
});
});

// ---------------------------------------------------------
// 6. 정렬 (최신순) 및 렌더링
// ---------------------------------------------------------
items.sort((a, b) => b.ts - a.ts);

if(items.length === 0) {
list.innerHTML = '<div class="text-center text-muted py-5">활동 내역이 없습니다.</div>';
} else {
list.innerHTML = items.map(i => i.html).join('');
}
}

function portalApplicationWriteScope() {
if(memberAccessContext?.access_mode==='expelled')return null;
if(memberAccessContext?.access_mode==='former'){
    const {profile_id:member,coop_id:coop}=memberAccessContext;
    if(!curAuth?.id||!coop||!member||member!==getRootMemberProfileId())return null;
    return {key:JSON.stringify([JSON.stringify([String(curAuth.id),String(coop)]),String(member)]),member,coop,former:true};
}
const state=portalApplicationState;
if(!currentPortalApplicationState(state))return null;
return {key:state.key, member:state.member, coop:JSON.parse(state.owner)[1]};
}
function portalApplicationWriteRecovery(scope) {
return window.ERPRecoverableWrite.create({
    key:'coop.portal.apply.v1:'+scope.key,
    valid:entry=>['extra','reduction','withdraw','cancel','rejoin'].includes(entry.action)
        && (entry.action==='cancel'?/^[1-9][0-9]*$/.test(entry.target||''):entry.target===null),
    verify:(entry,data)=>data?.verified===true&&data.request_id===entry.request
        &&data.member_id===scope.member&&data.action===entry.action&&data.target_id===entry.target
        &&typeof data.applied==='boolean'&&(data.action==='cancel'&&!data.applied
            ?data.application_id===null:/^[1-9][0-9]*$/.test(String(data.application_id||'')))
        &&(data.action!=='cancel'||!data.applied||data.application_id===entry.target)
});
}
function renderPortalApplicationWriteResult() {
const scope=portalApplicationWriteScope();
const formerPanel=document.getElementById('formerRejoinWriteResult'), applicationPanel=document.getElementById('portalApplicationWriteResult');
const panel=scope?.former?formerPanel:applicationPanel, inactive=scope?.former?applicationPanel:formerPanel;
if(inactive)inactive.hidden=true;
if(!panel)return;
const pending=scope&&portalApplicationWriteRecovery(scope).read();
const job=scope&&portalApplicationWriteJob?.scope.key===scope.key?portalApplicationWriteJob:null;
const feedback=scope&&portalApplicationWriteFeedback?.key===scope.key?portalApplicationWriteFeedback.message:'';
panel.hidden=!(job||feedback||pending?.entry||pending?.blocked);
document.getElementById(scope?.former?'formerRejoinWriteStatus':'portalApplicationWriteStatus').textContent=job
    ? (job.checking?'신청 처리 결과를 확인하는 중입니다…':'신청을 처리하는 중입니다…')
    : pending?.blocked?'신청 처리 결과를 안전하게 확인할 수 없습니다.'
    : feedback||(pending?.entry?'이전 신청의 처리 결과를 먼저 확인해 주세요.':'');
const button=document.getElementById(scope?.former?'formerRejoinWriteCheck':'portalApplicationWriteCheck');
button.hidden=!pending?.entry;
button.disabled=!!job;
if(scope?.former){
    const submit=document.getElementById('formerRejoinSubmit');
    if(submit)submit.disabled=!!job||!!pending?.entry||!!pending?.blocked;
}
}
function checkPortalApplicationWrite() {
const scope=portalApplicationWriteScope();
if(scope&&portalApplicationWriteRecovery(scope).read().entry)return runPortalApplicationWrite(scope);
}
window.addEventListener('storage',event=>{
const scope=portalApplicationWriteScope();
if(scope&&(!event.key||event.key==='coop.portal.apply.v1:'+scope.key))renderPortalApplicationWriteResult();
});
function runPortalApplicationWrite(scope, facts, payload={}, draft=null) {
const start=()=>runPortalApplicationWriteLocked(scope,facts,payload,draft);
if(!navigator.locks?.request)return start();
return navigator.locks.request('coop.portal.apply.operation.v1:'+scope.key,{ifAvailable:true},lock=>{
    if(lock)return start();
    if(portalApplicationWriteScope()?.key===scope.key){
        portalApplicationWriteFeedback={key:scope.key,message:'다른 창에서 신청을 처리 중입니다. 처리 결과를 확인해 주세요.'};
        renderPortalApplicationWriteResult();
    }
}).catch(()=>{
    if(portalApplicationWriteScope()?.key!==scope.key)return;
    portalApplicationWriteFeedback={key:scope.key,message:'신청 처리 결과를 확인해 주세요.'};
    renderPortalApplicationWriteResult();
});
}
async function runPortalApplicationWriteLocked(scope, facts, payload, draft) {
const current=()=>portalApplicationWriteScope()?.key===scope.key;
if(!current()||portalApplicationWritePending)return;
if(facts?.action==='rejoin'&&!portalApplicationWriteScope()?.former)return;
const recovery=portalApplicationWriteRecovery(scope);
const previous=recovery.read();
if(previous.blocked||!previous.entry&&!facts){renderPortalApplicationWriteResult();return;}
const job={scope,checking:!!previous.entry||!facts};
const lock=(previous.entry?.action||facts.action)==='cancel'?'cancelApplication':'submitApplication';
portalApplicationWriteJob=job;
window.__memberAppLocks[lock]=true;
portalApplicationWritePending=true;
portalApplicationWriteFeedback=null;
renderPortalApplicationWriteResult();
let refresh=false;
try {
    const rpc=(operation,entry)=>_supabase.rpc('erp_portal_application_request',{
        p_operation:operation,p_coop:scope.coop,p_member:scope.member,p_action:entry.action,
        p_application:entry.target,p_request:entry.request,p_payload:operation==='commit'?payload:{}
    });
    const check=()=>{
        job.checking=true;
        if(current())renderPortalApplicationWriteResult();
        return recovery.confirm(current,entry=>rpc('result',entry));
    };
    let result=previous.entry?await check():await recovery.start(facts,
        ()=>current()&&(!draft||currentPortalApplicationRequest(draft)),entry=>{
            if(draft)portalApplicationSubmittedDraft={request:entry.request,draft};
            return rpc('commit',entry);
        });
    const firstError=result.error;
    if(!previous.entry&&['processing','unknown','blocked'].includes(result.state)&&current()&&recovery.read().entry)
        result=await check();
    if(!current())return;

    let message;
    if(result.state==='saved'){
        const {action,request}=result.entry,{application_id:id,applied}=result.data;
        const submitted=portalApplicationSubmittedDraft?.request===request?portalApplicationSubmittedDraft.draft:null;
        if(submitted)portalApplicationSubmittedDraft=null;
        if(applied){
            if(submitted)finishPortalApplicationDraft(submitted);
            // Only the original transition, not a duplicate pending application,
            // reaches the existing notification path. Serialize local recovery
            // in supporting browsers so two result checks do not notify twice.
            if(action==='cancel')void notifyMemberApplicationAdmins(id,'application_cancelled');
            else {
                void notifyMemberApplicationAdmins(id);
                if(action==='extra')void notifyExtraCapitalApplicantKakao(id);
            }
        }
        message=action==='cancel'?(applied?'취소되었습니다.':'이미 처리되었거나 취소할 수 없는 신청입니다.')
            :action==='rejoin'?(applied?'재가입 신청이 접수되었습니다. 사무국의 확인을 기다려주세요.':'이미 접수된 재가입 신청이 있습니다.')
            :applied?'신청되었습니다.':'이미 동일한 신청이 접수되어 있습니다. 처리 결과를 기다려 주세요.';
        if(action==='rejoin'&&portalApplicationWriteScope()?.former)
            document.getElementById('formerRejoinPanel')?.classList.add('hidden');
        refresh=true;
    }else if(result.state==='not_received'){
        if(portalApplicationSubmittedDraft?.request===result.entry?.request)portalApplicationSubmittedDraft=null;
        const action=result.entry?.action;
        message=(firstError&&(firstError.hint||CoopMemberCapital.errorMessage(firstError)))
            ||(action==='cancel'?'취소 요청이 접수되지 않았습니다. 신청 내역을 확인한 뒤 다시 취소해 주세요.'
                :'신청 요청이 접수되지 않았습니다. 입력 내용을 확인한 뒤 다시 신청해 주세요.');
        refresh=action==='cancel';
    }else if(result.state==='not_sent'){
        message='요청을 보내지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.';
    }else if(result.state==='processing'){
        message='서버에서 처리 중입니다. 다시 보내지 말고 처리 결과를 확인해 주세요.';
    }else{
        message=recovery.read().entry?'응답을 확인하지 못했습니다. 다시 보내지 말고 처리 결과를 확인해 주세요.':'신청 내용을 다시 확인해 주세요.';
    }
    portalApplicationWriteFeedback={key:scope.key,message};
    if(result.state==='saved')showModal(message);
}finally{
    if(portalApplicationWriteJob===job){
        portalApplicationWriteJob=null;
        portalApplicationWritePending=false;
        window.__memberAppLocks[lock]=false;
        if(current()){
            renderPortalApplicationWriteResult();
            if(refresh){
                if(portalApplicationWriteScope()?.former)void renderFormerMemberPortal(current);
                else void reloadDashboard();
            }
        }
    }
}
}
async function cancelApp(appId) {
const scope=portalApplicationWriteScope(),target=String(appId||'');
if(!scope||!/^[1-9][0-9]*$/.test(target)||portalApplicationWritePending)return;
if(portalApplicationWriteRecovery(scope).read().entry)return checkPortalApplicationWrite();
showConfirmModal('신청을 취소하시겠습니까?',()=>void runPortalApplicationWrite(scope,{action:'cancel',target}));
} // End of cancelApp

// [수정] 신청 로직 (스마트 새로고침 적용)
async function notifyMemberApplicationAdmins(applicationId, eventType = 'application') {
const safeApplicationId = Number(applicationId || 0);
const safeEventType = String(eventType || '').trim();
const supportedEventTypes = ['application', 'application_modified', 'application_cancelled'];
if (!Number.isInteger(safeApplicationId) || safeApplicationId <= 0) return;
if (!supportedEventTypes.includes(safeEventType)) return;
if (!_supabase?.functions || typeof _supabase.functions.invoke !== 'function') return;

try {
const { data, error } = await _supabase.functions.invoke('erp-member-request-alert', {
body: {
eventType: safeEventType,
applicationId: safeApplicationId
}
});

if (error) throw error;
if (data && data.ok === false && !data.skipped) {
CoopSafeLog.warn("[membermanage] operation failed", `[member-request-alert] ${safeEventType} admin telegram skipped:`);
}
} catch (error) {
CoopSafeLog.warn("[membermanage] operation failed", `[member-request-alert] ${safeEventType} admin telegram skipped:`);
}
} // End of notifyMemberApplicationAdmins

async function notifyExtraCapitalApplicantKakao(applicationId) {
const safeApplicationId = Number(applicationId || 0);
if (!Number.isInteger(safeApplicationId) || safeApplicationId <= 0) return;
if (!_supabase?.functions || typeof _supabase.functions.invoke !== 'function') return;

try {
const { data, error } = await _supabase.functions.invoke('send-extra-capital-kakao', {
body: {
applicationId: safeApplicationId
}
});

if (error) throw error;
if (data && data.ok === false) {
CoopSafeLog.warn("[extra-capital-kakao] applicant notice skipped:", data);
}
} catch (error) {
CoopSafeLog.warn("[extra-capital-kakao] applicant notice skipped:", error?.message || error);
}
} // End of notifyExtraCapitalApplicantKakao

async function submitApplication(type) {
if (type === 'extra' && needsInitialContribution(curMem)) return;
const scope=portalApplicationWriteScope();
if(!scope)return;
const pending=portalApplicationWriteRecovery(scope).read();
if(pending.entry)return checkPortalApplicationWrite();
if(pending.blocked){renderPortalApplicationWriteResult();return;}
if (type === 'withdraw' && (!curMem || String(curMem.id) !== String(getRootMemberProfileId() || '')
    || (curMem.auth_user_id && String(curMem.auth_user_id) !== String(curAuth?.id || '')))) return showModal('본인 프로필에서 탈퇴를 신청해주세요.');
const request = capturePortalApplication(type);
if (!request) return;
let amount = 0, reason = '';
const totalCap = Number(request.member.total_capital || 0);
let rules;
if (type === 'extra' || type === 'reduction') {
const field = document.getElementById(type === 'extra' ? 'exAmount' : 'redAmount');
if (!validPortalApplicationAmount(type,true)) return;
const proposed = portalContributionAmount(field);
if (!Number.isSafeInteger(proposed) || proposed <= 0) return showModal('금액을 올바르게 입력해주세요.');
try { rules = await loadMemberCapitalRules(); }
catch (_) { if(currentPortalApplicationRequest(request)) showModal('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.'); return; }
}
if (!currentPortalApplicationRequest(request)) return;

if(type === 'reduction') applyPortalReductionLimit(rules);
if(type === 'extra') {
const input = document.getElementById('exAmount');
if (!input.reportValidity()) return;
amount = portalContributionAmount(input);
if(!CoopMemberCapital.valid(amount, rules, false)) return showModal(`${rules.unit.toLocaleString()}원 단위로 입력해주세요.`);
if(!CoopMemberCapital.withinLimit(amount,rules,Math.max(totalCap,0))) return showModal(CoopMemberCapital.limitWarning(rules,Math.max(totalCap,0),true));
} 
else if(type === 'reduction') {
const input = document.getElementById('redAmount');
if (!input.reportValidity()) return;
amount = portalContributionAmount(input);
if(!CoopMemberCapital.valid(amount, rules, false)) return showModal(`${rules.unit.toLocaleString()}원 단위로 입력해주세요.`);
if(totalCap - amount < rules.minimum) return showModal(`잔액 ${rules.minimum.toLocaleString()}원 이상 유지해야 합니다.
(현재: ${totalCap.toLocaleString()}원)`);
if(!document.getElementById('checkRedAgree').checked) return showModal('안내 사항에 동의해주세요.');
} 
else if(type === 'withdraw') {
reason = document.getElementById('wdReason').value.trim();
if(!reason) return showModal('사유를 입력해주세요.');
if(!document.getElementById('checkWdAgree').checked) return showModal('동의 항목에 체크해주세요.');
}

showConfirmModal('신청서를 제출하시겠습니까?', () => {
if(!currentPortalApplicationRequest(request))return;
const payload=type==='withdraw'?{reason}:{amount:String(amount)};
void runPortalApplicationWrite(scope,{action:type,target:null},payload,request);
});
if (type === 'extra') showExtraCapitalConfirmation(request, amount);
}

// [수정] 프로필 저장 (가족 간 전화번호 중복 허용 로직 추가)
async function memberProfileReceipt(state) {
if (state.receipt) return state.receipt;
await portalFeatureAssets.load('certificateRequest');
const [actor,coop] = JSON.parse(state.owner);
const receipt = await window.CoopWriteReceipt.create('member-profile',[actor,coop,state.member],{
    verify:(data,entry)=>data.request_id===entry.request
});
const rpc = (action,entry,changes) => {
    const request = _supabase.rpc('member_my_profile_write',{
        p_action:action,p_coop:coop,p_member:state.member,p_request:entry.request,
        ...(action==='save'?{p_changes:{patch:changes,...(hasPortalBankChanges(changes)?{bank_revision:state.bankRevision}:{})}}:{})
    });
    return typeof request?.retry==='function'?request.retry(false):request;
};
return (state.receipt = {read:receipt.read,release:receipt.release,
    async start(current,values){
        let request;
        const outcome=await receipt.start({},current,entry=>{request=entry.request;return rpc('save',entry,values);});
        return {...outcome,request};
    },
    check:current=>receipt.check(current,entry=>rpc('result',entry)),
    async checkSubmitted(current,request){
        const entry={request};
        try{
            const {data,error}=await ERPReadDeadline.run(signal=>ERPReadDeadline.query(rpc('result',entry),signal));
            if(!current())return {state:'cancelled'};
            if(error||data?.request_id!==request)return {state:'unknown',error};
            return {state:['saved','not_received','processing'].includes(data.state)?data.state:'unknown',entry,data};
        }catch(error){return current()?{state:'unknown',error}:{state:'cancelled'};}
    }});
}

function syncPortalProfileWriteButton(state) {
    if (!isCurrentPortalProfileEditor(state) || !state.editing) return;
    syncPortalProfileBankConflict(state);
    if (!state.receipt) {
        void memberProfileReceipt(state).then(()=>syncPortalProfileWriteButton(state)).catch(()=>{});
        return;
    }
    document.getElementById('btnSaveProfile').textContent=state.receipt.read().entry||portalProfileSubmitted.has(state.key)?'저장 결과 확인':'저장';
}

function finishPortalProfileWrite(attempt) {
    if (portalProfileWriteAttempt!==attempt) return;
    portalProfileWriteAttempt=null;
    portalProfileSaving=false;
    attempt.controls.forEach(([node,disabled])=>{if(node.isConnected)node.disabled=disabled;});
    showLoading(false);
}

// Only for a freshly acknowledged personal contact patch. A recheck, a changed
// account/bank revision or an unavailable row takes the normal full refresh path.
async function refreshSavedPersonalContact(state, current) {
    const before=curMem;
    if(before?.id!==getRootMemberProfileId() || before.member_type!=='개인')return false;
    const identity=['id','coop_id','member_id','auth_user_id','manager_id','member_type','status','portal_bank_revision'];
    let result;
    try {
        result=await ERPReadDeadline.run(signal=>ERPReadDeadline.query(_supabase.from('coop_members')
            .select([...identity,'phone','address'].join(','))
            .eq('coop_id',before.coop_id).eq('id',state.member).maybeSingle(),signal),{timeoutMs:5000});
    } catch { return false; }
    const row=result?.data;
    if(!current() || before!==curMem || result?.error || !row || !portalProfileSelectable(row)
        || !Object.hasOwn(row,'phone') || !Object.hasOwn(row,'address')
        || identity.some(key=>(before[key]??null)!==(row[key]??null)))return false;
    before.phone=row.phone;
    before.address=row.address;
    setText('viewPhoneBox',row.phone);
    setText('viewAddressBox',row.address);
    setVal('editPhone',row.phone);
    setVal('editAddrMain',row.address);
    setVal('editAddrDetail','');
    state.baseline=portalProfileSnapshot();
    if(portalDeferredViews?.profile)void refreshMemberInformation(before);
    return true;
}

async function executePortalProfileWrite(state, receipt, submitted=null, values=null) {
const checkOnly=submitted===null;
if (portalProfileSaving || !isCurrentPortalProfileEditor(state) || !state.editing) return;
const controls = [...portalProfileFields(), ...document.querySelectorAll('#profileSwitcher button,#btnEditProfile,#btnSaveProfile,#btnCancelEdit')]
    .map(node => [node,node.disabled]);
const attempt={controls};
portalProfileWriteAttempt=attempt;
portalProfileSaving=true;
controls.forEach(([node])=>{node.disabled=true;});
const current=()=>portalProfileWriteAttempt===attempt&&isCurrentPortalProfileEditor(state);
const showChecking=()=>showLoading(true,'이전 저장 결과 확인 중...');
if(checkOnly)showChecking();else showLoading(true,'저장 중...');
let refresh=false,returnTo=null;
try {
    let outcome;
    if (checkOnly || receipt.read().entry) {
        showChecking();
        const sent=portalProfileSubmitted.get(state.key);
        outcome=sent&&receipt.read().entry?.request!==sent.request
            ?await receipt.checkSubmitted(current,sent.request):await receipt.check(current);
    } else {
        outcome=await receipt.start(current,values);
        if (!current()) return;
        const pending=receipt.read().entry;
        // Record only fields actually submitted. Keep this through profile
        // switches, but never put any of these field values in web storage.
        if(outcome.request&&['unknown','saved','processing'].includes(outcome.state)){
            const groups=portalProfileControlGroups(curMem?.member_type==='단체');
            const fields=new Set(Object.keys(values).flatMap(key=>groups[key]||[]));
            portalProfileSubmitted.set(state.key,{request:outcome.request,inputs:submitted.filter(([id])=>fields.has(id))});
        }
        if (pending && (outcome.state==='blocked'||outcome.state==='unknown'&&pending.request===outcome.request)) {
            showChecking();
            outcome=await receipt.check(current);
        }
    }
    if (!current() || outcome.state==='cancelled') return;
    if (outcome.state==='saved') {
        receipt.release(outcome.entry);
        const shown=portalProfileSnapshot();
        const sent=portalProfileSubmitted.get(state.key);
        if(sent?.request===outcome.entry.request){
            // The displayed draft can contain both old submitted values and
            // edits made after sending. Acknowledge just the submitted fields
            // so retainPortalProfileEdit saves only the remaining changes.
            state.baseline=[...new Map([...state.baseline,...sent.inputs])];
            if(sent.inputs.some(([id])=>PORTAL_BANK_INPUTS.has(id))&&Object.hasOwn(outcome.data||{},'bank_revision')){
                state.bankRevision=outcome.data.bank_revision??null;state.bankConflict=false;
            }
            portalProfileSubmitted.delete(state.key);
        }
        memberInformationPortal?.invalidate(curMem);
        if (!portalProfileChanged(shown,state.baseline)) {
            portalProfileDrafts.delete(state.key);
            state.editing=false;
            setPortalProfileEditMode(false);
            const contactOnly=!checkOnly && outcome.request && outcome.request===outcome.entry.request
                && values && Object.keys(values).every(key=>key==='phone'||key==='address');
            refresh=!contactOnly || !await refreshSavedPersonalContact(state,current);
            if(!current())return;
            returnTo=refresh && state.refundReturn;
            delete state.refundReturn;
            if(!returnTo)showModal('수정되었습니다.');
        } else {
            // Rebase only the current editor's changed inputs onto a fresh read.
            refresh=true;
            showModal('이전 저장이 완료됐습니다. 지금 작성 중인 내용은 그대로 두었습니다.');
        }
    } else if (outcome.state==='not_received') {
        portalProfileSubmitted.delete(state.key);
        showModal('이전 저장 요청이 접수되지 않았습니다. 입력을 확인한 뒤 다시 저장할 수 있습니다.');
    } else if (outcome.state==='rejected') {
        portalProfileSubmitted.delete(state.key);
        if(outcome.error?.message==='PROFILE_BANK_CHANGED')state.bankConflict=true;
        showModal(outcome.error?.hint || (String(outcome.error?.code)==='42501'
            ?'본인 또는 관리 중인 계정만 수정할 수 있습니다.':'정보를 수정하지 못했습니다. 입력 내용을 확인해 주세요.'));
    } else if (outcome.state==='not_sent') {
        showModal('저장 요청을 보내지 못했습니다. 입력은 그대로 두었습니다.');
    } else if (outcome.state==='processing') {
        showModal('이전 저장 요청을 처리 중입니다. 잠시 뒤 저장 결과를 다시 확인해 주세요.');
    } else if (outcome.state==='none') {
        showModal('확인할 저장 요청이 없습니다. 다른 창에서 이미 확인했다면 최신 정보를 확인해 주세요.');
    } else {
        showModal('저장 결과를 확인하지 못했습니다. 다시 저장하지 않고 저장 결과를 먼저 확인해 주세요.');
    }
} catch (_) {
    if(current())showModal('저장 결과를 확인하지 못했습니다. 다시 저장하지 않고 저장 결과를 먼저 확인해 주세요.');
} finally {
    const ownsEditor=current();
    finishPortalProfileWrite(attempt);
    if(ownsEditor){retainPortalProfileEdit();syncPortalProfileWriteButton(state);}
}
if (refresh && isCurrentPortalProfileEditor(state)) {
    const expected=portalProfileLoadRevision+1;
    try { await reloadDashboard(); } catch (_) { CoopSafeLog.warn('정보 저장 후 화면을 갱신하지 못했습니다.');return; }
    const nav=window.MemberPortalPurposeController;
    if (!returnTo || expected!==portalProfileLoadRevision || !isCurrentPortalProfileEditor(portalProfileEditor)
        || state.key!==portalProfileEditor.key || !currentPortalApplicationState()
        || (nav && nav.getSelected()!=='profile'))return;
    if (!hasRefundAccountLocally() || (nav && !nav.selectFund(returnTo,{invoke:false}))) {
        showModal('수정되었습니다.');return;
    }
    if(nav){if(!nav.show('funds',{reason:'refund-return'}))return;}
    else await toggleTab(returnTo);
    if (state.key===portalProfileEditor?.key && expected===portalProfileLoadRevision)
        nav?.getFundButton(returnTo)?.focus({preventScroll:false});
}
}

async function saveProfile() {
const editState = portalProfileEditor;
if (portalProfileSaving || !isCurrentPortalProfileEditor(editState) || !editState.editing) return;
const isGroup = curMem?.member_type === '단체';
const profileNumbers = isGroup ? ['editPhone', 'editAccountNo', 'editBizNo', 'editCorpNo'] : ['editPhone', 'editAccountNo'];
if (!ERPNumberInput.reportContacts(...profileNumbers)) return;
let receipt;
try { receipt=await memberProfileReceipt(editState); }
catch (_) { if(isCurrentPortalProfileEditor(editState)&&editState.editing)showModal('저장 기능을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');return; }
if (portalProfileSaving || !isCurrentPortalProfileEditor(editState) || !editState.editing) return;
const previousRequest=receipt.read();
if (previousRequest.entry || portalProfileSubmitted.has(editState.key)) return executePortalProfileWrite(editState,receipt);
if (previousRequest.blocked) return showModal('이 창에서 저장 결과를 안전하게 확인할 수 없습니다. 브라우저 저장 설정을 확인해 주세요.');
const submitted = portalProfileSnapshot();
if (!portalProfileChanged(submitted, editState.baseline)) {
++portalProfileValidationRevision;
retainPortalProfileEdit();
return showModal('변경한 내용이 없습니다.');
}
const validationRevision = ++portalProfileValidationRevision;
const validationLoadRevision = portalProfileLoadRevision;
const ownsValidationFeedback = () => validationRevision === portalProfileValidationRevision
    && validationLoadRevision === portalProfileLoadRevision
    && isCurrentPortalProfileEditor(editState);
const currentValidation = () => ownsValidationFeedback() && editState.editing;

const phone = document.getElementById('editPhone').value.trim();
const mainAddr = document.getElementById('editAddrMain').value;
const detailAddr = document.getElementById('editAddrDetail').value;
const fullAddr = (mainAddr + ' ' + detailAddr).trim();
const bank = document.getElementById('editBankName').value;
const accNo = document.getElementById('editAccountNo').value;
const holder = document.getElementById('editHolder').value;

const changedProfileInputs=portalProfileChangedInputs(submitted,editState.baseline);
let bizNo = null;
let corpNo = null;
let representativeName = null;
let contactName = null;
let contactPosition = null;

if (isGroup) {
bizNo = document.getElementById('editBizNo').value.trim();
corpNo = document.getElementById('editCorpNo').value.trim();
representativeName = document.getElementById('editRepresentativeName').value.trim();
contactName = document.getElementById('editContactName').value.trim();
contactPosition = document.getElementById('editContactPosition').value.trim();

if ([representativeName, contactName, contactPosition].some(value => value.length > 100))
    return showModal('대표자와 담당자 정보는 각각 100자 이내로 입력해주세요.');
if ([representativeName, contactName, contactPosition].some(value => /[\u0000-\u001f\u007f]/.test(value)))
    return showModal('대표자와 담당자 정보에 제어 문자를 사용할 수 없습니다.');

// ★ [검증 1] 'hidden' 클래스가 없으면(=에러가 보이면) 저장 차단
const bizErrVisible = !document.getElementById('bizNoError').classList.contains('hidden');
const corpErrVisible = !document.getElementById('corpNoError').classList.contains('hidden');

if (bizErrVisible&&changedProfileInputs.has('editBizNo')) return showModal('사업자(고유)번호가 올바르지 않습니다.\n다시 확인해주세요.');
if (corpErrVisible&&changedProfileInputs.has('editCorpNo')) return showModal('법인등록번호가 올바르지 않습니다.\n다시 확인해주세요.');

// [검증 2] 값 형식 재확인
if (bizNo&&changedProfileInputs.has('editBizNo')) {
const rawBiz = bizNo.replace(/-/g, '');
if(rawBiz.length !== 10 || !checkBizID(rawBiz)) {
return showModal('유효하지 않은 사업자(고유)번호입니다.');
}
}
if (corpNo&&changedProfileInputs.has('editCorpNo')) {
const rawCorp = corpNo.replace(/-/g, '');
if(rawCorp.length !== 13 || !checkCorpID(rawCorp)) {
return showModal('유효하지 않은 법인등록번호입니다.');
}
}
}

if (changedProfileInputs.has('editPhone')&&(phone || !isGroup) && !isValidPortalProfilePhone(phone)) return showModal('전화번호를 올바르게 입력해주세요.');

// Check shared numbers inside the scoped save, without a phone in the URL.

if (!currentValidation()) return;
showConfirmModal('정보를 수정하시겠습니까?', async function() {
if (portalProfileSaving || !currentValidation()) return;
if (!ERPNumberInput.reportContacts(...profileNumbers)) return;
if (JSON.stringify(portalProfileSnapshot()) !== JSON.stringify(submitted)) return showModal('입력 내용이 바뀌었습니다. 다시 저장해 주세요.');
const patch=portalProfilePatch(submitted,editState.baseline,{
    phone,address:fullAddr,bank_name:bank,account_number:accNo,account_holder:holder,
    business_number:bizNo,corp_number:corpNo,representative_name:representativeName,
    contact_name:contactName,contact_position:contactPosition
},isGroup);
if (!Object.keys(patch).length)return showModal('변경한 내용이 없습니다.');
if(editState.bankConflict&&hasPortalBankChanges(patch))
    return showModal('다른 화면에서 계좌 정보가 바뀌었습니다. 초안을 남겨 두었으니 최신 계좌부터 확인해 주세요.');
await executePortalProfileWrite(editState,receipt,submitted,patch);
});
}

function extraCapitalDepositAccountContext() {
if (needsInitialContribution(curMem) && curMem.initialContributionStatus) return '';
const actor = String(curAuth?.id || ''), coop = String(currentMemberCoopId || ''), member = String(curMem?.id || '');
const purpose = window.MemberPortalPurposeController?.getSelected();
if (!actor || !coop || !member || String(curMem?.coop_id || '')!==coop || (purpose && purpose !== 'funds')) return '';
if (!purpose && document.getElementById('tabExtra')?.classList.contains('hidden')) return '';
return JSON.stringify([actor,coop,member,portalProfileLoadRevision,portalDirectRevision,purpose || 'extra']);
}
function invalidateExtraCapitalDepositAccountRead(reason) {
const state = extraCapitalDepositAccountState, run = state.run;
if (!run) return;
const restoreRetry = reason?.type === 'pagehide' && !!extraCapitalDepositAccountContext()
    && run.subject === JSON.stringify([String(curAuth?.id || ''),String(currentMemberCoopId || ''),String(curMem?.id || '')]);
state.run = null;state.promise = null;
if (state.status === 'loading') state.status = restoreRetry ? 'timeout' : 'idle';
run.cancel();run.controller.abort();
renderExtraCapitalDepositAccount(null,restoreRetry ? 'timeout' : 'idle');
}
window.addEventListener('pagehide', invalidateExtraCapitalDepositAccountRead);
function extraCapitalAccountStatus(status) {
const messages = {
idle:'',
loading:'계좌 정보를 불러오는 중…',
timeout:'입금 계좌 조회 시간이 초과됐습니다.',
failed:'입금 계좌를 불러오지 못했습니다.',
denied:'현재 입금 계좌를 조회할 수 없습니다.',
limited:'조회 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
missing:'입금 계좌가 아직 설정되지 않았습니다. 사무국에 문의해 주세요.'
};
return messages[status] ?? messages.failed;
}
function extraCapitalAccountLabel(account) {
return `${account.bank} ${account.accountNumber} · 예금주 ${account.holder}`;
}
function renderExtraCapitalDepositAccount(account, status = 'missing') {
const value = document.getElementById('extraCapitalAccountValue');
const copyButton = document.getElementById('copyExtraCapitalAccountBtn');
if (!value || !copyButton) return;
document.getElementById('extraCapitalAccountCard')?.setAttribute('aria-busy',String(status === 'loading'));
value.textContent = account ? extraCapitalAccountLabel(account) : extraCapitalAccountStatus(status);
copyButton.classList.toggle('hidden', !account);
} // End of renderExtraCapitalDepositAccount

async function loadExtraCapitalDepositAccount(retryFailed = false, refresh = false) {
const context = extraCapitalDepositAccountContext();
if (!context) return null;
const coopId = String(currentMemberCoopId), owner = JSON.stringify([String(curAuth.id),coopId]);
let state = extraCapitalDepositAccountState;
if (state.owner !== owner) {
invalidateExtraCapitalDepositAccountRead();
state = extraCapitalDepositAccountState = {owner,coopId,data:null,promise:null,run:null,status:'idle'};
}
if (state.run?.context === context) return state.promise;
if (state.run) invalidateExtraCapitalDepositAccountRead();
if (!refresh && state.data && state.readyContext === context) { renderExtraCapitalDepositAccount(state.data,'ready');return state.data; }
if (!retryFailed && ['timeout','failed','denied','limited','missing'].includes(state.status)) {
renderExtraCapitalDepositAccount(null,state.status);return null;
}
const run = {context,subject:JSON.stringify([String(curAuth.id),coopId,String(curMem.id)]),controller:new AbortController(),cancel:null,timedOut:false};
const cancelled = new Promise(resolve => {run.cancel = () => resolve(null);});
const current = () => state === extraCapitalDepositAccountState && state.run === run && context === extraCapitalDepositAccountContext();
state.run = run;state.data = null;state.status = 'loading';
renderExtraCapitalDepositAccount(null,'loading');
state.promise = Promise.resolve().then(async () => {
let timer;
try {
if (!current()) return null;
const query = _supabase
.from('ref_company_info')
.select('coop_id,key,value')
.eq('coop_id', coopId)
.in('key', EXTRA_CAPITAL_ACCOUNT_KEYS);
const result = await Promise.race([
typeof query.abortSignal === 'function' ? query.abortSignal(run.controller.signal) : query,
new Promise((_, reject) => {timer = setTimeout(() => {
run.timedOut = true;reject(new Error('ACCOUNT_READ_TIMEOUT'));run.controller.abort();
},15000);}),
cancelled
]);
if (!current() || !result) return null;
const {data,error,status} = result;
if (error) throw Object.assign(new Error('ACCOUNT_READ_FAILED'),{status:status || error.status,code:error.code});
if (!Array.isArray(data) || data.some(row=>row.coop_id!==coopId) || new Set(data.map(row=>row.key)).size!==data.length)
throw new Error('ACCOUNT_SCOPE_MISMATCH');
const info = data.reduce((acc, row) => {
const key = String(row?.key || '').trim();
if (key) acc[key] = String(row?.value || '').trim();
return acc;
}, {});
const account = {
bank:info.member_capital_deposit_bank,
accountNumber:info.member_capital_deposit_account,
holder:info.member_capital_deposit_holder
};
if (!account.bank || !account.accountNumber || !account.holder || !/^[0-9 -]+$/.test(account.accountNumber) || !/\d/.test(account.accountNumber)) {
state.data = null;state.status = 'missing';renderExtraCapitalDepositAccount(null,'missing');return null;
}
state.data = account;state.readyContext = context;state.status = 'ready';renderExtraCapitalDepositAccount(account,'ready');
return account;
} catch (error) {
if (!current()) return null;
const status = Number(error?.status || 0);
state.data = null;
state.status = run.timedOut ? 'timeout' : status === 429 ? 'limited' : [401,403].includes(status) || error?.code === '42501' ? 'denied' : 'failed';
CoopSafeLog.warn('[extra-capital-account] 조회 실패',error?.code || error?.name || 'READ_FAILED');
renderExtraCapitalDepositAccount(null,state.status);
return null;
} finally {
clearTimeout(timer);
if (state.run === run) { state.run = null;state.promise = null; }
}
});
return state.promise;
} // End of loadExtraCapitalDepositAccount

let extraCapitalTossAsset=null;
function loadExtraCapitalToss() {
if(window.CoopCapitalToss)return Promise.resolve(window.CoopCapitalToss);
if(!extraCapitalTossAsset)extraCapitalTossAsset=new Promise((resolve,reject)=>{
 const script=document.createElement('script');
 script.src='/shared/capital_toss_v1.js';script.integrity='sha384-lv/Mq9mBYEX0PYhALD9qw4e7XBXyTEtAlzvYPn6SjFCCI9WqvFnCPTKBfiDtUYen';script.crossOrigin='anonymous';
 script.onload=()=>window.CoopCapitalToss?resolve(window.CoopCapitalToss):reject(new Error('CAPITAL_TOSS_UNAVAILABLE'));
 script.onerror=()=>{script.remove();reject(new Error('CAPITAL_TOSS_UNAVAILABLE'));};
 document.head.appendChild(script);
}).catch(e=>{extraCapitalTossAsset=null;throw e;});
return extraCapitalTossAsset;
}
function extraCapitalTossAccount() {
const context=extraCapitalDepositAccountContext(), state=extraCapitalDepositAccountState;
const profile=String(curMem?.id || ''), coop=String(currentMemberCoopId || '');
if (!context || window.frameElement?.hidden || document.getElementById('tabExtra')?.classList.contains('hidden')
    || !profile || profile!==String(getRootMemberProfileId() || '') || coop!==String(curMem?.coop_id || '')
    || !memberAccessContext?.found || memberAccessContext.access_mode!=='current'
    || String(memberAccessContext.profile_id)!==profile || String(memberAccessContext.coop_id)!==coop
    || !['정상','active','normal'].includes(String(curMem?.status || '').trim().toLowerCase())
    || state.status!=='ready' || state.readyContext!==context || !state.data) return null;
const {bank,accountNumber,holder}=state.data;
const guide={bank,account:accountNumber,holder};
return guide;
}
function extraCapitalMobileDevice() {
if (typeof navigator.userAgentData?.mobile === 'boolean' && navigator.userAgentData.mobile) return true;
return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function extraCapitalConfirmationCurrent(selection) {
return !!selection && extraCapitalConfirmation === selection &&
    selection.context === extraCapitalDepositAccountContext() && !window.frameElement?.hidden &&
    currentPortalApplicationRequest(selection.request) &&
    document.getElementById('customModalOverlay')?.style.display === 'flex';
}
function extraCapitalConfirmationAccount(selection) {
const state=extraCapitalDepositAccountState;
return extraCapitalConfirmationCurrent(selection) && selection.account &&
    state.status === 'ready' && state.readyContext === selection.context && state.data === selection.account
    ? selection.account : null;
}
function clearExtraCapitalConfirmation() {
if (!extraCapitalConfirmation) return;
extraCapitalConfirmation = null;
document.getElementById('extraCapitalConfirmAccount').hidden = true;
document.getElementById('extraCapitalConfirmAccountValue').textContent = '';
document.getElementById('extraCapitalConfirmCopyStatus').textContent = '';
document.getElementById('extraCapitalConfirmCopy').classList.add('hidden');
document.getElementById('extraCapitalConfirmToss').classList.add('hidden');
}
function showExtraCapitalConfirmation(request, amount) {
const context=extraCapitalDepositAccountContext();
if (!context || !currentPortalApplicationRequest(request)) return;
const selection = extraCapitalConfirmation = {request,amount,context,account:null};
const value = document.getElementById('extraCapitalConfirmAccountValue');
document.getElementById('extraCapitalConfirmAccount').hidden = false;
value.textContent = extraCapitalAccountStatus('loading');
void loadExtraCapitalDepositAccount(true,true).then(account => {
if (!extraCapitalConfirmationCurrent(selection)) return;
selection.account = account;
value.textContent = account ? extraCapitalAccountLabel(account) : extraCapitalAccountStatus(extraCapitalDepositAccountState.status);
document.getElementById('extraCapitalConfirmCopy').classList.toggle('hidden', !account);
if (!account || !extraCapitalMobileDevice() || !extraCapitalTossAccount()) return;
void loadExtraCapitalToss().then(api => {
if (extraCapitalConfirmationAccount(selection) && extraCapitalMobileDevice()) {
const url = api.url(extraCapitalTossAccount(), selection.amount);
document.getElementById('extraCapitalConfirmToss').classList.toggle('hidden', !url);
}
}).catch(()=>{});
});
}

function openExtraCapitalToss() {
const selection=extraCapitalConfirmation, button=document.getElementById('extraCapitalConfirmToss');
if(document.hidden || !extraCapitalMobileDevice() || !button || button.classList.contains('hidden') ||
    !extraCapitalConfirmationAccount(selection)) return;
const url=window.CoopCapitalToss?.url(extraCapitalTossAccount(),selection.amount);
if(url) window.location.assign(url);
}
function copyExtraCapitalConfirmationAccount() {
const selection=extraCapitalConfirmation, account=extraCapitalConfirmationAccount(selection);
if (!account || document.hidden) return;
const current=()=>extraCapitalConfirmationAccount(selection) === account;
return writeExtraCapitalAccountNumber(account,current,message=>{
document.getElementById('extraCapitalConfirmCopyStatus').textContent=message;
});
}

async function copyExtraCapitalDepositAccount() {
const context = extraCapitalDepositAccountContext();
if (!context) return;
const revision = (copyExtraCapitalDepositAccount.revision || 0) + 1;
copyExtraCapitalDepositAccount.revision = revision;
const current = () => copyExtraCapitalDepositAccount.revision === revision && context === extraCapitalDepositAccountContext();
const opener = document.getElementById('copyExtraCapitalAccountBtn');
const notifyCopy = message => showModal(message,{compact:true,opener});
const account = await loadExtraCapitalDepositAccount();
if (!account?.accountNumber || !current()) return;
return writeExtraCapitalAccountNumber(account,current,notifyCopy);
}
async function writeExtraCapitalAccountNumber(account,current,notifyCopy) {
if (!current()) return;
try {
if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
await navigator.clipboard.writeText(account.accountNumber);
if (!current()) return;
notifyCopy('계좌번호를 복사했습니다.');
} catch (_) {
if (!current()) return;
const copyTarget = document.createElement('textarea');
copyTarget.value = account.accountNumber;
copyTarget.setAttribute('readonly', '');
copyTarget.style.position = 'fixed';
copyTarget.style.opacity = '0';
document.body.appendChild(copyTarget);
const previousFocus = document.activeElement;
copyTarget.select();
let copied = false;
try { copied = document.execCommand('copy'); }
catch (_) {}
finally { copyTarget.remove(); }
if (!current()) return;
if (document.activeElement === document.body && previousFocus !== document.body && previousFocus?.isConnected) {
previousFocus.focus({preventScroll:true});
}
notifyCopy(copied ? '계좌번호를 복사했습니다.' : `계좌번호: ${account.accountNumber}`);
}
} // End of copyExtraCapitalDepositAccount

function hasRefundAccountLocally() {
return Boolean(
String(curMem?.bank_name || '').trim()
&& String(curMem?.account_number || '').trim()
&& String(curMem?.account_holder || '').trim()
);
}

function syncWithdrawRefundAccountUi() {
const ready = hasRefundAccountLocally();
const isGroup = typeof isMemberGroupRecord === 'function' ? isMemberGroupRecord(curMem) : String(curMem?.member_type || '').trim() === '단체';
const own = !!curMem && !isGroup && String(curMem.id) === String(getRootMemberProfileId() || '')
    && (!curMem.auth_user_id || String(curMem.auth_user_id) === String(curAuth?.id || ''));
const ownNotice = document.getElementById('withdrawOwnProfileNotice');
const message = document.getElementById('withdrawRefundAccountMessage');
const notice = document.getElementById('withdrawRefundAccountNotice');
const reductionNotice = document.getElementById('reductionRefundAccountNotice');
const setupButton = document.getElementById('withdrawRefundAccountButton');
const submitButton = document.getElementById('withdrawSubmitButton');
if (ownNotice) ownNotice.hidden = !curMem || own;
if (message) {
message.textContent = !own || ready ? '' : '환급받을 계좌를 내 정보에서 등록해 주세요.';
}
if (notice) notice.hidden = ready || !own;
if (reductionNotice) reductionNotice.hidden = !curMem || ready;
if (setupButton) setupButton.classList.toggle('hidden', ready || !own);
if (submitButton) submitButton.disabled = !ready || !own;
}

function goToRefundAccountSetup(type) {
if (!['reduction','withdraw'].includes(type) || !currentPortalApplicationState() || !isCurrentPortalProfileEditor(portalProfileEditor)) return;
if (window.MemberPortalPurposeController && !window.MemberPortalPurposeController.show('profile', {reason:'refund-account'})) return;
toggleEditMode(true);
if (portalProfileEditor?.editing) portalProfileEditor.refundReturn=type;
const bankInput = document.getElementById('editBankName-choice') || document.getElementById('editBankName');
if (bankInput && !bankInput.disabled) {
bankInput.focus({ preventScroll: true });
bankInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
}

// [수정] 탭 전환 (감자 한도·탈퇴 환급계좌 확인 포함)
async function toggleTab(type, btn, navigation = {}) {
window.PortalLoginToolRecovery?.cancel();
if (portalOfficialUi?.busy()) return;
if (portalApplicationWritePending && window.__memberAppLocks?.modifyApplication) return;
if (!navigation.restore && window.MemberPortalPurposeController && !window.MemberPortalPurposeController.show(window.MemberPortalPurposeController.isDirect&&type==='partner'?'profile':'funds', {reason:'application'})) return;
memberInformationPortal?.suspend();
closeParticipationHistory(false);
invalidatePortalAddressSearch();
invalidatePortalModifyEditor();
window.PortalChildPreparation?.invalidate();
window.PortalBoardDetail?.close(false);
retainPortalPartnerDraft();++portalPartnerRequestRevision;
if (!btn) btn = [...document.querySelectorAll('.menu-btn')].find(node => node.getAttribute('onclick')?.includes("toggleTab('"+type+"'"));
++portalApplicationRequest;
const applicationState = portalApplicationState,applicationGeneration = portalApplicationGeneration;
const directRevision = portalDirectRevision;
const reductionRevision = type === 'reduction' ? (toggleTab.reductionRevision = (toggleTab.reductionRevision || 0) + 1) : 0;
if (type === 'partner' && isSiteMemberPortalProfile()) return;
if (type === 'partner' && !isCoopRuntimeModuleEnabled('site_admin')) {
showModal('현재 조합에서 홈페이지 관리 모듈 사용이 중지되었습니다.');
return;
}

document.getElementById('tabPlaceholder').classList.add('hidden');
// [수정] tabPartner 추가
['tabExtra', 'tabReduction', 'tabWithdraw', 'tabOfficial', 'tabCert', 'tabPartner'].forEach(id => {
const el = document.getElementById(id);
if(el) el.classList.add('hidden');
});

document.querySelectorAll('.menu-btn').forEach(b => b.classList.remove('active'));
if(btn) btn.classList.add('active');

const targetId = 'tab' + type.charAt(0).toUpperCase() + type.slice(1);
const targetEl = document.getElementById(targetId);
if(targetEl) targetEl.classList.remove('hidden');
if(['extra','reduction','withdraw','official','cert'].includes(type)) window.MemberPortalPurposeController?.selectFund?.(type,{invoke:false});
if(type !== 'extra') invalidateExtraCapitalDepositAccountRead();
refreshPortalCapitalKorean();
void showPortalOfficialTab(type);

if(type === 'extra') {
if (needsInitialContribution(curMem) && curMem.initialContributionStatus) return;
loadExtraCapitalDepositAccount(true);
if (needsInitialContribution(curMem)) return;
refreshPortalCapitalLimit();
if (!portalCapitalRules) void loadMemberCapitalRules().then(()=>{
const input = document.getElementById('exAmount');
if (document.activeElement === input && !input.closest('.hidden')) refreshPortalCapitalLimit(true);
}).catch(()=>{});
}

if(type === 'withdraw') {
syncWithdrawRefundAccountUi();
}

if(type === 'partner' && currentPortalPartnerState()) {
renderPortalPartnerState(portalPartnerState);
if((!portalPartnerState.loaded || portalPartnerState.readError) && !portalPartnerState.readTimedOut) loadPartnerInfo(portalPartnerState.memberId);
else if(portalPartnerState.badgeRetry) retryPortalPartnerBadges();
}

if(type === 'reduction') {
let rules;
const directRetry=document.getElementById('portalDirectRedRetry');
// A limit from the previous read must not truncate a new draft during refresh or after failure.
portalCapitalRules = null;
const reductionInput = document.getElementById('redAmount');
reductionInput.oninput = null;
reductionInput.removeAttribute('min');
reductionInput.removeAttribute('step');
reductionInput.disabled = false;
reductionInput.placeholder = '금액 입력';
document.getElementById('capitalReductionHint').textContent = '';
const currentReduction = () => applicationState === portalApplicationState && applicationGeneration === portalApplicationGeneration
    && (!applicationState || currentPortalApplicationState(applicationState)) && directRevision === portalDirectRevision
    && reductionRevision === toggleTab.reductionRevision && !document.getElementById('tabReduction')?.classList.contains('hidden');
if(navigation.direct){
if(directRetry){directRetry.disabled=false;directRetry.setAttribute('aria-disabled','true');directRetry.textContent='확인 중…';}
document.getElementById('tabReduction').setAttribute('aria-busy','true');
document.getElementById('redLimitDisplay').textContent='출자 기준을 확인하는 중…';
}
try { rules = await loadMemberCapitalRules(); }
catch (error) {
if(currentReduction()){
if(navigation.direct){
const status=Number(error?.status || 0);
document.getElementById('redLimitDisplay').textContent=error?.code === 'CAPITAL_READ_TIMEOUT' || error?.code === 'CAPITAL_READ_CANCELLED'
    ? '출자 기준 조회가 지연되고 있습니다. 다시 확인해 주세요.'
    : [401,403].includes(status) || error?.code === '42501' ? '현재 출자 기준을 조회할 수 없습니다. 다시 로그인하거나 사무국에 문의해 주세요.'
    : status === 429 ? '조회 요청이 많습니다. 잠시 후 다시 확인해 주세요.'
    : '출자 기준을 불러오지 못했습니다. 다시 확인해 주세요.';
if(directRetry)directRetry.hidden=false;
}else showModal('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.');
}return;
} finally {
if(currentReduction() && navigation.direct){
document.getElementById('tabReduction').setAttribute('aria-busy','false');
if(directRetry){directRetry.setAttribute('aria-disabled','false');directRetry.textContent='다시 확인';}
}
}
if(!currentReduction()) return;
applyPortalReductionLimit(rules);
}
}

function applyPortalReductionLimit(rules) {
const total = Number(curMem.total_capital || 0);
const limit = Math.floor((total - rules.minimum) / rules.unit) * rules.unit;
const display = document.getElementById('redLimitDisplay');
const input = document.getElementById('redAmount');
const retry = document.getElementById('portalDirectRedRetry');
const retryFocused = retry && document.activeElement === retry;
if (retry) retry.hidden = true;

if(limit <= 0) {
display.innerText = "현재 감자 신청 불가 (잔액 부족)";
input.disabled = true;
input.oninput = null;
input.placeholder = "신청 불가";
} else {
display.innerText = `최대 신청 가능: ${limit.toLocaleString()}원`;
input.disabled = false;
input.placeholder = `최대 ${limit.toLocaleString()}`;

input.oninput = function() {
if(portalContributionAmount(this) > limit) {
this.value = limit.toLocaleString('ko-KR');
refreshPortalCapitalKorean();
showModal(`최대 ${limit.toLocaleString()}원까지만 가능합니다.`); // alert -> showModal
}
};
}
if (retryFocused) (input.disabled ? document.getElementById('portalFundTab-reduction') : input)?.focus({preventScroll:true});
}

// One issuance is shared by preview, printing and saving; no automatic dashboard reload.
// [2026-03-15] tenant hardening: 발급기관 정보는 현재 조합(ref_company_info.coop_id)에서만 읽는다.
let contributionCertificateBusy = false;
let contributionCertificateRun = null;
async function openMemberConfirmation() {
if(!curMem?.member_id || !curAuth?.id)return;
const revision=portalDirectRevision;
const target=curMem.id,authId=curAuth.id,memberId=curMem.member_id;
const coopId=currentMemberCoopId || await getCurrentMemberCoopId();
const current=()=>curMem?.id===target && curAuth?.id===authId && currentMemberCoopId===coopId;
const trigger=document.getElementById('memberConfirmationCertificateView');
const active=()=>current()&&revision===portalDirectRevision&&!document.hidden&&!!trigger?.getClientRects().length;
if(!active()||portalCertificateAssetIntent?.current())return;
const intent={current:active};
portalCertificateAssetIntent=intent;
try {
  await Promise.all([loadPortalModules('confirmation'),portalFeatureAssets.certificateView()]);
  if(portalCertificateAssetIntent!==intent||!active())return;
}catch {
  if(portalCertificateAssetIntent===intent&&active())showModal('확인서 준비 기능을 불러오지 못했습니다. 다시 시도해 주세요.');
  return;
}finally{
  if(portalCertificateAssetIntent===intent)portalCertificateAssetIntent=null;
}
await window.MemberConfirmation.open({client:_supabase,memberId,coopId,isCurrent:current,notify:showModal,prepare:portalFeatureAssets.pdfOutput});
}
async function downloadCert(triggerElement = null, {checkOnly=false} = {}) {
if (!curMem || !curAuth) return;
const openerFocus = (triggerElement && typeof triggerElement.focus === 'function' && triggerElement.isConnected)
  ? triggerElement
  : document.activeElement;
const revision = portalProfileLoadRevision;
const target = curMem.id, actor = curAuth.id, coopAtStart = currentMemberCoopId;
const openerWasVisible=!!openerFocus?.getClientRects().length;
const sameAssetContext = () => revision === portalProfileLoadRevision && curMem?.id === target && curAuth?.id === actor
  && currentMemberCoopId === coopAtStart && (!openerWasVisible||!!openerFocus.getClientRects().length);
if (!portalFeatureAssets.certificateReady()) {
if(portalCertificateAssetIntent?.current())return;
const intent={current:sameAssetContext};
portalCertificateAssetIntent=intent;
setPortalCertificateAssetStatus('증명서 도구를 불러오고 있습니다.');
try {
await portalFeatureAssets.certificate();
if (portalCertificateAssetIntent!==intent || !sameAssetContext()) return;
setPortalCertificateAssetStatus();
} catch (_) {
if (portalCertificateAssetIntent===intent && sameAssetContext())
setPortalCertificateAssetStatus('증명서 도구를 불러오지 못했습니다.',()=>downloadCert(openerFocus,{checkOnly}));
return;
} finally {
if (portalCertificateAssetIntent===intent) {
portalCertificateAssetIntent=null;
if(!sameAssetContext())setPortalCertificateAssetStatus();
}
}
}
if (contributionCertificateBusy && contributionCertificateRun?.preview && !contributionCertificateRun.preview.isCurrent()) {
const previous = contributionCertificateRun;previous.preview?.close();
if (contributionCertificateRun === previous) { contributionCertificateRun = null;contributionCertificateBusy = false; }
}
if (contributionCertificateBusy) return;
const run = { preview: null };
contributionCertificateRun = run;
contributionCertificateBusy = true;
let preview, recovering=checkOnly;
const again=()=>downloadCert(openerFocus,{checkOnly:true});
const issueAgain=()=>downloadCert(openerFocus);
try {
const member = { ...curMem };
const authId = curAuth.id;
const coopId = currentMemberCoopId || await getCurrentMemberCoopId();
if (contributionCertificateRun !== run || revision !== portalProfileLoadRevision) return;
const sameContext = () => revision === portalProfileLoadRevision && curAuth?.id === authId && curMem?.id === member.id && currentMemberCoopId === coopId;
const requireIdentity = identity => {
if(identity.error || identity.data?.user?.id !== authId || !sameContext()) {
if(preview?.isCurrent()) window.ContributionCertPreview.clear();
throw new Error('로그인 정보가 변경되었습니다. 다시 로그인해 주세요.');
}
};
const authorize = async () => {
const [identity,access] = await Promise.all([
_supabase.auth.getUser(),_supabase.rpc('can_issue_contribution_certificate',{p_member_id:member.member_id})
]);
requireIdentity(identity);
if(access.error) throw new Error('증명서 발급 권한을 확인하지 못했습니다. 다시 시도해주세요.');
if(access.data !== true) { if(preview?.isCurrent()) window.ContributionCertPreview.clear();throw new Error('본인 또는 등록된 단체 관리자의 발급 권한이 필요합니다.'); }
};
preview = window.ContributionCertPreview.start({ isCurrent: sameContext, authorize, returnFocus: openerFocus, onClose: () => {
if (contributionCertificateRun === run) { contributionCertificateRun = null;contributionCertificateBusy = false; }
} });
run.preview = preview;
await preview.read(authorize);
if (!preview.isCurrent()) return;
const current=()=>preview.isCurrent()&&contributionCertificateRun===run;
const receipt=await preview.read(()=>window.CoopWriteReceipt.certificate(_supabase,{actor:authId,coop:coopId,member:member.id}));
if(!current())return;
const pending=receipt.read();
recovering=checkOnly||!!pending.entry;
if(pending.blocked)return preview.fail('이 브라우저에서 발급 결과를 확인할 수 없습니다. 저장 설정을 확인해 주세요.',{retry:again});
let outcome;
if(recovering){
preview.fail('기존 증명서 발급 결과를 확인하고 있습니다.');
outcome=await receipt.check(current);
if(outcome.state!=='saved')return window.CoopWriteReceipt.showCertificateResult(preview,outcome,again,issueAgain);
}

if (typeof prepareContributionCertCompanyProfile !== 'function' || typeof generateContributionCert !== 'function') {
throw new Error('출자증서 생성기를 불러오지 못했습니다. 화면을 새로고침해 주세요.');
}
let amount;
if(!outcome){
const { data: basis, error: ledgerError } = await preview.read(() =>
  _supabase.rpc('get_contribution_certificate_basis',{p_member_id:member.member_id}));
if(ledgerError)throw ledgerError;
if(!current())return;
amount=Number(basis?.amount);
if(basis?.coop_id!==coopId||basis.member_id!==member.member_id||basis.amount==null||!Number.isSafeInteger(amount))
  throw new Error('최신 납입 출자금을 확인하지 못했습니다. 다시 시도해 주세요.');
if(amount<=0)return preview.fail('납입된 출자금이 없어 증명서를 발급할 수 없습니다.');
}
if (isMemberGroupRecord(member)) getContributionCertificateOrganizationIdentity(member);
const companyProfile = await preview.read(() => prepareContributionCertCompanyProfile(_supabase, { coopId }));
requireIdentity(await preview.read(() => _supabase.auth.getUser()));
if(!current())return;
if(!outcome){
outcome=await receipt.issue(current,amount);
if(outcome.state!=='saved')return window.CoopWriteReceipt.showCertificateResult(preview,outcome,again,issueAgain);
recovering=true;
}
const cert=outcome.data, finalTotal=Number(cert.amount), issueDate=cert.display_date;
await preview.read(authorize);
if(!current())return;
const certificateMember={...member,join_date:cert.member_join_date};
const element = buildContributionCertificatePreview(certificateMember, finalTotal, cert.cert_number, companyProfile, issueDate);
await preview.presentHtml({element,createPdf:async()=>{
if (!preview.isCurrent()) throw new Error('CERTIFICATE_CONTEXT_CHANGED');
await portalFeatureAssets.pdfOutput();
if (!preview.isCurrent()) throw new Error('CERTIFICATE_CONTEXT_CHANGED');
return generateContributionCert(certificateMember, finalTotal, cert.cert_number, '', _supabase, {
coopId,requireSeal:true,companyProfile,output:'preview',issueDate
});
}});
if(current())receipt.release(outcome.entry);
} catch(e) { 
if (e?.code === 'CERTIFICATE_PREPARATION_CANCELED') return;
CoopSafeLog.error("[membermanage] operation failed", e);
if (preview) {
if (e?.code === 'CERTIFICATE_PREPARATION_TIMEOUT') preview.fail('증명서 준비가 지연되고 있습니다. 다시 확인해 주세요.', { retry: recovering?again:issueAgain });
else if(recovering)preview.fail('이전에 발급한 증명서를 열지 못했습니다. 발급 결과를 다시 확인해 주세요.',{retry:again});
else if (e?.code !== 'CERTIFICATE_PREPARATION_CANCELED') preview.fail('증명서 발급 중 오류가 발생했습니다.\n' + (e.message || ''));
}
else showModal('증명서를 준비하지 못했습니다. 다시 시도해 주세요.');
} finally {
if (contributionCertificateRun === run) { contributionCertificateRun = null;contributionCertificateBusy = false; }
}
}

function logout() { 
showConfirmModal('로그아웃 하시겠습니까?', () => {
signOutSilently(_supabase).then(() => location.reload());
}); 
}


async function startKakaoLogin(mergeReturn=false) {
if(!canStartPortalProvider('kakao'))return;
    try {
        const otpFlow = getLoginOtpFlow();
        if (otpFlow.isVerifying()) return;
        otpFlow.invalidate();
        showLoading(true, '카카오 로그인 페이지로 이동합니다...');
        if (isFilePortalRuntime()) {
            showLoading(false);
            return showModal('file:// 환경에서는 카카오 로그인을 테스트할 수 없습니다.\n로컬 서버(http://localhost...)로 열어 다시 시도해 주세요.');
        }

        // 1. 돌아올 목적지 설정 (현재 보고 있는 페이지의 전체 URL)
        const nextTarget = window.location.href;

        // 이 탭의 복귀 경로만 보관
        try { sessionStorage.setItem(PUBLIC_AUTH_DEST_KEY, nextTarget); } catch (_) {}

        // 2. 최종 Redirect URL 조립
        const redirectUrl = buildAuthCallbackUrl({ next: nextTarget, ...(mergeReturn===true?{social_merge:'1'}:{}) });

        const brokerUrl = window.AuthBrokerHelper && typeof window.AuthBrokerHelper.buildStartUrl === 'function'
            ? window.AuthBrokerHelper.buildStartUrl({
                provider: AuthBrokerHelper.normalizeProvider("kakao"),
                mode: 'login',
                app: 'public',
                callback: redirectUrl,
                scopes: AuthBrokerHelper.socialScopes("kakao", "account_email phone_number profile_nickname")
            })
            : '';
        if (brokerUrl) {
            window.location.href = brokerUrl;
            return;
        }
        
        // 3. Supabase 로그인 시작
        const { data, error } = await _supabase.auth.signInWithOAuth({
            provider: AuthBrokerHelper.normalizeProvider("kakao"),
            options: {
                redirectTo: redirectUrl,
                scopes: AuthBrokerHelper.socialScopes("kakao", "account_email phone_number profile_nickname"),
                queryParams: {
                    // prompt: 'login' // 필요시 주석 해제하여 매번 로그인 창 띄움
                }
            }
        });

        if (error) throw error;

    } catch (e) {
        CoopSafeLog.error("Kakao Login Error:", e);
        showLoading(false);
        showModal('카카오 로그인 연결 실패:\n' + e.message);
    }
} // End of startKakaoLogin

async function startNaverLogin(mergeReturn=false) {
if(!canStartPortalProvider('naver'))return;
    try {
        const otpFlow = getLoginOtpFlow();
        if (otpFlow.isVerifying()) return;
        otpFlow.invalidate();
        showLoading(true, '네이버 로그인 페이지로 이동합니다...');
        if (isFilePortalRuntime()) {
            showLoading(false);
            return showModal('file:// 환경에서는 네이버 로그인을 테스트할 수 없습니다.\n로컬 서버(http://localhost...)로 열어 다시 시도해 주세요.');
        }

        const nextTarget = window.location.href;
        try { sessionStorage.setItem(PUBLIC_AUTH_DEST_KEY, nextTarget); } catch (_) {}
        const redirectUrl = buildAuthCallbackUrl({ next: nextTarget, ...(mergeReturn===true?{social_merge:'1'}:{}) });

        const brokerUrl = window.AuthBrokerHelper && typeof window.AuthBrokerHelper.buildStartUrl === 'function'
            ? window.AuthBrokerHelper.buildStartUrl({
                provider: AuthBrokerHelper.normalizeProvider("custom:naver"),
                mode: 'login',
                app: 'public',
                callback: redirectUrl,
                scopes: AuthBrokerHelper.socialScopes("custom:naver", "openid profile")
            })
            : '';
        if (brokerUrl) {
            window.location.href = brokerUrl;
            return;
        }

        const { data, error } = await _supabase.auth.signInWithOAuth({
            provider: AuthBrokerHelper.normalizeProvider("custom:naver"),
            options: {
                redirectTo: redirectUrl,
                scopes: AuthBrokerHelper.socialScopes("custom:naver", "openid profile")
            }
        });

        if (error) throw error;

    } catch (e) {
        CoopSafeLog.error("Naver Login Error:", e);
        showLoading(false);
        showModal('네이버 로그인 연결 실패:\n' + e.message);
    }
} // End of startNaverLogin

// [헬퍼] 안전한 값 설정
function setText(id, txt) { const el=document.getElementById(id); if(el) el.innerText = txt || '-'; }
function setVal(id, val) { const el=document.getElementById(id); if(el) {el.value = val || '';if(id==='editBankName')window.CoopBankChoices?.refresh(el);} }

// [추가] 모달 제어 함수
function showModal(msg, options = {}) {
clearExtraCapitalConfirmation();
// Scope keyboard ownership to this information notice, not business confirmations.
const previousFocus = showModal.noticeCleanup?.returnFocus?.();
closePortalPartnerConfirmation(false);
showModal.noticeCleanup?.(false);
const overlay = document.getElementById('customModalOverlay'),button = document.getElementById('btnModalYes');
let origin = previousFocus?.origin || document.activeElement;
if (origin === document.body && options?.opener?.getClientRects().length) origin = options.opener;
const context = () => JSON.stringify([String(curAuth?.id || ''),String(currentMemberCoopId || ''),String(curMem?.id || ''),portalDirectRevision,window.MemberPortalPurposeController?.getSelected() || '']);
const originalContext = context();
const attrs = new Map(['role','aria-modal','aria-labelledby','aria-describedby','aria-label','tabindex','data-portal-notice-size'].map(k=>[k,overlay.getAttribute(k)]));
const editing = origin?.matches('input,textarea,select,[contenteditable="true"]') && !overlay.contains(origin);
let range = previousFocus?.range || (editing && typeof origin.selectionStart === 'number' ? [origin.selectionStart,origin.selectionEnd,origin.selectionDirection] : null);
let active = true,displaced = false,observer,relationTarget = null;
const visible = node => {
if(!node?.isConnected || node.disabled) return false;
for(let n=node;n;n=n.parentElement) if(n.hidden || n.classList.contains('hidden') || getComputedStyle(n).display === 'none' || getComputedStyle(n).visibility === 'hidden') return false;
return true;
};
const focusInside = () => {
const target = button.disabled ? overlay : button;target.focus({preventScroll:true});
const box = overlay.querySelector('.custom-modal-box'),item = target.getBoundingClientRect(),area = box.getBoundingClientRect();
if(item.bottom > area.bottom) box.scrollTop += item.bottom - area.bottom + 8;
else if(item.top < area.top) box.scrollTop -= area.top - item.top + 8;
};
// Only the synchronous, original relationship onchange may hand off ownership.
const relationChanged = event => {
if(displaced || context() !== originalContext || event.target !== origin || origin !== document.getElementById('newFamRelSelect') || origin.value !== '직접입력' || !visible(origin)) return;
const target = document.getElementById('newFamRelInput');
relationTarget = target;
queueMicrotask(()=>{ if(relationTarget === target) relationTarget = null; });
};
const focusChanged = event => {
if(overlay.contains(event.target)) {
if(!displaced && context() === originalContext && visible(origin) && typeof origin.selectionStart === 'number') range = [origin.selectionStart,origin.selectionEnd,origin.selectionDirection];
return;
}
if(event.target === origin) return;
if(!displaced && relationTarget && event.target === relationTarget && context() === originalContext && visible(relationTarget) && origin.closest('#familyModalOverlay') && relationTarget.closest('#familyModalOverlay') === origin.closest('#familyModalOverlay')) {
origin = relationTarget;range = null;relationTarget = null;return;
}
displaced = true;
};
const cleanup = restore => {
if(!active) return;active = false;observer?.disconnect();
window.removeEventListener('keydown',keydown,true);window.removeEventListener('change',relationChanged,true);document.removeEventListener('focusin',focusChanged,true);
if(showModal.noticeCleanup === cleanup) showModal.noticeCleanup = null;
const owned = overlay.contains(document.activeElement);
for(const [key,value] of attrs) { if(value === null) overlay.removeAttribute(key);else overlay.setAttribute(key,value); }
if(!restore || !owned || displaced || context() !== originalContext) return;
let target = visible(origin) && origin.matches('button,a[href],input,select,textarea,summary,[tabindex],[contenteditable="true"]') && !overlay.contains(origin) ? origin : null;
if(!target && origin?.closest('#profileSwitcher')) target = document.querySelector('#profileSwitcher>button');
if(!target) target = document.querySelector('.portal-purpose-nav [aria-selected="true"]');
if(visible(target)) { target.focus({preventScroll:true});if(target === origin && range) target.setSelectionRange(...range); }
};
cleanup.returnFocus = () => active && !displaced && context() === originalContext && overlay.contains(document.activeElement) ? {origin,range} : null;
const keydown = event => {
if(!active || overlay.style.display !== 'flex') return;
const inside = overlay.contains(event.target);
// A newer input or a separate top-layer dialog keeps its own keyboard ownership.
if(!inside && (displaced || event.target !== origin || event.target.closest?.('dialog[open]'))) return;
if(!inside && event.target.tagName === 'SELECT' && event.key !== 'Tab') {
// Preserve native selection defaults without closing the window underneath.
if(event.key === 'Enter' || event.key === 'Escape') event.stopImmediatePropagation();
return;
}
if(event.key === 'Escape' || (event.key === 'Enter' && !event.isComposing)) { event.preventDefault();event.stopImmediatePropagation();closeCustomModal(); }
else if(event.key === 'Tab') { event.preventDefault();event.stopImmediatePropagation();focusInside(); }
};
setModalDepth(true);
document.getElementById('customModalMsg').innerText = msg;
document.getElementById('btnModalNo').style.display = 'none'; // 취소버튼 숨김
button.onclick = closeCustomModal;
overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');
overlay.removeAttribute('aria-labelledby');overlay.setAttribute('aria-label','안내');overlay.setAttribute('aria-describedby','customModalMsg');overlay.setAttribute('tabindex','-1');
overlay.dataset.portalNoticeSize = options?.compact ? 'compact' : 'text';
overlay.style.display = 'flex';showModal.noticeCleanup = cleanup;
window.addEventListener('keydown',keydown,true);window.addEventListener('change',relationChanged,true);document.addEventListener('focusin',focusChanged,true);
const noticeText = document.getElementById('customModalMsg').innerText;
observer = new MutationObserver(()=>{ if(overlay.style.display !== 'flex' || document.getElementById('btnModalNo').style.display !== 'none' || document.getElementById('customModalMsg').innerText !== noticeText) cleanup(false); });
observer.observe(overlay,{attributes:true,attributeFilter:['style'],childList:true,subtree:true});
if(!editing) focusInside();
}

// [신규] 모달 겹침 효과 제어
function setModalDepth(isPushBack) {
const overlays = document.querySelectorAll('.custom-modal-overlay');
// 현재 열려있는(display:flex) 모달 중, 최상위(확인창)가 아닌 것들을 찾음
overlays.forEach(el => {
if(el.id !== 'customModalOverlay' && el.style.display === 'flex') {
if(isPushBack) el.classList.add('modal-depth-back');
else el.classList.remove('modal-depth-back');
}
});
}

// 기존 showConfirmModal 수정 (Depth 적용)
function showConfirmModal(msg, yesCallback) {
clearExtraCapitalConfirmation();
showModal.noticeCleanup?.(false);
setModalDepth(true); // 기존 모달 뒤로 밀기
document.getElementById('customModalMsg').innerText = msg;
document.getElementById('btnModalNo').style.display = 'block';

const overlay = document.getElementById('customModalOverlay');
overlay.dataset.portalNoticeSize = 'text';
overlay.style.display = 'flex';

document.getElementById('btnModalYes').onclick = function() {
closeCustomModal();
if(yesCallback) yesCallback();
};
document.getElementById('btnModalNo').onclick = closeCustomModal;
}

function closeCustomModal() {
clearExtraCapitalConfirmation();
showModal.noticeCleanup?.(true);
const overlay = document.getElementById('customModalOverlay');
overlay.style.display = 'none';
delete overlay.dataset.portalNoticeSize;
setModalDepth(false);
}

// =========================================================================
// [1] 렌더링 함수 (주소창 초기값 세팅 포함)
// =========================================================================


// [수정] 수정 모드 토글 (주소 상세창 숨김 처리 및 스마트 새로고침 유지)
function toggleEditMode(isEdit) {
const state = portalProfileEditor;
if (portalProfileSaving || !isCurrentPortalProfileEditor(state)) return;
if (isEdit) {
    if (state.editing) return;
    state.editing = true;
    setPortalProfileEditMode(true);
    syncPortalProfileWriteButton(state);
} else {
    ++portalProfileValidationRevision;
    invalidatePortalAddressSearch();
    delete state.refundReturn;
    applyPortalProfileSnapshot(state.baseline);
    portalProfileDrafts.delete(state.key);
    state.editing = false;
    setPortalProfileEditMode(false);
    syncPortalProfileBankConflict(state);
}
}

function setPortalProfileEditMode(isEdit) {
const inputs = document.querySelectorAll('.readonly-text, .editable-input');
const viewAddr = document.getElementById('viewAddressBox');
const editAddr = document.getElementById('editAddressBox');
const viewPhone = document.getElementById('viewPhoneBox');
const editPhone = document.getElementById('editPhone');
const viewBank = document.getElementById('viewBankBox');
const editBank = document.getElementById('editBankBox');
const viewBiz = document.getElementById('viewBizNoBox');
const editBiz = document.getElementById('editBizNo');
const viewCorp = document.getElementById('viewCorpNoBox');
const editCorp = document.getElementById('editCorpNo');
const isGroupVisible = !document.getElementById('orgInfoGroup').classList.contains('hidden');
const groupContactFields = [
{ view: document.getElementById('viewRepresentativeNameBox'), edit: document.getElementById('editRepresentativeName') },
{ view: document.getElementById('viewContactNameBox'), edit: document.getElementById('editContactName') },
{ view: document.getElementById('viewContactPositionBox'), edit: document.getElementById('editContactPosition') }
];

// 계좌번호 입력창
const accInput = document.getElementById('editAccountNo');
// [신규] 상세 주소 입력창
const detailAddrInput = document.getElementById('editAddrDetail');

if (isEdit) {
setProfileDetailsExpanded(true);
// [수정 모드]
document.getElementById('btnEditProfile').classList.add('hidden');
document.getElementById('btnSaveProfile').textContent = '저장';
document.getElementById('btnSaveProfile').classList.remove('hidden');
document.getElementById('btnCancelEdit').classList.remove('hidden');

inputs.forEach(el => {
el.readOnly = false;
el.classList.add('editable-input');
el.classList.remove('readonly-text');
});

// 계좌번호 초기화 (빈 값 전략)
accInput.value = ''; 
accInput.placeholder = '변경 시에만 입력하세요 (기존 정보 유지)';

// ★ [핵심] 수정 모드 진입 시 상세주소창은 일단 숨김
// (주소를 안 바꿀 거면 굳이 상세창을 띄우지 않음. editAddrMain에 전체 주소가 있음)
detailAddrInput.style.display = 'none';

// 화면 전환
viewAddr.style.display = 'none'; editAddr.style.display = 'block';
viewPhone.style.display = 'none'; editPhone.style.display = 'block';
viewBank.style.display = 'none'; editBank.style.display = 'flex';

if(isGroupVisible) {
viewBiz.style.display = 'none'; editBiz.style.display = 'block';
viewCorp.style.display = 'none'; editCorp.style.display = 'block';
groupContactFields.forEach(field => {
if (field.view) field.view.style.display = 'none';
if (field.edit) field.edit.style.display = 'block';
});
}
document.querySelectorAll('.edit-mode-only').forEach(el => el.style.display = 'block');

} else {
// [취소 버튼]

document.getElementById('btnEditProfile').classList.remove('hidden');
document.getElementById('btnSaveProfile').classList.add('hidden');
document.getElementById('btnCancelEdit').classList.add('hidden');

inputs.forEach(el => {
el.readOnly = true;
el.classList.remove('editable-input');
el.classList.add('readonly-text');
});

viewAddr.style.display = 'block'; editAddr.style.display = 'none';
viewPhone.style.display = 'block'; editPhone.style.display = 'none';
viewBank.style.display = 'block'; editBank.style.display = 'none';
viewBiz.style.display = 'block'; editBiz.style.display = 'none';
viewCorp.style.display = 'block'; editCorp.style.display = 'none';
groupContactFields.forEach(field => {
if (field.view) field.view.style.display = 'block';
if (field.edit) field.edit.style.display = 'none';
});

document.querySelectorAll('.edit-mode-only').forEach(el => el.style.display = 'none');

document.getElementById('bizNoError').style.display = 'none';
document.getElementById('corpNoError').style.display = 'none';
}
}

// [수정] 다음 주소 찾기 (검색 완료 시 상세주소창 노출)
async function execDaumPostcode(opener = document.activeElement) {
const editor = portalProfileEditor;
if (!isCurrentPortalProfileEditor(editor) || !editor.editing || portalProfileSaving || portalAddressSearch) return;
var element_layer = document.getElementById('layer');
const main = document.getElementById('editAddrMain'), detail = document.getElementById('editAddrDetail');
const request = {editor,revision:portalProfileLoadRevision,main:main.value,detail:detail.value,opener};
portalAddressSearch = request;
request.opener?.setAttribute('aria-busy','true');
try {
await portalFeatureAssets.load('postcode');
if (portalAddressSearch !== request) return;
if (!isCurrentPortalProfileEditor(editor) || !editor.editing || portalProfileSaving
    || request.revision !== portalProfileLoadRevision || main.value !== request.main || detail.value !== request.detail) {
invalidatePortalAddressSearch();return;
}
request.opener?.removeAttribute('aria-busy');
const Postcode=window.kakao?.Postcode||window.daum?.Postcode;
new Postcode({
oncomplete: function(data) {
if (portalAddressSearch !== request || !isCurrentPortalProfileEditor(editor) || !editor.editing || portalProfileSaving
    || request.revision !== portalProfileLoadRevision || element_layer.style.display === 'none'
    || main.value !== request.main || detail.value !== request.detail || detail.disabled) return;
invalidatePortalAddressSearch();
var addr = ''; 
var extraAddr = ''; 

if (data.userSelectedType === 'R') { 
addr = data.roadAddress;
} else { 
addr = data.jibunAddress;
}

if(data.userSelectedType === 'R'){
if(data.bname !== '' && /[동|로|가]$/g.test(data.bname)){
extraAddr += data.bname;
}
if(data.buildingName !== '' && data.apartment === 'Y'){
extraAddr += (extraAddr !== '' ? ', ' + data.buildingName : data.buildingName);
}
if(extraAddr !== ''){
addr += ' (' + extraAddr + ')';
}
}

// 값 넣기
main.value = addr;

// ★ [핵심] 검색이 완료되면 상세주소 입력창을 보여주고 포커스 이동
var detailInput = document.getElementById('editAddrDetail');
detailInput.style.display = 'block'; // 숨겨뒀던 창을 보여줌
detailInput.value = '';              // 기존 값 초기화
main.dispatchEvent(new Event('input',{bubbles:true}));
detailInput.dispatchEvent(new Event('input',{bubbles:true}));
detailInput.focus();                 // 커서 이동

// 레이어 닫기
element_layer.style.display = 'none';
},
onclose: function() {
if (portalAddressSearch === request) closeDaumPostcode();
},
width : '100%',
height : '100%',
maxSuggestItems : 5
}).embed(element_layer);

element_layer.style.display = 'block';
initLayerPosition();
document.getElementById('btnCloseLayer')?.focus();
} catch (_) {
if (portalAddressSearch === request) {
invalidatePortalAddressSearch();
showModal('주소 검색을 열지 못했습니다. 잠시 후 다시 시도해 주세요.');
}
}
}

// (보조) 레이어 위치 잡는 함수
function initLayerPosition(){
var element_layer = document.getElementById('layer');
var width = 300; 
var height = 400;
var borderWidth = 5;

// 위에서 선언한 값들을 실제 element에 넣음
element_layer.style.width = width + 'px';
element_layer.style.height = height + 'px';
element_layer.style.border = borderWidth + 'px solid';

// 실행되는 순간의 화면 너비와 높이 값을 가져와서 중앙에 뜰 수 있도록 위치를 계산
element_layer.style.left = (((window.innerWidth || document.documentElement.clientWidth) - width)/2 - borderWidth) + 'px';
element_layer.style.top = (((window.innerHeight || document.documentElement.clientHeight) - height)/2 - borderWidth) + 'px';
}

// (보조) 닫기 버튼용 함수
function closeDaumPostcode() {
const opener=portalAddressSearch?.opener;
invalidatePortalAddressSearch();
if (opener?.isConnected) opener.focus();
}

// ==========================================
// [추가] 1. 생일 축하 로직
// ==========================================
function checkBirthday(member) {
if(isMemberGroupRecord(member)) return;
const birth = getMemberBirthDateFromRecord(member);
if(birth && birth.toISOString().slice(5,10) === formatMemberKstDate(new Date()).slice(5)) {
const banner = document.getElementById('birthdayBanner');
document.getElementById('birthdayMsgName').textContent = member.name;
banner.style.display = 'block';
// 세션 스토리지 체크 (새로고침 시 계속 터지는 것 방지)
if(!sessionStorage.getItem('birthdayShown')) {
fireConfetti();
sessionStorage.setItem('birthdayShown', 'true');
}
}
}
function fireConfetti() {
const banner=document.getElementById('birthdayBanner'), revision=portalProfileLoadRevision, actor=curAuth?.id, member=curMem?.id;
if (!banner?.getClientRects().length || portalConfettiPending) return;
portalConfettiPending=portalFeatureAssets.load('confetti').then(()=>{
if (revision===portalProfileLoadRevision && actor===curAuth?.id && member===curMem?.id && banner.getClientRects().length)
window.confetti({ particleCount:150, spread:70, origin:{y:0.6}, disableForReducedMotion:true });
}).catch(()=>{}).finally(()=>{portalConfettiPending=null;});
}

// ==========================================
// [추가] 2. 가족/직원 관리
// ==========================================
// ==========================================
// [가족/단체 관리] 신규 생성 & 연결 신청 로직
// ==========================================

// Draft ownership is an in-memory UI boundary, never an authorization source.
function getFamilyRegistrationOwner(member = curMem) {
const actor = String(curAuth?.id || '').trim();
const coop = String(member?.coop_id || currentMemberCoopId || '').trim();
const profile = String(member?.id || '').trim();
return actor && coop && profile ? JSON.stringify([actor, coop, profile]) : '';
}
function closeFamilyRegistrationModal() {
window.PortalChildPreparation?.invalidate();
window.PortalChildDrafts?.retain();
retainPortalConnectDraft();++portalConnectSearchRevision;portalConnectPending = null;
++familyRegistrationRevision;
tempChildData = null;
window.ChildDirectConsent?.clear();
const legacyConsent = document.querySelector('#customModalMsg #consentCheck1');
if (legacyConsent && (legacyConsent.closest('[data-child-consent]') || document.getElementById('btnModalYes')?.onclick === executeChildJoin)) {
document.getElementById('customModalOverlay').style.display = 'none';
document.getElementById('customModalMsg').replaceChildren();
document.getElementById('btnModalYes').onclick = null;
document.getElementById('btnModalNo').onclick = null;
}
const overlay = document.getElementById('familyModalOverlay');
if (overlay) overlay.style.display = 'none';
}
function resetFamilyRegistrationDraft() {
closeFamilyRegistrationModal();
window.PortalChildDrafts?.dropCurrent();
familyRegistrationOwner = '';
clearFamilyRegistrationInputs();
}
function clearFamilyRegistrationInputs() {
for (const id of ['newFamName','newFamRrn1','newFamRrn2','newFamEmail','newFamRelInput','newFamCapital','newFamBank','newFamAcc']) {
const input = document.getElementById(id); if (input) input.value = '';
}
const number = document.getElementById('newFamId'); if (number) number.value = '자동 생성 예정';
const relation = document.getElementById('newFamRelSelect'); if (relation) relation.value = '부';
document.getElementById('newFamRelInput')?.classList.add('hidden');
}
window.addEventListener('pagehide', resetFamilyRegistrationDraft);

/* CHILD_PROFILE_DRAFTS_START */
// Drafts stay in memory. Only an opaque request nonce survives a tab reload;
// it never restores consent or authorizes a registration.
window.PortalLegacyChildRequests = (() => {
const tasks=new Map(),ids=['newFamName','newFamRrn1','newFamRrn2','newFamEmail','newFamRelSelect','newFamRelInput','newFamCapital','newFamBank','newFamAcc'];
const snapshot=()=>JSON.stringify(ids.map(id=>[id,document.getElementById(id)?.value]));
const owner=()=>getFamilyRegistrationOwner();
const bodyKey=(params,consents)=>JSON.stringify([Object.entries(params||{}).sort(([a],[b])=>a.localeCompare(b)),consents]);
const captureView=()=>({revision:familyRegistrationRevision,values:snapshot(),data:typeof tempChildData==='undefined'?null:tempChildData,notice:document.getElementById('customModalMsg')?.firstChild,focus:document.activeElement});
const canNotice=view=>view.revision===familyRegistrationRevision&&view.values===snapshot()
 &&view.data===(typeof tempChildData==='undefined'?null:tempChildData)&&view.notice===document.getElementById('customModalMsg')?.firstChild
 &&document.getElementById('customModalOverlay')?.style.display!=='flex'&&view.focus===document.activeElement
 &&!document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
const storageKey=key=>'coop-child-request:v1:'+key;
function keepNonce(r,remove=false){try{const key=storageKey(r.owner);if(remove){if(sessionStorage.getItem(key)===r.id)sessionStorage.removeItem(key);}else sessionStorage.setItem(key,r.id);}catch(_){/* Restricted storage: in-memory recovery and beforeunload protection remain. */}}
function restore(){const key=owner();if(!key||familyRegistrationOwner!==key)return null;try{const id=sessionStorage.getItem(storageKey(key));if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id||''))return null;
 const r={id,owner:key,actor:String(curAuth?.id||''),coop:String(currentMemberCoopId||curMem?.coop_id||''),manager:getActiveMemberProfileId(),params:null,consents:null,snapshot:null,modalRevision:familyRegistrationRevision,bodyMatches:false,phase:'unknown',everUnknown:true,writePending:false};tasks.set(key,r);return r;
}catch(_){return null;}}
const current=r=>tasks.get(r.owner)===r&&r.owner===owner()&&familyRegistrationOwner===r.owner&&document.getElementById('familyModalOverlay')?.style.display==='flex'&&!document.getElementById('famTabNew')?.classList.contains('hidden');
const unknown=(error,status)=>status===0||status>=500||/fetch|network|timeout|timed.?out|abort|통신/i.test(String(error?.message||error?.name||''))||(!status&&!error?.code&&!/^[A-Z][A-Z0-9_]{3,}$/.test(String(error?.message||'')));
function render(){
const r=tasks.get(owner())||restore(),host=document.getElementById('famTabNew');if(!host)return;
let panel=document.getElementById('legacyChildRequestStatus');
if(!r){if(panel)panel.hidden=true;return;}if(!current(r))return;
if(!panel){panel=document.createElement('div');panel.id='legacyChildRequestStatus';panel.className='alert alert-info small';
 const text=document.createElement('span');text.className='d-block';text.setAttribute('role','status');text.setAttribute('aria-live','polite');
 const button=document.createElement('button');button.type='button';button.className='btn btn-sm btn-outline-primary mt-2';button.style.minHeight='44px';button.style.maxWidth='100%';button.style.overflowWrap='anywhere';panel.append(text,button);host.prepend(panel);}
panel.hidden=false;const text=panel.querySelector('span'),button=panel.querySelector('button');
text.textContent=r.phase==='saving'?'자녀 가입 신청을 처리하고 있습니다.':r.phase==='registered'?'이전 자녀 가입 신청이 접수되었습니다.':r.phase==='not_recorded'?'이전 신청의 접수 내역이 확인되지 않았습니다.':r.phase==='failed'?r.message:'신청 처리 결과를 확인하지 못했습니다. 입력한 내용은 유지됩니다.';
button.hidden=r.phase==='saving'||r.phase==='failed';button.disabled=false;button.setAttribute('aria-disabled',String(!!r.readPromise));button.setAttribute('aria-busy',String(!!r.readPromise));
button.textContent=r.phase==='registered'?'확인':r.phase==='not_recorded'&&!r.writePending?'입력 내용 다시 확인':'결과 다시 확인';
button.onclick=()=>{if(r.readPromise)return;return r.phase==='registered'?accept(r,true):r.phase==='not_recorded'&&!r.writePending?submitNewChild():check(r);};
reviewPrevious();
}
function accept(r,manual=false){
if(!current(r)||(!manual&&r.modalRevision!==familyRegistrationRevision))return;
const same=r.snapshot===snapshot()&&r.bodyMatches!==false;
tasks.delete(r.owner);keepNonce(r,true);render();
if(same)resetFamilyRegistrationDraft();
showModal(same?'🎉 가입 신청이 접수되었습니다. 출자금 입금과 관리자 확인 후 승인됩니다.':'이전 가입 신청이 접수되었습니다. 현재 작성한 신청은 아직 제출하지 않았습니다.');
document.getElementById('btnModalYes').textContent='확인';
if(same)void refreshRegisteredChild(r.owner);
}
async function write(r){
if(r.writePending)return r.waiter;if(!r.params)return;const view=captureView(),params=r.params,consents=r.consents;
r.writeRevision=(r.writeRevision||0)+1;
r.phase='saving';r.writePending=true;render();let timer;
const operation=Promise.resolve().then(()=>r.owner===owner()&&r.params===params?_supabase.rpc('create_full_child_member',{...params,p_request_id:r.id,p_consents:consents}):{error:{code:'CHILD_REQUEST_CONTEXT_CHANGED',message:'CHILD_REQUEST_CONTEXT_CHANGED'},status:409}).then(response=>{
 r.writePending=false;
 if(response?.error){if(r.phase!=='registered'){r.everUnknown=r.everUnknown||unknown(response.error,response.status);r.phase=r.everUnknown?'unknown':'failed';if(r.phase==='failed')keepNonce(r,true);r.message=CoopMemberCapital.errorMessage(response.error)||childRegistrationMessage(response.error);}}
 else if(typeof response?.data==='string'&&/^\d{4}-\d{4}-\d{4}$/.test(response.data)){r.phase='registered';r.number=response.data;r.bodyMatches=true;}
 else if(r.phase!=='registered'){r.phase='unknown';r.everUnknown=true;}
 if(current(r)){render();if(canNotice(view)){if(r.phase==='registered')accept(r);else if(r.phase==='failed')showModal(r.message);}}
 return r;
},()=>{r.writePending=false;r.everUnknown=true;if(r.phase!=='registered')r.phase='unknown';render();return r;});
r.waiter=Promise.race([operation,new Promise(resolve=>{timer=setTimeout(()=>{if(r.writePending&&r.phase!=='registered'){r.everUnknown=true;r.phase='unknown';render();}resolve(r);},15000);})]).finally(()=>clearTimeout(timer));return r.waiter;
}
async function check(r=tasks.get(owner())||restore()){
if(!r||!current(r)||r.readPromise)return r?.readPromise;const view=captureView(),writeRevision=r.writeRevision||0;let timer;
r.readPromise=Promise.race([Promise.resolve().then(()=>_supabase.rpc('get_child_join_request_result',{p_request_id:r.id,p_manager_id:r.manager})),new Promise(resolve=>{timer=setTimeout(()=>resolve({error:{message:'RESULT_TIMEOUT'},status:0}),15000);})]).then(response=>{
 if((r.writeRevision||0)!==writeRevision)return;
 if(r.phase==='registered')return;
 if(response?.error){r.phase='unknown';return;}
 const value=response?.data;
 if(value?.state==='registered'&&/^\d{4}-\d{4}-\d{4}$/.test(value.result?.member_number||'')){r.phase='registered';r.number=value.result.member_number;if(current(r)&&canNotice(view))accept(r,true);}
 else if(value?.state==='not_recorded'&&!r.writePending)r.phase='not_recorded';else r.phase='unknown';
},()=>{if((r.writeRevision||0)===writeRevision&&r.phase!=='registered')r.phase='unknown';}).finally(()=>{clearTimeout(timer);r.readPromise=null;render();});render();return r.readPromise;
}
function reviewPrevious(){
const r=tasks.get(owner()),overlay=document.getElementById('customModalOverlay'),host=document.getElementById('customModalMsg');
if(!r||r.phase!=='registered'||!current(r)||overlay?.style.display!=='flex'||!host?.querySelector('#consentCheck1'))return false;
const revision=familyRegistrationRevision,values=snapshot(),data=tempChildData,same=r.snapshot===values&&r.bodyMatches!==false;
let notice=host.querySelector('[data-child-prior-receipt]');if(!notice){notice=document.createElement('div');notice.dataset.childPriorReceipt='';notice.className='alert alert-info small';host.prepend(notice);}
const yes=document.getElementById('btnModalYes');
const unchanged=()=>tasks.get(r.owner)===r&&current(r)&&r.phase==='registered'&&revision===familyRegistrationRevision&&values===snapshot()&&data===tempChildData&&overlay.style.display==='flex';
if(same){notice.textContent='이 신청은 이미 접수되었습니다.';notice.setAttribute('role','status');yes.textContent='접수 결과 확인';yes.onclick=()=>{if(unchanged())return accept(r,true);};return true;}
// Acknowledgement never becomes submission; keep its position and keyboard focus.
if(!notice.querySelector('#legacyChildPriorAcknowledge')){
 notice.removeAttribute('role');const text=document.createElement('p');text.textContent='이전 신청이 접수되었습니다. 현재 작성한 신청은 아직 제출하지 않았습니다.';
 const acknowledge=document.createElement('button');acknowledge.id='legacyChildPriorAcknowledge';acknowledge.type='button';acknowledge.className='btn btn-sm btn-outline-primary';acknowledge.textContent='이전 접수 확인';Object.assign(acknowledge.style,{minHeight:'44px',maxWidth:'100%',whiteSpace:'normal'});
 const status=document.createElement('span');status.dataset.childPriorAcknowledged='';status.setAttribute('role','status');status.textContent='이전 접수를 확인했습니다.';Object.assign(status.style,{display:'block',visibility:'hidden',marginTop:'8px'});notice.replaceChildren(text,acknowledge,status);
}
const acknowledge=notice.querySelector('#legacyChildPriorAcknowledge');acknowledge.setAttribute('aria-disabled','false');
acknowledge.onclick=()=>{if(!unchanged())return;tasks.delete(r.owner);keepNonce(r,true);render();acknowledge.setAttribute('aria-disabled','true');notice.querySelector('[data-child-prior-acknowledged]').style.visibility='visible';};
yes.textContent='새 신청 제출';yes.onclick=executeChildJoin;return true;
}
function submit(params,consents){
const key=owner();let r=tasks.get(key)||restore();
if(r?.phase==='registered'){if(!reviewPrevious())accept(r,true);return;}
if(r&&['saving','unknown','not_recorded'].includes(r.phase)){
 if(r.phase==='not_recorded'&&!r.writePending){
  if(r.readPromise)return r.readPromise;
  const values=snapshot();
  if(!r.params||bodyKey(r.params,r.consents)!==bodyKey(params,consents)||r.snapshot!==values)r.bodyMatches=false;
  r.params={...params};r.consents={...consents};r.snapshot=values;r.modalRevision=familyRegistrationRevision;
  return write(r);
 }
 return r.writePending?r.waiter:check(r);
}
if(!key||familyRegistrationOwner!==key)return;
r={id:crypto.randomUUID(),owner:key,actor:String(curAuth?.id||''),coop:String(currentMemberCoopId||curMem?.coop_id||''),manager:params.p_manager_id,params:{...params},consents:{...consents},snapshot:snapshot(),modalRevision:familyRegistrationRevision,bodyMatches:true,phase:'ready',everUnknown:false,writePending:false};tasks.set(key,r);keepNonce(r);return write(r);
}
function clear(){for(const [key,r]of tasks){if(['saving','unknown','not_recorded'].includes(r.phase)){r.params=null;r.consents=null;r.snapshot=null;r.bodyMatches=false;}else tasks.delete(key);}const panel=document.getElementById('legacyChildRequestStatus');if(panel)panel.hidden=true;}
window.addEventListener('beforeunload',event=>{if([...tasks.values()].some(r=>r.actor===String(curAuth?.id||'')&&r.coop===String(currentMemberCoopId||curMem?.coop_id||'')&&['saving','unknown','not_recorded'].includes(r.phase))){event.preventDefault();event.returnValue='';}});
return Object.freeze({submit,check,render,clear,reviewPrevious,current:()=>tasks.get(owner())||restore()||null});
})();
window.PortalChildDrafts = (() => {
const ids = ['newFamName','newFamRrn1','newFamRrn2','newFamEmail','newFamRelSelect','newFamRelInput','newFamCapital','newFamBank','newFamAcc'];
const drafts = new Map();
let scope = '', active = null;
const snapshot = () => ids.map(id => {
const field = document.getElementById(id);
// A rejected paste can leave the previous number visible. Restoring that
// number without its error would silently turn it into a valid new draft.
return [id,id === 'newFamCapital' && field.validity.customError ? '' : field.value];
});
const currentScope = () => {
const actor = String(curAuth?.id || ''), coop = String(currentMemberCoopId || curMem?.coop_id || '');
return actor && coop && (!curMem?.coop_id || String(curMem.coop_id) === coop) ? JSON.stringify([actor,coop]) : '';
};
const current = () => active && scope && scope === currentScope()
    && active.owner === getFamilyRegistrationOwner() && familyRegistrationOwner === active.owner;
function clear() {
drafts.clear();active = null;scope = '';
window.PortalLegacyChildRequests?.clear();
window.ChildDirectConsent?.clearScope?.();
resetFamilyRegistrationDraft();
}
function syncScope() {
const next = currentScope();
if (scope !== next) { clear();scope = next; }
return next;
}
function retain() {
if (!active) return;
if (scope !== currentScope()) { clear();return; }
if (!current()) return;
const values = snapshot();
if (JSON.stringify(values) === JSON.stringify(active.baseline)) drafts.delete(active.owner);
else drafts.set(active.owner,{values,baseline:active.baseline});
}
function enter(owner) {
if (!syncScope() || owner !== getFamilyRegistrationOwner()) return false;
retain();
if (!current() || active.owner !== owner) {
const saved = drafts.get(owner);
clearFamilyRegistrationInputs();
const baseline = saved?.baseline || snapshot();
if (saved) for (const [id,value] of saved.values) document.getElementById(id).value = value;
document.getElementById('newFamRelInput').classList.toggle('hidden',document.getElementById('newFamRelSelect').value !== '직접입력');
active = {owner,baseline};
}
familyRegistrationOwner = owner;
return true;
}
function suspend() {
closeFamilyRegistrationModal();active = null;familyRegistrationOwner = '';
clearFamilyRegistrationInputs();
}
function dropCurrent() {
if (active) drafts.delete(active.owner);
active = null;
}
for (const type of ['input','change']) document.addEventListener(type,event => {
if (ids.includes(event.target?.id)) retain();
});
window.addEventListener('beforeunload',event => {
if (!syncScope()) return;
retain();
if (drafts.size) { event.preventDefault();event.returnValue = ''; }
});
return Object.freeze({enter,retain,suspend,dropCurrent,clear});
})();
/* CHILD_PROFILE_DRAFTS_END */

/* CHILD_CONSENT_PREPARATION_START */
window.PortalChildPreparation = (() => {
const ids = ['newFamName','newFamRrn1','newFamRrn2','newFamEmail','newFamRelSelect','newFamRelInput','newFamCapital','newFamBank','newFamAcc'];
let active = null, revision = 0;
const snapshot = () => JSON.stringify(ids.map(id => [id,document.getElementById(id).value]));
function invalidate() {
const previous = active;
active = null;++revision;tempChildData = null;
// Clear only a superseded preparation, not an already submitted request.
if (previous?.pending && previous.stage === 'consent') window.ChildDirectConsent?.clear();
const legacyConsent = document.querySelector('#customModalMsg #consentCheck1');
if (legacyConsent && (legacyConsent.closest('[data-child-consent]') || document.getElementById('btnModalYes')?.onclick === executeChildJoin)) {
document.getElementById('customModalOverlay').style.display = 'none';
document.getElementById('customModalMsg').replaceChildren();
document.getElementById('btnModalYes').onclick = null;
document.getElementById('btnModalNo').onclick = null;
}
}
function current(request) {
return !!request && active === request && request.revision === revision
    && request.owner === getFamilyRegistrationOwner() && request.owner === familyRegistrationOwner
    && document.getElementById('newFamCapital').validity.valid
    && request.coop === String(currentMemberCoopId || curMem?.coop_id || '')
    && (!curMem?.coop_id || String(curMem.coop_id) === request.coop)
    && request.modalRevision === familyRegistrationRevision && request.values === snapshot()
    && !document.getElementById('famTabNew').classList.contains('hidden')
    && (document.getElementById('familyModalOverlay').style.display === 'flex'
        || !!document.getElementById('childDirectConsentDialog'));
}
function run(prepare) {
if (active?.pending && current(active)) return active.promise;
if (!getFamilyRegistrationOwner() || familyRegistrationOwner !== getFamilyRegistrationOwner()
    || (curMem?.coop_id && currentMemberCoopId && String(curMem.coop_id) !== String(currentMemberCoopId))
    || document.getElementById('familyModalOverlay').style.display !== 'flex'
    || document.getElementById('famTabNew').classList.contains('hidden')) return;
invalidate();
const values = snapshot(), fields = new Map(JSON.parse(values));
const request = {owner:familyRegistrationOwner,coop:String(currentMemberCoopId || curMem?.coop_id || ''),modalRevision:familyRegistrationRevision,revision,values,pending:true,stage:'rules',promise:null,
    data:Object.freeze({name:fields.get('newFamName').trim(),rrn1:fields.get('newFamRrn1'),rrn2:fields.get('newFamRrn2'),
        email:fields.get('newFamEmail').trim().toLowerCase(),capital:portalContributionAmount(document.getElementById('newFamCapital')),
        relationship:fields.get('newFamRelSelect') === '직접입력' ? fields.get('newFamRelInput').trim() : fields.get('newFamRelSelect'),
        bank:fields.get('newFamBank'),acc:fields.get('newFamAcc')})};
active = request;
request.promise = Promise.resolve().then(() => current(request) ? prepare(request) : undefined)
    .finally(() => { request.pending = false; });
return request.promise;
}
for (const type of ['input','change']) document.addEventListener(type,event => {
if (ids.includes(event.target?.id)) invalidate();
});
return Object.freeze({run,current,invalidate,forData:data => active?.data === data && current(active) ? active : null});
})();
/* CHILD_CONSENT_PREPARATION_END */

// Reopening the same owner's form keeps its original input nodes and values.
async function openAddFamilyModal() {
const draftOwner = getFamilyRegistrationOwner();
if (!draftOwner) { resetFamilyRegistrationDraft(); return showModal('로그인 정보를 다시 확인해 주세요.'); }
if (window.PortalChildDrafts) {
if (!window.PortalChildDrafts.enter(draftOwner)) return;
} else if (familyRegistrationOwner !== draftOwner) resetFamilyRegistrationDraft();
retainPortalConnectDraft();
familyRegistrationOwner = draftOwner;
const draftRevision = ++familyRegistrationRevision;
const overlay = document.getElementById('familyModalOverlay');
overlay.style.display = 'flex';
window.PortalLegacyChildRequests?.render();

// 2. [수정] 탭 버튼 제어 (성인 개인만 자녀 신규등록 가능)
const tabNewBtn = document.querySelectorAll('#famModalTabs .nav-item')[0]; // 자녀 탭
const isGroup = isMemberGroupRecord(curMem);
const isMinorProfile = isMemberMinorRecord(curMem);
const canRegisterChild = !isGroup && !isMinorProfile && guardianEndsAt(curMem)>0
 && getRootMemberProfileId()===curMem.id && ['정상','active','normal'].includes(curMem.status);

if (!canRegisterChild) {
tabNewBtn.style.display = 'none';
switchFamTab('connect');
} else {
tabNewBtn.style.display = 'block';
switchFamTab('new');
window.PortalLegacyChildRequests?.render();
}

// 3. [추가] 연결 상태 확인 (비동기 로직)
// 연결 탭 영역에 로딩 표시
const connArea = document.getElementById('famTabConnect');
// 기존에 있던 검색창 대신 로딩바를 잠깐 띄웁니다.
connArea.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-success mb-2"></div><br><small>연결 정보를 확인 중입니다...</small></div>';

try {
const activeIsManagedProfile = isGroup || isMinorProfile;
let targetInfo = null;
if (activeIsManagedProfile) {
const {data: links,error} = await readPortalEntryRpc('list_my_profile_links',{p_profile:getActiveMemberProfileId()});
if(error || !Array.isArray(links)) throw error || new Error('LINK_READ_FAILED');
targetInfo = links.find(row=>row.relation_kind==='manager');
}
const isConnected = !!targetInfo;

// 4. 상태에 따라 화면 그리기 (다음 함수 호출)
if (draftRevision !== familyRegistrationRevision || draftOwner !== getFamilyRegistrationOwner() || overlay.style.display === 'none') return;
renderConnectTabUI(connArea, isConnected, targetInfo, activeIsManagedProfile);
restorePortalConnectDraft();

} catch (e) {
if (draftRevision !== familyRegistrationRevision || draftOwner !== getFamilyRegistrationOwner() || overlay.style.display === 'none') return;
CoopSafeLog.error("Connection Check Error:", e);
connArea.innerHTML = '<div class="text-center text-danger py-3">연결 정보를 불러오지 못했습니다.<br><button type="button" class="btn btn-sm btn-outline-secondary mt-2" onclick="openAddFamilyModal()">다시 시도</button></div>';
}
}

function getManagedLinkErrorMessage(error) {
const raw = String(error?.message || error || '').trim();
if (!raw) return '알 수 없는 오류가 발생했습니다.';
if (raw.includes('COOP_CONTEXT_REQUIRED')) return '조합 정보를 확인하지 못했습니다. 다시 로그인 후 시도해주세요.';
if (raw.includes('MANAGED_MEMBER_NOT_FOUND')) return '연결된 계정 정보를 찾을 수 없습니다.';
if (raw.includes('MANAGER_NOT_FOUND')) return '관리자 계정 정보를 찾을 수 없습니다.';
if (raw.includes('MANAGED_MEMBER_LINK_MISMATCH')) return '현재 연결 정보가 화면과 달라졌습니다. 새로고침 후 다시 확인해주세요.';
if (raw.includes('GROUP_ALREADY_MANAGED') || raw.includes('MANAGED_MEMBER_ALREADY_LINKED')) return '이미 다른 계정과 연결되어 있습니다. 먼저 기존 연결을 해제해주세요.';
if (raw.includes('ADULT_TO_ADULT_CONNECT_NOT_ALLOWED')) return '성인 개인끼리의 계정 관리는 지원하지 않습니다.';
if (raw.includes('CONNECT_TARGET_MUST_BE_ADULT_MANAGER')) return '단체나 미성년 자녀 계정은 성인 개인 조합원에게만 관리를 요청할 수 있습니다.';
if (raw.includes('CONNECT_MANAGER_MUST_BE_ADULT_PERSON')) return '단체 계정은 성인 개인 조합원만 관리할 수 있습니다.';
if (raw.includes('CONNECT_REQUESTER_NOT_ALLOWED')) return '현재 활성 프로필로 연결 신청을 할 수 없습니다.';
if (raw.includes('CONNECT_TARGET_NOT_FOUND') || raw.includes('INVALID_CONNECT_TARGET')) return '연결 대상을 확인하지 못했습니다. 다시 검색해주세요.';
if (raw.includes('권한이 없습니다')) return '이 연결을 해제할 권한이 없습니다.';
return '처리 결과를 확인하지 못했습니다. 다시 확인해주세요.';
}

// [신규] 연결 탭 UI 렌더링 (검색창 vs 해제화면 분기)
function renderConnectTabUI(container, isConnected, targetInfo, activeIsManagedProfile) {
if (isConnected) {
// [Case A] 이미 연결됨: 검색창 숨김 + 해제 버튼 노출
const safeTargetName = escapeHtml(targetInfo?.name || '알 수 없음');
const safeTargetId = encodeInlineArgument(targetInfo?.id || '');
const safeTargetNameArg = encodeInlineArgument(targetInfo?.name || '');
const msg = `현재 <b>'${safeTargetName}'</b> 님이<br>이 계정을 관리하고 있습니다.`;

container.innerHTML = `
           <div class="text-center py-4 bg-light rounded border">
               <div class="mb-3 text-success">
                   <i class="bi bi-link-45deg" style="font-size: 3rem;"></i>
               </div>
               <h6 class="fw-bold mb-3">연결된 계정</h6>
               <p class="text-muted mb-4 small">${msg}</p>
               
               <button class="btn btn-outline-danger btn-sm fw-bold px-4" onclick="disconnectRelation(decodeURIComponent('${safeTargetId}'), ${activeIsManagedProfile}, decodeURIComponent('${safeTargetNameArg}'), decodeURIComponent('${encodeInlineArgument(targetInfo.updated_at || '')}'))">
                   <i class="bi bi-x-circle me-1"></i> 연결 해제
               </button>
           </div>
       `;
} else {
// [Case B] 연결 안 됨: 기존 검색창 UI 복원
let guideMsg = '관리할 <b>단체 계정</b>은 이름/조합원번호로, <b>미성년 자녀 계정</b>은 이름과 생년월일로 검색하세요.';
if (isMemberGroupRecord(curMem)) {
guideMsg = '이 단체 계정을 관리할 <b>성인 개인 조합원</b>을 검색하세요.';
} else if (isMemberMinorRecord(curMem)) {
guideMsg = '이 미성년 자녀 계정을 관리할 <b>보호자(성인 개인)</b>를 검색하세요.';
}

container.innerHTML = `
           <div class="alert alert-warning border small mb-3">
               <i class="bi bi-info-circle-fill me-1"></i>
               단체 혹은 미성년 자녀 계정 관리를 위한 기능입니다.<br>
               성인 개인끼리의 계정 관리는 지원하지 않습니다.<br>
               <span class="text-muted">${guideMsg}</span>
           </div>

           <div class="input-group mb-3">
               <input type="text" id="searchConnectInput" class="form-control" placeholder="${activeIsManagedProfile?'성인 조합원 이름 또는 조합원번호':'단체명/조합원번호 또는 미성년 자녀 이름'}">
               <button class="btn btn-dark" onclick="searchTargetMember()">검색</button>
           </div>
           ${activeIsManagedProfile?'':`<input type="text" id="searchConnectIdentityInput" class="form-control form-control-sm mb-2" placeholder="미성년 검색 시 생년월일 6자리 또는 주민번호 앞 7자리">
           <div class="form-text x-small text-secondary mb-2">단체는 이름이나 조합원번호로 검색하고, 미성년 자녀는 보안을 위해 이름과 생년월일이 함께 맞아야 표시됩니다.</div>`}

           <div id="connectResultArea" class="border rounded p-2 bg-white" style="height: 150px; overflow-y: auto;">
               <p class="text-center text-muted small py-4">검색어를 입력하세요.</p>
           </div>
       `;
}
}

// [신규] 연결 해제 로직 (개인/단체 공용)
async function disconnectRelation(targetId, amIGroup, targetName = '', expectedUpdatedAt) {
const activeProfileId = getActiveMemberProfileId();
const owner = getFamilyRegistrationOwner(), relationRevision = portalFamilyListRevision;
const managedId = amIGroup ? activeProfileId : targetId;
const managerId = amIGroup ? targetId : activeProfileId;
const displayName = String(targetName || '').trim() || (amIGroup ? '관리자' : '선택한 계정');

if (!managedId || !managerId || expectedUpdatedAt === undefined) {
showModal('연결 정보를 확인하지 못했습니다. 새로고침 후 다시 시도해주세요.');
return;
}

const confirmMsg = amIGroup
? `'${displayName}' 님과의 관리자 연결을 해제하시겠습니까?\n이제 이 계정은 직접 관리해야 합니다.`
: `'${displayName}' 계정과의 관리 연결을 해제하시겠습니까?\n계정은 삭제되지 않고 관리 연결만 해제됩니다.`;

showConfirmModal(confirmMsg, async () => {
if(!owner || owner !== getFamilyRegistrationOwner() || relationRevision !== portalFamilyListRevision) return;
if (window.__memberAppLocks.disconnectRelation) {
showModal('이미 연결 해제를 처리 중입니다. 잠시만 기다려주세요.');
return;
}

window.__memberAppLocks.disconnectRelation = true;
showLoading(true, '해제 처리 중...');

try {
const { error } = await _supabase.rpc('disconnect_managed_member', {
managed_uuid: managedId,
manager_uuid: managerId,
p_expected_updated_at: expectedUpdatedAt || null
});
if (error) throw error;

signalManagedChange();
if (owner !== getFamilyRegistrationOwner()) return;
if (amIGroup && curMem) {
curMem.manager_id = null;
curMem.rep_uuid = null;
}

showLoading(false);
const familyOverlay = document.getElementById('familyModalOverlay');
if (familyOverlay) familyOverlay.style.display = 'none';
setModalDepth(false);
showModal('연결이 해제되었습니다.');

const rootProfileId = getRootMemberProfileId();
const refreshProfileId = (amIGroup && rootProfileId && rootProfileId !== managedId)
? rootProfileId
: getPreferredDashboardProfileId();

try {
const refreshed = await loadDashboardData(refreshProfileId);
if (refreshed?.ok && typeof loadManagedProfiles === 'function') {
await loadManagedProfiles(rootProfileId || (curAuth ? curAuth.id : null),refreshed);
}
} catch (refreshError) {
CoopSafeLog.warn("Managed profile refresh failed after disconnect:", refreshError);
}
} catch (error) {
showLoading(false);
if (owner === getFamilyRegistrationOwner() && String(error?.message).includes('MANAGED_MEMBER_LINK_MISMATCH')) {
closeFamilyRegistrationModal();
void loadFamilyList(activeProfileId);
}
if (owner === getFamilyRegistrationOwner()) showModal('해제 실패: ' + getManagedLinkErrorMessage(error));
} finally {
window.__memberAppLocks.disconnectRelation = false;
}
});
}

// 2. 탭 전환
function switchFamTab(tabName) {
const tabNew = document.getElementById('famTabNew');
const tabConn = document.getElementById('famTabConnect');
const btns = document.querySelectorAll('#famModalTabs .nav-link');
if (!tabNew.classList.contains('hidden') !== (tabName === 'new')) window.PortalChildPreparation?.invalidate();

if(tabName === 'new') {
tabNew.classList.remove('hidden');
tabConn.classList.add('hidden');
btns[0].classList.add('active');
btns[1].classList.remove('active');
} else {
tabNew.classList.add('hidden');
tabConn.classList.remove('hidden');
btns[0].classList.remove('active');
btns[1].classList.add('active');
}
}

// [수정] 1차 검증 및 동의서 모달 호출
async function submitNewChild() {
if (!ERPNumberInput.reportContacts('newFamRrn1', 'newFamRrn2', 'newFamAcc')) return;
if (!document.getElementById('newFamCapital').reportValidity()) return;
const prepare = async request => {
const draftOwner = familyRegistrationOwner, draftRevision = familyRegistrationRevision;
if (!draftOwner || draftOwner !== getFamilyRegistrationOwner()) return;
const data = request?.data || {
name:document.getElementById('newFamName').value.trim(),rrn1:document.getElementById('newFamRrn1').value,
rrn2:document.getElementById('newFamRrn2').value,capital:portalContributionAmount(document.getElementById('newFamCapital')),
email:document.getElementById('newFamEmail').value.trim().toLowerCase(),
relationship:document.getElementById('newFamRelSelect').value === '직접입력'
    ? document.getElementById('newFamRelInput').value.trim() : document.getElementById('newFamRelSelect').value,
bank:document.getElementById('newFamBank').value,acc:document.getElementById('newFamAcc').value
};
const {name,rrn1,rrn2,email,capital,relationship} = data;
const current = () => draftOwner === familyRegistrationOwner && draftOwner === getFamilyRegistrationOwner()
    && draftRevision === familyRegistrationRevision && (!request || window.PortalChildPreparation.current(request));

// 2. [검증] 필수 입력
if(!name || rrn1.length !== 6 || rrn2.length < 1 || !relationship) {
return showModal('필수 정보를 모두 입력해주세요.');
}

if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
return showModal('자녀 이메일 형식이 올바르지 않습니다.');
}

// 3. [검증] 미성년자 여부
if (!isMinor(rrn1, rrn2)) {
return showModal('가족(자녀) 신규 등록은\n미성년자만 가능합니다.');
}

// Same cooperative-specific rules as self-registration.
let rules;
try { rules = await loadMemberCapitalRules(); }
catch (_) { if (current()) showModal('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.'); return; }
if (!current()) return;
if (!CoopMemberCapital.valid(capital, rules)) return showModal(CoopMemberCapital.guidance(rules));
if (!CoopMemberCapital.withinLimit(capital, rules)) return showModal(CoopMemberCapital.limitWarning(rules));

// 5. 동의서 모달 띄우기 (데이터 전달)
return openConsentModal(data,request);
};
return window.PortalChildPreparation ? window.PortalChildPreparation.run(prepare) : prepare(null);
}

// 4. [탭2] 연결 대상 검색
// [수정] 연결 대상 검색 (RPC 사용, 문법 에러 수정됨)
async function searchTargetMember() {
const keyword = document.getElementById('searchConnectInput').value.trim();
if(keyword.length < 2) return showModal('검색어를 2글자 이상 입력하세요.');

const area = document.getElementById('connectResultArea');
const identityInput = document.getElementById('searchConnectIdentityInput');
const identityHint = identityInput ? identityInput.value.trim() : '';
const activeProfileId = getActiveMemberProfileId();
if (!activeProfileId) return showModal('현재 조합원 프로필을 확인하지 못했습니다. 다시 로그인 후 시도해주세요.');
const owner = getFamilyRegistrationOwner(), modalRevision = familyRegistrationRevision;
if(!owner || familyRegistrationOwner !== owner || document.getElementById('familyModalOverlay').style.display === 'none') return;
if(portalConnectPending?.owner === owner && portalConnectPending.keyword === keyword && portalConnectPending.identityHint === identityHint) return portalConnectPending.promise;
const request = {owner,keyword,identityHint,revision:++portalConnectSearchRevision};
const currentSearch = () => portalConnectPending === request && request.revision === portalConnectSearchRevision
    && owner === getFamilyRegistrationOwner() && modalRevision === familyRegistrationRevision
    && document.getElementById('familyModalOverlay').style.display !== 'none'
    && keyword === document.getElementById('searchConnectInput')?.value.trim()
    && area === document.getElementById('connectResultArea')
    && identityHint === (document.getElementById('searchConnectIdentityInput')?.value.trim() ?? '');
portalConnectPending = request;retainPortalConnectDraft();

area.innerHTML = '<p class="text-center text-muted small py-3">검색 중...</p>';

request.promise = Promise.resolve().then(async () => {
try {
if(!currentSearch()) return;
// 1. RPC 호출 (체이닝 없이 단독 실행)
const { data: list, error } = await readPortalEntryRpc('search_profiles_for_connect', {
keyword: keyword,
requester_uuid: activeProfileId,
identity_hint: identityHint
});
if(!currentSearch()) return;

if (error) {
CoopSafeLog.error("[membermanage] operation failed", error);
area.innerHTML = `<p class="text-center text-danger small py-3">${escapeHtml(getManagedLinkErrorMessage(error))}</p>`;
return;
}

area.innerHTML = '';

// 2. 나 자신 제외 필터링 (JS에서 처리)
// (curMem이 로드된 상태여야 함)
const myId = curMem ? curMem.id : null;
if (!Array.isArray(list) || list.some(m => !m?.id)) throw new Error('CONNECT_SEARCH_INVALID');
const filteredList = list.filter(m => m.id !== myId);

if(filteredList.length === 0) {
area.innerHTML = !identityInput ? '<p class="text-center text-muted small py-3">검색 결과가 없습니다.</p>' : '<p class="text-center text-muted small py-3">검색 결과가 없습니다.<br>미성년 자녀는 이름과 생년월일이 함께 맞아야 표시됩니다.</p>';
return;
}

let html = '<ul class="list-group list-group-flush small">';
filteredList.forEach(m => {
const typeBadge = isMemberGroupRecord(m) ? '<span class="badge bg-info">단체</span>' : '<span class="badge bg-secondary">개인</span>';
// 이메일 마스킹 (선택 사항)
const emailDisplay = escapeHtml(m.email || '이메일 없음');
const safeTargetId = encodeInlineArgument(m.id || '');
const safeTargetName = escapeHtml(m.name || '');
const safeTargetNameArg = encodeInlineArgument(m.name || '');

html += `
           <li class="list-group-item d-flex justify-content-between align-items-center p-2">
               <div>
                   ${typeBadge} <b>${safeTargetName}</b>
                   <br><span class="text-muted x-small">${emailDisplay}</span>
               </div>
               <button class="btn btn-sm btn-outline-primary" onclick="requestConnect(decodeURIComponent('${safeTargetId}'), decodeURIComponent('${safeTargetNameArg}'))">
                   연결 신청
               </button>
           </li>`;
});
html += '</ul>';
area.innerHTML = html;
} catch(error) {
if(currentSearch()) {
CoopSafeLog.warn('연결 대상 조회 실패',error?.code || 'CONNECT_SEARCH_FAILED');
area.textContent = '검색하지 못했습니다. 다시 시도해주세요.';
}
} finally { if(portalConnectPending === request) portalConnectPending = null; }
});
return request.promise;
}

// 5. [탭2] 연결 신청 (Propose) -> coop_applications 테이블 활용
// [수정] 연결 신청 함수 (모달 닫기 -> 화면 스크롤 -> 인라인 메시지 표시)
async function requestConnect(targetUuid, targetName) {
const owner = getFamilyRegistrationOwner(), activeProfileId = getActiveMemberProfileId();
const modalRevision = familyRegistrationRevision, searchRevision = portalConnectSearchRevision;
const current = () => owner && owner === getFamilyRegistrationOwner() && modalRevision === familyRegistrationRevision
    && searchRevision === portalConnectSearchRevision && document.getElementById('familyModalOverlay').style.display !== 'none';
if(!current()) return;

// confirm 모달은 유지 (사용자 실수 방지)
showConfirmModal(`'${targetName}' 님과 연결을 신청하시겠습니까?`, async () => {
if(!current()) return;
if (window.__memberAppLocks.requestConnect) {
showModal('이미 연결 신청 처리 중입니다. 잠시만 기다려주세요.');
return;
}
window.__memberAppLocks.requestConnect = true;
showLoading(true);

try {
if (!activeProfileId) {
throw new Error('현재 조합원 프로필을 확인하지 못했습니다. 다시 로그인 후 시도해주세요.');
}

const outcome = await ERPWriteResult.send(() => _supabase.rpc('request_managed_profile_connect', {
requester_uuid: activeProfileId,
target_uuid: targetUuid
}), 15000);

if(!current()) return;
if(outcome.state==='rejected') throw outcome.error;
const data=outcome.data;
const receiptId=String(data?.application_id || '');
const confirmed = outcome.state==='acknowledged' && data?.ok===true && /^[1-9][0-9]*$/.test(receiptId)
    && (data.duplicate===true ? typeof data.incoming==='boolean'
        : data.duplicate===false && !data.incoming && typeof data.created_at==='string' && Number.isFinite(Date.parse(data.created_at)));
if (!confirmed) {
showModal('연결 신청 결과를 확인하지 못했습니다. 같은 대상에게 다시 신청해 확인해 주세요.');
return;
}
if (data.incoming) {
closeFamilyRegistrationModal();
await checkIncomingConnects();
if (owner === getFamilyRegistrationOwner()) getIncomingConnectPanel()?.scrollIntoView({block:'center'});
return;
}
if (data?.duplicate) {
showModal('이미 해당 대상에게 연결 신청이 접수되어 있습니다.');
return;
}

// 1. 가족 모달 즉시 닫기
closeFamilyRegistrationModal();

if (!portalRecentApplications.some(row=>String(row.id)===receiptId)) {
portalExpandedHistory?.cancel?.();
portalExpandedHistory=null;
portalRecentApplications=[{id:receiptId,type:'connect',status:'pending',created_at:data.created_at,reason:targetName+' 계정 연결 신청'},...portalRecentApplications];
const counts=globalHistoryMeta.counts || {};
globalHistoryMeta={...globalHistoryMeta,counts:{...counts,applications:Number(counts.applications || 0)+1}};
const history=globalHistoryData;
renderTimeline(history.ledger || [],portalRecentApplications,history.donations || [],history.points || [],history.dividends || []);
}
showInlineFeedback(`'${targetName}' 님에게 연결 신청을 보냈습니다.`);
} catch (error) {
if(owner === getFamilyRegistrationOwner()) showModal('신청 실패: ' + getManagedLinkErrorMessage(error));
} finally {
if(owner === getFamilyRegistrationOwner()) showLoading(false);
window.__memberAppLocks.requestConnect = false;
}
});
}

function showInlineFeedback(msg) {
const area = document.getElementById('memberFamilyAccountCard');

// 기존에 떠있는 메시지가 있다면 제거 (중복 방지)
const oldMsg = document.getElementById('tempFeedbackMsg');
if(oldMsg) oldMsg.remove();

// 커스텀 메시지 박스 생성
const div = document.createElement('div');
div.id = 'tempFeedbackMsg';
// 스타일: 연한 초록 배경, 짙은 초록 글씨, 깔끔한 테두리
div.style.cssText = `
       background-color: #f1f8e9; 
       color: #2e7d32; 
       padding: 15px; 
       border-radius: 8px; 
       margin-bottom: 20px; 
       font-weight: 600; 
       text-align: center; 
       border: 1px solid #c5e1a5;
       box-shadow: 0 2px 5px rgba(0,0,0,0.05);
       animation: fadeIn 0.5s;
   `;
div.textContent = msg;

div.setAttribute('role','status');
area.prepend(div);
div.scrollIntoView({behavior:'smooth',block:'nearest'});

// 4초 후 자동 삭제 (Fade out 효과가 필요하면 CSS 추가 필요하지만, 기능적으로는 제거가 확실함)
setTimeout(() => {
if(div) div.remove();
}, 4000);
}

function getFamilyRelationBadgeHtml(row, activeProfileId) {
if (!row) return '<span class="badge bg-light text-dark border">연결</span>';
if (String(row.id || '') === String(activeProfileId || '')) {
return '<span class="badge bg-primary-subtle text-primary border">현재 계정</span>';
}
if (row.relation_kind === 'manager') {
return '<span class="badge bg-primary">보호자/관리자</span>';
}
if (isMemberGroupRecord(row)) {
return '<span class="badge bg-info">단체</span>';
}
if (row.relation_kind === 'managed' || row.relation_kind === 'family' || String(row.join_category || '') === '가족' || isMemberMinorRecord(row)) {
return '<span class="badge bg-warning text-dark">가족</span>';
}
return '<span class="badge bg-light text-dark border">연결</span>';
} // End of getFamilyRelationBadgeHtml

async function loadFamilyList(activeProfileId) {
const area = document.getElementById('familyListArea');
if (!area) return;

const profileId = activeProfileId || getActiveMemberProfileId();
if (!profileId) {
area.innerHTML = '<p class="text-muted small text-center py-3">현재 계정 정보를 확인하지 못했습니다.</p>';
return;
}
const owner = getFamilyRegistrationOwner();
if(!owner || String(profileId) !== String(getActiveMemberProfileId()) || isSiteMemberPortalProfile()
 || (curMem?.coop_id&&currentMemberCoopId&&String(curMem.coop_id)!==String(currentMemberCoopId))
 || (window.MemberPortalPurposeController?.isDirect&&window.MemberPortalPurposeController.getSelected()!=='profile')) return;
if(portalFamilyListPending?.owner === owner) return portalFamilyListPending.promise;
cancelPortalFamilyList();
if(portalFamilyListView?.owner!==owner)area.replaceChildren();
const view={owner,status:'loading',message:'가족·단체 목록을 불러오는 중입니다.'};portalFamilyListView=view;
const controller=new AbortController();let timer,cancel;
const stopped=new Promise(resolve=>{
cancel=()=>{clearTimeout(timer);resolve({cancelled:true});controller.abort();};
timer=setTimeout(()=>{resolve({error:{code:'FAMILY_LIST_TIMEOUT'}});controller.abort();},15000);
});
const request = {owner,coop:String(currentMemberCoopId||''),profileRevision:portalProfileLoadRevision,
revision:++portalFamilyListRevision,cancel,promise:null};
const current = () => portalFamilyListPending === request && request.revision === portalFamilyListRevision
 && request.profileRevision === portalProfileLoadRevision && request.coop === String(currentMemberCoopId||'')
 && owner === getFamilyRegistrationOwner();
portalFamilyListPending = request;
syncPortalFamilyListUi();
const readQuery=async query=>{
const result=await (typeof query.abortSignal==='function'?query.abortSignal(controller.signal):query);
if(result?.error)throw {...result.error,status:result.status||result.error.status};
return result;
};
const work = Promise.resolve().then(async () => {
if(!current()) return;
const {data:relationRows}=await readQuery(_supabase.rpc('list_my_profile_links',{p_profile:profileId}));
if(!current())return;
if(!Array.isArray(relationRows))throw new Error('FAMILY_LINKS_UNAVAILABLE');

if(relationRows.length === 0) {
return {html:'<p class="text-muted small text-center py-3">연결된 가족/단체 계정이 없습니다.</p>'};
}

let html = '<ul class="list-group list-group-flush">';
relationRows.forEach((f) => {
const safeName = escapeHtml(getMemberPreferredDisplayName(f) || f.name || '');
const safeMemberId = escapeHtml(f.member_id || (f.relation_kind==='manager'?'':'승인 대기중'));
const isActiveManagedLink = f.relation_kind === 'manager';
const actionTargetId = isActiveManagedLink ? f.manager_id_for_action : (f.managed_id || f.id);
const safeMemberUuid = encodeInlineArgument(actionTargetId || '');
const safeMemberNameArg = encodeInlineArgument(f.name || '');
const relationBadge = getFamilyRelationBadgeHtml(f, profileId);
const disconnectButton = f.can_disconnect
? `<button class="btn btn-outline-danger btn-sm" type="button" onclick="disconnectRelation(decodeURIComponent('${safeMemberUuid}'), ${isActiveManagedLink}, decodeURIComponent('${safeMemberNameArg}'), decodeURIComponent('${encodeInlineArgument(f.updated_at || '')}'))">
       연결 해제
   </button>`
: '<span class="text-muted x-small">가족 연결</span>';

html += `
               <li data-managed-subject="${escapeHtml(f.id || '')}" class="list-group-item d-flex justify-content-between align-items-center gap-2">
                   <div class="flex-grow-1">
                       <span class="fw-bold">${safeName}</span>
                       <small class="text-muted ms-2">${safeMemberId}</small>
                   </div>
                   <div class="d-flex align-items-center gap-2 flex-shrink-0">
                       ${relationBadge}
                       ${disconnectButton}
                   </div>
               </li>`;
});
html += '</ul>';
return {html};
}).catch(error=>({error}));
request.promise=(async()=>{
try{
const result=await Promise.race([work,stopped]);
if(!current()||!result||result.cancelled)return;
if(result.error){
const error=result.error,code=String(error.code||''),status=Number(error.status||result.status);
view.status='failed';
view.message=code==='FAMILY_LIST_TIMEOUT'?'조회가 오래 걸리고 있습니다. 다시 확인해 주세요.'
:status===429||code==='429'?'조회 요청이 많습니다. 잠시 후 다시 확인해 주세요.'
:[401,403].includes(status)||['42501','PGRST301'].includes(code)?'목록 조회 권한을 확인하지 못했습니다. 로그인·권한을 확인한 뒤 다시 확인해 주세요.'
:'가족·단체 목록을 불러오지 못했습니다. 다시 확인해 주세요.';
return;
}
view.status='ready';view.message='';area.innerHTML=result.html;
}finally{
clearTimeout(timer);
if(portalFamilyListPending===request){portalFamilyListPending=null;syncPortalFamilyListUi();}
}
})();
return request.promise;
} // End of loadFamilyList

async function submitFamily() {
const name = document.getElementById('famName').value;
const rrn1 = document.getElementById('famRrn1').value;
const rrn2 = document.getElementById('famRrn2').value;
const phone = document.getElementById('famPhone').value;

if(!name || rrn1.length !== 6 || rrn2.length !== 1) return showModal('정보를 올바르게 입력해주세요.');

showConfirmModal(`${name}님을 구성원으로 등록하시겠습니까?`, async () => {
if (window.__memberAppLocks.submitFamily) {
showModal('이미 구성원 등록 처리 중입니다. 잠시만 기다려주세요.');
return;
}
window.__memberAppLocks.submitFamily = true;
showLoading(true);

try {
const maskedRrn = `${rrn1}-${rrn2}******`;
const coopId = curMem?.coop_id || null;
const { data: existingFamily, error: familyErr } = await _supabase
.from('coop_members')
.select('id')
.eq('coop_id', coopId)
.eq('manager_id', getActiveMemberProfileId())
.eq('rrn_display', maskedRrn)
.limit(1)
.maybeSingle();

if (familyErr && String(familyErr.code || '') !== 'PGRST116') {
throw familyErr;
}
if (existingFamily?.id) {
showModal('이미 등록된 구성원입니다.');
return;
}
if (!coopId) {
throw new Error('조합 정보가 없어 구성원을 등록할 수 없습니다. 다시 로그인 후 시도해주세요.');
}

// 부모 정보 복사 + 필수값 설정
const { error } = await _supabase.from('coop_members').insert({
coop_id: coopId,
manager_id: getActiveMemberProfileId(), // 부모 UUID 연결
name: name,
rrn_display: maskedRrn, // 마스킹 저장
phone: phone,
address: curMem.address, // 주소는 부모와 동일하다고 가정
join_category: '가족', // 또는 단체면 '직원' (UI에서 선택하게 하거나 자동처리)
status: 'active' // 즉시 활성화 (또는 pending)
});

if(error) throw error;

showModal('등록되었습니다.');
document.getElementById('familyModalOverlay').style.display = 'none';
loadFamilyList(getActiveMemberProfileId());
} catch (error) {
showModal('등록 실패: ' + error.message);
} finally {
showLoading(false);
window.__memberAppLocks.submitFamily = false;
}
});
}


// ==========================================
// [게시판 로직] 공지사항(Notices) vs 게시판(Boards) 분기 처리
// ==========================================
let currentBoardCat = 'notice';

// [수정 4] 게시판 로드: 없는 칼럼(status) 참조 제거로 400 에러 해결
function getPortalBoardOwner() {
return JSON.stringify([curAuth?.id || '', currentMemberCoopId || '', getActiveMemberProfileId() || '', portalProfileLoadRevision]);
}

function getPortalBoardCursor(row) {
if (!row || (typeof row.id === 'number' && !Number.isSafeInteger(row.id))) throw new Error('BOARD_CURSOR_INVALID');
const id = String(row.id ?? '');
const createdAt = row.created_at == null ? null : String(row.created_at);
if (!/^-?\d{1,19}$/.test(id) || (createdAt !== null &&
    (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(createdAt) || !Number.isFinite(Date.parse(createdAt))))) {
throw new Error('BOARD_CURSOR_INVALID');
}
// Keep the server timestamp's microseconds and bigint text intact in the read cursor.
return { createdAt, id };
}

function portalBoardPreview(post) {
// Board submissions are plain text; escape it at the HTML boundary.
return String(post.content || '');
}

// Keep the page cursor and any pending load-more or retry control intact.
function syncPortalBoardPost(request, post) {
const state = portalBoardListState;
if (request.owner !== state.owner || request.category !== state.category || request.owner !== getPortalBoardOwner()) return;
const index = state.rows.findIndex(row => String(row.id) === request.id);
if (index < 0) return;
const card = [...document.querySelectorAll('#boardList [data-board-post-id]')].find(el => el.dataset.boardPostId === request.id);
if (post) {
    state.rows[index] = post;
    if (card) {
        card.querySelector('.fw-bold').textContent = post.title || '';
        card.querySelector('.text-secondary').textContent = portalBoardPreview(post);
    }
    return;
}
state.rows.splice(index, 1);
if (!card) return;
request.trigger = card.nextElementSibling?.closest('[data-board-post-id]') || card.previousElementSibling || document.querySelector('#boardListStatus button');
card.remove();
if (!state.rows.length && !state.hasMore) renderPortalBoardPosts([], false);
}

function renderPortalBoardPosts(posts, hasMore, continuing = false) {
const listArea = document.getElementById('boardList');
const previousMore = listArea.querySelector('button[onclick="loadMoreBoard()"],button[data-board-more-retry]');
const continueFocus = continuing && previousMore && document.activeElement === previousMore;
const focusedPostId = continuing && listArea.contains(document.activeElement) ? document.activeElement.closest('[data-board-post-id]')?.dataset.boardPostId : null;
if (!posts.length) {
listArea.innerHTML = '<div class="text-center py-5 text-muted" role="status">등록된 글이 없습니다.</div>';
return;
}
let html = '';
posts.forEach(p => {
const date = formatMemberKstDate(p.created_at);
    const safeContent = escapeHtml(portalBoardPreview(p));
    const safeTitle = escapeHtml(p.title || '');
    const safeCategory = escapeJsString(currentBoardCat || '');

    html += `
       <button type="button" class="board-list-item board-post-action p-3 border-bottom" data-board-post-id="${escapeHtml(String(p.id))}" aria-haspopup="dialog" aria-controls="boardViewModal" onclick="viewPost(this.dataset.boardPostId, '${safeCategory}', this)">
           <span class="d-flex justify-content-between">
                <span class="fw-bold text-dark text-truncate">${safeTitle}</span>
                <small class="text-muted">${date}</small>
            </span>
            <span class="d-block small text-secondary text-truncate mt-1">${safeContent}</span>
        </button>`;
});

html += `<div class="text-center py-3" id="boardListStatus" role="status">
               ${hasMore ? '<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-4" onclick="loadMoreBoard()">더 보기 (+20)</button>' : '<span class="small text-muted" tabindex="-1">마지막 글입니다.</span>'}
            </div>`;
listArea.innerHTML = html;
if (hasMore && previousMore?.getAttribute('onclick') === 'loadMoreBoard()') listArea.querySelector('button[onclick="loadMoreBoard()"]').replaceWith(previousMore);
if (continueFocus) (hasMore ? listArea.querySelector('button[onclick="loadMoreBoard()"]') : listArea.querySelector('#boardListStatus span'))?.focus({preventScroll:true});
else if (focusedPostId) [...listArea.querySelectorAll('[data-board-post-id]')].find(n => n.dataset.boardPostId === focusedPostId)?.focus({preventScroll:true});
}

function loadBoard(category, btn, limit = 20) {
const state = portalBoardListState;
if (category === 'notice') {
window.PortalBoardDetail?.close(false);
state.revision++;
state.pending?.controller.abort();
state.pending = null;
isBoardLoading = false;
return openDocumentBox('ANNOUNCEMENTS');
}
const owner = getPortalBoardOwner();
if (!curAuth?.id || !currentMemberCoopId) return Promise.resolve();
const more = limit > 20 && state.owner === owner && state.category === category && state.rows.length > 0;
const offset = more ? state.offset : 0;
const cursor = more ? state.cursor : null;
const key = JSON.stringify([owner, category, cursor]);
if (state.pending?.key === key) return state.pending.promise;
state.pending?.controller.abort();
const request = { key, revision:++state.revision, controller:new AbortController(), promise:null };
if (!more) window.PortalBoardDetail?.close(false);
state.pending = request;
currentBoardCat = category;
isBoardLoading = true;
if(btn) {
document.querySelectorAll('.board-tab-btn').forEach(b => b.classList.remove('active'));
btn.classList.add('active');
}
document.getElementById('btnWritePost')?.classList.remove('hidden');
const listArea = document.getElementById('boardList');
if (!more) listArea.innerHTML = '<div class="text-center py-5 text-muted" role="status">불러오는 중...</div>';
const trigger = listArea.querySelector('button[onclick="loadMoreBoard()"],button[data-board-more-retry]');
if (trigger) { trigger.setAttribute('aria-disabled','true'); trigger.setAttribute('aria-busy','true'); }
const current = () => state.pending === request && request.revision === state.revision
    && owner === getPortalBoardOwner() && currentBoardCat === category;
request.promise = Promise.resolve().then(async () => {
const timer = setTimeout(() => request.controller.abort(), 15000);
try {
let query = scopeMemberTenant(_supabase.from('coop_boards').select('*'))
.order('created_at', { ascending:false, nullsFirst:false }).order('id', { ascending:false });
if (more) {
if (!cursor) throw new Error('BOARD_CURSOR_INVALID');
if (cursor.createdAt === null) query = query.is('created_at', null).lt('id', cursor.id);
else query = query.or(`created_at.lt."${cursor.createdAt}",and(created_at.eq."${cursor.createdAt}",id.lt.${cursor.id}),created_at.is.null`);
}
const { data, error } = await query.range(0, 20).abortSignal(request.controller.signal);
if (!current()) return;
if (error) throw error;
if (!Array.isArray(data)) throw new Error('BOARD_LIST_INVALID');
const page = data;
const pageRows = page.slice(0, 20);
const nextCursor = pageRows.length ? getPortalBoardCursor(pageRows[pageRows.length - 1]) : cursor;
const rows = more ? state.rows.slice() : [];
const seen = new Set(rows.map(row => String(row.id)));
pageRows.forEach(row => { if (!seen.has(String(row.id))) { rows.push(row); seen.add(String(row.id)); } });
state.rows = rows;
state.offset = offset + pageRows.length;
state.cursor = nextCursor;
state.hasMore = page.length > 20;
state.owner = owner;
state.category = category;
currentBoardLimit = Math.max(20, state.offset);
renderPortalBoardPosts(rows, state.hasMore, more);
} catch (error) {
if (!current()) return;
const status = more ? document.getElementById('boardListStatus') : listArea;
if (status) {
const continueFocus = more && document.activeElement === trigger;
status.textContent = '게시글을 불러오지 못했습니다. ';
const retry = document.createElement('button');
retry.type = 'button';retry.className = 'btn btn-sm btn-outline-secondary';retry.textContent = '다시 불러오기';
if (more) retry.dataset.boardMoreRetry = '';
retry.addEventListener('click', () => loadBoard(category, null, more ? currentBoardLimit + 20 : 20));
status.appendChild(retry);
if (continueFocus) retry.focus({preventScroll:true});
}
} finally {
clearTimeout(timer);
if (state.pending === request) {
state.pending = null;
isBoardLoading = false;
if (trigger?.isConnected) { trigger.removeAttribute('aria-disabled'); trigger.removeAttribute('aria-busy'); }
}
}
});
return request.promise;
}

function loadMoreBoard() {
if (portalBoardListState.pending) return portalBoardListState.pending.promise;
if (!portalBoardListState.hasMore) return Promise.resolve();
return loadBoard(currentBoardCat, null, currentBoardLimit + 20);
}



/* BOARD_DETAIL_START — read lifecycle and focus only; no independent Auth or writes. */
;(function() {
let active = null;
const modal = () => document.getElementById('boardViewModal');
const owner = () => curAuth?.id && currentMemberCoopId && curMem?.id && (!curMem.coop_id || String(curMem.coop_id) === String(currentMemberCoopId)) ? getPortalBoardOwner() : '';
const otherDialog = () => !!document.querySelector('.modal.show,dialog[open]') ||
    [...document.querySelectorAll('.custom-modal-overlay')].some(n => n !== modal() && n.style.display === 'flex');
const card = id => [...document.querySelectorAll('#boardList [data-board-post-id]')].find(n => n.dataset.boardPostId === String(id));
function close(restoreFocus = true) {
const previous = active; active = null;
previous?.controller.abort();
const box = modal();
if (box) { box.style.display = 'none'; box.setAttribute('aria-hidden','true'); box.removeAttribute('aria-busy'); }
for (const id of ['viewTitle','viewAuthor','viewDate','viewContent','viewFiles','boardViewStatus']) document.getElementById(id)?.replaceChildren();
const retry = document.getElementById('boardViewRetry'); if (retry) retry.hidden = true;
document.getElementById('viewBtnGroup')?.replaceChildren();
window.currentPostId = null;
if (!restoreFocus || !previous || previous.owner !== owner() || previous.category !== currentBoardCat || otherDialog()) return;
const target = previous.trigger?.isConnected ? previous.trigger : card(previous.id) || document.getElementById('btnWritePost');
target?.focus({preventScroll:true});
}
function current(request,background=false) {
if (active !== request) return false;
if (request.owner !== owner() || request.category !== currentBoardCat || modal()?.style.display !== 'flex' || (!background && otherDialog())) { close(false); return false; }
return true;
}
function begin(id, category, trigger) {
const scope = owner();
if (!scope || category !== currentBoardCat || (typeof id === 'number' && !Number.isSafeInteger(id)) || !/^-?\d{1,19}$/.test(String(id)) ||
    window.PortalBoardEditor?.busy() || otherDialog() || (typeof isSiteMemberPortalProfile === 'function' && isSiteMemberPortalProfile())) return null;
if (active?.id === String(id) && active.owner === scope && active.category === category && active.pending) return active;
close(false);
const request = {id:String(id),category,owner:scope,trigger:trigger || card(id) || document.activeElement,controller:new AbortController(),pending:true,promise:null};
active = request;
document.getElementById('viewTitle').textContent = '글 불러오는 중…';
document.getElementById('boardViewStatus').textContent = '불러오는 중…';
document.getElementById('boardViewStatus').hidden = false;
document.getElementById('viewBtnGroup').innerHTML = '<button type="button" class="btn btn-dark btn-sm" onclick="closeBoardPost()">닫기</button>';
modal().style.display = 'flex'; modal().setAttribute('aria-hidden','false'); modal().setAttribute('aria-busy','true');
modal().querySelector('.board-reading-area').scrollTop = 0;
document.getElementById('viewTitle').focus({preventScroll:true});
return request;
}
window.PortalBoardDetail = {
begin,current,close,
loaded(request) { if (!current(request)) return; modal().removeAttribute('aria-busy'); document.getElementById('boardViewStatus').hidden = true; },
failed(request) {
if (!current(request)) return;
modal().removeAttribute('aria-busy');
document.getElementById('viewTitle').textContent = '글 조회 실패';
document.getElementById('boardViewStatus').textContent = '글을 불러오지 못했습니다. 다시 시도해 주세요.';
document.getElementById('boardViewStatus').hidden = false;
document.getElementById('boardViewRetry').hidden = false;
},
retry() { if (active && current(active) && !active.pending) return viewPost(active.id,active.category,active.trigger); }
};
document.addEventListener('click', event => {
if (!active || event.target.closest?.('#customModalOverlay, dialog[data-coop-dialog]') || modal()?.contains(event.target) || event.target.closest?.('#boardList [data-board-post-id]')) return;
if (event.target.closest?.('button,a,input,select,textarea,[role="button"]')) close(false);
},true);
document.addEventListener('keydown', event => {
if (!active || window.CoopDialog?.hasPending() || document.getElementById('customModalOverlay')?.style.display === 'flex') return;
if (!current(active)) { close(false); return; }
if (event.key === 'Escape') { event.preventDefault(); close(); }
else if (event.key === 'Tab') {
const nodes = [...modal().querySelectorAll('a[href],button:not([disabled]),[tabindex="0"]')].filter(n => !n.hidden && !n.closest('[hidden]'));
if (!nodes.length) return;
const first = nodes[0], last = nodes[nodes.length-1], focused = document.activeElement;
if (!nodes.includes(focused) || (event.shiftKey && focused === first)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
else if (!event.shiftKey && focused === last) { event.preventDefault(); first.focus(); }
}
});
window.addEventListener('pagehide', () => close(false));
})();
/* BOARD_DETAIL_END */
function closeBoardPost(restoreFocus = true) { window.PortalBoardDetail?.close(restoreFocus); }
function retryBoardPost() { return window.PortalBoardDetail?.retry(); }

/* BOARD_EDITOR_START — memory only; no independent Auth, network or storage. */
async function canOfferBoardPromoConsent(coop, profile, category) {
if(category!=='free'||!coop||!curAuth?.id||String(profile)!==String(getRootMemberProfileId())||
   !['정상','active'].includes(String(curMem?.status||'')))return false;
try {
  const {data,error}=await _supabase.rpc('coopco_promo_board_consent_available',{p_coop:coop});
  return !error&&data===true;
} catch {return false;}
}
;(function() {
const drafts = new Map(), ids = ['writeTitle','writeContent','writeFile'];
let owner = '', editor = null, ready = false, writing = false, discarding = false, revision = 0;
const fields = () => ids.map(id => document.getElementById(id));
const consent=()=>document.getElementById('writePromoConsent');
const consentRow=()=>document.getElementById('writePromoConsentRow');
const snapshot = () => [...fields().map(n => n.value),consent().checked?'allow':''];
const apply = values => {
  fields().forEach((n,i) => { n.value = values?.[i] || ''; });
  consent().checked=values?.[3]==='allow';
};
const modal = () => document.getElementById('writeModalOverlay');
function context() {
const actor = String(curAuth?.id || ''), coop = String(currentMemberCoopId || ''), member = String(curMem?.id || '');
const next = actor && coop ? JSON.stringify([actor,coop]) : '';
if (owner !== next) { drafts.clear(); editor = null; owner = next; ++revision; apply(); }
if (!next || !member || (curMem?.coop_id && String(curMem.coop_id) !== coop) || currentBoardCat === 'notice') return null;
return {owner:next,coop,member,category:currentBoardCat,key:JSON.stringify([next,member,currentBoardCat])};
}
function sync() {
const status = document.getElementById('boardDraftStatus');
if (status) status.textContent = writing ? '등록 중' : snapshot().some(Boolean) ? '작성 중' : '';
fields().forEach(n => { n.disabled = writing; });
consent().disabled=writing||consentRow().hidden;
modal()?.querySelectorAll('button').forEach(n => { n.disabled = writing || (discarding && n.id === 'boardDraftDiscard'); });
}
function retain() {
const current = context();
if (!editor || editor.key !== current?.key) return;
const values = snapshot();
if (values.some(Boolean)) drafts.set(editor.key,values); else drafts.delete(editor.key);
sync();
}
function close(restoreFocus = true) {
if (writing) return;
retain(); ++revision;
modal().style.display = 'none'; modal().setAttribute('aria-hidden','true');
modal().classList.remove('modal-depth-back');
if (restoreFocus && editor?.key === context()?.key && editor.trigger?.isConnected) editor.trigger.focus({preventScroll:true});
}
function open() {
if (writing || !ready || (typeof isSiteMemberPortalProfile === 'function' && isSiteMemberPortalProfile())) return;
const current = context(); if (!current) return;
window.PortalBoardDetail?.close(false);
retain(); ++revision;
editor = {...current,trigger:document.activeElement}; apply(drafts.get(current.key)); sync();
const token=revision,opened=editor;
consentRow().hidden=true;sync();
void canOfferBoardPromoConsent(current.coop,current.member,current.category).then(allowed=>{
  if(editor!==opened||revision!==token||context()?.key!==opened.key||modal().style.display!=='flex')return;
  consentRow().hidden=!allowed;
  if(!allowed)consent().checked=false;
  sync();
});
modal().classList.remove('modal-depth-back');
modal().style.display = 'flex'; modal().setAttribute('aria-hidden','false'); fields()[0].focus();
}
function capture() {
const current = context();
if (!ready || writing || discarding || !editor || editor.key !== current?.key || modal().style.display !== 'flex') return null;
retain();
return {...current,editor,revision,values:snapshot(),authorName:curMem.name,promoConsent:!consent().disabled&&consent().checked};
}
function isCurrent(request,checkInput = true) {
return !!request && ready && editor === request.editor && revision === request.revision && editor.key === context()?.key
    && modal().style.display === 'flex' && (!checkInput || JSON.stringify(request.values) === JSON.stringify(snapshot()));
}
async function discard() {
const request = capture(); if (!request) return;
const returnFocus = document.activeElement;
if (!window.CoopDialog?.confirm) { showModal('확인창을 열지 못했습니다. 다시 시도해 주세요.'); return; }
discarding = true; sync();
let accepted = false;
try { accepted = await window.CoopDialog.confirm('이 초안을 버릴까요?'); }
finally { discarding = false; sync(); }
if (!accepted && isCurrent(request,false) && returnFocus?.isConnected && !returnFocus.disabled) returnFocus.focus({preventScroll:true});
if (!accepted || !isCurrent(request)) return;
drafts.delete(request.key); apply(); ++revision; sync(); fields()[0].focus({preventScroll:true});
}
function clear() {
drafts.clear(); editor = null; owner = ''; ready = false; ++revision;
apply(); consentRow().hidden=true;modal().style.display = 'none'; modal().setAttribute('aria-hidden','true'); sync();
}
window.PortalBoardEditor = {
open,close,discard,clear,capture,current:isCurrent,
ready() { context(); ready = true; },
suspend() { close(false); ready = false; ++revision; },
busy:() => writing,
setBusy(value) { writing = value; sync(); },
finish(request) {
if (!isCurrent(request,false)) return false;
if (JSON.stringify(snapshot()) === JSON.stringify(request.values)) {
drafts.delete(request.key); apply();
modal().classList.remove('modal-depth-back');
modal().style.display = 'none'; modal().setAttribute('aria-hidden','true'); ++revision;
} else retain();
return true;
}
};
document.addEventListener('input', event => { if (ids.includes(event.target.id)||event.target.id==='writePromoConsent') retain(); });
document.addEventListener('keydown', event => {
if (modal().style.display !== 'flex' || window.CoopDialog?.hasPending() || document.getElementById('customModalOverlay')?.style.display === 'flex') return;
if (event.key === 'Escape') { event.preventDefault(); close(); }
else if (event.key === 'Tab') {
const nodes = [...modal().querySelectorAll('input:not([disabled]),textarea:not([disabled]),button:not([disabled])')];
if (!nodes.length) return;
const first = nodes[0], last = nodes[nodes.length-1];
if (event.shiftKey && (document.activeElement === first || !modal().contains(document.activeElement))) { event.preventDefault(); last.focus(); }
else if (!event.shiftKey && (document.activeElement === last || !modal().contains(document.activeElement))) { event.preventDefault(); first.focus(); }
}
});
window.addEventListener('beforeunload', event => {
retain(); if (writing || (owner && drafts.size)) { event.preventDefault(); event.returnValue = ''; }
});
})();
/* BOARD_EDITOR_END */
// [글쓰기] 모달 열기
function openWriteModal() { window.PortalBoardEditor?.open(); }
function closeWriteModal() { window.PortalBoardEditor?.close(); }
function discardBoardDraft() { return window.PortalBoardEditor?.discard(); }

// [글쓰기] 등록 (자유/임원 게시판용)
async function submitPost() {
const request = window.PortalBoardEditor?.capture();
if (!request) return;
const title = document.getElementById('writeTitle').value;
const content = document.getElementById('writeContent').value;
const fileUrl = document.getElementById('writeFile').value; // 임시 파일 URL 입력

if(!title.trim() || !content.trim()) return showModal('제목과 내용을 입력해주세요.');

if (window.CoopDialog?.hasPending() || !await confirmPortalAction('게시글을 등록하시겠습니까?')) return;
if (!window.PortalBoardEditor.current(request)) return;
if (window.__memberAppLocks.submitPost) {
showModal('이미 게시글 등록 처리 중입니다. 잠시만 기다려주세요.');
return;
}
window.__memberAppLocks.submitPost = true;
window.PortalBoardEditor.setBusy(true);
showLoading(true);

try {
const coopId = currentMemberCoopId || await getCurrentMemberCoopId();
if (!window.PortalBoardEditor.current(request)) return;
if (!coopId) {
throw new Error('조합 정보를 확인하지 못했습니다. 다시 로그인 후 시도해주세요.');
}

const {data:result,error}=await _supabase.rpc('member_submit_free_post_v1',{
    p_coop:coopId,p_profile:request.member,p_title:title,p_content:content,
    p_file:fileUrl||null,p_consent:request.promoConsent
});
if(!window.PortalBoardEditor.current(request,false))return;
if(error||!['duplicate','saved'].includes(result))throw new Error('게시글 등록 결과를 확인하지 못했습니다. 목록을 확인해 주세요.');
if(result==='duplicate'){
    showModal('동일한 게시글이 이미 등록되어 있습니다.\n목록을 새로고침해 확인해주세요.');
    return;
}

if (!window.PortalBoardEditor.finish(request)) return;
showModal('등록되었습니다.');
loadBoard(currentBoardCat); // 목록 갱신
} catch (error) {
if (window.PortalBoardEditor.current(request,false)) showModal('등록 실패: ' + error.message);
} finally {
showLoading(false);
window.__memberAppLocks.submitPost = false;
window.PortalBoardEditor.setBusy(false);
}
}

// [글보기] 상세 조회 (테이블 분기 처리 포함)
// [글보기] 상세 조회 및 버튼 권한 처리
// [수정] 게시글 상세 보기 함수 (오류 방지 및 권한 처리 강화)
// [수정] 게시글 상세 보기 함수 (공지사항 file_url 칼럼 연동 추가)
function viewPost(id, category, trigger = null) {
if (category === 'notice') {
window.PortalBoardDetail?.close(false);
return openDocumentBox('ANNOUNCEMENTS', id);
}
const request = window.PortalBoardDetail?.begin(id,category,trigger);
if (!request) return Promise.resolve(false);
if (request.promise) return request.promise;
request.promise = Promise.resolve().then(async () => {
const timer = setTimeout(() => request.controller.abort(),15000);
try {
if (!window.PortalBoardDetail.current(request)) return false;
const tableName = (category === 'notice') ? 'coop_notices' : 'coop_boards';

// 1. 조회
const basePostQuery = _supabase.from(tableName).select('*');
const { data, error } = await scopeMemberTenant(basePostQuery).eq('id', request.id).abortSignal(request.controller.signal);
if (!window.PortalBoardDetail.current(request)) return false;
if (error || !Array.isArray(data) || data.length > 1 || (data.length && String(data[0]?.id) !== request.id)) throw error || new Error('BOARD_POST_INVALID');
const post = data[0];
syncPortalBoardPost(request, post);
if (!post) {
    setText('viewTitle', '더 이상 볼 수 없는 글입니다.');
    window.PortalBoardDetail.loaded(request);
    return false;
}

// 2. 바인딩 (안전하게 ID 확인)
setText('viewTitle', post.title);
setText('viewAuthor', post.author_name || '익명');
setText('viewDate', formatMemberKstDateTime(post.created_at));
setText('viewContent', post.content || '');

// 3. 첨부파일 처리 (수정됨: file_url 칼럼 대응)
const fileArea = document.getElementById('viewFiles');

// 통합 파일 배열 생성
let files = [];
let fileNames = [];

// Case A: 배열 첨부 (file_urls 또는 files) 우선
if (Array.isArray(post.file_urls) && post.file_urls.length > 0) {
files = post.file_urls;
} 
else if (Array.isArray(post.files) && post.files.length > 0) {
files = post.files;
}
// Case B: 단일 문자열 (file_url) fallback
else if (post.file_url) {
files = [post.file_url]; 
}

if (Array.isArray(post.file_names)) {
    fileNames = post.file_names;
}

// 렌더링
if(fileArea) {
fileArea.innerHTML = '';

if (files.length > 0) {
files.forEach((f, i) => {
const safeHref = safeUrl(f);
if (safeHref) {
const name = fileNames[i] || `첨부파일 ${i+1}`;
const link = document.createElement('a');
link.href = safeHref;
link.target = '_blank';
link.rel = 'noopener noreferrer';
link.className = 'btn btn-sm btn-outline-primary me-2 my-1';
const icon = document.createElement('i');
icon.className = 'bi bi-download';
link.appendChild(icon);
link.appendChild(document.createTextNode(` ${name}`));
fileArea.appendChild(link);
}
});
}
}

// 4. 버튼 권한 (작성자 확인)
const writerId = post.author_id; 
const isMine = !!(writerId && writerId === curAuth?.id);

// 현재 보고 있는 글 ID 전역 저장 (신고/삭제용)
window.currentPostId = id; 

const btnGroup = document.getElementById('viewBtnGroup');
if(btnGroup) {
const focusedClose = btnGroup.contains(document.activeElement) && document.activeElement.getAttribute('onclick') === 'closeBoardPost()';
let html = `<button type="button" class="btn btn-dark btn-sm" onclick="closeBoardPost()">닫기</button>`;

// 공지사항 아니고 내 글이면 수정/삭제 노출
if(category !== 'notice' && isMine) {
html = '<button type="button" class="btn btn-danger btn-sm me-1" data-board-delete>삭제</button>'+html;
}
btnGroup.innerHTML = html;
const remove = btnGroup.querySelector('[data-board-delete]');
remove?.addEventListener('click',()=>deletePost(request,remove));
if(category==='free'&&isMine){
  const activeDetail=window.PortalBoardDetail;
  void canOfferBoardPromoConsent(currentMemberCoopId,curMem?.id,category).then(allowed=>{
    if(!allowed||!activeDetail.current(request,true))return;
    const consentButton=document.createElement('button');
    consentButton.className='btn btn-outline-secondary btn-sm me-1';
    let shared=post.promo_share_consent===true;
    const label=()=>{consentButton.textContent=shared?'통합 소식 소개 동의 철회':'통합 소식 소개 동의';};
    label();
    consentButton.addEventListener('click',async()=>{
      if(consentButton.getAttribute('aria-busy')==='true'||window.CoopDialog?.hasPending()||!activeDetail.current(request))return;
      const allow=!shared;
      try{
        const accepted=await confirmPortalAction(shared?'이 글의 통합 소식 소개 동의를 철회할까요?':'이 글을 coopco.kr 통합 소식·모집에 소개하는 데 동의할까요?');
        if(!accepted||!consentButton.isConnected||!activeDetail.current(request))return;
        consentButton.setAttribute('aria-busy','true');
        consentButton.setAttribute('aria-disabled','true');
        const {data,error}=await _supabase.rpc('coopco_promo_board_set_consent',{p_post_id:request.id,p_allow:allow});
        if(error||data!==allow)throw error||new Error('BOARD_CONSENT_UNCONFIRMED');
        if(activeDetail.current(request)){shared=data===true;label();}
      }catch{if(activeDetail.current(request))showModal('공유 동의를 바꾸지 못했습니다. 다시 시도해 주세요.');}
      finally{consentButton.removeAttribute('aria-busy');consentButton.removeAttribute('aria-disabled');}
    });
    btnGroup.prepend(consentButton);
  });
}
if (focusedClose) btnGroup.querySelector('[onclick="closeBoardPost()"]')?.focus({preventScroll:true});
}

window.PortalBoardDetail.loaded(request);
return true;
} catch (_) {
window.PortalBoardDetail.failed(request);
return false;
} finally { clearTimeout(timer); request.pending = false; }
});
return request.promise;
}
// End of viewPost

async function confirmPortalAction(message) {
  if (!window.CoopDialog?.confirm) {
    showModal('확인창을 열지 못했습니다. 다시 시도해 주세요.');
    return false;
  }
  return await window.CoopDialog.confirm(message) === true;
}

// ==========================================
// [신규 기능] 프로필 전환 (Context Switching)
// ==========================================

// 1. 관리 가능한 프로필 목록 로드 및 UI 생성
// [디버깅용] 관리 가능한 프로필 목록 로드 및 UI 생성
// Same-origin tabs receive only an invalidation, never member details.
let profileSignal = null, managedChangePending = false, connectAnswerPending = false;
try { profileSignal = new BroadcastChannel('portal-managed-change-v1'); } catch {}
function signalManagedChange(linksChanged=true){try { profileSignal?.postMessage(linksChanged?'changed':'answered'); } catch {}}
async function refreshManagedChange(){
 if ((!managedChangePending && !connectAnswerPending) || document.hidden) return;
 const pendingOnly = !managedChangePending;
 managedChangePending = connectAnswerPending = false;
 const root=getRootMemberProfileId(), target=curMem?.id, actor=curAuth?.id;
 if (!root || !target || !actor || document.getElementById('dashboardSection')?.classList.contains('hidden')) return;
 if(target===root && !isSiteMemberPortalProfile()) void checkIncomingConnects();
 if(pendingOnly)return;
 const result = target === root ? null : await loadDashboardData(target);
 if(target===root && !isSiteMemberPortalProfile()) void loadFamilyList(root);
 if (actor===curAuth?.id && root===getRootMemberProfileId() && (target===root || result?.ok)) await loadManagedProfiles(root,result);
}
if(profileSignal)profileSignal.onmessage=event=>{
 if(event.data==='answered' && getIncomingConnectPanel()){
   connectAnswerPending=true;
   void refreshManagedChange();
   return;
 }
 if(event.data!=='changed'||!curMem?.id)return;
 managedChangePending=true;
 invalidatePortalProfileDirectoryRead(true);
 if(curMem.id!==getRootMemberProfileId())clearPortalExpandedHistory();
 void refreshManagedChange();
};
document.addEventListener('visibilitychange',refreshManagedChange);
function portalProfileSelectable(profile, pending = true) {
 const status = String(profile?.status || '').trim().toLowerCase();
 const root=getRootMemberProfileId();
 if (root && profile?.id!==root && !isMemberGroupRecord(profile) &&
     (!['개인','individual'].includes(profile?.member_type) || !isMemberMinorRecord(profile))) return false;
 return !!profile?.id && (['정상','active','normal'].includes(status) || (pending && status === '승인대기'));
}
async function loadManagedProfiles(managerProfileId, loaded = null) {
const switcher = document.getElementById('profileSwitcher');
const menu = document.getElementById('profileListMenu');
const rootProfileId = String(managerProfileId || getRootMemberProfileId() || '');
const actor = String(curAuth?.id || '');
const coop = String(currentMemberCoopId || '');
const profileRevision = portalProfileLoadRevision;
const rootContext = String(getRootMemberProfileId() || '');
if (!switcher || !menu || !actor || !coop || !rootProfileId) {
invalidatePortalProfileDirectoryRead(true);
return {ok:false};
}
const pending = portalProfileDirectoryPending;
if (pending && pending.actor === actor && pending.coop === coop && pending.root === rootProfileId
    && pending.rootContext === rootContext && pending.profileRevision === profileRevision) return pending.promise;
const request = {actor,coop,root:rootProfileId,rootContext,profileRevision,revision:++portalProfileDirectoryRevision};
const currentDirectory = () => portalProfileDirectoryPending === request && request.revision === portalProfileDirectoryRevision
    && actor === String(curAuth?.id || '') && coop === String(currentMemberCoopId || '')
    && profileRevision === portalProfileLoadRevision && rootContext === String(getRootMemberProfileId() || '');
const retrying = !!portalProfileDirectoryFailure;
portalProfileDirectoryFailure = null;
portalProfileDirectoryPending = request;
updateCurrentProfileSwitcherLabel(curMem);
switcher.classList.add('hidden');
menu.replaceChildren();
setPortalProfileDirectoryStatus(retrying ? '프로필 목록 확인 중...' : '', true);
request.promise = (async () => {
try {
const fields='id, name, member_type, join_category, rrn_display, birth_date, status';
// Only the root profile just returned by this dashboard load can replace the duplicate read.
const freshRoot = loaded?.ok && loaded.actor === actor && loaded.revision === profileRevision
    && loaded.member === rootProfileId && rootContext === rootProfileId
    && curMem?.id === rootProfileId && curMem.coop_id === coop
    && fields.split(', ').every(field => Object.hasOwn(curMem,field));
const [{data:me,error:errMe},{data:subProfiles,error:errSub}]=await ERPReadDeadline.run(signal=>Promise.all([
    freshRoot ? {data:curMem} : ERPReadDeadline.query(_supabase.from('coop_members').select(fields).eq('coop_id',coop).eq('id',rootProfileId).single(),signal),
    ERPReadDeadline.query(_supabase.from('coop_members').select(fields).eq('coop_id',coop).eq('manager_id',rootProfileId),signal)
]),{timeoutMs:10000});
if (!currentDirectory()) return {ok:false,stale:true};
if (errMe) throw errMe;
if (!portalProfileSelectable(me) || String(me.id) !== rootProfileId) throw new Error('PROFILE_DIRECTORY_UNAVAILABLE');
if (errSub) throw errSub;
if (!Array.isArray(subProfiles)) throw new Error('PROFILE_DIRECTORY_UNAVAILABLE');

const profiles = new Map([[rootProfileId,me]]);
for (const p of subProfiles) {
 if (portalProfileSelectable(p) && !profiles.has(String(p.id))) profiles.set(String(p.id),p);
}
trackGuardianDeadlines(profiles.values());
if (!currentDirectory()) return {ok:false,stale:true};
if (profiles.size === 1) {
switcher.classList.add('hidden');
setPortalProfileDirectoryStatus('');
return {ok:true};
}

// (3) 리스트 만들기
menu.innerHTML = '';
const allProfiles = [...profiles.values()];

allProfiles.forEach(p => {
if(!p) return;
const isMe = p.id === rootProfileId;
let badge = '';
if (isMemberGroupRecord(p)) badge = '<span class="badge bg-info ms-1">단체</span>';
else if (String(p.join_category || '') === '가족' || isMemberMinorRecord(p)) badge = '<span class="badge bg-warning text-dark ms-1">자녀</span>';
const activeClass = (curMem && curMem.id === p.id) ? 'active' : ''; 
const safeProfileId = escapeJsString(p.id || '');
const safeProfileNameArg = escapeJsString(p.name || '');
const safeProfileNameText = escapeHtml(p.name || '');

menu.innerHTML += `
           <li data-managed-subject="${escapeHtml(p.id)}">
               <button class="dropdown-item d-flex justify-content-between align-items-center ${activeClass}" onclick="switchProfile('${safeProfileId}', '${safeProfileNameArg}')">
                   <span>${safeProfileNameText} ${isMe ? '(나)' : ''}</span>
                   ${badge}
               </button>
           </li>`;
});

// 스위처 노출 (hidden 클래스 제거)
switcher.classList.remove('hidden');
setPortalProfileDirectoryStatus('');
return {ok:true};
} catch (error) {
if (!currentDirectory()) return {ok:false,stale:true};
CoopSafeLog.error('Profile directory read failed:', error);
switcher.classList.add('hidden');
menu.replaceChildren();
portalProfileDirectoryFailure = {actor,coop,root:rootProfileId,rootContext};
setPortalProfileDirectoryStatus('프로필 목록을 불러오지 못했습니다.');
return {ok:false};
} finally {
if (currentDirectory()) portalProfileDirectoryPending = null;
}
})();
return request.promise;
}

// 2. 프로필 전환 실행
async function switchProfile(targetUuid, targetName) {
if (portalProfileSaving || portalApplicationWritePending || portalPartnerWritePending || window.PortalBoardEditor?.busy()) return;
if(window.__memberAppLocks?.requestConnect || window.__memberAppLocks?.disconnectRelation) return;
if(curMem && curMem.id === targetUuid && getPortalProfileReadFailure()?.member !== String(targetUuid)) return;
const profileActor = String(curAuth?.id || '');

showLoading(true, `${targetName} 님으로 전환 중...`);

// ★ 핵심: 로그아웃 없이, 데이터 로드 함수만 대상 UUID로 다시 호출
// curAuth(로그인된 정보)는 유지되고, curMem(화면 데이터)만 교체됨
const loaded = await loadDashboardData(targetUuid,{profileSwitch:true,releaseBootLoading:true});
const currentSwitch = () => loaded?.ok === true && loaded.revision === portalProfileLoadRevision
    && loaded.actor === profileActor && profileActor === String(curAuth?.id || '')
    && loaded.member === String(targetUuid) && String(curMem?.id || '') === String(targetUuid);
if (!currentSwitch()) return;

// 스위처 UI 다시 그리기 (Active 상태 변경을 위해)
void loadManagedProfiles(getRootMemberProfileId() || (curAuth ? curAuth.id : null),loaded).catch(()=>{});
showModal(`'${targetName}' 계정으로 전환되었습니다.\n이제 이 명의로 활동합니다.`);
}
// [추가] 삭제 함수
async function deletePost(request,button) {
    const actor=curAuth?.id, detail=window.PortalBoardDetail;
    if(!actor||button.disabled||!detail.current(request))return;
    if(window.CoopDialog?.hasPending() || !await confirmPortalAction('정말 삭제하시겠습니까?'))return;
    if(button.disabled||!button.isConnected||!detail.current(request)||actor!==curAuth?.id)return;
    button.disabled=true;
    try {
        const {data,error}=await ERPReadDeadline.run(signal=>ERPReadDeadline.query(
            scopeMemberTenant(_supabase.from('coop_boards').delete())
                .eq('id',request.id).eq('author_id',actor).select('id'),signal));
        if(request.owner!==getPortalBoardOwner()||!detail.current(request))return;
        if(error||!Array.isArray(data)||data.length!==1||String(data[0].id)!==request.id)throw new Error('BOARD_DELETE_UNCONFIRMED');
        detail.close(false);
        void loadBoard(currentBoardCat);
        showModal('삭제되었습니다.');
    } catch {
        if(request.owner!==getPortalBoardOwner()||!detail.current(request))return;
        detail.close(false);
        void loadBoard(currentBoardCat);
        showModal('글을 삭제하지 못했습니다. 목록에서 현재 상태를 확인해 주세요.');
    } finally { button.disabled=false; }
}
function isCurrentIncomingConnectRequest(request) {
return !!request && portalIncomingConnectRequest === request &&
request.actor === String(curAuth?.id || '') && request.coop === String(currentMemberCoopId || '') &&
request.member === String(curMem?.id || '') && request.profileRevision === portalProfileLoadRevision &&
request.container === document.getElementById('dashboardSection') && request.container.isConnected && !window.frameElement?.hidden;
}

function invalidateIncomingConnects() {
portalIncomingConnectRequest?.cancelRead?.();
portalIncomingConnectRequest = null;
getIncomingConnectPanel()?.remove();
}

function getIncomingConnectPanel() {
return document.getElementById('connectRequestAlert') || document.getElementById('connectRequestReadError');
}

function syncIncomingConnectStatus(request, message = null) {
if (!isCurrentIncomingConnectRequest(request)) return;
const panel = getIncomingConnectPanel();
if (!panel) return;
const ready = request.phase === 'ready';
panel.setAttribute('aria-busy', request.phase === 'loading' || request.phase === 'processing' ? 'true' : 'false');
panel.querySelectorAll('[data-connect-answer]').forEach(button => {
button.disabled = !ready || !!portalIncomingConnectAnswer;
});
const status = panel.querySelector('.connect-request-status');
status.hidden = ready;
if (message !== null) status.querySelector('[role="status"]').textContent = message;
const retry = status.querySelector('button');
retry.hidden = request.phase !== 'failed';
retry.disabled = !!portalIncomingConnectAnswer;
}

function captureIncomingConnectFocus(request, trigger, options = {}) {
if (!isCurrentIncomingConnectRequest(request) || !trigger?.isConnected) return null;
const dialog = options.dialog;
const hostDocument = dialog?.ownerDocument || document;
if (document.activeElement !== trigger && !dialog?.contains(hostDocument.activeElement)) return null;
let displaced = false;
const documents = new Set([document, hostDocument]);
const belongs = node => node === trigger || node === window.frameElement || dialog?.contains(node);
const onFocus = event => {
if (!belongs(event.target) && !['BODY', 'HTML'].includes(event.target?.tagName)) displaced = true;
};
const onPointer = event => { if (!belongs(event.target)) displaced = true; };
const onScrollIntent = event => { if (!dialog?.contains(event.target)) displaced = true; };
const onScrollKey = event => {
if (!dialog?.contains(event.target) && ['PageUp','PageDown','Home','End','ArrowUp','ArrowDown',' '].includes(event.key)) displaced = true;
};
const onVisibility = event => { if (event.target.hidden) displaced = true; };
documents.forEach(doc => {
doc.addEventListener('focusin', onFocus, true);
doc.addEventListener('pointerdown', onPointer, true);
doc.addEventListener('wheel', onScrollIntent, {capture:true,passive:true});
doc.addEventListener('touchmove', onScrollIntent, {capture:true,passive:true});
doc.addEventListener('keydown', onScrollKey, true);
doc.addEventListener('visibilitychange', onVisibility, true);
});
return {
request, trigger, hostDocument, menuRevision: portalApplicationRequest,
appId: options.appId, decision: options.decision, untouched: () => !displaced,
release: () => documents.forEach(doc => {
doc.removeEventListener('focusin', onFocus, true);
doc.removeEventListener('pointerdown', onPointer, true);
doc.removeEventListener('wheel', onScrollIntent, true);
doc.removeEventListener('touchmove', onScrollIntent, true);
doc.removeEventListener('keydown', onScrollKey, true);
doc.removeEventListener('visibilitychange', onVisibility, true);
})
};
}

async function restoreIncomingConnectFocus(focus) {
if (!focus) return;
try {
const origin = focus.request;
const sameScreen = () => focus.untouched() && !document.hidden &&
origin.actor === String(curAuth?.id || '') && origin.coop === String(currentMemberCoopId || '') &&
origin.member === String(curMem?.id || '') && origin.profileRevision === portalProfileLoadRevision &&
focus.menuRevision === portalApplicationRequest && origin.container === document.getElementById('dashboardSection') &&
origin.container.isConnected && !window.frameElement?.hidden;
let current = portalIncomingConnectRequest;
while (sameScreen() && isCurrentIncomingConnectRequest(current) && current.phase === 'loading' && current.readFinished) {
await current.readFinished;
const next = portalIncomingConnectRequest;
if (next === current && current.phase === 'loading') return;
current = next;
}
if (!sameScreen() || !isCurrentIncomingConnectRequest(current) || portalIncomingConnectAnswer ||
!['ready', 'failed'].includes(current.phase)) return;
const active = document.activeElement;
if (active !== focus.trigger && !['BODY', 'HTML'].includes(active?.tagName)) return;
const hostActive = focus.hostDocument.activeElement;
if (focus.hostDocument !== document && hostActive !== window.frameElement && !['BODY', 'HTML'].includes(hostActive?.tagName)) return;
if (focus.hostDocument.querySelector('dialog[open], .modal.show')) return;
const panel = getIncomingConnectPanel();
let target, revealZeroTarget = false;
if (current.phase === 'failed') target = panel?.querySelector('.connect-request-retry');
else if (current.ids.size) {
const index = [...current.ids].indexOf(Number(focus.appId));
const row = panel?.querySelectorAll('.connect-request-row')[index >= 0 ? index : 0];
target = row?.querySelector(`[data-connect-answer="${index >= 0 && focus.decision === 'approve' ? 'approve' : 'reject'}"]`);
} else {
revealZeroTarget = true;
const edit = document.getElementById('btnEditProfile');
target = edit && !edit.disabled && !edit.hidden && edit.getClientRects().length
? edit : document.getElementById('btnToggleProfileDetails');
if (!target?.isConnected || target.disabled || target.hidden || !target.getClientRects().length) {
target = origin.container.querySelector('.portal-purpose-nav [role="tab"][aria-selected="true"]');
}
}
if (target?.isConnected && !target.disabled && !target.hidden && target.getClientRects().length) {
target.focus({ preventScroll: true });
if (revealZeroTarget) target.scrollIntoView?.({block:'center',inline:'nearest',behavior:'instant'});
}
} finally { focus.release(); }
}

async function retryIncomingConnects(request = portalIncomingConnectRequest) {
if (!isCurrentIncomingConnectRequest(request) || request.phase !== 'failed' || portalIncomingConnectAnswer) return;
const focus = captureIncomingConnectFocus(request, getIncomingConnectPanel()?.querySelector('.connect-request-retry'));
try { await checkIncomingConnects(); }
finally { await restoreIncomingConnectFocus(focus); }
}

// Reads may be retried; answering still uses the original server permission checks.
async function checkIncomingConnects() {
const container = document.getElementById('dashboardSection');
const previous = portalIncomingConnectRequest;
previous?.cancelRead?.();
const request = {
actor: String(curAuth?.id || ''), coop: String(currentMemberCoopId || ''),
member: String(curMem?.id || ''), profileRevision: portalProfileLoadRevision, container,
phase: 'loading', ids: new Set(), confirming: false
};
if (previous?.unconfirmedApproval && isCurrentIncomingConnectRequest(previous))
    request.unconfirmedApproval = previous.unconfirmedApproval;
portalIncomingConnectRequest = request;
if (!container || !request.actor || !request.coop || !request.member || request.member !== getRootMemberProfileId() || window.frameElement?.hidden) {
getIncomingConnectPanel()?.remove();
return;
}
let alertDiv = getIncomingConnectPanel();
if (alertDiv && (!previous || previous.actor !== request.actor || previous.coop !== request.coop || previous.member !== request.member
    || previous.profileRevision !== request.profileRevision || previous.container !== container)) {
alertDiv.remove(); alertDiv = null;
}
function connectPanel(hasRequests) {
if (!alertDiv) {
alertDiv = document.createElement('div');
alertDiv.className = 'alert d-flex flex-column gap-2 mb-4 shadow-sm';
const header = document.createElement('div');
header.className = 'connect-request-heading d-flex align-items-center fw-bold';
const headerIcon = document.createElement('i');
headerIcon.className = 'bi bi-link-45deg fs-3 me-2';
header.appendChild(headerIcon);
header.appendChild(document.createTextNode('계정 연결 요청'));
alertDiv.appendChild(header);
const status = document.createElement('div');
status.className = 'connect-request-status';
const statusText = document.createElement('span');
statusText.setAttribute('role', 'status');
statusText.setAttribute('aria-live', 'polite');
const retry = document.createElement('button');
retry.type = 'button';
retry.className = 'btn btn-sm btn-outline-primary connect-request-retry';
retry.textContent = '다시 확인';
status.append(statusText, retry);
alertDiv.appendChild(status);
}
if (hasRequests || !alertDiv.id) alertDiv.id = hasRequests ? 'connectRequestAlert' : 'connectRequestReadError';
alertDiv.querySelector('.connect-request-retry').onclick = () => retryIncomingConnects(request);
// Keep requests outside hidden panes and verify the reference's direct parent.
if (!container.contains(alertDiv)) {
const shell = container.querySelector('.portal-purpose-shell');
const nav = shell?.querySelector('.portal-purpose-nav');
if (shell && nav?.parentNode === shell) shell.insertBefore(alertDiv, nav);
else container.prepend(alertDiv);
}
return alertDiv;
}
const controller = new AbortController();
let timer, cancel;
const cancelled = new Promise(resolve => { cancel = () => resolve(null); });
request.readFinished = cancelled;
request.cancelRead = () => { clearTimeout(timer); controller.abort(); cancel(); };
try {
if (alertDiv) syncIncomingConnectStatus(request, '연결 요청을 확인하고 있어요.');
const timeout = new Promise((_, reject) => {
timer = setTimeout(() => { controller.abort(); reject(new Error('INCOMING_CONNECT_READ_TIMEOUT')); }, 15000);
});
const query = _supabase.rpc('get_my_pending_connects');
const result = await Promise.race([typeof query.abortSignal === 'function' ? query.abortSignal(controller.signal) : query, timeout, cancelled]);
if (!isCurrentIncomingConnectRequest(request) || !result) return;
const { data: requests, error } = result;
if (error) throw error;
if (!Array.isArray(requests) || requests.some(req => !Number.isSafeInteger(Number(req?.app_id)) || Number(req.app_id) <= 0)) throw new Error('INCOMING_CONNECT_READ_INVALID');
request.phase = 'ready';
request.ids = new Set(requests.map(req => Number(req.app_id)));
if (request.unconfirmedApproval && !request.ids.has(request.unconfirmedApproval)) {
    // The reply was lost and the request is no longer pending. Refresh
    // actual links without assuming it was accepted or sending it again.
    request.unconfirmedApproval = null;
    signalManagedChange();
    void loadFamilyList(request.member);
    void loadManagedProfiles(request.member);
}
if (requests.length === 0) { alertDiv?.remove(); return; }
connectPanel(true);
alertDiv.querySelectorAll('.connect-request-row').forEach(row => row.remove());
alertDiv.querySelector('.connect-request-heading').lastChild.textContent = '계정 연결 요청이 도착했습니다!';
requests.forEach(req => {
const safeAppId = Number(req?.app_id);
const requestRow = document.createElement('div');
requestRow.className = 'connect-request-row bg-white p-3 rounded border mt-2';
const requestText = document.createElement('div');
requestText.className = 'connect-request-text';
const requesterNameEl = document.createElement('span');
requesterNameEl.className = 'fw-bold text-dark';
requesterNameEl.textContent = String(req?.requester_name || '이름 미상');
requestText.appendChild(requesterNameEl);
requestText.appendChild(document.createTextNode(' 님이'));
requestText.appendChild(document.createElement('br'));
const requestHelp = document.createElement('small');
requestHelp.className = 'text-muted';
requestHelp.textContent = req.requester_managed ? '본인 계정을 관리해 달라고 요청했습니다.' : '내 계정을 관리하길 원합니다.';
requestText.appendChild(requestHelp);
const requestActions = document.createElement('div');
requestActions.className = 'connect-request-actions';
const rejectBtn = document.createElement('button');
rejectBtn.type = 'button';
rejectBtn.className = 'btn btn-sm btn-outline-danger';
rejectBtn.textContent = '거절';
rejectBtn.dataset.connectAnswer = 'reject';
rejectBtn.addEventListener('click', () => answerConnect(safeAppId, 'reject', request, rejectBtn));
const approveBtn = document.createElement('button');
approveBtn.type = 'button';
approveBtn.className = 'btn btn-sm btn-primary fw-bold';
approveBtn.textContent = '수락';
approveBtn.dataset.connectAnswer = 'approve';
approveBtn.addEventListener('click', () => answerConnect(safeAppId, 'approve', request, approveBtn));
requestActions.appendChild(rejectBtn);
requestActions.appendChild(approveBtn);
requestRow.appendChild(requestText);
requestRow.appendChild(requestActions);
alertDiv.appendChild(requestRow);
});
syncIncomingConnectStatus(request);
} catch (error) {
if (!isCurrentIncomingConnectRequest(request)) return;
request.phase = 'failed';
connectPanel(false);
syncIncomingConnectStatus(request, '연결 요청을 불러오지 못했습니다. 다시 확인해 주세요.');
CoopSafeLog.error('연결 요청 조회 실패:', { code: error?.code || 'INCOMING_CONNECT_READ_FAILED' });
} finally {
request.cancelRead();
}
}

async function confirmIncomingConnect(actionText, request = portalIncomingConnectRequest, trigger = null, appId = null, decision = null) {
let host = window;
try {
while (host.parent !== host && host.parent.location.origin === host.location.origin && host.parent.CoopDialog) host = host.parent;
} catch (_) { /* Keep the dialog in the current permitted host. */ }
if (host.CoopDialog?.hasPending()) return false;
const choice = window.CoopDialog.confirm(`이 연결 요청을 ${actionText}할까요?`, {
title: '계정 연결 요청', confirmText: actionText, cancelText: '취소'
});
const dialog = host.document.querySelector('dialog.coop-dialog[open]');
const focus = captureIncomingConnectFocus(request, trigger, { dialog, appId, decision });
const keepFocus = event => {
if (event.key !== 'Tab' || !dialog?.open) return;
const controls = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')]
.filter(node => !node.hidden && node.getClientRects().length);
if (!controls.length) return;
const index = controls.indexOf(host.document.activeElement);
const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
event.preventDefault();
event.stopImmediatePropagation();
controls[next].focus({ preventScroll: true });
};
dialog?.addEventListener('keydown', keepFocus, true);
try {
const confirmed = await choice;
if (!confirmed) await restoreIncomingConnectFocus(focus);
return confirmed;
} finally {
dialog?.removeEventListener('keydown', keepFocus, true);
focus?.release();
}
}

async function answerConnect(appId, decision, request = portalIncomingConnectRequest, trigger = null) {
appId = Number(appId);
const menuRevision = portalApplicationRequest;
const current = () => isCurrentIncomingConnectRequest(request) && request.phase === 'ready' && request.ids.has(appId) && menuRevision === portalApplicationRequest;
if (!current() || request.confirming || portalIncomingConnectAnswer || !['approve', 'reject'].includes(decision)) return;
const actionText = (decision === 'approve') ? '수락' : '거절';
if (!window.CoopDialog?.confirm) {
request.phase = 'failed';
syncIncomingConnectStatus(request, '확인창을 열지 못했습니다. 다시 확인해 주세요.');
return;
}
request.confirming = true;
try {
if (trigger?.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true });
const confirmed = await confirmIncomingConnect(actionText, request, trigger, appId, decision);
if (!confirmed || !current() || portalIncomingConnectAnswer) return;
} catch (_) {
if (isCurrentIncomingConnectRequest(request)) {
request.phase = 'failed';
syncIncomingConnectStatus(request, '확인창을 열지 못했습니다. 다시 확인해 주세요.');
}
return;
} finally {
request.confirming = false;
}
const answer = { request, appId, decision };
portalIncomingConnectAnswer = answer;
request.phase = 'processing';
syncIncomingConnectStatus(request, `${actionText}하는 중입니다.`);
try {
const outcome = await ERPWriteResult.send(() => _supabase.rpc('answer_connect_request', {
p_app_id: appId, p_decision: decision
}), 15000);
if(outcome.state === 'acknowledged') signalManagedChange(decision==='approve');
if (!isCurrentIncomingConnectRequest(request)) return;
if (outcome.state !== 'acknowledged') {
    if (decision === 'approve' && outcome.state === 'unknown') request.unconfirmedApproval = appId;
    throw outcome.error || new Error('INCOMING_CONNECT_ANSWER_UNCONFIRMED');
}
await window.CoopDialog.alert(`${actionText}되었습니다.`);
if (!isCurrentIncomingConnectRequest(request)) return;
if(decision==='reject') await checkIncomingConnects();
else {
const loaded=await loadDashboardData(getPreferredDashboardProfileId());
if(loaded?.ok && loaded.actor===curAuth?.id && request.coop===currentMemberCoopId && request.member===getRootMemberProfileId())
    await loadManagedProfiles(request.member,loaded);
}
} catch (error) {
if (isCurrentIncomingConnectRequest(request)) {
request.phase = 'failed';
syncIncomingConnectStatus(request, '처리 결과를 확인하지 못했습니다. 연결 요청을 다시 확인해 주세요.');
CoopSafeLog.error('연결 요청 처리 확인 실패:', { code: error?.code || 'INCOMING_CONNECT_ANSWER_UNCONFIRMED' });
}
} finally {
if (portalIncomingConnectAnswer === answer) portalIncomingConnectAnswer = null;
if (isCurrentIncomingConnectRequest(portalIncomingConnectRequest)) {
const active = portalIncomingConnectRequest;
syncIncomingConnectStatus(active);
}
}
}
// [수정] 화면 전환 유틸리티: style 제어 방식 폐기 -> classList 제어 방식 도입
function showOnly(sectionId) {
window.PortalLoginToolRecovery?.cancel();
if(sectionId!=='dashboardSection'){hcrecReferralProfile?.clear();if(typeof clearMemberReferralPanels==='function')clearMemberReferralPanels();}
if (sectionId !== 'dashboardSection') {
resetPortalOfficial();
syncPortalCoopcoBanner();
if (portalDashboardCardState?.state !== 'error') {
portalDashboardCardState = { state: 'loading', owner: '', hasCapital: false, hasDividend: false };
}
window.MemberPortalPurposeController?.suspend();
}
// 제어할 대상 섹션 ID 목록 (명시적으로 지정하여 안전성 확보)
const sections = ['loginSection', 'dashboardSection', 'formerMemberSection'];

sections.forEach(id => {
const el = document.getElementById(id);
if (!el) return;

if (id === sectionId) {
// [핵심] !important가 걸린 hidden 클래스를 '제거'해야만 화면이 보임
el.classList.remove('hidden'); 
} else {
// 보이면 안 되는 섹션은 hidden 클래스 '추가'
el.classList.add('hidden');
}
});
}

function formatFormerWorkflowStatus(status) {
const labels = {
refund_calculation_pending: '총회 의결 전 · 환급액 산정 대기',
deemed_dividend_review_pending: '총회 의결 완료 · 초과분 세무 검토 중',
refund_payment_pending: '총회 의결 완료 · 지급 대기',
refunded: '환급 완료',
cancelled: '절차 취소'
};
return labels[String(status || '')] || '처리 기록 확인 중';
}

let formerMemberViewKey='',formerMemberViewRead=null,formerRejoinReady=null;
function setFormerKind(kind){
    document.querySelectorAll('#formerMemberSection [data-former-kind]').forEach(el=>el.textContent=kind);
    document.getElementById('formerMemberScope').textContent=kind==='탈퇴'
        ?'조합원 전용 기능은 종료되며, 환급 처리 상황과 재가입 신청만 확인할 수 있습니다.'
        :'조합원 전용 기능은 종료되며, 환급 처리 상황만 확인할 수 있습니다.';
}
function resetFormerSummary(){
    formerRejoinReady=null;
    setFormerKind('자격 종료');
    document.getElementById('formerRejoinPanel')?.classList.add('hidden');
    for(const id of ['formerMemberStatusBadge','formerMemberIdentity','formerEffectiveDate','formerCapitalBalance','formerWorkflowStatus','formerWorkflowDetail'])
        document.getElementById(id)?.replaceChildren();
}
function clearFormerRejoinDraft(){
    for(const id of ['formerRejoinAmount','formerRejoinReason']){
        const input=document.getElementById(id);if(input)input.value='';
    }
}
function clearFormerMemberPortal(){
    formerMemberViewKey='';formerMemberViewRead?.abort();formerMemberViewRead=null;
    resetFormerSummary();
    clearFormerRejoinDraft();
}
async function renderFormerMemberPortal(isCurrent = () => true) {
if(!isCurrent())return;
const key=JSON.stringify([curAuth?.id,memberAccessContext?.coop_id,memberAccessContext?.profile_id]);
if(formerMemberViewKey!==key){clearFormerMemberPortal();formerMemberViewKey=key;}
else resetFormerSummary();
formerMemberViewRead?.abort();
const controller=new AbortController();formerMemberViewRead=controller;
const current=()=>isCurrent()&&formerMemberViewKey===key&&formerMemberViewRead===controller;
++portalProfileLoadRevision;
portalProfileLoadController?.abort();
invalidatePortalProfileDirectoryRead(true);
clearPortalExpandedHistory();
clearStaleActiveProfile();
renderPortalPendingApplications([]);
showOnly('formerMemberSection');
renderPortalApplicationWriteResult();
const detail = document.getElementById('formerWorkflowDetail');
if(detail&&!detail.textContent)detail.textContent='처리 정보를 불러오는 중입니다.';
let data,status;
try{
    const response=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(_supabase.rpc('get_my_former_member_summary'),signal),{signal:controller.signal});
    if(response.error)throw response.error;
    data=response.data;
    status=String(data?.member_status||'').trim().toLowerCase();
    if(!data?.profile_id||data.profile_id!==memberAccessContext?.profile_id||data.coop_id!==memberAccessContext?.coop_id||
        !['탈퇴','withdrawn','제명','expelled'].includes(status))throw new Error('FORMER_CONTEXT_CHANGED');
}catch(_){
    if(!current()||!detail)return;
    const retry=document.createElement('button');retry.type='button';retry.className='btn btn-outline-secondary ms-2';
    retry.textContent='다시 조회';retry.onclick=()=>{retry.disabled=true;void renderFormerMemberPortal(isCurrent);};
    detail.replaceChildren(document.createTextNode('환급 현황을 불러오지 못했습니다.'),retry);
    return;
}
if(!current())return;

const identity = document.getElementById('formerMemberIdentity');
const effectiveDate = document.getElementById('formerEffectiveDate');
const capital = document.getElementById('formerCapitalBalance');
const workflow = document.getElementById('formerWorkflowStatus');
const rejoinPanel = document.getElementById('formerRejoinPanel');
const statusBadge = document.getElementById('formerMemberStatusBadge');

if (identity) identity.textContent = `${data?.member_name || '-'} · ${data?.member_id || '-'}`;
if (effectiveDate) effectiveDate.textContent = formatMemberKstDate(data?.effective_date);
const amount = value => {
    const n = readDividendAmount(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const money = n => n === null ? '확인 필요' : formatDividendMoney(n);
const decision = amount(data.decision_amount);
const principal = amount(data.capital_refund_amount);
const excess = amount(data.deemed_dividend_gross_amount);
const noPayment = data.settlement_without_payment === true && decision === 0;
if (capital) capital.textContent = data.capital_balance_at_exit==null?'-':money(amount(data.capital_balance_at_exit));
if (workflow) {
workflow.textContent = noPayment
? '반환 없음 · 지분 정산 완료'
: formatFormerWorkflowStatus(data?.workflow_status);
}
const withdrawn=status==='탈퇴'||status==='withdrawn';
const kind=withdrawn?'탈퇴':'제명';
setFormerKind(kind);
if (statusBadge) statusBadge.textContent = kind;

const lines = [];
if (data?.claim_available_on) lines.push(`환급 청구 가능일: ${formatMemberKstDate(data.claim_available_on)}`);
if (data?.claim_expires_on) lines.push(`청구권 확인 기한: ${formatMemberKstDate(data.claim_expires_on)}`);
if (data?.decision_meeting_date) lines.push(`총회 의결일: ${formatMemberKstDate(data.decision_meeting_date)}`);
if (data.decision_amount != null) lines.push(`총회 확정 반환액: ${money(decision)}`);
if (principal > 0) lines.push(`출자원금 반환분: ${money(principal)}`);
if (excess > 0) {
lines.push(`출자금 초과 반환분(의제배당 검토): ${money(excess)}`);
if (String(data?.deemed_dividend_tax_status || '') === 'confirmed') {
const income = amount(data.deemed_dividend_income_tax_amount);
const local = amount(data.deemed_dividend_local_tax_amount);
lines.push(`원천세: ${money(income === null || local === null ? null : amount(income + local))}`);
lines.push(`은행 실지급액: ${money(amount(data.net_payment_amount))}`);
}
}
if (data?.decision_calculation_note) lines.push(`산정 근거: ${data.decision_calculation_note}`);
if (noPayment) lines.push('총회 확정액이 0원이므로 은행 송금 없이 정산 완료');
else if (data?.payment_date) lines.push(`환급 지급일: ${formatMemberKstDate(data.payment_date)}`);
if (detail) detail.textContent = lines.length > 0 ? lines.join(' · ') : `${kind} 효력 처리 후 총회 의결과 환급 지급 상황이 이곳에 표시됩니다.`;
if(withdrawn && memberAccessContext?.access_mode==='former' && data.workflow_status==='refunded' && data.can_request_rejoin===true){
    formerRejoinReady=controller;
    rejoinPanel?.classList.remove('hidden');
}else clearFormerRejoinDraft();
renderPortalApplicationWriteResult();
}

async function submitFormerMemberRejoin() {
const scope=portalApplicationWriteScope();
const ready=formerRejoinReady;
const current=()=>ready&&ready===formerRejoinReady&&portalApplicationWriteScope()?.former&&portalApplicationWriteScope()?.key===scope?.key;
if(!current()||portalApplicationWritePending)return;
const pending=portalApplicationWriteRecovery(scope).read();
if(pending.entry)return checkPortalApplicationWrite();
if(pending.blocked)return renderPortalApplicationWriteResult();
const input=document.getElementById('formerRejoinAmount'),note=document.getElementById('formerRejoinReason');
if (!input || !input.reportValidity()) return;
const amount = portalContributionAmount(input);
if(!Number.isSafeInteger(amount) || amount <= 0) return showModal('금액을 올바르게 입력해주세요.');
const reason = String(note?.value || '').trim();
const sameInput=()=>current()&&input.validity.valid&&Object.is(portalContributionAmount(input),amount)&&String(note?.value||'').trim()===reason;
let rules;
try { rules = await loadMemberCapitalRules(); }
catch (_) {if(current())showModal('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.');return;}
if(!sameInput())return;
if (!CoopMemberCapital.valid(amount, rules)) {
showModal(CoopMemberCapital.guidance(rules));
return;
}
if (!CoopMemberCapital.withinLimit(amount,rules)) return showModal(CoopMemberCapital.limitWarning(rules));

showConfirmModal('재가입을 신청하시겠습니까? 이전 조합원 기간과 새 가입 기간은 별도로 기록됩니다.',()=>{
    if(sameInput())void runPortalApplicationWrite(scope,{action:'rejoin',target:null},{amount:String(amount),reason:reason||null});
});
}
// The Worker supplies a destination only for participating portals. The
// current profile must also qualify for the existing CoopCo handoff.
function syncPortalCoopcoBanner(member = null, origin = null) {
const banner = document.querySelector('[data-coopco-banner]');
const link = banner?.querySelector('a');
if (!link) return;
const destination = link.dataset.coopcoHref;
const visible = !!(origin === location.origin && destination && member?.id && member === curMem &&
    curAuth?.id && member.auth_user_id === curAuth.id &&
    currentMemberCoopId && member.coop_id === currentMemberCoopId &&
    portalProfileSelectable(member,false));
if (visible) link.href = destination;
else link.removeAttribute('href');
banner.hidden = !visible;
}

// [신규] 조합원 상태 배지 렌더링 (노출만)
function renderMemberStatusBadge(statusRaw) {
const el = document.getElementById('memberStatusBadge');
if (!el) return;

const raw = (statusRaw || '').toString().trim();
const lower = raw.toLowerCase();

// 표시 텍스트(영문/내부값이 와도 한국어로 보이게)
let label = raw || '미설정';

// 색상 클래스
let cls = 'badge rounded-pill bg-secondary';

// 정상(파랑)
if (raw === '정상' || lower === 'active' || lower === 'normal') {
cls = 'badge rounded-pill bg-primary';
label = '정상';
}
// 승인대기(노랑)
else if (raw === '승인대기' || lower === 'pending' || lower === 'approval_pending' || lower === 'waiting') {
cls = 'badge rounded-pill bg-warning text-dark';
label = '승인대기';
}
// 탈퇴/제명(빨강)
else if (raw === '탈퇴' || raw === '제명' || lower === 'withdrawn' || lower === 'expelled' || lower === 'removed') {
cls = 'badge rounded-pill bg-danger';
label = (raw === '제명' || lower === 'expelled' || lower === 'removed') ? '제명' : '탈퇴';
}

el.className = cls;
el.innerText = label;
}

// [신규] 관계 '직접입력' 선택 시 입력창 토글
function toggleFamilyRelationInput() {
const select = document.getElementById('newFamRelSelect');
const input = document.getElementById('newFamRelInput');

if (select.value === '직접입력') {
input.classList.remove('hidden');
input.focus();
} else {
input.classList.add('hidden');
input.value = ''; // 값 초기화
}
}

function isMinor(rrn1, rrn2Char) {
 return isMemberMinorRecord({rrn_display:rrn1+'-'+String(rrn2Char||'').slice(0,1)});
}

function childRegistrationMessage(error){
 switch(error?.message){
 case 'CHILD_ALREADY_REGISTERED':return '이미 등록된 자녀입니다. 가족 목록을 확인해 주세요.';
 case 'CHILD_AGE_INVALID':return '미성년 자녀의 생년월일을 확인해 주세요.';
 case 'CHILD_GUARDIAN_REQUIRED':return '성인 정조합원 본인 계정에서 신청해 주세요.';
 default:return '가입 신청을 처리하지 못했습니다. 다시 확인해 주세요.';
 }
}
async function refreshRegisteredChild(owner){
 signalManagedChange();
 if(owner!==getFamilyRegistrationOwner())return;
 try{
  const root=getRootMemberProfileId();
  if(!root || root!==curMem?.id)return;
  cancelPortalFamilyList(true);
  invalidatePortalProfileDirectoryRead(true);
  await Promise.all([loadManagedProfiles(root),loadFamilyList(root)]);
 }catch{CoopSafeLog.error('자녀 목록 재조회 실패',{code:'CHILD_LIST_REFRESH_FAILED'});}
}

function showChildRegistrationReceipt(owner) {
 const coopId = curMem?.coop_id || currentMemberCoopId;
 const message = '가입 신청이 접수되었습니다.\n\n'+CoopApplicationNotice.text;
 showModal(message);
 const box = document.getElementById('customModalMsg');
 const marker = box?.firstChild;
 if (!marker || !coopId || !owner || owner !== getFamilyRegistrationOwner()) return;
 const current = () => owner === getFamilyRegistrationOwner() && marker === box.firstChild &&
   document.getElementById('customModalOverlay')?.style.display === 'flex';
 const append = text => { if (current()) box.append(document.createTextNode('\n\n' + text)); };
 void readPortalEntryRpc('get_public_capital_deposit_guide').then(({data,error})=>{
   if (error || data?.coop_id !== coopId || data.business_host!==getMembermanageBrandingHost() || !/^[0-9 -]+$/.test(data.account||'') || !/\d/.test(data.account)) throw Error('DEPOSIT_GUIDE_UNAVAILABLE');
   const parts = [data.bank,data.account,data.holder].map(x=>String(x||'').trim());
   if (parts.every(Boolean)) append(parts[0]+' '+parts[1]+' ('+parts[2]+')');
 }).catch(()=>append('입금 계좌를 불러오지 못했습니다.'));
}

// [신규] 동의서 모달 열기 & 최종 가입 처리
function openConsentModal(data, preparation = null) {
if (window.PortalChildPreparation && !preparation) {
return window.PortalChildPreparation.run(request => openConsentModal(request.data,request));
}
const draftOwner = familyRegistrationOwner, draftRevision = familyRegistrationRevision;
if (!draftOwner || draftOwner !== getFamilyRegistrationOwner()) return;
if (preparation && !window.PortalChildPreparation.current(preparation)) return;
if (preparation) { data = preparation.data;preparation.stage = 'consent'; }
const directHost = String(window.CoopRouteGuard?.getPublicRuntimeHost?.() || window.location.hostname || '').toLowerCase();
if (['www.yonginsolar.kr','yonginsolar.kr','localhost','127.0.0.1'].includes(directHost) && !isSiteMemberPortalProfile()) {
return window.ChildDirectConsent.open({client:_supabase,data,owner:draftOwner,parentId:getActiveMemberProfileId(),getOwner:()=>getFamilyRegistrationOwner(),loadApplicationNotice:()=>CoopApplicationNotice.load(_supabase),applicationNotice:CoopApplicationNotice.text,isCurrent:()=>draftOwner===familyRegistrationOwner&&draftOwner===getFamilyRegistrationOwner()&&draftRevision===familyRegistrationRevision&&(!preparation||window.PortalChildPreparation.current(preparation)),onError:showModal,onSuccess:async()=>{
resetFamilyRegistrationDraft();
showChildRegistrationReceipt(draftOwner);
await refreshRegisteredChild(draftOwner);
}});
}
tempChildData = data; // 데이터 임시 저장
const safeApplicantName = escapeHtml(data?.name || '');
const memberRightsText = isSiteMemberPortalProfile()
? '출자금 납입, 손실 발생 시 책임, 총회 의결권'
: '출자금 납입, 이용고 배당, 손실 발생 시 책임, 총회 의결권';

// 모달 내용 생성 (PDF 텍스트 + 체크박스)
// 체크박스 라벨은 요청하신 대로 길게, 내용은 수정해서 쓰시면 됩니다.
const content = `
       <div class="text-start bg-light p-3 rounded border mb-3" style="max-height: 300px; overflow-y: auto; font-size: 0.9rem; line-height: 1.6;">
           <h6 class="fw-bold text-center mb-3">[미성년자 조합원 가입 법정대리인 동의서]</h6>
           
           <p>1. <b>가입 동의:</b> 본인은 신청인(${safeApplicantName})의 법정대리인으로서 귀 협동조합 가입에 동의합니다.</p>
           <p>2. <b>내용 확인:</b> 본인은 신청인이 조합원 가입으로 발생하는 권리와 의무, ${memberRightsText} 등에 대해 잘 알고 있음을 확인합니다.</p>
           <p>3. <b>개인정보 활용:</b> 위 동의서와 관련해 조합에 가입되어 있지 않은 법정대리인의 개인정보 활용에 동의합니다.</p>
           <hr>
           <p class="small text-muted">수집 항목: 이름, 주민등록번호, 전화번호, 이메일, 주소, 관계<br>보유 기간: 수집·이용 목적 달성 시까지. 단, 관련 법령의 규정에 의하여 개인정보를 보유할 필요가 있는 경우, 해당 법령에서 정한 기간까지.</p>
       </div>
       
       <div class="form-check mb-2 text-start" data-child-consent>
           <input class="form-check-input" type="checkbox" id="consentCheck1">
           <label class="form-check-label small fw-bold" for="consentCheck1">
               (필수) 위 1, 2, 3번의 동의서 내용을 모두 확인하였으며, 법정대리인으로서 신청인의 가입에 동의합니다.
           </label>
       </div>
       <div class="form-check mb-3 text-start">
           <input class="form-check-input" type="checkbox" id="consentCheck2">
           <label class="form-check-label small fw-bold text-primary" for="consentCheck2">
               (필수) 주민등록등본 및 신분증 사본 등 증빙 서류는 추후 사무국의 요청이 있을 시 별도로 제출하겠습니다.
           </label>
       </div><div class="text-danger small" role="alert" id="childConsentError"></div>
   `;

// 기존 모달 재활용
const overlay = document.getElementById('customModalOverlay');
document.getElementById('customModalMsg').innerHTML = content;

// 버튼 커스텀
const btnYes = document.getElementById('btnModalYes');
const btnNo = document.getElementById('btnModalNo');

btnNo.style.display = 'inline-block';
btnNo.innerText = '취소';
btnNo.onclick = () => { overlay.style.display = 'none';window.PortalChildPreparation?.invalidate(); };

btnYes.innerText = '동의 및 가입완료';
btnYes.onclick = executeChildJoin; // 클릭 시 실행할 함수 연결

overlay.style.display = 'flex';
window.PortalLegacyChildRequests?.reviewPrevious();
}

// [신규] 최종 DB 저장 함수
async function executeChildJoin() {
if (!tempChildData || !familyRegistrationOwner || familyRegistrationOwner !== getFamilyRegistrationOwner()) return;
const preparation = window.PortalChildPreparation?.forData(tempChildData);
if (window.PortalChildPreparation && !preparation) return;
const chk1 = document.getElementById('consentCheck1'), chk2 = document.getElementById('consentCheck2');
if (!chk1?.checked || !chk2?.checked) {
 const error=document.getElementById('childConsentError');
 if(error)error.textContent='모든 필수 항목에 동의 체크해 주세요.';
 (!chk1?.checked?chk1:chk2)?.focus();
 return;
}
if(window.PortalLegacyChildRequests.reviewPrevious())return;
const params = {
p_manager_id:getActiveMemberProfileId(),p_name:tempChildData.name,
p_rrn_display:tempChildData.rrn1+'-'+String(tempChildData.rrn2||'').charAt(0)+'******',
p_email:tempChildData.email||'',p_phone:null,p_address:curMem.address,p_initial_capital:tempChildData.capital,
p_bank_name:tempChildData.bank,p_account_number:tempChildData.acc,p_account_holder:tempChildData.name
};
const overlay=document.getElementById('customModalOverlay');
if(overlay.contains(document.activeElement))document.activeElement.blur();
overlay.style.display='none';
return window.PortalLegacyChildRequests.submit(params,{privacy:true,membership:true});
}


// [신규] 이메일 찾기 모달 열기
let findEmailRead = null;
function openFindEmailModal() {
if (findEmailRead) return;
// 입력창 초기화
document.getElementById('findEmailName').value = '';
document.getElementById('findEmailPhone').value = '';
const overlay = document.getElementById('findEmailModalOverlay');
overlay.classList.remove('modal-depth-back');
overlay.style.display = 'flex';
}

function closeFindEmailModal() {
const overlay = document.getElementById('findEmailModalOverlay');
if (!overlay) return;
if (findEmailRead) {
    findEmailRead.abort();
    finishFindEmailRead();
}
document.getElementById('findEmailName').value = '';
document.getElementById('findEmailPhone').value = '';
overlay.style.display = 'none';
overlay.classList.remove('modal-depth-back');
} // End of closeFindEmailModal
function finishFindEmailRead() {
findEmailRead = null;
document.getElementById('findEmailSubmit').disabled = false;
document.getElementById('findEmailName').readOnly = document.getElementById('findEmailPhone').readOnly = false;
showLoading(false);
}

// [신규] 이메일 찾기 실행
async function tryFindEmail() {
if (findEmailRead || document.getElementById('findEmailModalOverlay').style.display !== 'flex') return;
if (!ERPNumberInput.reportContacts('findEmailPhone')) return;
const name = document.getElementById('findEmailName').value.trim();
const phone = document.getElementById('findEmailPhone').value.trim();

// 1. 유효성 검사 (전화번호 12자리 이상: 010-XXXX-XXXX)
if (!name || normalizePhoneDigits(phone).length < 10) {
return showModal('이름과 휴대폰 번호를 정확히 입력해주세요.');
}

const request = findEmailRead = new AbortController();
document.getElementById('findEmailSubmit').disabled = true;
document.getElementById('findEmailName').readOnly = document.getElementById('findEmailPhone').readOnly = true;
showLoading(true, '정보 확인 중...');
let result;
try {
    const {data,error} = await readPortalEntryRpc('find_member_email', {p_name:name,p_phone:phone}, request.signal);
    if (!error) result = data;
} catch { /* Show the same retry message for transport and response errors. */ }
if (findEmailRead !== request) return;
finishFindEmailRead();
if (result?.success === true && typeof result.masked_email === 'string' && result.masked_email.includes('*')) {
    closeFindEmailModal();
    showModal(`회원님의 이메일 주소 힌트입니다.\n\n📧 ${result.masked_email}\n\n위 주소로 다시 로그인해주세요.`);
} else if (result?.success === false) {
    showModal('일치하는 가입 정보를 찾을 수 없습니다.\n이름이나 전화번호를 확인해주세요.');
} else {
    showModal('가입 정보를 확인하지 못했습니다. 다시 시도해 주세요.');
}
}
// ==========================================
// [신규] 파트너(협력단체) 신청 관련 함수
// ==========================================

async function renderPartnerBadgePreview(badgeCodes, isCurrent = () => true, isOwned = isCurrent) {
const box = document.getElementById('ptBadgePreview');
if (!box || !isCurrent()) return;

const codes = Array.isArray(badgeCodes) ? badgeCodes.filter(Boolean) : [];
const state = portalPartnerState, request = {pending:true};
if(currentPortalPartnerState(state)) { state.badgeRead = request;state.badgeCodes = codes;state.badgeRetry = false; }
const owned = () => currentPortalPartnerState(state) && state.badgeRead === request && isOwned();
if (!codes.length) {
box.innerHTML = '<span class="text-muted">현재 적용된 뱃지가 없습니다.</span>';
request.pending = false;
return;
}

try {
box.innerHTML = '<span class="text-muted">뱃지 불러오는 중...</span>';
await loadPortalModules('badges');
if (!owned() || !isCurrent()) return;
const allBadges = await Badges.getAll(_supabase, {scope:state.owner, coopId:currentMemberCoopId, strict:true});
if (!owned() || !isCurrent()) return;
let pills = '';
codes.forEach(code => {
const badge = allBadges.find(b => b.code === code);
if (badge) pills += Badges.renderPill(badge);
});

if (!pills) {
box.innerHTML = '<span class="text-muted">현재 적용된 뱃지가 없습니다.</span>';
return;
}

box.innerHTML = `<div class="small text-muted mb-1">승인된 뱃지</div><div>${pills}</div>`;
} catch (e) {
if (!owned() || !isCurrent()) return;
CoopSafeLog.warn("renderPartnerBadgePreview failed:", e);
state.badgeRetry = true;
box.innerHTML = '<span class="text-muted">뱃지 정보를 불러올 수 없습니다.</span> <button type="button" class="btn btn-sm btn-outline-secondary" onclick="retryPortalPartnerBadges()">다시 시도</button>';
} finally {
request.pending = false;
if(owned() && !isCurrent()) state.badgeRetry = true;
}
}
function retryPortalPartnerBadges() {
const state = portalPartnerState;
if(!currentPortalPartnerState(state) || !canUsePortalPartner() || !state.loaded || state.pending || state.badgeRead?.pending) return;
const revision = portalPartnerReadRevision;
const owned = () => currentPortalPartnerState(state) && revision === portalPartnerReadRevision;
return renderPartnerBadgePreview(state.badgeCodes || [],() => owned() && canUsePortalPartner(),owned);
}

// 1. 기존 파트너 정보 로드 (수정 시 편의성)
async function loadPartnerInfo(memberId) {
const state = portalPartnerState;
if (!currentPortalPartnerState(state) || !canUsePortalPartner() || String(memberId || '') !== state.memberId || portalPartnerWritePending) return;
if (state.pending) return state.pending;
// An earlier read can return after a newer write acknowledgement.
const writePendingAtRead = state.checkWrite?.pending;
const revision = ++portalPartnerReadRevision;
const owned = () => currentPortalPartnerState(state) && revision === portalPartnerReadRevision;
let cancelled = false, timer, cancelWait;
const controller = typeof AbortController === 'function' ? new AbortController() : null;
const current = () => !cancelled && owned() && canUsePortalPartner();
const interrupted = new Promise(resolve => { cancelWait = resolve; });
state.cancelRead = () => { cancelled = true;controller?.abort();cancelWait({cancelled:true}); };
state.readError = false;state.readTimedOut = false;
state.loaded = false;
const pending = Promise.resolve().then(async () => {
try {
if(!current()) return;
let query = scopeMemberTenant(_supabase.from('site_partners').select('*')).eq('member_id',state.memberId);
if(controller && typeof query.abortSignal === 'function') query = query.abortSignal(controller.signal);
const limit = new Promise(resolve => { timer = setTimeout(() => resolve({timedOut:true}),15000); });
const response = await Promise.race([Promise.resolve(query.maybeSingle()),limit,interrupted]);
if(response?.cancelled || !current()) return;
if(response?.timedOut) { controller?.abort();throw {code:'PARTNER_READ_TIMEOUT'}; }
const {data,error} = response;
if (!current()) return;
if(error) throw error;
if (data?.member_id && String(data.member_id) !== state.memberId) throw new Error('PARTNER_SCOPE_MISMATCH');
const snapshot = portalPartnerSnapshot(),previous = new Map(state.baseline.values);
const pending = data?.pending_changes;
const requested = pending && typeof pending === 'object' && !Array.isArray(pending)
    && ['name','description','link_url','logo_url'].some(k => Object.hasOwn(pending,k));
const value = key => String((requested && Object.hasOwn(pending,key) ? pending[key] : data?.[key]) ?? '');
const baseline = {values:[['ptName',value('name')],['ptDesc',value('description')],['ptLink',value('link_url')],['ptLogoUrl',value('logo_url')]],file:null};
// Fill untouched fields from the submitted version without disturbing typing or the selected file.
const latest = new Map(baseline.values);
for(const [id,text] of snapshot.values) {
    if(text === previous.get(id) && text !== latest.get(id))document.getElementById(id).value = latest.get(id);
}
state.baseline = baseline;state.loaded = true;state.readError = false;
state.awaiting = !!requested || (data?.status === 'pending' && !!data.requested_at);
const check = state.checkWrite;
if (check && state.awaiting && samePortalPartnerSnapshot(check.submitted,baseline)) {
    // The server already has this submission. Retire only its exact file.
    check.receipt?.finish();
    if (snapshot.file && snapshot.file === check.file) {
        state.file = null;restorePortalPartnerFileInput(null);
        state.photoTasks?.delete(check.file);
        document.getElementById('ptLogoUrl').value = value('logo_url');
    }
    state.checkWrite = null;
} else if (check && !writePendingAtRead && !check.pending) {
    state.checkWrite = null;
}
state.status = data?.member_eligible === false ? '정조합원 상태가 아니어서 홈페이지에 노출되지 않습니다.'
    : requested ? '수정 승인 대기 중 (수정 가능)'
    : data?.status === 'pending' ? '최초 공개 승인 대기 중 (수정 가능)' : data?.status === 'active' ? '승인됨 (수정 시 재심사)' : '';
state.current = portalPartnerSnapshot();state.file = state.current.file;
void renderPartnerBadgePreview(data?.badges || [],current,owned);
} catch(error) {
if(current()) { state.readError = true;state.retryOffered = true;state.readTimedOut = error?.code === 'PARTNER_READ_TIMEOUT';CoopSafeLog.warn('파트너 정보 조회 실패',error?.code || 'PARTNER_READ_FAILED'); }
} finally {
clearTimeout(timer);
// Release only this read, even when the module was disabled while it settled.
if(state.pending === pending) {
state.pending = null;state.cancelRead = null;
if(currentPortalPartnerState(state) && revision === portalPartnerReadRevision) {
if(!canUsePortalPartner()) { state.loaded = false;state.readError = true;state.retryOffered = true; }
retainPortalPartnerDraft();renderPortalPartnerState(state);
}
}
}
});
state.pending = pending;renderPortalPartnerState(state);return pending;
}

async function notifyPartnerRequestAdmins(targetMemberId) {
const safeTargetMemberId = String(targetMemberId || '').trim();
if (!safeTargetMemberId || !_supabase || !_supabase.functions || typeof _supabase.functions.invoke !== 'function') return;

try {
const { data, error } = await _supabase.functions.invoke('erp-site-partner-alert', {
body: {
targetMemberId: safeTargetMemberId
}
});

if (error) throw error;
if (data && data.ok === false && !data.skipped) {
CoopSafeLog.warn("[partner-alert] admin telegram skipped:", data);
}
} catch (error) {
CoopSafeLog.warn("[partner-alert] admin telegram skipped:", error?.message || error);
}
} // End of notifyPartnerRequestAdmins

async function logPartnerRequestClientFailure(targetMemberId, stage, error) {
const safeTargetMemberId = String(targetMemberId || '').trim();
if (!safeTargetMemberId || !_supabase) return;

try {
const { error: logError } = await _supabase.rpc('log_partner_request_client_failure', {
p_target_member_id: safeTargetMemberId,
p_stage: String(stage || 'unknown'),
p_error_message: getPartnerApplicationErrorMessage(error)
});
if (logError) throw logError;
} catch (logError) {
CoopSafeLog.warn("[partner-request] client failure log skipped:", logError?.message || logError);
}
} // End of logPartnerRequestClientFailure

function getPartnerApplicationErrorMessage(error) {
const raw = String(error?.message || error || '').trim();
if (!raw) return '알 수 없는 오류가 발생했습니다.';
if (raw.includes('row-level security')) return '로고 업로드 권한을 확인하지 못했습니다. 새로고침 후 다시 시도해주세요.';
if (raw.includes('파트너 로고 업로드 경로')) return raw;
if (raw.includes('이미지 파일만')) return raw;
if (raw.includes('5MB')) return raw;
return raw;
}

async function uploadPartnerLogoFile(file, request) {
if (!file) return '';
if (!currentPortalPartnerRequest(request)) throw new Error('신청 대상이 변경되었습니다.');
const fileError = getPortalPartnerFileError(file);
if(fileError) throw new Error(fileError);

const coopId = request.coop;
const profileId = request.member;
if (!coopId || !profileId) {
throw new Error('파트너 로고 업로드 경로를 만들 수 없습니다. 다시 로그인 후 시도해주세요.');
}

const rawExt = String(file.name || '').split('.').pop() || 'png';
const safeExt = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'png';
await Promise.all([portalFeatureAssets.load('photoInput'),portalFeatureAssets.load('fileRetry')]);
if (!currentPortalPartnerRequest(request)) throw new Error('신청 대상이 변경되었습니다.');
file = await window.CoopPhotoInput.clean(file);
if (!currentPortalPartnerRequest(request)) throw new Error('신청 대상이 변경되었습니다.');
const current=()=>currentPortalPartnerRequest(request);
const receipt=await CoopFileRetry.begin(_supabase,['partner-logo',coopId,profileId,request.memberId],file,current);
if(!current())throw Error('신청 대상이 변경되었습니다.');
const fileName=`partners/${coopId}/${profileId}/${receipt.at}_${receipt.id}.${safeExt}`;
const bucket=_supabase.storage.from('assets');
const url=bucket.getPublicUrl(fileName).data.publicUrl;
if(receipt.resumed){
    // Only this freshly constructed public asset URL, never a URL from a form.
    const read=async source=>{
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
        try {
            const res=await fetch(source,{signal:controller.signal,cache:'no-store',redirect:'error',credentials:'omit'});
            if(!res.ok){
                const info=await res.json().catch(()=>({}));
                throw Object.assign(Error('사진 확인 실패'),{status:res.status,code:info.error||info.code||info.message});
            }
            return await res.blob();
        } finally {clearTimeout(timer);}
    };
    if(await receipt.received(()=>read(url))){
        const variant=await window.CoopDisplayImages?.prepare(file).catch(()=>null);
        if(variant&&current()){
            const display=bucket.getPublicUrl(fileName+'.screen.webp').data.publicUrl;
            if(await CoopFileRetry.received(()=>read(display),variant,current))return {url:display,receipt};
        }
        return {url,receipt};
    }
}
if(!current())throw Error('신청 대상이 변경되었습니다.');
if(window.CoopDisplayImages)return {url:await window.CoopDisplayImages.upload(_supabase,file,fileName),receipt};
const {data,error}=await bucket.upload(fileName,file,{cacheControl:'3600',upsert:false});
if(error||data?.path!==fileName)throw error||Error('로고 저장 결과를 확인하지 못했습니다.');
return {url,receipt};
}

// 2. 파트너 신청 제출 (상태 체크 + 이미지 업로드 + RPC 호출)
async function submitPartnerApplication() {
const request = capturePortalPartnerRequest();
if (!request) return;
// [1] 권한 체크: '정상' 상태가 아니면 신청 차단 (B안 적용)
const myStatus = curMem.status || '';
if (myStatus !== '정상' && myStatus !== 'active') {
return showModal(`🚫 신청 불가\n\n현재 회원님의 상태는 '${myStatus}'입니다.\n출자금 납입 및 관리자 승인이 완료된\n'정상' 조합원만 파트너 신청이 가능합니다.`);
}

// [2] 입력값 확인
const values = new Map(request.snapshot.values);
const name = values.get('ptName').trim(),desc = values.get('ptDesc').trim(),link = values.get('ptLink').trim();
let logoUrl = values.get('ptLogoUrl'),receipt;

if(!name || !desc) return showModal('단체명과 소개를 입력해주세요.');

showPortalPartnerConfirmation(request, async () => {
if (!currentPortalPartnerRequest(request) || portalPartnerWritePending) return;
portalPartnerWritePending = true;renderPortalPartnerState(request.state);
showLoading(true, '처리 중...');
let failureStage = 'rpc_call';
let attempted = false;

try {
// [3] 파일 업로드 (새 파일이 있는 경우만)
if(request.snapshot.file) {
failureStage = 'logo_upload';
attempted = true;
const photo = await preparePortalPartnerPhoto(request);
if(photo.pending) return;
if(photo.error) throw photo.error;
logoUrl = photo.url;receipt=photo.receipt;
}
if (!currentPortalPartnerRequest(request)) return;

// [4] RPC 호출 (DB 저장)
// p_target_member_id에 현재 보고 있는 프로필(curMem.member_id) 전달
failureStage = 'rpc_call';
attempted = true;
const submitted = {values:[['ptName',name],['ptDesc',desc],['ptLink',link],['ptLogoUrl',logoUrl]],file:null};
if(receipt?.resumed&&unchangedPartnerRequest(request.state,submitted)){
    receipt.finish();
    request.state.photoTasks?.delete(request.snapshot.file);
    request.state.file=null;applyPortalPartnerSnapshot(submitted);
    return;
}
const check = {submitted,file:request.snapshot.file,pending:true,receipt};
// Let the original request settle once. Release the page sooner than the
// transport deadline without authorizing a second write on a stale read.
const response = ERPWriteResult.send(() => _supabase.rpc('request_partner_change', {
p_target_member_id: request.memberId,
p_name: name,
p_description: desc,
p_link_url: link,
p_logo_url: logoUrl
}),60000).then(outcome=>{
    check.pending = false;
    if(outcome.state === 'acknowledged' && outcome.data?.success === true && request.state.owner === portalApplicationOwner())
        void notifyPartnerRequestAdmins(request.memberId);
    return outcome;
});
let timer,outcome;
try { outcome = await Promise.race([response,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]); }
finally { clearTimeout(timer); }
const state = request.state;
if (!currentPortalPartnerState(state)) return;
const accepted = () => {
receipt?.finish();
const current = portalPartnerSnapshot();
state.baseline = submitted;state.loaded = true;state.awaiting = true;state.status = '공개 승인 대기 중 (수정 가능)';
// Clear only the warning that preceded this request, not a newer photo choice.
if ((state.fileChoiceRevision || 0) === request.fileChoiceRevision) state.fileError = '';
if(samePortalPartnerSnapshot(current,request.snapshot)) {
state.current = submitted;state.file = null;applyPortalPartnerSnapshot(submitted);
state.photoTasks?.delete(request.snapshot.file);
} else if (check.file && current.file === check.file) {
    // Text can change while the original acknowledgement is delayed.
    state.file=null;restorePortalPartnerFileInput(null);
    state.photoTasks?.delete(check.file);
    document.getElementById('ptLogoUrl').value=logoUrl;
}
retainPortalPartnerDraft();
};
if (outcome?.state==='rejected' || outcome?.state==='not_sent') throw outcome.error || new Error('신청을 제출하지 못했습니다.');
const result = outcome?.data;
if (outcome?.state!=='acknowledged' || typeof result?.success!=='boolean') {
    state.checkWrite=check;
    if (!outcome) void response.then(async late=>{
        if(late.state!=='acknowledged'||late.data?.success!==true) return;
        if(state.pending) await state.pending;
        if(!currentPortalPartnerState(state)||state.checkWrite!==check) return;
        state.checkWrite=null;state.readError=false;
        accepted();renderPortalPartnerState(state);
    });
    return;
}
if (result.success) { accepted();showModal(result.message); }
else showModal('오류: ' + result.message);

} catch (e) {
CoopSafeLog.error("[membermanage] operation failed", e);
if(attempted) logPartnerRequestClientFailure(request.memberId, failureStage, e).catch((logError) => {
CoopSafeLog.warn("[partner-request] client failure log skipped:", logError?.message || logError);
});
// A superseded photo preparation must not interrupt the member's newer input.
const currentPhotoFeedback = currentPortalPartnerRequest(request)
    && (request.state.feedbackRevision || 0) === request.feedbackRevision;
if(currentPortalPartnerState(request.state) && (failureStage !== 'logo_upload' || currentPhotoFeedback))
    showModal('처리 중 오류가 발생했습니다.\n' + getPartnerApplicationErrorMessage(e));
} finally {
portalPartnerWritePending = false;
if(currentPortalPartnerState(request.state)) { showLoading(false);retainPortalPartnerDraft();renderPortalPartnerState(request.state); }
}
});
}
// [뱃지 스크롤 버튼 동작]
function scrollBadges(amount) {
const container = document.getElementById('badgeContainer');
if(container) {
container.scrollLeft += amount;
}
}
// [수정] 사업자번호 핸들러 (CSS 충돌 해결: classList 제어 + 실시간 검증)
function handleBizNoInput(target) {
const errBox = document.getElementById('bizNoError');
errBox.style.removeProperty('display');

// 1. [UX] 입력하는 순간 에러 메시지 무조건 숨김 (hidden 클래스 추가)
errBox.classList.add('hidden');

// 2. 포맷팅 (000-00-00000)
let raw = target.value.replace(/[^0-9]/g, '');
let formatted = raw;
if(raw.length >= 4 && raw.length < 6) {
formatted = raw.substr(0, 3) + '-' + raw.substr(3);
} else if(raw.length >= 6) {
formatted = raw.substr(0, 3) + '-' + raw.substr(3, 2) + '-' + raw.substr(5);
}
target.value = formatted;

// 3. [검증] 길이가 10자리가 되었을 때만 검사
if (raw.length === 10) {
if (!checkBizID(raw)) {
// 유효하지 않으면 hidden 클래스 제거 -> 빨간 글씨 노출
errBox.classList.remove('hidden');
}
}
}

// [수정] 법인번호 핸들러 (CSS 충돌 해결 + 공식 알고리즘 적용)
function handleCorpNoInput(target) {
const errBox = document.getElementById('corpNoError');
const raw = target.value.replace(/-/g, '');
errBox.style.removeProperty('display');
errBox.classList.toggle('hidden', /^\d{0,12}$/.test(raw) || (/^\d{13}$/.test(raw) && checkCorpID(raw)));
}

// [기존 유지] 국세청 사업자번호 검증 알고리즘
function checkBizID(bizID) {
const checkID = [1, 3, 7, 1, 3, 7, 1, 3, 5];
let i, chkSum = 0, c2, remander;
bizID = bizID.replace(/-/gi,'');
if(bizID.length !== 10) return false;
for (i = 0; i <= 7; i++) chkSum += checkID[i] * bizID.charAt(i);
c2 = "0" + (checkID[8] * bizID.charAt(8));
c2 = c2.substring(c2.length - 2, c2.length);
chkSum += Math.floor(c2.charAt(0)) + Math.floor(c2.charAt(1));
remander = (10 - (chkSum % 10)) % 10 ;
return Math.floor(bizID.charAt(9)) === remander;
}

// [신규] 법인등록번호 검증 알고리즘 (대한민국 표준)
function checkCorpID(corpID) {
const raw = corpID.replace(/-/g, '');
if (raw.length !== 13) return false;

let sum = 0;
// 가중치: 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2
const weights = [1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2];

for (let i = 0; i < 12; i++) {
sum += parseInt(raw.charAt(i)) * weights[i];
}

const remainder = sum % 10;
const checkDigit = (10 - remainder) % 10;

// 마지막 13번째 자리와 계산된 검증비트 비교
return checkDigit === parseInt(raw.charAt(12));
}

// [신규] 수정 모달 열기
function openModifyModal(appId, type, currentAmount) {
if (!canEditContributionRequest(type)) return;
if (portalApplicationWritePending || window.__memberAppLocks?.modifyApplication || !currentPortalApplicationState()) return;
const modal = document.getElementById('modifyAppModal');
retainPortalModifyDraft();
const owner = portalApplicationOwner(), member = String(curMem.id), id = String(appId), appType = String(type);
const key = JSON.stringify([owner,member,id,appType]), baseline = String(currentAmount ?? '');
portalModifyEditor = {owner,member,id,type:appType,key,baseline,application:portalApplicationState,generation:portalApplicationGeneration,returnFocus:document.activeElement};
++portalModifyRevision;
document.getElementById('modTitle').textContent = '신청 내용 수정';
document.getElementById('modNotice').textContent = "아직 '검토중'인 내역만 수정 가능합니다.";
document.getElementById('modAmount').readOnly = false;
document.getElementById('modSubmit').classList.remove('hidden');
document.getElementById('modDiscard').classList.add('hidden');
document.getElementById('modClose').textContent = '취소';

// 값 세팅
document.getElementById('modAppId').value = appId;
document.getElementById('modAppType').value = type;
const input = document.getElementById('modAmount'), draft = portalModifyDrafts.get(key);
input.value = draft?.amount ?? baseline;
if (draft?.error) input.setCustomValidity(draft.error);
window.ERPNumberInput?.refresh(modal);
retainPortalModifyDraft();
document.getElementById('modLimitMsg').classList.add('hidden');

// UI 세팅
const label = document.getElementById('modLabelAmount');
if(type === 'reduction') label.innerText = "변경할 환급 요청액 (감자)";
else label.innerText = "변경할 출자 금액";

modal.style.display = 'flex';
renderPortalModifyWrite(portalModifyEditor);
document.getElementById('modAmount').focus({preventScroll:true});
}

function closeModifyModal() {
if (portalApplicationWritePending && window.__memberAppLocks?.modifyApplication) return;
const focus = portalModifyEditor?.returnFocus;
invalidatePortalModifyEditor();
if (focus?.isConnected && !focus.disabled && !document.hidden && !window.frameElement?.hidden) focus.focus({preventScroll:true});
}

function portalModifyRecovery(state) {
return window.ERPRecoverableWrite.create({
    key:'coop.portal.application-edit.v1:'+JSON.stringify([state.owner,state.member]),
    valid:entry=>/^[1-9][0-9]*$/.test(entry.application||''),
    verify:(entry,data)=>data?.verified===true&&data.decision==='modify'&&String(data.application_id)===entry.application&&data.request_id===entry.request
});
}
function renderPortalModifyWrite(state, message) {
if(!currentPortalModifyEditor(state))return;
const pending=portalModifyRecovery(state).read();
const button=document.getElementById('modSubmit');
button.textContent=pending.entry?'수정 결과 확인':'수정 완료';
button.disabled=pending.blocked;
document.getElementById('modWriteStatus').textContent=message??(pending.entry?'이전 수정 요청의 결과를 먼저 확인해 주세요.':pending.blocked?'수정 결과를 안전하게 확인할 수 없습니다.':'');
}
async function runPortalModifyWrite(state, current, amount) {
if(portalApplicationWritePending||window.__memberAppLocks.modifyApplication||!current())return;
const recovery=portalModifyRecovery(state);
const pending=recovery.read().entry;
const id=state.id;
const sameProfile=()=>state.owner===portalApplicationOwner()&&state.member===String(curMem?.id||'');
const rpc=(operation,entry)=>_supabase.rpc('erp_member_application_write',{
    p_operation:operation,p_coop:JSON.parse(state.owner)[1],p_application:entry.application,p_decision:'modify',
    p_request:entry.request,p_payload:operation==='commit'?{member:state.member,amount:String(amount),
        expected_amount:String(state.baseline),expected_type:state.type}:{}
});
window.__memberAppLocks.modifyApplication=true;
portalApplicationWritePending=true;
const controls=Array.from(document.querySelectorAll('#modifyAppModal input,#modifyAppModal button'));
const disabled=controls.map(node=>node.disabled);
controls.forEach(node=>{node.disabled=true;});
document.getElementById('modWriteStatus').textContent=pending?'수정 결과를 확인하고 있습니다…':'수정 중…';
let reload=false,message='';
try{
    const confirm=()=>recovery.confirm(sameProfile,entry=>rpc('result',entry));
    let result=pending?await confirm():await recovery.start({application:id},current,entry=>rpc('commit',entry));
    const firstError=result.error;
    if(!pending&&['processing','unknown','blocked'].includes(result.state)&&sameProfile()&&recovery.read().entry)result=await confirm();
    if(!sameProfile())return;
    if(result.state==='saved'){
        const appliedId=result.entry.application;
        notifyMemberApplicationAdmins(appliedId,'application_modified').catch(notifyError=>{
            CoopSafeLog.warn('[member-request-alert] application modification admin telegram skipped:',notifyError?.message||notifyError);
        });
        if(appliedId===id&&current()){
            state.baseline=String(result.data.amount);
            if(portalApplicationFieldValue(document.getElementById('modAmount'))===state.baseline){
                portalModifyDrafts.delete(state.key);
                invalidatePortalModifyEditor(false);
                showModal('수정했습니다.');
                reload=true;
            }else message='이전 수정은 완료됐습니다. 지금 입력한 금액은 아직 저장하지 않았습니다.';
        }else{
            message='이전 신청 수정이 완료됐습니다.';
            reload=!current();
        }
    }else if(result.state==='not_received'){
        const stale=String(firstError?.message||'').includes('MEMBER_APPLICATION_CONFIRMATION_STALE');
        if(stale||result.data.application_status!=='pending'){
            if(current()){
                invalidatePortalModifyEditor();
                showModal(stale?'신청 내용이 바뀌었습니다. 최신 금액을 확인한 뒤 수정해 주세요.':'이미 처리된 신청입니다. 최신 목록을 확인해 주세요.');
            }
            reload=true;
        }else message=firstError?(CoopMemberCapital.errorMessage(firstError)||firstError.hint||'수정하지 못했습니다.')
            :'수정 요청이 접수되지 않았습니다. 내용을 확인한 뒤 다시 수정해 주세요.';
    }else if(result.state==='not_sent')message='수정 요청을 보내지 못했습니다. 다시 시도해 주세요.';
    else message='수정 요청을 다시 보내지 않고 결과를 먼저 확인해 주세요.';
}finally{
    portalApplicationWritePending=false;
    window.__memberAppLocks.modifyApplication=false;
    if(sameProfile()){
        controls.forEach((node,index)=>{node.disabled=disabled[index];});
        if(currentPortalModifyEditor(state)){retainPortalModifyDraft();renderPortalModifyWrite(state,message);}
        if(reload)void reloadDashboard();
    }
}
}

// 수정 응답을 받지 못하면 같은 요청의 결과만 먼저 확인한다.
async function submitModifyApp() {
const state = portalModifyEditor;
if (portalApplicationWritePending || window.__memberAppLocks.modifyApplication || !currentPortalModifyEditor(state)) return;
const snapshot = JSON.stringify(portalModifySnapshot()), revision = ++portalModifyRevision;
const input = document.getElementById('modAmount');
const saved=portalModifyRecovery(state).read();
const current = () => currentPortalModifyEditor(state) && revision === portalModifyRevision
    && snapshot === JSON.stringify(portalModifySnapshot()) && (saved.entry || input.validity.valid);
if(saved.blocked)return renderPortalModifyWrite(state);
if(saved.entry)return runPortalModifyWrite(state,current);
const type = state.type;
if (!input.reportValidity()) return;
const newAmount = portalContributionAmount(input);
if(!Number.isSafeInteger(newAmount) || newAmount <= 0) return showModal('금액을 올바르게 입력해주세요.');
if (type === 'extra' || type === 'rejoin' || type === 'reduction') {
let rules;
try { rules = await window.ERPReadDeadline.run(()=>loadMemberCapitalRules()); }
catch (_) { if(current()) showModal('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.'); return; }
if (!current()) return;
if (!CoopMemberCapital.valid(newAmount, rules, type === 'rejoin'))
    return showModal(type === 'rejoin' ? CoopMemberCapital.guidance(rules) : `${rules.unit.toLocaleString()}원 단위로 입력해주세요.`);
const totalCap = Number(curMem.total_capital || 0);
if (type === 'reduction') {
    if (totalCap - newAmount < rules.minimum) return showModal(`잔액 ${rules.minimum.toLocaleString()}원 이상 유지해야 합니다.
(현재: ${totalCap.toLocaleString()}원)`);
} else {
    const existing = Math.max(totalCap,0);
    if (!CoopMemberCapital.withinLimit(newAmount,rules,existing)) return showModal(CoopMemberCapital.limitWarning(rules,existing,true));
}
}

showConfirmModal('신청 내용을 수정하시겠습니까?',()=>void runPortalModifyWrite(state,current,newAmount));
} // End of submitModifyApp

// [수정된 버전] 선거 시스템 이동 함수
// [수정] 선거 시스템 이동 함수 (서버 검증 추가)
let pendingVoteEntry = null;
async function goToVoteSystem() {
if (!isCoopRuntimeModuleEnabled('vote')) {
showModal("현재 조합에서 선거/투표 모듈 사용이 중지되었습니다.");
return;
}

const client = (typeof _supabase !== 'undefined') ? _supabase : window._client;

if (!client) {
showModal("시스템 로딩 중입니다. 잠시 후 다시 시도해주세요.");
return;
}

const revision = portalProfileLoadRevision, actor = curAuth?.id, member = curMem?.id;
const owner = portalApplicationOwner(), target = quickVoteActionUrl || 'vote/vote_login.html';
if (pendingVoteEntry?.revision === revision) return;
const entry = pendingVoteEntry = {revision};
const current = () => pendingVoteEntry === entry && portalProfileLoadRevision === revision
    && owner === portalApplicationOwner() && actor === curAuth?.id && member === curMem?.id
    && target === (quickVoteActionUrl || 'vote/vote_login.html') && isCoopRuntimeModuleEnabled('vote');
const failed = () => showModal('로그인 상태를 확인하지 못했습니다. 다시 시도해 주세요.');
try {
let result;
try { result = await client.auth.getUser(); }
catch { if (current()) failed(); return; }
if (!current()) return;
const { data, error } = result || {};
if (error?.name === 'AuthSessionMissingError' || [401,403].includes(error?.status)) {
showModal("보안을 위해 다시 로그인이 필요합니다.");
await signOutSilently(client);
location.reload();
return;
}
if (error || !actor || data?.user?.id !== actor) { failed(); return; }
window.location.href = target;
} finally {
if (pendingVoteEntry === entry) pendingVoteEntry = null;
}
}

function goToMinutesSign() {
if (!isCoopRuntimeModuleEnabled('signature')) {
showModal("현재 조합에서 전자서명 모듈 사용이 중지되었습니다.");
return;
}
window.location.href = CoopRoutes.signature({mode: 'member'});
}

// [기존 유지/확인] 취소 기능
// 기존 코드에 cancelApp 함수가 있었는데, 로직은 그대로 쓰셔도 됩니다.
// 다만 status='cancelled'로 업데이트하는지 확인하세요.

async function openDocumentBox(tab = 'ALL', noticeId = null, { full = false } = {}) {
if (!isCoopRuntimeModuleEnabled('documents') && !isCoopRuntimeModuleEnabled('site_admin')) {
showModal("현재 조합에서 문서함 모듈 사용이 중지되었습니다.");
return;
}
const selectedTab = tab === 'ANNOUNCEMENTS' || !isCoopRuntimeModuleEnabled('documents') ? 'ANNOUNCEMENTS' : undefined;
if (!full && window.MemberPortalPurposeController?.openInlineDocuments?.(document.activeElement, {tab: selectedTab, noticeId})) return;
const href = noticeId == null
  ? CoopRoutes.document({mode: 'direct', tab: selectedTab})
  : CoopRoutes.document({kind: 'notice', id: noticeId, mode: 'direct'});
if (!href) return;
// The full reader confirms its own successful load, including demo and managed profiles.
window.location.href = href;
}
