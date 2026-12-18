/*
Version: v1.9.10
Change: 2026-12-11 - Reconcile saved PDF uploads before acting on a new edit basis.
*/
import { supabase } from '../shared/supabase-client.js';
import { createMeetingDocumentEdits } from './meeting_document_edits.js?v=cf-f5eb253568a5f31ce150634cab6e44cb';
import { createMeetingWriteRecovery } from './meeting_write_recovery.js?v=cf-54b8597d0ac27175871d84a633f9153c';
const documentEdits = createMeetingDocumentEdits((name,body)=>supabase.rpc(name,body));
async function writeOwner() {
  const session=await supabase.auth.getSession(), runtime=await getRuntime();
  return {userId:session.data?.session?.user?.id,coopId:runtime.coop_id};
}
const writes=createMeetingWriteRecovery({call:(name,body)=>supabase.rpc(name,body),owner:writeOwner,
  confirmPrevious:message=>window.CoopDialog?.confirm(message)||Promise.resolve(false)});
const pdfFiles=new Map();
const pdfDeletions=new Map();

export const MEETING_PACKAGE_FILE_BUCKET = 'meeting-package-files';

let runtimeCache = null;

function acceptVerifiedRuntime(runtime) {
  if(!runtime?.coop_id||runtime.is_active===false||!Array.isArray(runtime.effective_permissions))return false;
  if(runtimeCache?.coop_id&&runtimeCache.coop_id!==runtime.coop_id)return false;
  runtimeCache=runtime;
  return true;
}

async function getRuntime() {
  if (runtimeCache?.coop_id) return runtimeCache;
  const { data, error } = await supabase.rpc('get_my_erp_runtime');
  if (error) throw error;
  if (!data?.coop_id) throw new Error('조합 운영 정보를 확인할 수 없습니다.');
  runtimeCache = data;
  return runtimeCache;
}

function scope(query, coopId) {
  return query.eq('coop_id', coopId || '00000000-0000-0000-0000-000000000000');
}

function withCoop(payload, coopId) {
  return { ...(payload || {}), coop_id: coopId };
}

async function listPackages({signal}={}) {
  const { coop_id: coopId } = await getRuntime();
  const query = scope(
    supabase
      .from('meeting_packages')
      .select('id,meeting_type,assembly_kind,fiscal_year,title,meeting_number,meeting_date,location,status,published_minute_id,created_at,updated_at,minute:minutes!meeting_packages_published_minute_id_fkey(coop_id,doc_type,status,requires_sign,signer_ids,published_at,signatures:doc_signatures!doc_signatures_minute_id_fkey(coop_id,official_id))'),
    coopId
  ).order('updated_at', { ascending: false });
  const {data,error}=await (signal?query.abortSignal(signal):query);
  return { data: (data || []).map(({minute,...row}) => {
    const assembly=row.meeting_type==='GENERAL_ASSEMBLY';
    if (!minute || minute.coop_id!==coopId || minute.doc_type!==(assembly?'GENERAL_ASSEMBLY':'MINUTES')) return row;
    row.minute_closed=minute.status==='CLOSED';
    const required=minute.signer_ids || [];
    const signed=new Set((minute.signatures || []).filter(s=>s.coop_id===coopId && s.official_id).map(s=>s.official_id));
    // Member assemblies have no official IDs. Their publication trigger checks
    // the current revision and every assigned member before allowing publication.
    row.minute_completed=minute.status==='CLOSED' && (minute.requires_sign===false ||
      (required.length ? required.every(id=>signed.has(id)) : assembly && !!minute.published_at));
    row.minute_published_at=minute.published_at;
    return row;
  }), error };
}

async function listMeetingHistory() {
  const { coop_id: coopId } = await getRuntime();
  const { data, error } = await scope(
    supabase
      .from('minutes')
      .select('title,doc_type,created_at'),
    coopId
  )
    .order('created_at', { ascending: false })
    .limit(500);
  return { data: data || [], error };
}

