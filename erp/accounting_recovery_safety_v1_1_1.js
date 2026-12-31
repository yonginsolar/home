/* Reclassification undo and inventory review: no retries before checking the old write. */
(function(root) {
 'use strict';
 const receiptId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
 const sourceId = /^[1-9][0-9]{0,15}$/;
 const pendingPrefix = 'erp.accounting.asset.review.v2:';
 const undoPrefix = 'erp.accounting.reclass.undo.v1:';
 const keyPrefix = (prefix, owner) => prefix + encodeURIComponent(owner) + ':';
 function withoutRetry(q) { return typeof q?.retry==='function' ? q.retry(false) : q; }
 async function read(rpc) {
   const response = await root.ERPReadDeadline.run(signal=>root.ERPReadDeadline.query(withoutRetry(rpc()),signal));
   if(!response || response.error)throw response?.error||Error('ACCOUNTING_UNVERIFIED');
   return response.data;
 }
 function createAssetReview(api) {
   const pending=new Map(),completed=new Map(),edits=new WeakMap();
   let viewOwner='',notice='',noticeNode,lastHydrated=false,refreshAfter=null;
   const store=(owner,id)=>root.ERPWriteResult.store(keyPrefix(pendingPrefix,owner)+id,
     r=>Number.isSafeInteger(r.started)&&String(r.id)===id);
   const scopeCurrent=(scope,owner)=>owner===api.owner()&&api.editable()&&api.current(scope);
   const original=t=>t.row?.isConnected&&scopeCurrent(t.scope,t.owner)&&api.ready(t.id)&&
     t.row.dataset.accountingSource===JSON.stringify(t.expected)&&api.snapshot(t.row)===t.snapshot&&
     (edits.get(t.row)||0)===t.edit;
   function hydrate() {
     const owner=api.owner();
     if(viewOwner!==owner){
       for(const t of pending.values())api.unlock(t.id);
       pending.clear();completed.clear();refreshAfter=null;notice='';viewOwner=owner;lastHydrated=false;
     }
     if(!owner||!scopeCurrent(api.scope(),owner)||lastHydrated)return;
     lastHydrated=true;
     const prefix=keyPrefix(pendingPrefix,owner);
     try{
       for(let i=0;i<root.localStorage.length;i++){
         const k=root.localStorage.key(i);
         const id=k?.startsWith(prefix)?k.slice(prefix.length):'';
         if(!sourceId.test(id))continue;
         const entry=store(owner,id).read().entry;
         if(entry&&!pending.has(id)){pending.set(id,{owner,id,entry,state:'unknown',title:'재고 매입 원가 확인'});api.lock(id);}
       }
     }catch(_){/* Browser storage may be unavailable; review fails closed. */}
   }
   function sync(){
     const box=document.getElementById('assetReviewRecovery');if(!box)return;
     hydrate();
     const nodes=[];
     if(api.editable()&&notice){
       if(!noticeNode){noticeNode=document.createElement('p');noticeNode.className='small mb-2';}
       noticeNode.textContent=notice;nodes.push(noticeNode);
     }
     for(const t of pending.values())if(api.editable()&&(t.state!=='working'||t.recoveryShown)){
       t.recoveryShown=true;
       if(!t.line){
         t.line=document.createElement('div');t.line.className='d-flex flex-wrap gap-2 align-items-center mb-2';
         const label=document.createElement('span');label.className='small';label.textContent=t.title;
         t.button=document.createElement('button');t.button.type='button';t.button.className='btn btn-sm btn-outline-primary';
         t.button.onclick=()=>void recover(t);
         t.line.append(label,t.button);
       }
       t.button.textContent=t.checking||t.state==='working'?'확인 중…':t.state==='missing'&&original(t)?'같은 요청 다시 처리':'저장 결과 확인';
       t.button.disabled=t.checking||t.state==='working';nodes.push(t.line);
     }
     for(const node of [...box.children])if(!nodes.includes(node))node.remove();
     nodes.forEach((node,i)=>{if(box.children[i]!==node)box.insertBefore(node,box.children[i]||null);});
     box.hidden=!box.children.length;
   }
   function say(t,message){if(t.owner===api.owner()&&api.editable()){notice=message;sync();}}
   function release(t){
     if(t.owner!==api.owner()||pending.get(t.id)!==t)return false;
     const stored=store(t.owner,t.id);
     if(!stored.clear(t.entry)){
       const next=stored.read();
       if(next.blocked||next.entry?.request===t.entry.request)return false;
       if(next.entry){pending.set(t.id,{owner:t.owner,id:t.id,entry:next.entry,state:'unknown',title:t.title});sync();return false;}
     }
     pending.delete(t.id);api.unlock(t.id);api.sync();return true;
   }
   function rpc(t,action){
     if(action==='commit'&&t.payment)return api.client().rpc('erp_review_post_inventory',{
       p_coop:t.scope.owner.coop_id,p_approval_id:Number(t.id),p_input_vat:t.vat,p_evidence_type:t.evidence,
       p_expected:t.expected,p_request_key:t.entry.request,p_payment:t.payment});
     return api.client().rpc('accounting_asset_review_request',{p_action:action,p_approval_id:Number(t.id),
       p_request_key:t.entry.request,...(action==='commit'?{p_input_vat:t.vat,p_evidence_type:t.evidence,p_expected:t.expected}:{})});
   }
   async function settle(t,r,scope){
     if((t.payment&&r?.posted!==true)||r?.verified!==true||r.found!==true||r.saved!==true||String(r.approval_id)!==t.id||r.request_key!==t.entry.request||
        !Number.isSafeInteger(r.input_vat)||r.input_vat<0||!Number.isSafeInteger(r.acquisition_cost)||r.acquisition_cost<=0||
        !['세금계산서','카드전표','현금영수증','공제하지 않음'].includes(r.evidence_type)||
        (t.row&&(r.input_vat!==t.vat||r.evidence_type!==t.evidence||r.acquisition_cost!==t.gross-t.vat)))throw Error('ASSET_REVIEW_UNVERIFIED');
     if(!scopeCurrent(scope,t.owner))return;
     const changed=!!t.row&&api.snapshot(t.row)!==t.snapshot;
     if(!release(t))return;
     if(t.row){completed.set(t.id,t);api.accept(t.id,t.snapshot);}
     say(t,changed?'이전 요청으로 저장됐습니다. 바꾼 값은 아직 저장되지 않았습니다.':r.posted?'재고 원가와 전표를 반영했습니다.':'원가 확인값을 저장했습니다.');
     refreshAfter={t,scope};
     api.sync();
   }
   // Re-read once after the last active save/check, including when the last one fails.
   // A lost response still needs manual verification but must not hold up saved rows.
   async function flushRefresh(){
     if(!refreshAfter||[...pending.values()].some(r=>r.checking||r.state==='working'))return;
     const {t,scope}=refreshAfter;refreshAfter=null;
     if(!scopeCurrent(scope,t.owner))return;
     try{
       if(await api.refresh()!==false)return;
     }catch(_){}
     if(scopeCurrent(scope,t.owner)&&completed.has(t.id))say(t,'원가 확인값은 저장했습니다. 목록은 다시 확인해 주세요.');
   }
   async function resolve(t,scope,rejected=null){
     let action=rejected||!original(t)?'seal':'verify';
     let r=await read(()=>rpc(t,action));
     if(!scopeCurrent(scope,t.owner)||pending.get(t.id)!==t)return;
     if(action==='verify'&&r?.state==='missing'&&!original(t)){
       action='seal';r=await read(()=>rpc(t,action));
       if(!scopeCurrent(scope,t.owner)||pending.get(t.id)!==t)return;
     }
     if(r?.verified!==true)throw Error('ASSET_REVIEW_UNVERIFIED');
     if(r.found===true){await settle(t,r,scope);return;}
     if(r.state==='processing'){
       t.state='unknown';say(t,'이전 요청이 처리 중입니다. 잠시 후 저장 결과를 확인해 주세요.');return;
     }
     if(r.found===false&&r.state==='not_received'){
       if(!release(t))return;
       if(rejected&&original(t)){
         say(t,rejected.code==='PT409'?'등록된 자료가 달라졌습니다. 목록을 다시 확인해 주세요.':'저장하지 못했습니다. 목록과 입력값을 다시 확인해 주세요.');
         return;
       }
       say(t,'이전 요청은 접수되지 않았습니다. 현재 매입세액과 증빙을 다시 확인해 주세요.');
       if(scopeCurrent(scope,t.owner)&&api.ready(t.id))api.recheck(t.id);
       return;
     }
     if(action==='verify'&&r.found===false&&r.state==='missing'&&original(t)){
       t.state='missing';say(t,'아직 처리 기록이 없습니다. 같은 요청으로 다시 처리할 수 있습니다.');return;
     }
     throw Error('ASSET_REVIEW_UNVERIFIED');
   }
   async function send(t,scope){
     if(!original(t))return resolve(t,scope);
     t.state='working';sync();
     const response=await root.ERPWriteResult.send(()=>{
       if(!original(t)||!store(t.owner,t.id).matches(t.entry))throw Error('ASSET_REVIEW_CHANGED');
       return rpc(t,'commit');
     });
     if(!scopeCurrent(scope,t.owner)||pending.get(t.id)!==t){t.state='unknown';return;}
     if(response.state==='acknowledged'){await settle(t,response.data,scope);return;}
     if(response.state==='rejected'||response.state==='not_sent'){await resolve(t,scope,response.error||Error('NOT_SENT'));return;}
     t.state='unknown';say(t,'저장 응답을 받지 못했습니다. 아래에서 저장 결과를 확인해 주세요.');
   }
   function unknown(t,scope){
     if(pending.get(t.id)===t)t.state='unknown';
     if(scopeCurrent(scope,t.owner))say(t,'저장 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');
   }
   function review(values){
     hydrate();
     const owner=api.owner(),id=String(values.id),row=values.row,scope=api.scope();
     if(!scopeCurrent(scope,owner)||!sourceId.test(id)||!api.ready(id)||api.locked(id)||pending.has(id))return;
     let expected;try{expected=JSON.parse(row.dataset.accountingSource);if(!Array.isArray(expected)||expected.length!==7)throw Error('SOURCE');}catch(_){return api.alert('목록 다시 확인','자산과 재고를 다시 확인한 뒤 진행해 주세요.');}
     const t={...values,id,owner,row,scope,expected,snapshot:api.snapshot(row),edit:edits.get(row)||0,title:row.querySelector('.fw-bold')?.textContent||'재고 매입 원가 확인'};
     const commit=async()=>{
       const valid=()=>original(t)&&!api.locked(id)&&!pending.has(id);
       if(!valid())return;
       const saved=store(owner,id);
       t.entry=await saved.claim({id,started:Date.now()},valid);
       if(!t.entry){
         lastHydrated=false;sync();
         if(scopeCurrent(scope,owner))say(t,'앞선 저장 결과를 먼저 확인해 주세요.');
         return;
       }
       if(!valid()){saved.clear(t.entry);return;}
       t.state='working';pending.set(id,t);api.lock(id);api.sync();
       try{await send(t,scope);}catch(_){unknown(t,scope);}finally{sync();await flushRefresh();}
     };
     if(api.payment)void api.payment(t).then(p=>{if(p){t.payment=p;return commit();}});
     else api.confirm('재고 매입 원가 확인',`부가세 포함 결재금액 ${t.gross.toLocaleString()}원\n공제할 매입세액 ${t.vat.toLocaleString()}원\n재고 취득원가 ${(t.gross-t.vat).toLocaleString()}원\n증빙: ${t.evidence}\n이 값으로 회계 연동을 준비할까요?`,commit);
   }
   async function recover(t){
     const scope=api.scope();
     if(pending.get(t.id)!==t||t.checking||!scopeCurrent(scope,t.owner))return;
     t.checking=true;sync();
     try{if(t.state==='missing'&&original(t))await send(t,scope);else await resolve(t,scope);}
     catch(_){unknown(t,scope);}finally{t.checking=false;sync();await flushRefresh();}
   }
   function reconcile(reviews){
     if(!Array.isArray(reviews))return;
     for(const [k,t] of completed)if(t.owner===api.owner()){
       const r=reviews.find(r=>String(r.approval_id)===t.id);completed.delete(k);
       if(!r||r.accounted||!r.movement_exists||!r.reviewed_at||r.amount!==t.gross||r.input_vat!==t.vat||r.evidence_type!==t.evidence||!t.row.isConnected||t.row.dataset.accountingSource!==JSON.stringify(t.expected))continue;
       t.row.dataset.accountingSource=JSON.stringify([t.id,r.amount,r.accounted,r.movement_exists,r.reviewed_at,r.input_vat,r.evidence_type]);t.row.dataset.accountingBaseline=t.snapshot;
     }
   }
   const list=document.getElementById('assetPurchaseReviewRows');
   for(const name of ['input','change'])list?.addEventListener(name,e=>{
     const row=e.target.closest('[data-accounting-key]');
     if(row){edits.set(row,(edits.get(row)||0)+1);if(pending.has(row.dataset.accountingKey))sync();}
   });
   root.addEventListener('storage',e=>{
     if(e.key?.startsWith(keyPrefix(pendingPrefix,viewOwner))){lastHydrated=false;sync();}
   });
   return Object.freeze({review,sync,reconcile,awaitingRefresh:id=>completed.has(id),isBusy:()=>pending.size>0});
 }

 function createUndo(api){
   let busy=null, notice=null;
   const valid=state=>!!state&&receiptId.test(state.reclass_request||'')&&['bulk','single'].includes(state.reclass_kind);
   const pendingKey=ctx=>keyPrefix(undoPrefix,ctx.owner)+ctx.state.reclass_request;
   const pending=ctx=>{try{return root.localStorage.getItem(pendingKey(ctx))===ctx.state.reclass_kind;}catch(_){return false;}};
   const setPending=(ctx,on)=>{
     if(on)root.localStorage.setItem(pendingKey(ctx),ctx.state.reclass_kind);
     else root.localStorage.removeItem(pendingKey(ctx));
   };
   const live=ctx=>ctx.owner===api.owner()&&api.current(ctx.scope)&&api.state()?.reclass_request===ctx.state.reclass_request&&
      api.state()?.reclass_kind===ctx.state.reclass_kind;
   const rpc=(ctx,action)=>api.client().rpc('accounting_reclass_undo_request',{p_action:action,p_coop:ctx.scope.owner.coop_id,
     p_kind:ctx.state.reclass_kind,p_request:ctx.state.reclass_request});
   const message=(ctx,value)=>{if(ctx.owner===api.owner()){notice={owner:ctx.owner,request:ctx.state.reclass_request,value};api.render();}};
   function status(state){
     const owner=api.owner();
     if(!valid(state))return {message:!state&&notice?.owner===owner?notice.value:''};
     const ctx={owner,state};
     const checking=busy?.owner===owner&&busy.state.reclass_request===state.reclass_request;
     return {checking,pending:pending(ctx),message:checking?'원래 재분류 전표를 확인하는 중입니다.':
       notice?.owner===owner&&notice.request===state.reclass_request?notice.value:'원래 재분류 전표와 현재 장부가 같을 때만 취소할 수 있습니다.'};
   }
   async function update(ctx,r,wasResult){
     if(r?.verified!==true)throw Error('ACCOUNTING_RECLASS_UNDO_UNVERIFIED');
     if(!live(ctx))return false;
     if(r.state==='reverted'&&Number.isInteger(r.rows)&&r.rows>0){
       setPending(ctx,false);api.clear();message(ctx,'재분류 전표를 되돌렸습니다.');
       api.refresh();return false;
     }
     if(r.state==='changed'||r.state==='unverified'){
       setPending(ctx,false);
       message(ctx,r.state==='changed'?'전표가 수정되었거나 현재 장부와 달라 직전 취소할 수 없습니다.':'당시 반영한 전표를 확인할 수 없어 직전 취소할 수 없습니다.');
       return false;
     }
     if(r.state==='processing'){message(ctx,'처리 중입니다. 잠시 후 취소 결과를 확인해 주세요.');return false;}
     if(r.state==='ready'&&Number.isInteger(r.count)&&r.count>0){
       setPending(ctx,false);
       if(wasResult){message(ctx,'현재 전표는 아직 취소되지 않았습니다. 다시 취소하려면 직전 취소를 선택해 주세요.');return false;}
       return true;
     }
     throw Error('ACCOUNTING_RECLASS_UNDO_UNVERIFIED');
   }
   async function open(state){
     const owner=api.owner(),scope=api.scope(),ctx={owner,scope,state};
     if(!valid(state)||!live(ctx)||busy)return;
     const wasResult=pending(ctx);
     busy=ctx;notice=null;api.render();
     try{
       const r=await read(()=>rpc(ctx,wasResult?'result':'inspect'));
       if(!await update(ctx,r,wasResult)||!live(ctx))return;
       const confirmed=await api.confirm(`재분류 ${r.count}건을 되돌리시겠습니까? 원래 결재에서 가져온 전표는 유지합니다.`);
       if(!confirmed||!live(ctx))return;
       setPending(ctx,true);api.render();
       const response=await root.ERPWriteResult.send(()=>{
         if(!live(ctx))throw Error('ACCOUNTING_RECLASS_UNDO_SCOPE');
         return rpc(ctx,'commit');
       });
       if(!live(ctx))return;
       if(response.state==='acknowledged')await update(ctx,response.data,false);
       else if(response.state==='rejected'){
         setPending(ctx,false);message(ctx,response.error?.code==='42501'?'현재 권한을 다시 확인해 주세요.':'마감 여부와 현재 전표를 확인해 주세요.');
       }else if(response.state==='not_sent'){
         setPending(ctx,false);message(ctx,'취소 요청을 보내지 못했습니다. 화면을 다시 확인해 주세요.');
       }else message(ctx,'취소 응답을 받지 못했습니다. 같은 전표를 다시 취소하기 전에 결과를 확인해 주세요.');
     }catch(_){
       if(live(ctx))message(ctx,'취소 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');
     }finally{if(busy===ctx)busy=null;api.render();}
   }
   return Object.freeze({valid,status,open});
 }
 root.AccountingAssetReview=Object.freeze({version:'1.1.1',create:createAssetReview});
 root.AccountingReclassUndo=Object.freeze({version:'1.0.0',create:createUndo});
})(window);
