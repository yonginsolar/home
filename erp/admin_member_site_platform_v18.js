/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* Homepage-only functions; shared state and server gates stay in admin_member_core.js. */
(function (root) {
    if (root.AdminMemberSite?.version === '20261231-activity-photo-1') return;
const activityDrafts=new Map();
let activityActiveDraft=null,activityDraftTemplate=null,activityDraftEpoch=0,activityEditRevision=0,activitySaveIntentEpoch=0;
function captureActivitySaveIntent() {
const context={runtime:g_adminMemberRuntime,owner:siteModalOwner(),draft:activityActiveDraft,epoch:activityDraftEpoch,
modal:document.getElementById('activityModal'),id:document.getElementById('activity-id')?.value,area:'activities'};
const intent=activitySaveIntentEpoch;
// Preview flush may apply edits, but must never transfer a click to another
// draft, a reopened editor or a menu/identity that returned in the meantime.
return ()=>!!context.owner&&context.draft?.owner===context.owner&&intent===activitySaveIntentEpoch
&&isActivityContextCurrent(context)&&context.modal?.classList.contains('show')
&&document.getElementById('tab-site')?.classList.contains('active')
&&!g_activityModalOpening&&!isSavingActivity&&!activitySourceRead;
}
function captureActivityDraft() {
const draft=activityActiveDraft;
if(!draft||draft.owner!==siteModalOwner())return false;
Object.assign(draft,{bridge:g_activityEditorBridge,gallery:activityGalleryItems,urls:activityGalleryObjectUrls,
baseline:g_activityDraftBaseline,originalBody:g_activityOriginalBody,editorHtml:g_activityEditorLoadedHtml,
dateEdited:g_activityDateUserEdited,events:activityParticipationEvents,
styles:document.getElementById('site-text-styles-activities')?.value||'{}',snapshot:getActivityDraftSnapshot()});
const dirty=!!draft.baseline&&draft.snapshot!==draft.baseline;
if(dirty||siteEditorSafety().status(draft))activityDrafts.set(draft.key,draft);else activityDrafts.delete(draft.key);
return dirty;
}
function mountActivityDraft(id,sourceKey='') {
const modal=document.getElementById('activityModal'),body=modal.querySelector('.modal-body'),owner=siteModalOwner();
if(!owner)return null;
if(!activityDraftTemplate){activityDraftTemplate=body.cloneNode(true);activityDraftTemplate.querySelectorAll('.home-field-help,.coop-workflow-help').forEach(button=>button.remove());}
captureActivityDraft();
// Private drafts stay in this document, never in browser storage or another identity.
for(const [key,draft]of activityDrafts)if(draft.owner!==owner){
for(const url of draft.urls||[])try{URL.revokeObjectURL(url);}catch(_){}
draft.bridge?.getEditor?.()?.destroy?.();activityDrafts.delete(key);
}
const key=JSON.stringify([owner,String(id||sourceKey||'')]),cached=activityDrafts.get(key);
const draft=cached||(activityActiveDraft?.key===key?activityActiveDraft:{key,owner,targetId:String(id||''),body:activityActiveDraft?activityDraftTemplate.cloneNode(true):body});
if(draft.body!==body)body.replaceWith(draft.body);
activityActiveDraft=draft;activityDraftEpoch++;activityEditRevision++;
modal.dataset.activityEditScope=crypto.randomUUID();
g_activityEditorBridge=draft.bridge||null;activityGalleryItems=draft.gallery||[];activityGalleryObjectUrls=draft.urls||[];
g_activityDraftBaseline=draft.baseline||'';g_activityOriginalBody=draft.originalBody||'';g_activityEditorLoadedHtml=draft.editorHtml||'';
g_activityDateUserEdited=!!draft.dateEdited;activityParticipationEvents=draft.events||[];
const styles=document.getElementById('site-text-styles-activities');if(styles)styles.value=draft.styles||'{}';
return {draft,cached:!!cached};
}
function hasPendingActivityDrafts() {
captureActivityDraft();
return isSavingActivity||Array.from(activityDrafts.values()).some(draft=>draft.owner===siteModalOwner());
}
function discardActivityDraft() {
if(siteEditorSafety().status(activityActiveDraft))return myAlert('기존 저장 결과를 먼저 확인해 주세요.','warning');
if(isSavingActivity||activitySourceRead||!canAccessAdminMemberTab('site')||root.frameElement?.hidden
||!document.getElementById('activityModal')?.classList.contains('show')||!captureActivityDraft())return;
const draft=activityActiveDraft,owner=siteModalOwner(),epoch=activityDraftEpoch,revision=activityEditRevision,snapshot=getActivityDraftSnapshot();
myConfirm('이 초안을 버릴까요?',()=>{
if(activityActiveDraft!==draft||owner!==siteModalOwner()||epoch!==activityDraftEpoch||revision!==activityEditRevision
||snapshot!==getActivityDraftSnapshot()||isSavingActivity||activitySourceRead||!canAccessAdminMemberTab('site')
||root.frameElement?.hidden||root.CoopHomeVisualEditor?.current()!=='activities'
||!document.getElementById('activityModal')?.classList.contains('show'))return;
activityDrafts.delete(draft.key);g_activityDraftBaseline='';draft.baseline='';
activityDraftEpoch++;g_activityAllowClose=true;
bootstrap.Modal.getOrCreateInstance(document.getElementById('activityModal')).hide();
for(const url of activityGalleryObjectUrls)try{URL.revokeObjectURL(url);}catch(_){}
activityGalleryObjectUrls=[];activityGalleryItems=[];
draft.bridge?.getEditor?.()?.destroy?.();g_activityEditorBridge=null;activityActiveDraft=null;
const body=document.getElementById('activityModal').querySelector('.modal-body');body.replaceWith(activityDraftTemplate.cloneNode(true));
const styles=document.getElementById('site-text-styles-activities');if(styles)styles.value='{}';
updateActivitySaveLabel();
});
}
let aboutSettingsRead=null,aboutSettingsReadMessage='',aboutDesignEditor=null;
let activityPhotoRenderRevision=0;
let activitySourceRead=null;
let activityModalRead=null;
let activityListRead=null, activityListOwner='';
let faqModalRead=null, faqReadGuardBound=false;
let faqListRead=null, faqActiveDraft=null;
const faqDrafts=new Map(); // Screen memory only; never persist FAQ business data in browser storage.
const faqDeleteContexts=new WeakSet();
let faqNewDraftSequence=0;
let faqDiscardConfirmation=null;
let homeSettingsBaseline=null,aboutSettingsBaseline=null;
let homepageSaveSafety=null;
// These two editors retain their original controls/File nodes in page memory.
const siteModalDraftStores=new Map(),siteModalFileIds=new WeakMap();
let siteModalFileSequence=0;
function activityFileId(file){
 if(!siteModalFileIds.has(file))siteModalFileIds.set(file,++siteModalFileSequence);
 return siteModalFileIds.get(file);
}
function siteModalOwner() {
const actor=typeof adminCertificateAuthId==='string'?adminCertificateAuthId:'';
return actor&&g_adminMemberRuntime?.coop_id?JSON.stringify([actor,g_adminMemberRuntime.coop_id]):'';
}
function siteEditorSafety() {
  return homepageSaveSafety ||= root.CoopHomepageSaveSafety.create({
    client:_supabase,
    scope:()=>canAccessAdminMemberTab('site')?siteModalOwner():''
  });
}
function siteWriteLabel(key) {
  return {verify:'저장 결과 확인',retry:'같은 요청 다시 저장'}[siteEditorSafety().status(key)]||'';
}
function siteWriteBlocked(result) {
  if(!['changed','missing'].includes(result?.status))return false;
  const visibility=typeof result.is_public==='boolean'?(result.is_public?' 현재 공개 중입니다.':' 현재 비공개입니다.'):'';
  myAlert(result.status==='missing'?'다른 탭에서 삭제한 항목입니다. 다시 등록하지 않았으며 작성 내용은 남겨 두었습니다.':
    '다른 탭에서 먼저 수정했습니다.'+visibility+' 이 입력은 그대로입니다. 목록에서 최신 항목을 확인해 주세요.','warning');
  return true;
}
function siteModalScopeCurrent(context) {
const pane=document.getElementById('tab-site');
return !!context.owner&&context.owner===siteModalOwner()&&context.runtime===g_adminMemberRuntime
&&canAccessAdminMemberTab('site')&&!root.frameElement?.hidden
&&(!pane||pane.classList.contains('active')&&!pane.hidden)
&&context.area===root.CoopHomeVisualEditor?.current();
}
function siteModalSnapshot(body) {
return JSON.stringify(Array.from(body.querySelectorAll('input,textarea,select')).map(el=>[el.id,el.type==='file'
?Array.from(el.files||[]).map(file=>{if(!siteModalFileIds.has(file))siteModalFileIds.set(file,++siteModalFileSequence);return siteModalFileIds.get(file);})
:el.type==='checkbox'||el.type==='radio'?el.checked:el.value]));
}
function captureSiteModalDraft(store) {
const draft=store.active;if(!draft)return false;
const dirty=!!draft.managedJob||draft.needsReview===true||draft.baseline!==null&&siteModalSnapshot(draft.body)!==draft.baseline;
if(dirty||siteEditorSafety().status(draft))store.drafts.set(draft.key,draft);else store.drafts.delete(draft.key);
const badge=store.modal.querySelector('[data-site-modal-dirty]');if(badge)badge.hidden=!dirty;
return dirty;
}
function cancelSiteModalRead(store) {
const read=store.pending;if(!read)return;
read.controller.abort();window.clearTimeout(read.timer);store.pending=null;
if(store.kind==='partner')g_partnerModalOpening=false;
}
function getSiteModalDraftStore(kind) {
if(siteModalDraftStores.has(kind))return siteModalDraftStores.get(kind);
const modal=document.getElementById(kind==='history'?'historyModal':'partnerModal');
const store={kind,modal,template:modal.querySelector('.modal-body').cloneNode(true),drafts:new Map(),active:null,pending:null};
siteModalDraftStores.set(kind,store);bindSiteMutationModal(modal);
const heading=modal.querySelector('.modal-header h5');
const badge=document.createElement('span');badge.dataset.siteModalDirty='';badge.className='badge bg-warning text-dark ms-2';badge.textContent='작성 중';badge.hidden=true;
heading.after(badge);
for(const name of ['input','change'])modal.addEventListener(name,()=>captureSiteModalDraft(store));
modal.addEventListener('hidden.bs.modal',()=>{captureSiteModalDraft(store);});
window.addEventListener('beforeunload',event=>{
captureSiteModalDraft(store);
if(Array.from(store.drafts.values()).some(draft=>draft.owner===siteModalOwner()&&siteModalSnapshot(draft.body)!==draft.baseline)){
event.preventDefault();event.returnValue='';}
});
const cancelStale=()=>{if(store.pending&&!isSiteModalReadCurrent(store.pending))cancelSiteModalRead(store);};
for(const name of ['shown.bs.tab','hidden.bs.tab'])document.addEventListener(name,cancelStale);
if(root.frameElement)new MutationObserver(cancelStale).observe(root.frameElement,{attributes:true,attributeFilter:['hidden']});
window.addEventListener('pagehide',()=>cancelSiteModalRead(store));
return store;
}
function isSiteModalReadCurrent(read) {
return read.store.pending===read&&!read.controller.signal.aborted&&siteModalScopeCurrent(read)
&&(!read.prior||siteModalSnapshot(read.prior.body)===read.snapshot);
}
function beginSiteModalOpen(kind,id) {
const context={owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:root.CoopHomeVisualEditor?.current()};
if(!siteModalScopeCurrent(context))return null;
const store=getSiteModalDraftStore(kind);
if(store.pending||store.modal.dataset.siteBusy==='1'||store.modal.classList.contains('show')||store.modal.style.display==='block')return null;
captureSiteModalDraft(store);
const key=JSON.stringify([context.owner,String(id||'')]);
const read={...context,store,key,targetId:String(id||''),cached:store.drafts.get(key),prior:store.active,
snapshot:store.active?siteModalSnapshot(store.active.body):'',controller:new AbortController()};
store.pending=read;if(kind==='partner')g_partnerModalOpening=true;
read.timer=window.setTimeout(()=>{const current=isSiteModalReadCurrent(read);if(store.pending!==read)return;cancelSiteModalRead(store);if(current)myAlert('조회가 지연되었습니다. 다시 눌러 주세요.','warning');},15000);
return read;
}
function mountSiteModalDraft(read) {
if(!isSiteModalReadCurrent(read))return false;
const {store}=read;captureSiteModalDraft(store);
if(store.kind==='partner'){clearTimeout(g_partnerBadgeSyncTimer);g_partnerBadgePreviewRequestSeq++;}
const draft=read.cached||{key:read.key,owner:read.owner,targetId:read.targetId,body:store.template.cloneNode(true),baseline:null};
const previous=store.modal.querySelector('.modal-body');if(previous!==draft.body)previous.replaceWith(draft.body);
store.active=draft;read.prior=draft;read.snapshot=siteModalSnapshot(draft.body);
if(read.cached)store.modal.querySelector('.modal-header h5').innerHTML=draft.heading;
return true;
}
function showSiteModalDraft(read) {
if(!isSiteModalReadCurrent(read))return false;
const {store}=read,draft=store.active;
draft.heading=store.modal.querySelector('.modal-header h5').innerHTML;
if(draft.baseline===null)draft.baseline=siteModalSnapshot(draft.body);
if(store.kind==='history'){
 const button=document.getElementById('site-history-save');if(button)button.textContent=siteWriteLabel(draft)||'저장';
}
captureSiteModalDraft(store);bootstrap.Modal.getOrCreateInstance(store.modal).show();return true;
}
function finishSiteModalRead(read) {
if(read.store.pending===read)cancelSiteModalRead(read.store);
}
function beginSiteModalSave(kind) {
const store=siteModalDraftStores.get(kind),draft=store?.active;
const context={store,draft,owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:root.CoopHomeVisualEditor?.current()};
if(!draft||draft.owner!==context.owner||store.pending||!siteModalScopeCurrent(context))return null;
if(draft.writeUncertain){myAlert('저장 결과를 확인하지 못했습니다. 목록을 확인해 주세요.','warning');return null;}
if(!captureSiteModalDraft(store)&&!siteEditorSafety().status(draft)&&!(kind==='partner'&&draft.reviewRow?.item?.has_request))return null;
context.snapshot=siteModalSnapshot(draft.body);return context;
}
function isSiteModalSaveCurrent(context) {
return context.store.active===context.draft&&siteModalScopeCurrent(context)
&&siteModalSnapshot(context.draft.body)===context.snapshot;
}
function acceptSiteModalSave(context) {
context.draft.baseline=context.snapshot;captureSiteModalDraft(context.store);
if(!context.draft.targetId&&siteModalSnapshot(context.draft.body)!==context.snapshot)context.draft.writeUncertain=true;
window.ErpWorkspaceResume?.checkpoint(context.store.modal);
}
async function readCurrentHomeSettings(runtime) {
 return window.ERPReadDeadline.run(async signal=>{
  if(g_adminMemberRuntime!==runtime||!canAccessAdminMemberTab('site'))throw Error('현재 홈페이지 관리 권한을 확인해 주세요.');
  const {data,error}=await window.ERPReadDeadline.initialRead(()=>_supabase.rpc('get_site_editor_home'),signal,
    ()=>g_adminMemberRuntime===runtime&&canAccessAdminMemberTab('site'));
  if(error)throw error;
  if(signal.aborted)throw Error('설정 조회 시간이 길어졌습니다. 작성 내용은 유지됩니다. 다시 시도해 주세요.');
  if(g_adminMemberRuntime!==runtime||!canAccessAdminMemberTab('site'))throw Error('현재 홈페이지 관리 권한을 확인해 주세요.');
  if(!data||typeof data!=='object'||Array.isArray(data)||(data.updated_at!=null&&typeof data.updated_at!=='string'))throw Error('저장된 설정을 확인하지 못했습니다. 작성 내용은 유지됩니다.');
  CoopSiteEditPatch.home(data);
  return data;
 });
}
function askSitePhotos(context,before,after){
 const current=()=>!!context.owner&&siteModalOwner()===context.owner&&context.runtime===g_adminMemberRuntime&&canAccessAdminMemberTab('site');
 if(current())return root.CoopDisplayImages?.askRemoval(_supabase,{before,after,coop:context.runtime.coop_id,current,forgetPhoto:siteEditorSafety().forgetPhoto});
}
function reviewPhotos(kind,values){
 return kind==='activity'?values?.photos:kind==='certification'?values?.p_image_url:null;
}
function uploadSiteEditorFile(file,folder,identity=file){
  return siteEditorSafety().upload(file,folder,identity);
}
async function resolveSiteEditorPatch(kind,edits,mine,fontRights,context,formCurrent,apply){
  const start=(changes,onResult)=>siteEditorSafety().start(kind,kind,null,null,
    {p_edits:changes,...(kind==='home'?{p_font_rights:fontRights===true}:{})},onResult);
  const current=()=>siteModalScopeCurrent(context);
  const canResume=r=>kind==='home'&&CoopSiteEditPatch.canResumeDeck(r.conflicts);
  const settled=async(result,changes)=>{
    if(!result.latest)return false;
    if(result.status==='saved'&&result.same_result!==false&&current()){
      const removed=changes.filter(e=>/image_url$/.test(e.path.at(-1))||
        e.path[0]==='slides'&&e.path.length===2||e.path[1]==='home_display_options').map(e=>e.before);
      await askSitePhotos(context,removed,result.latest);
    }
    return apply({result,edits:changes});
  };
  return start(edits,async result=>{
    if(result.status!=='conflict')return settled(result,edits);
    if(!current()||!Array.isArray(result.conflicts))return false;
    const review=CoopSiteEditPatch.reviewedEdits(edits,result.conflicts);
    const action=await CoopSiteEditPatch.review(result,mine,!!review,current,canResume(result));
    if(!action||!current()||!formCurrent())return false;
    if(action==='resume')return apply({resume:result.latest,edits});
    if(!review)return false;
    return start(review,async checked=>{
      if(checked.status!=='conflict')return settled(checked,review);
      if(current()&&await CoopSiteEditPatch.review(checked,mine,false,current,canResume(checked))==='resume'&&current()&&formCurrent()){
        return apply({resume:checked.latest,edits:review});
      }
      return false;
    });
  });
}
async function activityDisplayUrl(item,size='small') {
 if(item.kind==='file')return item.objectUrl||'';
 if(item.kind==='participation'){
  const path=String(item.storagePath||'');
  const {data,error}=await _supabase.storage.from('participation-files').createSignedUrl(CoopParticipationImages.path(path,size),600);
  if(error)throw error;return data?.signedUrl||'';
 }
 const raw=normalizeAdminHttpUrl(item.url||'');
 const display=CoopDisplayImages.display(raw,size);
 return display!==raw||/\.screen\.webp(?:\?|$)/.test(display)?display:'';
}
let activityViewerIntent=0;
async function openActivityPhotoPreview(item,trigger){
 const runtime=g_adminMemberRuntime;
 const source=getActivitySourceEventId(),items=activityGalleryItems;
 const intent=++activityViewerIntent,modal=document.getElementById('activityModal'),rows=g_siteActivities;
 const fromModal=modal?.contains(trigger);
 const current=()=>intent===activityViewerIntent&&g_adminMemberRuntime===runtime&&trigger?.isConnected
  &&(fromModal?modal.classList.contains('show')&&items===activityGalleryItems&&source===getActivitySourceEventId():rows===g_siteActivities)
  &&!root.frameElement?.hidden&&document.getElementById('tab-site')?.classList.contains('active')&&root.CoopHomeVisualEditor?.current()==='activities'&&canAccessAdminMemberTab('site');
 try{await root.AdminMemberAssets.ensureActivityPhotoViewer();}
 catch(_){if(current())myAlert('사진 확대 도구를 불러오지 못했습니다. 다시 눌러 주세요.','warning');return;}
 if(!current())return;
 CoopActivityPhotoViewer.open({trigger,caption:'활동 사진',isCurrent:current,
  display:()=>activityDisplayUrl(item,'large'),original:async()=>{
   if(item.kind==='file')return item.objectUrl||'';
   if(item.kind==='participation'){const {data,error}=await _supabase.storage.from('participation-files').createSignedUrl(item.storagePath,600);if(error)throw error;return data?.signedUrl||'';}
   return CoopDisplayImages.original(normalizeAdminHttpUrl(item.url||''));
  },onError:message=>myAlert(message,'error')});
}
function normalizeHistoryContentForCompare(value) {
    return String(value || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/li>/gi, '\n')
        .replace(/<li>/gi, '- ')
        .replace(/<ul[^>]*>/gi, '')
        .replace(/<\/ul>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\r/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{2,}/g, '\n')
        .trim();
}

function isHistoryRowMatched(saved, expected) {
    if (!saved) return false;
    const savedDate = String(saved.event_date || '').slice(0, 10);
    const expectedDate = String(expected.date || '').slice(0, 10);
    const savedTitle = String(saved.title || '').trim();
    const expectedTitle = String(expected.title || '').trim();
    const savedContent = normalizeHistoryContentForCompare(saved.content || '');
    const expectedContent = normalizeHistoryContentForCompare(expected.content || '');
    return savedDate === expectedDate && savedTitle === expectedTitle && savedContent === expectedContent;
}

function updateSiteHistoryContentCounter() {
    const content = document.getElementById('hist-content')?.value || '';
    const counter = document.getElementById('hist-content-count');
    if (!counter) return;
    counter.textContent = `${content.length}자`;
    counter.classList.toggle('text-warning', content.length > 120);
    counter.classList.toggle('fw-bold', content.length > 120);
}

async function openSiteHistoryModal(id) {
    const read=beginSiteModalOpen('history',id);if(!read)return;
    try {
    if(read.cached){if(!mountSiteModalDraft(read))return;currentHistoryEditId=read.targetId||null;showSiteModalDraft(read);return;}
    let data=null;
    if(read.targetId){
        const result=await scopeAdminTenant(_supabase.from('site_documents').select('*')).eq('id',read.targetId).single().abortSignal(read.controller.signal);
        if(!isSiteModalReadCurrent(read))return;
        if(result.error||!result.data)throw result.error||new Error('HISTORY_NOT_FOUND');
        data=result.data;
    }
    if(!mountSiteModalDraft(read))return;
    currentHistoryEditId = read.targetId || null;
    document.getElementById('hist-id').value = currentHistoryEditId || '';

    if (currentHistoryEditId) {
        if (data) {
            document.getElementById('hist-date').value = data.event_date;
            read.store.active.expectedAt=data.updated_at??null;
            document.getElementById('hist-title').value = data.title;

            // ★ [핵심] DB의 HTML 태그를 사람이 보기 편한 텍스트로 복원
            let rawText = data.content || '';
            rawText = rawText.replaceAll('<br>', '\n');      // 줄바꿈 복원
            rawText = rawText.replaceAll('<ul>', '');        // 리스트 태그 제거
            rawText = rawText.replaceAll('</ul>', '');
            rawText = rawText.replaceAll('<ul class="my-1">', '');
            rawText = rawText.replace(/<li>/g, '- ');        // <li>를 '- '로 변환
            rawText = rawText.replace(/<\/li>/g, '\n');      // </li>를 줄바꿈으로
            rawText = rawText.replace(/\n\s*\n/g, '\n');     // 중복 줄바꿈 제거

            document.getElementById('hist-content').value = rawText.trim();
            read.store.active.reviewBase={...siteReviewRow('history',data),p_content:rawText.trim()};
        }
    } else {
        // 신규 등록 시 초기화
        document.getElementById('hist-title').value = '';
        document.getElementById('hist-content').value = '';
        // 날짜는 오늘 날짜로 기본 세팅
        document.getElementById('hist-date').value = getAdminMemberKstDateString();
    }

    updateSiteHistoryContentCounter();
    read.snapshot=siteModalSnapshot(read.store.active.body);
    showSiteModalDraft(read);
    }catch(error){
        if(isSiteModalReadCurrent(read))myAlert('연혁을 불러오지 못했습니다. 다시 눌러 주세요.','error');
    }finally{finishSiteModalRead(read);}
}

async function saveSiteHistory() {
  if(isSavingSiteHistory)return;
  const context=beginSiteModalSave('history');if(!context)return;
  const {draft,store}=context,safety=siteEditorSafety(),recovering=!!safety.status(draft);
  const read=id=>document.getElementById(id)?.value||'';
  const payload={p_date:read('hist-date'),p_title:read('hist-title').trim(),p_content:read('hist-content')};
  if(!recovering&&!payload.p_date)return myAlert('날짜를 입력하세요.','warning');
  if(!recovering&&!payload.p_title)return myAlert('제목을 입력하세요.','warning');
  isSavingSiteHistory=true;
  const unlock=lockSiteMutationModal('historyModal','site-history-save','저장 중…');
  try{
    if(recovering){await safety.recover(draft);return;}
    await saveSiteReviewed(context,'history',draft.targetId,payload,async result=>{
      if(result.status==='changed'||result.status==='missing'){
        if(siteModalScopeCurrent(context))siteWriteBlocked(result);
        return false;
      }
      if(draft.owner!==siteModalOwner()||!result.item_id)return false;
      const unchanged=siteModalSnapshot(draft.body)===context.snapshot;
      // Only a fully accepted edit reaches this callback; partial saves keep their review draft.
      if(unchanged)draft.needsReview=false;
      const snapshot=JSON.parse(context.snapshot);
      const field=snapshot.find(x=>x[0]==='hist-id');if(field)field[1]=result.item_id;
      store.drafts.delete(draft.key);
      draft.targetId=result.item_id;draft.expectedAt=result.item_revision;
      draft.key=JSON.stringify([draft.owner,result.item_id]);
      draft.baseline=JSON.stringify(snapshot);
      const input=draft.body.querySelector('#hist-id');if(input)input.value=result.item_id;
      if(store.active===draft){
        currentHistoryEditId=result.item_id;
        captureSiteModalDraft(store);
        if(unchanged)root.ErpWorkspaceResume?.checkpoint?.(store.modal);
      }else if(!unchanged)store.drafts.set(draft.key,draft);
      if(!siteModalScopeCurrent(context))return true;
      if(unchanged&&store.active===draft)await closeSiteMutationModal('historyModal');
      if(siteModalScopeCurrent(context)){
        myAlert(unchanged?'저장했습니다.':'저장했습니다. 이후 편집한 내용은 남겨 두었습니다.');
        void Promise.resolve(fetchHistory()).catch(()=>{});
      }
      return true;
    });
  }catch(error){
    if(siteModalScopeCurrent(context))myAlert('연혁 저장: '+(error?.message||'다시 확인해 주세요.'),'warning');
  }finally{
    isSavingSiteHistory=false;unlock();
    const button=document.getElementById('site-history-save');
    if(button){button.textContent=siteWriteLabel(store.active)||'저장';button.disabled=!canAccessAdminMemberTab('site');}
    captureSiteModalDraft(store);
  }
}

const SECTION_REQUEST_TIMEOUT_MS=10000;
let sectionEditorOwner='', sectionSavedLayout=null, sectionSaveAttempt=null, sectionReadOwner='';
function syncSectionEditorOwner() {
const owner=canAccessAdminMemberTab('site')?siteModalOwner():'';
if(owner!==sectionEditorOwner){
  sectionEditorOwner=owner;sectionSavedLayout=null;sectionSaveAttempt=null;
  sectionReadOwner='';g_sectionLoadPromise=null;g_sectionSaving=false;g_sectionReadRevision++;
  g_siteSections=[];g_sectionDrafts=[];g_siteInitialSectionsRequested=false;
  document.getElementById('sectionListBody')?.replaceChildren();
  renderSectionSeedHint('');
}
return owner;
}
const isSectionEditorCurrent=owner=>!!owner&&owner===sectionEditorOwner&&owner===siteModalOwner()&&canAccessAdminMemberTab('site');
function sectionRpc(name,args={},write=false){
const controller=write?null:new AbortController();
let timer;
const limit=new Promise((_,reject)=>{
  timer=window.setTimeout(()=>{
    controller?.abort();
    reject(Object.assign(new Error('SECTION_REQUEST_TIMEOUT'),{code:'SECTION_REQUEST_TIMEOUT'}));
  },SECTION_REQUEST_TIMEOUT_MS);
});
const request=Promise.resolve().then(()=>{
  const rpc=_supabase.rpc(name,args);
  return controller&&typeof rpc.abortSignal==='function'?rpc.abortSignal(controller.signal):rpc;
});
return Promise.race([limit,request]).then(({data,error})=>{
  if(error)throw error;
  if(!data||!Array.isArray(data.sections))throw new Error('SECTION_RESPONSE_INVALID');
  if(name!=='seed_site_sections_atomic'&&
    (!data.layout||!['existing','designed'].includes(data.layout.mode)||typeof data.applied!=='boolean'))throw new Error('SECTION_RESPONSE_INVALID');
  return data;
}).finally(()=>window.clearTimeout(timer));
}

async function openSectionSettings() {
if(!syncSectionEditorOwner())return;
if (hasPendingSectionChanges() || g_sectionSaving) { renderSectionRows(); return; }
try { await fetchSections(); }
catch (error) {
CoopSafeLog.error('섹션 로딩 실패:', error);
renderSectionSeedHint('섹션 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
}
}

async function loadInitialSiteSections() {
if(!syncSectionEditorOwner())return;
if (g_siteInitialSectionsRequested || ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' || hasPendingSectionChanges()) return;
const params = new URLSearchParams(window.location.search || '');
// These links load their own active pane; do not fetch an unrelated section list.
if (getInitialAdminMemberTab() === 'site' && ['activities', 'plants'].includes(params.get('sub'))) return;
const activePane = document.querySelector('#tab-site .tab-content > .tab-pane.show.active');
if(activePane?.id==='sub-home-settings'){
  if(!getSiteEditorDraft('home').refresh().loaded)await fetchHomeSettings();
  return;
}
if (activePane?.id !== 'sub-sections') return;
g_siteInitialSectionsRequested = true;
try {
if (await fetchSections() === false) g_siteInitialSectionsRequested = false;
} catch (error) {
g_siteInitialSectionsRequested = false;
CoopSafeLog.error('섹션 초기 로딩 실패:', error);
renderSectionSeedHint('섹션 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
}
}

function getSectionDisplayOrder(section) {
return CoopHomeDesign.sectionRank(section);
}

function compareSectionRows(a,b){
if(a.id==='hero'||b.id==='hero')return (a.id!=='hero')-(b.id!=='hero');
return getSectionDisplayOrder(a)-getSectionDisplayOrder(b)||CoopHomeDesign.sectionTie(a.id,b.id)||a.id.localeCompare(b.id);
}
function sectionOrderChanged(){
  // A manual move can land exactly on the dormant ranks behind a designed layout.
  if(g_sectionDrafts.some(row=>row.manualLayout===true))return true;
const original=new Map(g_siteSections.map(row=>[row.id,getSectionDisplayOrder(row)]));
return g_sectionDrafts.some(row=>CoopHomeDesign.sectionMovable(row.id)&&original.get(row.id)!==getSectionDisplayOrder(row));
}
function comparePublishedSectionRows(a,b){
if(a.id==='hero'||b.id==='hero')return compareSectionRows(a,b);
const preset=sectionSavedLayout?.mode==='designed'?CoopHomeDesign.orders[sectionSavedLayout.template]:null;
const rank=row=>{const i=preset?.indexOf(row.id)??-1;return i<0?getSectionDisplayOrder(row):i+1;};
return rank(a)-rank(b)||CoopHomeDesign.sectionTie(a.id,b.id);
}
function sectionPreviewLayout(payload){
if(!sectionSavedLayout)return payload.p_home_layout_mode;
if(sectionOrderChanged())return 'existing';
const baseline=homeSettingsBaseline?.payload;
// A deliberately edited design is still shown in its own draft.
if(baseline&&(baseline.p_home_template!==payload.p_home_template||baseline.p_home_layout_mode!==payload.p_home_layout_mode))
  return payload.p_home_layout_mode;
return sectionSavedLayout.mode;
}

function createSectionSnapshot(list = []) {
return [...list]
.map((section) => ({
id: String(section?.id || '').trim(),
display_order: getSectionDisplayOrder(section),
is_visible: section?.is_visible === true
}))
.sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

function createSectionExpectedSnapshot(list = []) {
return list.map(section => ({
id: String(section.id),
display_order: section.display_order ?? null,
is_visible: section.is_visible ?? null
}));
}

function hasPendingSectionChanges() {
const source = JSON.stringify(createSectionSnapshot(g_siteSections));
const draft = JSON.stringify(createSectionSnapshot(g_sectionDrafts));
return source !== draft || sectionOrderChanged();
}

function updateSectionSaveButton() {
const btn = document.getElementById('btnSaveSectionChanges');
if (!btn) return;
const dirty = hasPendingSectionChanges();
const canAct=dirty||!!sectionSaveAttempt;
btn.disabled = !canAct || g_sectionSaving;
btn.textContent=sectionSaveAttempt
  ? sectionSaveAttempt.canRetry?'같은 변경 다시 저장':'저장 결과 확인'
  : '저장';
btn.classList.toggle('btn-primary', canAct);
btn.classList.toggle('btn-outline-secondary', !canAct);
const reload = document.getElementById('btnReloadSectionSettings');
if (reload) reload.disabled = g_sectionSaving;
const seed = document.getElementById('btnSeedRequiredSections');
if (seed) seed.disabled = g_sectionSaving||!!sectionSaveAttempt;
}

function getSortedSectionDrafts() {
return [...g_sectionDrafts].sort(sectionOrderChanged()?compareSectionRows:comparePublishedSectionRows);
}

function renderSectionRows() {
window.CoopHomeEditorTools?.observe('sections');
const tbody = document.getElementById('sectionListBody');
if (!tbody) return;
const sortedSections = getSortedSectionDrafts();
const movable=sortedSections.filter(section=>CoopHomeDesign.sectionMovable(section.id));
const editsLocked=g_sectionSaving||!!sectionSaveAttempt;
tbody.innerHTML = sortedSections.map((sec, sectionIndex) => {
const safeSectionIdArg = escapeJsString(sec.id || '');
const checkedAttr = sec.is_visible ? 'checked' : '';
const statusBadge = sec.is_visible
? '<span class="badge bg-success">공개중</span>'
: '<span class="badge bg-secondary">숨김</span>';

const sectionDisplayNames = { hero:'메인 배너', about:'조합 소개',
  activities:sec.name === '최근 소식' ? sec.name : '우리 소식', partners:'함께하는 단체', faq:'자주 묻는 질문',
  documents:sec.name === '투명한 정보 공개' ? sec.name : '정보 공개' };
const sectionDisplayName = isAdminMemberSiteProfile() && sec.id === 'impact'
? '조합원·출자금 현황'
: (sectionDisplayNames[sec.id] || sec.name || '');
const editorTarget = getSiteSectionEditorTarget(sec.id);
const contentActions = `<div class="site-section-editor-actions">${editorTarget ? `<button type="button" class="btn btn-sm btn-outline-primary" onclick="openSiteSectionEditor('${safeSectionIdArg}')">내용 수정</button>` : ''}<button type="button" class="btn btn-sm btn-outline-secondary" onclick="openHomePreview('${safeSectionIdArg}',{sectionPreview:true})">미리보기</button></div>`;
const moveIndex=movable.indexOf(sec);
const moveControls = moveIndex<0?'<span class="text-muted">상단 고정</span>':`
<div class="btn-group btn-group-sm section-order-controls" role="group" aria-label="${escapeHtml(sectionDisplayName)} 순서">
  <button type="button" class="btn btn-outline-secondary" aria-label="${escapeHtml(sectionDisplayName)} 위로" ${editsLocked || moveIndex <= 0 ? 'disabled' : ''} onclick="moveSectionOrder('${safeSectionIdArg}', -1)">↑</button>
  <button type="button" class="btn btn-outline-secondary" aria-label="${escapeHtml(sectionDisplayName)} 아래로" ${editsLocked || moveIndex >= movable.length - 1 ? 'disabled' : ''} onclick="moveSectionOrder('${safeSectionIdArg}', 1)">↓</button>
</div>
`;

return `
                   <tr>
                       <td class="align-middle text-center">${sectionIndex + 1}</td>
                       <td class="align-middle text-start ps-4">
                           <span class="fw-bold text-dark">${escapeHtml(sectionDisplayName)}</span>
                       </td>
                       <td class="align-middle text-center">${statusBadge}</td>
                       <td class="align-middle text-center">
                           <div class="section-manage-controls">
                           ${moveControls}
                           <div class="form-check form-switch section-visibility-switch">
                               <input class="form-check-input" type="checkbox" role="switch"
                                   aria-label="${escapeHtml(sectionDisplayName)} 공개"
                                   style="cursor: pointer;"
                                   ${checkedAttr} ${editsLocked ? 'disabled' : ''}
                                   onchange="toggleSection('${safeSectionIdArg}', this.checked)">
                           </div>
                           </div>
                       </td>
                       <td class="align-middle">${contentActions}</td>
                   </tr>
               `;
}).join('') || '<tr><td colspan="5" class="text-center py-3">등록된 표시 영역이 없습니다.</td></tr>';

updateSectionSaveButton();
queueHomePreviewUpdate();
}

function renderSectionSeedHint(message = '', isWarning = true) {
const hintEl = document.getElementById('sectionSeedHint');
if (!hintEl) return;
if (!message) {
hintEl.classList.add('hidden');
hintEl.textContent = '';
return;
}
hintEl.classList.remove('hidden');
hintEl.classList.toggle('alert-warning', !!isWarning);
hintEl.classList.toggle('alert-success', !isWarning);
hintEl.textContent = message;
}

function renderSectionSeedButton(missingSections = []) {
const btn = document.getElementById('btnSeedRequiredSections');
if (!btn) return;
const labels = Array.isArray(missingSections)
? missingSections.map((sec) => String(sec?.name || '').trim()).filter(Boolean)
: [];
btn.classList.toggle('hidden', labels.length === 0);
if (labels.length > 0) {
btn.innerHTML = `<i class="bi bi-plus-circle me-1"></i>누락 섹션 등록 (${escapeHtml(labels.join(', '))})`;
}
}

async function fetchSections(options = {}) {
const owner=syncSectionEditorOwner();
if(!owner)return false;
if (g_sectionLoadPromise&&sectionReadOwner===owner) {
const result = await g_sectionLoadPromise;
return options.replaceDrafts ? fetchSections(options) : result;
}
const pending=g_sectionLoadPromise = loadSectionRows(owner,options);
sectionReadOwner=owner;
try {
return await pending;
} finally {
if(g_sectionLoadPromise===pending)g_sectionLoadPromise = null;
}
}

async function loadSectionRows(owner,options = {}) {
if (sectionSaveAttempt || (hasPendingSectionChanges() && !options.replaceDrafts)) return true;
const draftAtStart = JSON.stringify(createSectionSnapshot(g_sectionDrafts));
const revisionAtStart = g_sectionReadRevision;
const startedAt = performance.now();
let data;
if(!getSiteEditorDraft('home').refresh().loaded)void fetchHomeSettings();
try {data=await sectionRpc('get_site_section_editor_state');}
catch (error) {
if(!isSectionEditorCurrent(owner)||revisionAtStart!==g_sectionReadRevision)return false;
CoopSafeLog.error("섹션 로딩 에러:", error);
renderSectionSeedHint('섹션 목록을 불러오지 못했습니다. 최신 설정 불러오기를 눌러 다시 확인해 주세요.', true);
return false;
}
// A response begun before a local edit must not replace that edit.
if(!isSectionEditorCurrent(owner)||revisionAtStart !== g_sectionReadRevision || draftAtStart !== JSON.stringify(createSectionSnapshot(g_sectionDrafts))) return false;
const applied = applySectionRows(data.sections,data.layout);
const body = document.getElementById('sectionListBody');
if (body) body.dataset.loadMs = String(Math.round(performance.now() - startedAt));
return applied;
}

function applySectionRows(data,layout=null) {
if (!Array.isArray(data) || data.some(row => !row || typeof row.id !== 'string' || typeof row.name !== 'string')) {
throw new Error('SECTION_RESPONSE_INVALID');
}
g_sectionReadRevision++;
if(layout)sectionSavedLayout=layout;

const visibleData = data.filter(section=>(section.id==='hero'||CoopHomeDesign.sectionMovable(section.id))&&!isSiteMemberRemovedSection(section.id));
const requiredSections = getRequiredSiteSectionsForCurrentProfile();
const tbody = document.getElementById('sectionListBody');
tbody.innerHTML = '';
renderSectionSeedHint('', true);

if (visibleData.length === 0) {
g_siteSections = [];
g_sectionDrafts = [];
updateSectionSaveButton();
tbody.innerHTML = '<tr><td colspan="5" class="text-center py-3">섹션 정보가 없습니다.</td></tr>';
renderSectionSeedButton(requiredSections);
renderSectionSeedHint('등록된 홈페이지 섹션이 없습니다. 먼저 누락 섹션 등록을 눌러 주세요.', true);
g_siteInitialSectionsRequested = true;
window.CoopHomeEditorTools?.accepted('sections');
return true;
}

const sortedSections = [...visibleData].sort(compareSectionRows);

g_siteSections = sortedSections;
g_sectionDrafts = sortedSections.map((sec) => ({ ...sec, display_order: getSectionDisplayOrder(sec), is_visible: sec.is_visible === true }));

const missingRequiredSections = requiredSections.filter((requiredSec) => (
!sortedSections.some((sec) => sec && sec.id === requiredSec.id)
));
renderSectionSeedButton(missingRequiredSections);
if (missingRequiredSections.length > 0) {
const missingNames = missingRequiredSections.map((sec) => sec.name).join(', ');
renderSectionSeedHint(`${missingNames} 섹션이 아직 등록되지 않았습니다. 우측 버튼으로 등록해 주세요.`, true);
}
renderSectionRows();
g_siteInitialSectionsRequested = true;
window.CoopHomeEditorTools?.accepted('sections');
if(g_homeVisualStarted)queueHomePreviewUpdate();
return true;
}

async function reloadSectionSettings(discardChanges = false) {
const owner=syncSectionEditorOwner();
if(!owner)return;
if (g_sectionSaving) return;
if(sectionSaveAttempt)return verifySectionSave(sectionSaveAttempt);
if (hasPendingSectionChanges() && !discardChanges) {
myConfirm('작성 중인 섹션 변경사항을 버리고 최신 설정을 불러올까요?', () => {
  if(isSectionEditorCurrent(owner))void reloadSectionSettings(true);
});
return;
}
g_sectionSaving = true;
g_sectionReadRevision++;
renderSectionRows();
try { await fetchSections({ replaceDrafts: true }); }
catch (error) { if(isSectionEditorCurrent(owner))renderSectionSeedHint('설정을 불러오지 못했습니다. 입력은 그대로 남아 있습니다. 다시 시도해 주세요.', true); }
finally { if(isSectionEditorCurrent(owner)){g_sectionSaving = false;renderSectionRows();} }
}

function showSectionSaveError(error) {
const conflict = ['PT409','40001'].includes(error?.code) || error?.message === 'SECTION_CHANGED_RELOAD_REQUIRED';
const message = conflict
? '다른 화면에서 설정이 변경되었습니다. 작성한 내용은 그대로 남겨 두었습니다. 최신 설정 불러오기를 누른 뒤 다시 확인해 주세요.'
: '설정을 반영하지 못했습니다. 작성한 내용은 그대로 남겨 두었습니다. 최신 설정을 확인해 주세요.';
renderSectionSeedHint(message, true);
}

async function seedRequiredSections() {
const owner=syncSectionEditorOwner();
if (!owner||g_sectionSaving||sectionSaveAttempt) return;
if (hasPendingSectionChanges()) { myAlert('작성 중인 섹션 변경사항을 먼저 저장해 주세요.', 'warning'); return; }
if (!g_siteInitialSectionsRequested) { myAlert('섹션 목록을 먼저 불러온 뒤 다시 시도해 주세요.', 'warning'); return; }
const missing = getRequiredSiteSectionsForCurrentProfile().filter(section => !g_siteSections.some(row => row.id === section.id));
if (!missing.length) return;
g_sectionSaving = true;
g_sectionReadRevision++;
renderSectionRows();
renderSectionSeedHint('', true);
const btn = document.getElementById('btnSeedRequiredSections');
if (btn) btn.disabled = true;

try {
const data=await sectionRpc('seed_site_sections_atomic',{p_sections:missing},true);
if(!isSectionEditorCurrent(owner))return;
applySectionRows(data.sections);
renderSectionSeedHint('누락된 홈페이지 섹션이 등록되었습니다. 이제 ON/OFF 스위치를 사용할 수 있습니다.', false);
} catch (e) {
if(isSectionEditorCurrent(owner))showSectionSaveError(e);
} finally {
if(isSectionEditorCurrent(owner)){g_sectionSaving=false;renderSectionRows();}
}
}

async function moveSectionOrder(id, direction) {
if (!syncSectionEditorOwner()||g_sectionSaving||sectionSaveAttempt||!CoopHomeDesign.sectionMovable(id)) return;
const currentSections = getSortedSectionDrafts().filter(section=>CoopHomeDesign.sectionMovable(section.id));
const fromIndex = currentSections.findIndex((section) => section && section.id === id);
const toIndex = fromIndex + Number(direction || 0);
if (fromIndex < 0 || toIndex < 0 || toIndex >= currentSections.length) return;

const [moved] = currentSections.splice(fromIndex, 1);
currentSections.splice(toIndex, 0, moved);
const baseline=g_siteSections.filter(section=>CoopHomeDesign.sectionMovable(section.id)).sort(comparePublishedSectionRows);
const restored=currentSections.every((section,index)=>section.id===baseline[index]?.id);
const ranks=new Map(currentSections.map((section,index)=>[section.id,restored?baseline[index].display_order:index+1]));
g_sectionDrafts=g_sectionDrafts.map(section=>{
  if(!ranks.has(section.id))return section;
  const next={...section,display_order:ranks.get(section.id)};
  if(!restored&&sectionSavedLayout?.mode==='designed')next.manualLayout=true;
  else delete next.manualLayout;
  return next;
});
g_sectionReadRevision++;
renderSectionRows();
if(sectionOrderChanged()&&sectionSavedLayout?.mode==='designed'){
  renderSectionSeedHint('순서를 저장하면 이 홈페이지는 직접 정한 배치로 전환됩니다.',false);
}
else if(!sectionOrderChanged())renderSectionSeedHint('');
}

function toggleSection(id, isVisible) {
if (!syncSectionEditorOwner()||g_sectionSaving||sectionSaveAttempt) return;
const target = g_sectionDrafts.find((section) => section && section.id === id);
if (!target) return;
target.is_visible = !!isVisible;
g_sectionReadRevision++;
if (id === 'impact') g_homePreviewImpactSource = 'sections';
renderSectionRows();
}

function sectionRowsMatch(rows,expected){
const byId=new Map(rows.map(row=>[row.id,row]));
return expected.every(row=>byId.get(row.id)?.display_order===row.display_order&&byId.get(row.id)?.is_visible===row.is_visible);
}
function sameSectionLayout(a,b){
return !!a&&!!b&&a.mode===b.mode&&a.template===b.template&&a.updated_at===b.updated_at;
}
function isCurrentSectionSave(attempt){
return attempt===sectionSaveAttempt&&isSectionEditorCurrent(attempt.owner);
}
function captureSectionSaveIntent(){
const owner=syncSectionEditorOwner(),revision=g_sectionReadRevision,attempt=sectionSaveAttempt;
return ()=>isSectionEditorCurrent(owner)&&revision===g_sectionReadRevision&&attempt===sectionSaveAttempt&&!g_sectionSaving;
}
function confirmSectionSave(attempt,state){
const submitted=new Map(attempt.params.p_sections.map(row=>[row.id,row]));
const newer=new Map(createSectionSnapshot(g_sectionDrafts).map(row=>[row.id,row]));
const changedAgain=g_sectionDrafts.some(row=>{
  const previous=submitted.get(row.id),current=newer.get(row.id);
  return previous&&(previous.display_order!==current.display_order||previous.is_visible!==current.is_visible);
});
applySectionRows(state.sections,state.layout);
sectionSaveAttempt=null;
if(changedAgain)g_sectionDrafts=g_sectionDrafts.map(row=>{
  const previous=submitted.get(row.id),current=newer.get(row.id);
  if(!previous||!current)return row;
  return {...row,
    display_order:previous.display_order===current.display_order?row.display_order:current.display_order,
    is_visible:previous.is_visible===current.is_visible?row.is_visible:current.is_visible};
});
const stillSame=sectionRowsMatch(state.sections,attempt.params.p_sections);
renderSectionSeedHint(changedAgain?'저장했습니다. 저장 중에 추가로 변경한 내용은 남겨 두었습니다.'
  : stillSame?'섹션 변경사항이 저장되었습니다.':'저장을 확인했습니다. 이후 변경된 최신 설정을 표시합니다.',false);
if(!changedAgain)root.ErpWorkspaceResume?.checkpoint?.(document.getElementById('sub-sections'));
}
async function verifySectionSave(attempt){
if(!isCurrentSectionSave(attempt)||g_sectionSaving)return;
g_sectionSaving=true;
attempt.canRetry=false;
renderSectionRows();
renderSectionSeedHint('기존 저장 요청의 결과를 확인하는 중입니다…',false);
try{
  const state=await sectionRpc('get_site_section_editor_state',{p_request_id:attempt.params.p_request_id});
  if(!isCurrentSectionSave(attempt))return;
  if(state.applied){confirmSectionSave(attempt,state);return;}
  if(sectionRowsMatch(state.sections,attempt.params.p_expected)&&
     (!attempt.params.p_manual||sameSectionLayout(state.layout,attempt.params.p_layout))){
    attempt.canRetry=true;
    renderSectionSeedHint('아직 반영되지 않았습니다. 같은 변경을 다시 저장할 수 있습니다.',true);
  }else{
    // A different version is already on the server; never send the older plan again.
    sectionSaveAttempt=null;
    showSectionSaveError({code:'PT409'});
  }
}catch(_){
  if(isCurrentSectionSave(attempt))renderSectionSeedHint('저장 여부를 확인하지 못했습니다. 작성 내용은 그대로입니다. 저장 결과 확인을 눌러 주세요.',true);
}finally{
  if(isSectionEditorCurrent(attempt.owner)){g_sectionSaving=false;renderSectionRows();}
}
}
async function saveSectionChanges() {
const owner=syncSectionEditorOwner();
if(!owner||g_sectionSaving)return;
if(sectionSaveAttempt&&!sectionSaveAttempt.canRetry)return verifySectionSave(sectionSaveAttempt);
if(!sectionSaveAttempt){
  if(!hasPendingSectionChanges())return;
  const desired=createSectionSnapshot(getSortedSectionDrafts());
  const expected=createSectionExpectedSnapshot(g_siteSections);
  // A visibility-only edit never changes the saved layout or the conditional
  // registration of other areas. A move carries the exact layout it was made in.
  const manual=sectionOrderChanged();
  if(manual&&!sectionSavedLayout){renderSectionSeedHint('최신 설정을 먼저 불러와 주세요.',true);return;}
  sectionSaveAttempt={owner,canRetry:false,params:{
    p_request_id:crypto.randomUUID(),
    p_sections:desired,
    p_expected:expected,
    p_manual:manual,
    p_layout:manual?{...sectionSavedLayout}:null
  }};
}
const attempt=sectionSaveAttempt;
g_sectionSaving=true;
attempt.canRetry=false;
g_sectionReadRevision++;
renderSectionRows();
renderSectionSeedHint('섹션 변경사항을 저장하는 중입니다…',false);
let verify=false;
try {
  const state=await sectionRpc('save_site_section_editor',attempt.params,true);
  if(!isCurrentSectionSave(attempt))return;
  if(state.applied)confirmSectionSave(attempt,state);
  else verify=true;
} catch (error) {
  if(!isCurrentSectionSave(attempt))return;
  if(['PT409','40001','42501','22023'].includes(error?.code)){
    sectionSaveAttempt=null;
    showSectionSaveError(error);
  }else verify=true;
} finally {
  if(isSectionEditorCurrent(owner)){g_sectionSaving=false;renderSectionRows();}
}
if(verify&&isCurrentSectionSave(attempt))await verifySectionSave(attempt);
}

// The comparison starts from the exact row used to populate this editor.
// Never copy a value from an old form over an unselected field.
const siteReviewLabels={
  p_category:'분류',p_question:'질문',p_answer:'답변',p_member_id:'조합원 번호',p_description:'소개',
  p_logo_url:'로고',p_link_url:'홈페이지 주소',p_status:'공개 상태',
  p_title:'제목',p_date:'날짜',p_content:'본문',p_is_current:'홈페이지 공개',photos:'사진',
  activitySource:'연결 회의·행사',milestone:'연혁 표시 · 제목',p_text_styles:'글자 서식',
  p_name:'인증·지정 명칭',p_issuer:'발급 기관',p_certificate_no:'인증 번호',p_issued_on:'지정일',
  p_valid_until:'유효기간',p_image_url:'사진',p_public_url:'공식 안내 링크',
  p_is_featured:'대표 표시',p_is_visible:'홈페이지 공개',p_display_order:'표시 순서'
};
function siteReviewRow(kind,r) {
  if(kind==='faq')return {p_category:r.category||'기타',p_question:r.question||'',p_answer:r.answer||'',
    p_display_order:Number(r.display_order),p_is_visible:r.is_visible===true};
  if(kind==='partner'){
    const p={...r,...r.pending_changes};
    return {p_name:p.name||'',p_link_url:p.link_url||'',p_logo_url:p.logo_url||'',p_display_order:Number(p.display_order??99),
       p_description:p.description||'',p_member_id:p.member_id||'',p_status:p.status||'active'};
  }
  if(kind==='certification')return {p_name:r.name||'',p_issuer:r.issuer||'',p_certificate_no:r.certificate_no||'',
    p_issued_on:r.issued_on||null,p_valid_until:r.valid_until||null,p_image_url:r.image_url||null,
    p_public_url:r.public_url||null,p_is_featured:r.is_featured===true,p_is_visible:r.is_visible===true,p_display_order:r.display_order??100};
  const base={p_title:r.title||'',p_date:r.event_date,p_content:r.content||''};
  if(kind==='history')return base;
  const parsed=parseActivityContentWithGallery(r.content,r.file_url);
  return {...base,p_content:parsed.body,photos:parsed.galleryUrls,p_is_current:r.is_current!==false,
    activitySource:[r.source_participation_event_id||null,r.source_meeting_package_id||null],
    milestone:[r.is_history_milestone===true,r.history_title||null],p_text_styles:r.text_styles||{}};
}
function siteReviewFields(kind,payload){
  if(kind!=='activity')return {...payload};
  const {p_file_url,p_is_history_milestone,p_history_title,p_source_participation_event_id,p_source_meeting_package_id,...values}=payload;
  values.activitySource=[p_source_participation_event_id||null,p_source_meeting_package_id||null];
  const parsed=parseActivityContentWithGallery(values.p_content,p_file_url);
  return {...values,p_content:parsed.body,photos:parsed.galleryUrls,milestone:[p_is_history_milestone,p_history_title]};
}
function siteReviewPayload(kind,values){
  if(kind!=='activity')return {...values};
  const {photos,milestone,activitySource,...rest}=values;
  [rest.p_source_participation_event_id,rest.p_source_meeting_package_id]=activitySource;
  return {...rest,p_content:buildActivityContentWithGallery(rest.p_content,photos),p_file_url:photos[0]||null,
    p_is_history_milestone:milestone[0],p_history_title:milestone[1]};
}
function sameReviewValue(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&sameReviewValue(a[k],b[k]));
}
async function siteReviewRpc(name,args){
  return siteEditorSafety().limited(async signal=>{
    const {data,error}=await _supabase.rpc(name,args).abortSignal(signal);
    if(error||!data?.status)throw Error('처리 결과를 확인하지 못했습니다.');
    return data;
  });
}
async function readSiteReview(kind,id){
  const data=await siteReviewRpc('homepage_review_record',{p_kind:kind,p_item_id:id});
  if(data.status==='missing')return null;
  if(data.status!=='current'||data.item?.id!==id||!Object.hasOwn(data.item,'updated_at'))throw Error('최신 내용을 확인하지 못했습니다.');
  return data.item;
}
function showSiteReview({kind,row,current,host,mode,changes=[],mine={}}){
  if(!current())return Promise.resolve(null);
  const dialog=document.createElement('dialog'),latest=siteReviewRow(kind,row);
  dialog.dataset.siteReview=mode;
  dialog.style.cssText='box-sizing:border-box;width:min(620px,94vw);max-height:86dvh;overflow:auto;color:var(--bs-body-color,#213854);background:var(--bs-body-bg,#fff);border:1px solid #94a3b8;border-radius:16px;padding:18px;font-size:15px;overflow-wrap:anywhere';
  const add=(target,tag,label,css='')=>{
    const el=document.createElement(tag);el.textContent=label;el.style.cssText=css;target.append(el);return el;
  };
  const value=(target,key,v)=>{
    if(key==='photos'||key==='p_image_url'||key==='p_logo_url'){
      const urls=(Array.isArray(v)?v:[v]).filter(Boolean);
      if(!urls.length)add(target,'span','사진 없음');
      for(const src of urls){
        if(!/^https:\/\//i.test(src)){add(target,'span','사진 주소 확인 필요');continue;}
        const img=add(target,'img','','width:78px;height:64px;object-fit:contain;margin:3px;border-radius:6px');
        img.referrerPolicy='no-referrer';img.alt='등록 사진';img.src=src;
      }
    }else{
      if(key==='p_status')v=v==='active'?'승인 · 공개':'대기 · 숨김';
      if(key==='activitySource')v=v[1]?'회의':v[0]?'참여 기록':'연동 없음';
      if(key==='milestone')v=v[0]?'표시 · '+(v[1]||'제목 사용'):'표시 안 함';
      if(typeof v==='boolean')v=v?'예':'아니요';
      if(key==='p_text_styles')v=Object.keys(v||{}).length?JSON.stringify(v):'기본 서식';
      add(target,'div',String(v??'').trim()||'없음','white-space:pre-wrap;max-height:145px;overflow:auto');
    }
  };
  const removing=mode==='delete',review=mode==='save',pending=review&&kind==='partner'&&row.has_request;
  const label=k=>kind==='partner'&&k==='p_name'?'단체명':siteReviewLabels[k]||k;
  add(dialog,'h2',removing?'이 내용을 삭제할까요?':review?'다른 탭에서 먼저 수정했습니다':'내용이 바뀌어 삭제하지 않았습니다','font-size:19px;font-weight:700');
  add(dialog,'p',pending?'새 수정 요청이 반영된 최신값입니다. 요청 내용을 확인하고 함께 적용할 내 변경만 선택하세요.':removing?'현재 저장된 내용':review?(changes.length?'최신 내용에 반영할 변경만 선택하세요.':'반영할 차이가 없습니다. 초안은 남겨 두었습니다.'):'최신 내용');
  const selected=new Set(),choices=[];
  for(const [key,stored] of Object.entries(latest)){
    const group=add(dialog,'div','','padding:10px 0;border-top:1px solid #adb5bd66');
    add(group,'strong',label(key),'display:block;margin-bottom:5px');
    if(!changes.includes(key)){value(group,key,stored);continue;}
    const pair=add(group,'div','','display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,184px),1fr));gap:10px');
    const left=add(pair,'div','','min-width:0'),right=add(pair,'div','','min-width:0');
    add(left,'b','최신값');value(left,key,stored);
    const choice=add(right,'button','내 변경 반영','min-height:44px;font-size:15px;margin-bottom:5px');
    choice.type='button';choice.dataset.field=key;choice.setAttribute('aria-pressed','false');choice.className='btn btn-outline-primary';
    choice.setAttribute('aria-label',label(key)+' 내 변경 반영');
    choices.push(choice);
    choice.onclick=()=>{
      if(selected.has(key))selected.delete(key);else selected.add(key);
      choice.classList.toggle('active',selected.has(key));choice.setAttribute('aria-pressed',String(selected.has(key)));
      choice.textContent=selected.has(key)?'✓ 반영 선택됨':'내 변경 반영';apply.disabled=!pending&&!selected.size;
    };
    value(right,key,mine[key]);
  }
  const actions=add(dialog,'div','','position:sticky;bottom:0;display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;background:inherit;padding-top:10px');
  const button=(label,style)=>{
    const b=add(actions,'button',label,'min-height:44px;font-size:15px');b.className='btn btn-'+style;b.type='button';return b;
  };
  const back=button(review?'초안으로 돌아가기':removing?'취소':'닫기','outline-secondary');
  const apply=removing||pending||choices.length?button(removing?'삭제':pending?'최신 수정 요청과 선택한 변경 반영':'선택한 변경만 저장',removing?'danger':'primary'):null;
  if(apply)apply.disabled=review&&!pending;
  const parent=host||document.body;
  return new Promise(resolve=>{
    const finish=result=>{
      clearInterval(timer);if(dialog.open)dialog.close();dialog.remove();resolve(result);
    };
    const timer=setInterval(()=>{if(!dialog.isConnected||!current())finish(null);},150);
    back.onclick=()=>finish(null);
    dialog.oncancel=e=>{e.preventDefault();finish(null);};
    if(apply)apply.onclick=()=>finish(current()?[...selected]:null);
    try{parent.append(dialog);dialog.showModal();(choices[0]||back).focus({preventScroll:true});}
    catch(_){finish(null);}
  });
}

// Notify only this signed-in editor's other tabs. Never send article text,
// draft content or photos. The receiving link still resolves against the DB.
function signalActivityLink(owner,id,meetingId,refreshPublic=true){
 if(!id||owner!==siteModalOwner()||!owner)return;
 // The preview owns its public feed. Do not forward privileged list rows.
 const frame=document.getElementById('site-home-preview-frame');
 if(refreshPublic&&frame?.getAttribute('src')&&canAccessAdminMemberTab('site')){
   try{frame.contentWindow?.postMessage({type:'coop-home-activities-updated'},new URL(frame.src).origin);}catch(_){}
 }
 if(!root.BroadcastChannel)return;
 try{
   const bus=new BroadcastChannel('erp:activity-link:'+owner);
   bus.postMessage({id,meetingId:meetingId||null});bus.close();
 }catch(_){}
}
function refreshSiteReviewList(kind){
  return Promise.resolve().then(()=>kind==='activity'?fetchActivities({refresh:true}):
    kind==='history'?fetchHistory():fetchSiteCertifications({quiet:true})).catch(()=>{});
}
async function saveSiteReviewed(context,kind,id,payload,done) {
  const {draft}=context,safety=siteEditorSafety(),mine=siteReviewFields(kind,payload);
  const current=()=>kind==='activity'?isActivityContextCurrent(context)&&context.modal.classList.contains('show'):
    kind==='history'?context.store.active===draft&&siteModalScopeCurrent(context)&&context.store.modal.classList.contains('show'):
    isCertificationSaveCurrent(context)&&!root.frameElement?.hidden&&root.CoopHomeVisualEditor?.current()==='certifications';
  const host=kind==='activity'?context.modal:kind==='history'?context.store.modal:context.store.pane;
  async function review(){
    draft.needsReview=true;
    if(!current())return false;
    const row=await readSiteReview(kind,id);
    if(!current())return false;
    refreshSiteReviewList(kind);
    if(!row){siteWriteBlocked({status:'missing'});return false;}
    const latest=siteReviewRow(kind,row),base=draft.reviewBase||{};
    const changes=Object.keys(latest).filter(k=>!sameReviewValue(mine[k],base[k])&&!sameReviewValue(mine[k],latest[k]));
    const selected=await showSiteReview({kind,row,current,host,mode:'save',changes,mine});
    if(!selected?.length||!current())return false;
    const merged={...latest};
    for(const key of selected)merged[key]=mine[key];
    if(kind==='certification'&&merged.p_issued_on&&merged.p_valid_until&&merged.p_valid_until<merged.p_issued_on){
      myAlert('유효기간 종료일은 지정일보다 앞설 수 없습니다.','warning');return false;
    }
    return send(row.updated_at,siteReviewPayload(kind,merged),selected,changes,latest);
  }
  function send(version,values,selected=null,changes=[],prior=draft.reviewBase){
    const before=reviewPhotos(kind,prior),after=reviewPhotos(kind,siteReviewFields(kind,values));
    return safety.start(draft,kind,id,version,values,async result=>{
      if(result.status==='changed')return review();
      if(result.status==='missing'){draft.needsReview=true;if(current())siteWriteBlocked(result);return false;}
      if(!result.item_id)return false;
      if(id&&result.status==='saved'&&result.same_result!==false&&before&&current())await askSitePhotos(context,before,after);
      if(kind==='activity'&&result.same_result!==false)
        signalActivityLink(context.owner,result.item_id,values.p_source_meeting_package_id,
          result.status!=='unchanged'&&(values.p_is_current||!!id&&(selected||draft.reviewBase?.p_is_current!==false)));
      if(selected){
        // Untouched controls still display the user's own copy. They must never
        // silently become writes, including after an interrupted partial save.
        const basis={...draft.reviewBase};
        for(const key of Object.keys(mine)){
          if(!changes.includes(key)||selected.includes(key))basis[key]=mine[key];
        }
        draft.reviewBase=basis;
        draft.needsReview=true;
        if(changes.some(k=>!selected.includes(k))){
          draft.expectedAt=result.item_revision;
          if(current()){
            refreshSiteReviewList(kind);
            myAlert('선택한 변경만 저장했습니다. 나머지 초안과 사진은 남겨 두었습니다.');
          }
          return true;
        }
      }else draft.reviewBase=mine;
      return done(result);
    });
  }
  return id&&draft.needsReview?review():send(draft.expectedAt,payload);
}
const siteDeleteBusy=new Set(),siteDeleteReceipts=new Map();
async function deleteSiteReviewed(kind,id){
  const context={owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:root.CoopHomeVisualEditor?.current()};
  const current=()=>siteModalScopeCurrent(context);
  if(!id||!current())return;
  const key=JSON.stringify([context.owner,kind,id]);
  if(siteDeleteBusy.has(key))return;
  siteDeleteBusy.add(key);
  let row=null,storageKey='';
  try{
    // Only an opaque request ID and revision survive a reload. No document,
    // file URL, user profile, or business fields go into browser storage.
    const hash=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
    storageKey='siteDelete:'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    if(!current())return;
    let receipt=siteDeleteReceipts.get(key);
    if(!receipt){
      try{receipt=JSON.parse(root.sessionStorage.getItem(storageKey));}catch(_){}
    }
    const request=check=>siteReviewRpc('homepage_reviewed_delete',{p_kind:kind,p_item_id:id,
      p_request_id:receipt.request,p_expected_at:receipt.at,p_check_only:check});
    let result;
    if(!receipt){
      row=await readSiteReview(kind,id);
      if(!current())return;
      if(!row){if(kind==='activity')signalActivityLink(context.owner,id,null);refreshSiteReviewList(kind);myAlert('이미 삭제된 항목입니다.');return;}
      if(!await showSiteReview({kind,row,current,mode:'delete'})||!current())return;
      receipt={request:root.crypto.randomUUID(),at:row.updated_at};
      siteDeleteReceipts.set(key,receipt);
      try{root.sessionStorage.setItem(storageKey,JSON.stringify(receipt));}catch(_){}
      try{result=await request(false);}catch(_){}
    }
    if(!current())return;
    const settled=data=>['deleted','missing','changed','not_received'].includes(data?.status);
    if(!settled(result))result=await request(true);
    if(!settled(result))throw Error('DELETE_RESULT_PENDING');
    if(kind==='activity'&&['deleted','missing'].includes(result.status))signalActivityLink(context.owner,id,null,row?.is_current!==false);
    siteDeleteReceipts.delete(key);
    try{root.sessionStorage.removeItem(storageKey);}catch(_){}
    if(!current())return;
    const refreshed=refreshSiteReviewList(kind);
    if(result.status==='changed'){
      const latest=await readSiteReview(kind,id);
      if(!current())return;
      if(latest)await showSiteReview({kind,row:latest,mode:'changed',current});
      else myAlert('이미 삭제된 항목입니다.');
    }else if(result.status==='not_received')myAlert('삭제 요청이 접수되지 않았습니다. 최신 내용을 확인한 뒤 다시 삭제해 주세요.','warning');
    else if(result.status==='missing')myAlert('이미 삭제된 항목입니다.');
    else{
      if(row&&result.status==='deleted'&&current())await askSitePhotos(context,reviewPhotos(kind,siteReviewRow(kind,row)),null);
      if(current())myAlert('삭제했습니다.');
    }
  }catch(_){
    if(current())myAlert(siteDeleteReceipts.has(key)?
      '삭제 결과를 확인하지 못했습니다. 삭제를 다시 누르면 기존 요청 결과부터 확인합니다.':
      '최신 내용을 확인하지 못했습니다. 목록을 다시 확인해 주세요.','warning');
  }finally{siteDeleteBusy.delete(key);}
}
function askDeleteHistory(id){return deleteSiteReviewed('history',id);}
function confirmDeleteHistory(){return askDeleteHistory(document.getElementById('delete-target-id')?.value);}
function askDeleteSiteCertification(id){return deleteSiteReviewed('certification',id);}
function askDeleteActivity(id){return deleteSiteReviewed('activity',id);}


function getSiteSectionEditorTarget(sectionId) {
const targets = { hero:'sub-home-settings', impact:'sub-home-settings', contact:'sub-home-settings', about:'sub-about', progress:'sub-plants', portfolio:'sub-plants', status:'sub-generation', activities:'sub-activities', partners:'sub-partners', history:'sub-history', faq:'sub-faqs' };
const target = targets[sectionId];
if (!target) return '';
const link = document.querySelector(`#site-content-tabs a[href="#${target}"]`);
return link && !link.closest('.hidden') ? target : '';
}

function openSiteSectionEditor(sectionId) {
const target = getSiteSectionEditorTarget(sectionId);
if (!target || !canAccessAdminMemberTab('site')) return;
// Click the same tab as normal navigation, preserving its existing loading and scope checks.
if (!CoopHomeVisualEditor.select(sectionId)) document.querySelector(`#site-content-tabs a[href="#${target}"]`)?.click();
}

function siteEditorFormSnapshot(rootId) {
const root = document.getElementById(rootId);
const loaned = Array.from(document.querySelectorAll(`[data-inline-original-root="${rootId}"]`)).flatMap(el=>el.matches('input,textarea,select')?[el]:Array.from(el.querySelectorAll('input,textarea,select')));
return JSON.stringify(Array.from(new Set([...Array.from(root?.querySelectorAll('input, textarea, select') || []), ...loaned]))
.filter(el => !el.closest('.about-editor-toolbar, #about-chatgpt-guide')&&(rootId!=='sub-home-settings'||!window.CoopHeroSlides?.ownsControl(el)))
.sort((a, b) => String(a.id || a.name || '').localeCompare(String(b.id || b.name || '')))
.map(el => [el.id || el.name || '', el.type || el.tagName, el.type === 'file'
? Array.from(el.files || []).map(file=>{if(!siteModalFileIds.has(file))siteModalFileIds.set(file,++siteModalFileSequence);return siteModalFileIds.get(file);})
: (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value)]));
}

function getSiteEditorDraft(kind) {
if (g_siteEditorDrafts.has(kind)) return g_siteEditorDrafts.get(kind);
const rootId = kind === 'home' ? 'sub-home-settings' : 'sub-about';
const formPane = document.getElementById(rootId);
const controller = SiteEditorDrafts.create(() => siteEditorFormSnapshot(rootId), (state) => {
window.CoopHomeEditorTools?.observe(kind,state);
const status = document.getElementById(`site-${kind}-save-status`);
const pendingWrite=siteWriteLabel(kind);
if(kind==='about'){
const guide=document.getElementById('about-chatgpt-guide');
if(guide){
guide.hidden=!canAccessAdminMemberTab('site');
if(guide.hidden)guide.open=false;
}
aboutDesignEditor?.sync(!guide?.hidden && state.loaded && !state.loading && !state.busy);
}
if (status) {
// The About action bar reads the draft state, not the wording of its guidance.
status.dataset.siteEditorPhase = state.busy ? 'busy' : pendingWrite ? 'pending' : state.loading ? 'loading' : !state.loaded ? 'error' : state.dirty ? 'dirty' : 'idle';
status.textContent = state.busy ? '저장 중입니다…' : pendingWrite ? '기존 저장 결과를 먼저 확인해 주세요. 작성 내용은 그대로입니다.' : state.loading ? '설정을 불러오는 중입니다…' : !state.loaded ? (kind === 'about' && aboutSettingsReadMessage || '설정을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.') : state.dirty ? '저장하지 않은 변경사항이 있습니다.' : '저장된 내용입니다.';
status.classList.toggle('text-primary', state.loaded && state.dirty);
status.classList.toggle('text-muted', !state.loaded || !state.dirty);
}
const button = document.getElementById(kind === 'home' ? 'btn-save-home-settings' : 'btn-save-about-settings');
if (button) {
button.dataset.siteSaveAction=pendingWrite;
button.disabled = !state.loaded || state.loading || state.busy || (!state.dirty&&!pendingWrite) || !canAccessAdminMemberTab('site');
}
if (kind === 'home') {
const pending = document.getElementById('site-home-pending-save');
if (pending) { pending.hidden = !state.dirty&&!pendingWrite; pending.disabled = !state.loaded || state.loading || state.busy; }
}
const preview = kind === 'home' ? document.getElementById('btn-preview-home-settings') : null;
if (preview) preview.disabled = !state.loaded || state.loading || state.busy;
const retry = document.getElementById(`btn-retry-${kind}-settings`);
if (retry) { retry.hidden = state.loaded || state.loading; retry.disabled = state.loading || state.busy || kind === 'about' && !canAccessAdminMemberTab('site'); }
// Keep the first-read lock after an error too. Editing an unknown blank baseline
// would otherwise make retries unsafe and leave the form unable to save.
if (!state.loaded && !g_siteEditorFieldLocks.has(kind)) {
const fields = Array.from(formPane?.querySelectorAll('input,textarea,select,button') || [])
.filter(el => !el.closest('.site-editor-actionbar, #about-chatgpt-guide')).map(el => [el, el.disabled]);
g_siteEditorFieldLocks.set(kind, fields);
fields.forEach(([el]) => { el.disabled = true; });
} else if (state.loaded && g_siteEditorFieldLocks.has(kind)) {
g_siteEditorFieldLocks.get(kind).forEach(([el, disabled]) => { el.disabled = disabled; });
g_siteEditorFieldLocks.delete(kind);
}
if (kind === 'home' && state.loaded) window.CoopHeroSlides?.refresh();
});
const acceptedController=Object.freeze({...controller,accept(snapshot){
const state=controller.accept(snapshot);
if(state.loaded&&!state.dirty){
  window.ErpWorkspaceResume?.checkpoint(formPane);
  for(const field of document.querySelectorAll(`[data-inline-original-root="${rootId}"]`))window.ErpWorkspaceResume?.checkpoint(field);
}
window.CoopHomeEditorTools?.accepted(kind,snapshot);return state;
}});
g_siteEditorDrafts.set(kind, acceptedController);
['input','change','click'].forEach(type => formPane?.addEventListener(type, () => Promise.resolve().then(() => controller.refresh())));
controller.refresh();
return acceptedController;
}

function setHomeImagePreview(kind, url) {
const preview = document.getElementById(`site-home-${kind}-image-preview`);
if (!preview) return;
const safeUrl = String(url || '').trim();
if (!safeUrl) {
preview.removeAttribute('src');
preview.style.display = 'none';
return;
}
preview.src = window.CoopDisplayImages?.display(safeUrl)||safeUrl;
preview.style.objectPosition = document.getElementById(`site-home-${kind}-image-position`)?.value || 'center';
preview.style.display = 'block';
}

function previewHomeImage(kind) {
const input = document.getElementById(`site-home-${kind}-image-file`);
if (['hero','hero-mobile'].includes(kind) && !canAccessAdminMemberTab('site')) return;
const file = ['hero','hero-mobile'].includes(kind) ? CoopHeroSlides.acceptPhotoFile(input) : input?.files?.[0] || null;
if (!file) return;
const preview = document.getElementById(`site-home-${kind}-image-preview`);
if (preview?.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
const objectUrl = URL.createObjectURL(file);
if (preview) preview.dataset.objectUrl = objectUrl;
setHomeImagePreview(kind, objectUrl);
queueHomePreviewUpdate();
}

function clearHomeImage(kind) {
const input = document.getElementById(`site-home-${kind}-image-file`);
const urlInput = document.getElementById(`site-home-${kind}-image-url`);
if (input) input.value = '';
CoopHeroSlides.resetPhotoSelection(input);
if (urlInput) urlInput.value = '';
setHomeImagePreview(kind, '');
queueHomePreviewUpdate();
}

function updateHomeOverlayLabel() {
const value = Number(document.getElementById('site-home-hero-overlay')?.value || 50);
const label = document.getElementById('site-home-hero-overlay-label');
if (label) label.textContent = `${value}%`;
queueHomePreviewUpdate();
}

function setHomeCtaValue(kind, value) {
const safeValue = String(value || '').trim();
const target = document.getElementById(`site-home-${kind}-cta-target`);
const custom = document.getElementById(`site-home-${kind}-cta-custom`);
const hidden = document.getElementById(`site-home-${kind}-cta-url`);
const shortcut = root.CoopHcrecCapitalShortcut;
const hasCapitalPreset = shortcut?.isEditor(g_adminMemberRuntime) && canAccessAdminMemberTab('site');
shortcut?.setPreset(target, hasCapitalPreset);
const isPreset=HOME_CTA_PRESETS.has(safeValue)||(hasCapitalPreset&&safeValue===shortcut.route);
if (hidden) hidden.value = safeValue;
if (target) target.value = isPreset ? safeValue : '__custom__';
if (custom) custom.value = isPreset ? '' : safeValue;
toggleHomeCtaCustom(kind);
}

function toggleHomeCtaCustom(kind) {
const target = document.getElementById(`site-home-${kind}-cta-target`);
const custom = document.getElementById(`site-home-${kind}-cta-custom`);
if (custom) custom.hidden = target?.value !== '__custom__';
queueHomePreviewUpdate();
}

function readHomeCtaValue(kind) {
const target = String(document.getElementById(`site-home-${kind}-cta-target`)?.value || '');
if (target !== '__custom__') return target;
return String(document.getElementById(`site-home-${kind}-cta-custom`)?.value || '').trim();
}

function normalizeHomeImpactRegions(value) {
const source = Array.isArray(value) ? value : [];
return source.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 8);
}

function renderHomeImpactRegions(regions) {
const list = document.getElementById('site-home-impact-region-list');
if (!list) return;
list.replaceChildren();
normalizeHomeImpactRegions(regions).forEach((region) => addHomeImpactRegion(region, false));
if (!list.children.length) addHomeImpactRegion('', false);
}

function addHomeImpactRegion(value = '', notifyPreview = true) {
const list = document.getElementById('site-home-impact-region-list');
if (!list) return;
if (list.children.length >= 8) return myAlert('지역은 최대 8개까지 등록할 수 있습니다.', 'warning');
const row = document.createElement('div');
row.className = 'home-region-row';
const input = document.createElement('input');
input.type = 'text';
input.className = 'form-control home-impact-region-input';
input.maxLength = 30;
input.placeholder = '예: 처인구 또는 남사읍';
input.setAttribute('aria-label', '현황에 표시할 지역 이름');
input.value = String(value || '');
input.addEventListener('input', queueHomePreviewUpdate);
const remove = document.createElement('button');
remove.type = 'button';
remove.className = 'btn btn-outline-danger';
remove.setAttribute('aria-label', '지역 삭제');
remove.innerHTML = '<i class="bi bi-trash"></i>';
remove.addEventListener('click', () => {
row.remove();
if (!list.children.length) addHomeImpactRegion('', false);
queueHomePreviewUpdate();
});
row.append(input, remove);
list.appendChild(row);
if (notifyPreview) {
input.focus();
queueHomePreviewUpdate();
}
}

function readHomeImpactRegions() {
return Array.from(document.querySelectorAll('.home-impact-region-input'))
.map((input) => String(input.value || '').trim())
.filter(Boolean);
}

function updateHomeImpactModeUi() {
const mode = String(document.querySelector('input[name="site-home-impact-mode"]:checked')?.value || 'total');
const editor = document.getElementById('site-home-impact-region-editor');
if (editor) editor.hidden = mode !== 'regions';
queueHomePreviewUpdate();
}

function setHomeSettingsMode(mode) {
if (!['basic', 'advanced'].includes(mode)) return false;
if (window.CoopHomeVisualEditor) return CoopHomeVisualEditor.select(mode === 'advanced' ? 'fonts' : 'hero');
for (const name of ['basic', 'advanced']) {
const selected = name === mode;
const panel = document.getElementById(`site-home-${name}-panel`);
const tab = document.getElementById(`site-home-${name}-tab`);
if (panel) panel.hidden = !selected;
if (tab) {
tab.setAttribute('aria-selected', String(selected));
tab.tabIndex = selected ? 0 : -1;
}
}
return true;
}

function handleHomeSettingsModeKey(event) {
if (event.altKey || event.ctrlKey || event.metaKey) return;
const modes = ['basic', 'advanced'];
const current = modes.findIndex(name => document.getElementById(`site-home-${name}-tab`) === event.target);
if (current < 0) return;
let next;
if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') next = modes[1 - current];
else if (event.key === 'Home') next = modes[0];
else if (event.key === 'End') next = modes[1];
else return;
event.preventDefault();
setHomeSettingsMode(next);
document.getElementById(`site-home-${next}-tab`)?.focus();
}

function initializeHomeFontOptions() {
['title','body'].forEach(kind => {
const select = document.getElementById(`site-home-${kind}-font`);
if (!select || select.options.length > 1) return;
CoopHomeDesign.fonts.forEach(font => {
const option = document.createElement('option');
option.value = font.id;
option.textContent = `${font.label} · ${font.kind}`;
select.appendChild(option);
});
const external = document.createElement('option');
external.value = 'external'; external.textContent = '외부 글꼴 연결'; select.appendChild(external);
});
}

function updateHomeFontSelection() {
CoopHomeVisualEditor.updateExternalUi();
const title = document.getElementById('site-home-title-font')?.value || 'legacy';
const body = document.getElementById('site-home-body-font')?.value || 'legacy';
const matching = Object.entries(CoopHomeDesign.pairs).find(([, pair]) => pair.title === title && pair.body === body);
document.getElementById('site-home-font-pair').value = title === 'legacy' && body === 'legacy' ? 'legacy' : matching?.[0] || 'custom';
for (const id of ['site-home-font-sample', 'site-home-font-sample-advanced']) {
const sample = document.getElementById(id);
if (sample) CoopHomeDesign.applyFonts(sample, title, body, CoopHomeVisualEditor.readExternal(false));
}
queueHomePreviewUpdate();
}

function selectHomeFontPair() {
const value = document.getElementById('site-home-font-pair').value;
if (value === 'custom') {
updateHomeFontSelection();
setHomeSettingsMode('advanced');
document.getElementById('site-home-title-font')?.focus();
return;
}
const pair = value === 'legacy' ? { title:'legacy', body:'legacy' } : CoopHomeDesign.pairs[value];
if (!pair) return;
document.getElementById('site-home-title-font').value = pair.title;
document.getElementById('site-home-body-font').value = pair.body;
updateHomeFontSelection();
}

function recommendHomeFonts() {
const template = document.querySelector('input[name="site-home-template"]:checked')?.value || 'simple';
document.getElementById('site-home-font-pair').value = { community:'clean', simple:'clean', brand:'trust', editorial:'editorial', campaign:'participation', sunlit:'clean' }[template];
selectHomeFontPair();
}

function selectHomeTemplate() {
const template = document.querySelector('input[name="site-home-template"]:checked')?.value;
// Sunlit adds shortcuts without moving the cooperative's saved sections.
document.getElementById('site-home-layout-mode').value = template === 'sunlit' ? 'existing' : 'designed';
queueHomePreviewUpdate();
}

const HOME_EFFECTS = ['off','highlight','sun-glint'];
const homeCompareInput = key => document.getElementById('site-home-compare-'+key);
const homeCompareUuid = value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value || '');
const homeComparePhotoOwners = {before:new WeakMap(),after:new WeakMap()};
const homeCompareCoop = () => typeof g_adminMemberRuntime === 'undefined' ? '' : String(g_adminMemberRuntime?.coop_id || '');
let homeComparisonRead = null, homeComparisonConfirming = false;
function canPickHomeComparisonPhotos() {
const picker = homeCompareInput('plant'), option = picker?.selectedOptions?.[0];
return !!option && homeCompareUuid(option.value) && !option.hasAttribute('data-compare-unavailable') && canAccessAdminMemberTab('site');
}
function markHomeComparisonPhoto(key) {
if (!Object.hasOwn(homeComparePhotoOwners,key) || !canPickHomeComparisonPhotos()) return;
const file = homeCompareInput(key)?.files?.[0], plant = homeCompareInput('plant')?.value;
if (file && homeCompareUuid(plant)) homeComparePhotoOwners[key].set(file,{plant,coop:homeCompareCoop()});
updateHomeComparisonHint();
}
function updateHomeComparisonHint() {
const hint = homeCompareInput('existing'); if (!hint) return;
const draft = readHomeComparisonDraft(), saved = homeComparisonSaved();
const pending = ['before','after'].some(key => homeCompareInput(key)?.files?.length);
const canPick = canPickHomeComparisonPhotos();
const fields = homeCompareInput('files');if(fields)fields.disabled = !canPick;
const message = !draft && pending ? '선택한 사진은 남아 있지만 비교를 사용하지 않습니다.' :
!draft ? '목록을 불러와 운영 중인 발전소를 고르면 사진을 선택할 수 있습니다.' :
!canPick ? (pending ? '선택한 사진은 보관 중입니다. 사진을 바꾸려면 운영 중인 발전소 목록을 확인해 주세요.' : '사진을 바꾸려면 운영 중인 발전소 목록을 먼저 확인해 주세요.') :
draft?.mismatched ? '이전 발전소의 선택 파일을 보관 중입니다. 이 발전소에 쓰려면 사진을 다시 고르거나 사용을 확인해 주세요.' :
draft && saved?.plant_id === draft.plant_id ? '저장된 전·후 사진을 사용 중입니다. 같은 발전소에서는 바꿀 사진만 선택하면 됩니다.' : '';
if (hint.textContent !== message) hint.textContent = message;
const rebind = homeCompareInput('rebind');if(rebind)rebind.hidden = !canPick || !draft?.mismatched;
}
async function confirmHomeComparisonTarget() {
if (homeComparisonConfirming || g_homeSettingsSaving || !canPickHomeComparisonPhotos()) return;
const draft = readHomeComparisonDraft();if (!draft?.mismatched) return;
const runtime = g_adminMemberRuntime, name = homeCompareInput('plant')?.selectedOptions?.[0]?.textContent || '선택한 발전소';
homeComparisonConfirming = true;
try {
if (!await CoopDialog.confirm(`선택해 둔 사진을 ‘${name}’의 사진으로 사용하시겠습니까? 공개 홈페이지에는 저장한 뒤 반영됩니다.`,{title:'사진을 연결할 발전소 확인',confirmText:'이 발전소에 사용',cancelText:'취소'})) return;
const current = readHomeComparisonDraft();
if (g_homeSettingsSaving || runtime !== g_adminMemberRuntime || !canPickHomeComparisonPhotos() || current?.plant_id !== draft.plant_id || !['before','after'].every(key => current[key].selected === draft[key].selected)) return;
for (const key of ['before','after']) markHomeComparisonPhoto(key);
queueHomePreviewUpdate();
} finally { homeComparisonConfirming = false; }
}
function toggleHomePhotoPreview() {
const button = document.getElementById('site-home-photo-preview-mode');
if (button) setHomePhotoPreview(button.getAttribute('aria-pressed') !== 'true');
}
function setHomePhotoPreview(enabled) {
const button = document.getElementById('site-home-photo-preview-mode');
if (!button || !canAccessAdminMemberTab('site')) return;
const banner = document.getElementById('site-home-photo-preview-banner'), exit = document.getElementById('site-home-photo-preview-exit');
const returnFocus = !enabled && exit && document.activeElement === exit;
button.setAttribute('aria-pressed',String(enabled));
if (banner) banner.hidden = !enabled;
document.getElementById('site-home-photo-preview-hint').textContent = enabled
? '미리보기에서 발전소 상세나 우리 소식을 눌러 보세요. 편집하려면 미리보기 위의 ‘체험 종료’를 눌러 주세요.'
: '미리보기에서 발전소 상세와 우리 소식을 직접 열어 볼 수 있습니다. 사진을 확대하려면 위의 ‘우리 소식 사진 크게 보기 사용’도 켜 주세요. 체험 모드는 저장되지 않습니다.';
if(returnFocus){
const next = [button,document.querySelector('[data-home-pane-select][aria-pressed="true"]'),document.querySelector('#site-home-mode-tabs [aria-selected="true"]')]
  .find(node=>node?.getClientRects().length&&!node.disabled);
next?.focus({preventScroll:true});
}
queueHomePreviewUpdate();
const frame = document.getElementById('site-home-preview-frame');
// Mode is a transient command. Do not wait for debounced draft/photo reads.
if(typeof window.CoopHomeVisualEditor?.setPhotoMode==='function')window.CoopHomeVisualEditor.setPhotoMode(enabled);
else if(frame?.src&&frame.contentWindow){
try{frame.contentWindow.postMessage({type:'coop-home-preview-photo-mode',enabled},new URL(frame.src).origin);}catch(_){}
}
}
function homeComparisonSaved() {
try { return JSON.parse(homeCompareInput('saved')?.value || 'null'); } catch (_) { return null; }
}
function setHomeEnhancementFields(value) {
const card = document.getElementById('site-home-card-effect'), zoom = document.getElementById('site-home-activity-zoom');
if (!card || !zoom) return;
card.value = HOME_EFFECTS.includes(value?.card_effect) ? value.card_effect : 'off';
zoom.checked = value?.activity_zoom === true;
const compare = value?.comparison?.[0], picker = homeCompareInput('plant');
const id = homeCompareUuid(compare?.plant_id) ? compare.plant_id : '';
if (id && !Array.from(picker.options).some(o => o.value === id)) {
const option=new Option('저장된 발전소',id);option.setAttribute('data-compare-unavailable','');picker.add(option);
}
picker.value = id;
homeCompareInput('saved').value = id ? JSON.stringify(compare) : '';
for (const key of ['before','after']) homeCompareInput(key).value = '';
updateHomeComparisonHint();
}
async function loadHomeComparisonPlants() {
const runtime = g_adminMemberRuntime, button = homeCompareInput('load'), status = homeCompareInput('status');
if (homeComparisonRead || !button || !runtime?.coop_id || !canAccessAdminMemberTab('site')) return;
const controller = new AbortController(), timeout = setTimeout(() => controller.abort(),10000);
const read = {runtime}; homeComparisonRead = read; button.disabled = true;
status.textContent = '목록을 불러오는 중입니다.';
try {
const {data,error} = await scopeAdminTenant(_supabase.from('site_power_plants').select('id,name')).eq('status','운영중').order('name').abortSignal(controller.signal);
if (homeComparisonRead !== read || runtime !== g_adminMemberRuntime || !canAccessAdminMemberTab('site')) return;
if (error || !Array.isArray(data)) throw error || new Error('PLANT_LIST_UNAVAILABLE');
const picker = homeCompareInput('plant'), previous = picker.value, options = data.filter(p => homeCompareUuid(p.id)).map(p => new Option(p.name,p.id));
const availableCount = options.length;
if (previous && !options.some(o => o.value === previous)) {
const option=new Option('기존 선택 · 공개 운영 목록에 없음',previous);option.setAttribute('data-compare-unavailable','');options.push(option);
}
picker.replaceChildren(new Option('비교 사용 안 함',''),...options); picker.value = previous;
status.textContent = availableCount ? '공개 상세에서 비교할 운영 중 발전소를 골라 주세요.' : '선택할 수 있는 운영 중 발전소가 없습니다.';
updateHomeComparisonHint();
} catch (_) {
if (homeComparisonRead === read && runtime === g_adminMemberRuntime && canAccessAdminMemberTab('site')) status.textContent = '목록을 불러오지 못했습니다. 버튼을 눌러 다시 확인해 주세요.';
} finally {
clearTimeout(timeout); if (homeComparisonRead === read) { homeComparisonRead = null; if (runtime === g_adminMemberRuntime && canAccessAdminMemberTab('site')) button.disabled = false; }
}
}
function readHomeComparisonDraft() {
const plantId = homeCompareInput('plant')?.value || '';
if (!homeCompareUuid(plantId)) return null;
const saved = homeComparisonSaved();
const draft = {plant_id:plantId,mismatched:false};
for (const key of ['before','after']) {
const selected = homeCompareInput(key)?.files?.[0] || null, owner = selected && homeComparePhotoOwners[key].get(selected);
const usable = owner?.plant === plantId && owner?.coop === homeCompareCoop();
if (selected && !usable) draft.mismatched = true;
draft[key] = {url:saved?.plant_id === plantId ? String(saved[key+'_url'] || '') : '',file:usable ? selected : null,selected};
}
return draft;
}
function collectHomeEnhancements(display, comparison) {
const card = document.getElementById('site-home-card-effect'), zoom = document.getElementById('site-home-activity-zoom');
if (!card || !zoom) return display;
const next = {...display}, card_effect = HOME_EFFECTS.includes(card.value) ? card.value : 'off';
if (card_effect !== 'off' || zoom.checked || comparison) next.enhancements = {card_effect,activity_zoom:zoom.checked,...(comparison ? {comparison:[comparison]} : {})};
else delete next.enhancements;
return next;
}
function comparisonPayload(draft) {
return !draft?.mismatched && draft?.before.url && draft?.after.url && draft.before.url !== draft.after.url
? {plant_id:draft.plant_id,before_url:draft.before.url,after_url:draft.after.url} : null;
}

function setHomeSettingsForm(settings) {
if(sectionSavedLayout&&!sectionSaveAttempt&&!sectionOrderChanged()&&typeof settings?.updated_at==='string'
  && Date.parse(settings.updated_at)>Date.parse(sectionSavedLayout.updated_at||0)){
  sectionSavedLayout={mode:CoopHomeDesign.normalizeLayout(settings.home_layout_mode),template:settings.home_template,updated_at:settings.updated_at};
}
CoopSiteInlineHost.setStyles('home',settings?.text_styles || {});
initializeHomeFontOptions();
g_homeSettingsRecord = settings && typeof settings === 'object' ? { ...settings } : {};
const template = ['community', 'simple', 'brand', 'editorial', 'campaign', 'sunlit'].includes(String(settings?.home_template || ''))
? String(settings.home_template)
: (String(settings?.runtime_profile || '') === 'legacy_full' ? 'community' : 'simple');
document.querySelectorAll('input[name="site-home-template"]').forEach((input) => {
input.checked = input.value === template;
});
for(const input of document.querySelectorAll('input[name="site-home-signup-entry"]')){
 input.checked=input.value===(settings?.signup_entry_path==='join'?'join':'signup');
}
const valueMap = {
'site-home-layout-mode': CoopHomeDesign.normalizeLayout(settings?.home_layout_mode),
'site-home-title-font': CoopHomeDesign.normalizeFont(settings?.home_title_font),
'site-home-body-font': CoopHomeDesign.normalizeFont(settings?.home_body_font),
'site-home-hero-title': settings?.hero_title,
'site-home-hero-highlight': settings?.hero_highlight,
'site-home-hero-subtitle': settings?.hero_subtitle,
'site-home-hero-image-url': settings?.hero_image_url,
'site-home-hero-mobile-image-url': settings?.hero_mobile_image_url,
'site-home-hero-image-position': settings?.hero_image_position || 'center',
'site-home-hero-overlay': settings?.hero_overlay_percent ?? 50,
'site-home-hero-text-align': settings?.hero_text_align || 'center',
'site-home-hero-cta-label': settings?.hero_cta_label,
'site-home-impact-kicker': settings?.impact_kicker,
'site-home-impact-title': settings?.impact_title,
'site-home-impact-description': settings?.impact_description,
'site-home-impact-image-url': settings?.impact_image_url,
'site-home-impact-image-position': settings?.impact_image_position || 'center',
'site-home-impact-cta-label': settings?.impact_cta_label,
'site-home-contact-name': settings?.contact_name,
'site-home-contact-role': settings?.contact_role,
'site-home-contact-phone': settings?.contact_phone,
'site-home-contact-email': settings?.contact_email,
'site-home-contact-address': settings?.contact_address
};
Object.entries(valueMap).forEach(([id, value]) => {
const el = document.getElementById(id);
if (el) el.value = value == null ? '' : String(value);
});
document.getElementById('site-home-hero-content-visible').checked = settings?.hero_content_visible !== false;
CoopHeroSlides.set(settings);
CoopHeroVisual.set(settings);
setHomeEnhancementFields(settings?.home_display_options?.enhancements);
setHomeCtaValue('hero', settings?.hero_cta_url == null ? '#about' : settings.hero_cta_url);
setHomeCtaValue('impact', settings?.impact_cta_url == null ? '#contact' : settings.impact_cta_url);
const impactMode = ['total', 'regions', 'village'].includes(String(settings?.impact_display_mode || ''))
? String(settings.impact_display_mode)
: 'total';
const villageCard = document.getElementById('site-home-village-mode-card');
if (villageCard) villageCard.hidden = impactMode !== 'village';
document.querySelectorAll('input[name="site-home-impact-mode"]').forEach((input) => {
input.checked = input.value === impactMode;
});
const visible = document.getElementById('site-home-impact-visible');
if (visible) visible.checked = settings?.impact_visible !== false;
renderHomeImpactRegions(settings?.impact_regions || []);
updateHomeImpactModeUi();
['hero', 'impact', 'hero-mobile'].forEach((kind) => {
const fileInput = document.getElementById(`site-home-${kind}-image-file`);
if (fileInput) fileInput.value = '';
CoopHeroSlides.resetPhotoSelection(fileInput);
setHomeImagePreview(kind, document.getElementById(`site-home-${kind}-image-url`)?.value || '');
});
updateHomeOverlayLabel();
CoopHomeVisualEditor.setExternal(settings);
updateHomeFontSelection();
homeSettingsBaseline={
form:CoopSiteEditPatch.homeForm(collectHomeSettingsPayload(true),CoopSiteInlineHost.readStyles('home',true),CoopHeroSlides.editorIds()),
server:CoopSiteEditPatch.home(settings),
snapshot:siteEditorFormSnapshot('sub-home-settings')
};
}

let previewWaitTimer;
function showPreviewReadStatus(message,retry){
 const frame=document.getElementById('site-home-preview-frame');
 if(!frame)return;
 let notice=document.getElementById('home-preview-read-status');
 if(!notice){
   notice=document.createElement('div');notice.id='home-preview-read-status';
   notice.className='alert alert-light p-2';notice.setAttribute('role','status');
   (frame.closest('.home-visual-stage')||frame.parentElement).prepend(notice);
 }
 notice.hidden=!message;notice.textContent=message;
 if(retry){
   const button=document.createElement('button');button.type='button';button.className='btn btn-outline-secondary ms-2';
   button.textContent='다시 불러오기';button.onclick=()=>{button.disabled=true;retry();};notice.append(button);
 }
}
async function fetchHomeSettings() {
const runtime=g_adminMemberRuntime;
try {
CoopHomeVisualEditor.mount();
if(!getSiteEditorDraft('home').refresh().loaded)showPreviewReadStatus('홈페이지 설정을 불러오는 중입니다.');
// Do not replace original controls borrowed by a photo/link dialog, even when clean.
if(getSiteEditorDraft('home').refresh().loaded&&document.querySelector('dialog[open],.modal.show'))return;
await getSiteEditorDraft('home').load(() => readCurrentHomeSettings(runtime), data => { setHomeSettingsForm(data); bindHomePreviewInputs(); },{reload:true});
if(runtime!==g_adminMemberRuntime||!canAccessAdminMemberTab('site'))return;
if(!getSiteEditorDraft('home').refresh().loaded)throw Error('HOME_SETTINGS_NOT_READY');
if (!g_homeVisualStarted) {
g_homeVisualStarted = true;
window.setTimeout(() => {
  if(runtime!==g_adminMemberRuntime||!canAccessAdminMemberTab('site'))return;
  // Legal documents have their own preview. Defer the public home frame until
  // its pane is selected, even when settings were loaded by the deep link.
  const shell=document.getElementById('site-home-preview-shell');
  if(shell?.hidden&&CoopHomeVisualEditor.current()==='legal'){
    showPreviewReadStatus('');
    const start=new MutationObserver(()=>{
      if(shell.hidden)return;
      start.disconnect();
      if(runtime===g_adminMemberRuntime&&shell.isConnected&&canAccessAdminMemberTab('site'))
        void openHomePreview('hero',{preserveArea:true});
    });
    start.observe(shell,{attributes:true,attributeFilter:['hidden']});
    return;
  }
  void openHomePreview('hero',{preserveArea:true});
}, 0);
}
} catch (error) {
if(runtime!==g_adminMemberRuntime||!canAccessAdminMemberTab('site'))return;
showPreviewReadStatus('홈페이지 설정을 불러오지 못했습니다.',fetchHomeSettings);
}
}

function validateHomeCtaUrl(value, label) {
const safeValue = String(value || '').trim();
if (!safeValue || /^(https:\/\/|\/|#)/i.test(safeValue)) return safeValue;
throw new Error(`${label} 연결 주소는 https://, / 또는 #으로 시작해야 합니다.`);
}

function collectHomeSettingsPayload(previewOnly = false) {
const read = (id) => String(document.getElementById(id)?.value || '').trim();
let mode = String(document.querySelector('input[name="site-home-impact-mode"]:checked')?.value || 'total');
let regions = readHomeImpactRegions();
const regionError = mode === 'regions' && !regions.length ? '지역별 현황을 사용하려면 지역을 하나 이상 입력해 주세요.'
  : new Set(regions.map(item=>item.toLocaleLowerCase('ko-KR'))).size !== regions.length ? '같은 지역을 두 번 등록할 수 없습니다.' : '';
if(regionError){
 if(!previewOnly){CoopHomeVisualEditor.select('impact');throw new Error(regionError);}
 // Preview an incomplete region draft without moving the editor or mutating its input.
 regions=normalizeHomeImpactRegions(g_homeSettingsRecord?.impact_regions);
 if(mode==='regions'){
  const savedMode=g_homeSettingsRecord?.impact_display_mode;
  mode=savedMode==='village'||(savedMode==='regions'&&regions.length)?savedMode:'total';
 }
}
const readCta = (kind,label) => {
 const value=readHomeCtaValue(kind);
 if(!previewOnly)return validateHomeCtaUrl(value,label);
 try{return validateHomeCtaUrl(value,label);}
 catch(_){return g_homeSettingsRecord?.[kind+'_cta_url']||'';}
};
return {
...CoopHeroSlides.payload(previewOnly),
p_home_display_options: collectHomeEnhancements(CoopHeroVisual.payload(),comparisonPayload(readHomeComparisonDraft())),
p_signup_entry_path: document.querySelector('input[name="site-home-signup-entry"]:checked')?.value || 'signup',
p_home_layout_mode: read('site-home-layout-mode') || 'existing',
p_home_title_font: read('site-home-title-font') || 'legacy',
p_home_body_font: read('site-home-body-font') || 'legacy',
p_home_external_fonts: CoopHomeVisualEditor.readExternal(),
p_external_font_rights_confirmed: document.getElementById('site-home-external-rights-confirmed')?.checked === true,
p_expected_updated_at: g_homeSettingsRecord?.updated_at || null,
p_home_template: String(document.querySelector('input[name="site-home-template"]:checked')?.value || 'simple'),
p_hero_content_visible: document.getElementById('site-home-hero-content-visible')?.checked !== false,
p_hero_text_position: document.getElementById('site-home-hero-text-position')?.value || 'center',
p_hero_title: read('site-home-hero-title'),
p_hero_highlight: read('site-home-hero-highlight'),
p_hero_subtitle: read('site-home-hero-subtitle'),
p_hero_image_url: read('site-home-hero-image-url'),
p_hero_mobile_image_url: read('site-home-hero-mobile-image-url'),
p_hero_image_position: read('site-home-hero-image-position') || 'center',
p_hero_overlay_percent: Number(read('site-home-hero-overlay') || 50),
p_hero_text_align: read('site-home-hero-text-align') || 'center',
p_hero_cta_label: read('site-home-hero-cta-label'),
p_hero_cta_url: readCta('hero','메인 배너 버튼'),
p_impact_kicker: read('site-home-impact-kicker'),
p_impact_title: read('site-home-impact-title'),
p_impact_description: read('site-home-impact-description'),
p_impact_image_url: read('site-home-impact-image-url'),
p_impact_image_position: read('site-home-impact-image-position') || 'center',
p_impact_cta_label: read('site-home-impact-cta-label'),
p_impact_cta_url: readCta('impact','참여 안내 버튼'),
p_impact_display_mode: mode,
p_impact_regions: regions,
p_impact_visible: document.getElementById('site-home-impact-visible')?.checked !== false,
p_contact_name: read('site-home-contact-name'),
p_contact_role: read('site-home-contact-role'),
p_contact_phone: read('site-home-contact-phone'),
p_contact_email: read('site-home-contact-email'),
p_contact_address: read('site-home-contact-address')
};
}

function resumeHomeBanner(baseline,mine,latest,edits,draft){
 const plan=CoopSiteEditPatch.resumeDeck(mine,latest,edits);
 const fields=JSON.parse(baseline.snapshot);
 const source=fields.find(f=>f[0]==='site-home-slide-draft');
 if(!source)throw Error('배너 초안을 확인하지 못했습니다. 입력한 사진과 내용은 유지됩니다.');
 const original=JSON.parse(source[2]);
 root.CoopSiteInlineHost?.closeDialog();
 const deck=CoopHeroSlides.recoverDeck(plan);
 if(!deck)return;
 const form=CoopSiteEditPatch.home({...latest,hero_slides:deck.slides,home_display_options:{slides:deck.presentations}});
 const withDeck=(base,model)=>({...base,slide_order:model.slide_order,slides:model.slides});
 // Keep the expected values for other fields exactly as they were.
 source[2]=JSON.stringify({...original,...deck});
 const snapshot=JSON.stringify(fields);
 homeSettingsBaseline={...baseline,form:withDeck(baseline.form,form),server:withDeck(baseline.server,plan.saved),snapshot};
 draft.accept(snapshot);
}

async function saveHomeSettings() {
    if (!ERPNumberInput.reportContacts('site-home-contact-phone')) return;
  if(g_homeSettingsSaving||!canAccessAdminMemberTab('site'))return;
  const safety=siteEditorSafety(),draft=getSiteEditorDraft('home'),state=draft.refresh();
  const recovering=!!safety.status('home');
  if(!recovering&&(!state.loaded||state.loading||!state.dirty))return;
  g_homeSettingsSaving=true;draft.setBusy(true);CoopHeroSlides.setSaving(true);
  const runtime=g_adminMemberRuntime,context={owner:siteModalOwner(),runtime,area:root.CoopHomeVisualEditor?.current()};
  const current=()=>runtime===g_adminMemberRuntime&&context.owner===siteModalOwner()&&canAccessAdminMemberTab('site');
  try{
    if(recovering){await safety.recover('home');return;}
    const baseline=homeSettingsBaseline;
    if(!context.owner||!baseline)throw Error('현재 홈페이지 관리 권한과 설정을 확인해 주세요.');
    const coopId=String(runtime?.coop_id||'').trim(),folder='site-home/'+coopId;
    if(!coopId)throw Error('조합 정보를 확인할 수 없습니다.');
    const payload=collectHomeSettingsPayload();
    const styles=CoopSiteInlineHost.readStyles('home',true),ids=CoopHeroSlides.editorIds().slice();
    const slides=CoopHeroSlides.checkpoint().rows;
    const comparison=readHomeComparisonDraft();
    if(comparison?.mismatched)throw Error('비교할 발전소가 바뀌었습니다. 이 발전소에 쓸 사진을 다시 고르거나 사용을 확인해 주세요.');
    if(comparison&&['before','after'].some(k=>comparison[k].selected)&&!canPickHomeComparisonPhotos()){
      throw Error('비교할 운영 중인 발전소를 다시 확인해 주세요. 선택한 사진은 보관되어 있습니다.');
    }
    if(comparison)for(const k of ['before','after']){
      if(!comparison[k].url&&!comparison[k].file)throw Error('발전소의 설치 전 사진과 설치 후 사진을 모두 지정해 주세요.');
    }
    if(Object.keys(payload.p_home_external_fonts).length&&!payload.p_external_font_rights_confirmed){
      throw Error('외부 글꼴의 사용 권한과 이용 조건을 확인해 주세요.');
    }
    // Capture all text and precise File objects before an upload can yield.
    // Uploaded addresses touch this payload only, never the active form.
    const photos=['hero','hero-mobile','impact'].map(kind=>({
      kind,file:document.getElementById('site-home-'+kind+'-image-file')?.files?.[0]||null
    }));
    const submitted=siteEditorFormSnapshot('sub-home-settings');
    const sameForm=()=>siteEditorFormSnapshot('sub-home-settings')===submitted;
    const upload=async file=>{
      if(!current())throw Error('현재 홈페이지 관리 권한을 다시 확인해 주세요.');
      return uploadSiteEditorFile(file,folder);
    };
    root.CoopHomeEditorTools?.submitted('home');
    for(const [i,row] of slides.entries()){
      const slot=payload.p_hero_slides[i];
      if(row.file)slot.image_url=await upload(row.file);
      if(row.mobileFile)slot.mobile_image_url=await upload(row.mobileFile);
    }
    for(const {kind,file} of photos)if(file)payload['p_'+kind.replace('-','_')+'_image_url']=await upload(file);
    if(comparison){
      for(const key of ['before','after'])if(comparison[key].file)comparison[key].url=await upload(comparison[key].file);
      const selected=comparisonPayload(comparison);
      if(!selected)throw Error('설치 전과 후의 서로 다른 사진을 지정해 주세요.');
      const display=payload.p_home_display_options||{};
      payload.p_home_display_options={...display,enhancements:{card_effect:'off',activity_zoom:false,
        ...display.enhancements,comparison:[selected]}};
    }
    if(!current())return;
    const mine=CoopSiteEditPatch.homeForm(payload,styles,ids);
    const edits=CoopSiteEditPatch.delta('home',baseline.form,mine,baseline.server);
    if(!edits.length){
      homeSettingsBaseline={...baseline,snapshot:submitted};
      draft.accept(submitted);if(siteModalScopeCurrent(context))myAlert('저장할 변경사항이 없습니다.');return;
    }
    await resolveSiteEditorPatch('home',edits,mine,payload.p_external_font_rights_confirmed,context,sameForm,outcome=>{
      if(!current())return false;
      if(outcome.resume){resumeHomeBanner(baseline,mine,outcome.resume,outcome.edits,draft);return false;}
      const latest=outcome.result.latest,saved=CoopSiteEditPatch.home(latest);
      const changed=!sameForm();
      if(changed){
        const snapshot=JSON.parse(submitted);
        for(const {kind,file} of photos){
          if(!file)continue;
          const input=document.getElementById('site-home-'+kind+'-image-file');
          const hidden=document.getElementById('site-home-'+kind+'-image-url');
          const field=snapshot.find(x=>x[0]===hidden?.id);
          if(!field||input?.files?.[0]!==file||hidden.value!==field[2])continue;
          const next=mine.home[kind.replace('-','_')+'_image_url'];
          field[2]=hidden.value=next;
          const fileField=snapshot.find(x=>x[0]===input.id);if(fileField)fileField[2]=[];
          input.value='';CoopHeroSlides.resetPhotoSelection(input);
          const img=document.getElementById('site-home-'+kind+'-image-preview');
          if(img?.dataset.objectUrl){URL.revokeObjectURL(img.dataset.objectUrl);delete img.dataset.objectUrl;}
          setHomeImagePreview(kind,next);
        }
        const snapshotText=JSON.stringify(snapshot);
        homeSettingsBaseline={...CoopSiteEditPatch.rebase(baseline,mine,outcome.result.same_result===false?mine:saved,outcome.edits),snapshot:snapshotText};
        draft.accept(snapshotText);
      }else{setHomeSettingsForm(latest);draft.accept();}
      const impact=g_sectionDrafts?.find(row=>row.id==='impact'),previous=g_siteSections?.find(row=>row.id==='impact');
      if(impact&&previous&&impact.is_visible===previous.is_visible)impact.is_visible=latest.impact_visible;
      if(previous)previous.is_visible=latest.impact_visible;
      if(siteModalScopeCurrent(context))myAlert(outcome.result.same_result===false
        ? '기존 저장을 확인했습니다. 이후 서버에서 바뀐 설정이 있습니다.'
        : changed?'저장했습니다. 저장 중에 바꾼 내용과 사진은 초안에 남겨 두었습니다.':'저장했습니다.');
      queueHomePreviewUpdate();
      return true;
    });
  }catch(error){
    if(siteModalScopeCurrent(context))myAlert('메인 화면 저장: '+(error?.message||'다시 확인해 주세요.'),'warning');
  }finally{
    g_homeSettingsSaving=false;draft.setBusy(false);CoopHeroSlides.setSaving(false);
  }
}

function readHomePreviewFile(file) {
if (g_homePreviewFiles.has(file)) return g_homePreviewFiles.get(file);
const promise = new Promise((resolve, reject) => {
const reader = new FileReader();
reader.onload = () => resolve(String(reader.result || ''));
reader.onerror = reader.onabort = () => reject(new Error('미리보기 사진을 읽지 못했습니다.'));
reader.readAsDataURL(file);
});
g_homePreviewFiles.set(file, promise);
void promise.catch(()=>{if(g_homePreviewFiles.get(file)===promise)g_homePreviewFiles.delete(file);});
return promise;
}

let aboutPhotoPreviewRead=null;
function currentAboutPhotoPreviewRead() {
 const read=aboutPhotoPreviewRead;
 if(!read)return null;
 if(read.owner!==siteModalOwner()||read.runtime!==g_adminMemberRuntime||!canAccessAdminMemberTab('site')
    ||read.file!==document.getElementById('admin-about-img-file')?.files?.[0]){aboutPhotoPreviewRead=null;return null;}
 return read;
}

function syncAboutPhotoPreviewFeedback(area=root.CoopHomeVisualEditor?.current()) {
 const box=document.getElementById('admin-about-photo-preview-feedback');
 if(!box)return;
 const state=currentAboutPhotoPreviewRead();
 const active=area==='about'&&!root.frameElement?.hidden&&document.getElementById('tab-site')?.classList.contains('active');
 const reading=state?.phase==='reading'&&state.retry;
 const show=!!(active&&(reading||state?.phase==='error'));
 const text=box.querySelector('[role="status"]'),button=box.querySelector('button');
 const restoreFocus=!show&&!box.hidden&&active&&canAccessAdminMemberTab('site')&&box.contains(document.activeElement);
 if(show){
  const message=reading?'소개 사진을 다시 불러오는 중입니다…':'소개 사진 미리보기를 불러오지 못했습니다. 선택한 사진은 그대로입니다.';
  if(text.textContent!==message)text.textContent=message;
  if(button.getAttribute('aria-disabled')!==String(!!reading))button.setAttribute('aria-disabled',String(!!reading));
 }
 if(box.hidden===show)box.hidden=!show;
 if(restoreFocus){
  const input=document.getElementById('admin-about-img-file');
  const target=input?.getClientRects().length?input:document.querySelector('[data-home-quick-area="about"]');
  target?.focus({preventScroll:true});
 }
}

function readAboutPhotoForPreview(file, retry=false) {
 const current=currentAboutPhotoPreviewRead();
 if(current?.file===file&&(!retry||current.phase!=='error'))return current;
 if(retry)g_homePreviewFiles.delete(file);
 const read={file,owner:siteModalOwner(),runtime:g_adminMemberRuntime,phase:'reading',retry,url:null};
 aboutPhotoPreviewRead=read;
 read.promise=siteEditorSafety().limited(async()=>{
  const url=await readHomePreviewFile(file);
  if(!url||!file.size)throw Error('미리보기 사진을 읽지 못했습니다.');
  await new Promise((resolve,reject)=>{
   const sample=new Image();
   sample.onload=()=>sample.naturalWidth?resolve():reject(Error('미리보기 사진을 표시하지 못했습니다.'));
   sample.onerror=()=>reject(Error('미리보기 사진을 표시하지 못했습니다.'));
   sample.src=url;
  });
  return url;
 }).then(url=>{
  read.url=url;read.phase='ready';return url;
 }).catch(()=>{
  read.phase='error';return null;
 }).finally(()=>{
  if(currentAboutPhotoPreviewRead()===read)syncAboutPhotoPreviewFeedback();
 });
 syncAboutPhotoPreviewFeedback();
 return read;
}

function retryAboutPhotoPreview() {
 const current=currentAboutPhotoPreviewRead();
 if(!current||current.phase!=='error'||root.CoopHomeVisualEditor?.current()!=='about'||root.frameElement?.hidden)return;
 readAboutPhotoForPreview(current.file,true);
 queueHomePreviewUpdate();
}

function collectAboutPreviewDraft() {
if(!getSiteEditorDraft('about').refresh().loaded)return null;
const about = {
title:document.getElementById('admin-about-title').value,
subtitle:document.getElementById('admin-about-subtitle').value,
content:root.CoopAboutDesign.pack(sanitizeAboutHtml(document.getElementById('admin-about-content').value),document.getElementById('admin-about-design').value),
list_items:document.getElementById('admin-about-list').value,
text_styles:CoopSiteInlineHost.readStyles('about'),
image_url:document.getElementById('admin-about-img').value
};
if(hcrecAboutEditorAllowed())about.presentation=readHcrecAboutPresentation();
return about;
}

async function collectSitePreviewDraft(includeLocalFiles = true) {
const result = {};
if (g_siteInitialSectionsRequested) result.sections = getSortedSectionDrafts().map(row => ({ id:row.id, is_visible:row.is_visible, display_order:row.display_order }));
window.CoopHomeVisualEditor?.syncOrder(result.sections);
if (g_homePreviewImpactSource === 'home') {
const impact = result.sections?.find(row => row.id === 'impact');
if (impact) impact.is_visible = document.getElementById('site-home-impact-visible')?.checked !== false;
}
if (g_siteCertificationsLoaded) {
result.certifications = g_siteCertifications.map(row => ({ ...row }));
const read = id => String(document.getElementById(id)?.value || '').trim();
const name = read('site-certification-name');
if (name) {
const item = { id:read('site-certification-id') || 'preview-new', name, issuer:read('site-certification-issuer'), certificate_no:read('site-certification-number'), issued_on:read('site-certification-issued-on'), valid_until:read('site-certification-valid-until'), image_url:read('site-certification-image-url'), public_url:normalizeAdminHttpUrl(read('site-certification-public-url')), display_order:Number(read('site-certification-order') || 100), is_visible:document.getElementById('site-certification-visible').checked, is_featured:document.getElementById('site-certification-featured').checked };
const file = document.getElementById('site-certification-image-file')?.files?.[0];
if (includeLocalFiles && file) item.image_url = await readHomePreviewFile(file);
result.certifications = result.certifications.filter(row => String(row.id) !== item.id).concat(item);
}
result.certifications = result.certifications.filter(row => row.is_visible).sort((a,b) => a.display_order-b.display_order);
}
if (document.getElementById('activityModal')?.classList.contains('show')) {
const cover = activityGalleryItems[0];
result.activity = { id:document.getElementById('activity-id').value || 'preview-new', title:document.getElementById('activity-title').value, text_styles:CoopSiteInlineHost.readStyles('activities'), event_date:document.getElementById('activity-date').value, content:sanitizeAboutHtml(document.getElementById('activity-content').value), file_url:cover?.url || cover?.previewUrl || '', is_current:document.getElementById('activity-visible').checked };
// File handles are cloned only into the live preview. Do not encode the
// gallery on every keystroke or put it in the bootstrap storage snapshot.
if (includeLocalFiles) result.activity.preview_gallery = activityGalleryItems.map(item =>
  item.kind==='file' ? {key:activityFileId(item.file),file:item.file} : {url:item.url||item.previewUrl||''});
}
return result;
}

async function collectHomePreviewSettings(includeLocalFiles = true) {
const payload = collectHomeSettingsPayload(true);
const comparison = includeLocalFiles ? readHomeComparisonDraft() : null;
if (comparison) {
for (const key of ['before','after']) {
const entry = comparison[key];
if (!comparison.mismatched && entry.file && entry.file.size<=10*1024*1024 && /^image\/(png|jpeg|webp|gif|avif)$/.test(entry.file.type)) entry.url = await readHomePreviewFile(entry.file);
}
payload.p_home_display_options = collectHomeEnhancements(payload.p_home_display_options,comparisonPayload(comparison));
}
const editor = window.CoopHeroVisual?.editor();
const isPhone = document.getElementById('site-home-preview-shell')?.classList.contains('is-mobile') === true;
const settings = {
...g_homeSettingsRecord,
signup_entry_path: payload.p_signup_entry_path,
home_layout_mode: sectionPreviewLayout(payload),
home_title_font: payload.p_home_title_font,
home_body_font: payload.p_home_body_font,
home_external_fonts: payload.p_home_external_fonts,
text_styles:CoopSiteInlineHost.readStyles('home',true),
home_template: payload.p_home_template,
home_display_options: payload.p_home_display_options,
hero_content_visible: payload.p_hero_content_visible,
hero_text_position: payload.p_hero_text_position,
hero_title: payload.p_hero_title,
hero_highlight: payload.p_hero_highlight,
hero_subtitle: payload.p_hero_subtitle,
hero_image_url: payload.p_hero_image_url,
hero_mobile_image_url: payload.p_hero_mobile_image_url,
hero_image_position: payload.p_hero_image_position,
hero_overlay_percent: payload.p_hero_overlay_percent,
hero_text_align: payload.p_hero_text_align,
hero_cta_label: payload.p_hero_cta_label,
hero_cta_url: payload.p_hero_cta_url,
impact_kicker: payload.p_impact_kicker,
impact_title: payload.p_impact_title,
impact_description: payload.p_impact_description,
impact_image_url: payload.p_impact_image_url,
impact_image_position: payload.p_impact_image_position,
impact_cta_label: payload.p_impact_cta_label,
impact_cta_url: payload.p_impact_cta_url,
impact_display_mode: payload.p_impact_display_mode,
impact_regions: payload.p_impact_regions,
impact_visible: payload.p_impact_visible,
contact_name: payload.p_contact_name,
contact_role: payload.p_contact_role,
contact_phone: payload.p_contact_phone,
contact_email: payload.p_contact_email,
contact_address: payload.p_contact_address
};
const useDesktopImage = settings.home_display_options?.hero?.mobile_image_source === 'desktop';
if (includeLocalFiles) for (const kind of ['hero', 'impact', 'hero-mobile']) {
if (kind === 'hero-mobile' && (!isPhone || useDesktopImage)) continue;
if (kind === 'hero' && isPhone && !useDesktopImage && (document.getElementById('site-home-hero-mobile-image-file')?.files?.length || settings.hero_mobile_image_url)) continue;
const file = document.getElementById(`site-home-${kind}-image-file`)?.files?.[0] || null;
if(file){
 const field=kind==='hero-mobile'?'hero_mobile_image_url':`${kind}_image_url`;
 if(kind==='impact')settings[field]=await readHomePreviewFile(file);
 else settings[field]=await readHomePreviewFile(file).catch(()=>settings[field]);
}
}
settings.site_preview = await collectSitePreviewDraft(includeLocalFiles);
settings.site_preview.photo_inspect = document.getElementById('site-home-photo-preview-mode')?.getAttribute('aria-pressed') === 'true';
settings.site_preview.photo_controller = true;
const linkedSlides={hero_slides_enabled:payload.p_hero_slides_enabled,hero_slides:payload.p_hero_slides,
 hero_autoplay:payload.p_hero_autoplay,hero_banner_link:payload.p_hero_banner_link};
Object.assign(settings,includeLocalFiles
 ? await CoopHeroSlides.preview(readHomePreviewFile,{slideId:editor?.slideId||'',device:isPhone?'mobile':'desktop'}).catch(()=>linkedSlides)
 : linkedSlides);
settings.inline_fields = window.CoopSiteInlineHost?.collect() || {};
settings.mobile_editor = editor;
return settings;
}

function getHomePreviewUrl() {
const configured = String(g_homeSettingsRecord?.public_home_url || '').trim();
const host = location.hostname.replace(/^erp\./i, 'www.');
const url = configured ? new URL(configured) : new URL(`${location.protocol}//${host}/`);
// Match the existing Worker canonical route before establishing the iframe peer.
// A redirected frame keeps its original src attribute, so targeting www after
// its 308 to the bare domain loses every draft/flush message. No wildcard peer.
if (url.hostname === 'www.hcrec.kr') url.hostname = 'hcrec.kr';
return url;
}

function postHomePreviewMessage(message) {
const frame = document.getElementById('site-home-preview-frame');
const targetWindow = g_homePreviewSourceWindow || frame?.contentWindow;
if ((!targetWindow && !g_homePreviewChannel) || !frame?.src) return;
const targetOrigin = new URL(frame.src).origin;
// The iframe is authoritative; the channel is only a fallback.
if (targetWindow) targetWindow.postMessage(message, targetOrigin);
else g_homePreviewChannel.postMessage(message);
}

let homePreviewAboutPeer=null, homePreviewAboutSent=null;
function acceptHomePreviewReady(frame,aboutPreview) {
 window.clearTimeout(previewWaitTimer);showPreviewReadStatus('');
 homePreviewAboutSent=null;
 homePreviewAboutPeer=aboutPreview===true?{frame,src:frame.src}:null;
}

function aboutPreviewSentIn(context) {
 const sent=homePreviewAboutSent;
 return sent?.frame===context.frame&&sent.src===context.src&&sent.owner===context.owner&&sent.actor===context.actor?sent:null;
}

function homePreviewSendContext() {
 const frame=document.getElementById('site-home-preview-frame'), owner=g_adminMemberRuntime;
 if(!frame?.src||!canAccessAdminMemberTab('site'))return null;
 const src=frame.src, revision=g_homePreviewRevision, actor=siteModalOwner();
 return {frame,src,owner,actor,revision,current:()=>revision===g_homePreviewRevision&&owner===g_adminMemberRuntime&&actor===siteModalOwner()
  &&frame===document.getElementById('site-home-preview-frame')&&src===frame.src&&canAccessAdminMemberTab('site')};
}

function snapshotAboutPreview(context) {
 if(!context?.current())return null;
 try{
  const about=collectAboutPreviewDraft();
  if(!about)return null;
  const file=document.getElementById('admin-about-img-file')?.files?.[0];
  const read=file?readAboutPhotoForPreview(file):null;
  const fallback=file?(aboutPreviewSentIn(context)?.image_url??about.image_url):about.image_url;
  return {value:()=>({...about,image_url:read?.url??fallback}),pending:read?.phase==='reading'?read.promise:null};
 }catch(error){if(context.current())CoopSafeLog.warn('[snapshotAboutPreview] failed:',error);return null;}
}

function sendAboutPreviewSettings(context=homePreviewSendContext(), draft=snapshotAboutPreview(context)) {
 if(!draft)return;
 const publish=()=>{
  if(!context.current())return;
  try{
   const about=draft.value();
   const {image_url,...fields}=about, signature=JSON.stringify(fields);
   const sent=aboutPreviewSentIn(context);
   if(sent?.image_url===image_url&&sent.signature===signature)return;
   postHomePreviewMessage({type:'coop-home-preview-about',revision:context.revision,about});
   homePreviewAboutSent={frame:context.frame,src:context.src,owner:context.owner,actor:context.actor,image_url,signature};
  }catch(error){CoopSafeLog.warn('[sendAboutPreviewSettings] failed:',error);}
 };
 publish();
 if(draft.pending)void draft.pending.then(url=>{if(url)publish();});
}

function supportsSeparateAbout(context) {
 const peer=homePreviewAboutPeer;
 return peer?.frame===context.frame&&peer.src===context.src;
}

async function sendFullHomePreviewSettings(context,draft) {
 try{
  const settings=await collectHomePreviewSettings();
  if(!context.current())return;
  const publish=about=>postHomePreviewMessage({type:'coop-home-preview-settings',settings:{
   ...settings,preview_revision:context.revision,
   site_preview:about?{...settings.site_preview,about}:settings.site_preview
  }});
  const initial=supportsSeparateAbout(context)?null:draft?.value();
  // Old peers cannot consume a partial About message. Send the usable page
  // immediately, then replay this same revision with the local photo if ready.
  publish(initial);
  if(initial&&draft.pending)void draft.pending.then(url=>{
   if(url&&url!==initial.image_url&&context.current()&&!supportsSeparateAbout(context))publish(draft.value());
  }).catch(error=>{if(context.current())CoopSafeLog.warn('[sendFullHomePreviewSettings] failed:',error);});
 }catch(error){if(context.current())CoopSafeLog.warn('[sendHomePreviewSettings] failed:',error);}
}

function sendHomePreviewSettings({waitForAbout=false}={}) {
 const context=homePreviewSendContext();
 if(!context)return;
 const draft=snapshotAboutPreview(context);
 sendAboutPreviewSettings(context,draft);
 const full=sendFullHomePreviewSettings(context,draft);
 return waitForAbout&&supportsSeparateAbout(context)?undefined:full;
}

function queueHomePreviewUpdate() {
updateHomeComparisonHint();
g_homePreviewRevision++;
window.clearTimeout(g_homePreviewTimer);
g_homePreviewTimer = window.setTimeout(sendHomePreviewSettings, 180);
}

function bindHomePreviewInputs() {
const pane = document.getElementById('site-home-visual-workspace') || document.getElementById('sub-home-settings');
if (!pane || pane.dataset.previewBound === 'true') return;
pane.dataset.previewBound = 'true';
pane.addEventListener('input', (event) => {
if (event.target.closest('#site-home-preview-modal')) return;
queueHomePreviewUpdate();
});
pane.addEventListener('change', (event) => {
if (event.target.closest('#site-home-preview-modal')) return;
if (event.target.id === 'site-home-impact-visible') g_homePreviewImpactSource = 'home';
queueHomePreviewUpdate();
});
}

function setHomePreviewDevice(device) {
const isMobile = device === 'mobile';
document.getElementById('site-home-preview-shell')?.classList.toggle('is-mobile', isMobile);
document.getElementById('site-home-preview-desktop')?.classList.toggle('active', !isMobile);
document.getElementById('site-home-preview-mobile')?.classList.toggle('active', isMobile);
queueHomePreviewUpdate();
}

let sitePreviewNavigationRevision = 0;
let sitePreviewManagedIntent = null;
async function openHomePreview(sectionId = 'hero', options = {}) {
try {
const sectionPreview=options.sectionPreview===true;
if(sectionPreview&&(!syncSectionEditorOwner()||!g_sectionDrafts.some(row=>row.id===sectionId)))return;
const previewOwner = g_adminMemberRuntime;
const navigationRevision = options.preserveArea ? sitePreviewNavigationRevision : ++sitePreviewNavigationRevision;
if (!options.preserveArea&&!sectionPreview) CoopHomeVisualEditor.select(sectionId);
const currentArea=()=>window.CoopHomeVisualEditor?.current();
const startArea=currentArea();
if (!options.preserveArea) {
  sitePreviewManagedIntent = {owner:previewOwner,area:sectionId,selection:startArea,sectionPreview};
}
const staleNavigation = () => previewOwner !== g_adminMemberRuntime ||
  navigationRevision !== sitePreviewNavigationRevision || (sectionPreview&&currentArea()!==startArea);
const postNavigation=(frame,area,previewOnly)=>{
  if(previewOnly&&window.matchMedia?.('(max-width: 767px)').matches){
    const view=document.querySelector('[data-home-pane-select="preview"]');
    view?.click();view?.focus({preventScroll:true});
  }
  frame.contentWindow?.postMessage({type:'coop-home-preview-navigate',area,previewOnly},new URL(frame.src).origin);
};
const existingFrame = document.getElementById('site-home-preview-frame');
if (existingFrame?.getAttribute('src')) {
if (options.preserveArea) return; // Background boot must not undo an explicit visit.
await sendHomePreviewSettings({waitForAbout:sectionId==='about'&&!sectionPreview});
if (staleNavigation()) return;
postNavigation(existingFrame,sectionId,sectionPreview);
return;
}
if(!getSiteEditorDraft('home').refresh().loaded)await fetchHomeSettings();
if (staleNavigation()) return;
if (options.preserveArea && document.getElementById('site-home-preview-frame')?.getAttribute('src')) return;
if (!getSiteEditorDraft('home').refresh().loaded) return;
const previewPayload = collectHomeSettingsPayload(true);
const frame = document.getElementById('site-home-preview-frame');
const url = getHomePreviewUrl();
// Native iframe fragments can scroll the editor's ancestors; navigate inside the preview after its handshake instead.
url.hash = '';
url.searchParams.set('home_preview', '1');
url.searchParams.set('v', ADMIN_MEMBER_VERSION);
const previewLayoutJson = JSON.stringify({
home_layout_mode: sectionPreviewLayout(previewPayload),
home_title_font: previewPayload.p_home_title_font,
home_body_font: previewPayload.p_home_body_font,
home_template: previewPayload.p_home_template,
impact_display_mode: previewPayload.p_impact_display_mode,
impact_regions: previewPayload.p_impact_regions,
impact_visible: previewPayload.p_impact_visible
});
const previewLayoutBytes = new TextEncoder().encode(previewLayoutJson);
let previewLayoutBinary = '';
previewLayoutBytes.forEach((byte) => { previewLayoutBinary += String.fromCharCode(byte); });
url.searchParams.set('home_preview_layout', btoa(previewLayoutBinary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''));
if (g_homePreviewStorageKey) {
try { sessionStorage.removeItem(g_homePreviewStorageKey); } catch (_) {}
g_homePreviewStorageKey = '';
}
if (url.origin === window.location.origin) {
try {
const storageToken = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
g_homePreviewStorageKey = `coop-home-preview-draft:${storageToken}`;
const initialHomeDraft = await collectHomePreviewSettings(false);
delete initialHomeDraft.site_preview; // Content/legal/news drafts stay in the live iframe message channel only.
delete initialHomeDraft.inline_fields;
delete initialHomeDraft.hero_slides; // New caption/file drafts stay in the live peer channel only.
delete initialHomeDraft.hero_banner_link;
sessionStorage.setItem(g_homePreviewStorageKey, JSON.stringify(initialHomeDraft));
url.searchParams.set('home_preview_token', storageToken);
} catch (error) {
CoopSafeLog.warn("[home preview] session draft failed:", error);
}
}
if (g_homePreviewChannel) g_homePreviewChannel.close();
g_homePreviewChannel = null;
if (typeof BroadcastChannel === 'function') {
const channelId = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
url.searchParams.set('home_preview_channel', channelId);
g_homePreviewChannel = new BroadcastChannel(`coop-home-preview-${channelId}`);
g_homePreviewChannel.addEventListener('message', (event) => {
if (event.data?.type === 'coop-home-preview-ready') {
 const frame=document.getElementById('site-home-preview-frame');
 if(frame?.src)acceptHomePreviewReady(frame,event.data.aboutPreview);
 window.setTimeout(sendHomePreviewSettings,0);
}
});
}
if (frame) {
g_homePreviewSourceWindow = null;
homePreviewAboutPeer=null;homePreviewAboutSent=null;
const frameUrl=url.toString();
frame.onload = () => window.setTimeout(async () => {
if (previewOwner !== g_adminMemberRuntime || frame.getAttribute('src') !== frameUrl) return;
const intent=sitePreviewManagedIntent;
await sendHomePreviewSettings({waitForAbout:currentArea()==='about'&&!intent?.sectionPreview});
if (previewOwner !== g_adminMemberRuntime || frame.getAttribute('src') !== frameUrl) return;
const selected = currentArea();
// A newer click can arrive while the iframe is still loading; its early
// postMessage may be lost. Apply that intent again on the current frame only.
const latest = sitePreviewManagedIntent?.owner === previewOwner&&sitePreviewManagedIntent.selection===selected ? sitePreviewManagedIntent : null;
const area = latest?.area || (Object.hasOwn(CoopHomeDesign.sectionOrder,selected)?selected:'hero');
postNavigation(frame,area,latest?.sectionPreview===true);
}, 80);
window.clearTimeout(previewWaitTimer);
showPreviewReadStatus('');
previewWaitTimer=window.setTimeout(()=>{
 if(previewOwner!==g_adminMemberRuntime||frame.getAttribute('src')!==frameUrl||!canAccessAdminMemberTab('site'))return;
 showPreviewReadStatus('미리보기를 불러오지 못했습니다.',()=>{
   if(previewOwner!==g_adminMemberRuntime||!canAccessAdminMemberTab('site'))return;
   frame.removeAttribute('src');
   void openHomePreview(currentArea()||'hero',{preserveArea:true});
 });
},15000);
frame.src = frameUrl;
}
if (!options.preserveArea&&!sectionPreview) CoopHomeVisualEditor.select(sectionId, false);
} catch (error) {
showPreviewReadStatus('미리보기를 열 수 없습니다.',()=>void openHomePreview(sectionId,options));
}
}

function aboutHtmlToEditableText(rawHtml) {
const raw = String(rawHtml || '');
if (!/<\/?(?:p|br|strong|b|em|i|u|h[1-6]|ul|ol|li|blockquote|a)\b/i.test(raw)) {
return raw.replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').trim();
}
const doc = new DOMParser().parseFromString(`<div>${sanitizeAboutHtml(raw)}</div>`, 'text/html');
const root = doc.body.firstElementChild;
if (!root) return '';
root.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
return String(root.textContent || '')
.replace(/\u00a0/g, ' ')
.replace(/[ \t]+\n/g, '\n')
.replace(/\n[ \t]+/g, '\n')
.replace(/\n{3,}/g, '\n\n')
.trim();
}

function parseAboutListItems(rawValue) {
const raw = CoopTextStyles.editableList(rawValue).value.trim();
if (!raw) return [];
return raw.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

function revokeAboutPreviewObjectUrl() {
if (!g_aboutPreviewObjectUrl) return;
URL.revokeObjectURL(g_aboutPreviewObjectUrl);
g_aboutPreviewObjectUrl = '';
}

function setAboutImageStatus(message) {
const status = document.getElementById('admin-about-img-status');
if (status) status.textContent = String(message || '');
}

function previewAboutImageFile() {
const input = document.getElementById('admin-about-img-file');
const file = window.CoopHeroSlides?.acceptPhotoFile(input);
if (!file) return; // Invalid replacements restore the last accepted File.
revokeAboutPreviewObjectUrl();
g_aboutPreviewObjectUrl = URL.createObjectURL(file);
setAboutImageStatus('새 사진을 선택했습니다. 저장하면 홈페이지에 반영됩니다.');
updateTotalPreview();
readAboutPhotoForPreview(file);
queueHomePreviewUpdate();
window.setTimeout(sendAboutPreviewSettings,0);
}

function clearAboutImage() {
const fileInput = document.getElementById('admin-about-img-file');
const urlInput = document.getElementById('admin-about-img');
if (fileInput) fileInput.value = '';
window.CoopHeroSlides?.resetPhotoSelection(fileInput);
aboutPhotoPreviewRead=null;
syncAboutPhotoPreviewFeedback();
if (urlInput) urlInput.value = '';
revokeAboutPreviewObjectUrl();
setAboutImageStatus('사진을 사용하지 않도록 선택했습니다. 저장하면 홈페이지에 반영됩니다.');
updateTotalPreview();
getSiteEditorDraft('about').refresh();
queueHomePreviewUpdate();
// Do not wait for unrelated preview files to be read just to hide this image.
homePreviewAboutSent=null;
postHomePreviewMessage({type:'coop-home-preview-about-photo-clear',revision:g_homePreviewRevision});
void sendAboutPreviewSettings();
}

function isManagedAboutImageUrl(url, coopId) {
const safeUrl = String(url || '');
const safeCoopId = String(coopId || '').trim();
return Boolean(safeCoopId && safeUrl.includes(`/assets/site-home/${safeCoopId}/about/`));
}


function isAboutSettingsReadCurrent(read) {
return aboutSettingsRead===read && !read.cancelled && siteModalScopeCurrent(read)
&& document.getElementById('sub-about')===read.body;
}
function hcrecAboutEditorAllowed() {
return root.CoopAboutPresentation?.supportsPresentation(g_adminMemberRuntime)===true && canAccessAdminMemberTab('site');
}
function readHcrecAboutPresentation() {
const helper=root.CoopHcrecAbout;
return helper.sanitize(Object.fromEntries(helper.keys.map(key=>[key,document.getElementById('hcrec-about-'+key)?.value])));
}
function loadHcrecAboutPresentation(value) {
const helper=root.CoopHcrecAbout,panel=document.getElementById('hcrec-about-settings');
if(!panel||!helper)return;
panel.hidden=!hcrecAboutEditorAllowed();
const clean=panel.hidden?{}:helper.sanitize(value);
for(const key of helper.keys){const field=document.getElementById('hcrec-about-'+key);if(field)field.value=clean[key]||'';}
}
function bindHcrecAboutPresentation() {
const panel=document.getElementById('hcrec-about-settings');if(!panel)return;
panel.addEventListener('input',()=>{if(hcrecAboutEditorAllowed())queueTotalPreviewUpdate();});
panel.addEventListener('change',()=>{if(hcrecAboutEditorAllowed())queueTotalPreviewUpdate();});
panel.addEventListener('click',event=>{
 const key=event.target.closest('[data-about-edit]')?.dataset.aboutEdit;
 if(!key||!hcrecAboutEditorAllowed())return;
 const status=document.getElementById('hcrec-about-edit-status');
 status.hidden=root.CoopSiteInlineHost?.startAboutField?.(key)===true;
 status.textContent=status.hidden?'':'미리보기를 먼저 연 뒤 다시 눌러 주세요.';
});
}
function bindAboutDesignEditor() {
const panel=document.getElementById('about-chatgpt-guide'),setting=document.getElementById('admin-about-design');
if(!panel||!setting||!root.CoopAboutDesignEditor)return;
const read=id=>document.getElementById('admin-about-'+id)?.value||'';
aboutDesignEditor=root.CoopAboutDesignEditor.mount(panel,{
 context:()=>({owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:'about'}),
 current:siteModalScopeCurrent,
 flush:()=>root.CoopSiteInlineHost.flush(),
 read:()=>{
  const photo=document.getElementById('admin-about-img-file')?.files?.[0]||null;
  const url=g_aboutPreviewObjectUrl||read('img');
  const hasPhoto=hcrecAboutEditorAllowed()?!!root.CoopHcrecAbout.imageUrl(url,true):!!url;
  return {title:read('title'),subtitle:read('subtitle'),content:sanitizeAboutHtml(read('content')),list:read('list'),
    design:setting.value,hasPhoto,photo,snapshot:siteEditorFormSnapshot('sub-about'),
    defaultPhoto:hcrecAboutEditorAllowed()?readHcrecAboutPresentation().photo:'right'};
 },
 sample:()=>document.getElementById('about-settings-preview'),
 refreshSample:updateTotalPreview,
 apply:value=>{setting.value=value;getSiteEditorDraft('about').refresh();updateTotalPreview();queueHomePreviewUpdate();}
});
}
function cancelAboutSettingsRead() {
const read=aboutSettingsRead;
if(!read)return Promise.resolve(false);
read.cancelled=true;read.controller.abort();window.clearTimeout(read.timer);
aboutSettingsReadMessage='조합 소개를 다시 불러와 주세요.';
read.release({cancelled:true});
// Let the original draft controller release its pending lock before a new
// scoped request starts. Never let an old finally release a newer request.
return read.promise;
}
function fetchAboutSettings() {
const context={owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:root.CoopHomeVisualEditor?.current(),body:document.getElementById('sub-about')};
if(!context.body||!siteModalScopeCurrent(context))return Promise.resolve(false);
if(aboutSettingsRead){
if(isAboutSettingsReadCurrent(aboutSettingsRead))return aboutSettingsRead.promise;
return cancelAboutSettingsRead().then(()=>siteModalScopeCurrent(context)?fetchAboutSettings():false);
}
const draft=getSiteEditorDraft('about'),state=draft.refresh();
if(state.loaded||state.dirty||state.loading||state.busy)return Promise.resolve(false);
const read={...context,controller:new AbortController(),release:null,timer:0,promise:null,cancelled:false,timedOut:false};
aboutSettingsRead=read;aboutSettingsReadMessage='';
const stopped=new Promise(resolve=>{
read.release=resolve;
read.timer=window.setTimeout(()=>{read.timedOut=true;read.controller.abort();resolve({timedOut:true});},15000);
});
read.promise=draft.load(async () => {
if(!isAboutSettingsReadCurrent(read))throw Error('ABOUT_READ_CANCELLED');
const result=await Promise.race([scopeAdminTenant(_supabase.from('site_about').select('*')).limit(1).abortSignal(read.controller.signal),stopped]);
if(!isAboutSettingsReadCurrent(read)||result?.cancelled)throw Error('ABOUT_READ_CANCELLED');
if(read.timedOut||result?.timedOut)throw Error('ABOUT_READ_TIMEOUT');
if(result.error)throw result.error;
if(!Array.isArray(result.data))throw Error('ABOUT_READ_INVALID');
return result.data[0] || {};
}, row => {
if(!isAboutSettingsReadCurrent(read))throw Error('ABOUT_READ_CANCELLED');
applyAboutSettingsForm(row);
}).then(applied=>{
if(applied&&isAboutSettingsReadCurrent(read))queueHomePreviewUpdate();
return applied;
}).catch(error=>{
if(isAboutSettingsReadCurrent(read)){
CoopSafeLog.error('[fetchAboutSettings] failed:',error);
aboutSettingsReadMessage=read.timedOut?'조회가 지연되었습니다. 다시 불러오기를 눌러 주세요.':'조합 소개를 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.';
draft.refresh();
}
return false;
}).finally(()=>{
window.clearTimeout(read.timer);
if(aboutSettingsRead===read){aboutSettingsRead=null;draft.refresh();}
});
return read.promise;
}

function collectAboutSettings(photoUrl) {
const read=id=>document.getElementById('admin-about-'+id).value;
const text=id=>read(id).replace(/\r\n/g,'\n').trim();
return {
title:text('title'),subtitle:text('subtitle'),content:root.CoopAboutDesign.pack(sanitizeAboutHtml(read('content')),read('design')),
list_items:read('list'),image_url:String(photoUrl??read('img')).trim(),text_styles:CoopSiteInlineHost.readStyles('about',true),
...(hcrecAboutEditorAllowed()?{presentation:readHcrecAboutPresentation()}:{})
};
}

function applyAboutSettingsForm(row) {
const titleEl = document.getElementById('admin-about-title');
const subtitleEl = document.getElementById('admin-about-subtitle');
const contentEl = document.getElementById('admin-about-content');
const listEl = document.getElementById('admin-about-list');
const imgEl = document.getElementById('admin-about-img');
const fileEl = document.getElementById('admin-about-img-file');
if (!titleEl || !subtitleEl || !contentEl || !listEl || !imgEl) return;
revokeAboutPreviewObjectUrl();
if (fileEl) fileEl.value = '';
window.CoopHeroSlides?.resetPhotoSelection(fileEl);
aboutPhotoPreviewRead=null;
syncAboutPhotoPreviewFeedback();
titleEl.value = aboutHtmlToEditableText(row.title || '');
CoopSiteInlineHost.setStyles('about',row.text_styles || {});
subtitleEl.value = aboutHtmlToEditableText(row.subtitle || '');
const unpacked=root.CoopAboutDesign.unpack(row.content);
contentEl.value = unpacked.content;
document.getElementById('admin-about-design').value=unpacked.design;
listEl.value = row.list_items || '';
imgEl.value = row.image_url || '';
loadHcrecAboutPresentation(row.presentation);
g_aboutOriginalImageUrl = imgEl.value;
setAboutImageStatus(g_aboutOriginalImageUrl ? '현재 홈페이지에서 사용 중인 사진입니다.' : '저장된 사진이 없습니다.');
aboutSettingsBaseline={form:CoopSiteEditPatch.about(collectAboutSettings()),server:CoopSiteEditPatch.about(row)};
if (typeof updateTotalPreview === 'function') updateTotalPreview();
}

function queueTotalPreviewUpdate() {
queueHomePreviewUpdate();
if (totalPreviewUpdateTimer) {
window.clearTimeout(totalPreviewUpdateTimer);
}
totalPreviewUpdateTimer = window.setTimeout(() => {
totalPreviewUpdateTimer = null;
updateTotalPreview();
}, 120);
}

function updateTotalPreview() {
const title = document.getElementById('admin-about-title').value;
const subtitle = document.getElementById('admin-about-subtitle').value;
const content = document.getElementById('admin-about-content').value;
const listText = document.getElementById('admin-about-list').value;
const imgUrl = g_aboutPreviewObjectUrl || document.getElementById('admin-about-img').value;

document.getElementById('prev-title').textContent = title;
document.getElementById('prev-subtitle').textContent = subtitle;
document.getElementById('prev-content').innerHTML = sanitizeAboutHtml(content);

const listEl = document.getElementById('prev-list');
root.CoopAboutDesign.renderList(listEl,listText,CoopSiteInlineHost.readStyles('about').aboutList);
root.CoopTextStyles?.adapt(listEl);

const imgEl = document.getElementById('prev-img');
const aboutHelper=root.CoopHcrecAbout;
if(hcrecAboutEditorAllowed()){
const preview=document.getElementById('about-settings-preview');
const safe=aboutHelper.imageUrl(imgUrl,true);
const shown=safe?(aboutHelper.imageUrl(root.CoopDisplayImages?.display(safe),true)||safe):'';
aboutHelper.decorate(preview,preview.querySelector('[data-about-text]'),preview.querySelector('[data-about-photo]'),imgEl,readHcrecAboutPresentation(),shown);
imgEl.style.display=shown?'block':'none';
const styles=CoopSiteInlineHost.readStyles('about');
if(styles.aboutTitle?.length)root.CoopTextStyles?.paint(document.getElementById('prev-title'),title,styles.aboutTitle);
if(styles.aboutSubtitle?.length)root.CoopTextStyles?.paint(document.getElementById('prev-subtitle'),subtitle,styles.aboutSubtitle);
}
else if(imgUrl) { imgEl.src = window.CoopDisplayImages?.display(imgUrl)||imgUrl; imgEl.style.display = 'block'; }
else { imgEl.removeAttribute('src'); imgEl.style.display = 'none'; }
root.CoopAboutDesign.paint(document.getElementById('about-settings-preview'),document.getElementById('prev-content'),listEl,
 document.getElementById('admin-about-design').value,imgEl.style.display!=='none'&&!imgEl.hidden&&!!imgEl.getAttribute('src'),
 hcrecAboutEditorAllowed()?readHcrecAboutPresentation().photo:'right');
}

async function saveAboutSettings() {
if (g_aboutSettingsSaving || !canAccessAdminMemberTab('site')) return;
const draft = getSiteEditorDraft('about');
const state = draft.refresh();
const safety=siteEditorSafety(),recovering=!!safety.status('about');
if (!recovering&&(!state.loaded || state.loading || !state.dirty || !aboutSettingsBaseline)) return;
const runtime = g_adminMemberRuntime;
const context={owner:siteModalOwner(),runtime,area:root.CoopHomeVisualEditor?.current()};
const current = () => g_adminMemberRuntime === runtime && context.owner===siteModalOwner() && canAccessAdminMemberTab('site');
const baseline=aboutSettingsBaseline;
g_aboutSettingsSaving = true;
draft.setBusy(true);
const saveButton = document.getElementById('btn-save-about-settings');
const fileInput = document.getElementById('admin-about-img-file');
const imageUrlInput = document.getElementById('admin-about-img');
const file = fileInput?.files?.[0] || null;
const originalUrl = imageUrlInput?.value || '', previewObjectUrl = g_aboutPreviewObjectUrl;
let aboutSaveConfirmed = false;
if (saveButton) saveButton.disabled = true;
try {
if(recovering){await safety.recover('about');return;}
if (file && !file.type.startsWith('image/')) throw new Error('이미지 파일만 올릴 수 있습니다.');
if (file && file.size > 10 * 1024 * 1024) throw new Error('사진은 10MB 이하로 올려 주세요.');
// Freeze the submitted values and File before upload; subsequent edits stay local.
const submitted=siteEditorFormSnapshot('sub-about');
const submittedRow=collectAboutSettings();
const sameFile=()=>(fileInput?.files?.[0]||null)===file;
const sameForm=()=>sameFile()&&siteEditorFormSnapshot('sub-about')===submitted;
root.CoopHomeEditorTools?.submitted('about');
const coopId = String(await getAdminMemberCoopId() || '').trim();
if (!current()) return;
if (!coopId) throw new Error('조합 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
if (file) {
submittedRow.image_url = await uploadSiteEditorFile(file,`site-home/${coopId}/about`);
if (!current()) return;
}
const mine=CoopSiteEditPatch.about(submittedRow);
const edits=CoopSiteEditPatch.delta('about',baseline.form,mine,baseline.server);
if(!edits.length){draft.accept(submitted);if(siteModalScopeCurrent(context))myAlert('저장할 변경사항이 없습니다.');return;}
await resolveSiteEditorPatch('about',edits,mine,false,context,sameForm,outcome=>{
aboutSaveConfirmed = true;
if (!current()) return false;
const latest=outcome.result.latest, saved=outcome.result.same_result===false?{...mine}:CoopSiteEditPatch.about(latest), savedImageUrl=saved.image_url;
if(sameForm()){
applyAboutSettingsForm(latest);draft.accept();
}else{
// Preserve newer edits, including a replacement File, while accepting exactly
// the fields sent by the first click. Untouched fields keep their old baseline.
const snapshot=JSON.parse(submitted),photoSaved=edits.some(x=>x.path[0]==='image_url');
if(photoSaved){
 for(const field of snapshot){
  if(field[0]==='admin-about-img')field[2]=savedImageUrl;
  if(field[0]==='admin-about-img-file')field[2]=[];
 }
 if(sameFile()&&(imageUrlInput?.value||'')===originalUrl&&g_aboutPreviewObjectUrl===previewObjectUrl){
  if(imageUrlInput)imageUrlInput.value=savedImageUrl;
  if(fileInput)fileInput.value='';
  CoopHeroSlides.resetPhotoSelection(fileInput);revokeAboutPreviewObjectUrl();
  aboutPhotoPreviewRead=null;syncAboutPhotoPreviewFeedback();
 }
 mine.image_url=savedImageUrl;
}
aboutSettingsBaseline=CoopSiteEditPatch.rebase(baseline,mine,saved,outcome.edits);
g_aboutOriginalImageUrl=savedImageUrl;
draft.accept(JSON.stringify(snapshot));
setAboutImageStatus(fileInput?.files?.length ? '새 사진은 아직 저장되지 않았습니다.'
: String(imageUrlInput?.value || '').trim() !== savedImageUrl ? '사진 변경은 아직 저장되지 않았습니다.'
: savedImageUrl ? '현재 홈페이지에서 사용 중인 사진입니다.' : '저장된 사진이 없습니다.');
updateTotalPreview();
}
// Do not delete a prior display object from a browser save; other editors or
// cached published pages may still refer to it.
if (!siteModalScopeCurrent(context)) return true;
document.getElementById('commonAlertText').innerText = outcome.result.same_result===false?'기존 저장을 확인했습니다. 이후 서버에서 바뀐 설정이 있습니다.':draft.refresh().dirty
? '조합 소개를 저장했습니다. 이후 수정한 내용과 사진은 아직 저장되지 않았습니다.' : '조합 소개를 저장했습니다.';
bootstrap.Modal.getOrCreateInstance(document.getElementById('commonAlertModal')).show();
return true;
});
} catch (error) {
// Do not remove the new photo when a response is lost or a post-save UI refresh
// fails. It may already be referenced by the committed introduction.
if (!siteModalScopeCurrent(context)) return;
document.getElementById('commonAlertText').innerText = aboutSaveConfirmed ? '조합 소개는 저장되었습니다. 화면을 다시 열어 확인해 주세요.' : '저장 실패: ' + (error?.message || error);
bootstrap.Modal.getOrCreateInstance(document.getElementById('commonAlertModal')).show();
} finally {
g_aboutSettingsSaving = false;
draft.setBusy(false);
if (current()) {queueHomePreviewUpdate();void sendAboutPreviewSettings();}
}
}

let certificationDraftStore=null,certificationReadSequence=0,certificationSaveIntentEpoch=0;
function captureCertificationSaveIntent() {
const store=getCertificationDraftStore(),draft=store.active;
const context={store,draft,owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:'certifications'};
const id=document.getElementById('site-certification-id')?.value,intent=certificationSaveIntentEpoch;
// Keep edits from the same form, never transfer a waiting click to another
// item, a returned menu or a save already started with the lower button.
return ()=>!!draft&&store.owner===context.owner&&intent===certificationSaveIntentEpoch
&&siteModalScopeCurrent(context)&&isCertificationSaveCurrent(context)&&draft.body.isConnected
&&document.getElementById('site-certification-id')?.value===id&&!g_siteCertificationSaving;
}
function getCertificationDraftStore() {
if(certificationDraftStore)return certificationDraftStore;
const pane=document.getElementById('sub-certifications');
const body=pane.querySelector('#site-certification-form-title').closest('.card-body');
const owner=siteModalOwner(),draft={id:'',body,baseline:siteModalSnapshot(body),uncertain:false};
const store={pane,template:body.cloneNode(true),owner,active:draft,drafts:new Map()};
certificationDraftStore=store;
const invalidate=()=>{if(root.CoopHomeVisualEditor?.current()!=='certifications'||root.frameElement?.hidden)certificationSaveIntentEpoch++;};
document.getElementById('site-content-tabs')?.addEventListener('shown.bs.tab',invalidate);
if(root.frameElement)new MutationObserver(invalidate).observe(root.frameElement,{attributes:true,attributeFilter:['hidden']});
window.addEventListener('pagehide',()=>{certificationSaveIntentEpoch++;});
for(const type of ['input','change'])pane.addEventListener(type,()=>captureCertificationDraft());
window.addEventListener('beforeunload',event=>{captureCertificationDraft();if(store.owner===siteModalOwner()&&store.drafts.size){event.preventDefault();event.returnValue='';}});
return store;
}
function captureCertificationDraft() {
const store=getCertificationDraftStore(),draft=store.active;if(!draft)return;
const dirty=siteModalSnapshot(draft.body)!==draft.baseline;
if(dirty||siteEditorSafety().status(draft))store.drafts.set(draft.id,draft);else store.drafts.delete(draft.id);
const button=draft.body.querySelector('#site-certification-save');
if(button&&!g_siteCertificationSaving)button.textContent=siteWriteLabel(draft)||'저장';
draft.body.querySelector('[data-certification-dirty]').hidden=!dirty;
}
function mountCertificationDraft(id,force=false) {
const owner=siteModalOwner(),store=getCertificationDraftStore();
if(!owner||store.owner!==owner||!canAccessAdminMemberTab('site')||root.frameElement?.hidden||g_siteCertificationSaving&&!force)return null;
certificationSaveIntentEpoch++;
if(store.locks&&!g_siteCertificationSaving){store.locks.forEach(([el,disabled])=>{el.disabled=disabled;});store.locks=null;}
captureCertificationDraft();
const key=String(id||''),cached=store.drafts.get(key);
const draft=cached||{id:key,body:store.template.cloneNode(true),baseline:null,uncertain:false};
const body=store.pane.querySelector('#site-certification-form-title').closest('.card-body');
if(body!==draft.body)body.replaceWith(draft.body);store.active=draft;
return {store,draft,cached:!!cached,owner,runtime:g_adminMemberRuntime};
}
function openNewSiteCertificationDraft() {
const context=mountCertificationDraft('');if(!context)return;
if(!context.cached)context.draft.baseline=siteModalSnapshot(context.draft.body);
captureCertificationDraft();queueHomePreviewUpdate();
}
function isCertificationSaveCurrent(context) {
return context.owner===siteModalOwner()&&context.runtime===g_adminMemberRuntime&&context.store.active===context.draft&&canAccessAdminMemberTab('site');
}
function formatCertificationDate(value) {
const safe = String(value || '').slice(0, 10);
return safe || '—';
}

function resetSiteCertificationForm() {
[
'site-certification-id', 'site-certification-name', 'site-certification-issuer',
'site-certification-number', 'site-certification-issued-on', 'site-certification-valid-until',
'site-certification-image-url', 'site-certification-public-url'
].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
const file = document.getElementById('site-certification-image-file');
if (file) file.value = '';
const order = document.getElementById('site-certification-order');
if (order) order.value = '100';
const visible = document.getElementById('site-certification-visible');
if (visible) visible.checked = true;
const featured = document.getElementById('site-certification-featured');
if (featured) featured.checked = false;
const title = document.getElementById('site-certification-form-title');
if (title) title.textContent = '➕ 인증·지정 추가';
const status = document.getElementById('site-certification-image-status');
if (status) status.textContent = '선택 사항이며 10MB 이하 이미지를 사용합니다.';
const imageUrl = document.getElementById('site-certification-image-url');
if (imageUrl) delete imageUrl.dataset.originalUrl;
queueHomePreviewUpdate();
}

function clearSiteCertificationImage() {
if(g_siteCertificationSaving||!canAccessAdminMemberTab('site'))return;
const file = document.getElementById('site-certification-image-file');
const url = document.getElementById('site-certification-image-url');
if (file) file.value = '';
if (url) url.value = '';
const status = document.getElementById('site-certification-image-status');
if (status) status.textContent = '이미지를 사용하지 않도록 선택했습니다. 저장하면 반영됩니다.';
captureCertificationDraft();
queueHomePreviewUpdate();
}

function editSiteCertification(id) {
const item = g_siteCertifications.find((row) => String(row.id) === String(id));
if (!item) return;
const context=mountCertificationDraft(id);if(!context)return;
if(context.cached){captureCertificationDraft();queueHomePreviewUpdate();return;}
const set = (fieldId, value) => { const el = document.getElementById(fieldId); if (el) el.value = value == null ? '' : String(value); };
set('site-certification-id', item.id);
set('site-certification-name', item.name);
set('site-certification-issuer', item.issuer);
set('site-certification-number', item.certificate_no);
set('site-certification-issued-on', formatCertificationDate(item.issued_on).replace('—', ''));
set('site-certification-valid-until', formatCertificationDate(item.valid_until).replace('—', ''));
set('site-certification-image-url', item.image_url);
set('site-certification-public-url', item.public_url);
set('site-certification-order', item.display_order ?? 100);
const imageUrl = document.getElementById('site-certification-image-url');
if (imageUrl) imageUrl.dataset.originalUrl = String(item.image_url || '');
const file = document.getElementById('site-certification-image-file');
if (file) file.value = '';
const visible = document.getElementById('site-certification-visible');
if (visible) visible.checked = item.is_visible === true;
const featured = document.getElementById('site-certification-featured');
if (featured) featured.checked = item.is_featured === true;
const title = document.getElementById('site-certification-form-title');
if (title) title.textContent = '✏️ 인증·지정 수정';
const status = document.getElementById('site-certification-image-status');
if (status) status.textContent = item.image_url ? '현재 등록된 이미지가 있습니다.' : '등록된 이미지가 없습니다.';
context.draft.expectedAt=item.updated_at??null;
context.draft.reviewBase=siteReviewRow('certification',item);
context.draft.baseline=siteModalSnapshot(context.draft.body);captureCertificationDraft();
document.getElementById('site-certification-name')?.focus();
queueHomePreviewUpdate();
}

function renderSiteCertifications() {
const tbody = document.getElementById('site-certification-list');
if (!tbody) return;
tbody.replaceChildren();
if (g_siteCertifications.length === 0) {
const row = document.createElement('tr');
const cell = document.createElement('td');
cell.colSpan = 5;
cell.className = 'certification-empty';
cell.textContent = '등록된 공식 인증·지정 정보가 없습니다.';
row.appendChild(cell);
tbody.appendChild(row);
return;
}
g_siteCertifications.forEach((item) => {
const row = document.createElement('tr');
const order = document.createElement('td');
order.textContent = String(item.display_order ?? 100);
const info = document.createElement('td');
const wrap = document.createElement('div');
wrap.className = 'd-flex align-items-center gap-2';
if (item.image_url) {
const img = document.createElement('img');
img.className = 'certification-logo-thumb';
img.src = window.CoopDisplayImages?.display(item.image_url,'small')||item.image_url;
img.alt = '';
wrap.appendChild(img);
}
const copy = document.createElement('div');
const name = document.createElement('strong');
name.textContent = item.name;
const meta = document.createElement('div');
meta.className = 'small text-muted';
meta.textContent = [item.issuer, item.certificate_no, item.valid_until ? `유효기간 ${formatCertificationDate(item.valid_until)}` : ''].filter(Boolean).join(' · ');
copy.append(name, meta);
wrap.appendChild(copy);
info.appendChild(wrap);
const visible = document.createElement('td');
visible.textContent = item.is_visible ? '공개' : '비공개';
const featured = document.createElement('td');
featured.textContent = item.is_featured ? '대표' : '—';
const actions = document.createElement('td');
const edit = document.createElement('button');
edit.type = 'button'; edit.className = 'btn btn-sm btn-outline-primary me-1'; edit.textContent = '수정';
edit.addEventListener('click', () => editSiteCertification(item.id));
const remove = document.createElement('button');
remove.type = 'button'; remove.className = 'btn btn-sm btn-outline-danger'; remove.textContent = '삭제';
remove.addEventListener('click', () => askDeleteSiteCertification(item.id));
actions.append(edit, remove);
row.append(order, info, visible, featured, actions);
tbody.appendChild(row);
});
}

async function fetchSiteCertifications(options={}) {
const owner=siteModalOwner(),runtime=g_adminMemberRuntime,sequence=++certificationReadSequence;
if(!owner||!canAccessAdminMemberTab('site'))return false;
try {
const { data, error } = await _supabase.rpc('get_my_site_certifications');
if (error) throw error;
if(sequence!==certificationReadSequence||owner!==siteModalOwner()||runtime!==g_adminMemberRuntime||!canAccessAdminMemberTab('site'))return false;
g_siteCertifications = Array.isArray(data) ? data : [];
g_siteCertificationsLoaded = true;
renderSiteCertifications();
queueHomePreviewUpdate();
return true;
} catch (error) {
if(!options.quiet&&sequence===certificationReadSequence&&owner===siteModalOwner()&&runtime===g_adminMemberRuntime&&canAccessAdminMemberTab('site')&&!root.frameElement?.hidden){CoopSafeLog.error("[fetchSiteCertifications] failed:", error);myAlert('공식 인증·지정 정보를 불러오지 못했습니다. 다시 눌러 주세요.','warning');}
return false;
}
}

function isManagedCertificationImageUrl(url, coopId) {
return Boolean(String(coopId || '').trim() && String(url || '').includes(`/assets/site-home/${String(coopId).trim()}/certifications/`));
}


async function saveSiteCertification() {
  if(g_siteCertificationSaving||!canAccessAdminMemberTab('site'))return;
  const store=getCertificationDraftStore();captureCertificationDraft();
  if(store.owner!==siteModalOwner()||!store.active||root.frameElement?.hidden)return;
  const draft=store.active,safety=siteEditorSafety(),recovering=!!safety.status(draft);
  const read=id=>String(document.getElementById('site-certification-'+id)?.value||'').trim();
  const name=read('name'),issued=read('issued-on'),until=read('valid-until'),publicUrl=read('public-url');
  if(!recovering){
    if(!name)return myAlert('인증·지정 명칭을 입력해 주세요.','warning');
    if(issued&&until&&until<issued)return myAlert('유효기간 종료일은 지정일보다 앞설 수 없습니다.','warning');
    if(publicUrl&&!/^https:\/\//i.test(publicUrl))return myAlert('공식 안내 링크는 https:// 주소로 입력해 주세요.','warning');
  }
  const context={store,draft,owner:siteModalOwner(),runtime:g_adminMemberRuntime,snapshot:siteModalSnapshot(draft.body)};
  const file=document.getElementById('site-certification-image-file')?.files?.[0]||null;
  const payload={p_name:name,p_issuer:read('issuer'),p_certificate_no:read('number'),p_issued_on:issued||null,p_valid_until:until||null,
    p_image_url:read('image-url')||null,p_public_url:publicUrl||null,p_is_featured:document.getElementById('site-certification-featured').checked,
    p_is_visible:document.getElementById('site-certification-visible').checked,p_display_order:Number(read('order')||100)};
  certificationSaveIntentEpoch++;g_siteCertificationSaving=true;
  const controls=Array.from(store.pane.querySelectorAll('input,textarea,select,button'),el=>[el,el.disabled]);controls.forEach(([el])=>{el.disabled=true;});
  const saveButton=document.getElementById('site-certification-save');if(saveButton)saveButton.textContent='저장 중…';
  try{
    if(recovering){await safety.recover(draft);return;}
    const coopId=String(context.runtime?.coop_id||'');
    if(!coopId||!isCertificationSaveCurrent(context))return;
    if(file)payload.p_image_url=await uploadSiteEditorFile(file,'site-home/'+coopId+'/certifications');
    if(!isCertificationSaveCurrent(context))return;
    await saveSiteReviewed(context,'certification',draft.id,payload,result=>{
      if(!isCertificationSaveCurrent(context))return false;
      if(siteWriteBlocked(result)||!result.item_id)return false;
      const unchanged=siteModalSnapshot(draft.body)===context.snapshot;
      store.drafts.delete(draft.id);
      if(unchanged){
        store.active=null;
        const next=mountCertificationDraft('',true);if(next&&!next.cached)next.draft.baseline=siteModalSnapshot(next.draft.body);
        root.ErpWorkspaceResume?.checkpoint?.(store.pane);
      }else{
        draft.id=result.item_id;draft.expectedAt=result.item_revision;
        const snapshot=JSON.parse(context.snapshot);
        const idInput=draft.body.querySelector('#site-certification-id');
        const idField=snapshot.find(x=>x[0]==='site-certification-id');
        if(idField)idField[1]=result.item_id;
        if(idInput)idInput.value=result.item_id;
        draft.baseline=JSON.stringify(snapshot);
      }
      captureCertificationDraft();
      if(!root.frameElement?.hidden&&root.CoopHomeVisualEditor?.current()==='certifications'){
        myAlert(unchanged?'저장했습니다.':'저장했습니다. 이후 편집한 내용과 사진은 남겨 두었습니다.');
        void fetchSiteCertifications({quiet:true});
      }
      return true;
    });
  }catch(error){
    if(isCertificationSaveCurrent(context)&&!root.frameElement?.hidden)
      myAlert('공식 인증·지정 저장: '+(error?.message||'다시 확인해 주세요.'),'warning');
  }finally{
    g_siteCertificationSaving=false;
    controls.forEach(([el,disabled])=>{el.disabled=disabled||context.owner!==siteModalOwner()||!canAccessAdminMemberTab('site');});
    store.locks=context.owner===siteModalOwner()&&canAccessAdminMemberTab('site')?null:controls;
    captureCertificationDraft();
  }
}



function normalizeActivityGalleryUrls(urls) {
return Array.from(new Set((Array.isArray(urls) ? urls : [])
  .map((url) => String(url || '').trim())
  .filter((url) => /^https?:\/\//i.test(url))));
}

function parseActivityContentWithGallery(value, fallbackUrl = '') {
const raw = String(value || '');
const match = raw.match(ACTIVITY_GALLERY_META_RE);
let galleryUrls = [];
let body = raw;
if (match) {
try {
galleryUrls = normalizeActivityGalleryUrls(JSON.parse(decodeURIComponent(match[1] || '[]')));
} catch (e) {
galleryUrls = [];
}
body = raw.replace(match[0], '').trim();
}
if (galleryUrls.length === 0 && String(fallbackUrl || '').trim()) {
galleryUrls = normalizeActivityGalleryUrls([fallbackUrl]);
}
return { body, galleryUrls };
}

function buildActivityContentWithGallery(body, galleryUrls) {
const safeUrls = normalizeActivityGalleryUrls(galleryUrls);
const cleanBody = String(body || '').replace(ACTIVITY_GALLERY_META_RE, '').trim();
if (safeUrls.length === 0) return cleanBody;
return `<!--ACTIVITY_GALLERY:${encodeURIComponent(JSON.stringify(safeUrls))}-->\n${cleanBody}`;
}

function normalizeActivityContentForEditor(value) {
return String(value || '').replace(ACTIVITY_GALLERY_META_RE, '').replace(/<br\s*\/?>/gi, '\n').trim();
}

function releaseActivityCoverPreviewObjectUrl() {
activityGalleryObjectUrls.forEach((objectUrl) => {
if (String(objectUrl || '').startsWith('blob:')) {
try { URL.revokeObjectURL(objectUrl); } catch (e) {}
}
});
activityGalleryObjectUrls = [];
}

function getActivityGalleryUrlsFromState() {
return activityGalleryItems
  .filter((item) => item && item.kind === 'url')
  .map((item) => String(item.url || '').trim())
  .filter(Boolean);
}

function syncActivityCoverHiddenFields() {
const coverUrl = String(activityGalleryItems[0]?.kind === 'url' ? activityGalleryItems[0].url : '').trim();
document.getElementById('activity-cover-url').value = coverUrl;
document.getElementById('activity-cover-removed').value = activityGalleryItems.length === 0 ? '1' : '0';
}

function renderActivityCoverPreview() {
const revision=++activityPhotoRenderRevision;
queueHomePreviewUpdate();
const gridEl = document.getElementById('activity-gallery-preview');
const placeholderEl = document.getElementById('activity-cover-placeholder');
if (!gridEl || !placeholderEl) return;

syncActivityCoverHiddenFields();
if(document.getElementById('activityModal')?.classList.contains('show')&&!g_activityModalOpening){
 captureActivityDraft();
 updateActivitySaveLabel();
}
if (activityGalleryItems.length === 0) {
gridEl.innerHTML = '';
placeholderEl.style.display = '';
return;
}

placeholderEl.style.display = 'none';
gridEl.innerHTML = activityGalleryItems.map((item, index) => {
const src = item.kind === 'file' ? item.objectUrl : (item.kind === 'participation' ? item.previewUrl : (()=>{const raw=normalizeAdminHttpUrl(item.url||''),display=CoopDisplayImages.display(raw,'small');return display!==raw||/\.screen\.webp(?:\?|$)/.test(display)?display:'';})());
const pendingBadge = item.kind === 'file'
? '<span class="activity-gallery-pending-badge">추가 예정</span>'
: (item.kind === 'participation' ? '<span class="activity-gallery-pending-badge">참여 관리 사진</span>' : '');
const coverBadge = index === 0 ? '<span class="activity-gallery-cover-badge">대표사진</span>' : '';
const coverButton = index === 0
? ''
: `<button type="button" class="btn btn-sm btn-light border" title="대표사진 지정" onclick="event.stopPropagation(); setActivityGalleryCover(${index})"><i class="bi bi-star"></i></button>`;
return `
  <div class="activity-gallery-thumb">
    <button type="button" class="activity-photo-preview-button" data-activity-photo-index="${index}" aria-label="활동 사진 ${index+1} 크게 보기">${src?`<img src="${escapeHtml(src)}" alt="활동 사진 ${index+1}" loading="lazy">`:'<span>사진 보기</span>'}</button>
    ${pendingBadge}
    ${coverBadge}
    <div class="activity-gallery-actions">
      ${coverButton}
      <button type="button" class="btn btn-sm btn-danger" title="삭제" onclick="event.stopPropagation(); removeActivityGalleryImage(${index})"><i class="bi bi-x-lg"></i></button>
    </div>
  </div>`;
}).join('');
gridEl.querySelectorAll('[data-activity-photo-index]').forEach(button=>button.addEventListener('click',()=>{const item=activityGalleryItems[Number(button.dataset.activityPhotoIndex)];if(revision===activityPhotoRenderRevision&&item)openActivityPhotoPreview(item,button);}));
}

function setActivityGalleryItemsFromUrls(urls) {
releaseActivityCoverPreviewObjectUrl();
activityGalleryItems = normalizeActivityGalleryUrls(urls).map((url) => ({ kind: 'url', url }));
renderActivityCoverPreview();
}

function setActivityCoverState(url) {
setActivityGalleryItemsFromUrls(url ? [url] : []);
}

function addActivityGalleryFiles(files) {
// A file picker or drag source can omit MIME. Infer only a supported hint;
// the normal photo cleaner and checked upload still validate the bytes.
const imageFiles = [];
for (const file of Array.from(files || [])) {
  if (!file) continue;
  if (file.type?.startsWith('image/')) { imageFiles.push(file); continue; }
  if (file.type && file.type !== 'application/octet-stream') continue;
  const ext = /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.exec(file.name || '')?.[1].toLowerCase();
  if (!ext) continue;
  imageFiles.push(new File([file], file.name, {
    type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext), lastModified: file.lastModified
  }));
}
if (imageFiles.length === 0) return;
imageFiles.forEach((file) => {
const objectUrl = URL.createObjectURL(file);
activityGalleryObjectUrls.push(objectUrl);
activityGalleryItems.push({ kind: 'file', file, objectUrl });
});
document.getElementById('activity-cover-removed').value = '0';
renderActivityCoverPreview();
}

function previewActivityCover(input) {
addActivityGalleryFiles(input?.files || []);
if (input) input.value = '';
}

function handleActivityGalleryDrag(event, isOver) {
event.preventDefault();
event.stopPropagation();
const dropzone = document.getElementById('activity-gallery-dropzone');
if (dropzone) dropzone.classList.toggle('dragover', !!isOver);
}

function handleActivityGalleryDrop(event) {
handleActivityGalleryDrag(event, false);
addActivityGalleryFiles(event.dataTransfer?.files || []);
}

function setActivityGalleryCover(index) {
const safeIndex = Number(index);
if (!Number.isInteger(safeIndex) || safeIndex <= 0 || safeIndex >= activityGalleryItems.length) return;
const [item] = activityGalleryItems.splice(safeIndex, 1);
activityGalleryItems.unshift(item);
renderActivityCoverPreview();
}

function removeActivityGalleryImage(index) {
const safeIndex = Number(index);
if (!Number.isInteger(safeIndex) || safeIndex < 0 || safeIndex >= activityGalleryItems.length) return;
const [item] = activityGalleryItems.splice(safeIndex, 1);
if (item?.objectUrl && String(item.objectUrl).startsWith('blob:')) {
try { URL.revokeObjectURL(item.objectUrl); } catch (e) {}
activityGalleryObjectUrls = activityGalleryObjectUrls.filter((url) => url !== item.objectUrl);
}
renderActivityCoverPreview();
}

function clearActivityCover() {
document.getElementById('activity-cover-file').value = '';
document.getElementById('activity-cover-removed').value = '1';
setActivityGalleryItemsFromUrls([]);
}

function getActivitySourceEventId() {
return String(document.getElementById('activity-source-event-id')?.value || '').trim();
}

function getActivityMeetingId(){
 return document.getElementById('activity-source-meeting-id').value;
}
function setActivitySourceEventId(eventId) {
 const key=String(eventId||'').trim(),meeting=key.startsWith('meeting:');
 document.getElementById('activity-source-event-id').value=meeting?'':key;
 document.getElementById('activity-source-meeting-id').value=meeting?key.slice(8):'';
 document.getElementById('activity-source-event-select').value=key;
}
async function readMeetingActivity(id,signal){
 const {data,error}=await _supabase.rpc('get_meeting_package_activity_draft',{p_package_id:id}).abortSignal(signal);
 if(error||data?.package_id!==id||!Array.isArray(data.agendas))throw Error('의사록이 등록된 회의인지 확인해 주세요.');
 return data;
}
function fillMeetingActivity(m){
 const title=String(m.title||'').trim(),name=title.replace(/\s*개최$/,'');
 const [year,month,day]=m.meeting_date.split('-').map(Number);
 const weekday='일월화수목금토'[new Date(Date.UTC(year,month-1,day)).getUTCDay()];
 const when=year+'년 '+month+'월 '+day+'일('+weekday+')'+(m.start_time?' '+m.start_time.slice(0,5):'');
 const groups=new Map();
 for(const {agenda_kind:kind,display_title:caption} of m.agendas){
   if(!caption?.trim())continue;
   const label=({REPORT:'보고안건',DECISION:'의결안건',DISCUSSION:'토의안건'})[kind]||'기타안건';
   if(!groups.has(label))groups.set(label,[]);
   groups.get(label).push('• '+caption.trim());
 }
 const particle=/[가-힣]$/.test(name)&&(name.charCodeAt(name.length-1)-44032)%28?'을':'를';
 const lines=[when+', '+(m.location?m.location+'에서 ':'')+name+particle+' 개최했습니다.'];
 if(groups.size)lines.push('[주요 안건]',...Array.from(groups,([label,items])=>[label,...items].join('\n')));
 lines.push('자세한 의결 사항은 문서함에서 확인하실 수 있습니다.');
 document.getElementById('activity-title').value=title.endsWith('개최')?title:title+' 개최';
 document.getElementById('activity-date').value=m.meeting_date;
 document.getElementById('activity-content').value=lines.map(line=>'<p>'+escapeHtml(line).replace(/\n/g,'<br>')+'</p>').join('');
 g_activityDateUserEdited=false;
 setActivitySourceEventId('meeting:'+m.package_id);
 g_activityEditorBridge.syncFromSource();
}
async function retryActivityCandidates(){
 const draft=activityActiveDraft,epoch=activityDraftEpoch,btn=document.getElementById('activity-source-retry');
 if(!draft||btn.disabled||isSavingActivity||activitySourceRead)return;
 const select=document.getElementById('activity-source-event-select'),current=select.value;
 btn.disabled=true;
 try{
  await loadActivityParticipationEvents(current,{isCurrent:()=>draft===activityActiveDraft&&epoch===activityDraftEpoch
   &&!isSavingActivity&&!activitySourceRead&&select.value===current&&draft.owner===siteModalOwner()
   &&document.getElementById('activityModal').classList.contains('show')&&canAccessAdminMemberTab('site')
   &&!root.frameElement?.hidden&&root.CoopHomeVisualEditor?.current()==='activities'});
 }finally{btn.disabled=false;}
}

function formatActivitySourceEventDate(startsAt) {
try {
return new Intl.DateTimeFormat('en-CA', {
timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit'
}).format(new Date(startsAt));
} catch (_) {
return '';
}
}

const activityImportHint='최근 30일 이내의 미작성 회의(의사록 등록 완료)·교육·행사만 표시됩니다.';
function activitySourceTypeLabel(type) {
return ({BOARD:'이사회',GENERAL_ASSEMBLY:'총회',DELEGATE_ASSEMBLY:'대의원 총회',EDUCATION:'교육'})[type]||'행사';
}
function sourceOption(row) {
const meeting=row.source_kind==='MEETING';
const photos=!meeting&&row.photo_count ? ' · 사진 '+row.photo_count+'장':'';
return new Option('['+activitySourceTypeLabel(row.event_type)+'] '+row.title+' ('+row.event_date+')'+photos,
 (meeting?'meeting:':'')+row.source_id);
}
async function loadActivityParticipationEvents(selectedId='', {isCurrent=()=>true,onApplied=()=>{},meeting=null}={}) {
const select=document.getElementById('activity-source-event-select'),help=document.getElementById('activity-source-event-help');
if(!select||!isCurrent())return [];
const editing=document.getElementById('activity-id').value||null;
let items=[],failed=false;
try {
 const {data,error}=await siteEditorSafety().limited(signal=>_supabase.rpc('list_site_activity_import_candidates',
    {p_editing_activity_id:editing}).abortSignal(signal));
 if(error||!Array.isArray(data))throw Error();
 items=data;
} catch(_){failed=true;}
if(!isCurrent())return [];
if(meeting&&!items.some(r=>r.source_kind==='MEETING'&&r.source_id===meeting.package_id))
 items.unshift({source_kind:'MEETING',source_id:meeting.package_id,event_type:meeting.meeting_type,title:meeting.title,event_date:meeting.meeting_date});
activityParticipationEvents=items.map(r=>({...r,id:r.source_id}));
const first=failed?'기록을 불러오지 못했습니다':items.length?'연동하지 않고 직접 작성':'최근 30일 이내 불러올 미작성 기록이 없습니다';
select.replaceChildren(new Option(first,''),...items.map(sourceOption));
if(selectedId&&!Array.from(select.options).some(o=>o.value===selectedId))
 select.add(new Option('현재 연결된 기록',selectedId));
select.value=selectedId;
const retry=document.getElementById('activity-source-retry');
retry.hidden=!failed;
if(help)help.textContent=failed?'목록을 다시 확인하거나 직접 작성할 수 있습니다.':activityImportHint;
onApplied();
return activityParticipationEvents;
} // End of loadActivityParticipationEvents

async function getActivityParticipationPhotoPreview(file) {
const externalUrl = normalizeAdminHttpUrl(file?.external_url || '');
if (externalUrl) {const display=CoopDisplayImages.display(externalUrl,'small');return display!==externalUrl||/\.screen\.webp(?:\?|$)/.test(display)?display:'';}
const path = String(file?.storage_path || '').trim();
if (!path) return '';
const { data, error } = await _supabase.storage.from('participation-files').createSignedUrl(CoopParticipationImages.path(path,'small'), 600);
if (error) throw error;
return String(data?.signedUrl || '').trim();
} // End of getActivityParticipationPhotoPreview

function buildActivitySourceSummary(event) {
const typeLabel = activitySourceTypeLabel(event?.event_type);
const location = String(event?.location || '').trim();
return `${event?.title || typeLabel}${typeLabel === '교육' ? '을 진행했습니다.' : '를 개최했습니다.'}${location ? `\n\n장소: ${location}` : ''}`;
} // End of buildActivitySourceSummary

function isActivitySourceReadCurrent(read) {
return activitySourceRead === read && !read.controller.signal.aborted
  && g_adminMemberRuntime === read.runtime && canAccessAdminMemberTab('site')
  && !root.frameElement?.hidden
  && document.getElementById('activityModal') === read.modal
  && (read.modal.classList.contains('show') || read.opening && g_activityModalOpening)
  && root.CoopHomeVisualEditor?.current() === read.area
  && document.getElementById('activity-id')?.value === read.id
  && activityGalleryItems === read.gallery
  && getActivityDraftSnapshot() === read.snapshot;
}

function finishActivitySourceRead(read) {
if (activitySourceRead !== read) return;
window.clearTimeout(read.timer);
activitySourceRead = null;
for (const [control, disabled] of read.controls) control.disabled = disabled || !canAccessAdminMemberTab('site');
read.button?.removeAttribute('aria-busy');
if (read.button) read.button.textContent = read.label;
showLoading(false);
updateActivitySaveLabel();
}

function cancelActivitySourceRead() {
const read = activitySourceRead;
if (!read) return;
read.controller.abort();
finishActivitySourceRead(read);
}

async function applyActivitySourceEvent(eventId, { prefill = true } = {}) {
if (activitySourceRead || isSavingActivity || !canAccessAdminMemberTab('site')) return false;
const modal = document.getElementById('activityModal');
if (!modal || !modal.classList.contains('show') && !g_activityModalOpening || root.frameElement?.hidden) return false;
const safeId = String(eventId || '').trim();
if (!safeId) {
setActivitySourceEventId('');
return true;
}
const button = document.getElementById('activity-source-event-load-btn');
const read = {modal, id:document.getElementById('activity-id')?.value, opening:g_activityModalOpening,
  runtime:g_adminMemberRuntime, area:root.CoopHomeVisualEditor?.current(), gallery:activityGalleryItems, snapshot:getActivityDraftSnapshot(),
  controller:new AbortController(), button, label:button?.textContent, controls:[]};
activitySourceRead = read;
for (const control of [document.getElementById('activity-source-event-select'),button].filter(Boolean)) {
read.controls.push([control,control.disabled]);control.disabled = true;
}
if (button) { button.textContent = '불러오는 중…';button.setAttribute('aria-busy','true'); }
updateActivitySaveLabel();
showLoading(true);
read.timer = window.setTimeout(() => {
const current = isActivitySourceReadCurrent(read);
if (activitySourceRead !== read) return;
cancelActivitySourceRead();
if (current) myAlert('불러오기가 지연되어 중단했습니다. 작성 내용과 사진은 유지됩니다. 다시 시도해 주세요.','warning');
},15000);
try {
if(safeId.startsWith('meeting:')){
 const meeting=await readMeetingActivity(safeId.slice(8),read.controller.signal);
 if(!isActivitySourceReadCurrent(read))return false;
 if(meeting.linked_activity_id&&meeting.linked_activity_id!==read.id)
   throw Error('이 회의와 연결된 우리 소식이 이미 있습니다. 목록에서 수정해 주세요.');
 window.clearTimeout(read.timer);
 const hasBody=g_activityEditorBridge?.getEditor()?.isEmpty===false||
   document.getElementById('activity-content').value.replace(/<[^>]*>/g,'').trim();
 if(hasBody){
   showLoading(false);
   if(!await CoopDialog.confirm('제목·활동일·본문을 회의 내용으로 바꿀까요?',{title:'회의 불러오기',confirmText:'불러오기'}))return false;
 }
 if(!isActivitySourceReadCurrent(read))return false;
 fillMeetingActivity(meeting);
 document.getElementById('activity-source-event-help').textContent=activityImportHint;
 captureActivityDraft();
 return true;
}
const { data, error } = await _supabase.rpc('participation_admin_get_event_media', { p_event_id:safeId }).abortSignal(read.controller.signal);
if (!isActivitySourceReadCurrent(read)) return false;
if (error) throw error;
const event = data?.event || activityParticipationEvents.find((row) => String(row.id) === safeId);
if (!event) throw new Error('연동할 회의·교육 기록을 찾지 못했습니다.');
// Prepare every display first. A failed/cancelled read must not half-fill a draft.
const photos = (Array.isArray(data?.files) ? data.files : []).filter((file) => file.file_kind === 'PHOTO');
const existingKeys = new Set(activityGalleryItems.map((item) => String(item.externalUrl || item.fileId || item.url || '').trim()).filter(Boolean));
const additions = [];
for (const file of photos) {
if (!isActivitySourceReadCurrent(read)) return false;
const externalUrl = normalizeAdminHttpUrl(file.external_url || '');
if (externalUrl) {
if (!existingKeys.has(externalUrl)) {
additions.push({ kind:'url', url:externalUrl, sourceEventId:safeId, sourceFileId:file.id || null });
existingKeys.add(externalUrl);
}
continue;
}
const fileId = String(file.id || '').trim();
if (!fileId || existingKeys.has(fileId)) continue;
const previewUrl = await getActivityParticipationPhotoPreview(file);
if (!isActivitySourceReadCurrent(read)) return false;
additions.push({
kind:'participation',
fileId,
storagePath:String(file.storage_path || '').trim(),
originalName:String(file.original_name || 'meeting-photo.jpg'),
mimeType:String(file.mime_type || 'image/jpeg'),
previewUrl,
sourceEventId:safeId
});
existingKeys.add(fileId);
}
if (!isActivitySourceReadCurrent(read)) return false;
setActivitySourceEventId(safeId);
if (prefill) {
const titleEl = document.getElementById('activity-title');
const dateEl = document.getElementById('activity-date');
const contentEl = document.getElementById('activity-content');
if (!String(titleEl.value || '').trim()) titleEl.value = event.title || '';
if (!g_activityDateUserEdited || !String(dateEl.value || '').trim()) dateEl.value = formatActivitySourceEventDate(event.starts_at) || getAdminMemberKstDateString();
if (!String(contentEl.value || '').trim()) {
contentEl.value = buildActivitySourceSummary(event);
g_activityEditorBridge?.syncFromSource();
}
}
activityGalleryItems.push(...additions);
renderActivityCoverPreview();
const help = document.getElementById('activity-source-event-help');
if (help) help.textContent = photos.length
? `${event.title || '행사'}의 사진 ${photos.length}장을 불러왔습니다. 저장할 때 공개용 주소를 준비합니다.`
: `${event.title || '행사'}에는 등록된 사진이 없습니다. 기본정보만 연동했습니다.`;
return true;
} catch (error) {
if (!isActivitySourceReadCurrent(read)) return false;
throw error;
} finally {
finishActivitySourceRead(read);
}
} // End of applyActivitySourceEvent

async function loadSelectedActivitySourceEvent() {
const eventId = String(document.getElementById('activity-source-event-select')?.value || '').trim();
try {
return await applyActivitySourceEvent(eventId, { prefill:true });
} catch (error) {
myAlert('회의·교육 기록을 불러오지 못했습니다: ' + (error?.message || error), 'error');
}
} // End of loadSelectedActivitySourceEvent

function activityPublishedPhotoExtension(item) {
const mime = String(item?.mimeType || '').toLowerCase();
if (mime === 'image/png') return 'png';
if (mime === 'image/webp') return 'webp';
if (mime === 'image/heic') return 'heic';
if (mime === 'image/heif') return 'heif';
const extension = String(item?.storagePath || '').split('.').pop().toLowerCase();
return ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(extension) ? extension : 'jpg';
} // End of activityPublishedPhotoExtension

const participationPhotoFiles=new WeakMap();
async function publishActivityParticipationPhoto(item,identity){
  const storagePath=String(item?.storagePath||'').trim(),owner=siteModalOwner(),coop=String(g_adminMemberRuntime?.coop_id||'');
  if(!item?.fileId||!storagePath||!coop)throw Error('참여 관리 사진 경로를 확인하지 못했습니다.');
  const prior=participationPhotoFiles.get(identity);
  if(prior&&prior.owner===owner&&prior.path===storagePath&&prior.id===item.fileId)
    return uploadSiteEditorFile(prior.file,'site-activities/'+coop,identity);
  const {data,error}=await siteEditorSafety().limited(signal=>_supabase.storage.from('participation-files').download(storagePath,undefined,{signal}));
  if(error||!data)throw Error('참여 관리 사진을 불러오지 못했습니다. 다시 저장해 주세요.');
  if(owner!==siteModalOwner()||!canAccessAdminMemberTab('site'))throw Error('현재 홈페이지 관리 권한을 확인해 주세요.');
  const file=new File([data],'activity.'+activityPublishedPhotoExtension(item),{type:data.type||item.mimeType||'image/jpeg'});
  participationPhotoFiles.set(identity,{owner,path:storagePath,id:item.fileId,file});
  return uploadSiteEditorFile(file,'site-activities/'+coop,identity);
}


function isActivityListReadCurrent(read) {
return activityListRead===read && siteModalScopeCurrent(read)
&& document.getElementById('activityListBody')===read.body;
}
function setActivityListReadStatus(phase) {
const status=document.getElementById('activity-list-status'),retry=document.getElementById('activity-list-retry');
if(status){
status.textContent=phase==='loading'?'우리 소식을 불러오는 중입니다.':phase==='timeout'?'조회가 지연되었습니다. 다시 확인해 주세요.':phase==='error'?'우리 소식을 불러오지 못했습니다. 다시 확인해 주세요.':'';
status.classList.toggle('text-danger',phase==='error'||phase==='timeout');
}
if(retry){retry.setAttribute('aria-busy',String(phase==='loading'));retry.setAttribute('aria-disabled',String(phase==='loading'));retry.classList.toggle('disabled',phase==='loading');}
}
function cancelActivityListRead() {
const read=activityListRead;if(!read)return;
activityListRead=null;read.controller.abort();window.clearTimeout(read.timer);read.release({cancelled:true});
setActivityListReadStatus('');
}
function fetchActivities(options={}) {
const context={owner:siteModalOwner(),runtime:g_adminMemberRuntime,area:root.CoopHomeVisualEditor?.current(),body:document.getElementById('activityListBody')};
if(context.area!=='activities'||!context.body||!siteModalScopeCurrent(context))return Promise.resolve(false);
if(g_activityModalOpening||document.getElementById('activityModal')?.classList.contains('show')){
 activityListDeferred=true;return Promise.resolve(false);
}
activityListDeferred=false;
if(activityListRead){
if(!options.refresh&&isActivityListReadCurrent(activityListRead))return activityListRead.promise;
cancelActivityListRead();
}
// A different authenticated owner must not inherit the old list. Draft controls
// and selected Files are independent and are never rebuilt by a list read.
if(activityListOwner&&activityListOwner!==context.owner){context.body.replaceChildren();g_siteActivities=[];activityListOwner='';}
const read={...context,controller:new AbortController(),release:null,timer:0,promise:null};
activityListRead=read;setActivityListReadStatus('loading');
const stopped=new Promise((resolve,reject)=>{
read.release=resolve;
read.timer=window.setTimeout(()=>{read.timedOut=true;read.controller.abort();reject(Error('ACTIVITY_LIST_TIMEOUT'));},15000);
});
read.promise=(async()=>{
try{
const result=await Promise.race([scopeAdminTenant(_supabase.from('site_documents').select('*'))
  .eq('category','activity').order('event_date',{ascending:false}).order('updated_at',{ascending:false}).abortSignal(read.controller.signal),stopped]);
if(!isActivityListReadCurrent(read)||result?.cancelled)return false;
if(result.error)throw result.error;
if(!Array.isArray(result.data))throw Error('ACTIVITY_LIST_INVALID');
renderActivityListRows(result.data);activityListOwner=read.owner;setActivityListReadStatus('');return true;
}catch(error){
if(isActivityListReadCurrent(read)){
CoopSafeLog.error('[fetchActivities] failed:',error);
setActivityListReadStatus(read.timedOut?'timeout':'error');
}
return false;
}finally{
window.clearTimeout(read.timer);
if(activityListRead===read){activityListRead=null;const retry=document.getElementById('activity-list-retry');if(retry){retry.setAttribute('aria-busy','false');retry.setAttribute('aria-disabled','false');retry.classList.remove('disabled');}}
}
})();
return read.promise;
}
function renderActivityListRows(data) {
const target = document.getElementById('activityListBody');
if (!target) return;
// Prepare off-screen first: even a malformed result cannot erase the last list.
const tbody=document.createElement('tbody'),rows=Array.isArray(data)?data:[];

if (rows.length === 0) {
tbody.innerHTML = '<tr><td colspan="6" class="text-center py-4 text-muted">등록된 활동 내역이 없습니다.</td></tr>';
target.replaceChildren(...tbody.childNodes);g_siteActivities=rows;
return true;
}

rows.forEach((row) => {
const parsedActivity = parseActivityContentWithGallery(row.content || '', row.file_url || '');
const coverUrl = normalizeAdminHttpUrl(parsedActivity.galleryUrls[0] || row.file_url);
const smallCover=coverUrl?CoopDisplayImages.display(coverUrl,'small'):'';
const hasDisplay=smallCover&&(smallCover!==coverUrl||/\.screen\.webp(?:\?|$)/.test(smallCover));
const coverHtml = coverUrl
? `<button type="button" class="activity-photo-preview-button" data-activity-view-id="${escapeHtml(row.id)}" aria-label="${escapeHtml(row.title || '활동')} 사진 크게 보기">${hasDisplay?`<img src="${escapeHtml(smallCover)}" alt="${escapeHtml(row.title || '활동 대표 사진')}" loading="lazy" style="width:72px;height:48px;object-fit:cover;border-radius:10px;border:1px solid #e5e7eb;">`:'<span>사진 보기</span>'}</button>`
: '<span class="text-muted small">없음</span>';
const visibleBadge = row.is_current
? '<span class="badge bg-success">공개중</span>'
: '<span class="badge bg-secondary">숨김</span>';
const historyBadge = row.is_history_milestone
? '<span class="badge bg-warning text-dark ms-2">연혁</span>'
: '';
const summaryPreview = escapeHtml(toPlainSummaryPreview(parsedActivity.body, 88));

tbody.insertAdjacentHTML('beforeend',`<tr>
<td class="text-center">${escapeHtml(row.event_date || '-')}</td>
<td class="text-center">${coverHtml}</td>
<td class="text-start fw-bold">${escapeHtml(row.title || '-')}${historyBadge}</td>
<td class="text-center">${visibleBadge}</td>
<td class="text-start small">${summaryPreview}</td>
<td class="text-center">
  <button class="btn btn-sm btn-light" onclick="openActivityModal('${escapeJsString(String(row.id || ''))}')">수정</button>
  <button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeleteActivity('${escapeJsString(String(row.id || ''))}')">삭제</button>
</td>
</tr>`);
});
tbody.querySelectorAll('[data-activity-view-id]').forEach(button=>button.addEventListener('click',()=>{const row=g_siteActivities.find(row=>String(row.id)===button.dataset.activityViewId);if(!row)return;const parsed=parseActivityContentWithGallery(row.content||'',row.file_url||'');openActivityPhotoPreview({kind:'url',url:parsed.galleryUrls[0]||row.file_url},button);}));
target.replaceChildren(...tbody.childNodes);g_siteActivities=rows;
return true;
}

function getActivityDraftSnapshot() {
const modal = document.getElementById('activityModal');
const values = Array.from(modal?.querySelectorAll('input,textarea,select') || [])
.filter(el => !el.closest('#activity-content-toolbar'))
.map(el => [el.id, el.type === 'file' ? Array.from(el.files || []).map(file => [file.name,file.size,file.lastModified]) : el.type === 'checkbox' ? el.checked : el.value]);
const photos = activityGalleryItems.map(item => [item.kind,item.url || '',item.fileId || '',item.file ? activityFileId(item.file) : null]);
return JSON.stringify([values, g_activityEditorBridge?.getRootHtml() || '', photos, window.CoopSiteInlineHost?.readStyles?.('activities',true) || {}]);
}

function isActivityContextCurrent(context, active=true) {
return g_adminMemberRuntime === context.runtime && canAccessAdminMemberTab('site')
  && (context.owner===undefined||context.owner===siteModalOwner())
  && (context.draft===undefined||context.draft===activityActiveDraft)
  && (context.epoch===undefined||context.epoch===activityDraftEpoch)
  && document.getElementById('activityModal') === context.modal
  && document.getElementById('activity-id')?.value === context.id
  && (!active || !root.frameElement?.hidden && root.CoopHomeVisualEditor?.current() === context.area);
}

function isActivityModalReadCurrent(read) {
return activityModalRead === read && !read.controller.signal.aborted
  && isActivityContextCurrent(read)
  && (read.snapshot == null || getActivityDraftSnapshot() === read.snapshot);
}

function cancelActivityModalRead() {
const read = activityModalRead;
if (!read) return;
read.controller.abort();window.clearTimeout(read.timer);
activityModalRead = null;g_activityModalOpening = false;
cancelActivitySourceRead();
}

function hasUnsavedActivityChanges() {
return Boolean(g_activityDraftBaseline && getActivityDraftSnapshot() !== g_activityDraftBaseline);
}

function bindActivityDraftGuard() {
const modal = document.getElementById('activityModal');
if (!modal || modal.dataset.draftGuardBound === '1') return;
modal.dataset.draftGuardBound = '1';
modal.addEventListener('show.bs.modal', () => { modal.dataset.activityShown = '0'; });
modal.addEventListener('shown.bs.modal', () => { modal.dataset.activityShown = '1';updateActivitySaveLabel(); });
modal.addEventListener('hide.bs.modal',()=>{++activityViewerIntent;});
modal.addEventListener('hidden.bs.modal', () => { flushActivityList();cancelActivitySourceRead();modal.dataset.activityShown = '0';root.CoopActivityPhotoViewer?.close();activityPhotoRenderRevision++;updateActivitySaveLabel(); });
for(const name of ['input','change'])modal.addEventListener(name,event=>{
activityEditRevision++;
if(event.target.id==='activity-date')g_activityDateUserEdited=true;
if(event.target.id==='activity-source-event-select')cancelActivitySourceRead();
captureActivityDraft();updateActivitySaveLabel();
});
document.getElementById('site-content-tabs')?.addEventListener('shown.bs.tab',()=>{if(root.CoopHomeVisualEditor?.current()!=='activities'){++activityViewerIntent;activityEditRevision++;activitySaveIntentEpoch++;}updateActivitySaveLabel();});
if(root.frameElement)new MutationObserver(()=>{if(root.frameElement.hidden){activityEditRevision++;activitySaveIntentEpoch++;}updateActivitySaveLabel();}).observe(root.frameElement,{attributes:true,attributeFilter:['hidden']});
modal.addEventListener('hide.bs.modal', event => {
if (g_activityAllowClose) { g_activityAllowClose = false;captureActivityDraft();return; }
if (isSavingActivity) { event.preventDefault(); return; }
captureActivityDraft();activityDraftEpoch++;cancelActivityModalRead();cancelActivitySourceRead();
});
}

function closeActivityAfterSave(shouldClose=()=>true) {
const modal = document.getElementById('activityModal');
if (!modal?.classList.contains('show')) return Promise.resolve();
return new Promise(resolve => {
const close = () => {
if (!shouldClose()) return resolve(false);
g_activityAllowClose = true;
modal.addEventListener('hidden.bs.modal', resolve, {once:true});
bootstrap.Modal.getOrCreateInstance(modal).hide();
};
// Bootstrap ignores hide() during its opening animation. A quick successful
// save must still close once, before the success notice opens on top.
if (modal.dataset.activityShown === '1') close();
else modal.addEventListener('shown.bs.modal', close, {once:true});
});
}

async function ensureActivityRichEditor() {
await root.AdminMemberAssets.ensureRichEditor();
if (!window.ApprovalRichEditor) throw new Error('편집기를 불러오지 못했습니다. 다시 시도해 주세요.');
const body=document.getElementById('activityModal')?.querySelector('.modal-body');
await window.ApprovalRichEditor.loadTiptapModules();
if(!body?.isConnected)return;
if (!g_activityEditorBridge) g_activityEditorBridge = window.ApprovalRichEditor.createTiptapBridge({
source:body.querySelector('#activity-content'), editor:body.querySelector('#activity-content-editor'), toolbar:body.querySelector('#activity-content-toolbar'),
siteColors:true,
placeholder:'우리 소식에 올릴 내용을 작성하세요.',
buildHtmlFromSource:noticeContentToEditorHtml, normalizeHtml:sanitizeAboutHtml,
askText:async (label, options) => (await window.CoopDialog.prompt(label, options?.value || '')),
showMessage:message => myAlert(message, 'warning')
});
g_activityEditorBridge.ensure();
const editor = g_activityEditorBridge.getEditor();
if (editor && !document.getElementById('activity-content-editor').dataset.homePreviewBound) {
document.getElementById('activity-content-editor').dataset.homePreviewBound = 'true';
editor.on('update', queueHomePreviewUpdate);
}
return g_activityEditorBridge;
}

function updateActivitySaveLabel() {
const button = document.getElementById('btn-save-site-activity');
const open=document.getElementById('activityModal')?.classList.contains('show')&&!root.frameElement?.hidden&&root.CoopHomeVisualEditor?.current()==='activities';
const follow=siteWriteLabel(activityActiveDraft);
if (button) { button.textContent = follow||(document.getElementById('activity-visible')?.checked ? '공개로 저장' : '비공개로 저장'); button.disabled = !open || g_activityModalOpening || isSavingActivity || !!activitySourceRead || !canAccessAdminMemberTab('site'); }
const discard=document.getElementById('activity-discard-draft');if(discard)discard.disabled=!open||g_activityModalOpening||isSavingActivity||!!activitySourceRead||!canAccessAdminMemberTab('site')||!hasUnsavedActivityChanges();
const status = document.getElementById('activity-save-status');
if (status) status.textContent = isSavingActivity ? '저장 중…' : follow ? '기존 저장 결과를 먼저 확인해 주세요.' : hasUnsavedActivityChanges() ? '저장하지 않은 변경사항' : '';
}

let activityListDeferred=false;
function flushActivityList(){
 if(!activityListDeferred || g_activityModalOpening || isSavingActivity || root.frameElement?.hidden
   || root.CoopHomeVisualEditor?.current()!=='activities'||document.getElementById('activityModal')?.classList.contains('show'))return;
 activityListDeferred=false;
 void fetchActivities({refresh:true});
}
async function openLinkedActivity({activityId,meetingId,sourceEventId}){
 if(root.CoopHomeVisualEditor?.current()!=='activities'||!canAccessAdminMemberTab('site'))return;
 // This list is obscured while editing. Read it once, only on return.
 activityListDeferred=true;
 try{
   await openActivityModal(activityId||null,(meetingId||activityId)?'':sourceEventId,meetingId||'');
 }finally{flushActivityList();}
}
async function openActivityModal(id, sourceEventId = '', fromMeeting = '') {
if (g_activityModalOpening || isSavingActivity) return;
const modal = document.getElementById('activityModal');
if(!modal||!canAccessAdminMemberTab('site')||root.frameElement?.hidden)return;
if(id&&root.CoopHomeVisualEditor?.current()==='history'){
 selectAdminMemberSiteSubTab('sub-activities');
 root.CoopHomeVisualEditor.select('activities',false);
 root.ErpSiteAdminGroups?.mount()?.sync();
 activityListDeferred=true;
}
if(modal.classList.contains('show')||root.CoopHomeVisualEditor?.current()!=='activities')return;
cancelActivitySourceRead();
let meeting=null,existing=null;
if(fromMeeting||sourceEventId&&!id){
 const ticket={modal,runtime:g_adminMemberRuntime,area:'activities',owner:siteModalOwner(),
  id:document.getElementById('activity-id').value,controller:new AbortController()};
 activityModalRead=ticket;g_activityModalOpening=true;
 try{
   // A saved article can have moved or been replaced since the meeting was viewed.
   // Resolve the current source instead of trusting the old article identifier.
   if(id||!fromMeeting){
     const column=fromMeeting?'source_meeting_package_id':'source_participation_event_id';
     const {data,error}=await siteEditorSafety().limited(signal=>scopeAdminTenant(_supabase.from('site_documents').select('*'))
       .eq('category','activity').eq(column,fromMeeting||sourceEventId).maybeSingle().abortSignal(signal));
     if(!isActivityModalReadCurrent(ticket))return;
     if(error||data&&data[column] !== (fromMeeting||sourceEventId))throw Error();
     existing=data;
     id=existing?.id||null;
   }
   if(fromMeeting&&!id){
     meeting=await siteEditorSafety().limited(signal=>readMeetingActivity(fromMeeting,signal));
     if(!isActivityModalReadCurrent(ticket))return;
     if(meeting.linked_activity_id){id=meeting.linked_activity_id;meeting=null;}
   }
 }catch(error){
   if(isActivityModalReadCurrent(ticket))myAlert('연결된 기록을 불러오지 못했습니다. 다시 열어 주세요.','warning');
   return;
 }finally{
   if(activityModalRead===ticket){activityModalRead=null;g_activityModalOpening=false;}
 }
}
const mounted=mountActivityDraft(id,fromMeeting?'meeting:'+fromMeeting:sourceEventId);if(!mounted)return;
g_activityModalOpening = true;
const read = {modal, runtime:g_adminMemberRuntime, area:root.CoopHomeVisualEditor?.current(),
  owner:siteModalOwner(),draft:mounted.draft,epoch:activityDraftEpoch,
  id:document.getElementById('activity-id')?.value, controller:new AbortController(), snapshot:null};
activityModalRead = read;
read.timer = window.setTimeout(() => {
const current = isActivityModalReadCurrent(read);
if (activityModalRead !== read) return;
cancelActivityModalRead();
if (current) myAlert('조회가 지연되어 중단했습니다. 다시 열어 주세요.','warning');
},15000);
try {
await ensureActivityRichEditor();
if (!isActivityModalReadCurrent(read)) return;
bindActivityDraftGuard();
if(mounted.cached){
renderActivityCoverPreview();
bootstrap.Modal.getOrCreateInstance(modal).show();
return;
}
g_activityDraftBaseline = '';
g_activityAllowClose = false;
g_activityDateUserEdited = Boolean(id);
document.getElementById('activity-id').value = id || '';
read.id = id || '';
document.getElementById('activity-cover-file').value = '';
document.getElementById('activity-cover-removed').value = '0';
document.getElementById('activity-cover-original').value = '';
document.getElementById('activity-title').value = '';
CoopSiteInlineHost.setStyles('activities',{});
document.getElementById('activity-date').value = getAdminMemberKstDateString();
document.getElementById('activity-content').value = '';
document.getElementById('activity-visible').checked = true;
document.getElementById('activity-history-milestone').checked = false;
document.getElementById('activity-history-title').value = '';
setActivitySourceEventId('');
setActivityGalleryItemsFromUrls([]);
read.snapshot = getActivityDraftSnapshot();
let linkedSourceId = meeting?'meeting:'+meeting.package_id:String(sourceEventId || '').trim();

if (id) {
const { data, error } = existing?{data:existing}:await scopeAdminTenant(_supabase.from('site_documents').select('*'))
  .eq('id', id)
  .eq('category', 'activity')
  .maybeSingle().abortSignal(read.controller.signal);
if (!isActivityModalReadCurrent(read)) return;
if (error) {
myAlert('활동 내역을 불러오지 못했습니다: ' + error.message, 'error');
return;
}
if (!data || fromMeeting&&data.source_meeting_package_id!==fromMeeting) {
myAlert('우리 소식을 찾지 못했습니다. 목록을 다시 확인해 주세요.', 'warning');
return;
}
if (data) {
const parsedActivity = parseActivityContentWithGallery(data.content || '', data.file_url || '');
mounted.draft.expectedAt=data.updated_at??null;
mounted.draft.reviewBase=siteReviewRow('activity',data);
document.getElementById('activity-title').value = data.title || '';
CoopSiteInlineHost.setStyles('activities',data.text_styles || {});
document.getElementById('activity-date').value = data.event_date || getAdminMemberKstDateString();
document.getElementById('activity-content').value = parsedActivity.body || '';
document.getElementById('activity-visible').checked = data.is_current !== false;
document.getElementById('activity-history-milestone').checked = data.is_history_milestone === true;
document.getElementById('activity-history-title').value = data.history_title || '';
document.getElementById('activity-cover-original').value = JSON.stringify(parsedActivity.galleryUrls);
setActivityGalleryItemsFromUrls(parsedActivity.galleryUrls);
linkedSourceId = data.source_meeting_package_id?'meeting:'+data.source_meeting_package_id:String(data.source_participation_event_id || '').trim();
read.snapshot = getActivityDraftSnapshot();
}
}

syncActivityHistoryMilestoneUi();
await loadActivityParticipationEvents(linkedSourceId, {meeting,isCurrent:()=>isActivityModalReadCurrent(read),onApplied:()=>{read.snapshot=getActivityDraftSnapshot();}});
if (!isActivityModalReadCurrent(read)) return;
setActivitySourceEventId(linkedSourceId);
if(meeting)fillMeetingActivity(meeting);
else if (!id && linkedSourceId) {
try {
read.snapshot = null; // The source importer has its own exact draft/File owner guard.
if (!(await applyActivitySourceEvent(linkedSourceId, { prefill:true }))) return;
if (!isActivityModalReadCurrent(read)) return;
} catch (error) {
if (!isActivityModalReadCurrent(read)) return;
myAlert('연동할 회의·교육 기록을 불러오지 못했습니다: ' + (error?.message || error), 'error');
return;
}
}

g_activityOriginalBody = document.getElementById('activity-content').value;
g_activityEditorBridge.syncFromSource();
g_activityEditorLoadedHtml = g_activityEditorBridge.getRootHtml();
g_activityDraftBaseline = getActivityDraftSnapshot();
captureActivityDraft();
updateActivitySaveLabel();
bootstrap.Modal.getOrCreateInstance(modal).show();
} catch (error) {
if (!isActivityModalReadCurrent(read)) return;
myAlert('우리 소식 작성 화면을 열지 못했습니다: ' + (error?.message || error), 'error');
} finally {
window.clearTimeout(read.timer);
if (activityModalRead === read) { activityModalRead=null;g_activityModalOpening=false;updateActivitySaveLabel();flushActivityList(); }
}
}

function syncActivityHistoryMilestoneUi() {
const checked = document.getElementById('activity-history-milestone')?.checked === true;
const area = document.getElementById('activity-history-title-area');
const input = document.getElementById('activity-history-title');
if (area) area.classList.toggle('hidden', !checked);
if (input) input.disabled = !checked;
}

async function saveActivity() {
  const modal=document.getElementById('activityModal'),draft=activityActiveDraft;
  if(!draft||isSavingActivity||activitySourceRead||!canAccessAdminMemberTab('site')||root.frameElement?.hidden
    ||!modal?.classList.contains('show')||root.CoopHomeVisualEditor?.current()!=='activities')return;
  const safety=siteEditorSafety(),recovering=!!safety.status(draft);
  const read=id=>document.getElementById(id)?.value||'';
  const context={runtime:g_adminMemberRuntime,modal,area:'activities',id:read('activity-id'),owner:siteModalOwner(),draft,epoch:activityDraftEpoch};
  activitySaveIntentEpoch++;isSavingActivity=true;updateActivitySaveLabel();
  try{
    if(recovering){await safety.recover(draft);return;}
    const unchangedBody=g_activityEditorBridge?.getRootHtml()===g_activityEditorLoadedHtml;
    if(!g_activityEditorBridge?.syncToSource())return myAlert('편집기를 먼저 불러와 주세요.','warning');
    const title=read('activity-title').trim(),date=read('activity-date');
    const content=unchangedBody?g_activityOriginalBody:read('activity-content');
    const milestone=document.getElementById('activity-history-milestone')?.checked===true,historyTitle=read('activity-history-title').trim();
    if(!title)return myAlert('제목을 입력하세요.','warning');
    if(!date)return myAlert('활동일을 입력하세요.','warning');
    if(historyTitle.length>120)return myAlert('연혁용 제목은 120자 이내로 입력하세요.','warning');
    const submittedSnapshot=JSON.parse(getActivityDraftSnapshot());
    const gallery=activityGalleryItems.map(item=>({original:item,value:{...item}}));
    const submittedFiles=Array.from(document.getElementById('activity-cover-file').files||[]);
    const published=new Map(),urls=[];
    const payload={p_title:title,p_date:date,p_content:content,p_file_url:null,
      p_is_current:document.getElementById('activity-visible').checked,
      p_source_meeting_package_id:getActivityMeetingId()||null,
      p_source_participation_event_id:getActivitySourceEventId()||null,p_is_history_milestone:milestone,
      p_history_title:milestone?historyTitle||null:null,p_text_styles:submittedSnapshot[3]};
    const folder='site-activities/'+context.runtime.coop_id;
    for(const {original,value:item} of gallery){
      if(!isActivityContextCurrent(context))return;
      if(item.kind==='url'&&item.url)urls.push(item.url);
      else if(item.kind==='file'&&item.file){
        const url=await uploadSiteEditorFile(item.file,folder);
        urls.push(url);published.set(original,url);
      }else if(item.kind==='participation'){
        const url=await publishActivityParticipationPhoto(item,original);
        urls.push(url);published.set(original,url);
      }
    }
    if(!isActivityContextCurrent(context))return;
    const final=normalizeActivityGalleryUrls(urls),cover=final[0]||'';
    payload.p_content=buildActivityContentWithGallery(content,final);payload.p_file_url=cover||null;
    await saveSiteReviewed(context,'activity',context.id,payload,async result=>{
      // Resuming the same draft can change its mount epoch, but not its owner,
      // hidden row ID or DOM/File nodes.
      const live={...context,epoch:activityDraftEpoch};
      if(!isActivityContextCurrent(live,false))return false;
      if(result.status==='changed'||result.status==='missing'){
        if(isActivityContextCurrent(live))siteWriteBlocked(result);
        return false;
      }
      const id=result.item_id;if(!id)return false;
      document.getElementById('activity-id').value=id;live.id=id;
      activityDrafts.delete(draft.key);
      draft.key=JSON.stringify([draft.owner,id]);draft.targetId=id;draft.expectedAt=result.item_revision;
      document.getElementById('activity-cover-original').value=JSON.stringify(final);
      activityGalleryItems=activityGalleryItems.map(item=>published.has(item)?{kind:'url',url:published.get(item)}:item);
      const held=new Set(activityGalleryItems.map(item=>item.objectUrl).filter(Boolean));
      activityGalleryObjectUrls=activityGalleryObjectUrls.filter(url=>{
        if(held.has(url))return true;URL.revokeObjectURL(url);return false;
      });
      const input=document.getElementById('activity-cover-file');
      if(input.files.length===submittedFiles.length&&submittedFiles.every((file,i)=>file===input.files[i]))input.value='';
      renderActivityCoverPreview();
      const fields=new Map([['activity-id',id],['activity-cover-original',JSON.stringify(final)],['activity-cover-file',[]],
        ['activity-cover-url',cover],['activity-cover-removed',final.length?'0':'1']]);
      submittedSnapshot[0]=submittedSnapshot[0].map(([key,value])=>[key,fields.has(key)?fields.get(key):value]);
      submittedSnapshot[2]=final.map(url=>['url',url,'',null]);
      g_activityDraftBaseline=JSON.stringify(submittedSnapshot);
      g_activityOriginalBody=content;g_activityEditorLoadedHtml=submittedSnapshot[1];
      const later=captureActivityDraft();
      if(isActivityContextCurrent(live)){
        if(!later)await closeActivityAfterSave(()=>isActivityContextCurrent(live)&&!hasUnsavedActivityChanges());
        if(isActivityContextCurrent(live)){
          myAlert(later?'저장했습니다. 이후 편집한 내용과 사진은 남겨 두었습니다.':'저장했습니다.');
          activityListDeferred=true;
        }
      }
      return true;
    });
  }catch(error){
    if(isActivityContextCurrent(context))myAlert(/SITE_ACTIVITY_SOURCE_MEETING_ALREADY_LINKED/.test(error?.message||'')?
      '이미 연결된 우리 소식이 있습니다. 목록에서 해당 글을 수정해 주세요.':'우리 소식 저장: '+(error?.message||'다시 확인해 주세요.'),'warning');
  }finally{
    isSavingActivity=false;captureActivityDraft();updateActivitySaveLabel();flushActivityList();
  }
}



function getExternalNewsAdminScopeLabel(scope) {
return scope === 'national' ? '전국' : '광역';
}

function normalizeExternalNewsAdminUrl(value) {
if(typeof value!=='string'||!value.trim())return '';
try {
const url = new URL(String(value || '').trim(), window.location.origin);
if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
} catch (_) {}
return '';
}

function renderExternalNewsSyncStatus(feeds = []) {
const box = document.getElementById('externalNewsSyncStatus');
if (!box) return;
const rows = Array.isArray(feeds) ? feeds : [];
if (rows.length === 0) {
box.className = 'alert alert-light border small py-2 px-3';
box.textContent = '등록된 RSS 설정이 없습니다.';
return;
}
box.className = 'alert alert-light border small py-2 px-3 external-news-sync-summary';
box.innerHTML = rows.map((feed) => {
const scopeLabel = getExternalNewsAdminScopeLabel(feed.scope);
const status = String(feed.last_sync_status || '').trim();
const statusBadge = status === 'success'
? '<span class="badge bg-success">정상</span>'
: (status === 'error' ? '<span class="badge bg-danger">오류</span>' : '<span class="badge bg-secondary">대기</span>');
const syncedAt = feed.last_synced_at ? formatAdminMemberKstDateTime(feed.last_synced_at) : '아직 없음';
const message = escapeHtml(feed.last_sync_message || '');
return `<span>${escapeHtml(scopeLabel)} ${statusBadge} <span class="text-muted">최근 ${escapeHtml(syncedAt)}</span>${message ? ` <span class="text-muted">· ${message}</span>` : ''}</span>`;
}).join('');
}

let externalNewsRead=null,externalNewsOwner='';
function externalNewsScopeCurrent(context) {
return !!context.owner&&context.owner===siteModalOwner()&&context.runtime===g_adminMemberRuntime
&&canAccessAdminMemberTab('site')&&!root.frameElement?.hidden
&&document.getElementById('tab-site')?.classList.contains('active')
&&document.getElementById('sub-external-news')?.classList.contains('active')
&&document.getElementById('externalNewsListBody')===context.body;
}
function externalNewsReadCurrent(read) {
return externalNewsRead===read&&!read.controller.signal.aborted&&externalNewsScopeCurrent(read);
}
function externalNewsReadStatus(text,busy=false) {
const status=document.getElementById('external-news-read-status');if(status)status.textContent=text;
const retry=document.getElementById('external-news-retry');if(retry)retry.disabled=busy;
document.getElementById('externalNewsListBody')?.setAttribute('aria-busy',String(busy));
}
function cancelExternalNewsRead() {
const read=externalNewsRead;if(!read)return;
externalNewsRead=null;read.controller.abort();window.clearTimeout(read.timer);read.release({cancelled:true});
externalNewsReadStatus('');
}
function fetchExternalNewsAdmin(options={}) {
const context={owner:siteModalOwner(),runtime:g_adminMemberRuntime,body:document.getElementById('externalNewsListBody')};
if(!externalNewsScopeCurrent(context))return Promise.resolve(false);
if(externalNewsRead){if(!options.refresh&&externalNewsReadCurrent(externalNewsRead))return externalNewsRead.promise;cancelExternalNewsRead();}
if(externalNewsOwner!==context.owner){context.body.replaceChildren();g_externalNewsAdmin=[];const sync=document.getElementById('externalNewsSyncStatus');if(sync){sync.className='alert alert-light border small py-2 px-3';sync.textContent='최근 동기화 상태를 불러오는 중입니다.';}externalNewsOwner=context.owner;}
const read={...context,controller:new AbortController(),release:null,timer:0,promise:null};externalNewsRead=read;
externalNewsReadStatus('외부 소식을 불러오는 중입니다.',true);
const stopped=new Promise((resolve,reject)=>{read.release=resolve;read.timer=window.setTimeout(()=>{read.timedOut=true;reject(Error('EXTERNAL_NEWS_TIMEOUT'));read.controller.abort();},15000);});
read.promise=(async()=>{try {
const results=await Promise.race([Promise.all([
scopeAdminTenant(_supabase.from('site_external_news_feeds').select('scope,last_sync_status,last_synced_at,last_sync_message')).order('scope', { ascending: true }).abortSignal(read.controller.signal),
scopeAdminTenant(_supabase.from('site_external_news').select('scope,title,image_url,external_link,source_name,published_at,is_visible,removed_at'))
  .order('published_at', { ascending: false, nullsFirst: false })
  .order('updated_at', { ascending: false })
  .limit(40).abortSignal(read.controller.signal)
]),stopped]);
if(!externalNewsReadCurrent(read)||results?.cancelled)return false;
const [feedsResult,newsResult]=results;
if(feedsResult.error||newsResult.error)throw feedsResult.error||newsResult.error;
if(!Array.isArray(feedsResult.data)||!Array.isArray(newsResult.data))throw Error('EXTERNAL_NEWS_INVALID');
renderExternalNewsSyncStatus(feedsResult.data);
renderExternalNewsAdminRows(newsResult.data,context.body);externalNewsReadStatus('');return true;
}catch(error){if(externalNewsRead===read&&externalNewsScopeCurrent(read)){
context.body.replaceChildren();g_externalNewsAdmin=[];
document.getElementById('externalNewsSyncStatus')?.replaceChildren();
CoopSafeLog.error('[fetchExternalNewsAdmin] failed:',error);
externalNewsReadStatus(read.timedOut?'조회가 지연되었습니다. 다시 확인해 주세요.':'외부 소식을 불러오지 못했습니다. 다시 확인해 주세요.');
}return false;
}finally{window.clearTimeout(read.timer);if(externalNewsRead===read){externalNewsRead=null;const retry=document.getElementById('external-news-retry');if(retry)retry.disabled=false;read.body.setAttribute('aria-busy','false');}}})();
return read.promise;
}
function renderExternalNewsAdminRows(rows,tbody) {
g_externalNewsAdmin=rows;
if (g_externalNewsAdmin.length === 0) {
tbody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-muted">동기화된 외부 소식이 없습니다.</td></tr>';
return;
}

tbody.innerHTML = g_externalNewsAdmin.map((row) => {
const imageUrl = normalizeExternalNewsAdminUrl(row.image_url);
const linkUrl = normalizeExternalNewsAdminUrl(row.external_link);
const thumbHtml = imageUrl
? `<img class="external-news-thumb-admin" loading="lazy" decoding="async" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(row.title || '외부 소식 썸네일')}">`
: '<span class="text-muted small">없음</span>';
const statusBadge = row.removed_at != null || row.is_visible !== true
? '<span class="badge bg-secondary ms-1">비노출</span>'
: '<span class="badge bg-success ms-1">노출</span>';
return `<tr>
<td class="text-center">${escapeHtml(getExternalNewsAdminScopeLabel(row.scope))}${statusBadge}</td>
<td class="text-center">${thumbHtml}</td>
<td class="text-start">
  <div class="fw-bold">${escapeHtml(row.title || '-')}</div>
  ${linkUrl ? `<a class="small text-decoration-none" href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener">원문 열기</a>` : '<span class="small text-muted">원문 링크 없음</span>'}
</td>
<td class="text-center">${escapeHtml(formatAdminMemberKstDate(row.published_at, '-'))}</td>
<td class="text-center">${escapeHtml(row.source_name || '-')}</td>
</tr>`;
}).join('');
}

let pendingNewsSync=null;
function externalNewsSyncResult(data) {
    const unknown=['RSS 동기화 결과를 확인하지 못했습니다. 최근 동기화 상태를 확인해 주세요.', 'warning'];
    if (!Array.isArray(data?.feeds)) return unknown;
    if (!data.feeds.length) return data.ok===true ? ['동기화할 RSS 설정이 없습니다.', 'warning'] : unknown;
    const validCount=value=>Number.isSafeInteger(value)&&value>=0;
    let upserted=0,removed=0;
    const failed=[];
    for (const feed of data.feeds) {
        if (!['regional','national'].includes(feed?.scope)) return unknown;
        if (feed.status==='error') {
            failed.push(getExternalNewsAdminScopeLabel(feed.scope)+' 소식');
            continue;
        }
        if (feed.status!=='success'||!validCount(feed.upserted_count)||!validCount(feed.removed_count)) return unknown;
        upserted+=feed.upserted_count;
        removed+=feed.removed_count;
    }
    // The sync function returns HTTP 207 (not an SDK error) even if every feed fails.
    if (failed.length===data.feeds.length) return [failed.join('·')+' 동기화 실패', 'error'];
    if (data.total_upserted!==upserted || data.total_removed!==removed) return unknown;
    const total='('+upserted.toLocaleString('ko-KR')+'건 반영, '+removed.toLocaleString('ko-KR')+'건 비노출)';
    if (failed.length) return [failed.join('·')+' 동기화 실패. 나머지 소식만 반영했습니다. '+total, 'warning'];
    return data.ok===true ? ['RSS 동기화가 완료되었습니다. '+total,'success'] : unknown;
}
async function syncExternalNewsAdmin() {
    const button=document.getElementById('external-news-sync');
    const job={owner:siteModalOwner(),runtime:g_adminMemberRuntime,body:document.getElementById('externalNewsListBody')};
    if (!button||!externalNewsScopeCurrent(job)||pendingNewsSync?.owner===job.owner) return;
    pendingNewsSync=job;
    const current=()=>pendingNewsSync===job&&externalNewsScopeCurrent(job);
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    cancelExternalNewsRead();
    externalNewsReadStatus('RSS 동기화 중입니다.',true);
    let result;
    try {
        const {data,error}=await window.ERPReadDeadline.run(()=>invokeAdminMemberEdgeFunction('site-news-rss-sync',{
            scopes:['regional','national']
        }),{timeoutMs:60000});
        if (!current()) return;
        result=error ? ['RSS 동기화 실패: '+await getAdminMemberEdgeErrorMessage(error),'error'] : externalNewsSyncResult(data);
    } catch {
        result=externalNewsSyncResult(null);
    } finally {
        try {
            if (current()&&result) {
                const loaded=await fetchExternalNewsAdmin({refresh:true});
                if (current()&&loaded) myAlert(...result);
            }
        } finally {
            if (pendingNewsSync===job) {
                pendingNewsSync=null;
                button.disabled=false;
                button.removeAttribute('aria-busy');
                if (!externalNewsRead && job.owner===siteModalOwner() && !externalNewsScopeCurrent(job)) externalNewsReadStatus('');
            }
        }
    }
}

function hasPartnerPendingChanges(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.keys(value).some((key) => {
        const cell = value[key];
        return String(cell ?? '').trim() !== '';
    });
} // End of hasPartnerPendingChanges

function resolvePartnerPendingPreview(partner) {
    const pending = hasPartnerPendingChanges(partner?.pending_changes) ? partner.pending_changes : null;
    return {
        name: pending?.name || partner?.name || '-',
        description: pending?.description || partner?.description || '-',
        badgeLabel: pending ? '수정 요청' : '신규 신청'
    };
} // End of resolvePartnerPendingPreview

function renderPartnerSyncedBadgePreview(badgeCodes, emptyMessage, noteMessage) {
    const box = document.getElementById('partner-badge-preview');
    const note = document.getElementById('partner-badge-note');
    if (!box || !note) return;

    note.textContent = noteMessage || '조합원 관리에서 부여한 뱃지가 실시간 연동됩니다.';

    const codes = Array.isArray(badgeCodes) ? badgeCodes.filter(Boolean) : [];
    if (!codes.length) {
        box.innerHTML = `<span class="small text-muted">${escapeHtml(emptyMessage || '연동된 뱃지가 없습니다.')}</span>`;
        return;
    }

    let html = '';
    codes.forEach((code) => {
        const badge = (g_badges || []).find((item) => item.code === code);
        if (badge) html += Badges.renderPill(badge);
    });

    box.innerHTML = html || `<span class="small text-muted">${escapeHtml(emptyMessage || '연동된 뱃지가 없습니다.')}</span>`;
} // End of renderPartnerSyncedBadgePreview

async function fetchPartnerMemberBadgeCodes(memberId) {
    const safeMemberId = String(memberId || '').trim();
    if (!safeMemberId) return { found: false, codes: [] };

    const { data: member, error: memberError } = await scopeAdminTenant(
        _supabase.from('coop_members').select('id').eq('member_id', safeMemberId).maybeSingle()
    );
    if (memberError) throw memberError;
    if (!member || !member.id) return { found: false, codes: [] };

    const { data: rows, error: badgeError } = await scopeAdminTenant(
        _supabase.from('coop_member_badges').select('badge_id').eq('member_uid', member.id)
    );
    if (badgeError) throw badgeError;

    const codes = [];
    (rows || []).forEach((row) => {
        const badge = (g_badges || []).find((item) => Number(item.id) === Number(row.badge_id));
        if (badge && badge.code && !codes.includes(badge.code)) codes.push(badge.code);
    });

    return { found: true, codes };
} // End of fetchPartnerMemberBadgeCodes

async function refreshPartnerBadgeSyncPreview(memberId, fallbackCodes = []) {
    const seq = ++g_partnerBadgePreviewRequestSeq;
    const safeMemberId = String(memberId || '').trim();

    if (!safeMemberId) {
        renderPartnerSyncedBadgePreview(
            Array.isArray(fallbackCodes) ? fallbackCodes : [],
            '조합원 번호를 입력하면 연동된 뱃지가 표시됩니다.',
            '조합원 관리에서 부여한 뱃지가 실시간 연동됩니다.'
        );
        return;
    }

    try {
        const result = await fetchPartnerMemberBadgeCodes(safeMemberId);
        if (seq !== g_partnerBadgePreviewRequestSeq) return;

        if (!result.found) {
            renderPartnerSyncedBadgePreview(
                [],
                '일치하는 조합원을 찾지 못했습니다.',
                '저장 시 연동 뱃지는 비워집니다.'
            );
            return;
        }

        renderPartnerSyncedBadgePreview(
            result.codes,
            '이 조합원에 부여된 뱃지가 없습니다.',
            '조합원 관리에서 부여한 뱃지가 실시간 연동됩니다.'
        );
    } catch (error) {
        CoopSafeLog.warn("refreshPartnerBadgeSyncPreview failed:", error);
        if (seq !== g_partnerBadgePreviewRequestSeq) return;
        renderPartnerSyncedBadgePreview(
            Array.isArray(fallbackCodes) ? fallbackCodes : [],
            '연동된 뱃지를 불러오지 못했습니다.',
            '조합원 관리에서 부여한 뱃지가 실시간 연동됩니다.'
        );
    }
} // End of refreshPartnerBadgeSyncPreview

function bindPartnerBadgeSyncInput() {
    const input = document.getElementById('pt-member-id');
    if (!input || input.dataset.badgeSyncBound === '1') return;

    const queueRefresh = () => {
        clearTimeout(g_partnerBadgeSyncTimer);
        const nextMemberId = input.value,owner=siteModalOwner();
        g_partnerBadgeSyncTimer = setTimeout(() => {
            if(!input.isConnected||document.getElementById('pt-member-id')!==input||siteModalOwner()!==owner||!canAccessAdminMemberTab('site'))return;
            refreshPartnerBadgeSyncPreview(nextMemberId, []);
        }, 180);
    };

    input.addEventListener('input', queueRefresh);
    input.addEventListener('change', queueRefresh);
    input.addEventListener('blur', queueRefresh);
    input.dataset.badgeSyncBound = '1';
} // End of bindPartnerBadgeSyncInput

function parsePartnerRequestSnapshot(value) {
    if (!value) return {};
    if (typeof value === 'object' && !Array.isArray(value)) return value;
    if (typeof value !== 'string') return {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
        return {};
    }
} // End of parsePartnerRequestSnapshot

function getPartnerRequestKindLabel(kind) {
    const value = String(kind || '').trim();
    if (value === 'new') return '신규 신청';
    if (value === 'pending_update') return '대기 신청 수정';
    if (value === 'active_update') return '수정 요청';
    if (value === 'client_failure') return '화면 처리 실패';
    return '확인 필요';
} // End of getPartnerRequestKindLabel

function getPartnerRequestStageLabel(stage) {
    const value = String(stage || '').trim();
    if (value === 'database_request') return '신청 저장';
    if (value === 'logo_upload') return '로고 업로드';
    if (value === 'rpc_call') return '신청 호출';
    return '확인 필요';
} // End of getPartnerRequestStageLabel

function getPartnerRequestOutcomeBadge(outcome) {
    const value = String(outcome || '').trim();
    if (value === 'success') return '<span class="badge bg-success">성공</span>';
    if (value === 'failure') return '<span class="badge bg-danger">실패</span>';
    return '<span class="badge bg-secondary">확인</span>';
} // End of getPartnerRequestOutcomeBadge

function renderPartnerRequestLogs(rows) {
    const tbody = document.getElementById('partnerRequestLogBody');
    const summary = document.getElementById('partnerRequestLogSummary');
    if (!tbody) return;

    const list = Array.isArray(rows) ? rows : [];
    if (summary) {
        summary.textContent = list.length > 0
            ? `최근 ${list.length.toLocaleString('ko-KR')}건 표시`
            : '';
    }

    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">아직 기록된 파트너 신청 이력이 없습니다.</td></tr>';
        return;
    }

    tbody.innerHTML = list.map((row) => {
        const snapshot = parsePartnerRequestSnapshot(row.request_snapshot);
        const partnerName = snapshot.partner_name || snapshot.name || '-';
        const hasLogo = snapshot.has_logo === true ? '<div class="partner-request-log-snapshot">로고 포함</div>' : '';
        const linkUrl = String(snapshot.link_url || '').trim();
        const linkHint = linkUrl ? '<div class="partner-request-log-snapshot">링크 입력</div>' : '';
        const message = String(row.message || '').trim() || '-';

        return `
            <tr>
                <td class="text-center small">${escapeHtml(formatAdminMemberKstDateTimeSeconds(row.created_at, '-'))}</td>
                <td class="text-center">${getPartnerRequestOutcomeBadge(row.outcome)}</td>
                <td>
                    <div class="fw-semibold">${escapeHtml(getPartnerRequestStageLabel(row.stage))}</div>
                    <div class="small text-muted">${escapeHtml(getPartnerRequestKindLabel(row.request_kind))}</div>
                </td>
                <td class="text-center">${escapeHtml(row.target_member_id || '-')}</td>
                <td>
                    <div class="fw-semibold">${escapeHtml(partnerName)}</div>
                    ${hasLogo}${linkHint}
                </td>
                <td class="partner-request-log-message">${escapeHtml(message)}</td>
            </tr>`;
    }).join('');
} // End of renderPartnerRequestLogs

async function fetchPartnerRequestLogs() {
    const tbody = document.getElementById('partnerRequestLogBody');
    const summary = document.getElementById('partnerRequestLogSummary');
    if (!tbody || !document.getElementById('partner-request-log-pane')?.classList.contains('active')) return false;
    const read = beginAdminSiteListRead('partner-logs','sub-partners');
    if (!read) return false;
    const current = () => isAdminSiteListReadCurrent(read) && document.getElementById('partner-request-log-pane')?.classList.contains('active');

    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">신청 이력을 불러오는 중...</td></tr>';
    if (summary) summary.textContent = '';

    try {
        const { data, error } = await runAdminMemberRead(() => scopeAdminTenant(
            _supabase
                .from('site_partner_request_logs')
                .select('id, target_member_id, request_kind, outcome, stage, message, request_snapshot, created_at')
        )
            .order('created_at', { ascending: false })
            .limit(PARTNER_REQUEST_LOG_LIMIT),read.controller.signal);

        if (!current()) return false;
        if (error || !Array.isArray(data)) throw error || new Error('PARTNER_REQUEST_LOG_INVALID');
        renderPartnerRequestLogs(data);
        return true;
    } catch (error) {
        if (!current()) return false;
        CoopSafeLog.error("fetchPartnerRequestLogs failed:", error);
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">신청 이력을 불러오지 못했습니다. 새로고침을 눌러 주세요.</td></tr>';
        return false;
    } finally {
        finishAdminSiteListRead(read);
    }
} // End of fetchPartnerRequestLogs

function refreshSitePartnerPane() {
    if (document.getElementById('partner-request-log-pane')?.classList.contains('active')) return fetchPartnerRequestLogs();
    return fetchPartners();
}

async function fetchPartners() {
    const pendingBody = document.getElementById('partnerPendingBody');
    const activeBody = document.getElementById('partnerActiveBody');
    if (!pendingBody || !activeBody || !document.getElementById('partner-manage-pane')?.classList.contains('active')) return false;
    const read = beginAdminSiteListRead('partners','sub-partners');
    if (!read) return false;
    const current = () => isAdminSiteListReadCurrent(read) && document.getElementById('partner-manage-pane')?.classList.contains('active');
    pendingBody.replaceChildren();
    activeBody.replaceChildren();
    activeBody.setAttribute('aria-busy','true');
    setAdminListStatus('partner-list-status','loading','함께하는 단체를 불러오는 중입니다…');
    try {
        const { data:list,error } = await runAdminMemberRead(() => scopeAdminTenant(_supabase.from('site_partners').select('*'))
            .order('display_order'),read.controller.signal);
        if (!current()) return false;
        if (error || !Array.isArray(list)) throw error || new Error('PARTNER_LIST_INVALID');
        renderPartnerLists(list,pendingBody,activeBody);
        activeBody.setAttribute('aria-busy','false');
        setAdminListStatus('partner-list-status','ready');
        if (list.some(item => Array.isArray(item.badges) && item.badges.length)) {
            // Badge styles are optional; a slow or failed badge read does not block or rebuild the row actions.
            const byId = new Map(list.map(item=>[String(item.id),item]));
            try {
                const badges = await window.ERPReadDeadline.run(async signal => {
                    await ensureBadgesReady();
                    if (signal.aborted) return [];
                    const {data,error} = await window.ERPReadDeadline.query(_supabase.from('site_badges').select('*')
                        .eq('is_active',true).order('display_order',{ascending:true}),signal);
                    if (error || !Array.isArray(data)) throw error || new Error('PARTNER_BADGES_INVALID');
                    return data;
                },{signal:read.controller.signal});
                if (current()) {
                    const byCode = new Map(badges.map(badge=>[badge.code,badge]));
                    activeBody.querySelectorAll('[data-site-partner-badges]').forEach(cell => {
                        const codes = byId.get(cell.dataset.sitePartnerBadges)?.badges || [];
                        cell.innerHTML = codes.map(code=>Badges.renderPill(byCode.get(code))).join('');
                    });
                }
            } catch (error) {
                if (current()) {
                    CoopSafeLog.error('파트너 뱃지 조회 실패:',error);
                    setAdminListStatus('partner-list-status','error','단체 목록은 확인했습니다. 뱃지를 다시 확인하려면 함께하는 단체 탭을 눌러 주세요.');
                }
            }
        }
        return true;
    } catch (error) {
        if (!current()) return false;
        CoopSafeLog.error('파트너 목록 조회 실패:',error);
        setAdminListStatus('partner-list-status','error',error?.code === 'ERP_READ_TIMEOUT'
            ? '단체 목록 조회가 지연되고 있습니다. 함께하는 단체 탭을 다시 눌러 주세요.'
            : '함께하는 단체를 불러오지 못했습니다. 탭을 다시 눌러 주세요.');
        return false;
    } finally {
        if (current()) activeBody.setAttribute('aria-busy','false');
        finishAdminSiteListRead(read);
    }
}

function renderPartnerLists(list,pendingBody,activeBody) {
    // 상태별 분리
    const pendingList = list.filter((p) => p.status === 'pending' || hasPartnerPendingChanges(p.pending_changes));
    const activeList = list.filter(p => p.status !== 'pending');

    // (A) 대기 목록
    if(pendingList.length === 0) pendingBody.innerHTML = '<tr><td class="text-center text-muted py-3 small">승인 대기 중인 신청이 없습니다.</td></tr>';
    else {
        pendingList.forEach(p => {
            const preview = resolvePartnerPendingPreview(p);
            const partnerIdArg = escapeJsString(String(p.id || ''));
            const badgeClass = preview.badgeLabel === '수정 요청' ? 'bg-danger-subtle text-danger' : 'bg-warning-subtle text-warning-emphasis';
            const autoLinkedBadge = p.auto_linked === true
                ? '<span class="badge rounded-pill bg-primary-subtle text-primary">정조합원 자동 연동</span>'
                : '';
            pendingBody.innerHTML += `
                <tr class="bg-warning bg-opacity-10">
                    <td class="align-middle fw-bold ps-3">
                        <div class="d-flex align-items-center gap-2">
                            <span>${escapeHtml(preview.name || '')}</span>
                            <span class="badge rounded-pill ${badgeClass}">${escapeHtml(preview.badgeLabel || '')}</span>
                            ${autoLinkedBadge}
                        </div>
                    </td>
                    <td class="align-middle small text-muted">${escapeHtml(preview.description || '')}</td>
                    <td class="align-middle text-end pe-3">
                        <button class="btn btn-sm btn-primary" onclick="openPartnerModal('${partnerIdArg}')">${preview.badgeLabel === '수정 요청' ? '검토' : '검토·승인'}</button>
                    </td>
                </tr>`;
        });
    }

    // (B) 등록 목록
    if(activeList.length === 0) activeBody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-muted">등록된 파트너가 없습니다.</td></tr>';
    else {
        activeList.forEach(p => {
            const partnerIdArg = escapeJsString(String(p.id || ''));
            const logoUrl = normalizeAdminHttpUrl(p.logo_url);
            const logo = logoUrl
                ? `<div class="partner-logo-thumb"><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(p.name || '협력단체 로고')}"></div>`
                : '-';
            const hasPending = hasPartnerPendingChanges(p.pending_changes);
            const pendingBadge = hasPending ? '<span class="badge rounded-pill bg-danger-subtle text-danger ms-2">수정 요청</span>' : '';
            const pendingDesc = hasPending
                ? `<div class="small text-danger-emphasis mt-1">승인 대기 중인 수정 요청이 있습니다.</div>`
                : '';
            const memberLinkBadge = p.member_id
                ? (p.member_eligible === false
                    ? '<span class="badge rounded-pill bg-danger-subtle text-danger ms-2">정조합원 자격 확인 필요 · 홈페이지 제외</span>'
                    : '<span class="badge rounded-pill bg-primary-subtle text-primary ms-2">단체 조합원 연동</span>')
                : '';

            activeBody.innerHTML += `
                <tr>
                    <td class="text-center">${escapeHtml(p.display_order ?? '')}</td>
                    <td class="text-center">${logo}</td>
                    <td>
                        <div class="fw-bold">${escapeHtml(p.name || '')}${pendingBadge}${memberLinkBadge}</div>
                        <div class="small text-muted text-truncate" style="max-width:200px;">${escapeHtml(p.description || '-')}</div>
                        ${pendingDesc}
                    </td>
                    <td data-site-partner-badges="${escapeHtml(String(p.id||''))}">${Array.isArray(p.badges)&&p.badges.length?'—':''}</td>
                    <td class="text-center">
                        <button class="btn btn-sm btn-light" onclick="openPartnerModal('${partnerIdArg}')">${hasPending ? '검토' : '수정'}</button>
                        <button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeletePartner('${partnerIdArg}')">삭제</button>
                    </td>
                </tr>`;
        });
    }
}

async function openPartnerModal(id) {
    const modal = document.getElementById('partnerModal');
    if(g_partnerSaving)return;
    const read=beginSiteModalOpen('partner',id);if(!read)return;
    try {
    if(read.cached){if(!mountSiteModalDraft(read))return;bindPartnerBadgeSyncInput();showSiteModalDraft(read);return;}
    await ensureBadgesReady();
    if(!isSiteModalReadCurrent(read))return;

    // 1. 뱃지 데이터 로드
    if (!g_badges || g_badges.length === 0) {
        g_badges = await Badges.getAll(_supabase);
        if(!isSiteModalReadCurrent(read))return;
    }

    // 2. 수정 모드
    if(id) {
        const {data:review,error}=await _supabase.rpc('homepage_action_review',{p_kind:'partner',p_id:String(id)}).abortSignal(read.controller.signal);
const data=review?.status==='current'&&review.item?.id===String(id)&&review.revision?review.item:null;
        if(!isSiteModalReadCurrent(read))return;
        if (error || !data) throw error || new Error('PARTNER_NOT_FOUND');
        if(!mountSiteModalDraft(read))return;

        read.store.active.reviewRow=review;
        read.store.active.reviewBase=siteReviewRow('partner',data);
        if(data) {
            // 수정 요청은 active 상태에서도 pending_changes에 저장되므로 요청본을 우선 로드합니다.
            let displayData = data;
            let isModification = false;

            if (data.has_request) {
                // 원본 데이터 위에 변경 요청 데이터를 덮어씀
                displayData = { ...data, ...data.pending_changes };
                isModification = true;
            }

            // 폼 바인딩 (displayData 사용)
            document.getElementById('pt-name').value = displayData.name;
            document.getElementById('pt-member-id').value = displayData.member_id || '';
            document.getElementById('pt-desc').value = displayData.description || '';
            document.getElementById('pt-link').value = displayData.link_url || '';
            document.getElementById('pt-status').value = displayData.status || 'active';
            document.getElementById('pt-order').value = displayData.display_order ?? 99;
            document.getElementById('pt-member-eligible').value = data.member_id ? String(data.member_eligible !== false) : '';

            const memberLinkStatus = document.getElementById('pt-member-link-status');
            if (data.member_id && data.member_eligible === false) {
                memberLinkStatus.className = 'small mb-2 text-danger fw-semibold';
                memberLinkStatus.textContent = '현재 정상 상태의 단체 조합원이 아니므로 승인(노출)할 수 없습니다.';
            } else if (data.auto_linked === true) {
                memberLinkStatus.className = 'small mb-2 text-primary fw-semibold';
                memberLinkStatus.textContent = '정조합원 승인으로 자동 연결된 후보입니다. 내용을 확인한 뒤 최초 공개를 승인하세요.';
            } else if (data.member_id) {
                memberLinkStatus.className = 'small mb-2 text-success fw-semibold';
                memberLinkStatus.textContent = '정상 상태의 단체 조합원과 연결되어 있습니다.';
            } else {
                memberLinkStatus.className = 'small mb-2 text-muted';
                memberLinkStatus.textContent = '조합원 번호가 없는 수동 등록 파트너입니다.';
            }

            // 알림 메시지 (수정 요청인 경우 표시)
            const header = document.querySelector('#partnerModal .modal-header h5');
            if(isModification) {
                header.innerHTML = `🤝 파트너 승인 <span class="badge bg-danger ms-2">수정 요청본</span>`;
                const note=document.createElement('p');
                note.className='alert alert-warning small mb-3';
                note.textContent="사용자가 수정을 요청한 내용이 입력란에 표시됩니다. 내용을 확인 후 '저장하기'를 누르면 승인(적용)됩니다.";
                read.store.active.body.prepend(note);
            } else {
                header.innerHTML = `🤝 협력 단체 관리`;
            }

            // 뱃지 체크박스
            bindPartnerBadgeSyncInput();
            read.snapshot=siteModalSnapshot(read.store.active.body);
            await refreshPartnerBadgeSyncPreview(displayData.member_id || '', displayData.badges || []);
            if(!isSiteModalReadCurrent(read))return;

            // 이미지 프리뷰
            handleImagePreview('pt', displayData.logo_url);
        }
    }
    // 3. 신규 모드
    else {
        if(!mountSiteModalDraft(read))return;
        document.getElementById('pt-name').value = '';
        document.getElementById('pt-member-id').value = '';
        document.getElementById('pt-desc').value = '';
        document.getElementById('pt-link').value = '';
        document.getElementById('pt-status').value = 'active'; // 관리자가 직접 등록하니 active 기본
        document.getElementById('pt-order').value = 99;
        document.getElementById('pt-member-eligible').value = '';
        const memberLinkStatus = document.getElementById('pt-member-link-status');
        memberLinkStatus.className = 'small mb-2 text-muted';
        memberLinkStatus.textContent = '조합원 번호를 연결하면 정상 상태의 단체 조합원인지 서버에서 확인합니다.';

        document.querySelector('#partnerModal .modal-header h5').innerText = '🤝 협력 단체 등록';
        bindPartnerBadgeSyncInput();
        read.snapshot=siteModalSnapshot(read.store.active.body);
        await refreshPartnerBadgeSyncPreview('', []);
        if(!isSiteModalReadCurrent(read))return;
        handleImagePreview('pt', null);
    }

    document.getElementById('pt-id').value = id || '';
    document.getElementById('pt-file').value = '';
    read.snapshot=siteModalSnapshot(read.store.active.body);
    showSiteModalDraft(read);
    } catch (error) {
        if(isSiteModalReadCurrent(read)){
            CoopSafeLog.error('Partner detail load failed:', error);
            myAlert('단체 정보를 불러오지 못했습니다. 다시 눌러 주세요.', 'error');
        }
    } finally {
        finishSiteModalRead(read);
    }
}

// A retry resolves the previous request before allocating a new request ID.
// Compare the editor to its own baseline, never replay stale, untouched fields.
async function saveManagedDraft({kind,draft,id,payload,host,current,snapshot}) {
 const notify=msg=>{if(current())myAlert(msg,'warning');};
 const refresh=()=>{if(current())void (kind==='faq'?fetchFaqs():fetchPartners()).catch(()=>{});};
 const apply=async(job,check)=>{
   const args={...job.args,p_check_only:check};
   return siteEditorSafety().limited(async signal=>{
     const {data,error}=await _supabase.rpc('homepage_action_apply',args).abortSignal(signal);
     if(error&&['42501','23505','22023','P0001'].includes(error.code)){
       return {status:'rejected',code:error.code,message:error.message};
     }
     if(error||!data?.status)throw Error('NO_REPLY');
     return data;
   });
 };
 if(draft.created){notify('이미 등록된 항목입니다. 목록에서 해당 항목을 열어 수정해 주세요.');return false;}
 if(id&&!draft.reviewRow?.revision){notify('저장된 내용을 확인할 수 없습니다. 초안은 남겨 두었습니다.');return false;}
 const {p_id,p_badges,...mine}=payload;
 while(current()){
   let job=draft.managedJob,answer;
   if(!job){
     let values=mine,review=draft.reviewRow,omitted=[],accepted=Object.keys(mine);
     if(id&&draft.needsReview){
       review=await siteReviewRpc('homepage_action_review',{p_kind:kind,p_id:id});
       if(!current())return false;
       if(review.status==='missing'){
         draft.missing=true;notify('이미 삭제된 항목입니다. 초안은 남겨 두었습니다.');refresh();return false;
       }
       if(review.status!=='current'||!review.revision||review.item?.id!==id)throw Error('INVALID_REVIEW');
       const latest=siteReviewRow(kind,review.item);
       const changes=Object.keys(latest).filter(k=>!sameReviewValue(mine[k],draft.reviewBase[k])&&!sameReviewValue(mine[k],latest[k]));
       const keys=await showSiteReview({kind,row:review.item,current,host,mode:'save',changes,mine});
       if(!keys||!current())return false;
       values={...latest};for(const k of keys)values[k]=mine[k];
       omitted=changes.filter(k=>!keys.includes(k));
       accepted=Object.keys(latest).filter(k=>sameReviewValue(values[k],mine[k]));
     }
     if(kind==='partner'&&review?.item?.has_request)values={...values,p_accept_request:true};
     job=draft.managedJob={snapshot,accepted,omitted,mine,priorLogo:kind==='partner'?review?.item?.logo_url:null,args:{p_request_id:root.crypto.randomUUID(),p_kind:kind,
       p_command:'save',p_id:id,p_revision:review?.revision||null,p_payload:values}};
     try{answer=await apply(job,false);}catch(_){}
   }
   if(!current())return false;
   const known=r=>['saved','changed','not_received','missing','linked','rejected'].includes(r?.status);
   if(!known(answer)){
     try{answer=await apply(job,true);}catch(_){}
     if(!current())return false;
     if(!known(answer)||answer.status==='rejected'){
       notify('저장 결과를 아직 확인하지 못했습니다. 저장을 다시 누르면 기존 요청 결과만 확인합니다.');return false;
     }
   }
   delete draft.managedJob;
   if(answer.status==='saved'){
     if(id&&job.priorLogo&&current())await askSitePhotos({owner:siteModalOwner(),runtime:g_adminMemberRuntime},job.priorLogo,job.args.p_payload.p_logo_url);
     if(!id)draft.created=true;
     if(job.omitted.length||job.snapshot!==snapshot){
       draft.needsReview=true;
       for(const k of job.accepted)if(draft.reviewBase)draft.reviewBase[k]=job.mine[k];
       notify('확인한 내용만 저장했습니다. 남은 변경과 사진은 초안에 있습니다.');refresh();return false;
     }
     return true;
   }
   if(answer.status==='changed'){
     draft.needsReview=true;
     if(job.snapshot===snapshot)continue;
     notify('저장된 내용이 바뀌었습니다. 초안을 확인하고 다시 저장해 주세요.');return false;
   }
   if(answer.status==='missing'){draft.missing=true;notify('이미 삭제된 항목입니다. 초안은 남겨 두었습니다.');refresh();}
   else if(answer.status==='linked'||answer.code==='23505')notify('이미 연결된 조합원입니다. 기존 파트너를 확인해 주세요.');
   else if(answer.status==='not_received')notify('저장 요청이 접수되지 않았습니다. 입력 내용을 확인하고 다시 저장해 주세요.');
   else if(answer.message==='PARTNER_MEMBER_NOT_ELIGIBLE')notify('정상 상태의 단체 조합원만 홈페이지에 공개할 수 있습니다.');
   else notify('저장하지 못했습니다. 입력 내용과 현재 권한을 확인해 주세요.');
   return false;
 }
 return false;
}

async function savePartner() {
if (g_partnerSaving) return;
const context=beginSiteModalSave('partner');if(!context)return;
const name = document.getElementById('pt-name').value;
if(!name) return myAlert('단체명을 입력하세요.', 'warning');
const requestedStatus = document.getElementById('pt-status').value;
if (requestedStatus === 'active' && document.getElementById('pt-member-eligible').value === 'false') {
return myAlert('정상 상태의 단체 조합원만 홈페이지 공개를 승인할 수 있습니다.', 'warning');
}

// ★ [핵심] 빈 문자열 ID를 NULL로 변환 (BigInt/UUID 에러 방지)
let idVal = document.getElementById('pt-id').value;
if (!idVal || idVal.trim() === '') idVal = null;

// 1. 파일 업로드 (공통 함수 사용으로 코드 대폭 단축)
const fileInput = document.getElementById('pt-file');
const finalImgUrl = document.getElementById('pt-img-url').value;
const newFile = fileInput.files[0] || null;
const updates = {
p_id: idVal, // NULL 또는 UUID
p_name: name,
p_link_url: document.getElementById('pt-link').value,
p_logo_url: finalImgUrl,
p_display_order: Number(document.getElementById('pt-order').value),
p_description: document.getElementById('pt-desc').value,
p_member_id: document.getElementById('pt-member-id').value,
p_status: requestedStatus,
p_badges: []
};

g_partnerSaving = true;
const unlock=lockSiteMutationModal('partnerModal','site-partner-save','저장 중…');
try {
if (!context.draft.managedJob && newFile) updates.p_logo_url = await uploadSiteEditorFile(newFile,'site-home/'+context.runtime.coop_id);
const current=()=>isSiteModalSaveCurrent(context)&&document.getElementById('partnerModal').classList.contains('show');
if(!current())return;
if(!await saveManagedDraft({kind:'partner',draft:context.draft,id:idVal,payload:updates,
 host:context.store.modal,current,snapshot:context.snapshot})||!current())return;
context.draft.needsReview=false;
context.confirmed=true;
acceptSiteModalSave(context);
if(!siteModalScopeCurrent(context))return;

await closeSiteMutationModal('partnerModal');
if(siteModalScopeCurrent(context))await fetchPartners();
} catch (error) {
if(siteModalScopeCurrent(context))myAlert(context.confirmed?'저장했습니다. 목록을 다시 불러와 주세요.':'저장하지 못했습니다. 초안과 사진은 그대로 두었습니다. 다시 시도해 주세요.','warning');
} finally {
g_partnerSaving = false;
unlock();
document.getElementById('site-partner-save').disabled=!canAccessAdminMemberTab('site');
}
}

function askDeletePartner(id) { return requestManagedDelete('partner',id); }

function handleImagePreview(prefix, url) {
document.getElementById(`${prefix}-img-original`).value = url || '';
document.getElementById(`${prefix}-img-url`).value = url || '';
const preview = document.getElementById(`${prefix}-img-preview`);
const placeholder = document.getElementById(`${prefix}-img-placeholder`);

if(url) {
preview.src = window.CoopDisplayImages?.display(url)||url; preview.style.display = 'block'; placeholder.style.display = 'none';
} else {
preview.src = ''; preview.style.display = 'none'; placeholder.style.display = 'block';
}
}

function previewPartnerImage(input) {
if(input.files && input.files[0]) {
const file=input.files[0],owner=siteModalOwner();
const body=input.closest('.modal-body'),preview=body.querySelector('#pt-img-preview'),placeholder=body.querySelector('#pt-img-placeholder');
const reader = new FileReader();
reader.onload = function(e) {
if(owner!==siteModalOwner()||!canAccessAdminMemberTab('site')||input.files[0]!==file)return;
preview.src = e.target.result;
preview.style.display = 'block';
placeholder.style.display = 'none';
};
reader.readAsDataURL(file);
}
}

function clearPartnerImage() {
document.getElementById('pt-file').value = '';
document.getElementById('pt-img-url').value = '';
document.getElementById('pt-img-preview').style.display = 'none';
document.getElementById('pt-img-placeholder').style.display = 'block';
}

async function fetchFaqs() {
bindFaqReadGuard();
cancelFaqListRead();
const search=document.getElementById('search-faq'),tbody=document.getElementById('faqListBody');
if(!search||!tbody||!isFaqContextCurrent())return null;
const read={search,tbody,keyword:search.value,runtime:g_adminMemberRuntime,owner:getFaqOwner(),
area:root.CoopHomeVisualEditor?.current(),controller:new AbortController()};
faqListRead=read;
tbody.replaceChildren();
tbody.setAttribute('aria-busy','true');
setFaqListStatus('불러오는 중…');
try {
const keyword=read.keyword;

// DB 조회 (순서대로)
let query = scopeAdminTenant(_supabase.from('site_faqs').select('*')).order('display_order', { ascending: true });

// 검색어가 있으면 필터링
if (keyword) {
query = query.ilike('question', `%${keyword}%`);
}

const { data: list, error } = await runAdminMemberRead(() => query,read.controller.signal,15000);
if(!isFaqListReadCurrent(read))return null;
if(error || !Array.isArray(list))throw error || new Error('FAQ_LIST_INVALID');

if (list.length === 0) {
tbody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-muted">등록된 질문이 없습니다.</td></tr>';
return true;
}
tbody.innerHTML = list.map(f => {
const badge = f.is_visible
? '<span class="badge bg-success">공개</span>'
: '<span class="badge bg-secondary">숨김</span>';

const answerPreview = f.answer && f.answer.length > 50
? f.answer.substring(0, 50) + '...'
: f.answer;
const faqId = String(f.id ?? '');

return `
           <tr>
               <td class="text-center">${escapeHtml(f.display_order ?? '')}</td>
               <td class="text-center"><span class="badge bg-light text-dark border">${escapeHtml(f.category || '')}</span></td>
               <td>
                   <div class="fw-bold text-primary mb-1">Q. ${escapeHtml(f.question || '')}</div>
                   <div class="small text-muted text-truncate" style="max-width:400px;">A. ${escapeHtml(answerPreview || '')}</div>
               </td>
               <td class="text-center">${badge}</td>
               <td class="text-center">
                   <button class="btn btn-sm btn-light" type="button" data-open-faq="${escapeHtml(faqId)}">수정</button>
                   <button class="btn btn-sm btn-outline-danger ms-1" type="button" data-delete-faq="${escapeHtml(faqId)}">삭제</button>
               </td>
           </tr>
       `;
}).join('');
tbody.querySelectorAll('[data-open-faq]').forEach((button) => {
    button.addEventListener('click', () => openFaqModal(button.dataset.openFaq));
});
tbody.querySelectorAll('[data-delete-faq]').forEach((button) => {
    button.addEventListener('click', () => askDeleteFaq(button.dataset.deleteFaq));
});
return true;
} catch(error) {
if(!isFaqListReadCurrent(read))return null;
CoopSafeLog.error('FAQ list load failed:',error);
read.failed=true;
setFaqListStatus(error?.code === 'ERP_READ_TIMEOUT'
? '조회가 지연되어 중단했습니다. 검색을 눌러 다시 시도해 주세요.'
: '목록을 불러오지 못했습니다. 검색을 눌러 다시 시도해 주세요.');
return false;
} finally {
if(faqListRead===read){faqListRead=null;tbody.removeAttribute('aria-busy');
if(!read.failed)setFaqListStatus('');}
}
}

function getFaqOwner() {
const actor=typeof adminCertificateAuthId==='string'?adminCertificateAuthId:'';
const coop=g_adminMemberRuntime?.coop_id;
return actor&&coop?JSON.stringify([actor,coop]):'';
}

function isFaqContextCurrent() {
const pane=document.getElementById('tab-site');
return !!getFaqOwner()&&canAccessAdminMemberTab('site')&&!root.frameElement?.hidden
&&(!pane||pane.classList.contains('active')&&!pane.hidden);
}

function setFaqListStatus(message) {
const status=document.getElementById('faq-list-status');
if(status)status.textContent=message;
}

function isFaqListReadCurrent(read) {
return faqListRead===read&&!read.controller.signal.aborted&&isFaqContextCurrent()
&&g_adminMemberRuntime===read.runtime&&getFaqOwner()===read.owner
&&root.CoopHomeVisualEditor?.current()===read.area
&&document.getElementById('search-faq')===read.search&&read.search.value===read.keyword
&&document.getElementById('faqListBody')===read.tbody;
}

function cancelFaqListRead() {
const read=faqListRead;if(!read)return;
faqListRead=null;read.controller.abort();
read.tbody.removeAttribute('aria-busy');setFaqListStatus('');
}

function captureFaqDraft() {
if(!faqActiveDraft)return;
const draft=faqActiveDraft,snapshot=getFaqDraftSnapshot();
// Never re-label another account's retained input as this account's draft.
if(draft.owner!==getFaqOwner())return;
draft.snapshot=snapshot;
draft.selection=['faq-question','faq-answer'].map(id=>{const n=document.getElementById(id);return [id,n?.selectionStart,n?.selectionEnd];});
const dirty=!!draft.managedJob||draft.needsReview===true||snapshot!==draft.baseline||draft.missing===true;
if(dirty)faqDrafts.set(draft.key,draft);
else faqDrafts.delete(draft.key);
const badge=document.getElementById('faq-draft-status');
if(badge){badge.hidden=!dirty;badge.textContent='작성 중';}
renderFaqDrafts();
}

function renderFaqDrafts() {
const owner=getFaqOwner(),allowed=isFaqContextCurrent(),busy=g_faqSaving||g_faqModalOpening||!!faqDiscardConfirmation;
const drafts=Array.from(faqDrafts.values()).filter(draft=>draft.owner===owner);
const panel=document.getElementById('faq-drafts-panel'),list=document.getElementById('faq-drafts-list');
const count=document.getElementById('faq-drafts-count');
if(count)count.textContent=`(${drafts.length}건)`;
if(panel)panel.hidden=!drafts.length;
if(list){
const focused=document.activeElement,focusKey=focused?.dataset.faqDraftKey,focusAction=focused?.dataset.faqDraftAction;
const hadFocus=list.contains(focused);
list.replaceChildren();
for(const draft of drafts){
const fields=new Map(JSON.parse(draft.snapshot)),row=document.createElement('div');
row.className='d-flex align-items-center gap-2 py-1';
const title=document.createElement('span');title.className='small flex-grow-1 text-truncate';title.style.minWidth='0';
title.textContent=fields.get('faq-question')||'제목 없는 질문';title.title=title.textContent;
const kind=document.createElement('span');kind.className='badge bg-white text-dark border';
kind.textContent=draft.missing?'대상 없음':draft.targetId?'수정 중':'새 질문';
row.append(title,kind);
for(const [action,label,handler]of [['resume','이어서 작성',()=>openFaqModal(undefined,draft.key)],['discard','버리기',()=>discardFaqDraft(draft.key)]]){
const button=document.createElement('button');button.type='button';button.className='btn btn-sm btn-outline-secondary text-nowrap';
button.textContent=label;button.setAttribute('aria-label',`${title.textContent} ${label}`);
button.dataset.faqDraftKey=draft.key;button.dataset.faqDraftAction=action;button.disabled=!allowed||busy;
button.addEventListener('click',handler);row.append(button);
}
list.append(row);
}
if(hadFocus){
const replacement=Array.from(list.querySelectorAll('button')).find(button=>button.dataset.faqDraftKey===focusKey&&button.dataset.faqDraftAction===focusAction);
(replacement||document.getElementById('faq-add-new'))?.focus({preventScroll:true});
}
}
const active=faqActiveDraft?.owner===owner?faqActiveDraft:null,dirty=active&&faqDrafts.get(active.key)===active;
for(const [id,visible]of [['faq-copy-new',dirty&&!!active.targetId],['faq-discard-draft',!!dirty]]){
const button=document.getElementById(id);if(button){button.hidden=!visible;button.disabled=!allowed||busy;}
}
const status=document.getElementById('faq-target-status');if(status)status.hidden=!active?.missing;
}

function continueFaqDraftAsNew() {
if(!isFaqContextCurrent()||g_faqSaving||g_faqModalOpening||faqDiscardConfirmation)return;
captureFaqDraft();
const old=faqActiveDraft;
if(!old||old.owner!==getFaqOwner()||!old.targetId||faqDrafts.get(old.key)!==old)return;
// A distinct memory-only key keeps any other unfinished new question intact.
let key;do{key=JSON.stringify([old.owner,`new:${++faqNewDraftSequence}`]);}while(faqDrafts.has(key));
document.getElementById('faq-id').value='';
faqActiveDraft={key,owner:old.owner,targetId:'',snapshot:getFaqDraftSnapshot(),selection:old.selection,
baseline:JSON.stringify([['faq-id',''],['faq-category','가입/탈퇴'],['faq-order','0'],['faq-visible',true],['faq-question',''],['faq-answer','']])};
faqDrafts.delete(old.key);
captureFaqDraft();
window.ErpWorkspaceResume?.checkpoint(document.getElementById('faqModal'));
document.getElementById('faq-question')?.focus({preventScroll:true});
}

function isFaqDiscardCurrent(flow) {
return faqDiscardConfirmation===flow&&!flow.cancelled&&isFaqContextCurrent()
&&getFaqOwner()===flow.owner&&g_adminMemberRuntime===flow.runtime
&&root.CoopHomeVisualEditor?.current()===flow.area&&!g_faqSaving&&!g_faqModalOpening;
}

function cancelStaleFaqDiscard() {
const flow=faqDiscardConfirmation;
if(!flow||isFaqDiscardCurrent(flow))return;
flow.cancelled=true;
if(flow.confirm&&flow.confirm.querySelector('#btnConfirmYes')===flow.button
&&document.getElementById('confirmText')?.textContent===flow.message){
bootstrap.Modal.getOrCreateInstance(flow.confirm).hide();
}
}

function confirmFaqDraftDiscard(flow) {
const confirm=document.getElementById('customConfirmModal');
// Do not take over another workflow's confirmation or stack Bootstrap modals.
if(!confirm||confirm.classList.contains('show')||confirm.style.display==='block'
||document.querySelector('.modal.show'))return Promise.resolve(false);
flow.confirm=confirm;
return new Promise((resolve,reject)=>{
let accepted=false,shown=false,buttons=[];
const owned=()=>confirm.querySelector('#btnConfirmYes')===flow.button
&&document.getElementById('confirmText')?.textContent===flow.message;
const unlock=()=>buttons.forEach(([button,disabled])=>{if(button.isConnected)button.disabled=disabled;});
const onShown=()=>{shown=true;unlock();if(!isFaqDiscardCurrent(flow)&&owned())bootstrap.Modal.getOrCreateInstance(confirm).hide();};
const onClick=event=>{if(shown&&owned()&&isFaqDiscardCurrent(flow)&&event.target.closest('#btnConfirmYes')===flow.button&&!flow.button.disabled)accepted=true;};
const clean=()=>{confirm.removeEventListener('shown.bs.modal',onShown);confirm.removeEventListener('click',onClick,true);confirm.removeEventListener('hidden.bs.modal',onHidden);unlock();};
const onHidden=()=>{const result=accepted&&owned();clean();resolve(result);};
confirm.addEventListener('shown.bs.modal',onShown,{once:true});
confirm.addEventListener('click',onClick,true);
confirm.addEventListener('hidden.bs.modal',onHidden,{once:true});
try{
myConfirm(flow.message,()=>{});
flow.button=confirm.querySelector('#btnConfirmYes');
buttons=Array.from(confirm.querySelectorAll('button')).map(button=>[button,button.disabled]);
if(!shown)buttons.forEach(([button])=>{button.disabled=true;});
}catch(error){clean();reject(error);}
});
}

async function discardFaqDraft(key=faqActiveDraft?.key) {
if(!isFaqContextCurrent()||g_faqSaving||g_faqModalOpening||faqDiscardConfirmation)return;
const trigger=document.activeElement;
const listOrigin=trigger?.dataset.faqDraftAction==='discard'&&trigger.dataset.faqDraftKey===key?key:null;
captureFaqDraft();
const owner=getFaqOwner(),area=root.CoopHomeVisualEditor?.current(),draft=faqDrafts.get(key),snapshot=draft?.snapshot;
if(!draft||draft.owner!==owner)return;
const modal=document.getElementById('faqModal'),editor=faqActiveDraft;
const wasOpen=modal?.classList.contains('show');
const input=document.getElementById(editor?.focusId)||document.getElementById('faq-question');
const body=modal?.querySelector('.modal-body');
const flow={owner,area,runtime:g_adminMemberRuntime,draft,key,snapshot,editor,modal,wasOpen,listOrigin,
input,start:input?.selectionStart,end:input?.selectionEnd,direction:input?.selectionDirection,
inputTop:input?.scrollTop,inputLeft:input?.scrollLeft,modalTop:modal?.scrollTop,bodyTop:body?.scrollTop,
message:'이 초안을 버릴까요?'};
faqDiscardConfirmation=flow;renderFaqDrafts();
try{
if(wasOpen)await closeFaqAfterSave();
if(!isFaqDiscardCurrent(flow))return;
const accepted=await confirmFaqDraftDiscard(flow);
if(!isFaqDiscardCurrent(flow))return;
flow.restoreListFocus=!accepted&&!wasOpen&&listOrigin!==null;
captureFaqDraft();
// The pending confirmation never authorizes discarding later edits.
if(accepted&&faqDrafts.get(key)===draft&&draft.snapshot===snapshot){
faqDrafts.delete(key);
if(faqActiveDraft===draft){
faqActiveDraft=null;
const badge=document.getElementById('faq-draft-status');if(badge)badge.hidden=true;
window.ErpWorkspaceResume?.checkpoint(document.getElementById('faqModal'));
}
}
if(wasOpen&&faqActiveDraft===editor&&!document.querySelector('.modal.show')){
// Reopen through Bootstrap's public API so its own focus trap is activated.
await new Promise(resolve=>{
modal.addEventListener('shown.bs.modal',()=>{
if(isFaqDiscardCurrent(flow)&&faqActiveDraft===editor){
input?.focus({preventScroll:true});
if(typeof input?.setSelectionRange==='function'&&Number.isInteger(flow.start)&&Number.isInteger(flow.end))input.setSelectionRange(flow.start,flow.end,flow.direction);
if(input){input.scrollTop=flow.inputTop;input.scrollLeft=flow.inputLeft;}
modal.scrollTop=flow.modalTop;if(body)body.scrollTop=flow.bodyTop;
}else bootstrap.Modal.getOrCreateInstance(modal).hide();
resolve();
},{once:true});
bootstrap.Modal.getOrCreateInstance(modal).show();
});
}
}catch(error){
CoopSafeLog.error('FAQ draft confirmation unavailable:',error);
if(isFaqDiscardCurrent(flow))myAlert('확인창을 열지 못했습니다. 작성 내용은 유지됩니다. 초안에서 다시 열어 주세요.','warning');
}finally{
const restoreList=flow.restoreListFocus&&isFaqDiscardCurrent(flow)&&faqDrafts.get(key)===draft
&&!document.querySelector('.modal.show,dialog[open]')&&flow.confirm?.querySelector('#btnConfirmYes')===flow.button
&&document.getElementById('confirmText')?.textContent===flow.message;
if(faqDiscardConfirmation===flow)faqDiscardConfirmation=null;
renderFaqDrafts();
if(restoreList){
const button=Array.from(document.querySelectorAll('#faq-drafts-list [data-faq-draft-action="discard"]'))
.find(node=>node.dataset.faqDraftKey===flow.listOrigin&&!node.disabled);
button?.focus({preventScroll:true});
}
}
}

function hasUnsavedFaqChanges() {
captureFaqDraft();
return g_faqSaving||Array.from(faqDrafts.values()).some(draft=>draft.owner===getFaqOwner());
}

function captureFaqDelete(id) {
if(!id||!isFaqContextCurrent())return null;
captureFaqDraft();
const owner=getFaqOwner(),key=JSON.stringify([owner,String(id)]);
const draft=faqDrafts.get(key)||(faqActiveDraft?.key===key?faqActiveDraft:null);
const context=Object.freeze({owner,key,draft,snapshot:draft?.snapshot});
faqDeleteContexts.add(context);
return context;
}

function completeFaqDelete(context) {
if(!context||!faqDeleteContexts.has(context))return false;
faqDeleteContexts.delete(context);
if(context.owner!==getFaqOwner())return false;
captureFaqDraft();
const draft=faqDrafts.get(context.key)||(faqActiveDraft?.key===context.key?faqActiveDraft:null);
// A successful deletion discards only the draft that was actually confirmed.
// Edits made after that confirmation, other questions and other owners survive.
if(draft!==context.draft||draft?.snapshot!==context.snapshot)return false;
if(draft&&faqDrafts.has(context.key)){draft.missing=true;renderFaqDrafts();return true;}
faqDrafts.delete(context.key);
if(faqActiveDraft?.key===context.key){
faqActiveDraft=null;
const badge=document.getElementById('faq-draft-status');if(badge)badge.hidden=true;
window.ErpWorkspaceResume?.checkpoint(document.getElementById('faqModal'));
}
renderFaqDrafts();
return true;
}

function activateFaqDraft(key, saved) {
if(saved){
for(const [id,value] of JSON.parse(saved.snapshot)){
const input=document.getElementById(id);if(!input)continue;
if(input.type==='checkbox')input.checked=value;else input.value=value;
}
faqActiveDraft=saved;
for(const [id,start,end] of saved.selection||[])document.getElementById(id)?.setSelectionRange(start,end);
}else faqActiveDraft={key,owner:getFaqOwner(),targetId:document.getElementById('faq-id').value||'',baseline:getFaqDraftSnapshot(),snapshot:getFaqDraftSnapshot()};
captureFaqDraft();
// Reused fields now belong to this FAQ. The FAQ guard above protects every
// retained dirty record instead of comparing one question with another.
window.ErpWorkspaceResume?.checkpoint(document.getElementById('faqModal'));
}

function closeFaqAfterSave() {
const modal = document.getElementById('faqModal');
if (!modal?.classList.contains('show')) return Promise.resolve();
return new Promise(resolve => {
const close = () => {
modal.addEventListener('hidden.bs.modal', resolve, {once:true});
bootstrap.Modal.getOrCreateInstance(modal).hide();
};
if (modal.dataset.faqShown === '1') close();
else modal.addEventListener('shown.bs.modal', close, {once:true});
});
}

function getFaqDraftSnapshot() {
return JSON.stringify(['faq-id','faq-category','faq-order','faq-visible','faq-question','faq-answer'].map(id=>{
const input=document.getElementById(id);
return [id,input?.type==='checkbox'?input.checked:input?.value];
}));
}

function isFaqModalReadCurrent(read) {
return faqModalRead===read && !read.controller.signal.aborted
&& document.getElementById('faqModal')===read.modal
&& g_adminMemberRuntime===read.runtime && getFaqOwner()===read.owner && canAccessAdminMemberTab('site')
&& !root.frameElement?.hidden && root.CoopHomeVisualEditor?.current()===read.area
&& (!read.sitePane || read.sitePane.classList.contains('active') && !read.sitePane.hidden)
&& getFaqDraftSnapshot()===read.snapshot;
}

function cancelFaqModalRead() {
const read=faqModalRead;if(!read)return;
read.controller.abort();window.clearTimeout(read.timer);
faqModalRead=null;g_faqModalOpening=false;
renderFaqDrafts();
}

function bindFaqReadGuard() {
if(faqReadGuardBound)return;faqReadGuardBound=true;
const check=()=>{if(faqModalRead&&!isFaqModalReadCurrent(faqModalRead))cancelFaqModalRead();
if(faqListRead&&!isFaqListReadCurrent(faqListRead))cancelFaqListRead();cancelStaleFaqDiscard();renderFaqDrafts();};
root.addEventListener('pagehide',()=>{cancelFaqModalRead();cancelFaqListRead();if(faqDiscardConfirmation)faqDiscardConfirmation.cancelled=true;cancelStaleFaqDiscard();});
for(const event of ['hide.bs.tab','hidden.bs.tab','shown.bs.tab'])document.addEventListener(event,check);
const pane=document.getElementById('tab-site');
if(pane)new MutationObserver(check).observe(pane,{attributes:true,attributeFilter:['class','hidden']});
if(root.frameElement)new MutationObserver(check).observe(root.frameElement,{attributes:true,attributeFilter:['hidden']});
const modal=document.getElementById('faqModal');
modal?.addEventListener('hide.bs.modal',()=>{if(!g_faqSaving||g_faqSaveConfirmed)modal.dataset.faqClosing='1';});
modal?.addEventListener('hidden.bs.modal',()=>{modal.dataset.faqClosing='0';captureFaqDraft();if(!faqModalRead?.closing)cancelFaqModalRead();});
for(const event of ['input','change'])modal?.addEventListener(event,captureFaqDraft);
modal?.addEventListener('focusin',event=>{if(faqActiveDraft?.owner===getFaqOwner()&&event.target.matches('input:not([type="hidden"]),textarea,select'))faqActiveDraft.focusId=event.target.id;});
modal?.addEventListener('keydown',event=>{
if(event.key!=='Tab'||event.altKey||event.ctrlKey||event.metaKey||!modal.classList.contains('show')
||document.querySelector('.modal.show:not(#faqModal)'))return;
const controls=Array.from(modal.querySelectorAll('a[href],button,input,textarea,select,[tabindex]'))
.filter(node=>node.tabIndex>=0&&!node.matches(':disabled')&&!node.closest('[hidden],[inert]')
&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden');
const first=controls[0],last=controls[controls.length-1],active=document.activeElement;
if(!first){event.preventDefault();modal.focus({preventScroll:true});}
else if(event.shiftKey&&(active===first||!controls.includes(active))){event.preventDefault();last.focus({preventScroll:true});}
else if(!event.shiftKey&&(active===last||!controls.includes(active))){event.preventDefault();first.focus({preventScroll:true});}
});
document.getElementById('faq-copy-new')?.addEventListener('click',continueFaqDraftAsNew);
document.getElementById('faq-discard-draft')?.addEventListener('click',()=>discardFaqDraft());
document.getElementById('search-faq')?.addEventListener('input',()=>{if(faqListRead&&faqListRead.search.value!==faqListRead.keyword)cancelFaqListRead();});
}

async function waitForFaqModalClose(modal,sitePane) {
// Bootstrap ignores show() while the preceding hide animation is finishing.
// Wait only for this owned close; an obsolete request must not reopen a modal.
const read={modal,sitePane,closing:true,runtime:g_adminMemberRuntime,owner:getFaqOwner(),
area:root.CoopHomeVisualEditor?.current(),controller:new AbortController(),snapshot:getFaqDraftSnapshot()};
faqModalRead=read;g_faqModalOpening=true;renderFaqDrafts();
try{
const closed=await new Promise(resolve=>{
const finish=value=>{modal.removeEventListener('hidden.bs.modal',onHidden);read.controller.signal.removeEventListener('abort',onAbort);resolve(value);};
const onHidden=()=>finish(true),onAbort=()=>finish(false);
modal.addEventListener('hidden.bs.modal',onHidden,{once:true});
read.controller.signal.addEventListener('abort',onAbort,{once:true});
read.timer=window.setTimeout(()=>cancelFaqModalRead(),15000);
});
return closed&&isFaqModalReadCurrent(read);
}finally{
window.clearTimeout(read.timer);
if(faqModalRead===read){faqModalRead=null;g_faqModalOpening=false;renderFaqDrafts();}
}
}

async function openFaqModal(id, draftKey) {
const modal = document.getElementById('faqModal');
if(faqModalRead&&!isFaqModalReadCurrent(faqModalRead))cancelFaqModalRead();
if (!modal || g_faqModalOpening || g_faqSaving || faqDiscardConfirmation || modal.classList.contains('show') || !isFaqContextCurrent()) return;
const sitePane=document.getElementById('tab-site');
if(sitePane&&(!sitePane.classList.contains('active')||sitePane.hidden))return;
bindFaqReadGuard();
if(modal.dataset.faqClosing==='1'){
if(await waitForFaqModalClose(modal,sitePane))return openFaqModal(id,draftKey);
return;
}
if (modal.dataset.faqSaveGuardBound !== '1') {
modal.addEventListener('show.bs.modal', () => { modal.dataset.faqShown = '0'; });
modal.addEventListener('shown.bs.modal', () => { modal.dataset.faqShown = '1'; });
modal.addEventListener('hidden.bs.modal', () => { modal.dataset.faqShown = '0'; });
modal.addEventListener('hide.bs.modal', event => {
if (g_faqSaving && !g_faqSaveConfirmed) event.preventDefault();
});
modal.dataset.faqSaveGuardBound = '1';
}
captureFaqDraft();
const key=draftKey===undefined?JSON.stringify([getFaqOwner(),String(id||'')]):draftKey,saved=faqDrafts.get(key);
if(draftKey!==undefined&&(!saved||saved.owner!==getFaqOwner()))return;
if(saved&&saved.owner===getFaqOwner()){activateFaqDraft(key,saved);bootstrap.Modal.getOrCreateInstance(modal).show();return;}
g_faqModalOpening = true;
renderFaqDrafts();
const read={modal,runtime:g_adminMemberRuntime,owner:getFaqOwner(),area:root.CoopHomeVisualEditor?.current(),sitePane,
controller:new AbortController(),snapshot:getFaqDraftSnapshot()};
faqModalRead=read;
read.timer=window.setTimeout(()=>{
const current=isFaqModalReadCurrent(read);
if(faqModalRead!==read)return;
cancelFaqModalRead();
if(current)myAlert('질문과 답변 조회가 지연되어 중단했습니다. 다시 열어 주세요.','warning');
},15000);
try {

if (id) {
// 수정 모드
const {data:review,error}=await _supabase.rpc('homepage_action_review',{p_kind:'faq',p_id:String(id)}).abortSignal(read.controller.signal);
const data=review?.status==='current'&&review.item?.id===String(id)&&review.revision?review.item:null;
if(!isFaqModalReadCurrent(read))return;
if (error || !data) throw error || new Error('FAQ_NOT_FOUND');
read.reviewRow=review;
if (data) {
document.getElementById('faq-category').value = data.category || '기타';
document.getElementById('faq-order').value = data.display_order;
document.getElementById('faq-visible').checked = data.is_visible;
document.getElementById('faq-question').value = data.question;
document.getElementById('faq-answer').value = data.answer;
}
} else {
// 신규 모드
document.getElementById('faq-category').value = '가입/탈퇴';
document.getElementById('faq-order').value = 0; // 맨 앞
document.getElementById('faq-visible').checked = true;
document.getElementById('faq-question').value = '';
document.getElementById('faq-answer').value = '';
}

document.getElementById('faq-id').value = id || '';
activateFaqDraft(key);
if(read.reviewRow){faqActiveDraft.reviewRow=read.reviewRow;faqActiveDraft.reviewBase=siteReviewRow('faq',read.reviewRow.item);}
bootstrap.Modal.getOrCreateInstance(modal).show();
} catch (error) {
if(!isFaqModalReadCurrent(read))return;
CoopSafeLog.error('FAQ detail load failed:', error);
myAlert('질문과 답변을 불러오지 못했습니다. 잠시 후 해당 질문의 수정을 다시 눌러주세요.', 'error');
} finally {
window.clearTimeout(read.timer);
if(faqModalRead===read){faqModalRead=null;g_faqModalOpening=false;renderFaqDrafts();}
}
}

async function saveFaq() {
if (g_faqSaving||faqDiscardConfirmation) return;
if(!isFaqContextCurrent()||!faqActiveDraft||faqActiveDraft.owner!==getFaqOwner()
||faqActiveDraft.targetId!==(document.getElementById('faq-id').value||'')){
return myAlert('현재 홈페이지 관리 권한과 편집할 질문을 다시 확인해 주세요. 입력 내용은 유지됩니다.','warning');
}
captureFaqDraft();
const savedDraft=faqActiveDraft,savedSnapshot=getFaqDraftSnapshot();
const question = document.getElementById('faq-question').value;
const answer = document.getElementById('faq-answer').value;

if (!question.trim() || !answer.trim()) return myAlert('질문과 답변을 모두 입력해주세요.', 'warning');

// ID 처리 (UUID 오류 방지)
let idVal = document.getElementById('faq-id').value;
if (!idVal || idVal.trim() === '') idVal = null;

const updates = {
p_id: idVal,
p_category: document.getElementById('faq-category').value,
p_display_order: Number(document.getElementById('faq-order').value),
p_is_visible: document.getElementById('faq-visible').checked,
p_question: question,
p_answer: answer
};

const modal = document.getElementById('faqModal');
const button = document.getElementById('btn-save-faq');
const controls = Array.from(modal.querySelectorAll('input,textarea,select,button')).map(control => [control, control.disabled]);
const buttonLabel = button.textContent;
g_faqSaving = true;
g_faqSaveConfirmed = false;
renderFaqDrafts();
controls.forEach(([control]) => { control.disabled = true; });
button.textContent = '저장 중…';
button.setAttribute('aria-busy', 'true');
try {
const current=()=>isFaqContextCurrent()&&faqActiveDraft===savedDraft&&savedDraft.owner===getFaqOwner()
 &&getFaqDraftSnapshot()===savedSnapshot&&modal.classList.contains('show');
if(!await saveManagedDraft({kind:'faq',draft:savedDraft,id:idVal,payload:updates,host:modal,current,snapshot:savedSnapshot})||!current())return;
savedDraft.needsReview=false;
g_faqSaveConfirmed = true;
// Only a confirmed save clears this draft; failed/unknown replies never do.
faqDrafts.delete(savedDraft.key);
savedDraft.baseline=savedSnapshot;
savedDraft.missing=false;
if(faqActiveDraft===savedDraft)captureFaqDraft();
window.ErpWorkspaceResume?.checkpoint(modal);
await closeFaqAfterSave();
try {
if (await fetchFaqs() === false) throw new Error('FAQ_LIST_REFRESH_FAILED');
} catch (error) {
CoopSafeLog.error('FAQ saved; list refresh failed:', error);
myAlert('질문은 저장되었습니다. 목록을 갱신하지 못했으니 잠시 후 검색을 눌러 확인해주세요. 다시 저장할 필요는 없습니다.', 'warning');
}
} catch (error) {
if(faqActiveDraft===savedDraft&&isFaqContextCurrent())myAlert(g_faqSaveConfirmed?'저장했습니다. 목록을 다시 확인해 주세요.':'최신 내용을 확인할 수 없습니다. 초안은 남겨 두었습니다. 다시 시도해 주세요.', 'warning');
} finally {
controls.forEach(([control, disabled]) => { control.disabled = disabled; });
button.textContent = buttonLabel;
button.removeAttribute('aria-busy');
g_faqSaving = false;
g_faqSaveConfirmed = false;
renderFaqDrafts();
}
}

function askDeleteFaq(id) { return requestManagedDelete('faq',id); }
    let initialized = false;
    function initialize() {
        if (initialized) return;
// Establish the initial lock before a delayed tab handler can allow typing.
CoopHomeVisualEditor.mount(); // Mount before taking the initial draft snapshot.
bindHcrecAboutPresentation();
bindAboutDesignEditor();
getSiteEditorDraft('home');
getSiteEditorDraft('about');
getCertificationDraftStore();
window.addEventListener('pagehide',() => {CoopSiteEditPatch.cancelReview(true);void cancelAboutSettingsRead();cancelActivityListRead();cancelActivityModalRead();cancelActivitySourceRead();cancelExternalNewsRead();});
for (const eventName of ['hidden.bs.tab','shown.bs.tab']) document.getElementById('site-content-tabs')?.addEventListener(eventName,() => {
CoopSiteEditPatch.cancelReview();
cancelAdminSiteListReads(read => read.paneId !== 'tab-notices' && !adminSiteListOwner(read.paneId));
syncAdminMemberLegalAssetsStatus();
if(root.CoopHomeVisualEditor?.current()!=='about')aboutDesignEditor?.invalidate();
if(aboutSettingsRead&&!isAboutSettingsReadCurrent(aboutSettingsRead))void cancelAboutSettingsRead();
if(activityListRead&&!isActivityListReadCurrent(activityListRead))cancelActivityListRead();
if(externalNewsRead&&!externalNewsReadCurrent(externalNewsRead))cancelExternalNewsRead();
if (activitySourceRead && root.CoopHomeVisualEditor?.current() !== activitySourceRead.area) cancelActivitySourceRead();
if (activityModalRead && root.CoopHomeVisualEditor?.current() !== activityModalRead.area) cancelActivityModalRead();
});
document.getElementById('partnerInnerTabs')?.addEventListener('shown.bs.tab', () => {
cancelAdminSiteListReads(read => read.key === 'partners' || read.key === 'partner-logs');
void refreshSitePartnerPane();
});
for(const eventName of ['hidden.bs.tab','shown.bs.tab'])document.addEventListener(eventName,()=>{
CoopSiteEditPatch.cancelReview();
if(externalNewsRead&&!externalNewsReadCurrent(externalNewsRead))cancelExternalNewsRead();
});
document.addEventListener('erp:workspace-activated',()=>syncAboutPhotoPreviewFeedback());
if (root.frameElement) new MutationObserver(() => {
syncAboutPhotoPreviewFeedback();
if (root.frameElement?.hidden) {CoopSiteEditPatch.cancelReview(true);aboutDesignEditor?.invalidate();void cancelAboutSettingsRead();cancelActivityListRead();cancelActivityModalRead();cancelActivitySourceRead();cancelExternalNewsRead();}
}).observe(root.frameElement,{attributes:true,attributeFilter:['hidden']});

window.addEventListener('beforeunload', (event) => {
if (hasPendingSectionChanges() || Array.from(g_siteEditorDrafts.entries()).some(([kind,draft]) => draft.refresh().dirty||siteEditorSafety().status(kind)) || hasPendingActivityDrafts() || hasUnsavedFaqChanges()) {
event.preventDefault();
event.returnValue = '';
}
});


window.addEventListener('message', (event) => {
if (event.data?.type !== 'coop-home-preview-ready') return;
const frame = document.getElementById('site-home-preview-frame');
if (!frame?.src) return;
let targetOrigin = '';
try {
targetOrigin = new URL(frame.src).origin;
} catch (_) {
return;
}
if (event.origin !== targetOrigin || event.source !== frame.contentWindow) return;
g_homePreviewSourceWindow = event.source;
acceptHomePreviewReady(frame,event.data.aboutPreview);
window.setTimeout(sendHomePreviewSettings, 0);
});


        initialized = true;
    }
    Object.assign(root, { normalizeHistoryContentForCompare, isHistoryRowMatched, updateSiteHistoryContentCounter, openSiteHistoryModal, saveSiteHistory, openSectionSettings, loadInitialSiteSections, getSectionDisplayOrder, createSectionSnapshot, createSectionExpectedSnapshot, hasPendingSectionChanges, updateSectionSaveButton, getSortedSectionDrafts, renderSectionRows, renderSectionSeedHint, renderSectionSeedButton, fetchSections, loadSectionRows, applySectionRows, reloadSectionSettings, showSectionSaveError, seedRequiredSections, moveSectionOrder, toggleSection, saveSectionChanges, askDeleteHistory, confirmDeleteHistory, getSiteSectionEditorTarget, openSiteSectionEditor, siteEditorFormSnapshot, getSiteEditorDraft, setHomeImagePreview, previewHomeImage, clearHomeImage, updateHomeOverlayLabel, setHomeCtaValue, toggleHomeCtaCustom, readHomeCtaValue, normalizeHomeImpactRegions, renderHomeImpactRegions, addHomeImpactRegion, readHomeImpactRegions, updateHomeImpactModeUi, setHomeSettingsMode, handleHomeSettingsModeKey, initializeHomeFontOptions, updateHomeFontSelection, selectHomeFontPair, recommendHomeFonts, selectHomeTemplate, setHomeSettingsForm, fetchHomeSettings, validateHomeCtaUrl, collectHomeSettingsPayload, saveHomeSettings, readHomePreviewFile, collectSitePreviewDraft, collectHomePreviewSettings, getHomePreviewUrl, sendHomePreviewSettings, queueHomePreviewUpdate, bindHomePreviewInputs, setHomePreviewDevice, openHomePreview, aboutHtmlToEditableText, parseAboutListItems, revokeAboutPreviewObjectUrl, setAboutImageStatus, previewAboutImageFile, clearAboutImage, isManagedAboutImageUrl, fetchAboutSettings, queueTotalPreviewUpdate, updateTotalPreview, saveAboutSettings, formatCertificationDate, resetSiteCertificationForm, clearSiteCertificationImage, editSiteCertification, renderSiteCertifications, fetchSiteCertifications, isManagedCertificationImageUrl, saveSiteCertification, askDeleteSiteCertification, normalizeActivityGalleryUrls, parseActivityContentWithGallery, buildActivityContentWithGallery, normalizeActivityContentForEditor, releaseActivityCoverPreviewObjectUrl, getActivityGalleryUrlsFromState, syncActivityCoverHiddenFields, renderActivityCoverPreview, setActivityGalleryItemsFromUrls, setActivityCoverState, addActivityGalleryFiles, previewActivityCover, handleActivityGalleryDrag, handleActivityGalleryDrop, setActivityGalleryCover, removeActivityGalleryImage, clearActivityCover, getActivitySourceEventId, setActivitySourceEventId, formatActivitySourceEventDate, activitySourceTypeLabel, loadActivityParticipationEvents, getActivityParticipationPhotoPreview, buildActivitySourceSummary, applyActivitySourceEvent, loadSelectedActivitySourceEvent, activityPublishedPhotoExtension, publishActivityParticipationPhoto, fetchActivities, getActivityDraftSnapshot, hasUnsavedActivityChanges, bindActivityDraftGuard, closeActivityAfterSave, ensureActivityRichEditor, updateActivitySaveLabel, openActivityModal, syncActivityHistoryMilestoneUi, saveActivity, askDeleteActivity, getExternalNewsAdminScopeLabel, normalizeExternalNewsAdminUrl, renderExternalNewsSyncStatus, fetchExternalNewsAdmin, syncExternalNewsAdmin, hasPartnerPendingChanges, resolvePartnerPendingPreview, renderPartnerSyncedBadgePreview, fetchPartnerMemberBadgeCodes, refreshPartnerBadgeSyncPreview, bindPartnerBadgeSyncInput, parsePartnerRequestSnapshot, getPartnerRequestKindLabel, getPartnerRequestStageLabel, getPartnerRequestOutcomeBadge, renderPartnerRequestLogs, fetchPartnerRequestLogs, fetchPartners, openPartnerModal, savePartner, askDeletePartner, handleImagePreview, previewPartnerImage, clearPartnerImage, fetchFaqs, closeFaqAfterSave, openFaqModal, saveFaq, askDeleteFaq });
    Object.assign(root,{retryActivityCandidates,isActivityContextCurrent,isActivityModalReadCurrent,cancelActivityModalRead,discardActivityDraft,openNewSiteCertificationDraft,refreshSitePartnerPane});
    Object.assign(root,{loadHomeComparisonPlants,markHomeComparisonPhoto,confirmHomeComparisonTarget,toggleHomePhotoPreview,setHomePhotoPreview});
    root.AdminMemberSite = Object.freeze({ version: '20261231-activity-photo-1', openLinkedActivity, initialize, isInitialized: () => initialized, syncAboutPhotoPreviewFeedback, retryAboutPhotoPreview, cancelPendingPhoto:()=>{++activityViewerIntent;}, captureFaqDelete, completeFaqDelete, captureActivitySaveIntent, captureCertificationSaveIntent, captureSectionSaveIntent });
})(window);
