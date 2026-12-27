(() => {
  'use strict';
  if(window.top===window.self&&window.ErpWorkspaceRoute?.route(location.href))return;
  const methods={bullet:'만기 일시상환',equal_pi:'원리금 균등분할상환',equal_p:'원금 균등분할상환'};
  const cycles={annual:'연 1회',semiannual:'반기',monthly:'매월',maturity:'만기 일시'};
  const states={active:'진행 중',extended:'만기 연장',repaid:'상환 완료',cancelled:'중도 해지'};
  const actions={interest:'이자 지급 기록',installment:'회차 상환 기록',principal:'원금 상환 기록',early_cancel:'중도해지 정산 기록',extension:'만기 연장 기록'};
  function maturity(start,years) {
    if(!start)return '';
    const [y,m,d]=start.split('-').map(Number),endYear=y+years;
    const day=Math.min(d,new Date(Date.UTC(endYear,m,0)).getUTCDate());
    return new Date(Date.UTC(endYear,m-1,day-1)).toISOString().slice(0,10);
  }
  function estimate(p,amount) {
    const principal=Number(amount),rate=Number(p?.annual_rate_pct)/100,years=Number(p?.term_years);
    const steps={annual:1,semiannual:2,monthly:12,maturity:0}[p?.payout_cycle];
    if(!Number.isSafeInteger(principal)||principal<=0||!years||!Number.isFinite(rate)||steps==null)return null;
    const per=steps?rate/steps:rate*years,count=steps?steps*years:1;
    const gross=Math.round(principal*per),tax=estimateTax(gross);
    let paid=p.repayment_method==='bullet'?(count===1?principal:0):Math.min(principal,Math.round(principal/count));
    if(p.repayment_method==='equal_pi'&&per>0&&count>1)
      paid=Math.max(0,Math.min(principal,Math.round(principal*per/(-Math.expm1(-count*Math.log1p(per))))-gross));
    return {gross,tax,paid,net:paid+gross-tax};
  }
  function estimateTax(gross){return Number(BigInt(gross)*275n/1000n);}
  if(typeof document==='undefined'){globalThis.CoopFundingSchedule={maturity,estimate};return;}
  const $=id=>document.getElementById('fund-'+id), make=(tag,text,cls)=>{
    const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;
  };
  const btn=(label,fn)=>{const b=make('button',label);b.type='button';b.onclick=fn;return b;};
  const opt=(value,text)=>{const o=make('option',text);o.value=value;return o;};
  const won=x=>Number(x).toLocaleString('ko-KR')+'원';
  const kstDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
  const today=()=>kstDay.format(new Date());
  const guard=window.ErpRuntimeGuard, numeric=window.ERPNumberInput;
  if(!guard||!numeric||!window.supabase){$('gate').textContent='업무 화면을 불러오지 못했습니다.';return;}
  const api=window.supabase.createClient('https://ifdqlwxgqgsvnawmhlfc.supabase.co','sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
    {global:{headers:{'x-erp-host':location.hostname}},auth:{detectSessionInUrl:false}});
  const add=$('add'),upload=$('import-form'),dialog=$('dialog'),entry=$('dialog-form');
  function refreshDateLimits(){
    const day=today();
    for(const field of [add.elements.start,entry.elements.payment_date]){
      if(field&&field.max!==day)field.max=day;
    }
  }
  for(const event of ['focusin','input'])document.addEventListener(event,e=>{
    if(e.target.type==='date')refreshDateLimits();
  },true);
  window.addEventListener('focus',refreshDateLimits);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshDateLimits();});
  let epoch=0,owner=null,scope=null,products=[],items=[],busy=false,modal=null,searchNo=0,searchTimer=null,members=[],prepared=null,importTurn=0,ledgerRead=null,memberRead=null;
  const checkpoint=root=>window.ErpWorkspaceResume?.checkpoint?.(root);
  function hasUnsavedDraft(){
    return Boolean(owner&&(busy||modal?.dirty||receipt||prepared
      ||add.elements.amount.value.trim()||add.elements.start.value||members.some(m=>m.id===$('match').value)
      ||upload.elements.file.files.length||upload.elements.history_basis.value.trim()));
  }
  const saveNotice='실제 계좌 이체 완료 후 ERP 원장에 지급 사실을 기록합니다.';
  const status=(text='',target=$('status'))=>{target.textContent=text;};
  const reason=e=>({
    '42501':'현재 조합에서 이 작업을 할 권한이 없습니다.',
    '40001':'계약이 바뀌었습니다. 닫은 뒤 최신 계약을 다시 열어 주세요.',
    '23505':'이미 기록된 계약번호 또는 지급 회차입니다.',
    FUNDING_MEMBER_NOT_UNIQUE:'승인 조합원 한 명으로 확인되지 않습니다.',
    FUNDING_IMPORT_HISTORY_SEQUENCE:'지급일 순서와 회차 번호를 확인해 주세요.',
    FUNDING_IMPORT_HISTORY_CONFIRMATION:'기지급 이력 확인 근거와 개시 정보 중복 여부를 확인해 주세요.',
    FUNDING_IMPORT_INVALID_HISTORY:'상환 이력과 잔여 원금·약정 상태를 확인해 주세요.',
    FUNDING_IMPORT_OPENING_REQUIRED:'기지급 이력 또는 개시 확인 정보가 필요합니다.',
    FUNDING_PAYMENT_CONFIRMATION_REQUIRED:'약정과 확정 세액 확인 근거를 입력해 주세요.',
    FUNDING_PRIOR_INTEREST_REQUIRED:'기지급 이자 정산 방식과 차감액을 확인해 주세요.',
    FUNDING_INVALID_EXTENSION:'새 만기일은 기존 만기일보다 늦어야 합니다. 이율도 확인해 주세요.',
    FUNDING_INVALID_INSTALLMENT:'현재 기록할 수 있는 지급 회차를 다시 확인해 주세요.',
    FUNDING_INVALID_BALANCE_OR_DATE:'약정 잔여 원금과 실제 지급일을 확인해 주세요.'
  }[e?.message]||({'42501':'현재 조합에서 이 작업을 할 권한이 없습니다.','40001':'계약이 바뀌었습니다. 닫은 뒤 최신 계약을 다시 열어 주세요.',
    '23505':'이미 기록된 계약번호 또는 지급 회차입니다.'}[e?.code])||'입력값과 지급 근거를 확인해 주세요.');
  async function rpc(name,args={},signal) {
    const query=api.rpc('coop_funding_'+name,args);
    const {data,error}=await (signal&&query.abortSignal?query.abortSignal(signal):query);
    if(error)throw error;
    return data;
  }
  async function read(name,args={},controller=new AbortController()){
    try{return await bounded(rpc(name,args,controller.signal));}
    finally{controller.abort();}
  }
  const canEdit=()=>!!owner&&scope?.can_edit===true;
  let receipt=null,slot='',outOfDate=false;
  const bounded=p=>new Promise((ok,no)=>{
    const timer=setTimeout(()=>no(new Error('TIMEOUT')),10000);
    Promise.resolve(p).then(ok,no).finally(()=>clearTimeout(timer));
  });
  function notice(text,label,fn){
    const target=dialog.open?$('dialog-status'):$('status');
    status(text,target);if(label)target.append(btn(label,fn));
  }
  function freeze(on){
    for(const f of [add,upload])f.inert=on;
    $('product').disabled=on;
    $('more').disabled=on||!!ledgerRead;
    $('rows').inert=on;
    $('dialog-fields').inert=on;
    $('save').disabled=on||!!modal?.stale;
  }
  async function reloadLedger(msg,product=false){
    const key=epoch;
    // Adding a product changes the selectors, not existing contracts or their page.
    const needsRows=!product||!$('rows').childElementCount;
    if(needsRows){cancelLedgerRead();$('rows').replaceChildren();$('more').hidden=true;}
    outOfDate=true;freeze(true);notice(msg+' 목록을 확인하고 있습니다.');
    try{
      if(product){
        const current=await read('list_products');if(key!==epoch)return;
        if(current?.coop_id!==scope.coop_id||current.can_edit!==scope.can_edit){deny();return;}
        if(!Array.isArray(current.items))throw new Error('INVALID_PRODUCTS');
        products=current.items;populate();
      }
      if(needsRows)await refresh();if(key!==epoch)return;
      outOfDate=false;freeze(false);notice(msg);
    }catch(error){
      if(key!==epoch)return;
      if(error?.code==='42501'){deny();return;}
      notice(msg+' 목록을 불러오지 못했습니다.','목록 다시 조회',()=>void reloadLedger(msg,product));
    }
  }
  async function write(path,args){
    if(busy||!canEdit()||outOfDate||path&&receipt)return;
    const key=epoch;
    if(path){
      const job={id:crypto.randomUUID(),path};
      try{sessionStorage.setItem(slot,JSON.stringify(job));}
      catch{notice('요청 번호를 보관할 수 없어 전송하지 않았습니다.');return;}
      receipt=job;
    }
    const job=receipt;if(!job)return;
    busy=true;freeze(true);notice('처리 결과를 확인하고 있습니다.');
    const send=value=>bounded(rpc('ledger_request',{p_request:job.id,p_kind:job.path,p_args:value}));
    const known=r=>['saved','not_received'].includes(r?.state);
    let result,rejected;
    try{
      if(path)try{result=await send(args);}
      catch(e){if(/^(22...|23...|42501|40001|P0001)$/.test(e?.code||''))rejected=e;}
      if(epoch!==key)return;
      if(!known(result)&&!rejected)try{result=await send(null);}catch{}
      if(epoch!==key)return;
      if(!known(result)&&!rejected){
        notice('처리 결과를 아직 확인하지 못했습니다.','처리 결과 확인',()=>void write());return;
      }
      receipt=null;sessionStorage.removeItem(slot);
      if(result?.state!=='saved'){
        if(rejected?.code==='40001'&&dialog.open&&modal?.f)modal.stale=true;
        const message=rejected?reason(rejected):'접수되지 않았습니다. 다시 시도해 주세요.';
        if(!path&&!$('rows').childElementCount)await reloadLedger(message);
        else notice(message);
        return;
      }
      const product=job.path==='save_product',contract=job.path==='create_contract';
      if(contract){
        const selected=add.elements.product.value;
        add.reset();add.elements.product.value=selected;
        clearMemberSearch();showEstimate();checkpoint(add);
      }else if(dialog.open){
        modal=null;dialog.close();entry.reset();checkpoint(entry);
      }
      await reloadLedger(product?'펀딩 회차를 저장했습니다.':contract?'펀딩 약정을 등록했습니다.':'원장에 기록했습니다.',product);
    }finally{if(epoch===key){busy=false;freeze(!!receipt||outOfDate);}}
  }
  function deny(){
    clear();$('gate').textContent=reason({code:'42501'});
  }
  function clear(){
    cancelLedgerRead();clearMemberSearch();receipt=null;slot='';outOfDate=false;freeze(false);status();
    epoch++;importTurn++;owner=scope=modal=prepared=null;products=[];items=[];busy=false;
    $('more').hidden=true;$('import-commit').disabled=true;
    for(const f of [add,upload,entry]){f.reset();f.inert=false;}
    if(dialog.open)dialog.close();
    for(const id of ['rows','dialog-fields','import-results','match'])$(id).replaceChildren();
    for(const f of [add,upload])f.elements.product.replaceChildren();
    $('estimate').hidden=true;$('estimate').textContent='';
    $('dialog-status').replaceChildren();$('dialog-title').textContent='';
    $('match').hidden=true;$('work').hidden=true;$('gate').hidden=false;
    tab(false);
  }
  function lock(value,form){
    busy=value;form.inert=value;
    for(const b of form.querySelectorAll('button[type=submit],button:not([type])'))b.disabled=value;
    $('close').disabled=value;
    if(form===upload)$('import-commit').disabled=value||!prepared?.valid;
  }
  const productOf=id=>products.find(p=>p.id===id);
  function populate(){
    for(const f of [add,upload]){
      const select=f.elements.product,saved=select.value;
      select.replaceChildren(...products.filter(p=>p.is_active).map(p=>opt(p.id,p.product_name)));
      if(productOf(saved)?.is_active)select.value=saved;
    }
    showEstimate();
  }
  function cancelLedgerRead(){
    ledgerRead?.controller.abort();ledgerRead=null;
    $('rows').removeAttribute('aria-busy');
  }
  function refresh(after=null) {
    // A full refresh takes priority over pages from the previous list.
    if(ledgerRead){
      if(after||!ledgerRead.after)return ledgerRead.promise;
      cancelLedgerRead();
    }
    const key=epoch, run={after,controller:new AbortController()};
    ledgerRead=run;$('more').disabled=true;$('rows').setAttribute('aria-busy','true');
    const current=()=>key===epoch&&ledgerRead===run&&!!owner;
    run.promise=read('list_contracts',after?{p_before:after.created_at,p_before_id:after.id}:{},run.controller)
      .then(rows=>{
        if(!current())return;
        if(!Array.isArray(rows))throw new Error('LIST_INVALID');
        items=after?[...items,...rows]:rows;$('more').hidden=rows.length<100;render();
      }).catch(error=>{if(current())throw error;})
      .finally(()=>{
        if(ledgerRead!==run)return;
        ledgerRead=null;$('rows').removeAttribute('aria-busy');
        $('more').disabled=!!receipt||outOfDate;
      });
    return run.promise;
  }
  function render(){
    const table=make('table'),head=table.createTHead().insertRow(), body=table.createTBody();
    for(const key of ['조합원','펀딩 회차','약정 조건','잔여 원금','만기일','상태','원장 작업'])head.append(make('th',key));
    for(const f of items){
      const r=body.insertRow();
      for(const value of [f.member_name+' · '+f.member_no,f.product_name,[methods[f.repayment_method],cycles[f.payout_cycle],
        '연 '+f.annual_rate_pct+'%'].join(' · '),won(f.remaining_principal),f.maturity_date,states[f.status]])r.insertCell().textContent=value;
      const cell=r.insertCell();
      if(canEdit()&&['active','extended'].includes(f.status)){
        const buttons=make('div',null,'fund-options');
        for(const kind of [f.repayment_method==='bullet'?'interest':'installment','principal','extension','early_cancel'])
          buttons.append(btn(actions[kind],()=>openEntry(kind,f)));
        cell.append(buttons);
      }
    }
    $('rows').replaceChildren(items.length?table:make('p','등록된 펀딩 약정이 없습니다.'));
  }
  async function boot(){
    clear();const key=epoch;$('gate').textContent='업무 권한을 확인하는 중입니다.';
    try{
      const auth=await bounded(guard.getSessionState(api));
      if(key!==epoch)return;
      if(!auth.ok||!auth.user?.id){
        if(auth.reason==='auth_required'){guard.redirectToLogin({redirectUrl:'index.html'});return;}
        throw new Error('SESSION_UNAVAILABLE');
      }
      const result=await read('list_products');
      if(key!==epoch)return;
      if(!result?.coop_id||!Array.isArray(result.items)||window.parent.ErpWorkspaceShell?.matchesTaskScope?.(window,document,auth.user.id,result.coop_id)===false){deny();return;}
      scope=result;products=result.items;owner=auth.user.id;
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(owner+':'+scope.coop_id));
      if(key!==epoch)return;
      slot='fund-request:'+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
      if(canEdit())try{
        const job=JSON.parse(sessionStorage.getItem(slot));
        if(/^[\da-f-]{36}$/.test(job?.id)&&['save_product','create_contract','record_payment','update_status'].includes(job.path))receipt=job;
      }catch{}
      $('register').hidden=$('tab-import').hidden=!canEdit();
      $('work').hidden=false;$('gate').hidden=true;add.elements.start.max=today();populate();
      window.ErpWorkspaceResume?.register({
        hasUnsavedDraft,busy:()=>busy,ownsReadRequests:true,
        authorize:async runtime=>{
          if(epoch!==key||!owner)return false;
          if(scope?.coop_id!==runtime.coop_id){deny();return false;}
          const check=await read('context');
          if(epoch!==key||!owner)return false;
          if(check?.allowed===true&&check.coop_id===scope.coop_id&&check.can_edit===scope.can_edit)return true;
          clear();$('gate').textContent='현재 조합에서 이 작업을 할 권한이 없습니다.';return false;
        },
        refresh:async()=>{
          if(epoch!==key||!owner||busy||receipt||outOfDate||$('ledger').hidden)return;
          try{await refresh();}catch(e){if(epoch===key&&e?.code==='42501')deny();throw e;}
        }
      });
      if(receipt){
        await write();if(epoch!==key||receipt||outOfDate||items.length)return;
      }
      if(!$('rows').childElementCount)await reloadLedger($('status').textContent);
    }catch(e){
      if(key!==epoch)return;
      if(e?.code==='42501'){clear();$('gate').textContent=reason(e);return;}
      $('gate').hidden=false;
      $('gate').textContent=e?.message==='SESSION_UNAVAILABLE'?'로그인 상태를 확인하지 못했습니다. ':'시민펀딩 정보를 불러오지 못했습니다. ';
      $('gate').append(btn('다시 조회',()=>{if(key===epoch)void boot();}));
    }
  }
  api.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||(owner&&session?.user?.id!==owner)){clear();$('gate').textContent='다시 로그인해 주세요.';}
  });
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',e=>{if(e.persisted)void boot();});
  window.addEventListener('beforeunload',e=>{
    if(hasUnsavedDraft()){e.preventDefault();e.returnValue='';}
  });
  function money(input){return String(numeric.raw(input.value));}
  function showEstimate(){
    const f=productOf(add.elements.product.value), quote=f&&estimate(f,money(add.elements.amount)),start=add.elements.start.value;
    $('estimate').hidden=!(quote&&start);
    if(quote&&start)$('estimate').textContent='만기일 '+maturity(start,Number(f.term_years))+' · 첫 지급 예상: 상환 원금 '+won(quote.paid)+
      ' · 세전 이자 '+won(quote.gross)+' · 원천징수 예상(27.5%) '+won(quote.tax)+' · 예상 실수령 '+won(quote.net);
  }
  function clearMemberSearch(){
    ++searchNo;clearTimeout(searchTimer);searchTimer=null;
    memberRead?.abort();memberRead=null;members=[];
    $('match').hidden=true;$('match').replaceChildren();$('search-status').replaceChildren();delete $('search-status').dataset.resume;
  }
  function searchMembers(wait=230){
    clearMemberSearch();
    const query=add.elements.member.value.trim(),turn=searchNo,key=epoch;
    if(!query||!canEdit())return;
    const current=()=>epoch===key&&turn===searchNo&&canEdit()&&add.elements.member.value.trim()===query;
    const hint=$('search-status');
    hint.textContent='조합원을 조회하고 있습니다.';
    searchTimer=setTimeout(async()=>{
      if(!current())return;
      searchTimer=null;
      const controller=new AbortController();memberRead=controller;
      try{
        if($('ledger').hidden||document.hidden||window.frameElement?.hidden)throw new Error('PAUSED');
        const list=await read('find_members',{p_search:query},controller);
        if(!current())return;
        if(!Array.isArray(list))throw new Error('INVALID_LIST');
        members=list;hint.textContent=list.length?'':'일치하는 승인 조합원이 없습니다.';
        $('match').replaceChildren(opt('','조합원을 선택하세요'),...members.map(m=>opt(m.id,m.name+' · '+m.member_no)));
        $('match').hidden=!list.length;
      }catch(e){
        if(!current())return;
        if(e?.code==='42501'){hint.textContent=reason(e);return;}
        hint.textContent=e?.message==='PAUSED'?'':'조합원 검색 결과를 불러오지 못했습니다. ';
        const retry=btn('다시 검색',()=>{if(current())searchMembers(0);});
        retry.dataset.memberRetry='';hint.append(retry);
      }finally{if(memberRead===controller)memberRead=null;}
    },wait);
  }
  add.addEventListener('input',e=>{
    showEstimate();
    if(e.target===add.elements.member)searchMembers();
  });
  add.addEventListener('change',showEstimate);
  add.onsubmit=async(e)=>{
    e.preventDefault();if(busy||!canEdit())return;
    const args={p_product_id:add.elements.product.value,p_member_id:$('match').value,
      p_principal_amount:money(add.elements.amount),p_start_date:add.elements.start.value};
    if(!members.some(m=>m.id===args.p_member_id)||!args.p_principal_amount||Number(args.p_principal_amount)<1){status('승인 조합원을 선택하고 참여 금액을 입력해 주세요.');return;}
    await write('create_contract',args);
  };
  function field(label,name,{type='text',choices,value='',min,max,step,required=true,readOnly=false}={}){
    const wrap=make('label',label,'pa-field'),input=make(choices?'select':'input');
    if(choices)input.append(...choices.map(([k,v])=>opt(k,v)));else input.type=type==='money'?'text':type;
    input.name=name;input.required=required;input.value=value;input.readOnly=readOnly;
    if(min!=null)input.setAttribute('min',min);if(max!=null)input.setAttribute('max',max);if(step!=null)input.step=step;
    if(type==='money'){input.dataset.numberGroup='';input.inputMode='numeric';input.setAttribute('min','0');input.value=value===''?'':numeric.format(value);}
    if(type==='text'){input.maxLength=1000;input.autocomplete='off';}
    wrap.append(input);return wrap;
  }
  function openEntry(kind,f){
    if(!canEdit()||busy||receipt||outOfDate)return;
    modal={kind,f,dirty:false};$('save').disabled=false;
    $('dialog-title').textContent=f?actions[kind]:'새 펀딩 회차';
    const box=$('dialog-fields');box.replaceChildren();
    if(kind==='product'){
      const makeCycles=method=>Object.entries(cycles).filter(([key])=>key!=='maturity'||method==='bullet');
      box.append(field('펀드명','product_name'),field('연 이율 (%)','annual_rate_pct',{type:'number',min:0,max:20,step:0.01}),
        field('약정 기간 (년)','term_years',{type:'number',min:1,max:30,step:1}),
        field('상환 방식','repayment_method',{choices:Object.entries(methods),value:'bullet'}),
        field('지급 주기','payout_cycle',{choices:makeCycles('bullet'),value:'annual'}),
        field('중도해지 약정 기준 (선택)','early_cancel_policy_note',{required:false}));
      entry.elements.repayment_method.onchange=()=>{
        const s=entry.elements.payout_cycle,before=s.value;
        s.replaceChildren(...makeCycles(entry.elements.repayment_method.value).map(([k,v])=>opt(k,v)));
        s.value=[...s.options].some(o=>o.value===before)?before:'annual';
      };
    }else if(kind==='extension'){
      const next=new Date(f.maturity_date+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
      box.append(make('p','기존 만기일 '+f.maturity_date),field('새 만기일','new_maturity_date',{type:'date',min:next.toISOString().slice(0,10)}),
        field('적용 이율 (%)','applied_annual_rate_pct',{type:'number',value:f.annual_rate_pct,min:0,max:20,step:0.01}),
        field('연장 근거','extension_basis_note'));
    }else{
      box.append(make('p',saveNotice),make('p','잔여 원금 '+won(f.remaining_principal)));
      if(['interest','installment'].includes(kind))box.append(make('p',f.next_installment+'회차'));
      const net=field('실제 지급액 (원)','net_amount',{type:'money'});
      box.append(field(kind==='early_cancel'?'해지일':'지급일','payment_date',{type:'date',value:today(),max:today(),min:f.start_date}),
        field('상환 원금 (원)','principal_paid',{type:'money',value:kind==='interest'?0:kind==='installment'?'':f.remaining_principal,readOnly:kind!=='installment'}),
        field('확정 세전 이자 (원)','gross_interest',{type:'money'}),field('확정 국세 (원)','national_income_tax',{type:'money'}),
        field('확정 지방소득세 (원)','local_income_tax',{type:'money'}),net,
        make('p','','fund-quote'),field('약정 및 확정 세액 확인 근거','tax_confirmed_note'));
      if(kind==='early_cancel'){
        box.append(make('p','기지급 이자 · 세후 '+won(f.prior_net_interest)+(f.prior_gross_interest==null?'':' · 세전 '+won(f.prior_gross_interest))),
          ...(f.early_cancel_policy_note?[make('p',f.early_cancel_policy_note)]:[]),
          field('약정 적용 이율 (%)','early_cancel_rate_pct',{type:'number',min:0,max:20,step:0.01}),
          field('기지급 이자 정산 방식','prior_interest_settlement',{choices:Number(f.prior_net_interest)>0?
            [['','선택'],['keep_prior_pay_remaining','기지급 유지'],['deduct_excess_from_principal','원금에서 초과 이자 차감'],
              ['separate_settlement','별도 정산']]:[['none','기지급 이자 없음']],value:Number(f.prior_net_interest)>0?'':'none'}),
          field('원금에서 차감한 기지급 이자 (원)','prior_interest_deduction',{type:'money',required:false}),
          field('별도 정산 근거','settlement_note',{required:false}),field('중도해지 약정 근거','basis_note'));
      }
    }
    $('dialog-status').textContent='';$('save').textContent=kind==='product'?'회차 저장':'기록';
    numeric.refresh(entry);dialog.showModal();
  }
  $('product').onclick=()=>openEntry('product',null);
  entry.addEventListener('input',()=>{
    if(!modal)return;modal.dirty=true;modal.editRevision=(modal.editRevision||0)+1;
    const quote=entry.querySelector('.fund-quote'), input=entry.elements.gross_interest;
    if(quote&&input){
      const raw=money(input),value=Number(raw);
      quote.textContent=!raw||!Number.isSafeInteger(value)||value<0?'':'원천징수 예상(27.5%) '+won(estimateTax(value));
    }
  });
  let closePending=false;
  async function closeEntry(){
    if(busy||receipt||closePending||!dialog.open)return;
    const view=modal,key=epoch,revision=view?.editRevision;
    if(view?.dirty){
      closePending=true;
      try{
        if(!await window.CoopDialog.confirm('저장하지 않은 내용을 닫을까요?'))return;
      }finally{closePending=false;}
    }
    if(busy||!dialog.open||key!==epoch||modal!==view||view?.editRevision!==revision)return;
    modal=null;dialog.close();entry.reset();checkpoint(entry);
    if(view?.stale)await reloadLedger('계약이 바뀌었습니다.');
  }
  $('close').onclick=closeEntry;
  dialog.addEventListener('cancel',e=>{e.preventDefault();closeEntry();});
  entry.onsubmit=async e=>{
    e.preventDefault();if(!modal||modal.stale||busy||closePending||!canEdit())return;
    const {f,kind}=modal,key=epoch,data=Object.fromEntries(new FormData(entry));
    for(const input of entry.querySelectorAll('[data-number-group]'))data[input.name]=money(input);
    for(const name of Object.keys(data))if(data[name]==='')delete data[name];
    let path,args;
    if(kind==='product'){path='save_product';args={p_data:data};}
    else{
      data.expected_updated_at=f.updated_at;
      if(kind!=='extension'){
        data.payment_kind=kind;data.agreement_confirmed=true;
        if(['interest','installment'].includes(kind))data.installment_no=f.next_installment;
        const result=Number(data.principal_paid)+Number(data.gross_interest)-Number(data.national_income_tax)
          -Number(data.local_income_tax)-Number(data.prior_interest_deduction||0);
        if(!Number.isSafeInteger(result)||result!==Number(data.net_amount)){status('상환 원금·세액·차감액과 실제 지급액을 확인해 주세요.',$('dialog-status'));return;}
      }
      path=kind==='extension'?'update_status':'record_payment';args={p_contract_id:f.id,p_data:data};
    }
    await write(path,args);
  };
  const workbookFiles={
    '/shared/vendor/xlsx-0.20.3.full.min.js':'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT',
    '/coopco/external_workbook.js?v=2':'sha384-S1sZ4F9yaCXr3uSUrYFgY//CdeOgDQ61c6XpnUHNz3/vE0+AU8YOzUhdkQDJC14f'
  };
  let loadingWorkbook;
  function workbookTools(){
    if(!loadingWorkbook){
      loadingWorkbook=Promise.all(Object.entries(workbookFiles).map(([src,hash])=>new Promise((ok,no)=>{
        if(src.startsWith('/shared/vendor/')?window.XLSX?.read:window.CoopcoExternalWorkbook?.readBook){ok();return;}
        const script=make('script');script.src=src;script.integrity=hash;script.crossOrigin='anonymous';
        const fail=()=>{clearTimeout(timer);script.remove();no(new Error('검수 도구를 불러오지 못했습니다. 다시 검수해 주세요.'));};
        const timer=setTimeout(fail,10000);
        script.onload=()=>{clearTimeout(timer);ok();};script.onerror=fail;document.head.append(script);
      })));
      void loadingWorkbook.catch(()=>{loadingWorkbook=null;});
    }
    return loadingWorkbook;
  }
  const contractColumns={'계약 고유번호':'contract_code','조합원번호':'member_no','이름':'name','휴대폰번호':'phone',
    '최초 약정 원금':'principal_amount','현재 잔여 원금':'remaining_principal','입금일':'start_date','만기일':'maturity_date','상태':'status',
    '기지급 회차':'opening_paid_installments','마지막 지급일':'opening_last_payment_date','기지급 이자 세후':'opening_paid_interest_net',
    '개시 확인 근거':'opening_verified_note'};
  const historyColumns={'계약 고유번호':'contract_code','지급일':'payment_date','지급 구분':'payment_kind','회차':'installment_no',
    '상환 원금':'principal_paid','세전 이자':'gross_interest','국세':'national_income_tax','지방소득세':'local_income_tax','실제 지급액':'net_amount',
    '기지급 이자 차감':'prior_interest_deduction','중도해지 이율':'early_cancel_rate_pct','기지급 이자 정산 방식':'prior_interest_settlement',
    '중도해지 약정 근거':'basis_note','별도 정산 근거':'settlement_note'};
  function sheetRows(w,book,name,fields,sourceRows){
    const [headers,...rows]=w.readSheet(book,name);
    if(!headers)throw new Error('시트에 열 제목이 없습니다.');
    const titles=headers.map(h=>String(h??'').trim()).filter(Boolean);
    if(new Set(titles).size!==titles.length)
      throw new Error('같은 열 제목이 둘 이상 있습니다.');
    const mapped=headers.map(h=>Object.hasOwn(fields,String(h??'').trim())?fields[String(h).trim()]:null);
    const sheet=book.Sheets[name],from1904=book.Workbook?.WBProps?.date1904===true;
    const records=[];
    rows.forEach((row,i)=>{
      const result={},where=(fields===historyColumns?'기지급 이력 ':'')+(i+2)+'행';
      for(const [pos,value] of row.entries()){
        const field=mapped[pos];if(!field)continue;
        const cell=sheet[window.XLSX.utils.encode_cell({r:i+1,c:pos})];
        if(cell?.t==='e'||(cell?.f&&value==null))throw new Error(where+' '+headers[pos]+' 값을 확인해 주세요.');
        let v=String(value??'').trim();if(!v)continue;
        if(['member_no','contract_code','phone'].includes(field)&&typeof value==='number'){
          if(!Number.isSafeInteger(value)||value<0||v.length>15)throw new Error(where+' '+headers[pos]+'를 텍스트로 입력해 주세요.');
          if(/^0\d+$/.test(cell?.w)&&Number(cell.w)===value)v=cell.w;
        }
        if(field.endsWith('_date')){
          // Excel's 1904 epoch is 1,462 days later than the standard serial epoch.
          const serial=from1904&&typeof value==='number'?value+1462:value;
          result[field]=w.dateOf(serial,window.XLSX);if(!result[field])throw new Error(where+' 일자를 확인해 주세요.');
        }
        else if(['principal_amount','remaining_principal','opening_paid_interest_net','principal_paid','gross_interest','national_income_tax',
          'local_income_tax','net_amount','prior_interest_deduction'].includes(field)){
          try{result[field]=w.numeric(value,0);}catch{throw new Error(where+' '+headers[pos]+' 금액을 확인해 주세요.');}
          if(result[field]==null)throw new Error(where+' '+headers[pos]+' 금액을 확인해 주세요.');
        }
        else result[field]=field==='status'?(Object.keys(states).find(key=>states[key]===v)||v):v;
      }
      if(row.some(cell=>String(cell??'').trim())){
        records.push(result);sourceRows?.push(i+2);
      }
    });
    return records;
  }
  upload.oninput=()=>{prepared=null;importTurn++;$('import-commit').disabled=true;$('import-results').replaceChildren();};
  upload.onsubmit=async e=>{
    e.preventDefault();if(busy||!canEdit())return;
    const isPreview=e.submitter?.value!=='commit',key=epoch,turn=importTurn;
    if(!isPreview&&!prepared?.valid)return;
    lock(true,upload);
    try {
      let args,sourceRows=[];
      if(isPreview){
        prepared=null;$('import-results').replaceChildren();status('약정 파일을 검수하고 있습니다.');
        await workbookTools();if(key!==epoch||turn!==importTurn)return;
        const w=window.CoopcoExternalWorkbook, book=await bounded(w.readBook(upload.elements.file.files[0]));
        if(key!==epoch||turn!==importTurn)return;
        const sheet=book.SheetNames.find(n=>n!=='기지급 이력');
        args={p_product_id:upload.elements.product.value,p_rows:sheetRows(w,book,sheet,contractColumns,sourceRows),
          p_history:book.SheetNames.includes('기지급 이력')?sheetRows(w,book,'기지급 이력',historyColumns):[],
          p_history_basis_note:upload.elements.history_basis.value.trim()||null};
      }else ({args,sourceRows}=prepared);
      const result=isPreview?await read('bulk_import',{...args,p_preview:true}):await rpc('bulk_import',{...args,p_preview:false});
      if(key!==epoch||turn!==importTurn)return;
      if(isPreview)status();
      const list=make('ul');
      for(const row of result.rows)list.append(make('li',sourceRows[row.row-1]+'행 · '+(row.status==='exists'?'이미 등록된 계약번호(건너뜀)':
        row.status==='valid'?(isPreview?'등록 가능':'등록 완료'):reason({message:row.reason}))));
      $('import-results').replaceChildren(list);
      prepared=isPreview?{args,sourceRows,valid:result.rows.some(r=>r.status==='valid')&&!result.rows.some(r=>r.status==='invalid')}:null;
      if(!isPreview){
        const product=upload.elements.product.value;
        upload.reset();upload.elements.product.value=product;checkpoint(upload);
        status(result.applied_count+'건을 등록했습니다.');await reloadLedger($('status').textContent);
      }
    }catch(e){
      if(epoch===key&&turn===importTurn)status(isPreview&&e?.message==='TIMEOUT'?'검수 시간이 초과되었습니다. 다시 검수해 주세요.':e instanceof Error?e.message:reason(e));
    }finally{if(epoch===key){lock(false,upload);if(outOfDate)freeze(true);}}
  };
  $('more').onclick=()=>{
    if(busy||receipt||outOfDate||ledgerRead||!items.length)return;
    const key=epoch;status();
    void refresh(items.at(-1)).catch(e=>{
      if(key===epoch&&e?.code==='42501'){deny();return;}
      if(key===epoch&&!$('ledger').hidden&&!busy&&!receipt&&!outOfDate)
        status(e?.code==='42501'?reason(e):'다음 목록을 불러오지 못했습니다. 다시 선택해 주세요.');
    });
  };
  function tab(isImport){
    if(busy||receipt||outOfDate||isImport&&!canEdit())return;
    if(isImport&&(searchTimer||memberRead)){clearMemberSearch();$('search-status').dataset.resume='1';}
    $('ledger').hidden=isImport;$('import').hidden=!isImport;status();
    if(!isImport&&$('search-status').dataset.resume){delete $('search-status').dataset.resume;searchMembers();}
    $('tab-ledger').setAttribute('aria-pressed',String(!isImport));$('tab-import').setAttribute('aria-pressed',String(isImport));
  }
  $('tab-ledger').onclick=()=>tab(false);$('tab-import').onclick=()=>tab(true);
  void boot();
})();
