(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 let token=new URLSearchParams(location.hash.slice(1)).get('token')||'';
 history.replaceState(null,'',location.pathname);
 window.addEventListener('hashchange',()=>{
  if(/^#token=[a-f0-9]{64}$/.test(location.hash))location.reload();
  else history.replaceState(null,'',location.pathname);
 });
 const endpoint='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
 const apikey='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
 const form=$('entry'),canvas=$('signature'),pen=canvas.getContext('2d');
 let pay=false,version='',stroke=null,signed=false,closed=false;
 const states={submitted:'이미 제출한 초대입니다.',expired:'만료된 초대입니다.',revoked:'회수된 초대입니다.',
  stale:'등록 정보가 변경되었습니다. 담당자에게 재발급을 요청해 주세요.',invalid:'초대 링크를 확인해 주세요.'};
 function clear(){pen.clearRect(0,0,canvas.width,canvas.height);signed=false;stroke=null;}
 function finish(message){
  closed=true;token='';form.reset();clear();form.remove();$('notice').textContent=message;
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!closed){for(const id of ['rrn','account','holder','identity','bank'])$(id).value='';clear();}});
 window.addEventListener('pagehide',()=>{if(!closed)finish('초대 링크를 다시 열어 주세요.');});
 function point(e){
  const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];
 }
 canvas.onpointerdown=e=>{
  if(!e.isPrimary)return;canvas.setPointerCapture(e.pointerId);stroke=point(e);
 };
 canvas.onpointermove=e=>{
  if(!stroke||!e.isPrimary)return;
  const xy=point(e);
  if(Math.hypot(stroke[0]-xy[0],stroke[1]-xy[1])<2)return;
  pen.lineWidth=4;pen.lineCap='round';pen.strokeStyle='#13243b';pen.beginPath();pen.moveTo(...stroke);pen.lineTo(...xy);pen.stroke();
  signed=true;stroke=xy;
 };
 canvas.onpointerup=canvas.onlostpointercapture=()=>{stroke=null;};
 $('erase').onclick=clear;
 const value=id=>$(id).value.trim();
 const digits=id=>ERPNumberInput.raw(value(id)).replaceAll('-','');
 function issue(id,message){$('error').textContent=message;$(id)?.focus();}

 form.onsubmit=async event=>{
  event.preventDefault();
  if(closed||$('send').disabled)return;
  const body={name:value('person'),phone:digits('phone'),email:value('email'),profile_summary:value('bio'),consent_version:version,consent_agreed:$('agree').checked};
  if(!/^0\d{8,10}$/.test(body.phone))return issue('phone','연락처를 확인해 주세요.');
  if(body.email&&(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)||!$('email').validity.valid))return issue('email','이메일을 확인해 주세요.');
  const data=new FormData();
  const handout=$('handout').files[0];
  if(handout){
   if(!/\.(pdf|pptx|docx|hwp|png|jpe?g|webp)$/i.test(handout.name)||!handout.size||handout.size>20971520)return issue('handout','교안 형식과 20MB 제한을 확인해 주세요.');
   data.append('handout',handout);
  }
  if(pay){
   Object.assign(body,{bank_name:value('bankName'),account_holder:value('holder'),rrn:digits('rrn'),account:digits('account'),default_income_rate:value('rate')});
   if(!body.bank_name)return issue($('bankName').hidden?'bankName-choice':'bankName','은행을 선택해 주세요.');
   if(!body.account_holder)return issue('holder','예금주를 입력해 주세요.');
   if(!/^\d{6,24}$/.test(body.account)||!/^\d+(?:-\d+)*$/.test(value('account')))return issue('account','계좌번호를 확인해 주세요.');
   if(!/^\d{13}$/.test(body.rrn))return issue('rrn','주민등록번호를 확인해 주세요.');
   for(const kind of ['identity','bank']){
    const file=$(kind).files[0];if(!file)continue;
    if(!/\.(pdf|png|jpe?g)$/i.test(file.name)||!file.size||file.size>10485760)return issue(kind,'10MB 이하 JPG·PNG·PDF를 선택해 주세요.');
    data.append(kind,file);
   }
  }
  if(!body.consent_agreed)return issue('agree','수집·이용 동의가 필요합니다.');
  if(!signed)return issue('signature','전자서명을 해 주세요.');
  $('send').disabled=true;$('error').textContent='제출 중…';
  try{
   const sign=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(closed)return;
   data.append('signature',sign,'signature.png');data.append('token',token);data.append('payload',JSON.stringify(body));
   const response=await fetch(endpoint+'/functions/v1/instructor-register',{method:'POST',headers:{apikey},body:data,cache:'no-store',credentials:'omit'});
   const result=await response.json();if(closed)return;
   if(result.accepted===true)return finish('등록이 완료되었습니다.');
   if(Object.hasOwn(states,result.status))return finish(states[result.status]);
   $('error').textContent=({identity_mismatch:'기존 등록 정보와 다릅니다. 연락처와 입력 정보를 확인해 주세요.',
     invalid_payment:'주민등록번호와 지급 정보를 확인해 주세요.',invalid_form:'성명과 연락처를 확인해 주세요.',file:'서명 및 첨부 파일 형식과 크기를 확인해 주세요.'})[result.status]||'제출을 완료하지 못했습니다. 다시 시도해 주세요.';
  }catch{if(!closed)$('error').textContent='제출 결과를 확인할 수 없습니다. 다시 확인해 주세요.';}
  finally{if(!closed)$('send').disabled=false;}
 };
 async function open(){
  if(!/^[a-f0-9]{64}$/.test(token))return finish(states.invalid);
  try{
   const response=await fetch(endpoint+'/rest/v1/rpc/instructor_invite_public_read',{method:'POST',headers:{apikey,'Content-Type':'application/json'},
    body:JSON.stringify({p_token:token}),cache:'no-store',credentials:'omit'});
   const d=await response.json();if(closed)return;
   if(!response.ok)throw Error();
   if(d.status!=='pending')return finish(states[d.status]||states.invalid);
   const fmt=s=>new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
   $('coop').textContent=d.coop_name;
   $('notice').textContent=[d.title,d.starts_at&&fmt(d.starts_at)+(d.ends_at?' ~ '+fmt(d.ends_at):''),d.location,'초대 만료: '+fmt(d.expires_at)].filter(Boolean).join('\n');
   $('materialNotice').hidden=!d.title;
   $('person').value=d.invited_name;$('bio').value=d.profile_summary||'';
   version=d.consent_version;pay=d.purpose==='payment';
   if(pay){
    $('payment').hidden=false;window.ServiceIncomeTax.fill($('rate'),d.default_income_rate);
    if(d.account_num_display)$('known').textContent='기존 계좌 '+d.account_num_display+' · 지급받을 계좌를 확인해 입력해 주세요.';
    $('heading').textContent='③ 개인정보 수집·이용 및 원천징수 처리 동의';
   }
   $('consent').textContent=d.coop_name+'에서 강사·출연자 등록과 교육 안내를 위해 성명, 연락처, 이메일(선택), 약력, 서명을 수집합니다. '+
    (pay?'지급 및 원천징수 신고를 위해 소득구분, 은행, 예금주, 계좌번호, 주민등록번호, 제출한 증빙도 처리합니다. ':'')+
    '보관기간은 제출일 또는 최종 지급일 중 나중 날짜부터 5년입니다. 동의를 거부할 수 있으며, 거부하면 등록이 어렵습니다.';
   form.hidden=false;
  }catch{if(!closed)finish('초대를 확인할 수 없습니다. 링크를 다시 열어 주세요.');}
 }
 open();
})();
