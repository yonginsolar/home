/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* v1.3.3 — Protect open editors from list reloads within the same festival. */
(() => {
  'use strict';
  const money = (n) => `${Number(n || 0).toLocaleString('ko-KR')}원`;
  const today = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  const errors = {
    ADMIN_REQUIRED: '관리 권한이 없거나 로그인 시간이 만료되었습니다.',
    EDIT_REQUIRED: '회계 등록 권한이 필요합니다.',
    EVENT_NOT_FOUND: '행사를 먼저 등록하고 선택해 주세요.',
    INCOME_CHANGED: '다른 화면에서 변경된 내역입니다. 새로고침한 뒤 다시 확인해 주세요.',
    INCOME_NOT_FOUND: '해당 재료비 내역을 조회할 수 없습니다.',
    INCOME_RECEIPT_EXCEEDS_BALANCE: '입금액은 0원보다 크고 남은 금액 이하여야 합니다.',
    INCOME_BELOW_RECEIVED: '예정 금액을 이미 받은 금액보다 작게 바꿀 수 없습니다.',
    INVALID_INCOME_DATE: '입금일은 실제 입금 날짜로, 오늘까지 입력해 주세요.',
    INVALID_INCOME_INPUT: '행사·정산처·내용·금액을 확인해 주세요.',
    JOURNAL_NOT_LINKABLE: '연결할 수 없는 전표입니다. 이미 연결됐는지, 날짜와 금액이 맞는지 확인해 주세요.',
    REQUEST_CONFLICT: '이전 요청과 내용이 다릅니다. 새로고침 후 처리 결과부터 확인해 주세요.',
    ACCOUNT_SETUP_REQUIRED: '회계 계정 설정을 먼저 확인해 주세요.',
    FESTIVAL_INCOME_JOURNAL_LINKED: '입금 기록에 연결된 전표입니다. 회계 기록과 입금 기록을 함께 확인해 주세요.'
  };
  const readable = (e) => {
    const message = String(e?.message || e || '');
    const key = Object.keys(errors).find((k) => message.includes(k));
    if (key) return errors[key];
    if (/결산|마감|PERIOD_CLOSED/.test(message)) return '결산이 마감된 기간에는 입금 전표를 추가할 수 없습니다. 회계 마감을 확인해 주세요.';
    return '저장 결과를 확인하지 못했습니다. 새로고침하여 처리 결과를 확인한 뒤 다시 시도해 주세요.';
  };
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(text, handler, secondary = false) {
    const el = node('button', text, secondary ? 'secondary compact' : 'compact');
    el.type = 'button';
    el.addEventListener('click', handler);
    return el;
  }
  function field(form, text, name, type = 'text', value = '', options = {}) {
    const label = node('label', text, options.wide ? 'full' : '');
    const input = document.createElement(type === 'select' ? 'select' : 'input');
    if (type !== 'select') input.type = type;
    input.name = name;
    input.value = value ?? '';
    if (options.required) input.required = true;
    if (options.maxLength) input.maxLength = options.maxLength;
    if (type === 'number') { input.dataset.numberGroup = ''; input.min = options.min ?? 1; input.max = options.max ?? 100000000000; input.step = '1'; input.inputMode = 'numeric'; }
    label.append(input);
    form.append(label);
    return input;
  }
  function check(parent, text, checked) {
    const label = node('label', undefined, 'check');
    const input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked;
    label.append(input, node('span', text)); parent.append(label);
    return input;
  }
  window.FestivalIncome = {
    init({ root, rpc, getEvents, getSelectedEvent, editable, beginRead = () => () => true }) {
      let busy = false, offset = 0, total = 0, items = [];
      let lifecycleRevision = 0, read = null, listedEvent = null, listReady = false;
      const eventKey=()=>getSelectedEvent ? getSelectedEvent()?.id || null : 'all';
      const currentRead=panel=>{const revision=lifecycleRevision,check=beginRead(panel);return()=>revision===lifecycleRevision&&!document.hidden&&!window.frameElement?.hidden&&check();};
      const leave=()=>{
        lifecycleRevision++;
        if(!read)return;
        const interrupted=read;read=null;interrupted.controller.abort();
        list.removeAttribute('aria-busy');
        setStatus('재료비 조회가 중단됐습니다. 새로고침으로 다시 확인해 주세요.',true);syncBusy();
      };
      window.addEventListener?.('pagehide',leave);
      document.addEventListener?.('visibilitychange',()=>{if(document.hidden)leave();});
      if(window.frameElement&&typeof MutationObserver==='function')new MutationObserver(()=>{if(window.frameElement.hidden)leave();}).observe(window.frameElement,{attributes:true,attributeFilter:['hidden']});
      let registrationEventId = null, decideRegistrationOpen = false;
      const createDrafts = new Map();
      const eventSelects = new Set();
      const requestKeys = new Map();
      root.className = 'card festival-income';
      const header = node('div', undefined, 'section-heading');
      const heading = node('div'); heading.append(node('h2', '🧾 재료비'),
        node('p', '행사 주관사에서 받을 재료비를 적어 두고, 실제 입금 후 확인해 주세요. 입금 확인을 누르면 회계 전표도 함께 기록됩니다.', 'muted'));
      const refresh = button('새로고침', () => { if(!busy&&!read)void reloadVisibleList(retryOffset); }, true);
      let retryOffset=0;
      header.append(heading, refresh);
      const summary = node('div', undefined, 'income-summary');
      const status = node('p', '', 'status'); status.setAttribute('role', 'status');
      const createDetails = node('details', undefined, 'sub-panel');
      createDetails.open = true;
      createDetails.append(node('summary', '받을 재료비 등록'));
      const createForm = makePlanForm();
      createDetails.append(createForm.form);
      createDetails.hidden = !editable;
      const list = node('div', undefined, 'income-list');
      const pageInfo = node('p', '', 'income-page-info');
      const pager = node('div', undefined, 'toolbar');
      const previous = button('이전 30건', () => { if(canUseRows())void reloadVisibleList(Math.max(0,offset-30)); }, true);
      const next = button('다음 30건', () => { if(canUseRows())void reloadVisibleList(offset+30); }, true);
      pager.append(previous,next);
      previous.hidden=next.hidden=true;
      root.replaceChildren(header,summary,createDetails,status,list,pageInfo,pager);

      const finishEditMessage='편집 중인 내용을 저장하거나 닫은 뒤 다시 조회해 주세요.';
      const hasOpenEditor=()=>Boolean(list.querySelector('.income-editor'));
      function setStatus(text, error=false) { status.textContent=text;status.classList.toggle('error',error); }
      function reloadVisibleList(page) {
        if(hasOpenEditor()) { setStatus(finishEditMessage);return Promise.resolve(false); }
        return reload({preserveEdits:true,page});
      }
      function canUseRows() { return !busy && listReady && !read && listedEvent !== null && listedEvent===eventKey(); }
      function syncBusy() {
        root.querySelectorAll('button,input,select').forEach(el => {
          el.disabled=busy||el.dataset.readonly==='true'||(el===refresh&&!!read)||
            ((list.contains(el)||pager.contains(el))&&!el.matches('.income-editor .cancel')&&!canUseRows());
        });
      }
      async function run(fn) {
        if (busy) return;
        busy=true;syncBusy();setStatus('처리 중입니다.');
        try { await fn(); } catch(e) { setStatus(readable(e),true); }
        finally { busy=false;syncBusy(); }
      }
      function keyed(scope, data) {
        const fingerprint=JSON.stringify(data);
        const old=requestKeys.get(scope);
        const entry=old?.fingerprint===fingerprint ? old : {fingerprint,key:crypto.randomUUID()};
        requestKeys.set(scope,entry);
        return {...data,request_key:entry.key};
      }
      function fillEvents(select, preferred='') {
        const selected=preferred || select.value;
        select.replaceChildren();
        const events=getEvents().filter(e=>e.is_active || e.id===selected);
        const placeholder=node('option',events.length?'행사를 선택해 주세요':'위에서 행사를 먼저 등록해 주세요');placeholder.value='';select.append(placeholder);
        events.forEach(e=>{const option=node('option',`${e.event_date} · ${e.event_name}`);option.value=e.id;select.append(option);});
        if(events.some(e=>e.id===selected)) select.value=selected;
        else if(events.length===1) select.value=events[0].id;
      }
      function makePlanForm(plan) {
        const form=node('form',undefined,'form-grid income-form');
        const event=getSelectedEvent ? null : field(form,'행사','event_id','select','',{required:true,wide:true});
        if(event){eventSelects.add(event);fillEvents(event,plan?.event_id);}
        field(form,'받을 곳 (주관사·정산기관)','payer_name','text',plan?.payer_name,{required:true,maxLength:120});
        field(form,'받을 금액 (부가세 포함)','expected_amount','number',plan?.expected_amount,{required:true});
        field(form,'메모 (선택)','note','text',plan?.note,{maxLength:500,wide:true});
        const invoice=plan?null:check(form,'세금계산서 발행 완료',false);
        const submit=node('button',plan?'수정 저장':'받을 재료비 등록');submit.type='submit';form.append(submit);
        form.addEventListener('submit',e=>{
          e.preventDefault();if(!editable || busy || !root.contains(form) || (plan&&!canUseRows()) || !form.reportValidity())return;
          const data=Object.fromEntries(new FormData(form));data.expected_amount=Number(ERPNumberInput.raw(data.expected_amount));
          if(getSelectedEvent)data.event_id=getSelectedEvent()?.id;
          const selected=getEvents().find(item=>item.id===data.event_id);
          if(!selected?.is_active){setStatus('재료비를 등록할 축제를 먼저 선택해 주세요.',true);return;}
          data.title=plan?.title || `${selected.event_name} 재료비`;
          data.due_date=plan?.due_date || null;
          if(!plan)data.invoice_issued=invoice.checked;
          run(async()=>{
            if(plan) {data.id=plan.id;data.version=plan.version;await rpc('update',data);}
            else {const key=`create:${data.event_id}`;await rpc('create',keyed(key,data));requestKeys.delete(key);createDrafts.delete(data.event_id);form.reset();if(event)fillEvents(event);createDetails.open=false;}
            if(await reload())setStatus(plan?'예정 내역을 수정했습니다.':'받을 재료비를 등록했습니다. 실제 입금 후 입금 확인을 눌러 주세요.');
          });
        });
        return {form,event};
      }
      function showEditor(card, title, form) {
        card.querySelector('.income-editor')?.remove();
        const editor=node('div',undefined,'income-editor');editor.append(node('h4',title),form);
        const cancel=button('닫기',()=>{
          editor.remove();
          if(!hasOpenEditor()&&status.textContent===finishEditMessage)setStatus('');
        },true);cancel.classList.add('cancel');form.append(cancel);card.append(editor);
      }
      function receiptEditor(card,plan) {
        const form=node('form',undefined,'form-grid income-form');
        const date=field(form,'실제 입금일','received_date','date',today(),{required:true});date.max=today();
        const amount=field(form,'실제 받은 금액','amount','number',plan.outstanding_amount,{required:true,max:plan.outstanding_amount});
        const submit=node('button','입금 확인·회계 기록');submit.type='submit';form.append(submit);let confirming=false;
        form.addEventListener('submit',async e=>{
          e.preventDefault();if(!editable || !root.contains(form) || !canUseRows() || !form.reportValidity() || confirming)return;
          const data={id:plan.id,version:plan.version,received_date:date.value,amount:Number(ERPNumberInput.raw(amount.value))};
          const isCurrent=currentRead(),eventId=getSelectedEvent?.()?.id;confirming=true;submit.disabled=true;
          try{
            if(!(await window.CoopDialog.confirm(`${plan.payer_name}에서 ${money(data.amount)}을 실제로 받으셨나요?\n입금 확인과 회계 전표를 함께 저장합니다. 이미 회계에 입력했다면 취소하고 ‘기존 전표 연결’을 이용해 주세요.`)))return;
            if(!isCurrent()||!root.contains(form)||!canUseRows()||getSelectedEvent&&getSelectedEvent()?.id!==eventId)return;
            await run(async()=>{await rpc('receive',keyed(`receive:${plan.id}`,data));requestKeys.delete(`receive:${plan.id}`);if(!isCurrent())return;if(await reload()&&isCurrent())setStatus('입금 확인과 회계 전표 저장을 완료했습니다.');});
          }finally{confirming=false;submit.disabled=busy||!editable;}
        });
        showEditor(card,'실제 입금 확인',form);
      }
      async function linkEditor(card,plan) {
        const isCurrentRead=currentRead(),readEvent=getSelectedEvent?.()?.id;
        const result=await rpc('journals',{id:plan.id});
        if(!isCurrentRead()||!root.contains(card)||getSelectedEvent&&getSelectedEvent()?.id!==readEvent)return;
        const journals=result.items || [];
        if(!journals.length){setStatus('연결할 수 있는 재료비 입금 전표가 없습니다. 회계의 날짜·계정·금액을 확인해 주세요.');return;}
        const form=node('form',undefined,'form-grid income-form');
        const select=field(form,'이미 입력한 재료비 입금 전표','journal','select','',{required:true,wide:true});
        const placeholder=node('option','날짜·내용·입금액을 보고 선택해 주세요');placeholder.value='';select.append(placeholder);
        journals.forEach((j,i)=>{const option=node('option',`${j.received_date} · ${j.description || '행사 재료비 입금'} · ${money(j.amount)}`);option.value=String(i);select.append(option);});
        const info=node('p','선택한 기존 전표에 연결합니다. 새 전표는 만들지 않습니다.','muted full');form.append(info);
        select.addEventListener('change',()=>{const j=journals[Number(select.value)];info.textContent=select.value!==''&&j?`${j.received_date} · ${money(j.amount)} 입금에 연결합니다. 새 전표는 만들지 않습니다.`:'선택한 기존 전표에 연결합니다. 새 전표는 만들지 않습니다.';});
        const submit=node('button','기존 전표 연결');submit.type='submit';form.append(submit);let confirming=false;
        form.addEventListener('submit',async e=>{
          e.preventDefault();if(!editable || !root.contains(form) || !canUseRows() || !form.reportValidity() || confirming)return;
          const j=journals[Number(select.value)];if(!j || select.value==='')return;
          const isCurrent=currentRead(),eventId=getSelectedEvent?.()?.id;confirming=true;submit.disabled=true;
          try{
            if(!(await window.CoopDialog.confirm(`${j.received_date} · ${money(j.amount)}\n${j.description || ''}\n이 기존 전표에 연결할까요? 회계 금액을 다시 입력하지 않습니다.`)))return;
            if(!isCurrent()||!root.contains(form)||!canUseRows()||getSelectedEvent&&getSelectedEvent()?.id!==eventId)return;
            await run(async()=>{await rpc('link',keyed(`link:${plan.id}`,{id:plan.id,version:plan.version,received_date:j.received_date,amount:Number(j.amount),journal_trans_id:j.journal_trans_id}));requestKeys.delete(`link:${plan.id}`);if(!isCurrent())return;if(await reload()&&isCurrent())setStatus('기존 전표에 연결했습니다. 새 회계 전표는 만들지 않았습니다.');});
          }finally{confirming=false;submit.disabled=busy||!editable;}
        });
        showEditor(card,'기존 회계 전표 연결',form);setStatus('연결할 기존 전표를 선택해 주세요.');
      }
      function render() {
        eventSelects.forEach(select=>{if(!root.contains(select)&&select!==createForm.event)eventSelects.delete(select);});
        list.replaceChildren();
        if(!items.length)list.append(node('p','해당하는 재료비 내역이 없습니다.','muted'));
        items.forEach(plan=>{
          const paid=Number(plan.outstanding_amount)===0;
          const card=node(paid?'details':'article',undefined,`income-item${paid?' paid-compact':''}`);
          if(paid)card.append(node('summary',`${plan.payer_name} · ${money(plan.received_amount)} 입금 완료`));
          else card.append(node('h3',plan.payer_name),node('span',Number(plan.received_amount)>0?'부분 입금':'입금 대기','income-badge'));
          const amounts=node('div',undefined,'income-amounts');
          [['예정 금액',plan.expected_amount],['받은 금액',plan.received_amount],['남은 금액',plan.outstanding_amount]].forEach(([label,value])=>{const cell=node('div');cell.append(node('span',label),node('strong',money(value)));amounts.append(cell);});card.append(amounts);
          const invoice=check(card,'세금계산서 발행 완료',plan.invoice_issued);invoice.dataset.readonly=String(!editable);
          invoice.addEventListener('change',()=>{
            if(!canUseRows()||!list.contains(card)){invoice.checked=plan.invoice_issued;return;}
            const value=invoice.checked;
            run(async()=>{try{await rpc('invoice',{id:plan.id,version:plan.version,invoice_issued:value});if(await reload())setStatus(value?'세금계산서 발행 완료로 표시했습니다.':'세금계산서 발행 표시를 해제했습니다.');}catch(e){invoice.checked=plan.invoice_issued;throw e;}});
          });
          if(plan.note)card.append(node('p',plan.note,'income-note'));
          if(editable){const actions=node('div',undefined,'income-actions');
            const rowAction=act=>()=>{if(canUseRows()&&list.contains(card))act();};
            if(!paid)actions.append(button('입금 확인',rowAction(()=>receiptEditor(card,plan))),button('기존 전표 연결',rowAction(()=>run(()=>linkEditor(card,plan))),true));
            if(!getSelectedEvent || getSelectedEvent()?.is_active)actions.append(button('예정 내역 수정',rowAction(()=>{const edit=makePlanForm(plan);showEditor(card,'예정 내역 수정',edit.form);}),true));card.append(actions);}
          if(plan.receipts?.length){const history=node('details',undefined,'income-history');history.append(node('summary',`입금 기록 ${plan.receipts.length}건`));const ul=node('ul');
            plan.receipts.forEach(r=>ul.append(node('li',`${r.received_date} · ${money(r.amount)} · ${r.source==='linked'?'기존 전표 연결':'회계 자동 기록'}${r.journal_exists?'':' · 회계 전표 확인 필요'}`)));history.append(ul);card.append(history);}
          list.append(card);
        });
        pageInfo.textContent=total?`${total.toLocaleString('ko-KR')}건 중 ${offset+1}–${Math.min(offset+30,total)}건`:'';
        previous.hidden=offset===0;next.hidden=offset+30>=total;
        syncBusy();
      }
      function clearRows() {
        listedEvent=null;listReady=false;items=[];total=0;offset=retryOffset=0;
        list.replaceChildren();summary.replaceChildren();summary.hidden=true;
        pageInfo.textContent='';previous.hidden=next.hidden=true;
      }
      async function reload({preserveEdits=false,page=offset}={}) {
        const event=getSelectedEvent?.(),key=eventKey(),isCurrent=currentRead('festivalIncome');
        if(!key||!isCurrent()||(preserveEdits&&hasOpenEditor()))return false;
        read?.controller.abort();
        const request={controller:new AbortController()};read=request;listReady=false;retryOffset=page;
        const current=()=>read===request&&key===eventKey()&&isCurrent();
        list.setAttribute('aria-busy','true');
        setStatus('선택한 축제의 재료비를 불러오고 있습니다.');syncBusy();
        try {
          const data=await window.ERPReadDeadline.run(signal=>rpc('list',{filter:'all',offset:page,...(event?{event_id:event.id}:{})},{signal}),
            {timeoutMs:8000,signal:request.controller.signal});
          if(!current()||(preserveEdits&&hasOpenEditor()))return false;
          if(!Array.isArray(data?.items))throw new Error('FESTIVAL_INCOME_READ');
          if(page>0&&!data.items.length)return reload({preserveEdits,page:Math.max(0,page-30)});
          items=data.items;total=Number(data.total||0);offset=retryOffset=page;listedEvent=key;listReady=true;
          summary.replaceChildren();
          summary.hidden=Number(data.summary?.outstanding_amount||0)===0;
          if(!summary.hidden){const cell=node('div');cell.append(node('span','아직 받을 재료비'),node('strong',money(data.summary?.outstanding_amount)));summary.append(cell);}
          if(decideRegistrationOpen){
            decideRegistrationOpen=false;
            if(!Array.from(createForm.form.elements).some(el=>el.name&&el.value))
              createDetails.open=Number(data.summary?.plan_count ?? data.total ?? 0)===0;
          }
          render();setStatus('');return true;
        }catch(error){
          if(current())setStatus((error?.code==='ERP_READ_TIMEOUT'?'재료비 조회가 지연되었습니다.':'재료비를 불러오지 못했습니다.')+' 새로고침으로 다시 확인해 주세요.',true);
          return false;
        }finally{
          if(read===request){read=null;list.removeAttribute('aria-busy');syncBusy();}
        }
      }
      function selectEvent() {
        const key=eventKey();
        if(registrationEventId!==key){
          const fields=Array.from(createForm.form.querySelectorAll('input,select'));
          if(registrationEventId)createDrafts.set(registrationEventId,{open:createDetails.open,fields:fields.map(el=>({value:el.value,checked:el.checked}))});
          read?.controller.abort();read=null;list.removeAttribute('aria-busy');clearRows();
          registrationEventId=key;createForm.form.reset();
          const draft=createDrafts.get(key);
          if(draft)fields.forEach((el,i)=>{el.value=draft.fields[i].value;el.checked=draft.fields[i].checked;});
          createDetails.open=draft?.open??true;
          decideRegistrationOpen=!draft;
        }
        createDetails.hidden=!editable||(!key||(getSelectedEvent&&!getSelectedEvent()?.is_active));
        if(!key){setStatus('');syncBusy();return Promise.resolve(false);}
        return reload({preserveEdits:true});
      }
      const controller={reload:()=>reloadVisibleList(retryOffset),refresh:()=>reload({preserveEdits:true}),refreshEvents:()=>eventSelects.forEach(select=>fillEvents(select)),isBusy:()=>busy,selectEvent,
        close:()=>{leave();clearRows();registrationEventId=null;createDrafts.clear();requestKeys.clear();createForm.form.reset();},ready:selectEvent()};
      return controller;
    }
  };
})();