async function readPackageSections(id, coopId, { section = 'full', includeAgendas = section !== 'prepare', scenarioKind, signal, includeCarryover = false, userId } = {}) {
  const query = table => scope(supabase.from(table).select('*').eq('package_id', id), coopId);
  const active = request => signal ? request.abortSignal(signal) : request;
  const materials = section === 'materials' || section === 'full';
  let documents = null;
  if (materials || section === 'scenario' || section === 'notice-draft') {
    documents = query('meeting_package_documents');
    if (section === 'materials') {
      const types=scenarioKind==='BOARD'?['MATERIALS','SCENARIO','SCENARIO_SECRETARIAT']
        :scenarioKind==='GENERAL_ASSEMBLY'?['MATERIALS','SCENARIO']:null;
      documents=types?documents.in('document_type',types):documents.eq('document_type','MATERIALS');
    }
    if (section === 'notice-draft') documents = documents.eq('document_type','MATERIALS');
    if (section === 'scenario') documents = documents.in('document_type',['SCENARIO','SCENARIO_SECRETARIAT']);
  }
  const empty = { data: null, error:null };
  const [agendaResult, documentResult, attachmentResult, outcomeResult] = await Promise.all([
    includeAgendas ? active(query('meeting_package_agendas')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })) : empty,
    documents ? active(documents.order('document_type', { ascending: true })) : empty,
    materials ? active(query('meeting_package_pdf_attachments')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })) : empty,
    materials || includeCarryover ? notHeld('state', {packageId:id,coopId,userId}, {}, null) : empty
  ]);
  const error = agendaResult.error || documentResult.error || attachmentResult.error || (materials ? outcomeResult.error : null);
  return {
    data: error ? null : {
      agendas: agendaResult.data || [],
      documents: documentResult.data || [],
      pdfAttachments: [...(attachmentResult.data || []),...(outcomeResult.data?.inheritedAttachments||[])],
      notHeld: outcomeResult.data,
      carryoverReadFailed: includeCarryover && !!outcomeResult.error
    },
    error
  };
}

async function getPackageSections(id, options) {
  const { coop_id: coopId } = await getRuntime();
  return readPackageSections(id,coopId,options);
}

// Use the same RLS-scoped records as the editor. Only fetch the saved body
// when its revision differs; a normal reprint never downloads it again.
const PRINT_FILE_FIELDS='id,package_id,coop_id,storage_path,title,original_filename,insert_after_chapter_id,file_size,page_count,sort_order,created_at,updated_at';
const PRINT_DOCUMENT_REVISION='id,version,updated_at';
async function getPrintManifest(owner,{includeInherited=false,signal}={}) {
  const {packageId,coopId,userId}=owner;
  if(!packageId||!coopId||!userId)throw Error('MEETING_PRINT_SCOPE_REQUIRED');
  const read=query=>signal?query.abortSignal(signal):query;
  const [packet,carry]=await Promise.all([
    read(scope(supabase.from('meeting_packages')
      .select(`id,coop_id,meeting_type,files:meeting_package_pdf_attachments(${PRINT_FILE_FIELDS}),material:meeting_package_documents(${PRINT_DOCUMENT_REVISION})`)
      .eq('id',packageId).eq('files.coop_id',coopId).eq('material.coop_id',coopId)
      .eq('material.document_type','MATERIALS'),coopId)
      .order('sort_order',{referencedTable:'files'})
      .order('created_at',{referencedTable:'files'}).order('id',{referencedTable:'files'}).maybeSingle()),
    includeInherited ? read(supabase.rpc('meeting_not_held',{p_action:'state',p_package:packageId,p_coop:coopId,
      p_actor:userId,p_request_key:null,p_data:{}})) : null
  ]);
  signal?.throwIfAborted();
  if(packet.error||carry?.error)throw packet.error||carry.error;
  const row=packet.data;
  if(!row||row.id!==packageId||row.coop_id!==coopId)throw Object.assign(Error('MEETING_PRINT_SCOPE_CHANGED'),{code:'42501'});
  const inherited=carry?carry.data?.inheritedAttachments:[];
  if(!Array.isArray(row.files)||!Array.isArray(row.material)||row.material.length>1||!Array.isArray(inherited)
    ||row.files.some(file=>file.coop_id!==coopId||file.package_id!==packageId)
    ||inherited.some(file=>file.coop_id!==coopId||file.inherited!==true))throw Error('MEETING_PRINT_MANIFEST_INVALID');
  const files=[...new Map([...row.files,...inherited].map(file=>[file.id,file])).values()];
  return {files,revision:row.material[0]||null,meetingType:row.meeting_type};
}

