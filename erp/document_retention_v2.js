/* Retention review v1.3.6. Reconcile completed approvals on an individual review read. */
(()=>{'use strict';
const $=id=>document.getElementById(id),R=window.CoopRetentionRules;
const client=window.supabase.createClient('https://ifdqlwxgqgsvnawmhlfc.supabase.co','sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',{global:{headers:{'x-erp-host':window.CoopRouteGuard?.getErpRuntimeHost(location)||location.hostname}}});
let owner='',epoch=0,dialogEpoch=0,closing=null,rows=[],after='',more=false,pending=null,active=null,booting=null,bootWanted=false,bootEpoch=-1,authSubject=null,authEvent=0,accessReady=false,accessFailure=null,accessChecking=false,accessRevision=0;
const drafts=new Map(),modal=bootstrap.Modal.getOrCreateInstance($('retentionModal'));
const sourceReads=new Map(),accessKinds=new Set();let sourceEpoch=0,sourceBusy=false;
const canManage=kind=>accessReady&&accessKinds.has(kind);
const editorAccess=draft=>draft?.owner===owner&&draft.kind===$('retentionKind').value&&canManage(draft.kind);
const effectiveRules=row=>row.rules||row.automatic_rules||[];
const completed=draft=>draft.kind!=='approval'||['완료','실물결재완료'].includes(draft.row.document_status);
let draftSignature='',listReady=false,listFailed=false,resumeRead=null,expanded=false;
function resetList(){
 rows=[];after='';more=false;listReady=false;listFailed=false;resumeRead=null;expanded=false;render();
}
function showCount(){status(rows.length.toLocaleString('ko-KR')+'건 불러옴'+(more?' · 더 보기로 이어서 확인해 주세요.':''));}
function syncReviewRow(kind,row){
 if(!listReady||kind!==$('retentionKind').value||!canManage(kind))return;
 const i=rows.findIndex(item=>item.document_id===row.document_id);
 if(kind==='approval'&&!completed({kind,row})){
  if(i<0||!row.document_status)return;
  rows.splice(i,1);
 }else if(i>=0)rows[i]=row;
 else if(kind==='approval'&&(!more||row.document_id<=after)){
  // Keep the server page boundary even when the last visible approval is withdrawn.
  const next=rows.findIndex(item=>item.document_id>row.document_id);
  rows.splice(next<0?rows.length:next,0,row);
 }else return;
 render();
 if(!listFailed&&!pending)showCount();
}
// A write may complete while this tab is hidden or the workspace is rechecking
// access. Merge only confirmed newer revisions of the same source and owner.
function reconcileReviews(){
 const kind=$('retentionKind').value;
 if(!owner||!canManage(kind))return false;
 let changed=false;
 rows=rows.map(row=>{
  const draft=drafts.get(key(kind,row.document_id));
  if(!draft?.saved||draft.row.source_token!==row.source_token||
    !(Number(draft.row.revision)>Number(row.revision??0)))return row;
  changed=true;
  if(active===draft&&$('retentionModal').classList.contains('show'))reviewHeading(draft.row);
  return draft.row;
 });
 return changed;
}
function resumeList(allowHidden=false){
 if(reconcileReviews())render();
 if(resumeRead!==null)return load(resumeRead,allowHidden);
 if(listFailed){status('목록을 불러오지 못했습니다. 다시 확인해 주세요.');return;}
 // Do not replace an expanded list or an open review with the first page.
 if(listReady&&(expanded||rows.length>50||$('retentionModal').classList.contains('show'))){
   showCount();
   return;
 }
 return load(true,allowHidden);
}
const key=(kind,id)=>JSON.stringify([owner,kind,id]);
const status=text=>$('retentionStatus').textContent=text;
function form(){return {rules:Array.from($('retentionRuleFields').children).map(node=>({policy:node.querySelector('select').value,basis_date:node.querySelector('select').value==='permanent'?null:node.querySelector('input').value||null})),hold_reason:$('retentionHold').value.trim(),review_decision:$('retentionDecision').value};}
function snapshot(value){return JSON.stringify({rules:value.rules||[],hold_reason:value.hold_reason||'',review_decision:value.review_decision||'pending'});}
function capture(){if(active&&active.owner===owner){active.value=form();$('retentionReviewStatus').textContent=!editorAccess(active)?accessChecking?'문서 관리 권한을 확인하고 있습니다…':accessFailure?'권한을 확인하지 못했습니다. 권한 다시 확인을 눌러 주세요.':'현재 이 문서를 검토할 권한이 없습니다.':active.unknown?'저장 결과 확인이 필요합니다.':active.needsRecheck?'최신 문서를 확인한 뒤 이어서 검토해 주세요.':!completed(active)?'현재는 결재 완료 문서가 아닙니다. 작성한 내용은 유지됩니다.':snapshot(active.value)!==active.baseline?'작성 중 · 아직 저장하지 않음':'';}renderDrafts();}
function renderDrafts(){const items=Array.from(drafts.values()).filter(d=>!$('retentionKind').disabled&&!$('retentionKind').selectedOptions[0]?.disabled&&d.owner===owner&&d.kind===$('retentionKind').value&&(d.pending||d.unknown||snapshot(d.value)!==d.baseline));const signature=JSON.stringify([owner,$('retentionKind').value,items.map(d=>[d.row.document_id,d.row.title])]);for(const button of $('retentionDraftList').querySelectorAll('button'))button.disabled=!canManage($('retentionKind').value);if(signature===draftSignature)return;draftSignature=signature;const panel=$('retentionDrafts'),list=$('retentionDraftList');panel.hidden=!items.length;list.replaceChildren();for(const draft of items){const button=document.createElement('button');button.type='button';button.className='btn btn-outline-secondary text-start';button.dataset.retentionDraft=draft.row.document_id;button.disabled=!canManage(draft.kind);button.textContent=draft.row.title||'제목 없음';button.addEventListener('click',()=>open(draft.row,button,false,true));list.append(button);}}
function syncButtons(){if(!active)return;const busy=!!active.pending,allowed=editorAccess(active);$('retentionSave').disabled=!allowed||busy||!!active.unknown||!!active.needsRecheck||!completed(active);$('retentionLatest').textContent=allowed?'최신 문서 확인':'권한 다시 확인';$('retentionLatest').disabled=busy||accessChecking||(allowed&&!!active.unknown);$('retentionResult').hidden=!active.unknown;$('retentionResult').disabled=!allowed||busy;$('retentionDocumentOpen').disabled=!allowed||sourceBusy;}
function safeMessage(error){return error?.message==='RETENTION_LEGAL_BASIS_REQUIRED'?'관리기간 외에 적용되는 법정 보존 기준을 확인해 주세요.':error?.code==='PT409'?'문서 또는 검토 내용이 변경되었습니다. 다시 확인해 주세요.':error?.code==='42501'?'현재 문서 관리 권한을 다시 확인해 주세요.':'처리 결과를 확인하지 못했습니다. 다시 확인해 주세요.';}
function current(context){return context.owner===owner&&context.epoch===epoch&&(context.access===undefined||context.access===accessRevision)&&(!context.kind||canManage(context.kind))&&!document.hidden&&(context.allowHidden||!window.frameElement?.hidden);}
function modalCurrent(draft,context){return current(context)&&editorAccess(draft)&&active===draft&&context.dialog===dialogEpoch&&$('retentionModal').classList.contains('show');}
function denied(error,context){
 if(!['42501','401','403','PT401','PT403'].includes(String(error?.code||error?.status)))return false;
 if(context.owner!==owner||context.epoch!==epoch||context.access!==accessRevision)return true;
 const kind=context.kind||$('retentionKind').value;
 capture();modal.hide();stop();
 for(const [id,draft] of drafts)if(draft.kind===kind)drafts.delete(id);
 active=null;closing=null;sourceReads.clear();
 accessReady=false;accessKinds.clear();accessFailure=error;accessRevision++;
 $('retentionKind').disabled=true;
 for(const id of ['retentionRuleFields','retentionDocumentTitle','retentionReviewHint','retentionAutomaticHint','retentionReviewStatus'])$(id).replaceChildren();
 $('retentionHold').value='';$('retentionSearch').value='';
 resetList();status('문서 관리 권한을 확인하지 못했습니다. 다시 확인해 주세요.');
 return true;
}
function stop(){epoch++;clearSource();if(pending){resumeRead=pending.reset;pending.controller.abort();pending.release?.({cancelled:true});pending=null;} $('retentionMore').disabled=false;}
async function read(name,args,context){const controller=context.controller||new AbortController();let timer;try{
 const result=await Promise.race([client.rpc(name,args).abortSignal(controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('READ_TIMEOUT'));controller.abort();},15000);})]);
 if(result.error)throw result.error;return result.data;
}finally{clearTimeout(timer);}}
async function boot(refresh=true){if(booting){if(bootEpoch!==epoch)bootWanted=true;return booting;}accessReady=false;accessFailure=null;accessChecking=true;accessRevision++;if(sourceBusy)clearSource();if(pending){pending.controller.abort();pending.release?.({cancelled:true});pending=null;}$('retentionMore').disabled=true;syncButtons();capture();const generation=epoch;bootEpoch=generation;booting=(async()=>{if(refresh)status('조회 권한을 확인하고 있습니다…');try{
 const context={controller:new AbortController()};
 const [user,runtime]=await Promise.all([Promise.race([client.auth.getUser(),new Promise((_,reject)=>setTimeout(()=>reject(Error('AUTH_TIMEOUT')),15000))]),read('get_my_erp_runtime',{},context)]);
 if(generation!==epoch)return;if(authSubject!==null&&authSubject!==user.data?.user?.id)throw Error('AUTH_CHANGED');
 if(user.error||!user.data?.user||!runtime?.coop_id||runtime.is_active===false)throw Error('AUTH_REQUIRED');
 const next=JSON.stringify([user.data.user.id,runtime.coop_id]);
 if(next!==owner){capture();modal.hide();active=null;drafts.clear();sourceReads.clear();owner=next;resetList();}
 const options=Array.from($('retentionKind').options),allowed=await Promise.all(options.map(o=>read('erp_retention_can_manage',{p_kind:o.value},context)));
 if(generation!==epoch)return;if(authSubject!==null&&authSubject!==user.data.user.id)throw Error('AUTH_CHANGED');
 accessKinds.clear();options.forEach((option,i)=>{option.disabled=allowed[i]!==true;if(allowed[i]===true)accessKinds.add(option.value);});accessReady=true;
 if(active?.owner===owner&&!canManage(active.kind)){capture();clearSource();modal.hide();}
 const selected=$('retentionKind').selectedOptions[0];if(!selected||selected.disabled){$('retentionKind').value=options.find((o,i)=>allowed[i]===true)?.value||'';resetList();}
 $('retentionKind').disabled=!allowed.some(Boolean);
 renderDrafts();if($('retentionKind').disabled){status('이 화면을 이용할 문서 관리 권한이 없습니다.');return;}
 window.ErpWorkspaceResume?.register({ownsReadRequests:true,refreshWhenDirty:()=>true,authorize:authorizeWorkspace,refresh:()=>resumeList(true),busy:()=>Array.from(drafts.values()).some(d=>d.owner===owner&&d.pending)});
 if(refresh==='resume')await resumeList();
 else if(refresh)await load(true);
 }catch(error){if(generation===epoch){accessFailure=error;clearSource();status('문서 관리 권한을 확인하지 못했습니다. 다시 확인해 주세요.');}}finally{booting=null;bootEpoch=-1;accessChecking=false;if(!pending)$('retentionMore').disabled=!accessReady;syncButtons();capture();if(bootWanted){bootWanted=false;setTimeout(resumeVisible,0);}}})();return booting;}
