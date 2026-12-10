/* v1.3.0 — preserve exact recovery and explain insurance basis conflicts. */
(function(root){
  'use strict';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const intake=new Set(['prepay_in','receivable_in']);
  const kinds=['entry','prepay','receivable','insurance','undo',...intake];
  const validOrigin=v=>typeof v==='string'&&uuid.test(v);
  const messages={
    original_unverified:'당시 반영한 전표를 확인할 수 없어 직전 취소할 수 없습니다.',
    already_reverted:'이미 되돌린 연동입니다.',
    protected:'마감됐거나 다른 처리와 연결된 전표가 있어 되돌릴 수 없습니다. 장부를 확인해 주세요.',
    support:'이후 두루누리 지원금 내역이 바뀌어 전표와 지원금 모두 그대로 두었습니다.',
    journal:'이후 전표가 바뀌어 되돌리지 않았습니다. 최신 장부를 확인해 주세요.',
    insufficient:'현재 잔액을 초과합니다. 최신 잔액을 확인해 주세요.',
    negative:'정산대기에 음수 잔액이 있습니다. 장부를 확인해 주세요.',
    empty:'정산할 4대보험 정산대기가 없습니다.'
  };
  const amount=n=>Number(n).toLocaleString('ko-KR')+'원';
  function read(client,name,args,signal){
    return root.ERPReadDeadline.run(async s=>{
      const raw=client.rpc(name,args);
      const response=await root.ERPReadDeadline.query(typeof raw.retry==='function'?raw.retry(false):raw,s);
      if(response?.error||!response?.data)throw Error('ACCOUNTING_RESULT_READ');
      return response.data;
    },{signal});
  }
  function create(api){
    const busy=new Map(),heldDraft=new Map(),notices=new Map(),otherTabChanges=new Map();
    const slot=api.storageKey;
    const storage=(kind,owner)=>root.ERPWriteResult.store(owner?slot(kind,owner):'',entry=>
      Number.isSafeInteger(entry.started)&&(kind==='undo'?validOrigin(entry.origin):!Object.hasOwn(entry,'origin')));
    const current=(kind,ctx)=>!!ctx?.identity&&ctx.identity===api.owner()&&api.current(kind,ctx);
    const ctxKey=(kind,ctx)=>slot(kind,ctx.identity);
    function status(kind,ctx=api.scope(kind)){
      if(!current(kind,ctx))return {};
      const s=storage(kind,ctx.identity).read(),key=ctxKey(kind,ctx);
      const previous=notices.get(kind);
      const note=previous?.owner===ctx.identity?previous.text:'';
      return {checking:busy.has(key),pending:!!s.entry,blocked:s.blocked,
        message:note||(s.entry?'앞선 요청 결과를 먼저 확인해 주세요.':s.blocked?'앞선 요청을 읽지 못했습니다. 장부에서 처리 내역을 확인해 주세요.':'')};
    }
    function note(kind,ctx,message){
      if(!current(kind,ctx))return;
      notices.set(kind,{owner:ctx.identity,text:message});api.render();
    }
    function forgetOtherOwners(owner){
      for(const [kind,v] of notices)if(v.owner!==owner)notices.delete(kind);
      for(const [k,v] of heldDraft)if(v.owner!==owner)heldDraft.delete(k);
      for(const k of otherTabChanges.keys())if(!kinds.some(type=>k===slot(type,owner)))otherTabChanges.delete(k);
    }
    async function inside(kind,ctx,job){
      if(!current(kind,ctx))return;
      const key=ctxKey(kind,ctx);
      if(busy.has(key))return;
      const token={};busy.set(key,token);api.render();
      try{return await job();}
      catch(_){note(kind,ctx,'처리 내역을 확인하지 못했습니다. 다시 확인해 주세요.');}
      finally{if(busy.get(key)===token)busy.delete(key);api.render();}
    }
    const rpc=(kind,ctx,entry,action,payload)=>kind==='undo'
      ?api.client().rpc('erp_approval_ordinary_undo_request',{p_action:action,p_coop:ctx.owner.coop_id,
         p_request:entry.request,p_origin:action==='commit'?entry.origin:null})
      :kind==='entry'
      ?api.client().rpc('erp_accounting_manual_entry_request',{p_action:action,p_coop:ctx.owner.coop_id,
         p_request:entry.request,p_payload:action==='commit'?payload:null})
      :api.client().rpc('erp_accounting_balance_request',{p_action:action,p_coop:ctx.owner.coop_id,
         p_request:entry.request,p_kind:kind,p_payload:action==='commit'?payload:null});
    function settle(kind,ctx,s,entry,result){
      if(!current(kind,ctx))return;
      if(result?.verified!==true||result.request_id!==entry.request||result.kind!==kind)throw Error('ACCOUNTING_WRITE_RESULT');
      if(result.state==='processing')return note(kind,ctx,'아직 처리 중입니다. 잠시 후 결과를 다시 확인해 주세요.');
      if(!['saved','not_received','changed','blocked'].includes(result.state))throw Error('ACCOUNTING_WRITE_RESULT');
      if(kind==='undo'&&result.state!=='not_received'&&result.origin!==entry.origin)throw Error('ACCOUNTING_UNDO_ORIGIN');
      if(result.state==='saved'&&(!Number.isSafeInteger(result.count)||result.count<1))throw Error('ACCOUNTING_WRITE_RESULT');
      if(!s.clear(entry)){
        const saved=s.read();if(saved.entry||saved.blocked)return;
      }
      const h=heldDraft.get(entry.request);heldDraft.delete(entry.request);
      if(result.state==='not_received'){
        note(kind,ctx,'앞선 요청은 접수되지 않았습니다. 현재 내용을 확인한 뒤 다시 처리할 수 있습니다.');
        return api.refresh(kind,ctx,result);
      }
      if(result.state!=='saved'){
        note(kind,ctx,messages[result.reason]||(kind==='undo'?messages.journal:'그사이 장부 잔액이 바뀌었습니다. 최신 잔액을 확인해 주세요.'));
        return api.refresh(kind,ctx,result);
      }
      if(kind==='undo'){
        api.clearUndo(entry.origin);
        note(kind,ctx,'일반 결재 자동연동을 되돌렸습니다.');
      }else if(kind==='insurance'){
        if(!['offset','loss','gain'].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0)){
          note(kind,ctx,'4대보험 정산을 반영했습니다. 장부를 확인해 주세요.');
        }else note(kind,ctx,'4대보험 정산 완료 · 상계 '+amount(result.offset)+' · 손실 '+amount(result.loss)+' · 이익 '+amount(result.gain));
      }else{
        if(h?.owner===ctx.identity)h.complete?.();
        note(kind,ctx,({entry:'전표를 저장했습니다.',prepay:'선급금 차감을 반영했습니다.',receivable:'미수금 회수를 반영했습니다.',
          prepay_in:'선급금을 등록했습니다.',receivable_in:'미수금 발생을 등록했습니다.'})[kind]);
      }
      return api.refresh(kind,ctx,result);
    }
    async function send(kind,ctx,payload,origin,complete){
      const s=storage(kind,ctx.identity);
      const entry=await s.claim({started:Date.now(),...(kind==='undo'?{origin}:{})},()=>current(kind,ctx));
      if(!entry)return note(kind,ctx,'앞선 요청 결과를 먼저 확인해 주세요.');
      if(!current(kind,ctx)){s.clear(entry);return;}
      if(complete)heldDraft.set(entry.request,{owner:ctx.identity,complete});
      note(kind,ctx,kind==='undo'?'취소 결과를 기다리고 있습니다.':kind==='entry'?'저장 결과를 기다리고 있습니다.':intake.has(kind)?'등록 결과를 기다리고 있습니다.':'잔액 반영 결과를 기다리고 있습니다.');
      const outcome=await root.ERPWriteResult.send(()=>{
        if(!current(kind,ctx)||!s.matches(entry))throw Error('ACCOUNTING_SCOPE');
        return rpc(kind,ctx,entry,'commit',payload);
      });
      if(outcome.state==='not_sent'){s.clear(entry);heldDraft.delete(entry.request);return note(kind,ctx,'요청을 보내지 못했습니다. 현재 화면을 다시 확인해 주세요.');}
      if(!current(kind,ctx))return;
      if(outcome.state==='acknowledged')return settle(kind,ctx,s,entry,outcome.data);
      if(kind==='entry'&&outcome.state==='rejected'){
        const message=String(outcome.error?.message||'');
        const detail=message.includes('INSURANCE_PAYMENT_DUPLICATE')?'같은 날짜·금액으로 이미 반영된 납부가 있습니다.'
          :message.includes('INSURANCE_PAYMENT_ALREADY_CLOSED_OR_REVIEW')?'기납부 또는 확인이 필요한 보험 전표가 있습니다. 새 전표는 반영하지 않았습니다.'
          :message.includes('INSURANCE_PAYMENT_USE_CURRENT_FORM')?'보험 납부 구분과 귀속월을 다시 확인해 주세요.'
          :message.includes('INSURANCE_PAYMENT_')?'4대보험 장부 또는 상환 금액이 바뀌었습니다. 최신 장부를 다시 확인해 주세요.'
          :message.includes('MANUAL_ENTRY_ACCOUNT_CHANGED')?'선택한 계정과목이 바뀌었습니다.'
          :message.includes('MANUAL_ENTRY_UNBALANCED')?'차변과 대변 금액을 확인해 주세요.'
          :outcome.error?.code==='42501'?'현재 조합의 전표 저장 권한을 확인해 주세요.'
          :'전표를 저장하지 못했습니다.';
        return note(kind,ctx,detail+' 먼저 저장 결과를 확인해 주세요.');
      }
      note(kind,ctx,'응답을 받지 못했습니다. 다시 처리하지 말고 먼저 결과를 확인해 주세요.');
    }
    async function check(kind,ctx=api.scope(kind)){
      return inside(kind,ctx,async()=>{
        const s=storage(kind,ctx.identity),entry=s.read().entry;
        if(!entry)return;
        note(kind,ctx,'앞선 요청 결과를 확인하는 중입니다.');
        try{
          const data=await root.ERPReadDeadline.run(async signal=>{
            const q=rpc(kind,ctx,entry,'result');
            const response=await root.ERPReadDeadline.query(typeof q.retry==='function'?q.retry(false):q,signal);
            if(response?.error)throw Error('ACCOUNTING_WRITE_RESULT');
            return response.data;
          });
          return settle(kind,ctx,s,entry,data);
        }catch(_){note(kind,ctx,'결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');}
      });
    }
    function start(kind,ctx,payload,complete,prepare){
      if(!kinds.includes(kind)||kind==='undo'||!current(kind,ctx))return;
      if(storage(kind,ctx.identity).read().entry)return check(kind,ctx);
      return inside(kind,ctx,async()=>{
        if(storage(kind,ctx.identity).read().blocked)return note(kind,ctx,'앞선 요청을 읽지 못했습니다. 장부에서 처리 내역을 확인해 주세요.');
        const key=ctxKey(kind,ctx),version=otherTabChanges.get(key)||0;
        const params=prepare?await prepare():payload;
        if(!params||!current(kind,ctx))return;
        if((kind==='entry'||intake.has(kind))&&(otherTabChanges.get(key)||0)!==version)
          return note(kind,ctx,'다른 탭의 처리 상태가 바뀌었습니다. 처리 내역을 확인한 뒤 다시 눌러 주세요.');
        return send(kind,ctx,params,null,complete);
      });
    }
    function undo(ctx,origin){
      const kind='undo';
      if(!current(kind,ctx))return;
      if(storage(kind,ctx.identity).read().entry)return check(kind,ctx);
      if(!validOrigin(origin))return note(kind,ctx,messages.original_unverified);
      return inside(kind,ctx,async()=>{
        note(kind,ctx,'당시 반영한 전표를 확인하는 중입니다.');
        const data=await read(api.client(),'erp_approval_ordinary_undo_preview',{p_coop:ctx.owner.coop_id,p_origin:origin});
        if(!current(kind,ctx)||api.getUndo()?.ordinary_origin!==origin)return;
        if(data.state==='blocked'||data.state==='changed'){
          note(kind,ctx,messages[data.reason]||messages.journal);return api.refresh(kind,ctx,data);
        }
        if(data.state!=='ready'||!Number.isSafeInteger(data.transactions)||data.transactions<1
          ||!Number.isSafeInteger(data.support)||data.support<0)throw Error('ACCOUNTING_UNDO_PREVIEW');
        const expected=api.getUndo()?.durunuri_audit_ids;
        if(data.support!==(Array.isArray(expected)?expected.length:0)){
          return note(kind,ctx,messages.original_unverified);
        }
        const message='당시 반영한 전표 '+data.transactions+'건'+(data.support?'과 두루누리 기록 '+data.support+'건':'')+'을 되돌리시겠습니까?';
        const confirmed=await api.confirm(message,'자동연동 직전 취소');
        if(!current(kind,ctx)||api.getUndo()?.ordinary_origin!==origin)return;
        if(!confirmed)return note(kind,ctx,'');
        return send(kind,ctx,null,origin);
      });
    }
    root.addEventListener('storage',e=>{
      const keys=kinds.map(k=>slot(k,api.owner()));
      if(e.key===null||keys.includes(e.key)){
        for(const key of keys.filter(k=>e.key===null||k===e.key))
          otherTabChanges.set(key,(otherTabChanges.get(key)||0)+1);
        api.render();
      }
    });
    return Object.freeze({status,start,undo,check,forgetOtherOwners});
  }
  root.CoopLedgerActions=Object.freeze({create,read});
})(window);