async function getPrintMaterials(owner,revision,{signal}={}) {
  const request=scope(supabase.from('meeting_package_documents').select(`${PRINT_DOCUMENT_REVISION},title,content_html`)
    .eq('package_id',owner.packageId).eq('document_type','MATERIALS').eq('id',revision.id)
    .eq('version',revision.version).eq('updated_at',revision.updated_at),owner.coopId).maybeSingle();
  const {data,error}=await (signal?request.abortSignal(signal):request);
  signal?.throwIfAborted();
  if(error||!data)throw error||Error('MEETING_PRINT_MATERIAL_CHANGED');
  return data;
}

async function getMaterialEditBasis(owner,{signal}={}) {
  const request=supabase.rpc('meeting_material_edit_basis',{
    p_package:owner.packageId,p_actor:owner.userId,p_coop:owner.coopId
  });
  const {data,error}=await (signal?request.abortSignal(signal):request);
  signal?.throwIfAborted();
  if(error)throw error;
  if(!Array.isArray(data?.files)||!/^[0-9a-f]{32}$/.test(data.pdf_revision||'')
    ||!/^[0-9a-f]{32}$/.test(data.material_revision||'')
    ||data.files.some(file=>file.coop_id!==owner.coopId||!file.id||(file.inherited!==true&&file.package_id!==owner.packageId)))
    throw Error('MEETING_PDF_EDIT_BASIS_INVALID');
  return data;
}

async function getPackage(id, options = {}) {
  const { coop_id: coopId } = await getRuntime();
  const [pack, lock, sections] = await Promise.all([
    scope(supabase.from('meeting_packages').select(options.scenarioKind==='BOARD'&&['prepare','agenda'].includes(options.section)
      ?'*,queue_minute:minutes!meeting_packages_published_minute_id_fkey(status,meeting_outcome)':'*').eq('id', id), coopId).maybeSingle(),
    getAgendaState(id),
    readPackageSections(id,coopId,options)
  ]);
  if(pack.data&&Object.hasOwn(pack.data,'queue_minute')){
    const minute=pack.data.queue_minute;
    pack.data.minute_closed=minute?.status==='CLOSED'&&minute.meeting_outcome!=='NOT_HELD';
    delete pack.data.queue_minute;
  }
  const lockDenied=[lock.error?.code,lock.error?.status].some(value=>['401','403','42501','PT401','PT403','PGRST301','PGRST302'].includes(String(value)));
  const error = pack.error || ((!options.recoverAgendaLock || lockDenied) ? lock.error : null) || sections.error;
  return { data:error ? null : {...sections.data,package:pack.data||null,agendaLock:lock.error ? null : lock.data},error };
}

const pdfFingerprints=new WeakMap();
async function pdfAttachmentFingerprint(file){
  let result=pdfFingerprints.get(file);
  if(!result){
    result=file.arrayBuffer().then(bytes=>crypto.subtle.digest('SHA-256',bytes))
      .then(hash=>Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''));
    pdfFingerprints.set(file,result);
    result.catch(()=>pdfFingerprints.delete(file));
  }
  const sha256=await result;
  return {sha256,inputKey:JSON.stringify([file.name,file.size,sha256])};
}
async function recoverPdfAttachment(packageId,file,anchor,current){
  const target=packageId+':'+anchor;
  if(!await writes.hasPending('pdf_add',target)||!current())return null;
  const {inputKey}=await pdfAttachmentFingerprint(file);
  return writes.recover('pdf_add',target,{inputKey,current});
}
async function uploadPdfAttachment(packageId, file, payload, current) {
  const runtime = await getRuntime();
  const session = await supabase.auth.getSession();
  const userId = session.data?.session?.user?.id || null;
  if (!userId) return { data: null, error: new Error('로그인이 필요합니다.') };
  if (!(file instanceof File) || (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name || ''))) {
    return { data: null, error: new Error('PDF 파일만 첨부할 수 있습니다.') };
  }
  if (file.size < 1 || file.size > 20 * 1024 * 1024) {
    return { data: null, error: new Error('PDF 파일은 20MB 이하만 첨부할 수 있습니다.') };
  }
  const {sha256,inputKey}=await pdfAttachmentFingerprint(file);
  return writes.execute('pdf_add',packageId,{...payload,original_filename:file.name,file_size:file.size,sha256},{
    target:packageId+':'+payload.insert_after_chapter_id,
    retainSuccess:true,inputKey,
    current,
    before:async entry=>{
      pdfFiles.set(entry.key,file); // Exact original File is retained across retries.
      const path=`${runtime.coop_id}/${packageId}/${entry.key}.pdf`;
      const uploaded=await supabase.storage.from(MEETING_PACKAGE_FILE_BUCKET).upload(path,pdfFiles.get(entry.key),{
        contentType:'application/pdf',cacheControl:'3600',upsert:false});
      if(uploaded.error && String(uploaded.error.statusCode)!=='409' && !/already exists|duplicate/i.test(uploaded.error.message||''))throw uploaded.error;
      // Even a lost upload reply is never compensated by deleting a possibly referenced object.
    },after:async(_,entry)=>{pdfFiles.delete(entry.key);}
  });
}
async function acknowledgePdfAttachment(packageId,anchor,id) {
  await writes.acknowledge('pdf_add',packageId+':'+anchor,id);
}

