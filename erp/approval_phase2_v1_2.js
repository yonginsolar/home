/* Approval phase 2 — UI adapters, without changing the existing editor or write engine. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const node=(tag,cls,text)=>{
    const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;
  };
  const button=(text,cls='btn-outline-secondary')=>{
    const b=node('button','btn btn-sm '+cls,text);b.type='button';return b;
  };
  const usable=o=>!!o?.value&&!o.hidden&&!o.disabled&&!o.closest('optgroup[disabled]');
  const selected=s=>[...s?.options||[]].find(o=>o.value===s.value&&usable(o));
  const emp=u=>String(u?.emp_id||'').trim();
  const labelOf=u=>[u?.emp_name||u?.name,u?.position].filter(Boolean).join(' · ');
  const numericId=x=>/^[1-9]\d{0,15}$/.test(String(x||''))&&Number.isSafeInteger(Number(x))?Number(x):null;
  const modeKind={upcoming:'upcoming',confirm:'reference'};
  const activeKind=kind=>kind==='agree'?'합의':'결재';
  const choices={
    '구매요청':['🛒','물품·용역 구매 승인 요청'],
    '근무변경':['🕒','근무시간·근무일 변경 신청'],
    '일반품의':['📝','업무 계획과 의사결정 요청'],
    '지출결의':['💳','구매·이체·지출 승인 요청'],
    '휴가':['🗓️','휴가 종류와 사용 기간 신청'],
    '행사 추가 휴가':['📅','행사 참여 직원의 추가 휴가 상신'],
    '휴가취소':['↩','승인된 휴가 취소 요청'],
    '시간외근로':['⏱️','시간외·휴일 근로 신청'],
    '출장신청':['🚆','출장 일정과 목적 신청'],
    '출장취소':['↩','승인된 출장 취소 요청'],
    '공문':['📄','대외 발송과 소집 승인'],
    '업무연락':['📣','업무 공유와 확인 요청'],
    '권한부여요청':['🔑','업무 권한 부여 요청']
  };
  function stamps(doc) {
    if(doc.doc_type==='업무연락')return null;
    const steps=(Array.isArray(doc.approval_line)?doc.approval_line:[]).map((s,i)=>({...s,number:i+2}));
    if(!steps.length)return null;
    const root=node('div','ap2-stamps');
    const tables=[['결재',[{name:doc.drafter_name,position:'기안',status:'기안',number:1},...steps.filter(x=>x.step_kind!=='agree')]],
      ['합의',steps.filter(x=>x.step_kind==='agree')]];
    for(const [kind,items] of tables) {
      if(!items.length)continue;
      const table=node('div','ap2-stamp-row');table.setAttribute('role','group');table.setAttribute('aria-label',kind+' 기록');
      table.append(node('strong','ap2-stamp-name',kind));
      for(const s of items){
        const cell=node('span','ap2-stamp-cell');
        cell.append(node('small','text-muted',s.number+'. '+(s.position||kind)),node('strong','',s.name||'—'),
          node('small','',s.status==='승인'&&kind==='합의'?'합의 승인':s.status||'대기'));
        table.append(cell);
      }
      root.append(table);
    }
    return root;
  }
  function mount(api) {
    const draft=$('draftForm'), category=$('appCategory'), expense=$('expenseSubType'), picker=$('ap2TypePicker'),
      pickerItems=$('ap2TypeChoices'), typeBar=$('ap2Selected'), typeName=$('ap2SelectedType'), expensePicker=$('ap2ExpensePicker'),
      expenseItems=$('ap2ExpenseChoices'), relatedChip=$('ap2RelatedChip'), relatedPanel=$('ap2RelatedPanel');
    if(!draft||!picker||!category||!expense)return null;
    let phase='picker', resumePhase='form', typeTicket=0, choosing=false, list=null, modal=null, currentScope='', composerSig='', interacted=false;
    const ctx=()=>api.context(), owner=()=>ctx()?.key||'';
    const same=(visit,scope)=>!!visit&&modal===visit&&visit.scope===scope&&scope===owner()&&visit.root.open;
    const allowedMode=()=>api.wizard()&&!!owner();
    const editable=(fieldEdit=false)=>api.canWrite(fieldEdit)&&!!owner();
    const refreshLabel=(txt)=>{if($('btnSubmit')?.textContent!=='처리 중...')$('btnSubmit').textContent=txt;};
    function renderComposer(){
      const enhanced=allowedMode();
      // No pre-selected category in the first picker. A workspace shortcut to
      // the first native option still emits its real change event.
      if(enhanced&&phase==='picker'&&!interacted&&!api.hasDraft())category.selectedIndex=-1;
      const ready=enhanced&&phase!=='picker';
      const isExpense=category.value==='지출결의';
      const circular=category.value==='업무연락';
      draft.dataset.ap2Mode=!enhanced?'legacy':ready?(isExpense&&phase==='expense'?'expense':'form'):'picker';
      draft.toggleAttribute('data-ap2-is-expense',isExpense);
      draft.toggleAttribute('data-ap2-idle',enhanced&&phase==='picker'&&!api.hasDraft());
      api.syncSave(!enhanced||phase==='form');
      picker.hidden=!enhanced||ready;typeBar.hidden=!ready;expensePicker.hidden=!enhanced||!isExpense||phase!=='expense';
      typeName.textContent=category.value==='일반품의'&&api.eventLeaveActive?.()?'행사 추가 휴가':selected(category)?.textContent.trim()||'';
      refreshLabel(circular?'회람 발송':'상신하기');
      $('approvalDraftLineLabel').textContent=circular?'회람 대상자':'결재선';
      $('ap2RefLabel').textContent=circular?'확인 대상':'참조 (선택)';
      $('ap2TopPreview').hidden=phase!=='form';
      $('ap2LineActions').hidden=!ready||phase!=='form'||category.value==='권한부여요청';
      const editLine=$('ap2LineActions').querySelector('button');
      editLine.textContent=circular?'회람 대상자 편집':'결재선 편집 (결재·합의·참조)';
      draft.toggleAttribute('data-ap2-special-line',category.value==='권한부여요청');
      draft.toggleAttribute('data-ap2-circular',circular);
      const back=$('ap2ResumeType');back.hidden=!interacted;
      if(relatedPanel){
        relatedPanel.hidden=!api.relatedAllowed()||!api.secondaryEnabled()||!ready;
        $('ap2FileLabelText').textContent=relatedPanel.hidden?'증빙 첨부':'첨부 · 관련문서';
        draft.toggleAttribute('data-ap2-general-related',!relatedPanel.hidden);
        const rel=api.related();
        relatedChip.hidden=!rel.id;
        relatedChip.textContent=rel.id?(rel.title||'관련문서 보기'):'';
        $('ap2Unlink').hidden=!rel.id;
      }
      const cats=[...category.options].filter(usable);
      if(api.eventLeaveEligible?.() && cats.some(o=>o.value==='일반품의')){
        const index=cats.findIndex(o=>o.value==='휴가');
        cats.splice(index<0?cats.length:index+1,0,{value:'행사 추가 휴가',textContent:'행사 추가 휴가'});
      }
      const subs=[...expense.options].filter(usable);
      const sig=JSON.stringify([cats.map(o=>[o.value,o.textContent]),subs.map(o=>[o.value,o.textContent])]);
      if(sig===composerSig)return;
      composerSig=sig;
      const paint=(root,opts,handler)=>{
        const focused=root.contains(document.activeElement)?document.activeElement.dataset.ap2Value:'';
        root.replaceChildren();
        for(const o of opts) {
          const original=o.textContent.trim(), info=root===pickerItems?choices[o.value]:null;
          const b=button(original,'ap2-choice');b.dataset.ap2Value=o.value;
          if(root===pickerItems){
            const label=original.replace(/^[^가-힣a-z0-9]+(?=[가-힣a-z0-9])/i,'');
            const icon=node('span','ap2-choice-icon',info?.[0]||'📋');icon.setAttribute('aria-hidden','true');
            const caption=node('small','ap2-choice-caption',info?.[1]||'신청 내용 작성 후 결재 요청');
            caption.id='ap2ChoiceCaption-'+root.childElementCount;
            b.setAttribute('aria-label',label);b.setAttribute('aria-describedby',caption.id);
            const copy=node('span','ap2-choice-copy');copy.append(node('strong','',label),caption);
            b.replaceChildren(icon,copy);
          }
          b.onclick=()=>void handler(o.value);root.append(b);
        }
        if(focused)[...root.children].find(n=>n.dataset.ap2Value===focused)?.focus({preventScroll:true});
      };
      paint(pickerItems,cats,choose);
      paint(expenseItems,subs,value=>{
        if(!editable()||phase!=='expense'||category.value!=='지출결의'||![...expense.options].some(o=>o.value===value&&usable(o)))return;
        phase='form';expense.value=value;expense.dispatchEvent(new Event('change',{bubbles:true}));
        renderComposer();typeName.focus({preventScroll:true});
      });
    }
    function reveal(){interacted=true;phase='form';renderComposer();}
    async function choose(value) {
      if(choosing||!editable()||!allowedMode()||phase!=='picker')return;
      const extra=value==='행사 추가 휴가';
      if(extra)value='일반품의';
      const leaving=value==='일반품의'&&!extra&&api.eventLeaveSelected?.();
      const scope=owner(), ticket=++typeTicket;
      const original=category.value, valid=()=>ticket===typeTicket&&scope===owner()&&api.tab()==='draft'&&editable();
      choosing=true;
      try {
        if((value!==original||leaving)&&api.hasDraft()&&!await api.confirmChange())return;
        if(extra&&!api.eventLeaveEligible?.())return;
        if(!valid()||![...category.options].some(o=>o.value===value&&usable(o)))return;
        if(!api.allowType(value)){api.notify('회람은 본인 명의로 발송해 주세요.');return;}
        // Existing native select handler owns the editor, checks, and per-form data.
        interacted=true;phase=value==='지출결의'?(value===original?resumePhase:'expense'):'form';
        category.value=value;
        category.dispatchEvent(new Event('change',{bubbles:true}));
        if(category.value!==value){phase='picker';renderComposer();return;}
        if(extra)api.openEventLeave();
        else if(leaving)api.clearEventLeave();
        renderComposer();
        if(phase==='expense')expenseItems.querySelector('button')?.focus({preventScroll:true});
        else typeName.focus({preventScroll:true});
      }finally{choosing=false;}
    }
    $('ap2ChangeType').onclick=()=>{
      if(!editable())return;
      interacted=true;resumePhase=phase;phase='picker';renderComposer();pickerItems.querySelector('button')?.focus();
    };
    $('ap2ResumeType').onclick=()=>{if(editable()&&selected(category)){phase=resumePhase;renderComposer();typeName.focus();}};
    category.addEventListener('change',()=>{
      if(!choosing&&allowedMode()) {
        // The workspace home shortcut, saved draft or embedded flow controls the selection.
        interacted=true;phase=category.value==='지출결의'?'expense':'form';
      }
      queueMicrotask(renderComposer);
    });
    expense.addEventListener('change',()=>{if(phase==='expense'&&allowedMode())reveal();else renderComposer();});
    draft.addEventListener('change',()=>queueMicrotask(renderComposer));
    const optionsObserver=new MutationObserver(renderComposer);
    for(const field of [category,expense])optionsObserver.observe(field,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','disabled','label']});
    function makeDialog(title) {
      close();
      const root=node('dialog','ap2-dialog');root.setAttribute('aria-labelledby','ap2DialogTitle');
      const heading=node('h2','h6 mb-0',title);heading.id='ap2DialogTitle';heading.tabIndex=-1;
      const quit=button('닫기'),head=node('header','ap2-dialog-head');
      const body=node('div','ap2-dialog-body');
      head.append(heading,quit);root.append(head,body);
      const visit={root,body,heading,quit,scope:owner(),trigger:document.activeElement,abort:new AbortController(),urls:new Set(),generation:0};
      modal=visit;
      (document.activeElement?.closest('.modal.show')||document.body).append(root);
      quit.onclick=()=>root.close();
      root.addEventListener('close',()=>{if(modal===visit)close(true);},{once:true});
      root.showModal();heading.focus({preventScroll:true});return visit;
    }
    function close(restore=false) {
      if(!modal)return;
      const old=modal;modal=null;old.abort.abort();
      for(const url of old.urls)URL.revokeObjectURL(url);
      old.root.remove();
      if(restore&&old.scope===owner()&&old.trigger?.getClientRects().length)old.trigger.focus({preventScroll:true});
    }
    function dialogStatus(visit,text,retry) {
      const msg=node('p','mb-2 text-muted',text);msg.setAttribute('role','status');
      visit.body.replaceChildren(msg);
      if(retry){const b=button('다시 확인','btn-outline-primary');b.onclick=retry;visit.body.append(b);}
    }
    async function loadList(tab,append=false) {
      const kind=modeKind[tab];const scope=owner();
      if(!kind||!scope||api.tab()!==tab||!api.secondaryEnabled())return;
      if(list?.scope===scope&&list?.tab===tab&&list?.busy)return list.promise;
      const root=$('ap2List-'+tab),target=root.querySelector('[data-ap2-rows]'), status=root.querySelector('[role="status"]');
      const more=root.querySelector('[data-ap2-more]'), again=root.querySelector('[data-ap2-retry]');
      const previous=list;previous?.abort.abort();
      const job={scope,tab,abort:new AbortController(),busy:true,last:append?previous?.last:null};
      list=job;const current=()=>list===job&&scope===owner()&&api.tab()===tab&&!job.abort.signal.aborted;
      if(!append){target.replaceChildren();status.textContent='불러오는 중…';more.hidden=true;}
      again.hidden=true;more.disabled=true;
      root.setAttribute('aria-busy','true');
      job.promise=(async()=>{
        try {
          const data=await api.call('erp_list_approval_phase2',{p_mode:kind,p_before:job.last},job.abort.signal);
          if(!current())return;
          if(!Array.isArray(data?.items))throw Error('APPROVAL_V2_LIST_UNAVAILABLE');
          for(const row of data.items){
            const id=numericId(row.id);
            if(!id)throw Error('APPROVAL_V2_DOCUMENT_UNAVAILABLE');
            const card=button(null,'ap2-list-item');
            card.dataset.ap2Item=id;
            if(kind==='reference')card.dataset.ap2Confirmed=row.receipt?.my_confirmed_at?'yes':'no';
            const desc=kind==='reference'
              ?(row.receipt?.my_confirmed_at?'확인 완료':'미확인')
              :[row.current?.name&&row.current.name+' '+activeKind(row.current.kind)+' 중', '다음 내 '+activeKind(row.mine?.kind)].filter(Boolean).join(' → ');
            const meta=node('span','small text-muted',[row.doc_no,row.doc_type,row.drafter_name].filter(Boolean).join(' · '));
            if(desc)meta.append(document.createTextNode(meta.textContent?' · ':''),node('span','ap2-list-state',desc));
            card.append(node('strong','',row.title||'제목 없는 문서'),meta);
            card.onclick=()=>void openDetail(kind,id);
            target.append(card);job.last=id;
          }
          status.textContent=target.childElementCount?'':(kind==='reference'?'확인할 문서가 없습니다.':'결재 예정 문서가 없습니다.');
          more.hidden=!data.more;
          if(kind==='reference'&&Number.isInteger(data.unconfirmed)) {
            $('ap2ConfirmBadge').hidden=data.unconfirmed===0;
            $('ap2ConfirmBadge').textContent=String(data.unconfirmed);
          }
        }catch(_){
          if(!current())return;
          target.replaceChildren();more.hidden=true;
          status.textContent='목록을 불러오지 못했습니다.';
          again.hidden=false;again.onclick=()=>void loadList(tab);
          if(kind==='reference')$('ap2ConfirmBadge').hidden=true;
        }finally{if(current()){job.busy=false;more.disabled=false;root.removeAttribute('aria-busy');}}
      })();
      more.onclick=()=>void loadList(tab,true);return job.promise;
    }
    async function openDetail(kind,id) {
      if(!id||!api.secondaryEnabled()||!owner())return;
      const visit=makeDialog('문서 상세');let uncertain=false, pending=false;
      const current=()=>same(visit,visit.scope);
      function updateReceiptBadge(receipt){
        if(kind!=='reference'||!receipt.my_confirmed_at||api.tab()!=='confirm'||!current())return;
        const item=$('ap2List-confirm')?.querySelector('[data-ap2-item="'+id+'"]');
        if(item?.dataset.ap2Confirmed!=='no')return;
        item.dataset.ap2Confirmed='yes';
        item.querySelector('.ap2-list-state').textContent='확인 완료';
        const badge=$('ap2ConfirmBadge'),count=Number(badge.textContent);
        if(Number.isInteger(count)&&count>0){badge.textContent=String(count-1);badge.hidden=count===1;}
      }
      async function read() {
        const serial=++visit.generation;
        const valid=()=>current()&&serial===visit.generation;
        dialogStatus(visit,'문서를 불러오는 중…');
        try{
          const d=await api.call('erp_get_approval_phase2_detail',{p_mode:kind,p_doc_id:id},visit.abort.signal);
          if(!valid())return;
          if(numericId(d?.id)!==id)throw Error('APPROVAL_V2_DOCUMENT_UNAVAILABLE');
          const detail=node('div','ap2-a4');
          api.paint(detail,d);
          if(d.related_doc_id) addRelatedChip(detail,numericId(d.related_doc_id),null,current);
          const n=Number(d.total_attachments||0);
          const attachments=Array.isArray(d.file_links)?d.file_links:[];
          if(n>attachments.length)detail.append(node('p','small text-muted mt-2','기존 열람 권한이 필요한 첨부가 있습니다.'));
          if(attachments.length) {
            const files=await api.files({...d,file_links:attachments},valid,visit.urls);
            if(!valid())return;
            detail.append(files);
          }
          if(!valid())return;
          visit.body.replaceChildren(detail);
          if(kind!=='upcoming'&&d.receipt) {
            updateReceiptBadge(d.receipt);paintReceipt(detail,d.receipt,kind==='reference');
          }
        }catch(_){if(valid())dialogStatus(visit,'문서를 불러오지 못했습니다.',read);}
      }
      function paintReceipt(host,data,canConfirm) {
        host.querySelector('[data-ap2-receipt]')?.remove();
        const box=node('div','ap2-receipt');box.dataset.ap2Receipt='';
        const stamp=data.my_confirmed_at?api.formatDate(data.my_confirmed_at):'';
        const status=node('span','',data.confirmed+' / '+data.total+'명 확인'+(stamp?' · '+stamp:''));
        status.setAttribute('role','status');status.tabIndex=-1;box.append(status);host.append(box);
        if(!canConfirm||data.my_confirmed_at)return;
        const confirm=button(uncertain?'확인 결과 확인':'✓ 읽고 확인 완료','btn-primary');
        box.append(confirm);
        confirm.onclick=async()=>{
          if(!current()||pending)return;
          if(uncertain){uncertain=false;await read();return;}
          pending=true;confirm.disabled=true;
          try{
            const result=await api.call('erp_confirm_approval_receipt',{p_doc_id:id},visit.abort.signal);
            if(!current())return;
            if(numericId(result?.id)!==id||!result?.receipt?.my_confirmed_at)throw Error('APPROVAL_V2_CONFIRM_UNKNOWN');
            updateReceiptBadge(result.receipt);paintReceipt(host,result.receipt,true);
            host.querySelector('[data-ap2-receipt] [role="status"]')?.focus({preventScroll:true});
          }catch(_){
            if(current()){uncertain=true;confirm.textContent='확인 결과 확인';status.textContent='확인 기록의 결과를 먼저 확인해 주세요.';}
          }finally{pending=false;if(current())confirm.disabled=false;}
        };
      }
      void read();
    }
    function addRelatedChip(target,id,title,current) {
      if(!id)return;
      const link=node('a','btn btn-sm btn-outline-secondary ap2-original-link','🔗 '+(title||'관련문서 열기'));
      // Independent workspace visit uses the original document's own RLS and keeps the current draft/modal.
      link.href='/erp/approval.html?doc='+encodeURIComponent(id);link.target='_blank';link.rel='noopener';
      link.onclick=event=>{if(current&&!current())event.preventDefault();};
      target.append(link);
    }
    function openLinks() {
      if(!editable(true)||!api.relatedAllowed()||!api.secondaryEnabled())return;
      const visit=makeDialog('관련문서 연결'), search=node('input','form-control');
      search.type='search';search.placeholder='문서번호·제목·기안자';search.dataset.erpQueryControl='';
      search.setAttribute('aria-label','관련문서 검색');
      const bar=node('div','ap2-search'), apply=button('검색','btn-outline-primary');
      const status=node('p','small text-muted mt-2');status.setAttribute('role','status');
      const rows=node('div','ap2-rows');bar.append(search,apply);visit.body.append(bar,status,rows);
      const current=()=>same(visit,visit.scope)&&api.tab()==='draft'&&api.relatedAllowed()&&editable(true);
      const original=category.value;
      let abort;
      visit.abort.signal.addEventListener('abort',()=>abort?.abort(),{once:true});
      async function load() {
        if(!current()||original!==category.value)return;
        abort?.abort();abort=new AbortController();
        const generation=++visit.generation, q=search.value.trim();
        const valid=()=>current()&&visit.generation===generation&&original===category.value;
        rows.replaceChildren();status.textContent='불러오는 중…';apply.disabled=true;
        try{
          const data=await api.call('erp_search_completed_approval_links',{p_query:q},abort.signal);
          if(!valid())return;
          if(!Array.isArray(data.items))throw Error('APPROVAL_V2_LINK_UNAVAILABLE');
          for(const row of data.items) {
            const id=numericId(row.id);if(!id)continue;
            const action=button(null,'ap2-list-item');
            action.append(node('strong','',row.title||'제목 없는 문서'),
              node('span','small text-muted',[row.doc_no,row.doc_type,row.drafter_name].filter(Boolean).join(' · ')));
            action.onclick=()=>{
              if(!valid()||q!==search.value.trim())return;
              api.setRelated(id,row.title);close(true);renderComposer();
            };
            rows.append(action);
          }
          status.textContent=rows.childElementCount?'':'연결할 수 있는 문서가 없습니다.';
        }catch(_){if(valid())status.textContent='관련문서를 불러오지 못했습니다. 검색을 다시 눌러 주세요.';}
        finally{if(valid())apply.disabled=false;}
      }
      apply.onclick=()=>void load();
      search.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void load();}});
      search.addEventListener('input',()=>{abort?.abort();++visit.generation;rows.replaceChildren();apply.disabled=false;status.textContent='';});
      search.focus();void load();
    }
    function openLine() {
      if(!editable(true)||phase!=='form')return;
      let capability=api.lineOptions();
      const identity=capability.identity;
      const visit=makeDialog(capability.circular?'회람 대상자 편집':'결재선 편집');
      let line,refs;
      function readSelection() {
        const draftSet=api.readLine();
        line=draftSet.steps.map(u=>({...u}));refs=draftSet.refs.map(u=>({...u}));
      }
      readSelection();
      const source=node('div','ap2-rows'), picked=node('div','ap2-rows'), wrapper=node('div','ap2-line-layout');
      const apply=button('적용','btn-primary');
      const feedback=node('p','ap2-line-feedback small mb-2');feedback.hidden=true;feedback.tabIndex=-1;
      feedback.setAttribute('role','alert');
      const retry=button('다시 조회','btn-outline-primary');retry.hidden=true;retry.onclick=()=>void loadPeople();
      const actions=node('div','ap2-line-actions');actions.append(retry,apply);
      let people=[], availability='loading';
      wrapper.append(source,picked);visit.body.append(wrapper,feedback,actions);
      const current=()=>same(visit,visit.scope)&&api.tab()==='draft'&&phase==='form'&&identity===api.lineOptions().identity;
      function setFeedback(text='',focus=false){
        feedback.textContent=text;feedback.hidden=!text;
        if(text&&focus)feedback.focus();
      }
      function checkSelection(){
        if(!current()||!editable(true)){if(same(visit,visit.scope))close(true);return false;}
        if(capability.key===api.lineOptions().key)return true;
        availability='error';apply.disabled=true;retry.hidden=false;
        setFeedback('작성 화면의 결재선 또는 권한이 바뀌었습니다. 다시 조회해 주세요.',true);
        return false;
      }
      function paint() {
        const focus=document.activeElement?.dataset.ap2LineFocus;
        source.replaceChildren(node('h3','h6','임직원'));
        picked.replaceChildren(node('h3','h6',capability.circular?'회람 대상자':'결재 · 합의 순서'));
        const act=(parent,name,fn,key)=>{
          const b=button(name);b.dataset.ap2LineFocus=key;
          b.disabled=availability!=='ready';
          b.onclick=()=>{if(availability==='ready'&&checkSelection()){fn();setFeedback();paint();}};parent.append(b);return b;
        };
        if(availability==='loading'){
          const status=node('p','small text-muted','직원 권한을 불러오는 중…');
          status.setAttribute('role','status');source.append(status);
        }
        for(const u of people) {
          if(refs.some(r=>emp(r)===emp(u))||(!capability.circular&&line.some(r=>emp(r)===emp(u))))continue;
          const row=node('div','ap2-line-person');row.append(node('strong','',labelOf(u)));
          if(!capability.circular&&u.canProcess) {
            if(capability.approve(u))act(row,'+결재',()=>line.push({...u,step_kind:'approve'}),emp(u)+':add-approve');
            if(capability.agree)act(row,'+합의',()=>{
              const i=line.findLastIndex(x=>x.step_kind!=='agree');
              line.splice(i<0?line.length:i,0,{...u,step_kind:'agree'});
            },emp(u)+':add-agree');
          }
          act(row,capability.circular?'+대상':'+참조',()=>refs.push({...u}),emp(u)+':add-ref');
          source.append(row);
        }
        if(!capability.circular)line.forEach((u,i)=>{
          const row=node('div','ap2-line-person');row.append(node('strong','',(i+2)+'. '+activeKind(u.step_kind)+' · '+labelOf(u)));
          if(capability.edit) {
            act(row,'위',()=>{[line[i],line[i-1]]=[line[i-1],line[i]];},emp(u)+':up').disabled=availability!=='ready'||i===0;
            act(row,'아래',()=>{[line[i],line[i+1]]=[line[i+1],line[i]];},emp(u)+':down').disabled=availability!=='ready'||i===line.length-1;
            act(row,'빼기',()=>line.splice(i,1),emp(u)+':remove');
          }
          picked.append(row);
        });
        if(!capability.circular)picked.append(node('h3','h6 mt-2','참조'));
        for(const [i,u] of refs.entries()) {
          const row=node('div','ap2-line-person');row.append(node('strong','',labelOf(u)));
          act(row,'빼기',()=>refs.splice(i,1),emp(u)+':remove-ref');picked.append(row);
        }
        if(focus){
          const restored=[...wrapper.querySelectorAll('button:not(:disabled)')].find(b=>b.dataset.ap2LineFocus===focus);
          (restored||(apply.disabled?visit.heading:apply)).focus({preventScroll:true});
        }
      }
      let reading=false;
      async function loadPeople(){
        if(reading)return;
        if(!current()||!editable(true)){if(same(visit,visit.scope))close(true);return;}
        const restoreFocus=document.activeElement===retry;
        reading=true;const serial=++visit.generation;
        const submitted=()=>same(visit,visit.scope)&&serial===visit.generation;
        availability='loading';apply.disabled=true;retry.hidden=true;people=[];setFeedback();paint();
        if(restoreFocus)visit.heading.focus({preventScroll:true});
        try{
          const data=await api.lineDirectory(visit.abort.signal);
          if(!submitted())return;
          if(!current()||!editable(true)){close(true);return;}
          if(!Array.isArray(data?.items))throw Error('APPROVAL_V2_DRAFT_DIRECTORY');
          // The bootstrap may have supplied a default line or changed a lock while loading.
          // No edits were enabled yet; use the current line, not the opening snapshot.
          const latest=api.lineOptions();
          if(latest.key!==capability.key)readSelection();
          capability=latest;
          const allowed=new Map(data.items.map(item=>[item.emp_id,item.process===true]));
          people=capability.people.filter(u=>allowed.has(emp(u))).map(u=>({...u,canProcess:allowed.get(emp(u))}));
          availability='ready';apply.disabled=false;paint();
          if(restoreFocus&&document.activeElement===visit.heading)apply.focus({preventScroll:true});
        }catch(_){
          if(!submitted())return;
          if(!current()||!editable(true)){close(true);return;}
          availability='error';retry.hidden=false;paint();setFeedback('직원 권한을 불러오지 못했습니다.',true);
        }finally{reading=false;}
      }
      void loadPeople();
      apply.onclick=()=>{
        if(availability!=='ready'||!checkSelection())return;
        if(!capability.circular&&line.at(-1)?.step_kind==='agree'){setFeedback('마지막 단계는 결재로 지정해 주세요.',true);return;}
        api.writeLine(capability.edit?line:null,refs);
        close(true);renderComposer();
      };
    }
    $('ap2LinkButton').onclick=openLinks;
    relatedChip.onclick=()=>{const rel=api.related();if(rel.id)window.open('/erp/approval.html?doc='+encodeURIComponent(rel.id),'_blank','noopener');};
    $('ap2Unlink').onclick=()=>{if(editable(true)&&api.relatedAllowed()){api.setRelated(null,'');renderComposer();}};
    function leave({all=false}={}) {
      ++typeTicket;close();
      list?.abort.abort();list=null;
      for(const tab of ['upcoming','confirm']){
        const root=$('ap2List-'+tab);
        root?.querySelector('[data-ap2-rows]')?.replaceChildren();root?.removeAttribute('aria-busy');
        if(root){root.querySelector('[role="status"]').textContent='';root.querySelector('[data-ap2-more]').hidden=true;root.querySelector('[data-ap2-retry]').hidden=true;}
      }
      if(all)$('ap2ConfirmBadge').hidden=true;
    }
    window.addEventListener('pagehide',()=>leave({all:true}));
    function update() {
      const next=owner();
      if(next!==currentScope){leave({all:true});currentScope=next;}
      const enabled=api.secondaryEnabled();
      $('ap2UpcomingNav').hidden=!enabled||!api.canUpcoming();
      $('ap2ConfirmNav').hidden=!enabled;
      renderComposer();
    }
    update();
    return {update,leave,loadList,openLine,openDetail,addRelatedChip,reveal,
      chooseInitial(value){if([...category.options].some(o=>o.value===value&&usable(o))){category.value=value;
        category.dispatchEvent(new Event('change',{bubbles:true}));reveal();return true;}return false;},
      reset(){interacted=false;phase='picker';renderComposer();},
      shouldCompleteForm:()=>!allowedMode()||phase==='form',
      mayLoadDraft:()=>!allowedMode()||phase==='form'};
  }
  window.ApprovalPhase2=Object.freeze({mount,stamps});
})();
