/* 1.0.0 — Loaded on demand by education, fee approval and withholding. */
(() => {
 'use strict';
 let dismiss;
 function open({client,mode='manage',current=()=>true,eventId=null,onSelect,teacher=null,finance=false,approvalId=null,reason='원천세 신고'}){
  dismiss?.();
  const dialog=document.createElement('dialog');
  dialog.style.cssText='width:min(580px,96vw);max-width:96vw;max-height:90dvh;background:var(--bs-body-bg,#fff);color:var(--bs-body-color,#192234);border:1px solid var(--bs-border-color,#bbc6d3);border-radius:16px;padding:18px;overflow:auto;overflow-wrap:anywhere';
  const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
  const line=()=>node('div','','d-flex gap-2 flex-wrap align-items-center');
  const header=line(),title=node('h2','강사·출연자 명부','h5 me-auto mb-0'),nav=line(),body=node('div','','mt-3'),error=node('div','','text-danger small mt-2');
  error.setAttribute('role','alert');dialog.setAttribute('aria-label','강사·출연자');
  let rev=0,unsub,closed=false,clearTimer;
  const valid=i=>!closed&&dialog.open&&current()&&i===rev;
  function close(){
   if(closed)return;
   closed=true;rev++;clearTimeout(clearTimer);unsub?.unsubscribe();
   document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',close);
   window.removeEventListener('storage',storage);window.removeEventListener('message',message);
   parentModal?.removeEventListener('hide.bs.modal',close);
   dialog.close();dialog.replaceChildren();dialog.remove();dismiss=null;
  }
  const hide=()=>{if(document.hidden)close();};
  const storage=e=>{if(!e.key||/auth|coop|erp.*(user|scope|logout)/i.test(e.key))close();};
  const message=e=>{if(e.origin===location.origin&&/logout|scope.*(change|clear)|access.*(revoked|lost)|dispose/i.test(e.data?.type||''))close();};
  function button(label,cb,main=false){
   const b=node('button',label,'btn btn-sm '+(main?'btn-primary':'btn-outline-secondary'));b.type='button';
   b.onclick=async()=>{
    if(b.disabled||!current()){if(!current())close();return;}
    error.textContent='';b.disabled=true;
    try{await cb();}catch(e){if(!closed)error.textContent=({STALE:'정보가 변경되었습니다. 명부에서 다시 확인해 주세요.',
     RETENTION_ACTIVE:'지급결의와 연결되어 보관기한 내에는 파기할 수 없습니다.',CONTACT:'연락처와 이메일을 확인해 주세요.',
     INVITE_CLOSED:'이미 처리되었거나 만료된 초대입니다.',CLEANUP:'파일 정리가 끝나지 않았습니다. 파기를 다시 실행해 주세요.'})[e.message]||
     (e.code==='42501'?'처리 권한을 확인해 주세요.':'처리하지 못했습니다. 입력값과 연결 상태를 확인해 주세요.');}
    finally{b.disabled=false;}
   };
   return b;
  }
  function view(heading){
   clearTimeout(clearTimer);body.replaceChildren();title.textContent=heading;error.textContent='';dialog.scrollTop=0;return ++rev;
  }
  const parentModal=document.querySelector('.modal.show');
  parentModal?.addEventListener('hide.bs.modal',close);
  dialog.onclose=close;dismiss=close;
  header.append(title,button('닫기',close));dialog.append(header,nav,body,error);
  (parentModal||document.body).append(dialog);dialog.showModal();
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',close);
  window.addEventListener('storage',storage);window.addEventListener('message',message);
  unsub=client.auth?.onAuthStateChange?.((event)=>{if(['USER_UPDATED','SIGNED_OUT','SIGNED_IN'].includes(event))close();})?.data?.subscription;
  const rpc=async(name,args)=>{const {data,error}=await client.rpc(name,args);if(error)throw error;return data;};
  const manage=(p_action,p_payload)=>rpc('erp_instructor_registry_manage',{p_action,p_payload});
  function field(name,initial='',choices,kind='input'){
   const label=node('label',name,'d-block mb-2'),input=node(choices?'select':kind,'',choices?'form-select':'form-control');
   if(choices)for(const [k,v] of Object.entries(choices))input.add(new Option(v,k));
   input.autocomplete='off';input.value=initial??'';label.append(input);body.append(label);return input;
  }
  function copy(value){
   const row=line(),code=node('span',value,'me-auto');row.append(code,button('복사',async()=>{await navigator.clipboard.writeText(value);code.textContent=value+' · 복사됨';}));
   body.append(row);
  }
  const rates={'8.8':'기타소득 8.8%','3.3':'사업소득 3.3%'};
  async function reveal(p){
   const i=view(p.name+' · '+reason);
   body.textContent='확인 중…';
   try{
    const d=await rpc('erp_instructor_reveal_sensitive',{p_instructor_id:p.id,p_reason:reason,p_approval_id:approvalId});
    if(!valid(i))return;
    body.replaceChildren(node('strong','주민등록번호'));copy(d.rrn);body.append(node('strong',d.bank+' · '+d.holder));copy(d.account);
    clearTimer=setTimeout(close,60000);
   }catch(e){if(valid(i))body.textContent='원본을 열람할 수 없습니다.';throw e;}
  }
  function profile(p={}){
   const i=view(p.id?'강사 정보 수정':'강사 직접 등록');
   const name=field('성명',p.name),phone=field('전화번호',p.phone),email=field('이메일',p.email),bio=field('강사 프로필',p.profile_summary,null,'textarea');
   name.maxLength=100;bio.maxLength=2000;phone.dataset.phone='';phone.value=ERPNumberInput.phone(phone.value);email.type='email';
   const rate=field('기본 소득구분',p.default_income_rate||'8.8',rates);
   const status=p.id?field('상태',p.status,{active:'활성',inactive:'비활성'}):null;
   const actions=line();body.append(actions);
   actions.append(button('저장',async()=>{
    if(!name.value.trim()||!email.checkValidity()){error.textContent='성명과 이메일을 확인해 주세요.';return;}
    await manage('update_profile',{id:p.id,updated_at:p.updated_at,name:name.value.trim(),phone:ERPNumberInput.raw(phone.value).replaceAll('-',''),email:email.value,profile_summary:bio.value,default_income_rate:rate.value,status:status?.value});
    if(valid(i))await list();
   },true));
   if(p.id&&finance){
    if(p.rrn_display)actions.append(button('지급정보 확인',()=>reveal(p)));
    if(p.retention_until&&(!p.pii_purged_at||p.cleanup_pending)){
     body.append(node('p','보관기한 '+p.retention_until,'mt-3 small'));
     actions.append(button(p.pii_purged_at?'파일 정리 재시도':'민감정보 파기',async()=>{
      if(!p.pii_purged_at&&!confirm('연락처와 지급정보, 등록 증빙을 파기할까요?'))return;
      const {data,error:problem}=await client.functions.invoke('instructor-register',{body:{id:p.id,updated_at:p.updated_at},headers:{'x-erp-host':location.hostname}});
      if(!valid(i))return;
      if(problem||data?.status!=='purged')throw Error(({retention:'RETENTION_ACTIVE',cleanup_pending:'CLEANUP'})[data?.status]||'PURGE');
      await list();
     }));
    }
   }
  }
  function issued(d){
   view('강사 등록 링크 · 대기중');
   const url=location.origin+'/instructor_register.html#token='+d.token;
   const box=field('발급한 링크',url);box.readOnly=true;box.onfocus=()=>box.select();
   const hint=node('p','','mt-2 small');
   body.append(button('링크 복사',async()=>{await navigator.clipboard.writeText(url);hint.textContent='복사했습니다.';},true),hint);
  }
  function invite(p){
   const i=view('강사 등록 링크 발급');
   const name=field('초대 성명',p?.name),purpose=field('수집 범위','profile',{profile:'명부 등록 · 약력과 연락처',payment:'지급·세무 처리용'});
   name.readOnly=!!p;name.maxLength=100;
   const rate=field('기본 소득구분',p?.default_income_rate||'8.8',rates);rate.parentNode.hidden=true;
   purpose.onchange=()=>rate.parentNode.hidden=purpose.value!=='payment';
   const days=field('유효기간 (1~30일)','7');days.type='number';days.min=1;days.max=30;days.required=true;
   body.append(node('p',eventId?'현재 교육에 연결됩니다.':'명부에 등록한 뒤 교육에서 선택할 수 있습니다.','small'));
   body.append(button('링크 발급',async()=>{
    if(!name.value.trim()||!days.checkValidity()){error.textContent='성명과 유효기간을 확인해 주세요.';return;}
    const d=await manage('create_invite',{event_id:eventId,instructor_id:p?.id,invited_name:name.value.trim(),default_income_rate:rate.value,days:Number(days.value),purpose:purpose.value});
    if(valid(i))issued(d);
   },true));
  }
  async function list(invites=false){
   const i=view(invites?'초대 현황':mode==='tax'?'원천세 신고 · 등록 강사':'강사·출연자 명부');
   body.textContent='불러오는 중…';
   let data;
   try{
    data=await rpc('erp_instructor_registry_list',{p_invites:invites,p_event_id:invites?eventId:null});
    if(!Array.isArray(data))throw Error();
   }catch{if(valid(i))body.replaceChildren(node('span','명부를 불러오지 못했습니다. '),button('다시 확인',()=>list(invites)));return;}
   if(!valid(i))return;
   body.replaceChildren();
   const find=field('이름 검색'),result=node('div');body.append(result);find.type='search';
   find.oninput=()=>{
    result.replaceChildren();
    for(const p of data){
     const name=invites?p.invited_name:p.name;
     if(!name.includes(find.value.trim())||(!invites&&((mode==='choose'&&p.status!=='active')||(mode==='fee'&&!p.payment_ready)||(mode==='tax'&&!p.rrn_display))))continue;
     const card=node('div','','border-top py-2'),row=line();row.append(node('strong',name,'me-auto'));card.append(row);
     if(invites){
      row.append(node('span',({pending:'대기중',submitted:'제출완료',expired:'만료됨',revoked:'회수됨'})[p.status],'badge text-bg-secondary'));
      card.append(node('div',(p.purpose==='payment'?'지급용':'명부용')+' · '+new Date(p.expires_at).toLocaleDateString('ko-KR')+'까지','small mb-2'));
      const act=line();card.append(act);
      if(p.status==='pending')for(const [label,op] of [['링크 회수','revoke_invite'],['재발급','reissue_invite']])
       act.append(button(label,async()=>{
        if(!confirm('기존 링크를 회수'+(op==='reissue_invite'?'하고 새로 발급':'')+'할까요?'))return;
        const d=await manage(op,{id:p.id});if(valid(i))op==='reissue_invite'?issued(d):await list(true);
       }));
     }else{
      if(p.status==='inactive')row.append(node('span','비활성','badge text-bg-secondary'));
      if(onSelect&&p.status==='active')row.append(button('선택',()=>{if(valid(i)&&onSelect(p)!==false)close();},true));
      if(mode==='manage')row.append(button('수정',()=>profile(p)));
      if(mode==='manage'||mode==='choose')row.append(button('재초빙',()=>invite(p)));
      if(mode==='tax')row.append(button('신고 정보 확인',()=>reveal(p)));
      card.append(node('div',mode==='tax'||mode==='fee'?[p.bank_name,p.account_num_display,p.account_holder].filter(Boolean).join(' · '):[p.phone&&ERPNumberInput.phone(p.phone),p.profile_summary?.slice(0,90)].filter(Boolean).join(' · '),'small'));
     }
     result.append(card);
    }
    if(!result.childElementCount)result.textContent=find.value?'검색 결과가 없습니다.':invites?'발급된 초대가 없습니다.':mode==='fee'?'지급정보가 등록된 강사가 없습니다.':'등록된 강사가 없습니다.';
   };find.oninput();
  }
  if(mode==='manage'||mode==='choose'||mode==='invite'){
   nav.classList.add('mt-2');
   nav.append(button('명부',()=>list()),button('초대 현황',()=>list(true)),button('링크 발급',()=>invite()));
   if(mode==='manage')nav.append(button('직접 등록',()=>profile()));
  }
  if(mode==='detail')reveal(teacher).catch(()=>{});
  else if(mode==='invite')invite(teacher);
  else list();
 }
 window.InstructorRegistry={open,close:()=>dismiss?.()};
})();