const titleKey=value=>String(value||'').normalize('NFC').toLocaleLowerCase();
function render(){const body=$('retentionRows');body.replaceChildren();const search=titleKey($('retentionSearch').value.trim()),filter=$('retentionFilter').value;
 const visible=rows.filter(row=>{const value=R.evaluate(row);return (!search||titleKey(row.title||'제목 없음').includes(search))&&(filter==='all'||value.state===filter);});
 for(const row of visible){const state=R.evaluate(row),tr=document.createElement('tr'),name=document.createElement('td'),link=document.createElement('button'),meta=document.createElement('small');link.type='button';link.className='btn btn-link text-start p-0 retention-title';link.dataset.retentionSource=row.document_id;link.textContent=row.title||'제목 없음';link.addEventListener('click',()=>open(row,link,true));meta.className='d-block text-muted';meta.textContent=(row.document_type||'')+(row.has_attachment?' · 첨부 있음':'');name.append(link,meta);tr.append(name);
 const texts=[effectiveRules(row).map(rule=>R.policies[rule.policy]?.name||'기준 확인').join('\n')+(row.automatic_current?'\n자동 기준':''),state.until||'확인 필요',state.label];
 for(const text of texts){const td=document.createElement('td');td.textContent=text||'미설정';td.style.whiteSpace='pre-line';tr.append(td);}const td=document.createElement('td'),button=document.createElement('button');button.type='button';button.dataset.retentionDocument=row.document_id;button.className='btn btn-outline-primary btn-sm';button.textContent='보존·파기 검토';button.addEventListener('click',()=>open(row,button));td.append(button);tr.append(td);body.append(tr);}
 if(listReady&&!visible.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.textContent=rows.length?'현재 불러온 문서 중 조건에 맞는 문서가 없습니다.':$('retentionKind').value==='approval'?'결재 완료·실물결재 완료 문서가 없습니다.':'표시할 문서가 없습니다.';tr.append(td);body.append(tr);}
 $('retentionMore').hidden=!more;renderDrafts();
}
async function authorizeWorkspace(runtime){const expected=owner,kind=$('retentionKind').value;capture();stop();if(booting)await booting;if(!expected||owner!==expected)return false;await boot(false);if(accessFailure)throw Error('RETENTION_ACCESS_UNAVAILABLE');if(owner!==expected||JSON.parse(owner)[1]!==runtime.coop_id)return false;if(!canManage(kind)){$('retentionKind').value=kind;renderDrafts();throw Error('RETENTION_KIND_ACCESS_DENIED');}return $('retentionKind').value===kind;}
function load(reset=true,allowHidden=false){if(!owner)return boot();if(pending)return pending.promise;const context={owner,epoch,access:accessRevision,kind:$('retentionKind').value,reset,allowHidden,controller:new AbortController(),release:null,promise:null};if(!context.kind||!canManage(context.kind))return Promise.resolve();pending=context;resumeRead=null;listFailed=false;status('문서를 불러오는 중입니다…');$('retentionMore').disabled=true;
 context.promise=(async()=>{try{const data=await Promise.race([Promise.all([read('erp_retention_completed_list',{p_kind:context.kind,p_after:reset?'':after,p_limit:51},context),read('erp_retention_completed_context',{p_kind:context.kind,p_after:reset?'':after,p_limit:51},context)]),new Promise(resolve=>{context.release=resolve;})]);
 if(!current(context)||data?.cancelled||context.kind!==$('retentionKind').value)return;
 const [list,catalog]=data;if(!Array.isArray(list)||!catalog||typeof catalog!=='object')throw Error('INVALID_LIST');const chunk=list.slice(0,50).map(row=>R.automatic(context.kind,row,catalog.dates?.[row.document_id],catalog.templates?.[row.document_type]));rows=reset?chunk:rows.concat(chunk.filter(d=>!rows.some(r=>r.document_id===d.document_id)));after=rows.at(-1)?.document_id||'';more=list.length>50;expanded=!reset;listReady=true;reconcileReviews();render();showCount();
 }catch(error){
  if(current(context)){
   context.controller.abort();
   if(!denied(error,context)){
    listFailed=true;status('목록을 불러오지 못했습니다. 다시 확인해 주세요.');
   }
  }
 }finally{if(pending===context){pending=null;$('retentionMore').disabled=false;}}})();return context.promise;}
