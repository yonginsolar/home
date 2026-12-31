/* v1.2.1 — verify the old request before reviewing a changed selection. */
(function(root){
 'use strict';
 const sourceId=/^[1-9][0-9]{0,15}$/;
 const storagePrefix='erp.accounting.reclass.bulk.request.v1:';
 const keyFor=who=>who?storagePrefix+encodeURIComponent(who):'';
 function create(api){
  const button=document.getElementById('approvalReclassBulkConfirm');
  const check=document.getElementById('approvalReclassBulkResult');
  const bar=document.getElementById('approvalReclassBulkBar');
  const status=document.getElementById('approvalReclassBulkStatus');
  const list=document.getElementById('approvalUnclassifiedList');
  const revisions=new WeakMap(),rowLocks=new Map();
  let busy=false,intent=null,notice='',noticeOwner='';
  const owner=()=>api.owner();
  const store=who=>root.ERPWriteResult.store(keyFor(who),r=>Number.isSafeInteger(r.started)
    &&Array.isArray(r.sources)&&r.sources.length>0&&r.sources.length<=200
    &&r.sources.every(id=>typeof id==='string'&&sourceId.test(id))&&new Set(r.sources).size===r.sources.length);
  const current=(scope,who)=>!!who&&owner()===who&&api.editable()&&api.current(scope);
  function selected(){
   return [...api.items().values()].map(item=>{
    const input=document.getElementById('approvalReclassAccount-'+item.domKey),row=input?.closest('[data-accounting-key]');
    return input?.value.trim()&&row?{item,row,input,snapshot:api.snapshot(row),revision:revisions.get(row)||0}:null;
   }).filter(Boolean);
  }
  function sameSelection(t){
   if(!t||!current(t.scope,t.owner))return false;
   const rows=selected();
   return rows.length===t.rows.length&&rows.every((r,i)=>{
    const a=t.rows[i];
    return a.item.domKey===r.item.domKey&&r.row===a.row&&r.row.isConnected&&api.ready(r.item.domKey)
      &&a.snapshot===r.snapshot&&a.revision===r.revision;
   });
  }
  function savedFor(who){
   const state=store(who).read();
   return {...state,t:intent?.entry&&intent.owner===who&&intent.entry.request===state.entry?.request?intent:null};
  }
  function pendingKeys(){
   const entry=owner()&&api.editable()?store(owner()).read().entry:null;
   return new Set((entry?.sources||[]).map(id=>'apr_reclass_'+id));
  }
  function sync(){
   if(!bar)return;
   const who=owner(),rows=selected(),{entry,blocked,t}=savedFor(who);
   if(!busy&&!blocked&&intent?.entry&&intent.owner===who&&intent.entry.request!==entry?.request){
    releaseRows(intent);intent=null;
   }
   const showNotice=noticeOwner===who&&notice;
   bar.hidden=!api.editable()||(!rows.length&&!entry&&!showNotice&&!busy);
   button.textContent=`일괄 확인 (${rows.length}건)`;
   button.disabled=busy||!!entry||blocked||!api.editable()||!rows.length||rows.some(r=>!api.ready(r.item.domKey)||api.locked(r.item.domKey));
   check.hidden=!entry;
   check.disabled=busy||!api.editable();
   check.textContent=t?.retryVerified&&sameSelection(t)?'같은 요청 다시 처리':'저장 결과 확인';
   status.textContent=showNotice||(entry?'이전 일괄 재분류 결과를 먼저 확인해 주세요.':blocked&&rows.length?'요청 확인 정보를 읽지 못했습니다.':'');
  }
  function say(message,who){
   if(owner()!==who||!api.editable())return;
   notice=message;noticeOwner=who;sync();
  }
  function rpc(action,{entry,items,expected}={}){
   return api.client().rpc('accounting_reclass_bulk',{
    p_action:action,p_items:items||[],p_expected:expected||null,p_request_key:entry?.request||null
   });
  }
  async function read(action,data){
   return root.ERPReadDeadline.run(signal=>{
    const request=rpc(action,data);
    return root.ERPReadDeadline.query(typeof request?.retry==='function'?request.retry(false):request,signal);
   }).then(result=>{if(!result||result.error)throw result?.error||Error('RECLASS_INVALID_RESPONSE');return result.data;});
  }
  function requestError(e){
   if(e?.code==='42501')return '현재 권한을 다시 확인해 주세요.';
   if(e?.code==='PT409')return '대상이나 계정과목이 달라졌습니다. 목록을 다시 확인해 주세요.';
   if(e?.code==='22023')return '선택한 항목과 계정과목을 확인해 주세요.';
   if(e?.code==='55P03')return '다른 처리가 진행 중입니다. 잠시 후 다시 확인해 주세요.';
   return '확인하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.';
  }
  function claimRows(t){
   if(t.rows.some(r=>api.locked(r.item.domKey)))return false;
   for(const r of t.rows){rowLocks.set(r.item.domKey,t);api.lock(r.item.domKey);}
   return true;
  }
  const holdsRows=t=>t.rows.every(r=>rowLocks.get(r.item.domKey)===t);
  function releaseRows(t){
   for(const r of t.rows)if(rowLocks.get(r.item.domKey)===t){rowLocks.delete(r.item.domKey);api.unlock(r.item.domKey);}
  }
  function leave(){
   if(intent){releaseRows(intent);intent=null;}
   notice='';noticeOwner='';
  }
  function clear(entry,who){
   const receipts=store(who);
   if(!receipts.clear(entry)){
    const now=receipts.read();
    if(now.entry||now.blocked)return false;
   }
   if(intent?.entry?.request===entry.request){
    releaseRows(intent);intent=null;
   }
   return true;
  }
  function expectedIds(result,ids){
   return result?.ok===true&&result.verified===true&&result.found===true&&result.count===ids.length
     &&Array.isArray(result.trans_ids)&&JSON.stringify([...result.trans_ids].sort())===JSON.stringify(ids);
  }
  async function complete(entry,t,data,ctx){
   const ids=entry.sources.map(id=>'APR-RCLS-'+id).sort();
   if(!expectedIds(data,ids))throw Error('RECLASS_INVALID_RESULT');
   if(!current(ctx.scope,ctx.owner))return;
   const changed=t&&!sameSelection(t);
   if(!clear(entry,ctx.owner))throw Error('RECLASS_PENDING_CHANGED');
   if(t)for(const r of t.rows){
    if(r.row.isConnected&&api.ready(r.item.domKey)&&(revisions.get(r.row)||0)===r.revision)
     api.accept(r.item.domKey,r.snapshot);
   }
   api.undo(ids,entry.started,entry.request);
   say(changed?`이전 요청으로 ${ids.length}건을 재분류했습니다. 바꾼 계정은 반영되지 않았습니다.`:`${ids.length}건을 재분류했습니다.`,ctx.owner);
   try{
    if(await api.refresh()===false)say('재분류는 완료했습니다. 목록은 다시 확인해 주세요.',ctx.owner);
   }catch(_){say('재분류는 완료했습니다. 목록은 다시 확인해 주세요.',ctx.owner);}
  }
  async function resolve(entry,t,ctx,{rejected=null}={}){
   // If the original confirmed selection changed, never use the original
   // payload again: resolve/confirm absence under the server's commit lock.
   let action=rejected||!sameSelection(t)?'seal':'verify';
   try{
    let result=await read(action,{entry});
    if(!current(ctx.scope,ctx.owner))return false;
    if(action==='verify'&&result?.state==='missing'&&!sameSelection(t)){
     action='seal';
     result=await read(action,{entry});
     if(!current(ctx.scope,ctx.owner))return false;
    }
    if(result?.verified!==true)throw Error('RECLASS_UNVERIFIED');
    if(result.found===true){await complete(entry,t,result,ctx);return false;}
    if(result.state==='processing'){
     if(t)t.retryVerified=false;
     say('이전 요청이 처리 중입니다. 잠시 후 저장 결과를 다시 확인해 주세요.',ctx.owner);
    }else if(result.found===false&&result.state==='not_received'){
     if(!clear(entry,ctx.owner))throw Error('RECLASS_PENDING_CHANGED');
     if(rejected&&sameSelection(t)){
      say(requestError(rejected),ctx.owner);
      return false;
     }
     say('이전 요청은 접수되지 않았습니다. 현재 계정을 다시 확인해 주세요.',ctx.owner);
     return true;
    }else if(action==='verify'&&result.found===false&&result.state==='missing'&&sameSelection(t)){
     t.retryVerified=true;
     say('아직 처리 결과가 없습니다. 같은 요청을 다시 처리할 수 있습니다.',ctx.owner);
    }else throw Error('RECLASS_UNVERIFIED');
   }catch(_){
    if(current(ctx.scope,ctx.owner)){
     if(t)t.retryVerified=false;
     say('저장 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.',ctx.owner);
    }
   }
   return false;
  }
  async function send(t,ctx){
   t.retryVerified=false;
   if(!sameSelection(t)||!holdsRows(t))return resolve(t.entry,t,ctx);
   say('일괄 재분류를 저장하고 있습니다.',ctx.owner);
   const result=await root.ERPWriteResult.send(()=>{
    if(!sameSelection(t)||!holdsRows(t)||!store(ctx.owner).matches(t.entry))throw Error('RECLASS_REVIEW_CHANGED');
    return rpc('commit',t);
   });
   if(!current(ctx.scope,ctx.owner))return false;
   if(result.state==='acknowledged'&&expectedIds(result.data,t.entry.sources.map(id=>'APR-RCLS-'+id).sort())){
    await complete(t.entry,t,result.data,ctx);
    return false;
   }
   return resolve(t.entry,t,ctx,{rejected:result.state==='rejected'?result.error:null});
  }
  async function review(){
   const who=owner(),scope=api.scope(),ctx={owner:who,scope};
   if(busy||!current(scope,who))return;
   const receipts=store(who),state=receipts.read(),rows=selected();
   if(state.entry||state.blocked||!rows.length)return;
   if(rows.length>200){say('한 번에 200건까지 확인할 수 있습니다.',who);return;}
   const t={owner:who,scope,rows,items:[],expected:null,entry:null};
   for(const r of rows){
    const a=api.account(r.input.value,r.input.dataset.accountType),s=r.item;
    if(!a||!sourceId.test(String(s.sourceId))||!Number.isSafeInteger(s.amount)||s.amount<=0){
     say('선택한 계정과목과 금액을 다시 확인해 주세요.',who);return;
    }
    t.items.push({source:{source_id:String(s.sourceId),trans_id:s.transId,date:s.date,amount:s.amount,project:s.project,description:s.description},
     account:r.input.value.trim(),type:String(a.Type||'').trim(),proof:document.getElementById('approvalProof-'+s.domKey).value,use_vat:!!document.getElementById('approvalReclassVat-'+s.domKey)?.checked});
   }
   if(!sameSelection(t)||!claimRows(t)){say('목록을 다시 확인한 뒤 진행해 주세요.',who);return;}
   busy=true;api.sync();
   let reopen=false;
   try{
    const preview=await read('preview',t);
    if(!sameSelection(t)||!holdsRows(t))return;
    if(!preview?.verified||!Array.isArray(preview.items)||preview.items.length!==rows.length)throw Error('RECLASS_UNVERIFIED');
    t.expected=preview.items;
    const lines=preview.items.map((p,i)=>`${i+1}. ${p.source.description||'지출결의'} → ${p.account} · ${p.proof} · ${Number(p.source.amount).toLocaleString()}원${p.vat?' (부가세 '+Number(p.vat).toLocaleString()+'원)':''}`);
    if(!await api.confirm(`${rows.length}건 · 합계 ${Number(preview.total).toLocaleString()}원을 재분류할까요?\n\n${lines.join('\n')}`))return;
    const stillValid=()=>sameSelection(t)&&holdsRows(t);
    t.entry=await receipts.claim({sources:rows.map(r=>String(r.item.sourceId)).sort(),started:Date.now()},stillValid);
    if(!t.entry)return;
    if(!stillValid()){receipts.clear(t.entry);return;}
    intent=t;api.sync();
    reopen=await send(t,ctx);
   }catch(e){
    if(current(scope,who))say(t.entry?'저장 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.':requestError(e),who);
   }finally{
    if(intent!==t)releaseRows(t);
    busy=false;api.sync();
   }
   if(reopen&&current(scope,who))await review();
  }
  async function recover(){
   const who=owner(),scope=api.scope(),ctx={owner:who,scope};
   if(busy||!current(scope,who))return;
   const {entry,t}=savedFor(who);
   if(!entry)return;
   let reopen=false;
   busy=true;api.sync();
   try{reopen=t?.retryVerified&&sameSelection(t)&&holdsRows(t)?await send(t,ctx):await resolve(entry,t,ctx);}
   catch(_){if(current(scope,who))say('저장 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.',who);}
   finally{busy=false;api.sync();}
   if(reopen&&current(scope,who))await review();
  }
  function markEdited(row){
   if(!row)return;
   if(row)revisions.set(row,(revisions.get(row)||0)+1);
   sync();
  }
  const changed=e=>markEdited(e.target.closest('[data-accounting-key]'));
  list?.addEventListener('change',changed);list?.addEventListener('input',changed);
  button?.addEventListener('click',()=>void review());
  check?.addEventListener('click',()=>void recover());
  return Object.freeze({sync,review,recover,pendingKeys,markEdited,leave,isBusy:()=>busy||!!savedFor(owner()).entry});
 }
 root.AccountingReclassBulk=Object.freeze({version:'1.2.1',create,storageKey:keyFor});
})(window);
