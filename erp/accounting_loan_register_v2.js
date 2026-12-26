/* Read and edit confirmed loan terms using the existing accounting scope. */
(function(root){
 'use strict';
 let active=null;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 function open({client,coopId,current,canEdit}){
  if(!current()||!coopId)return;
  if(active){active.dispose();}
  const wrap=el('div','','modal'), dialog=el('div','','modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable');
  wrap.tabIndex=-1;wrap.setAttribute('aria-labelledby','erp-loan-register-title');
  const pane=el('div','','modal-content'),header=el('div','','modal-header'),body=el('div','','modal-body'),actions=el('div','','modal-footer');
  const title=el('h2','대출 관리','modal-title h5');title.id='erp-loan-register-title';
  const close=el('button','','btn-close');close.type='button';close.setAttribute('aria-label','닫기');header.append(title,close);
  const report=el('p','','mt-2');report.setAttribute('role','status');
  const results=el('div','','table-responsive');
  body.append(el('p','금융기관과 약정 내용을 기록합니다. 상환 일정, 전표와 송금은 만들지 않습니다.','text-muted'),report,results);
  const button=(name,cls)=>{const n=el('button',name,cls);n.type='button';return n;};
  const newer=button('대출 등록','btn btn-primary'),more=button('다음 50건','btn btn-outline-primary'),previous=button('이전 50건','btn btn-outline-primary');
  actions.append(previous,more,newer);
  const form=el('form','','row g-3 mt-2 d-none');form.hidden=true;
  const showForm=visible=>{
   form.hidden=!visible;form.classList.toggle('d-none',!visible);
   if(visible)form.insertBefore(report,buttons);else body.insertBefore(report,results);
  };
  const fields={};
  for(const [name,label,type] of [
   ['bank','은행','text'],['loan_date','대출일','date'],['principal_krw','원금 (원)','text'],
   ['annual_rate_pct','약정 연이율 (%)','text'],['repayment_institution','상환기관','text']
  ]){
   const cell=el('div','',name==='repayment_institution'?'col-12':'col-sm-6'),caption=el('label',label,'form-label'),input=el('input','','form-control');
   input.type=type;input.required=true;input.id='erp-loan-'+name;input.name=name;caption.htmlFor=input.id;
   if(name==='loan_date'){input.min='2000-01-01';input.max='2099-12-31';}
   if(name==='principal_krw'){input.inputMode='numeric';input.dataset.numberGroup='won';input.min='1';input.max='999999999999999';input.step='1';}
   if(name==='annual_rate_pct'){input.inputMode='decimal';input.pattern='([0-9]|[1-9][0-9]|100)([.][0-9]{1,5})?';}
   cell.append(caption,input);form.append(cell);fields[name]=input;
  }
  const buttons=el('div','','col-12 d-flex gap-2');
  const cancel=button('편집 닫기','btn btn-outline-secondary'),save=button('저장','btn btn-primary');save.type='submit';
  buttons.append(cancel,save);form.append(buttons);body.append(form);
  pane.append(header,body,actions);dialog.append(pane);wrap.append(dialog);document.body.append(wrap);
  const modal=new bootstrap.Modal(wrap,{backdrop:'static'}); const opener=document.activeElement;
  let ctx, seq=0,offset=0,editing=null,req=null,busy=false,editable=false,disposed=false,subscription;
  let refreshOnClose=false,hasMore=false,listMessage='';
  function syncButtons(){
   newer.disabled=!form.hidden||!editable;
   previous.disabled=!form.hidden||offset<=0;more.disabled=!form.hidden||!hasMore;
   for(const b of results.querySelectorAll('button'))b.disabled=!form.hidden;
  }
  const observer=new MutationObserver(()=>{if(!current())dispose();});
  if(root.frameElement)observer.observe(root.frameElement,{attributes:true,attributeFilter:['hidden','style']});
  const tab=document.getElementById('tabHistory');if(tab)observer.observe(tab,{attributes:true,attributeFilter:['class']});
  const live=()=>!disposed&&active===ctx&&current();
  function dispose(){
   if(disposed)return;disposed=true;seq++;busy=false;modal.hide();modal.dispose();wrap.remove();
   observer.disconnect();subscription?.unsubscribe();
   if(active===ctx)active=null;root.removeEventListener('pagehide',dispose);
  }
  active=ctx={dispose};
  subscription=client.auth?.onAuthStateChange(event=>{if(event==='SIGNED_OUT')dispose();else root.queueMicrotask(()=>{if(!current())dispose();});})?.data?.subscription;
  root.addEventListener('pagehide',dispose);
  close.onclick=()=>{if(!busy)modal.hide();};
  wrap.addEventListener('hide.bs.modal',e=>{if(busy)e.preventDefault();});
  wrap.addEventListener('hidden.bs.modal',()=>{dispose();if(opener?.isConnected&&current())opener.focus();});
  function edit(row){
   if(!live()||!editable||!canEdit()||busy||!form.hidden)return;
   editing=row||null;req=row ? null : root.crypto.randomUUID();showForm(true);
   for(const [key,input] of Object.entries(fields))input.value=row?.[key]??'';
   report.textContent='';syncButtons();
   fields.bank.focus();
  }
  cancel.onclick=()=>{
   if(busy||!live())return;
   showForm(false);req=null;editing=null;
   if(refreshOnClose||!canEdit()){void load(offset);return;}
   report.textContent=listMessage;syncButtons();
  };
  async function load(nextOffset){
   const check=++seq;results.replaceChildren();
   report.textContent='대출 정보를 확인하고 있습니다…';newer.disabled=previous.disabled=more.disabled=true;
   try{
    const r=await client.rpc('erp_accounting_loan_register',{p_action:'list',p_args:{offset:nextOffset}});
    if(!live()||check!==seq)return;
    if(r.error||r.data?.coop_id!==coopId||!Array.isArray(r.data.items))throw Error('대출 정보를 불러오지 못했습니다.');
    offset=nextOffset;editable=r.data.editable===true&&canEdit();newer.hidden=!editable;newer.classList.toggle('d-none',!editable);
    refreshOnClose=false;hasMore=r.data.items.length>50;syncButtons();
    const table=el('table','','table table-sm align-middle'),head=el('thead'),heading=el('tr'),rows=el('tbody');
    for(const text of ['은행','대출일','원금','약정 연이율','상환기관',...(editable?['편집']:[])]){
     const th=el('th',text);th.scope='col';heading.append(th);
    }
    head.append(heading);table.append(head,rows);
    for(const row of r.data.items.slice(0,50)){
     const tr=el('tr');
     for(const text of [row.bank,row.loan_date,BigInt(row.principal_krw).toLocaleString('ko-KR')+'원',row.annual_rate_pct+'%',row.repayment_institution])tr.append(el('td',text));
     if(editable){const td=el('td'),change=button('수정','btn btn-sm btn-outline-primary');change.onclick=()=>edit(row);td.append(change);tr.append(td);}
     rows.append(tr);
    }
    if(r.data.items.length)results.append(table);
    report.textContent=listMessage=r.data.items.length?'':'등록된 대출이 없습니다.';
   }catch(error){
    if(!live()||check!==seq)return;
    report.textContent=error.message+' ';const retry=button('다시 조회','btn btn-sm btn-outline-primary');retry.onclick=()=>void load(nextOffset);report.append(retry);
   }
  }
  form.onsubmit=async e=>{
   e.preventDefault();
   if(form.hidden||busy||!live()||!editable||!canEdit())return;
   const draft=Object.fromEntries(new FormData(form));
   const sent={...draft};
   for(const key of ['bank','repayment_institution']){
    draft[key]=draft[key].trim();
    if(!draft[key]||Array.from(draft[key]).length>100){report.textContent='은행과 상환기관을 각각 1~100자로 입력해 주세요.';fields[key].focus();return;}
   }
   if(Number(draft.annual_rate_pct)>100){report.textContent='약정 연이율은 100% 이하여야 합니다.';fields.annual_rate_pct.focus();return;}
   const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',dateStyle:'short'}).format(new Date());
   if(draft.loan_date>today){report.textContent='오늘까지의 대출일을 입력해 주세요.';fields.loan_date.focus();return;}
   draft.principal_krw=ERPNumberInput.raw(draft.principal_krw);
   if(!/^[1-9][0-9]{0,14}$/.test(draft.principal_krw)){report.textContent='대출 원금을 확인해 주세요.';return;}
   Object.assign(draft,editing?{id:editing.id,revision:editing.revision}:{request_id:req});
   refreshOnClose=true;report.textContent='';
   busy=true;save.disabled=cancel.disabled=close.disabled=true;
   try{
    const r=await client.rpc('erp_accounting_loan_register',{p_action:'save',p_args:draft});
    if(!live())return;
    const row=r.data?.row;
    if(r.error||r.data?.coop_id!==coopId||!row?.id||!Number.isInteger(row.revision)||row.revision<1||(editing&&editing.id!==row.id)){
     report.textContent=r.error?.code==='PT409'?'다른 화면에서 바뀌었거나 직전 등록 결과를 확인해야 합니다. 편집을 닫고 목록을 먼저 확인해 주세요.':'저장을 확인하지 못했습니다. 입력을 유지했습니다.';
     return;
    }
    if(!canEdit()){dispose();return;}
    if(r.data.replayed&&row.revision>1){
     report.textContent='이미 등록한 대출이 변경됐습니다. 편집을 닫고 목록을 먼저 확인해 주세요.';return;
    }
    if(Object.keys(sent).some(key=>fields[key].value!==sent[key])||!form.matches(':valid')){
     editing=row;req=null;
     report.textContent='저장 중 변경한 내용은 아직 저장되지 않았습니다. 다시 저장해 주세요.';
     return;
    }
    showForm(false);req=null;editing=null;await load(offset);
   }catch(_){if(live())report.textContent='저장을 확인하지 못했습니다. 입력을 유지했습니다.';}
   finally{busy=false;save.disabled=cancel.disabled=close.disabled=false;}
  };
  newer.onclick=()=>edit(null);more.onclick=()=>{if(!busy)void load(offset+50);};previous.onclick=()=>{if(!busy)void load(Math.max(0,offset-50));};
  modal.show();void load(0);
 }
 root.CoopAccountingLoans=Object.freeze({version:'1.0.0',open,clear:()=>active?.dispose()});
})(window);