function ruleField(value={policy:'tax5',basis_date:null}){const node=document.createElement('div');node.className='retention-rule';
 const label=document.createElement('label');label.textContent='보존 기준';const select=document.createElement('select');select.className='form-select';for(const [key,p]of Object.entries(R.policies)){const option=document.createElement('option');option.value=key;option.textContent=p.name;select.append(option);}select.value=value.policy;label.append(select);
 const baseLabel=document.createElement('label');baseLabel.textContent='기산일';const input=document.createElement('input');input.type='date';input.className='form-control';input.value=value.basis_date||'';input.min='1900-01-01';input.max='2200-12-31';baseLabel.append(input);
 const remove=document.createElement('button');remove.type='button';remove.className='btn btn-outline-secondary';remove.textContent='기준 빼기';remove.addEventListener('click',()=>{node.remove();capture();$('retentionAddRule').focus({preventScroll:true});});
 const help=document.createElement('small');help.className='text-muted';function update(){const p=R.policies[select.value];input.disabled=p.years===null;help.textContent=p.basis+' · '+p.law;}select.addEventListener('change',update);node.append(label,baseLabel,remove,help);$('retentionRuleFields').append(node);update();}
function reviewHeading(row){
 $('retentionDocumentTitle').textContent=row.title||'제목 없음';$('retentionReviewHint').textContent=row.source_confirmed?'현재 저장된 보존 기준입니다.':'이 문서의 보존 기준과 기산일을 확인해 주세요.';
 $('retentionAutomaticHint').textContent=(row.automatic_reason?(row.automatic_reason+' · '+(effectiveRules(row).some(r=>r.policy!=='permanent'&&!r.basis_date)?'기산일 확인이 필요합니다.':'이 문서의 기준일로 계산합니다.')):'')+(row.management_floor?' 세무 관리 기준일 '+row.management_floor+'부터 5년과 법정·기존 기준 중 더 늦은 기한을 적용합니다.':'');
}
function fillReview(value){
 $('retentionRuleFields').replaceChildren();value.rules.forEach(ruleField);$('retentionHold').value=value.hold_reason;$('retentionDecision').value=value.review_decision;
}
function open(row,trigger,showSource=false,recheck=false){if(!owner||!canManage($('retentionKind').value)||$('retentionKind').disabled||$('retentionKind').selectedOptions[0]?.disabled)return;capture();clearSource();dialogEpoch++;const kind=$('retentionKind').value,k=key(kind,row.document_id);let draft=drafts.get(k);
 if(!draft||(!recheck&&!draft.pending&&!draft.unknown&&snapshot(draft.value)===draft.baseline)){draft={owner,kind,row,value:{rules:effectiveRules(row),hold_reason:row.hold_reason||'',review_decision:row.review_decision||'pending'},unknown:null};draft.baseline=snapshot(draft.value);drafts.set(k,draft);}else if(row.source_token!==draft.row.source_token||row.revision!==draft.row.revision)recheck=true;active=draft;draft.trigger=trigger;draft.needsRecheck=!!draft.needsRecheck||recheck;
 reviewHeading(row);fillReview(draft.value);sync();modal.show();if(showSource){const context={owner,epoch,access:accessRevision,dialog:dialogEpoch},start=()=>{if(modalCurrent(draft,context))void viewSource();};if($('retentionModal').classList.contains('show'))start();else $('retentionModal').addEventListener('shown.bs.modal',start,{once:true});}}
