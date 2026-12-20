// Loaded only when an HR administrator opens this employee's settlement.
window.EmployeeRetirement=(()=>{
 'use strict';
 const labels={regular:'일반 퇴직금',db:'DB형',dc:'DC형'};
 const routes={'':'지급 방식 선택',direct:'직접 지급',irp:'IRP 과세이연',pension:'연금기관 납입'};
 const money=n=>Number(n).toLocaleString('ko-KR',{maximumFractionDigits:2})+'원';
 const messages={
   RETIRE_METHOD:'퇴직금 지급 방식과 연금기관 납입분을 확인하세요.',
   RETIRE_TAX:'실제 원천징수 세액 합계는 지급 대상액보다 작아야 합니다.',
   RETIRE_PERIOD:'적용기간·제외일과 계속근로 1년 충족 여부를 확인하세요.',
   RETIRE_EXCLUDED:'평균임금 산정기간과 제외일을 확인하세요.',
   RETIRE_ELIGIBILITY:'계속근로 1년과 4주 평균 주 소정근로시간 15시간 이상인지 확인하세요.',
   RETIRE_WAGE:'3개월 임금과 1일 통상임금을 확인하세요.',
   RETIRE_DB_AMOUNT:'금융기관 지급액이 급여액을 넘습니다. 규약상 급여액과 지급액을 확인하세요.',
   RETIRE_DC_AMOUNT:'DC형 대상 임금총액 또는 규약상 부담금을 확인하세요.',
   RETIRE_HIRE:'직원 정보의 입사일을 먼저 확인하세요.',
   RETIRE_LINKED:'이미 결재에 연결되었습니다. 결재 상태를 확인하세요.',
   RETIRE_CHANGED:'직원 정보·급여 또는 저장본이 변경되었습니다. 최신 자료를 다시 불러와 주세요.'
 };
 function mount(root,{rpc,current,checkpoint,emp,confirmAction}){
   const el=(tag,parent,txt='',css='')=>{
     const n=document.createElement(tag);n.className=css;n.textContent=txt;parent.append(n);return n;
   };
   const button=(parent,txt,action,css='btn-outline-primary')=>{
     const n=el('button',parent,txt,'btn '+css); n.type='button';n.onclick=action;return n;
   };
   let state,busy=false,disposed=false,pending=null,ctl;
   const active=()=>!disposed&&current();
   const read=(v=null)=>rpc('erp_retirement_read',{p_employee:emp,p_input:v},ctl.signal);
   const inputMap={};
   root.replaceChildren();
   const form=el('fieldset',root,'','border-0 m-0 p-0');
   const summary=el('div',root,'','my-2');summary.setAttribute('aria-live','polite');
   const actions=el('div',root,'','d-flex flex-wrap gap-2');
   const msg=el('div',root,'','mt-2 text-break');msg.setAttribute('role','status');
   function line(parent,text,bold=false){return el('div',parent,text,bold?'fw-bold':'');}
   function fields(parent){return el('div',parent,'','row g-2 mb-2');}
   function field(group,key,title,value='',type='money'){
     const wrap=el('label',group,title,'col-12 col-md-6 fw-semibold');
     const n=el(type==='select'?'select':'input',wrap,'',type==='select'?'form-select mt-1':'form-control mt-1');
     n.dataset.retire=key;
     if(type==='select'){
       for(const [id,t] of Object.entries(key==='method'?routes:key==='gap_pension'?{no:'퇴직금과 함께 지급',yes:'연금기관에 납입'}:labels))n.append(new Option(t,id));
     }else if(type==='money'){
       n.type='text';n.setAttribute('data-number-group','won');n.inputMode='numeric';n.placeholder='원';
     }else{
       n.type=type;
       if(type==='number'){n.min='0';n.step=key==='hours'?'0.01':'1';}
     }
     n.value=type==='money'&&value!=null?ERPNumberInput.format(value):value??'';
     inputMap[key]=n;
     return n;
   }
   function drawResult(r){
     summary.replaceChildren();if(!r)return;
     const card=el('div',summary,'','border rounded-3 p-3 bg-body-tertiary');
     if(r.daily!=null)line(card,'1일 평균임금 '+money(r.avg)+' · 적용 '+money(r.daily));
     if(r.pre)line(card,(r.post?'연금 적용 전 ':'일반 퇴직금 ')+r.pre+'일 · '+money(r.basic));
     if(r.post){
       line(card,'연금 적용 '+r.post+'일 · '+(inputMap.plan.value==='db'?'급여액 ':'부담금 ')+money(r.due)+' − '+money(r.paid));
       if(r.extra)line(card,'지연이자 '+money(r.extra));
       line(card,'조합 추가 부담 '+money(r.gap));
     }
     line(card,'지출결의 대상 '+money(r.amount),true);
     const p=r.payment;
     if(p?.gross){
       if(p.method==='direct')line(card,'퇴직소득세 '+money(p.national)+' · 지방소득세 '+money(p.local));
       line(card,(p.method==='irp'?'IRP 이전액 ':'실지급액 ')+money(p.net),true);
     }
     if(p?.pension)line(card,'연금기관 납입액 '+money(p.pension),true);
   }
   function render(s){
     state=s;pending=null;
     form.replaceChildren();actions.replaceChildren();msg.textContent='';
     for(const k of Object.keys(inputMap))delete inputMap[k];
     const locked=!!s.approval, v=s.stale?{}:s.input||{}, pay=s.payroll;
     line(form,'입사 '+s.hire+(s.last?' · 마지막 근무일 '+s.last:' · 재직 중'),true);
     const terms=fields(form);
     const plan=field(terms,'plan','퇴직급여 제도',s.plan,'select');
     const pension=fields(form);
     field(pension,'introduced','연금 도입일',s.introduced,'date');
     const coverage=field(pension,'covered','가입기간 시작일 (소급분 포함)',s.covered,'date');
     inputMap.introduced.onchange=()=>{if(!coverage.value)coverage.value=inputMap.introduced.value;toggle();};
     const payBox=el('div',form);
     const dbBox=fields(form),dcBox=fields(form);
     let post,method,split,taxes;
     if(s.last){
       const common=fields(terms.parentNode);form.insertBefore(common,payBox);
       field(common,'hours','4주 평균 주 소정근로시간',v.hours,'number');
       field(common,'pre_skip','일반 퇴직금 근속 제외일',v.pre_skip??0,'number');
       post=field(common,'post_skip','연금 가입기간 중 근속 제외일',v.post_skip??0,'number');
       if(pay)line(payBox,'평균임금 산정기간 '+pay.start+' ~ '+pay.end+' ('+pay.days+'일)',true);
       if(pay&&!locked)line(payBox,pay.wage==null?'부분 월 또는 급여 누락이 있습니다. 산정기간에 해당하는 금액을 입력하세요.':'급여대장 기준입니다. 제외일이 있으면 그 기간 임금도 빼고 입력하세요.');
       const wages=fields(payBox);
       field(wages,'wage','3개월 임금 (상여·연차 가산분 제외)',v.wage??pay?.wage);
       field(wages,'bonus','연간 산입 상여금',v.bonus??pay?.bonus);
       field(wages,'leave_pay','산입 대상 연차수당 (연간)',v.leave_pay);
       field(wages,'ordinary','1일 통상임금',v.ordinary);
       field(wages,'excluded','평균임금 산정 제외일',v.excluded??0,'number');
       field(dbBox,'promised','규약상 급여액 (법정 기준이면 0)',v.promised??0);
       field(dbBox,'provider','연금기관 지급액',v.provider);
       field(dcBox,'dc_wages','가입기간 임금총액',v.dc_wages);
       field(dcBox,'dc_due','규약상 부담금 합계 (법정 기준이면 0)',v.dc_due??0);
       field(dcBox,'dc_paid','납입 부담금 합계 (수익 제외)',v.dc_paid);
       field(dcBox,'dc_interest','미납 지연이자',v.dc_interest);
       const mode=fields(form);
       method=field(mode,'method','지급 방식',v.method??'','select');
       split=field(mode,'gap_pension','DB 추가 부담분',v.gap_pension??'no','select');
       taxes=fields(form);
       field(taxes,'national','퇴직소득세 (원천징수영수증)',v.national);
       field(taxes,'local','지방소득세 (원천징수영수증)',v.local);
       plan.addEventListener('change',()=>{method.value='';split.value='no';toggle();});
     }
     function toggle(){
       const regular=plan.value==='regular',allDc=plan.value==='dc'&&coverage.value===s.hire;
       pension.hidden=regular;payBox.hidden=allDc||!s.last;dbBox.hidden=plan.value!=='db'||!s.last;dcBox.hidden=plan.value!=='dc'||!s.last;
       if(method){
         const full=!regular&&coverage.value===s.hire;
         method.querySelector('[value="pension"]').disabled=!full;
         if(allDc)method.value='pension';
         else if(!full&&method.value==='pension')method.value='';
         method.disabled=allDc;
         taxes.hidden=method.value!=='direct';
         split.parentNode.hidden=plan.value!=='db'||full||!method.value;
       }
       if(post)post.parentNode.hidden=regular;
       if(inputMap.pre_skip)inputMap.pre_skip.parentNode.hidden=!regular&&coverage.value===s.hire;
     }
     toggle();drawResult(s.stale?null:s.result);
     form.oninput=()=>{toggle();summary.replaceChildren();msg.textContent='';};
     form.onchange=toggle;
     if(locked)line(msg,'지출결의 #'+s.approval+' · '+s.status,true);
     else{
       if(s.last)button(actions,'산정하기',()=>run('preview'));
       button(actions,s.last?'산정 저장':'제도 저장',()=>run('save'),'btn-primary');
       if(s.result)button(actions,'산정 취소',()=>confirmAction('저장한 퇴직급여 산정을 취소할까요? 제도 설정은 유지됩니다.',()=>run('cancel')),'btn-outline-danger');
       if(s.stale)line(msg,'급여가 바뀌었습니다. 최신 급여 기준으로 다시 산정해 저장하세요.',true);
       else if(s.result?.amount>0)line(msg,'전자결재 → 지출결의 → 지출 항목 → 퇴직급여');
     }
     checkpoint(form);
   }
   function collect(preview){
     const v={pre_skip:'0',post_skip:'0'};
     for(const [k,n] of Object.entries(inputMap)){
       if(n.closest('[hidden]')||(preview&&!inputMap.method?.value&&k==='method'))continue;
       const value=n.hasAttribute('data-number-group')?ERPNumberInput.raw(n.value):n.value;
       if(!n.checkValidity()||!value||(n.hasAttribute('data-number-group')&&!/^[0-9]{1,14}$/.test(value))){
         n.focus();throw Error('FORM');
       }
       v[k]=value;
     }
     return v;
   }
   function retry(label,action){
     actions.querySelector('[data-retry]')?.remove();
     button(actions,label,action).dataset.retry='1';
   }
   async function run(mode){
     if(!active()||busy)return;
     let v;
     if(mode==='save'||mode==='preview'){
       try{v=collect(mode==='preview');}catch{msg.textContent='빈칸과 입력 형식을 확인하세요. 해당 금액이 없으면 0을 입력하세요.';return;}
     }
     busy=true;ctl=new AbortController();form.disabled=true;
     actions.querySelectorAll('button').forEach(b=>b.disabled=true);
     msg.textContent=mode==='load'?'불러오는 중…':mode==='preview'?'계산 중…':'저장 결과 확인 중…';
     try{
       let data;
       if(mode==='load'||mode==='check'||mode==='preview')data=await read(v);
       else{
         pending=crypto.randomUUID();
         const expected={rev:state.rev,hire:state.hire,last:state.last,token:state.payroll?.token??null};
         try{
           data=await rpc('erp_retirement_write',{p_employee:emp,p_request:pending,p_expected:expected,p_input:v??null},ctl.signal);
         }catch(err){
           if(!active())return;
           if([401,403].includes(err.status)||err.code && /^(PT|22|42|23|P0)/.test(err.code)){pending=null;throw err;}
           data=await read();
         }
       }
       if(!active())return;
       if(mode==='preview'){
         if(data.approval)throw Error('RETIRE_LINKED');
         if(state.rev!==data.rev||state.payroll?.token!==data.payroll?.token||data.hire!==state.hire||data.last!==state.last)throw Error('RETIRE_CHANGED');
         drawResult(data.preview);msg.textContent='저장 전 산정 결과입니다.';return;
       }
       if(pending&&data.rev!==pending){
         pending=null;
         if(data.rev!==state.rev)throw Error('RETIRE_CHANGED');
         msg.textContent='저장이 확인되지 않았습니다. 입력한 값을 확인하고 다시 저장하세요.';return;
       }
       render(data);
       if(!['load','preview'].includes(mode))line(msg,mode==='cancel'?'산정이 취소되었습니다.':'저장되었습니다.',true);
     }catch(err){
       if(!active())return;
       if(err.code==='42501'||err.status===403||err.status===401){
         form.replaceChildren();actions.replaceChildren();summary.replaceChildren();state=null;pending=null;
         msg.textContent='퇴직급여를 관리할 권한을 확인하세요.';return;
       }
       msg.textContent=messages[err.message]||(/RETIRE_INPUT/.test(err.message)?'금액을 원 단위로 입력하세요.':'확인하지 못했습니다. 다시 시도해 주세요.');
       if(pending)retry('저장 결과 확인',()=>run('check'));
       else if(!state)retry('다시 시도',()=>run('load'));
       else if(['RETIRE_CHANGED','RETIRE_LINKED'].includes(err.message))retry('최신 자료 불러오기',()=>confirmAction('입력 중인 내용 대신 최신 저장본을 불러올까요?',()=>run('load')));
     }finally{
       busy=false;
       if(active()){
         form.disabled=!!state?.approval||!!pending;
         actions.querySelectorAll('button').forEach(b=>b.disabled=!!pending&&!b.hasAttribute('data-retry'));
       }
     }
   }
   void run('load');
   return {busy:()=>busy,close(){disposed=true;ctl?.abort();root.replaceChildren();}};
 }
 return {mount};
})();
