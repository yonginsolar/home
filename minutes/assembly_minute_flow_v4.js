import { delegateVotesNeeded, votesNeeded } from './assembly_agenda_controls_v1.js';

export const ASSEMBLY_RESULT_SLOT='<!--assembly-vote-results-->';
const results=Object.freeze({PASS:'가결',REJECT:'부결',DEFER:'보류',NOTED:'확인'});
const notForDelegates=new Set(['merger','dissolve']);
const charterTypes=new Set(['charter','charter_registry','charter_name','charter_purpose']);
const isDecision=a=>a.kind==='DECISION';
const choices=(a,members)=>!isDecision(a)?['NOTED','DEFER']:!members&&notForDelegates.has(a.type)?['DEFER']:['PASS','REJECT','DEFER'];
const el=id=>document.getElementById(id);
const option=(label,value)=>new Option(label,value);
const escape=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

const amountText=n=>n.toLocaleString('ko-KR')+'원';
const side=row=>row.type==='revenue'?'수입':'지출';
const changeText=row=>side(row)+' · '+row.name+' '+amountText(row.before)+' → '+amountText(row.amount);
const resultOf=value=>value==='AMENDED'?'PASS':value;
const plan=row=>row.id==='business-plan'&&isDecision(row);
function budgetEditor(item,select,source,prior) {
 const box=document.createElement('section');
 box.className='am-budget';item.append(box);
 if(source.blocked){
  box.textContent='자료집의 예산표와 ERP 입력값이 일치하지 않아 예산은 자동 반영되지 않습니다.';
  const show=()=>box.hidden=select.value!=='PASS';select.addEventListener('change',show);show();
  return null;
 }
 const {rows,year,existing,version}=source;
 const heading=document.createElement('strong'),summary=document.createElement('p'),status=document.createElement('div');
 const fields=document.createElement('div'),hint=document.createElement('p');
 heading.textContent=year+'년 예산안';fields.className='am-budget-grid';
 hint.setAttribute('role','status');status.textContent=existing?'이미 등록된 연도입니다. 의사록에만 기록하고 기존 예산은 유지합니다.':'의사록 등록 시 예산 집행 관리에 반영됩니다.';
 box.append(heading,summary,fields,hint,status);
 let inputs;
 function edit(){
  if(inputs)return;
  inputs=rows.map((row,i)=>{
   const label=document.createElement('label'),input=document.createElement('input');
   label.textContent=side(row)+' · '+row.name;
   const original=document.createElement('span');original.textContent='원안 '+amountText(row.base);
   input.setAttribute('data-number-group','');input.className='form-control';
   input.setAttribute('aria-label',side(row)+' '+row.name+' 수정 금액 (원)');
   input.min='0';input.step='1';input.max=String(Number.MAX_SAFE_INTEGER);
   input.value=prior?.values?.[i]??String(row.base);
   label.append(original,input);fields.append(label);return input;
  });
  window.ERPNumberInput.refresh(fields);
 }
 function read() {
  const amended=select.value==='AMENDED',totals={expense:0,revenue:0},changes=[];
  for(const [i,row] of rows.entries()){
   const raw=amended?window.ERPNumberInput.raw(inputs[i].value):String(row.base);
   if(amended&&(!/^\d+$/.test(raw)||!inputs[i].validity.valid||!Number.isSafeInteger(Number(raw))))
     return {error:side(row)+' · '+row.name+' 금액을 0원 이상의 정수로 입력하세요.'};
   const amount=Number(raw);
   totals[row.type]+=amount;
   if(!Number.isSafeInteger(totals[row.type]))return {error:'합계 금액이 입력 범위를 넘었습니다.'};
   if(row.base!==amount)changes.push({...row,before:row.base,amount});
  }
  const stage=amended?'수정 가결':'원안 가결';
  return {changes,totals,stage,
    error:amended&&!changes.length?'수정 가결은 변경된 금액을 한 항목 이상 입력하세요.':'',
    request:{mode:amended?'amended':'original',version,changes:changes.map(({key,amount})=>({key,amount}))},
    confirmation:amended?[year+'년 예산안 · 수정 가결',...changes.map(changeText),
     '수입 '+amountText(totals.revenue)+' · 지출 '+amountText(totals.expense),
     existing?'기존 예산을 유지하고 위 금액을 의사록에 기록할까요?':'위 금액으로 의사록을 등록하고 예산을 반영할까요?'].join('\n'):''};
 }
 function sync(){
  const amended=select.value==='AMENDED';
  box.hidden=resultOf(select.value)!=='PASS';
  if(amended)edit();
  fields.hidden=!amended;
  inputs?.forEach(input=>{input.disabled=!amended});
  if(box.hidden)return;
  const {totals,changes,error}=read();
  summary.textContent=totals?'수입 '+amountText(totals.revenue)+' · 지출 '+amountText(totals.expense):'';
  hint.textContent=error||(amended?'변경 '+changes.length+'건 · 의사록 등록 시 변경 금액을 확인합니다.':'');
  hint.hidden=!hint.textContent;
 }
 fields.addEventListener('input',sync);
 fields.addEventListener('paste',()=>queueMicrotask(sync));
 select.addEventListener('change',sync);sync();
 return {read,snapshot:()=>({version,values:inputs?.map(i=>i.value)})};
}