function clearSource(){sourceEpoch++;sourceBusy=false;$('retentionSourcePanel').hidden=true;$('retentionSourceStatus').textContent='';window.CoopRetentionPreview.clear($('retentionSourceFrame'));$('retentionSourceFrame').hidden=true;$('retentionSourceOriginal').hidden=true;$('retentionSourceOriginal').removeAttribute('href');syncButtons();}
async function viewSource(){const draft=active;if(!editorAccess(draft)||!$('retentionModal').classList.contains('show')||document.hidden||window.frameElement?.hidden)return;const context={owner,epoch,access:accessRevision,dialog:dialogEpoch},generation=++sourceEpoch;sourceBusy=true;
 $('retentionSourcePanel').hidden=false;window.CoopRetentionPreview.clear($('retentionSourceFrame'));$('retentionSourceFrame').hidden=true;$('retentionSourceStatus').textContent='문서 본문을 불러오고 있습니다…';$('retentionDocumentOpen').disabled=true;
 const original=$('retentionSourceOriginal'),url=draft.kind==='approval'?'/erp/approval?doc='+encodeURIComponent(draft.row.document_id):draft.kind==='minutes'?window.CoopRoutes.document({kind:'minute',id:draft.row.document_id}):'';original.hidden=!url;if(url)original.href=url;
 const sourceKey=JSON.stringify([owner,draft.kind,draft.row.document_id,draft.row.source_token]);let promise=sourceReads.get(sourceKey);if(!promise){promise=read('erp_retention_document',{p_kind:draft.kind,p_document_id:draft.row.document_id,p_source_token:draft.row.source_token},{});sourceReads.set(sourceKey,promise);promise.finally(()=>{if(sourceReads.get(sourceKey)===promise)sourceReads.delete(sourceKey);}).catch(()=>{});}
 try{const doc=await promise;if(!modalCurrent(draft,context)||generation!==sourceEpoch)return;
 if(!doc||doc.document_id!==draft.row.document_id||doc.source_token!==draft.row.source_token)throw Error('SOURCE_CHANGED');
 const hasBody=window.CoopRetentionPreview.render($('retentionSourceFrame'),doc.body,parseFloat(getComputedStyle(document.documentElement).fontSize));$('retentionSourceFrame').hidden=!hasBody;
 $('retentionSourceFrame').setAttribute('aria-label',(doc.title||'문서')+' 본문');
 $('retentionSourceStatus').textContent=hasBody?doc.document_type+' · '+doc.document_status:'등록된 본문이 없습니다. 원래 문서에서 첨부를 확인해 주세요.';
 }catch(error){if(denied(error,context))return;if(modalCurrent(draft,context)&&generation===sourceEpoch)$('retentionSourceStatus').textContent=safeMessage(error);}finally{if(active===draft&&draft.owner===owner&&context.dialog===dialogEpoch&&generation===sourceEpoch){sourceBusy=false;syncButtons();}}}