async function deletePdfAttachment(id) {
  const who=await writeOwner(), coopId=who.coopId, key=JSON.stringify([who.userId,coopId,id]);
  const lookup = pdfDeletions.has(key)?{data:pdfDeletions.get(key)}:await scope(
    supabase.from('meeting_package_pdf_attachments').select('id,package_id,storage_path,title,original_filename,insert_after_chapter_id').eq('id', id),coopId).maybeSingle();
  if (lookup.error || !lookup.data) return { data: null, error: lookup.error || new Error('첨부 PDF를 찾을 수 없습니다.') };
  pdfDeletions.set(key,lookup.data);
  // Remove the reference atomically before touching the object. An interrupted
  // cleanup leaves an unreferenced private file, never a missing referenced PDF.
  const result=await writes.execute('pdf_delete',lookup.data.package_id,{id},{target:id,after:async result=>{
    // Assembly copies point to an immutable object owned by the board.
    if(!result.storage_path?.startsWith(coopId+'/'+lookup.data.package_id+'/'))return;
    const removed=await supabase.storage.from(MEETING_PACKAGE_FILE_BUCKET).remove([result.storage_path]);
    if(removed.error)throw Object.assign(new Error('목록에서는 제외했습니다. 파일 정리는 같은 버튼으로 다시 확인해 주세요.'),{code:'MEETING_WRITE_UNKNOWN'});
  }});
  if(!result.error)pdfDeletions.delete(key);
  return result;
}
function pendingPdfCleanups(owner) {
  return [...pdfDeletions.entries()].filter(([key,row])=>{
    const [user,coop]=JSON.parse(key);return user===owner.userId&&coop===owner.coopId&&row.package_id===owner.packageId;
  }).map(([,row])=>({...row,cleanup_pending:true}));
}

export function meetingPdfAccessDenied(error) {
  return [error,error?.error,error?.cause,error?.originalError].some(reason=>{
    if(!reason)return false;
    const status=Number(reason.statusCode??reason.status);
    const code=String(reason.code??'');
    const message=String(typeof reason==='string'?reason:reason.message??'');
    return status===401||status===403||/^(401|403|42501|access_?denied|unauthorized|forbidden)$/i.test(code)
      || /^\s*(401|403|42501|access[ _]?denied|unauthorized|forbidden|permission denied|insufficient privilege)\b/i.test(message)
      || /violates row.level security/i.test(message);
  });
}

function pdfSigningBucket(signal) {
  signal?.throwIfAborted();
  const bucket=supabase.storage.from(MEETING_PACKAGE_FILE_BUCKET);
  // In the pinned SDK signing options do not accept a signal. from() creates a
  // fresh bucket API; bind only its existing authenticated fetch to this read.
  if(signal&&typeof bucket.fetch==='function'){
    const authenticatedFetch=bucket.fetch.bind(bucket);
    bucket.fetch=(resource,options)=>{
      signal.throwIfAborted();return authenticatedFetch(resource,{...options,signal});
    };
  }
  return bucket;
}

async function createPdfAttachmentSignedUrl(storagePath, expiresIn = 1800, {signal}={}) {
  const result=await pdfSigningBucket(signal).createSignedUrl(storagePath,expiresIn);
  signal?.throwIfAborted();
  return result;
}

