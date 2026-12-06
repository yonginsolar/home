(function(root){
 'use strict';
 const version='1.7.0';
 const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
 const button=(text,click,cls='btn btn-sm btn-outline-primary')=>{const e=node('button',text,cls);e.type='button';e.onclick=click;return e;};
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const scope=s=>s==='chair_only'?'이사장직만 사임(이사 유지)':s==='chair_and_director'?'이사장 · 이사직 모두 사임':'';
 const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
 const decisionActions=Object.freeze({
  apply:{caption:'수리',success:'사임서를 수리했습니다.'},
  link:{caption:'사임 등기 절차로 연결',success:'기존 사임 등기 절차에 연결했습니다.'},
  reject:{caption:'반려',success:'반려했습니다.'}
 });
 const decisionReadFailure='처리 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
 const decisionChanged='다른 곳에서 직책 또는 접수 상태가 바뀌었습니다. 목록을 다시 확인해 주세요.';
 function orderSnapshot(minutes,ranks){
  if(!uuid(minutes)||!Array.isArray(ranks)||ranks.length<1||ranks.length>25)return null;
  const seen=new Set(),ordered=[];
  for(const item of ranks){
   const official=String(item?.official??''),priority=Number(item?.priority);
   if(!/^[0-9]{1,15}$/.test(official)||!Number.isInteger(priority)||priority<1||priority>25||seen.has(official))return null;
   seen.add(official);ordered.push({official,priority});
  }
  ordered.sort((a,b)=>a.official<b.official?-1:a.official>b.official?1:0);
  return {minutes:minutes.toLowerCase(),ranks:ordered};
 }
 const sameOrder=(a,b)=>!!a&&!!b&&a.minutes===b.minutes&&JSON.stringify(a.ranks)===JSON.stringify(b.ranks);
 function storedOrder(options){
  const saved=options.directors.filter(d=>d.priority!=null);
  const minutes=saved[0]?.decision;
  if(!minutes||!options.minutes.some(m=>m.id===minutes)||saved.some(d=>d.decision!==minutes))return null;
  return orderSnapshot(minutes,saved.map(d=>({official:d.id,priority:d.priority})));
 }
 function attach({getContext,rpc,file,updated}){
  let dialog=null,generation=0,busy=false,restore=null,listRead=null,pdfRead=null,preview=null,activeActing=null,decisionView=null;
  const actingOrders=new Map(),decisions=new Map();
  const read=(work,control)=>root.ERPReadDeadline.run(work,{timeoutMs:10000,signal:control.signal});
  function clearPreview(){
   if(!preview)return;
   const previous=preview;preview=null;
   previous.frame.remove();URL.revokeObjectURL(previous.url);
   previous.entry.view.textContent='접수 사임서 보기';
  }
  function showPdfStatus(entry,text){
   entry.status.hidden=!text;entry.status.textContent=text;
  }
  function cancelPdf(){
   const active=pdfRead;pdfRead=null;
   if(!active)return;
   active.control.abort();active.entry.view.disabled=false;showPdfStatus(active.entry,'');
  }
  function close(){
   generation++;
   const oldActing=activeActing;activeActing=null;oldActing?.cancel();
   const oldDecision=decisionView;decisionView=null;oldDecision?.cancel();
   const active=listRead;listRead=null;active?.abort();
   cancelPdf();clearPreview();
   if(dialog){dialog.close();dialog.remove();dialog=null;}
   if(restore?.isConnected&&getContext()?.allowed)restore.focus({preventScroll:true});
   restore=null;busy=false;
  }
  function open(title,returnFocus){
   close();const c=getContext();if(!c?.allowed)return null;
   const revision=generation;restore=returnFocus?.isConnected?returnFocus:document.activeElement;
   const current=()=>revision===generation&&dialog?.open&&getContext()?.key===c.key&&getContext()?.allowed;
   dialog=node('dialog',null,'border bg-white text-dark rounded-4 shadow');
   dialog.style.width='min(740px, calc(100% - 24px))';dialog.style.maxHeight='calc(100dvh - 24px)';
   const head=node('div',null,'d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2');
   const heading=node('h2',title,'h5 mb-0');heading.id='erpPortalResignDialogTitle';dialog.setAttribute('aria-labelledby',heading.id);
   const dismiss=button('닫기',()=>{if(!busy)close();},'btn btn-sm btn-outline-secondary');
   head.append(heading,dismiss);
   const status=node('p',null,'small text-secondary mb-2');status.setAttribute('role','status');
   const panel=node('div');
   dialog.append(head,status,panel);document.body.append(dialog);dialog.showModal();
   dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
   return {c,current,field:panel,message:status,dismiss,returnFocus:restore};
  }
  async function showPdf(op,entry){
   if(busy||!op.current()||pdfRead?.entry===entry)return;
   cancelPdf();clearPreview();
   const job={entry,control:new AbortController()};pdfRead=job;
   const current=()=>op.current()&&pdfRead===job;
   entry.view.disabled=true;showPdfStatus(entry,'접수 사임서를 불러오고 있습니다.');
   try{
    const blob=await read(signal=>file(entry.row.document,signal),job.control);
    if(!current())return;
    if(!blob?.size||blob.type!=='application/pdf')throw Error('FILE');
    const frame=node('iframe',null,'d-block w-100 border mt-2 rounded');frame.title='접수 사임서';frame.style.height='min(60dvh, 560px)';
    const url=URL.createObjectURL(blob);
    preview={url,frame,entry};frame.src=url;entry.card.append(frame);
    showPdfStatus(entry,'');entry.view.textContent='접수 사임서 다시 보기';
   }catch(error){
    if(!current())return;
    showPdfStatus(entry,error?.code==='ERP_READ_TIMEOUT'?'접수 사임서 조회가 지연되었습니다.':'접수 사임서를 불러오지 못했습니다.');
    entry.view.textContent='PDF 다시 시도';
   }finally{
    if(current()){pdfRead=null;entry.view.disabled=false;}
   }
  }
  async function queue(requestId,returnFocus){
   const op=open('사임 접수',returnFocus);if(!op)return;
   const {c,field,message,dismiss}=op;
   const retry=button('다시 조회',()=>void load());retry.hidden=true;
   const decisionMessage=node('p',null,'small text-secondary mb-2');decisionMessage.setAttribute('role','status');decisionMessage.hidden=true;
   const cards=node('div'),state=decisionState(c);
   const retryDecision=button('결과 다시 확인',()=>void checkDecision(state));retryDecision.hidden=true;
   field.append(retry,decisionMessage,retryDecision,cards);
   function paintDecision(result){
    if(!state||!op.current())return;
    const job=state.job;
    if(result?.state==='applied'||result?.state==='changed')void load(true);
    for(const control of cards.querySelectorAll('[data-resignation-decision]'))control.disabled=!!job;
    decisionMessage.hidden=!job&&!state.last;decisionMessage.textContent=decisionNotice(state);
    paintDecisionRetry(retryDecision,job);
   }
   async function load(replace=false){
    if(!op.current()||(listRead&&!replace))return;
    if(replace){const previous=listRead;listRead=null;previous?.abort();}
    const control=new AbortController();listRead=control;
    const current=()=>op.current()&&listRead===control;
    if(document.activeElement===retry)dismiss.focus({preventScroll:true});
    retry.hidden=true;cards.replaceChildren();cards.setAttribute('aria-busy','true');
    message.textContent='접수 목록을 확인하고 있습니다.';
    try{
     const rows=await read(signal=>rpc('erp_list_official_resignation_requests',{p_coop:c.coop},signal),control);
     if(!current())return;
     if(!Array.isArray(rows))throw Error('RESIGN_QUEUE_UNAVAILABLE');
     if(!rows.length){message.textContent='수리 대기 중인 사임서가 없습니다.';return;}
     message.textContent='';
     for(const row of rows){
      const card=node('article',null,'p-3 mb-2 rounded-3 border');
      card.append(node('h3',row.name+' · '+row.role,'h6 fw-bold mb-1'),node('p','희망일 '+row.requested_on,'small text-secondary mb-2'));
      if(row.scope)card.append(node('p',scope(row.scope),'small fw-bold mb-2'));
      const controls=node('div',null,'d-flex flex-wrap gap-2');
      const pdfStatus=node('p',null,'small text-secondary mt-2 mb-0');pdfStatus.setAttribute('role','status');pdfStatus.hidden=true;
      const view=button('접수 사임서 보기',()=>void showPdf(op,entry));
      const entry={row,card,status:pdfStatus,view};
      const approve=button(row.registered?'사임 등기 절차로 연결':'수리',()=>editRequest(row,false,op.returnFocus));
      const reject=button('반려',()=>editRequest(row,true,op.returnFocus),'btn btn-sm btn-outline-secondary');
      for(const choice of [approve,reject]){choice.dataset.resignationDecision='';choice.disabled=!!state?.job||!state;}
      controls.append(view,approve,reject);
      card.append(controls,pdfStatus);cards.append(card);
      if(row.id===requestId){card.scrollIntoView({block:'nearest'});approve.focus({preventScroll:true});}
     }
    }catch(error){
     if(!current())return;
     cards.replaceChildren();
     message.textContent=error?.code==='ERP_READ_TIMEOUT'?'접수 목록 조회가 지연되었습니다.':'접수 목록을 불러오지 못했습니다.';
     retry.hidden=false;
    }finally{if(current()){listRead=null;cards.removeAttribute('aria-busy');}}
    }
   if(state){setDecisionView(op,state,paintDecision);paintDecision();if(state.job?.phase==='waiting')void checkDecision(state);}
   await load();
  }
  function decisionState(c){
   if(!uuid(c.actorId)||!uuid(c.coop))return null;
   const key='erp:resignation-decision-receipt:v1:'+c.actorId+':'+c.coop;
   let state=decisions.get(key);
   if(!state){
    state={key,actor:c.actorId,coop:c.coop,job:null,last:null};
    try{
     const saved=JSON.parse(root.sessionStorage.getItem(key));
     if(uuid(saved?.id)&&uuid(saved.request)&&Object.hasOwn(decisionActions,saved.action))
      state.job={id:saved.id,request:saved.request,action:saved.action,phase:'waiting'};
    }catch(_){}
    decisions.set(key,state);
   }
   return state;
  }
  function setDecisionView(op,state,paint){
   decisionView={state,current:op.current,paint,cancel(){
    const job=state.job,control=job?.control;
    if(control){job.control=null;job.phase='waiting';control.abort();}
   }};
  }
  function activeDecision(state){return decisionView?.state===state&&decisionView.current()?decisionView:null;}
  const decisionArgs=(state,job)=>({p_coop:state.coop,p_expected_actor:state.actor,p_operation_id:job.id,p_request_id:job.request,p_action:job.action});
  function decisionNotice({job,last}){
   if(job){
    if(job.phase==='sending')return '처리하고 있습니다.';
    if(job.phase==='checking')return '기존 요청의 처리 결과를 확인하고 있습니다.';
    return job.notice||decisionReadFailure;
   }
   if(last?.state==='applied')return decisionActions[last.action].success;
   if(last?.state==='changed')return decisionChanged;
   if(last?.state==='document')return '접수한 사임서가 확인되지 않습니다.';
   if(last?.state==='invalid')return '선택한 문서와 입력값을 확인해 주세요.';
   if(last?.state==='not_applied')return '처리되지 않은 것을 확인했습니다. 입력을 확인한 뒤 다시 진행해 주세요.';
   return '';
  }
  function paintDecisionRetry(button,job){
   button.hidden=!job||job.phase==='sending';button.disabled=job?.phase==='checking';
  }
  function consumeDecision(state,job,result){
   if(state.job!==job||result?.operation_id!==job.id||result.request_id!==job.request||result.action!==job.action)return false;
   if(result.state==='pending')return false;
   if(!['applied','not_applied','changed','invalid','document'].includes(result.state))return false;
   try{if(JSON.parse(root.sessionStorage.getItem(state.key))?.id===job.id)root.sessionStorage.removeItem(state.key);}catch(_){}
   state.job=null;state.last={request:job.request,action:job.action,state:result.state};
   activeDecision(state)?.paint(state.last);
   if(result.state==='applied'&&activeDecision(state))void updated?.();
   return true;
  }
  async function checkDecision(state){
   const view=activeDecision(state),job=state?.job;
   if(!view||job?.phase!=='waiting')return;
   const control=job.control=new AbortController();job.phase='checking';view.paint();
   let notice=decisionReadFailure;
   try{
    const result=await read(signal=>rpc('erp_check_official_resignation_decision',decisionArgs(state,job),signal),control);
    if(activeDecision(state)!==view||state.job!==job||job.control!==control)return;
    if(consumeDecision(state,job,result))return;
    if(result?.state==='pending'&&result.operation_id===job.id&&result.request_id===job.request&&result.action===job.action)
     notice='아직 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.';
   }catch(error){if(error?.code==='42501')notice='현재 권한으로 처리 결과를 확인할 수 없습니다.';}
   finally{
    if(job.control===control){
     job.control=null;job.phase='waiting';job.notice=notice;
     if(state.job===job)activeDecision(state)?.paint();
    }
   }
  }
  async function sendDecision(state,job,effective,rejection){
   let timer;
   try{
    const result=await Promise.race([
     rpc('erp_apply_official_resignation_decision',{...decisionArgs(state,job),p_effective:effective,p_rejection:rejection}),
     new Promise((_,reject)=>{timer=root.setTimeout(()=>reject(Error('RESIGNATION_DECISION_TIMEOUT')),10000);})
    ]);
    if(consumeDecision(state,job,result))return;
   }catch(_){}
   finally{root.clearTimeout(timer);}
   if(state.job!==job)return;
   job.phase='waiting';job.notice=decisionReadFailure;
   if(activeDecision(state))void checkDecision(state);
  }
  function editRequest(row,reject,returnFocus){
   const action=reject?'reject':row.registered?'link':'apply';
   const caption=decisionActions[action].caption;
   const op=open(caption,returnFocus);if(!op)return;
   const {c,current,field,message}=op;
   const state=decisionState(c);
   if(!state||!uuid(row.id)){message.textContent='현재 조합과 접수 정보를 확인하지 못했습니다.';return;}
   field.append(node('p',row.name+' · '+row.role+(row.scope?' · '+scope(row.scope):''),'fw-bold'));
   if(!reject){
    if(row.scope!=='chair_only'&&Number(row.boundary?.min_count)>0&&Number(row.boundary?.active_count)<=Number(row.boundary?.min_count))
     field.append(node('p',`현재 재임 ${row.boundary.active_count}명(최소 ${row.boundary.min_count}명)입니다.`,'alert alert-warning py-2'));
    if(row.election_open)field.append(node('p','진행 중인 선거가 있습니다. 후임 위촉 일정과 퇴임일을 확인해 주세요.','alert alert-warning py-2'));
    if(row.registered&&row.scope==='chair_only')field.append(node('p','이사장 자격만 중지하며 이사 자격은 유지합니다.','small text-secondary'));
   }
   const date=node('input',null,'form-control'),reason=node('textarea',null,'form-control');
   const fieldLabel=node('label',reject?'반려 사유':'사임 효력일','d-block fw-bold');
   if(!reject){date.type='date';date.min=row.term_start_date||'';date.max=row.term_end_date||today();date.value=row.requested_on>=date.min&&row.requested_on<=date.max?row.requested_on:'';date.required=true;fieldLabel.append(date);}
   else{reason.rows=3;reason.required=true;reason.maxLength=300;fieldLabel.append(reason);}
   field.append(fieldLabel);
   const controls=node('div',null,'d-flex flex-wrap justify-content-end gap-2 mt-3');
   const back=()=>void queue(undefined,op.returnFocus);
   const retry=button('결과 다시 확인',()=>void checkDecision(state));retry.hidden=true;
   const commit=button(caption,()=>{
    if(!current()||state.job||!(reject?reason:date).reportValidity()||(reject&&!reason.value.trim()))return;
    const effective=reject?null:date.value,rejection=reject?reason.value.trim():null;
    const job={id:root.crypto.randomUUID(),request:row.id,action,phase:'sending'};
    try{
     root.sessionStorage.setItem(state.key,JSON.stringify({id:job.id,request:job.request,action}));
    }catch(_){message.textContent='결과를 다시 확인하려면 브라우저 저장소가 필요합니다. 요청은 보내지 않았습니다.';return;}
    state.job=job;state.last=null;paint();void sendDecision(state,job,effective,rejection);
   },'btn btn-sm btn-primary');
   function paint(result){
    if(!current())return;
    const last=state.last?.request===row.id&&state.last.action===action?state.last:null;
    const job=state.job;
    message.textContent=decisionNotice({job,last});
    commit.disabled=!!job||last?.state==='applied'||last?.state==='changed';date.disabled=commit.disabled;reason.disabled=commit.disabled;
    paintDecisionRetry(retry,job);
    if(result?.state==='applied'||result?.state==='changed'){
     field.replaceChildren(button('접수 목록으로',back));
     if(result.state==='applied'&&row.registered&&!reject){
      const link=node('a','등기·변경신고 열기','btn btn-sm btn-primary ms-2');link.href='/erp/registry.html?kind=resignation&official='+encodeURIComponent(row.official);field.append(link);
     }
    }
   }
   controls.append(button('접수 목록으로',back),retry,commit);
   field.append(controls);
   setDecisionView(op,state,paint);paint();
  }
  function actingState(c){
   if(!uuid(c.actorId)||!uuid(c.coop))return null;
   const owner=c.actorId+':'+c.coop,key='erp:acting-chair-order-receipt:v1:'+owner;
   let state=actingOrders.get(key);
   if(!state){
    state={key,operationKey:'erp:acting-chair-order-operation:v1:'+owner,coop:c.coop,actor:c.actorId,job:null};
    try{
     const saved=root.sessionStorage.getItem(key);
     if(uuid(saved)){
      state.job={id:saved,phase:'waiting'};
      // Keep the original UUID-only key readable by an already open or rolled-back version.
      const details=JSON.parse(root.sessionStorage.getItem(state.operationKey));
      if(details?.id===saved&&['save','clear'].includes(details.kind)){
       state.job.kind=details.kind;
       if(uuid(details.orderVersion))state.job.orderVersion=details.orderVersion;
      }
     }
    }catch(_){}
    actingOrders.set(key,state);
   }
   return state;
  }
  const argsFor=(state,job)=>({p_coop:state.coop,p_expected_actor:state.actor,p_request_id:job.id});
  async function sendOrder(state,job){
   let timer,result;
   try{
    const scope={...argsFor(state,job),p_order_version:job.orderVersion};
    const request=job.kind==='clear'?rpc('erp_clear_official_acting_chair_request',scope):
     rpc('erp_apply_official_acting_chair_request_v2',{...scope,p_minutes:job.sent.minutes,p_ranks:job.sent.ranks});
    result=await Promise.race([
     request,
     new Promise((_,reject)=>{timer=root.setTimeout(()=>reject(Error('ACTING_ORDER_WRITE_TIMEOUT')),10000);})
    ]);
   }catch(_){}
   finally{root.clearTimeout(timer);}
   const view=activeActing;
   if(state.job!==job)return;
   job.phase='waiting';
   if(view?.state!==state||!view.current())return;
   busy=false;
   if(result?.state!=='pending'&&view.consume(job,result))return;
   void view.resume();
  }
  async function acting(_requestId,returnFocus){
   const op=open('이사회 직무대행 순서',returnFocus);if(!op)return;
   const {c,current,field,message}=op,state=actingState(c);
   if(!state){message.textContent='현재 조합과 계정을 확인하지 못했습니다.';return;}
   let inputsReady=false,documents=null,entries=[],optionRead=null,checkRead=null,lastConfirmed=null,orderVersion=null,nextNotice=null;
   let hasOrder=false,confirming=false,clearConfirmed=false;
   const empty='연결할 확정 이사회 의사록 또는 재임 이사가 없습니다.';
   const conflict='다른 탭에서 지정 순서가 바뀌었습니다.';
   const controls=node('div');
   const save=button('지정 순서 저장',submit,'btn btn-sm btn-primary');save.hidden=true;
   const clearAll=button('전체 해제',askClear,'btn btn-sm btn-outline-danger');clearAll.hidden=true;
   const retryOptions=button('다시 조회',()=>void loadOptions());retryOptions.hidden=true;
   const retryCheck=button('결과 다시 확인',()=>void resume());retryCheck.hidden=true;
   const actions=node('div',null,'d-flex flex-wrap gap-2');
   actions.append(save,clearAll,retryOptions,retryCheck);field.append(controls,actions);
   const selection=()=>orderSnapshot(documents?.value,entries.filter(x=>x.set.value).map(x=>({official:x.dir.id,priority:x.set.value})));
   function sync(){
    const job=state.job,locked=!!job||!!optionRead||confirming||!orderVersion;
    if(documents)documents.disabled=locked||!inputsReady;
    for(const {set} of entries)set.disabled=locked||!inputsReady;
    save.disabled=locked||!inputsReady;save.hidden=!inputsReady;
    clearAll.disabled=locked||!hasOrder;clearAll.hidden=!hasOrder;
    retryCheck.hidden=!job||job.phase==='sending'||(job.phase==='verify'&&!!optionRead);
    retryCheck.disabled=job?.phase==='checking';
   }
   controls.addEventListener('change',()=>{
    if(!state.job&&(clearConfirmed||(lastConfirmed&&!sameOrder(lastConfirmed,selection())))){
     lastConfirmed=null;clearConfirmed=false;message.textContent='';
    }
   });
   function clearOptions(){
    if(controls.contains(document.activeElement))op.dismiss.focus({preventScroll:true});
    controls.replaceChildren();documents=null;entries=[];inputsReady=false;orderVersion=null;hasOrder=false;lastConfirmed=null;clearConfirmed=false;
   }
   function render(options){
    const {minutes,directors}=options;
    clearOptions();orderVersion=options.order_version;hasOrder=options.has_order;
    inputsReady=minutes.length>0&&directors.length>0;
    if(!inputsReady)return;
    documents=node('select',null,'form-select mb-3');
    const label=node('label','직무대행 순서를 의결한 이사회 의사록','d-block fw-bold');
    documents.append(new Option('의사록 선택',''));
    for(const m of minutes)documents.append(new Option(m.title+' · '+m.meeting_date,m.id));
    documents.value=directors.find(d=>d.decision)?.decision||'';label.append(documents);controls.append(label);
    for(const dir of directors){
     const line=node('label',dir.name,'d-flex justify-content-between align-items-center gap-2 mb-2');
     const set=node('select',null,'form-select w-auto');set.setAttribute('aria-label',dir.name+' 우선순위');
     set.append(new Option('지정 없음',''));
     for(let i=1;i<=Math.min(25,directors.length);i++)set.append(new Option(String(i)+'순위',String(i)));
     // A departed director can leave a gap. Do not turn a stored rank into an unassignment.
     const savedPriority=String(dir.priority??'');
     if(savedPriority&&![...set.options].some(option=>option.value===savedPriority))
      set.append(new Option(savedPriority+'순위',savedPriority));
     set.value=savedPriority;line.append(set);controls.append(line);entries.push({dir,set});
    }
   }
   function clear(job){
    if(state.job!==job)return;
    try{if(root.sessionStorage.getItem(state.key)===job.id)root.sessionStorage.removeItem(state.key);}catch(_){}
    try{if(JSON.parse(root.sessionStorage.getItem(state.operationKey))?.id===job.id)root.sessionStorage.removeItem(state.operationKey);}catch(_){}
    state.job=null;
   }
   function draftFor(data,job){
    if(!inputsReady||data.order_version!==job.orderVersion||data.has_order!==hasOrder)return null;
    const minutes=documents.value,directors=new Map(data.directors.map(d=>[String(d.id),d]));
    if((minutes&&!data.minutes.some(m=>m.id===minutes))||directors.size!==entries.length)return null;
    const ranks=new Map();
    for(const {dir,set} of entries){
     const id=String(dir.id),source=directors.get(id),rank=set.value;
     if(!source||(rank&&Number(rank)>Math.min(25,directors.size)&&String(source.priority??'')!==rank))return null;
     ranks.set(id,rank);
    }
    return {minutes,ranks};
   }
   const resultLabel=job=>job.kind==='clear'?'해제 결과':job.kind==='save'?'저장 결과':'직무대행 순서 요청 결과';
   async function loadOptions(job=null){
    if(!current()||optionRead||(job&&state.job!==job))return;
    const control=optionRead=new AbortController();
    const fresh=()=>current()&&optionRead===control&&(!job||state.job===job);
    if(document.activeElement===retryOptions||document.activeElement===retryCheck)op.dismiss.focus({preventScroll:true});
    retryOptions.hidden=true;lastConfirmed=null;
    message.textContent=job?(job.receipt?.operation==='clear'?'전체 해제 후 현재 순서를 확인하고 있습니다.':
     job.receipt?.operation==='not_applied'?'현재 지정 순서를 확인하고 있습니다.':
      '저장된 의사록과 우선순위를 확인하고 있습니다.'):(nextNotice?.loading||'이사회 의사록과 재임 이사를 확인하고 있습니다.');
    sync();
    try{
     const data=await read(signal=>rpc('erp_get_official_acting_chair_options',{p_coop:state.coop},signal),control);
     if(!fresh())return;
     if(!Array.isArray(data?.minutes)||!Array.isArray(data?.directors)||!uuid(data.order_version)||typeof data.has_order!=='boolean')
      throw Error('ACTING_OPTIONS_INVALID');
     const notApplied=job?.receipt?.operation==='not_applied';
     const hadInputs=inputsReady,keep=notApplied?draftFor(data,job):null;
     render(data);
     if(notApplied){
      if(keep&&inputsReady){
       documents.value=keep.minutes;
       for(const {dir,set} of entries)set.value=keep.ranks.get(String(dir.id));
      }
      const versionChanged=job.orderVersion&&job.orderVersion!==orderVersion;
      const notice=job.receipt.notice;
      clear(job);
      message.textContent=versionChanged?(inputsReady?conflict+' 이전 요청은 반영되지 않았으며 최신 순서를 표시했습니다.':conflict+' '+empty):
       (hadInputs&&!keep?(inputsReady?'선택할 수 있는 의사록 또는 재임 이사가 바뀌었습니다. 현재 선택 내용을 다시 확인해 주세요.':empty):notice);
     }else if(job?.receipt?.operation==='clear'){
      clearConfirmed=!hasOrder&&orderVersion===job.receipt.orderVersion;
      clear(job);
      message.textContent=clearConfirmed?'직무대행 순서를 모두 해제했습니다.':
       (hasOrder?'전체 해제 이후 지정 순서가 바뀌었습니다. 현재 순서를 확인해 주세요.':
        '전체 해제 이후 지정 순서가 바뀌었습니다. 현재 지정된 순서는 없습니다.');
     }else if(job){
      const confirmed=storedOrder(data);
      // Compare the current server values, not the user's visible draft or
      // merely an HTTP success. Another administrator may have since saved.
      const matches=sameOrder(confirmed,job.receipt)&&sameOrder(selection(),confirmed);
      if(matches)lastConfirmed=confirmed;
      clear(job);
      message.textContent=matches?'이사회 지정 순서를 저장했습니다.':
       (inputsReady?'이전 요청은 저장됐지만 현재 지정 순서가 달라졌습니다. 최신 값을 표시했습니다.':
        '이전 요청은 저장됐지만, 현재 연결할 확정 이사회 의사록 또는 재임 이사가 없습니다.');
     }else{
      message.textContent=inputsReady?(nextNotice?.shown||''):(nextNotice?.empty||empty);
      nextNotice=null;
     }
    }catch(error){
     if(!fresh())return;
     if(job)message.textContent=resultLabel(job)+'는 확인했지만 현재 지정 순서를 조회하지 못했습니다. 다시 확인해 주세요.';
     else{
      clearOptions();
      message.textContent=nextNotice?.failed||(error?.code==='ERP_READ_TIMEOUT'?'의사록과 재임 이사 조회가 지연되었습니다.':'의사록과 재임 이사를 불러오지 못했습니다.');
      retryOptions.hidden=false;
     }
    }finally{
     if(optionRead===control){optionRead=null;if(current())sync();}
    }
   }
   function consume(job,result){
    if(!current()||state.job!==job)return false;
    if(result?.state==='applied'&&result.operation==='clear'){
     if(job.kind==='save'||!uuid(result.order_version))return false;
     job.kind='clear';job.receipt={operation:'clear',orderVersion:result.order_version};
     job.phase='verify';void loadOptions(job);return true;
    }
    if(result?.state==='applied'){
     if(job.kind==='clear')return false;
     const receipt=orderSnapshot(result.minutes,result.ranks);
     if(!receipt||(job.sent&&!sameOrder(job.sent,receipt)))return false;
     job.kind='save';job.receipt=receipt;job.phase='verify';void loadOptions(job);return true;
    }
    if(result?.state==='pending'){
     job.phase='waiting';message.textContent=job.kind==='clear'?'아직 전체 해제를 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.':
      job.kind==='save'?'아직 저장을 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.':
       '아직 직무대행 순서 요청을 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.';sync();return true;
    }
    if(result?.state==='rejected'&&['order_changed','changed'].includes(result.reason)){
     nextNotice=result.reason==='order_changed'?{
      loading:conflict+' 최신 순서를 불러오고 있습니다.',
      shown:conflict+(job.kind==='clear'?' 해제하지 않고 최신 순서를 표시했습니다.':' 최신 순서를 표시했습니다.'),
      empty:conflict+' '+empty,failed:conflict+' 최신 순서를 불러오지 못했습니다.'
     }:{shown:'재임 이사 상태가 바뀌었습니다. 현재 선택 내용을 다시 확인해 주세요.'};
     clearOptions();clear(job);void loadOptions();return true;
    }
    if(result?.state==='rejected'&&result.reason==='no_order'){
     const noOrder='해제할 지정이 없습니다.';
     nextNotice={shown:noOrder,empty:noOrder};
     clearOptions();clear(job);void loadOptions();return true;
    }
    const rejected=result?.state==='rejected'&&result.reason==='invalid';
    if(result?.state!=='not_applied'&&!rejected)return false;
    const notice=rejected?'선택한 의사록과 우선순위를 확인해 주세요.':
     (job.kind==='clear'?'해제되지 않은 것을 확인했습니다. 다시 하려면 전체 해제를 눌러 주세요.':
      job.kind==='save'?'저장되지 않은 것을 확인했습니다. 선택 내용을 확인한 뒤 저장해 주세요.':
       '이전 직무대행 순서 요청이 반영되지 않았습니다. 현재 순서를 확인해 주세요.');
    job.receipt={operation:'not_applied',notice};job.phase='verify';void loadOptions(job);
    return true;
   }
   async function resume(){
    const job=state.job;
    if(!current()||!job)return;
    if(job.phase==='verify'){await loadOptions(job);return;}
    if(job.phase!=='waiting'||checkRead)return;
    const control=checkRead=new AbortController();job.phase='checking';
    message.textContent=(job.kind==='clear'?'전체 해제 결과':resultLabel(job))+'를 확인하고 있습니다.';sync();
    try{
     const result=await read(signal=>rpc('erp_check_official_acting_chair_request',argsFor(state,job),signal),control);
     if(!current()||checkRead!==control||state.job!==job)return;
     if(consume(job,result))return;
     throw Error('ACTING_ORDER_RESULT_UNAVAILABLE');
    }catch(_){
     if(current()&&checkRead===control&&state.job===job)
      message.textContent=resultLabel(job)+'를 확인하지 못했습니다. 다시 확인해 주세요.';
    }finally{
     if(checkRead===control){
      checkRead=null;
      if(job.phase==='checking')job.phase='waiting';
      if(current())sync();
     }
    }
   }
   function startRequest(details){
    const job={id:root.crypto.randomUUID(),...details,phase:'sending'};
    try{root.sessionStorage.setItem(state.key,job.id);}catch(_){
     message.textContent='결과를 다시 확인하려면 브라우저 저장소가 필요합니다. 요청은 보내지 않았습니다.';return;
    }
    try{root.sessionStorage.setItem(state.operationKey,JSON.stringify({id:job.id,kind:job.kind,orderVersion:job.orderVersion}));}catch(_){}
    state.job=job;lastConfirmed=null;clearConfirmed=false;busy=true;
    message.textContent=job.kind==='clear'?'직무대행 순서를 해제하고 있습니다.':'이사회 직무대행 순서를 저장하고 있습니다.';
    sync();void sendOrder(state,job);
   }
   function submit(){
    if(!current()||busy||state.job||optionRead||confirming||!inputsReady||!orderVersion)return;
    const sent=selection();
    if(!sent){
     message.textContent=hasOrder&&docsAndNoRanks()?'지정을 모두 없애려면 전체 해제를 눌러 주세요.':
      '의사록과 의결된 우선순위를 선택해 주세요.';
     return;
    }
    startRequest({kind:'save',sent,orderVersion});
   }
   const docsAndNoRanks=()=>uuid(documents?.value)&&!entries.some(x=>x.set.value);
   async function askClear(){
    if(!current()||busy||state.job||optionRead||confirming||!hasOrder||!orderVersion||!root.CoopDialog?.confirm)return;
    const observed=orderVersion;
    confirming=true;
    try{
     const answer=root.CoopDialog.confirm('지정된 직무대행 순서를 모두 해제할까요?',{
      title:'직무대행 순서 전체 해제',confirmText:'전체 해제',cancelText:'취소'
     });
     sync();
     if(await answer!==true||!current()||!confirming||busy||state.job||optionRead||!hasOrder||orderVersion!==observed)return;
     startRequest({kind:'clear',orderVersion:observed});
    }catch(_){}
    finally{
     if(current()){confirming=false;sync();if(!state.job&&!clearAll.hidden)clearAll.focus({preventScroll:true});}
    }
   }
   function cancel(){
    if(confirming){confirming=false;root.CoopDialog?.cancelAll?.(root);}
    const options=optionRead,check=checkRead;optionRead=null;checkRead=null;
    options?.abort();
    if(check){if(state.job?.phase==='checking')state.job.phase='waiting';check.abort();}
   }
   activeActing={state,current,consume,resume,cancel};
   if(state.job){
    if(state.job.phase==='sending'){busy=true;message.textContent=state.job.kind==='clear'?
     '직무대행 순서를 해제하고 있습니다.':'이사회 직무대행 순서를 저장하고 있습니다.';}
    sync();await resume();
   }else await loadOptions();
  }
  return Object.freeze({queue,acting,close,busy:()=>busy});
 }
 root.OfficialResignAdmin=Object.freeze({attach,version});
})(window);
