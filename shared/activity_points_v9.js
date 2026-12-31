(function (root) {
  'use strict';
  const doc=root.document;
  const num=value=>Number(value).toLocaleString('ko-KR');
  const point=value=>num(value)+'P';
  const states=Object.freeze({pending:'승인 대기',review:'재검토',rejected:'반려',approved:'승인 완료',expired:'소멸'});
  const errors=Object.freeze({
    POINTS_FORBIDDEN:'현재 조합과 포인트 권한을 확인해 주세요.',
    POINTS_NOT_OPEN:'포인트 운영 시작일이 아직 지정되지 않았어요.',
    POINTS_POLICY_REQUIRED:'이 조합의 활동 배점이 아직 정해지지 않았어요.',
    POINTS_ACTIVITY_REQUIRED:'이 조합에서 사용할 수 있는 활동을 선택해 주세요.',
    POINTS_SEARCH_REQUIRED:'이름 두 글자 이상 또는 조합원번호를 입력해 주세요.',
    POINTS_SELECT_REQUIRED:'처리할 항목을 최대 300개까지 선택해 주세요.',
    POINTS_MEMBER_CHANGED:'조합원 상태가 바뀌었어요. 다시 조회해 주세요.',
    POINTS_REFERRAL_NOT_CONFIRMED:'같은 조합의 가입 승인과 추천인 연결을 확인해 주세요.',
    POINTS_ONE_REFERRER:'신규 가입 한 건에 추천인 한 명만 선택해 주세요.',
    POINTS_DATE_OUTSIDE_PROGRAM:'운영 시작일 이후, 오늘까지의 활동일을 입력해 주세요.',
    POINTS_PROOF_REQUIRED:'활동 증빙을 입력해 주세요. SNS 활동은 HTTPS 링크가 필요해요.',
    POINTS_COMPLETION_REFERENCE_REQUIRED:'같은 공사에 항상 쓰는 완료 문서번호를 입력해 주세요.',
    POINTS_COMPLETION_REQUIRED:'공사 완료 증빙을 확인해 주세요.',
    POINTS_ALREADY_CREDITED:'이미 적립된 활동이에요.',
    POINTS_CREDIT_NOT_FOUND:'이 적립 기록을 찾을 수 없어요.',
    POINTS_CREDIT_PAID:'이미 지급한 포인트는 차감할 수 없어요.',
    POINTS_CREDIT_IN_SETTLEMENT:'정산에 포함된 포인트는 차감할 수 없어요.',
    POINTS_CREDIT_CLOSED:'이미 차감되었거나 소멸된 포인트예요.',
    POINTS_DEDUCTION_REASON_REQUIRED:'차감 사유를 1자 이상 400자 이하로 입력해 주세요.',
    POINTS_DEDUCTION_AMOUNT_REQUIRED:'차감할 포인트를 1 이상 정수로 입력해 주세요.',
    POINTS_DEDUCTION_BALANCE_CHANGED:'남은 포인트가 바뀌었어요. 적립 기록을 다시 조회해 주세요.',
    POINTS_DEDUCTION_EXCEEDS_BALANCE:'남은 포인트보다 많이 차감할 수 없어요.',
    POINTS_DEDUCTION_NOT_FOUND:'차감 기록을 찾을 수 없어요.',
    POINTS_DEDUCTION_ALREADY_CANCELLED:'이미 취소된 차감 기록이에요.',
    POINTS_DEDUCTION_CANCEL_REASON_REQUIRED:'취소 사유를 1자 이상 400자 이하로 입력해 주세요.',
    POINTS_ALREADY_REQUESTED:'이미 신청한 활동이에요. 내 신청을 확인해 주세요.',
    POINTS_OFFICE_ALREADY_TODAY:'오늘 사무실 방문은 이미 신청했거나 적립됐어요. 내 신청에서 확인해 주세요.',
    POINTS_OFFICE_TODAY_ONLY:'사무실 방문은 한국시간 기준 오늘만 신청할 수 있어요. 화면을 다시 열어 주세요.',
    POINTS_REVIEW_FIRST:'이미 신청한 활동이 있어요. 신청 검토에서 처리해 주세요.',
    POINTS_APPLICATION_CHANGED:'신청 상태가 바뀌었어요. 다시 조회해 주세요.',
    POINTS_REVIEW_REQUIRED:'정정 필요 건이 있습니다. 실제 이체한 경우 해당 조합원만 개별 확인해 주세요.',
    POINTS_SETTLEMENT_CHANGED:'미지급 내역이 바뀌었어요. 실제 지급한 내역과 다시 대조해 주세요.',
    POINTS_RECORD_ACTUAL_PAYMENT:'지급 예정일 이후 실제 지급한 날짜를 입력해 주세요.',
    POINTS_EXPENSE_ACCOUNT_REQUIRED:'회계 비용 계정을 선택해 주세요.',
    POINTS_PAYOUT_APPROVAL_REQUIRED:'정산 확정 후 전자결재와 회계 연동을 거쳐 지급 완료를 처리해 주세요.',
    POINTS_PAYOUT_NOT_READY:'회계 확정(지급 준비) 완료 후에만 진행할 수 있어요.',
    POINTS_PAYOUT_ACCOUNT_UNAVAILABLE:'현재 지급 계좌를 가져올 수 없어요.',
    POINTS_BATCH_NOT_CANCELLABLE:'이미 결재에 연결되었거나 처리된 정산은 취소할 수 없어요.',
    POINTS_BANK_TX_ALREADY_USED:'이미 지급 완료에 반영된 은행 거래번호가 포함되어 있어요.',
    POINTS_PAYOUT_WORKFLOW_NOT_ACTIVE:'정산과 결재·회계 연결 설정이 바뀌었어요. 다시 조회해 주세요.',
    POINTS_AMOUNT_REQUIRED:'배점은 1~10,000,000 사이의 정수로 입력해 주세요.',
    POINTS_REASON_REQUIRED:'반려 이유를 입력해 주세요.',
    POINTS_BAD_HALF:'연도와 반기를 선택해 주세요.',
    POINTS_BAD_PERIOD:'정산 주기와 기간을 확인해 주세요.',
    POINTS_SETTLEMENT_CYCLE_CHANGED:'정산 주기 설정이나 적용 시작일이 바뀌었어요. 최신 설정을 불러왔으니 다시 확인해 주세요.',
    POINTS_SETTLEMENT_CYCLE_LOCKED:'월간 정산 전환 준비 중에는 정산 주기를 바꿀 수 없어요. 잠시 후 다시 확인해 주세요.',
    POINTS_CYCLE_UNEXPECTED_SCHEDULE:'예상하지 못한 정산 주기 예약이 있어요. 기존 예약을 먼저 확인해 주세요.',
    POINTS_REQUEST_CHANGED:'이전 요청과 내용이 달라요. 내역을 먼저 확인해 주세요.'
  });
  const el=(tag,label,cls,attrs={})=>{
    const node=doc.createElement(tag);
    if(label!=null)node.textContent=label;
    if(cls)node.className=cls;
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
    return node;
  };
  const button=(label,fn,cls='btn btn-outline-secondary btn-sm')=>{
    const b=el('button',label,cls,{type:'button'});
    b.addEventListener('click',fn);return b;
  };
  const group=(...items)=>{
    const row=el('div',null,'d-flex flex-wrap align-items-center gap-2 mb-3');row.append(...items);return row;
  };
  const field=(caption,control)=>{
    if(!control.hasAttribute('aria-label'))control.setAttribute('aria-label',caption);
    const label=el('label',null,'d-block mb-2');label.append(el('span',caption,'small fw-semibold d-block mb-1'),control);return label;
  };
  const controlRow=(...items)=>{
    const row=el('div',null,'d-flex flex-wrap align-items-end gap-2 mb-3');
    row.append(...items);return row;
  };
  const inlineField=(caption,control)=>{
    const label=field(caption,control);label.classList.replace('mb-2','mb-0');return label;
  };
  const cycles=Object.freeze({monthly:'월간',semiannual:'반기',yearly:'일년'});
  const input=(type,attrs={})=>el('input',null,'form-control form-control-sm',{type,...attrs});
  const select=items=>{
    const s=el('select',null,'form-select form-select-sm');
    for(const [value,label] of items)s.append(el('option',label,null,{value}));
    return s;
  };
  function summaryList(box,rows,display){
    box.replaceChildren();
    if(!rows?.length){box.append(el('p','표시할 내역이 없어요.','text-muted small mb-0'));return;}
    const list=el('ul',null,'list-group');
    for(const row of rows){const item=el('li',null,'list-group-item small');item.append(display(row));list.append(item);}
    box.append(list);
  }
  function checklist(box,rows,render){
    const chosen=new Set(), checks=[];
    box.replaceChildren();
    if(!rows.length){box.append(el('p','선택할 내역이 없어요.','text-muted small'));return chosen;}
    const list=el('div',null,'list-group mb-2');list.style.maxHeight='26rem';list.style.overflowY='auto';
    const all=button('모두 선택',()=>{
      if(chosen.size){chosen.clear();checks.forEach(c=>{c.checked=false;});}
      else checks.slice(0,300).forEach(c=>{c.checked=true;chosen.add(c.value);});
      update();
    });
    const count=el('span',null,'small text-muted');
    const update=()=>{all.textContent=chosen.size?'선택 해제':'모두 선택';count.textContent=num(chosen.size)+'개 선택'+(rows.length>300?' · 최대 300개씩':'');};
    for(const row of rows){
      const mark=el('input',null,'form-check-input m-0 flex-shrink-0',{type:'checkbox',value:row.id});
      mark.addEventListener('change',()=>{
        if(mark.checked && chosen.size<300)chosen.add(row.id);
        else{mark.checked=false;chosen.delete(row.id);}
        update();
      });
      checks.push(mark);
      const label=el('label',null,'list-group-item d-flex align-items-start gap-2 small');
      label.append(mark,render(row));list.append(label);
    }
    update();box.append(group(all,count),list);return chosen;
  }
  function proofView(text){
    const node=el('div',text,'small text-break');
    try{
      const url=new URL(text);
      if(url.protocol==='https:'&&!url.username&&!url.password)node.append(' ',el('a','증빙 열기',null,{href:url.href,target:'_blank',rel:'noopener noreferrer'}));
    }catch(_){}
    return node;
  }
  const person=row=>[row.name,row.number].filter(Boolean).join(' · ');
  const payoutStatuses=Object.freeze({confirmed:'정산 확정 · 결재 대기',approval_pending:'결재 진행 중',approved:'결재 완료 · 회계 확정 대기',
    payment_ready:'지급 준비',partially_paid:'일부 지급 완료',paid:'지급 완료',cancelled:'취소됨'});
  const excelSafe=v=>typeof v==='string'&&/^[=+@\-\t\r]/.test(v)?"'"+v:v??'';
  function matchPayoutSheet(rows,batch,used){
    const key=v=>String(v??'').normalize('NFKC').trim(), column=v=>key(v).replace(/\s+/g,'');
    const headers=[
      ['조합원번호','회원번호','번호'],['성명','이름','예금주','수취인'],['지급액','지급액(원)','이체금액','출금액','금액'],
      ['이체결과','처리결과','상태','결과'],['배치ID','배치번호','지급참조','참조번호','적요','출금통장표시','입금통장표시','메모'],
      ['거래번호','이체번호','은행거래번호','거래일련번호','참조거래번호']
    ];
    const cols=rows[0]?.map(column)||[];
    const [number,name,amount,status,refs,txn]=headers.map(names=>names.map(v=>cols.indexOf(v)).filter(i=>i>=0));
    const get=(row,list)=>list.map(i=>key(row[i])).find(Boolean)||'';
    const count={ref:0,other:0,used:0,excluded:0}, chosen=new Map(), matched=new Map(), seen=new Map();
    // Resolve identity against the entire batch, including already paid namesakes.
    const members=batch.items;
    const body=rows.slice(1).filter(row=>row.some(v=>key(v)));
    for(const row of body){const t=get(row,txn);if(t)seen.set(t,(seen.get(t)||0)+1);}
    const good=new Set(['성공','완료','이체완료','입금완료','처리완료','정상','정상처리','지급완료','success','completed','paid']);
    const refRE=/(?:\bPTS-[a-f0-9]{8,32}\b|\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b)/gi;
    const expected=new Set([String(batch.id).toLowerCase(),String(batch.payout_ref).toLowerCase()]);
    for(const row of body){
      const results=status.map(i=>key(row[i]).toLowerCase().replace(/\s/g,'')).filter(Boolean);
      if(!results.length){count.ref++;continue;}
      if(results.some(result=>!good.has(result))){count.excluded++;continue;}
      const explicit=refs.filter(i=>['배치ID','배치번호','지급참조'].includes(cols[i])).map(i=>key(row[i])).filter(Boolean).map(v=>v.toLowerCase());
      const refTokens=refs.flatMap(i=>key(row[i]).match(refRE)||[]).map(v=>v.toLowerCase());
      const evidence=[...explicit,...refTokens];
      if(!evidence.length){count.ref++;continue;}
      if(evidence.some(x=>!expected.has(x))){count.other++;continue;}
      const memberNo=get(row,number), memberName=get(row,name);
      const candidates=members.filter(p=>memberNo?key(p.number)===memberNo:memberName&&key(p.name)===memberName);
      const fullName=get(row,name.filter(i=>['성명','이름'].includes(cols[i])));
      if(candidates.length!==1||candidates[0].status!=='ready'||candidates[0].referral_review||(fullName&&fullName!==key(candidates[0].name))){
        count.excluded++;continue;
      }
      const money=get(row,amount).replace(/원$/,'').trim();
      if(!/^\d+$|^\d{1,3}(?:,\d{3})+$/.test(money)||Number(money.replaceAll(',',''))!==Number(candidates[0].points)){count.excluded++;continue;}
      const bankId=get(row,txn);
      if(bankId&&(seen.get(bankId)>1||used.has(bankId))){count.used++;continue;}
      const id=candidates[0].member_id, times=(matched.get(id)||0)+1;
      matched.set(id,times);
      if(times===1)chosen.set(id,bankId);
      else{if(chosen.delete(id))count.excluded++;count.excluded++;}
    }
    const total=chosen.size;
    return {chosen:new Map([...chosen].slice(0,300)),count,remaining:Math.max(0,total-300)};
  }
  const pendingByScope=new Map();
  function clearPendingForOtherOwners(owner,mode){
    for(const [key,attempt] of pendingByScope)
      if((!mode||attempt.mode===mode)&&attempt.owner!==owner)pendingByScope.delete(key);
  }
  const pendingMessage='이전 요청의 결과를 확인하지 못했습니다. 처리 내역을 확인하거나 [이전 요청 확인]으로 같은 요청을 확인해 주세요.';
  function mount({panel,client,owner,scopeOwner=owner,mode,confirm,initialActivity,program='hcrec',referralHost,approvalHost}){
    const admin=mode==='admin', yongin=program==='yongin';
    const rpc=(yongin?'yongin_points_':'hwaseong_points_')+(admin?'admin':'mine');
    const officeLink=(yongin?'https://www.yonginsolar.kr':'https://hcrec.kr')+'/membermanage?points=office';
    let scope='',version=0,busy=false,active=false,meta=null,rates=new Map(),status=null,retry=null,refreshPending=null;
    let stopReads=new AbortController(),viewAbort=new AbortController(),viewVersion=0,activePane=null;
    let visited='',desiredView='',showAdminView=null,refreshSettlement=null,refreshActiveView=null,localReceipt=null;
    function cleanupActiveView(){
      if(visited==='referrals')referralHost?.unmount();
      viewAbort.abort();viewAbort=new AbortController();++viewVersion;
      activePane=null;refreshSettlement=null;refreshActiveView=null;localReceipt=null;
    }
    const current=(v=version)=>!!scope&&active&&owner()===scope&&version===v;
    const viewCurrent=(v=version,vg=viewVersion,pane=activePane)=>()=>current(v)&&viewVersion===vg&&(!pane||pane.isConnected);
    const check=()=>{if(!current())throw Error('STALE');};
    const keyFor=(identity=scope)=>JSON.stringify([program,mode,identity]);
    function leave(){
      clearPendingForOtherOwners(scopeOwner(),mode);
      cleanupActiveView();showAdminView=null;desiredView='';
      ++version;active=false;scope='';busy=false;meta=null;visited='';status=null;retry=null;refreshPending=null;
      stopReads.abort();stopReads=new AbortController();panel.replaceChildren();
    }
    function statusText(text,tone='muted'){
      if(!status)return;
      status.className='small my-2 text-'+tone;status.textContent=text;
    }
    function checkResponse(response){
      if(response?.error)throw Object.assign(Error(response.error.message),{code:response.error.code});
      if(!response?.data||typeof response.data!=='object'||Array.isArray(response.data))throw Error('POINTS_UNCONFIRMED');
      return response.data;
    }
    async function request(action,p_data={},periodSignal){
      check();const live=viewCurrent(),signal=AbortSignal.any([stopReads.signal,viewAbort.signal,...(periodSignal?[periodSignal]:[])]);
      const read=inner=>{
        const query=client.rpc(rpc,{p_action:action,p_data,p_request:null});
        return typeof query?.abortSignal==='function'?query.abortSignal(inner):query;
      };
      try{
        const response=admin?await root.ERPReadDeadline.run(read,{signal}):await read(signal);
        if(signal.aborted||!live())throw Error('STALE');
        return checkResponse(response);
      }catch(e){if(signal.aborted||!live())throw Error('STALE');throw e;}
    }
    const renderedError=e=>errors[e?.message]||(e?.message==='STALE'?'':e?.code==='ERP_READ_TIMEOUT'
      ?'조회 응답이 지연되고 있어요. 다시 확인해 주세요.':'확인에 실패했어요. 다시 시도해 주세요.');
    async function readBox(task,show,latest=()=>true){
      const live=viewCurrent();
      try{const data=await task();if(live()&&latest())show(data);}
      catch(e){if(live()&&latest()&&e?.message!=='STALE')statusText(renderedError(e),'danger');}
    }
    function syncPendingControls(){
      if(!retry||!current())return;
      const attempt=pendingByScope.get(keyFor());
      retry.hidden=!attempt||!!attempt.inFlight;
      refreshPending.hidden=!attempt;
      if(attempt)statusText(attempt.inFlight?'이전 요청의 처리 결과를 기다리고 있어요.':pendingMessage,attempt.inFlight?'muted':'danger');
    }
    function observePending(attempt,live){
      if(!attempt?.inFlight)return;
      void attempt.inFlight.then(async outcome=>{
        if(!live())return;
        const activeVisit=viewCurrent();
        if(outcome.type==='confirmed'){
          retry.hidden=true;refreshPending.hidden=true;
          await refreshActiveView?.();
          if(activeVisit())statusText('이전 요청의 처리가 확인됐어요.','success');
        }else if(outcome.type==='rejected'){
          retry.hidden=true;refreshPending.hidden=true;
          statusText(renderedError(outcome.error),'danger');
        }else syncPendingControls();
      });
    }
    async function write(action,data,message,after,question){
      if(busy||!current()||scopeOwner()!==scope)return;
      const key=keyFor(),signature=JSON.stringify([action,data]),v=version,live=viewCurrent();
      const before=pendingByScope.get(key);
      if(before&&before.signature!==signature){
        statusText('이전 요청의 결과를 먼저 확인해 주세요.','danger');return;
      }
      if(before?.inFlight)return syncPendingControls();
      busy=true;
      try{
        if(question&&!(await confirm(question)))return;
        if(!live()||scopeOwner()!==scope||pendingByScope.get(key)!==before)return;
        const attempt=before||{owner:scope,mode,signature,key:crypto.randomUUID(),action,data:JSON.parse(JSON.stringify(data)),view:visited,inFlight:null};
        pendingByScope.set(key,attempt);
        if(after)localReceipt={attempt,after,view:viewVersion};
        retry.hidden=true;refreshPending.hidden=false;
        statusText('처리 중…');
        const inFlight=attempt.inFlight=Promise.resolve().then(async()=>{
          let outcome;
          try{
            if(pendingByScope.get(key)!==attempt||scopeOwner()!==attempt.owner)throw Error('STALE');
            const result=checkResponse(await client.rpc(rpc,{p_action:attempt.action,p_data:attempt.data,p_request:attempt.key}));
            outcome={type:'confirmed',result};
          }catch(error){
            outcome={type:(errors[error?.message]||/^(22|23|42)[A-Z0-9]{3}$/.test(error?.code||''))?'rejected':'unknown',error};
          }
          if(pendingByScope.get(key)===attempt&&outcome.type!=='unknown')pendingByScope.delete(key);
          attempt.inFlight=null;
          return outcome;
        });
        const outcome=await inFlight;
        if(!live())return;
        if(outcome.type==='unknown')return syncPendingControls();
        retry.hidden=true;refreshPending.hidden=false;
        if(outcome.type==='rejected'){
            const e=outcome.error;
            if(visited==='settlement'&&['POINTS_BAD_PERIOD','POINTS_REVIEW_REQUIRED','POINTS_PAYOUT_NOT_READY','POINTS_BATCH_NOT_CANCELLABLE','POINTS_SETTLEMENT_CHANGED','POINTS_SETTLEMENT_CYCLE_CHANGED','POINTS_SETTLEMENT_CYCLE_LOCKED','POINTS_CYCLE_UNEXPECTED_SCHEDULE','POINTS_PAYOUT_WORKFLOW_NOT_ACTIVE','POINTS_PAYOUT_APPROVAL_REQUIRED'].includes(e?.message)){
              await refreshSettlement?.();
              if(!live())return;
            }
            statusText(renderedError(e),'danger');
            return;
        }
        if(after)await after(outcome.result);
        else if(before)await refreshActiveView?.();
        if(live())statusText(typeof message==='function'?message(outcome.result):message,'success');
      } finally {if(current(v)){busy=false;if(refreshPending)refreshPending.hidden=!pendingByScope.get(key);}}
    }
    const label=code=>code==='yongin_direct'?'직접 입력':rates.get(code)?.label||(code==='referral'?'신규 가입 소개':'활동');
    function directCreditForm(){
      const on=input('date',{min:meta.starts_on,max:meta.today});on.value=meta.today;
      const amount=input('number',{min:'1',max:'10000000',step:'1',inputmode:'numeric'});
      const evidence=el('textarea',null,'form-control form-control-sm',{rows:'2',maxlength:'600',
        placeholder:'활동을 확인할 수 있는 설명 또는 링크'});
      const controls=el('div');
      controls.append(field('활동일',on),field('포인트',amount),field('활동 증빙',evidence));
      return {controls,data:()=>({code:'yongin_direct',on:on.value,points:amount.value,evidence:evidence.value.trim()}),
        clear:()=>{amount.value='';evidence.value='';}};
    }
    function activityForm(initial, officeToday=false){
      const code=select([...rates.values()].map(r=>[r.code,r.label]));
      if(initial==='office'&&rates.has('office'))code.value='office';
      const on=input('date',{min:meta.starts_on,max:meta.today});on.value=meta.today;
      const date=field('활동일',on);
      const evidence=el('textarea',null,'form-control form-control-sm',{rows:'2',maxlength:'600',placeholder:'활동을 확인할 수 있는 설명 또는 링크'});
      const applicant=input('text',{maxlength:'100',autocomplete:'off'});
      const ref=field('가입 승인된 조합원의 번호',applicant);
      const reference=input('text',{maxlength:'100',autocomplete:'off'}), solar=field('공사 완료 문서번호',reference);
      const rate=el('p',null,'small fw-semibold mb-2');
      const controls=el('div');controls.append(field('활동',code),rate,date,ref,solar,field('활동 증빙',evidence));
      const sync=()=>{
        const v=code.value;
        rate.textContent='배점 '+point(rates.get(v)?.points||0);
        ref.hidden=v!=='referral';date.hidden=v==='referral'||(officeToday&&v==='office');on.disabled=date.hidden;solar.hidden=v!=='solar';
        evidence.placeholder=v==='sns'?'SNS 게시물의 HTTPS 링크':v==='solar'?'공사 완료를 확인할 수 있는 설명 또는 링크':'활동을 확인할 수 있는 설명 또는 링크';
      };
      code.addEventListener('change',sync);sync();
      return {controls,code,sync, data:()=>({code:code.value,...(code.value==='referral'?{applicant_number:applicant.value.trim()}:{on:officeToday&&code.value==='office'?meta.today:on.value}),
        ...(code.value==='solar'?{reference:reference.value.trim()}:{}),evidence:evidence.value.trim()}),clear:()=>{evidence.value='';applicant.value='';reference.value='';}};
    }
    function historyLine(row,who='',onDeduction=null){
      const block=el('div');
      block.append(el('div',[row.activity_on,who,label(row.code),'적립 '+point(row.points)].filter(Boolean).join(' · '),'fw-semibold'));
      const deductions=Array.isArray(row.deductions)?row.deductions:[];
      for(const d of deductions){
        const entry=el('div',null,'text-muted');
        entry.append(el('div',[d.effective_on,'차감','−'+point(d.points)].join(' · ')));
        if(admin&&d.reason)entry.append(el('div','차감 사유: '+d.reason,'text-break'));
        if(d.cancellation){
          entry.append(el('div',[d.cancellation.effective_on,'차감 취소','+'+point(d.points)].join(' · '),'text-muted'));
          if(admin&&d.cancellation.reason)
            entry.append(el('div','취소 사유: '+d.cancellation.reason,'text-break'));
        }else if(d.can_cancel===true)onDeduction?.(entry,d);
        block.append(entry);
      }
      const closeLabel={paid:'지급',expired:'소멸',deducted:'차감'}[row.kind];
      if(closeLabel&&(row.kind!=='deducted'||!deductions.length)){
        const closedPoints=row.kind==='deducted'?row.points:row.remaining_points??row.points;
        block.append(el('div',[row.effective_on,closeLabel,'−'+point(closedPoints)].join(' · '),'text-muted'));
      }
      if(admin&&row.kind==='deducted'&&!deductions.length&&row.deduction_reason)
        block.append(el('div','차감 사유: '+row.deduction_reason,'text-muted text-break'));
      return block;
    }
    function memberUi(content){
      const stats=el('p',null,'fw-semibold'), application=el('div'), history=el('div'), apps=el('div');
      content.append(stats,application,el('h3','내 신청','h6 mt-4'),apps,el('h3','적립·차감·지급·소멸 내역','h6 mt-4'),history);
      async function refresh(){
        await readBox(()=>request('mine'),d=>{
          stats.textContent='미지급 포인트 '+point(d.balance);
          application.hidden=!d.can_submit||!rates.size;
          summaryList(history,d.history,row=>historyLine(row));
          summaryList(apps,d.applications,row=>{
            const box=el('div');box.append(el('div',[row.activity_on,label(row.code),point(row.points),states[row.state]].join(' · '),'fw-semibold'));
            if(row.decision)box.append(el('p',row.decision,'mt-1 mb-2 text-break'));
            if(row.state==='rejected'&&d.can_submit){
              const details=el('details',null,'mt-2'), proof=el('textarea',null,'form-control form-control-sm mb-2',{maxlength:'600',rows:'2','aria-label':'보완 증빙'});
              details.append(el('summary','증빙 보완 후 재검토 요청'),proof,
                button('재검토 요청',()=>write('resubmit',{id:row.id,evidence:proof.value.trim()},'재검토를 요청했어요.',refresh)));
              box.append(details);
            }
            return box;
          });
        });
      }
      refreshActiveView=refresh;
      if(rates.size){
        const form=activityForm(initialActivity,!yongin);
        if(initialActivity==='office'&&rates.has('office'))
          application.append(el('p','사무실 방문은 한국시간 기준 하루 한 번 신청할 수 있어요. 담당자가 방문을 확인하고 승인하면 적립됩니다.','small text-muted'));
        application.append(form.controls,button('포인트 신청',()=>{
          const d=form.data();if(!d.evidence)return statusText('활동 증빙을 입력해 주세요.','danger');
          void write('apply',d,'신청했어요. 승인되면 적립됩니다.',async()=>{form.clear();await refresh();});
        },'btn btn-primary btn-sm'));
      }
      application.hidden=true;void refresh();
    }
    function creditUi(box){
      const direct=yongin&&meta.direct_entry===true;
      const form=direct?directCreditForm():activityForm();
      const search=input('search',{maxlength:'80',placeholder:'이름 또는 조합원번호','aria-label':'적립 대상 조합원 검색'});
      const result=el('div'), selectedBar=el('div',null,'mb-3'), recent=el('div'), members=new Map();
      let searchSequence=0;
      function selectedMembers(){
        selectedBar.replaceChildren();
        if(!members.size){selectedBar.append(el('span','선택한 조합원이 없어요.','text-muted small'));return;}
        selectedBar.append(el('div',num(members.size)+'명 선택','small fw-semibold mb-1'));
        const row=el('div',null,'d-flex flex-wrap gap-2');
        members.forEach((p,id)=>row.append(button(person(p)+' ×',()=>{members.delete(id);selectedMembers();})));
        selectedBar.append(row);
      }
      const find=()=>{
        const term=search.value.trim(), ticket=++searchSequence;
        result.replaceChildren();
        if(term.length<2)return statusText('이름 두 글자 이상 또는 조합원번호를 입력해 주세요.','danger');
        statusText('');
        void readBox(()=>request('members',{term}),d=>{
          if(ticket!==searchSequence||!result.isConnected)return;
          summaryList(result,d.rows,m=>button(person(m),()=>{if(members.size<300){members.set(m.id,m);selectedMembers();}},
            'btn btn-sm btn-outline-primary'));
        },()=>ticket===searchSequence&&result.isConnected);
      };
      search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();find();}});
      search.addEventListener('input',()=>{++searchSequence;result.replaceChildren();});
      box.append(el('h3','직접 적립','h6'),form.controls,group(search,button('조합원 검색',find)),result,selectedBar);
      selectedMembers();
      const recentSearch=input('search',{maxlength:'80',placeholder:'이름 또는 조합원번호','aria-label':'적립 기록 검색'});
      let recentTerm='',recentCursor=null,recentSeq=0,edit=null;
      const getOlder=button('이전 내역 더 보기',()=>readRecent(true));getOlder.hidden=true;
      function closeEdit(restore=false){
        if(!edit)return;
        const {controls,trigger}=edit;edit=null;
        trigger.setAttribute('aria-expanded','false');controls.remove();
        if(restore&&trigger.isConnected)trigger.focus();
      }
      function historyItem(row){
        const item=el('li',null,'list-group-item small');
        if(row.referral_review){
          const note=row.referral_review==='approval'?'가입 승인 취소':'최초 출자금 납입 기준 미충족';
          item.append(el('div','정정 필요 · '+note,'text-danger fw-semibold mb-1'));
        }
        item.append(historyLine(row,person(row),(entry,record)=>{
          const trigger=button('차감 취소',()=>{
            if(busy||!item.isConnected)return;
            if(edit?.trigger===trigger){closeEdit(true);return;}
            closeEdit();
            const controls=el('div',null,'border rounded p-2 mt-2');
            const reason=el('textarea',null,'form-control form-control-sm',{rows:'2',maxlength:'400',required:''});
            const save=button('취소 처리',()=>{
              if(busy)return;
              const why=reason.value.trim();
              if(!why){statusText(errors.POINTS_DEDUCTION_CANCEL_REASON_REQUIRED,'danger');reason.focus();return;}
              ++recentSeq;getOlder.disabled=false;
              void write('cancel_deduction',{deduction_id:record.id,reason:why},'차감을 취소했어요.',d=>{
                if(!item.isConnected)return;
                closeEdit();
                const deductions=(row.deductions||[]).map(x=>x.id===d.deduction_id
                  ?{...x,can_cancel:false,cancellation:{effective_on:d.effective_on,reason:why}}:x);
                item.replaceWith(historyItem({...row,deductions,remaining_points:d.remaining_points,
                  kind:null,effective_on:null,can_deduct:d.remaining_points>0}));
              },person(row)+'의 이 차감 건을 취소해 '+point(record.points)+'를 돌려놓을까요?');
            },'btn btn-primary btn-sm');
            controls.append(field('취소 사유',reason),group(save,button('닫기',()=>{if(!busy)closeEdit(true);})));
            edit={controls,trigger};entry.append(controls);
            trigger.setAttribute('aria-expanded','true');reason.focus();
          },'btn btn-outline-secondary btn-sm mt-2 mb-1');
          trigger.setAttribute('aria-expanded','false');entry.append(trigger);
        }));
        const remaining=Number(row.remaining_points??row.points);
        if(row.can_deduct===true&&!row.kind&&Number.isSafeInteger(remaining)&&remaining>0){
          if(remaining<Number(row.points))item.append(el('div','남은 포인트 '+point(remaining),'fw-semibold'));
          const trigger=button('차감',()=>{
            if(busy||!item.isConnected)return;
            if(edit?.trigger===trigger){closeEdit(true);return;}
            closeEdit();
            const controls=el('div',null,'border rounded p-2 mt-2');
            const amount=input('number',{min:'1',max:String(remaining),step:'1',inputmode:'numeric',required:''});
            const reason=el('textarea',null,'form-control form-control-sm',{rows:'2',maxlength:'400',required:''});
            const deduct=button('차감하기',()=>{
              if(busy)return;
              const entered=amount.value, points=Number(entered);
              if(!/^[1-9]\d*$/.test(entered)||!Number.isSafeInteger(points)){
                statusText(errors.POINTS_DEDUCTION_AMOUNT_REQUIRED,'danger');amount.focus();return;
              }
              if(points>remaining){
                statusText(errors.POINTS_DEDUCTION_EXCEEDS_BALANCE,'danger');amount.focus();return;
              }
              const why=reason.value.trim();
              if(!why){statusText(errors.POINTS_DEDUCTION_REASON_REQUIRED,'danger');reason.focus();return;}
              ++recentSeq;getOlder.disabled=false;
              void write('deduct_credit',{credit_id:row.id,points,expected_remaining:remaining,reason:why},'포인트를 차감했어요.',d=>{
                if(!item.isConnected)return;
                closeEdit();
                const deductions=[...(row.deductions||[]).filter(x=>x.id!==d.deduction_id),
                  {id:d.deduction_id,points:d.points,effective_on:d.effective_on,reason:why,can_cancel:true}];
                item.replaceWith(historyItem({...row,deductions,remaining_points:d.remaining_points,
                  kind:d.kind==='deducted'?'deducted':null,effective_on:d.effective_on,can_deduct:d.remaining_points>0}));
              },person(row)+'의 이 적립 건에서 '+point(points)+'를 차감할까요?');
            },'btn btn-danger btn-sm');
            controls.append(el('p','차감 가능 '+point(remaining),'small mb-2'),
              field('차감 포인트',amount),field('차감 사유',reason),group(deduct,button('취소',()=>{if(!busy)closeEdit(true);})));
            edit={controls,trigger};item.append(controls);
            trigger.setAttribute('aria-expanded','true');amount.focus();
          },'btn btn-outline-danger btn-sm mt-2');
          trigger.setAttribute('aria-expanded','false');item.append(trigger);
        }
        return item;
      }
      function readRecent(older=false,afterWrite=false){
        if((busy&&!afterWrite)||!recent.isConnected||older&&!recentCursor)return;
        const term=older?recentTerm:recentSearch.value.trim();
        if(term&&term.length<2)return statusText(errors.POINTS_SEARCH_REQUIRED,'danger');
        const ticket=++recentSeq;
        getOlder.disabled=true;statusText('');
        const data={...(term?{term}:{}),...(older?recentCursor:{})};
        return readBox(()=>request('recent',data),d=>{
          if(ticket!==recentSeq||!recent.isConnected)return;
          const rows=d.rows||[];
          const last=rows.at(-1);
          recentTerm=term;recentCursor=d.has_more&&last?{before_at:last.created_at,before_id:last.id}:null;
          getOlder.hidden=!recentCursor;
          let list=older?recent.querySelector('ul'):null;
          if(!list){
            closeEdit();recent.replaceChildren();
            if(!rows.length){recent.append(el('p','표시할 내역이 없어요.','text-muted small mb-0'));return;}
            list=el('ul',null,'list-group');recent.append(list);
          }
          list.append(...rows.map(historyItem));
        },()=>ticket===recentSeq&&recent.isConnected).finally(()=>{if(ticket===recentSeq&&recent.isConnected)getOlder.disabled=false;});
      }
      refreshActiveView=()=>readRecent(false,true);
      recentSearch.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();readRecent();}});
      box.append(button('선택한 조합원 적립',()=>{
        const d=form.data(), ids=[...members.keys()].sort();
        if(!ids.length)return statusText('적립할 조합원을 선택해 주세요.','danger');
        if(direct&&(!/^[1-9]\d{0,7}$/.test(d.points)||Number(d.points)>10000000))
          return statusText('포인트를 1 이상 10,000,000 이하의 정수로 입력해 주세요.','danger');
        if(!d.evidence)return statusText('활동 증빙을 입력해 주세요.','danger');
        const solar=d.code==='solar';
        const caption=solar?'공사 완료 증빙을 확인했나요? ':'';
        void write('credit',{...d,ids,...(solar?{completed:true}:{})},r=>num(r.count)+'명에게 적립했어요.',
          ()=>{members.clear();selectedMembers();form.clear();result.replaceChildren();search.value='';},
          caption+num(ids.length)+'명에게 각각 '+point(direct?d.points:rates.get(d.code)?.points||0)+'를 적립할까요?');
      },'btn btn-primary btn-sm'),el('hr'),
      el('h3','적립 기록','h6 mb-2'),group(recentSearch,button('조회',()=>readRecent())),recent,getOlder);
      getOlder.classList.add('mt-2');
    }
    function reviewUi(box){
      const state=select(['pending','review','rejected','approved'].map(s=>[s,states[s]]));
      const records=el('div'), reason=input('text',{maxlength:'400',placeholder:'반려 이유','aria-label':'반려 이유'});
      let chosen=new Set(), rows=[], ticket=0;
      function load(){
        const r=++ticket,s=state.value;
        chosen.clear();rows=[];records.replaceChildren();actions.hidden=true;
        return readBox(()=>request('queue',{state:s}),d=>{
          if(ticket!==r||!records.isConnected)return;
          rows=d.rows;
          const detail=row=>{
            const c=el('div');
            c.append(el('div',[person(row),row.activity_on,label(row.code),point(row.points)].join(' · '),'fw-semibold'),proofView(row.evidence));
            if(row.decision)c.append(el('p',row.decision,'text-muted mt-1 mb-0 text-break'));
            return c;
          };
          if(s==='pending'||s==='review')chosen=checklist(records,rows,detail);else summaryList(records,rows,detail);
          actions.hidden=!(rows.length&&(s==='pending'||s==='review'));
        },()=>ticket===r&&records.isConnected);
      }
      const actions=group(reason,button('선택 승인',()=>{
        const ids=[...chosen].sort();
        if(!ids.length)return statusText('승인할 신청을 선택해 주세요.','danger');
        const solar=rows.some(r=>chosen.has(r.id)&&r.code==='solar');
        const q=(solar?'선택한 공사의 완료 증빙을 확인했나요? ':'')+num(ids.length)+'건을 승인하고 적립할까요?';
        void write('approve',{ids,...(solar?{completed:true}:{})},r=>num(r.count)+'건을 승인하고 적립했어요.',load,q);
      },'btn btn-primary btn-sm'),button('선택 반려',()=>{
        const ids=[...chosen].sort(), note=reason.value.trim();
        if(!ids.length||!note)return statusText('반려할 신청과 이유를 입력해 주세요.','danger');
        void write('reject',{ids,reason:note},r=>num(r.count)+'건을 반려했어요.',async()=>{reason.value='';await load();},num(ids.length)+'건을 반려할까요?');
      }));
      refreshActiveView=load;
      state.addEventListener('change',load);
      box.append(el('h3','신청 검토','h6'),group(field('상태',state)),records,actions);void load();
    }
    function settlementUi(box){
      const generation=viewCurrent(version,viewVersion,box);
      const fingerprint=m=>JSON.stringify([m.settlement_cycle,m.settlement_cycle_from,m.pending_settlement_cycle,
        m.pending_settlement_cycle_from,m.monthly_rollout_status,m.cycle_change_locked,
        m.monthly_activation_recovery_required,m.settlement_cycles,m.uses_full_payout_workflow,m.payout_workflow_mode]);
      const samePeriod=(a,b)=>!!a&&!!b&&a.cycle===b.cycle&&a.period_start===b.period_start;
      const changedPeriodMessage='정산 주기나 적용 구간이 바뀌었어요. 선택한 기간을 다시 확인해 주세요.';
      let ticket=0, clear=()=>{}, loadActive=null, readSelection=()=>null, periodMessage=()=>{};
      async function sync(){
        if(!generation())return;
        const selection=readSelection();
        clear();
        const id=ticket;
        try{const next=await request('overview');if(generation()&&id===ticket){meta=next;render(selection);}}
        catch(e){if(generation()&&id===ticket&&e?.message!=='STALE')statusText(renderedError(e),'danger');}
      }
      refreshSettlement=sync;
      function render(savedSelection=readSelection()){
        const wasQuery=box.contains(doc.activeElement)&&doc.activeElement?.hasAttribute('data-points-period-query');
        clear();box.replaceChildren();
        const settings=el('div'), period=el('div'), result=el('div'), paid=el('div');
        const batches=el('div'), full=meta.uses_full_payout_workflow===true;
        const total=el('p',null,'fw-semibold'), buttonSet=el('div');
        const feedback=kind=>el('p',null,'small text-muted mb-2',{role:'status','data-points-read':kind});
        const periodStatus=feedback('period'), unpaidStatus=feedback('unpaid'), paidStatus=feedback('paid');
        periodMessage=(message,tone='muted')=>showStatus(periodStatus,message,tone);
        function showStatus(node,message,tone='muted'){
          node.textContent=message;node.hidden=!message;
          node.classList.toggle('text-muted',tone==='muted');node.classList.toggle('text-danger',tone==='danger');
        }
        const paidOn=input('date',{max:meta.today,'aria-label':'실제 지급일'});
        paidOn.value=meta.today;
        let quote=null,selected=new Set(),readPeriod=()=>null,readController=null,queryControl=null;
        let refreshPaid=null;
        clear=()=>{
          refreshPaid=null;
          ++ticket;readController?.abort();readController=null;
          quote=null;selected.clear();total.textContent='';buttonSet.hidden=true;result.replaceChildren();paid.replaceChildren();
          for(const node of [periodStatus,unpaidStatus,paidStatus])showStatus(node,'');
        };
        const active=meta.settlement_cycle;
        const history=(meta.settlement_cycles||[]).filter(s=>s.effective_from<=meta.today);
        const selectedSegment=history.find(s=>s.effective_from===savedSelection?.from&&s.cycle===savedSelection?.cycle);
        const preservedSegment=savedSelection&&history.find(s=>s.cycle===savedSelection.cycle&&s.effective_from<=savedSelection.start
          && !(meta.settlement_cycles||[]).some(later=>later.effective_from>s.effective_from&&later.effective_from<=savedSelection.start));
        const segment=select(history.map(s=>[s.effective_from,s.effective_from+' · '+cycles[s.cycle]]));
        segment.value=(preservedSegment||selectedSegment)?.effective_from||meta.settlement_cycle_from||'';
        function periodFields(keep){
          clear();
          const chosen=history.find(s=>s.effective_from===segment.value)||{cycle:active,effective_from:meta.settlement_cycle_from};
          if(!chosen.cycle||!chosen.effective_from){period.replaceChildren();readPeriod=readSelection=()=>null;return;}
          const end=(meta.settlement_cycles||[]).find(s=>s.effective_from>chosen.effective_from)?.effective_from;
          const currentMonth=meta.today.slice(0,7)+'-01';
          const m=new Date((end&&end<=currentMonth?end:currentMonth)+'T00:00:00Z');
          m.setUTCDate(0);
          if(chosen.cycle==='semiannual'&&(!end||end>currentMonth)&&Number(meta.today.slice(5,7))<7){
            m.setUTCFullYear(Number(meta.today.slice(0,4))-1,11,1);
          }else if(chosen.cycle==='yearly'&&(!end||end>currentMonth)){
            m.setUTCFullYear(Number(meta.today.slice(0,4))-1,11,1);
          }
          if(m.toISOString().slice(0,10)<chosen.effective_from)m.setTime(new Date(chosen.effective_from+'T00:00:00Z').getTime());
          const y=m.getUTCFullYear(), part=String(m.getUTCMonth()+1).padStart(2,'0');
          const year=input('number',{min:chosen.effective_from.slice(0,4),max:String(y),'aria-label':'정산 연도'});
          year.value=String(y);
          const months=chosen.cycle==='monthly'?Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),(i+1)+'월'])
            :chosen.cycle==='semiannual'?[['01','상반기'],['07','하반기']]:[];
          const month=select(months);
          month.value=chosen.cycle==='monthly'?part:(part<'07'?'01':'07');
          if(keep){
            year.value=keep.year;
            if(months.some(([value])=>value===keep.month))month.value=keep.month;
          }
          const start=()=>year.value+'-'+(chosen.cycle==='yearly'?'01':month.value)+'-01';
          readSelection=()=>({cycle:chosen.cycle,from:chosen.effective_from,start:start(),year:year.value,month:month.value});
          readPeriod=()=>year.value&&year.checkValidity()&&start()>=chosen.effective_from&&(!end||start()<end)
            ?{cycle:chosen.cycle,period_start:start()}:null;
          month.addEventListener('change',clear);year.addEventListener('input',clear);
          queryControl=button('조회',()=>void load());queryControl.setAttribute('data-points-period-query','');
          period.replaceChildren(controlRow(...(history.length>1?[inlineField('적용 구간',segment)]:[]),
            inlineField('정산 연도',year),...(months.length?[inlineField(active==='monthly'&&chosen.cycle==='monthly'?'월':'기간',month)]:[]),
            queryControl));
        }
        segment.addEventListener('change',()=>periodFields());
        async function load({verifiedPeriod=null}={}){
          clear();
          const requested=readPeriod(), selection=readSelection();
          if(verifiedPeriod&&!samePeriod(verifiedPeriod,requested)){
            periodMessage(changedPeriodMessage,'danger');return;
          }
          if(!requested){periodMessage(errors.POINTS_BAD_PERIOD,'danger');return;}
          const id=ticket, controller=readController=new AbortController();
          const live=()=>generation()&&id===ticket&&!controller.signal.aborted;
          const before=fingerprint(meta);
          try{
            if(!verifiedPeriod){
              periodMessage('정산 기준을 확인하는 중…');
              const latest=await request('overview',{},controller.signal);
              if(!live())return;
              meta=latest;
              if(fingerprint(latest)!==before){
                render(selection);
                return await loadActive({verifiedPeriod:requested});
              }
            }
            periodMessage('');
            showStatus(unpaidStatus,'미지급 내역을 불러오는 중…');
            showStatus(paidStatus,'지급 완료 내역을 불러오는 중…');
            let summary=null, paidReady=false;
            const syncActions=()=>{
              // Preserve the old fail-closed contract: payment actions need both current responses.
              quote=paidReady&&summary ? summary : null;
              buttonSet.hidden=!quote?.due||!quote?.count;
            };
            let paidVersion=0;
            async function readSection(action,node,apply){
              const reading=action==='paid'?++paidVersion:null;
              const activeRead=()=>live()&&(reading===null||reading===paidVersion);
              try{
                const data=await request(action,requested,controller.signal);
                if(!activeRead())return;
                apply(data);showStatus(node,'');syncActions();
              }catch(e){if(activeRead()&&e?.message!=='STALE'){
                const label=action==='settlement'?'미지급':'지급 완료';
                showStatus(node,label+(e?.code==='ERP_READ_TIMEOUT'
                  ?' 내역 조회가 지연되고 있어요. 조회 버튼으로 다시 확인해 주세요.'
                  :' 내역을 불러오지 못했어요. 조회 버튼으로 다시 확인해 주세요.'),'danger');
              }}
            }
            refreshPaid=batch=>{
              if(!live()||(batch&&!samePeriod(batch,requested)))return;
              paidReady=false;paid.replaceChildren();syncActions();
              showStatus(paidStatus,'지급 완료 내역을 불러오는 중…');
              return readSection('paid',paidStatus,data=>{
                summaryList(paid,data.rows,row=>el('span',[row.effective_on,person(row),num(row.points)+'원',row.referral_review?'지급 완료 · 정정 필요':'지급 완료'].join(' · '),row.referral_review?'text-danger fw-semibold':''));
                paidReady=true;
              });
            };
            await Promise.all([
              readSection('settlement',unpaidStatus,data=>{
                paidOn.min=data.due_on;
                total.textContent=data.due?'미지급 '+num(data.count)+'명 · '+num(data.total)+'원':'지급 시작일 '+data.due_on;
                selected=checklist(result,data.rows,row=>el('span',person(row)+' · '+num(row.points)+'원','text-break'));
                summary=data;
              }),
              refreshPaid()
            ]);
          }catch(e){if(live()&&e?.message!=='STALE')periodMessage(renderedError(e),'danger');}
          finally{if(readController===controller)readController=null;}
        }
        const save=async next=>{
          if(!generation())return;
          // Use the settings the user saw; the write validates them again under the DB lock.
          const from=next===active?null:meta.next_effective_from?.[next];
          if(next!==active&&!from)return;
          await write('settlement_cycle',{cycle:next,expected_active_cycle:active,
            expected_pending_cycle:meta.pending_settlement_cycle||null,
            expected_pending_from:meta.pending_settlement_cycle_from||null,expected_effective_from:from},
            '정산 주기를 저장했어요.',finish,from
            ?from+'부터 정산 주기를 '+cycles[next]+'(으)로 적용할까요? 그 이전 기간의 미지급분과 지급 이력은 기존 기간에 그대로 남습니다.'
            :'예약된 정산 주기 변경을 취소하고 현재 주기('+cycles[active]+')를 유지할까요?');
        };
        const finish=async r=>{if(generation()){meta={...meta,...r};render();}};
        const choice=select(Object.entries(cycles));choice.value=meta.pending_settlement_cycle||active||'';
        const saveButton=button('주기 저장',()=>void save(choice.value));
        function canSave(){
          saveButton.disabled=meta.cycle_change_locked===true||!active
            ||choice.value===(meta.pending_settlement_cycle||active);
        }
        choice.disabled=meta.cycle_change_locked===true||!active;
        choice.addEventListener('change',canSave);canSave();
        settings.append(controlRow(inlineField('정산 주기',choice),saveButton));
        if(meta.pending_settlement_cycle)settings.append(el('p',meta.pending_settlement_cycle_from+'부터 '+cycles[meta.pending_settlement_cycle]+' 적용 예약','small text-muted'));
        if(meta.cycle_change_locked){
          if(meta.monthly_activation_recovery_required){
            const from=meta.next_effective_from?.monthly;
            const recover=(resolution,date,question)=>void write('resolve_monthly_activation',
              {resolution,expected_active_cycle:active,expected_effective_from:date},
              resolution==='cancel'?'월간 전환을 취소했어요.':'월간 적용을 예약했어요.',finish,question);
            settings.append(controlRow(...(from?[button(from+'부터 월간 적용 예약',()=>recover('schedule_monthly',from,from+'부터 월간 정산을 적용할까요?'))]:[]),
              button('월간 전환 취소(현재 반기 유지)',()=>recover('cancel',null,'월간 전환을 취소하고 현재 반기를 유지할까요?'))));
          }else settings.append(el('p','월간 정산 전환 준비 중에는 정산 주기를 바꿀 수 없어요.','small text-muted'));
        }
        const record=button('실제 지급 기록',()=>{
          const ids=[...selected].sort();
          if(!quote||!ids.length||!paidOn.value||!paidOn.checkValidity())return statusText('실제로 지급한 조합원과 날짜를 선택해 주세요.','danger');
          const amount=quote.rows.filter(row=>selected.has(row.id)).reduce((sum,row)=>sum+Number(row.points),0);
          void write('pay',{cycle:quote.cycle,period_start:quote.period_start,proof:quote.proof,ids,on:paidOn.value,confirmed:true},
            r=>num(r.count)+'명 · '+num(r.total)+'원 지급 완료를 기록했어요.',load,
            paidOn.value+'에 '+num(ids.length)+'명에게 '+num(amount)+'원을 실제로 지급했나요? 이 버튼은 송금하지 않고 기록만 남깁니다.');
        },'btn btn-primary btn-sm');
        if(full){
          const accounts=select([['','선택'],...(meta.expense_accounts||[]).map(a=>[a.item,a.item])]);
          accounts.value=meta.expense_account||'';
          buttonSet.append(controlRow(inlineField('비용 계정',accounts),button('정산 확정',()=>{
            const ids=[...selected].sort();if(!quote||!ids.length)return;
            if(!accounts.value)return statusText(errors.POINTS_EXPENSE_ACCOUNT_REQUIRED,'danger');
            const payload={cycle:quote.cycle,period_start:quote.period_start,proof:quote.proof,ids,expense_account:accounts.value};
            void write('create_settlement_batch',payload,'정산을 확정했어요.',async()=>{await Promise.all([load(),loadBatches()]);},
              num(ids.length)+'명의 포인트 정산을 확정할까요?');
          },'btn btn-primary btn-sm')));
        }else buttonSet.append(controlRow(inlineField('실제 지급일',paidOn),record));
        let batchFetch=0;
        async function loadBatches(){
          if(!full||!generation())return;
          const id=++batchFetch;
          const live=()=>generation()&&id===batchFetch&&batches.isConnected;
          const heading=el('h4','정산 진행·지급 현황','h6 mt-4');
          const batchStatus=feedback('batches');
          batches.replaceChildren(heading,batchStatus);
          showStatus(batchStatus,'정산 진행·지급 현황을 불러오는 중…');
          try{
            const data=await request('settlement_batches');
            if(!live())return;
            const used=new Set((data.used_bank_tx_refs||[]).map(String));
            batches.replaceChildren(heading);
            if(!data.rows?.length){batches.append(el('p','확정된 정산이 없어요.','small text-muted'));return;}
            for(const b of data.rows)batches.append(payoutCard(b,used,live));
          }catch(e){if(live()&&e?.message!=='STALE'){
            showStatus(batchStatus,renderedError(e),'danger');
            batches.replaceChildren(heading,batchStatus,button('다시 확인',()=>void loadBatches()));
          }}
        }
        function payoutCard(b,used,isCurrent){
          const card=el('div',null,'card p-3 mb-2');
          const heading=el('div',null,'d-flex flex-wrap gap-2 align-items-center mb-2');
          heading.append(el('strong',b.title),el('span',payoutStatuses[b.status]||b.status,'badge text-bg-light'));
          card.append(heading,el('p',num(b.member_count)+'명 · '+num(b.total_points)+'원'+(b.approval_id?' · 전자결재 #'+b.approval_id:''),'small mb-2'));
          const items=b.items||[];
          const flagged=items.filter(i=>i.referral_review);
          if(flagged.length){
            heading.append(el('span','정정 필요 '+num(flagged.length)+'명','badge text-bg-danger'));
            for(const i of flagged){
              const review=i.referral_review;
              const issue=[review.approval?'가입 승인 취소':'',review.deposit?'최초 출자금 납입 기준 미충족':''].filter(Boolean).join(' · ');
              card.append(el('p',[person(i),'추천 '+num(review.points)+'P',issue,i.status==='paid'?'지급 완료':'미지급'].join(' · '),'small text-danger text-break mb-2'));
            }
          }
          if(b.status==='confirmed'){
            card.append(group(button('지출결의 작성하기',()=>{if(isCurrent())approvalHost?.openPayoutDraft(b.id);},'btn btn-primary btn-sm'),
              button('확정 취소',()=>{if(isCurrent())void write('cancel_settlement_batch',{batch_id:b.id},'정산 확정을 취소했어요.',
                async()=>{await Promise.all([load(),loadBatches()]);},'이 정산 확정을 취소할까요?');})));
          }
          const ready=items.filter(x=>x.status==='ready'&&!x.referral_review);
          const manual=flagged.filter(x=>x.status==='ready');
          if(['payment_ready','partially_paid'].includes(b.status)&&(ready.length||manual.length)){
            const list=el('div'), matchLabel=el('div',null,'text-muted small mb-2'), idx=new Map();
            const actionDate=input('date',{min:b.min_paid_on,max:meta.today});actionDate.value=meta.today;
            let bankIds=new Map(), excelBusy=false;
            const sheet=async()=>{
              const xlsx=await approvalHost?.spreadsheet();
              if(!xlsx)throw Error('POINTS_SHEET_UNAVAILABLE');
              return xlsx;
            };
            const download=button('지급 명단 엑셀 다운로드',async()=>{
              if(!isCurrent()||excelBusy)return;excelBusy=true;
              try{
                const xlsx=await sheet();if(!isCurrent())return;
                const data=await request('settlement_payout_export',{batch_id:b.id});if(!isCurrent())return;
                if(!Array.isArray(data.rows)||!data.rows.length){
                  statusText('이체 명단에 포함할 대상이 없어요. 정산 내역을 다시 확인해 주세요.','danger');
                  return loadBatches();
                }
                const rows=[['배치ID','지급참조','조합원번호','성명','지급액','은행명','계좌번호','예금주','상태']];
                for(const item of data.rows||[])rows.push([b.id,b.payout_ref,item.number,item.name,item.points,item.bank_name,item.account_number,item.account_holder,''].map(excelSafe));
                const wb=xlsx.utils.book_new();
                xlsx.utils.book_append_sheet(wb,xlsx.utils.aoa_to_sheet(rows),'지급 명단');
                xlsx.writeFile(wb,'포인트-지급명단-'+b.period_start+'.xlsx');
                if(data.excluded_count)statusText('정정 필요 '+num(data.excluded_count)+'명을 제외한 '+num(data.rows.length)+'명 명단입니다.');
                if(data.excluded_count!==manual.length||data.rows.length!==ready.length)await loadBatches();
              }catch(e){if(isCurrent())statusText(renderedError(e),'danger');}finally{excelBusy=false;}
            });
            const upload=input('file',{accept:'.xlsx,.xls,.csv'});
            upload.addEventListener('change',async()=>{
              const file=upload.files?.[0];upload.value='';
              if(!file||!isCurrent()||excelBusy)return;
              bankIds.clear();matchLabel.textContent='';
              for(const check of idx.values())check.checked=false;
              if(file.size>8*1024*1024)return statusText('이체 결과 파일은 8MB 이하로 올려 주세요.','danger');
              excelBusy=true;
              try{
                const xlsx=await sheet(), bytes=await file.arrayBuffer();if(!isCurrent())return;
                const wb=xlsx.read(bytes,{type:'array',raw:true,sheetRows:4001});
                const ws=wb.Sheets[wb.SheetNames[0]];
                if(ws?.['!fullref']&&xlsx.utils.decode_range(ws['!fullref']).e.r>=4001)
                  return statusText('이체 결과는 한 파일에 4,000건까지 확인할 수 있어요.','danger');
                const rows=xlsx.utils.sheet_to_json(ws,{header:1,raw:true,defval:'',blankrows:false});
                const result=matchPayoutSheet(rows,b,used);bankIds=result.chosen;
                for(const [id,check] of idx)check.checked=bankIds.has(id);
                const n=result.count;
                matchLabel.textContent='자동 선택 '+bankIds.size+'건 · 대조 참고 '+n.ref+'건 · 다른 배치 '+n.other+'건 · 기반영/중복 거래 '+n.used+'건 · 실패/불일치 '+n.excluded+'건'
                  +(result.remaining?' · 다음 회차 '+result.remaining+'건':'');
              }catch(_){if(isCurrent())statusText('이체 결과 파일을 읽지 못했습니다.','danger');}finally{excelBusy=false;}
            });
            for(const row of ready){
              const check=el('input',null,'form-check-input m-0',{type:'checkbox'});
              idx.set(row.member_id,check);
              check.addEventListener('change',()=>{
                if(check.checked&&[...idx.values()].filter(c=>c.checked).length>300){
                  check.checked=false;statusText('한 번에 최대 300건까지 기록할 수 있어요.','danger');
                }
              });
              const label=el('label',null,'list-group-item d-flex gap-2 align-items-center small');
              label.append(check,el('span',person(row)+' · '+num(row.points)+'원','text-break'));
              list.append(label);
            }
            list.className='list-group mb-2';list.style.maxHeight='20rem';list.style.overflowY='auto';
            const all=button('모두 선택',()=>{
              const selected=[...idx.values()].filter(c=>c.checked).length;
              const toggle=selected<Math.min(300,idx.size);
              [...idx.values()].forEach((node,i)=>{node.checked=toggle&&i<300;});
            });
            const refreshPayout=()=>Promise.all([loadBatches(),refreshPaid?.(b)]);
            if(ready.length)card.append(controlRow(download,inlineField('이체 결과 엑셀로 일괄 선택',upload)),matchLabel,group(all),list);
            const controls=controlRow(inlineField('실제 지급일',actionDate));
            if(ready.length)controls.append(button('선택 일괄 지급 완료',()=>{
                if(!isCurrent()||excelBusy)return;
                const ids=[...idx].filter(([,c])=>c.checked).map(([id])=>id).sort();
                if(!ids.length||!actionDate.value||!actionDate.checkValidity())return statusText(errors.POINTS_RECORD_ACTUAL_PAYMENT,'danger');
                const bankRefs=Object.fromEntries(ids.filter(id=>bankIds.get(id)).map(id=>[id,bankIds.get(id)]));
                const amount=ready.filter(row=>ids.includes(row.member_id)).reduce((acc,row)=>acc+Number(row.points),0);
                void write('complete_settlement_payout',{batch_id:b.id,member_ids:ids,on:actionDate.value,confirmed:true,bank_tx_refs:bankRefs},
                  '지급 완료를 기록했어요.',refreshPayout,actionDate.value+'에 실제 이체한 '+num(ids.length)+'명 · '+num(amount)+'원을 지급 완료로 기록할까요?');
              },'btn btn-primary btn-sm'));
            card.append(controls);
            if(manual.length)card.append(el('p','정정 필요 건은 이체 명단과 일괄 선택에서 제외됩니다.','text-muted small mb-2'));
            for(const row of manual){
              const label=person(row)+' · '+num(row.points)+'원';
              const record=button('이미 이체한 건 기록',()=>{
                if(!isCurrent()||excelBusy)return;
                if(!actionDate.value||!actionDate.checkValidity())return statusText(errors.POINTS_RECORD_ACTUAL_PAYMENT,'danger');
                const on=actionDate.value;
                void write('complete_settlement_payout',{batch_id:b.id,member_ids:[row.member_id],on,confirmed:true,
                  review_confirmed:true,review_item_id:row.id,review_amount:row.points},
                  '지급 완료를 기록했어요.',refreshPayout,
                  on+'에 '+label+'을 실제로 이체했나요? 이 한 건만 지급 완료로 기록하고 정정 필요 표시는 유지합니다.');
              });
              record.setAttribute('aria-label',label+' 이미 이체한 건 기록');
              card.append(group(el('span',label,'small text-break'),record));
            }
          }
          if(b.accrual_journal_trans_id)card.append(el('p','미지급금 전표 · '+b.accrual_journal_trans_id,'small text-break mb-1'));
          for(const row of items.filter(i=>i.status==='paid'))
            card.append(el('div',[row.paid_on,person(row),num(row.points)+'원',row.payment_journal_trans_id].filter(Boolean).join(' · '),'small text-break'));
          return card;
        }
        buttonSet.hidden=true;
        box.append(el('h3','정산','h6'),el('p','현재 정산 주기: '+(active==='monthly'?'월간 (기본)':cycles[active]||'미설정'),'fw-semibold'),
          settings,period,periodStatus,total,unpaidStatus,result,buttonSet,batches,el('h4','지급 완료','h6 mt-4'),paidStatus,paid);
        periodFields(savedSelection);
        if(wasQuery)queryControl?.focus({preventScroll:true});
        loadActive=load;
        refreshActiveView=()=>Promise.all([load(),loadBatches()]);
        void loadBatches();
      }
      render();
    }
    function ratesUi(box){
      const code=select([...rates.values()].map(r=>[r.code,r.label])), n=input('number',{min:'1',max:'10000000',step:'1'});
      const update=()=>{n.value=String(rates.get(code.value).points);};update();code.addEventListener('change',update);
      box.append(el('h3','활동 배점','h6'),el('p','배점 변경은 이전 신청·적립에 소급하지 않습니다.','small text-muted'),field('활동',code),field('새 배점',n),
        button('배점 저장',()=>{
          const key=code.value,value=n.value;
          void write('rate',{code:key,points:value},'배점을 저장했어요.',r=>{rates.get(key).points=r.points;update();},
            label(key)+' 배점을 '+point(value)+'로 변경할까요?');
        },'btn btn-primary btn-sm'));
    }
    function officeQrUi(box){
      const qr=el('div');
      const link=el('a','사무실 방문 신청 페이지',null,{href:officeLink,target:'_blank',rel:'noopener noreferrer'});
      const loading=el('p','QR을 불러오는 중…','small text-muted',{role:'status'});
      box.append(el('h3','사무실 방문 QR','h6'),
        el('p','방문자는 본인 포털에서 한국시간 기준 하루 한 번 신청할 수 있어요. 담당자가 승인하면 적립됩니다.','small text-muted'),
        link,qr,loading);
      const live=viewCurrent(version,viewVersion,box);
      void (async()=>{
        try{
          const QRCode=await root.AdminMemberAssets.ensurePointsQr();
          if(!live()||!qr.isConnected)return;
          new QRCode(qr,{text:officeLink,width:180,height:180,correctLevel:QRCode.CorrectLevel.M});
          qr.setAttribute('aria-label','사무실 방문 신청 QR');
          qr.className='my-3 p-4 bg-white d-table';
          loading.remove();
        }catch(_){
          if(live()&&qr.isConnected)loading.textContent='QR을 불러오지 못했어요. 위 신청 주소는 사용할 수 있어요.';
        }
      })();
    }
    function adminUi(content){
      const tabs=el('div',null,'d-flex flex-wrap gap-2 mb-3',{role:'group','aria-label':'포인트 업무'});
      const body=el('div'), choices=[];
      if(meta?.active){
        choices.push(['credit','직접 적립',creditUi]);
        if(rates.size)choices.push(['review','신청 검토',reviewUi]);
        choices.push(['settlement','정산',settlementUi]);
        if(rates.size&&!yongin)choices.push(['rates','활동 배점',ratesUi]);
        if(rates.has('office'))choices.push(['office','사무실 방문 QR',officeQrUi]);
      }
      if(referralHost?.canUse())choices.push(['referrals','추천인 관리',box=>referralHost.mount(box)]);
      const nodes=new Map();
      const open=(id,builder)=>{
        if(busy||visited===id)return;
        cleanupActiveView();
        const pane=activePane=el('div');
        visited=id;statusText('');body.replaceChildren(pane);
        nodes.forEach((node,key)=>node.setAttribute('aria-pressed',String(key===id)));builder(pane);
        syncPendingControls();
      };
      for(const [id,title,builder] of choices){const b=button(title,()=>open(id,builder));nodes.set(id,b);tabs.append(b);}
      content.append(tabs,body);
      showAdminView=id=>{const choice=choices.find(c=>c[0]===id)||choices[0];if(choice)open(choice[0],choice[2]);};
      showAdminView(desiredView);
    }
    async function enter({initialView=''}={}){
      const key=owner();
      if(!key||key!==scopeOwner()){leave();return;}
      if(active&&scope===key){
        if(admin&&initialView){desiredView=initialView;showAdminView?.(initialView);}
        return;
      }
      leave();
      desiredView=initialView;
      scope=key;active=true;
      const v=version;
      panel.replaceChildren();
      status=el('p',null,'small my-2',{role:'status','aria-live':'polite'});
      const content=el('div');
      retry=button('이전 요청 확인',()=>{
        const p=pendingByScope.get(keyFor());
        if(!p)return;
        const after=localReceipt?.attempt===p&&localReceipt.view===viewVersion?localReceipt.after:null;
        void write(p.action,p.data,'이전 요청의 처리가 확인됐어요.',after,'이전 요청을 같은 내용으로 확인할까요?');
      });
      refreshPending=button('처리 내역 새로고침',async()=>{
        const live=viewCurrent();
        if(!live()||!refreshActiveView||refreshPending.disabled)return;
        const control=refreshPending;control.disabled=true;
        try{await refreshActiveView();if(live())syncPendingControls();}
        finally{if(control.isConnected)control.disabled=false;}
      });
      retry.hidden=refreshPending.hidden=true;
      panel.append(status,retry,refreshPending,content);statusText('포인트를 불러오는 중…');
      const pending=pendingByScope.get(keyFor());
      syncPendingControls();
      observePending(pending,()=>current(v));
      try{
        meta=await request('overview');
        if(!current(v))return;
        rates=new Map(meta.rates.map(r=>[r.code,r]));
        statusText('');
        if(!meta.active){
          const note=meta.policy_ready===false
            ? '개업일 '+meta.starts_on+' · 이 조합의 활동 배점이 아직 정해지지 않았어요.'
            : meta.starts_on?'포인트 운영 시작 예정일: '+meta.starts_on:'포인트 운영 시작일이 아직 확정되지 않았어요.';
          content.append(el('p',note,'text-muted small'));
          if(admin&&referralHost?.canUse())adminUi(content);
          return;
        }
        admin?adminUi(content):memberUi(content);
        syncPendingControls();
      }catch(e){
        if(current(v)){
          cleanupActiveView();
          if(admin&&referralHost?.canUse())adminUi(content);
          statusText(renderedError(e),'danger');
          content.append(button('다시 불러오기',()=>{const initialView=visited||desiredView;leave();void enter({initialView});}));
        }
      }
    }
    return Object.freeze({enter,leave});
  }
  root.HwaseongActivityPoints=Object.freeze({version:'9.0.4',mount,clearPendingForOtherOwners});
})(window);