export function renderAssemblyResults(rows) {
 return '<div class="assembly-recorded-results"><h4>안건별 결과</h4><ol>'+rows.map(a=>
  '<li>'+escape(a.title)+' — '+escape(a.budget?.stage||results[a.result])+
  (a.budget?.changes||[]).map(change=>'<br>'+escape(changeText(change))).join('')+
  (Number.isInteger(a.in_favor)?' · 찬성 '+a.in_favor.toLocaleString('ko-KR')+'표':'')+'</li>').join('')+'</ol></div>';
}

export function bindAssemblyMinute({rpc,current,readSchedule,applySchedule,attendance,confirm,readMemberRoll,applyMemberRoll,ensureAmounts}) {
 const open=el('assembly-minute-open'),panel=el('assembly-minute-panel'),list=el('assembly-minute-choice');
 const apply=el('assembly-minute-apply'),close=el('assembly-minute-close'),status=el('assembly-minute-status');
 const outcomePanel=el('assembly-minute-outcomes'),outcomeList=el('assembly-minute-outcome-list');
 let selected=null,revision=0,budget=null,stale=false;
 const members=()=>selected?.member_roll?.mode==='members';
 const countsVotes=row=>isDecision(row)&&(members()||charterTypes.has(row.type));
 const neededVotes=(type,present,eligible)=>(members()?votesNeeded:delegateVotesNeeded)(type,present,eligible);
 async function request(action,id=null,payload={}) {
  const {data,error}=await rpc('assembly_minutes',{p_action:action,p_id:id,p_payload:payload});
  if(error)throw error;
  return data;
 }
 function hide(focus=false) {
  revision++;panel.hidden=true;open.setAttribute('aria-expanded','false');open.disabled=false;
  apply.disabled=true;list.disabled=true;
  if(focus)open.focus();
 }
 function reset(){
  hide();selected=null;budget=null;stale=false;applyMemberRoll?.(null);outcomePanel.hidden=true;outcomeList.replaceChildren();status.textContent='';
 }
 function refresh(){
  if(!selected)return;
  const {present,eligible}=attendance();
  for(const [index,node] of [...outcomeList.children].entries()){
   const row=selected.agendas[index];
   const needed=neededVotes(row.type,present,eligible);
   const vote=el(`assembly-votes-${index}`);
   if(vote)vote.max=Number.isInteger(present)?String(present):'';
   node.querySelector('small').textContent=!isDecision(row)?'':!members()&&notForDelegates.has(row.type)
    ?'대의원총회에서 의결할 수 없는 안건입니다.':needed===null?'':`찬성 ${needed.toLocaleString('ko-KR')}${countsVotes(row)?'표':'명'} 필요`;
  }
 }
 function showOutcomes(previous=new Map()){
  budget=null;outcomePanel.hidden=false;
  el('assembly-minute-loaded').textContent=selected.title;
  outcomeList.replaceChildren(...selected.agendas.map((row,index)=>{
   const item=document.createElement('li'),label=document.createElement('label'),select=document.createElement('select');
   const help=document.createElement('small');
   const title=document.createElement('span');
   title.textContent=row.title;label.append(title,select);select.id=`assembly-result-${index}`;select.className='form-control';
   const src=plan(row)?selected.budget:null;
   const options=choices(row,members()).flatMap(key=>key==='PASS'&&src?.version?
     [option('원안 가결','PASS'),option('수정 가결','AMENDED')]:[option(results[key],key)]);
   select.append(option('결과 선택',''),...options);
   const saved=previous.get(JSON.stringify(row));
   const retained=plan(row)&&saved?.budget?.version!==src?.version?null:saved;
   help.className='text-muted';item.append(label,help);
   if(options.some(o=>o.value===retained?.result))select.value=retained.result;
   if(countsVotes(row)){
    const caption=document.createElement('label'),vote=document.createElement('input');
    caption.append('찬성표 수',vote);vote.type='number';vote.inputMode='numeric';vote.min='0';vote.step='1';
    vote.className='form-control';vote.id=`assembly-votes-${index}`;vote.value=retained?.votes??'';
    const sync=()=>{
     const count=attendance()?.present;
     if(Number.isInteger(count))vote.max=String(count);
     caption.hidden=!['PASS','REJECT'].includes(resultOf(select.value));vote.disabled=caption.hidden;
     help.hidden=select.value==='DEFER'&&(members()||!notForDelegates.has(row.type));
    };
    select.addEventListener('change',sync);sync();item.append(caption);
   }
   if(src)budget=budgetEditor(item,select,src,retained?.budget);
   return item;
  }));
  refresh();
 }
 open.addEventListener('click',async()=>{
  if(!panel.hidden){hide(true);return;}
  const stamp=++revision,active=()=>stamp===revision&&current();
  panel.hidden=false;open.setAttribute('aria-expanded','true');
  list.replaceChildren(option('총회 선택',''));list.disabled=true;apply.disabled=true;
  status.textContent='준비한 총회를 불러오는 중…';
  try{
   const found=await request('list');
   if(!active())return;
   for(const row of found)list.append(option(`${row.meeting_date} · ${row.title}`,row.id));
   list.disabled=!found.length;
   status.textContent=found.length?'':'불러올 총회가 없습니다. 회의자료가 완성된 총회만 표시됩니다.';
   if(found.length)list.focus();
  }catch{if(active())status.textContent='총회를 불러오지 못했습니다. 닫은 뒤 다시 시도해 주세요.';}
 });
 list.addEventListener('change',()=>{revision++;apply.disabled=!list.value;status.textContent='';});
 close.addEventListener('click',()=>hide(true));
 async function applySelected(){
  const id=list.value;if(!id){hide(true);return;}
  const before=JSON.stringify(readSchedule()),stamp=++revision;
  const active=()=>stamp===revision&&current()&&id===list.value;
  apply.disabled=true;status.textContent='안건을 불러오는 중…';
  try{
   const row=await request('read',id);
   if(!active())return;
   if(row?.id!==id)throw Error('ASSEMBLY_PACKET_UNAVAILABLE');
   if(row.budget?.version && ensureAmounts){
    await ensureAmounts();
    if(!active())return;
   }
   if(row.roster_mode==='members'){
    const roll=await readMemberRoll(id);
    if(!active())return;
    if(roll?.mode!=='members'||!Array.isArray(roll.physical)
      ||!/^[a-f0-9]{32}$/.test(roll.roster_revision||''))throw Error('ASSEMBLY_MEMBER_ROLL_REQUIRED');
    row.member_roll=roll;
   }
   if(before!==JSON.stringify(readSchedule())){status.textContent='입력 내용이 바뀌었습니다. 다시 불러오기를 눌러 주세요.';return;}
   const currentSchedule=readSchedule();
   const same=selected?.id===id;
   const sameAgendas=same&&JSON.stringify(selected.agendas)===JSON.stringify(row.agendas);
   if(sameAgendas&&budget?.snapshot().values&&selected.budget?.version!==row.budget?.version
     &&!await confirm('예산 원안이 달라졌습니다. 수정 금액을 비우고 바뀐 원안을 불러올까요? 본문과 첨부는 유지됩니다.')){
    if(active())status.textContent='';return;
   }
   if(!sameAgendas&&(selected||currentSchedule.title||currentSchedule.location)&&!await confirm('총회 기본정보와 안건을 바꿀까요? 참석 체크, 본문, 첨부는 그대로 둡니다.')){
    if(active())status.textContent='';return;
   }
   if(!active()||before!==JSON.stringify(readSchedule()))return;
   const previous=same ? new Map(selected.agendas.map((a,index)=>[JSON.stringify(a),
    {budget:plan(a)?budget?.snapshot():null,result:el(`assembly-result-${index}`)?.value,votes:el(`assembly-votes-${index}`)?.value}])) : new Map();
   if(same)row.title=currentSchedule.title||row.title;
   selected=row;stale=false;applySchedule(row);applyMemberRoll?.(row.member_roll||null);showOutcomes(previous);hide();
   outcomeList.querySelector('select')?.focus();
  }catch(error){if(active())status.textContent=assemblyMinuteError(error,'안건을 불러오지 못했습니다.');}
  finally{if(active())apply.disabled=false;}
 }
 apply.addEventListener('click',()=>void applySelected());
 async function loadSelectedPackage(id){
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)||!current())return false;
  if(selected?.id===id&&!stale)return true;
  panel.hidden=false;open.setAttribute('aria-expanded','true');
  list.replaceChildren(option('선택한 총회',id));list.value=id;list.disabled=true;
  await applySelected();
  return selected?.id===id&&!stale;
 }
 return {reset,refresh,hide,loadSelectedPackage,markStale(id){if(selected?.id===id)stale=true;},collect(){
  if(stale)return {error:'준비 자료가 바뀌었습니다. 총회를 다시 불러와 확인해 주세요.'};
  if(!selected)return null;
  const {notice_date,meeting_date,start_time,end_time,location}=readSchedule();
  for(const [key,value] of Object.entries({notice_date,meeting_date,start_time,end_time,location})){
   if(String(selected[key]||'').slice(0,key.endsWith('_time')?5:undefined)!==String(value||''))return {error:'불러온 총회의 일시·장소가 바뀌었습니다. 회의 준비 자료를 확인해 주세요.'};
  }
  const {ids,present,eligible,chair}=attendance();
  const rows=selected.agendas.map((a,index)=>{
   const input=el(`assembly-votes-${index}`),result=resultOf(el(`assembly-result-${index}`).value);
   return {...a,budget:undefined,result,...(input&&['PASS','REJECT'].includes(result)?
    {in_favor:/^\d+$/.test(input.value)?Number(input.value):null}:{})};
  });
  for(const a of rows){
   if(!choices(a,members()).includes(a.result))return {error:`‘${a.title}’ 안건의 결과를 선택하세요.`};
   if(isDecision(a)&&['PASS','REJECT'].includes(a.result)){
    const needed=neededVotes(a.type,present,eligible);
    if(needed===null)return {error:`‘${a.title}’의 결과를 기록하려면 ${members()?'출석·위임 인원':'실제 참석 대의원 수'}를 확인하세요.`};
    if(countsVotes(a)&&(!Number.isSafeInteger(a.in_favor)||a.in_favor>present||(a.in_favor>=needed)!==(a.result==='PASS')))
      return {error:`‘${a.title}’의 찬성표 수와 결과를 확인하세요.`};
   }
  }
  const vote=rows.find(row=>plan(row)&&row.result==='PASS');
  const change=vote&&budget?.read();
  if(change?.error)return {error:change.error};
  if(change)vote.budget=change;
  return {rows,confirmation:change?.confirmation,payload:{...(change?{budget:change.request}:{}),package_id:selected.id,revision:selected.revision,
   ...(members()?{roster_mode:'members',roster_revision:selected.member_roll.roster_revision,chair}:{attendees:ids}),
   results:rows.map(a=>({id:a.id,result:a.result,...(Object.hasOwn(a,'in_favor')?{in_favor:a.in_favor}:{})}))}};
 }};
}