function sync(){syncButtons();capture();}
async function retryAccess(draft){const button=$('retentionLatest'),context={owner,epoch,dialog:dialogEpoch},hadFocus=document.activeElement===button;let interrupted=false;
 const watch=event=>{if(event.type==='blur'||(event.type==='keydown'&&['Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End'].includes(event.key))||(event.type==='pointerdown'&&!button.contains(event.target))||(event.type==='focusin'&&event.target!==document.body&&event.target!==$('retentionModal')&&!button.contains(event.target)))interrupted=true;};
 for(const name of ['pointerdown','focusin','keydown'])document.addEventListener(name,watch,true);window.addEventListener('blur',watch);
 try{const request=boot(),revision=accessRevision;await request;const focused=document.activeElement,box=button.getBoundingClientRect();
 if(hadFocus&&!interrupted&&accessFailure&&!accessChecking&&revision===accessRevision&&current(context)&&active===draft&&context.dialog===dialogEpoch&&$('retentionModal').classList.contains('show')&&!document.querySelector('dialog[open],.modal.show:not(#retentionModal)')&&!button.disabled&&button.isConnected&&button.getClientRects().length&&box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth&&(focused===document.body||focused===$('retentionModal')||focused===button))button.focus({preventScroll:true});
 }finally{for(const name of ['pointerdown','focusin','keydown'])document.removeEventListener(name,watch,true);window.removeEventListener('blur',watch);}}
