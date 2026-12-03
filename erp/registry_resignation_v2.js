/* Authority ends on the effective date, or on activation of a successor chair. */
(function(root){
 'use strict';
 const stages={eligible:'',registered:'등기 대기',signed:'사임서 등록',completed:'등기 완료',legacy:'기존 사임 기록'};
 const successorNotice='후임 이사장을 임원 관리에 먼저 선임·등록한 뒤 시청 변경신고서와 변경 후 임원명부를 작성·출력할 수 있습니다.';
 const lockedNotice='완성 서류가 출력되어 사임 등록을 변경·취소할 수 없습니다.';
 const date=v=>root.CoopRegistryModel.date(v);
 const key=v=>String(v||'');
 const mime={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'};
 const errors={
  REGISTRY_RESIGNATION_DENIED:'현재 조합의 등기 업무 권한을 확인해 주세요.',
  REGISTRY_RESIGNATION_OFFICIAL:'현재 조합의 등기 임원을 다시 확인해 주세요.',
  REGISTRY_RESIGNATION_CHANGED:'다른 곳에서 사임 건이나 임원 정보가 바뀌었습니다. 임원을 다시 선택해 주세요.',
  REGISTRY_RESIGNATION_DOCUMENT:'등록할 서명·날인 사임서 파일을 확인해 주세요.',
  REGISTRY_RESIGNATION_DRAFT:'사임 효력일과 사유를 확인해 주세요.',
  REGISTRY_RESIGNATION_DATE:'사임 효력일은 해당 임기 안의 날짜로 입력해 주세요.',
  OFFICIAL_PORTAL_REQUEST_PENDING:'임원 관리의 사임 접수에서 등기 절차로 먼저 연결해 주세요.',
  REGISTRY_RESIGNATION_LOCKED:lockedNotice,
  REGISTRY_RESIGNATION_SUCCESSOR_REQUIRED:successorNotice,
  REGISTRY_RESIGNATION_SUCCESSOR_ACTIVE:'활성 후임 이사장이 있어 전임 이사장의 사임 등록을 취소할 수 없습니다.',
  REGISTRY_RESIGNATION_COMPLETION_DATE:'등기 완료일은 사임 효력일 이후부터 오늘까지의 날짜로 입력해 주세요.',
  REGISTRY_RESIGNATION_COMPLETION:'서명·날인한 사임서와 실제 등기 완료일을 확인해 주세요.'
 };
 function attach(config){
  const $=id=>document.getElementById(id),section=$('registryResignation'),select=$('official_resignation'),effective=$('resignationEffective'),
    reason=$('resignationReason'),file=$('resignationFile'),completion=$('resignationCompleted'),status=$('resignationStatus');
  const bucket='official-documents';
  let revision=0,org='',items=[],row=null,busy=false,loading=false,selected=false,request=null,retryUpload=null,needsRefresh=false,election=null,electionRequest=null,electionChecked=false;
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const scope=()=>{const c=config.context();return c.authorized&&c.visible&&c.coop&&c.owner?c.coop+'|'+c.owner:'';};
  const on=()=>!section.hidden&&!!scope()&&scope()===org;
  const pending=()=>!!row?.revision&&!row.completed_on&&!row.legacy;
  const clean=()=>!!row?.revision&&effective.value===row.effective_on&&reason.value.trim()===row.reason;
  const locked=()=>!!(row?.document_output_at||row?.signed_at||row?.completed_on);
  const valid=()=>date(effective.value)&&effective.value>=effective.min&&effective.value<=effective.max&&!!reason.value.trim();
  const message=value=>{status.textContent=value||'';};
  function redraw(){
   const chosen=!!row,staged=!!row?.revision,signed=!!row?.signed_at,done=!!row?.completed_on;
   select.disabled=busy||loading;
   const portal=row?.portal_request;
   $('resignationDraft').hidden=!chosen||row.legacy||!!portal;
   effective.readOnly=reason.readOnly=locked()||busy;
   effective.min=row?.term_start_date||'';effective.max=row?.term_end_date||'';
   $('resignationSave').hidden=staged;$('resignationSave').disabled=busy||!chosen||!!portal||row?.eligible!==true||!valid();
   const update=$('resignationUpdate'),cancel=$('resignationCancel'),lock=$('resignationLock'),successor=$('resignationSuccessor'),notice=$('resignationPortal'),stepper=$('resignationStepper');
   if(update){update.hidden=!staged||locked();update.disabled=busy||clean()||!valid();}
   if(cancel){cancel.hidden=!staged||locked()||!!row?.cancel_blocked;cancel.disabled=busy;}
   if(lock){lock.hidden=!locked()&&!row?.cancel_blocked;lock.textContent=locked()?lockedNotice:row?.cancel_blocked?errors.REGISTRY_RESIGNATION_SUCCESSOR_ACTIVE:'';}
   if(successor){successor.hidden=!row?.successor_required;successor.textContent=row?.successor_required?successorNotice:'';}
   if(notice){notice.hidden=!portal;const detail=notice.querySelector('p'),link=notice.querySelector('a');
    if(portal){detail.textContent='포털 사임 접수 대기 · 희망 효력일 '+portal.requested_effective_date+' · '+portal.reason;link.href='/erp/officials_admin.html?resignationRequest='+encodeURIComponent(portal.id);}}
   if(stepper){stepper.hidden=!chosen||!!portal;const at=done?4:signed?3:staged?2:1;
    [...stepper.children].forEach((n,i)=>{n.dataset.stage=i+1<at?'done':i+1===at?'current':'next';if(i+1===at)n.setAttribute('aria-current','step');else n.removeAttribute('aria-current');});}
   $('resignationAttachment').hidden=!pending()||signed||!clean();
   $('resignationAttach').disabled=busy||!file.files?.length||!clean();const copies=$('resignationCopies');if(copies){copies.hidden=!clean()||!row?.successor_required;copies.disabled=busy;}
   $('resignationCompletion').hidden=!staged||!signed;
   $('resignationEvidence').textContent=signed?'등록된 사임서: '+row.signed_name:'';
   completion.readOnly=done||busy;completion.min=row?.effective_on||'';completion.max=today();
   file.disabled=busy;
   $('resignationFinish').hidden=done;$('resignationFinish').disabled=busy||!signed||!date(completion.value)||completion.value>today()||completion.value<(row?.effective_on||'');
  }
  function clearSelection(){
   row=null;election=null;electionChecked=false;effective.value='';reason.value='';file.value='';completion.value='';retryUpload=null;
   redraw();
  }
  function stop(clear=false){
   revision++;request?.abort();request=null;electionRequest?.abort();electionRequest=null;busy=false;loading=false;
   if(clear){org='';items=[];selected=false;needsRefresh=false;select.replaceChildren(new Option('등기 임원 선택',''));clearSelection();message('');}
  }
  async function call(action,{id=select.value,stamp=row?.revision||null,values={},signal,coop=config.context().coop}={}){
   let q=config.client().rpc('erp_registry_resignation',{p_action:action,p_coop:coop,p_official:id||null,p_revision:stamp,p_values:values});
   if(signal)q=q.abortSignal(signal);
   const {data,error}=await q;
   if(error)throw error;
   if(!data||data.coop_id!==coop||(action!=='list'&&key(data.official_id)!==id))throw Error('RESULT_SCOPE');
   return data;
  }
  function drawList(){
   const value=select.value;
   select.replaceChildren(new Option('등기 임원 선택',''),...items.map(item=>
    new Option(item.name+' · '+item.role+(item.portal_request?' · 포털 사임 접수 대기':stages[item.stage]?' · '+stages[item.stage]:''),key(item.id))));
   if(items.some(i=>key(i.id)===value))select.value=value;
  }
  async function list(force=false){
   if(section.hidden||!scope()||busy||loading||selected&&!force)return;
   if(org!==scope()){stop(true);org=scope();}
   const id=++revision,controller=new AbortController();request=controller;
   const current=()=>id===revision&&on();
   let loaded=false;
   loading=true;redraw();$('resignationRetry').hidden=true;message('등기 임원을 불러오고 있습니다.');
   try{
    const data=await call('list',{signal:controller.signal});
    if(!current())return;
    if(!Array.isArray(data.officials))throw Error('RESULT_SCOPE');
    items=data.officials;selected=loaded=true;drawList();message(items.length?'':'선택할 등기 임원이 없습니다.');
   }catch(error){if(current()){$('resignationRetry').hidden=false;message(errors[error.message]||'등기 임원 목록을 불러오지 못했습니다.');}}
   finally{if(id===revision){request=null;loading=false;redraw();}}
   const entry=config.requested?.();
   if(!loaded||!current()||!entry||select.value)return;
   if(!items.some(i=>key(i.id)===entry)){
    message('선택한 임원을 현재 조합의 사임 대상 목록에서 찾지 못했습니다.');
    return;
   }
   select.value=entry;config.entryUsed?.();await choose();
  }
  function accept(data){
   row=data;effective.value=row.effective_on||'';reason.value=row.reason||'';
   file.value='';retryUpload=null;completion.value=row.completed_on||'';
   const item=items.find(entry=>key(entry.id)===key(row.official_id));
   if(item){item.stage=row.completed_on?'completed':row.signed_at?'signed':row.revision?'registered':row.legacy?'legacy':'eligible';item.portal_request=row.portal_request;}
   drawList();redraw();config.onChange();
  }
  async function readElection(id,signal){
   const {coop}=config.context(),client=config.client(),model=root.CoopRegistryModel;
   const [charter,officers]=await Promise.all([
    client.from('site_documents').select('content').eq('coop_id',coop).eq('category','doc').eq('is_active',true)
      .eq('is_current',true).ilike('title','%정관%').limit(2).abortSignal(signal),
    client.from('coop_officials').select('id,coop_id,member_id,role,category,status,term_start_date,term_end_date,real_end_date',{count:'exact'})
      .eq('coop_id',coop).eq('category','executive').eq('status','active').order('id').range(0,499).abortSignal(signal)
   ]);
   if(signal.aborted||charter.error||officers.error||charter.data?.length!==1||!Array.isArray(officers.data)||
      officers.data.length!==officers.count||typeof charter.data[0].content!=='string')return null;
   const paper=document.createElement('template');paper.innerHTML=charter.data[0].content.replace(/<[^>]+>/gu,' ');
   const minimum=model.charterOfficerMinimum(paper.content.textContent);
   return model.resignationElection(officers.data,today(),id,coop,minimum);
  }
  function checkElection(id){
   electionRequest?.abort();const controller=new AbortController();electionRequest=controller;
   const current=()=>on()&&select.value===id&&electionRequest===controller;
   void readElection(id,controller.signal).then(proof=>{
    if(current())election=proof;
   },()=>{}).finally(()=>{
    if(!current())return;
    electionChecked=true;electionRequest=null;config.onElectionChange?.();
   });
  }
  async function choose(){
   if(!on()||busy)return;
   const id=select.value,prior=key(row?.official_id);
   if(dirty()&&prior&&id!==prior){
    select.value=prior;
    if(!await root.CoopDialog.confirm('저장하지 않은 사임 초안을 버리고 임원을 바꿀까요?')||!on()||select.value!==prior)return;
    select.value=id;
   }
   needsRefresh=false;stop();clearSelection();config.onChange();
   if(!id){message('');return;}
   const turn=++revision,controller=new AbortController();request=controller;
   const current=()=>on()&&revision===turn&&select.value===id;
   loading=true;redraw();message('선택한 임원의 사임 건을 확인하고 있습니다.');
   try{
    const data=await call('get',{id,stamp:null,signal:controller.signal});
    if(current()){
     accept(data);message(data.completed_on?'등기 완료 및 사임 반영이 끝난 건입니다.':data.legacy?'임원 관리에서 이미 사임 처리한 기록입니다.':data.revision?'사임이 등록되었습니다. 등기 완료를 기다리고 있습니다.':'');
     checkElection(id);
    }
   }catch(error){if(current()){message(errors[error.message]||'사임 건을 불러오지 못했습니다. 임원을 다시 선택해 주세요.');select.value='';}}
   finally{if(turn===revision){loading=false;request=null;redraw();}}
  }
  function activeInputs(){
   return [effective.value,reason.value.trim()];
  }
  function dirty(){return !!row&&!row.legacy&&!locked()&&!row.portal_request&&(row.revision?!clean():!!effective.value||!!reason.value.trim());}
  async function write(work){
   if(!on()||!row||busy||loading)return;
   const turn=++revision,ctx=config.context(),id=select.value,stamp=row.revision;
   const current=()=>on()&&turn===revision&&select.value===id;
   busy=true;redraw();
   const submit=(action,values)=>call(action,{id,stamp,values,coop:ctx.coop});
   try{const done=await work(submit,current,ctx,id);if(current()&&done){accept(done.data);message(done.message);}
    else if(done&&scope()===org&&select.value===id)needsRefresh=true;}
   catch(error){if(current())message(errors[error.message]||'처리 결과를 확인하지 못했습니다. 같은 작업을 다시 눌러 주세요.');}
   finally{if(turn===revision){busy=false;redraw();}}
  }
  async function upload(submit,current,ctx,id){
   if(!pending()||!clean()||row.signed_at)return;
   const f=file.files?.[0],ext=mime[f?.type];
   if(!f||!ext||!f.size||f.size>10485760){message('PDF, JPG, PNG 파일을 10MB 이하로 선택해 주세요.');return;}
   const head=new Uint8Array(await f.slice(0,8).arrayBuffer());
   const isPdf=ext==='pdf'&&new TextDecoder().decode(head.slice(0,5))==='%PDF-',
     isPng=ext==='png'&&head.join(',')==='137,80,78,71,13,10,26,10',
     isJpg=ext==='jpg'&&head[0]===255&&head[1]===216&&head[2]===255;
   if(!isPdf&&!isPng&&!isJpg){message('선택한 사임서 파일의 형식을 확인해 주세요.');return;}
   if(!current())return;
   retryUpload=retryUpload?.file===f?retryUpload:{file:f,path:ctx.coop+'/resignations/'+id+'/registry-'+crypto.randomUUID()+'.'+ext};
   const path=retryUpload.path,s=config.client().storage.from(bucket);
   const u=await s.upload(path,f,{contentType:f.type,upsert:false,cacheControl:'0'});
   if(u.error&&!/already exists|duplicate|409/i.test(String(u.error.statusCode||'')+' '+u.error.message))throw u.error;
   if(!current())return;
   const data=await submit('attach',{path,filename:f.name.normalize('NFC')});
   return {data,message:'서명·날인한 사임서를 등록했습니다.'};
  }
  $('resignationRetry').onclick=()=>void list(true);select.onchange=()=>void choose();
  for(const n of [effective,reason,file,completion])n.addEventListener('input',()=>{redraw();if(n===effective||n===reason)config.onChange();});
  $('resignationSave').onclick=()=>write(async (submit,current)=>{
   const [day,why]=activeInputs();
   if(!valid()){message(errors.REGISTRY_RESIGNATION_DATE);return;}
   const prompt=day>today()?'임원이 실제로 사임 의사를 밝혔나요? 사임 효력일까지는 임원 자격이 유지됩니다.':'임원이 실제로 사임 의사를 밝혔나요? 등록 즉시 ERP 임원 자격이 중지됩니다.';
   if(!await root.CoopDialog.confirm(prompt,
     {confirmText:'사임 등록'})||!current())return;
   const data=await submit('register',{effective_on:day,reason:why});return {data,message:data.officer_status==='active'?'미래 사임 효력일을 등록했습니다.':'사임을 등록했습니다.'};
  });
  if($('resignationUpdate'))$('resignationUpdate').onclick=()=>write(async submit=>{
   if(!pending()||locked()||!valid())return;
   const [day,why]=activeInputs();return {data:await submit('update',{effective_on:day,reason:why}),message:'사임 등록 내용을 수정했습니다.'};
  });
  if($('resignationCancel'))$('resignationCancel').onclick=()=>write(async(submit,current)=>{
   if(!pending()||locked()||row.cancel_blocked)return;
   if(!await root.CoopDialog.confirm('사임 등록을 취소하고 임원 자격을 되돌릴까요?',{confirmText:'사임 등록 취소'})||!current())return;
   return {data:await submit('cancel',{}),message:'사임 등록을 취소했습니다.'};
  });
  $('resignationAttach').onclick=()=>write(upload);
  $('resignationFinish').onclick=()=>write(async (submit,current)=>{
   const day=completion.value;
   if(!date(day))return;
   if(!await root.CoopDialog.confirm('실제 등기가 완료됐나요? 확인하면 사임 효력일 '+row.effective_on+'로 임원 원장에 반영합니다.',
     {confirmText:'등기 완료 및 사임 반영'})||!current()||completion.value!==day)return;
   return {data:await submit('complete',{completed_on:day}),message:'등기 완료를 기록하고 임원 사임을 반영했습니다.'};
  });
  return {
   show(visible){
    section.hidden=!visible;
    if(visible&&scope()){
     if(org!==scope()){stop(true);org=scope();}
     if(needsRefresh&&select.value&&!busy&&!loading&&!dirty()){void choose();return;}
     if(row&&select.value&&!electionChecked&&!electionRequest&&!loading)checkElection(select.value);
     void list();
    }else if(loading||electionRequest)stop();
   },
   leave:stop,dirty,busy:()=>busy,legacy:()=>!!row?.legacy&&on(),
   reset(){stop(true);if(!section.hidden)void list();},
   target(){return row&&on()?{officialId:key(row.official_id),name:row.name,role:row.role,status:row.officer_status,successorId:row.successor_id}:null;},
   election(){return on()?election:null;},
   electionChecked(){return on()&&electionChecked;},
   blocked(){return on()&&row?.successor_required?successorNotice:'';},
   snapshot(){
    if(section.hidden||!row||row.legacy||!row.revision||!clean()||!on())return null;
    return {officialId:key(row.official_id),revision:row.revision,name:row.name,role:row.role,effectiveOn:row.effective_on,reason:row.reason,chairScope:row.chair_scope};
   },
   describe(){
    if(!row)return {error:'사임할 등기 임원을 선택해 주세요.'};
    const before=row.role+' '+row.name;
    if(row.portal_request)return {before,after:'사임',error:errors.OFFICIAL_PORTAL_REQUEST_PENDING};
    if(row.successor_required)return {before,after:'사임',error:successorNotice};
    if(!row.legacy&&(!clean()||!row.revision))return {before,after:'사임',error:'사임을 등록해 주세요.'};
    return {before,after:row.chair_scope==='chair_only'?'이사장 사임 · 이사 유지':'사임'};
   },
   async verify(snapshot,signal){
    if(!snapshot)return;
    let data;
    try{data=await call('get',{id:snapshot.officialId,stamp:snapshot.revision,signal});}
    catch(error){throw Error(errors[error.message]||'선택한 임원의 사임 기록을 다시 확인해 주세요.');}
    if(!on()||data.revision!==snapshot.revision||data.effective_on!==snapshot.effectiveOn||data.name!==snapshot.name)
     throw Error('선택한 임원의 사임 기록을 다시 확인해 주세요.');
    return data;
   },
   async lockOutput(snapshot,successorId,signal){
    if(!snapshot)return;
    let data;
    try{data=await call('lock_output',{id:snapshot.officialId,stamp:snapshot.revision,values:{successor_id:successorId||null},signal});}
    catch(error){throw Error(errors[error.message]||'서버 출력 잠금을 확인하지 못했습니다. 출력하지 않았습니다.');}
    if(!on()||key(row?.official_id)!==snapshot.officialId||data.revision!==snapshot.revision||!data.document_output_at&&!data.completed_on)
      throw Error('서버 출력 잠금을 확인하지 못했습니다. 출력하지 않았습니다.');
    row={...row,...data};redraw();
   },
   refresh(){if(on()&&select.value&&!busy&&!loading&&!dirty())void choose();}
  };
 }
 root.CoopRegistryResignation=Object.freeze({attach});
})(window);