async function createPdfAttachmentSignedUrls(storagePaths, expiresIn = 1800, {signal}={}) {
  const paths=[...new Set((storagePaths||[]).filter(path=>typeof path==='string'&&path.length))];
  const data=new Map();
  signal?.throwIfAborted();
  if(!paths.length)return {data,remaining:[],error:null};
  const bucket=pdfSigningBucket(signal);
  if(typeof bucket.createSignedUrls==='function'){
    let result;
    try {result=await bucket.createSignedUrls(paths,expiresIn);}
    catch(error){signal?.throwIfAborted();result={error};}
    signal?.throwIfAborted();
    const error=result?.error;
    if(meetingPdfAccessDenied(error))return {data,remaining:[],error};
    // Do not turn a timed-out/overloaded batch into a burst of individual calls.
    if(error&&![404,405,501].includes(Number(error.statusCode??error.status))
      && !/^(?:not implemented|method not allowed|(?:batch|multiple) sign(?:ing)? (?:not supported|unavailable))\b/i.test(String(error.message||'')))return {data,remaining:[],error};
    if(Array.isArray(result?.data)){
      const requested=new Set(paths);
      for(const row of result.data){
        if(!requested.has(row?.path))continue;
        if(meetingPdfAccessDenied(row.error)||meetingPdfAccessDenied(row))return {data:new Map(),remaining:[],error:row.error||row};
        if(!row.error&&row.signedUrl)data.set(row.path,row.signedUrl);
      }
    }
  }
  // The print workers handle each missing URL with its own deadline. A slow
  // fallback never prevents the already signed PDFs from starting to download.
  return {data,remaining:paths.filter(path=>!data.has(path)),error:null};
}

async function createPackage(payload,current) {
  const runtime = await getRuntime();
  const session = await supabase.auth.getSession();
  const userId = session.data?.session?.user?.id || null;
  if (!userId) return { data: null, error: new Error('로그인이 필요합니다.') };
  return writes.execute('create',null,payload,{target:payload.meeting_type+':'+(payload.assembly_kind||''),retainSuccess:true,current});
}
async function acknowledgePackageCreation(payload,id) {
  await writes.acknowledge('create',payload.meeting_type+':'+(payload.assembly_kind||''),id);
}

async function updatePackage(id, payload) {
  const runtime = await getRuntime();
  const session = await supabase.auth.getSession();
  const userId = session.data?.session?.user?.id || null;
  if (!userId) return { data: null, error: new Error('로그인이 필요합니다.') };
  return await scope(
    supabase
      .from('meeting_packages')
      .update(withCoop({ ...payload, updated_by: userId }, runtime.coop_id))
      .eq('id', id),
    runtime.coop_id
  ).select('*').single();
}

async function deletePackage(id) {
  const lock = await getAgendaState(id);
  if (lock.error || lock.data?.locked) return { data:null, error:lock.error || new Error('소집 공문 결재가 완료되어 안건과 회의 준비 자료를 삭제할 수 없습니다.') };
  const { coop_id: coopId } = await getRuntime();
  const attachments = await scope(
    supabase.from('meeting_package_pdf_attachments').select('storage_path').eq('package_id', id),
    coopId
  );
  if (attachments.error) return { data: null, error: attachments.error };
  const paths = (attachments.data || []).map(row => row.storage_path).filter(path=>path?.startsWith(coopId+'/'+id+'/'));
  const requestKey=crypto.randomUUID();
  const claimed=await supabase.rpc('prepare_meeting_package_delete',{p_package_id:id,p_request_key:requestKey,p_release:false});
  if (claimed.error) return {data:null,error:claimed.error};
  try {
    if (paths.length) {
      const removed = await supabase.storage.from(MEETING_PACKAGE_FILE_BUCKET).remove(paths);
      if (removed.error) return { data: null, error: removed.error };
    }
    return await scope(supabase.from('meeting_packages').delete().eq('id', id), coopId).select('id').single();
  } finally {
    try { await supabase.rpc('prepare_meeting_package_delete',{p_package_id:id,p_request_key:requestKey,p_release:true}); }
    catch (_) { /* A cleanup timeout must not turn a verified parent delete into a failed delete. */ }
  }
}