async function latest(){const draft=active;if(!draft||draft.pending||draft.owner!==owner||!$('retentionModal').classList.contains('show')||document.hidden||window.frameElement?.hidden)return;if(!editorAccess(draft)){if(!accessChecking)await retryAccess(draft);return;}if(draft.unknown)return;capture();const original=snapshot(form()),context={owner,epoch,access:accessRevision,dialog:dialogEpoch};draft.pending=true;sync();try{
 const [raw,catalog]=await Promise.all([read('erp_retention_get',{p_kind:draft.kind,p_document_id:draft.row.document_id},{}),read('erp_retention_context',{p_kind:draft.kind,p_document_id:draft.row.document_id,p_limit:1},{})]);const row=raw&&R.automatic(draft.kind,raw,catalog?.dates?.[raw.document_id],catalog?.templates?.[raw.document_type]);
 if(!modalCurrent(draft,context))return;
 if(!row||row.document_id!==draft.row.document_id||!row.source_token||(draft.kind==='approval'&&!row.document_status)){draft.needsRecheck=true;$('retentionReviewStatus').textContent='문서를 찾을 수 없거나 조회할 수 없습니다. 작성한 내용은 유지됩니다.';return;}
 // The completion status belongs to the list. Confirming whether to keep edits is independent.
 if(draft.kind==='approval')syncReviewRow(draft.kind,row);
 const changed=row.source_token!==draft.row.source_token||row.revision!==draft.row.revision;
 const untouched=original===draft.baseline&&snapshot(form())===original;
 if(changed&&!untouched){
 draft.needsRecheck=true;
 const yes=await window.CoopDialog.confirm('문서 또는 검토 내용이 변경되었습니다. 작성 중인 검토 내용을 유지하고 최신 문서를 기준으로 이어갈까요?');
 if(!yes||!modalCurrent(draft,context)||snapshot(form())!==original)return;}
 draft.row=row;draft.needsRecheck=false;clearSource();
 const next={rules:effectiveRules(row),hold_reason:row.hold_reason||'',review_decision:row.review_decision||'pending'};
 draft.baseline=snapshot(next);
 if(untouched){draft.value=next;fillReview(next);}
 reviewHeading(row);
 if(draft.kind!=='approval')syncReviewRow(draft.kind,row);
 $('retentionReviewStatus').textContent=completed(draft)?'최신 문서를 확인했습니다. 작성한 보존 기준을 확인한 뒤 저장해 주세요.':'현재는 결재 완료 문서가 아닙니다. 작성한 내용은 유지됩니다.';
 }catch(error){if(denied(error,context))return;if(modalCurrent(draft,context)){draft.needsRecheck=true;$('retentionReviewStatus').textContent=safeMessage(error);}}finally{draft.pending=false;if(active===draft&&draft.owner===owner){syncButtons();renderDrafts();}}}
async function result(){const draft=active;if(!draft?.unknown||!editorAccess(draft)||draft.pending||!$('retentionModal').classList.contains('show')||document.hidden||window.frameElement?.hidden)return;draft.pending=true;sync();const context={owner,epoch,access:accessRevision,dialog:dialogEpoch};try{
 const row=await read('erp_retention_get',{p_kind:draft.kind,p_document_id:draft.row.document_id},{});
 if(!modalCurrent(draft,context))return;
 if(row&&row.document_id===draft.row.document_id&&row.source_confirmed&&row.source_token===draft.unknown.token&&row.revision===Number(draft.unknown.expected||0)+1&&snapshot(row)===snapshot(draft.unknown.value)){
 draft.row=R.automatic(draft.kind,row,draft.row.basis_context);
 draft.baseline=snapshot(row);draft.unknown=null;
 syncReviewRow(draft.kind,draft.row);
 reviewHeading(draft.row);$('retentionReviewStatus').textContent=snapshot(form())===draft.baseline?'저장했습니다.':'저장했습니다. 추가 입력은 아직 저장되지 않았습니다.';
 }else if(row&&row.document_id===draft.row.document_id&&row.revision===(draft.unknown.expected??null)&&row.source_token===draft.unknown.token){draft.unknown=null;$('retentionReviewStatus').textContent='저장되지 않은 것을 확인했습니다. 내용을 확인한 뒤 저장해 주세요.';}
 else if(row?.document_id===draft.row.document_id&&row.source_token&&(row.source_token!==draft.unknown.token||Number(row.revision)>Number(draft.unknown.expected))){
   if(draft.kind==='approval'&&row.document_status&&!completed({kind:draft.kind,row}))syncReviewRow(draft.kind,row);
   draft.needsRecheck=true;draft.unknown=null;
   $('retentionReviewStatus').textContent='저장 결과가 현재 문서와 다릅니다. 최신 문서를 확인해 주세요.';
 }else $('retentionReviewStatus').textContent='저장 결과를 확인하지 못했습니다. 저장 결과 확인을 눌러 주세요.';
 }catch(error){if(denied(error,context))return;if(modalCurrent(draft,context))$('retentionReviewStatus').textContent=safeMessage(error);}finally{draft.pending=false;if(active===draft&&draft.owner===owner){syncButtons();renderDrafts();}}}