export function assemblyMinuteError(error,fallback) {
 const code=String(error?.message||'');
 return ({
  ASSEMBLY_BUDGET_BUSY:'해당 연도 예산을 저장 중입니다. 잠시 후 다시 시도해 주세요.',
  ASSEMBLY_BUDGET_REFRESH:'예산 원안이 바뀌었습니다. 총회를 다시 불러와 금액을 확인해 주세요.',
  ASSEMBLY_BUDGET_INVALID:'예산안의 변경 항목과 금액을 확인해 주세요.',
  ASSEMBLY_PACKET_CHANGED:'준비 자료가 바뀌었습니다. 총회를 다시 불러와 안건을 확인해 주세요.',
  ASSEMBLY_ALREADY_LINKED:'이미 이 총회에 연결된 의사록이 있습니다. 의사록 목록에서 확인해 주세요.',
  ASSEMBLY_PACKET_UNAVAILABLE:'안건을 불러올 수 없습니다. 회의 준비에서 회의자료를 확인해 주세요.',
  ASSEMBLY_MEMBER_ROLL_REQUIRED:'총회 출석 관리에서 출석·위임 명부를 먼저 확인해 주세요.',
  MEETING_DECISION_TALLY_INVALID:'찬성표 수와 의결 결과를 확인해 주세요.',
  ASSEMBLY_CHARTER_TALLY_INVALID:'정관 변경 안건의 찬성표 수와 의결 결과를 확인해 주세요.',
  ASSEMBLY_RESULTS_INVALID:'안건 결과와 실제 참석 대의원을 다시 확인해 주세요.',
  ASSEMBLY_ACCESS_REQUIRED:'이 업무를 열 수 있는 권한이 없습니다.',
  ASSEMBLY_FINAL_REQUIRED:'필요한 서명을 모두 받은 뒤 의사록을 마감해 주세요.'
 })[code]||fallback;
}

