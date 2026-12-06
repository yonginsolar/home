/* v1.2.0 — Recover acknowledgement of an officer edit without resubmitting it. */
(() => {
  'use strict';
  const fields = ['name','term_start_date','term_end_date','is_registered','term_count'];
  const labels = {name:'등록명',term_start_date:'임기 시작일',term_end_date:'임기 종료일',is_registered:'등기 여부',term_count:'회차'};
  const lockText = {ENDED:'종료된 직책 기록입니다.',ELECTION:'선거에서 가져온 기록입니다. 원본은 수정할 수 없습니다.',
    REFERENCED:'회의 또는 서명에서 참조한 기록입니다. 원본은 수정할 수 없습니다.',
    LEGACY_ELECTION_REVIEW:'선거와 연결됐는지 확인이 필요한 기존 기록입니다. 이 화면에서는 수정할 수 없습니다.',
    VOIDED:'오기 삭제된 기록입니다.'};
  const deleteLocks={REGISTRATION:'등기 또는 등기 여부 미확인 기록은 삭제할 수 없습니다.',
    PROTECTED:'서명·회의 등 보호 이력이 있는 기록은 삭제할 수 없습니다.'};
  const cleanReason=value=>value.replace(/^[\s\u200b]+|[\s\u200b]+$/g,'');
  const revision = v => /^\d+$/.test(String(v ?? ''));
  const recordId = v => typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v);
  const requestId = v => typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  const formatValue = (key,value) => key==='is_registered' && value!=null ? (value?'등기':'미등기') : (value??'—');
  function create({client,dialog,receiptOutside,getContext,refresh,refreshAfterEdit,findReturnFocus}) {
    const find = key => dialog.querySelector(`[data-official-edit=${key}]`);
    const select=find('record'), form=find('form'), save=find('save'), message=find('status'), list=find('history');
    const originals=find('source'), retry=find('retry'), controls=Object.fromEntries(fields.map(f=>[f,find(f)]));
    const remove=find('delete'), deleteForm=find('delete_form'), reason=find('delete_reason'), confirm=find('delete_confirm');
    const cancel=find('delete_cancel'), target=find('delete_target'), blocked=find('delete_block'), closeButton=find('close');
    const receiptInside=find('receipt'),receiptPanels=[receiptInside,receiptOutside].map(root=>({
      root,status:root.querySelector('[data-edit-receipt-status]'),button:root.querySelector('[data-edit-receipt-check]')}));
    let view=null, seq=0, previous=null, suspended=false,lastRecovery=null;
    const drafts=new Map(), deleting=new Set(), recoveries=new Map();
    const key=(scope,id)=>JSON.stringify([scope,id]);
    const now=()=>{const c=getContext();return c?.allowed ? c.key : '';};
    const active=r=>!!r&&view===r && r.seq===seq && dialog.open && now()===r.owner && r.id===select.value;
    const scope=()=>{
      const c=getContext();
      return c?.allowed&&requestId(c.actorId)&&requestId(c.coopId)?
        {actor:c.actorId,coop:c.coopId,storageKey:'erp:official-edit-receipt:v1:'+c.actorId+':'+c.coopId}:null;
    };
    function currentRecovery(){
      const s=!suspended&&scope();if(!s)return null;
      let entry=recoveries.get(s.storageKey);
      if(!entry){
        entry={...s,op:null,notice:'',tone:'info'};
        let saved;
        try{saved=JSON.parse(window.sessionStorage.getItem(s.storageKey)||'null');}catch(_){}
        if(requestId(saved?.key)&&recordId(saved?.record))
          entry.op={key:saved.key,id:saved.record,phase:'waiting',resume:true};
        recoveries.set(s.storageKey,entry);
      }
      return entry;
    }
    const input=()=>Object.fromEntries(fields.map(f=>[f,f==='is_registered'?controls[f].checked:controls[f].value]));
    const write=values=>fields.forEach(f=>{ if(f==='is_registered')controls[f].checked=values?.[f]===true;else controls[f].value=values?.[f]??''; });
    const baseline=data=>({name:data.name||'',term_start_date:data.term_start_date||'',term_end_date:data.term_end_date||'',
      is_registered:data.is_registered===true,term_count:data.term_count==null?'':String(data.term_count)});
    const note=text=>{message.textContent=text;};
    const pending=r=>currentRecovery()?.op?.id===r.id||deleting.has(key(r.owner,r.id));
    const canDelete=r=>r?.data?.delete_block_reason===null && !r.data.lock_reason && !r.conflict;
    function retain(){
      const r=view;
      if(!r?.data || r.data.lock_reason)return;
      const id=key(r.owner,r.id), v=input();
      if(JSON.stringify(v)===JSON.stringify(r.baseline))drafts.delete(id);
      else drafts.set(id,{revision:r.expected,values:v});
    }
    function sync(r){
      const op=currentRecovery()?.op;
      const editable=!!r?.data && !r.data.lock_reason && !r.conflict, busy=!!r && pending(r);
      const deleteBusy=!!r && deleting.has(key(r.owner,r.id)), preparing=r?.deleteMode===true;
      fields.forEach(f=>{controls[f].disabled=!editable||busy||preparing||(f==='is_registered' && r.data.category!=='executive');});
      save.disabled=!editable||busy||!!op||preparing||JSON.stringify(input())===JSON.stringify(r?.baseline);
      select.disabled=deleteBusy||(!!r&&op?.id===r.id&&op.phase==='sending');
      save.textContent=op?.phase==='sending'&&op.id===r?.id?'저장 중…':'저장';
      remove.hidden=!canDelete(r)||preparing;
      remove.disabled=busy;
      blocked.textContent=deleteLocks[r?.data?.delete_block_reason]||'';
      blocked.hidden=!blocked.textContent||!!r?.data?.lock_reason;
      deleteForm.hidden=!preparing;
      target.textContent=preparing?`${r.data.name||'선택한 임원'} · ${r.data.role||'직책'}`:'';
      reason.disabled=deleteBusy; confirm.disabled=busy||!canDelete(r);
      confirm.textContent=deleteBusy?'처리 중…':'삭제 확정';
      cancel.disabled=closeButton.disabled=deleteBusy;
    }
    function history(items){
      list.replaceChildren(); const d=dialog.ownerDocument;
      for(const entry of Array.isArray(items)?items:[]){
        const item=d.createElement('li'), who=d.createElement('div');
        const time=Date.parse(entry.updated_at);
        who.className='fw-semibold';who.textContent=`${entry.actor_label || '관리자'} · ${Number.isFinite(time)?new Date(time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—'}`;
        item.append(who);
        Object.entries(entry.changes||{}).forEach(([f,pair])=>{
          if(!Array.isArray(pair))return;
          const value=f==='delete_reason'?'오기 삭제 · 사유: '+String(pair[1]??'')
            : labels[f]?`${labels[f]}: ${formatValue(f,pair[0])} → ${formatValue(f,pair[1])}`:'';
          if(value){const line=d.createElement('div');line.textContent=value;item.append(line);}
        });
        list.append(item);
      }
      find('history_empty').hidden=list.childElementCount>0;
    }
    async function read(id=select.value, discard=false, keepVisible=false){
      const owner=now();if(!owner||!dialog.open||!revision(id))return;
      const visible=keepVisible&&view?.id===id&&view.owner===owner?input():null;
      retain();
      const dk=key(owner,id);
      if(discard)drafts.delete(dk);
      const cached=drafts.get(dk), r={owner,id,seq:++seq};view=r;
      reason.value='';write(cached?.values??visible);
      if(!visible){originals.textContent='';history([]);}
      retry.hidden=true;note('임원 정보와 변경 기록을 확인하고 있습니다…');sync(r);
      let timer;
      try {
        const response=await Promise.race([client.rpc('read_official_record_edit_v2',{p_official_id:id}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('조회 지연')),12000);})]);
        if(!active(r))return;
        const data=response.data;
        if(response.error||String(data?.id)!==id||!revision(data?.revision))throw Error('조회 실패');
        r.data=data;r.baseline=baseline(data);r.expected=cached?.revision??data.revision;
        originals.textContent=`${data.role || '직책'}${data.lock_reason ? ' · 읽기 전용' : ''}`;
        r.conflict=!!cached && String(r.expected)!==String(data.revision) && !data.lock_reason;
        write(data.lock_reason ? r.baseline : cached?.values??r.baseline);history(data.history);
        if(r.conflict){note('다른 곳에서 먼저 수정했습니다. 입력은 유지됩니다. 최신 값을 불러오려면 아래 버튼을 눌러 주세요.');retry.hidden=false;retry.textContent='작성값 버리고 최신 값 보기';}
        else note(data.lock_reason?(lockText[data.lock_reason]||'원본으로 연결된 기록은 수정할 수 없습니다.'):'');
        sync(r);
      } catch {if(active(r)){note('임원 정보를 확인하지 못했습니다.');retry.hidden=false;retry.textContent='다시 확인';}}
      finally{clearTimeout(timer);}
    }
    function paintRecovery(){
      const entry=currentRecovery(),op=entry?.op;
      const text=op?(op.phase==='sending'?'저장 요청을 처리하는 중입니다.':op.phase==='checking'?
        '저장 결과를 확인하고 있습니다.':op.notice||'이전 저장 결과를 먼저 확인해 주세요.'):entry?.notice||'';
      for(const panel of receiptPanels){
        panel.root.hidden=!text||(panel.root===receiptInside?(!dialog.open||(!op&&entry?.record!==view?.id)):dialog.open);
        panel.status.textContent=text;
        panel.status.classList.toggle('text-success',!op&&entry?.tone==='success');
        panel.status.classList.toggle('text-danger',!op&&entry?.tone==='warning');
        panel.button.hidden=!op||op.phase==='sending';
        panel.button.disabled=op?.phase==='checking';
      }
      if(active(view))sync(view);
    }
    function suspendCheck(entry){
      const op=entry?.op;
      if(op?.control){
        const control=op.control;op.control=null;op.phase='waiting';op.resume=true;control.abort();
      }
    }
    function updateAccess(){
      suspended=!scope();
      const entry=currentRecovery();
      if(lastRecovery!==entry)suspendCheck(lastRecovery);
      lastRecovery=entry;paintRecovery();
      if(entry?.op?.phase==='waiting'&&entry.op.resume)void checkResult(entry,entry.op);
    }
    const isCurrent=(entry,op)=>currentRecovery()===entry&&entry.op===op;
    const args=(entry,op)=>({p_request_id:op.key,p_expected_actor:entry.actor,p_expected_coop:entry.coop});
    const knownRejections={
      changed:'다른 곳에서 수정했거나 기록이 잠겼습니다. 작성한 내용은 남겨두었습니다.',
      linked:'다른 곳에서 수정했거나 기록이 잠겼습니다. 작성한 내용은 남겨두었습니다.',
      term_duplicate:'이 조합원의 같은 직책에 이미 쓰인 회차입니다. 다른 회차를 선택해 주세요.',
      term_invalid:'회차는 1 이상의 정수로 입력해 주세요.',
      invalid:'등록명과 임기 날짜를 확인해 주세요.'
    };
    function finishResult(entry,op,result){
      if(!isCurrent(entry,op))return false;
      const applied=result?.state==='applied'&&String(result.id)===op.id&&revision(result.revision)&&typeof result.changed==='boolean';
      const notApplied=result?.state==='not_applied';
      const rejected=result?.state==='rejected'&&Object.hasOwn(knownRejections,result.reason);
      if(!applied&&!notApplied&&!rejected)return false;
      try{
        const stored=JSON.parse(window.sessionStorage.getItem(entry.storageKey)||'null');
        if(stored?.key===op.key)window.sessionStorage.removeItem(entry.storageKey);
      }catch(_){}
      entry.op=null;
      entry.record=op.id;
      entry.notice=applied?'저장했습니다.':notApplied?(op.denied?
        '저장되지 않았습니다. 수정 권한을 다시 확인해 주세요.':'저장되지 않은 것을 확인했습니다. 입력 내용을 확인한 뒤 저장해 주세요.'):
        knownRejections[result.reason];
      entry.tone=applied?'success':rejected||op.denied?'warning':'info';
      if(applied&&op.draftKey&&JSON.stringify(drafts.get(op.draftKey)?.values)===op.sent)drafts.delete(op.draftKey);
      const r=view;
      if(active(r)&&r.id===op.id){
        if(applied){
          // The server receipt is independent from the follow-up read.
          // Do not re-capture the submitted fields as an unsaved draft.
          r.data=null;
          void read(r.id,false,true);
        }else if(rejected&&['changed','linked'].includes(result.reason)){
          r.conflict=true;retry.hidden=false;retry.textContent='작성값 버리고 최신 값 보기';
        }
      }
      paintRecovery();
      if(applied)void refreshAfterEdit?.();
      return true;
    }
    async function checkResult(entry,op){
      if(!isCurrent(entry,op)||op.phase!=='waiting')return;
      const control=op.control=new AbortController();
      op.phase='checking';op.resume=false;paintRecovery();
      let notice='저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
      try{
        const deadline=window.ERPReadDeadline;
        const {data,error}=await deadline.run(signal=>deadline.query(
          client.rpc('official_record_check_edit_request',args(entry,op)),signal),{signal:control.signal,timeoutMs:10000});
        if(!isCurrent(entry,op)||op.control!==control||error)return;
        if(finishResult(entry,op,data))return;
        if(data?.state==='pending')notice='아직 저장을 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.';
      }catch(_){}
      finally{
        if(op.control===control){
          op.control=null;op.phase='waiting';op.notice=notice;
          if(isCurrent(entry,op))paintRecovery();
        }
      }
    }
    async function sendEdit(entry,op,values){
      let timer;
      try{
        const {data,error}=await Promise.race([
          client.rpc('official_record_apply_edit_request',{...args(entry,op),...values}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('OFFICIAL_EDIT_WRITE_TIMEOUT')),10000);})
        ]);
        if(!error&&finishResult(entry,op,data))return;
        if(error?.code==='42501')op.denied=true;
      }catch(_){}
      finally{clearTimeout(timer);}
      op.phase='waiting';op.resume=true;
      if(isCurrent(entry,op))void checkResult(entry,op);
    }
    function submit(event){
      event.preventDefault();const r=view,entry=currentRecovery();
      if(!entry||entry.op||!r?.data||!active(r)||r.data.lock_reason||r.conflict||r.deleteMode||pending(r))return;
      const values=input(), name=values.name.trim();
      if(JSON.stringify(values)===JSON.stringify(r.baseline))return;
      const count=values.term_count===''?null:Number(values.term_count);
      if(controls.term_count.validity?.badInput||(count===null && r.baseline.term_count!=='') ||
         (count!==null && (!/^\d+$/.test(values.term_count)||!Number.isSafeInteger(count)||count<1||count>2147483646))){
        note('회차는 1 이상의 정수로 입력해 주세요.');return;
      }
      if(name.length>80||/[\x00-\x1f@]/.test(name)||name.replace(/[^0-9]/g,'').length>=9 || !values.term_start_date||!values.term_end_date||values.term_end_date<values.term_start_date){note('등록명과 임기 날짜를 확인해 주세요.');return;}
      const op={key:window.crypto.randomUUID(),id:r.id,phase:'sending',draftKey:key(r.owner,r.id),sent:JSON.stringify(values)};
      try{window.sessionStorage.setItem(entry.storageKey,JSON.stringify({key:op.key,record:op.id}));}
      catch(_){note('저장 결과를 다시 확인할 수 있도록 브라우저 저장소를 허용해 주세요. 요청은 보내지 않았습니다.');return;}
      retain();entry.op=op;entry.notice='';note('');paintRecovery();
      void sendEdit(entry,op,{p_official_id:r.id,p_expected_revision:r.expected,p_name:name||null,
        p_term_start:values.term_start_date,p_term_end:values.term_end_date,p_is_registered:values.is_registered,p_term_count:count});
    }
    function cancelDelete(){
      const r=view;
      if(!r?.deleteMode||pending(r))return;
      r.deleteMode=false;reason.value='';note('');sync(r);
      (remove.hidden?select:remove).focus();
    }
    async function deleteRecord(event){
      event.preventDefault();const r=view;
      if(!r?.deleteMode||!active(r)||!canDelete(r)||pending(r))return;
      const why=cleanReason(reason.value);
      if(!why||why.length>300){note('삭제 사유를 입력해 주세요.');reason.focus();return;}
      const dk=key(r.owner,r.id);deleting.add(dk);note('삭제하고 있습니다…');sync(r);
      let timer, done=false;
      try{
        const {data,error}=await Promise.race([
          client.rpc('void_official_record',{p_official_id:r.id,p_expected_revision:r.expected,p_reason:why}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('처리 지연')),12000);})
        ]);
        if(error)throw error;
        if(String(data?.id)!==r.id||!revision(data?.revision)||data.status!=='voided'||typeof data.changed!=='boolean')throw Error('응답 불명');
        drafts.delete(dk);done=true;
      }catch(error){
        if(!active(r))return;
        if(error?.code==='PT409'||error?.code==='42501'){
          r.conflict=true;note('기록이나 권한이 달라졌습니다. 최신 기록을 확인해 주세요.');
          retry.hidden=false;retry.textContent=JSON.stringify(input())===JSON.stringify(r.baseline)
            ?'최신 기록 보기':'작성값 버리고 최신 값 보기';
        }else if(error?.code==='55P03')note('연결된 기록을 확인 중입니다. 잠시 후 다시 시도해 주세요.');
        else note('삭제 결과를 확인하지 못했습니다. 같은 사유로 다시 확인해 주세요.');
      }finally{clearTimeout(timer);deleting.delete(dk);if(active(r))sync(r);}
      if(active(r)&&done){
        const selected=select.selectedOptions[0];
        if(selected&&!selected.textContent.endsWith(' · 삭제됨'))selected.textContent+=' · 삭제됨';
        r.data=null;await read(r.id);
        if(view?.data&&active(view)&&view.id===r.id&&view.data.lock_reason==='VOIDED'){note('삭제했습니다.');closeButton.focus();}
      }
      if(done&&now()===r.owner)await refresh?.();
    }
    function close(force=false){
      if(!dialog.open)return;
      if(!force&&view&&deleting.has(key(view.owner,view.id)))return;
      retain();const origin=previous, restore=origin?.owner===now() && dialog.contains(dialog.ownerDocument.activeElement);
      view=null;previous=null;++seq;dialog.close();paintRecovery();
      if(restore) (origin.trigger?.isConnected ? origin.trigger : findReturnFocus?.(origin.ids))?.focus({preventScroll:true});
    }
    function open(rows,trigger){
      const owner=now();if(!owner || !rows?.length || dialog.open)return;
      previous={trigger,owner,ids:rows.map(row=>String(row.id))};select.replaceChildren();
      for(const row of rows){const option=dialog.ownerDocument.createElement('option');option.value=String(row.id);option.textContent=`${row.role || '직책'} · ${row.term_start_date || '—'}${row.status==='voided'?' · 삭제됨':row.status==='inactive'?' · 종료':''}`;select.append(option);}
      dialog.showModal();select.focus({preventScroll:true});void read();updateAccess();
    }
    form.addEventListener('submit',event=>{void submit(event);});
    form.addEventListener('input',()=>{retain();sync(view);});
    select.addEventListener('change',()=>{void read();});
    retry.addEventListener('click',()=>{void read(select.value,!!view?.conflict);});
    remove.addEventListener('click',()=>{
      const r=view;if(!r||!active(r)||!canDelete(r)||pending(r))return;
      r.deleteMode=true;note('');sync(r);reason.focus();
    });
    cancel.addEventListener('click',cancelDelete);
    deleteForm.addEventListener('submit',event=>{void deleteRecord(event);});
    closeButton.addEventListener('click',()=>close());
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(view?.deleteMode)cancelDelete();else close();});
    for(const panel of receiptPanels)panel.button.addEventListener('click',()=>{
      const entry=currentRecovery();if(entry?.op)void checkResult(entry,entry.op);
    });
    function pause(){
      suspended=true;suspendCheck(lastRecovery);close(true);paintRecovery();
    }
    return Object.freeze({open,pause,updateAccess});
  }
  window.OfficialRecordEdit=Object.freeze({create});
})();