async function save(event){event.preventDefault();const draft=active;if(!draft||!editorAccess(draft)||draft.pending||draft.unknown||draft.needsRecheck||!completed(draft)||!$('retentionModal').classList.contains('show')||document.hidden||window.frameElement?.hidden)return;capture();const value=form();if(!value.rules.length||value.rules.some(rule=>!R.policies[rule.policy]||(rule.policy!=='permanent'&&!R.date(rule.basis_date)))){$('retentionReviewStatus').textContent='보존 기준과 기산일을 확인해 주세요.';return;}
 const verdict=R.evaluate({...draft.row,source_confirmed:true},value);if(value.review_decision==='propose_disposal'&&verdict.state!=='expired'){$('retentionReviewStatus').textContent='기한·문서 처리 상태와 별도 보존 사유를 확인해 주세요.';return;}
 draft.pending=true;draft.unknown={value:JSON.parse(JSON.stringify(value)),expected:draft.row.revision??null,token:draft.row.source_token};sync();const context={owner,epoch,access:accessRevision,kind:draft.kind,dialog:dialogEpoch};let timer,outcome=null;
 try{const result=await Promise.race([client.rpc('erp_retention_review',{p_kind:draft.kind,p_document_id:draft.row.document_id,p_source_token:draft.row.source_token,p_revision:draft.row.revision??null,p_rules:value.rules,p_hold_reason:value.hold_reason,p_decision:value.review_decision}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('RESULT_UNKNOWN')),15000);})]);
 if(result.error){if(result.error.code==='PT409')draft.needsRecheck=true;if(result.error.code==='PT409'||result.error.code==='22023'||result.error.code==='42501')draft.unknown=null;throw result.error;}
 if(!result.data?.ok)throw Error('RESULT_UNKNOWN');draft.row=R.automatic(draft.kind,{...draft.row,...value,...result.data,source_confirmed:true},draft.row.basis_context);
 if(modalCurrent(draft,context))reviewHeading(draft.row);
 draft.baseline=snapshot(value);draft.unknown=null;draft.saved=true;outcome=true;
 if(draft.owner===owner&&editorAccess(draft)&&!document.hidden&&!window.frameElement?.hidden){
 if(reconcileReviews())render();if(modalCurrent(draft,context))$('retentionReviewStatus').textContent=snapshot(form())===draft.baseline?'저장했습니다.':'저장했습니다. 추가 입력은 아직 저장되지 않았습니다.';}
 }catch(error){if(denied(error,context))return;outcome=error;if(modalCurrent(draft,context))$('retentionReviewStatus').textContent=draft.unknown?'저장 결과를 확인하지 못했습니다. 저장 결과 확인을 눌러 주세요.':safeMessage(error);}
 finally{clearTimeout(timer);draft.pending=false;if(draft.owner===owner&&active===draft){syncButtons();renderDrafts();if(!modalCurrent(draft,context)&&modalCurrent(draft,{owner,epoch,access:accessRevision,dialog:dialogEpoch})){capture();if(context.epoch===epoch&&context.dialog===dialogEpoch)$('retentionReviewStatus').textContent=draft.unknown?'저장 결과 확인이 필요합니다.':outcome===true?snapshot(form())===draft.baseline?'저장했습니다.':'저장했습니다. 추가 입력은 아직 저장되지 않았습니다.':safeMessage(outcome);}}}
}
$('retentionFilters').addEventListener('submit',event=>{event.preventDefault();if(!owner||!canManage($('retentionKind').value)||$('retentionKind').disabled)void boot();else if(!pending){stop();void load(true);}});
$('retentionSearch').addEventListener('keydown',event=>{
 if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229)event.preventDefault();
});
$('retentionKind').addEventListener('change',()=>{
 capture();modal.hide();
 // A running access check reads the final selection. Stopping it here would
 // invalidate the check while the list itself is still unable to start.
 if(!accessReady){clearSource();resetList();if(!booting)void boot();return;}
 stop();resetList();void load(true);
});
for(const id of ['retentionSearch','retentionFilter'])$(id).addEventListener('input',render);
$('retentionMore').addEventListener('click',()=>load(false));$('retentionAddRule').addEventListener('click',()=>{if($('retentionRuleFields').children.length<5){ruleField();capture();}});
$('retentionReviewForm').addEventListener('input',capture);$('retentionReviewForm').addEventListener('change',capture);$('retentionReviewForm').addEventListener('submit',save);$('retentionResult').addEventListener('click',result);$('retentionLatest').addEventListener('click',latest);
$('retentionModal').addEventListener('keydown',event=>{if(event.key!=='Tab'||document.querySelector('dialog[open]'))return;const controls=Array.from($('retentionModal').querySelectorAll('button,input,select,textarea,a[href],[tabindex]')).filter(node=>!node.disabled&&node.tabIndex>=0&&node.getClientRects().length);const first=controls[0],last=controls.at(-1);if(first&&((event.shiftKey&&document.activeElement===first)||(!event.shiftKey&&document.activeElement===last))){event.preventDefault();event.stopPropagation();(event.shiftKey?last:first).focus({preventScroll:true});}});
$('retentionDocumentOpen').addEventListener('click',()=>void viewSource());$('retentionSourceClose').addEventListener('click',()=>{const ownFocus=$('retentionSourcePanel').contains(document.activeElement);clearSource();if(ownFocus)$('retentionDocumentOpen').focus({preventScroll:true});});
$('retentionModal').addEventListener('hide.bs.modal',()=>{capture();clearSource();closing={draft:active,epoch:++dialogEpoch,page:epoch,kind:$('retentionKind').value,interrupted:false};});
$('retentionModal').addEventListener('shown.bs.modal',()=>{if(active?.owner===owner&&accessReady&&!editorAccess(active))modal.hide();});
$('retentionModal').addEventListener('hidden.bs.modal',()=>{if(!active||active.owner!==owner||closing?.draft!==active||closing.epoch!==dialogEpoch||closing.page!==epoch||closing.kind!==$('retentionKind').value||closing.interrupted||document.hidden||window.frameElement?.hidden)return;const type=active.trigger?.hasAttribute('data-retention-draft')?'retentionDraft':active.trigger?.hasAttribute('data-retention-source')?'retentionSource':'retentionDocument',selector=type==='retentionDraft'?'[data-retention-draft]':type==='retentionSource'?'[data-retention-source]':'[data-retention-document]';const trigger=active.trigger?.isConnected?active.trigger:Array.from(document.querySelectorAll(selector)).find(button=>button.dataset[type]===active.row.document_id);if(trigger&&!trigger.disabled&&trigger.getClientRects().length&&(!document.activeElement||document.activeElement===document.body||$('retentionModal').contains(document.activeElement)))trigger.focus({preventScroll:true});});
for(const name of ['pointerdown','focusin'])document.addEventListener(name,event=>{if(closing&&!$('retentionModal').contains(event.target)&&event.target!==document.body)closing.interrupted=true;},true);
window.addEventListener('blur',()=>{if(closing)closing.interrupted=true;});
$('retentionMenu').addEventListener('click',()=>{try{if(window.parent!==window&&window.parent.ErpWorkspace?.showMenu())return;}catch(_){}location.href='/erp/';});
window.addEventListener('beforeunload',event=>{capture();if(Array.from(drafts.values()).some(d=>d.owner===owner&&(d.pending||d.unknown||snapshot(d.value)!==d.baseline))){event.preventDefault();event.returnValue='';}});
function resumeVisible(){
 if(document.hidden||window.frameElement?.hidden||authSubject==='')return;
 void boot('resume');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){capture();stop();}else resumeVisible();});
