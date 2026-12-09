(function (global) {
  'use strict';
  const labels = {
    linked: '기존 연결 유지', link: '기존 발전소에 연결', create: '새 발전소 등록',
    invalid_link: '연결된 발전소가 없거나 다른 조합입니다.',
    duplicate_monitor: '모니터 목록에 같은 발전소 이름이 있습니다.',
    duplicate_site: '같은 이름으로 등록된 발전소가 여러 곳입니다.',
    site_already_linked: '이미 다른 모니터에 연결된 발전소입니다.',
    invalid_source: '이름·용량·주소·표시순서를 확인해 주세요.'
  };
  const editable = new Set(['link','create']), allowed = new Set(['linked',...editable]);
  const validCount = n => Number.isSafeInteger(n) && n >= 0;

  function create({client,dialog,button,getContext,refresh,previewImport,tenant=true,timeoutMs=10000}) {
    const status=dialog.querySelector('[data-import-status]'),list=dialog.querySelector('[data-import-rows]');
    const save=dialog.querySelector('[data-import-save]'),retry=dialog.querySelector('[data-import-retry]');
    const close=dialog.querySelector('[data-import-close]');
    let opened=null,plan=null,busy=false;
    const say=text=>{status.textContent=text;};
    const params=op=>({p_dashboard_id:op.dashboard,p_coop_id:op.coop});
    const key=view=>view?.actor&&view?.coop&&view?.dashboard
      ? 'erp.plant.import.request.v1:'+JSON.stringify([view.actor,view.coop,view.dashboard,tenant]) : '';
    const recovery=view=>global.ERPRecoverableWrite.create({key:key(view),timeoutMs,
      valid:entry=>entry.kind==='plant-import',
      verify:(_entry,data)=>data.dashboard_id===view.dashboard && validCount(data.created) && validCount(data.linked)});
    const pending=view=>view?.accessible && !!recovery(view).read().entry;
    const canOpen=view=>view?.ready && (view.visible || pending(view));
    const same=op=>Boolean(op && opened===op && dialog.open && getContext()?.key===op.key && getContext()?.ready);
    function sync() {
      const view=getContext();
      button.hidden=!(view?.visible || pending(view));
      button.disabled=!canOpen(view);
    }
    function invalidate() {
      opened=null; plan=null; busy=false;
      if(dialog.open)dialog.close();
      list.replaceChildren();status.textContent='';
      sync();
    }
    function showRows(rows) {
      const doc=dialog.ownerDocument;
      list.replaceChildren();
      for(const row of rows) {
        const li=doc.createElement('li');li.className='border rounded-3 px-3 py-2';
        const name=doc.createElement('strong');name.textContent=row.name||'이름 없음';
        const detail=doc.createElement('div'),progress=row.progress==null?'공정률 미입력':`공정률 ${row.progress}%`;
        detail.textContent=[labels[row.action]||'확인 필요',row.status,progress].filter(Boolean).join(' · ');
        li.append(name,detail);list.append(li);
      }
    }
    function waitForResult(message) {
      save.disabled=true;retry.disabled=false;retry.hidden=false;retry.textContent='저장 결과 확인';
      say(message);
    }
    function completed(op,data) {
      if(!same(op))return;
      invalidate();
      if(getContext()?.key===op.key)void refresh(data,op);
    }
    async function preview(op=opened,before='') {
      if(!same(op)||busy)return;
      const state=recovery(op).read();
      if(state.entry)return void verifyResult(op);
      if(state.blocked)return waitForResult('이전 요청 확인 정보를 읽지 못했습니다. 다시 확인해 주세요.');
      busy=true;plan=null;save.disabled=true;retry.disabled=true;retry.hidden=true;
      list.replaceChildren();say('가져올 발전소를 확인하고 있습니다.');
      try {
        const {data,error}=await global.ERPReadDeadline.run(signal=>{
          if(!same(op))throw new Error('INACTIVE');
          const request=previewImport?previewImport(op):client.rpc('platform_preview_power_monitor_plant_import',params(op));
          return global.ERPReadDeadline.query(request,signal);
        },{timeoutMs});
        if(!same(op))return;
        if(error||!Array.isArray(data?.rows)||typeof data.revision!=='string')throw new Error('IMPORT_PREVIEW_INVALID');
        plan=data;showRows(data.rows);
        const conflict=data.rows.some(row=>!allowed.has(row.action));
        const changes=data.rows.filter(row=>editable.has(row.action)).length;
        const otherPending=recovery(op).read();
        if(otherPending.entry||otherPending.blocked) {
          waitForResult('이전 저장 결과를 먼저 확인해 주세요.');return;
        }
        save.disabled=conflict||!changes;retry.hidden=!conflict;retry.disabled=false;retry.textContent='다시 확인';
        const detail=!data.rows.length?'가져올 발전소가 없습니다.':conflict
          ?'확인이 필요한 항목을 정리한 뒤 다시 확인해 주세요. 아직 저장한 내용은 없습니다.'
          :changes?`${changes}곳을 연결하거나 새로 등록합니다. 기존 발전소 정보는 그대로 둡니다.`
          :'모든 발전소가 이미 연결되어 있습니다.';
        say(before?before+' '+detail:detail);
      }catch(_) {
        if(!same(op))return;
        retry.hidden=false;retry.disabled=false;retry.textContent='다시 확인';
        say('목록을 확인하지 못했습니다. 같은 창에서 다시 확인해 주세요.');
      }finally{if(opened===op)busy=false;}
    }
    function request(action,op,entry,revision) {
      return client.rpc('erp_power_monitor_import_request',{
        p_action:action,...params(op),p_request_id:entry.request,p_tenant:tenant,
        ...(action==='apply'?{p_expected_revision:revision}:{})
      });
    }
    async function verifyResult(op=opened,changed=false) {
      if(!same(op)||busy)return;
      busy=true;save.disabled=true;retry.disabled=true;retry.hidden=false;retry.textContent='저장 결과 확인';
      say('이전 저장 결과를 확인하고 있습니다.');
      const result=await recovery(op).confirm(()=>same(op),entry=>request('result',op,entry));
      if(opened===op)busy=false;
      if(!same(op))return;
      if(result.state==='saved')return completed(op,result.data);
      if(result.state==='not_received'||result.state==='none') {
        return void preview(op,result.state==='not_received'?(changed
          ?'이전 확인 이후 연결이나 기본정보가 바뀌어 저장되지 않았습니다.'
          :'이전 요청은 접수되지 않았습니다.'):'');
      }
      waitForResult(result.state==='processing'
        ?'이전 요청이 아직 처리 중입니다. 잠시 후 결과를 다시 확인해 주세요.'
        :'저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.');
    }
    function open() {
      const view=getContext();
      if(!canOpen(view)||dialog.open)return;
      opened={...view};save.disabled=true;retry.hidden=true;list.replaceChildren();dialog.showModal();
      if(pending(opened))void verifyResult(opened);
      else void preview(opened);
    }
    async function apply() {
      const op=opened;
      if(!same(op)||busy||!plan||save.disabled)return;
      busy=true;save.disabled=true;retry.hidden=true;say('발전소 목록을 저장하고 있습니다.');
      const revision=plan.revision;
      const outcome=await recovery(op).start({kind:'plant-import'},()=>same(op),entry=>request('apply',op,entry,revision));
      if(opened===op)busy=false;
      if(!same(op))return;
      if(outcome.state==='saved')return completed(op,outcome.data);
      plan=null;
      if(outcome.state==='not_received'||outcome.state==='not_sent')return void preview(op,'이전 요청은 접수되지 않았습니다.');
      void verifyResult(op,outcome.error?.code==='PT409');
    }
    button.addEventListener('click',open);
    retry.addEventListener('click',()=>recovery(opened).read().entry?void verifyResult():void preview());
    save.addEventListener('click',apply);
    close.addEventListener('click',invalidate);
    dialog.addEventListener('cancel',event=>{event.preventDefault();invalidate();});
    global.addEventListener('storage',event=>{if(event.key===key(getContext()))sync();});
    return {sync,pause:invalidate};
  }
  global.PowerMonitorImport={create};
})(window);