async function saveAgendas(packageId, agendas) {
  const { coop_id: coopId } = await getRuntime();
  const safeRows = (Array.isArray(agendas) ? agendas : []).map((row, index) => ({
    ...(row.id ? { id: row.id } : {}),
    package_id: packageId,
    coop_id: coopId,
    agenda_kind: row.agenda_kind,
    ...(row.previous_board_source && row.agenda_kind==='REPORT' ? {previous_board_source:row.previous_board_source} : {}),
    title: row.title,
    summary: row.summary || null,
    background: row.background || null,
    proposal_text: row.proposal_text || null,
    office_report: row.office_report || null,
    scenario_notes: row.scenario_notes || null,
    decision_draft: row.decision_draft || null,
    decision_result: row.decision_result || null,
    discussion_notes: row.discussion_notes || null,
    document_notes: row.document_notes || null,
    private_notes: row.private_notes || null,
    requires_article_comparison: row.requires_article_comparison === true,
    ...(Object.hasOwn(row,'is_confidential') ? {
      is_confidential: row.is_confidential === true,
      public_title: row.public_title || null,
      confidential_reason_code: row.confidential_reason_code || null,
      confidential_reason_detail: row.confidential_reason_detail || null
    } : {}),
    sort_order: index
  }));

  return await supabase.rpc('save_meeting_package_agendas', { p_package_id:packageId, p_rows:safeRows });
}

async function getAgendaState(id) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      supabase.rpc('get_meeting_agenda_state', {p_package_id:id}).abortSignal(controller.signal),
      new Promise(resolve => { timer=setTimeout(() => {controller.abort();resolve({data:null,error:new Error('안건 잠금 상태 조회가 지연되었습니다. 다시 확인해 주세요.')});},12000); })
    ]);
  } finally { clearTimeout(timer); }
}

async function notHeld(action, owner, payload = {}, requestKey = null) {
  const actor=owner.userId||(await supabase.auth.getSession()).data?.session?.user?.id;
  if(!actor||!owner.coopId||!owner.packageId)return {data:null,error:new Error('현재 조합과 회의를 다시 확인해 주세요.')};
  const controller=new AbortController();let timer;
  try{return await Promise.race([
    supabase.rpc('meeting_not_held',{p_action:action,p_package:owner.packageId,p_data:payload,p_request_key:requestKey,p_actor:actor,p_coop:owner.coopId}).abortSignal(controller.signal),
    new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({data:null,error:new Error('MEETING_OUTCOME_RESULT_UNKNOWN')});},15000);})
  ]);}finally{clearTimeout(timer);}
}

async function saveDocument(packageId, documentType, payload, owner) {
  if(!owner || owner.packageId!==packageId)return {data:null,error:new Error('편집 대상을 다시 확인해 주세요.')};
  const result=await documentEdits.save(owner,[{document_type:documentType,...payload}]);
  return {...result,documents:result.data,data:result.data?.[0]||null};
}

async function saveDocuments(packageId, documents, owner) {
  if(!owner || owner.packageId!==packageId)return {data:null,error:new Error('편집 대상을 다시 확인해 주세요.')};
  if ((!Array.isArray(documents) || !documents.length) && !documentEdits.hasPending(owner)) return { data: [], error: null };
  return documentEdits.save(owner,documents);
}

async function createMinuteFromPackage(packageId, payload) {
  const { data, error } = await supabase
    .rpc('publish_meeting_package_minute', {
      p_package_id: packageId,
      p_title: payload.title,
      p_content: payload.content
    })
    .single();
  return { data: data || null, error };
}

async function getAssemblySources(packageId) {
  const { data, error } = await supabase.rpc('get_meeting_package_assembly_sources', {
    p_package_id: packageId
  });
  return { data: data || null, error };
}

async function prepareAuditReport(packageId, payload,current) {
  return writes.execute('audit',packageId,payload,{current});
}

async function listAuditChangeRequests(packageId) {
  const { data, error } = await supabase.rpc('list_meeting_audit_change_requests', {
    p_package_id: packageId
  });
  return { data: data || [], error };
}

async function recordAuditChangeRequest(packageId, payload,current) {
  return writes.execute('audit_change',packageId,payload,{current});
}

export const MeetingPackageService = {
  notHeld,
  documentEdits,
  getAgendaState,
  getRuntime,
  acceptVerifiedRuntime,
  listPackages,
  listMeetingHistory,
  getPackage,
  getPackageSections,
  getPrintManifest,
  getPrintMaterials,
  getMaterialEditBasis,
  createPackage,
  acknowledgePackageCreation,
  updatePackage,
  deletePackage,
  saveAgendas,
  saveDocument,
  saveDocuments,
  createMinuteFromPackage,
  getAssemblySources,
  prepareAuditReport,
  listAuditChangeRequests,
  recordAuditChangeRequest,
  uploadPdfAttachment,
  recoverPdfAttachment,
  acknowledgePdfAttachment,
  deletePdfAttachment,
  pendingPdfCleanups,
  createPdfAttachmentSignedUrl,
  createPdfAttachmentSignedUrls
};
