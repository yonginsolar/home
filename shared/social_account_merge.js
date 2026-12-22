/* Account verification; loaded only on the requested verification step. */
(function(root){
 'use strict';
 const instances=new WeakMap();
 const errors={CONFLICT:'이 소셜 계정은 이미 다른 회원 계정에 연결되어 있습니다.',INVALID_CODE:'인증번호를 다시 확인해 주세요.',
  DENIED:'등록된 계정 정보를 확인해 주세요.',RATE_LIMIT:'인증 요청 한도에 도달했습니다. 나중에 다시 시도해 주세요.',
  LOCKED:'인증번호를 5회 잘못 입력했습니다. 새 번호를 받아 주세요.',
  DELIVERY_UNCONFIRMED:'발송을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  UNAVAILABLE:'인증 수단이 등록되지 않았습니다. 조합 사무국에 문의해 주세요.'};
 function open(host,o){
  instances.get(host)?.();
  const erp=o.purpose==='erp_link';
  const scope=o.owner(),ctl=new AbortController(),doc=host.ownerDocument;
  const el=(tag,txt,cl)=>{const e=doc.createElement(tag);if(txt)e.textContent=txt;if(cl)e.className=cl;return e};
  const box=el('section','','text-start'),note=el('p'),mail=el('input','','form-control'),email=el('label','기존 ERP 이메일','form-label w-100');
  if(erp)box.append(el('h2','기존 직원·임원 계정에 연결','h6'));
  mail.type='email';mail.maxLength=254;mail.autocomplete='email';email.append(mail);
  const code=el('input','','form-control'),proof=el('label','인증번호','form-label w-100');
  code.type='text';code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.placeholder='6자리';proof.append(code);
  const status=el('p','','small mt-2');status.setAttribute('role','status');status.style.minHeight='2.8em';
  const buttons=el('footer','','d-flex flex-wrap gap-2'),submit=el('button','','btn btn-primary'),
   resend=el('button','','btn btn-outline-secondary'),back=el('button','취소','btn btn-outline-secondary');
  for(const n of [submit,resend,back])n.type='button';
  submit.dataset.primary='';buttons.append(submit,resend,back);box.append(note,email,proof,status,buttons);
  host.replaceChildren(box);host.hidden=false;
  let ticket=o.ticket,channel='',challenge='',busy=false,stage=erp?'address':'status',mode='',info,timer,wait=0;
  function dispose(){
   if(ctl.signal.aborted)return;
   ctl.abort();clearTimeout(timer);root.removeEventListener('pagehide',dispose);
   mail.value=code.value='';info=null;ticket=challenge=null;box.remove();instances.delete(host);unsub?.unsubscribe();
  }
  const unsub=o.client.auth.onAuthStateChange?.((event,session)=>{
   if(event==='SIGNED_OUT'||session?.user?.id&&session.user.id!==scope)dispose();
  })?.data?.subscription;
  instances.set(host,dispose);root.addEventListener('pagehide',dispose,{once:true});
  const active=()=>!ctl.signal.aborted&&host.isConnected&&scope&&scope===o.owner();
  function paint(){
   if(!active())return dispose();
   clearTimeout(timer);
   const remain=Math.max(0,Math.ceil((wait-Date.now())/1000));
   email.hidden=stage!=='address';proof.hidden=stage!=='code';resend.hidden=stage!=='code';
   back.disabled=busy&&(stage==='code'||o.direct);mail.readOnly=code.readOnly=busy;
   const countdown=remain?remain+'초 후 재발송':'다시 받기';
   submit.textContent=stage==='address'?'등록 정보 확인':stage==='status'?(o.direct?'계정 연결':'인증 수단 확인'):stage==='code'?
     '확인하고 연결하기':remain?countdown:'인증번호 받기';
   submit.disabled=busy||stage==='send'&&remain>0;
   resend.disabled=busy||remain>0;resend.textContent=countdown;
   box.setAttribute('aria-busy',String(busy));
   if(remain)timer=setTimeout(paint,1000);
  }
  function describe(){
   const dest='이메일('+info.masked_email+')로';
   note.textContent=(info.restricted?'중요한 업무 권한(ERP)이 있는 계정이라 안전을 위해 한 번 더 인증합니다. ':'')+
     '등록된 '+dest+' 6자리 인증번호를 보내 드립니다.';
  }
  async function act(action){
   if(!active()||busy||(action==='request'&&Date.now()<wait))return;
   if(stage==='address'&&(!mail.value.trim()||!mail.reportValidity())){mail.focus();return;}
   if(action==='confirm'&&!/^\d{6}$/.test(code.value)){status.textContent='6자리 인증번호를 입력해 주세요.';code.focus();return;}
   busy=true;paint();status.textContent=action==='request'?'발송 중…':'확인 중…';
   const payload={action,purpose:o.purpose,...(ticket?{ticket}:{email:mail.value.trim()}),
     ...(action==='confirm'?{challenge_id:challenge,code:code.value,mode}:action==='request'?{mode:channel}:{})};
   let r;
   try{
    const result=await o.client.functions.invoke('social-account-merge',{body:payload,signal:ctl.signal});
    if(!result.error)r=result.data;
   }catch{}
   if(!active())return;
   busy=false;status.textContent='';code.value='';
   if(!r?.ok){
    if(r?.code==='COOLDOWN')wait=Date.now()+1000*Math.min(60,Number(r.retry)||60);
    if(r?.code==='DELIVERY_UNCONFIRMED')wait=Date.now()+60000;
    if(r?.code==='LOCKED'||r?.code==='DELIVERY_UNCONFIRMED'){challenge='';stage='send';}
    status.textContent=r?.code==='COOLDOWN'?'잠시 후 다시 요청해 주세요.':errors[r?.code]||'처리 결과를 확인하지 못했습니다. 다시 시도해 주세요.';
   }else if(action==='status'){
    info=r;ticket=r.ticket;channel='email';stage='send';mail.value='';describe();
   }else if(action==='request'&&r.code==='SENT'){
    mode=r.channel_mode;challenge=r.challenge_id;stage='code';wait=Date.now()+60000;
    status.textContent='보낸 인증번호를 5분 안에 입력해 주세요.';
   }else if(r.code==='LINKED'){
    dispose();await o.done(r);return;
   }else status.textContent='연결 결과를 확인하지 못했습니다.';
   paint();(stage==='code'?code:stage==='address'?mail:submit).focus();
  }
  back.onclick=()=>{dispose();o.cancel()};
  submit.onclick=()=>act(stage==='code'?'confirm':stage==='send'?'request':o.direct?'verified_link':'status');
  resend.onclick=()=>act('request');
  box.onkeydown=e=>{if(e.key==='Enter'&&(e.target===code||e.target===mail)){e.preventDefault();e.stopPropagation();submit.click()}};
  paint();
  if(erp)mail.focus();
  else if(o.existing){
    const kind=o.existing;
    const label=kind==='kakao'?'카카오':'네이버';
    note.textContent='기존 계정으로 한 번 로그인하면 두 계정이 연결됩니다.';
    submit.textContent='기존 '+label+'로 로그인하고 연결하기';
    if(!o.canStart?.(kind)){
      submit.hidden=true;
      root.BrowserEnvGuard?.showLoginHelp(status,provider=>provider===kind);
      if(!status.textContent){status.hidden=false;status.textContent='기존 '+label+' 로그인을 이용할 수 있는 브라우저에서 다시 열어 주세요.';}
    }else{
      submit.onclick=async()=>{
        if(busy||!active())return;
        busy=true;submit.disabled=true;
        try{
          const {data,error}=await o.client.functions.invoke('social-account-merge',{body:{action:'arm',purpose:o.purpose,ticket},signal:ctl.signal});
          if(!active())return;
          if(error||!data?.ok||!data.return_id)throw Error();
          sessionStorage.setItem('coop.merge.return',data.return_id);
          o.login(kind);
        }catch{if(active()){status.textContent='연결을 시작하지 못했습니다. 닫고 다시 확인해 주세요.'}}
      };
      submit.focus();
    }
  }else act(o.direct?'verified_link':'status');
  return dispose;
 }
 root.CoopSocialMerge=Object.freeze({open});
})(window);