client.auth.onAuthStateChange((event,session)=>{if(event!=='SIGNED_OUT'&&event!=='SIGNED_IN'&&event!=='USER_UPDATED')return;const id=session?.user?.id||null,same=event==='SIGNED_IN'&&id&&(owner?JSON.parse(owner)[0]===id:authSubject===null||authSubject===id),ticket=++authEvent;authSubject=event==='SIGNED_OUT'?'':id;
 // An Auth event is only a stale-response boundary, never proof of permission.
 // The same subject still uses normal getUser/runtime/can_manage checks, sharing
 // an in-flight entry/visibility check rather than invalidating it and starting twice.
 if(same){setTimeout(()=>{if(ticket===authEvent)resumeVisible();},0);return;}
 capture();modal.hide();stop();accessReady=false;accessKinds.clear();owner='';syncButtons();
 active=null;closing=null;drafts.clear();sourceReads.clear();
 $('retentionKind').disabled=true;$('retentionRuleFields').replaceChildren();$('retentionHold').value='';
 $('retentionDocumentTitle').textContent='';$('retentionSearch').value='';resetList();
 if(event==='SIGNED_OUT'){status('로그인 상태를 확인한 뒤 다시 열어 주세요.');return;}
 setTimeout(()=>{if(ticket===authEvent)resumeVisible();},0);});
const initialKind=new URL(location.href).searchParams.get('kind');if(Array.from($('retentionKind').options).some(option=>option.value===initialKind))$('retentionKind').value=initialKind;
if(!document.hidden)void boot();
})();
