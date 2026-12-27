(()=>{
  'use strict';
  const $=id=>document.getElementById('ext-'+id);
  if(!['coopco.kr','localhost','127.0.0.1'].includes(location.hostname)||!globalThis.supabase)return;
  const api=globalThis.supabase.createClient('https://ifdqlwxgqgsvnawmhlfc.supabase.co',
    'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
    {auth:{storageKey:'coopco-member-auth-v1',flowType:'pkce',detectSessionInUrl:false}});
  const E=(tag,msg,cls)=>{const e=document.createElement(tag);if(msg!=null)e.textContent=msg;if(cls)e.className=cls;return e;};
  const btn=(msg,call)=>{const e=E('button',msg);e.type='button';e.onclick=call;return e;};
  const choice=(msg,value)=>{const e=E('option',msg);e.value=value;return e;};
  const label=(msg,control)=>{const e=E('label',msg);e.append(control);return e;};
  const fmt=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const scripts={
    '/shared/vendor/xlsx-0.20.3.full.min.js?v=0.20.3':'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT',
    '/coopco/external_workbook.js?v=2':'sha384-S1sZ4F9yaCXr3uSUrYFgY//CdeOgDQ61c6XpnUHNz3/vE0+AU8YOzUhdkQDJC14f',
    '/shared/number_input.js?v=cf-c41a12da1b6abbd9424d307ece0c7b7e':'sha384-7qwXtmuTqiqRPtPpM8qI6udLYWhVcSvupNmBBasoPBnu+avy9rzTmKRivWw5NhhW'
  };
  let owner=null,epoch=0,book=null,matrix=null,preview=null,matches=[],edit=null,busy=false;
  const flights=new Map(),reads=new Map();
  let historyRevision=0,editIntent=0;
  function stopRead(key){
    const controller=reads.get(key);
    reads.delete(key);controller?.abort();
  }
  async function timedRead(key,load){
    stopRead(key);
    const controller=new AbortController(),signal=controller.signal;
    reads.set(key,controller);
    const timer=setTimeout(()=>controller.abort(),10000);
    try{
      const result=await Promise.race([
        new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('조회 시간이 초과됐습니다. 다시 시도해 주세요.')),{once:true})),
        load(signal)
      ]);
      if(signal.aborted)throw new Error('조회가 중단되었습니다.');
      return result;
    }finally{
      clearTimeout(timer);
      if(reads.get(key)===controller)reads.delete(key);
    }
  }
  function stopHistory(){
    historyRevision++;stopRead('history');$('history').replaceChildren();
    if($('confirm').open)$('confirm').close('cancel');
  }
  const modes=()=>[$('mode').value,$('mode').value==='ledger'?$('scope').value:null];
  const text=(msg='',error=false)=>{$('status').textContent=msg;$('status').dataset.error=String(error);};
  function script(src){
    if(flights.has(src))return flights.get(src);
    const job=new Promise((resolve,reject)=>{const s=E('script');s.src=src;s.integrity=scripts[src];
      s.crossOrigin='anonymous';s.onload=resolve;s.onerror=()=>{s.remove();reject(new Error('파일 도구를 불러오지 못했습니다. 다시 시도해 주세요.'));};document.head.append(s);});
    flights.set(src,job);void job.catch(()=>flights.delete(src));return job;
  }
  async function workbook(){
    await Promise.all(Object.keys(scripts).slice(0,2).map(script));return globalThis.CoopcoExternalWorkbook;
  }
  function clearReview(){
    editIntent++;stopRead('preview');
    preview=null;matches=[];edit=null;
    $('review').hidden=true;$('results').replaceChildren();$('counts').textContent='';$('changes').textContent='';
    if($('edit').open)$('edit').close();
    $('value-fields').replaceChildren();$('tx').replaceChildren();$('policy').value='keep';
  }
  const manualColumns=new Map();
  function clearWorkbook(){
    manualColumns.clear();
    epoch++;busy=false;book=null;matrix=null;$('file').value='';$('mapping').hidden=true;
    $('columns').replaceChildren();$('sheet').replaceChildren();clearReview();
    controls();
  }
  function clearCodes(){$('codes').hidden=true;$('code-list').replaceChildren();}
  async function call(action,data,valid=epoch,signal){
    const {data:{session}}=await api.auth.getSession();
    if(!session||session.user.id!==owner||signal?.aborted||(typeof valid==='function'?!valid():valid!==epoch))
      throw new Error('로그인 상태를 다시 확인해 주세요.');
    const res=await fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/functions/v1/coopco-external-upload/'+action,
      {method:'POST',headers:{authorization:'Bearer '+session.access_token,'content-type':'application/json'},
        body:JSON.stringify({external_coop_id:$('coop').value,...data}),cache:'no-store',signal});
    const out=await res.json();
    if(!res.ok||!out.ok)throw new Error(({COOPCO_SNAPSHOT_CHANGED:'반영 이력이 바뀌었습니다. 다시 대조해 주세요.',
      COOPCO_INVALID_TOKEN:'대조가 만료됐거나 연결 상태가 바뀌었습니다. 다시 대조해 주세요.',
      COOPCO_EXTERNAL_NOT_ENABLED:'조합 자료 관리는 아직 이용할 수 없습니다.',
      COOPCO_ROLLBACK_NOT_AVAILABLE:'이미 되돌렸거나 최신 반영 이력이 아닙니다.'})[out.code]||'요청을 처리하지 못했습니다.');
    return out;
  }
  async function history(){
    const revision=++historyRevision,account=owner,coop=$('coop').value;
    const current=()=>revision===historyRevision&&owner===account&&$('coop').value===coop;
    $('history').replaceChildren(E('p','반영 이력을 불러오는 중입니다.'));
    try{
      const result=await timedRead('history',signal=>call('history',{},current,signal));
      if(!current())return;
      if(!Array.isArray(result.batches))throw new Error('반영 이력을 불러오지 못했습니다.');
      $('history').replaceChildren(...(result.batches||[]).map(b=>{
        const row=E('div',null,'ext-review-row'),name={active:'현재',superseded:'이전',rolled_back:'되돌림'}[b.status];
        row.append(E('span',b.as_of_date+' · '+name+' · 일치 '+b.matched_count+'건 · 확인 요청 '+b.partial_requested_count+'건'),
          E('small','담당자 '+(b.uploaded_by===owner?'나':'관리자 '+b.uploaded_by.slice(-8))+' · '+new Date(b.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})));
        if(b.can_rollback)row.append(btn('직전 스냅샷으로 되돌리기',()=>!busy&&current()&&confirm('현재 자료를 직전 반영 상태로 되돌리시겠어요?',async turn=>{
          if(!current())return;
          await call('rollback',{batch_id:b.id},turn);
          if(turn!==epoch||!current())return;
          clearWorkbook();clearCodes();text('직전 스냅샷으로 되돌렸습니다.');await history();
        })));
        return row;
      }));
      if(!$('history').children.length)$('history').append(E('p','반영 이력이 없습니다.'));
    }catch(e){
      if(current())$('history').replaceChildren(E('p',e.message),btn('다시 조회',()=>{if(current()&&!busy)void history();}));
    }
  }
  async function loadCoops(){
    const account=owner,turn=epoch,current=()=>turn===epoch&&account===owner;
    text('접근 권한을 확인하고 있습니다.');
    try{
      const {data,error}=await timedRead('coops',signal=>api.rpc('coopco_list_admin_external_coops').abortSignal(signal));
      if(!current())return;
      if(error||!Array.isArray(data))throw new Error();
      if(!data.length){text('관리할 수 있는 조합이 없습니다.');return;}
      $('coop').replaceChildren(...data.map(c=>choice(c.name,c.id)));
      $('admin').hidden=false;text();void history();
    }catch{
      if(!current())return;
      text('관리할 조합 목록을 불러오지 못했습니다. ',true);
      $('status').append(btn('다시 조회',()=>{if(current()&&!reads.has('coops'))void loadCoops();}));
    }
  }
  async function sync(session){
    const next=session?.user?.id||null;if(owner===next&&next!==null)return;
    stopRead('coops');stopHistory();clearWorkbook();clearCodes();$('admin').hidden=true;$('coop').replaceChildren();
    $('signin').hidden=!!next;owner=next;
    if(!owner){text('이 화면을 이용하려면 로그인해 주세요.');return;}
    await loadCoops();
  }
  function configure(){
    const w=globalThis.CoopcoExternalWorkbook,[mode,scope]=modes();
    const h=Number($('header').value)-1;
    if(!Number.isInteger(h)||h<0||h>=Math.min(matrix?.length||0,100)){$('columns').replaceChildren();return;}
    const words=matrix[h],auto=w.autoMap(words,mode),required=w.required(mode,scope);
    $('columns').replaceChildren(...w.order(mode).filter(k=>k!=='opening_capital_amount'||scope==='partial').map(k=>{
      const select=E('select');select.dataset.col=k;
      select.append(choice('선택 안 함','-1'),...words.map((word,i)=>choice(String(word??'').slice(0,100)||('열 '+(i+1)),i)));
      select.value=manualColumns.get(k)??String(auto[k]);
      select.onchange=()=>manualColumns.set(k,select.value);
      return label(w.fields[k]+(required.includes(k)?' *':''),select);
    }));
  }
  function chooseSheet(){
    manualColumns.clear();
    matrix=globalThis.CoopcoExternalWorkbook.readSheet(book,$('sheet').value);configure();
  }
  async function parseFile(file){
    clearWorkbook();text();if(!file)return;
    const turn=epoch;
    try{
      const w=await workbook();const parsed=await w.readBook(file);
      if(turn!==epoch)return;
      book=parsed;$('sheet').append(...book.SheetNames.map((s,i)=>choice('시트 '+(i+1)+' · '+s.slice(0,50),s)));
      $('header').value='1';chooseSheet();$('mapping').hidden=false;
    }catch(e){if(turn===epoch)text(e.message,true);}
  }
  async function task(fn){
    if(busy)return;
    const turn=epoch;editIntent++;busy=true;text();controls();
    try{await fn(turn);}catch(e){if(turn===epoch)text(e.message||'요청을 처리하지 못했습니다.',true);}
    finally{if(turn===epoch){busy=false;controls();}}
  }
  function controls(){
    for(const id of ['file','coop','mode','scope','date','template-summary','template-ledger','template-funding'])$(id).disabled=busy;
    for(const id of ['preview','header','sheet','policy'])$(id).disabled=busy;
    for(const input of $('columns').querySelectorAll('select'))input.disabled=busy;
    for(const id of ['history','results'])$(id).inert=busy;
    const selected=matches.filter(m=>m.selected&&!m.deleted);
    $('commit').disabled=busy||!selected.length||selected.some(m=>m.group.issues.length>0);
  }
  function review(){
    const w=globalThis.CoopcoExternalWorkbook,[mode,scope]=modes();
    const reasons={partial_name_only:'이름만 일치',partial_phone_only:'번호만 일치'};
    const exact=matches.filter(m=>m.status==='exact'&&!m.deleted),partial=matches.filter(m=>m.status!=='exact'&&!m.deleted);
    const value=g=>{try{return mode==='summary'?g.values.capital_amount:w.balance(scope==='partial'?g.values.opening_capital_amount:null,g.tx);}
      catch{return null;}};
    const groups=[[exact,'일치'],[partial,'부분 일치']];
    $('counts').textContent='일치 '+exact.length+'건 · 부분 일치 '+partial.length+'건 · 공용 번호 복수 후보 '+preview.shared+
      '건 — 확인 요청 불가 · 미매칭·빈 값 '+preview.discarded+'건 — 저장 0행 · 즉시 제외';
    $('changes').textContent=mode==='funding'?'선택한 조합원 기준으로 시민펀딩 조회 자료만 교체합니다.':'신규 '+exact.filter(m=>m.selected&&m.before==null).length+'건 · 금액 변경 '+
      exact.filter(m=>m.selected&&m.before!=null&&value(m.group)!=null&&Number(m.before)!==Number(value(m.group))).length+
      '건 · 이번 반영에 없는 기존 '+(preview.missing+matches.filter(m=>m.before!=null&&(!m.selected||m.deleted)).length)+'건';
    $('results').replaceChildren(...groups.map(([list,title])=>{
      const box=E('section'),items=E('div',null,'ext-records');box.append(E('h3',title),items);
      items.append(...list.map(m=>{
        const g=m.group, row=E('div',null,'ext-review-row'),info=E('div'),buttons=E('div',null,'actions');
        const checked=E('input');checked.type='checkbox';checked.checked=m.selected;
        checked.addEventListener('change',()=>{m.selected=checked.checked;review();[...$('results').querySelectorAll('input')].find(x=>x.dataset.row===checked.dataset.row)?.focus();});
        checked.dataset.row=g.row_index;
        info.append(label(g.row_index+'행 · '+g.name.slice(0,1)+'** · ***-'+g.phone.slice(-4),checked));
        if(reasons[m.status])info.append(E('p',reasons[m.status]+' · 체크하면 당사자 확인을 요청합니다.'));
        else if(mode!=='funding'&&value(g)!=null)info.append(E('p','출자금 '+fmt.format(Number(value(g)))+'원'));
        if(mode==='funding')for(const f of g.values.funding_items)info.append(E('p',f.product_name+
          (f.remaining_principal==null?'':' · 잔여 원금 '+fmt.format(Number(f.remaining_principal))+'원')));
        if(g.adminEdited)info.append(E('span','수정됨','badge'));
        if(g.issues.length) info.append(E('p','확인 필요: '+[...new Set(g.issues.map(x=>w.fields[x.field]||'거래 내역'))].join(', ')));
        if(g.warnings.length) info.append(E('p',[...new Set(g.warnings)].join(' · ')));
        if(mode!=='funding')buttons.append(btn('수정',()=>void openEdit(m)));
        buttons.append(btn(m.status==='exact'?'삭제':'버리기',()=>{
          m.deleted=true;m.selected=false;review();
        }));
        row.append(info,buttons);return row;
      }));
      if(!list.length)items.append(E('p','해당 건이 없습니다.'));
      return box;
    }));
    $('review').hidden=false;controls();
  }
  async function doPreview(turn){
    if(!$('date').reportValidity())return;
    clearReview();
    const w=globalThis.CoopcoExternalWorkbook,[mode,scope]=modes();
    const map=Object.fromEntries([...$('columns').querySelectorAll('[data-col]')].map(e=>[e.dataset.col,Number(e.value)]));
    const input=w.parseRows(matrix,Number($('header').value)-1,map,mode,scope,$('date').value);
    if(!input.groups.length){text('대조할 행이 없습니다. 이름·휴대전화번호 열을 확인해 주세요.',true);return;}
    const digest=await w.previewRows(input.groups);
    if(turn!==epoch)return;
    const result=await timedRead('preview',signal=>call('preview',{rows:digest,...(mode==='funding'?{upload_mode:'funding'}:{})},turn,signal));
    if(turn!==epoch)return;
    const matched=new Map(result.rows.filter(m=>m.opaque_match_token).map(m=>[m.row_index,m]));
    const permitted=input.groups.filter(g=>matched.has(g.row_index));
    if(mode==='ledger')for(const g of permitted)if(!g.issues.length){
      try{w.balance(scope==='partial'?g.values.opening_capital_amount:null,g.tx);}
      catch{g.issues.push({field:'capital_amount',row:g.row_index});}
    }
    matches=permitted.map(g=>{const m=matched.get(g.row_index);return {group:g,token:m.opaque_match_token,status:m.status,
      before:m.previous_capital_amount,selected:m.status==='exact'&&!g.issues.length};});
    preview={id:result.preview_id,base:result.base_batch_id,missing:result.missing_existing_count,
      shared:result.rows.filter(m=>m.status==='shared_phone_conflict').length,
      discarded:input.discarded+result.rows.filter(m=>!m.opaque_match_token&&m.status!=='shared_phone_conflict').length};
    // Keep only editable matched rows; discard the original and the source matrix as soon as the review starts.
    manualColumns.clear();matrix=null;book=null;$('mapping').hidden=true;$('columns').replaceChildren();$('sheet').replaceChildren();review();
  }
  function amountInput(value,field,prec,signed=false){
    const e=E('input');e.value=value??'';e.dataset.field=field;e.dataset.prec=prec;
    if(field.endsWith('_year')){e.type='number';e.min='2000';e.max=$('date').value.slice(0,4);e.step='1';}
    else{e.dataset.numberGroup='';e.step=prec?'0.'+'0'.repeat(prec-1)+'1':'1';if(!signed)e.min='0';}
    return e;
  }
  async function openEdit(m){
    if(busy)return;
    const turn=epoch,intent=++editIntent;
    try{await script(Object.keys(scripts)[2]);}catch(e){if(turn===epoch&&intent===editIntent)text(e.message,true);return;}
    if(turn!==epoch||m.deleted||intent!==editIntent||busy||$('confirm').open||!matches.includes(m))return;
    edit=m;
    const w=globalThis.CoopcoExternalWorkbook,[mode,scope]=modes(),row=m.group;
    const fields=[...(mode==='summary'?[['capital_amount',2]]:scope==='partial'?[['opening_capital_amount',2]]:[]),
      ['shares',4],['latest_dividend_amount',2],['dividend_fiscal_year',0],['estimated_kwh',4],['generation_fiscal_year',0]];
    $('value-fields').replaceChildren(...fields.map(([k,p])=>label(w.fields[k],amountInput(row.values[k],k,p))));
    $('tx').replaceChildren(...row.tx.map((tx,i)=>{
      const section=E('section',null,'panel tx-row'),fields=E('div',null,'ext-fields');
      const d=E('input');d.type='date';d.value=tx.tx_date;d.max=$('date').value;d.dataset.tx='date';
      const s=E('select');s.dataset.tx='kind';s.append(choice('선택',''),...[...w.validKinds].map(x=>choice(x,x)));s.value=tx.category;
      fields.append(label('거래일',d),label('거래 구분',s),label('거래 금액',amountInput(tx.amount,'amount',2,true)),
        label('거래 좌수',amountInput(tx.shares,'shares',4,true)));
      section.append(E('strong','거래 '+(i+1)),fields,btn('이 거래 삭제',()=>section.remove()));return section;
    }));
    $('edit-error').textContent='';globalThis.ERPNumberInput.refresh($('edit-form'));$('edit').showModal();
  }
  function saveEdit(event){
    event.preventDefault();if(!edit)return;
    const w=globalThis.CoopcoExternalWorkbook,[mode,scope]=modes();
    try {
      const readAmount=e=>w.numeric(globalThis.ERPNumberInput.raw(e.value),Number(e.dataset.prec),['amount','shares'].includes(e.dataset.field)&&e.getAttribute('min')===null);
      const vals=Object.fromEntries([...$('value-fields').querySelectorAll('[data-field]')].map(e=>[e.dataset.field,readAmount(e)]));
      if((mode==='summary'&&vals.capital_amount==null)||(scope==='partial'&&vals.opening_capital_amount==null))
        throw new Error(scope==='partial'?'기초 출자금을 입력해 주세요.':'출자금을 입력해 주세요.');
      const tx=[...$('tx').querySelectorAll('.tx-row')].map(section=>{
        const tx_date=section.querySelector('[data-tx=date]').value,category=section.querySelector('[data-tx=kind]').value;
        const amount=readAmount(section.querySelector('[data-field=amount]')),shares=readAmount(section.querySelector('[data-field=shares]'));
        if(!tx_date||tx_date>$('date').value||!w.validKinds.has(category)||amount==null||
          (['감좌','환급'].includes(category)&&Number(amount)>0)||(['출자','증좌','배당'].includes(category)&&Number(amount)<0))
          throw new Error('거래일·구분·금액을 확인해 주세요. 감좌·환급은 음수로 입력합니다.');
        return {tx_date,category,amount,shares};
      });
      if(mode==='ledger'){if(!tx.length)throw new Error('거래 내역이 없습니다.');w.balance(vals.opening_capital_amount,tx);}
      edit.group.values=vals;edit.group.tx=tx;edit.group.issues=[];edit.group.adminEdited=true;
      edit.group.warnings=tx.some((t,i)=>tx.slice(0,i).some(p=>p.tx_date===t.tx_date&&Number(p.amount)===Number(t.amount)))?['중복 입금 의심']:[];
      $('edit').close();review();
    }catch(e){$('edit-error').textContent=e.message;}
  }
  function confirm(message,run){
    const dialog=$('confirm'),turn=epoch;
    if(dialog.open||busy)return;
    editIntent++;
    $('confirm-text').textContent=message;dialog.returnValue='cancel';
    dialog.addEventListener('close',()=>{if(dialog.returnValue==='confirm'&&turn===epoch)void task(run);},{once:true});
    dialog.showModal();
  }
  async function commit(turn){
    const [mode,scope]=modes();
    const allowed=matches.filter(m=>m.selected&&!m.deleted);
    if(!allowed.length||allowed.some(m=>m.group.issues.length))return;
    const payload=m=>({row_index:m.group.row_index,token:m.token,...m.group.values,admin_edited:m.group.adminEdited===true,
      ...(mode==='ledger'?{ledger_items:m.group.tx}:{})});
    const result=await call('commit',{preview_id:preview.id,base_batch_id:preview.base,upload_mode:mode,ledger_scope:scope,
      as_of_date:$('date').value,missing_existing_policy:$('policy').value,unmatched_discarded_count:preview.discarded,
      exact_items:allowed.filter(m=>m.status==='exact').map(payload),
      partial_requests:allowed.filter(m=>m.status!=='exact').map(payload)},turn);
    if(turn!==epoch)return;
    clearWorkbook();clearCodes();
    if(result.confirmation_codes?.length){
      $('codes').hidden=false;$('code-list').append(...result.confirmation_codes.map(c=>{
        const l=E('div',null,'ext-review-row'),data=E('div',c.row_index+'행 · ');
        data.append(E('code',c.code));l.append(data,btn('코드 복사',()=>void navigator.clipboard.writeText(c.code).catch(()=>text('코드를 복사하지 못했습니다.',true))));
        return l;
      }));
    }
    text('확정건을 반영했습니다.');await history();
  }
  $('date').max=today;$('date').value=today;
  $('file').onchange=e=>void parseFile(e.target.files[0]);
  $('sheet').onchange=chooseSheet;$('header').onchange=()=>{manualColumns.clear();configure();};
  for(const field of ['coop','mode','scope','date'])$(field).onchange=()=>{
    if(field==='coop'){stopHistory();clearWorkbook();clearCodes();text();void history();}
    else{if(book&&!busy){clearReview();if(field!=='date')configure();}else clearWorkbook();}
    $('scope-field').hidden=$('mode').value!=='ledger';
  };
  for(const mode of ['summary','ledger','funding'])$('template-'+mode).onclick=()=>void task(async turn=>{
    const w=await workbook();
    if(turn===epoch)globalThis.XLSX.writeFile(w.template(mode),({summary:'조합원별_요약표.xlsx',
      ledger:'입금_거래_내역표.xlsx',funding:'시민펀딩_조회용.xlsx'})[mode],{compression:true});
  });
  $('preview').onclick=()=>void task(doPreview);
  $('commit').onclick=()=>confirm('선택한 일치 자료를 반영하고, 선택한 부분 일치 건은 당사자 확인을 요청합니다.',commit);
  $('close-codes').onclick=clearCodes;
  $('cancel-edit').onclick=()=>$('edit').close();
  $('edit').addEventListener('close',()=>{edit=null;$('value-fields').replaceChildren();$('tx').replaceChildren();});
  $('edit-form').onsubmit=saveEdit;
  window.addEventListener('pagehide',()=>{owner=null;stopRead('coops');stopHistory();clearWorkbook();clearCodes();$('admin').hidden=true;});
  window.addEventListener('pageshow',e=>{if(e.persisted)void api.auth.getSession().then(r=>sync(r.data.session));});
  api.auth.onAuthStateChange((_event,session)=>setTimeout(()=>void sync(session),0));
})();