export async function mountAssemblyFollowup({rpc,id,body,current,requested=false}) {
 const call=(action,payload={})=>rpc('assembly_minutes',{p_action:action,p_id:id,p_payload:payload});
 const heading=document.createElement('h4'),pane=document.createElement('section');
 const load=document.createElement('button'),note=document.createElement('p');
 heading.textContent='의결 후 할 일';note.setAttribute('role','status');
 load.type='button';load.className='btn btn-gray';load.textContent='후속 업무 확인';
 pane.append(heading,load,note);body.prepend(pane);
 load.onclick=async()=>{
  if(load.disabled||!current())return;load.disabled=true;note.textContent='';
  try {
   const {data,error}=await rpc('erp_meeting_followups',{p_minute_id:id});
   if(!current())return;if(error)throw error;
   if(!Array.isArray(data))throw Error('ASSEMBLY_RESULTS_INVALID');
   load.remove();
   if(!data.length){note.textContent='후속 업무가 없습니다.';return;}
   for(const row of data){
    const item=document.createElement('p'),name=document.createElement('strong');
    name.textContent=row.title+' · ';item.append(name);
    const anchor=document.createElement('a');
    if(!/^[a-f0-9-]{36}$/.test(id)||!/^[a-f0-9]{32}$/.test(row.key))throw Error('ASSEMBLY_RESULTS_INVALID');
    const source='?sourceMeetingId='+id+'&sourceAgenda='+row.key;
    if(row.kind==='refund'){
     anchor.href='/erp/admin_member.html?scope=member_admin&tab=funds-manage';anchor.textContent='출자금 환급 관리 열기';item.append(anchor);
    }else if(row.kind==='report'){
     anchor.href='/erp/registry.html'+source;anchor.textContent='시청 변경신고 열기';item.append(anchor);
    }else if(row.kind==='registry'){
     if(['officer','chair'].includes(row.type)){
      const officials=document.createElement('a');officials.href='/erp/officials_admin.html'+source;officials.textContent='임원 관리 열기';
      item.append(officials,' · ');
     }
     anchor.href='/erp/registry.html'+source;
     anchor.textContent='등기·변경신고 열기';item.append(anchor);
     const topic=row.type==='charter_name'?'name':row.type==='charter_purpose'?'purpose':'';
     if(topic){
      const guide=document.createElement('a');guide.href='/erp/registry_guide.html?topic='+topic;
      guide.textContent=topic==='name'?'조합 명칭 변경등기 안내':'사업 목적 변경등기 안내';item.append(' · ',guide);
     }
    }
    pane.append(item);
   }
  }catch(error){if(current()){load.disabled=false;note.textContent=assemblyMinuteError(error,'후속 업무를 불러오지 못했습니다.');}}
 };
 if(requested)await load.onclick();
}
