/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/*
Version: v1.23.8
Change: 자료집과 감사 미리보기의 연간 비용·법인세 표시를 맞춤.
Change: 한국 시간으로 회차를 제안하고 정기총회 개최연도로 새 결산연도를 설정.
Change: 기본정보와 안건의 미저장 여부를 불러오거나 저장한 값과 비교.
Change: 회의일 기준 이사와 의장 후보 반영.
*/
import { supabase } from '../shared/supabase-client.js';
import { MinutesService } from './MinutesService.js?v=1.0.69';
import { MeetingPackageService, meetingPdfAccessDenied } from './MeetingPackageService_v196_workspace.js?v=cf-3051167d77e72933c7c6f4b7034dddcd';
import { createMeetingNotHeld } from './meeting_not_held_v3.js';
import { boardAttachmentLabels, boardPrintAgendas, listMeetingAnnexes, appendMeetingTextAnnexes, orderMeetingAnnexes, setMeetingAnnexLink, moveMeetingAnnex, syncBoardPdfMarkers } from './meeting_annex_import_v2.js?v=cf-2cc3f003e641ca166ce9263ad6837943';
import { AGENDA_LOCK_REASON, BOARD_AGENDA_LOCK_REASON, protectMaterialAgendas, clearMaterialAgendaUi, guardMaterialAgendaInput } from './meeting_agenda_lock.js?v=1.2.0';
import { loadBudgetAppendix, meetingCalendarYear, buildAssemblyAgendaPlan, buildAssemblyMaterials, buildAuditReportDraft, boardAnnexBodyHtml, buildBoardTextAnnex, buildPreMeetingDocuments, getAssemblyChapterEditLock, presentAssemblyBooklet, usesChapterEditor } from './meeting_templates_v1_14.js?v=cf-919a369585946722ac3fe483ec70e69a';
import { approvedBusinessPlan, businessComparison } from './meeting_business_report_v1.js';
import { assemblyBaseOptions, assemblyDecisionTypes, assemblyMinutePlan, encodeAssemblyMinutePlan, currentBaseOrder, agendaSkeleton, assemblyVoteRequirement } from './assembly_agenda_controls_v1.js';
import { hasBoardScenarioBody, chooseBoardScenario, unifiedScenarioTitle, scenarioBodyForDisplay, scenarioBodyForPrint, boardScenarioPrintNotes, scenarioNotesPrintHtml, boardScenarioNotesPrintCss, markScenarioSpeakers, scenarioSpeakerCss } from './board_scenario_shared.js?v=cf-e494ddb2c8cc865c91030e29193ae6d6';
import { SIGNATURE_PREVIEW_BUCKET } from './signature_preview.js?v=1.0.0';

const printPdfRenderer = {
  path:'../shared/pdf-page-renderer.js?v=cf-9ef5bc2e05ebab932c948160d493327c',
  integrity:'sha384-NpCWbUQXk2uCzJOu7s7tJKElYDDzqf75ZijjLCeJAJEzRrmG1UZLrYWAPBP8j3DA'
};
let pdfRendererRequest = null;
let pdfRendererSignal = null;
let pdfRendererAttempt = 0;
let pdfIdentityRevision = 0;
function getPdfRenderer(signal) {
  if(pdfRendererSignal?.aborted){pdfRendererRequest=null;pdfRendererSignal=null;}
  if (!pdfRendererRequest) {
    const url = new URL(printPdfRenderer.path, import.meta.url);
    if (pdfRendererAttempt) url.searchParams.set('retry', String(pdfRendererAttempt));
    pdfRendererAttempt++;
    pdfRendererSignal=signal;
    const request=window.ERPReadDeadline.run(readSignal=>preloadMeetingModule(url.href,printPdfRenderer.integrity,readSignal),{signal})
      .then(module=>{if(pdfRendererRequest===request)pdfRendererSignal=null;return module;},error=>{
        if(pdfRendererRequest===request){pdfRendererRequest=null;pdfRendererSignal=null;}
        throw error;
      });
    pdfRendererRequest = request;
  }
  return waitMeetingPdf(pdfRendererRequest,signal);
}

function pdfActionStillCurrent(owner, anchor) {
  return state.session?.user?.id === owner.userId && state.runtime?.coop_id === owner.coopId
    && state.current?.id === owner.packageId && pdfIdentityRevision === owner.identity && !window.frameElement?.hidden
    && (anchor === undefined || activePdfAttachmentAnchor() === anchor);
}
function pdfActionOwner() {
  return { userId: state.session?.user?.id, coopId: state.runtime?.coop_id, packageId: state.current?.id, identity: pdfIdentityRevision };
}

const meetingPdfPageCache=new Map(), signedUrlCache=new Map(), signedUrlReads=new Map();
const meetingPdfViewers=new Set();
const PDF_SIGN_TIMEOUT=15_000, PDF_LINK_LIFETIME=300_000, PDF_LINK_REFRESH=30_000;
const PDF_OPEN_TIMEOUT=10_000;
const PDF_CACHE_PAGES=120, PDF_CACHE_BYTES=60*1024*1024, PDF_WARM_BYTES=10*1024*1024;
let meetingPdfScope=null, pdfCachePages=0, pdfCacheBytes=0;
let meetingPdfWarm=null, meetingPdfIdle=null, lastPdfWarmKey='', deniedPdfOwnerKey='';
const pdfAttachmentKey=row=>JSON.stringify([row.id,row.storage_path,row.sha256||'',row.file_size||0,row.updated_at||'']);
const pdfManifestKey=rows=>JSON.stringify(rows.map(row=>[pdfAttachmentKey(row),row.insert_after_chapter_id,row.title,row.page_count,!!row.inherited]));
const printMaterialsKey=row=>row?JSON.stringify([row.id,row.version,row.updated_at]):'';
const pdfOwnerKey=owner=>JSON.stringify([owner.userId,owner.coopId,owner.packageId,owner.identity]);
const pdfAbort=()=>new DOMException('별첨 PDF 준비가 중단됐습니다.','AbortError');

function cancelMeetingPdfIdle(){
  if(meetingPdfIdle===null)return;
  clearTimeout(meetingPdfIdle.timer);
  if(meetingPdfIdle.callback!==null)window.cancelIdleCallback?.(meetingPdfIdle.callback);
  meetingPdfIdle=null;
}

function cancelMeetingPdfWarm(){
  cancelMeetingPdfIdle();
  const warm=meetingPdfWarm;meetingPdfWarm=null;
  warm?.controller.abort(pdfAbort());
  warm?.ready.clear();
}

function cancelPendingMeetingPdfViewers(){
  for(const viewer of meetingPdfViewers)if(viewer.loading)viewer.dispose(true);
}

function invalidateMeetingPdfContext(){
  cancelMeetingPdfWarm();lastPdfWarmKey='';
  const scope=meetingPdfScope;meetingPdfScope=null;
  scope?.controller.abort(pdfAbort());
  meetingPdfPageCache.clear();pdfCachePages=0;pdfCacheBytes=0;
  signedUrlCache.clear();signedUrlReads.clear();
  for(const viewer of meetingPdfViewers)viewer.dispose(true);
  if(boardPublicationPreview)closeBoardPublicationPreview();
  invalidateMeetingPrint();
}

function activeMeetingPdfScope(owner){
  if(!meetingEntryReady||!owner.userId||!owner.coopId||!owner.packageId||!pdfActionStillCurrent(owner))throw pdfAbort();
  const key=pdfOwnerKey(owner);
  if(meetingPdfScope?.key!==key){
    if(meetingPdfScope)invalidateMeetingPdfContext();
    meetingPdfScope={key,owner,controller:new AbortController()};
  }
  return meetingPdfScope;
}

function checkMeetingPdfScope(scope,signal){
  signal?.throwIfAborted();
  if(!scope||meetingPdfScope!==scope||!meetingEntryReady||!pdfActionStillCurrent(scope.owner))throw pdfAbort();
  scope.controller.signal.throwIfAborted();
}

function blockMeetingPdfDenied(error,scope,{notify=true}={}){
  if(!meetingPdfAccessDenied(error))return false;
  if(scope&&meetingPdfScope===scope&&pdfActionStillCurrent(scope.owner)){
    invalidateMeetingPdfContext();
    deniedPdfOwnerKey=scope.key;
    if(notify)showToast('별첨 PDF 열람 권한을 확인해 주세요.');
  }
  return true;
}

function readMeetingPdfPages(key){
  const entry=meetingPdfPageCache.get(key);
  if(!entry)return null;
  meetingPdfPageCache.delete(key);meetingPdfPageCache.set(key,entry);
  return entry.pages;
}

function cacheMeetingPdfPages(key,pages){
  const bytes=pages.reduce((sum,image)=>sum+image.blob.size,0);
  if(!pages.length||pages.length>PDF_CACHE_PAGES||bytes>PDF_CACHE_BYTES)return;
  const prior=meetingPdfPageCache.get(key);
  if(prior){pdfCachePages-=prior.pages.length;pdfCacheBytes-=prior.bytes;meetingPdfPageCache.delete(key);}
  while(pdfCachePages+pages.length>PDF_CACHE_PAGES||pdfCacheBytes+bytes>PDF_CACHE_BYTES){
    const oldest=meetingPdfPageCache.keys().next().value,entry=meetingPdfPageCache.get(oldest);
    meetingPdfPageCache.delete(oldest);pdfCachePages-=entry.pages.length;pdfCacheBytes-=entry.bytes;
  }
  meetingPdfPageCache.set(key,{pages,bytes});pdfCachePages+=pages.length;pdfCacheBytes+=bytes;
}

async function waitMeetingPdf(promise,signal){
  if(!signal)return promise;
  signal.throwIfAborted();
  let stop;
  const aborted=new Promise((_,reject)=>{
    stop=()=>reject(signal.reason||pdfAbort());signal.addEventListener('abort',stop,{once:true});
  });
  try{return await Promise.race([promise,aborted]);}
  finally{signal.removeEventListener('abort',stop);}
}

async function signedMeetingPdf(path,scope,signal){
  checkMeetingPdfScope(scope,signal);
  if(typeof path!=='string'||!path)throw Error('별첨 PDF 주소를 확인하지 못했습니다.');
  const cached=signedUrlCache.get(path);
  if(cached && cached.expiresAt-Date.now()>PDF_LINK_REFRESH)return cached.url;
  signedUrlCache.delete(path);
  let read=signedUrlReads.get(path);
  if(!read){
    const started=Date.now(),controller=new AbortController();
    const stop=()=>controller.abort(pdfAbort());
    scope.controller.signal.addEventListener('abort',stop,{once:true});
    read={controller,waiters:0,promise:null,settled:false};signedUrlReads.set(path,read);
    read.promise=window.ERPReadDeadline.run(readSignal=>MeetingPackageService.createPdfAttachmentSignedUrl(path,PDF_LINK_LIFETIME/1000,{signal:readSignal}),
      {signal:controller.signal,timeoutMs:PDF_OPEN_TIMEOUT}).then(result=>{
      checkMeetingPdfScope(scope,controller.signal);
      if(result?.error){blockMeetingPdfDenied(result.error,scope);throw result.error;}
      if(!result?.data?.signedUrl)throw Error('별첨 PDF 주소를 확인하지 못했습니다.');
      const url=result.data.signedUrl;
      for(const [key,entry] of signedUrlCache)if(entry.expiresAt-Date.now()<=PDF_LINK_REFRESH)signedUrlCache.delete(key);
      if(signedUrlCache.size>=128)signedUrlCache.delete(signedUrlCache.keys().next().value);
      signedUrlCache.set(path,{url,expiresAt:started+PDF_LINK_LIFETIME});return url;
    }).catch(error=>{if(!controller.signal.aborted)blockMeetingPdfDenied(error,scope);throw error;})
      .finally(()=>{
        read.settled=true;scope.controller.signal.removeEventListener('abort',stop);
        if(signedUrlReads.get(path)===read)signedUrlReads.delete(path);
      });
  }
  read.waiters++;
  try{
    const result=await waitMeetingPdf(read.promise,signal);
    checkMeetingPdfScope(scope,signal);
    return result;
  }finally{
    read.waiters--;
    if(!read.waiters&&!read.settled){
      if(signedUrlReads.get(path)===read)signedUrlReads.delete(path);
      read.controller.abort(pdfAbort());
    }
  }
}

async function fetchMeetingPdfBlob(url,scope,signal){
  checkMeetingPdfScope(scope,signal);
  const controller=new AbortController(),rootSignal=scope.controller.signal;
  let timer;
  const abort=()=>controller.abort(pdfAbort());
  const progress=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>controller.abort(Object.assign(Error('별첨 PDF 다운로드가 지연됐습니다.'),{code:'ERP_READ_TIMEOUT'})),10_000);
  };
  const limit=64*1024*1024;
  signal?.addEventListener('abort',abort,{once:true});rootSignal.addEventListener('abort',abort,{once:true});
  try{
    progress();
    const response=await fetch(url,{credentials:'omit',cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Object.assign(Error('별첨 PDF를 불러오지 못했습니다.'),{status:response.status});
    if(Number(response.headers.get('Content-Length'))>limit)throw Error('별첨 PDF 파일이 너무 큽니다.');
    const chunks=[];
    if(response.body){
      const reader=response.body.getReader();let size=0;
      try{while(true){
        const {value,done}=await reader.read();if(done)break;
        if(value.byteLength)progress();size+=value.byteLength;
        if(size>limit)throw Error('별첨 PDF 파일이 너무 큽니다.');chunks.push(value);
      }}finally{reader.releaseLock();}
    }else chunks.push(await response.blob());
    checkMeetingPdfScope(scope,signal);
    const blob=new Blob(chunks,{type:'application/pdf'});
    if(blob.size>limit||!(await blob.slice(0,1024).text()).includes('%PDF-'))throw Error('별첨 PDF 형식을 확인해 주세요.');
    checkMeetingPdfScope(scope,signal);
    return blob;
  }catch(error){if(controller.signal.aborted)throw controller.signal.reason;throw error;}
  finally{clearTimeout(timer);controller.abort();signal?.removeEventListener('abort',abort);rootSignal.removeEventListener('abort',abort);}
}

async function readMeetingPdfBlob(path,scope,signal){
  for(let attempt=0;attempt<2;attempt++){
    checkMeetingPdfScope(scope,signal);
    let url;
    try{url=await signedMeetingPdf(path,scope,signal);return await fetchMeetingPdfBlob(url,scope,signal);}
    catch(error){
      if(blockMeetingPdfDenied(error,scope))throw error;
      checkMeetingPdfScope(scope,signal);
      const canRefresh=retryablePrintAttachment(error)||[400,404,410].includes(Number(error?.status));
      if(url&&signedUrlCache.get(path)?.url===url)signedUrlCache.delete(path);
      if(attempt||!canRefresh)throw error;
    }
  }
}

const $ = (id) => document.getElementById(id);
const TYPE_LABEL = { BOARD: '이사회', GENERAL_ASSEMBLY: '총회' };
const KIND_LABEL = { REPORT: '보고 안건', DECISION: '의결 안건', DISCUSSION: '논의 안건', OTHER: '기타 안건' };
const DOC_LABEL = { MATERIALS: '회의 자료', SCENARIO: '진행 시나리오' };
const BOARD_PRIVACY_REASONS=['개인정보 보호','인사·노무 관련','사업상 비밀·계약 협상','법률·분쟁·이해상반','외부 기관 비공개 요청','기타'];
const STATUS_LABEL = { DRAFT: '초안', READY: '회의자료 완성', FINAL: '완료', CANCELLED: '회의 무산' };
let boardPublication = null, boardPublicationPreview = null;
let boardPublicationRead = null, boardMaterialReader = null, boardMaterialReaderAttempt = 0;
let boardPublicationSurface = null;
const boardPublicationWrites = new Map();
function preloadMeetingModule(path,integrity,signal){
  const link=document.createElement('link');link.rel='modulepreload';link.href=path;
  return new Promise((resolve,reject)=>{
    const cancel=()=>{link.remove();settle(false);};
    function settle(ok){
      link.onload=null;link.onerror=null;
      signal.removeEventListener('abort',cancel);
      if(ok)resolve();
      else {link.remove();reject(Error('BOARD_MATERIAL_READER'));}
    }
    link.integrity=integrity;link.crossOrigin='anonymous';link.onload=()=>settle(true);
    link.onerror=cancel;
    if(signal.aborted){cancel();return;}
    signal.addEventListener('abort',cancel,{once:true});
    document.head.append(link);
  }).then(()=>{signal.throwIfAborted();return import(path);}).finally(()=>link.remove());
}
function loadBoardMaterialReader() {
  if(!boardMaterialReader){
    const url=new URL('./board_material_reader_print_v2.js?v=cf-a929e3392354b5ee2866643e9d71b28f',document.baseURI);
    if(boardMaterialReaderAttempt)url.searchParams.set('retry',String(boardMaterialReaderAttempt));
    boardMaterialReaderAttempt++;
    const request=window.ERPReadDeadline.run(signal=>preloadMeetingModule(url.href,
      'sha384-+fF8hgWcZqXn8DfT6YPfu19yndyZJvjJxUczdyxe9iK1KlopsbrTXwgxLLZXt+ly',signal))
      .catch(error=>{if(boardMaterialReader===request)boardMaterialReader=null;throw error;});
    boardMaterialReader=request;
  }
  return boardMaterialReader;
}
function workspaceStatusLabel(row){
  if(row?.published_minute_id&&!['CANCELLED','FINAL'].includes(row.status)){
    return !row.minute_completed?'서명 대기':row.minute_published_at?'공개 완료':'공개 대기';
  }
  if(row?.meeting_type==='GENERAL_ASSEMBLY'&&row.status==='READY')return '준비 중';
  return STATUS_LABEL[row?.status] || row?.status || '초안';
}
const workspaceStatusStyle=row=>row?.meeting_type==='GENERAL_ASSEMBLY'&&row.status==='READY'?'DRAFT':row?.status||'DRAFT';

const state = {
  session: null,
  runtime: null,
  company: {},
  officials: [],
  meetingHistory: [],
  packages: [],
  current: null,
  agendaLock: null,
  notHeld: null,
  agendas: [],
  documents: new Map(),
  inheritedChairStyle: null,
  pdfAttachments: [],
  sourceContext: null,
  auditChangeRequests: [],
  activeDocument: 'MATERIALS',
  currentStep: 'info',
  documentDirty: false,
  infoDirty: false,
  agendaDirty: false,
  pendingDocuments: new Set(),
  auditDraftDirty: false,
  auditDraftExpected: null,
  auditDraftRevision: null,
  chapters: [],
  activeChapterId: null,
  loading: false,
  autoDraftTimer: null
};

const guidedRoute=()=>window.ErpBoardFlow?.parse(location.href);
const guidedStage=()=>guidedRoute()?.stage;
const guidedStatus=()=>window.ErpBoardFlow?.getSnapshot();
const isScenarioDocument=(type=state.activeDocument)=>type==='SCENARIO';
function documentInStage(type) {
  return type==='MATERIALS'||type==='SCENARIO';
}
function boardScenarioSelection(documents=state.documents,{ownDraft=documents===state.documents&&state.pendingDocuments.has('SCENARIO')}={}) {
  return chooseBoardScenario(documents.get('SCENARIO'),documents.get('SCENARIO_SECRETARIAT'),{ownDraft});
}
function activeDocumentRow(type=state.activeDocument) {
  return isScenarioDocument(type)&&state.current?.meeting_type==='BOARD' ? boardScenarioSelection().row : state.documents.get(type);
}
function meetingScenarioNotes(html,agendas=state.agendas){
  return boardScenarioPrintNotes(state.current,agendas,html,document,{materialsHtml:state.documents.get('MATERIALS')?.content_html});
}
function scenarioFacilitatorName(){
  return $('facilitatorName')?.value.trim()||state.current?.facilitator_name||'';
}
function renderScenarioNotesPrintOption() {
  const option=$('includeScenarioNotesOption');
  if(option)option.hidden=!isScenarioDocument()
    ||!meetingScenarioNotes(activeDocumentRow()?.content_html).length;
}
function openGuidedStage(id,stage,kind,{replaceEntry=false}={}) {
  const href=window.ErpBoardFlow?.url(id,stage,kind);
  if(!href)return;
  // An alias and its resume waypoint are the current visit, not extra Back steps.
  if(replaceEntry){
    try{
      if(window.parent!==window&&window.parent.ErpWorkspaceShell?.navigate(href,true))return;
    }catch(_){}
    if(window.parent===window){
      location.replace(window.ErpWorkspaceRoute?.address?.(href)||href);
      return;
    }
  }
  // A direct visit starts the workspace in the same browser tab. Inside the
  // workspace, its existing navigation owns drafts and authorization, even
  // when the parent tab was loaded with an older flow asset.
  if(window.parent===window&&!guidedRoute()&&window.ErpWorkspaceRoute?.address){
    window.ErpWorkspaceResume.navigate(window.ErpWorkspaceRoute.address(href));
  }else window.ErpWorkspaceResume.navigate(href);
}

let meetingSelection=null;
function legacyMeetingTarget(params,packages){
  const canonicalId=key=>{
    const values=params.getAll(key);
    return values.length===1&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(values[0])
      ? values[0].toLowerCase() : null;
  };
  const id=canonicalId('package_id'), assembly=canonicalId('assembly');
  return (id&&packages.find(row=>row.id===id&&['BOARD','GENERAL_ASSEMBLY'].includes(row.meeting_type)))
    ||(assembly&&packages.find(row=>row.id===assembly&&row.meeting_type==='GENERAL_ASSEMBLY'))||null;
}
function openMeetingFromList(id) {
  if(!meetingEntryReady||state.loading||!window.ErpBoardFlow)return;
  const row=state.packages.find(p=>p.id===id);
  if(!row||!['BOARD','GENERAL_ASSEMBLY'].includes(row.meeting_type))return;
  if(assemblyBookletRequested&&row.meeting_type==='GENERAL_ASSEMBLY')return openPackage(id);
  const flow=window.ErpBoardFlow;
  const owner=meetingDetailOwner(),revision=meetingDetailRevision,coopId=state.runtime?.coop_id;
  if(meetingSelection?.id===id&&meetingSelection.owner===owner&&meetingSelection.revision===revision)return meetingSelection.promise;
  const request={id,owner,revision,promise:null};
  meetingSelection=request;
  setMeetingDetailStatus('회의 단계를 확인하고 있어요…');
  const current=()=>meetingSelection===request&&owner===meetingDetailOwner()&&revision===meetingDetailRevision
    &&!document.hidden&&!window.frameElement?.hidden;
  request.promise=boundedMeetingRead(()=>flow.read(supabase,coopId,{id,kind:row.meeting_type,stage:'prepare'}))
    .then(status=>{
      if(!current())return;
      setMeetingDetailStatus();
      rememberAutomaticEntry();
      openGuidedStage(id,flow.nextStage(status,row.meeting_type),row.meeting_type);
    }).catch(()=>{
      if(current()){
        $('meetingPicker').hidden=false;
        setMeetingDetailStatus('회의 단계를 불러오지 못했어요. 다시 확인해 주세요.',{id,owner,revision,selection:true});
      }
    }).finally(()=>{if(meetingSelection===request)meetingSelection=null;});
  return request.promise;
}

// Only mark the current history entry, never a user preference or cached record.
// Back returns to the picker without immediately sending the user forward again.
function meetingEntryHistory(){
  if(window.parent===window)return window.history;
  try{
    const outer=new URL(window.parent.location.href);
    const view=outer.searchParams.get('view');
    if(!/^\/erp\/workspace(?:\.html)?\/?$/.test(outer.pathname)
        ||window.ErpWorkspaceRoute.route(view)!==window.ErpWorkspaceRoute.route(location.href))return null;
    return window.parent.history;
  }catch(_){return null;}
}
function rememberAutomaticEntry(){
  try{
    const entry=meetingEntryHistory();
    if(entry)entry.replaceState({...entry.state,meetingIndexShown:true},'');
  }catch(_){}
}
const enteredFromMeetingHistory=(()=>{
  try{return meetingEntryHistory()?.state?.meetingIndexShown===true;}catch(_){return false;}
})();
function automaticMeeting(){
  const here=new URL(location.href);
  if(here.search||here.hash||assemblyBookletRequested||enteredFromMeetingHistory)return null;
  // Old shells still use the plain URL for their "회의 목록" button.
  // In that shell it must remain a way back to the list.
  try{if(window.parent!==window&&window.parent.ErpBoardFlow?.meetingPickerEntry!==true)return null;}catch(_){return null;}
  try{if(meetingEntryHistory()?.state?.meetingIndexShown===true)return null;}catch(_){}
  const active=state.packages.filter(row=>!isArchivedPackage(row)&&['BOARD','GENERAL_ASSEMBLY'].includes(row.meeting_type));
  return active.length===1?active[0]:null;
}

const meetingNotHeld=createMeetingNotHeld({document,owner:pdfActionOwner,current:pdfActionStillCurrent,
 hidden:()=>document.hidden||!!window.frameElement?.hidden,pack:()=>state.current,agendas:()=>state.agendas,packages:()=>state.packages,
 annexes:()=>listMeetingAnnexes(state.documents.get('MATERIALS')?.content_html,state.pdfAttachments,{document,sanitizeHtml}),sourceRevision:()=>state.notHeld?.revision,
 guided:()=>guidedStage()==='outcome',
 dirty:()=>hasUnsavedPacketChanges(),notice:showToast,confirm:message=>window.CoopDialog.confirm(message),
 checkpoint:root=>window.ErpWorkspaceResume?.checkpoint(root),
 call:(action,owner,payload,key)=>MeetingPackageService.notHeld(action,owner,payload,key),
 done:async(owner,result,current,annexes,sourceOrder)=>{if(!pdfActionStillCurrent(owner)||!current())return false;try{await loadPackages();if(!pdfActionStillCurrent(owner)||!current()||hasUnsavedPacketChanges())return false;const targetId=result.target_package||owner.packageId;await openPackage(targetId,{internal:true});if(state.current?.id!==targetId||state.session?.user?.id!==owner.userId||state.runtime?.coop_id!==owner.coopId||pdfIdentityRevision!==owner.identity||window.frameElement?.hidden)return false;if(result.target_package)applyCarriedTextAnnexes(annexes,owner.packageId,sourceOrder);return true;}catch(_){if(pdfActionStillCurrent(owner)&&current())showToast('처리는 완료했지만 목록을 불러오지 못했습니다. 같은 창을 다시 열어 처리 결과를 확인해 주세요.',4800);return false;}}
});
function applyCarriedTextAnnexes(annexes,sourceId,sourceOrder=[]){
 const agendaMap=Object.fromEntries((state.notHeld?.carryovers||[]).filter(x=>x.source_package===sourceId).map(x=>[x.source_agenda,x.target_agenda]));
 const row=state.documents.get('MATERIALS')||{},next=appendMeetingTextAnnexes(row.content_html||'',annexes,sourceId,{document,sanitizeHtml,agendaMap,agendas:state.agendas,pdfs:state.pdfAttachments,sourceOrder});
 if(!next.added)return 0;
 state.documents.set('MATERIALS',{...row,document_type:'MATERIALS',content_html:next.html,manually_edited:true});state.pendingDocuments.add('MATERIALS');
 if(state.activeDocument==='MATERIALS'){renderActiveDocument();state.documentDirty=true;}
 showToast(next.orderReview?'별첨을 초안에 넣었습니다. 기존 순서는 유지했으니 별첨 연결·순서에서 추가된 위치를 확인해 주세요.':'선택한 별첨을 회의자료 초안에 넣었습니다. 내용을 확인하고 저장해 주세요.',next.orderReview?6000:4500);
 return next.added;
}
const notHeldDisabled=new Map();
function restoreNotHeldControls(){for(const[node,prior]of notHeldDisabled){if(node.isConnected)node.disabled=prior;}notHeldDisabled.clear();}
let carryoverSummaryKey='';
function resetMeetingHeaderDetails(){
  closeMeetingTools();
  $('bookPrintHelp').open=false;
  $('materials-chatgpt-guide').open=false;
  $('documentEditConflict').open=false;
  $('notHeldCarryoverChip').open=false;
  $('notHeldCarryoverChip').hidden=true;
  $('notHeldCarryoverText').textContent='';
  $('notHeldCarryoverLabel').removeAttribute('title');
  $('notHeldCarryoverCounts').textContent='';
  $('notHeldSources').replaceChildren();
  carryoverSummaryKey='';
}
function concealMeetingEditor(){
  assemblyInbox.reset();
  resetMeetingHeaderDetails();
  invalidateBoardPublicationSurface();
  $('editorBody').hidden=true;
  $('editorTitle').textContent='회의 준비';
  for(const id of ['editorMeta','editorStatus','agendaLockStatus','notHeldSummary'])$(id).textContent='';
  $('notHeldPanel').hidden=true;
  $('documentEditRemote').replaceChildren();
  for(const node of $('meetingActionNotice').children)node.hidden=true;
}
function renderCarryoverChip(closed){
  const chip=$('notHeldCarryoverChip'),sources=new Map();
  const agendas=state.notHeld?.carryovers||[];
  const pdfs=[...new Map([...(state.notHeld?.inheritedAttachments||[]),...state.pdfAttachments.filter(row=>row.inherited)]
    .map(row=>[row.id,row])).values()];
  if(!closed&&state.current){
    for(const [id,title] of [...agendas.map(row=>[row.source_package,row.source_title]),...pdfs.map(row=>[row.package_id,row.source_title])]){
      if(id&&(!sources.has(id)||title))sources.set(id,title||'이전 회의');
    }
  }
  chip.hidden=!sources.size;
  const key=JSON.stringify([state.current?.id,[...sources],agendas.length,pdfs.length]);
  if(carryoverSummaryKey===key)return;
  carryoverSummaryKey=key;
  if(!sources.size)chip.open=false;
  const label=$('notHeldCarryoverLabel'),sourceList=$('notHeldSources');
  const from=sources.size===1?Array.from(sources.values())[0]+'(무산)에서':'이전 무산 회의 '+sources.size+'건에서';
  $('notHeldCarryoverText').textContent=sources.size?'↩ '+from+' 안건·자료 인계 · ':'';
  label.title=sources.size?label.textContent:'';
  $('notHeldCarryoverCounts').textContent=sources.size?`인계 안건 ${agendas.length}건 · 원본 연결 PDF ${pdfs.length}건`:'';
  sourceList.replaceChildren();
  for(const [id,title] of sources){
    const button=document.createElement('button');
    button.type='button';button.className='btn btn-small';
    button.textContent=sources.size===1?'원본 회의 열기':'원본 회의 열기 · '+title;
    button.onclick=()=>openGuidedStage(id,'outcome','BOARD');
    sourceList.append(button);
  }
}

function positionMeetingTools(){
  const menu=$('boardMaterialToolsMenu'),toggle=$('boardMaterialToolsToggle');
  if(menu.hidden)return;
  const view=window.visualViewport;
  const left=view?.offsetLeft||0,top=view?.offsetTop||0,width=view?.width||window.innerWidth,height=view?.height||window.innerHeight;
  const gap=7,pad=10,rect=toggle.getBoundingClientRect();
  if(rect.bottom<=top||rect.top>=top+height){closeMeetingTools();return;}
  const below=Math.max(0,top+height-pad-rect.bottom-gap),above=Math.max(0,rect.top-gap-top-pad);
  menu.style.maxWidth=Math.max(0,width-2*pad)+'px';
  const fitsBelow=below>=Math.min(menu.scrollHeight+2,240)||below>=above;
  menu.style.maxHeight=(fitsBelow?below:above)+'px';
  const {width:menuWidth,height:menuHeight}=menu.getBoundingClientRect();
  menu.style.left=Math.max(left+pad,Math.min(rect.right-menuWidth,left+width-pad-menuWidth))+'px';
  menu.style.top=(fitsBelow?rect.bottom+gap:rect.top-gap-menuHeight)+'px';
}
function closeMeetingTools({focus=false}={}){
  const menu=$('boardMaterialToolsMenu'),toggle=$('boardMaterialToolsToggle');
  if(menu.hidden)return;
  menu.hidePopover?.();
  menu.hidden=true;
  toggle.setAttribute('aria-expanded','false');
  if(focus&&!toggle.disabled&&toggle.getClientRects().length)toggle.focus({preventScroll:true});
}
function meetingToolsChoices(){
  return [...$('boardMaterialToolsMenu').querySelectorAll('button,summary,a[href],textarea,input,select')]
    .filter(node=>!node.disabled&&node.tabIndex>=0&&node.getClientRects().length);
}
function openMeetingTools(){
  const menu=$('boardMaterialToolsMenu'),toggle=$('boardMaterialToolsToggle');
  if(toggle.disabled||!toggle.getClientRects().length)return;
  menu.hidden=false;
  menu.showPopover?.();
  toggle.setAttribute('aria-expanded','true');
  positionMeetingTools();
  meetingToolsChoices()[0]?.focus({preventScroll:true});
}
function renderMeetingTools(){
  const tools=$('boardMaterialTools'),menu=$('boardMaterialToolsMenu');
  const documents=state.currentStep==='documents',slot=$(documents?'documentToolsSlot':'meetingToolsSlot');
  const danger=$('meetingDangerTools');
  danger.hidden=$('markNotHeldButton').hidden&&$('deletePackageButton').hidden;
  const documentTools=documents&&!pendingSection('documents');
  if(tools.parentElement!==slot){
    closeMeetingTools();
    slot.append(tools);
  }
  menu.dataset.surface=documentTools?'document':'meeting';
  const hasActions=(!danger.hidden)||(documentTools&&[...menu.querySelectorAll(':scope > [data-document-tool]')]
    .some(node=>!node.hidden&&node.id!=='documentModeNotice'));
  tools.hidden=!state.current||!hasActions;
  if(tools.hidden)closeMeetingTools();
  else if(!menu.hidden)positionMeetingTools();
}
function bindMeetingTools(){
  const menu=$('boardMaterialToolsMenu'),toggle=$('boardMaterialToolsToggle');
  toggle.addEventListener('click',()=>menu.hidden?openMeetingTools():closeMeetingTools({focus:true}));
  toggle.addEventListener('keydown',event=>{
    if(event.key==='ArrowDown'){event.preventDefault();if(menu.hidden)openMeetingTools();else meetingToolsChoices()[0]?.focus();}
  });
  document.addEventListener('focusin',event=>{
    if(!menu.hidden&&event.target!==toggle&&!menu.contains(event.target))closeMeetingTools();
  });
  document.addEventListener('pointerdown',event=>{
    if(!menu.hidden&&event.target!==toggle&&!menu.contains(event.target))closeMeetingTools();
  });
  document.addEventListener('keydown',event=>{
    if(menu.hidden||event.defaultPrevented||event.isComposing||document.querySelector('dialog[open]'))return;
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();closeMeetingTools({focus:true});
    }
  },true);
  menu.addEventListener('keydown',event=>{
    if(event.key!=='Tab')return;
    const choices=meetingToolsChoices();
    if(event.shiftKey&&event.target===choices[0]){event.preventDefault();closeMeetingTools({focus:true});}
  });
  menu.addEventListener('click',event=>{
    const action=event.target.closest('button');
    if(action?.parentElement===menu||action?.parentElement===$('meetingDangerTools'))closeMeetingTools({focus:true});
  },true);
  menu.addEventListener('toggle',positionMeetingTools,true);
  window.addEventListener('resize',positionMeetingTools,{passive:true});
  window.addEventListener('scroll',positionMeetingTools,{passive:true});
  window.visualViewport?.addEventListener('resize',positionMeetingTools,{passive:true});
  window.visualViewport?.addEventListener('scroll',positionMeetingTools,{passive:true});
}

function renderNotHeldState(){
 const closed=state.current?.status==='CANCELLED';
 $('markNotHeldButton').hidden=!state.current||guidedStage()!=='outcome'||closed||!window.ErpBoardFlow.canRecord(guidedStatus()||{});
 $('deletePackageButton').hidden=!state.current||!state.agendaLock||state.agendaLock.locked||closed||
   !!state.current.published_minute_id||guidedStage()==='outcome';
 $('carryAgendasButton').hidden=!closed||state.current?.meeting_type!=='BOARD';$('notHeldPanel').hidden=!closed;
 const record=state.notHeld?.record;
 $('notHeldSummary').textContent=closed?`성원 미달 · 재적 ${record?.eligible_count??'—'}명 / 참석 ${record?.attendee_count??'—'}명 · 안건 미심의`:'';
 $('viewNotHeldButton').hidden=!closed||!state.current?.published_minute_id;
 renderCarryoverChip(closed);
 renderMeetingTools();
 if(!closed)return;
 for(const id of ['editDocumentButton','saveCurrentDocumentButton','endDocumentEditButton','takeDocumentEditButton','refreshDocumentEditButton'])$(id).hidden=true;
 const nodes=[...document.querySelectorAll('#editorBody input:not(#includeScenarioNotes),#editorBody select,#editorBody textarea,#agendaList [data-agenda-action]'),...['deletePackageButton','saveInfoButton','saveAgendasButton','generateAllButton','saveDocumentButton','completeMaterialsButton','addAgendaButton','addPdfAttachmentButton','addChapterButton','deleteChapterButton','moveChapterUpButton','moveChapterDownButton','addBoardAnnexButton','discardBoardAnnexDraft','editDocumentButton','takeDocumentEditButton'].map($).filter(Boolean)];
 for(const node of nodes){if(!notHeldDisabled.has(node))notHeldDisabled.set(node,node.disabled);node.disabled=true;}
 $('documentEditor').contentEditable='false';$('chapterEditor').contentEditable='false';
}

const documentEditStates = new Map(), documentSavedRows = new Map(), documentConflicts = new Map();
let documentEditEpoch=0, documentEditRefresh=null;
function documentEditKey(type=state.activeDocument) { return `${state.current?.id}:${type}`; }
function documentValue(row) { return JSON.stringify([row?.title||'',row?.content_html||'']); }
function documentEditingAllowed(type=state.activeDocument) {
  return !!state.current && !!state.agendaLock && state.current.status!=='CANCELLED' && !documentConflicts.has(documentEditKey(type))
    && MeetingPackageService.documentEdits.owned(pdfActionOwner(),type);
}
function renderDocumentEditState() {
  if (!$('documentEditStatus')) return;
  const allowed=documentEditingAllowed(), busy=state.loading, entry=documentEditStates.get(documentEditKey());
  const key=documentEditKey(),conflict=documentConflicts.has(key),closed=state.current?.status==='CANCELLED';
  const attention=state.currentStep==='documents'&&!pendingSection('documents')&&!closed&&!allowed;
  document.body.toggleAttribute('data-document-editing',allowed);
  $('documentEditStatus').hidden=!attention||!(conflict||entry?.failed||entry?.busy);
  $('documentEditStatus').textContent = conflict
    ? '다른 사람이 저장한 내용이 있습니다. 최신 문서와 작성한 초안을 확인해 주세요.'
    : entry?.busy ? `${entry.holder_name||'조합 담당자'} 님이 편집 중입니다.`
    : entry?.failed ? '편집권을 확인하지 못했습니다. 다시 확인해 주세요.'
    : '';
  $('editDocumentButton').hidden=closed||allowed||!!entry?.busy||!!entry?.closed||conflict;
  $('editDocumentButton').disabled=busy||!state.agendaLock;
  $('endDocumentEditButton').hidden=!MeetingPackageService.documentEdits.owned(pdfActionOwner(),state.activeDocument);
  $('takeDocumentEditButton').hidden=!entry?.busy || !entry?.can_takeover || allowed;
  $('takeDocumentEditButton').disabled=busy||!state.agendaLock;
  $('refreshDocumentEditButton').disabled=busy;
  $('refreshDocumentEditButton').hidden=closed||allowed||!(entry?.failed||entry?.busy||entry?.closed||conflict);
  $('saveCurrentDocumentButton').disabled=busy || !allowed;
  $('saveCurrentDocumentButton').hidden=!allowed;
  const guide=$('materials-chatgpt-guide');
  window.CoopChatGptEditGuide?.setVisible(guide,!busy&&allowed&&state.activeDocument==='MATERIALS'&&!(chapterMode()&&activeChapterLock().locked));
  $('documentTitle').readOnly=!allowed;
  if(chapterMode()) renderChapterEditState();
  else { $('documentEditor').contentEditable=allowed?'true':'false';$('documentEditor').setAttribute('aria-readonly',String(!allowed)); }
  for(const button of document.querySelectorAll('.rich-toolbar [data-command]'))button.disabled=busy||!allowed||(chapterMode()&&activeChapterLock().locked);
  for(const id of ['addChapterButton','moveChapterUpButton','moveChapterDownButton','deleteChapterButton','addBoardAnnexButton']) {
    if(!allowed||busy)$(id).disabled=true;
  }
  $('addChapterButton').disabled=busy||!allowed;
  $('addBoardAnnexButton').disabled=busy||!state.agendaLock||!['DRAFT','READY'].includes(state.current?.status);
  document.querySelectorAll('#boardAnnexLinks select,#boardAnnexLinks button').forEach(n=>
    n.disabled=busy||!boardAnnexLocationEditable()||n.dataset.edge==='true');
  renderBoardPublication();
  const conflictBox=$('documentEditConflict'),remote=$('documentEditRemote');
  conflictBox.hidden=!attention||!conflict;
  const remoteHtml=conflictBox.hidden?'':documentConflicts.get(key);
  if(remote.innerHTML!==remoteHtml)remote.innerHTML=remoteHtml;
  renderNotHeldState();
  renderPendingPdf();
  // Viewing, printing and existing File selection are independent of body editing.
}

async function refreshDocumentEditState(renewOnly=false) {
  if(!state.current || pendingSection('documents') || document.hidden || window.frameElement?.hidden)return;
  const owner=pdfActionOwner(),epoch=documentEditEpoch,active=state.activeDocument;
  if(renewOnly&&!Object.keys(DOC_LABEL).some(type=>MeetingPackageService.documentEdits.owned(owner,type))){
    if(document.body.hasAttribute('data-document-editing'))renderDocumentEditState();
    return;
  }
  if(guidedRoute()?.kind==='BOARD'&&['prepare','agenda'].includes(guidedStage())
    &&!Object.keys(DOC_LABEL).some(type=>MeetingPackageService.documentEdits.owned(owner,type)))return;
  const scope=JSON.stringify([owner.userId,owner.coopId,owner.packageId,owner.identity,epoch,active,renewOnly]);
  const current=()=>pdfActionStillCurrent(owner)&&epoch===documentEditEpoch&&active===state.activeDocument&&!document.hidden;
  if(documentEditRefresh){
    if(documentEditRefresh.scope===scope)return documentEditRefresh;
    const resume=()=>{if(current())return refreshDocumentEditState(renewOnly);};
    return documentEditRefresh.then(resume,resume);
  }
  const task=(async()=>{
    for(const type of Object.keys(DOC_LABEL)) {
      if(!current())break;
      const owns=MeetingPackageService.documentEdits.owned(owner,type);
      if(!owns&&(renewOnly||type!==state.activeDocument))continue;
      try{
        const data=await MeetingPackageService.documentEdits.manage(owner,type,owns?'renew':'status');
        if(current())documentEditStates.set(documentEditKey(type),data);
      }catch(error){if(error?.code!=='MEETING_EDIT_REQUEST_STALE'&&current()){
        blockMeetingPdfDenied(error,meetingPdfScope,{notify:false});documentEditStates.set(documentEditKey(type),{failed:true});
      }}
    }
    if(current())renderDocumentEditState();
  })().finally(()=>{if(documentEditRefresh===task)documentEditRefresh=null;});
  task.scope=scope;
  documentEditRefresh=task;return task;
}
async function beginDocumentEdit(force=false) {
  if(!state.current||!state.agendaLock)return;
  cancelMeetingPdfWarm();
  const owner=pdfActionOwner(),type=state.activeDocument,epoch=documentEditEpoch;
  if(needsScenarioStyle()||pendingPriorTitle())await loadPreviousScenarioStyle(owner);
  if(!pdfActionStillCurrent(owner)||type!==state.activeDocument||epoch!==documentEditEpoch)return;
  rememberActiveDocument();
  if(force && !(await window.CoopDialog.confirm('이 문서의 편집권을 가져올까요?')))return;
  if(!pdfActionStillCurrent(owner)||type!==state.activeDocument||epoch!==documentEditEpoch)return;
  const result=await MeetingPackageService.documentEdits.manage(owner,type,'acquire',force);
  if(!pdfActionStillCurrent(owner)||type!==state.activeDocument||epoch!==documentEditEpoch)return;
  documentEditStates.set(documentEditKey(type),result);
  if(result.owned){
    const current=state.documents.get(type),saved=documentSavedRows.get(type),remote=result.document;
    if(state.pendingDocuments.has(type)&&documentValue(saved)!==documentValue(remote)){
      documentConflicts.set(documentEditKey(type),sanitizeHtml(remote?.content_html||'<p>저장된 문서가 없습니다.</p>'));
      $('documentEditConflict').open=true;
    }else if(!state.pendingDocuments.has(type)&&remote){
      state.documents.set(type,remote);documentSavedRows.set(type,remote);renderActiveDocument();
    }else if(!state.pendingDocuments.has(type)&&!saved&&!remote&&isScenarioDocument(type)&&state.current?.meeting_type==='BOARD'){
      await loadPreviousScenarioStyle(owner);
      if(!pdfActionStillCurrent(owner)||type!==state.activeDocument||epoch!==documentEditEpoch)return;
      refreshAutoDrafts({render:false});renderActiveDocument();
    }
  }
  renderDocumentEditState();
}
async function keepDocumentDraft() {
  const owner=pdfActionOwner(),type=state.activeDocument,epoch=documentEditEpoch;
  if(!state.agendaLock||!documentConflicts.has(documentEditKey(type)))return;
  if(!(await window.CoopDialog.confirm('현재 작성한 초안으로 편집을 이어갈까요? 저장하면 확인한 최신 문서를 바꿉니다.')))return;
  if(!pdfActionStillCurrent(owner)||type!==state.activeDocument||epoch!==documentEditEpoch)return;
  if(!MeetingPackageService.documentEdits.owned(owner,type))throw new Error('편집권을 다시 확인해 주세요.');
  documentConflicts.delete(documentEditKey(type));renderDocumentEditState();
}
async function endDocumentEdit() {
  const owner=pdfActionOwner(),type=state.activeDocument;
  rememberActiveDocument();
  await MeetingPackageService.documentEdits.manage(owner,type,'release');
  if(pdfActionStillCurrent(owner)){documentEditStates.delete(documentEditKey(type));renderDocumentEditState();}
}
function freezeDocumentEditing() {
  meetingNotHeld.invalidate();
  if(!state.current)return;
  rememberActiveDocument();documentEditEpoch++;
  MeetingPackageService.documentEdits.freeze(pdfActionOwner());renderDocumentEditState();
}
function leaveMeetingAuthorization(){
  meetingEntryReady=false;
  invalidateMeetingPdfContext();
  invalidateNewPackagePreparation();
  invalidateMeetingDetailRead();
  cancelMeetingPickerRead();clearMeetingPickerRows();setMeetingPickerReadStatus();
  $('meetingPicker').hidden=true;
  cancelSectionRead();
  freezeDocumentEditing();
  pdfIdentityRevision++;
  concealMeetingEditor();
  documentConflicts.clear();
  documentEditStates.clear();
  documentSavedRows.clear();
  state.current=null;state.agendaLock=null;state.notHeld=null;state.sourceContext=null;
  state.agendas=[];state.auditChangeRequests=[];state.documents.clear();state.pdfAttachments=[];
  state.chapters=[];state.activeChapterId=null;state.inheritedChairStyle=null;
  previousStyleRead=null;previousStyleChecked='';priorTitleRead=null;priorTitle=null;
  state.packages=[];state.meetingHistory=[];state.officials=[];state.boardTerms=[];state.company={};
  meetingDefaultsRevision++;meetingDefaultsReady=meetingHistoryReady=false;
  meetingDefaultsPending=meetingHistoryPending=null;
  resetPacketDirty();state.auditDraftDirty=false;pendingPdfDrafts.clear();
  clearNewPackageDrafts();clearBoardAnnexDrafts();
  for(const id of ['documentEditor','chapterEditor','auditDraftEditor','agendaList','pdfAttachmentList','boardAnnexLinks'])$(id).replaceChildren();
  for(const id of ['documentTitle','chapterTitle','meetingTitle','meetingLocation','privateNotes','documentNotes','pdfAttachmentInput'])if($(id))$(id).value='';
}
function applySavedDocuments(owner,rows) {
  if(!pdfActionStillCurrent(owner))return;
  for(const row of rows||[]){
    const type=row.document_type,current=state.documents.get(type);
    documentSavedRows.set(type,row);
    if(documentValue(current)===documentValue(row)){
      state.documents.set(type,row);state.pendingDocuments.delete(type);
      if(type===state.activeDocument)state.documentDirty=false;
    }
  }
  if(rows?.some(row=>row.document_type==='MATERIALS'))syncSavedMeetingProgress();
  if(state.currentStep==='documents'&&rows?.some(row=>row.document_type===state.activeDocument))renderBoardAgendaState();
}

function syncSavedMeetingProgress(patch={}) {
  const flow=window.ErpBoardFlow, route=flow?.parse(location.href), snapshot=flow?.getSnapshot(), row=state.current;
  if(!route||route.id!==snapshot?.id||row?.id!==route.id||row.meeting_type!==route.kind||snapshot.coopId!==state.runtime?.coop_id)return;
  const materials=documentSavedRows.get('MATERIALS');
  const materialsSaved=materials ? !!materials.content_html?.trim() : snapshot.materialsSaved;
  const hasPlan=row.meeting_type!=='GENERAL_ASSEMBLY'||(materials ? /data-assembly-plan="[0-9a-f]+"/.test(materials.content_html||'') : snapshot.materialsReady);
  flow.adopt({...snapshot,title:row.title,date:row.meeting_date,start:row.start_time,end:row.end_time,
    location:row.location,status:row.status,materialsSaved,materialsReady:!!materialsSaved&&!!hasPlan&&['READY','FINAL'].includes(row.status),...patch});
}

async function reviewedMeetingAction(action) {
  if(!state.current||state.loading)return;
  return runAction(action);
}

let meetingDefaultsPending = null;
let meetingDefaultsReady = false;
let meetingHistoryPending = null;
let meetingHistoryReady = false;
let meetingDefaultsRevision = 0;
let meetingEntryPending = null, meetingEntryRevision = 0, meetingEntryReady = false;
let meetingPickerRead=null,meetingPickerResume=null,meetingPickerListReady=true;
let meetingEventsBound = false, meetingLifecycleBound = false;
let meetingDetailRead = null, meetingDetailRevision = 0, meetingDetailRetry = null;
let agendasLoaded = false, documentsSection = '', sectionRequest = null;

function pendingSection(step) {
  if (!state.current) return '';
  if (step==='agendas'&&!agendasLoaded) return 'agenda';
  const docSection='materials';
  if (step==='documents'&&documentsSection!=='full'&&documentsSection!==docSection) return docSection;
  return '';
}
function setSectionStatus(message='', retry=false){
  $('meetingSectionStatus').hidden=!message;
  $('meetingSectionMessage').textContent=message;
  $('retryMeetingSection').hidden=!retry;
}
function cancelSectionRead(){
  cancelPriorBoardRead();
  const request=sectionRequest;sectionRequest=null;request?.controller.abort();
}
function acceptDocumentSections(data,section){
  documentsSection=section;
  for(const row of data.documents||[]){
    documentSavedRows.set(row.document_type,row);
    state.documents.set(row.document_type,row);
  }
  if(section!=='scenario'){
    const next=data.pdfAttachments||[];
    if(pdfManifestKey(next)!==pdfManifestKey(state.pdfAttachments))invalidateMeetingPdfContext();
    state.pdfAttachments=next;
    state.notHeld=data.notHeld||null;
    $('meetingCarryoverIssue').hidden=true;
  }
  if(state.current?.meeting_type==='BOARD'){
    const source=boardScenarioSelection(documentSavedRows).row;
    state.inheritedChairStyle=source?reusableChairStyle(source.content_html,state.current):null;
  }
}
async function retryMeetingCarryover(){
  const owner=pdfActionOwner(),button=$('retryMeetingCarryover');
  if(button.disabled||!owner.packageId||!meetingEntryReady)return;
  const prior=state.notHeld;
  button.disabled=true;
  try{
    const {data,error}=await MeetingPackageService.notHeld('state',owner);
    if(!pdfActionStillCurrent(owner)||error||!data||state.notHeld!==prior||$('meetingCarryoverIssue').hidden)return;
    state.notHeld=data;
    $('meetingCarryoverIssue').hidden=true;
    renderNotHeldState();
    const target=$('notHeldCarryoverChip').hidden?$('editorTitle'):$('notHeldCarryoverLabel');
    target?.focus({preventScroll:true});
  }finally{if(pdfActionStillCurrent(owner))button.disabled=false;}
}
function loadMeetingSection(step,section){
  const id=state.current?.id,owner=meetingDetailOwner();
  if(!id||!section||sectionRequest?.step===step)return;
  cancelSectionRead();
  const request={step,controller:new AbortController()};sectionRequest=request;
  const current=()=>sectionRequest===request&&state.current?.id===id&&owner===meetingDetailOwner()
    &&state.currentStep===step&&!document.hidden&&!window.frameElement?.hidden;
  const label=section==='agenda'?'안건을':'회의자료를';
  setSectionStatus(label+' 불러오는 중…');
  // The workspace may call this while restoring a parked frame. Wait until
  // the approved target is actually visible before starting its requests.
  void boundedMeetingRead(async()=>{
    if(!current())return;
    if(section==='agenda')assemblyInbox.read(state.current);
    const includeAgendas=!agendasLoaded;
    const {data,error}=await MeetingPackageService.getPackageSections(id,{section,includeAgendas,
      scenarioKind:state.current?.meeting_type,signal:request.controller.signal});
    if(!current())return;
    if(error||!data)throw error||Error('회의 항목 조회 실패');
    if(includeAgendas){state.agendas=agendaTypes(data.agendas,state.current.assembly_booklet_data);agendasLoaded=true;renderAgendaList();checkpointAgendas();}
    if(section!=='agenda')acceptDocumentSections(data,section);
    switchStep(step);
  }).catch(error=>{
    if(current())blockMeetingPdfDenied(error,meetingPdfScope,{notify:false});
    if(current())setSectionStatus(label+' 불러오지 못했어요.',true);
    request.controller.abort();
  }).finally(()=>{if(sectionRequest===request)sectionRequest=null;});
}

function meetingDetailOwner() {
  return JSON.stringify([state.session?.user?.id,state.runtime?.coop_id,pdfIdentityRevision]);
}
function setMeetingDetailStatus(message = '', retry = null) {
  meetingDetailRetry = retry;
  $('meetingDetailStatus').hidden = !message;
  $('meetingDetailMessage').textContent = message;
  $('retryMeetingDetail').hidden = !retry;
  $('retryMeetingDetail').disabled = !retry || !meetingEntryReady || state.loading;
}
function invalidateMeetingDetailRead() {
  meetingDetailRevision++;
  meetingDetailRead?.cancel();
  setMeetingDetailStatus();
}

function boundedMeetingRead(work) {
  let timer;
  return Promise.race([Promise.resolve().then(work), new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      const error = new Error('조회 시간이 길어지고 있습니다. 다시 시도해 주세요.');
      error.code = 'MEETING_READ_TIMEOUT'; reject(error);
    }, 15000);
  })]).finally(() => window.clearTimeout(timer));
}

function setMeetingEntryStatus(message = '', retry = false) {
  $('meetingEntryStatus').hidden = !message;
  $('meetingEntryMessage').textContent = message;
  $('retryMeetingEntry').hidden = !retry;
  $('retryMeetingEntry').disabled = !retry;
  $('newPackageButton').disabled = !meetingEntryReady || state.loading;
}
const newPackageDrafts = new Map();
let newPackageDraftOwner = '', newPackageDraftKey = '', newPackageDraftBaseline = '';
let newPackageDialogRevision = 0;
let newPackagePreparation = null;

function invalidateNewPackagePreparation() {
  const request = newPackagePreparation;
  if (!request) return;
  newPackagePreparation = null;
  newPackageDialogRevision++;
  // Only a cancelled New read is invalidated; drafts and business writes stay intact.
  meetingDefaultsRevision++;
  meetingDefaultsReady = false; meetingHistoryReady = false;
  meetingDefaultsPending = null; meetingHistoryPending = null;
  request.cancel();
}

function newPackageOwnerKey() {
  return state.session?.user?.id && state.runtime?.coop_id
    ? JSON.stringify([state.session.user.id, state.runtime.coop_id, pdfIdentityRevision]) : '';
}
function newPackageValues() {
  return JSON.stringify([$('newMeetingNumber').value, $('newMeetingTitle').value]);
}
function rememberNewPackageDraft() {
  if (!newPackageDraftKey || !newPackageDraftOwner || newPackageDraftOwner !== newPackageOwnerKey()) return;
  const values = newPackageValues();
  if (values === newPackageDraftBaseline) newPackageDrafts.delete(newPackageDraftKey);
  else newPackageDrafts.set(newPackageDraftKey, {values, baseline:newPackageDraftBaseline});
  syncNewPackageDraftUi();
}
function hasUnsavedNewPackageDraft() {
  if (!newPackageDraftOwner || newPackageDraftOwner !== newPackageOwnerKey()) return false;
  return newPackageDrafts.size > 0 || (!!newPackageDraftKey && newPackageValues() !== newPackageDraftBaseline);
}
function syncNewPackageDraftUi() {
  const dirty = !!newPackageDraftKey && newPackageValues() !== newPackageDraftBaseline;
  $('discardNewPackage').disabled = !dirty || state.loading;
  $('newPackageDraftStatus').textContent = dirty ? '작성 중' : '';
}
function activateNewPackageDraft() {
  rememberNewPackageDraft();
  const owner = newPackageOwnerKey();
  if (owner !== newPackageDraftOwner) {
    newPackageDrafts.clear(); newPackageDraftOwner = owner;
  }
  newPackageDraftKey = JSON.stringify([$('newMeetingType').value, $('newMeetingType').value === 'GENERAL_ASSEMBLY' ? $('newAssemblyKind').value : '']);
  $('newAssemblyKindField').hidden = $('newMeetingType').value !== 'GENERAL_ASSEMBLY';
  const draft = newPackageDrafts.get(newPackageDraftKey);
  if (draft) {
    const [number, title] = JSON.parse(draft.values);
    $('newMeetingNumber').value = number; $('newMeetingTitle').value = title;
    newPackageDraftBaseline = draft.baseline;
  } else {
    fillNewPackageSuggestion(); newPackageDraftBaseline = newPackageValues();
    window.ErpWorkspaceResume?.checkpoint($('newPackageModal'));
  }
  syncNewPackageDraftUi();
}
function closeNewPackage() {
  rememberNewPackageDraft(); newPackageDialogRevision++;
  $('newPackageModal').classList.remove('show');
  if (!window.frameElement?.hidden) $('newPackageButton').focus({preventScroll:true});
}
function clearNewPackageDrafts() {
  newPackageDialogRevision++; newPackageDrafts.clear();
  newPackageDraftOwner = ''; newPackageDraftKey = ''; newPackageDraftBaseline = '';
  $('newPackageModal').classList.remove('show');
  $('newMeetingTitle').value = ''; $('newMeetingNumber').value = '';
}
async function discardNewPackageDraft() {
  if (state.loading || !newPackageDraftKey) return;
  const owner = newPackageOwnerKey(), key = newPackageDraftKey, values = newPackageValues(), revision = newPackageDialogRevision;
  let host = window;
  try {
    while (host.parent !== host && host.parent.location.origin === host.location.origin && host.parent.CoopDialog) host = host.parent;
  } catch (_) { /* Use the current permitted dialog host. */ }
  if (host.CoopDialog?.hasPending?.()) return;
  const choice = window.CoopDialog.confirm('이 초안을 버릴까요?');
  const dialog = host.document.querySelector('dialog.coop-dialog[open]');
  const keepFocus = event => {
    if (event.key !== 'Tab' || !dialog?.open || event.defaultPrevented || event.isComposing
      || event.ctrlKey || event.altKey || event.metaKey) return;
    const controls = [...dialog.querySelectorAll('button,input,a[href],[tabindex]')]
      .filter(node => !node.disabled && node.tabIndex >= 0 && !node.hidden && node.getClientRects().length);
    if (!controls.length) return;
    const index = controls.indexOf(host.document.activeElement);
    const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
    event.preventDefault(); event.stopImmediatePropagation();
    controls[next].focus();
  };
  dialog?.addEventListener('keydown', keepFocus, true);
  let confirmed;
  try { confirmed = await choice; }
  finally { dialog?.removeEventListener('keydown', keepFocus, true); }
  if (!confirmed) return;
  if (!owner || owner !== newPackageOwnerKey() || key !== newPackageDraftKey || values !== newPackageValues()
    || revision !== newPackageDialogRevision || state.loading || window.frameElement?.hidden || !$('newPackageModal').classList.contains('show')) return;
  const previousFocus = document.activeElement;
  const resumeInput = previousFocus === $('discardNewPackage') || previousFocus === document.body || previousFocus === document.documentElement;
  newPackageDrafts.delete(key); fillNewPackageSuggestion(); newPackageDraftBaseline = newPackageValues();
  window.ErpWorkspaceResume?.checkpoint($('newPackageModal')); syncNewPackageDraftUi();
  if (resumeInput && !host.document.querySelector('dialog[open]')) $('newMeetingType').focus();
}

function meetingDefaultsStillCurrent(owner) {
  return state.session?.user?.id === owner.userId && state.runtime?.coop_id === owner.coopId
    && pdfIdentityRevision === owner.identity && meetingDefaultsRevision === owner.revision && !window.frameElement?.hidden;
}

async function ensureMeetingDefaults({ history = false } = {}) {
  const owner = { userId:state.session?.user?.id, coopId:state.runtime?.coop_id,
    identity:pdfIdentityRevision, revision:meetingDefaultsRevision };
  if (!meetingDefaultsReady && !meetingDefaultsPending) {
    const request = (async () => {
      const [terms, company] = await boundedMeetingRead(() => Promise.all([
        supabase.rpc('meeting_workspace_officer_terms'), MinutesService.getCompanyInfo()
      ]));
      if (company.error) throw company.error;
      if (terms.error || !Array.isArray(terms.data)) throw terms.error || new Error('임원 명단을 불러오지 못했습니다.');
      if (!meetingDefaultsStillCurrent(owner)) throw new Error('현재 회의 화면에서 다시 불러와 주세요.');
      state.boardTerms = terms.data;
      state.officials = terms.data.filter(o=>o.status==='active');
      state.company = company.data || {};
      meetingDefaultsReady = true;
    })();
    meetingDefaultsPending = request;
    request.finally(() => { if (meetingDefaultsPending === request) meetingDefaultsPending = null; }).catch(() => {});
  }
  if (history && !meetingHistoryReady && !meetingHistoryPending) {
    const request = (async () => {
      const result = await boundedMeetingRead(() => MeetingPackageService.listMeetingHistory());
      if (result.error) throw result.error;
      if (!meetingDefaultsStillCurrent(owner)) throw new Error('현재 회의 화면에서 다시 불러와 주세요.');
      state.meetingHistory = result.data || [];
      meetingHistoryReady = true;
    })();
    meetingHistoryPending = request;
    request.finally(() => { if (meetingHistoryPending === request) meetingHistoryPending = null; }).catch(() => {});
  }
  await Promise.all([meetingDefaultsPending, history ? meetingHistoryPending : null]);
  if (!meetingDefaultsStillCurrent(owner)) throw new Error('현재 회의 화면에서 다시 불러와 주세요.');
}

async function openNewPackage() {
  const revision = ++newPackageDialogRevision;
  const owner = newPackageOwnerKey();
  let cancel;
  const cancelled = new Promise(resolve => { cancel = () => resolve(false); });
  const request = {cancel};
  newPackagePreparation = request;
  const current = () => newPackagePreparation === request && revision === newPackageDialogRevision
    && owner === newPackageOwnerKey() && !document.hidden && !window.frameElement?.hidden;
  try {
    const prepared = await Promise.race([ensureMeetingDefaults({history:true}).then(() => true), cancelled]);
    if (!prepared || !current()) return;
    activateNewPackageDraft();
    const modal = $('newPackageModal'), wasOpen = modal.classList.contains('show');
    modal.classList.add('show');
    if (!wasOpen) $('newMeetingType').focus();
  } catch (error) {
    if (current()) throw error;
  } finally {
    if (newPackagePreparation === request) newPackagePreparation = null;
  }
}

function numberFromMoney(value) {
  const text = ERPNumberInput.raw(value) ?? '';
  return /^\d*$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : NaN;
}

function displayMoney(value) {
  return ERPNumberInput.format(value);
}

function checkBookletMoney() {
  if ($('meetingType').value !== 'GENERAL_ASSEMBLY' || $('assemblyKind').value === 'EXTRAORDINARY') return;
  const bad = [...document.querySelectorAll('.budget-amount, #borrowingLimit')].find(input =>
    !Number.isFinite(numberFromMoney(input.value)) || !input.validity.valid);
  if (bad) {
    bad.reportValidity();
    throw new Error('예산과 차입금은 0 이상의 정수로 입력하세요.');
  }
}

function defaultAssemblyBookletData() {
  return {
    business_report_intro: '', business_report_highlights: '',
    business_plan_goal: '', business_plan_details: '',
    income_budget: [], expense_budget: [], borrowing_limit: 0,
    borrowing_rule: '', borrowing_purpose: '', other_agenda_text: ''
  };
}
function normalizedAssemblyBookletData(row = state.current) {
  const raw = row?.assembly_booklet_data;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).length) {
    return defaultAssemblyBookletData(row);
  }
  const defaults = defaultAssemblyBookletData(row);
  return {
    ...defaults,
    ...raw,
    income_budget: Array.isArray(raw.income_budget) ? raw.income_budget : defaults.income_budget,
    expense_budget: Array.isArray(raw.expense_budget) ? raw.expense_budget : defaults.expense_budget
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function sanitizeHtml(value) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${String(value || '')}</div>`, 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,form,input,button,textarea,select,link,meta,base').forEach(node => node.remove());
  doc.querySelectorAll('*').forEach(node => {
    [...node.attributes].forEach(attr => {
      const name = attr.name.toLowerCase();
      const attrValue = String(attr.value || '').trim().toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' || ((name === 'href' || name === 'src') && attrValue.startsWith('javascript:'))) {
        node.removeAttribute(attr.name);
      }
    });
  });
  return doc.body.firstElementChild?.innerHTML || '';
}

function stripEphemeralSignaturePreviewUrls(value) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${String(value || '')}</div>`, 'text/html');
  doc.querySelectorAll('[data-signature-preview-path] img').forEach((image) => image.remove());
  doc.querySelectorAll('[data-signature-preview-path]').forEach((slot) => slot.classList.remove('is-loaded'));
  return doc.body.firstElementChild?.innerHTML || '';
}

function validSignaturePreviewPath(value) {
  const path = String(value || '').trim();
  return /^[0-9a-f-]{36}\/\d+\/[0-9a-f-]{36}\.png$/i.test(path) ? path : '';
}

async function hydrateSignaturePreviews(root, expiresIn = 900, signal) {
  if (!root?.querySelectorAll) return;
  const slots = [...root.querySelectorAll('[data-signature-preview-path]')];
  await Promise.all(slots.map(async (slot) => {
    const path = validSignaturePreviewPath(slot.dataset.signaturePreviewPath);
    if (!path || slot.querySelector('img')) return;
    const { data, error } = await MinutesService.createSignedUrl(SIGNATURE_PREVIEW_BUCKET, path, expiresIn);
    signal?.throwIfAborted();
    if (error || !data?.signedUrl) return;
    const image = document.createElement('img');
    image.src = data.signedUrl;
    image.alt = '전자서명 열람본';
    image.draggable = false;
    slot.prepend(image);
    slot.classList.add('is-loaded');
  }));
}

async function renderPrintAttachment(render, url, attempt, report) {
  attempt.check();
  const file = new AbortController();
  const stop = () => file.abort(attempt.signal.reason);
  const timeout = () => file.abort(Object.assign(Error('PDF_PRINT_TIMEOUT'),{code:'ERP_READ_TIMEOUT'}));
  let idle, renderLimit, onStop;
  const stopped=new Promise((_,reject)=>{
    onStop=()=>reject(file.signal.reason);
    file.signal.addEventListener('abort',onStop,{once:true});
  });
  const watchProgress=()=>{
    attempt.check();file.signal.throwIfAborted();
    clearTimeout(idle);idle=setTimeout(timeout,10_000);
  };
  attempt.signal.addEventListener('abort',stop,{once:true});
  try {
    watchProgress();
    const task=Promise.resolve().then(()=>render(url,{
      output:'blob',
      signal:file.signal,
      onDownloadProgress:bytes=>{watchProgress();report.download(bytes);},
      onDownloadComplete:()=>{
        // There is no total transfer deadline while bytes are still arriving.
        watchProgress();renderLimit=setTimeout(timeout,120_000);report.render();
      },
      onProgress:(page,total)=>{watchProgress();report.page(page,total);}
    }));
    return await Promise.race([task,stopped]);
  } finally {
    clearTimeout(idle);clearTimeout(renderLimit);
    attempt.signal.removeEventListener('abort',stop);
    file.signal.removeEventListener('abort',onStop);
  }
}

function retryablePrintAttachment(error) {
  const status=Number(error?.statusCode??error?.status);
  return status===408||status===429||(status>=500&&status<600)
    ||['ERP_READ_TIMEOUT','PDF_DOWNLOAD_INTERRUPTED'].includes(error?.code)
    ||['StorageUnknownError','TypeError','NetworkError'].includes(error?.name);
}

async function prepareMeetingPdfPages(rows,attempt) {
  attempt.check();
  const ready=attempt.preparedAttachments;
  const unique=new Map(rows.map(row=>[pdfAttachmentKey(row),row]));
  const pending=[...unique].filter(([key])=>{
    if(ready.has(key))return false;
    const pages=readMeetingPdfPages(key);
    if(!pages)return true;
    ready.set(key,pages);return false;
  });
  if(!pending.length)return;
  attempt.check();
  attempt.stage('별첨 PDF 도구');
  const received=new Map(),pageCounts=new Map(),phases=new Map();
  let cursor=0,failure=null,lastNotice=-Infinity;
  const report=(force=false)=>{
    const now=performance.now();
    if(!force&&now-lastNotice<250)return;
    lastNotice=now;
    const finished=[...unique.keys()].filter(key=>ready.has(key)).length;
    const bytes=[...received.values()].reduce((sum,n)=>sum+n,0);
    const active=[...phases.values()],converting=active.includes('페이지 변환');
    const pages=[...unique].reduce((sum,[key])=>sum+(ready.get(key)?.length||pageCounts.get(key)?.now||0),0);
    const total=[...unique].reduce((sum,[key,row])=>sum+(ready.get(key)?.length||pageCounts.get(key)?.total||Number(row.page_count||0)),0);
    const details=[active.includes('주소 확인')?'주소 확인 중':null,
      active.includes('내려받기')?(bytes?`다운로드 ${formatFileSize(bytes)} 받음`:'내려받는 중'):null,
      converting?(total?`페이지 변환 ${pages}/${total}쪽`:'페이지 변환 중'):null].filter(Boolean);
    attempt.stage('별첨 PDF 준비',`별첨 PDF ${finished}/${unique.size}개 준비 중…${details.length?' · '+details.join(' · '):''}`);
  };
  const signing=attempt.read(signal=>MeetingPackageService.createPdfAttachmentSignedUrls(pending.map(([,row])=>row.storage_path),1800,{signal}),PDF_SIGN_TIMEOUT)
    .then(result=>{
      attempt.check();
      if(result.error){blockMeetingPdfDenied(result.error,attempt.pdfScope);throw result.error;}
      return result;
    },error=>{blockMeetingPdfDenied(error,attempt.pdfScope);throw error;});
  attempt.stage('별첨 PDF 주소 확인',`별첨 PDF ${ready.size}/${unique.size}개 준비 중… · 주소 확인 중`);
  const [{renderPdfUrlToImages},{data,remaining}]=await Promise.all([getPdfRenderer(attempt.signal),signing]);
  attempt.check();
  const missing=new Set(remaining),fallbacks=new Map();
  function address(path){
    if(data.has(path))return data.get(path);
    if(!missing.has(path))throw Error('MEETING_PRINT_PDF_UNAVAILABLE');
    if(!fallbacks.has(path))fallbacks.set(path,attempt.read(async signal=>{
      const {data:found,error}=await MeetingPackageService.createPdfAttachmentSignedUrl(path,1800,{signal});
      if(error||!found?.signedUrl)throw error||Error('MEETING_PRINT_PDF_UNAVAILABLE');
      return found.signedUrl;
    },PDF_SIGN_TIMEOUT));
    return fallbacks.get(path);
  }
  const worker=async()=>{
    while(cursor<pending.length){
      attempt.check();
      const index=cursor++,[key,attachment]=pending[index];
      const label=`「${attachment.title||'첨부 PDF'}」`;
      try{
        phases.set(key,'주소 확인');report();
        const url=await address(attachment.storage_path);
        const prepare=()=>{
          phases.set(key,'내려받기');received.delete(key);pageCounts.delete(key);report();
          return renderPrintAttachment(renderPdfUrlToImages,url,attempt,{
            download(bytes){received.set(key,(received.get(key)||0)+bytes);report();},
            render(){phases.set(key,'페이지 변환');report(true);},
            page(now,total){pageCounts.set(key,{now,total});report();}
          });
        };
        let images;
        try{images=await prepare();}
        catch(error){
          attempt.check();
          if(meetingPdfAccessDenied(error)||attempt.retriedAttachments.has(key)||!retryablePrintAttachment(error))throw error;
          attempt.retriedAttachments.add(key);
          images=await prepare();
        }
        attempt.check();
        ready.set(key,images);cacheMeetingPdfPages(key,images);phases.delete(key);report(true);
      }catch(error){
        if(blockMeetingPdfDenied(error,attempt.pdfScope))throw error;
        attempt.check();
        if(!failure||index<failure.index)failure={index,error,stage:`${label} ${phases.get(key)||'준비'}`};
        phases.delete(key);
      }
    }
  };
  // Fetch/render in parallel; only the final insertion below changes DOM order.
  await Promise.all(Array.from({length:Math.min(3,pending.length)},worker));
  if(failure){attempt.stage(failure.stage);throw failure.error;}
}

function canWarmMeetingPdf(){
  return meetingEntryReady&&state.current?.id&&state.currentStep==='documents'&&state.activeDocument==='MATERIALS'
    &&!state.loading&&!meetingPrintJob&&!document.hidden&&!window.frameElement?.hidden&&window.innerWidth>=992&&!navigator.connection?.saveData
    &&!pendingSection('documents')&&!hasUnsavedPacketChanges()&&!MeetingPackageService.documentEdits.owned(pdfActionOwner(),'MATERIALS')
    &&deniedPdfOwnerKey!==pdfOwnerKey(pdfActionOwner())&&!!activeDocumentRow('MATERIALS')?.content_html;
}

function scheduleMeetingPdfWarm(){
  if(meetingPdfIdle||meetingPdfWarm||!canWarmMeetingPdf())return;
  const rows=state.pdfAttachments.slice();
  if(!rows.length||rows.some(row=>!(Number(row.file_size)>0))||rows.reduce((sum,row)=>sum+Number(row.file_size),0)>PDF_WARM_BYTES)return;
  const keys=rows.map(pdfAttachmentKey),owner=pdfActionOwner(),tag=JSON.stringify([pdfOwnerKey(owner),keys]);
  if(tag===lastPdfWarmKey||keys.every(key=>meetingPdfPageCache.has(key)))return;
  const task={timer:null,callback:null};meetingPdfIdle=task;
  const start=()=>{
    if(meetingPdfIdle!==task)return;
    meetingPdfIdle=null;
    if(!canWarmMeetingPdf()||!pdfActionStillCurrent(owner)||JSON.stringify(state.pdfAttachments.map(pdfAttachmentKey))!==JSON.stringify(keys))return;
    const scope=activeMeetingPdfScope(owner),controller=new AbortController();
    const warm={scope,controller,keys:new Set(keys),ready:new Map(),retried:new Set(),joined:null,notice:null,promise:null};
    meetingPdfWarm=warm;lastPdfWarmKey=tag;
    const check=()=>checkMeetingPdfScope(scope,controller.signal);
    const attempt={pdfScope:scope,signal:controller.signal,check,preparedAttachments:warm.ready,retriedAttachments:warm.retried,
      stage(...args){check();warm.notice=args;warm.joined?.stage(...args);},
      async read(work,timeoutMs){check();const result=await window.ERPReadDeadline.run(work,{signal:controller.signal,timeoutMs});check();return result;}
    };
    warm.promise=prepareMeetingPdfPages(rows,attempt).then(()=>null,error=>error).finally(()=>{
      if(meetingPdfWarm===warm)meetingPdfWarm=null;
      if(!controller.signal.aborted)controller.abort(pdfAbort());
    });
  };
  // Start only after the current document has painted. Do not force work into
  // a busy idle callback, and keep the fallback for browsers without it.
  task.timer=setTimeout(()=>{if(meetingPdfIdle===task){
    if(window.requestIdleCallback)task.callback=window.requestIdleCallback(start);else start();
  }},1500);
}

async function reuseMeetingPdfWarm(rows,attempt){
  const warm=meetingPdfWarm;
  if(!warm||warm.scope!==attempt.pdfScope||!rows.every(row=>warm.keys.has(pdfAttachmentKey(row)))){
    if(warm)cancelMeetingPdfWarm();
    return false;
  }
  warm.joined=attempt;
  const abort=()=>warm.controller.abort(pdfAbort());
  attempt.signal.addEventListener('abort',abort,{once:true});
  try{
    if(warm.notice)attempt.stage(...warm.notice);
    const failure=await waitMeetingPdf(warm.promise,attempt.signal);
    attempt.check();
    for(const row of rows){
      const key=pdfAttachmentKey(row),images=warm.ready.get(key);
      if(images)attempt.preparedAttachments.set(key,images);
      if(warm.retried.has(key))attempt.retriedAttachments.add(key);
    }
    if(rows.every(row=>attempt.preparedAttachments.has(pdfAttachmentKey(row))))return true;
    if(failure&&failure.name!=='AbortError')throw failure;
    return false;
  }finally{warm.joined=null;attempt.signal.removeEventListener('abort',abort);}
}

async function injectPdfAttachmentPages(wrapper, rows, {board,agendas,attempt}) {
  const ready=attempt.preparedAttachments, retried=attempt.retriedAttachments;
  if(board){
    syncBoardPdfMarkers(wrapper,rows,agendas);
    orderMeetingAnnexes(wrapper,agendas);
  }
  if(!rows.length){ready.clear();retried.clear();return;}
  if(rows.some(row=>row.inherited)&&!board&&!wrapper.querySelector('[data-chapter-id="carryover-appendix"]')){
    const appendix=document.createElement('section');appendix.dataset.chapterId='carryover-appendix';appendix.innerHTML='<h2>이전 회의 첨부 자료</h2>';wrapper.append(appendix);
  }
  const markers=new Map();
  if(board)for(const node of wrapper.querySelectorAll('.board-pdf-annex')){
    if(!markers.has(node.dataset.boardPdfId))markers.set(node.dataset.boardPdfId,node);
  }
  let fallback=null;
  const plan=rows.map(attachment=>{
    const chapterId=String(attachment.insert_after_chapter_id||'');
    const anchor=board?null:wrapper.querySelector(`[data-chapter-id="${CSS.escape(chapterId)}"]`);
    if(!anchor&&!board&&!fallback){
      // A newer attachment can point to a section not yet in this local
      // draft. Keep the edit intact; place those pages before the back cover.
      fallback=document.createElement('span');fallback.hidden=true;
      const end=wrapper.querySelector('.chapter-rear-blank,.chapter-back');
      if(end)end.before(fallback);else wrapper.append(fallback);
    }
    const key=pdfAttachmentKey(attachment);
    return {attachment,chapterId:anchor?chapterId:null,anchor:anchor||fallback,marker:markers.get(attachment.id),key};
  });
  const keys=new Set(plan.map(item=>item.key));
  for(const key of ready.keys())if(!keys.has(key))ready.delete(key);
  for(const key of retried)if(!keys.has(key))retried.delete(key);
  if(!plan.length)return;

  const printable=plan.map(item=>item.attachment);
  if(!await reuseMeetingPdfWarm(printable,attempt))await prepareMeetingPdfPages(printable,attempt);

  const insertionPoints=new Map();
  for(const {attachment,chapterId,anchor,marker,key} of plan){
    attempt.check();
    const liveMarker=marker?.parentElement?marker:null;
    let insertionPoint=liveMarker||(board?null:insertionPoints.get(chapterId)||anchor);
    const images=ready.get(key);
    if(!images?.length)throw Error('MEETING_PRINT_PDF_UNAVAILABLE');
    images.forEach((image,index)=>{
      const section=document.createElement('section');
      section.className='meeting-chapter chapter-pdf-attachment';
      section.dataset.pdfAttachmentId=attachment.id;section.dataset.pdfPage=String(index+1);
      const pageImage=document.createElement('img');
      pageImage.src=attempt.createUrl(image.blob);
      pageImage.dataset.pdfWidth=String(image.width);pageImage.dataset.pdfHeight=String(image.height);
      pageImage.alt=`${attachment.title} ${index+1}쪽`;pageImage.className='pdf-attachment-page-image';
      section.append(pageImage);
      if(insertionPoint)insertionPoint.insertAdjacentElement('afterend',section);else wrapper.append(section);
      insertionPoint=section;
    });
    if(liveMarker)liveMarker.remove();else insertionPoints.set(chapterId,insertionPoint);
  }
  fallback?.remove();
}

function createBindingBlank(position, index) {
  const section = document.createElement('section');
  section.className = `meeting-chapter chapter-book-blank chapter-${position}-blank`;
  section.dataset.chapterId = `${position}-blank-${index}`;
  section.dataset.chapterTitle = `${position === 'front' ? '표지 뒤' : '뒷표지 앞'} 여백 ${index}`;
  section.innerHTML = `<div class="assembly-book-blank" aria-label="${escapeHtml(section.dataset.chapterTitle)}"></div>`;
  return section;
}

function normalizeBindingSkeleton(wrapper) {
  const cover = wrapper.querySelector('.chapter-cover');
  const back = wrapper.querySelector('.chapter-back');
  if (!cover || !back) return false;
  wrapper.querySelectorAll('.chapter-inside-cover,.chapter-book-blank').forEach((node) => node.remove());
  let frontAnchor = cover;
  for (let index = 1; index <= 3; index += 1) {
    const blank = createBindingBlank('front', index);
    frontAnchor.insertAdjacentElement('afterend', blank);
    frontAnchor = blank;
  }
  for (let index = 1; index <= 2; index += 1) {
    back.insertAdjacentElement('beforebegin', createBindingBlank('rear', index));
  }
  return true;
}

function ensureEvenPhysicalPageCount(wrapper) {
  const back = wrapper.querySelector('.chapter-back');
  if (!back) return;
  wrapper.querySelectorAll('.chapter-rear-blank[data-parity-blank="true"]').forEach((node) => node.remove());
  const embeddedExtraPages = [...wrapper.querySelectorAll('[data-book-page-count]')]
    .reduce((total, node) => total + Math.max(0, Number(node.dataset.bookPageCount || 1) - 1), 0);
  const physicalPages = wrapper.querySelectorAll('.meeting-chapter').length + embeddedExtraPages;
  if (physicalPages % 2 === 1) {
    const blank = createBindingBlank('rear', 3);
    blank.dataset.parityBlank = 'true';
    back.insertAdjacentElement('beforebegin', blank);
  }
}

async function preparePrintableHtml(value, attachments, options) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = sanitizeHtml(stripEphemeralSignaturePreviewUrls(value));
  const bookMode = normalizeBindingSkeleton(wrapper);
  if(wrapper.querySelector('[data-signature-preview-path]')) {
    options.attempt.stage('서명 이미지 준비');
    await options.attempt.read(signal => hydrateSignaturePreviews(wrapper,1800,signal));
  }
  if(options.board){
    options={...options,agendas:boardPrintAgendas(wrapper,options.agendas)};
  }
  await injectPdfAttachmentPages(wrapper, attachments, options);
  if (bookMode) ensureEvenPhysicalPageCount(wrapper);
  return wrapper.innerHTML;
}

function formatDate(value) {
  const raw = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return raw || '-';
  return `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일`;
}

function formatDateTimeShort(row) {
  if (!row?.meeting_date) return '일정 미정';
  const time = row.start_time ? ` ${String(row.start_time).slice(0, 5)}` : '';
  return `${formatDate(row.meeting_date)}${time}`;
}

function meetingSequence(row) {
  const text = `${row?.meeting_number || ''} ${row?.title || ''}`;
  const numbered = text.match(/제\s*(\d+)\s*차/);
  if (numbered) return Number(numbered[1]);
  const yearRound = text.match(/(?:19|20)\d{2}\s*[-년]\s*(\d+)\s*회/);
  return yearRound ? Number(yearRound[1]) : null;
}

function meetingTypeOf(row) {
  if (row?.meeting_type) return row.meeting_type;
  const text = String(row?.title || '');
  if (text.includes('총회')) return 'GENERAL_ASSEMBLY';
  if (text.includes('이사회')) return 'BOARD';
  return null;
}

function assemblyKindOf(row) {
  if (row?.meeting_type !== 'GENERAL_ASSEMBLY' && meetingTypeOf(row) !== 'GENERAL_ASSEMBLY') return null;
  if (row?.assembly_kind === 'EXTRAORDINARY') return 'EXTRAORDINARY';
  return String(row?.title || '').includes('임시') ? 'EXTRAORDINARY' : 'REGULAR';
}

function suggestedMeeting(type, assemblyKind = 'REGULAR') {
  const year = meetingCalendarYear();
  const previous = [...state.packages, ...state.meetingHistory]
    .filter(row => meetingTypeOf(row) === type && meetingCalendarYear(row, true) === year)
    .filter(row => type !== 'GENERAL_ASSEMBLY' || assemblyKindOf(row) === assemblyKind)
    .map(meetingSequence)
    .filter(value => Number.isInteger(value) && value > 0);
  const sequence = (previous.length ? Math.max(...previous) : 0) + 1;
  const name=type==='GENERAL_ASSEMBLY'?(assemblyKind==='EXTRAORDINARY'?'임시':'정기')+(currentTypeOfficials(type).length?' 대의원총회':'총회'):'이사회';
  return {
    meetingNumber: `${year}-${sequence}회`,
    title: `${year}년 제${sequence}차 ${name}`
  };
}

function fillNewPackageSuggestion() {
  const assembly = $('newMeetingType').value === 'GENERAL_ASSEMBLY';
  $('newAssemblyKindField').hidden = !assembly;
  const suggestion = suggestedMeeting($('newMeetingType').value, $('newAssemblyKind').value);
  $('newMeetingNumber').value = suggestion.meetingNumber;
  $('newMeetingTitle').value = suggestion.title;
}

function showToast(message, duration = 2200) {
  const toast = $('toast');
  toast.textContent = String(message || '');
  toast.classList.add('show');
  window.setTimeout(() => toast.classList.remove('show'), duration);
}

function setBusy(value) {
  if(value)cancelPriorBoardRead();
  state.loading = value;
  if (value) window.clearTimeout(state.autoDraftTimer);
  $('editorBody').inert = value;
  document.querySelectorAll('button').forEach(button => {
    if (button.dataset.allowWhileBusy === 'true') return;
    button.disabled = value;
  });
  if (!value) {
    if(state.current)renderEditorHeader();
    renderAuditStep({ preserveDraft: true });
    renderBookletSourceOptions();
    if (chapterMode()) renderChapterEditState();
    renderAgendaLock();
    renderDocumentEditState();
    if(auditPreviewRestoreFocus&&state.currentStep==='audit'&&!$('auditPacketPreview').open){
      auditPreviewRestoreFocus=false;
      $('requestAuditReviewButton').focus({preventScroll:true});
    }
  }
  syncNewPackageDraftUi();
  rememberBoardAnnexDraft();
  $('newPackageButton').disabled = !meetingEntryReady || state.loading;
  if(!value)scheduleMeetingPdfWarm();
}

function hasUnsavedPacketChanges({ includeAnnex = true } = {}) {
  return state.infoDirty || state.agendaDirty || state.documentDirty || state.auditDraftDirty || state.pendingDocuments.size > 0
    || [...pendingPdfDrafts.keys()].some(key=>{const [user,coop]=JSON.parse(key);return user===state.session?.user?.id&&coop===state.runtime?.coop_id;})
    || (includeAnnex && hasUnsavedBoardAnnexDraft())
    || (!!state.current && MeetingPackageService.documentEdits.hasPending(pdfActionOwner()));
}

// Auto-preview rewrites state.current and state.agendas. Compare against the
// last hydrated/saved forms instead, never against those working copies.
let savedInfo = null, savedAgendaRows = null, savedBooklet = null;
function infoKey() {
  const info = collectPackageDraftPayload({includeBooklet:false});
  // An empty title is a real edit, even though preview uses a fallback.
  info.title = $('meetingTitle').value.trim();
  return JSON.stringify(info);
}
function bookletKey() {
  if ($('meetingType').value!=='GENERAL_ASSEMBLY'||$('assemblyKind').value==='EXTRAORDINARY') return '';
  const data=collectAssemblyBookletData();
  // Only include editable content, not server-generated confirmation flags.
  return JSON.stringify([assemblyBaseOrder(),data.business_report_intro,data.business_report_highlights,
    data.business_report_comparison&&Object.entries(data.business_report_comparison).sort(([a],[b])=>a.localeCompare(b)),
    data.business_plan_goal,data.business_plan_details,
    data.income_budget,data.expense_budget,data.borrowing_limit,data.borrowing_rule,
    data.borrowing_purpose,data.other_agenda_text,
    [...$('assemblyBookletPanel').querySelectorAll('.budget-amount,#borrowingLimit')].some(el=>!el.validity.valid)]);
}
function checkpointAgendas() {
  savedAgendaRows = JSON.stringify(collectAgendasFromDom());
  savedBooklet = bookletKey();
  state.agendaDirty = false;
}
function markFormDirty(section) {
  const target = section?.target;
  if (section==='info'||target?.closest('[data-panel="info"]')) state.infoDirty = infoKey()!==savedInfo;
  if (section==='agendas'||target?.closest('[data-panel="agendas"]')) {
    state.agendaDirty = savedAgendaRows!==JSON.stringify(collectAgendasFromDom()) || savedBooklet!==bookletKey();
  }
}

function resetPacketDirty() {
  savedInfo = savedAgendaRows = savedBooklet = null;
  state.infoDirty = false;
  state.agendaDirty = false;
  state.documentDirty = false;
  state.pendingDocuments.clear();
}

function hasLocalAdminHint() {
  try {
    const user = JSON.parse(localStorage.getItem('erp_user') || 'null');
    const permissions = new Set(JSON.parse(localStorage.getItem('erp_permissions') || '[]'));
    return user?.role === 'admin'
      || user?.role === 'admin_all'
      || permissions.has('member.admin')
      || permissions.has('site.admin')
      || permissions.has('minutes.manage');
  } catch (_) {
    return false;
  }
}

function officialName(row) {
  return String(row?.name || '').trim() || `명단 #${row?.id || '-'}`;
}

function officialRole(row) {
  return String(row?.role || row?.position || row?.category || '').trim();
}

function officialById(id) {
  const source=state.current?.meeting_type==='BOARD'?state.boardTerms:state.officials;
  return source?.find(row => String(row.id) === String(id)) || null;
}

function boardOfficersOn(day) {
  const seats = new Map();
  for (const o of state.boardTerms || []) {
    if (o.seat == null || !['이사장','이사'].includes(officialRole(o))
      || (o.begins && o.begins > day) || (o.ends && o.ends < day)) continue;
    const current=seats.get(o.seat);
    if (!current || (officialRole(o)==='이사장' && officialRole(current)!=='이사장') ||
       (officialRole(o)===officialRole(current) && ((o.begins||'')>(current.begins||'') ||
        (o.begins===current.begins && (o.rank_no>current.rank_no ||
           (o.rank_no===current.rank_no && o.id>current.id)))))) seats.set(o.seat,o);
  }
  return [...seats.values()];
}

function currentTypeOfficials(type,day=$('meetingDate').value||todayInSeoul()) {
  if (type === 'GENERAL_ASSEMBLY') return state.officials.filter(row => row.category === 'delegate');
  return boardOfficersOn(day);
}

function chairCandidates(type=$('meetingType').value,day=$('meetingDate').value||todayInSeoul()) {
  if(type==='BOARD')return boardOfficersOn(day);
  return state.officials.filter(row => row.category === 'executive' && ['이사장', '이사'].includes(officialRole(row)));
}

function todayInSeoul(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const part = (type) => parts.find(row => row.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function isPastPackage(row, today = todayInSeoul()) {
  if(row?.status==='CANCELLED')return true;
  return ['READY', 'FINAL'].includes(row?.status)
    && /^\d{4}-\d{2}-\d{2}$/.test(String(row?.meeting_date || ''))
    && row.meeting_date < today;
}
function isArchivedPackage(row){
  return row.status==='CANCELLED'||row.status==='FINAL'||!!(row.published_minute_id&&row.minute_completed&&row.minute_published_at);
}

function packageItemHtml(row) {
  const type=row.meeting_type==='GENERAL_ASSEMBLY'?(row.assembly_kind==='EXTRAORDINARY'?'임시총회':'정기총회'):(TYPE_LABEL[row.meeting_type]||row.meeting_type);
  return `<button type="button" class="package-item ${state.current?.id === row.id ? 'active' : ''}" data-package-id="${escapeHtml(row.id)}">
    <span class="status ${escapeHtml(workspaceStatusStyle(row))}">${escapeHtml(workspaceStatusLabel(row))}</span>
    <strong>${escapeHtml(row.title)}</strong>
    <small>${escapeHtml(type)} · ${escapeHtml(formatDateTimeShort(row))}</small>
  </button>`;
}

function renderPackages() {
  if(!meetingPickerListReady)return;
  const past = state.packages.filter(isArchivedPackage)
    .sort((a, b) => String(b.meeting_date).localeCompare(String(a.meeting_date))
      || String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  const preparing = state.packages.filter(row => !isArchivedPackage(row));
  $('packageList').innerHTML = preparing.length
    ? preparing.map(packageItemHtml).join('')
    : '<div class="empty">진행 중인 회의가 없습니다.</div>';
  $('pastPackageList').innerHTML = past.length
    ? past.map(packageItemHtml).join('')
    : '<div class="empty">종료된 회의가 없습니다.</div>';
  $('pastMeetingCount').textContent = String(past.length);
}

let assemblyBookletRequested=false;
function showRequestedAssemblyBooklet(){
  if(!assemblyBookletRequested||!meetingEntryReady||window.frameElement?.hidden)return;
  const panel=$('assemblyBookletPanel'),hint=$('assemblyBookletJumpHint');
  if(state.current?.meeting_type!=='GENERAL_ASSEMBLY'||state.current.assembly_kind==='EXTRAORDINARY'||panel.hidden){
    hint.hidden=false;return;
  }
  assemblyBookletRequested=false;hint.hidden=true;
  switchStep('agendas');
  if(!$('assemblyBookletPanel').querySelector('details[name="assembly-agenda-edit"][open]'))$('assemblyReportEditor').open=true;
  const heading=$('assemblyBookletHeading');heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'nearest'});
}
function clearAssemblyBookletRequest(){assemblyBookletRequested=false;$('assemblyBookletJumpHint').hidden=true;}

async function loadPackages(selectId = null) {
  const { data, error } = await MeetingPackageService.listPackages();
  if (error) throw error;
  state.packages = data;
  if(!meetingPickerRead&&!meetingPickerResume){
    meetingPickerListReady=true;
    setMeetingPickerReadStatus();
  }
  renderPackages();
  if (selectId) await openPackage(selectId, { internal: true });
}

function setMeetingPickerReadStatus(message='',retry=false){
  $('meetingPickerReadStatus').hidden=!message;
  $('meetingPickerReadMessage').textContent=message;
  $('retryMeetingPicker').hidden=!retry;
  $('packageList').setAttribute('aria-busy',String(!!meetingPickerRead&&!retry));
}

function clearMeetingPickerRows(){
  meetingPickerListReady=false;
  $('packageList').replaceChildren();$('pastPackageList').replaceChildren();
  $('pastMeetingCount').textContent='—';
}

function cancelMeetingPickerRead(message=''){
  meetingPickerResume?.disconnect();meetingPickerResume=null;
  const request=meetingPickerRead;meetingPickerRead=null;
  request?.abort();
  if(request&&message)setMeetingPickerReadStatus(message,true);
}

async function readMeetingPicker(){
  if(!meetingEntryReady||meetingPickerRead||guidedRoute()||window.frameElement?.hidden)return;
  const owner=meetingDetailOwner(),request=new AbortController();
  meetingPickerRead=request;
  const current=()=>meetingPickerRead===request&&owner===meetingDetailOwner()&&meetingEntryReady&&!guidedRoute()&&!window.frameElement?.hidden;
  clearMeetingPickerRows();setMeetingPickerReadStatus('회의 목록을 불러오는 중…');
  try{
    const {data,error}=await window.ERPReadDeadline.run(signal=>MeetingPackageService.listPackages({signal}),{signal:request.signal});
    if(!current())return;
    if(error||!Array.isArray(data))throw error||Error('MEETING_LIST_UNAVAILABLE');
    state.packages=data;meetingPickerListReady=true;
    setMeetingPickerReadStatus();renderPackages();
  }catch(error){
    if(current())setMeetingPickerReadStatus(error?.code==='ERP_READ_TIMEOUT'?'회의 목록 조회가 지연되었습니다.':'회의 목록을 불러오지 못했습니다.',true);
  }finally{
    if(meetingPickerRead===request){meetingPickerRead=null;$('packageList').removeAttribute('aria-busy');}
  }
}

function resumeMeetingPicker(){
  const frame=window.frameElement,owner=meetingDetailOwner();
  cancelMeetingPickerRead();
  clearMeetingPickerRows();setMeetingPickerReadStatus('회의 목록을 불러오는 중…');
  if(!frame?.hidden){void readMeetingPicker();return;}
  meetingPickerResume=new MutationObserver(()=>{
    if(frame.hidden)return;
    meetingPickerResume?.disconnect();meetingPickerResume=null;
    if(owner===meetingDetailOwner())void readMeetingPicker();
  });
  meetingPickerResume.observe(frame,{attributes:true,attributeFilter:['hidden']});
}

function renderEditorHeader() {
  const row = state.current;
  $('editorTitle').textContent = row?.title || '회의 준비';
  const typeLabel = row?.meeting_type === 'GENERAL_ASSEMBLY'
    ? (row?.assembly_kind === 'EXTRAORDINARY' ? '임시총회' : '정기총회')
    : (TYPE_LABEL[row?.meeting_type] || '-');
  $('editorMeta').textContent = `${typeLabel} · ${formatDateTimeShort(row)}${row?.location ? ` · ${row.location}` : ''}`;
  $('editorStatus').className = `status ${workspaceStatusStyle(row)}`;
  $('editorStatus').textContent = ({DRAFT:'초안',READY:'준비완료',FINAL:'확정',CANCELLED:'무산'})[row?.status]||workspaceStatusLabel(row);
  $('completeMaterialsButton').hidden = state.currentStep !== 'documents' || !!pendingSection('documents') || isScenarioDocument() || ['FINAL','CANCELLED'].includes(row?.status);
  const assembly=state.currentStep==='documents'&&!isScenarioDocument()&&['materials','scenario'].includes(guidedStage())&&guidedRoute()?.kind==='GENERAL_ASSEMBLY';
  const waiting=assembly&&!window.ErpBoardFlow.posted(guidedStatus()||{});
  $('completeMaterialsButton').disabled=state.loading||!state.agendaLock||waiting;
  $('assemblyMaterialTiming').hidden=!waiting||$('completeMaterialsButton').hidden||row?.assembly_kind==='EXTRAORDINARY';
  $('confirmAssemblyAgendas').hidden=guidedStage()!=='agenda'||!['BOARD','GENERAL_ASSEMBLY'].includes(guidedRoute()?.kind)||['CANCELLED','FINAL'].includes(row?.status);
  $('confirmAssemblyAgendas').disabled=state.loading||!state.agendaLock||!!priorBoardRequest;
  renderNotHeldState();
}

function renderChairOptions(selectedId = null) {
  const options = chairCandidates();
  if ($('meetingType').value === 'BOARD') {
    const preserved=officialById(selectedId);
    if (preserved && !options.some(o=>o.id===preserved.id) && (state.current?.published_minute_id ||
        state.current?.status==='FINAL'||state.current?.status==='CANCELLED'||state.agendaLock?.locked)) options.push(preserved);
    if (selectedId && !options.some(o=>String(o.id)===String(selectedId))) {
      const old=preserved?.seat;
      selectedId=options.find(o=>old!=null&&o.seat===old)?.id || options.find(o=>o.role==='이사장')?.id || null;
    }
  }
  $('chairOfficial').innerHTML = '<option value="">선택하세요</option>' + options.map(row => `
    <option value="${row.id}" ${String(row.id) === String(selectedId || '') ? 'selected' : ''}>${escapeHtml(officialRole(row))} ${escapeHtml(officialName(row))}</option>
  `).join('');
}

function renderBudgetRows(kind, rows) {
  const container = $(kind === 'income' ? 'incomeBudgetRows' : 'expenseBudgetRows');
  if (!container) return;
  const list = Array.isArray(rows) ? rows : [];
  container.innerHTML = list.length ? list.map((row, index) => `
    <div class="budget-row" data-budget-kind="${kind}" data-budget-index="${index}">
      <input data-budget-field="name" value="${escapeHtml(row?.name || '')}" placeholder="항목">
      <input data-budget-field="basis" value="${escapeHtml(row?.basis || '')}" placeholder="산출 근거">
      <input data-budget-field="amount" data-number-group="won" class="budget-amount" inputmode="numeric" value="${escapeHtml(displayMoney(row?.amount))}" placeholder="금액">
      <button type="button" data-budget-remove title="이 항목 삭제">×</button>
    </div>`).join('') : '<div class="empty">등록된 예산 항목이 없습니다.</div>';
}

function collectBudgetRows(kind, editing = false) {
  const container = $(kind === 'income' ? 'incomeBudgetRows' : 'expenseBudgetRows');
  if (!container) return [];
  return [...container.querySelectorAll('.budget-row')].map((row) => ({
    name: row.querySelector('[data-budget-field="name"]')?.value.trim() || '',
    basis: row.querySelector('[data-budget-field="basis"]')?.value.trim() || '',
    amount: editing ? row.querySelector('[data-budget-field="amount"]').value : numberFromMoney(row.querySelector('[data-budget-field="amount"]')?.value)
  })).filter((row) => editing || row.name || row.basis || row.amount);
}

function collectAssemblyBookletData() {
  if (!$('assemblyBookletPanel')) return state.current?.assembly_booklet_data || {};
  return {
    ...(state.current?.assembly_booklet_data || {}),
    business_report_intro: $('businessReportIntro').value.trim(),
    business_report_highlights: $('businessReportHighlights').value.trim(),
    business_report_comparison: collectBusinessComparison(),
    business_plan_goal: $('businessPlanGoal').value.trim(),
    business_plan_details: $('businessPlanDetails').value.trim(),
    income_budget: collectBudgetRows('income'),
    expense_budget: collectBudgetRows('expense'),
    borrowing_limit: numberFromMoney($('borrowingLimit').value),
    borrowing_rule: $('borrowingRule').value.trim(),
    borrowing_purpose: $('borrowingPurpose').value.trim(),
    other_agenda_text: $('otherAgendaText').value.trim()
  };
}

function updateBudgetSummary() {
  if (!$('budgetSummary')) return;
  const income = collectBudgetRows('income').reduce((sum, row) => sum + row.amount, 0);
  const expense = collectBudgetRows('expense').reduce((sum, row) => sum + row.amount, 0);
  if (!Number.isSafeInteger(income) || !Number.isSafeInteger(expense)) {
    $('budgetSummary').textContent='예산 금액을 확인하세요.';
    return;
  }
  const difference = income - expense;
  const differenceText = difference === 0
    ? ''
    : `${difference > 0 ? '수입이 지출보다' : '지출이 수입보다'} ${Math.abs(difference).toLocaleString('ko-KR')}원 많습니다.`;
  $('budgetSummary').innerHTML = `<span>수입 ${income.toLocaleString('ko-KR')}원</span><span>지출 ${expense.toLocaleString('ko-KR')}원</span>${differenceText ? `<span class="difference warn">${escapeHtml(differenceText)}</span>` : ''}`;
}

function renderAssemblyBookletInputs() {
  const data = normalizedAssemblyBookletData(state.current);
  $('businessReportIntro').value = data.business_report_intro || '';
  $('businessReportHighlights').value = data.business_report_highlights || '';
  $('approvedPlanChoices').hidden=true;
  setApprovedPlanStatus('');
  renderBusinessComparison(data.business_report_comparison);
  $('businessPlanGoal').value = data.business_plan_goal || '';
  $('businessPlanDetails').value = data.business_plan_details || '';
  $('borrowingLimit').value = displayMoney(data.borrowing_limit);
  $('borrowingRule').value = data.borrowing_rule || '';
  $('borrowingPurpose').value = data.borrowing_purpose || '';
  $('otherAgendaText').value = data.other_agenda_text || '';
  renderBudgetRows('income', data.income_budget);
  renderBudgetRows('expense', data.expense_budget);
  updateBudgetSummary();
  renderBookletSourceOptions();
}

function renderBookletSourceOptions() {
  const select = $('bookletPreviousSource');
  if (!select) return;
  const selected=select.value;
  const rows = state.packages.filter(row => row.id !== state.current?.id && row.meeting_type === 'GENERAL_ASSEMBLY'
    && row.status!=='CANCELLED'&&isPastPackage(row));
  select.replaceChildren(new Option('지난 총회를 선택해 주세요', ''));
  rows.forEach(row => select.add(new Option(row.title, row.id)));
  if(rows.some(row=>row.id===selected))select.value=selected;
  $('loadPreviousBooklet').disabled = !rows.length;
}

async function loadPreviousBooklet() {
  const id = $('bookletPreviousSource').value;
  if (!id) throw new Error('지난 총회를 선택해 주세요.');
  if (!state.packages.some(row => row.id === id && row.id !== state.current?.id && row.meeting_type === 'GENERAL_ASSEMBLY'&&row.status!=='CANCELLED'&&isPastPackage(row))) throw new Error('이 조합의 지난 총회를 선택해 주세요.');
  const owner=pdfActionOwner(),box=$('assemblyPastChoices');
  const { data, error } = await supabase.from('meeting_package_agendas').select('title,agenda_kind')
    .eq('coop_id',owner.coopId).eq('package_id',id).order('sort_order').order('id').limit(300);
  if(!pdfActionStillCurrent(owner)||$('bookletPreviousSource').value!==id||!canEditAssemblyBase())return;
  if (error) throw error;
  const rows=(data||[]).map(agendaSkeleton).filter(Boolean);
  box.hidden=false;box.innerHTML=rows.length?rows.map((r,i)=>`<label class="assembly-agenda-choice"><input type="checkbox" data-past-idx="${i}"><span>${escapeHtml(r.title)}</span></label>`).join('')+'<button type="button" class="btn" data-apply-past>선택한 안건 담기</button>':'복사할 추가 안건이 없습니다.';
  const apply=box.querySelector('[data-apply-past]');
  if(apply)apply.onclick=()=>{
    if(!pdfActionStillCurrent(owner)||$('bookletPreviousSource').value!==id||!canEditAssemblyBase())return;
    const existing=collectAgendasFromDom(),seen=new Set(existing.map(r=>r.title.trim()));
    for(const n of box.querySelectorAll('input:checked')){const row=rows[Number(n.dataset.pastIdx)];if(row&&!seen.has(row.title)){seen.add(row.title);existing.push({...row});}}
    state.agendas=existing;box.hidden=true;renderAgendaList();scheduleAutoDraftRefresh('agendas');$('loadPreviousBooklet').focus();
  };
}

function canEditAssemblyBase(){
  return !!state.current&&state.current.meeting_type==='GENERAL_ASSEMBLY'&&state.current.assembly_kind!=='EXTRAORDINARY'
   &&!['FINAL','CANCELLED'].includes(state.current.status)&&!state.current.published_minute_id
   &&!!state.agendaLock&&!state.agendaLock.locked;
}
function reportFiscalYear(){return Number($('fiscalYear').value||state.current?.fiscal_year||defaultFiscalYear());}
let approvedPlanChoices;
function setApprovedPlanStatus(text){
  const n=$('approvedPlanStatus');n.textContent=text;n.hidden=!text;
}
function collectBusinessComparison(){
  const stored=state.current?.assembly_booklet_data?.business_report_comparison;
  const group=$('businessComparisonRows');
  if(!group.dataset.year)return stored||null;
  if(!stored||String(stored.year)!==group.dataset.year)return stored||null;
  return {...stored,rows:[...group.querySelectorAll('[data-business-row]')].map((el,i)=>({
    plan:stored.rows[i].plan,actual:el.querySelector('[data-business-actual]').value.trim(),
    reason:el.querySelector('[data-business-reason]').value.trim()
  }))};
}
function renderBusinessComparison(stored){
  const group=$('businessComparisonRows'),year=reportFiscalYear();
  const comparison=businessComparison({business_report_comparison:stored},year);
  $('businessHighlightsLabel').textContent=comparison?'추가로 진행한 사업':'주요 사업 추진 실적';
  group.dataset.year=comparison?String(year):'';
  const blocked=!canEditAssemblyBase()?' disabled':'';
  group.innerHTML=comparison?'<div class="erp-business-cases">'+comparison.rows.map((row,i)=>`<article class="erp-business-case" data-business-row>
    <h3>사업 ${String(i+1).padStart(2,'0')}</h3>
    <div class="erp-business-pair"><div><strong>승인된 계획</strong><p>${escapeHtml(row.plan)}</p></div>
    <label class="field">실제 결과<textarea data-business-actual maxlength="1800" rows="3"${blocked}>${escapeHtml(row.actual)}</textarea></label></div>
    <label class="field">차이 이유<textarea data-business-reason maxlength="1800" rows="2" placeholder="계획과 달랐을 때만 적으세요."${blocked}>${escapeHtml(row.reason)}</textarea></label>
    </article>`).join('')+'</div>':'';
  if(comparison)setApprovedPlanStatus(`승인 계획 · ${comparison.source_title}`);
  else if(stored?.year)setApprovedPlanStatus(`${stored.year}년도 비교 실적은 그대로 보관 중입니다. 선택한 연도의 계획을 가져오세요.`);
}
async function applyApprovedPlan(plan,owner){
  if(!plan||!pdfActionStillCurrent(owner)||state.currentStep!=='agendas'||reportFiscalYear()!==plan.year||!canEditAssemblyBase())return;
  const previous=collectBusinessComparison();
  if(previous?.source_id===plan.source_id&&previous.year===plan.year&&previous.goal===plan.goal
    &&previous.rows.length===plan.rows.length&&previous.rows.every((r,i)=>r.plan===plan.rows[i].plan)){
    if(previous.source_revision!==plan.source_revision){
      state.current={...state.current,assembly_booklet_data:{...collectAssemblyBookletData(),
        business_report_comparison:{...previous,source_revision:plan.source_revision}}};
      scheduleAutoDraftRefresh('agendas');
    }
    $('approvedPlanChoices').hidden=true;setApprovedPlanStatus(`승인 계획 · ${plan.source_title}`);return;
  }
  if(previous?.rows?.some(row=>row.actual||row.reason)){
    if(!await window.CoopDialog.confirm('다른 승인 계획을 가져오면 이 목록에 적어 둔 실적·차이 이유가 바뀝니다. 바꿀까요?'))return;
    if(!pdfActionStillCurrent(owner)||state.currentStep!=='agendas'||reportFiscalYear()!==plan.year||!canEditAssemblyBase())return;
  }
  state.current={...state.current,assembly_booklet_data:{...collectAssemblyBookletData(),business_report_comparison:plan,business_report_managed:true}};
  $('approvedPlanChoices').hidden=true;
  renderBusinessComparison(plan);scheduleAutoDraftRefresh('agendas');
}
async function loadApprovedPlan(){
  const owner=pdfActionOwner(),year=reportFiscalYear();
  if(!canEditAssemblyBase()||state.currentStep!=='agendas')return;
  $('approvedPlanChoices').hidden=true;
  setApprovedPlanStatus(`${year}년도 승인 계획을 확인하는 중입니다.`);
  const {data,error}=await boundedMeetingRead(()=>supabase.rpc('erp_assembly_approved_business_plan',{p_package:owner.packageId}))
    .catch(error=>({error}));
  if(!pdfActionStillCurrent(owner)||reportFiscalYear()!==year||state.currentStep!=='agendas')return;
  if(error){setApprovedPlanStatus('승인된 계획을 확인하지 못했어요. 다시 눌러 확인해 주세요.');return;}
  const choices=(Array.isArray(data)?data:[]).map(row=>approvedBusinessPlan(row,year)).filter(Boolean);
  if(!choices.length){setApprovedPlanStatus('연결된 승인 계획이 없습니다. 사업보고 개요와 추진 실적을 적어 주세요.');return;}
  if(choices.length===1)return await applyApprovedPlan(choices[0],owner);
  approvedPlanChoices={owner,choices};
  $('approvedPlanChoice').replaceChildren(new Option('승인된 총회 선택',''),...choices.map(r=>new Option(r.source_title,r.source_id)));
  $('approvedPlanChoices').hidden=false;
  setApprovedPlanStatus('승인된 계획이 여러 건입니다. 보고 기준으로 쓸 총회를 골라 주세요.');
}
function assemblyBaseOrder(){
  return currentBaseOrder(state.current?.assembly_booklet_data?.assembly_agenda_order);
}
function setAssemblyBaseOrder(keys){
  if(!canEditAssemblyBase())return;
  state.current={...state.current,assembly_booklet_data:{...collectAssemblyBookletData(),assembly_agenda_order:keys}};
  drawAssemblyBase();scheduleAutoDraftRefresh('agendas');
}
const assemblyBaseEditors={'closing-report':'assemblyReportEditor','business-plan':'assemblyPlanEditor','borrowing-limit':'assemblyBorrowingEditor','other-agenda':'assemblyOtherEditor'};
function assemblyVoteSummary(type){
  return assemblyVoteRequirement(type,{delegates:currentTypeOfficials('GENERAL_ASSEMBLY').length>0});
}
function drawAssemblyBase(){
  const p=$('assemblyBasePanel'),c=state.current;
  if(!p)return;
  p.hidden=c?.meeting_type!=='GENERAL_ASSEMBLY'||c.assembly_kind==='EXTRAORDINARY';
  if(p.hidden)return;
  const readonly=!canEditAssemblyBase(),order=assemblyBaseOrder(),selected=new Set(order);
  const ready=new Set(buildAssemblyAgendaPlan({row:{...c,assembly_booklet_data:{...c.assembly_booklet_data,assembly_agenda_order:undefined}},agendas:[],sourceContext:state.sourceContext,coopName:state.runtime?.coop_name,officials:state.officials}).map(x=>x.key));
  if(state.agendas.length)ready.add('additional');
  const visible=order.filter(k=>ready.has(k));
  const count=c.meeting_date&&c.meeting_date===state.sourceContext?.source_meeting_date?state.sourceContext?.eligible_withdrawals?.length:null;
  $('assemblyRefundReadState').textContent=Number.isInteger(count)?count>0?'올해 의결할 환급 '+count+'건':'올해 의결할 환급 대상 없음':'올해 환급 대상 확인 전';
  $('assemblyBaseAdd').disabled=readonly;
  $('assemblyBaseChoices').innerHTML=Object.keys(assemblyBaseOptions).filter(k=>ready.has(k)&&!selected.has(k))
    .map(k=>`<button type="button" class="btn" data-base-add="${k}" ${readonly?'disabled':''}>${assemblyBaseOptions[k].label} 추가</button>`).join('')||'불러올 기본 안건이 없습니다.';
  $('assemblyBaseOrder').innerHTML=visible.map((k,i)=>`<li><div class="assembly-agenda-row">${assemblyBaseEditors[k]
    ?`<button type="button" class="btn btn-small assembly-agenda-link" data-base-editor="${assemblyBaseEditors[k]}">${assemblyBaseOptions[k].label}</button>`
    :`<span>${assemblyBaseOptions[k].label}${assemblyVoteSummary(assemblyBaseOptions[k].decision)?` <small>${assemblyVoteSummary(assemblyBaseOptions[k].decision)}</small>`:''}</span>`}
   ${readonly?'':`<div class="bottom-actions"><button type="button" class="btn btn-small" data-base="${k}" data-move="-1" ${i===0?'disabled':''}>위로</button>
   <button type="button" class="btn btn-small" data-base="${k}" data-move="1" ${i===visible.length-1?'disabled':''}>아래로</button>
   ${k==='additional'?'':`<button type="button" class="btn btn-small" data-base="${k}" data-move="remove">빼기</button>`}</div>`}</div></li>`).join('');
  p.onclick=event=>{
   const b=event.target.closest('button');if(!b||b.disabled)return;
   if(b.dataset.baseEditor){const editor=$(b.dataset.baseEditor);editor.open=true;editor.querySelector('summary').focus();return;}
   if(!canEditAssemblyBase())return;
   if(b.id==='assemblyBaseAdd'){$('assemblyBaseChoices').hidden=!$('assemblyBaseChoices').hidden;return;}
   if(b.dataset.baseAdd){setAssemblyBaseOrder([...order,b.dataset.baseAdd]);$('assemblyBaseAdd').focus();return;}
   if(b.dataset.base){const k=b.dataset.base,i=visible.indexOf(k),j=i+Number(b.dataset.move);
    if(b.dataset.move==='remove')setAssemblyBaseOrder(order.filter(x=>x!==k));
    else if(i>=0&&j>=0&&j<visible.length){const next=[...order],a=next.indexOf(k),z=next.indexOf(visible[j]);[next[a],next[z]]=[next[z],next[a]];setAssemblyBaseOrder(next);}
    $('assemblyBaseAdd').focus();
   }
  };
}

function agendaTypes(rows,booklet){
  const types=booklet?.assembly_agenda_types||{};
  return (rows||[]).map(a=>({...a,assembly_decision_type:Object.hasOwn(assemblyDecisionTypes,types[a.id])?types[a.id]:''}));
}
async function getAssemblyContext(id){
  const result=await supabase.rpc('get_assembly_agenda_context',{p_package:id,p_sent_on:null});
  if(result.data?.closing_report?.report_payload?.budget_execution)await loadBudgetAppendix();
  return result;
}
const charterOptions=Object.entries(assemblyDecisionTypes).filter(([id])=>id==='charter'||id.startsWith('charter_'));
function agendaDecisionControl(row){
  if(row.agenda_kind!=='DECISION'||state.current?.meeting_type!=='GENERAL_ASSEMBLY')return '';
  return `<label class="field" data-assembly-decision>안건 종류
    <select data-field="assembly_decision_type"><option value="">선택</option>${Object.entries(assemblyDecisionTypes).map(([id,label])=>
     `<option value="${id}" ${row.assembly_decision_type===id?'selected':''}>${label}</option>`).join('')}</select>
    </label>`;
}

function fillInfoForm() {
  const row = state.current;
  $('meetingType').value = row.meeting_type;
  $('assemblyKind').value = row.assembly_kind || 'REGULAR';
  $('meetingNumber').value = row.meeting_number || '';
  $('meetingTitle').value = row.title || '';
  $('meetingDate').value = row.meeting_date || '';
  $('meetingLocation').value = row.location || '';
  $('memberScheduleVisible').checked=row.member_schedule_visible!==false;
  $('startTime').value = row.start_time ? String(row.start_time).slice(0, 5) : '';
  $('endTime').value = row.end_time ? String(row.end_time).slice(0, 5) : '';
  $('facilitatorName').value = row.facilitator_name || '';
  const boardDefault=row.meeting_type==='BOARD' && !row.published_minute_id && !state.agendaLock?.locked &&
    !['FINAL','CANCELLED'].includes(row.status);
  $('eligibleCount').value = boardDefault ? boardOfficersOn(row.meeting_date||todayInSeoul()).length :
    (row.eligible_count ?? currentTypeOfficials(row.meeting_type).length);
  $('openingMessage').value = row.opening_message || '';
  $('closingMessage').value = row.closing_message || '';
  $('documentNotes').value = row.document_notes || '';
  $('privateNotes').value = row.private_notes || '';
  renderFiscalYearOptions(row.fiscal_year || defaultFiscalYear(row));
  renderChairOptions(row.chair_official_id);
  renderAssemblyBookletInputs();
  $('eligibleCountLabel').textContent = row.meeting_type === 'GENERAL_ASSEMBLY' ? (currentTypeOfficials(row.meeting_type).length ? '재적 대의원 수' : '재적 조합원 수') : '재적 이사 수';
  updateDocumentModeLabels();
}

let lastAgendaEditorPackage;
// Queue lifetime is scoped to the authenticated editor, not a browser cache.
function createAssemblyInbox() {
  const labels={articles:'정관 개정',bylaw:'규약 제·개정',general:'기타 총회 상정'};
  const dialog=$('baDialog'), bar=$('baControls');
  let active=null, mutating=false;
  // A workspace tab can be hidden while a read or a save completes. Changing
  // the record or the authenticated owner, not visibility, invalidates it.
  const current=r=>!!r&&active===r&&r.owner===meetingDetailOwner();
  const ready=r=>current(r)&&r.id===state.current?.id;
  const board=p=>p?.meeting_type==='BOARD'&&p.minute_closed!==false&&!!p.published_minute_id&&!['DRAFT','CANCELLED'].includes(p.status);
  const target=p=>p?.meeting_type==='GENERAL_ASSEMBLY'&&!['FINAL','CANCELLED'].includes(p.status);
  const locked=()=>!state.agendaLock||state.agendaLock.locked||active?.data?.locked||!!state.current?.published_minute_id;
  function close(){
    if(dialog.open)dialog.close();
    dialog.replaceChildren();
  }
  function reset(){
    active?.controller?.abort();active=null;mutating=false;close();
    bar.replaceChildren();bar.hidden=true;
    $('agendaList').querySelectorAll('[data-ba]').forEach(el=>el.remove());
  }
  function button(place,label,fn){
    const b=document.createElement('button');b.type='button';b.className='btn';
    b.textContent=label;b.disabled=state.loading||mutating;
    b.addEventListener('click',()=>{if(!mutating&&!state.loading)fn();});
    place.append(b);return b;
  }
  function badge(place,label){
    const s=document.createElement('span');s.className='ba-tag';s.textContent=label;place.append(s);
  }
  function draw(){
    const r=active;
    if(!ready(r))return;
    const boardMode=board(state.current);
    if(!boardMode)for(const a of state.agendas){
      if(a.id&&Array.isArray(a.assembly_board_annexes))r.linked.add(a.id);
    }
    const list=$('agendaList');
    const regular=!boardMode&&state.current.assembly_kind!=='EXTRAORDINARY';
    if(regular)$('assemblyBaseAdd').after(bar);else list.before(bar);
    bar.replaceChildren();bar.hidden=true;
    list.querySelectorAll('[data-ba]').forEach(el=>el.remove());
    if(r.error){
      bar.hidden=false;
      button(bar,'대기 안건 다시 확인',()=>read(state.current,true));
    }
    if(!r.data){
      if(!boardMode)for(const card of list.querySelectorAll(".agenda-card")){
        if(Array.isArray(state.agendas[Number(card.dataset.agendaIndex)]?.assembly_board_annexes)){
          const chip=document.createElement("span");chip.dataset.ba="";card.querySelector("summary")?.append(chip);badge(chip,"이사회 상정");
        }
      }
      return;
    }
    if(!boardMode&&r.data.rows.length){
      bar.hidden=false;
      const b=button(bar,'총회 대기 안건 불러오기 ('+r.data.rows.length+')',()=>open(r));
      if(locked()){
        b.disabled=true;
        const reason=document.createElement('small');
        reason.textContent=state.agendaLock?'소집 공문 결재 완료 · 안건 잠금':'안건 잠금 상태를 확인해 주세요.';
        bar.append(reason);
      }
    }
    for(const card of list.querySelectorAll('.agenda-card')){
      const id=card.dataset.agendaId;
      if(!id)continue;
      const row=r.data.rows.find(x=>x.agenda===id);
      const place=document.createElement('div');place.dataset.ba='';place.className='ba-actions';
      if(!boardMode){
        if(!r.data.imported?.includes(id)&&!Array.isArray(state.agendas.find(a=>a.id===id)?.assembly_board_annexes))continue;
        if(r.data.article_ids?.includes(id)){
          const kind=card.querySelector('[data-field="agenda_kind"]');
          const type=card.querySelector('[data-field="assembly_decision_type"]');
          if(kind)for(const option of kind.options)option.disabled=option.value!=='DECISION';
          if(type)for(const option of [...type.options]){
            if(option.value&&!charterOptions.some(([key])=>key===option.value))option.remove();
            else if(!option.value)option.disabled=true;
          }
        }
        badge(place,'이사회 상정');
        (card.querySelector('summary')||card).append(place);
      }else if(row){
        const source=state.agendas.find(a=>a.id===id);
        if(source?.agenda_kind!=='DECISION'||source.is_confidential)continue;
        card.querySelector('.agenda-head').after(place);
        if(row.status==='queued'){
          badge(place,'총회 상정 대기중');
          button(place,'수정',()=>open(r,row));
          button(place,'대기 취소',async()=>{
            if(await window.CoopDialog.confirm('총회 상정 대기를 취소할까요?')&&ready(r))commit(r,row,'cancel');
          });
        }else if(row.status==='imported'){
          button(place,'총회 반영됨 ('+row.meeting+')',()=>openGuidedStage(row.target,'agenda','GENERAL_ASSEMBLY'));
        }else if(row.status==='resolved')badge(place,'총회 의결 완료 ('+row.meeting+')');
        else button(place,'총회 상정 대기로 보내기',()=>open(r,row));
      }
    }
  }
  function read(p,force=false){
    if(!p?.id||(!board(p)&&!target(p)))return;
    if(!force&&current(active)&&active.id===p.id&&active.board===board(p))return;
    reset();
    const r=active={id:p.id,board:board(p),owner:meetingDetailOwner(),controller:new AbortController(),linked:new Set()};
    const rpc=r.board?'erp_board_assembly_queue_list':'erp_assembly_queue_read';
    const payload=r.board?{p_package_id:p.id}:{p_target_package_id:p.id};
    void boundedMeetingRead(()=>supabase.rpc(rpc,payload).abortSignal(r.controller.signal)).then(({data,error})=>{
      if(!current(r))return;
      if(error||!Array.isArray(data?.rows)||(!r.board&&!Array.isArray(data.imported)))throw Error();
      r.data=data;
    }).catch(()=>{
      r.controller.abort();
      if(current(r))r.error=true;
    }).finally(()=>{if(ready(r))draw();});
  }
  function open(r,row){
    if(!ready(r)||window.frameElement?.hidden||(!row&&locked()))return;
    if(!row&&hasUnsavedPacketChanges())return showToast('작성 중인 내용을 저장한 뒤 불러와 주세요.');
    const edit=row?.status==='queued', title=row?(edit?'총회 상정 대기 수정':'총회 상정 대기로 보내기'):'총회 대기 안건 불러오기';
    const form=document.createElement('form');
    form.innerHTML='<h2 id="baTitle">'+title+'</h2>';
    const options=row?r.data.files||[]:r.data.rows;
    const typePickers=new Map();
    if(row){
      form.insertAdjacentHTML('beforeend','<label class="field">상정 구분<select required name="category"></select></label>'+
        '<label class="field">총회용 안건 제목<input required name="subject" maxlength="200" autocomplete="off"></label>');
      const {category,subject}=form.elements;
      for(const [value,label] of Object.entries(labels))category.add(new Option(label,value));
      category.value=edit?row.category:'general';
      subject.value=edit?row.assembly_title:row.title;
    }
    if(options.length){
      const group=document.createElement('fieldset');group.className='ba-options';
      group.innerHTML='<legend>'+(row?'함께 넘길 별첨':'상정할 안건')+'</legend>';
      for(const [index,x] of options.entries()){
        const label=document.createElement('label'), box=document.createElement('input'), desc=document.createElement('span');
        box.type='checkbox';box.name='pick';box.value=String(index);
        box.checked=row?!!(edit&&(x.pdf?row.pdf?.includes(x.pdf):row.annex?.includes(x.key))):options.length===1;
        desc.textContent=row?(x.pdf?'PDF · ':'문서 · ')+x.title:x.assembly_title;
        if(!row){
          const hint=document.createElement('small');
          hint.textContent=[labels[x.category],x.meeting,x.date,x.files?'별첨 '+x.files+'건':''].filter(Boolean).join(' · ')+(x.summary?'\n'+x.summary:'');
          desc.append(hint);
        }
        label.append(box,desc);group.append(label);
        if(!row&&x.category==='articles'){
          const wrap=document.createElement('label'),pick=document.createElement('select');
          wrap.className='ba-charter';
          wrap.append('정관 변경 유형',pick);
          pick.name='charter-'+index;
          pick.setAttribute('aria-label',x.assembly_title+' · 정관 변경 유형');
          pick.add(new Option('선택',''));
          for(const [key,text] of charterOptions)pick.add(new Option(text.split(' · ').at(-1),key));
          const sync=()=>{wrap.hidden=!box.checked;pick.required=box.checked;pick.disabled=!box.checked;};
          box.addEventListener('change',sync);sync();
          typePickers.set(x.queue,pick);
          group.append(wrap);
        }
      }
      form.append(group);
    }
    const error=document.createElement('p');error.setAttribute('role','alert');
    const actions=document.createElement('div'); actions.className='ba-actions';
    button(actions,'취소',close);
    const save=document.createElement('button');save.type='submit';save.className='btn primary';
    save.textContent=row?(edit?'수정':'대기로 보내기'):'불러오기';actions.append(save);form.append(error,actions);
    form.onsubmit=e=>{
      e.preventDefault();
      if(!ready(r)||mutating)return;
      const selected=[...form.querySelectorAll('[name=pick]:checked')].map(x=>options[x.value]);
      if(!row&&!selected.length){error.textContent='상정할 안건을 선택해 주세요.';return;}
      const types={};
      for(const item of selected){
        if(row||item.category!=='articles')continue;
        const pick=typePickers.get(item.queue);
        if(!charterOptions.some(([key])=>key===pick?.value)){
          error.textContent='정관 변경 유형을 선택해 주세요.';pick?.focus();return;
        }
        types[item.queue]=pick.value;
      }
      const name=form.elements.subject?.value.trim();
      if(row&&(!name||[...name].length>200)){error.textContent='안건 제목은 1~200자로 입력해 주세요.';return;}
      void commit(r,row,row?(edit?'update':'enqueue'):'import',row?{
        title:name,category:form.elements.category.value,
        annex:selected.filter(x=>!x.pdf).map(x=>x.key),pdf:selected.filter(x=>x.pdf).map(x=>x.pdf)
      }:{ids:selected.map(x=>x.queue),types},error);
    };
    dialog.replaceChildren(form);dialog.showModal();
  }
  async function commit(r,row,action,values={},errorBox){
    if(!ready(r)||window.frameElement?.hidden||mutating||state.loading)return;
    const importing=action==='import';
    if(importing&&(locked()||hasUnsavedPacketChanges())){close();showToast('안건의 잠금 상태와 저장 여부를 확인해 주세요.');return;}
    mutating=true;
    dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
    let issue='';
    try{
      const {error,data}=await (importing
        ?supabase.rpc('erp_assembly_queue_import',{p_target_package_id:r.id,p_queue_ids:values.ids,p_charter_types:values.types})
        :supabase.rpc('erp_board_assembly_queue_manage',{p_action:action,p_payload:{
          package:r.id,agenda:row.agenda,queue:row.queue,...values
        }}));
      if(!ready(r))return;
      if(error||!data)throw error||Error();
      if(importing){
        if(!Array.isArray(data.rows)||!Array.isArray(data.agendas)||data.agendas.length!==values.ids.length)throw Error();
        const articleIds=[];
        values.ids.forEach((id,index)=>{
          if(!Object.hasOwn(values.types,id))return;
          const aid=data.agendas[index];
          if(data.assembly_agenda_types?.[aid]!==values.types[id])throw Error('BOARD_QUEUE_CHARTER_TYPE');
          articleIds.push(aid);
        });
        r.data.article_ids=[...(r.data.article_ids||[]),...articleIds];
        if(data.assembly_agenda_types)state.current.assembly_booklet_data={...state.current.assembly_booklet_data,
          assembly_agenda_types:data.assembly_agenda_types};
        state.agendas=agendaTypes(data.rows,state.current.assembly_booklet_data);
        if(data.files)state.pdfAttachments=data.files;
        r.data.rows=r.data.rows.filter(x=>!values.ids.includes(x.queue));
        r.data.imported.push(...data.agendas);
        renderAgendaList();
        checkpointAgendas();
        syncSavedMeetingProgress({agendaReady:true});
        if(documentsSection)refreshAutoDrafts({render:false});
      }else{
        row.status=action==='cancel'?'cancelled':'queued';
        row.queue=data.id;
        if(action!=='cancel')Object.assign(row,values,{assembly_title:values.title,title:state.agendas.find(a=>a.id===row.agenda)?.title||row.title});
      }
      r.error=false;close();
      if(importing&&!window.frameElement?.hidden){
        const index=state.agendas.findIndex(a=>a.id===data.agendas[0]);
        const target=$('agendaList').children[index]?.querySelector('summary');
        target?.focus({preventScroll:true});
        target?.scrollIntoView({block:'center'});
      }
      showToast(({enqueue:'총회 상정 대기로 보냈습니다.',update:'대기 내용을 수정했습니다.',cancel:'상정 대기를 취소했습니다.',import:'총회 안건을 불러왔습니다.'})[action]);
    }catch(err){
      if(!ready(r))return;
      const code=String(err?.message||'');
      issue=code.includes('BOARD_QUEUE_CHARTER_TYPE')?'정관 변경 유형과 대기 안건을 다시 확인해 주세요.':
        code.includes('PRIVATE_ANNEX')?'별첨의 공개 상태가 바뀌었습니다. 목록을 다시 확인해 주세요.':
        code.includes('MEETING_AGENDA_LOCKED')?'총회 안건이 잠겼습니다.':
        code.includes('ALREADY_PUBLISHED')?'이미 게시된 규정입니다.':
        code.includes('INELIGIBLE')?'확정된 이사회 의결을 확인해 주세요.':
        '처리 결과를 확인하지 못했습니다. 대기 안건을 다시 확인해 주세요.';
      r.error=true;
      if(errorBox&&dialog.open)errorBox.textContent=issue;else showToast(issue);
    }finally{
      if(current(r)){
        mutating=false;
        dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=!!el.closest('.ba-charter[hidden]'));
        draw();
      }
    }
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!mutating)close();});
  return {read,reset,draw,imported:id=>active?.data?.imported?.includes(id),
    removed:rows=>{
      if(!ready(active)||active.board)return false;
      const saved=new Set(rows.map(a=>a.id));
      return [...active.linked,...(active.data?.imported||[])].some(id=>!saved.has(id));
    }};
}
const assemblyInbox=createAssemblyInbox();

function renderAgendaList(openIndex) {
  drawAssemblyBase();
  const container = $('agendaList');
  renderPriorBoardAction('');
  const board = state.current?.meeting_type === 'BOARD';
  const assembly=state.current?.meeting_type==='GENERAL_ASSEMBLY';
  const packageId=state.current?.id;
  if(lastAgendaEditorPackage!==packageId){
    $('assemblyBookletPanel').querySelectorAll('details[open]').forEach(el=>el.open=false);
    lastAgendaEditorPackage=packageId;openIndex=null;
  }else if(openIndex===undefined){
    openIndex=container.querySelector('details[open]')?.dataset.agendaIndex;
  }
  if (!state.agendas.length) {
    assemblyInbox.draw();
    container.innerHTML = '<div class="empty">등록된 안건이 없습니다.<br>보고·의결·논의할 안건을 추가해 주세요.</div>';
    return;
  }
  container.innerHTML = state.agendas.map((row, index) => `
    <${assembly?'details':'article'} class="agenda-card" ${assembly?'name="assembly-agenda-edit"':''} data-agenda-index="${index}" data-agenda-id="${escapeHtml(row.id || '')}">
      ${assembly?`<summary class="assembly-agenda-summary"><span data-agenda-title>${escapeHtml(row.title || '제목 없는 안건')}</span> <small>· ${escapeHtml(KIND_LABEL[row.agenda_kind]||'기타')}<span data-assembly-votes>${row.agenda_kind==='DECISION'&&assemblyVoteSummary(row.assembly_decision_type)?` · ${assemblyVoteSummary(row.assembly_decision_type)}`:''}</span></small></summary>`:''}
      <div class="agenda-head">
        <span class="agenda-number">${index + 1}</span>
        <select data-field="agenda_kind">
          ${Object.entries(KIND_LABEL).map(([value, label]) => `<option value="${value}" ${row.agenda_kind === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        <input data-field="title" value="${escapeHtml(row.title || '')}" placeholder="안건 제목">
        <div class="agenda-actions">
          <button type="button" data-agenda-action="up" title="위로">↑</button>
          <button type="button" data-agenda-action="down" title="아래로">↓</button>
          <button type="button" data-agenda-action="delete" title="삭제">×</button>
        </div>
      </div>
      <div class="agenda-details">
        ${board?priorMinuteLink(row):''}
        <div class="field" ${board ? 'style="grid-column:1/-1;"' : ''}><label>${board ? '짧은 안건 설명' : '한눈에 보는 내용'}</label><textarea data-field="summary" placeholder="${board ? '회의자료 초안에 넣을 핵심만 적어 주세요. 자세한 내용은 회의자료 탭에서 편집할 수 있습니다.' : '목차와 안건 요약에 사용할 짧은 설명'}">${escapeHtml(row.summary || '')}</textarea></div>
        ${board ? `${renderBoardAgendaPrivacy(row)}
        <details class="board-agenda-scenario-notes" style="grid-column:1/-1;">
          <summary>진행 참고 메모</summary>
          <label class="field">비공개 안건 메모<textarea data-field="private_notes">${escapeHtml(row.private_notes || '')}</textarea></label>
          <label class="field">진행 참고<textarea data-field="scenario_notes">${escapeHtml(row.scenario_notes || '')}</textarea></label>
        </details>` : `
        <div class="field"><label>배경·필요성</label><textarea data-field="background" placeholder="왜 이 안건을 다루는지">${escapeHtml(row.background || '')}</textarea></div>
        <div class="field"><label>제안·보고 본문</label><textarea data-field="proposal_text" placeholder="자료집에 들어갈 핵심 내용">${escapeHtml(row.proposal_text || '')}</textarea></div>
        <div class="field"><label>사무국 설명</label><textarea data-field="office_report" placeholder="진행 시나리오의 설명 담당 문구">${escapeHtml(row.office_report || '')}</textarea></div>
        <div class="field"><label>진행 참고</label><textarea data-field="scenario_notes" placeholder="질의 순서, 소개할 사람, 주의할 점">${escapeHtml(row.scenario_notes || '')}</textarea></div>
        <div class="field"><label>의결 문구 초안</label><textarea data-field="decision_draft" placeholder="보고 안건이면 비워도 됩니다.">${escapeHtml(row.decision_draft || '')}</textarea></div>
        <div class="field" style="grid-column:1/-1;"><label>문서에 넣을 안건 메모</label><textarea data-field="document_notes" placeholder="회의자료와 시나리오에 함께 남길 보충 설명이나 메모를 적으세요.">${escapeHtml(row.document_notes || '')}</textarea></div>
        <label class="comparison-option" ${state.current?.meeting_type === 'GENERAL_ASSEMBLY' ? '' : 'hidden'}>
          <input type="checkbox" data-field="requires_article_comparison" ${row.requires_article_comparison === true ? 'checked' : ''}>
          <span><strong>신구조문 대비표 포함</strong><small>정관·규약·규정을 바꾸는 안건일 때만 선택하세요. 기본값은 사용하지 않음입니다.</small></span>
        </label>
        ${agendaDecisionControl(row)}
        <div class="field" style="grid-column:1/-1;"><label>비공개 안건 메모</label><textarea data-field="private_notes" placeholder="확인할 일과 내부 메모. 문서에는 자동 포함되지 않습니다.">${escapeHtml(row.private_notes || '')}</textarea></div>
        `}
      </div>
    </${assembly?'details':'article'}>
  `).join('');
  if(assembly&&openIndex!==null&&openIndex!==undefined)container.children[Number(openIndex)]?.setAttribute('open','');
  renderAgendaLock();
  renderDocumentEditState();
}

function renderBoardAgendaPrivacy(row){
  return `<div class="board-privacy-fields">
    <label class="board-privacy-choice"><input type="checkbox" data-field="is_confidential" ${row.is_confidential?'checked':''}> 내용 비공개 안건</label>
    <div class="board-privacy-options" ${row.is_confidential?'':'hidden'}>
      <label class="field">조합원 공개용 제목<input maxlength="300" data-field="public_title" placeholder="비공개 안건" value="${escapeHtml(row.public_title||'')}"></label>
      <label class="field">비공개 사유<select data-field="confidential_reason_code"><option value="">선택</option>${BOARD_PRIVACY_REASONS.map(reason=>`<option value="${reason}" ${reason===row.confidential_reason_code?'selected':''}>${reason==='기타'?'기타 (직접 입력)':reason}</option>`).join('')}</select></label>
      <label class="field" data-privacy-detail ${row.confidential_reason_code==='기타'?'':'hidden'}>비공개 사유 입력<input data-field="confidential_reason_detail" maxlength="200" value="${escapeHtml(row.confidential_reason_detail||'')}"></label>
    </div>
  </div>`;
}

function renderAgendaLock() {
  assemblyInbox.draw();
  const known = !!state.agendaLock, locked = !known || state.agendaLock.locked;
  const boardReview = locked && state.current?.meeting_type === 'BOARD' && state.agendaLock?.board_plan_review;
  const boardEditable = boardReview && !['FINAL','CANCELLED'].includes(state.current.status) && !state.current.published_minute_id;
  const closed=state.current?.status==='CANCELLED', badge=$('agendaLockStatus');
  if (!badge) return;
  badge.hidden=!state.current||(!known&&!closed);
  badge.textContent=closed?'회의 무산 · 기록 보관':!known?'':
    boardReview?(boardReview==='changed'?'현재 준비안 변경':'현재 준비안'):locked?'결재 완료 · 잠금':'결재 완료 전';
  badge.title=closed?'미심의 안건은 다음 회의 준비에서 가져올 수 있습니다.':boardReview
    ? (boardReview==='changed'?'현재 준비안 변경 · 결재한 공문은 그대로입니다.'
      : boardReview==='compare'?'현재 준비안 · 결재한 공문과 대조해 주세요.'
        :'현재 준비안 · 수정해도 결재한 공문은 바뀌지 않습니다.')+' '+BOARD_AGENDA_LOCK_REASON
    : known&&locked?AGENDA_LOCK_REASON:'';
  $('meetingLockIssue').hidden=$('refreshAgendaLockButton').hidden=!state.current||known||closed;
  for (const id of ['meetingType','assemblyKind','fiscalYear','meetingNumber','meetingTitle','meetingDate','meetingLocation','startTime','endTime','facilitatorName','chairOfficial','eligibleCount']) {
    $(id).disabled = state.loading || (locked && (!boardEditable || id === 'meetingType'));
  }
  $('addAgendaButton').disabled = state.loading || locked;
  for(const id of ['saveInfoButton','saveAgendasButton','generateAllButton','saveDocumentButton','keepDocumentDraftButton']){
    $(id).disabled=state.loading||!known||closed;
  }
  renderPriorBoardAction();
  $('memberScheduleVisible').disabled=state.loading||state.current?.status==='CANCELLED';
  $('deletePackageButton').disabled = state.loading || locked;
  for(const element of document.querySelectorAll('#assemblyReportEditor input,#assemblyReportEditor select,#assemblyReportEditor textarea,#assemblyReportEditor button')){
    element.disabled=state.loading||!canEditAssemblyBase();
  }
  for (const node of document.querySelectorAll('#agendaList [data-agenda-action],#agendaList [data-field]')) {
    if (node.dataset.agendaAction || ['agenda_kind','title'].includes(node.dataset.field)) {
      node.disabled = state.loading || (locked && (!boardEditable || node.dataset.agendaAction === 'delete' || node.dataset.field === 'title'));
    }
  }
  if (state.activeDocument === 'MATERIALS' && !chapterMode()) protectMaterialAgendas($('documentEditor'), locked, !!boardEditable);
  renderNotHeldState();
}

async function refreshAgendaLock() {
  if (!state.current) return;
  const owner = pdfActionOwner();
  const result = await MeetingPackageService.getAgendaState(owner.packageId);
  if (!pdfActionStillCurrent(owner)) return;
  if (result.error) { state.agendaLock = null; renderAgendaLock(); throw result.error; }
  state.agendaLock = result.data;
  renderAgendaLock();
  if (chapterMode()) renderChapterEditState();
}

function refreshSavedBoardPlan() {
  if (state.current?.meeting_type !== 'BOARD' || !state.agendaLock?.board_plan_review) return;
  const owner = pdfActionOwner(), pending = {...state.agendaLock,board_plan_review:'compare'};
  state.agendaLock = pending;
  renderAgendaLock();
  void MeetingPackageService.getAgendaState(owner.packageId).then(result => {
    if (!pdfActionStillCurrent(owner) || state.agendaLock !== pending || result.error || !result.data?.board_plan_review) return;
    state.agendaLock = result.data;
    renderAgendaLock();
  }).catch(() => {});
}

function collectAgendasFromDom() {
  return [...document.querySelectorAll('.agenda-card')].map((card, index) => {
    const row = state.agendas[index] || {};
    const value = (name) => card.querySelector(`[data-field="${name}"]`)?.value.trim() ?? String(row[name] || '');
    return {
      ...(row.id ? { id: row.id } : {}),
      ...(Array.isArray(row.assembly_board_annexes)?{assembly_board_annexes:row.assembly_board_annexes}:{}),
      ...(row.previous_board_source&&value('agenda_kind')==='REPORT'?{previous_board_source:row.previous_board_source}:{}),
      agenda_kind: value('agenda_kind') || 'DECISION',
      title: state.agendaLock?.locked && state.agendaLock?.board_plan_review ? String(row.title ?? '') : value('title'),
      summary: value('summary'),
      background: value('background'),
      proposal_text: value('proposal_text'),
      office_report: value('office_report'),
      scenario_notes: value('scenario_notes'),
      decision_draft: value('decision_draft'),
      decision_result: row.decision_result || '',
      discussion_notes: row.discussion_notes || '',
      document_notes: value('document_notes'),
      private_notes: value('private_notes'),
      ...(state.current?.meeting_type==='BOARD'?{
        is_confidential: card.querySelector('[data-field="is_confidential"]')?.checked===true,
        public_title:value('public_title'),
        confidential_reason_code:value('confidential_reason_code'),
        confidential_reason_detail:value('confidential_reason_detail')
      }:{}),
      requires_article_comparison: card.querySelector('[data-field="requires_article_comparison"]')?.checked ?? row.requires_article_comparison === true
      ,assembly_decision_type: value('agenda_kind')==='DECISION'?value('assembly_decision_type'):''
    };
  });
}

function updateDocumentModeLabels() {
  const assembly = $('meetingType').value === 'GENERAL_ASSEMBLY';
  $('memberScheduleVisibleField').hidden=assembly;
  const route=guidedRoute();
  const simpleMaterials=!assembly&&state.current?.meeting_type==='BOARD'&&(!route||route.kind==='BOARD'&&['materials','scenario'].includes(route.stage));
  document.body.toggleAttribute('data-board-materials',simpleMaterials);
  renderBoardAgendaState();
  const regularAssembly = assembly && $('assemblyKind').value !== 'EXTRAORDINARY';
  $('assemblyKindField').hidden = !assembly;
  $('fiscalYearField').hidden = !regularAssembly;
  $('auditStepTab').hidden = !regularAssembly;
  $('auditStepPanel').hidden = !regularAssembly;
  $('documentsStepTab').textContent = assembly ? (regularAssembly ? '6. 총회 자료집' : '5. 총회 자료집') : '5. 회의자료';
  $('assemblySourcePanel').hidden = !regularAssembly;
  $('assemblyBookletPanel').hidden = !regularAssembly;
  $('bookPrintHelp').hidden = !assembly||isScenarioDocument();
  $('materialsTab').textContent = assembly ? '📚 총회 자료집' : '📄 이사회 회의자료';
  $('scenarioTab').textContent = '🎙️ 진행 시나리오';
  $('materialsTab').hidden = false;
  $('scenarioTab').hidden = false;
  $('agendaModeNotice').textContent = assembly
    ? (regularAssembly
      ? '안건 순서를 바꾸면 자료집과 진행 시나리오에도 같은 순서로 들어갑니다.'
      : '임시총회에는 감사·결산·배당·사업계획을 자동으로 넣지 않습니다. 이번 임시총회에서 실제로 심의할 의안만 순서대로 적으세요.')
    : '보고·의결·논의할 안건을 적으면 한 장짜리 이사회 회의자료와 진행 시나리오에 반영됩니다.';
  $('documentModeNotice').textContent = assembly
    ? (regularAssembly
      ? '안건에서 정한 순서대로 자료집과 진행 시나리오를 작성합니다.'
      : '임시총회 자료집과 시나리오는 등록한 의안만으로 구성합니다.')
    : '';
  $('documentModeNotice').hidden=!assembly;
  $('generateAllButton').hidden=$('saveDocumentButton').hidden=['FINAL','CANCELLED'].includes(state.current?.status);
  renderMeetingTools();
  if (!regularAssembly && state.currentStep === 'audit') switchStep('documents');
  if (regularAssembly) {
    renderAssemblySourceStatus();
    renderAuditStep({ preserveDraft: true });
  }
}

function defaultFiscalYear(row = state.current) {
  return meetingCalendarYear(row) - 1;
}

function renderFiscalYearOptions(selectedYear = defaultFiscalYear()) {
  const selected = Number(selectedYear || defaultFiscalYear());
  const currentYear = meetingCalendarYear();
  const years = new Set([selected, defaultFiscalYear()]);
  for (let year = currentYear; year >= currentYear - 12; year -= 1) years.add(year);
  $('fiscalYear').innerHTML = [...years]
    .filter((year) => year >= 1900 && year <= 2100)
    .sort((a, b) => b - a)
    .map((year) => `<option value="${year}" ${year === selected ? 'selected' : ''}>${year}년도${year === defaultFiscalYear() ? ' · 총회 개최연도 기준 전년도' : ''}</option>`)
    .join('');
}

function auditRecheckLabel(source) {
  if (source?.audit_report?.status==='DRAFT') return source.audit_financial_state==='changed' ? '결산자료 불일치 · 개정본 초안을 다시 만들어 제출해 주세요.' : '개정본 작성 중 · 감사 제출 전';
  if (source?.audit_financial_state==='pending') return '정정한 결산자료 · 감사 재서명 대기';
  if (source?.audit_financial_state!=='changed') return '';
  if (!source.closing_report) return '결산보고서 재생성 후 감사 재확인 필요';
  return auditReportLocked(source.audit_report)
    ? '결산자료 불일치 · 개정본을 만들어 감사에게 다시 제출해 주세요.'
    : '결산자료 불일치 · 초안을 다시 만들어 감사에게 제출해 주세요.';
}

function renderAssemblySourceStatus() {
  drawAssemblyBase();
  const panel = $('assemblySourcePanel');
  if (!panel || panel.hidden) return;
  const source = state.sourceContext;
  if (!source) {
    $('assemblySourceStatus').innerHTML = '<div class="source-empty">총회 연동 자료를 확인하는 중입니다.</div>';
    return;
  }
  const closing = source.closing || {};
  const closingReport = source.closing_report;
  const audit = source.audit_report;
  const prior = source.previous_minute;
  const dividends = Array.isArray(source.dividend_batches) ? source.dividend_batches : [];
  const returns = Array.isArray(source.eligible_withdrawals) ? source.eligible_withdrawals : [];
  const auditorNames = state.officials
    .filter(row => officialRole(row) === '감사')
    .map(officialName)
    .filter(Boolean);
  const auditSigned = Number(audit?.signature_count || 0);
  const auditTotal = Array.isArray(audit?.signer_ids) ? audit.signer_ids.length : auditorNames.length;
  const cards = [
    ['전차 총회 의사록', prior ? `연결됨 · ${prior.title || '전차 의사록'}` : '확인 필요 · 문서함에서 찾지 못함', !!prior],
    [`${source.fiscal_year}년도 결산`, closingReport
      ? (closing.is_closed ? '회계관리 생성본 연결 · 결산 완료' : '회계관리 생성본 연결 · 결산 완료 전')
      : '연결 필요 · 회계관리에서 결산보고서 생성', !!closingReport && !!closing.is_closed],
    ['감사보고서', auditRecheckLabel(source) || (audit ? `${audit.status === 'CLOSED' ? '서명 완료' : '검토·서명 중'} · ${auditSigned}/${auditTotal}명` : `작성 전 · 감사 ${auditorNames.length}명`), !source.audit_financial_state && audit?.status === 'CLOSED'],
    ['배당·이익처분', dividends.length ? `${dividends.length}개 배당안 자동 포함` : '해당 자료 없음 · 의안 자동 제외', true],
    ['감자·탈퇴 반환', returns.length ? `${returns.length}건 자동 포함` : '총회 의결 대기 없음 · 의안 자동 제외', true]
  ];
  $('assemblySourceStatus').innerHTML = cards.map(([label, detail, ok]) => `
    <div class="source-status-card"><span class="source-status-icon ${ok ? 'ok' : 'wait'}">${ok ? '✓' : '!'}</span><div><strong>${escapeHtml(label)}</strong><small>${escapeHtml(detail)}</small></div></div>
  `).join('');
}

function auditReportLocked(audit = state.sourceContext?.audit_report) {
  return Number(audit?.signature_count || 0) > 0 || audit?.status === 'CLOSED';
}

function generatedAuditDraft(source = state.sourceContext) {
  if (!source?.closing_report || !source?.closing?.is_closed) return '';
  return sanitizeHtml(buildAuditReportDraft({
    row: state.current,
    coopName: state.runtime?.coop_name || state.company.company_name || '협동조합',
    officials: state.officials,
    sourceContext: source
  }));
}

function activeAuditors() {
  return state.officials.filter(row => row.status !== 'inactive' && officialRole(row) === '감사');
}

function auditChangeMethodLabel(value) {
  return ({ PHONE:'전화', IN_PERSON:'대면', MESSENGER:'메신저', OTHER:'기타' })[value] || '기타';
}

function toDateTimeLocalValue(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function formatAuditChangeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('ko-KR', {
    timeZone:'Asia/Seoul', year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit'
  });
}

function renderAuditChangePanel() {
  const panel = $('auditChangePanel');
  if (!panel) return;
  const audit = state.sourceContext?.audit_report;
  panel.hidden = !audit?.id;
  if (panel.hidden) return;

  const auditors = activeAuditors();
  const auditorSelect = $('auditChangeAuditor');
  const selectedAuditor = auditorSelect.value;
  auditorSelect.innerHTML = auditors.length
    ? auditors.map(row => `<option value="${escapeHtml(row.id)}">${escapeHtml(officialName(row))}</option>`).join('')
    : '<option value="">활성 감사를 확인해 주세요</option>';
  if (auditors.some(row => String(row.id) === selectedAuditor)) auditorSelect.value = selectedAuditor;
  if (!$('auditChangeRequestedAt').value) $('auditChangeRequestedAt').value = toDateTimeLocalValue();

  const locked = auditReportLocked(audit);
  $('recordAuditChangeButton').disabled = auditors.length === 0;
  $('recordAuditChangeButton').textContent = locked ? '요청 기록·개정본 만들기' : '수정 요청 기록';
  $('auditChangeWarning').hidden = !locked;
  $('auditChangeWarning').textContent = locked
    ? '이미 전자서명이 시작된 보고서입니다. 기록을 저장하면 기존 서명본은 그대로 보존하고 수정할 수 있는 개정본을 새로 만듭니다. 개정본은 감사 전원의 전자서명을 다시 받아야 합니다.'
    : '';

  const rows = Array.isArray(state.auditChangeRequests) ? state.auditChangeRequests : [];
  $('auditChangeHistorySummary').textContent = `이전 수정 요청 ${rows.length}건`;
  $('auditChangeHistory').innerHTML = rows.length
    ? rows.map(row => `<article class="audit-change-item">
        <div class="audit-change-item-head">
          <strong>${escapeHtml(row.auditor_name || `감사 명단 #${row.requested_auditor_official_id || '-'}`)}</strong>
          <span class="audit-change-chip">${escapeHtml(auditChangeMethodLabel(row.request_method))}</span>
          <span class="audit-change-chip">${escapeHtml(formatAuditChangeTime(row.requested_at))}</span>
          ${row.resulting_report_minute_id ? '<span class="audit-change-chip revision">개정본 생성</span>' : ''}
        </div>
        <p>${escapeHtml(row.request_summary || '')}</p>
      </article>`).join('')
    : '<div class="audit-change-empty">기록된 수정 요청이 없습니다.</div>';
}

function auditExpected(audit) {
  return {id:audit?.id||null,title:audit?.title??null,content:audit?.content??null};
}

let auditReceiptRead=null;
function leaveAuditReviewReceipt(){
  if(auditReceiptRead?.failed)auditReceiptRead=null;
}
function refreshAuditReviewReceipt({force=false}={}){
  const node=$('auditReviewReceipt');
  const report=state.sourceContext?.audit_report?.id,owner=pdfActionOwner();
  if(!report||state.currentStep!=='audit'||window.ExpoRuntimeBridge){node.hidden=true;return;}
  const key=JSON.stringify([owner,report]);
  if(!force&&auditReceiptRead?.key===key){node.textContent=auditReceiptRead.text;node.hidden=!auditReceiptRead.text;return;}
  const request={key,text:'',failed:false};auditReceiptRead=request;node.hidden=true;
  const current=()=>auditReceiptRead===request&&pdfActionStillCurrent(owner)&&state.currentStep==='audit'
    &&state.sourceContext?.audit_report?.id===report;
  const discard=()=>{if(auditReceiptRead===request)auditReceiptRead=null;};
  void boundedMeetingRead(()=>supabase.rpc('erp_assembly_audit_review_request_time',{p_package_id:owner.packageId})).then(({data,error})=>{
    if(!current()){discard();return;}
    if(error)throw error;
    if(!data)return;
    const timestamp=new Date(data);
    if(!Number.isFinite(+timestamp))throw Error('감사보고서 발송 기록 형식이 올바르지 않습니다.');
    request.text='최근 발송 요청일 · '+todayInSeoul(timestamp);
    node.textContent=request.text;node.hidden=false;
  }).catch(()=>{
    if(!current()){discard();return;}
    request.failed=true;
    request.text='검토 요청 발송일을 확인하지 못했어요.';node.textContent=request.text;node.hidden=false;
  });
}

function renderAuditStep({ preserveDraft = true } = {}) {
  const panel = $('auditStepPanel');
  const editor = $('auditDraftEditor');
  if (!panel || panel.hidden || !editor) return;
  const source = state.sourceContext;
  refreshAuditReviewReceipt();
  if (!source) {
    $('auditSourceStatus').innerHTML = '<div class="source-empty">감사보고서 자료를 확인하는 중입니다.</div>';
    if (!preserveDraft || !state.auditDraftDirty) {
      editor.innerHTML = '<div class="audit-draft-empty">결산자료와 감사 명단을 확인하면 감사보고서 초안이 표시됩니다.</div>';
      editor.classList.add('is-empty');
    }
    editor.contentEditable = 'false';
    $('auditDraftState').className = 'audit-draft-state';
    $('auditDraftState').textContent = '자료 확인 중';
    $('resetAuditDraftButton').disabled = true;
    $('requestAuditReviewButton').disabled = true;
    $('openAuditButton').hidden = true;
    $('auditChangePanel').hidden = true;
    return;
  }

  const closing = source.closing || {};
  const closingReport = source.closing_report;
  const audit = source.audit_report;
  const auditors = state.officials
    .filter(row => officialRole(row) === '감사')
    .map(officialName)
    .filter(Boolean);
  const signedCount = Number(audit?.signature_count || 0);
  const signerCount = Array.isArray(audit?.signer_ids) ? audit.signer_ids.length : auditors.length;
  const closingReady = Boolean(closingReport && closing.is_closed);
  const locked = auditReportLocked(audit);
  const cards = [
    [`${source.fiscal_year}년도 결산`, closingReport
      ? (closing.is_closed ? '결산 완료 · 감사보고서 작성 가능' : '결산 완료 전 · 회계관리에서 먼저 마감 필요')
      : '결산보고서 없음 · 회계관리에서 먼저 생성 필요', closingReady],
    ['감사 대상', auditors.length ? `${auditors.join(', ')} · ${auditors.length}명` : '활성 감사 계정을 확인해 주세요.', auditors.length > 0],
    ['전자검토', auditRecheckLabel(source) || (audit
      ? `${audit.status === 'CLOSED' ? '서명 완료' : (signedCount > 0 ? '서명 진행 중' : '검토 문서 준비됨')} · ${signedCount}/${signerCount}명`
      : '아직 요청하지 않음'), Boolean(audit && !source.audit_financial_state)]
  ];
  $('auditSourceStatus').innerHTML = cards.map(([label, detail, ok]) => `
    <div class="source-status-card"><span class="source-status-icon ${ok ? 'ok' : 'wait'}">${ok ? '✓' : '!'}</span><div><strong>${escapeHtml(label)}</strong><small>${escapeHtml(detail)}</small></div></div>
  `).join('');

  if (!preserveDraft || !state.auditDraftDirty) {
    const content = sanitizeHtml(audit?.content || generatedAuditDraft(source));
    if (content) {
      editor.innerHTML = content;
      editor.classList.remove('is-empty');
    } else {
      editor.innerHTML = '<div class="audit-draft-empty">결산을 완료하고 결산보고서를 생성하면 이곳에서 감사보고서 초안을 작성할 수 있습니다.</div>';
      editor.classList.add('is-empty');
    }
    state.auditDraftDirty = false;
    state.auditDraftExpected = auditExpected(audit);
    state.auditDraftRevision = source.audit_financial_state==='changed' ? null : source.financial_revision;
  }

  editor.contentEditable = closingReady && !locked ? 'true' : 'false';
  editor.setAttribute('aria-readonly', closingReady && !locked ? 'false' : 'true');
  editor.classList.toggle('is-locked', locked);
  $('resetAuditDraftButton').disabled = !closingReady || locked;
  $('resetAuditDraftButton').textContent = audit ? '결산자료로 초안 다시 만들기' : '결산자료로 초안 만들기';
  $('requestAuditReviewButton').disabled = !closingReady || locked || auditors.length === 0
    || (!!source.financial_revision && state.auditDraftRevision!==source.financial_revision);
  $('requestAuditReviewButton').textContent = '감사 제출자료 미리보기';
  $('openAuditButton').hidden = !audit?.id || audit.status==='DRAFT';

  const stateBadge = $('auditDraftState');
  stateBadge.className = `audit-draft-state ${audit?.status === 'CLOSED' ? 'signed' : (audit ? 'ready' : '')}`;
  stateBadge.textContent = audit?.status==='DRAFT' ? '개정본 작성 중' : audit?.status === 'CLOSED'
    ? '전자서명 완료'
    : (signedCount > 0 ? `전자서명 진행 중 · ${signedCount}/${signerCount}명` : (audit ? '전자검토 문서 있음' : '전자검토 요청 전'));
  const staleDraft = !locked && closingReady && source.financial_revision && state.auditDraftRevision!==source.financial_revision;
  $('auditDraftHelp').textContent = staleDraft
    ? '결산자료가 바뀌었습니다. 결산자료로 초안을 다시 만들어 주세요.'
    : locked
    ? '감사의 전자서명이 시작되어 보고서 내용이 잠겼습니다. 전자검토 화면에서 진행 상태를 확인할 수 있습니다.'
    : (closingReady
      ? '보고서 본문을 직접 고친 뒤 전자검토 요청을 누르면 현재 내용이 저장되고 감사에게 검토·서명을 요청합니다.'
      : '회계관리에서 해당 연도 결산을 완료하고 결산보고서를 생성해 주세요.');
  renderAuditChangePanel();
}

async function loadAssemblySources({ render = true } = {}) {
  if (!state.current || state.current.meeting_type !== 'GENERAL_ASSEMBLY' || state.current.assembly_kind === 'EXTRAORDINARY') {
    state.sourceContext = null;
    state.auditChangeRequests = [];
    if (render) {
      renderAssemblySourceStatus();
      renderAuditStep({ preserveDraft: true });
    }
    return null;
  }
  const owner=pdfActionOwner();
  const [sourceResult, requestResult] = await Promise.all([
    getAssemblyContext(state.current.id),
    MeetingPackageService.listAuditChangeRequests(state.current.id)
  ]);
  if(!pdfActionStillCurrent(owner))throw Object.assign(new Error('이전 회의 조회를 중단했습니다.'),{code:'MEETING_EDIT_REQUEST_STALE'});
  if (sourceResult.error) throw sourceResult.error;
  if (requestResult.error) throw requestResult.error;
  state.sourceContext = sourceResult.data || null;
  state.auditChangeRequests = requestResult.data || [];
  if (render) {
    renderAssemblySourceStatus();
    renderAuditStep({ preserveDraft: true });
  }
  return state.sourceContext;
}

function chapterMode() {
  return Boolean(state.current && usesChapterEditor(state.current.meeting_type, state.activeDocument));
}

function parseChapters(content) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${String(content || '')}</div>`, 'text/html');
  return [...doc.querySelectorAll('section.meeting-chapter[data-chapter-id]')].map((section, index) => ({
    id: section.dataset.chapterId || `chapter-${index + 1}`,
    title: section.dataset.chapterTitle || `챕터 ${index + 1}`,
    className: section.className || 'meeting-chapter',
    html: section.innerHTML
  }));
}

function composeChapters() {
  return state.chapters.map((chapter) => `<section class="${escapeHtml(chapter.className || 'meeting-chapter')}" data-chapter-id="${escapeHtml(chapter.id)}" data-chapter-title="${escapeHtml(chapter.title)}">${sanitizeHtml(chapter.html)}</section>`).join('');
}

function activeChapterIndex() {
  return Math.max(0, state.chapters.findIndex(chapter => chapter.id === state.activeChapterId));
}

function activeChapterLock() {
  const chapter = state.chapters[activeChapterIndex()];
  if(chapter?.id==='business-report'&&chapter.html?.includes('class="erp-business-report"'))
    return {locked:true,reason:'사업보고는 안건의 사업보고에서 수정하세요.'};
  return getAssemblyChapterEditLock(chapter?.id || '', state.sourceContext);
}

function agendaBillLocked() {
  return state.activeDocument === 'MATERIALS' && (!state.agendaLock || state.agendaLock.locked)
    && String(state.chapters[activeChapterIndex()]?.className || '').split(/\s+/).includes('chapter-bill');
}

function renderChapterEditState() {
  const lock = activeChapterLock();
  const editor = $('chapterEditor');
  const title = $('chapterTitle');
  const notice = $('chapterLockNotice');
  const editable=documentEditingAllowed();
  editor.contentEditable = lock.locked || !editable ? 'false' : 'true';
  editor.setAttribute('aria-readonly', String(lock.locked || !editable));
  editor.classList.toggle('is-locked', lock.locked);
  const agendaLocked = agendaBillLocked();
  if (!lock.locked) protectMaterialAgendas(editor, state.activeDocument === 'MATERIALS' && (!state.agendaLock || state.agendaLock.locked));
  title.readOnly = lock.locked || agendaLocked || !editable;
  title.setAttribute('aria-readonly', title.readOnly ? 'true' : 'false');
  notice.hidden = !lock.locked && !agendaLocked;
  notice.textContent = lock.locked ? lock.reason : agendaLocked ? AGENDA_LOCK_REASON : '';
  const index = activeChapterIndex();
  $('moveChapterUpButton').disabled = !editable || lock.locked || agendaLocked || index === 0;
  $('moveChapterDownButton').disabled = !editable || lock.locked || agendaLocked || index >= state.chapters.length-1;
  $('deleteChapterButton').disabled = !editable || lock.locked || agendaLocked;
  document.querySelectorAll('.rich-toolbar [data-command]').forEach((button) => {
    button.disabled = lock.locked || !editable;
  });
  return lock;
}

function rememberActiveChapter() {
  if (!chapterMode() || !state.chapters.length || !$('chapterEditor')) return;
  if (activeChapterLock().locked) return;
  const index = activeChapterIndex();
  const copy = $('chapterEditor').cloneNode(true);
  clearMaterialAgendaUi(copy);
  state.chapters[index] = {
    ...state.chapters[index],
    title: $('chapterTitle').value.trim() || `챕터 ${index + 1}`,
    html: sanitizeHtml(stripEphemeralSignaturePreviewUrls(copy.innerHTML))
  };
}

function renderChapterList() {
  $('chapterList').innerHTML = state.chapters.map((chapter, index) => `
    <button type="button" class="chapter-item ${chapter.id === state.activeChapterId ? 'active' : ''}" data-chapter-id="${escapeHtml(chapter.id)}">
      <span>${index + 1}</span><strong>${escapeHtml(chapter.title)}</strong>
    </button>`).join('');
}

function formatFileSize(bytes) {
  const size = Number(bytes || 0);
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(size / 1024))}KB`;
}

function activeChapterPdfAttachments() {
  return state.pdfAttachments.filter(row => row.insert_after_chapter_id === activePdfAttachmentAnchor());
}

function activePdfAttachmentAnchor() {
  if (chapterMode() && state.activeChapterId) return state.activeChapterId;
  if (state.current?.meeting_type === 'BOARD' && state.activeDocument === 'MATERIALS') return 'board-materials';
  return '';
}

function renderPdfAttachmentList() {
  if (!$('pdfAttachmentPanel') || !$('pdfAttachmentList')) return;
  const board = state.current?.meeting_type === 'BOARD' && state.activeDocument === 'MATERIALS';
  const available = (state.current?.meeting_type === 'GENERAL_ASSEMBLY' || board)
    && state.activeDocument === 'MATERIALS' && Boolean(activePdfAttachmentAnchor());
  $('pdfAttachmentPanel').hidden = !available;
  if (!available) {
    $('pdfAttachmentList').replaceChildren();
    return;
  }
  $('pdfAttachmentHeading').textContent = board ? '별첨 PDF 붙이기' : '이 챕터 뒤에 PDF 자료 붙이기';
  $('pdfAttachmentHelp').textContent = board ? '붙인 PDF는 아래 별첨 목록에서 관련 안건과 순서를 정할 수 있습니다.' : '별도로 만든 PDF를 붙이면 자료집 인쇄 시 현재 챕터 바로 뒤에 합쳐집니다.';
  const attached=activeChapterPdfAttachments();
  const rows=board?[...new Map([...attached,...state.pdfAttachments.filter(row=>row.inherited)].map(row=>[row.id,row])).values()]:attached;
  $('pdfAttachmentList').innerHTML = rows.length
    ? rows.map(row => `<div class="pdf-attachment-row" data-pdf-attachment-id="${escapeHtml(row.id)}">
        <span class="pdf-icon">📎</span>
        <span class="pdf-meta"><strong>${escapeHtml(row.title)}</strong><small>${Number(row.page_count || 0)}쪽 · ${formatFileSize(row.file_size)}</small></span>
        ${row.inherited?'<span class="pdf-inherited-badge">원본 연결</span><button type="button" class="btn btn-small" data-pdf-action="open-inherited">PDF 보기</button>'
          :'<button type="button" class="btn btn-small btn-danger" data-pdf-action="delete">삭제</button>'}
      </div>`).join('')
    : '<div class="pdf-attachment-empty">첨부한 PDF가 없습니다. 자동 자료가 없는 항목은 그대로 비워 두어도 됩니다.</div>';
  for(const pending of MeetingPackageService.pendingPdfCleanups(pdfActionOwner())){
    const row=document.createElement('div');row.className='pdf-attachment-row';row.dataset.pdfAttachmentId=pending.id;
    const text=document.createElement('span');text.className='pdf-meta';text.textContent=(pending.title||pending.original_filename||'이전 PDF')+' · 제거 결과·파일 정리 확인 대기';
    const button=document.createElement('button');button.type='button';button.className='btn btn-small';button.dataset.pdfAction='delete';button.textContent='제거 결과 다시 확인';
    row.append(text,button);$('pdfAttachmentList').append(row);
  }
}

const boardAnnexDrafts = new Map();
let boardAnnexOwner = '', boardAnnexRevision = 0;
function boardAnnexKey() {
  return state.session?.user?.id && state.runtime?.coop_id && state.current?.id
    ? JSON.stringify([state.session.user.id,state.runtime.coop_id,state.current.id]) : '';
}
function boardAnnexValues() { return ['boardAnnexKind','boardAnnexTitle','boardAnnexBody','boardAnnexAgenda'].map(id=>$(id).value); }
function rememberBoardAnnexDraft() {
  if(!boardAnnexOwner)return;
  const values=boardAnnexValues();
  if(JSON.stringify(values)===JSON.stringify(['RULE','','','common']))boardAnnexDrafts.delete(boardAnnexOwner);
  else boardAnnexDrafts.set(boardAnnexOwner,values);
  $('discardBoardAnnexDraft').disabled=state.loading||!boardAnnexDrafts.has(boardAnnexOwner);
}
function activateBoardAnnexDraft() {
  const key=boardAnnexKey();if(key===boardAnnexOwner)return;
  closeBoardAnnexEdit();
  rememberBoardAnnexDraft();boardAnnexOwner=key;boardAnnexRevision++;
  const values=boardAnnexDrafts.get(key)||['RULE','','','common'];
  ['boardAnnexKind','boardAnnexTitle','boardAnnexBody'].forEach((id,i)=>$(id).value=values[i]);
  renderBoardAnnexAgendaOptions($('boardAnnexAgenda'),values[3]??'common');
  rememberBoardAnnexDraft();
}
function hasUnsavedBoardAnnexDraft() {
  return annexEditDirty() || boardAnnexDrafts.size>0 || (!!boardAnnexOwner && JSON.stringify(boardAnnexValues())!==JSON.stringify(['RULE','','','common']));
}
function clearBoardAnnexDrafts() {
  closeBoardAnnexEdit();
  boardAnnexDrafts.clear();boardAnnexOwner='';boardAnnexRevision++;
  ['boardAnnexKind','boardAnnexTitle','boardAnnexBody'].forEach((id,i)=>$(id).value=i===0?'RULE':'');
  renderBoardAnnexAgendaOptions($('boardAnnexAgenda'),'common');
  $('discardBoardAnnexDraft').disabled=true;
}
async function discardBoardAnnexDraft() {
  const key=boardAnnexOwner,revision=boardAnnexRevision,values=JSON.stringify(boardAnnexValues());
  if(state.loading||!key||!boardAnnexDrafts.has(key))return;
  if(!await window.CoopDialog.confirm('이 초안을 버릴까요?'))return;
  if(state.loading||key!==boardAnnexOwner||key!==boardAnnexKey()||revision!==boardAnnexRevision||values!==JSON.stringify(boardAnnexValues())||window.frameElement?.hidden)return;
  boardAnnexDrafts.delete(key);boardAnnexOwner='';activateBoardAnnexDraft();
  window.ErpWorkspaceResume?.checkpoint($('boardAnnexPanel'));
  $('boardAnnexTitle').focus({preventScroll:true});
}
function renderBoardAnnexPanel() {
  activateBoardAnnexDraft();
  renderBoardAnnexAgendaOptions($('boardAnnexAgenda'),$('boardAnnexAgenda').value);
  $('boardAnnexPanel').hidden = state.current?.meeting_type !== 'BOARD' || state.activeDocument !== 'MATERIALS';
  rememberBoardAnnexDraft();
  renderBoardAnnexLinks();
}

function renderBoardAnnexAgendaOptions(select,value) {
  const labels=boardAttachmentLabels(state.agendas);
  select.replaceChildren();
  for(const [id,title] of [['','연결 안 함'],['common','공통 자료'],...state.agendas.map((a,i)=>[a.id,`${labels[i]} · ${a.title}`])]) {
    const o=document.createElement('option');o.value=id;o.textContent=title;select.append(o);
  }
  if(value&&!['common',...state.agendas.map(a=>a.id)].includes(value)){
    const o=document.createElement('option');o.value=value;o.textContent='이전 안건 · 연결 확인 필요';select.append(o);
  }
  select.value=value;
}
function boardAnnexLocationEditable() {
  return !!state.current&&!!state.agendaLock&&['DRAFT','READY'].includes(state.current.status)&&
    !documentConflicts.has(documentEditKey())&&!documentEditStates.get(documentEditKey())?.closed;
}
function renderBoardAnnexLinks() {
  const list=$('boardAnnexLinks');if(!list)return;
  list.replaceChildren();if(state.current?.meeting_type!=='BOARD'||state.activeDocument!=='MATERIALS')return;
  const editor=$('documentEditor');
  syncBoardPdfMarkers(editor,state.pdfAttachments,state.agendas);
  const inheritedIds=new Set(state.pdfAttachments.filter(row=>row.inherited).map(row=>row.id));
  for(const marker of editor.querySelectorAll('.board-pdf-annex')){
    if(inheritedIds.has(marker.dataset.boardPdfId)){
      marker.querySelector('[data-show-board-pdf]')?.remove();
      continue;
    }
    if(marker.querySelector('[data-show-board-pdf]'))continue;
    const button=document.createElement('button');button.type='button';button.className='btn btn-small';
    button.dataset.showBoardPdf=marker.dataset.boardPdfId;button.textContent='PDF 보기';
    marker.append(button);
  }
  const items=listMeetingAnnexes(editor.innerHTML,state.pdfAttachments,{document,sanitizeHtml});
  const nodes=[...editor.querySelectorAll('.board-text-annex,.board-pdf-annex')].filter(n=>!n.parentElement.closest('.board-text-annex,.board-pdf-annex'));
  const order=new Map(nodes.flatMap((n,i)=>[[n.dataset.boardAnnexId||`text:${nodes.slice(0,i).filter(x=>x.classList.contains('board-text-annex')).length}`,i],...(n.dataset.boardPdfId?[[`pdf:${n.dataset.boardPdfId}`,i]]:[])]));
  items.sort((a,b)=>(order.get(a.id)??order.get('pdf:'+a.pdfId)??1e6)-(order.get(b.id)??order.get('pdf:'+b.pdfId)??1e6));
  for(const item of items){
    const row=document.createElement('div');row.className='board-annex-link-row';row.dataset.annexLink=item.id;
    const title=document.createElement('strong');title.textContent=item.title+(item.kind==='PDF'?' · PDF':'');row.append(title);
    if(item.kind!=='PDF'){
      const edit=document.createElement('button');edit.type='button';edit.className='btn btn-small';
      edit.textContent='수정';edit.dataset.annexEdit=item.id;edit.setAttribute('aria-label',item.title+' 수정');
      row.append(edit);
    }
    const label=document.createElement('label');label.textContent='관련 안건';
    const select=document.createElement('select');select.dataset.annexRelation=item.id;select.setAttribute('aria-label',item.title+' 관련 안건');renderBoardAnnexAgendaOptions(select,item.agendaId);label.append(select);row.append(label);
    const peers=items.filter(x=>x.agendaId===item.agendaId),index=peers.indexOf(item);
    for(const [direction,text]of [[-1,'위로'],[1,'아래로']]){const b=document.createElement('button');b.type='button';b.className='btn btn-small';b.textContent=text;b.dataset.annexMove=item.id;b.dataset.direction=String(direction);b.setAttribute('aria-label',item.title+' '+text);b.dataset.edge=String(direction<0?index===0:index===peers.length-1);row.append(b);}
    list.append(row);
  }
  const allowed=boardAnnexLocationEditable()&&!state.loading;
  list.querySelectorAll('select,button').forEach(n=>n.disabled=!allowed||n.dataset.edge==='true');
}
let annexEdit=null;
function closeBoardAnnexEdit() {
  annexEdit=null;
  $('annexEditDialog').close();
  $('annexEditTitle').value='';
  $('annexEditBody').replaceChildren();
  $('annexEditError').textContent='';
}
function annexEditDirty() {
  return !!annexEdit && (annexEdit.title!==$('annexEditTitle').value.trim() || annexEdit.html!==$('annexEditBody').innerHTML);
}
function textAnnexNode(id) {
  return [...$('documentEditor').querySelectorAll('.board-text-annex')]
    .filter(n=>!n.parentElement.closest('.board-text-annex,.board-pdf-annex'))
    .find((n,i)=>(n.dataset.boardAnnexId||'text:'+i)===id);
}
function openBoardAnnexEdit(id) {
  const owner=pdfActionOwner();
  const current=()=>pdfActionStillCurrent(owner)&&state.current?.meeting_type==='BOARD'&&state.activeDocument==='MATERIALS';
  if(!current()||!boardAnnexLocationEditable())return;
  if(MeetingPackageService.documentEdits.hasPending(owner))throw Error('먼저 이전 저장 결과를 확인해 주세요.');
  const node=textAnnexNode(id);
  const heading=node?.querySelector('.board-annex-heading h1'),body=node?.querySelector('.board-annex-body');
  if(!heading||!body)throw Error('별첨이 바뀌었습니다. 최신 목록에서 다시 선택해 주세요.');
  const title=heading.textContent.trim();
  $('annexEditTitle').value=title;
  $('annexEditBody').innerHTML=sanitizeHtml(body.innerHTML);
  annexEdit={owner,heading,body,title,html:$('annexEditBody').innerHTML,
    basis:documentValue(documentSavedRows.get('MATERIALS')),
    current:()=>current()&&textAnnexNode(id)===node&&node.contains(body)&&node.contains(heading)};
  $('annexEditDialog').showModal();
  $('annexEditTitle').focus();
}
async function saveBoardAnnexEdit() {
  const edit=annexEdit,input=$('annexEditTitle'),title=input.value.trim(),body=$('annexEditBody');
  const error=$('annexEditError');
  if(!edit)return;
  if(!title||!body.textContent.trim()){error.textContent='별첨 제목과 본문을 입력해 주세요.';return;}
  if(!annexEditDirty()){closeBoardAnnexEdit();return;}
  const changed='회의자료가 바뀌었습니다. 수정 내용을 복사한 뒤 최신 문서를 확인해 주세요.';
  const edits=MeetingPackageService.documentEdits,type='MATERIALS',epoch=documentEditEpoch;
  const current=()=>edit===annexEdit&&edit.current()&&epoch===documentEditEpoch&&boardAnnexLocationEditable()
    &&edit.basis===documentValue(documentSavedRows.get(type))&&!edits.hasPending(edit.owner);
  if(!current()){error.textContent=changed;return;}
  let borrowed=false;
  // Opening and cancelling an annex never starts a renewing document lock.
  input.readOnly=true;body.contentEditable='false';
  try{
    if(!documentEditingAllowed()){
      const lease=await edits.manage(edit.owner,type,'acquire');
      borrowed=lease.owned;
      if(!current())return;
      if(!borrowed){error.textContent='다른 담당자의 편집이 끝나면 다시 저장해 주세요.';return;}
      if(edit.basis!==documentValue(lease.document)){error.textContent=changed;return;}
    }
    if(!documentEditingAllowed()){error.textContent='편집권을 다시 확인해 주세요.';return;}
    if(title!==edit.title)edit.heading.textContent=title;
    if(body.innerHTML!==edit.html)edit.body.innerHTML=sanitizeHtml(body.innerHTML);
    const toggle=edit.heading.parentElement.querySelector('.board-annex-toggle');
    toggle?.setAttribute('aria-label',title+(toggle.getAttribute('aria-expanded')==='true'?' 접기':' 펼치기'));
    state.documentDirty=true;
    closeBoardAnnexEdit();
    renderBoardAnnexLinks();
    const saved=await saveActiveDocument({quiet:true});
    if(saved?.confirmed&&pdfActionStillCurrent(edit.owner))await boardPublicationSaved('별첨 수정을 저장했습니다.',edit.owner);
  }catch(e){
    if(edit===annexEdit)error.textContent='편집권을 확인하지 못했습니다. 다시 저장해 주세요.';
    throw e;
  }finally{
    input.readOnly=false;body.contentEditable='true';
    if(borrowed&&pdfActionStillCurrent(edit.owner)&&epoch===documentEditEpoch&&!edits.hasPending(edit.owner)){
      edits.block(edit.owner,type);
      try{await edits.manage(edit.owner,type,'release');}catch(_){/* fenced locally until next acquire */}
    }
  }
}
function pasteBoardAnnexText(event) {
  const sel=window.getSelection(),at=sel?.anchorNode;
  const element=at?.nodeType===1?at:at?.parentElement;
  const body=element?.closest('#annexEditBody,#documentEditor .board-annex-body');
  if(!body||!body.isContentEditable||!body.contains(sel.focusNode))return;
  event.preventDefault();
  const text=event.clipboardData?.getData('text/plain');
  if(!text)return;
  const kind=(body===$('annexEditBody')?annexEdit?.body:body)?.closest('.board-rule-annex')?'RULE':'GENERAL';
  const replace=!body.textContent.trim()||(!sel.isCollapsed&&sel.getRangeAt(0).cloneContents().textContent===body.textContent);
  if(body===$('annexEditBody')&&replace){
    body.innerHTML=boardAnnexBodyHtml(text,kind);
    sel.selectAllChildren(body);sel.collapseToEnd();
  }else if(element.closest('td,th')||!/[\r\n\u2028\u2029]/.test(text)){
    document.execCommand('insertText',false,text);
  }else document.execCommand('insertHTML',false,boardAnnexBodyHtml(text,kind));
}
async function changeBoardAnnexRelation(id,value,direction) {
  const owner=pdfActionOwner(),epoch=documentEditEpoch;
  const current=()=>pdfActionStillCurrent(owner)&&epoch===documentEditEpoch&&state.current?.meeting_type==='BOARD'&&state.activeDocument==='MATERIALS';
  if(!current()||!boardAnnexLocationEditable())return;
  cancelMeetingPdfWarm();
  if(!documentEditingAllowed()){
    await beginDocumentEdit(false);
    if(!current())return;
    if(!documentEditingAllowed()){
      renderBoardAnnexLinks();
      showToast('편집권을 확인한 뒤 별첨의 관련 안건과 순서를 바꿔 주세요.');
      return;
    }
  }
  try{await confirmMaterialEditBasis(owner,current);}
  catch(error){if(current())renderBoardAnnexLinks();throw error;}
  if(!current())return;
  const editor=$('documentEditor');
  syncBoardPdfMarkers(editor,state.pdfAttachments,state.agendas);
  const item=listMeetingAnnexes(editor.innerHTML,state.pdfAttachments,{document,sanitizeHtml}).find(a=>a.id===id);
  if(!item)return;
  let node=item.kind==='PDF'?[...editor.querySelectorAll('.board-pdf-annex')].find(n=>n.dataset.boardPdfId===item.pdfId):[...editor.querySelectorAll('.board-text-annex')].find((n,i)=>(n.dataset.boardAnnexId||`text:${i}`)===id);
  if(!node)return;
  const actualId=node.dataset.boardAnnexId||id;
  let changed;
  if(direction){node.dataset.boardAnnexId ||= crypto.randomUUID();changed=moveMeetingAnnex(editor,node.dataset.boardAnnexId,direction,state.agendas);}
  else changed=setMeetingAnnexLink(editor,actualId,value,state.agendas);
  if(!changed){renderBoardAnnexLinks();return;}
  // Keep the entire affected sibling order, including PDFs that were virtual.
  for(const marker of editor.querySelectorAll('.board-pdf-annex[data-board-pdf-virtual]')){
    if((marker.dataset.boardAgendaId||'')===(node.dataset.boardAgendaId||''))delete marker.dataset.boardPdfVirtual;
  }
  state.documentDirty=true;state.pendingDocuments.add('MATERIALS');decorateBoardAnnexes();renderBoardAnnexLinks();
  const focusId=item.kind==='PDF'?id:node.dataset.boardAnnexId;
  const related=[...$('boardAnnexLinks').querySelectorAll('select')].find(n=>n.dataset.annexRelation===focusId);
  const focus=direction? [...$('boardAnnexLinks').querySelectorAll('[data-annex-move]')].find(n=>n.dataset.annexMove===focusId&&Number(n.dataset.direction)===direction&&!n.disabled)||related:related;
  requestAnimationFrame(()=>{if(current()&&focus?.isConnected)(focus.disabled?related:focus)?.focus({preventScroll:true});});
}

const boardPublicationStage=()=>!window.ExpoRuntimeBridge&&state.current?.meeting_type==='BOARD'&&state.currentStep==='documents'&&
  state.activeDocument==='MATERIALS'&&!pendingSection('documents');
const boardPublicationKey=owner=>JSON.stringify([owner.userId,owner.coopId,owner.packageId,owner.identity]);
const boardPublicationMutable=()=>!!state.agendaLock&&['DRAFT','READY'].includes(state.current?.status);
const boardPublicationVisible=owner=>meetingEntryReady&&!!owner.userId&&!!owner.coopId&&!!owner.packageId
  &&pdfActionStillCurrent(owner)&&boardPublicationStage();
const boardPublicationWriteKey=owner=>'erp:board-material-publication:v1:'+JSON.stringify([owner.userId,owner.coopId,owner.packageId]);
const boardPublicationName=kind=>kind==='publish-member'?'조합원 공개':kind==='publish'||kind==='audience'?'공개':'공개 내리기';
const boardPublicationRecord=data=>!!data&&typeof data.editable==='boolean'&&(data.minute_id===null||typeof data.minute_id==='string')
  &&(data.published_at===null||(!!data.minute_id&&typeof data.published_at==='string'&&Number.isFinite(Date.parse(data.published_at))));
const boardWithdrawRevision=data=>/^[a-f0-9]{64}$/.test(data?.withdraw_revision||'');
const verifiedBoardPublicationResult=(data,write)=>data?.verified===true&&data.request_id===write.id
  &&data.package_id===write.owner.packageId&&data.action===write.kind&&['saved','not_received','processing'].includes(data.state);

function boardPublicationRequestArgs(write,operation) {
  return {p_package_id:write.owner.packageId,p_request:write.id,p_operation:operation,p_action:write.kind};
}

function boardPublicationOutcomeToast(write,data,state) {
  if(state==='not_received'){
    return write.rejection==='PT409'?(write.kind==='withdraw'
      ?'배포본이 바뀌어 공개를 내리지 않았습니다. 최신 자료를 확인해 주세요.'
      :'미리보기 뒤 자료가 바뀌어 공개하지 않았습니다. 다시 미리보기 해 주세요.')
      :write.kind==='withdraw'?'공개 내리기 요청이 접수되지 않았습니다. 현재 배포본을 확인해 주세요.'
      :'공개 요청이 접수되지 않았습니다. 다시 미리보기한 뒤 공개할 수 있습니다.';
  }
  return boardPublicationReached(data,write)
    ?write.kind==='withdraw'?'문서함 공개를 내렸습니다.':write.members
      ?'회의자료를 임원진과 조합원 문서함에 공개했습니다.':'회의자료를 임원진에게 공개했습니다.'
    :'이전 요청은 반영됐고 이후 공개 상태가 바뀌었습니다. 현재 상태를 확인해 주세요.';
}
const boardPublicationReached=(data,write)=>boardPublicationRecord(data)
  &&(write.minuteId==null||write.minuteId===data.minute_id)
  &&(write.kind==='audience'?!!data.published_at&&data.member_visible===write.members&&data.publication_revision===write.revision
    :write.kind==='publish-member'?!!data.published_at&&data.member_visible===true&&data.member_revision===write.revision
    :write.kind==='publish'?!!data.published_at:data.published_at===null&&!!data.minute_id);

function boardPublicationRecovery(data,write) {
  if(boardPublicationReached(data,write))return 'reached';
  if(write.kind==='audience'&&boardPublicationRecord(data)&&typeof data.publication_revision==='string'&&
    (data.publication_revision===write.revision||data.publication_revision!==write.previousPublicationRevision))return 'changed';
  if(write.kind!=='publish-member'||!boardPublicationRecord(data)||
    (write.minuteId!=null&&write.minuteId!==data.minute_id)||typeof data.member_revision!=='string')return '';
  // The server's preview revision includes the previous member publication.
  // A later publication fences this request even if its HTTP reply was lost.
  if(data.member_revision===write.revision||
    (Object.hasOwn(write,'previousMemberRevision')&&data.member_revision!==write.previousMemberRevision))return 'changed';
  return '';
}

function pendingBoardPublication(owner) {
  const key=boardPublicationWriteKey(owner);
  if(boardPublicationWrites.has(key))return boardPublicationWrites.get(key);
  let saved;
  try{saved=JSON.parse(sessionStorage.getItem(key)||'null');}catch(_){return null;}
  if(!saved||typeof saved.id!=='string'||!['publish','publish-member','audience','withdraw'].includes(saved.kind)
    ||(saved.minuteId!==null&&typeof saved.minuteId!=='string'))return null;
  const write={key,id:saved.id,kind:saved.kind,minuteId:saved.minuteId,revision:saved.revision,phase:'unknown',owner,
    protocol:saved.protocol===2&&['audience','withdraw'].includes(saved.kind)?2:1};
  if(saved.previousMemberRevision===null||typeof saved.previousMemberRevision==='string')
    write.previousMemberRevision=saved.previousMemberRevision;
  if(saved.kind==='audience'){write.members=saved.members===true;write.previousPublicationRevision=saved.previousPublicationRevision;}
  boardPublicationWrites.set(key,write);
  return write;
}

function rememberBoardPublicationWrite(write) {
  try{
    sessionStorage.setItem(write.key,JSON.stringify({id:write.id,kind:write.kind,minuteId:write.minuteId,
      revision:write.revision,members:write.members,protocol:write.protocol}));
  }catch(_){return false;}
  boardPublicationWrites.set(write.key,write);
  return true;
}

function forgetBoardPublicationWrite(write) {
  if(boardPublicationWrites.get(write.key)!==write)return false;
  clearTimeout(write.timer);
  boardPublicationWrites.delete(write.key);
  try{if(JSON.parse(sessionStorage.getItem(write.key)||'null')?.id===write.id)sessionStorage.removeItem(write.key);}catch(_){}
  return true;
}

function boardPublicationRpc(name,args,signal) {
  return window.ERPReadDeadline.query(supabase.rpc(name,args),signal);
}

function cancelBoardPublicationStatusRead() {
  const request=boardPublicationRead;
  boardPublicationRead=null;
  request?.controller.abort();
}

function closeBoardPublicationPreview(selection=boardPublicationPreview) {
  if(selection!==boardPublicationPreview)return;
  boardPublicationPreview=null;
  selection?.controller?.abort();
  selection?.stopReader?.();
  clearTimeout(selection?.refreshTimer);
  const dialog=$('boardPublicationPreview');
  if(dialog.open)dialog.close();
  $('boardPublicationPreviewContent').replaceChildren();
  $('boardPublicationAnnexes').replaceChildren();
  $('boardPublicationAnnexes').hidden=true;
}

function invalidateBoardPublicationSurface() {
  boardPublicationSurface=null;
  boardPublication=null;
  cancelBoardPublicationStatusRead();
  closeBoardPublicationPreview();
  $('boardPublicationBar').hidden=true;
  $('boardPublicationBadge').hidden=true;
  $('boardPublicationBadge').textContent='';
  $('boardPublicationBadge').removeAttribute('data-published');
  $('boardPublicationAttention').hidden=true;
  $('boardPublicationStatus').textContent='';
  $('openBoardPublication').hidden=true;
  $('withdrawBoardPublication').hidden=true;
}

function boardPreviewCurrent(selection) {
  return !!selection&&boardPublicationPreview===selection&&$('boardPublicationPreview').open
    &&boardPublicationVisible(selection.owner)&&boardPublicationMutable();
}

function refreshBoardPublicationPreview(publication,write) {
  const selection=boardPublicationPreview;
  if(!boardPreviewCurrent(selection))return;
  const checking=publication?.phase==='reading';
  const statusFailed=publication?.phase==='error';
  const failure=selection.phase==='error';
  const status=$('boardPublicationPreviewStatus');
  status.textContent=write
    ? write.phase==='sending'?'회의자료 공개 요청을 처리하는 중입니다…'
      :checking?'공개 결과를 확인하는 중입니다…':'이전 공개 결과를 확인해 주세요. 공개 요청은 다시 보내지 않습니다.'
    :selection.phase==='reading'?'저장된 회의자료를 불러오는 중…'
      :selection.phase==='reason'?'비공개로 지정한 자료의 사유를 입력해 주세요.'
      :statusFailed?publication.message:checking?'문서함 공개 상태 확인 중…':failure?selection.message:'';
  status.hidden=!status.textContent;
  const retry=$('retryBoardPublicationPreview');
  retry.textContent=write?'공개 결과 다시 확인':statusFailed?'공개 상태 다시 확인':'미리보기 다시 확인';
  retry.hidden=write?write.phase==='sending'||checking:checking||(!statusFailed&&!failure);
  retry.disabled=retry.hidden;
  const confirm=$('confirmBoardPublication');
  confirm.hidden=selection.phase!=='ready';
  confirm.disabled=!!write||checking||state.loading||selection.phase!=='ready'
    ||publication?.phase!=='ready'||!publication.data.editable;
  $('boardPublicationToMembers').disabled=!!write;
  $('boardPublicationAnnexes').inert=!!write;
  $('boardPublicationPreviewViews').querySelectorAll('button').forEach(button=>button.disabled=!!write);
  $('boardPublicationPreviewContent').setAttribute('aria-busy',String(selection.phase==='reading'));
  $('closeBoardPublicationPreview').disabled=false;
}

function renderBoardPublication() {
  const bar=$('boardPublicationBar');
  if(!bar)return;
  const badge=$('boardPublicationBadge');
  const owner=pdfActionOwner();
  if(!boardPublicationVisible(owner)){
    invalidateBoardPublicationSurface();bar.hidden=true;return;
  }
  const key=boardPublicationKey(owner);
  if(boardPublicationSurface!==key){
    invalidateBoardPublicationSurface();
    boardPublicationSurface=key;
  }
  const saved=!!documentSavedRows.get('MATERIALS')?.content_html?.trim();
  const pending=pendingBoardPublication(owner);
  if(boardPublicationPreview&&!boardPreviewCurrent(boardPublicationPreview))closeBoardPublicationPreview();
  bar.hidden=!saved&&!state.current?.published_materials_minute_id&&!pending;
  if(bar.hidden){
    badge.hidden=false;
    badge.textContent='문서함 미공개';
    badge.removeAttribute('data-published');
    $('boardPublicationAttention').hidden=$('openBoardPublication').hidden=$('withdrawBoardPublication').hidden=true;
    renderMeetingTools();
    return;
  }
  const phase=boardPublication?.phase;
  const record=phase==='ready'?boardPublication.data:null;
  const published=!!record?.published_at, editable=boardPublicationMutable()&&record?.editable===true;
  const verb=pending&&boardPublicationName(pending.kind);
  const checking=phase==='reading'||!phase;
  const failed=phase==='error';
  const currentLabel=published?(record.member_visible?'임원진·조합원 공개':'임원진 공개'):'문서함 미공개';
  badge.hidden=!record;
  badge.textContent=record?currentLabel:'';
  badge.toggleAttribute('data-published',published);
  const needsConfirmation=editable&&saved&&state.current.status==='DRAFT';
  $('boardPublicationAttention').hidden=!pending&&!failed&&!needsConfirmation;
  $('boardPublicationStatus').textContent=pending
    ? pending.phase==='sending'?verb+' 요청을 처리하는 중…'
      : checking?verb+' 결과 확인 중…'
      : failed?verb+' 결과를 확인하지 못했습니다.':'현재 상태: '+currentLabel+' · 이전 '+verb+' 요청의 결과는 아직 확인되지 않았습니다.'
    : checking?'문서함 공개 상태 확인 중…'
      :failed?boardPublication.message:needsConfirmation?'문서함에 공개하려면 ‘··· 더보기’에서 ‘자료 확정’을 눌러 주세요.':'';
  const retry=$('retryBoardPublication');
  retry.textContent=pending?'공개 결과 다시 확인':'공개 상태 다시 확인';
  retry.hidden=checking||pending?.phase==='sending'||(!failed&&!pending);
  retry.disabled=retry.hidden;
  $('previewBoardPublication').hidden=!!pending||published||!editable||!saved||needsConfirmation;
  $('previewBoardPublication').disabled=state.loading;
  $('previewBoardMemberPublication').hidden=!!pending||!published||!editable||!saved||needsConfirmation;
  $('previewBoardMemberPublication').disabled=state.loading;
  $('openBoardPublication').hidden=!published;
  $('withdrawBoardPublication').hidden=!!pending||!published||!editable||!boardWithdrawRevision(record);
  $('withdrawBoardPublication').disabled=state.loading;
  refreshBoardPublicationPreview(boardPublication,pending);
  renderMeetingTools();
  if(!phase)void readBoardPublication(owner);
}

function readBoardPublication(owner=pdfActionOwner(),force=false) {
  const key=boardPublicationKey(owner);
  if(boardPublicationSurface!==key||!boardPublicationVisible(owner))return Promise.resolve(null);
  if(!force&&boardPublicationRead?.key===key)return boardPublicationRead.promise;
  cancelBoardPublicationStatusRead();
  const request={key,controller:new AbortController(),write:pendingBoardPublication(owner),promise:null};
  boardPublicationRead=request;
  const current=()=>boardPublicationRead===request&&boardPublicationSurface===key&&boardPublicationVisible(owner);
  boardPublication={key,phase:'reading'};
  request.promise=(async()=>{
    try{
      const write=request.write;
      const checkingReceipt=write?.protocol===2&&write.phase==='unknown';
      const name=checkingReceipt?'erp_board_material_publication_request':'board_meeting_material_publication';
      const args=checkingReceipt?boardPublicationRequestArgs(write,'result'):{p_package_id:owner.packageId};
      const {data:response,error}=await window.ERPReadDeadline.run(signal=>boardPublicationRpc(name,args,signal),
        {signal:request.controller.signal});
      if(!current())return null;
      const data=checkingReceipt?response?.publication:response;
      if(checkingReceipt&&!verifiedBoardPublicationResult(response,write))throw error||new Error();
      if(error||!boardPublicationRecord(data))throw error||new Error();
      boardPublication={key,phase:'ready',data};
      state.current.published_materials_minute_id=data.minute_id;
      if(write?.phase==='unknown'&&pendingBoardPublication(owner)===write){
        if(checkingReceipt){
          if(response.state==='saved'||response.state==='not_received'){
            if(forgetBoardPublicationWrite(write)){
              if(response.state==='saved')signalBoardEdition(data.minute_id||write.minuteId);
              if(boardPublicationPreview?.writeId===write.id)closeBoardPublicationPreview();
              showToast(boardPublicationOutcomeToast(write,data,response.state));
            }
          }
        }else {
          // Never fabricate a receipt for a request from an older tab.
          const outcome=boardPublicationRecovery(data,write);
          if(outcome==='reached'&&forgetBoardPublicationWrite(write)){
            signalBoardEdition(data.minute_id||write.minuteId);
            if(boardPublicationPreview?.writeId===write.id)closeBoardPublicationPreview();
            showToast('이전 요청이 반영된 상태입니다. 현재 공개 범위를 확인해 주세요.');
          }
        }
      }
      return data;
    }catch(error){
      if(current())boardPublication={key,phase:'error',message:error?.code==='ERP_READ_TIMEOUT'
        ?'문서함 공개 상태 조회가 지연되었습니다.':'문서함 공개 상태를 확인하지 못했습니다.'};
      return null;
    }finally{
      if(current()){boardPublicationRead=null;renderBoardPublication();}
    }
  })();
  renderBoardPublication();
  return request.promise;
}

async function boardPublicationSaved(message,owner=pdfActionOwner()) {
  const prior=boardPublication?.key===boardPublicationKey(owner)?boardPublication.data:null;
  const isLinked=state.current?.published_materials_minute_id||prior?.published_at;
  if(!boardPublicationVisible(owner)||!isLinked){if(pdfActionStillCurrent(owner))showToast(message);return;}
  const data=await readBoardPublication(owner,true);
  if(boardPublicationVisible(owner))showToast(message+(data?.published_at&&prior?.member_visible&&!data.member_visible
    ?' 조합원에게 다시 공개하려면 변경된 자료를 미리 확인해 주세요.':''));
}
function hasUnpublishedBoardChanges() {
  return state.documentDirty||state.pendingDocuments.has('MATERIALS')||state.infoDirty||state.agendaDirty||
    MeetingPackageService.documentEdits.hasPending(pdfActionOwner())||pendingPdfDrafts.has(pendingPdfKey('board-materials'));
}
async function openSavedBoardPdf(source,current=()=>true,signal) {
  const scope=activeMeetingPdfScope(pdfActionOwner());
  signal?.throwIfAborted();
  const surface=[state.currentStep,state.activeDocument,state.activeChapterId,location.href];
  const candidate=typeof source==='function'?null:source.storage_path;
  const duplicate=[...meetingPdfViewers].find(viewer=>viewer.scope===scope&&viewer.path===candidate&&candidate&&viewer.loading&&!viewer.popup.closed);
  if(duplicate){duplicate.popup.focus();return;}
  const popup=window.open('','_blank');
  if(!popup)throw Error('팝업을 허용한 뒤 다시 시도해 주세요.');
  popup.opener=null;popup.document.body.textContent='PDF를 불러오는 중입니다…';
  const controller=new AbortController();
  let timer;
  const viewer={popup,scope,path:candidate,loading:true,url:null,navigating:false,disposed:false,dispose(close){
    if(viewer.disposed)return;viewer.disposed=true;
    controller.abort(pdfAbort());clearInterval(timer);signal?.removeEventListener('abort',abort);
    if(viewer.url)URL.revokeObjectURL(viewer.url);
    viewer.url=null;meetingPdfViewers.delete(viewer);
    if(close&&!popup.closed)popup.close();
  }};
  const abort=()=>viewer.dispose(true);
  const active=()=>!viewer.disposed&&!popup.closed&&current()&&surface[0]===state.currentStep
    &&surface[1]===state.activeDocument&&surface[2]===state.activeChapterId&&surface[3]===location.href;
  const check=readSignal=>{if(!active())throw pdfAbort();checkMeetingPdfScope(scope,readSignal);};
  meetingPdfViewers.add(viewer);
  signal?.addEventListener('abort',abort,{once:true});
  popup.addEventListener('pagehide',()=>{if(!viewer.navigating)viewer.dispose(false);},{once:true});
  popup.document.addEventListener('keydown',event=>{if(event.key==='Escape')abort();});
  timer=setInterval(()=>{if(popup.closed||viewer.loading&&!active())viewer.dispose(!popup.closed);},250);
  try{
    const blob=await window.ERPReadDeadline.run(async readSignal=>{
      check(readSignal);
      if(typeof source==='function')viewer.path=await source(readSignal);
      check(readSignal);
      return readMeetingPdfBlob(viewer.path,scope,readSignal);
    },{signal:controller.signal,timeoutMs:PDF_OPEN_TIMEOUT});
    check(controller.signal);
    viewer.url=URL.createObjectURL(blob);viewer.loading=false;viewer.navigating=true;
    popup.location.replace(viewer.url);
  }catch(error){
    const cancelled=error?.name==='AbortError'||!active();
    viewer.dispose(true);
    if(!cancelled&&!meetingPdfAccessDenied(error))throw Error(error?.code==='ERP_READ_TIMEOUT'
      ?'첨부 PDF 조회가 지연되었습니다. 다시 눌러 주세요.':'첨부 PDF를 불러오지 못했습니다. 다시 눌러 주세요.');
  }
}

function canBeginBoardPublication(owner,kind) {
  return boardPublicationVisible(owner)&&boardPublicationMutable()&&!state.loading&&!pendingBoardPublication(owner)
    &&boardPublication?.key===boardPublicationKey(owner)&&boardPublication.phase==='ready'&&boardPublication.data.editable
    &&((kind==='audience'&&state.current.status==='READY')||kind==='withdraw'&&!!boardPublication.data.published_at&&boardWithdrawRevision(boardPublication.data));
}

function renderMemberAnnexChoices(annexes){
  const list=$('boardPublicationAnnexes');list.replaceChildren();
  list.hidden=!annexes.length;
  for(const annex of annexes){
    const row=document.createElement('div'),title=document.createElement('strong');
    row.className='board-publication-choice';row.dataset.annexChoice=annex.key;
    title.className='board-publication-choice__title';
    title.textContent=['별첨 '+annex.ordinal,annex.title].filter(Boolean).join(' · ');row.append(title);
    if(['COMMON','PUBLIC'].includes(annex.base_scope)){
      const controls=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input'),reason=document.createElement('select');
      controls.className='board-publication-choice__controls';label.className='board-privacy-choice';
      const detail=document.createElement('input');detail.type='text';detail.maxLength=200;detail.placeholder='비공개 사유';
      input.type='checkbox';input.checked=!!annex.rule;input.dataset.annexPrivate='';
      label.append(input,document.createTextNode('조합원 비공개'));
      reason.setAttribute('aria-label',title.textContent+' 비공개 사유');
      reason.append(new Option('비공개 사유 선택',''));
      for(const name of BOARD_PRIVACY_REASONS)reason.append(new Option(name,name));
      if(annex.rule?.reason_code==='legacy_scope')reason.append(new Option('기존 공개 범위','legacy_scope'));
      reason.value=annex.rule?.reason_code||'';reason.hidden=!input.checked;
      detail.value=annex.rule?.reason_detail||'';detail.hidden=!input.checked||reason.value!=='기타';
      detail.setAttribute('aria-label',title.textContent+' 기타 비공개 사유');
      controls.append(label,reason,detail);row.append(controls);
    }else{
      const status=document.createElement('span');
      status.textContent=annex.base_scope==='PRIVATE'?'조합원 비공개 · '+(annex.reason||'비공개 안건'):'조합원 비공개 · 안건 연결 확인 필요';
      row.append(status);
    }
    list.append(row);
  }
}

function showBoardPublicationView(selection){
  if(!boardPreviewCurrent(selection)||!selection.data)return;
  const {reader,data,view,owner}=selection,model=data[view],host=$('boardPublicationPreviewContent');
  for(const button of $('boardPublicationPreviewViews').querySelectorAll('button')){
    button.setAttribute('aria-pressed',String(button.dataset.boardView===view));
  }
  selection.stopReader?.();
  const style=document.createElement('style'),body=document.createElement('div');
  style.textContent=reader.boardMaterialPrintCss;
  const scroll=host.scrollTop;host.replaceChildren(style,body);
  // This draft belongs to the editor. Never send its unredacted titles or
  // reasons to the member representation, which only renders the RPC copy.
  const groups={REPORT:['보고',0],DECISION:['의결',0],DISCUSSION:['토의',0],OTHER:['기타',0]};
  const confidentialAgendas=view==='executive'?(state.agendas||[]).flatMap(agenda=>{
    const group=Object.hasOwn(groups,agenda.agenda_kind)?groups[agenda.agenda_kind]:groups.OTHER;
    const number=group[0]+' 제'+(++group[1])+'호';
    if(!agenda.is_confidential)return [];
    return [{id:agenda.id,title:agenda.title,number,
      reason:agenda.confidential_reason_code==='기타'?agenda.confidential_reason_detail:agenda.confidential_reason_code}];
  }):[];
  const title=String(model.title||'').trim()||data.member?.title;
  selection.stopReader=reader.renderBoardMaterial(body,{title,content:model.content,files:model.files||[],
    privacy:view==='executive'?data.annexes:[],confidentialAgendas,current:()=>boardPreviewCurrent(selection)&&selection.data===data&&selection.view===view,
    loadPdf:async(file,{signal})=>{
      const scope=activeMeetingPdfScope(owner);
      const {data:path,error}=await boardPublicationRpc('preview_board_meeting_material_pdf_path',{
        p_package_id:owner.packageId,p_attachment_id:file.id,p_preview_revision:data.original_revision
      },signal);
      if(error){blockMeetingPdfDenied(error,scope);throw Error('BOARD_PDF');}
      if(signal.aborted||!path)throw Error('BOARD_PDF');
      return readMeetingPdfBlob(path,scope,signal);
    }});
  host.scrollTop=scroll;
}

async function readBoardPublicationPreview(selection,initial=false){
  if(!boardPreviewCurrent(selection))return;
  const {owner}=selection,controller=new AbortController();
  selection.controller?.abort();selection.controller=controller;
  selection.phase='reading';selection.revision=null;
  refreshBoardPublicationPreview(boardPublication,null);
  const current=()=>boardPreviewCurrent(selection)&&selection.controller===controller&&!controller.signal.aborted;
  try{
    const [{data,error},reader]=await window.ERPReadDeadline.run(signal=>Promise.all([
      boardPublicationRpc('preview_board_materials_audience',{p_package_id:owner.packageId,p_members:selection.members,p_annex_rules:selection.rules},signal),
      loadBoardMaterialReader()
    ]),{signal:controller.signal});
    if(!current())return;
    if(error||!data?.revision||!data.member?.content||!data.executive?.content||!Array.isArray(data.annexes))throw error||new Error();
    const annexIdentity=rows=>rows?.map(a=>[a.key,a.base_scope,a.title,a.ordinal,a.base_scope==='PRIVATE'?a.reason:'']);
    if(initial||JSON.stringify(annexIdentity(selection.data?.annexes))!==JSON.stringify(annexIdentity(data.annexes)))
      renderMemberAnnexChoices(data.annexes);
    selection.data=data;selection.reader=reader;
    selection.members=data.member_visible;selection.rules=data.rules;selection.revision=data.revision;
    selection.previousPublicationRevision=data.previous_publication_revision;
    $('boardPublicationToMembers').checked=selection.members;
    showBoardPublicationView(selection);selection.phase='ready';
  }catch(error){
    if(!current())return;
    selection.phase='error';selection.message=error?.code==='ERP_READ_TIMEOUT'?'회의자료 미리보기 조회가 지연되었습니다.'
      :'회의자료를 미리 볼 수 없습니다. 저장된 회의자료를 확인한 뒤 다시 시도해 주세요.';
  }finally{if(current())refreshBoardPublicationPreview(boardPublication,pendingBoardPublication(owner));}
}

function queueBoardPrivacyPreview(selection){
  if(!boardPreviewCurrent(selection)||pendingBoardPublication(selection.owner))return;
  selection.controller?.abort();clearTimeout(selection.refreshTimer);
  const rules={};let valid=true;
  for(const row of $('boardPublicationAnnexes').querySelectorAll('[data-annex-choice]')){
    const check=row.querySelector('[data-annex-private]');
    if(!check)continue;
    const reason=row.querySelector('select'),detail=row.querySelector('input[type=text]');
    reason.hidden=!check.checked;detail.hidden=!check.checked||reason.value!=='기타';
    if(!check.checked)continue;
    const value=detail.value.trim();
    if(!reason.value||(reason.value==='기타'&&!value)){valid=false;continue;}
    rules[row.dataset.annexChoice]={reason_code:reason.value,...(reason.value==='기타'?{reason_detail:value}:{})};
  }
  selection.revision=null;
  if(valid)selection.rules=rules;
  selection.phase=valid?'reading':'reason';
  refreshBoardPublicationPreview(boardPublication,null);
  if(valid)selection.refreshTimer=setTimeout(()=>void readBoardPublicationPreview(selection),180);
}

function openBoardPublicationPreview(){
  const owner=pdfActionOwner(),dialog=$('boardPublicationPreview');
  if(!canBeginBoardPublication(owner,'audience')||dialog.open)return;
  if(hasUnpublishedBoardChanges()){showToast('수정한 회의자료를 먼저 저장한 뒤 공개해 주세요.');return;}
  const publication=boardPublication.data;
  const members=publication.minute_id===null||publication.member_visible===true;
  const selection={owner,members,rules:null,view:members?'member':'executive',phase:'reading'};
  boardPublicationPreview=selection;
  $('boardPublicationToMembers').checked=members;
  const host=$('boardPublicationPreviewContent');
  host.replaceChildren();dialog.showModal();$('boardPublicationToMembers').focus({preventScroll:true});
  void readBoardPublicationPreview(selection,true);
}

function checkBoardPublicationAgain() {
  const owner=pdfActionOwner();
  if(!boardPublicationVisible(owner)||pendingBoardPublication(owner)?.phase==='sending'||boardPublicationRead)return;
  void readBoardPublication(owner);
}

function signalBoardEdition(id){
  if(!id)return;
  for(const name of ['board-minute-publication','governance-index']){
    try{const channel=new BroadcastChannel(name);channel.postMessage(id);channel.close();}catch(_){}
  }
}
function finishBoardPublicationWrite(write,response) {
  if(boardPublicationWrites.get(write.key)!==write)return;
  const {data,error}=response||{};
  clearTimeout(write.timer);
  const owner=pdfActionOwner();
  const current=()=>boardPublicationWriteKey(owner)===write.key&&boardPublicationVisible(owner);
  if(!error&&verifiedBoardPublicationResult(data,write)&&data.state==='saved'){
    signalBoardEdition(data.publication?.minute_id||write.minuteId);
    forgetBoardPublicationWrite(write);
    if(!current())return;
    if(boardPublicationPreview?.writeId===write.id)closeBoardPublicationPreview();
    void readBoardPublication(owner,true).then(result=>{
      if(current()&&!pendingBoardPublication(owner))
        showToast(result&&boardPublication?.data===result?boardPublicationOutcomeToast(write,result,'saved')
          :'요청은 반영했습니다. 현재 공개 상태를 다시 확인해 주세요.');
    });
    return;
  }
  const firstCheck=write.phase==='sending';
  if(['PT409','42501','22023'].includes(error?.code))write.rejection=error.code;
  write.phase='unknown';
  // The server proves this request's outcome and fences a late, unreceived
  // request. Transport failure or the contents of a different copy prove neither.
  if(current()&&(firstCheck||!boardPublicationRead&&write.rejection))void readBoardPublication(owner,true);
}

function startBoardPublicationWrite(owner,kind,selection=null) {
  if(!canBeginBoardPublication(owner,kind))return;
  const write={id:crypto.randomUUID(),key:boardPublicationWriteKey(owner),kind,
    minuteId:boardPublication.data.minute_id,revision:kind==='withdraw'?boardPublication.data.withdraw_revision:selection?.revision,
    phase:'sending',owner,protocol:2};
  if(kind==='audience'){
    write.members=selection.members;write.previousPublicationRevision=selection.previousPublicationRevision;
  }
  if(!rememberBoardPublicationWrite(write)){showToast('공개 요청 확인 정보를 저장하지 못했습니다. 다시 열어 주세요.');return;}
  if(selection)selection.writeId=write.id;
  renderBoardPublication();
  write.timer=setTimeout(()=>finishBoardPublicationWrite(write),10000);
  const args={...boardPublicationRequestArgs(write,'commit'),p_revision:write.revision};
  if(kind==='audience'){args.p_members=selection.members;args.p_annex_rules=selection.rules;}
  // Do not abort a write on timeout or when closing the dialog: its terminal response can still arrive.
  void Promise.resolve().then(()=>{
    if(!boardPublicationVisible(owner)){
      forgetBoardPublicationWrite(write);
      if(selection?.writeId===write.id)selection.writeId=null;
      return null;
    }
    const rpc=supabase.rpc('erp_board_material_publication_request',args);
    return typeof rpc.retry==='function'?rpc.retry(false):rpc;
  })
    .then(result=>finishBoardPublicationWrite(write,result),()=>finishBoardPublicationWrite(write));
}

function confirmBoardPublication(){
  const selection=boardPublicationPreview;
  if(!boardPreviewCurrent(selection)||selection.phase!=='ready'||!selection.revision)return;
  if(hasUnpublishedBoardChanges()){showToast('수정한 회의자료를 저장하고 다시 미리보기 해 주세요.');return;}
  startBoardPublicationWrite(selection.owner,'audience',selection);
}

async function withdrawBoardPublication(){
  const owner=pdfActionOwner(),publication=boardPublication;
  if(!canBeginBoardPublication(owner,'withdraw')||!await window.CoopDialog.confirm('문서함에서 이사회 회의자료 공개를 내릴까요?')
    ||boardPublication!==publication)return;
  startBoardPublicationWrite(owner,'withdraw');
}

function normalizeBoardMaterialsHtml(value) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = sanitizeHtml(value);
  const paper = wrapper.querySelector('.board-one-paper');
  if (!paper) return wrapper.innerHTML;
  paper.querySelector(':scope > .meeting-org-info')?.remove();
  const memoHeading = [...paper.querySelectorAll(':scope > h2')]
    .find(node => node.textContent.trim().replace(/[\[\]]/g, '') === '메모');
  if (memoHeading && !paper.querySelector(':scope > .board-memo-space')) {
    const space = document.createElement('div');
    space.className = 'board-memo-space';
    space.setAttribute('aria-label', '회의 중 메모할 공간');
    space.innerHTML = '<div class="board-memo-line"></div>'.repeat(6);
    const following = memoHeading.nextElementSibling;
    (following?.matches('p') ? following : memoHeading).insertAdjacentElement('afterend', space);
  }
  return wrapper.innerHTML;
}

function regeneratedDocumentPayload(row, existing = {}) {
  const content_html = sanitizeHtml(row.content);
  if (state.current?.meeting_type !== 'BOARD' || row.type !== 'MATERIALS') {
    return { content_html, manually_edited: false };
  }
  const saved = document.createElement('div');
  saved.innerHTML = sanitizeHtml(existing.content_html || '');
  const annexes = [...saved.querySelectorAll('.board-text-annex,.board-pdf-annex')]
    .filter(node => !node.parentElement.closest('.board-text-annex,.board-pdf-annex'));
  if (!annexes.length) return { content_html, manually_edited: false };
  const generated = document.createElement('div');
  generated.innerHTML = content_html;
  generated.querySelectorAll('.board-text-annex,.board-pdf-annex').forEach(node => node.remove());
  for (const annex of annexes) {
    annex.classList.remove('is-collapsed');
    generated.append(annex);
  }
  // Annex title/body belongs to this document, not the automatically generated agenda.
  // Keep the latest editor snapshot, including explicit removals and deliberate duplicate text.
  orderMeetingAnnexes(generated,state.agendas);
  return { content_html: generated.innerHTML, manually_edited: true };
}

function decorateBoardAnnexes({ expandNode = null } = {}) {
  if (state.current?.meeting_type !== 'BOARD' || state.activeDocument !== 'MATERIALS') return;
  const sections = [...$('documentEditor').querySelectorAll('.board-text-annex')];
  sections.forEach((section, index) => {
    const header = section.querySelector('.board-annex-heading');
    if (!header || header.querySelector('.board-annex-toggle')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'board-annex-toggle';
    button.contentEditable = 'false';
    const expanded = expandNode===section;
    section.classList.toggle('is-collapsed', !expanded);
    button.setAttribute('aria-expanded', String(expanded));
    button.setAttribute('aria-label', `${header.querySelector('h1')?.textContent.trim() || '별첨'} ${expanded ? '접기' : '펼치기'}`);
    button.textContent = expanded ? '접기' : '펼치기';
    header.append(button);
  });
}

function currentBoardEditorHtml() {
  const copy = $('documentEditor').cloneNode(true);
  copy.querySelectorAll('[data-board-pdf-virtual]').forEach(node=>node.remove());
  if(isScenarioDocument())copy.querySelectorAll('[data-scenario-speaker]').forEach(node=>node.removeAttribute('data-scenario-speaker'));
  clearMaterialAgendaUi(copy);
  copy.querySelectorAll('.board-annex-toggle').forEach(button => button.remove());
  copy.querySelectorAll('.board-text-annex.is-collapsed').forEach(section => section.classList.remove('is-collapsed'));
  if(state.current?.meeting_type==='BOARD'&&state.activeDocument==='MATERIALS')orderMeetingAnnexes(copy,state.agendas);
  const html = sanitizeHtml(copy.innerHTML);
  return state.current?.meeting_type === 'BOARD' && state.activeDocument === 'MATERIALS'
    ? normalizeBoardMaterialsHtml(html)
    : html;
}

async function addBoardTextAnnex() {
  if (state.current?.meeting_type !== 'BOARD' || state.activeDocument !== 'MATERIALS') return;
  if(!['DRAFT','READY'].includes(state.current.status))throw new Error('완료되거나 무산된 회의의 원본에는 별첨을 추가할 수 없습니다.');
  const owner=pdfActionOwner(),epoch=documentEditEpoch,revision=boardAnnexRevision,values=JSON.stringify(boardAnnexValues());
  const current=()=>pdfActionStillCurrent(owner)&&epoch===documentEditEpoch&&state.activeDocument==='MATERIALS'&&revision===boardAnnexRevision&&values===JSON.stringify(boardAnnexValues());
  if(MeetingPackageService.documentEdits.hasPending(owner))throw new Error('이전 저장 결과를 먼저 확인한 뒤 별첨을 넣어 주세요.');
  if(!$('boardAnnexTitle').value.trim()||!$('boardAnnexBody').value.trim())throw new Error('별첨 제목과 본문을 입력해 주세요.');
  if(!documentEditingAllowed()){
    await beginDocumentEdit(false);
    if(!current())return;
    if(!documentEditingAllowed())throw new Error(documentConflicts.has(documentEditKey())
      ? '저장된 회의자료와 작성 중인 초안을 먼저 확인해 주세요.'
      : '다른 담당자가 회의자료를 편집 중입니다. 편집이 끝나면 다시 넣어 주세요.');
  }
  if(!current())return;
  const editor = $('documentEditor');
  const title = $('boardAnnexTitle').value.trim();
  const body = $('boardAnnexBody').value.trim();
  const number = Math.max(0, ...[...editor.querySelectorAll('.board-text-annex')]
    .map(section => Number(section.dataset.boardAnnexNumber) || 0)) + 1;
  const html = buildBoardTextAnnex({ title, body, kind: $('boardAnnexKind').value, number });
  const fragment=document.createElement('div');fragment.innerHTML=sanitizeHtml(html);
  const added=fragment.firstElementChild;added.dataset.boardAnnexId=crypto.randomUUID();
  const agenda=$('boardAnnexAgenda').value;
  if(agenda&&agenda!=='common'&&!state.agendas.some(a=>a.id===agenda))throw new Error('관련 안건을 다시 선택해 주세요.');
  if(agenda)added.dataset.boardAgendaId=agenda;
  editor.append(added);orderMeetingAnnexes(editor,state.agendas);
  decorateBoardAnnexes({ expandNode:added });
  state.documentDirty = true;
  $('boardAnnexTitle').value = '';
  $('boardAnnexBody').value = '';
  $('boardAnnexKind').value = 'RULE';$('boardAnnexAgenda').value='common';boardAnnexRevision++;rememberBoardAnnexDraft();renderBoardAnnexLinks();
  added.scrollIntoView({ block: 'nearest' });
  try {
    const saved=await saveActiveDocument({ quiet: true });
    if(!saved?.confirmed||!pdfActionStillCurrent(owner))return;
  } catch (error) {
    throw new Error('별첨은 화면에 추가됐지만 저장되지 않았습니다. 회의 전 자료 전체 저장을 다시 눌러 주세요.', { cause: error });
  }
  await boardPublicationSaved('별첨을 회의자료에 넣고 저장했습니다.',owner);
}

function renderActiveChapter() {
  if (!state.chapters.length) {
    $('chapterTitle').value = '';
    $('chapterEditor').className = 'rich-editor chapter-preview';
    $('chapterEditor').innerHTML = '<p>자료집 챕터가 없습니다.</p>';
    $('chapterPosition').textContent = '';
    $('chapterLockNotice').hidden = true;
    $('chapterEditor').contentEditable = 'false';
    renderChapterList();
    renderPdfAttachmentList();
    return;
  }
  const index = activeChapterIndex();
  const chapter = state.chapters[index];
  state.activeChapterId = chapter.id;
  $('chapterTitle').value = chapter.title;
  const chapterClasses = String(chapter.className || '')
    .split(/\s+/)
    .filter(name => /^chapter-[a-z0-9-]+$/i.test(name));
  $('chapterEditor').className = ['rich-editor', 'chapter-preview', ...chapterClasses].join(' ');
  $('chapterEditor').innerHTML = sanitizeHtml(chapter.html);
  void hydrateSignaturePreviews($('chapterEditor'));
  $('chapterPosition').textContent = `${index + 1} / ${state.chapters.length}`;
  $('previousChapterButton').disabled = index === 0;
  $('nextChapterButton').disabled = index >= state.chapters.length - 1;
  const lock = renderChapterEditState();
  $('moveChapterUpButton').disabled = !documentEditingAllowed() || lock.locked || agendaBillLocked() || index === 0;
  $('moveChapterDownButton').disabled = !documentEditingAllowed() || lock.locked || agendaBillLocked() || index >= state.chapters.length - 1;
  $('deleteChapterButton').disabled = !documentEditingAllowed() || lock.locked || agendaBillLocked();
  renderChapterList();
  renderPdfAttachmentList();
}

function renderScenarioSpeakerView(editor,enabled){
  editor.toggleAttribute('data-scenario-reading',enabled);
  if(!enabled)return;
  if(!$('meetingScenarioSpeakerStyles')){
    const style=document.createElement('style');
    style.id='meetingScenarioSpeakerStyles';style.textContent=scenarioSpeakerCss;document.head.append(style);
  }
  markScenarioSpeakers(editor,scenarioFacilitatorName());
}

function renderActiveDocument() {
  const scenario=isScenarioDocument();
  const boardScenario=scenario&&state.current?.meeting_type==='BOARD';
  const doc = activeDocumentRow() || {};
  renderEditorHeader();
  renderScenarioNotesPrintOption();
  $('bookPrintHelp').hidden=scenario||state.current?.meeting_type!=='GENERAL_ASSEMBLY';
  const title = doc.title || defaultDocumentTitle(state.activeDocument);
  $('documentTitle').value = boardScenario ? unifiedScenarioTitle(title) : title;
  const useChapters = chapterMode();
  $('documentEditor').hidden = useChapters;
  $('chapterLayout').hidden = !useChapters;
  if (useChapters) {
    state.chapters = parseChapters(assemblyBookletView(doc.content_html || ''));
    if (!state.chapters.length) {
      const generated = generatedDocumentRows().find(row => row.type === 'MATERIALS');
      state.chapters = parseChapters(generated?.content || '');
      const legacyContent = sanitizeHtml(doc.content_html || '').trim();
      if (legacyContent) {
        state.chapters.push({
          id: `legacy-draft-${Date.now()}`,
          title: '이전 자료 초안',
          className: 'meeting-chapter chapter-legacy',
          html: `<h1>이전 자료 초안</h1>${legacyContent}`
        });
      }
    }
    if (!state.chapters.some(chapter => chapter.id === state.activeChapterId)) state.activeChapterId = state.chapters[0]?.id || null;
    renderActiveChapter();
  } else {
    state.chapters = [];
    state.activeChapterId = null;
    $('chapterList').replaceChildren();
    $('chapterTitle').value = '';
    $('chapterEditor').className = 'rich-editor chapter-preview';
    $('chapterEditor').replaceChildren();
    $('chapterLockNotice').hidden = true;
    $('chapterTitle').readOnly = false;
    document.querySelectorAll('.rich-toolbar [data-command]').forEach((button) => { button.disabled = false; });
    $('chapterPosition').textContent = '';
    renderPdfAttachmentList();
    const body=doc.content_html || '';
    const editor=$('documentEditor');
    editor.innerHTML = state.current?.meeting_type === 'BOARD' && state.activeDocument === 'MATERIALS'
      ? normalizeBoardMaterialsHtml(body)
      : sanitizeHtml(boardScenario?scenarioBodyForDisplay(body):body);
    renderScenarioSpeakerView(editor,scenario);
    if(state.current?.meeting_type==='BOARD'&&state.activeDocument==='MATERIALS')orderMeetingAnnexes(editor,state.agendas);
    decorateBoardAnnexes();
  }
  state.documentDirty = false;
  document.querySelectorAll('.doc-tab').forEach(button => {
    const current=button.dataset.document===state.activeDocument;
    button.classList.toggle('active',current);button.setAttribute('aria-pressed',String(current));
  });
  renderBoardAnnexPanel();
  void previewPreviousScenario();
  renderBoardAgendaState();
  renderAgendaLock();
  renderDocumentEditState();
  scheduleMeetingPdfWarm();
}

function assemblyBookletView(content) {
  if(state.current?.meeting_type!=='GENERAL_ASSEMBLY'||state.current.status==='FINAL')return content;
  return presentAssemblyBooklet(content,{delegates:currentTypeOfficials('GENERAL_ASSEMBLY').length>0});
}

function rememberActiveDocument({copyLegacy=false}={}) {
  if (!state.current) return;
  if(isScenarioDocument()&&state.current.meeting_type==='BOARD'&&!state.documentDirty
      &&!copyLegacy&&boardScenarioSelection().fromLegacy)return;
  if (state.documentDirty) state.pendingDocuments.add(state.activeDocument);
  const existing = state.documents.get(state.activeDocument) || {};
  if (chapterMode()) rememberActiveChapter();
  state.documents.set(state.activeDocument, {
    ...existing,
    document_type: state.activeDocument,
    title: $('documentTitle').value.trim() || defaultDocumentTitle(state.activeDocument),
    content_html: chapterMode() ? sanitizeHtml(composeChapters()) : currentBoardEditorHtml(),
    manually_edited: state.documentDirty || existing.manually_edited === true
  });
}

function defaultDocumentTitle(type) {
  const title = state.current?.title || '회의';
  if (type === 'MATERIALS') return state.current?.meeting_type === 'GENERAL_ASSEMBLY' ? `${title} 자료집` : `${title} 회의자료`;
  return `${title} 진행 시나리오`;
}

// Read the visible script, never the old data-inherited-chair-style snapshot:
// that snapshot still has lines the editor intentionally removed.
function scenarioSections(html) {
  const template=document.createElement('template');
  template.innerHTML=sanitizeHtml(html);
  const sections=[];
  for(const heading of template.content.querySelectorAll('article.board-scenario > h2')){
    const label=heading.textContent.trim();
    const m=label.match(/^\[(보고|의결|토의|기타)\s*제\s*(\d+)\s*호\s*[:：]\s*([\s\S]*)\]$/u);
    const kind=m?({보고:'REPORT',의결:'DECISION',토의:'DISCUSSION',기타:'OTHER'})[m[1]]
      :label==='개회 선언'?'OPENING':label==='폐회 선언'?'CLOSING':'';
    if(!kind)continue;
    const lines=[];
    for(let p=heading.nextElementSibling;p&&!p.matches('h1,h2,hr');p=p.nextElementSibling){
      if(p.matches('p.speaker,p.action'))lines.push(p);
    }
    sections.push({heading,kind,lines,title:m?.[3]?.trim(),number:Number(m?.[2])});
  }
  return {template,sections};
}

function reusableChairStyle(html,row) {
  if(!html)return null;
  const groups=new Map();
  const {sections}=scenarioSections(scenarioBodyForPrint(html));
  for(const {kind,lines,title,number} of sections){
    const pattern={title,number,lines:[]};
    for(const p of lines){
      const label=p.querySelector(':scope > strong');
      const role=label?.textContent.replace(/[\s:：]+$/gu,'').trim();
      if(!role&&!p.classList.contains('action'))continue;
      // The office's speech and agenda-specific text always come from this meeting.
      if(role&&role!=='의장'){pattern.lines.push({type:'office'});continue;}
      const inline=p.cloneNode(true);
      inline.querySelector(':scope > strong')?.remove();
      inline.querySelectorAll('[data-report-detail],img,svg,style,template').forEach(n=>n.remove());
      inline.querySelectorAll('br').forEach(n=>n.replaceWith('\n'));
      const text=inline.textContent.trim();
      if(!text)continue;
      const type=role?'chair':'action';
      pattern.lines.push({type,text});
    }
    if(!groups.has(kind))groups.set(kind,[]);
    groups.get(kind).push(pattern);
  }
  return groups.size?{groups,title:row?.title,facilitator:row?.facilitator_name||'사무국장'}:null;
}

function applyReusableChairStyle(html,style,row,agendas=[]) {
  if(!style?.groups)return html;
  const {template,sections}=scenarioSections(html);
  const facilitator=row.facilitator_name||'사무국장';
  const speech=(text,action=false)=>{
    const p=document.createElement('p');
    p.className=action?'action':'speaker';
    if(!action){
      const label=document.createElement('strong');
      label.textContent='의장';p.append(label,' ');
    }
    text.split('\n').forEach((line,i)=>{if(i)p.append(document.createElement('br'));p.append(line);});
    return p;
  };
  for(const {heading,kind,lines,title,number} of sections){
    const variants=style.groups.get(kind);
    if(!variants?.length)continue;
    const frame=kind==='OPENING'||kind==='CLOSING';
    const prior=kind==='REPORT'&&isPriorReportTitle(title);
    const pool=kind==='REPORT'?variants.filter(v=>isPriorReportTitle(v.title)===prior):variants;
    const model=pool.find(v=>v.number===number)||pool[0]||variants[0];
    const out=[];
    const adapt=value=>{
      let text=value;
      if(style.title&&row.title)text=text.replaceAll(style.title,()=>row.title);
      if(style.facilitator!==facilitator)text=text.replaceAll(style.facilitator+'님',()=>facilitator+'님');
      if(row.eligible_count)text=text.replace(/(재적\s*이사\s*)\d+(\s*명)/gu,(_,a,b)=>a+row.eligible_count+b);
      return text;
    };
    if(frame){
      const opening=kind==='OPENING';
      const explicit=opening?row.opening_message:row.closing_message;
      if(explicit?.trim())out.push(lines[0]);
      const recording=opening?lines.at(-1):null;
      for(const [index,line] of model.lines.entries()){
        if(!line.text||(!index&&explicit?.trim()))continue;
        if(recording&&line.text.includes('녹음'))continue;
        const text=adapt(line.text).replace(/(\d+)(명(?:이|의 이사가)?\s*참석)/gu,'____$2');
        out.push(speech(text,line.type==='action'));
      }
      if(recording)out.push(recording);
    }else{
      const [intro,office]=lines;
      const agenda=agendas.filter(a=>a.agenda_kind===kind)[number-1];
      const decision=kind==='DECISION';
      const first=model.lines[0],compact=kind==='REPORT'&&!model.lines.some(l=>l.type==='office');
      const oldTitle=model.title;
      const cue=first?.type==='chair'&&/(?:제\s*\d+\s*호|「|다음은|상정)/u.test(first.text);
      if(cue){
        let text=adapt(first.text);
        // Bind the agenda name before substituting the new title. Do not carry
        // a dated report or signature result embedded after the introduction.
        const match=text.match(/^([\s\S]*?「[^」]+」(?:입니다|을 상정합니다|를 상정합니다)?[.!]?)([\s\S]*)$/u);
        if(match&&(compact||isPriorReportTitle(oldTitle)||/서명|제\s*\d+\s*차|[0-9]+년/.test(match[2])))text=match[1];
        text=text.replace(/제\s*\d+\s*호/u,'제'+number+'호');
        if(match)text=text.replace(/「[^」]+」/u,()=>'「'+title+'」');
        else if(compact||prior||isPriorReportTitle(oldTitle)){
          // A hand-edited report can put last meeting's result after an
          // unquoted title. Only keep the lead-in, never that result.
          const at=oldTitle?text.indexOf(oldTitle):-1;
          const lead=at>=0?text.slice(0,at):'';
          text=lead&&!/서명|제\s*\d+\s*차|[0-9]+년/u.test(lead)
            ?lead+title+'입니다.':'보고 제'+number+'호, 「'+title+'」입니다.';
        }
        else if(oldTitle&&text.includes(oldTitle))text=text.replaceAll(oldTitle,()=>title);
        else if(/제\s*\d+\s*차|서명|[0-9]+년/u.test(text))text='';
        out.push(text?speech(text):intro);
      }
      if(compact){
        const p=out[0]||speech('');
        if(out.length)p.append(' ');
        const detail=document.createElement('span');detail.dataset.reportDetail='';
        for(const node of [...office.childNodes])if(node.nodeName!=='STRONG')detail.append(node.cloneNode(true));
        p.append(detail);
        if(!out.length)out.push(p);
      }
      let inserted=compact,afterAction=false,question=false;
      for(const line of model.lines.slice(cue?1:0)){
        if(line.type==='office'||(line.type==='action'&&/사무국장\s*(설명|보고)/.test(line.text))){
          if(!inserted){out.push(office);inserted=true;}
          continue;
        }
        if(line.type==='action'){
          if(lines[3]?.classList.contains('action'))out.push(lines[3]);
          afterAction=true;
          continue;
        }
        const text=adapt(line.text);
        if(decision&&(afterAction||/가결|선포|이의가|의결하겠/u.test(text))){
          const declaration=/가결.*선포/u.test(text);
          if(!question&&(!declaration||agenda?.decision_draft?.trim())){
            out.push(lines[4]);question=true;
          }
          if(declaration)out.push(lines[5]);
          continue;
        }
        if(!inserted||text.includes(oldTitle)||/서명|제\s*\d+\s*(호|차)|\d+[년월일원명]|[「」]/u.test(text))continue;
        out.push(speech(text));
      }
      if(!inserted)out.splice(cue?1:0,0,office);
      if(decision&&!question&&agenda?.decision_draft?.trim())out.push(lines[4]);
    }
    lines.forEach(p=>p.remove());
    heading.after(...out.filter(Boolean));
  }
  return sanitizeHtml(template.innerHTML);
}

// A completed-report agenda is a script for the meeting, not a signature update.
// Keep the agenda, materials and the registered minute untouched.
function completedPriorSpeech(subject){
  const title=subject.trim().replace(/\s*(의사록|회의록)\s*$/u,'').trim();
  const round=title.match(/(?:^|\s)(제\s*\d+\s*차)\s*이사회$/u);
  const meeting=round?round[1].replace(/\s/g,'')+' 이사회':title;
  return '지난 '+meeting+' 의사록은 전자서명을 통해 확인 및 확정되었습니다.';
}
function completedPriorAgenda(a){
  return a.agenda_kind==='REPORT'&&a.previous_board_source?.id&&a.previous_board_source.signature===true
    &&a.title?.replace(/\s/g,'')==='전차의사록전자서명완료보고';
}
function scenarioPriorSpeech(a){
  const summary=a.summary?.trim()||'';
  if(!completedPriorAgenda(a))return summary||'전차 의사록을 보고드리겠습니다.';
  // Convert only the standard auto-filled first line; preserve any added
  // notices (including cancelled intervening meetings) and custom wording.
  if(summary)return summary.replace(/^([^\n]+이사회\s*(?:회의록|의사록))의 전자서명이 완료되었음을 보고합니다\.(?=\r?\n|$)/u,
    (_,subject)=>completedPriorSpeech(subject));
  return priorTitle?.key===priorTitleKey(a)?completedPriorSpeech(priorTitle.title):'전차 의사록을 보고드리겠습니다.';
}

function generatedDocumentRows() {
  const chair = officialById(state.current?.chair_official_id);
  const chairName = chair ? `${officialRole(chair)} ${officialName(chair)}` : '의장';
  // Old board records may carry non-editable speech fields. Use the linked
  // report's visible text for the script without erasing those stored fields.
  const rows = buildPreMeetingDocuments({
    row: state.current,
    agendas: state.current.meeting_type==='BOARD' ? state.agendas.map(a=>
      a.agenda_kind==='REPORT'&&a.previous_board_source?.id ? {...a,office_report:scenarioPriorSpeech(a),proposal_text:''} : a
    ) : state.agendas,
    coopName: state.runtime?.coop_name || state.company.company_name || '협동조합',
    company: state.company,
    chairName,
    officials: state.officials,
    sourceContext: state.sourceContext,
    unifiedBoardScenario: true
  });
  if (state.current?.meeting_type === 'BOARD' && state.inheritedChairStyle) {
    rows.forEach(row => {
      if (isScenarioDocument(row.type)) {
        row.content = applyReusableChairStyle(row.content, state.inheritedChairStyle, state.current, state.agendas);
      }
    });
  }
  return rows.filter(row=>documentInStage(row.type));
}

function collectPackageDraftPayload({includeBooklet=true}={}) {
  const existingBookletData = state.current?.assembly_booklet_data || {};
  const regularAssembly = $('meetingType').value === 'GENERAL_ASSEMBLY' && $('assemblyKind').value !== 'EXTRAORDINARY';
  return {
    meeting_type: $('meetingType').value,
    assembly_kind: $('meetingType').value === 'GENERAL_ASSEMBLY' ? $('assemblyKind').value : null,
    fiscal_year: $('meetingType').value === 'GENERAL_ASSEMBLY' && $('assemblyKind').value !== 'EXTRAORDINARY'
      ? Number($('fiscalYear').value || defaultFiscalYear())
      : null,
    meeting_number: $('meetingNumber').value.trim() || null,
    title: $('meetingTitle').value.trim() || state.current?.title || '회의',
    meeting_date: $('meetingDate').value || null,
    start_time: $('startTime').value || null,
    end_time: $('endTime').value || null,
    location: $('meetingLocation').value.trim() || null,
    ...($('meetingType').value==='BOARD'?{member_schedule_visible:$('memberScheduleVisible').checked}:{}),
    chair_official_id: $('chairOfficial').value ? Number($('chairOfficial').value) : null,
    facilitator_name: $('facilitatorName').value.trim() || null,
    eligible_count: $('eligibleCount').value === '' ? null : Number($('eligibleCount').value),
    opening_message: $('openingMessage').value.trim() || null,
    closing_message: $('closingMessage').value.trim() || null,
    document_notes: $('documentNotes').value.trim() || null,
    private_notes: $('privateNotes').value.trim() || null,
    assembly_booklet_data: includeBooklet ? (regularAssembly ? collectAssemblyBookletData() : existingBookletData) : undefined
  };
}

function syncWorkingStateFromForms() {
  if (!state.current || state.current.status==='CANCELLED' || $('editorBody').hidden) return;
  state.current = { ...state.current, ...collectPackageDraftPayload() };
  if(agendasLoaded)state.agendas = collectAgendasFromDom();
  renderEditorHeader();
}

// Earlier regular booklets already contain their official default titles and
// order, but predate the structured marker consumed by linked minutes.
function savedRegularAssemblyPlan(row, material) {
  if(row?.meeting_type!=='GENERAL_ASSEMBLY'||row.assembly_kind==='EXTRAORDINARY'||!material?.content_html)return null;
  const source=document.createElement('template');source.innerHTML=material.content_html;
  const chapters=[...source.content.querySelectorAll('.meeting-chapter.chapter-bill')];
  if(chapters.length<1||chapters.length>100)return null;
  const used=new Set(),plan=[];
  for(const chapter of chapters){
    const key=/^bill-[1-9][0-9]*-([a-z-]+)$/.exec(chapter.dataset.chapterId||'')?.[1];
    const title=chapter.querySelector(':scope > h2')?.textContent?.trim();
    if(!key||key==='additional'||!Object.hasOwn(assemblyBaseOptions,key)||used.has(key)||!title||title.length>300)return null;
    used.add(key);plan.push({key,title});
  }
  return assemblyMinutePlan(plan,row.assembly_booklet_data);
}

const legacyMaterialRevisions=new WeakMap();
function preserveSavedAssemblyMaterials(row) {
  const saved=documentSavedRows.get('MATERIALS');
  if(row?.meeting_type!=='GENERAL_ASSEMBLY'||row.assembly_kind==='EXTRAORDINARY'||!saved?.content_html)return false;
  if(!legacyMaterialRevisions.has(saved)){
    const maybeLegacy=!/data-assembly-plan="[0-9a-f]+"/.test(saved.content_html)||saved.content_html.includes('data-assembly-legacy="1"');
    legacyMaterialRevisions.set(saved,maybeLegacy&&!!savedRegularAssemblyPlan(row,saved));
  }
  return legacyMaterialRevisions.get(saved);
}

function withLegacyAssemblyPlan(html,plan) {
  const encoded=encodeAssemblyMinutePlan(plan),existing=/data-assembly-legacy="1"\s+data-assembly-plan="[0-9a-f]+"/;
  if(existing.test(html))return html.replace(existing,'data-assembly-legacy="1" data-assembly-plan="'+encoded+'"');
  // Put the metadata inside a heading of the saved chapter so that later
  // chapter editing/compilation carries it along without changing visible text.
  const chapter=/<(?:article|section)\b[^>]*class="[^"]*\bchapter-bill\b[^"]*"[^>]*>/i.exec(html);
  if(!chapter)return null;
  const from=chapter.index+chapter[0].length,heading=/<h[12]\b/i.exec(html.slice(from));
  if(!heading)return null;
  const to=from+heading.index+heading[0].length;
  return html.slice(0,to)+' data-assembly-legacy="1" data-assembly-plan="'+encoded+'"'+html.slice(to);
}

function syncBusinessChapter(existing,generated) {
  if(state.current?.meeting_type!=='GENERAL_ASSEMBLY'||state.current.assembly_kind==='EXTRAORDINARY'||
    !state.current.assembly_booklet_data?.business_report_managed||state.current.published_minute_id||
    ['FINAL','READY','CANCELLED'].includes(state.current.status)||!existing.content_html||state.documentDirty)return false;
  const next=document.createElement('template'),previous=document.createElement('template');
  next.innerHTML=generated.content; previous.innerHTML=existing.content_html;
  const chapter=next.content.querySelector('[data-chapter-id="business-report"]');
  const old=previous.content.querySelector('[data-chapter-id="business-report"]');
  if(!chapter||chapter.outerHTML===old?.outerHTML)return false;
  if(old)old.replaceWith(chapter);
  else{
    const bill=previous.content.querySelector('.chapter-bill[data-chapter-id$="-closing-report"]');
    if(!bill)return false;
    bill.after(chapter);
  }
  state.documents.set('MATERIALS',{...existing,content_html:previous.innerHTML});
  state.pendingDocuments.add('MATERIALS');
  return true;
}

function refreshAutoDrafts({ force = false, render = true } = {}) {
  if (!state.current || state.current.status==='CANCELLED' || pendingSection('documents')) return;
  const activeExisting = activeDocumentRow() || {};
  const hasStoredBoardScenario=state.current.meeting_type==='BOARD'&&hasBoardScenarioBody(boardScenarioSelection(documentSavedRows).row);
  const activeProtected = !force && (state.documentDirty || activeExisting.manually_edited === true);
  let businessChapterChanged=false;
  for (const row of generatedDocumentRows()) {
    const existing = state.documents.get(row.type) || {};
    if(!force&&hasStoredBoardScenario&&isScenarioDocument(row.type))continue;
    if(!force&&row.type==='MATERIALS'&&state.current.meeting_type==='BOARD'){
      // Printing and publication read the saved packet. Don't preview newer
      // agenda rows as if they were already applied to that packet.
      const saved=documentSavedRows.get(row.type);
      if(state.pendingDocuments.has(row.type)||state.activeDocument===row.type&&state.documentDirty)continue;
      if(saved?.content_html&&!existing.manually_edited&&mergeBoardAgendaRows(sanitizeHtml(saved.content_html),sanitizeHtml(row.content),true)?.changed){
        state.documents.set(row.type,saved);
        continue;
      }
    }
    if(!force&&row.type==='MATERIALS'&&state.currentStep==='documents'&&
      (existing.manually_edited===true||preserveSavedAssemblyMaterials(state.current))&&syncBusinessChapter(existing,row)){
      businessChapterChanged=true;continue;
    }
    if(!force&&row.type==='MATERIALS'&&preserveSavedAssemblyMaterials(state.current))continue;
    if (!force && (existing.manually_edited === true || (row.type === state.activeDocument && state.documentDirty))) continue;
    state.documents.set(row.type, {
      ...existing,
      document_type: row.type,
      title: row.title,
      ...regeneratedDocumentPayload(row, existing),
      live_preview: true
    });
  }
  if (render && state.currentStep === 'documents' && (!activeProtected||businessChapterChanged)) renderActiveDocument();
}

function scheduleAutoDraftRefresh(section = 'info') {
  markFormDirty(section);
  window.clearTimeout(state.autoDraftTimer);
  const packageId = state.current?.id;
  state.autoDraftTimer = window.setTimeout(() => {
    if (state.current?.id !== packageId || state.loading) return;
    syncWorkingStateFromForms();
    refreshAutoDrafts();
  }, 180);
}

function validateSchedule() {
  if ($('startTime').value && $('endTime').value && $('endTime').value <= $('startTime').value) {
    throw new Error('종료 시각은 시작 시각보다 늦어야 합니다.');
  }
}

function collectPackagePayload() {
  checkBookletMoney();
  validateSchedule();
  const payload = collectPackageDraftPayload();
  if (!$('meetingTitle').value.trim()) throw new Error('회의 제목을 입력하세요.');
  return payload;
}

async function saveInfo({ quiet = false } = {}) {
  if (!state.current) return false;
  const owner=pdfActionOwner();
  const payload = collectPackagePayload();
  const submittedInfo = infoKey();
  // Until the write is acknowledged even reverting to the earlier value
  // may differ from what the server committed.
  savedInfo = null;
  state.infoDirty = true;
  const { data, error } = await MeetingPackageService.updatePackage(owner.packageId, payload);
  if (error) throw error;
  if (!data || data.id!==owner.packageId) throw Error('기본정보 저장 결과를 확인해 주세요.');
  if(!pdfActionStillCurrent(owner))return false;
  savedInfo = submittedInfo;
  const infoChanged = infoKey()!==savedInfo;
  state.current = data;
  state.infoDirty = infoChanged;
  if(!infoChanged)window.ErpWorkspaceResume?.checkpoint(document.querySelector('[data-panel="info"]'));
  syncSavedMeetingProgress();
  const index = state.packages.findIndex(row => row.id === data.id);
  if (index >= 0) state.packages[index] = { ...state.packages[index], ...data };
  renderPackages();
  renderEditorHeader();
  if (state.agendaLock?.board_plan_review) refreshSavedBoardPlan();
  await loadAssemblySources();
  refreshAutoDrafts({ render: state.currentStep === 'documents' });
  if (!quiet) showToast('기본정보를 저장했습니다.');
  return true;
}

async function notifyAuditReportSigners(minuteId) {
  const safeMinuteId = String(minuteId || '').trim();
  if (!safeMinuteId) return { ok: false, error: 'MINUTE_ID_REQUIRED' };
  const response = await supabase.functions.invoke('signature-telegram-dm', {
    body: {
      minuteId: safeMinuteId,
      signBaseUrl: new URL('/minutes/minutes_sign.html', window.location.origin).toString()
    }
  });
  if (response.error) throw response.error;
  return response.data || {};
}

async function resetAuditDraft() {
  if (!state.current || state.current.meeting_type !== 'GENERAL_ASSEMBLY' || state.current.assembly_kind === 'EXTRAORDINARY') {
    throw new Error('감사보고서 연동은 정기총회에서만 사용합니다.');
  }
  if (state.auditDraftDirty && !(await window.CoopDialog.confirm('현재 고친 감사보고서 내용을 결산자료 기준 초안으로 다시 만들까요?'))) return;
  const owner=pdfActionOwner(),prior=state.sourceContext;
  if(state.infoDirty&&!(await saveInfo({quiet:true})))return;
  const source = state.sourceContext!==prior ? state.sourceContext : await loadAssemblySources();
  if(!pdfActionStillCurrent(owner)||state.currentStep!=='audit')return;
  if (!source?.closing_report) {
    throw new Error(`${source?.fiscal_year || $('fiscalYear').value}년도 결산보고서를 회계관리에서 먼저 생성해 주세요.`);
  }
  if (!source?.closing?.is_closed) {
    throw new Error(`${source?.fiscal_year || $('fiscalYear').value}년도 결산을 완료하고 회계관리에서 결산보고서를 다시 생성한 뒤 감사에게 보내 주세요.`);
  }
  if (auditReportLocked(source.audit_report)) throw new Error('감사의 전자서명이 시작되어 감사보고서를 다시 만들 수 없습니다.');
  const content = generatedAuditDraft(source);
  if (!content) throw new Error('감사보고서 초안을 만들 결산자료가 없습니다.');
  $('auditDraftEditor').innerHTML = content;
  $('auditDraftEditor').classList.remove('is-empty');
  state.auditDraftExpected = auditExpected(source.audit_report);
  state.auditDraftRevision = source.financial_revision;
  state.auditDraftDirty = true;
  renderAuditStep({ preserveDraft: true });
  showToast('결산자료로 감사보고서 초안을 만들었습니다. 내용을 확인하고 전자검토를 요청해 주세요.', 4200);
}

let auditPacketSelection=null,auditPreviewRestoreFocus=false;
function setAuditPacketActionStatus(text){
  const n=$('auditPacketActionStatus');n.hidden=!text;n.textContent=text;
}
function auditPacketViewCurrent(selection){
  return !!selection&&state.currentStep==='audit'&&pdfActionStillCurrent(selection.owner)&&$('auditPacketPreview').open;
}
async function openAuditPacketPreview() {
  if(window.ExpoRuntimeBridge)throw new Error('시연 환경에서는 결산자료를 제출하지 않습니다.');
  if(!state.current||state.currentStep!=='audit'||state.current.meeting_type!=='GENERAL_ASSEMBLY'||state.current.assembly_kind==='EXTRAORDINARY')return;
  if(state.infoDirty||state.agendaDirty)throw new Error('기본정보와 사업보고를 저장한 뒤 미리보기 해 주세요.');
  const owner=pdfActionOwner(),year=reportFiscalYear(),editor=$('auditDraftEditor');
  const content=sanitizeHtml(editor.innerHTML),expected=state.auditDraftExpected||auditExpected(state.sourceContext?.audit_report);
  if(editor.classList.contains('is-empty')||!editor.textContent.trim())throw new Error('감사보고서 초안을 먼저 준비해 주세요.');
  const {data,error}=await boundedMeetingRead(()=>supabase.rpc('erp_assembly_audit_packet',{p_action:'preview',p_id:owner.packageId}));
  if(!pdfActionStillCurrent(owner)||state.currentStep!=='audit'||reportFiscalYear()!==year||sanitizeHtml(editor.innerHTML)!==content)return;
  if(error)throw error;
  if(data?.year!==year||!data.revision)throw new Error('사업보고와 회계관리 결산본을 확인해 주세요.');
  if(data.financial_revision && data.financial_revision!==state.auditDraftRevision)throw new Error('ASSEMBLY_AUDIT_DRAFT_CHANGED');
  const {mountAuditDocuments,prepareAuditDocuments}=await window.ERPReadDeadline.run(signal=>
    preloadMeetingModule('./assembly_audit_preview_v4.js?v=cf-08086ce9138217213664f33d1134e912','sha384-VTYcdcqtQXYREiA1Jmw/x+6209xz+fS4uG0DwPx6b0F8DXGsfoNjmYmMpdboKjHC',signal));
  await prepareAuditDocuments(data);
  if(!pdfActionStillCurrent(owner)||state.currentStep!=='audit'||reportFiscalYear()!==year||sanitizeHtml(editor.innerHTML)!==content)return;
  const draft={title:/\(개정 [0-9]+차\)$/.test(expected.title||'')?expected.title:year+'년도 감사보고서',content,expected};
  if (data.financial_revision)draft.financial_revision=data.financial_revision;
  const previous=auditPacketSelection?.pending&&auditPacketSelection.owner.packageId===owner.packageId
    &&auditPacketSelection.owner.coopId===owner.coopId&&auditPacketSelection.owner.userId===owner.userId?auditPacketSelection:null;
  if(previous&&(previous.revision!==data.revision||JSON.stringify(previous.draft)!==JSON.stringify(draft)))
    throw new Error('이전 제출 결과를 확인 중입니다. 현재 저장된 감사보고서와 제출 기록을 확인해 주세요.');
  if(!mountAuditDocuments($('auditPacketPreviewContent'),data,{auditHtml:content,requireBooklet:true}))
    throw new Error('자료집 서식에 필요한 결산자료를 불러오지 못했습니다. 회계관리에서 결산보고서를 확인해 주세요.');
  auditPacketSelection={owner,draft,revision:data.revision,key:previous?.key||crypto.randomUUID(),pending:!!previous};
  $('auditPacketPreview').showModal();
  setAuditPacketActionStatus(previous?'이전 제출 결과를 같은 내용으로 다시 확인합니다.':'');
  $('auditPacketPreviewContent').scrollTop=0;
}

async function requestAuditReview() {
  const selection=auditPacketSelection;
  if(!auditPacketViewCurrent(selection)||selection.submitting||selection.completed||sanitizeHtml($('auditDraftEditor').innerHTML)!==selection.draft.content)return;
  const {owner,revision,key,draft}=selection;
  // Only this preview owns this request key. A pending retry has not reached
  // notification; an uncertain notification itself is never retried here.
  const recoveringSubmit=selection.pending===true;
  selection.pending=true;
  selection.submitting=true;
  setAuditPacketActionStatus('제출 결과를 확인하는 중입니다.');
  const {data,error}=await boundedMeetingRead(()=>supabase.rpc('erp_assembly_audit_packet',{p_action:'submit',p_id:owner.packageId,p_revision:revision,p_key:key,p_draft:draft}))
    .catch(error=>({error}));
  selection.submitting=false;
  if(error){
    if(/^(22|23|42|PT409|55000)/.test(String(error.code||''))){
      selection.pending=false;
      if(auditPacketViewCurrent(selection))$('auditPacketPreview').close();
    }else{
      if(auditPacketViewCurrent(selection))setAuditPacketActionStatus('제출 결과를 확인하지 못했어요. 같은 버튼으로 다시 확인해 주세요.');
      return;
    }
    throw error;
  }
  if(!data?.id||!data?.submitted_at){
    if(auditPacketViewCurrent(selection))setAuditPacketActionStatus('제출 결과를 확인하지 못했어요. 같은 버튼으로 다시 확인해 주세요.');
    return;
  }
  selection.pending=false;
  selection.completed=true;
  if(auditPacketSelection!==selection||!auditPacketViewCurrent(selection))return;
  const minuteId=data.id;
  $('auditPacketPreview').close();
  state.auditDraftDirty=false;
  state.auditDraftExpected={id:minuteId,title:draft.title,content:draft.content};
  const day=todayInSeoul(new Date(data.submitted_at));
  state.sourceContext={...state.sourceContext,audit_sent_on:state.sourceContext?.audit_sent_on||day};
  syncSavedMeetingProgress({auditSentOn:state.sourceContext.audit_sent_on});
  let notification=null,notificationError=null;
  if(!data.previous||recoveringSubmit){
    try{notification=await boundedMeetingRead(()=>notifyAuditReportSigners(minuteId));}
    catch(error){notificationError=error;console.warn('notifyAuditReportSigners failed:',error?.message||error);}
  }
  if(!pdfActionStillCurrent(owner)||state.currentStep!=='audit')return;
  await loadAssemblySources({render:false}).catch(()=>{});
  if(!pdfActionStillCurrent(owner)||state.currentStep!=='audit')return;
  renderAuditStep({preserveDraft:true});
  refreshAuditReviewReceipt({force:true});
  const sentCount=Number(notification?.sentCount||0);
  if(notification?.ok===false||notificationError||Number(notification?.failedCount||0)>0)showToast('결산자료는 제출됐습니다. 문서함에서 감사 요청 발송 상태를 확인해 주세요.',4600);
  else if(Number(notification?.kakaoTemplatePendingCount||0)>0)showToast('결산자료는 제출됐습니다. 알림톡 검수 완료 뒤 문서함에서 감사 요청을 보내 주세요.',5200);
  else if(sentCount>0)showToast('결산자료를 제출하고 감사 요청 '+sentCount+'건을 보냈습니다.',4200);
  else showToast('결산자료를 제출했습니다. 감사는 내정보의 전자서명에서 확인할 수 있어요.',3600);
}

function openAuditReport() {
  const minuteId = state.sourceContext?.audit_report?.id;
  if (!minuteId) return showToast('먼저 감사보고서를 준비해 주세요.');
  const url=window.CoopRoutes.signature({id:minuteId});
  if(url) window.open(url, '_blank', 'noopener');
}

async function recordAuditChangeRequest() {
  const owner=pdfActionOwner();
  const audit = state.sourceContext?.audit_report;
  if (!state.current || !audit?.id) throw new Error('전자검토 중인 감사보고서를 먼저 준비해 주세요.');
  const auditorId = Number($('auditChangeAuditor').value || 0);
  const method = $('auditChangeMethod').value;
  const requestedAtValue = $('auditChangeRequestedAt').value;
  const summary = $('auditChangeSummary').value.trim();
  if (!auditorId) throw new Error('수정을 요청한 감사를 선택해 주세요.');
  if (!requestedAtValue) throw new Error('수정 요청을 받은 일시를 입력해 주세요.');
  if (!summary) throw new Error('수정 요청 내용을 입력해 주세요.');
  const requestedAt = new Date(requestedAtValue);
  if (Number.isNaN(requestedAt.getTime())) throw new Error('수정 요청 일시를 확인해 주세요.');

  const createRevision = auditReportLocked(audit);
  if (createRevision && !(await window.CoopDialog.confirm('기존 전자서명본은 그대로 보존하고, 감사 전원이 다시 확인할 개정본을 만들까요?'))) return;
  if(!pdfActionStillCurrent(owner))return;
  const { data, error, previousInput } = await MeetingPackageService.recordAuditChangeRequest(owner.packageId, {
    source_report_id:audit.id,
    requested_auditor_official_id: auditorId,
    request_method: method,
    requested_at: requestedAt.toISOString(),
    request_summary: summary,
    create_revision: createRevision
  },()=>pdfActionStillCurrent(owner));
  if(!pdfActionStillCurrent(owner))return;
  if (error) throw error;
  await loadAssemblySources();
  if(!previousInput && data?.revision_minute_id===state.sourceContext?.audit_report?.id
    && state.auditDraftExpected?.id===audit.id && pdfActionStillCurrent(owner))state.auditDraftExpected=auditExpected(state.sourceContext.audit_report);
  if (data?.revision_minute_id) refreshAutoDrafts({ render: state.currentStep === 'documents' });
  if(!pdfActionStillCurrent(owner))return;
  if(!previousInput && $('auditChangeSummary').value.trim()===summary && $('auditChangeRequestedAt').value===requestedAtValue
    && Number($('auditChangeAuditor').value)===auditorId && $('auditChangeMethod').value===method){
    $('auditChangeSummary').value = '';
    $('auditChangeRequestedAt').value = toDateTimeLocalValue();
    $('auditChangeFormDetails').open = false;
  }
  $('auditChangeHistoryDetails').open = true;
  renderAuditStep();
  showToast(data?.revision_minute_id
    ? '수정 요청을 내부 이력에 저장하고 개정본을 만들었습니다. 내용을 고친 뒤 전자검토를 다시 요청해 주세요.'
    : '수정 요청을 내부 이력에 저장했습니다. 보고서 내용을 고친 뒤 전자검토를 다시 요청할 수 있습니다.', 5200);
}

async function saveAgendas({ quiet = false } = {}) {
  if (!state.current) return false;
  checkBookletMoney();
  const agendas = collectAgendasFromDom();
  const invalid=agendas.findIndex(a=>a.is_confidential&&(!BOARD_PRIVACY_REASONS.includes(a.confidential_reason_code)
    ||(a.confidential_reason_code==='기타'&&!a.confidential_reason_detail)));
  if(invalid>=0)throw Error(`제${invalid+1}호 안건의 비공개 사유를 입력해 주세요.`);
  if (agendas.some(row => !row.title)) throw new Error('모든 안건의 제목을 입력하세요.');
  const owner=pdfActionOwner(), submittedRows=JSON.stringify(agendas);
  savedAgendaRows=null;
  state.agendaDirty=true;
  const { data, error } = await MeetingPackageService.saveAgendas(owner.packageId, agendas);
  if(!pdfActionStillCurrent(owner))return false;
  if(error?.message==='BOARD_SOURCE_CHANGED')throw Error('전차 의사록이 바뀌었습니다. 전차 의사록을 다시 불러와 주세요.');
  if(error?.message==='BOARD_SOURCE_DUPLICATE')throw Error('전차 의사록 보고가 중복되었습니다. 안건을 확인해 주세요.');
  if (error) throw error;
  if (!Array.isArray(data) || data.length!==agendas.length) throw Error('안건 저장 결과를 확인해 주세요.');
  if(assemblyInbox.removed(data||[])){
    assemblyInbox.read(state.current,true);
    documentsSection='';
    state.pdfAttachments=[];
  }
  const savedRows = data.map((a,i)=>({...a,assembly_decision_type:agendas[i]?.assembly_decision_type||''}));
  const submittedBooklet = bookletKey();
  if (state.current.meeting_type === 'GENERAL_ASSEMBLY') {
    const bookletData = state.current.assembly_kind === 'EXTRAORDINARY' ? {...state.current.assembly_booklet_data} : collectAssemblyBookletData();
    bookletData.assembly_agenda_types=Object.fromEntries(savedRows.filter(a=>a.id&&a.agenda_kind==='DECISION'&&Object.hasOwn(assemblyDecisionTypes,a.assembly_decision_type)).map(a=>[a.id,a.assembly_decision_type]));
    bookletData.assembly_agendas_confirmed=state.current.assembly_kind!=='EXTRAORDINARY'&&buildAssemblyAgendaPlan({
      row:{...state.current,assembly_booklet_data:bookletData},agendas:savedRows,sourceContext:state.sourceContext,
      coopName:state.runtime?.coop_name,officials:state.officials
    }).length>0;
    const update = await MeetingPackageService.updatePackage(state.current.id, { assembly_booklet_data: bookletData });
    if(!pdfActionStillCurrent(owner))return false;
    if (update.error) throw update.error;
    if (!update.data || update.data.id!==owner.packageId) throw Error('자료집 저장 결과를 확인해 주세요.');
    state.current = update.data;
  }
  const currentRows=collectAgendasFromDom();
  if (submittedRows!==JSON.stringify(currentRows) || submittedBooklet!==bookletKey()) {
    // Do not render over a later edit or advance to the next step.
    if(currentRows.length===savedRows.length&&currentRows.every((row,i)=>row.id===agendas[i].id)) {
      const withSavedId=(row,i)=>({id:savedRows[i].id,...row});
      state.agendas=currentRows.map(withSavedId);
      savedAgendaRows=JSON.stringify(agendas.map(withSavedId));
      savedBooklet=submittedBooklet;
    }
    state.agendaDirty=true;
    throw Error('저장 중에 입력이 바뀌었습니다. 안건을 확인하고 다시 저장해 주세요.');
  }
  state.agendas=savedRows;
  renderAgendaList();
  if (state.agendaLock?.board_plan_review) refreshSavedBoardPlan();
  if (!quiet) showToast(state.current.meeting_type === 'GENERAL_ASSEMBLY' && state.current.assembly_kind !== 'EXTRAORDINARY' ? '안건과 자료집 입력을 저장했습니다.' : '안건을 저장했습니다.');
  checkpointAgendas();
  window.ErpWorkspaceResume?.checkpoint(document.querySelector('[data-panel="agendas"]'));
  syncSavedMeetingProgress({agendaReady:state.agendas.some(a=>!!a.title?.trim())||state.current.assembly_booklet_data?.assembly_agendas_confirmed===true});
  return true;
}

function boardAgendaParts(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const papers = [...template.content.children].filter(node => node.matches('article.board-one-paper[data-chapter-id="board-materials"]'));
  if (papers.length !== 1) return null;
  const headings = [...papers[0].children].filter(node => node.tagName === 'H2');
  const labels = ['1. 보고 안건','2. 의결 안건','3. 토의 안건','4. 기타 안건','[메모]'];
  if (!labels.every((label,index) => headings[index]?.textContent.trim() === label)) return null;
  const groups = headings.slice(0,4).map((heading,index) => {
    const rows = [];
    for (let node = heading.nextElementSibling; node && node !== headings[index+1]; node = node.nextElementSibling) {
      if (node.matches('.source-agenda-row,.empty-line')) rows.push(node);
    }
    return { heading, rows };
  });
  return { template, groups };
}

function mergeBoardAgendaRows(current, generated, compareOnly=false) {
  const next = boardAgendaParts(generated);
  const base = boardAgendaParts(current);
  if (!base || !next) return null;
  const textOf = node => {
    if (!node) return '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('br').forEach(line => line.replaceWith(' '));
    copy.querySelectorAll('p,div,li').forEach(line => line.append(' '));
    return copy.textContent.replace(/[\u200b\ufeff]/gu, '').replace(/\s+/gu, ' ').trim();
  };
  const signature = ({rows}) => JSON.stringify(rows.map(row => {
    if (!row.matches('.source-agenda-row')) return ['empty'];
    const content = row.querySelector(':scope > .source-agenda-body') || row;
    return ['agenda', textOf(row.querySelector(':scope > strong')),
      textOf(content.querySelector(':scope > span')), textOf(content.querySelector(':scope > small'))];
  }));
  const unchanged = [];
  let changed = false, replacing = false;
  for (const [i, group] of base.groups.entries()) {
    const nextRows = next.groups[i];
    if (signature(group) === signature(nextRows)) {
      if (!compareOnly) unchanged.push([group.rows, nextRows.rows]);
      continue;
    }
    changed = true;
    replacing ||= group.rows.some(row => row.matches('.source-agenda-row'));
    if(compareOnly)continue;
    const overlap = Math.min(group.rows.length, nextRows.rows.length);
    let anchor = group.heading;
    for (let j=0;j<overlap;j++){
      anchor=nextRows.rows[j].cloneNode(true);
      group.rows[j].replaceWith(anchor);
    }
    if (nextRows.rows.length > overlap) {
      anchor.after(...nextRows.rows.slice(overlap).map(row => row.cloneNode(true)));
    }
    group.rows.slice(overlap).forEach(row => row.remove());
  }
  // Only the explicit update normalizes the IDs of unchanged agenda rows.
  // Preserve their original formatting and the rest of the packet.
  if (changed && !compareOnly) for (const [rows, nextRows] of unchanged) {
    rows.forEach((row, i) => {
      const id = nextRows[i].getAttribute('data-board-source-agenda-id');
      if (id && row.matches('.source-agenda-row')) row.setAttribute('data-board-source-agenda-id', id);
    });
  }
  return { content:compareOnly?'':base.template.innerHTML, changed, replacing };
}

function isPriorReportTitle(title){
  return /^전차(?:이사회)?(?:의사록|회의록)(?:전자서명)?(?:완료|진행현황|확정|확인|보고|$)/.test(title.replace(/\s+/g,''));
}

// Never rebuild a saved script merely because a tab was opened. Compare
// numbered sections, not presentation attributes or the speaker's name.
function scenarioAgendaDiff(html, generated, agendas) {
  const clean=value=>String(value||'').replace(/[\s\u200b\ufeff]+/gu,'');
  const parse=content=>{
    const t=document.createElement('template');
    t.innerHTML=sanitizeHtml(content);
    const article=t.content.querySelector('article.board-scenario');
    const entries=[];
    for(const heading of article?.querySelectorAll(':scope > h2')||[]){
      const m=heading.textContent.trim().match(/^\[(보고|의결|토의|기타)\s*제\s*(\d+)\s*호\s*[:：]([\s\S]*)\]$/u);
      if(!m)continue;
      const lead=heading.nextElementSibling;
      const inline=lead?.querySelector(':scope > [data-report-detail]');
      const speech=inline||lead?.nextElementSibling;
      entries.push({heading,lead,speech,inline,kind:m[1],number:Number(m[2]),title:clean(m[3])});
    }
    return {article,t,entries};
  };
  const prior=agendas.find(a=>a.agenda_kind==='REPORT'&&a.previous_board_source?.id);
  const base=parse(html),next=parse(generated);
  const same=(a,b)=>a.length===b.length&&a.every((r,i)=>r.kind===b[i].kind&&r.title===b[i].title&&r.number===b[i].number);
  const different=!same(base.entries,next.entries);
  if(!prior)return base.entries.length&&different?{rebuild:true}:null;
  const at=agendas.indexOf(prior),expected=next.entries[at];
  if(!expected||expected.kind!=='보고')return {rebuild:true};
  const candidates=base.entries.filter(e=>e.kind==='보고'&&(e.title===expected.title||isPriorReportTitle(e.title)));
  const speaker=line=>line?.matches('p.speaker')&&line.querySelector(':scope > strong');
  const word=line=>clean(line?.innerText||line?.textContent);
  const before=candidates[0];
  // Typing over the entire sentence in contenteditable can remove its span.
  // The chair's visible report still agrees when only this markup was lost.
  if(!different&&candidates.length===1&&expected.inline&&!before.inline&&speaker(before.lead)
    &&word(expected.inline)&&word(before.lead)===word(expected.lead))return null;
  if(!different&&word(before?.speech)===word(expected.speech))return null;
  if(candidates.length>1||!base.article||(!expected.inline&&!speaker(expected.speech)))return {rebuild:true};
  if(before){
    // Replace the prior heading, introduction and report only. Preserve Q&A,
    // opening, closing, notes and every unrelated agenda verbatim.
    const i=base.entries.indexOf(before);
    if(i!==at||before.number!==expected.number||
       !same(base.entries.filter(e=>e!==before),next.entries.filter(e=>e!==expected))||
       !speaker(before.lead)||!!before.inline!==!!expected.inline||
       (!before.inline&&(!speaker(before.speech)||word(speaker(before.speech))==='의장')))return {rebuild:true};
    if(before.title!==expected.title){
      before.heading.replaceWith(expected.heading);
      before.lead.replaceWith(expected.lead);
    }
    if(!expected.inline||before.title===expected.title)before.speech.replaceWith(expected.speech);
  }else{
    // Insert only when the rest of the template unambiguously matches.
    if(at!==0||base.entries.length+1!==next.entries.length)return {rebuild:true};
    const anchor=[...base.article.querySelectorAll(':scope > h2')].find(h=>/^\[|^폐회 선언$/u.test(h.textContent.trim()));
    if(!anchor)return {rebuild:true};
    for(const [i,e] of base.entries.entries()){
      const target=next.entries[i+1];
      if(e.kind!==target.kind||e.title!==target.title)return {rebuild:true};
      if(e.kind!=='보고'){
        if(e.number!==target.number)return {rebuild:true};
        continue;
      }
      const from='보고 제'+e.number+'호',to='보고 제'+target.number+'호';
      if(!speaker(e.lead))return {rebuild:true};
      for(const node of [e.heading,e.lead]){
        const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
        let text;
        while((text=walker.nextNode())&&!text.data.includes(from)){}
        if(!text)return {rebuild:true};
        text.data=text.data.replace(from,to);
      }
    }
    const block=[expected.heading];
    for(let n=expected.lead;n&&!n.matches('hr,h2');n=n.nextElementSibling)block.push(n);
    anchor.before(...block,document.createElement('hr'));
  }
  return {content:base.t.innerHTML};
}

function currentScenarioDiff(){
  const base=activeDocumentRow()?.content_html;
  if(!base||!agendasLoaded||state.current?.meeting_type!=='BOARD'||!isScenarioDocument()||pendingPriorTitle())return null;
  const fresh=generatedDocumentRows().find(r=>r.type==='SCENARIO');
  return fresh?scenarioAgendaDiff(base,fresh.content,state.agendas):null;
}

async function applyBoardScenarioReport(){
  const owner=pdfActionOwner(),epoch=documentEditEpoch;
  const current=()=>pdfActionStillCurrent(owner)&&documentEditEpoch===epoch&&isScenarioDocument()
    &&state.currentStep==='documents'&&state.current?.meeting_type==='BOARD'
    &&['DRAFT','READY'].includes(state.current.status)&&!state.current.published_minute_id;
  if(!current())return;
  if(state.agendaDirty)throw Error('안건 탭에서 수정한 안건을 먼저 저장해 주세요.');
  if(documentConflicts.has(documentEditKey()))throw Error('최신 시나리오와 작성한 초안을 먼저 확인해 주세요.');
  if(MeetingPackageService.documentEdits.hasPending(owner))throw Error('전체 문서 저장으로 이전 저장 결과를 먼저 확인해 주세요.');
  if(state.documentDirty)rememberActiveDocument();
  const change=currentScenarioDiff();
  if(!change){renderBoardAgendaState();return;}
  // Like the materials synchronizer, only recheck the source on explicit
  // application. Never let an old tab merge superseded speech into a script.
  const latest=await window.ERPReadDeadline.run(signal=>MeetingPackageService.getPackageSections(
    owner.packageId,{section:'agenda',includeAgendas:true,signal}
  ));
  if(!current())return;
  if(latest.error||!Array.isArray(latest.data?.agendas))throw Error('안건을 확인하지 못했습니다. 다시 시도해 주세요.');
  const basis=rows=>JSON.stringify(rows.map(a=>[a.id,a.agenda_kind,a.title,a.summary||'',a.office_report||'',
    a.proposal_text||'',a.decision_draft||'',a.previous_board_source?.id]));
  if(basis(latest.data.agendas)!==basis(state.agendas)){
    if(!state.agendaDirty){
      state.agendas=agendaTypes(latest.data.agendas,state.current.assembly_booklet_data);
      renderAgendaList();checkpointAgendas();renderBoardAgendaState();
    }
    showToast('안건이 변경되었습니다. 최신 안건을 확인한 뒤 다시 반영해 주세요.');
    return;
  }
  if(change.rebuild){
    if($('applyBoardAgendaButton').textContent!=='시나리오 다시 만들기'){renderBoardAgendaState();return;}
    return generateAllDocuments();
  }
  const before=documentValue(activeDocumentRow());
  if(!documentEditingAllowed())await beginDocumentEdit();
  if(!current()||!documentEditingAllowed())return;
  if(before!==documentValue(activeDocumentRow())){
    renderBoardAgendaState();showToast('시나리오가 변경되었습니다. 최신 내용을 확인해 주세요.');return;
  }
  const row=activeDocumentRow();
  state.documents.set('SCENARIO',{...row,document_type:'SCENARIO',title:unifiedScenarioTitle(row.title||defaultDocumentTitle('SCENARIO')),
    content_html:sanitizeHtml(change.content),manually_edited:true});
  state.pendingDocuments.add('SCENARIO');
  renderActiveDocument();
  showToast('시나리오 초안에 반영했습니다. 내용을 확인한 뒤 저장해 주세요.');
}

function renderBoardAgendaState() {
  const actions=$('boardMaterialActions'),button=$('applyBoardAgendaButton'),label=$('boardAgendaState');
  const eligible=state.currentStep==='documents'&&document.body.hasAttribute('data-board-materials') && !!state.current
    && ['DRAFT','READY'].includes(state.current.status) && !pendingSection('documents');
  if(!eligible){actions.hidden=true;return;}
  if(isScenarioDocument()){
    const diff=state.current.published_minute_id?null:currentScenarioDiff();
    actions.hidden=!diff;
    if(!diff)return;
    label.toggleAttribute('data-changed',true);
    label.textContent=diff.rebuild?'저장된 안건과 시나리오가 다릅니다.':'전차 의사록 보고가 시나리오와 다릅니다.';
    button.textContent=diff.rebuild?'시나리오 다시 만들기':'전차 보고 반영';
    button.disabled=state.loading;
    return;
  }
  button.textContent='안건 변경사항 반영';
  const saved=documentSavedRows.get('MATERIALS')?.content_html;
  const current=agendasLoaded?generatedDocumentRows().find(row=>row.type==='MATERIALS'):null;
  const comparison=current&&saved?mergeBoardAgendaRows(sanitizeHtml(saved),sanitizeHtml(current.content),true):null;
  const changed=!!comparison?.changed;
  actions.hidden=!changed;
  label.toggleAttribute('data-changed',changed);
  label.textContent=changed?'저장된 안건이 회의자료와 다릅니다.':'';
  button.disabled=state.loading||!changed;
}

const borrowedBoardAgendaLeases = new WeakSet();
async function applyBoardAgendaChanges() {
  const route=guidedRoute(),owner=pdfActionOwner(),type='MATERIALS',epoch=documentEditEpoch;
  const current=()=>pdfActionStillCurrent(owner)&&epoch===documentEditEpoch&&guidedRoute()?.href===route?.href;
  if(state.current?.meeting_type!=='BOARD'||state.currentStep!=='documents'||(route&&(route.kind!=='BOARD'||!['materials','scenario'].includes(route.stage)))||isScenarioDocument()||!current()||!agendasLoaded||!['DRAFT','READY'].includes(state.current.status))return;
  if(documentConflicts.has(documentEditKey(type)))throw Error('최신 회의자료와 작성한 초안을 먼저 확인해 주세요.');
  if(state.documentDirty)rememberActiveDocument();
  const edits=MeetingPackageService.documentEdits;
  const tracked=edits.inspect(owner,type);
  const releaseBorrowed=async()=>{
    const lease=edits.inspect(owner,type);
    if(!lease||!borrowedBoardAgendaLeases.has(lease)||edits.hasPending(owner))return;
    try{
      await edits.manage(owner,type,'release');
      borrowedBoardAgendaLeases.delete(lease);
      if(current())documentEditStates.delete(documentEditKey(type));
    }catch(error){
      if(current())documentEditStates.set(documentEditKey(type),{failed:true});
    }
  };
  if(edits.hasPending(owner)){
    await saveWholeMeetingDraft({quiet:true});
    await releaseBorrowed();
    if(current()){renderActiveDocument();showToast('이전 저장 결과를 확인했습니다.');}
    return;
  }
  if(state.agendaDirty)throw Error('안건 탭에서 수정한 안건을 먼저 저장해 주세요.');
  const resultSource=await MeetingPackageService.getPackageSections(owner.packageId,{section:'notice-draft',includeAgendas:true});
  if(!current())return;
  if(resultSource.error||!resultSource.data)throw resultSource.error||Error('저장된 안건을 확인하지 못했습니다.');
  const saved=documentSavedRows.get(type);
  if(documentValue(resultSource.data.documents.find(row=>row.document_type===type))!==documentValue(saved))
    throw Error('회의자료가 다른 곳에서 변경되었습니다. 편집을 눌러 최신 자료와 초안을 확인해 주세요.');
  state.agendas=agendaTypes(resultSource.data.agendas,state.current.assembly_booklet_data);
  renderAgendaList();
  checkpointAgendas();
  const draft=state.documents.get(type);
  const existing=draft?.live_preview && !state.pendingDocuments.has(type) && saved ? saved : draft;
  const generated=generatedDocumentRows().find(row=>row.type===type);
  if(!generated)return;
  const base=existing?.content_html||'';
  const merged=base?mergeBoardAgendaRows(sanitizeHtml(base),sanitizeHtml(generated.content)):null;
  if(base&&!merged)throw Error('회의자료의 안건 구역을 확인할 수 없습니다. 기존 자료를 보존했습니다.');
  if(!merged?.changed&&base&&documentValue(existing)===documentValue(saved)){showToast('최신 안건이 이미 반영되어 있습니다.');return;}
  if(merged?.replacing&&existing.manually_edited&&!(await window.CoopDialog.confirm('회의자료의 안건 줄을 현재 안건으로 바꿀까요? 안건 줄 밖의 메모와 별첨은 유지합니다.')))return;
  if(!current())return;
  const borrow=!documentEditingAllowed(type) && !tracked?.owned;
  try{
    if(!documentEditingAllowed(type)){
      try{await acquireDocumentSet(owner,[type]);}
      finally{
        const lease=edits.inspect(owner,type);
        if(borrow&&lease?.owned)borrowedBoardAgendaLeases.add(lease);
      }
    }
    if(!current())return;
    const next={document_type:type,title:existing?.title||generated.title,
      content_html:sanitizeHtml(merged?.content||generated.content),version:Number(existing?.version||saved?.version||1),
      manually_edited:existing?.manually_edited===true,generated_at:existing?.generated_at||new Date().toISOString()};
    const result=await MeetingPackageService.saveDocuments(owner.packageId,[next],owner);
    if(!current())return;
    const savedDoc=result.data?.find(row=>row.document_type===type);
    if(result.error||!savedDoc){
      if(edits.hasPending(owner)){
        // Keep the exact attempted content for the existing save-result replay.
        state.documents.set(type,next);
        state.pendingDocuments.add(type);
        renderActiveDocument();
      }
      throw result.error||Error('회의자료 저장 결과를 확인해 주세요.');
    }
    state.documents.set(type,savedDoc);
    applySavedDocuments(owner,[savedDoc]);
  }finally{await releaseBorrowed();}
  if(!current())return;
  renderActiveDocument();
  await boardPublicationSaved('최신 안건을 회의자료에 반영했습니다.',owner);
}

async function refreshAssemblyForGeneration(owner, current, previous) {
  if (!current() || state.current.meeting_type !== 'GENERAL_ASSEMBLY' ||
      state.current.assembly_kind === 'EXTRAORDINARY' || state.sourceContext !== previous) return;
  // saveInfo already reloads these sources. Otherwise use one fresh read when
  // generating the document; never write the previous preview on a failed read.
  const {data,error}=await boundedMeetingRead(()=>getAssemblyContext(owner.packageId));
  if(!current())return;
  if(error || !data || !data.closing || !Array.isArray(data.dividend_batches))
    throw Error('결산·배당 자료를 불러오지 못했습니다. 다시 시도해 주세요.');
  state.sourceContext=data;
  renderAssemblySourceStatus();
}

async function generateAllDocuments() {
  if (!state.current) return;
  const type=state.activeDocument,owner=pdfActionOwner(),previousSource=state.sourceContext;
  const current=()=>pdfActionStillCurrent(owner)&&state.activeDocument===type;
  if(MeetingPackageService.documentEdits.hasPending(pdfActionOwner()))throw new Error('먼저 전체 저장 버튼으로 이전 저장 결과를 확인해 주세요.');
  if (['FINAL','CANCELLED'].includes(state.current.status)) throw new Error('종료된 회의의 준비문서는 다시 만들 수 없습니다.');
  if (state.documentDirty) rememberActiveDocument();
  const currentDoc=activeDocumentRow(type);
  const hasManualDraft=(currentDoc?.manually_edited||(isScenarioDocument(type)&&state.current.meeting_type==='BOARD'
    &&hasBoardScenarioBody(boardScenarioSelection(documentSavedRows).row)))&&currentDoc?.content_html;
  if (hasManualDraft && !(await window.CoopDialog.confirm('직접 고친 초안이 있습니다. 공통정보와 안건으로 다시 만들면 현재 문구가 바뀝니다. 계속할까요?'))) return;
  if(!current())return;
  if(isScenarioDocument(type)&&state.current.meeting_type==='BOARD')await loadPreviousScenarioStyle(owner);
  if(!current())return;
  await acquireDocumentSet(owner,[type]);
  if(!current())return;
  if(state.infoDirty)await saveInfo({ quiet: true });
  if(!current())return;
  if(state.agendaDirty)await saveAgendas({ quiet: true });
  if(!current())return;
  if (type==='MATERIALS'||isScenarioDocument(type)) await refreshAssemblyForGeneration(owner,current,previousSource);
  if(!current())return;
  const generatedAt = new Date().toISOString();
  const rows = generatedDocumentRows().filter(row=>row.type===type).map(row=> {
    const existing = state.documents.get(row.type);
    return {
      document_type:row.type,title: row.title,
      ...regeneratedDocumentPayload(row, existing),
      version: Number(existing?.version || 0) + 1,
      generated_at: generatedAt
    };
  });
  if(!rows.length)throw Error('선택한 문서를 만들 수 없습니다.');
  const {data,error}=await MeetingPackageService.saveDocuments(owner.packageId,rows,owner);
  if(error)throw error;
  if(!pdfActionStillCurrent(owner))return;
  for(const row of data||[]){state.documents.set(row.document_type,row);documentSavedRows.set(row.document_type,row);documentConflicts.delete(documentEditKey(row.document_type));}
  for(const row of data||[])state.pendingDocuments.delete(row.document_type);
  renderEditorHeader();
  renderActiveDocument();
  if(guidedRoute()?.kind!=='BOARD'){
    await loadPackages();
    renderPackages();
  }
  syncSavedMeetingProgress();
  if(isScenarioDocument(type))showToast('시나리오를 만들었습니다.');
  else await boardPublicationSaved('회의자료를 만들었습니다. 확인한 뒤 자료 확정을 눌러 주세요.',owner);
}

async function acquireDocumentSet(owner,types) {
  for(const type of types){
    if(!pdfActionStillCurrent(owner))throw new Error('현재 회의를 다시 확인해 주세요.');
    const result=await MeetingPackageService.documentEdits.manage(owner,type,'acquire');
    if(!pdfActionStillCurrent(owner))throw new Error('현재 회의를 다시 확인해 주세요.');
    documentEditStates.set(documentEditKey(type),result);
    if(!result.owned)throw new Error(`${result.holder_name||'다른 담당자'} 님이 ${DOC_LABEL[type]}을 편집 중입니다.`);
    if(documentValue(result.document)!==documentValue(documentSavedRows.get(type)))throw new Error(`${DOC_LABEL[type]}의 저장 내용이 바뀌었습니다. 해당 문서의 편집을 눌러 최신 내용과 초안을 확인해 주세요.`);
  }
}

async function saveWholeMeetingDraft({ quiet = false } = {}) {
  if (!state.current) return;
  checkBookletMoney();
  if (state.current.status === 'FINAL') throw new Error('이미 의사록으로 확정된 회의입니다.');
  const owner=pdfActionOwner();
  if(state.documentDirty)rememberActiveDocument();
  if(MeetingPackageService.documentEdits.hasPending(owner)){
    const result=await MeetingPackageService.saveDocuments(owner.packageId,[],owner);
    if(result.error)throw result.error;
    if(!pdfActionStillCurrent(owner))return;
    if(state.documentDirty)rememberActiveDocument();
    applySavedDocuments(owner,result.data);
    if(!quiet)showToast('이전 저장 결과를 확인했습니다. 추가 수정은 다시 저장해 주세요.');
    return;
  }
  const dirtyTypes=[...state.pendingDocuments].filter(type=>documentValue(state.documents.get(type))!==documentValue(documentSavedRows.get(type)));
  for(const type of dirtyTypes){
    if(documentConflicts.has(documentEditKey(type)))throw new Error(`${DOC_LABEL[type]}의 최신 저장본과 작성한 초안을 먼저 확인해 주세요.`);
  }
  const rows = dirtyTypes.map(type => {
    const existing=state.documents.get(type);
    return {document_type:type,title:existing?.title||defaultDocumentTitle(type),content_html:existing?.content_html||'',
      version:Number(existing?.version||1),manually_edited:existing?.manually_edited===true,generated_at:existing?.generated_at||null};
  });
  const epoch=documentEditEpoch;
  await acquireDocumentSet(owner,dirtyTypes.filter(type=>!documentEditingAllowed(type)));
  if(!pdfActionStillCurrent(owner)||epoch!==documentEditEpoch)return;
  if(state.documentDirty)rememberActiveDocument();
  for(const type of [...state.pendingDocuments])if(!dirtyTypes.includes(type)&&documentValue(state.documents.get(type))===documentValue(documentSavedRows.get(type))){
    state.pendingDocuments.delete(type);if(type===state.activeDocument)state.documentDirty=false;
  }
  if(state.infoDirty)await saveInfo({ quiet: true });
  if(!pdfActionStillCurrent(owner)||epoch!==documentEditEpoch)return;
  if(state.agendaDirty)await saveAgendas({ quiet: true });
  if(!pdfActionStillCurrent(owner)||epoch!==documentEditEpoch)return;
  if(epoch!==documentEditEpoch)return;
  const material=rows.find(row=>row.document_type==='MATERIALS');
  if(material){
    const basis=await confirmMaterialEditBasis(owner,()=>pdfActionStillCurrent(owner)&&epoch===documentEditEpoch);
    material.expected_pdf_revision=basis.pdf_revision;
  }
  const { data, error } = await MeetingPackageService.saveDocuments(owner.packageId, rows, owner);
  if (error) throw error;
  if(!pdfActionStillCurrent(owner))return;
  if(state.documentDirty)rememberActiveDocument();
  applySavedDocuments(owner,data);
  if (!quiet) {
    if(data?.some(row=>row.document_type==='MATERIALS'))await boardPublicationSaved('수정한 내용을 저장했습니다.',owner);
    else showToast('수정한 내용을 저장했습니다.');
  }
}

async function openNoticeFromAgendas() {
  const previousSource=state.sourceContext;
  const route=guidedRoute(),owner=pdfActionOwner(),flow=window.ErpBoardFlow;
  if(!['BOARD','GENERAL_ASSEMBLY'].includes(route?.kind)||route.stage!=='agenda'||route.id!==owner.packageId)return;
  const current=()=>pdfActionStillCurrent(owner)&&guidedRoute()?.href===route.href;
  const latest=await flow.read(supabase,owner.coopId,route);
  if(!current())return;
  flow.adopt(latest);
  if(latest.status==='CANCELLED'||latest.minuteId)return;
  if(latest.approvalId&&!['반려','결재취소','취소','회수'].includes(latest.approvalStatus)){
    openGuidedStage(route.id,'approval',route.kind);return;
  }
  validateSchedule();
  if(!$('meetingDate').value||!$('startTime').value||!$('meetingLocation').value.trim())
    throw Error('기본정보에서 회의 일시·장소를 확인해 주세요.');
  const inputs=collectAgendasFromDom();
  if(inputs.some(agenda=>!agenda.title?.trim()))throw Error('안건 제목을 모두 입력해 주세요.');
  if(state.infoDirty)await saveInfo({quiet:true});
  if(!current())return;
  if(state.agendaDirty)await saveAgendas({quiet:true});
  if(!current())return;
  if(route.kind==='BOARD'){
    if(!state.agendas.some(a=>!!a.title?.trim()))throw Error('공문에 넣을 안건을 먼저 저장해 주세요.');
    openGuidedStage(route.id,'approval',route.kind);return;
  }
  await refreshAssemblyForGeneration(owner,current,previousSource);
  if(!current())return;
  const content=buildAssemblyMaterials({row:state.current,agendas:state.agendas,coopName:state.runtime.coop_name,
    company:state.company,officials:state.officials,sourceContext:state.sourceContext});
  const titles=html=>{const t=document.createElement('template');t.innerHTML=html;
    return [...t.content.querySelectorAll('.meeting-chapter.chapter-bill > h2')].map(el=>el.textContent.trim());};
  const expected=titles(content);
  if(!expected.length)throw Error('공문에 넣을 안건을 먼저 저장해 주세요.');
  const {data,error}=await MeetingPackageService.getPackageSections(route.id,{section:'notice-draft',includeAgendas:false});
  if(!current())return;
  if(error)throw error;
  const saved=data.documents.find(doc=>doc.document_type==='MATERIALS');
  if(saved?.content_html?.trim()){
    if(JSON.stringify(titles(saved.content_html))!==JSON.stringify(expected))
      throw Error('저장된 자료집과 현재 안건 제목·순서가 달라요. 총회 자료집 탭에서 먼저 맞춰 주세요.');
  }else{
    // Use the existing document lock and saved title fingerprint. The draft is
    // not marked READY until the separate post-notice confirmation action.
    if(saved)documentSavedRows.set('MATERIALS',saved);
    await acquireDocumentSet(owner,['MATERIALS']);
    if(!current())return;
    const result=await MeetingPackageService.saveDocuments(route.id,[{document_type:'MATERIALS',title:defaultDocumentTitle('MATERIALS'),
      content_html:sanitizeHtml(content),version:Number(saved?.version||0)+1,manually_edited:false}],owner);
    if(!current())return;
    if(result.error||!result.data?.some(doc=>doc.document_type==='MATERIALS'))throw result.error||Error('안건 저장 결과를 확인해 주세요.');
    applySavedDocuments(owner,result.data);
    await MeetingPackageService.documentEdits.manage(owner,'MATERIALS','release');
  }
  if(current())openGuidedStage(route.id,'approval',route.kind);
}

async function completeMeetingMaterials() {
  if (!state.current||isScenarioDocument()) return;
  const owner=pdfActionOwner();
  const route=guidedRoute();
  if(route?.kind==='GENERAL_ASSEMBLY'){
    const flow=window.ErpBoardFlow,latest=await flow.read(supabase,owner.coopId,route);
    if(!pdfActionStillCurrent(owner)||guidedRoute()?.href!==route.href)return;
    flow.adopt(latest);
    if(!flow.posted(latest))throw Error('소집 공문을 문서함에 게시한 뒤 자료집을 확정해 주세요.');
  }
  if(!$('meetingDate').value||!$('startTime').value||!$('meetingLocation').value.trim())throw new Error('회의 일시와 장소를 확인해 주세요.');
  if(state.documentDirty)rememberActiveDocument();
  const agendas=collectAgendasFromDom(),material=state.documents.get('MATERIALS');
  if(!material?.content_html?.trim())throw new Error('확정할 회의자료를 확인해 주세요.');
  const defaultPlan=agendas.length===0?savedRegularAssemblyPlan(state.current,material):null;
  if(agendas.some(agenda=>!agenda.title?.trim())||(!agendas.length&&!defaultPlan))throw new Error('안건 제목을 모두 입력해 주세요.');
  if(defaultPlan&&(!/data-assembly-plan="[0-9a-f]+"/.test(material.content_html)||material.content_html.includes('data-assembly-legacy="1"'))){
    // The old HTML body stays as stored. Add only the metadata the existing
    // linked-minutes reader needs, and only on the user's explicit confirmation.
    const content=withLegacyAssemblyPlan(material.content_html,defaultPlan);
    if(!content)throw Error('저장된 자료집에서 안건을 확인하지 못했어요. 회의자료를 다시 확인해 주세요.');
    state.documents.set('MATERIALS',{...material,content_html:content});
  }
  if(documentValue(state.documents.get('MATERIALS'))!==documentValue(documentSavedRows.get('MATERIALS')))state.pendingDocuments.add('MATERIALS');
  await saveWholeMeetingDraft({ quiet: true });
  if(!pdfActionStillCurrent(owner))return;
  if(hasUnsavedPacketChanges()||!documentSavedRows.get('MATERIALS')?.content_html?.trim())throw new Error('남아 있는 수정 내용을 저장하고 회의자료를 확인한 뒤 확정해 주세요.');
  const updated = await MeetingPackageService.updatePackage(state.current.id, { status: 'READY' });
  if (updated.error) throw updated.error;
  if(!pdfActionStillCurrent(owner)||updated.data?.id!==owner.packageId)return;
  state.current = updated.data;
  syncSavedMeetingProgress();
  renderEditorHeader();
  const index=state.packages.findIndex(row=>row.id===updated.data.id);
  if(index>=0)state.packages[index]=updated.data;
  renderPackages();
  window.ErpWorkspaceResume?.checkpoint($('editorBody'));
  showToast(updated.data.meeting_type==='GENERAL_ASSEMBLY'?'총회 자료집을 확정했습니다.':'회의자료를 확정했습니다.');
}

function orderedEditFileKey(files) {
  const ordered=[...files].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
  return JSON.stringify([pdfManifestKey(ordered),ordered.map(file=>Number(file.sort_order||0))]);
}
async function confirmMaterialEditBasis(owner,current=()=>pdfActionStillCurrent(owner)) {
  const basis=await window.ERPReadDeadline.run(signal=>MeetingPackageService.getMaterialEditBasis(owner,{signal}));
  if(!current())throw Object.assign(Error('다른 문서로 이동했습니다.'),{code:'MEETING_EDIT_REQUEST_STALE'});
  if(orderedEditFileKey(basis.files)!==orderedEditFileKey(state.pdfAttachments)){
    // Printing never adopts files. An explicit edit can refresh the list but
    // must not apply or confirm an action that referred to the old list.
    invalidateMeetingPdfContext();
    state.pdfAttachments=basis.files;
    renderPdfAttachmentList();
    if(state.activeDocument==='MATERIALS'&&state.current.meeting_type==='BOARD')renderBoardAnnexLinks();
    else if(state.current.meeting_type==='BOARD'){
      const row=state.documents.get('MATERIALS');
      if(row?.content_html){
        const template=document.createElement('template');template.innerHTML=row.content_html;
        const ids=new Set(basis.files.map(file=>file.id));
        template.content.querySelectorAll('.board-pdf-annex').forEach(node=>{if(!ids.has(node.dataset.boardPdfId))node.remove();});
        state.documents.set('MATERIALS',{...row,content_html:template.innerHTML});
      }
    }
    throw Error('MEETING_PDF_LIST_CHANGED');
  }
  return basis;
}

async function saveActiveDocument({ quiet = false } = {}) {
  if (!state.current) return;
  cancelMeetingPdfWarm();
  const owner=pdfActionOwner(),type=state.activeDocument,epoch=documentEditEpoch;
  const current=()=>pdfActionStillCurrent(owner)&&state.activeDocument===type&&epoch===documentEditEpoch;
  const pending=MeetingPackageService.documentEdits.hasPending(owner);
  if(!documentEditingAllowed(type)&&!pending)throw new Error('문서의 편집권을 먼저 확인해 주세요.');
  const basis=type==='MATERIALS'&&!pending?await confirmMaterialEditBasis(owner,current):null;
  if(!current())return {confirmed:false};
  rememberActiveDocument({copyLegacy:true});
  const row = state.documents.get(type);
  if (!row?.content_html) throw new Error('저장할 문서 내용이 없습니다. 먼저 초안을 만들어 주세요.');
  const { data, documents, error } = await MeetingPackageService.saveDocument(owner.packageId, type, {
    title: row.title,
    content_html: row.content_html,
    version: Number(row.version || 1),
    manually_edited: true,
    generated_at: row.generated_at || null,
    ...(basis?{expected_pdf_revision:basis.pdf_revision}:{})
  },owner);
  if (error) throw error;
  if(!pdfActionStillCurrent(owner))return;
  if(state.documentDirty)rememberActiveDocument();
  applySavedDocuments(owner,documents||[data]);
  const accepted=(documents||[data]).find(item=>item?.document_type===type);
  const confirmed=!!accepted&&documentValue(state.documents.get(type))===documentValue(accepted)
    &&!state.pendingDocuments.has(type);
  if(state.activeDocument===type&&confirmed){
    for(const id of ['documentTitle','documentEditor','chapterTitle','chapterEditor'])window.ErpWorkspaceResume?.checkpoint($(id));
  }
  if (!quiet && state.activeDocument===type) {
    if(!confirmed)showToast('이전 저장 결과를 확인했습니다. 지금 수정한 본문은 아직 저장되지 않았습니다.');
    else if(type==='MATERIALS')await boardPublicationSaved('회의자료를 저장했습니다.',owner);
    else showToast(`${DOC_LABEL[type]}을 저장했습니다.`);
  }
  return {confirmed};
}

const BOOK_PRINT_CSS = `
  @page { size:A4; margin:18mm 18mm 20mm;
    @bottom-center { content:counter(page); font:700 11pt/1.2 sans-serif; color:#52635a; vertical-align:bottom; padding-bottom:4mm; }
  }
  ${['cover','inside-cover','book-blank','back-cover','full-pdf'].map(name=>fullPrintPageRule(name)).join('\n  ')}
  @page book:left { margin-left:18mm; margin-right:22mm; }
  @page book:right { margin-left:22mm; margin-right:18mm; }
  :root{--booklet-body-primary:#1b4d3e;--booklet-body-accent:#6b7c73;--booklet-body-tint:#f4f7f5;--booklet-body-line:#b8c7bf;--booklet-body-muted:#52635a}
  .chapter-cover,.chapter-order,.chapter-back{--booklet-cover-primary:#1b4d3e;--booklet-cover-accent:#6b7c73;--booklet-cover-tint:#f4f7f5;--booklet-cover-line:#b8c7bf;--booklet-cover-muted:#52635a}
  *{box-sizing:border-box}
  html,body{margin:0;color:#111827;background:#fff;font-family:"Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;font-size:11pt;line-height:1.62;word-break:keep-all;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  h1{font-size:21pt;line-height:1.3;margin:0 0 16pt;padding-bottom:9pt;border-bottom:2pt solid var(--booklet-body-primary);color:var(--booklet-body-primary);letter-spacing:-.025em}
  h2{font-size:14.5pt;line-height:1.4;margin:17pt 0 8pt;color:var(--booklet-body-primary);break-after:avoid;page-break-after:avoid}
  h3{font-size:12pt;margin:12pt 0 6pt;color:#1f2937;break-after:avoid;page-break-after:avoid}
  h4,p,li,td,th,div,span,small{font-size:11pt}p,li,td,dd{word-break:keep-all;overflow-wrap:break-word}
  p,li{orphans:3;widows:3}
  table{width:100%;border-collapse:collapse;margin:10pt 0;border-top:1.5pt solid var(--booklet-body-primary);border-bottom:1.5pt solid var(--booklet-body-primary);break-inside:auto}
  tr{break-inside:avoid;break-after:auto}
  th,td{border:0;border-bottom:.75pt solid var(--booklet-body-line);border-right:.75pt solid var(--booklet-body-line);padding:7pt 8pt;vertical-align:top}
  th:last-child,td:last-child{border-right:0}
  tbody tr:last-child>th,tbody tr:last-child>td{border-bottom:0}
  th{background:var(--booklet-body-tint);color:var(--booklet-body-primary);font-weight:800}
  thead th{border-bottom:1pt solid var(--booklet-body-primary)}
  thead{display:table-header-group}tfoot{display:table-footer-group}
  .amount,.rpt-amt{text-align:right;font-variant-numeric:tabular-nums}
  .speaker{border-left:2.5pt solid var(--booklet-body-primary);padding:6pt 9pt;margin:7pt 0;background:var(--booklet-body-tint)}
  ${scenarioSpeakerCss}
  .board-scenario h2{break-after:avoid;page-break-after:avoid}
  .board-scenario p.speaker,.board-scenario p.action{break-inside:avoid;page-break-inside:avoid}
  .action{background:var(--booklet-body-tint);color:var(--booklet-body-primary);border:.75pt solid var(--booklet-body-line);padding:6pt 8pt}
  .source-caption{margin:-6pt 0 16pt;padding:8pt 10pt;border-left:3pt solid var(--booklet-body-primary);background:var(--booklet-body-tint);color:var(--booklet-body-muted)}
  .source-agenda-row{display:grid;grid-template-columns:95pt 1fr;gap:3pt 9pt;padding:5pt 0;border-bottom:.5pt solid var(--booklet-body-line)}
  .source-agenda-row small{grid-column:2}
  .board-one-paper h1{text-align:center;font-size:19pt}.board-one-paper h2{font-size:13pt;margin:10pt 0 4pt}.board-one-paper .source-agenda-row{padding:3pt 0}
  .board-memo-space{margin-top:7pt;break-inside:avoid}.board-memo-line{height:8mm;border-bottom:.75pt solid var(--booklet-body-line)}
  .board-text-annex{break-before:page;page-break-before:always;color:#111827;line-height:1.75}
  .board-annex-heading{margin:0 0 16pt;padding:11pt 13pt;border-top:2.5pt solid var(--booklet-body-primary);border-bottom:1pt solid var(--booklet-body-line);background:var(--booklet-body-tint);break-inside:avoid}
  .board-annex-heading span{display:block;margin:0 0 4pt;color:var(--booklet-body-primary);font-weight:800}
  .board-annex-heading h1{margin:0;padding:0;border:0;font-size:18.5pt;color:#111827}
  .board-annex-body h2{margin:18pt 0 8pt;padding:0 0 5pt;border-bottom:1pt solid var(--booklet-body-line);color:var(--booklet-body-primary);font-size:14.5pt;break-after:avoid}
  .board-annex-body h3{margin:14pt 0 5pt;color:#111827;font-size:12pt;break-after:avoid}
  .board-annex-body p{margin:5pt 0;font-size:11pt;line-height:1.75;orphans:3;widows:3}
  .meeting-org-info{margin:14pt 0 0;padding:9pt 11pt;border:1pt solid var(--booklet-body-line);border-radius:3pt;background:var(--booklet-body-tint);text-align:left;break-inside:avoid}
  .meeting-org-info>div{display:grid;grid-template-columns:58pt minmax(0,1fr);gap:5pt 8pt;padding:2pt 0}
  .meeting-org-info dt,.meeting-org-info dd{font-size:11pt}.meeting-org-info dt{color:var(--booklet-body-primary);font-weight:800}.meeting-org-info dd{margin:0;overflow-wrap:anywhere}
  .assembly-back .meeting-org-info{width:155mm;margin:16pt auto 0;border-color:var(--booklet-cover-line);background:var(--booklet-cover-tint)}
  .assembly-back .meeting-org-info dt{color:var(--booklet-cover-primary)}
  .meeting-chapter{page:book;min-height:0;break-after:page;position:relative}
  .meeting-chapter:last-child{break-after:auto}
  .chapter-pdf-attachment{page:full-pdf;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .pdf-attachment-page-image{display:block;max-width:100%;max-height:296.5mm;width:auto;height:auto;object-fit:contain}
  .chapter-cover{page:cover;width:210mm;height:296.5mm;padding:20mm 18mm;overflow:hidden;break-after:page}
  .chapter-inside-cover{page:inside-cover;width:210mm;height:296.5mm;overflow:hidden;break-after:page}
  .chapter-book-blank{page:book-blank;width:210mm;height:296.5mm;overflow:hidden;break-after:page}
  .chapter-back{page:back-cover;width:210mm;height:296.5mm;padding:20mm 18mm;overflow:hidden;break-after:auto}
  .assembly-cover{height:100%;padding:16mm 15mm;border:1pt solid var(--booklet-cover-accent);display:grid;grid-template-rows:auto 1fr auto auto;align-items:start}
  .assembly-cover .org-name{margin:0;padding-bottom:11pt;border-bottom:2pt solid var(--booklet-cover-primary);color:var(--booklet-cover-primary);font-size:14pt;font-weight:800;letter-spacing:.02em}
  .assembly-cover>p:nth-of-type(2){align-self:end;margin:0 0 8pt;color:var(--booklet-cover-muted);font-size:13pt;font-weight:700;letter-spacing:.04em}
  .assembly-cover h1{font-size:34pt;line-height:1.22;margin:0;padding-bottom:16pt;border-bottom:2pt solid var(--booklet-cover-accent);color:var(--booklet-cover-primary);font-weight:800}
  .assembly-cover dl{margin:64pt 0 0;padding:13pt 15pt;background:var(--booklet-cover-tint);border:1pt solid var(--booklet-cover-line);border-left:3pt solid var(--booklet-cover-primary);display:grid;grid-template-columns:52pt 1fr;gap:7pt 12pt}
  .assembly-cover dt{color:var(--booklet-cover-primary);font-weight:800}.assembly-cover dd{margin:0;font-weight:700;color:#111827}
  .chapter-order>h1{color:var(--booklet-cover-primary);border-bottom:2pt solid var(--booklet-cover-primary)}
  .chapter-order>h2{color:var(--booklet-cover-primary);font-size:13.5pt;margin:16pt 0 6pt;padding-left:8pt;border-left:2.5pt solid var(--booklet-cover-primary)}
  .chapter-order .chapter-subtitle{margin:-8pt 0 14pt;color:var(--booklet-cover-muted);font-weight:700}
  .chapter-order .bill-list{list-style:none;padding:0;margin:8pt 0 14pt;border-top:1pt solid var(--booklet-cover-primary);border-bottom:1pt solid var(--booklet-cover-primary)}
  .chapter-order .bill-list li{display:flex;align-items:baseline;gap:10pt;padding:6.5pt 4pt;border-bottom:.75pt dotted var(--booklet-cover-line)}
  .chapter-order .bill-list li:last-child{border-bottom:0}
  .chapter-order .bill-list li strong{flex:0 0 auto;min-width:52pt;padding:1.5pt 6pt;text-align:center;background:var(--booklet-cover-tint);border:.75pt solid var(--booklet-cover-line);border-radius:2pt;color:var(--booklet-cover-primary);font-weight:800}
  .assembly-inside-cover{width:100%;height:100%;background:#fff}
  .assembly-book-blank{width:100%;height:100%;background:#fff}
  .assembly-back{height:100%;padding:16mm 15mm;border:1pt solid var(--booklet-cover-accent);display:flex;flex-direction:column;justify-content:center;text-align:center}
  .assembly-back h1{font-size:30pt;line-height:1.35;border:0;color:var(--booklet-cover-primary)}.assembly-back hr{width:42mm;border:0;border-top:2.5pt solid var(--booklet-cover-primary);margin:22pt auto}
  .assembly-back h2{color:var(--booklet-cover-primary);margin:0 0 6pt}
  .chapter-bill>h1{color:var(--booklet-body-primary);font-size:16pt;border-bottom:1.5pt solid var(--booklet-body-primary)}.chapter-bill>h2{font-size:21pt;color:#111827;margin-top:6pt}
  .bill-vote-requirement{padding:6pt 8pt;border:1pt solid var(--booklet-body-line);border-left:3pt solid var(--booklet-body-primary);background:var(--booklet-body-tint);break-inside:avoid}
  .bill-content-card{margin:14pt 0;overflow:hidden;border:1pt solid var(--booklet-body-line);border-radius:4pt;background:#fff;break-inside:avoid}
  .bill-content-card>h3{display:flex;align-items:center;gap:7pt;margin:0;padding:8pt 11pt;border-bottom:1pt solid var(--booklet-body-line);background:var(--booklet-body-tint);color:var(--booklet-body-primary)}
  .bill-content-card>h3>span{width:20pt;height:20pt;display:inline-grid;place-items:center;border-radius:3pt;background:var(--booklet-body-primary);color:#fff;font-weight:800}
  .bill-content-body{padding:11pt 13pt}.bill-content-body>:first-child{margin-top:0}.bill-content-body>:last-child{margin-bottom:0}
  .bill-major-content{display:grid;grid-template-columns:88pt 1fr;border-top:1.2pt solid var(--booklet-body-primary);border-bottom:1.2pt solid var(--booklet-body-primary);margin:0}.bill-major-content dt,.bill-major-content dd{margin:0;padding:8.5pt 10pt;border-bottom:.75pt solid var(--booklet-body-line)}.bill-major-content dt{font-weight:800;color:var(--booklet-body-primary);background:var(--booklet-body-tint);border-right:.75pt solid var(--booklet-body-line)}.bill-major-content dd{background:#fff}.bill-major-content dt:last-of-type,.bill-major-content dd:last-of-type{border-bottom:0}
  .business-report-overview{margin:0 0 14pt;padding:12pt 14pt;border:1pt solid var(--booklet-body-line);border-left:3.5pt solid var(--booklet-body-primary);border-radius:3pt;background:var(--booklet-body-tint);break-inside:avoid}.business-report-overview>span{display:inline-block;margin-bottom:4pt;color:var(--booklet-body-primary);font-weight:800}.business-report-overview .chapter-lead{margin:0;font-weight:700;line-height:1.68}
  .business-report-list{list-style:none;padding:0;margin:0;counter-reset:business-item;display:grid;gap:7pt}.business-report-list li{counter-increment:business-item;position:relative;margin:0;padding:9pt 11pt 9pt 38pt;border:.75pt solid var(--booklet-body-line);border-radius:3pt;background:#fff;break-inside:avoid}.business-report-list li::before{content:counter(business-item);position:absolute;left:10pt;top:8pt;width:21pt;height:21pt;display:grid;place-items:center;border-radius:3pt;background:var(--booklet-body-tint);border:.75pt solid var(--booklet-body-line);color:var(--booklet-body-primary);font-weight:800}
  .budget-balance{padding:8pt 10pt;border-radius:4pt;font-weight:800}.budget-balance.is-unbalanced{background:#fef2f2;color:#b91c1c;border:1pt solid #fecaca}
  .chapter-financial>h1,.chapter-minutes>h1,.chapter-audit>h1{border-bottom-color:var(--booklet-body-primary)}
  .audit-report-document,.business-plan-document{color:#111827}
  .audit-document-heading,.business-plan-heading{text-align:center;margin-bottom:16pt;padding:15pt 14pt 13pt;border-top:2.5pt solid var(--booklet-body-primary);border-bottom:1pt solid var(--booklet-body-line);background:var(--booklet-body-tint);break-inside:avoid}
  .audit-document-heading>span,.business-plan-heading>span{display:inline-block;padding:3pt 9pt;border:1pt solid var(--booklet-body-line);border-radius:2pt;background:#fff;color:var(--booklet-body-primary);font-weight:800}
  .audit-document-heading h1,.business-plan-heading h1{margin:7pt 0 3pt;padding:0;border:0;font-size:21pt;line-height:1.28;letter-spacing:-.02em;color:var(--booklet-body-primary)}
  .audit-document-heading h1{letter-spacing:.18em}
  .audit-document-heading p,.business-plan-heading p{margin:0;color:var(--booklet-body-muted);font-weight:700}
  .audit-meta-table{margin:0 0 13pt}
  .audit-meta-table th,.audit-meta-table td{padding:7.5pt 9pt}.audit-meta-table th{width:86pt;text-align:left;background:var(--booklet-body-tint);color:var(--booklet-body-primary)}
  .audit-purpose{margin:0 0 15pt;padding:9pt 11pt;border:1pt solid var(--booklet-body-line);border-left:3.5pt solid var(--booklet-body-primary);border-radius:3pt;background:var(--booklet-body-tint)}
  .audit-section-title,.business-plan-section>h2{display:flex;align-items:center;gap:8pt;margin:18pt 0 8pt;padding:0 0 6pt;border-bottom:1.5pt solid var(--booklet-body-primary);color:var(--booklet-body-primary);break-after:avoid}
  .audit-section-title>span,.business-plan-section>h2>span{width:23pt;height:23pt;display:inline-grid;place-items:center;border-radius:3pt;background:var(--booklet-body-primary);color:#fff;font-weight:800}
  .audit-result-block{margin:9pt 0;padding:0;overflow:hidden;border:1pt solid var(--booklet-body-line);border-radius:4pt;background:#fff;break-inside:avoid}
  .audit-result-block>h3{display:flex;align-items:center;gap:7pt;margin:0;padding:8pt 10pt;border-bottom:.75pt solid var(--booklet-body-line);background:var(--booklet-body-tint);color:var(--booklet-body-primary)}
  .audit-result-block>h3>span{width:20pt;height:20pt;display:inline-grid;place-items:center;border-radius:3pt;background:#fff;border:.75pt solid var(--booklet-body-line);color:var(--booklet-body-primary);font-weight:800}
  .audit-result-block>ul{margin:9pt 13pt;padding-left:18pt}
  .audit-writing-box{margin:9pt 12pt 11pt;padding:8.5pt 11pt;border:1pt solid var(--booklet-body-line);border-radius:3pt;background:var(--booklet-body-tint);break-inside:avoid}
  .audit-writing-box>strong{display:block;margin-bottom:4pt;color:var(--booklet-body-primary)}
  .audit-writing-box p{min-height:18pt;margin:0;white-space:pre-wrap}
  .audit-writing-box-required{border-width:1.5pt;border-color:var(--booklet-body-primary);background:var(--booklet-body-tint)}
  .audit-overall-opinion{font-weight:700}
  .audit-summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7pt;margin:9pt 0}
  .audit-summary-grid>div{position:relative;overflow:hidden;padding:8.5pt 10pt 8.5pt 13pt;border:1pt solid var(--booklet-body-line);border-radius:3pt;background:var(--booklet-body-tint);break-inside:avoid}
  .audit-summary-grid>div:before{content:"";position:absolute;inset:0 auto 0 0;width:3pt;background:var(--booklet-body-primary)}
  .audit-summary-grid span{display:block;color:var(--booklet-body-muted)}.audit-summary-grid strong{display:block;margin-top:3pt;font-variant-numeric:tabular-nums}
  .audit-signature-panel{margin-top:18pt;padding:12pt 14pt;border-top:1.5pt solid var(--booklet-body-primary);background:var(--booklet-body-tint);break-inside:avoid}.audit-signature-date{margin:0 0 9pt;text-align:center;font-weight:800}.audit-signers{width:260pt;margin-left:auto;text-align:right;break-inside:avoid}.audit-signers>strong{display:block;margin-bottom:6pt;color:var(--booklet-body-primary)}
  .business-plan-section{margin:0 0 16pt}.business-plan-goal blockquote{margin:0;padding:12pt 14pt;border:1pt solid var(--booklet-body-line);border-left:3.5pt solid var(--booklet-body-primary);border-radius:3pt;background:var(--booklet-body-tint);color:var(--booklet-body-primary);line-height:1.68;break-inside:avoid}
  .business-plan-list{list-style:none;margin:0;padding:0;counter-reset:plan-item;display:grid;gap:7pt}.business-plan-list li{counter-increment:plan-item;position:relative;padding:9pt 11pt 9pt 38pt;border:.75pt solid var(--booklet-body-line);border-radius:3pt;background:#fff;break-inside:avoid}.business-plan-list li:before{content:counter(plan-item);position:absolute;left:10pt;top:8pt;width:21pt;height:21pt;display:grid;place-items:center;border-radius:3pt;background:var(--booklet-body-tint);border:.75pt solid var(--booklet-body-line);color:var(--booklet-body-primary);font-weight:800}
  .business-plan-empty{padding:10pt 12pt;border:1pt dashed var(--booklet-body-line);border-radius:3pt;background:var(--booklet-body-tint);color:var(--booklet-body-muted)}
  .budget-panel{margin:10pt 0;overflow:hidden;border:1pt solid var(--booklet-body-line);border-radius:4pt;background:#fff;break-inside:avoid}.budget-panel>h3{display:flex;align-items:center;gap:7pt;margin:0;padding:8pt 10pt;border-bottom:1pt solid var(--booklet-body-line);background:var(--booklet-body-tint);color:var(--booklet-body-primary)}.budget-panel>h3>span{width:20pt;height:20pt;display:inline-grid;place-items:center;border-radius:3pt;background:var(--booklet-body-primary);color:#fff;font-weight:800}
  .budget-data-table{margin:0;border-top:0;border-bottom:0}.budget-data-table th,.budget-data-table td{padding:6.5pt 8pt}.budget-data-table thead th{background:#f8faf9;color:#1f2937;border-bottom:1pt solid var(--booklet-body-primary)}.budget-data-table tfoot th{border-top:1.5pt solid var(--booklet-body-primary);background:var(--booklet-body-tint);color:var(--booklet-body-primary)}
  .business-plan-note{margin:11pt 0 0;padding:8.5pt 11pt;border:1pt solid var(--booklet-body-line);border-radius:3pt;background:var(--booklet-body-tint);color:var(--booklet-body-muted);break-inside:avoid}
  .financial-statement-page{color:#111827}
  .financial-statement-heading{text-align:center;margin-bottom:16pt;padding:15pt 14pt 13pt;border-top:2.5pt solid var(--booklet-body-primary);border-bottom:1pt solid var(--booklet-body-line);background:var(--booklet-body-tint);break-inside:avoid}
  .financial-statement-heading>span{display:inline-block;padding:3pt 9pt;border:1pt solid var(--booklet-body-line);border-radius:2pt;background:#fff;color:var(--booklet-body-primary);font-weight:800}
  .financial-statement-heading h1{margin:8pt 0 3pt;padding:0;border:0;font-size:20pt;line-height:1.28;letter-spacing:-.025em;color:var(--booklet-body-primary);word-break:keep-all}
  .financial-statement-heading p{margin:0;font-weight:700;color:var(--booklet-body-muted)}
  .financial-statement-heading small{display:block;margin-top:6pt;text-align:right;color:var(--booklet-body-muted)}
  .financial-statement-section{margin:0 0 15pt;break-inside:avoid}.financial-statement-card{overflow:hidden;border:1pt solid var(--booklet-body-line);border-radius:4pt;background:#fff}
  .financial-balance-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10pt;align-items:start}
  .financial-balance-grid .financial-statement-section{margin-bottom:10pt}
  .financial-balance-grid th,.financial-balance-grid td{padding:6pt}
  .financial-statement-section h2{display:flex;align-items:center;gap:8pt;margin:0;padding:7.5pt 10pt;border-left:3.5pt solid var(--booklet-body-primary);border-bottom:1pt solid var(--booklet-body-line);background:var(--booklet-body-tint);color:var(--booklet-body-primary)}
.annual-budget-sheet h3{font-size:1em;font-weight:700;margin:1em 0 .4em}
.annual-budget-sheet p{font-size:.9em;overflow-wrap:anywhere}
.annual-budget-scroll{max-width:100%;overflow-x:auto}
.annual-budget-sheet table.annual-budget-table{border-collapse:collapse;width:100%;table-layout:auto}
.annual-budget-sheet table.annual-budget-table :is(td,th){border:1px solid #94a3b8;padding:5px;font-size:13px;text-align:right;white-space:nowrap;letter-spacing:-.02em}
.annual-budget-sheet table.annual-budget-table :is(td,th):first-child{text-align:left;white-space:normal;overflow-wrap:anywhere;min-width:5em}
.annual-budget-table tr{break-inside:avoid}
@media print{.annual-budget-scroll{overflow:visible}.annual-budget-sheet table.annual-budget-table :is(td,th){font-size:8pt;padding:3pt 1.6pt}.annual-budget-table thead{display:table-header-group}}
  .financial-statement-section table{margin:0;border-top:0;border-bottom:0}.financial-data-table thead th{background:#f8faf9;color:#1f2937}.financial-data-table th,.financial-data-table td{padding:6.5pt 8pt}
  .financial-statement-section tfoot th{border-top:1.5pt solid var(--booklet-body-primary);background:var(--booklet-body-tint);color:var(--booklet-body-primary)}
  .financial-result{margin-top:18pt;padding-top:10pt;border-top:1.5pt solid var(--booklet-body-primary)}
  .linked-minute img{max-width:100%;height:auto}
  .book-signature-section{margin-top:20pt;padding-top:13pt;border-top:1.5pt solid var(--booklet-body-primary);break-inside:avoid}
  .book-signature-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9pt}
  .book-signature-card{display:flex;align-items:center;gap:10pt;padding:9pt 10pt;border:1pt solid var(--booklet-body-line);border-radius:3pt;background:var(--booklet-body-tint);break-inside:avoid}
  .book-signature-card small{display:block;margin-top:3pt;color:var(--booklet-body-muted)}
  .book-signature-preview{flex:0 0 96px;width:96px;min-height:48px;display:grid;place-items:center;color:var(--booklet-body-muted);border:1pt dashed var(--booklet-body-line);background:#fff}
  .book-signature-preview img{width:96px;height:48px;object-fit:contain}.book-signature-preview.is-loaded>span{display:none}
  .book-source-required{padding:16pt;border:1.5pt solid var(--booklet-body-primary);border-radius:4pt;background:var(--booklet-body-tint)}.book-source-required strong{font-size:13.5pt;color:var(--booklet-body-primary)}
  .closing-report-snapshot .rpt-title{text-align:center;font-size:20pt;font-weight:900;margin:12pt 0 18pt;text-decoration:underline}
  .closing-report-snapshot .rpt-header-tbl,.closing-report-snapshot .rpt-tbl{width:100%;border-collapse:collapse;border:1.5pt solid #475569;margin-bottom:15pt}
  .closing-report-snapshot .rpt-header-tbl th,.closing-report-snapshot .rpt-header-tbl td,.closing-report-snapshot .rpt-tbl th,.closing-report-snapshot .rpt-tbl td{font-size:11pt!important;padding:7pt;border:1px solid #94a3b8}
  .closing-report-snapshot .rpt-sec{font-size:15pt!important;font-weight:900;margin:12pt 0 8pt;padding-bottom:5pt;border-bottom:1.5pt solid var(--booklet-body-primary);color:var(--booklet-body-primary)}
  .closing-report-snapshot .small,.closing-report-snapshot .text-small{font-size:11pt!important}
  .closing-report-snapshot .d-flex{display:flex}.closing-report-snapshot .justify-content-between{justify-content:space-between}.closing-report-snapshot .text-end{text-align:right}.closing-report-snapshot .text-center{text-align:center}.closing-report-snapshot .text-muted{color:#64748b}.closing-report-snapshot .text-primary{color:#1d4ed8}.closing-report-snapshot .text-danger{color:#b91c1c}.closing-report-snapshot .fw-bold{font-weight:800}.closing-report-snapshot .border-top{border-top:1pt solid #94a3b8}.closing-report-snapshot .mt-2{margin-top:7pt}.closing-report-snapshot .mt-3,.closing-report-snapshot .mt-4{margin-top:12pt}.closing-report-snapshot .mb-1{margin-bottom:4pt}.closing-report-snapshot .pt-2{padding-top:7pt}.closing-report-snapshot .p-2{padding:7pt}.closing-report-snapshot .bg-light{background:#f8fafc}.closing-report-snapshot .alert{padding:9pt 11pt;border:1pt solid var(--booklet-body-line);border-radius:4pt;background:var(--booklet-body-tint)}.closing-report-snapshot .alert-info{border-color:#93c5fd;background:#eff6ff}.closing-report-snapshot .alert-warning{border-color:#fbbf24;background:#fffbeb}
  a{color:#111827;text-decoration:none}
  @media print{
    html,body,.assembly-inside-cover,.assembly-book-blank{background-color:transparent}
    .chapter-pdf-attachment{width:210mm;height:296.5mm}
    .chapter-pdf-attachment[data-print-sheet]>.pdf-attachment-page-image{visibility:hidden}
    button,.no-print{display:none!important}
  }
`;

function fullPrintPageRule(name,src='',density=1) {
  // Margin-box generated content prints even when background graphics are off.
  // The top artwork is drawn before the bottom counter, both inside a zero-margin page.
  const artwork=src?`@top-left { content:image-set(url(${JSON.stringify(src)}) ${density}x); width:210mm; height:296.5mm; margin-bottom:-296.5mm; text-align:center; vertical-align:middle; }`:'';
  return `@page ${name} { size:A4; margin:0; ${artwork}
    @bottom-center { height:10mm; margin-top:-10mm; box-sizing:border-box; }
  }`;
}

function prepareFullPdfSheets(doc,fragment) {
  const images=[...fragment.querySelectorAll('.chapter-pdf-attachment[data-pdf-attachment-id] > .pdf-attachment-page-image')];
  if(!images.length||!window.CSS?.supports('content','image-set(url("about:blank") 1x)'))return null;
  const style=doc.createElement('style');
  style.textContent='@page pdf-probe { @top-left { content:none; } }';
  doc.head.append(style);
  if(!style.sheet?.cssRules[0]?.cssRules?.length){style.remove();return null;}
  const sheets=images.flatMap((image,index)=>{
    const src=image.getAttribute('src')||'';
    const width=Number(image.dataset.pdfWidth),height=Number(image.dataset.pdfHeight);
    if(!src.startsWith('blob:')||!(width>0)||!(height>0))return [];
    // Image density scales the original JPEG within A4 without making another
    // image/SVG, including when the attachment is landscape or a different ratio.
    const density=Math.max(width/(210*96/25.4),height/(296.5*96/25.4)).toFixed(8);
    const name=`full-pdf-${index+1}`;
    return [{image,name,rule:fullPrintPageRule(name,src,density)}];
  });
  if(!sheets.length){style.remove();return null;}
  style.textContent=sheets.map(sheet=>sheet.rule).join('\n');
  if(style.sheet?.cssRules.length!==sheets.length||[...style.sheet.cssRules].some(rule=>!rule.cssRules[0]?.style?.getPropertyValue('content'))){style.remove();return null;}
  for(const {image,name} of sheets){
    image.parentElement.style.page=name;
    image.parentElement.setAttribute('data-print-sheet','');
  }
  return style;
}

function finalizePrintBooklet(doc, content) {
  const back=content.querySelector('.chapter-back');
  if(!back||!content.querySelector('.chapter-cover'))return;
  content.querySelectorAll('.chapter-rear-blank[data-parity-blank="true"]').forEach(n=>n.remove());
  const probe=doc.createElement('div');
  probe.style.cssText='position:absolute;visibility:hidden;inset:0 auto auto -99999px;width:170mm;height:259mm;pointer-events:none;';
  doc.body.append(probe);
  try {
    const {width,height}=probe.getBoundingClientRect();
    if(!width||!height)return;
    Object.assign(probe.style,{columnWidth:`${width}px`,columnGap:'0',columnFill:'auto'});
    let pages=0;
    for(const chapter of content.querySelectorAll('.meeting-chapter')){
      if(chapter.matches('.chapter-cover,.chapter-inside-cover,.chapter-book-blank,.chapter-back,.chapter-pdf-attachment')){pages++;continue;}
      const sample=chapter.cloneNode(true);
      Object.assign(sample.style,{minHeight:'0',height:'auto',breakAfter:'auto'});
      probe.replaceChildren(sample);
      pages+=Math.max(1,Math.round(probe.scrollWidth/width));
    }
    if(pages%2===1){
      const blank=createBindingBlank('rear',3);
      blank.dataset.parityBlank='true';back.before(blank);
    }
  } finally { probe.remove(); }
}

let meetingPrintJob=null;
function revokeMeetingPrintUrls(job){
  for(const url of job.urls)URL.revokeObjectURL(url);
  job.urls.clear();
}
function invalidateMeetingPrint({close=true}={}){
  const job=meetingPrintJob;
  if(!job)return;
  meetingPrintJob=null;
  job.controller?.abort();
  job.preparedAttachments.clear();job.retriedAttachments.clear();
  revokeMeetingPrintUrls(job);
  window.clearInterval(job.watcher);
  if(close&&job.ownsWindow())job.popup.close();
}

function meetingPrintScope(owner, chapterId) {
  const step=state.currentStep,type=state.activeDocument,route=location.href,kind=state.current?.meeting_type;
  // The output popup itself may hide this tab; the edit lease should still freeze.
  return ()=>meetingEntryReady&&pdfActionStillCurrent(owner)&&state.currentStep===step&&state.activeDocument===type
    &&state.current?.meeting_type===kind&&location.href===route&&(!chapterId||state.chapters[activeChapterIndex()]?.id===chapterId);
}

async function readMeetingPrintSnapshot(owner,attempt){
  attempt.stage('최신 별첨 확인');
  try{
    const kind=state.current.meeting_type;
    const manifest=await attempt.read(signal=>MeetingPackageService.getPrintManifest(owner,{
      includeInherited:kind==='BOARD'||state.pdfAttachments.some(row=>row.inherited),signal
    }));
    if(manifest.meetingType!==kind)throw Error('MEETING_PRINT_TYPE_CHANGED');
    const {revision,files}=manifest,saved=documentSavedRows.get('MATERIALS');
    const localDraft=state.pendingDocuments.has('MATERIALS')||(state.activeDocument==='MATERIALS'&&state.documentDirty);
    const sameBody=printMaterialsKey(revision)===printMaterialsKey(saved);
    // An unrelated scenario/audit draft must not opt the materials out of the saved snapshot.
    // A real materials draft can be printed only against the exact saved basis it started from.
    if(localDraft&&(!sameBody||pdfManifestKey(files)!==pdfManifestKey(state.pdfAttachments)))
      throw Error('MEETING_PRINT_DRAFT_CONFLICT');
    if(!revision&&saved?.id)throw Error('MEETING_PRINT_MATERIAL_CHANGED');
    // The manifest is owned by this print only. The editor's file list is
    // the baseline the open draft was created against, not a print cache.
    if(!revision||localDraft||sameBody&&typeof saved.content_html==='string')
      return {files,document:revision&&!localDraft?saved:null};
    const cached=attempt.pdfScope.printMaterials;
    let document=cached;
    if(printMaterialsKey(document)!==printMaterialsKey(revision)){
      attempt.stage('최신 회의자료 확인');
      document=await attempt.read(signal=>MeetingPackageService.getPrintMaterials(owner,revision,{signal}));
    }
    if(printMaterialsKey(document)!==printMaterialsKey(revision)||!document.content_html?.trim())throw Error('MEETING_PRINT_MATERIAL_CHANGED');
    attempt.pdfScope.printMaterials=document;
    return {files,document};
  }catch(error){blockMeetingPdfDenied(error,attempt.pdfScope);throw error;}
}

function readPrintStylesheet(doc,link,signal){
  return new Promise((resolve,reject)=>{
    link.addEventListener('load',resolve,{once:true,signal});
    link.addEventListener('error',()=>reject(Error('MEETING_PRINT_STYLESHEET')),{once:true,signal});
    doc.head.append(link);
  });
}

async function openMeetingPrint({scope,build,chapterId=null}){
  const owner=pdfActionOwner();
  const pdfScope=activeMeetingPdfScope(owner);
  invalidateMeetingPrint();
  cancelMeetingPdfIdle();
  const popup=window.open('','_blank');
  if(!popup)return showToast('팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.');
  popup.opener=null;
  const doc=popup.document;
  doc.open();
  const base=escapeHtml(location.origin+location.pathname);
  doc.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${base}"><title>인쇄·PDF 저장</title><style>${BOOK_PRINT_CSS}
    .meeting-print-tools{box-sizing:border-box;width:min(calc(100% - 24px),760px);margin:12px auto;padding:12px 14px;color:#17382f;background:#eff6f2;border:1px solid #b8c7bf;border-radius:12px;font:15px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
    .meeting-print-tools p{margin:0 0 8px}.meeting-print-actions{display:flex;flex-wrap:wrap;gap:8px}
    .meeting-print-tools button{min-height:44px;padding:6px 12px;color:inherit;background:#fff;border:1px solid #719184;border-radius:8px;font:700 15px/1.4 system-ui,sans-serif;cursor:pointer}
    .meeting-print-tools button:focus-visible{outline:2px solid #155a42;outline-offset:2px}
    #meetingPrintNow{color:#fff;background:#1b4d3e}#meetingPrintBody:not([hidden]){display:contents}
    #meetingPrintBody[data-preparing]{visibility:hidden}@media print{#meetingPrintBody[data-preparing]{display:none!important}}
    </style></head><body><section id="meetingPrintTools" class="meeting-print-tools no-print" aria-label="인쇄 준비">
    <p id="meetingPrintStatus" role="status">인쇄 자료를 준비하고 있어요…</p><div class="meeting-print-actions">
    <button id="meetingPrintNow" type="button" hidden>인쇄·PDF 저장</button><button id="meetingPrintRetry" type="button" hidden>다시 시도</button>
    <button id="meetingPrintClose" type="button">취소</button></div></section><main id="meetingPrintBody" hidden></main></body></html>`);
  doc.close();
  const byId=id=>doc.getElementById(id);
  const tools=byId('meetingPrintTools'),status=byId('meetingPrintStatus'),content=byId('meetingPrintBody');
  const retry=byId('meetingPrintRetry'),close=byId('meetingPrintClose'),print=byId('meetingPrintNow');
  const job={popup,chapterId,controller:null,watcher:null,phase:'starting',preparedAttachments:new Map(),retriedAttachments:new Set(),urls:new Set(),ownsWindow:()=>{
    try { return !popup.closed&&popup.document===doc&&tools.isConnected; } catch(_) { return false; }
  }};
  meetingPrintJob=job;
  const current=()=>meetingPrintJob===job&&job.ownsWindow()&&scope();
  const cancel=()=>{if(meetingPrintJob===job)invalidateMeetingPrint();};
  job.watcher=window.setInterval(()=>{if(!current())cancel();},400);
  popup.addEventListener('pagehide',()=>{if(meetingPrintJob===job)invalidateMeetingPrint({close:false});},{once:true});
  const requestAgain=()=>{if(job.phase==='ready'&&current()&&!state.loading)void runAction(run);};
  doc.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();cancel();return;}
    if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='p'){
      event.preventDefault();requestAgain();
    }
  });
  close.addEventListener('click',cancel);
  const handoff=()=>{
    if(!current()||job.phase!=='ready')return;
    // If automatic print is blocked, the ready document and its print button stay available.
    try { popup.print(); } catch(_) {}
  };
  print.addEventListener('click',requestAgain);

  let installedStyles=[];
  function clearPreparedPrint(){
    content.hidden=true;
    for(const image of content.querySelectorAll('img')){image.removeAttribute('srcset');image.removeAttribute('src');}
    content.replaceChildren();
    installedStyles.forEach(style=>style.remove());installedStyles=[];
    revokeMeetingPrintUrls(job);
  }

  async function run(){
    if(!current()){cancel();return;}
    const controller=new AbortController();job.controller=controller;
    let stage='인쇄 자료',businessStyles,notesStyles,sheetStyles;
    const check=()=>{if(!current())throw pdfAbort();checkMeetingPdfScope(pdfScope,controller.signal);};
    const attempt={get pdfScope(){return pdfScope;},signal:controller.signal,check,
      preparedAttachments:job.preparedAttachments,retriedAttachments:job.retriedAttachments,
      createUrl(blob){check();const url=URL.createObjectURL(blob);job.urls.add(url);return url;},
      stage(label,message=`${label} 중…`){check();stage=label;if(status.textContent!==message)status.textContent=message;},
      async read(work,timeoutMs){check();const value=await window.ERPReadDeadline.run(work,{signal:controller.signal,timeoutMs});check();return value;}
    };
    job.phase='preparing';retry.hidden=print.hidden=true;close.textContent='취소';
    clearPreparedPrint();
    content.setAttribute('data-preparing','');attempt.stage('인쇄 자료 준비');
    try {
      const model=await build(attempt);check();
      if(model.notesCss){notesStyles=doc.createElement('style');notesStyles.textContent=model.notesCss;doc.head.append(notesStyles);}
      if(model.business){businessStyles=$('meetingBusinessStyles').cloneNode();businessStyles.href=$('meetingBusinessStyles').href;}
      doc.title=model.title;
      const fragment=doc.createElement('template');fragment.innerHTML=model.html;
      content.toggleAttribute('data-scenario-reading',!!model.scenario);
      if(model.scenario)markScenarioSpeakers(fragment.content,model.facilitatorName);
      sheetStyles=prepareFullPdfSheets(doc,fragment.content);
      installedStyles=[businessStyles,notesStyles,sheetStyles].filter(Boolean);
      for(const image of fragment.content.querySelectorAll('img'))image.loading='eager';
      content.replaceChildren(fragment.content);
      content.hidden=false;
      attempt.stage('인쇄 이미지·글꼴 준비');
      await attempt.read(async signal=>{
        if(businessStyles)await readPrintStylesheet(doc,businessStyles,signal);
        signal.throwIfAborted();
        const images=[...content.querySelectorAll('img')];
        doc.body.getBoundingClientRect();
        await Promise.all([...images.map(image=>image.decode()),doc.fonts?.ready]);
      });
      finalizePrintBooklet(doc,content);
      job.preparedAttachments.clear();job.retriedAttachments.clear();
      content.removeAttribute('data-preparing');
      job.phase='ready';status.textContent='인쇄 자료가 준비됐습니다.';close.textContent='닫기';print.hidden=false;
      // Let the opener release its busy state before invoking the native print dialog.
      popup.setTimeout(handoff,0);
    } catch(error) {
      if(!current()||controller.signal.aborted){cancel();return;}
      clearPreparedPrint();
      businessStyles?.remove();notesStyles?.remove();sheetStyles?.remove();
      job.phase='error';close.textContent='닫기';retry.hidden=false;
      status.textContent=error?.message==='MEETING_PRINT_DRAFT_CONFLICT'
        ?'다른 창에서 회의자료 또는 별첨이 바뀌었습니다. 이 창의 초안은 그대로 두었습니다. 최신본과 초안을 확인한 뒤 다시 인쇄해 주세요.'
        :error?.code==='ERP_READ_TIMEOUT'?`${stage} 시간이 길어졌습니다. 다시 시도해 주세요.`:`${stage}에 실패했습니다. 다시 시도해 주세요.`;
      if(doc.hasFocus())retry.focus();
    } finally {
      controller.abort();
      if(job.controller===controller)job.controller=null;
    }
  }
  retry.addEventListener('click',()=>{if(job.phase==='error'&&current()&&!state.loading)void runAction(run);});
  await run();
}

async function printActiveDocument() {
  rememberActiveDocument();
  const type=state.activeDocument;
  const scenario=isScenarioDocument(type),boardScenario=scenario&&state.current?.meeting_type==='BOARD';
  if(type!=='MATERIALS'&&!activeDocumentRow(type)?.content_html)return showToast('먼저 초안을 만들어 주세요.');
  const owner=pdfActionOwner(),scope=meetingPrintScope(owner);
  return openMeetingPrint({scope,build:async attempt=>{
    rememberActiveDocument();
    let row=activeDocumentRow(type);
    if(boardScenario&&!hasBoardScenarioBody(boardScenarioSelection(documentSavedRows).row)&&!row?.manually_edited){
      attempt.stage('시나리오 서식 준비');
      await attempt.read(signal=>loadPreviousScenarioStyle(owner,()=>scope()&&!signal.aborted&&!attempt.signal.aborted));
      refreshAutoDrafts({render:false});row=activeDocumentRow(type)||row;
    }
    const fresh=type==='MATERIALS'?await readMeetingPrintSnapshot(owner,attempt):null;
    if(fresh?.document)row=fresh.document;
    if(!row?.content_html)throw Error('MEETING_PRINT_BODY_MISSING');
    const agendas=[...state.agendas],board=state.current?.meeting_type==='BOARD'&&type==='MATERIALS';
    const body=boardScenario?scenarioBodyForPrint(scenarioBodyForDisplay(row.content_html)):row.content_html;
    const notes=boardScenario&&$('includeScenarioNotes')?.checked?scenarioNotesPrintHtml(meetingScenarioNotes(row.content_html,agendas)):'';
    const html=await preparePrintableHtml(type==='MATERIALS'?assemblyBookletView(body):body,
      fresh?.files||[],{board,agendas,attempt});
    const title=row.title||defaultDocumentTitle(type);
    return {title:boardScenario?unifiedScenarioTitle(title):title,html:html+notes,scenario,facilitatorName:scenario?scenarioFacilitatorName():'',
      notesCss:notes?boardScenarioNotesPrintCss:'',business:html.includes('erp-business-report')};
  }});
}

async function printCurrentChapter() {
  if (!chapterMode() || !state.chapters.length) return;
  const owner=pdfActionOwner(),chapterId=state.chapters[activeChapterIndex()].id,scope=meetingPrintScope(owner,chapterId);
  return openMeetingPrint({scope,chapterId,build:async attempt=>{
    rememberActiveChapter();
    const fresh=await readMeetingPrintSnapshot(owner,attempt);
    const chapters=fresh.document?parseChapters(assemblyBookletView(fresh.document.content_html)):state.chapters;
    const chapter=chapters.find(row=>row.id===chapterId);
    if(!chapter)throw Error('MEETING_PRINT_CHAPTER_CHANGED');
    const attachments=fresh.files.filter(row=>row.insert_after_chapter_id===chapterId);
    const html=await preparePrintableHtml(`<section class="${escapeHtml(chapter.className||'meeting-chapter')}" data-chapter-id="${escapeHtml(chapterId)}">${chapter.html}</section>`,attachments,
      {board:false,agendas:[],attempt});
    return {title:chapter.title,html,business:chapterId==='business-report'};
  }});
}

function requestMeetingWorkspacePrint(){
  if(!meetingEntryReady||pendingSection('documents'))return;
  const kind=state.current?.meeting_type;
  if(kind==='BOARD'||(kind==='GENERAL_ASSEMBLY'&&state.currentStep==='documents'))return reviewedMeetingAction(printActiveDocument);
  return window.print();
}

async function openPackage(id, { internal = false, section = 'full' } = {}) {
  if(meetingDetailRead){
    if(meetingDetailRead.id===id&&meetingDetailRead.owner===meetingDetailOwner())return meetingDetailRead.promise;
    if(!internal)return;
    invalidateMeetingDetailRead();await meetingDetailRead?.promise;
  }
  if (state.loading && !internal) return;
  const openingOwner=meetingDetailOwner(),openingRevision=meetingDetailRevision;
  rememberBoardAnnexDraft();
  if (hasUnsavedPacketChanges({includeAnnex:false}) && !(await window.CoopDialog.confirm('저장하지 않은 회의 입력·문서 수정이 있습니다. 저장하지 않고 다른 회의를 열까요?'))) return;
  if(openingOwner!==meetingDetailOwner()||openingRevision!==meetingDetailRevision||window.frameElement?.hidden)return;
  invalidateMeetingPdfContext();
  window.clearTimeout(state.autoDraftTimer);
  cancelSectionRead();setSectionStatus();
  invalidateBoardPublicationSurface();
  meetingNotHeld.invalidate();
  if(state.current?.id!==id)concealMeetingEditor();
  const request={id,owner:openingOwner,revision:++meetingDetailRevision,promise:null,cancel:null};
  const cancelled=Symbol('cancelled'),stop=new Promise(resolve=>{request.cancel=()=>resolve(cancelled);});
  const current=()=>meetingDetailRead===request&&request.revision===meetingDetailRevision
    &&request.owner===meetingDetailOwner()&&!window.frameElement?.hidden&&!document.hidden;
  meetingDetailRead=request;
  assemblyInbox.reset();
  const needsInbox=section==='agenda'||(section==='full'&&!guidedStage());
  if(needsInbox)assemblyInbox.read(state.packages.find(x=>x.id===id));
  setMeetingDetailStatus('회의를 불러오고 있어요…');
  setBusy(true);
  request.promise=(async()=>{
  try {
    const result=await Promise.race([boundedMeetingRead(async()=>{
      const kind=guidedRoute()?.kind;
      const [{data,error}]=await Promise.all([MeetingPackageService.getPackage(id,{section,scenarioKind:kind,
        includeCarryover:kind==='BOARD'&&['prepare','agenda'].includes(section),
        userId:state.session?.user?.id,recoverAgendaLock:true}),ensureMeetingDefaults()]);
      if(!current())return null;
      if(error)throw error;
      if(!data?.package)throw new Error('회의 준비 자료를 찾을 수 없습니다.');
      // Prepare all read-only sources before replacing the last confirmed editor.
      let sourceContext=null,auditChangeRequests=[];
      if(data.package.meeting_type==='GENERAL_ASSEMBLY'&&data.package.assembly_kind!=='EXTRAORDINARY'){
        const [source,changes]=await Promise.all([getAssemblyContext(id),MeetingPackageService.listAuditChangeRequests(id)]);
        if(source.error||changes.error)throw source.error||changes.error;
        sourceContext=source.data||null;auditChangeRequests=changes.data||[];
      }
      return {data,sourceContext,auditChangeRequests};
    }),stop]);
    if(result===cancelled||!current())return;
    const {data,sourceContext,auditChangeRequests}=result;
    restoreNotHeldControls();
    if(state.current?.id!==data.package.id){
      documentConflicts.clear();
      documentEditStates.clear();
    }
    state.current = data.package;
    if(needsInbox) {
      if(data.package.meeting_type==='BOARD'&&data.package.minute_closed===false)assemblyInbox.reset();
      else assemblyInbox.read(data.package);
    }
    documentEditEpoch++;
    documentSavedRows.clear();
    state.agendaLock = data.agendaLock;
    state.notHeld = data.notHeld||null;
    $('meetingCarryoverIssue').hidden=!data.carryoverReadFailed;
    $('retryMeetingCarryover').disabled=false;
    state.pdfAttachments = [];
    agendasLoaded=section!=='prepare';
    state.agendas = agendaTypes(data.agendas,data.package.assembly_booklet_data);
    $('assemblyPastChoices').hidden=true;$('assemblyBaseChoices').hidden=true;
    state.documents = new Map();documentsSection='';state.inheritedChairStyle=null;
    previousStyleChecked='';priorTitleRead=null;priorTitle=null;closeBoardAnnexEdit();
    if(['materials','scenario','full'].includes(section))acceptDocumentSections(data,section);
    state.sourceContext = sourceContext;
    state.auditChangeRequests = auditChangeRequests;
    state.activeDocument = 'MATERIALS';
    if($('includeScenarioNotes'))$('includeScenarioNotes').checked=true;
    resetPacketDirty();
    state.auditDraftDirty = false;
    $('editorPanel').hidden = false;
    $('editorBody').hidden = false;
    renderEditorHeader();
    fillInfoForm();
    renderAgendaList();
    savedInfo = infoKey();
    checkpointAgendas();
    if(documentsSection&&!['prepare','agenda','materials','scenario'].includes(guidedStage())){
      refreshAutoDrafts({render:false});
      renderActiveDocument();
      void refreshDocumentEditState();
    }
    renderAuditStep();
    renderPackages();
    renderNotHeldState();
    if (isArchivedPackage(state.packages.find(p=>p.id===state.current.id)||state.current)) $('pastMeetings').open = true;
    showRequestedAssemblyBooklet();
    setMeetingDetailStatus();
  } catch(error) {
    if(current())blockMeetingPdfDenied(error,meetingPdfScope,{notify:false});
    if(current())setMeetingDetailStatus(error?.code==='MEETING_READ_TIMEOUT'
      ?'조회 시간이 길어지고 있어요. 다시 확인해 주세요.'
      :'회의를 불러오지 못했어요. 다시 확인해 주세요.',{id,section,owner:request.owner,revision:request.revision});
  } finally {
    if(meetingDetailRead===request){
      meetingDetailRead=null;setBusy(false);
      $('retryMeetingDetail').disabled=!meetingDetailRetry||!meetingEntryReady;
    }
  }
  })();
  return request.promise;
}

async function createPackage() {
  rememberNewPackageDraft();
  const draftOwner = newPackageOwnerKey(), draftKey = newPackageDraftKey, draftValues = newPackageValues();
  const title = $('newMeetingTitle').value.trim();
  if (!title) throw new Error('회의 제목을 입력하세요.');
  const type = $('newMeetingType').value;
  const number = $('newMeetingNumber').value.trim(), assemblyKind = $('newAssemblyKind').value;
  const creationIdentity=pdfIdentityRevision, dialogRevision=newPackageDialogRevision;
  const creationCurrent=()=>draftOwner===newPackageOwnerKey() && creationIdentity===pdfIdentityRevision
    && dialogRevision===newPackageDialogRevision && $('newPackageModal').classList.contains('show') && !window.frameElement?.hidden;
  const day=todayInSeoul();
  const candidates = currentTypeOfficials(type,day);
  const chair = chairCandidates(type,day).find(row => officialRole(row) === '이사장') || null;
  const { data, error } = await MeetingPackageService.createPackage({
    meeting_type: type,
    assembly_kind: type === 'GENERAL_ASSEMBLY' ? assemblyKind : null,
    title,
    meeting_number: number || null,
    fiscal_year: type === 'GENERAL_ASSEMBLY' && assemblyKind !== 'EXTRAORDINARY' ? defaultFiscalYear({ title, meeting_number: number }) : null,
    eligible_count: candidates.length,
    chair_official_id: chair?.id || null
  },creationCurrent);
  if(!creationCurrent())return;
  if (error) throw error;
  // Checkpoint the confirmed creation before navigation, not before a second write.
  if (newPackageDrafts.get(draftKey)?.values === draftValues) newPackageDrafts.delete(draftKey);
  if (draftKey === newPackageDraftKey && draftValues === newPackageValues()) {
    newPackageDraftBaseline = draftValues;
    closeNewPackage(); newPackageDraftKey = ''; newPackageDraftBaseline = '';
    $('newMeetingTitle').value = ''; $('newMeetingNumber').value = '';
    window.ErpWorkspaceResume?.checkpoint($('newPackageModal'));
  } else rememberNewPackageDraft();
  await MeetingPackageService.acknowledgePackageCreation({meeting_type:type,assembly_kind:type==='GENERAL_ASSEMBLY'?assemblyKind:null},data.id);
  if (draftOwner !== newPackageOwnerKey()) return;
  state.packages=[data,...state.packages.filter(row=>row.id!==data.id)];
  renderPackages();
  showToast('새 회의 준비 공간을 만들었습니다.');
  openGuidedStage(data.id,'prepare',type);
}

let previousStyleChecked='',previousStyleRead=null,priorTitleRead=null,priorTitle=null;
function priorTitleKey(a){
  return pdfOwnerKey(pdfActionOwner())+':'+a.previous_board_source.id;
}
function pendingPriorTitle(){
  if(!isScenarioDocument()||state.current?.meeting_type!=='BOARD'||!['DRAFT','READY'].includes(state.current.status)
      ||state.current.published_minute_id)return null;
  const a=state.agendas.find(a=>completedPriorAgenda(a)&&!a.summary?.trim());
  return a&&priorTitleKey(a)!==priorTitle?.key?a:null;
}
async function readPriorTitle(owner,stillNeeded){
  const a=pendingPriorTitle();
  if(!a||!owner.coopId||!stillNeeded())return;
  const key=priorTitleKey(a),id=a.previous_board_source.id;
  if(priorTitleRead?.key!==key){
    const read={key};
    read.task=window.ERPReadDeadline.run(signal=>supabase.from('minutes')
      .select('id,coop_id,doc_type,title').eq('coop_id',owner.coopId).eq('id',id).eq('doc_type','MINUTES')
      .abortSignal(signal).maybeSingle()).finally(()=>{if(priorTitleRead===read)priorTitleRead=null;});
    priorTitleRead=read;
  }
  const {data,error}=await priorTitleRead.task;
  if(!stillNeeded()||!pdfActionStillCurrent(owner)||pendingPriorTitle()!==a)return;
  if(error)throw error;
  if(!data||data.id!==id||data.coop_id!==owner.coopId||data.doc_type!=='MINUTES'||!data.title?.trim())
    throw Error('전차 의사록을 확인하지 못했습니다.');
  priorTitle={key,title:data.title};
}
function needsScenarioStyle() {
  return state.current?.meeting_type==='BOARD'&&['DRAFT','READY'].includes(state.current.status)
    &&!state.current.published_minute_id&&isScenarioDocument()&&!state.inheritedChairStyle
    &&!state.documentDirty&&!state.pendingDocuments.has('SCENARIO')
    &&!hasBoardScenarioBody(boardScenarioSelection(documentSavedRows).row);
}
async function loadPreviousScenarioStyle(owner,stillNeeded=()=>true){
  await Promise.all([readPriorTitle(owner,stillNeeded),readPreviousChairStyle(owner,stillNeeded)]);
}
async function readPreviousChairStyle(owner,stillNeeded){
  if(!needsScenarioStyle()||!owner.coopId||!state.current.meeting_date)return;
  const before=[state.current.meeting_date,todayInSeoul()].sort()[0];
  const key=JSON.stringify([owner.userId,owner.coopId,owner.packageId,owner.identity,before]);
  const epoch=documentEditEpoch;
  const current=()=>stillNeeded()&&epoch===documentEditEpoch&&pdfActionStillCurrent(owner)&&needsScenarioStyle();
  if(!current()||previousStyleChecked===key)return;
  if(previousStyleRead?.key!==key){
    const read={key};
    read.task=window.ERPReadDeadline.run(signal=>supabase.from('meeting_packages')
      .select('id,coop_id,title,meeting_type,meeting_date,status,facilitator_name,scripts:meeting_package_documents!inner(coop_id,document_type,content_html)')
      .eq('coop_id',owner.coopId).eq('meeting_type','BOARD').in('status',['READY','FINAL'])
      .lt('meeting_date',before).eq('scripts.coop_id',owner.coopId).in('scripts.document_type',['SCENARIO','SCENARIO_SECRETARIAT'])
      .order('meeting_date',{ascending:false}).order('updated_at',{ascending:false}).limit(1)
      .abortSignal(signal).maybeSingle()).finally(()=>{if(previousStyleRead===read)previousStyleRead=null;});
    previousStyleRead=read;
  }
  const {data,error}=await previousStyleRead.task;
  if(!current())return;
  if(error)throw error;
  if(data&&data.coop_id===owner.coopId&&data.id!==owner.packageId&&data.meeting_type==='BOARD'
     &&['READY','FINAL'].includes(data.status)&&data.meeting_date<before){
    const docs=data.scripts.filter(doc=>doc.coop_id===owner.coopId);
    const source=boardScenarioSelection(new Map(docs.map(doc=>[doc.document_type,doc]))).row;
    state.inheritedChairStyle=reusableChairStyle(source?.content_html,data);
  }
  previousStyleChecked=key;
}
let scenarioPreviewEpoch=0;
async function previewPreviousScenario(){
  const tag=++scenarioPreviewEpoch,status=$('scenarioStyleStatus');
  status.hidden=true;
  const linked=pendingPriorTitle();
  if((!needsScenarioStyle()&&!linked)||state.currentStep!=='documents'||document.hidden||window.frameElement?.hidden)return;
  const owner=pdfActionOwner(),epoch=documentEditEpoch;
  const current=()=>tag===scenarioPreviewEpoch&&pdfActionStillCurrent(owner)&&epoch===documentEditEpoch
    &&isScenarioDocument()&&state.currentStep==='documents'&&!state.documentDirty&&!state.pendingDocuments.has('SCENARIO');
  try{
    await loadPreviousScenarioStyle(owner,current);
    if(!current())return;
    if(hasBoardScenarioBody(boardScenarioSelection(documentSavedRows).row)){renderBoardAgendaState();return;}
    if(!state.inheritedChairStyle&&!linked)return;
    refreshAutoDrafts({render:false});
    renderActiveDocument();
  }catch(error){
    if(!current())return;
    blockMeetingPdfDenied(error,meetingPdfScope,{notify:false});
    if(current()){
      $('scenarioStyleMessage').textContent=pendingPriorTitle()?'전차 의사록을 확인하지 못했습니다.':'지난 시나리오를 읽지 못해 기본 문구를 표시하고 있습니다.';
      status.hidden=false;
    }
  }
}

async function deletePackage() {
  if (!state.current) return;
  if (state.current.published_minute_id) throw new Error('전자서명 문서로 넘긴 회의 꾸러미는 삭제할 수 없습니다.');
  const owner=pdfActionOwner(),stage=guidedStage(),step=state.currentStep;
  const current=()=>pdfActionStillCurrent(owner)&&guidedStage()===stage&&state.currentStep===step;
  if (!(await window.CoopDialog.confirm(`「${state.current.title}」 준비 자료와 초안을 삭제할까요?`))) return;
  if(!current()||$('deletePackageButton').hidden)return;
  const { error } = await MeetingPackageService.deletePackage(owner.packageId);
  if (error) throw error;
  if(!current())return;
  concealMeetingEditor();
  invalidateMeetingPdfContext();
  state.current = null;
  resetPacketDirty();
  state.agendas = [];
  state.documents.clear();
  state.inheritedChairStyle = null;
  state.pdfAttachments = [];
  state.sourceContext = null;
  state.auditChangeRequests = [];
  state.auditDraftDirty = false;
  $('editorBody').hidden = true;
  $('editorPanel').hidden = true;
  await loadPackages();
  showToast('회의 준비 자료를 삭제했습니다.');
}

function switchStep(step) {
  if (step === 'audit' && $('auditStepTab').hidden) step = 'documents';
  if(state.currentStep==='audit'&&step!=='audit')leaveAuditReviewReceipt();
  if(step!==state.currentStep){
    closeMeetingTools();cancelPendingMeetingPdfViewers();cancelMeetingPdfWarm();invalidateMeetingPrint();cancelSectionRead();
  }
  state.currentStep = step;
  if(!boardPublicationStage())invalidateBoardPublicationSurface();
  if(step!=='documents'||pendingSection('documents')){
    for(const id of ['documentEditStatus','documentEditConflict','boardMaterialActions'])$(id).hidden=true;
  }
  if(step!=='audit'&&$('auditPacketPreview').open)$('auditPacketPreview').close();
  const pending=pendingSection(step);
  if(step==='agendas'&&state.current)assemblyInbox.read(state.current);
  renderEditorHeader();
  document.querySelectorAll('.step-tab').forEach(button => button.classList.toggle('active', button.dataset.step === step));
  document.querySelectorAll('.step-panel').forEach(panel => panel.classList.toggle('active', panel.dataset.panel === step&&!pending));
  if(pending){loadMeetingSection(step,pending);return;}
  setSectionStatus();
  if (step === 'audit') {
    syncWorkingStateFromForms();
    renderAuditStep({ preserveDraft: true });
  }
  if (step === 'documents') {
    const scopedDocument=!!guidedRoute();
    if(scopedDocument)updateDocumentModeLabels();
    syncWorkingStateFromForms();
    refreshAutoDrafts({render:!scopedDocument});
    if(scopedDocument){renderActiveDocument();void refreshDocumentEditState();}
  }
  renderNotHeldState();
}

let priorBoardRequest=null;
function cancelPriorBoardRead() {
  const request=priorBoardRequest;
  priorBoardRequest=null;
  request?.controller.abort();
  if($('priorBoardMessage'))renderPriorBoardAction('');
}
function renderPriorBoardAction(message) {
  const row=state.current, button=$('loadPriorBoardMinute');
  const show=row?.meeting_type==='BOARD' && !['CANCELLED','FINAL'].includes(row.status) && !row.published_minute_id;
  $('priorBoardActions').hidden=!show;
  button.disabled=!show||state.loading||!state.agendaLock||!!state.agendaLock.locked;
  button.setAttribute('aria-busy',String(!!priorBoardRequest));
  if(show){
    $('saveAgendasButton').disabled=$('confirmAssemblyAgendas').disabled=state.loading||!state.agendaLock||!!priorBoardRequest;
  }
  if(message!==undefined)$('priorBoardMessage').textContent=message;
}
function priorMinuteLink(row) {
  const link=row.previous_board_source;
  if(!link?.id||row.agenda_kind!=='REPORT')return '';
  const url=link.signature?window.CoopRoutes.signature({mode:'erp',id:link.id})
    :window.CoopRoutes.document({mode:'erp',id:link.id});
  return url?'<a class="prior-board-source" target="_blank" rel="noopener noreferrer" href="'+escapeHtml(url)+'">전차 의사록 보기 ↗</a>':'';
}
function priorMinuteReport(data) {
  const title=data.title.trim();
  const subject=title.endsWith('의사록')||title.endsWith('회의록')?title:title+' 의사록';
  const descriptions={
    complete:['전차 의사록 전자서명 완료 보고',subject+'의 전자서명이 완료되었음을 보고합니다.'],
    reading:['전차 의사록 전자서명 진행 현황 보고',subject+'은 전자서명 개시 전 열람 중입니다.'],
    signing:['전차 의사록 전자서명 진행 현황 보고',subject+'의 전자서명이 진행 중입니다.'],
    incomplete:['전차 의사록 전자서명 진행 현황 보고',subject+'의 전자서명이 완료되지 않았습니다.'],
    record:['전차 의사록 보고',subject+'을 보고합니다.']
  };
  const [label,body]=descriptions[data.phase];
  const missed=data.missed.map(row=>{
    const name=String(row.title||'').replace(/\s*(?:[—–-]\s*)?(?:회의\s*)?무산\s*$/,'').trim();
    return (name||row.date+' 이사회')+'는 무산되었습니다.';
  });
  return {agenda_kind:'REPORT',title:label,summary:[body,...missed].join('\n'),previous_board_source:data.source};
}
async function loadPriorBoardMinute() {
  const canAdd=()=>meetingEntryReady && !state.loading && state.currentStep==='agendas' && agendasLoaded
    && state.current?.meeting_type==='BOARD' && !!state.agendaLock && !state.agendaLock.locked
    && !['FINAL','CANCELLED'].includes(state.current.status) && !state.current.published_minute_id;
  if(priorBoardRequest||!canAdd())return;
  const owner=pdfActionOwner(),request={controller:new AbortController()};
  const current=()=>priorBoardRequest===request&&pdfActionStillCurrent(owner)&&canAdd();
  priorBoardRequest=request;
  renderPriorBoardAction('전차 의사록을 확인하고 있습니다.');
  let message='';
  try{
    const {data,error}=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(
      supabase.rpc('previous_board_minute_report',{p_package_id:owner.packageId}),signal
    ),{signal:request.controller.signal});
    if(!current())return;
    if(error)throw error;
    if(!data){message='앞선 이사회 의사록이 없습니다.';return;}
    if(!data.source?.id)throw Error('BOARD_SOURCE_INVALID');
    const report=priorMinuteReport(data);
    const rows=collectAgendasFromDom();
    const linked=rows.findIndex(r=>r.previous_board_source?.id);
    const index=linked>=0?linked:rows.findIndex(r=>r.agenda_kind==='REPORT'&&isPriorReportTitle(r.title));
    const prior=rows[index];
    if(prior && (prior.title!==report.title||prior.summary!==report.summary)){
      if(!await window.CoopDialog.confirm('기존 전차 의사록 보고의 제목과 설명을 최신 내용으로 바꿀까요?'))return;
      if(!current())return;
      if(JSON.stringify(rows)!==JSON.stringify(collectAgendasFromDom())){message='안건이 변경되었습니다. 다시 불러와 주세요.';return;}
    }
    if(!prior && rows.length>=300){message='안건은 300개까지 입력할 수 있습니다.';return;}
    if(index===0&&prior.title===report.title&&prior.summary===report.summary&&prior.previous_board_source?.id===data.source.id){
      message='이미 보고 제1호에 추가되어 있습니다.';return;
    }
    if(prior)rows.splice(index,1);
    rows.unshift({...prior,...report});
    state.agendas=rows;
    renderAgendaList(0);
    scheduleAutoDraftRefresh('agendas');
    document.querySelector('#agendaList .agenda-card input[data-field="title"]')?.focus();
  }catch(error){
    if(current())message=error?.code==='42501'?'회의 권한과 안건 잠금 상태를 확인해 주세요.':'전차 의사록을 불러오지 못했습니다. 다시 눌러 주세요.';
  }finally{
    if(priorBoardRequest===request){
      priorBoardRequest=null;
      renderPriorBoardAction(message);
    }
  }
}

function addAgenda() {
  if (!state.agendaLock || state.agendaLock.locked) return showToast(state.agendaLock?.board_plan_review?BOARD_AGENDA_LOCK_REASON:AGENDA_LOCK_REASON);
  state.agendas = collectAgendasFromDom();
  state.agendas.push({ agenda_kind:'DECISION', title:'', summary:'', background:'', proposal_text:'', office_report:'', scenario_notes:'', decision_draft:'', decision_result:'', discussion_notes:'', document_notes:'', private_notes:'', requires_article_comparison:false });
  renderAgendaList(state.agendas.length-1);
  scheduleAutoDraftRefresh('agendas');
  document.querySelector('.agenda-card:last-child input[data-field="title"]')?.focus();
}

function addBudgetRow(kind) {
  const rows = collectBudgetRows(kind,true);
  rows.push({ name:'', basis:'', amount:'' });
  renderBudgetRows(kind, rows);
  updateBudgetSummary();
  const container = $(kind === 'income' ? 'incomeBudgetRows' : 'expenseBudgetRows');
  container.querySelector('.budget-row:last-child [data-budget-field="name"]')?.focus();
  scheduleAutoDraftRefresh('agendas');
}

function removeBudgetRow(button) {
  const row = button.closest('.budget-row');
  const kind = row?.dataset.budgetKind;
  if (!row || !kind) return;
  const index = Number(row.dataset.budgetIndex);
  const rows = collectBudgetRows(kind,true);
  rows.splice(index, 1);
  renderBudgetRows(kind, rows);
  updateBudgetSummary();
  scheduleAutoDraftRefresh('agendas');
}

async function handleAgendaAction(button) {
  const action = button.dataset.agendaAction, boardReview = state.agendaLock?.board_plan_review;
  const boardEditable = boardReview && state.current?.meeting_type === 'BOARD'
    && !['FINAL','CANCELLED'].includes(state.current.status) && !state.current.published_minute_id;
  if (!state.agendaLock || (state.agendaLock.locked && (!boardEditable || !['up','down'].includes(action)))) {
    return showToast(boardReview?BOARD_AGENDA_LOCK_REASON:AGENDA_LOCK_REASON);
  }
  const card = button.closest('.agenda-card');
  if (!card) return;
  state.agendas = collectAgendasFromDom();
  const index = Number(card.dataset.agendaIndex);
  let nextIndex=index;
  if (action === 'delete') {
    const owner=pdfActionOwner();
    const copied=assemblyInbox.imported(card.dataset.agendaId)||Array.isArray(state.agendas[index]?.assembly_board_annexes);
    if (!(await window.CoopDialog.confirm(copied
      ?'삭제하면 함께 복사된 별첨이 정리되고 이 안건은 이사회 총회 상정 대기함으로 되돌아갑니다.'
      :'이 안건을 목록에서 뺄까요? 저장을 누르면 삭제가 확정됩니다.'))) return;
    if(!pdfActionStillCurrent(owner)||!card.isConnected||!state.agendaLock||state.agendaLock.locked)return;
    state.agendas=collectAgendasFromDom();
    state.agendas.splice(index, 1);
    nextIndex=null;
  } else if (action === 'up' && index > 0) {
    [state.agendas[index - 1], state.agendas[index]] = [state.agendas[index], state.agendas[index - 1]];
    nextIndex=index-1;
  } else if (action === 'down' && index < state.agendas.length - 1) {
    [state.agendas[index + 1], state.agendas[index]] = [state.agendas[index], state.agendas[index + 1]];
    nextIndex=index+1;
  }
  renderAgendaList(nextIndex);
  if(state.current?.meeting_type==='GENERAL_ASSEMBLY'){
    const target=$('agendaList').children[nextIndex??Math.min(index,state.agendas.length-1)];
    (target?.querySelector(nextIndex===null?'summary':`[data-agenda-action="${action}"]`)||$('addAgendaButton')).focus();
  }
  scheduleAutoDraftRefresh('agendas');
}

function selectChapter(id) {
  if (!chapterMode()) return;
  if(id!==state.activeChapterId){cancelPendingMeetingPdfViewers();cancelMeetingPdfWarm();}
  if(meetingPrintJob?.chapterId&&meetingPrintJob.chapterId!==id)invalidateMeetingPrint();
  rememberActiveChapter();
  state.activeChapterId = id;
  renderActiveChapter();
}

function moveChapter(offset) {
  if (!chapterMode() || !state.chapters.length) return;
  if (activeChapterLock().locked || agendaBillLocked()) return showToast('연결된 확정 자료는 순서를 바꾸거나 수정할 수 없습니다.');
  rememberActiveChapter();
  const index = activeChapterIndex();
  const target = index + offset;
  if (target < 0 || target >= state.chapters.length) return;
  const targetLock = getAssemblyChapterEditLock(state.chapters[target]?.id || '', state.sourceContext);
  if (targetLock.locked) return showToast('연결된 확정 자료의 앞뒤 순서는 바꿀 수 없습니다.');
  [state.chapters[index], state.chapters[target]] = [state.chapters[target], state.chapters[index]];
  state.documentDirty = true;
  renderActiveChapter();
}

function stepChapter(offset) {
  if (!chapterMode() || !state.chapters.length) return;
  const target = activeChapterIndex() + offset;
  if (target < 0 || target >= state.chapters.length) return;
  selectChapter(state.chapters[target].id);
}

function addChapter() {
  if (!chapterMode()) return;
  rememberActiveChapter();
  const id = `custom-${Date.now()}`;
  const index = activeChapterIndex();
  state.chapters.splice(index + 1, 0, {
    id,
    title: '새 챕터',
    className: 'meeting-chapter chapter-custom',
    html: '<h1>새 챕터</h1><p>내용을 입력하세요.</p>'
  });
  state.activeChapterId = id;
  state.documentDirty = true;
  renderActiveChapter();
  $('chapterTitle').select();
}

async function deleteChapter() {
  if (!chapterMode() || !state.chapters.length) return;
  if (activeChapterLock().locked || agendaBillLocked()) return showToast('연결된 확정 자료는 자료집에서 수정하거나 삭제할 수 없습니다.');
  const index = activeChapterIndex();
  const title = state.chapters[index].title;
  if (activeChapterPdfAttachments().length) {
    showToast('이 챕터 뒤에 붙인 PDF를 먼저 삭제해 주세요.');
    return;
  }
  if (!(await window.CoopDialog.confirm(`「${title}」 챕터를 자료집에서 뺄까요? 저장하기 전까지는 새로고침하면 되돌릴 수 있습니다.`))) return;
  state.chapters.splice(index, 1);
  state.activeChapterId = state.chapters[Math.min(index, state.chapters.length - 1)]?.id || null;
  state.documentDirty = true;
  renderActiveChapter();
}

const pendingPdfDrafts=new Map();
function pendingPdfKey(anchor=activePdfAttachmentAnchor()) {
  const o=pdfActionOwner();return JSON.stringify([o.userId,o.coopId,o.packageId,anchor]);
}
function renderPendingPdf() {
  const button=$('addPdfAttachmentButton');if(!button)return;
  button.disabled=state.loading||!state.agendaLock||state.current?.status==='CANCELLED';
  const draft=pendingPdfDrafts.get(pendingPdfKey());
  button.textContent=draft?'PDF 준비 다시 확인':'PDF 첨부';
  button.title=draft?draft.file.name:'';
  let filename=$('pendingPdfFilename');
  if(!filename){filename=document.createElement('span');filename.id='pendingPdfFilename';filename.style.overflowWrap='anywhere';button.after(filename);}
  filename.textContent=draft?'준비 중: '+draft.file.name:'';
  let replacement=$('replacePendingPdf');
  if(!replacement){replacement=document.createElement('button');replacement.id='replacePendingPdf';replacement.type='button';replacement.className=button.className;
    replacement.textContent='다른 PDF 선택';replacement.onclick=()=>$('pdfAttachmentInput').click();button.after(replacement);}
  replacement.hidden=!draft;replacement.disabled=button.disabled;
}
async function addPdfAttachment(file) {
  const anchor = activePdfAttachmentAnchor();
  if (!state.current || !anchor) throw new Error('PDF를 붙일 회의자료나 챕터를 먼저 선택해 주세요.');
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) throw new Error('PDF 파일은 20MB 이하만 첨부할 수 있습니다.');
  const draftKey=pendingPdfKey(anchor),draft={file};
  pendingPdfDrafts.set(draftKey,draft);renderPendingPdf();
  const owner = pdfActionOwner();
  const epoch=documentEditEpoch;
  const current=()=>pdfActionStillCurrent(owner,anchor)&&state.activeDocument==='MATERIALS'&&epoch===documentEditEpoch;
  const prior=await MeetingPackageService.recoverPdfAttachment(owner.packageId,file,anchor,current);
  if(!current())return;
  if(prior?.error)throw prior.error;
  if(prior?.data){
    invalidateMeetingPdfContext();
    await finishPdfAttachment(prior,draftKey,draft,owner,anchor,current,true);
    return;
  }
  const { inspectPdfFile } = await getPdfRenderer();
  if (!current()) return;
  const inspected = await inspectPdfFile(file);
  if (!current()) return;
  if (state.documentDirty||state.pendingDocuments.has('MATERIALS')||MeetingPackageService.documentEdits.hasPending(owner)){
    const saved=await saveActiveDocument({quiet:true});
    if(!current())return;
    if(!saved?.confirmed){
      // The previous save and the current body are different. Retain the
      // exact file for the next action instead of doing a partial save.
      showToast('이전 저장 결과를 확인했습니다. 본문을 저장한 뒤 PDF를 다시 확인해 주세요. 선택한 파일은 남아 있습니다.');
      return;
    }
  }
  if (!current()) return;
  const basis=await confirmMaterialEditBasis(owner,current);
  if(!basis.material||printMaterialsKey(basis.material)!==printMaterialsKey(documentSavedRows.get('MATERIALS')))
    throw Error('MEETING_PDF_MATERIAL_CHANGED');
  const title = String(file.name || '첨부 자료').replace(/\.pdf$/i, '').trim() || '첨부 자료';
  const existing = activeChapterPdfAttachments();
  invalidateMeetingPdfContext();
  const result = await MeetingPackageService.uploadPdfAttachment(state.current.id, file, {
    title,
    insert_after_chapter_id: anchor,
    page_count: inspected.pageCount,
    sort_order: existing.length ? Math.max(...existing.map(row => Number(row.sort_order || 0))) + 1 : 0,
    expected_pdf_revision:basis.pdf_revision,expected_material_revision:basis.material_revision
  },current);
  if (result.error) throw result.error;
  await finishPdfAttachment(result,draftKey,draft,owner,anchor,current,false);
}
async function finishPdfAttachment({data,previousInput},draftKey,draft,owner,anchor,current,recovered){
  if (!current()) return;
  if(!previousInput && pendingPdfDrafts.get(draftKey)===draft)pendingPdfDrafts.delete(draftKey);
  const previous=state.pdfAttachments.findIndex(row=>row.id===data.id);
  if(previous===-1)state.pdfAttachments.push(data);
  else state.pdfAttachments[previous]={...state.pdfAttachments[previous],...data};
  state.pdfAttachments.sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
  renderPdfAttachmentList();
  renderPendingPdf();
  await MeetingPackageService.acknowledgePdfAttachment(owner.packageId,anchor,data.id);
  if(!current())return;
  if(state.current.meeting_type==='BOARD'){
    renderBoardAnnexLinks();
    if(!state.documentDirty&&!state.pendingDocuments.has('MATERIALS'))window.ErpWorkspaceResume?.checkpoint?.($('documentEditor'));
  }
  const message=previousInput?'이전 PDF 첨부 결과를 확인했습니다. 새로 선택한 파일은 그대로 남겨두었습니다.'
    :recovered?'이미 저장된 PDF를 확인했습니다. 다시 첨부하지 않았습니다.'
    :`「${data.title}」 ${data.page_count}쪽을 ${anchor === 'board-materials' ? '이사회 회의자료' : '이 챕터'} 뒤에 붙였습니다.`;
  await boardPublicationSaved(message,owner);
}

async function deletePdfAttachment(id) {
  const owner=pdfActionOwner();
  const row = state.pdfAttachments.find(item => item.id === id)||MeetingPackageService.pendingPdfCleanups(owner).find(item=>item.id===id);
  if (!row||row.inherited||state.current?.status==='CANCELLED') return;
  if (!(await window.CoopDialog.confirm(`「${row.title}」 PDF를 자료집과 비공개 저장소에서 삭제할까요?`))) return;
  if(!pdfActionStillCurrent(owner))return;
  invalidateMeetingPdfContext();
  const { error } = await MeetingPackageService.deletePdfAttachment(id);
  if (error) {if(pdfActionStillCurrent(owner))renderPdfAttachmentList();throw error;}
  if(!pdfActionStillCurrent(owner))return;
  state.pdfAttachments = state.pdfAttachments.filter(item => item.id !== id);
  renderPdfAttachmentList();
  if(state.current.meeting_type==='BOARD'&&state.activeDocument==='MATERIALS'){
    const markers=[...$('documentEditor').querySelectorAll('.board-pdf-annex')].filter(n=>n.dataset.boardPdfId===id);
    const hadSavedPosition=markers.some(n=>!n.hasAttribute('data-board-pdf-virtual'));
    markers.forEach(n=>n.remove());
    if(hadSavedPosition){state.documentDirty=true;state.pendingDocuments.add('MATERIALS');}
    renderBoardAnnexLinks();
    if(!state.documentDirty&&!state.pendingDocuments.has('MATERIALS'))window.ErpWorkspaceResume?.checkpoint?.($('documentEditor'));
  }
  await boardPublicationSaved('첨부 PDF를 삭제했습니다.',owner);
}

function activeRichEditor() {
  return chapterMode() ? $('chapterEditor') : $('documentEditor');
}

async function runAction(action) {
  if (state.loading || (priorBoardRequest && [saveAgendas,openNoticeFromAgendas,saveWholeMeetingDraft].includes(action))) return;
  const pdfScope=meetingPdfScope;
  if(action!==printActiveDocument&&action!==printCurrentChapter)cancelMeetingPdfWarm();
  setBusy(true);
  try { await action(); }
  catch (error) {
    blockMeetingPdfDenied(error,pdfScope,{notify:false});
    if(error?.code==='MEETING_EDIT_REQUEST_STALE'||error?.code==='MEETING_WRITE_STALE')return;
    console.error(error);
    const code = String(error?.message || '');
    showToast(code.includes('ASSEMBLY_AUDIT_DRAFT_CHANGED') ? '결산자료가 바뀌었습니다. 결산자료로 초안을 다시 만들어 주세요.'
      : code.includes('ASSEMBLY_CLOSING_CHANGED') ? '결산자료가 바뀌었습니다. 자료집을 다시 만들어 주세요.'
      : code.includes('ASSEMBLY_AUDIT_RECHECK') ? '결산자료가 바뀌었습니다. 감사 재확인 후 자료집을 다시 만들어 주세요.'
      : code.includes('ASSEMBLY_AUDIT_PACKET_CHANGED') ? '미리보기 뒤 결산자료가 바뀌었습니다. 다시 미리보기 해 주세요.'
      : code.includes('ASSEMBLY_AUDIT_PLAN_CHANGED') ? '불러온 사업계획의 승인 원본을 다시 확인해 주세요.'
      : code.includes('ASSEMBLY_AUDIT_BUSINESS_REQUIRED') ? '안건에서 사업보고를 저장해 주세요. 계획을 가져왔다면 각 사업의 실제 결과도 적어 주세요.'
      : code.includes('ASSEMBLY_AUDIT_FINANCE_REQUIRED') ? '회계관리에서 이 연도의 마감된 결산보고서를 확인해 주세요.'
      : code.includes('MEETING_AUDIT_LOCKED') ? '감사의 서명이 시작되어 이번 수정은 저장하지 않았습니다. 작성한 초안은 그대로 남아 있습니다.'
      : code.includes('MEETING_AUDIT_CONFLICT') ? '저장된 감사보고서가 바뀌었습니다. 작성한 초안과 최신 문서를 확인한 뒤 다시 저장해 주세요.'
      : code.includes('MEETING_REQUEST_MISMATCH') ? '이전 요청과 대상이나 내용이 다릅니다. 원래 작업의 결과를 먼저 확인해 주세요.'
      : code.includes('MEETING_PDF_SOURCE_RETAINED') ? '무산된 회의나 다음 회의에서 참조하는 원본 PDF는 삭제할 수 없습니다.'
      : code.includes('MEETING_PDF_LIST_CHANGED') ? '별첨 목록이 바뀌었습니다. 최신 별첨을 확인한 뒤 다시 진행해 주세요.'
      : code.includes('MEETING_PDF_MATERIAL_CHANGED') ? '현재 회의자료 본문을 확인하고 저장한 뒤 PDF를 붙여 주세요. 선택한 파일은 남아 있습니다.'
      : code.includes('MEETING_AGENDA_MATERIALS_MISMATCH') ? '회의자료의 안건 제목이 일치하지 않습니다. 작성한 설명·별첨을 보관한 뒤 기존 안건 제목을 확인해 주세요.'
      : code.includes('MEETING_AGENDA_LOCKED') && state.agendaLock?.board_plan_review ? BOARD_AGENDA_LOCK_REASON
      : code.includes('MEETING_AGENDA_LOCKED') && state.current?.meeting_type === 'BOARD' ? '결재로 확정된 이사회 안건 제목·목록은 바꿀 수 없습니다. 입력은 보관했습니다.'
      : code.includes('MEETING_AGENDA_LOCKED') ? '소집 공문 결재가 완료되어 기본정보와 안건 제목·구성이 잠겼습니다. 입력은 보관했습니다. 잠금 상태를 다시 확인해 주세요.'
      : code.includes('MEETING_DOCUMENT_EDIT_REQUIRED') ? '편집권이 없거나 만료되었습니다. 작성한 내용을 확인하고 편집권을 다시 확인해 주세요.'
      : code.includes('MEETING_DOCUMENT_EDIT_IN_PROGRESS') ? '편집 중인 문서가 있습니다. 편집을 마친 뒤 다시 확인해 주세요.'
      : code.includes('MEETING_DOCUMENT_CONFLICT') ? '저장된 문서가 바뀌었습니다. 편집권을 다시 확인해 최신 문서와 초안을 비교해 주세요.'
      : code.includes('MEETING_EDIT_FINAL_DOCUMENT') ? '의사록으로 확정된 회의의 준비문서는 수정할 수 없습니다.'
      : code.includes('MEETING_EDIT_ACCESS_DENIED') || code.includes('MEETING_EDIT_TAKEOVER_DENIED') ? '현재 권한으로 문서를 편집할 수 없습니다. 작성한 내용은 남아 있습니다.'
      : code.includes('MEETING_PACKAGE_DELETE_IN_PROGRESS') ? '이 회의의 삭제 작업이 진행 중입니다. 잠시 후 현재 상태를 다시 확인해 주세요.'
      : code.includes('MEETING_AGENDA_CHANGED') ? '회의 기본정보나 안건 제목이 변경되었습니다. 소집 공문에서 회의 내용을 다시 불러와 확인해 주세요.'
      : error?.message || '작업을 완료하지 못했습니다.', 4800);
  } finally { setBusy(false); }
}

function bindEvents() {
  bindMeetingTools();
  $('standaloneMeetingPicker').addEventListener('click',()=>window.ErpWorkspaceResume.navigate(window.CoopRoutes.meeting({params:{picker:1}})));
  $('retryMeetingDetail').addEventListener('click',()=>{
    const retry=meetingDetailRetry;
    if(!retry||state.loading||!meetingEntryReady||retry.owner!==meetingDetailOwner()||retry.revision!==meetingDetailRevision)return;
    if(retry.selection)void openMeetingFromList(retry.id);
    else void openPackage(retry.id,{section:retry.section});
  });
  $('retryMeetingSection').addEventListener('click',()=>switchStep(state.currentStep));
  $('retryMeetingCarryover').addEventListener('click',()=>void retryMeetingCarryover().catch(()=>{}));
  $('markNotHeldButton').addEventListener('click',()=>{
    if(guidedStage()==='outcome'&&window.ErpBoardFlow.canRecord(guidedStatus()||{}))void meetingNotHeld.open('mark',$('boardMaterialToolsToggle'));
  });
  $('carryAgendasButton').addEventListener('click',e=>void meetingNotHeld.open('carry',e.currentTarget));
  $('viewNotHeldButton').addEventListener('click',()=>{
    const id=state.current?.published_minute_id;
    if(id){const url=window.CoopRoutes.document({id});if(url)window.open(url,'_blank','noopener');}
  });
  $('retryScenarioStyle').addEventListener('click',()=>void previewPreviousScenario());
  $('editDocumentButton').addEventListener('click',()=>runAction(()=>beginDocumentEdit(false)));
  $('takeDocumentEditButton').addEventListener('click',()=>runAction(()=>beginDocumentEdit(true)));
  $('endDocumentEditButton').addEventListener('click',()=>runAction(endDocumentEdit));
  $('refreshDocumentEditButton').addEventListener('click',()=>void refreshDocumentEditState());
  $('saveCurrentDocumentButton').addEventListener('click',()=>runAction(saveActiveDocument));
  $('keepDocumentDraftButton').addEventListener('click',()=>runAction(keepDocumentDraft));
  for(const id of ['documentEditor','chapterEditor'])$(id).addEventListener('beforeinput',event=>{if(!documentEditingAllowed())event.preventDefault();});
  $('backToDocuments').addEventListener('click', () => { location.href = '../erp/governance.html'; });
  $('newPackageButton').addEventListener('click', () => { if (meetingEntryReady) void runAction(openNewPackage); });
  $('retryMeetingEntry').addEventListener('click', () => { void init(); });
  $('retryMeetingPicker').addEventListener('click',()=>void readMeetingPicker());
  $('newPackageModal').addEventListener('keydown', event => {
    const modal = $('newPackageModal');
    if (!modal.classList.contains('show') || window.frameElement?.hidden || event.defaultPrevented
      || event.isComposing || event.keyCode === 229 || event.target.closest('dialog[open]')
      || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (!state.loading) closeNewPackage();
    } else if (event.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')]
        .filter(node => !node.disabled && node.tabIndex >= 0 && !node.closest('[inert]')
          && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
      if (!controls.length) return;
      event.preventDefault(); event.stopPropagation();
      const index = controls.indexOf(document.activeElement);
      controls[index < 0 ? (event.shiftKey ? controls.length - 1 : 0)
        : (index + controls.length + (event.shiftKey ? -1 : 1)) % controls.length].focus();
    }
  });
  $('newMeetingType').addEventListener('change', activateNewPackageDraft);
  $('newAssemblyKind').addEventListener('change', activateNewPackageDraft);
  $('newMeetingTitle').addEventListener('input', rememberNewPackageDraft);
  $('newMeetingNumber').addEventListener('input', rememberNewPackageDraft);
  $('cancelNewPackage').addEventListener('click', closeNewPackage);
  $('discardNewPackage').addEventListener('click', () => void discardNewPackageDraft());
  $('createPackageButton').addEventListener('click', () => runAction(createPackage));
  $('deletePackageButton').addEventListener('click', () => runAction(deletePackage));
  $('saveInfoButton').addEventListener('click', () => runAction(saveInfo));
  $('saveAgendasButton').addEventListener('click', () => runAction(saveAgendas));
  $('refreshAgendaLockButton').addEventListener('click', () => runAction(refreshAgendaLock));
  $('documentEditor').addEventListener('beforeinput', guardMaterialAgendaInput);
  $('documentEditor').addEventListener('click',event=>{
    const id=event.target.closest('[data-show-board-pdf]')?.dataset.showBoardPdf;
    const row=state.pdfAttachments.find(x=>x.id===id);
    if(!row||state.loading)return;
    const owner=pdfActionOwner();
    void openSavedBoardPdf(row,()=>pdfActionStillCurrent(owner)&&state.activeDocument==='MATERIALS')
      .catch(error=>{if(pdfActionStillCurrent(owner))showToast(error.message);});
  });
  $('chapterEditor').addEventListener('beforeinput', guardMaterialAgendaInput);
  $('loadPreviousBooklet').addEventListener('click', () => runAction(loadPreviousBooklet));
  $('generateAllButton').addEventListener('click', () => runAction(generateAllDocuments));
  $('applyBoardAgendaButton').addEventListener('click', async () => {
    await runAction(isScenarioDocument()?applyBoardScenarioReport:applyBoardAgendaChanges);
    if(document.activeElement===document.body&&state.currentStep==='documents'){
      const target=[$('applyBoardAgendaButton'),$('editDocumentButton'),$('printDocumentButton')]
        .find(candidate=>!candidate.disabled&&!candidate.closest('[hidden]'));
      target?.focus({preventScroll:true});
    }
  });
  $('completeMaterialsButton').addEventListener('click', () => reviewedMeetingAction(completeMeetingMaterials));
  $('previewBoardPublication').addEventListener('click',()=>void openBoardPublicationPreview());
  $('confirmBoardPublication').addEventListener('click',confirmBoardPublication);
  $('withdrawBoardPublication').addEventListener('click',()=>void withdrawBoardPublication());
  $('previewBoardMemberPublication').addEventListener('click',openBoardPublicationPreview);
  $('boardPublicationToMembers').addEventListener('change',event=>{
    const selection=boardPublicationPreview;
    if(!boardPreviewCurrent(selection))return;
    selection.members=event.target.checked;
    if(selection.data)queueBoardPrivacyPreview(selection);else void readBoardPublicationPreview(selection,true);
  });
  $('boardPublicationAnnexes').addEventListener('change',()=>queueBoardPrivacyPreview(boardPublicationPreview));
  $('boardPublicationAnnexes').addEventListener('input',event=>{
    if(event.target.matches('input[type=text]'))queueBoardPrivacyPreview(boardPublicationPreview);
  });
  $('boardPublicationPreviewViews').addEventListener('click',event=>{
    const selection=boardPublicationPreview,view=event.target.closest('[data-board-view]')?.dataset.boardView;
    if(!boardPreviewCurrent(selection)||!['member','executive'].includes(view)||view===selection.view)return;
    selection.view=view;showBoardPublicationView(selection);
  });
  $('retryBoardPublication').addEventListener('click',checkBoardPublicationAgain);
  $('retryBoardPublicationPreview').addEventListener('click',()=>{
    if(pendingBoardPublication(pdfActionOwner())||boardPublication?.phase==='error')checkBoardPublicationAgain();
    else void readBoardPublicationPreview(boardPublicationPreview);
  });
  $('openBoardPublication').addEventListener('click',()=>{
    const owner=pdfActionOwner(),data=boardPublication?.key===boardPublicationKey(owner)&&boardPublication.phase==='ready'?boardPublication.data:null;
    if(!data?.published_at||!boardPublicationVisible(owner))return;
    const url=window.CoopRoutes.document({id:data.minute_id,mode:'executive'});
    if(url)window.open(url,'_blank','noopener');
  });
  for(const eventName of ['cancel','submit']){
    $('boardPublicationPreview').addEventListener(eventName,event=>{
      event.preventDefault();closeBoardPublicationPreview();
    });
  }
  $('boardPublicationPreview').addEventListener('close',()=>{
    if($('boardPublicationPreview').open)return;
    closeBoardPublicationPreview();
    requestAnimationFrame(()=>{
      if($('boardPublicationPreview').open||!boardPublicationVisible(pdfActionOwner()))return;
      const target=[$('previewBoardPublication'),$('previewBoardMemberPublication'),$('retryBoardPublication'),$('boardPublicationBadge'),$('boardPublicationStatus'),$('materialsTab')]
        .find(node=>!node.disabled&&node.getClientRects().length);
      target?.focus({preventScroll:true});
    });
  });
  $('confirmAssemblyAgendas').addEventListener('click', () => runAction(openNoticeFromAgendas));
  $('refreshAssemblySourcesButton').addEventListener('click', () => runAction(async () => {
    await loadAssemblySources();
    refreshAutoDrafts({ render: state.currentStep === 'documents' });
    showToast('총회 연동 자료를 다시 확인했습니다.');
  }));
  $('refreshAuditSourcesButton').addEventListener('click', () => runAction(async () => {
    await loadAssemblySources({render:false});
    renderAssemblySourceStatus();
    refreshAuditReviewReceipt({force:true});
    renderAuditStep({ preserveDraft: true });
    showToast('결산자료와 감사 진행 상태를 다시 확인했습니다.');
  }));
  $('resetAuditDraftButton').addEventListener('click', () => runAction(resetAuditDraft));
  $('requestAuditReviewButton').addEventListener('click', () => runAction(openAuditPacketPreview));
  $('submitAuditPacket').addEventListener('click', () => runAction(requestAuditReview));
  $('auditPacketPreview').addEventListener('cancel',event=>{if(state.loading)event.preventDefault();});
  $('auditPacketPreview').addEventListener('close',()=>{
    $('auditPacketPreviewContent').replaceChildren();
    if(state.currentStep==='audit'){
      if(state.loading)auditPreviewRestoreFocus=true;
      else $('requestAuditReviewButton').focus({preventScroll:true});
    }
    if(!auditPacketSelection?.pending)auditPacketSelection=null;
  });
  $('loadApprovedBusinessPlan').addEventListener('click',()=>runAction(loadApprovedPlan));
  $('applyApprovedBusinessPlan').addEventListener('click',()=>runAction(async()=>{
    const selection=approvedPlanChoices;
    if(!selection||!pdfActionStillCurrent(selection.owner))return;
    await applyApprovedPlan(selection.choices.find(p=>p.source_id===$('approvedPlanChoice').value),selection.owner);
  }));
  $('fiscalYear').addEventListener('change',()=>{
    const comparison=collectBusinessComparison();
    state.current={...state.current,assembly_booklet_data:{...state.current?.assembly_booklet_data,business_report_comparison:comparison}};
    $('approvedPlanChoices').hidden=true;setApprovedPlanStatus('');
    renderBusinessComparison(comparison);
  });
  $('openAuditButton').addEventListener('click', openAuditReport);
  $('recordAuditChangeButton').addEventListener('click', () => runAction(recordAuditChangeRequest));
  $('saveDocumentButton').addEventListener('click', () => reviewedMeetingAction(saveWholeMeetingDraft));
  $('printDocumentButton').addEventListener('click', () => reviewedMeetingAction(printActiveDocument));
  $('printChapterButton').addEventListener('click', () => runAction(printCurrentChapter));
  $('previousChapterButton').addEventListener('click', () => stepChapter(-1));
  $('nextChapterButton').addEventListener('click', () => stepChapter(1));
  $('addChapterButton').addEventListener('click', addChapter);
  $('moveChapterUpButton').addEventListener('click', () => moveChapter(-1));
  $('moveChapterDownButton').addEventListener('click', () => moveChapter(1));
  $('deleteChapterButton').addEventListener('click', deleteChapter);
  $('addBoardAnnexButton').addEventListener('click', () => runAction(addBoardTextAnnex));
  $('discardBoardAnnexDraft').addEventListener('click',()=>void discardBoardAnnexDraft());
  for(const event of ['input','change'])$('boardAnnexPanel').addEventListener(event,()=>{boardAnnexRevision++;rememberBoardAnnexDraft();});
  $('boardAnnexLinks').addEventListener('change',event=>{const select=event.target.closest('[data-annex-relation]');if(select)void runAction(()=>changeBoardAnnexRelation(select.dataset.annexRelation,select.value));});
  $('annexEditForm').addEventListener('submit',event=>{event.preventDefault();void runAction(saveBoardAnnexEdit);});
  $('annexEditCancel').addEventListener('click',closeBoardAnnexEdit);
  $('annexEditDialog').addEventListener('cancel',event=>{event.preventDefault();if(!state.loading)closeBoardAnnexEdit();});
  $('annexEditBody').addEventListener('paste',pasteBoardAnnexText);
  $('annexEditBody').addEventListener('drop',event=>event.preventDefault());
  $('documentEditor').addEventListener('paste',pasteBoardAnnexText);
  $('boardAnnexLinks').addEventListener('click',event=>{
    const edit=event.target.closest('[data-annex-edit]'),move=event.target.closest('[data-annex-move]');
    if(edit)void runAction(()=>openBoardAnnexEdit(edit.dataset.annexEdit));
    if(move)void runAction(()=>changeBoardAnnexRelation(move.dataset.annexMove,null,Number(move.dataset.direction)));
  });
  $('addPdfAttachmentButton').addEventListener('click', () => {
    const pending=pendingPdfDrafts.get(pendingPdfKey());
    if(pending)void runAction(()=>addPdfAttachment(pending.file));else $('pdfAttachmentInput').click();
  });
  $('pdfAttachmentInput').addEventListener('change', () => {
    const file = $('pdfAttachmentInput').files?.[0] || null;
    $('pdfAttachmentInput').value = '';
    if (file) runAction(() => addPdfAttachment(file));
  });
  $('pdfAttachmentList').addEventListener('click', event => {
    const button = event.target.closest('[data-pdf-action]');
    const row = button?.closest('[data-pdf-attachment-id]');
    if(!button||!row)return;
    if(button.dataset.pdfAction==='delete'){runAction(()=>deletePdfAttachment(row.dataset.pdfAttachmentId));return;}
    const file=state.pdfAttachments.find(item=>item.inherited&&item.id===row.dataset.pdfAttachmentId);
    if(!file||state.loading||state.currentStep!=='documents'||isScenarioDocument())return;
    const owner=pdfActionOwner();
    void openSavedBoardPdf(file,()=>pdfActionStillCurrent(owner)).catch(error=>{
      if(pdfActionStillCurrent(owner))showToast(error.message);
    });
  });
  $('chapterList').addEventListener('click', event => {
    const button = event.target.closest('[data-chapter-id]');
    if (button) selectChapter(button.dataset.chapterId);
  });
  $('loadPriorBoardMinute').addEventListener('click',loadPriorBoardMinute);
  $('addAgendaButton').addEventListener('click', addAgenda);
  $('packageList').addEventListener('click', event => {
    const button = event.target.closest('[data-package-id]');
    if (button) void openMeetingFromList(button.dataset.packageId);
  });
  $('pastPackageList').addEventListener('click', event => {
    const button = event.target.closest('[data-package-id]');
    if (button) void openMeetingFromList(button.dataset.packageId);
  });
  document.querySelectorAll('.step-tab').forEach(button => button.addEventListener('click', () => switchStep(button.dataset.step)));
  document.querySelectorAll('.doc-tab').forEach(button => button.addEventListener('click', () => {
    if(state.loading||state.activeDocument===button.dataset.document||!documentInStage(button.dataset.document))return;
    closeMeetingTools();$('bookPrintHelp').open=false;$('documentEditConflict').open=false;
    cancelPendingMeetingPdfViewers();cancelMeetingPdfWarm();invalidateMeetingPrint();
    rememberActiveDocument();
    documentEditEpoch++;
    state.activeDocument = button.dataset.document;
    if(!boardPublicationStage())invalidateBoardPublicationSurface();
    renderActiveDocument();
    void refreshDocumentEditState();
    renderNotHeldState();
  }));
  $('meetingDate').addEventListener('change', () => {
    if (!state.current || $('meetingType').value!=='BOARD'||!$('meetingDate').value||
        $('meetingDate').disabled||state.current.published_minute_id) return;
    const candidates=boardOfficersOn($('meetingDate').value);
    $('eligibleCount').value=candidates.length;
    renderChairOptions($('chairOfficial').value||candidates.find(o=>o.role==='이사장')?.id);
  });
  $('meetingType').addEventListener('change', () => {
    const candidates = currentTypeOfficials($('meetingType').value);
    state.current = { ...state.current, meeting_type:$('meetingType').value, assembly_kind:$('meetingType').value === 'GENERAL_ASSEMBLY' ? $('assemblyKind').value : null };
    $('eligibleCount').value = candidates.length;
    renderChairOptions($('chairOfficial').value);
    $('eligibleCountLabel').textContent = $('meetingType').value === 'GENERAL_ASSEMBLY' ? (candidates.length ? '재적 대의원 수' : '재적 조합원 수') : '재적 이사 수';
    updateDocumentModeLabels();
    state.sourceContext = null;
    renderAgendaList();
    scheduleAutoDraftRefresh();
  });
  $('assemblyKind').addEventListener('change', () => {
    if (!state.current || $('meetingType').value !== 'GENERAL_ASSEMBLY') return;
    state.current = { ...state.current, assembly_kind:$('assemblyKind').value };
    if ($('assemblyKind').value === 'REGULAR' && !$('fiscalYear').value) renderFiscalYearOptions(defaultFiscalYear());
    state.sourceContext = null;
    updateDocumentModeLabels();
    if ($('assemblyKind').value === 'REGULAR') renderAssemblyBookletInputs();
    renderAgendaList();
    scheduleAutoDraftRefresh();
  });
  $('chairOfficial').addEventListener('change', scheduleAutoDraftRefresh);
  $('agendaList').addEventListener('click', event => {
    const button = event.target.closest('[data-agenda-action]');
    if (button) handleAgendaAction(button);
  });
  $('agendaList').addEventListener('input',event=>{
    const n=event.target;
    if(n.dataset.field!=='title')return;
    const title=n.closest('.agenda-card')?.querySelector('[data-agenda-title]');
    if(title)title.textContent=n.value.trim()||'제목 없는 안건';
  });
  $('agendaList').addEventListener('change',event=>{
    const n=event.target,card=n.closest('.agenda-card');
    if(card&&state.current?.meeting_type==='BOARD'){
      if(n.dataset.field==='is_confidential')card.querySelector('.board-privacy-options').hidden=!n.checked;
      if(n.dataset.field==='confidential_reason_code')card.querySelector('[data-privacy-detail]').hidden=n.value!=='기타';
      return;
    }
    if(!card||state.current?.meeting_type!=='GENERAL_ASSEMBLY')return;
    if(n.dataset.field==='agenda_kind'){
      state.agendas=collectAgendasFromDom();const index=card.dataset.agendaIndex;
      renderAgendaList(index);document.querySelector(`.agenda-card[data-agenda-index="${index}"] [data-field="agenda_kind"]`)?.focus();
    }else if(n.dataset.field==='assembly_decision_type'){
      const value=card.querySelector('[data-assembly-votes]'),label=assemblyVoteSummary(n.value);
      if(value)value.textContent=label?' · '+label:'';
    }
  });
  $('editorBody').addEventListener('toggle',event=>{
    const opened=event.target;
    if(!opened.matches('details[name="assembly-agenda-edit"][open]'))return;
    // Keep the same single-editor behavior where named details are not yet grouped natively.
    $('editorBody').querySelectorAll('details[name="assembly-agenda-edit"][open]').forEach(other=>{if(other!==opened)other.open=false;});
  },true);
  $('assemblyBookletPanel').addEventListener('click', event => {
    const addButton = event.target.closest('[data-budget-add]');
    if (addButton) return addBudgetRow(addButton.dataset.budgetAdd);
    const removeButton = event.target.closest('[data-budget-remove]');
    if (removeButton) removeBudgetRow(removeButton);
  });
  $('assemblyBookletPanel').addEventListener('input', event => {
    if(event.target.closest('#assemblyReportEditor')&&state.current&&canEditAssemblyBase()){
      state.current={...state.current,assembly_booklet_data:{...state.current.assembly_booklet_data,business_report_managed:true}};
    }
    if (event.target.closest('.budget-row')) updateBudgetSummary();
  });
  $('editorBody').addEventListener('input', event => {
    if(event.target.closest('#boardAnnexPanel'))return;
    if (event.target === $('documentEditor') || event.target === $('documentTitle') || event.target === $('chapterEditor') || event.target === $('chapterTitle') || event.target.closest('#documentEditor,#chapterEditor')) return;
    if (event.target.matches('input,select,textarea')) scheduleAutoDraftRefresh(event);
  });
  $('editorBody').addEventListener('change', event => {
    if(event.target.closest('#boardAnnexPanel'))return;
    if (event.target === $('documentTitle') || event.target === $('chapterTitle')) return;
    if (event.target.matches('input,select,textarea')) scheduleAutoDraftRefresh(event);
  });
  $('documentEditor').addEventListener('input', () => {
    cancelMeetingPdfWarm();
    state.documentDirty=true;
    if(isScenarioDocument())markScenarioSpeakers($('documentEditor'),scenarioFacilitatorName());
    else if(state.current?.meeting_type==='BOARD'&&state.activeDocument==='MATERIALS')renderBoardAnnexLinks();
  });
  $('documentEditor').addEventListener('click', event => {
    const button = event.target.closest('.board-annex-toggle');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const section = button.closest('.board-text-annex');
    const expanded = section.classList.toggle('is-collapsed') === false;
    button.setAttribute('aria-expanded', String(expanded));
    button.setAttribute('aria-label', `${section.querySelector('.board-annex-heading h1')?.textContent.trim() || '별첨'} ${expanded ? '접기' : '펼치기'}`);
    button.textContent = expanded ? '접기' : '펼치기';
  });
  $('auditDraftEditor').addEventListener('input', () => {
    if (auditReportLocked()) return;
    state.auditDraftDirty = true;
    $('auditDraftEditor').classList.remove('is-empty');
    $('auditDraftState').className = 'audit-draft-state';
    $('auditDraftState').textContent = '수정 중 · 요청 전';
  });
  $('chapterEditor').addEventListener('input', () => {
    cancelMeetingPdfWarm();
    if (!activeChapterLock().locked) state.documentDirty = true;
  });
  $('chapterTitle').addEventListener('input', () => {
    if (activeChapterLock().locked) return;
    cancelMeetingPdfWarm();
    state.documentDirty = true;
    const index = activeChapterIndex();
    if (state.chapters[index]) state.chapters[index].title = $('chapterTitle').value;
    renderChapterList();
  });
  $('documentTitle').addEventListener('input', () => { cancelMeetingPdfWarm();state.documentDirty = true; });
  document.querySelectorAll('.rich-toolbar [data-command]').forEach(button => button.addEventListener('click', () => {
    if (chapterMode() && activeChapterLock().locked) return showToast('이 챕터는 연결된 확정 자료이므로 수정할 수 없습니다.');
    cancelMeetingPdfWarm();
    activeRichEditor().focus();
    document.execCommand(button.dataset.command, false, button.dataset.value || null);
    state.documentDirty = true;
  }));
  window.addEventListener('beforeunload', event => {
    if (!hasUnsavedPacketChanges() && !hasUnsavedNewPackageDraft() && !meetingNotHeld.hasDraft()) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

function bindMeetingLifecycle() {
  if (meetingLifecycleBound) return;
  meetingLifecycleBound = true;
  const visible=()=>!document.hidden&&!window.frameElement?.hidden;
  window.setInterval(()=>{if(visible())renderPackages();},60_000);
  window.setInterval(()=>{if(visible())void refreshDocumentEditState(true);},25000);
  const updatePdfWarmPolicy=()=>{
    if(window.innerWidth<992||navigator.connection?.saveData){
      if(!meetingPdfWarm?.joined)cancelMeetingPdfWarm();else cancelMeetingPdfIdle();
    }else scheduleMeetingPdfWarm();
  };
  window.addEventListener('resize',updatePdfWarmPolicy,{passive:true});
  navigator.connection?.addEventListener?.('change',updatePdfWarmPolicy);
  document.addEventListener('visibilitychange', () => {
    if(document.hidden){
      closeMeetingTools();
      if(!meetingPdfWarm?.joined&&!meetingPrintJob)cancelMeetingPdfWarm();
      else cancelMeetingPdfIdle();
      if(meetingEntryReady&&!guidedRoute())$('meetingPicker').hidden=false;
      invalidateNewPackagePreparation();invalidateMeetingDetailRead();cancelSectionRead();freezeDocumentEditing();
    }
    else {renderPackages();if(pendingSection(state.currentStep))switchStep(state.currentStep);void refreshDocumentEditState();scheduleMeetingPdfWarm();}
  });
  if(window.frameElement)new MutationObserver(records=>{
    if(window.frameElement.hidden || records.some(record=>record.oldValue===null)){invalidateMeetingPdfContext();invalidateNewPackagePreparation();invalidateMeetingDetailRead();}
    if(window.frameElement.hidden){
      closeMeetingTools();
      cancelMeetingPickerRead('회의 목록 조회가 중단되었습니다.');
      cancelSectionRead();
      invalidateBoardPublicationSurface();
      if(meetingEntryReady&&!guidedRoute())$('meetingPicker').hidden=false;
      clearAssemblyBookletRequest();freezeDocumentEditing();
    }else {if(pendingSection(state.currentStep))switchStep(state.currentStep);void refreshDocumentEditState();scheduleMeetingPdfWarm();}
  }).observe(window.frameElement,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
  window.addEventListener('pagehide',()=>{
    assemblyInbox.reset();
    resetMeetingHeaderDetails();
    invalidateMeetingPdfContext();
    cancelMeetingPickerRead('회의 목록 조회가 중단되었습니다.');
    invalidateNewPackagePreparation();invalidateMeetingDetailRead();cancelSectionRead();invalidateBoardPublicationSurface();freezeDocumentEditing();
  });
  window.addEventListener('beforeunload',invalidateMeetingPdfContext);
  window.addEventListener('pageshow',event=>{
    if(event.persisted&&meetingEntryReady&&state.currentStep==='agendas')assemblyInbox.read(state.current);
    if(event.persisted&&meetingEntryReady&&!guidedRoute())$('meetingPicker').hidden=false;
  });
}

function bindMeetingEntry() {
  if (meetingEventsBound) return;
  meetingEventsBound = true;
  document.addEventListener('erp-assembly-booklet',()=>{assemblyBookletRequested=true;showRequestedAssemblyBooklet();});
  if(location.hash==='#assembly-booklet')assemblyBookletRequested=true;
  bindEvents();
  supabase.auth.onAuthStateChange((event, session) => {
    const expected = meetingEntryPending?.userId || state.session?.user?.id;
    if (event === 'SIGNED_OUT' || (session?.user?.id && expected && session.user.id !== expected)) {
      clearAssemblyBookletRequest();
      meetingEntryRevision++;
      setMeetingEntryStatus('로그인 상태가 바뀌었습니다. 다시 불러오기를 눌러 주세요.', true);
      leaveMeetingAuthorization();
      auditPacketSelection=null;
      if($('auditPacketPreview').open)$('auditPacketPreview').close();
    }
  });
}

function init() {
  bindMeetingEntry();
  if (meetingEntryPending?.revision === meetingEntryRevision) return meetingEntryPending.promise;
  invalidateMeetingPdfContext();
  const request = {revision:++meetingEntryRevision, userId:null, failed:false, promise:null};
  meetingEntryReady = false;
  $('meetingPicker').hidden=true;
  setMeetingEntryStatus('회의 준비 화면을 불러오는 중…');
  meetingEntryPending = request;
  request.promise = boundedMeetingRead(() => initializeMeetingPage(request)).catch(error => {
    if (meetingEntryPending !== request || request.revision !== meetingEntryRevision) return;
    request.failed = true;
    setMeetingEntryStatus(error?.code === 'MEETING_READ_TIMEOUT' ? '조회 시간이 길어지고 있습니다. 다시 불러오기를 눌러 주세요.' : '회의 준비 화면을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.', true);
  }).finally(() => { if (meetingEntryPending === request) meetingEntryPending = null; });
  return request.promise;
}

async function initializeMeetingPage(request) {
  const current = () => meetingEntryPending === request && request.revision === meetingEntryRevision && !request.failed;
  const session = await MinutesService.getSession();
  if (!current()) return;
  if (!session) {
    showToast('로그인이 필요합니다.');
    location.href = `/erp/?next=${encodeURIComponent(location.href)}`;
    return;
  }
  request.userId = session.user.id;
  state.session = session;
  const guard=window.ErpRuntimeGuard, shared=guard.workspaceContext(request.userId);
  const manager=runtime=>runtime?.effective_permissions?.some(key=>['minutes.manage','member.admin','site.admin'].includes(key))===true;
  const runtimeGate = await guard.enforce(supabase, {
    workspaceStartup:shared?{actorId:request.userId,coopId:shared.coopId,accepts:manager}:null,
    moduleKey:'minutes', moduleLabel:'회의 꾸러미', redirectUrl:`/erp/?next=${encodeURIComponent(location.href)}`, alertFn:message=>{if(current())showToast(message);}
  });
  if (!current())return;
  if(!runtimeGate.ok){leaveMeetingAuthorization();return;}
  const runtime = runtimeGate.runtime || await MeetingPackageService.getRuntime();
  if (!current()) return;
  state.runtime = runtime;
  const isAdmin = hasLocalAdminHint() || await MinutesService.isAdmin(state.session?.user?.id, state.session?.user?.email);
  if (!current()) return;
  if (!isAdmin) {
    leaveMeetingAuthorization();
    showToast('관리자 권한이 필요합니다.');
    window.setTimeout(() => { location.href = '/erp/'; }, 1000);
    return;
  }
  // Resolve the existing service scope once before its two independent list reads.
  // This is not a replacement for the entry or workspace-resume permission gates.
  const packageRuntime = MeetingPackageService.acceptVerifiedRuntime(runtime)?runtime:await MeetingPackageService.getRuntime();
  if (!current()) return;
  if (packageRuntime.coop_id !== state.runtime.coop_id) throw new Error('현재 조합을 다시 확인해 주세요.');
  window.ErpWorkspaceResume.register({modules:['minutes'],busy:()=>state.loading||hasUnsavedPacketChanges()||hasUnsavedNewPackageDraft()||meetingNotHeld.hasDraft(),authorize:async runtime=>{
    if(runtime.coop_id!==state.runtime?.coop_id){leaveMeetingAuthorization();return false;}
    const perms=runtime.effective_permissions||[];
    const allowed=perms.some(key=>['minutes.manage','member.admin','site.admin'].includes(key))
      || await MinutesService.isAdmin(state.session.user.id,state.session.user.email);
    if(!allowed)leaveMeetingAuthorization();
    return allowed;
  },refresh:async () => {
    if (!meetingEntryReady) { await init(); return; }
    meetingDefaultsRevision++;
    meetingDefaultsReady = false;
    meetingHistoryReady = false;
    meetingDefaultsPending = null;
    meetingHistoryPending = null;
    const route=guidedRoute();
    if((route?.kind==='BOARD'&&route.stage!=='outcome')||(route?.kind==='GENERAL_ASSEMBLY'&&route.stage==='materials')){
      const owner=meetingDetailOwner();
      const status=await window.ErpBoardFlow.read(supabase,state.runtime.coop_id,route);
      if(owner===meetingDetailOwner()&&guidedRoute()?.href===route.href){window.ErpBoardFlow.adopt(status);renderEditorHeader();}
      return;
    }
    if(!route){resumeMeetingPicker();return;}
    await boundedMeetingRead(()=>loadPackages());
  }});
  window.ErpWorkspaceTask.requestPrint=requestMeetingWorkspacePrint;
  const entryParams=new URLSearchParams(location.search);
  const boardRoute=window.ErpBoardFlow?.parse(location.href);
  if(shared&&manager(runtime)&&!entryParams.size&&!location.hash){
    window.ErpWorkspaceTask.authorizeAccess=({runtime:next,actorId}={})=>{
      const allowed=meetingEntryReady&&actorId===state.session?.user?.id&&next?.coop_id===state.runtime?.coop_id&&next.is_active!==false
        &&guard.isModuleEnabled(next,'minutes')&&guard.isModuleAssigned(next,'minutes')&&manager(next);
      if(!allowed)leaveMeetingAuthorization();
      return allowed;
    };
  }
  if(!boardRoute&&window.CoopGovernanceTabs){
    const active=()=>state.runtime?.coop_id===runtime.coop_id&&state.session?.user?.id===request.userId&&!window.frameElement?.hidden;
    const caps=window.CoopGovernanceTabs.mount({page:'meeting',runtime,client:supabase,active});
    if(caps.meetings){
      const link=$('govMeetingMinutesLink');
      if(link)link.hidden=false;
    }
  }
  // The scoped state read resolves either meeting type for a resume entry.
  const boardStatus=boardRoute&&(boardRoute.kind==='BOARD'||boardRoute.stage==='resume')
    ?await window.ErpBoardFlow.read(supabase,runtime.coop_id,boardRoute):null;
  if(!current())return;
  // The script tab reads one prior script directly, never the entire meeting list.
  if(!boardStatus||(boardRoute.stage==='outcome'&&window.ErpBoardFlow.canVisit(boardRoute.stage,boardStatus))){
    const packageResult=await MeetingPackageService.listPackages();
    if(!current())return;
    if(packageResult.error)throw packageResult.error;
    state.packages=packageResult.data||[];
    meetingPickerListReady=true;setMeetingPickerReadStatus();
    renderPackages();
  }
  bindMeetingLifecycle();
  meetingEntryReady = true;
  if(boardRoute){
    if(!boardStatus&&!state.packages.some(row=>row.id===boardRoute.id&&row.meeting_type===boardRoute.kind))throw Error('선택한 회의를 찾을 수 없어요.');
    const status=boardStatus||await window.ErpBoardFlow.read(supabase,runtime.coop_id,boardRoute);
    if(!current())return;
    if(boardRoute.stage==='resume'){
      if(window.frameElement?.hidden)return;
      openGuidedStage(status.id,window.ErpBoardFlow.nextStage(status,boardRoute.kind),boardRoute.kind,{replaceEntry:true});
      return;
    }
    document.body.dataset.boardFlow='';
    document.body.dataset.guidedStage=boardRoute.stage;
    $('standaloneMeetingPicker').hidden=window.parent!==window;
    window.ErpBoardFlow.adopt(status);
    const boardPreparation=boardRoute.kind==='BOARD'&&['prepare','agenda'].includes(boardRoute.stage);
    if(!boardPreparation&&!window.ErpBoardFlow.canVisit(boardRoute.stage,status)){
      setMeetingEntryStatus(status.status==='CANCELLED'?'무산된 회의입니다. 무산 기록을 열어 주세요.':
        ['materials','scenario'].includes(boardRoute.stage)?'기본정보와 안건을 저장한 뒤 회의자료를 열 수 있어요.':'문서함 게시 후 회의 날짜가 지나면 결과를 기록할 수 있어요.');
      return;
    }
    const section=boardRoute.stage==='audit'?'prepare':boardRoute.stage==='outcome'?'full':boardRoute.stage==='scenario'?'materials':boardRoute.stage;
    await openPackage(boardRoute.id,{internal:true,section});
    if(!current()||state.current?.id!==boardRoute.id||state.current.meeting_type!==boardRoute.kind)return;
    if(boardRoute.stage==='audit'&&state.current.assembly_kind==='EXTRAORDINARY')throw Error('임시총회에는 감사 제출 단계가 없어요.');
    const setFlowStep=stage=>{
      document.body.dataset.guidedStage=stage;
      switchStep(stage==='agenda'?'agendas':stage==='materials'?'documents':stage==='audit'?'audit':'info');
    };
    if(boardRoute.stage==='scenario'){
      state.activeDocument='SCENARIO';
      switchStep('documents');
    }else{
      setFlowStep(boardRoute.stage);
      if(boardRoute.stage==='outcome'&&status.status!=='CANCELLED')void meetingNotHeld.open('mark',$('boardMaterialToolsToggle'));
    }
    const adapter=window.ErpWorkspaceTask;
    const boardTarget=value=>{
      const target=window.ErpBoardFlow.parse(value);
      return ['prepare','agenda','audit','materials'].includes(guidedStage())&&!hasUnsavedPacketChanges()
        &&target?.id===boardRoute.id&&target.id===state.current?.id&&state.current.meeting_type===target.kind
        &&['prepare','agenda','audit','materials'].includes(target.stage)&&window.ErpBoardFlow.canVisit(target.stage,guidedStatus()||{})
        &&(target.stage!=='audit'||state.current.assembly_kind!=='EXTRAORDINARY')?target:null;
    };
    adapter.canNavigateTaskRoute=value=>!!boardTarget(value);
    adapter.navigateTaskRoute=value=>{
      const target=boardTarget(value);if(!target)return false;
      history.replaceState(history.state,'',target.href);
      setFlowStep(target.stage);
      if(target.kind==='GENERAL_ASSEMBLY'&&target.stage==='materials'&&!window.ErpBoardFlow.posted(guidedStatus()||{})){
        const owner=meetingDetailOwner();
        void window.ErpBoardFlow.read(supabase,state.runtime.coop_id,target).then(status=>{
          if(owner!==meetingDetailOwner()||guidedRoute()?.href!==target.href)return;
          window.ErpBoardFlow.adopt(status);renderEditorHeader();
        }).catch(()=>{});
      }
      return true;
    };
  }
  const legacy=!boardRoute&&legacyMeetingTarget(entryParams,state.packages);
  if(legacy){
    if(assemblyBookletRequested){
      await openPackage(legacy.id,{internal:true});
    }else{
      if(!current()||window.frameElement?.hidden)return;
      openGuidedStage(legacy.id,'resume',legacy.meeting_type,{replaceEntry:true});
      return;
    }
  }
  window.ErpMeetingManual?.mount({button:$('meetingWorkflowGuide'),client:supabase,runtime,
    active:()=>meetingEntryReady&&state.runtime?.coop_id===runtime.coop_id&&state.session?.user?.id===request.userId});
  setMeetingEntryStatus();
  showRequestedAssemblyBooklet();
  if(!boardRoute){
    const automatic=automaticMeeting();
    $('meetingPicker').hidden=!!automatic;
    if(automatic)void openMeetingFromList(automatic.id);
  }
}

init().catch(error => {
  console.error(error);
  showToast(error?.message || '회의 꾸러미를 시작하지 못했습니다.', 5000);
});
