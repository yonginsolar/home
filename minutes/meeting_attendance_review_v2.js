(()=>{
'use strict';
const node=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const button=text=>{const b=node('button',text);b.type='button';b.className='btn btn-gray';return b;};
async function renderGuestReceipts({root,current,rpc,confirm}){
 const note=node('p');note.setAttribute('role','status');root.replaceChildren(note);
 const live=()=>current()&&note.parentElement===root;
 let cards=new Map();
 async function show(){
  const rows=await rpc('attendance_receipts');
  if(!live())return;
  if(!Array.isArray(rows))throw Error('RECEIPTS_UNAVAILABLE');
  // A review refreshes the list. Keep searches on other unchanged receipts.
  const next=new Map();
  for(const r of rows){
   const old=cards.get(r.request_id);
   const card=old&&old.row.revision===r.revision&&old.row.present===r.present&&old.row.candidate_id===r.candidate_id
    &&old.row.candidate_name===r.candidate_name&&old.row.submitted_name===r.submitted_name&&old.row.phone_last4===r.phone_last4
    ?old.card:makeCard(r);
   next.set(r.request_id,{row:r,card});
  }
  cards=next;
  root.replaceChildren(note,...Array.from(next.values(),x=>x.card));
  note.textContent=rows.length?'':'확인할 비로그인 접수가 없습니다.';
 }
 function makeCard(r){
  const card=node('article');card.className='card';
  const valid=()=>live()&&card.parentElement===root;
  card.append(node('p',`${r.submitted_name||'이름 없음'}${r.phone_last4?' · '+r.phone_last4:''} · ${r.present===true?'출석 확인':r.present===false?'출석 해제':'확인 대기'}`));
  const search=node('form'),label=node('label','명부에서 이름으로 찾기'),input=node('input');
  const box=node('select'),find=button('검색'),save=button('출석으로 확인'),clear=button('출석 해제');
  const status=node('div');status.setAttribute('role','status');
  input.className=box.className='form-control';input.maxLength=80;input.autocomplete='off';input.required=true;
  label.append(input);find.type='submit';box.setAttribute('aria-label','출석할 사람');
  search.append(label,find);card.append(search,status,box,save,clear);
  let reading=0,busy=false;
  function reset(){
   reading++;find.disabled=false;status.textContent='';
   box.replaceChildren(new Option('명부에서 선택',''));
   save.disabled=true;
  }
  reset();
  if(r.candidate_id&&r.candidate_name){
   box.append(new Option(r.candidate_name,r.candidate_id));box.value=r.candidate_id;save.disabled=false;
  }
  clear.hidden=r.present!==true;
  box.onchange=()=>{save.disabled=busy||!box.value;};
  input.oninput=reset;
  search.onsubmit=async e=>{
   e.preventDefault();if(busy||find.disabled||!valid())return;
   reset();
   const name=input.value.trim(),mark=reading;
   if(!name)return;
   find.disabled=true;
   try{
    const results=await rpc('attendance_search',{name});
    if(!valid()||reading!==mark)return;
    box.append(...results.map(p=>new Option(`${p.name} · ${p.member_no}`,p.person)));
    if(!results.length)status.textContent='일치하는 사람이 없습니다.';else if(document.activeElement===input||card.contains(document.activeElement))box.focus();
   }catch{if(valid()&&reading===mark)status.textContent='명부를 확인하지 못했습니다.';}
   finally{if(valid()&&reading===mark)find.disabled=false;}
  };
  const update=async present=>{
   const person=present?box.value:r.candidate_id;
   if(!person||root.inert||busy||!valid())return;
   root.inert=busy=true;save.disabled=clear.disabled=input.disabled=box.disabled=true;
   try{
    if(!await confirm(present?'선택한 사람의 출석으로 반영할까요?':'이 접수에서 반영한 출석을 해제할까요?')||!valid())return;
    const result=await rpc('attendance_review',{receipt:r.request_id,person,revision:r.revision,present});
    if(!valid())return;
    const recorded=result?.status==='RECORDED';
    if(!recorded&&result?.status!=='CONFLICT'){status.textContent='이 접수를 출석에 반영할 수 없습니다.';return;}
    cards.delete(r.request_id);
    try{
     await show();
     if(live()&&cards.size)note.textContent=recorded?(present?'출석을 반영했습니다.':'출석을 해제했습니다.'):'먼저 처리된 접수가 있습니다. 현황을 확인해 주세요.';
    }catch{
     if(valid()){
      card.replaceChildren(node('p',recorded?(present?'출석을 반영했습니다.':'출석을 해제했습니다.'):'먼저 처리된 접수가 있습니다.'));
      card.append(node('p','비로그인 접수 내역을 다시 확인해 주세요.'));
     }
    }
   }catch{if(valid())status.textContent='출석 처리 결과를 확인하지 못했습니다.';}
   finally{
    busy=false;
    if(note.parentElement===root)root.inert=false;
    if(valid()){save.disabled=!box.value;clear.disabled=input.disabled=box.disabled=false;}
   }
  };
  save.onclick=()=>void update(true);clear.onclick=()=>void update(false);
  return card;
 }
 await show();
}
window.CoopMeetingAttendanceReview=Object.freeze({renderGuestReceipts});
})();
