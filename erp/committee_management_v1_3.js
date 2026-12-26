/* General committees: education scope is selected on the existing committee record. */
(function(root){
 'use strict';
 const roles={chair:'위원장',secretary:'간사',member:'위원'};
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 function create({client,container,getContext,chooseRegistration}){
  let active=false,scope='',seq=0,detailSeq=0,authorized=false,reading=false,readingQuery=null,appliedQuery=null,rows=[],cursor=null,moreAvailable=false,editing=null,opener=null,epoch=0,listRead=null,receiptDenied=false;
  let historyRead=null,memberRead=null,detailRead=null,conflictRead=null;
  const drafts=new Map(),receipts=new Map(),context=()=>getContext()||{},owner=()=>JSON.stringify([context().actorId,context().coopId]);
  const receiptKey=s=>'erp:committee-write-receipt:v1:'+s;
  const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  const writeWaitMs=10000;
  let authActor=context().actorId;
  const allowed=()=>!!context().actorId&&authActor===context().actorId&&!!context().coopId&&context().allowed===true&&!root.frameElement?.hidden;
  const current=(s=scope,t=seq)=>active&&allowed()&&owner()===s&&scope===s&&t===seq;
  const owns=d=>!!d&&current()&&editing===d&&d.owner===owner()&&!overlay.hidden;
  const fields=['title','purpose','start_date','end_date','state','education_enabled'];
  const valueOf=(k,v)=>k==='education_enabled'?v[k]===true:v[k]||'';
  const emptyValues=()=>({title:'',purpose:'',start_date:'',end_date:'',state:'active',education_enabled:false,roster:[]});
  const shape=v=>JSON.stringify({...Object.fromEntries(fields.map(k=>[k,valueOf(k,v)])),roster:v.roster.map(m=>({id:m.id,name:m.name,number:m.number,role:m.role}))});
  const dirty=d=>!!d&&(shape(d.values)!==d.baseline||!!d.job);
  const key=id=>owner()+'|'+id;
  function fresh(id='new',record){const values=record?{...Object.fromEntries(fields.map(k=>[k,valueOf(k,record)])),roster:(record.roster||[]).map(m=>({...m}))}:emptyValues();return {id:record?.id||root.crypto.randomUUID(),slot:id,owner:owner(),actor:context().actorId,coop:context().coopId,revision:record?.revision||0,values,baseline:shape(values),job:null};}
  function capture(){if(editing)for(const k of fields)editing.values[k]=k==='education_enabled'?form.elements[k].checked:form.elements[k].value;}
  const status=node('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const receiptBar=node('div');receiptBar.id='committeeWriteReceipt';receiptBar.hidden=true;receiptBar.className='mb-3';
  const receiptText=node('div');receiptText.setAttribute('role','status');receiptText.setAttribute('aria-live','polite');
  const receiptCheck=node('button','결과 다시 확인');receiptCheck.type='button';receiptCheck.className='btn btn-sm btn-outline-primary mt-2';receiptCheck.hidden=true;
  receiptBar.append(receiptText,receiptCheck);
  const controls=node('form');controls.className='d-flex flex-wrap gap-2 mb-3';
  const search=node('input');search.type='search';search.className='form-control';search.placeholder='위원회 이름·활동 내용 검색';search.setAttribute('aria-label','위원회 검색');search.setAttribute('data-erp-query-control','');search.style.flex='1 1 15rem';
  const retry=node('button','다시 확인');retry.type='submit';retry.className='btn btn-outline-primary';
  const add=node('button',chooseRegistration?'등록':'위원회 만들기');add.type='button';add.className='btn btn-primary';
  if(chooseRegistration){add.setAttribute('aria-haspopup','dialog');add.setAttribute('aria-controls','officialRegistrationChoice');}
  controls.append(search,retry,add);const list=node('div'),more=node('button','더 보기');more.type='button';more.className='btn btn-outline-primary mt-3';more.hidden=true;
  const intro=node('p','위원회별 활동 기간과 위원장·간사·위원을 관리합니다. 교육위원회로 지정하면 활동 기간의 구성원에게 같은 조합의 교육관리 권한이 열립니다. 다른 업무 권한은 바뀌지 않습니다.');intro.className='helper';
  container.append(intro,controls,receiptBar,status,list,more);
  const overlay=node('div');overlay.className='committee-overlay';overlay.hidden=true;overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','committeeEditorTitle');
  const panel=node('div');panel.className='committee-panel';panel.tabIndex=-1;
  const head=node('div');head.className='d-flex align-items-start justify-content-between gap-2';const heading=node('h2','위원회 정보');heading.id='committeeEditorTitle';heading.className='h5';const close=node('button','닫기');close.type='button';close.className='btn btn-outline-secondary';head.append(heading,close);
  const form=node('form');form.noValidate=true;
  for(const [name,label,type]of [['title','위원회 이름','text'],['purpose','활동 내용·메모','textarea'],['start_date','활동 시작일','date'],['end_date','활동 종료일','date'],['state','활동 상태','select']]){
   const wrap=node('div');wrap.className='mb-3';const l=node('label',label);l.htmlFor='committee-'+name;l.className='form-label';const input=node(type==='textarea'?'textarea':type==='select'?'select':'input');input.id=l.htmlFor;input.name=name;input.className='form-control';
   if(input.tagName==='INPUT')input.type=type;if(name==='title')input.maxLength=120;if(name==='purpose'){input.maxLength=5000;input.rows=3;}if(type==='select')for(const[v,t]of [['active','활동 중'],['ended','활동 종료']]){const o=node('option',t);o.value=v;input.append(o);}wrap.append(l,input);form.append(wrap);
  }
  const flagRow=node('div');flagRow.className='form-check form-switch mb-3';
  const flag=node('input');flag.type='checkbox';flag.name='education_enabled';flag.id='committee-education-enabled';flag.className='form-check-input';
  const flagLabel=node('label','교육위원회');flagLabel.className='form-check-label';flagLabel.htmlFor=flag.id;
  flagRow.append(flag,flagLabel);form.append(flagRow);
  const rosterTitle=node('h3','구성원');rosterTitle.className='h6';const roster=node('div');
  const memberSearch=node('input');memberSearch.className='form-control';memberSearch.type='search';memberSearch.id='committee-member-query';memberSearch.setAttribute('data-erp-query-control','');
  const memberLabel=node('label','조합원 이름·번호 찾기');memberLabel.htmlFor=memberSearch.id;memberLabel.className='form-label';
  const find=node('button','찾기');find.type='button';find.className='btn btn-outline-primary';const found=node('div'),memberStatus=node('p');memberStatus.setAttribute('role','status');
  const tools=node('div');tools.className='d-flex flex-wrap gap-2 mb-2';memberSearch.style.flex='1 1 14rem';tools.append(memberSearch,find);
  const message=node('p');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
  const footer=node('div');footer.className='committee-footer';const discard=node('button','초안 버리기');discard.type='button';discard.className='btn btn-outline-secondary';const history=node('button','이전 변경 보기');history.type='button';history.className='btn btn-outline-secondary';const latest=node('button','최신 내용 확인');latest.type='button';latest.className='btn btn-outline-primary';latest.hidden=true;const save=node('button','저장');save.type='submit';save.className='btn btn-primary';
  const historyBox=node('div');historyBox.hidden=true;footer.append(discard,history,latest,save);form.append(rosterTitle,roster,memberLabel,tools,memberStatus,found,message,historyBox,footer);panel.append(head,form);overlay.append(panel);document.body.append(overlay);
  const style=node('style');style.textContent=`.committee-overlay[hidden]{display:none!important}.committee-overlay{position:fixed;inset:0;z-index:4050;background:#0f172a80;padding:16px;display:flex;align-items:center;justify-content:center}.committee-panel{width:min(880px,100%);height:min(780px,calc(100dvh - 32px));max-height:calc(100vh - 32px);overflow:auto;padding:24px;border-radius:16px;background:var(--erp-card-bg,#fff);color:var(--erp-text,#212529);min-width:0;overflow-wrap:anywhere}.committee-panel>*{min-width:0}.committee-panel input,.committee-panel select,.committee-panel textarea{max-width:100%;min-width:0}.committee-footer{position:sticky;bottom:-24px;background:var(--erp-card-bg,#fff);padding:12px 0;display:flex;gap:8px;flex-wrap:wrap}.committee-panel button{white-space:normal;overflow-wrap:anywhere;max-width:100%}.committee-roster-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 0;border-bottom:1px solid #9ca3af55}.committee-roster-row>span{flex:1 1 12rem}.committee-roster-row select{width:auto;flex:0 1 9rem}html[data-bs-theme=dark] .committee-panel,body.dark-mode .committee-panel{background:#1f2937;color:#f3f4f6}html[data-bs-theme=dark] .committee-footer,body.dark-mode .committee-footer{background:#1f2937}@media(max-width:575px){.committee-panel{padding:16px}.committee-footer{bottom:-16px}}`;document.head.append(style);
  async function rpc(action,data={},requestKey=null,read=true,d=editing,signal,timeout=15000){
   const actor=d?.actor||context().actorId,coop=d?.coop||context().coopId;let timer,abort;
   let call=client.rpc('committee_admin',{p_action:action,p_coop_id:coop,p_actor_uid:actor,p_data:data,p_request_key:requestKey});
   if(read&&signal&&root.ERPReadDeadline){
    const result=await root.ERPReadDeadline.run(activeSignal=>root.ERPReadDeadline.query(call,activeSignal),{timeoutMs:timeout,signal});
    if(result.error)throw result.error;
    return result.data;
   }
   try{if(read){abort=new AbortController();if(call.abortSignal)call=call.abortSignal(abort.signal);call=Promise.race([call,new Promise((_,reject)=>{timer=root.setTimeout(()=>{abort.abort();reject(new Error('COMMITTEE_READ_TIMEOUT'));},timeout);})]);}const r=await call;if(r.error)throw r.error;return r.data;}finally{root.clearTimeout(timer);}
  }
  function explain(error){return error?.code==='42501'?'현재 권한으로 확인할 수 없습니다. 권한을 다시 확인해 주세요.':error?.code==='PT409'?'다른 수정과 겹쳤습니다. 닫았다 다시 열어 최신 내용과 초안을 확인해 주세요.':error?.message==='COMMITTEE_READ_TIMEOUT'||error?.code==='ERP_READ_TIMEOUT'?'조회가 지연되고 있습니다. 입력은 유지됩니다. 다시 확인해 주세요.':'확인을 마치지 못했습니다. 입력을 유지한 채 다시 시도해 주세요.';}
  function draw(){list.replaceChildren();for(const r of rows){const card=node('article');card.className='border rounded p-3 mb-2';const title=node('h3',r.title);title.className='h6';const text=node('p',`${r.state==='ended'?'활동 종료':'활동 중'} · ${r.member_count}명 · ${r.start_date||'시작일 미설정'} ~ ${r.end_date||'종료일 미설정'}`);const open=node('button','확인·수정');open.type='button';open.className='btn btn-outline-primary';open.onclick=()=>openRecord(r.id,open);card.append(title,text,open);list.append(card);}more.hidden=!moreAvailable;}
  function syncMore(){more.disabled=reading||appliedQuery===null||search.value.trim()!==appliedQuery;}
  function clearRows(){rows=[];cursor=null;appliedQuery=null;moreAvailable=false;draw();}
  function cancelList(){
   if(listRead){listRead.abort();listRead=null;}
   reading=false;readingQuery=null;list.removeAttribute('aria-busy');
  }
  const queryHint='검색어가 바뀌었습니다. 다시 확인을 눌러 주세요.';
  async function refresh(append=false){
   if(!active||!allowed())return;const s=owner();if(s!==scope){suspendReceipt();clearRows();scope=s;authorized=false;receiptDenied=false;}
   const query=search.value.trim();if(append&&(appliedQuery===null||query!==appliedQuery||!moreAvailable)){syncMore();if(query!==appliedQuery)status.textContent=queryHint;return;}
   if(!append&&reading&&readingQuery===query)return;
   cancelList();if(!append){cancelDetailRead();clearRows();++detailSeq;}
   const t=++seq,request=new AbortController();listRead=request;reading=true;readingQuery=query;retry.disabled=false;syncMore();add.disabled=true;
   list.setAttribute('aria-busy','true');status.textContent='위원회를 불러오고 있습니다.';
   try{const data=await rpc('list',{query,cursor:append?cursor:null},null,true,null,request.signal);if(!current(s,t)||search.value.trim()!==query)return;
    if(!Array.isArray(data?.rows))throw Error('COMMITTEE_LIST_UNAVAILABLE');
    authorized=true;receiptDenied=false;appliedQuery=query;const batch=data.rows;rows=append?[...rows,...batch.slice(0,20).filter(x=>!rows.some(y=>y.id===x.id))]:batch.slice(0,20);moreAvailable=batch.length>20;const last=rows.at(-1);cursor=last?{id:last.id,created_at:last.created_at}:null;draw();status.textContent=rows.length?'':query?'검색 조건에 맞는 위원회가 없습니다.':'등록된 위원회가 없습니다.';syncReceipt();}
   catch(e){if(current(s,t)){if(e.code==='42501')denyReceipts();status.textContent=explain(e)+(rows.length&&append?' 확인된 목록은 유지했습니다.':'');}}
   finally{if(listRead===request){listRead=null;reading=false;readingQuery=null;list.removeAttribute('aria-busy');
    if(current(s,t)){syncMore();add.disabled=!authorized;updateButtons();}
   }}
  }
  function renderRoster(){roster.replaceChildren();for(const m of editing.values.roster){const row=node('div');row.className='committee-roster-row';row.append(node('span',`${m.name||'이름 미설정'} · ${m.number||'번호 미설정'}`));const role=node('select');role.className='form-select';role.setAttribute('aria-label',(m.name||'구성원')+' 역할');for(const[v,t]of Object.entries(roles)){const o=node('option',t);o.value=v;role.append(o);}role.value=m.role;role.onchange=()=>{m.role=role.value;epoch++;};const remove=node('button','제외');remove.type='button';remove.className='btn btn-outline-secondary';remove.onclick=()=>{editing.values.roster=editing.values.roster.filter(x=>x.id!==m.id);epoch++;renderRoster();memberSearch.focus({preventScroll:true});};row.append(role,remove);roster.append(row);}}
  function updateButtons(){if(!editing)return;const op=currentReceipt()?.op;save.disabled=op?op.phase!=='waiting':!authorized||!!editing.confirming||!!editing.conflict;save.textContent=op?'저장 결과 확인':'저장';discard.disabled=!!editing.job||!!editing.confirming;history.disabled=!editing.revision;latest.hidden=!editing.conflict;}
  function cancelDetailRead(){
   const request=detailRead;detailRead=null;request?.control.abort();
   request?.button.removeAttribute('aria-busy');request?.button.removeAttribute('aria-disabled');
  }
  function show(d,button){if(!current())return;cancelDetailRead();cancelEditorReads();++detailSeq;if(!reading&&status.textContent==='위원회 내용을 불러오고 있습니다.')status.textContent='';editing=d;opener=button;epoch++;for(const k of fields){if(k==='education_enabled')form.elements[k].checked=d.values[k]===true;else form.elements[k].value=d.values[k];}memberSearch.value='';found.replaceChildren();memberStatus.textContent='';message.textContent=dirty(d)?'작성 중인 내용을 이어서 표시합니다.':'';historyBox.hidden=true;historyBox.replaceChildren();renderRoster();overlay.hidden=false;paintReceipt();form.elements.title.focus({preventScroll:true});}
  async function openRecord(id,button){
   if(!current()||!authorized||detailRead?.id===id)return;
   capture();cancelDetailRead();
   const t=++detailSeq,s=scope,focus=document.activeElement;
   let d=drafts.get(key(id));if(d&&(dirty(d)||d.conflict)){show(d,button);return;}
   const request={id,button,control:new AbortController()};detailRead=request;
   const freshRequest=()=>current(s)&&t===detailSeq&&detailRead===request;
   button.setAttribute('aria-busy','true');button.setAttribute('aria-disabled','true');
   status.textContent='위원회 내용을 불러오고 있습니다.';
   try{
    const data=await rpc('get',{id},null,true,null,request.control.signal,10000);
    if(!freshRequest())return;
    if(data?.record?.id!==id)throw Error('COMMITTEE_DETAIL_UNAVAILABLE');
    d=fresh(id,data.record);drafts.set(key(id),d);
    if(document.activeElement!==focus&&document.activeElement!==document.body){
     status.textContent='내용을 준비했습니다. 확인·수정을 눌러 열어 주세요.';return;
    }
    show(d,button);status.textContent='';
   }catch(e){if(freshRequest())status.textContent=explain(e);}
   finally{if(detailRead===request)cancelDetailRead();}
  }
  function closeEditor(focus=true){cancelDetailRead();cancelEditorReads();if(overlay.hidden)return;capture();const owned=overlay.contains(document.activeElement);overlay.hidden=true;epoch++;detailSeq++;const button=opener;opener=null;paintReceipt();if(focus&&owned&&current()&&button?.isConnected&&button.getClientRects().length)button.focus({preventScroll:true});}
  function currentReceipt(){
   if(!current()||receiptDenied)return null;
   let entry=receipts.get(scope);
   if(!entry){
    entry={op:null,notice:'',type:'info'};
    let id;try{id=root.sessionStorage.getItem(receiptKey(scope));}catch{}
    if(uuid(id))entry.op={key:id,owner:scope,actor:context().actorId,coop:context().coopId,phase:'waiting',resume:true};
    receipts.set(scope,entry);
   }
   return entry;
  }
  function activeReceipt(op){return !!op&&currentReceipt()?.op===op;}
  function paintReceipt(){
   const entry=currentReceipt(),op=entry?.op;
   const text=op?(op.phase==='sending'?'저장 요청을 처리하는 중입니다.':op.phase==='checking'?
    '저장 결과를 확인하고 있습니다.':op.notice||'이전 저장 결과를 먼저 확인해 주세요.'):entry?.notice||'';
   receiptBar.hidden=!text||!overlay.hidden;
   receiptText.className='alert alert-'+(op?'info':entry?.type||'info')+' py-2 mb-0';
   receiptText.textContent=text;
   receiptCheck.hidden=!op||op.phase==='sending';
   receiptCheck.disabled=op?.phase==='checking';
   if(op&&owns(editing))message.textContent=op.d===editing?text:'다른 위원회 저장 결과를 먼저 확인하고 있습니다.';
   updateButtons();
  }
  function suspendReceipt(){
   const op=receipts.get(scope)?.op;
   if(op?.control){const control=op.control;op.control=null;op.phase='waiting';op.resume=true;control.abort();}
  }
  function denyReceipts(){
   authorized=false;receiptDenied=true;suspendReceipt();clearRows();closeEditor(false);add.disabled=true;paintReceipt();
  }
  function syncReceipt(){
   const op=currentReceipt()?.op;paintReceipt();
   if(op?.phase==='waiting'&&op.resume)void checkResult(op);
  }
  function finishReceipt(op,result){
   if(!activeReceipt(op))return false;
   const outcome=result?.outcome,d=op.d,entry=currentReceipt();
   if(outcome==='saved'){
    if(!uuid(result.id)||(d&&d.id!==result.id)||!Number.isSafeInteger(result.revision)||result.revision<1)return false;
   }else if(outcome!=='conflict'&&outcome!=='not_applied')return false;
   try{if(root.sessionStorage.getItem(receiptKey(op.owner))===op.key)root.sessionStorage.removeItem(receiptKey(op.owner));}catch{}
   entry.op=null;
   if(d?.job===op)d.job=null;
   if(outcome==='saved'){
    if(d){
     d.revision=result.revision;d.baseline=shape(op.values);
     if(d.slot==='new'){drafts.delete(d.owner+'|new');d.slot=d.id;drafts.set(d.owner+'|'+d.id,d);}
    }
    entry.notice=op.values?.title?'‘'+op.values.title+'’ 위원회를 저장했습니다.':'이전 위원회를 저장했습니다.';entry.type='success';
   }else if(outcome==='conflict'){
    if(d)d.conflict=true;
    entry.notice='다른 담당자가 먼저 수정했습니다. 초안을 유지했습니다. 최신 내용 확인을 눌러 비교해 주세요.';entry.type='warning';
   }else{
    entry.notice=op.saveDenied?'저장되지 않았습니다. 현재 권한으로는 이 내용을 저장할 수 없습니다.':
     '저장되지 않은 것을 확인했습니다. 입력 내용을 확인한 뒤 저장해 주세요.';
    entry.type=op.saveDenied?'warning':'info';
   }
   // A receipt may resolve after the editor has switched to a different record.
   if(owns(editing)){
    if(d&&editing===d){
     if(outcome==='saved'){
      stopHistoryRead();historyBox.hidden=true;historyBox.replaceChildren();
      message.textContent=dirty(d)?'저장했습니다. 저장 중 추가한 내용은 아직 저장되지 않았습니다.':'저장했습니다.';
     }else message.textContent=entry.notice;
    }else if(message.textContent==='다른 위원회 저장 결과를 먼저 확인하고 있습니다.'){
     message.textContent=dirty(editing)?'현재 위원회의 변경 내용은 아직 저장되지 않았습니다.':'';
    }
   }
   paintReceipt();
   if(outcome==='saved'){
    cancelList();void refresh();
   }
   return true;
  }
  async function send(op,payload){
   let timer;
   try{
    // Losing the HTTP reply never sends the write again; the server owns it.
    const result=await Promise.race([rpc('save',payload,op.key,false,op),new Promise((_,reject)=>{
     timer=root.setTimeout(()=>reject(new Error('COMMITTEE_WRITE_TIMEOUT')),writeWaitMs);
    })]);
    if(finishReceipt(op,result))return;
   }catch(error){if(error?.code==='42501')op.saveDenied=true;}
   finally{root.clearTimeout(timer);}
   op.phase='waiting';op.resume=true;
   if(activeReceipt(op))void checkResult(op);
  }
  async function checkResult(op){
   if(!activeReceipt(op)||op.phase!=='waiting')return;
   const control=op.control=new AbortController();
   op.phase='checking';op.resume=false;paintReceipt();
   let notice='저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
   try{
    const result=await rpc('check_result',{},op.key,true,op,control.signal,writeWaitMs);
    if(!activeReceipt(op)||op.control!==control)return;
    if(finishReceipt(op,result))return;
    if(result?.outcome==='pending')notice='아직 저장을 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.';
   }catch(error){
    if(activeReceipt(op)&&op.control===control&&error?.code==='42501'){denyReceipts();status.textContent=explain(error);}
   }finally{
    if(op.control===control){op.control=null;op.phase='waiting';op.notice=notice;if(activeReceipt(op))paintReceipt();}
   }
  }
  receiptCheck.onclick=()=>{const op=currentReceipt()?.op;if(op)void checkResult(op);};
  form.onsubmit=async event=>{
   event.preventDefault();capture();const d=editing;
   if(!owns(d)||d.confirming)return;
   const entry=currentReceipt();if(!entry)return;
   if(entry.op){await checkResult(entry.op);return;}
   if(!authorized||d.conflict||d.job)return;
   if(!d.values.title.trim()){message.textContent='위원회 이름을 입력해 주세요.';form.elements.title.focus();return;}
   if(d.values.start_date&&d.values.end_date&&d.values.end_date<d.values.start_date){message.textContent='종료일은 시작일 이후로 입력해 주세요.';return;}
   if(!dirty(d)){message.textContent='변경한 내용이 없습니다.';return;}
   const e=epoch;d.confirming=true;updateButtons();
   try{
    const yes=await root.CoopDialog.confirm('위원회 정보를 저장할까요?');
    if(!yes||!owns(d)||e!==epoch||!authorized||currentReceipt()!==entry||entry.op)return;
    const values=JSON.parse(JSON.stringify(d.values));
    const op={key:root.crypto.randomUUID(),owner:d.owner,actor:d.actor,coop:d.coop,d,values,phase:'sending'};
    try{root.sessionStorage.setItem(receiptKey(d.owner),op.key);}catch{
     message.textContent='저장 결과를 다시 확인할 수 있도록 브라우저 저장소를 허용해 주세요. 요청은 보내지 않았습니다.';return;
    }
    entry.op=d.job=op;entry.notice='';paintReceipt();void send(op,{id:d.id,revision:d.revision,...values});
   }finally{d.confirming=false;if(owns(d))updateButtons();}
  };
  form.addEventListener('input',event=>{if(fields.includes(event.target.name)){capture();epoch++;}});form.addEventListener('change',event=>{if(fields.includes(event.target.name)){capture();epoch++;}});
  function stopMemberRead(){
   const read=memberRead;memberRead=null;read?.control.abort();find.removeAttribute('aria-disabled');found.removeAttribute('aria-busy');
  }
  function stopHistoryRead(){
   const control=historyRead;historyRead=null;control?.abort();history.removeAttribute('aria-disabled');historyBox.removeAttribute('aria-busy');
  }
  function cancelEditorReads(){
   stopMemberRead();stopHistoryRead();
   if(conflictRead){const control=conflictRead;conflictRead=null;control.abort();latest.disabled=false;}
  }
  find.onclick=async()=>{
   const d=editing,q=memberSearch.value.trim();if(!owns(d)||!authorized||memberRead)return;
   if(q.length<2){memberStatus.textContent='이름이나 번호를 두 글자 이상 입력해 주세요.';return;}
   const request={control:new AbortController(),query:q};memberRead=request;
   const fresh=()=>owns(d)&&authorized&&memberRead===request&&memberSearch.value.trim()===q;
   find.setAttribute('aria-disabled','true');found.setAttribute('aria-busy','true');
   memberStatus.textContent='조합원을 찾고 있습니다.';found.replaceChildren();
   try{
    const data=await rpc('members',{query:q},null,true,d,request.control.signal,10000);
    if(!fresh())return;
    if(!Array.isArray(data?.rows))throw Error('COMMITTEE_MEMBERS_UNAVAILABLE');
    const matches=data.rows;
    memberStatus.textContent=matches.length>20?'결과가 많습니다. 이름이나 번호를 더 입력해 주세요.':matches.length?'':'일치하는 조합원이 없습니다.';
    for(const m of matches.slice(0,20)){
     const b=node('button',`${m.name||'이름 미설정'} · ${m.number||'번호 미설정'} · 추가`);
     b.type='button';b.className='btn btn-outline-secondary d-block my-1';
     b.onclick=()=>{
      if(!owns(d)||!authorized||!b.isConnected||memberSearch.value.trim()!==q)return;
      if(d.values.roster.some(x=>x.id===m.id)){memberStatus.textContent='이미 추가한 조합원입니다.';return;}
      if(d.values.roster.length>=100){memberStatus.textContent='한 위원회에 최대 100명까지 등록할 수 있습니다.';return;}
      d.values.roster.push({...m,role:'member'});epoch++;renderRoster();memberStatus.textContent='구성원에 추가했습니다.';
     };
     found.append(b);
    }
   }catch(error){if(fresh())memberStatus.textContent=explain(error);}
   finally{if(memberRead===request){memberRead=null;find.removeAttribute('aria-disabled');found.removeAttribute('aria-busy');}}
  };
  memberSearch.oninput=()=>{
   if(memberRead?.query===memberSearch.value.trim())return;
   stopMemberRead();found.replaceChildren();memberStatus.textContent='';
  };
  memberSearch.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find.click();}};
  discard.onclick=async()=>{const d=editing,e=epoch;if(!owns(d)||d.job)return;const yes=await root.CoopDialog.confirm('이 초안을 버릴까요?');if(!yes||!owns(d)||e!==epoch||d.job)return;const button=opener||add;drafts.delete(key(d.slot));closeEditor(false);if(d.slot==='new'){const n=fresh();drafts.set(key('new'),n);show(n,add);}else if(current()&&button.isConnected)button.focus({preventScroll:true});};
  latest.onclick=async()=>{
   const d=editing,e=epoch;
   if(!owns(d)||!d.conflict||conflictRead)return;
   const control=conflictRead=new AbortController();
   const stillHere=()=>owns(d)&&epoch===e&&conflictRead===control;
   latest.disabled=true;message.textContent='최신 저장본을 확인하고 있습니다.';
   try{
    const result=await rpc('get',{id:d.id},null,true,d,control.signal,10000);
    if(!stillHere())return;
    const r=result?.record;
    if(r?.id!==d.id)throw Error('COMMITTEE_DETAIL_UNAVAILABLE');
    const yes=await root.CoopDialog.confirm(`현재 저장된 내용: ${r.title}\n${r.start_date||'시작일 미설정'} ~ ${r.end_date||'종료일 미설정'}\n${r.purpose||''}\n${(r.roster||[]).map(m=>`${m.name} (${roles[m.role]||'위원'})`).join(', ')}\n\n작성 중인 초안을 유지하고, 이 최신 저장본을 기준으로 검토를 이어갈까요?`);
    if(!stillHere())return;
    if(yes){
     d.revision=r.revision;d.baseline=shape(fresh(d.slot,r).values);d.conflict=false;
     message.textContent='최신 저장본을 기준으로 초안을 검토한 뒤 저장해 주세요.';updateButtons();
    }else message.textContent='작성 중인 초안을 유지했습니다.';
   }catch(error){if(stillHere())message.textContent=explain(error);}
   finally{if(conflictRead===control){conflictRead=null;latest.disabled=false;}}
  };
  history.onclick=async()=>{
   const d=editing;if(!owns(d)||!authorized||!d.revision||historyRead)return;
   const control=historyRead=new AbortController();
   const fresh=()=>owns(d)&&authorized&&historyRead===control;
   history.setAttribute('aria-disabled','true');historyBox.hidden=false;historyBox.setAttribute('aria-busy','true');
   historyBox.textContent='이전 변경을 불러오고 있습니다.';
   try{
    const data=await rpc('history',{id:d.id},null,true,d,control.signal,10000);
    if(!fresh())return;
    if(!Array.isArray(data?.rows))throw Error('COMMITTEE_HISTORY_UNAVAILABLE');
    historyBox.replaceChildren();
    if(!data.rows.length)historyBox.textContent='이전 변경이 없습니다.';
    for(const v of data.rows){
     const summary=node('summary',`${v.revision}번째 저장 · ${new Date(v.changed_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`);
     const detail=node('p',`${v.snapshot.title} · ${v.snapshot.state==='ended'?'활동 종료':'활동 중'} · ${(v.snapshot.roster||[]).map(m=>`${m.name} (${roles[m.role]||'위원'})`).join(', ')} · ${v.snapshot.purpose||''}`);
     const block=node('details');block.append(summary,detail);historyBox.append(block);
    }
   }catch(error){if(fresh())historyBox.textContent=explain(error);}
   finally{if(historyRead===control){historyRead=null;history.removeAttribute('aria-disabled');historyBox.removeAttribute('aria-busy');}}
  };
  close.onclick=()=>closeEditor();overlay.addEventListener('keydown',event=>{if(overlay.hidden||event.defaultPrevented)return;if(document.querySelector('dialog.coop-dialog[open]'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeEditor();}if(event.key==='Tab'){const focusable=[...overlay.querySelectorAll('button,input,textarea,select,summary,[tabindex="0"]')].filter(n=>!n.disabled&&n.getClientRects().length);const i=focusable.indexOf(document.activeElement);if(!focusable.length){event.preventDefault();panel.focus();}else if(event.shiftKey&&(i<=0)){event.preventDefault();focusable.at(-1).focus();}else if(!event.shiftKey&&(i===focusable.length-1||i<0)){event.preventDefault();focusable[0].focus();}}});
  search.oninput=()=>{const query=search.value.trim();
   if(reading&&query===readingQuery)return;
   if(reading){seq++;cancelList();add.disabled=!authorized;}
   if(query!==appliedQuery){cancelDetailRead();++detailSeq;clearRows();status.textContent=queryHint;}
   syncMore();
  };
  function openNew(){
   if(!current()||!authorized)return;
   let d=drafts.get(key('new'));const op=currentReceipt()?.op;
   if(op&&(!d||op.d!==d)){syncReceipt();if(!receiptCheck.hidden&&!receiptCheck.disabled)receiptCheck.focus({preventScroll:true});return;}
   d||=fresh();drafts.set(key('new'),d);show(d,add);
  }
  controls.onsubmit=e=>{e.preventDefault();void refresh();};more.onclick=()=>{if(!reading)void refresh(true);};add.onclick=()=>{
   if(!current()||!authorized)return;if(chooseRegistration)chooseRegistration(add,openNew);else openNew();
  };
  function pause(){capture();active=false;seq++;detailSeq++;cancelList();suspendReceipt();closeEditor(false);paintReceipt();}
  new MutationObserver(()=>{if(root.frameElement?.hidden)pause();}).observe(root.frameElement||document.documentElement,{attributes:true,attributeFilter:['hidden']});
  client.auth?.onAuthStateChange?.((event,session)=>{const next=session?.user?.id||'';if(next!==authActor){pause();authorized=false;authActor=next;}});
  function activate(){if(!client.auth)authActor=context().actorId;active=true;void refresh();syncReceipt();}
  let activeOnPageHide=false;
  root.addEventListener('pagehide',()=>{activeOnPageHide=active;pause();});
  root.addEventListener('pageshow',e=>{if(e.persisted&&activeOnPageHide&&allowed())activate();});
  root.addEventListener('beforeunload',e=>{capture();if([...drafts.values()].some(dirty)){e.preventDefault();e.returnValue='';}});
  return {activate,pause,refresh(){if(active)return refresh();},hasDraft(){capture();return [...drafts.values()].some(dirty);},version:'1.3.0'};
 }
 root.CommitteeManagement={create,version:'1.3.0'};
})(window);
