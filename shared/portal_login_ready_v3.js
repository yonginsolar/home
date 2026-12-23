/* Generated member portal entry. Rebuild from the source paths below. */
/* shared/scroll_boundary.js */
/* Scroll boundary v1.0.0. No Auth, network, persistence, input edits or page reloads. */
(function(root){
 'use strict';
 if(root.CoopScrollBoundary)return;
 const doc=root.document,style=doc.createElement('style');
 style.id='coop-scroll-boundary';
 style.textContent='html,body{overscroll-behavior-y:none}';
 doc.head.append(style);
 let gesture=null;
 function editable(node){return !!node?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="slider"],[data-scroll-boundary-native]');}
 function clear(){gesture=null;}
 doc.addEventListener('touchstart',event=>{
  gesture=null;
  if(event.touches.length!==1||editable(event.target)||!root.getSelection?.()?.isCollapsed)return;
  const t=event.touches[0];gesture={id:t.identifier,x:t.clientX,y:t.clientY,target:event.target};
 },{passive:true,capture:true});
 doc.addEventListener('touchmove',event=>{
  const g=gesture;
  if(!g||event.touches.length!==1){gesture=null;return;}
  const t=event.touches[0];
  if(t.identifier!==g.id||editable(event.target)||!root.getSelection?.()?.isCollapsed)return;
  const dx=t.clientX-g.x,dy=t.clientY-g.y;
  // Only the downward vertical boundary gesture is cancelled. Upward scrolling,
  // horizontal photo swipes, pinch zoom, text selection and native inputs stay native.
  if(dy<=0||dy<=Math.abs(dx)*1.2||!event.cancelable)return;
  const scrolling=doc.scrollingElement||doc.documentElement;
  if(Math.max(scrolling.scrollTop,root.scrollY||0)>1)return;
  let node=g.target?.nodeType===1?g.target:g.target?.parentElement;
  while(node&&node!==scrolling&&node!==doc.body&&node!==doc.documentElement){
   if(node.scrollTop>1&&node.scrollHeight>node.clientHeight+1&&/^(auto|scroll|overlay)$/.test(root.getComputedStyle(node).overflowY))return;
   node=node.parentElement;
  }
  event.preventDefault();
 },{passive:false,capture:true});
 doc.addEventListener('touchend',clear,{passive:true,capture:true});
 doc.addEventListener('touchcancel',clear,{passive:true,capture:true});
 root.addEventListener('pagehide',clear);
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)clear();});
 root.CoopScrollBoundary=Object.freeze({version:'1.0.0'});
})(window);
;
/* shared/member_identity_claim_v104.js */
/* v1.0.4 — Explain the verified login email at confirmation. Memory-only; no automatic writes/retries. */
(function(root){
 'use strict';
 const messages={USE_EXISTING:"기존 계정으로 로그인한 뒤 내 정보에서 연결해 주세요.",CONFLICT_LINK:"이 소셜 계정은 이미 다른 회원 계정에 연결되어 있습니다.",NOT_MATCHED:'입력한 정보와 연결할 수 있는 조합원을 찾지 못했어요. 이름·주민등록번호·전화번호를 확인해 주세요.',INVALID_INPUT:'이름·주민등록번호·전화번호를 모두 확인해 주세요.',RATE_LIMITED:'확인이 여러 번 이어졌어요. 잠시 후 다시 시도해 주세요.',REQUEST_CHANGED:'연결 요청의 정보가 달라졌어요. 내용을 다시 확인해 주세요.',CONFLICT:'연결할 정보가 변경됐어요. 내용을 다시 확인해 주세요.'};
 let pendingOtp;
 function loadOtp(){
   if(root.CoopSocialMerge)return Promise.resolve(root.CoopSocialMerge);
   if(!pendingOtp)pendingOtp=new Promise((ok,fail)=>{
     const s=root.document.createElement('script');s.src='/shared/social_account_merge.js?v=cf-6cf521be6a76b54a8719100ac8fccf56';
     s.integrity='sha384-/S0KSah53TgKIq2OzkNybZrx7SXCS6PuNQQoOGw69YseATmWNDy48GNDCpGCvH/X';s.crossOrigin='anonymous';
     s.onload=()=>root.CoopSocialMerge?ok(root.CoopSocialMerge):fail(Error('OTP'));
     s.onerror=()=>{s.remove();fail(Error('OTP'))};root.document.head.append(s);
   }).catch(e=>{pendingOtp=null;throw e});
   return pendingOtp;
 }
 function create(options){
  const doc=root.document,drafts=new Map();let dialog,form,status,review,primary,recheck,continueButton,inputs={},opened=null,epoch=0,previous=null,authActor=String(options.getOwner()||'');
  const host=()=>String(options.getHost()||'').trim().toLowerCase(),key=()=>{const a=String(options.getOwner()||'');return a&&a===authActor?a+'|'+host():'';};
  const active=s=>!!s&&opened===s&&dialog?.open&&s.key===key(),busy=s=>s?.phase==='preparing'||!!s?.request&&['saving','unknown','checking','retry'].includes(s.phase);
  const saved=()=>{if(opened)for(const n of Object.keys(inputs))opened.values[n]=inputs[n].value;};
  function paint(){const s=opened;if(!active(s))return;const locked=busy(s)||s.phase==='success';for(const input of Object.values(inputs))input.readOnly=locked;
   status.textContent=s.message||'';status.setAttribute('role',s.error?'alert':'status');review.hidden=s.phase!=='review';
   primary.textContent=s.phase==='review'?'연결하기':s.phase==='retry'?'같은 요청으로 다시 시도':'입력 정보 확인';
   primary.hidden=s.phase==='success'||['unknown','checking'].includes(s.phase);primary.disabled=['saving','preparing'].includes(s.phase);primary.setAttribute('aria-busy',String(['saving','preparing'].includes(s.phase)));
   recheck.hidden=!['unknown','checking','retry'].includes(s.phase);recheck.disabled=s.phase==='checking';recheck.textContent=s.phase==='checking'?'결과 확인 중…':'결과 다시 확인';
   continueButton.hidden=s.phase!=='success';
   if(options.portal){
    form.querySelector('.claim-links').hidden=s.phase==='success';
    for(const b of form.querySelectorAll('.claim-links button'))b.disabled=locked;
   }
  }
  function suspend(restore=false){if(!dialog?.open)return;if(opened?.phase==='authorizing')opened.resetAuth?.();saved();if(opened.phase==='preparing'){opened.preparation=null;opened.phase='edit';opened.message='';}++epoch;dialog.close();opened=null;
   const target=previous;previous=null;if(restore&&target?.isConnected&&!target.disabled&&[doc.body,dialog,null].includes(doc.activeElement))target.focus({preventScroll:true});
  }
  function discard(){
   suspend(false);
   for(const s of drafts.values()){
    if(s.request){s.request.generation++;s.request.values={};s.request=null;}
    s.base={};s.values={};s.result=null;
   }
   drafts.clear();
   for(const field of Object.values(inputs))field.value='';
   if(status)status.textContent='';
   if(review)review.hidden=true;
  }
  function cancel(){
   if(!options.portal)return suspend(true);
   const complete=opened?.phase==='success';
   discard();
   if(complete)options.onContinue?.();else options.portal.cancel();
  }
  function startOtp(s,data){
    const view=epoch;const box=doc.createElement('div');
    form.hidden=true;dialog.append(box);box.textContent='인증 방법을 확인하고 있어요…';
    s.phase='authorizing';s.request=null;for(const k of Object.keys(inputs)){inputs[k].value='';s.values[k]=s.base[k]='';}
    const reset=()=>{s.stopAuth?.();s.stopAuth=null;s.resetAuth=null;box.remove();form.hidden=false;s.phase='edit';s.message='';s.error=false;paint()};
    s.resetAuth=reset;
    loadOtp().then(mod=>{
     if(!active(s)||view!==epoch)return;
     s.stopAuth=mod.open(box,{purpose:'social_merge',ticket:data.ticket,direct:!data.restricted,existing:data.existing,canStart:options.canStart,login:kind=>{if(active(s)&&view===epoch){reset();drafts.delete(s.key);suspend(false);options.login(kind)}},client:options.client,
       owner:options.getOwner,cancel:reset,done:async result=>{
        if(!active(s)||view!==epoch)return;
        reset();drafts.delete(s.key);suspend(false);
        await options.resume(result.provider);
       }});
    }).catch(()=>{if(active(s)&&view===epoch){reset();s.message='인증 화면을 열지 못했어요. 다시 시도해 주세요.';s.error=true;paint()}});
  }
  function known(s,request,response){if(s.request!==request||s.phase==='success'&&response?.data?.ok!==true)return;request.running=false;
   const data=response?.data;
   if(response?.error){const code=String(response.error.code||''),http=Number(response.status||response.error.status);if([401,403,429].includes(http)||/^PT40[1359]$|^42501$/.test(code)){
    s.phase=request.uncertain?'unknown':'edit';if(!request.uncertain)s.request=null;s.error=true;
    s.message=(http===429||code==='PT429'?'확인이 여러 번 이어졌어요. 잠시 후 다시 확인해 주세요.':http===401||code==='PT401'?'로그인한 이메일을 다시 인증한 뒤 확인해 주세요.':'현재 계정에서 확인할 수 없어요. 로그인 상태를 확인해 주세요.')+(request.uncertain?' 이전 연결 결과는 아직 확인되지 않았어요. 결과 다시 확인을 눌러 주세요.':'');
   }else{request.uncertain=true;s.phase='unknown';s.message='연결 결과를 확인하지 못했어요. 결과 다시 확인을 눌러 주세요.';s.error=true;}
   }else if(data?.ok===true){s.phase='success';s.result=data;s.message='계정을 연결했어요.';s.error=false;
   }else if(data?.code==='LINK_CHECK'&&active(s)&&options.resume){startOtp(s,data);return;
   }else if(data?.ok===false){s.phase='edit';s.request=null;s.message=messages[data.code]||'연결을 완료하지 못했어요. 잠시 후 다시 확인해 주세요.';s.error=true;
   }else{request.uncertain=true;s.phase='unknown';s.message='연결 결과를 확인하지 못했어요. 결과 다시 확인을 눌러 주세요.';s.error=true;}
   paint();
  }
  async function send(s,retry=false){if(s.key!==key()||!active(s)||s.phase!==(retry?'retry':'review'))return;saved();const view=epoch;
   let request=s.request;
   if(!retry){let id,coop;const preparation={};s.preparation=preparation;try{id=root.crypto.randomUUID();coop=options.getCoop?.();if(!coop){s.phase='preparing';s.message='가입한 조합을 확인하고 있어요…';paint();let deadline;try{const r=await Promise.race([Promise.resolve(options.client.rpc('get_public_signup_context')),new Promise((_,reject)=>{deadline=root.setTimeout(()=>reject(Error('CLAIM_CONTEXT_TIMEOUT')),8000);})]);if(r.error)throw Error('CLAIM_CONTEXT_FAILED');coop=(Array.isArray(r.data)?r.data[0]:r.data)?.coop_id;}finally{root.clearTimeout(deadline);}}if(!coop)throw Error('CLAIM_CONTEXT_FAILED');}catch{if(s.preparation!==preparation||s.key!==key()||view!==epoch||!active(s))return;s.preparation=null;s.phase='edit';s.error=true;s.message='연결 요청을 준비하지 못했어요. 다시 확인해 주세요.';paint();return;}
    if(s.preparation!==preparation||s.key!==key()||view!==epoch||!active(s))return;s.preparation=null;
    request={id,values:{name:s.values.name,rrn:s.values.rrn+'-'+s.values.rrnTail,phone:s.values.phone},actor:s.key.split('|')[0],coop,running:false,generation:0,uncertain:false};s.request=request;
   }
   if(!request||request.running)return;request.running=true;const generation=++request.generation;s.phase='saving';s.error=false;s.message='기존 조합원 계정에 연결하고 있어요…';paint();
   const pending=Promise.resolve().then(()=>{if(s.key!==key()||epoch!==view||!active(s)){if(s.request===request&&generation===request.generation&&s.phase!=='success'){s.phase=request.uncertain?'unknown':'edit';if(!request.uncertain)s.request=null;s.message=request.uncertain?'이전 연결 결과는 아직 확인되지 않았어요. 결과 다시 확인을 눌러 주세요.':'';s.error=false;request.running=false;paint();}return null;}return options.client.rpc('claim_member_by_identity',{p_name:request.values.name,p_rrn:request.values.rrn,p_phone:request.values.phone,p_request_key:request.id,p_actor:request.actor,p_coop:request.coop});});
   let timer;const timeout=new Promise(resolve=>{timer=root.setTimeout(()=>{if(s.request===request&&generation===request.generation&&request.running&&s.phase!=='success'){request.running=false;request.uncertain=true;s.phase='unknown';s.message='응답이 늦어지고 있어요. 입력을 유지한 채 연결 결과를 확인할 수 있어요.';paint();}resolve();},15000);});
   const settled=pending.then(r=>{if(r&&(generation===request.generation||r.data?.ok===true))known(s,request,r);},()=>{if(generation===request.generation)known(s,request,{error:{}});}).finally(()=>root.clearTimeout(timer));
   await Promise.race([settled,timeout]);
  }
  async function check(){const s=opened;if(!active(s)||!s.request||s.phase==='checking')return;const request=s.request,view=epoch;s.phase='checking';s.message='이전 연결 결과를 확인하고 있어요…';paint();
   let timer;try{const response=await Promise.race([Promise.resolve(options.client.rpc('get_member_identity_claim_result',{p_request_key:request.id,p_actor:request.actor,p_coop:request.coop})),new Promise((_,reject)=>{timer=root.setTimeout(()=>reject(Error('CLAIM_RESULT_TIMEOUT')),8000);})]);
    if(s.request!==request||s.phase==='success')return;
    if(response.error)throw Error('CLAIM_RESULT_FAILED');
    if(response.data?.state==='linked'||response.data?.state==='failed')known(s,request,{data:response.data});
    else{request.running=false;s.phase=response.data?.state==='not_recorded'?'retry':'unknown';s.message=s.phase==='retry'?'아직 결과가 확인되지 않았어요. 같은 요청으로 다시 시도할 수 있어요.':'아직 처리 결과를 기다리고 있어요. 잠시 후 결과를 다시 확인해 주세요.';s.error=false;paint();}
   }catch{if(s.request===request&&s.phase!=='success'){s.phase='unknown';s.error=true;s.message='연결 결과를 불러오지 못했어요. 다시 확인해 주세요.';paint();
     if(active(s)&&view===epoch&&[recheck,doc.body].includes(doc.activeElement))recheck.focus({preventScroll:true});
   }}finally{root.clearTimeout(timer);}
  }
  function setup(){if(dialog)return;
   const style=doc.createElement('style');style.textContent='.member-identity-claim{box-sizing:border-box;width:min(520px,calc(100vw - 24px));max-height:calc(100dvh - 24px);border:1px solid #94a3b8;border-radius:18px;padding:22px;background:#fff;color:#172033;overflow:auto;font:inherit;word-break:keep-all;overflow-wrap:anywhere}.member-identity-claim::backdrop{background:#0f172a80}.member-identity-claim *{box-sizing:border-box}.member-identity-claim header{display:flex;align-items:start;justify-content:space-between;gap:12px}.member-identity-claim h2{font-size:1.2em;line-height:1.5;margin:0}.member-identity-claim p{line-height:1.65}.member-identity-claim label{display:block;font-weight:600;margin-top:14px}.member-identity-claim input{display:block;width:100%;min-width:0;font:inherit;padding:11px;border:1px solid #94a3b8;border-radius:8px;background:#fff;color:#172033}.member-identity-claim .claim-rrn{display:grid;grid-template-columns:minmax(0,6fr) auto minmax(0,7fr);gap:.4em;align-items:center}.member-identity-claim button{font:inherit;min-height:44px;padding:9px 13px;border:1px solid #64748b;border-radius:9px;background:#fff;color:#172033;cursor:pointer}.member-identity-claim button[data-primary]{background:#166534;color:#fff;border-color:#166534}.member-identity-claim footer{display:flex;flex-wrap:wrap;gap:9px;margin-top:18px}.member-identity-claim .claim-links{display:flex;justify-content:center;flex-wrap:wrap;align-items:center;gap:0 12px;margin-top:12px;font-size:.86em;border-top:1px solid #e2e8f0}.member-identity-claim .claim-links :is(button,a){padding:10px 0;border:0;color:#375169;text-decoration:underline}.member-identity-claim :focus-visible{outline:3px solid #2563eb;outline-offset:2px}.member-identity-claim [hidden]{display:none!important}.member-identity-claim input[readonly]{background:#f1f5f9}.member-identity-claim [role=alert]{color:#9f1239}';doc.head.append(style);
   dialog=doc.createElement('dialog');dialog.className='member-identity-claim';dialog.setAttribute('aria-labelledby','member-identity-claim-title');dialog.setAttribute('aria-describedby','member-identity-claim-help');
   const header=doc.createElement('header'),title=doc.createElement('h2'),close=doc.createElement('button');title.id='member-identity-claim-title';title.textContent=options.portal?'처음 방문하셨네요! 조합원 정보 연결':'기존 조합원 계정 연결';close.type='button';close.textContent='×';close.setAttribute('aria-label','닫기');close.onclick=cancel;header.append(title,close);dialog.append(header);
   const help=doc.createElement('p');help.id='member-identity-claim-help';help.textContent=options.portal?'가입하신 조합원 정보와 한 번만 연결하면 출자금·배당·증명서를 바로 확인하실 수 있어요.':'조합원 명부의 이름·주민등록번호·전화번호가 모두 일치하면 로그인 계정을 연결할 수 있어요.';dialog.append(help);
   if(options.portal){const methods=doc.createElement('div');methods.dataset.identityMethods='';methods.hidden=true;dialog.append(methods);}
   form=doc.createElement('form');form.noValidate=true;form.autocomplete='off';
   const pair=doc.createElement('div');pair.className='claim-rrn';
   function edited(){const s=opened;if(!active(s)||busy(s)||s.phase==='success')return;saved();s.phase='edit';s.request=null;s.error=false;s.message='';paint();}
   for(const [name,label,type,max]of [['name','이름','text',100],['rrn','주민등록번호','password',6],['rrnTail','주민등록번호 뒤 7자리','password',7],['phone','전화번호','tel',20]]){
    const input=doc.createElement('input');input.id='member-identity-claim-'+(name==='rrnTail'?'rrn-tail':name);input.type=type;input.maxLength=max;input.required=true;input.autocomplete='off';if(name!=='name')input.inputMode='numeric';inputs[name]=input;
    if(name==='rrnTail'){
     const dash=doc.createElement('span');dash.textContent='-';dash.setAttribute('aria-hidden','true');input.setAttribute('aria-label',label);pair.append(dash,input);
    }else{
     const l=doc.createElement('label');l.htmlFor=input.id;l.textContent=label;form.append(l);if(name==='rrn'){form.append(pair);pair.append(input);}else form.append(input);
    }
    if(name==='phone')input.dataset.phone='';
    if(type==='password')input.dataset.numberParts='member-identity-claim-rrn member-identity-claim-rrn-tail';
    input.addEventListener('input',event=>{
     if(input.readOnly||!active(opened))return;
     if(name==='rrn'&&!event.isComposing&&/^\d{6}$/.test(input.value)&&input.selectionStart===6&&doc.activeElement===input)inputs.rrnTail.focus();
     edited();
    });
    if(type==='password')input.addEventListener('paste',event=>{
     if(input.readOnly||!active(opened)||!event.clipboardData||event.defaultPrevented)return;
     const raw=event.clipboardData.getData('text/plain').trim();
     if(/^\d{6}[- ]?\d{7}$/.test(raw)){
      event.preventDefault();inputs.rrn.value=raw.slice(0,6);inputs.rrnTail.value=raw.slice(-7);edited();inputs.rrnTail.focus();inputs.rrnTail.setSelectionRange(7,7);
     }else if(!/^\d+$/.test(raw)||raw.length+input.value.length-(input.selectionEnd-input.selectionStart)>max){
      event.preventDefault();edited();opened.error=true;opened.message=messages.INVALID_INPUT;paint();
     }
    });
   }
   inputs.rrnTail.addEventListener('keydown',event=>{
    if(event.key==='Backspace'&&!inputs.rrnTail.readOnly&&!inputs.rrnTail.value){event.preventDefault();const n=inputs.rrn.value.length;inputs.rrn.focus();inputs.rrn.setSelectionRange(n,n);}
   });
   review=doc.createElement('p');review.hidden=true;review.textContent='명부 이메일과 로그인할 때 인증한 이메일이 다르면 인증한 이메일로 변경됩니다. 명부 이메일이 비어 있으면 계정만 연결합니다.';form.append(review);
   status=doc.createElement('p');status.setAttribute('aria-live','polite');form.append(status);
   const actions=doc.createElement('footer');primary=doc.createElement('button');primary.type='submit';primary.dataset.primary='';recheck=doc.createElement('button');recheck.type='button';recheck.onclick=check;continueButton=doc.createElement('button');continueButton.type='button';continueButton.textContent='내 정보 보기';continueButton.onclick=()=>{const s=opened;if(!active(s)||s.phase!=='success')return;const result=s.result;if(options.portal)discard();else suspend(false);options.onContinue?.(result);};actions.append(primary,recheck,continueButton);form.append(actions);if(options.portal){
    const links=doc.createElement('div');links.className='claim-links';
    const button=(text,fn)=>{const b=doc.createElement('button');b.type='button';b.textContent=text;
      b.onclick=()=>{if(active(opened)&&!busy(opened)){discard();fn();}};links.append(b);};
    button('가입 이메일로 인증하기',options.portal.email);
    const office=doc.createElement('a');office.href='/#contact';office.target='_blank';office.rel='noopener noreferrer';office.textContent='사무국 문의하기';links.append(office);
    button('다른 계정으로 로그인',options.portal.logout);
    form.append(links);
   }
   dialog.append(form);doc.body.append(dialog);
   form.onsubmit=event=>{event.preventDefault();const s=opened;if(!active(s)||['saving','preparing','unknown','checking','success'].includes(s.phase))return;
    if(s.phase==='review'||s.phase==='retry'){send(s,s.phase==='retry');return;}
    saved();if(!s.values.name.trim()||!/^[0-9]{6}$/.test(s.values.rrn)||!/^[0-9]{7}$/.test(s.values.rrnTail)||!/^0[0-9]{8,10}$/.test(s.values.phone.replace(/[ ()+.-]/g,''))){s.error=true;s.message=messages.INVALID_INPUT;paint();return;}
    s.phase='review';s.error=false;s.message='';paint();primary.focus({preventScroll:true});};
   dialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});
   dialog.addEventListener('keydown',e=>{e.stopPropagation();if(e.key!=='Tab')return;const nodes=[...dialog.querySelectorAll('button,input')].filter(n=>!n.disabled&&!n.hidden&&n.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(!first)return;if(e.shiftKey&&doc.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&doc.activeElement===last){e.preventDefault();first.focus();}});
  }
  function open(prefill={}){const k=key();if(!k)return false;setup();if(dialog.open&&opened?.key===k)return true;if(dialog.open)suspend(false);
   const existing=drafts.get(k),s=existing||{key:k,values:{name:'',rrn:'',phone:''},phase:'edit',message:'',error:false};drafts.set(k,s);
   if(!existing){for(const n of Object.keys(s.values))s.values[n]=String(prefill[n]||'');const digits=s.values.rrn.replace(/[ -]/g,'');s.values.rrn=digits.slice(0,6);s.values.rrnTail=digits.slice(6);s.values.phone=root.ERPNumberInput.phone(s.values.phone);s.base={...s.values};}
   if(s.phase==='review')s.phase='edit';opened=s;++epoch;previous=doc.activeElement;for(const n of Object.keys(inputs))inputs[n].value=s.values[n];dialog.showModal();paint();(busy(s)?recheck:inputs.name).focus({preventScroll:true});return true;
  }
  options.client.auth?.onAuthStateChange?.((event,session)=>{const actor=String(session?.user?.id||'');if(actor!==authActor){if(options.portal)discard();else suspend(false);authActor=actor;}});
  doc.addEventListener('visibilitychange',()=>{if(!options.portal&&doc.hidden&&opened?.phase!=='authorizing')suspend(false);});root.addEventListener('pagehide',()=>options.portal?discard():suspend(false));
  root.addEventListener('beforeunload',e=>{const s=drafts.get(key());if(s&&(busy(s)||s.phase!=='success'&&Object.keys(s.values).some(n=>s.values[n]!==s.base[n]))){e.preventDefault();e.returnValue='';}});
  return Object.freeze({open,suspend,discard,busy:()=>busy(drafts.get(key()))});
 }
 root.MemberIdentityClaim=Object.freeze({create,loadOtp});
})(window);
;
/* shared/coop_routes_v1_1.js */
/* CoopRoutes v1.1.0 — address generation only; access is checked by the destination. */
(function attachCoopRoutes(global) {
  'use strict';

  const paths = Object.freeze({
    documents: '/minutes/minutes_view',
    signature: '/minutes/minutes_sign',
    meeting: '/minutes/meeting_workspace',
    minutesAdmin: '/minutes/admin_minutes',
    memberPortal: '/membermanage'
  });
  const docKeys = Object.freeze({ minute: 'minuteId', notice: 'noticeId', library: 'libraryId' });
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

  function recordId(kind, value) {
    if (value == null || (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint')) return '';
    if (typeof value === 'number' && !Number.isSafeInteger(value)) return '';
    const text = String(value).trim();
    if (kind === 'notice') {
      if (!/^\d{1,19}$/.test(text)) return '';
      const id = text.replace(/^0+/, '');
      return id && (id.length < 19 || id <= '9223372036854775807') ? id : '';
    }
    return uuid.test(text) ? text.toLowerCase() : '';
  }

  function parseOrigin(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return '';
      return url.origin;
    } catch (_) { return ''; }
  }

  function route(path, params, hash, origin) {
    const prefix = origin == null || origin === '' ? '' : parseOrigin(origin);
    if (origin && !prefix) return '';
    const query = params.toString();
    return prefix + path + (query ? '?' + query : '') + (hash || '');
  }

  function pathname(value) {
    try {
      const text = typeof value === 'string' ? value : value?.pathname;
      if (!text) return '';
      return new URL(text, 'https://coop-route.invalid/').pathname.replace(/\/+$/, '').replace(/\.html$/i, '');
    } catch (_) { return ''; }
  }

  function readDocument(search) {
    const params = new URLSearchParams(search);
    for (const [kind, key] of [['minute', 'minuteId'], ['minute', 'id'], ['notice', 'noticeId'], ['library', 'libraryId']]) {
      const id = recordId(kind, params.get(key));
      if (id) return { kind, id };
    }
    return null;
  }

  function documentRoute({kind = 'minute', id, mode = 'direct', tab, origin} = {}) {
    if (!['direct', 'list', 'erp', 'embed', 'executive'].includes(mode)) return '';
    if (!Object.hasOwn(docKeys, kind) || (mode === 'executive' && kind !== 'minute')) return '';
    const docId = recordId(kind, id);
    if ((id != null && id !== '' && !docId) || (mode === 'executive' && !docId)) return '';
    const params = new URLSearchParams();
    if (mode === 'direct') params.set('portal', '1');
    if (mode === 'embed') params.set('portalEmbed', '1');
    if (mode === 'erp' || mode === 'executive') params.set('erpWorkspace', 'documents');
    if (docId) params.set(docKeys[kind], docId);
    if (tab && mode !== 'executive') params.set('tab', String(tab));
    return route(paths.documents, params, mode === 'executive' ? '#board-material' : '', origin);
  }

  function signature({id, mode = 'member', origin} = {}) {
    if (mode !== 'erp' && mode !== 'member') return '';
    const minuteId = recordId('minute', id);
    if (id != null && id !== '' && !minuteId) return '';
    const params = new URLSearchParams();
    if (mode === 'erp') params.set('erpWorkspace', 'signature');
    if (minuteId) params.set('minuteId', minuteId);
    return route(paths.signature, params, '', origin);
  }

  function minutesAdmin({scope, tab, origin} = {}) {
    const params = new URLSearchParams();
    if (scope) params.set('scope', String(scope));
    if (tab) params.set('tab', String(tab));
    return route(paths.minutesAdmin, params, '', origin);
  }

  function meeting({id, type, stage = 'resume', params: options, hash, origin} = {}) {
    const packageId = recordId('minute', id);
    if (id != null && id !== '' && (!packageId || (type !== 'board' && type !== 'assembly'))) return '';
    const params = new URLSearchParams(options);
    for (const key of ['package_id', 'assembly', 'boardFlow', 'assemblyFlow', 'stage']) params.delete(key);
    if (packageId) {
      params.set(type === 'assembly' ? 'assemblyFlow' : 'boardFlow', packageId);
      params.set('stage', /^[a-z][a-z0-9_-]{0,39}$/i.test(stage) ? stage : 'resume');
    }
    const fragment = hash && /^#?[a-z][a-z0-9_-]{0,63}$/i.test(hash) ? '#' + hash.replace(/^#/, '') : '';
    return route(paths.meeting, params, fragment, origin);
  }

  function login(next) {
    // Accept only a same-origin document path. This does not grant the session access.
    const own = parseOrigin(global.location?.origin);
    if (!own || typeof next !== 'string' || /[\\\u0000-\u0020\u007f]/.test(next)) return paths.memberPortal;
    try {
      const dest = new URL(next, own);
      if (dest.origin !== own || dest.username || dest.password || pathname(dest) !== paths.documents) return paths.memberPortal;
      const record = readDocument(dest.search);
      const erp = dest.searchParams.get('erpWorkspace') === 'documents';
      const mode = erp && record?.kind === 'minute' && dest.hash === '#board-material' ? 'executive'
        : erp ? 'erp' : record ? 'direct' : 'list';
      const canonical = documentRoute({...record, mode});
      return route(paths.memberPortal, new URLSearchParams({next: canonical}), '');
    } catch (_) { return paths.memberPortal; }
  }

  function cleanTask(value, base=global.location?.origin) {
    try {
      const own=new URL(base), target=new URL(value,own);
      if (!/^https?:$/.test(own.protocol) || target.origin!==own.origin || target.username || target.password || target.pathname.startsWith('//')) return '';
      if (target.pathname==='/erp/index.html' || target.pathname==='/erp/index') target.pathname='/erp/';
      else if (/^\x2f(?:erp|minutes|vote)\x2f[A-Za-z0-9_/-]+\.html$/.test(target.pathname)
        || /^\x2f(?:membermanage|member_audit)\.html$/.test(target.pathname)) {
        target.pathname=target.pathname.slice(0,-5);
      }
      return target.pathname+target.search+target.hash;
    } catch (_) { return ''; }
  }

  global.CoopRoutes = Object.freeze({
    paths,
    cleanTask,
    document: documentRoute,
    readDocument,
    signature,
    meeting,
    minutesAdmin,
    login,
    isDocument: value => pathname(value) === paths.documents,
    isSignature: value => pathname(value) === paths.signature,
    isMeeting: value => pathname(value) === paths.meeting,
    isMemberPortal: value => pathname(value) === paths.memberPortal
  });
})(typeof window === 'undefined' ? globalThis : window);
;
/* erp/erp_read_write_deadline_v1_1.js */
/* v1.0.0 — Bound read-only ERP requests, including transports that ignore abort. */
(function(root) {
    'use strict';
    function run(work, {timeoutMs = 10000, signal: parentSignal} = {}) {
        const controller = new AbortController();
        let timer;
        const aborted = () => new DOMException('조회가 중단됐습니다.', 'AbortError');
        let cancel;
        const stop = new Promise((_, reject) => {
            cancel = () => { reject(aborted()); controller.abort(); };
            if (parentSignal?.aborted) { cancel(); return; }
            parentSignal?.addEventListener('abort', cancel, {once:true});
            timer = setTimeout(() => {
                reject(Object.assign(new Error('ERP_READ_TIMEOUT'), {code:'ERP_READ_TIMEOUT'}));
                controller.abort();
            }, timeoutMs);
        });
        const read = Promise.resolve().then(() => {
            if (controller.signal.aborted) throw aborted();
            return work(controller.signal);
        });
        return Promise.race([read, stop]).finally(() => {
            clearTimeout(timer);
            parentSignal?.removeEventListener('abort', cancel);
        });
    }
    function query(request, signal) {
        return signal && typeof request?.abortSignal === 'function' ? request.abortSignal(signal) : request;
    }
    // Opt in only for idempotent reads. Keep the original deadline and owner.
    async function initialRead(build, signal, current = () => true) {
        const transient = r => r?.status === 503 || r?.error?.status === 503 ||
            r?.code === 'PGRST002' || r?.error?.code === 'PGRST002';
        const read = () => query(build(), signal);
        try {
            const result = await read();
            if (!transient(result)) return result;
        } catch (err) {
            if (!transient(err)) throw err;
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        if (signal?.aborted || !current()) throw new DOMException('조회가 중단됐습니다.', 'AbortError');
        return read();
    }
    root.ERPReadDeadline = Object.freeze({run, query, initialRead});

    // Hold the original intent before dispatch. A timeout releases the UI,
    // not the receipt: even a transport that ignores cancellation may commit.
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const knownRejections = new Set(['22007','22023','23502','23503','23505','23514','42501','P0001','PT409']);
    async function send(build, timeoutMs = 10000) {
        let request;
        try { request = build(); }
        catch (error) { return {state:'not_sent',error}; }
        if (typeof request?.retry !== 'function') return {state:'not_sent'};
        let timer;
        try {
            const result = await Promise.race([
                Promise.resolve(request.retry(false)),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })
            ]);
            if (result && !result.error && result.status >= 200 && result.status < 300)
                return {state:'acknowledged',data:result.data};
            if (result?.status >= 400 && result.status < 500 && knownRejections.has(result.error?.code))
                return {state:'rejected',error:result.error};
            return {state:'unknown',error:result?.status>=400&&result.status<500?result.error:undefined};
        } catch (_) { return {state:'unknown'}; }
        finally { clearTimeout(timer); }
    }

    function store(key, valid) {
        const read = () => {
            if (!key) return {entry:null,blocked:true};
            try {
                const raw = root.localStorage.getItem(key);
                if (!raw) return {entry:null,blocked:false};
                const entry = JSON.parse(raw);
                if (!uuid.test(entry?.request || '') || !valid(entry)) throw Error('WRITE_RESULT_RECEIPT');
                return {entry,blocked:false};
            } catch (_) { return {entry:null,blocked:true}; }
        };
        const matches = entry => {
            const saved = read().entry;
            return !!saved && saved.request === entry?.request && JSON.stringify(saved) === JSON.stringify(entry);
        };
        const replace = (previous, entry) => {
            try {
                if (!matches(previous) || previous.request !== entry.request || !valid(entry)) return false;
                root.localStorage.setItem(key,JSON.stringify(entry));
                return matches(entry);
            } catch (_) { return false; }
        };
        const clear = entry => {
            try {
                if (!matches(entry)) return false;
                root.localStorage.removeItem(key);
                return true;
            } catch (_) { return false; }
        };
        const claim = async (facts,current) => {
            const create = () => {
                const state = read();
                if (!current() || state.blocked || state.entry || !valid(facts)) return null;
                const entry = {...facts,request:root.crypto.randomUUID()};
                root.localStorage.setItem(key,JSON.stringify(entry));
                return matches(entry) ? entry : null;
            };
            try {
                return typeof root.navigator.locks?.request === 'function'
                    ? await root.navigator.locks.request(key,create) : create();
            } catch (_) { return null; }
        };
        return {read,claim,replace,clear,matches};
    }
    async function hash(value) {
        const buffer = await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
        return Array.from(new Uint8Array(buffer),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
    root.ERPWriteResult = Object.freeze({send,store,hash});
    // Shared request recovery for new writers. Neither a timeout, an HTTP error
    // nor an empty list is evidence that a dispatched request was not accepted.
    root.ERPRecoverableWrite = Object.freeze({
        create({key, valid, verify, timeoutMs = 10000}) {
            const saved = store(key,valid);
            function settle(entry, data, current) {
                if (!current()) return {state:'cancelled'};
                if (data?.state==='processing') return {state:'processing'};
                if (!(data?.state==='not_received' || data?.state==='saved' && verify(entry,data))) return {state:'unknown'};
                if (!saved.clear(entry)) {
                    const now = saved.read();
                    if (now.entry || now.blocked) return {state:'unknown'};
                }
                return {state:data.state,data,entry};
            }
            async function start(facts, current, build) {
                const entry = await saved.claim(facts,current);
                if (!entry) return {state:current()?'blocked':'cancelled'};
                if (!current()) { saved.clear(entry); return {state:'cancelled'}; }
                const outcome = await send(() => build(entry),timeoutMs);
                if (outcome.state==='not_sent') {
                    saved.clear(entry);
                    return {state:current()?'not_sent':'cancelled'};
                }
                if (!current()) return {state:'cancelled'};
                if (outcome.state==='acknowledged') return settle(entry,outcome.data,current);
                return {state:'unknown',error:outcome.error};
            }
            async function confirm(current, build) {
                const {entry,blocked} = saved.read();
                if (!entry) return {state:blocked?'blocked':'none'};
                try {
                    const response = await run(signal => {
                        if (!current()) throw new Error('SCOPE_CHANGED');
                        const request=build(entry);
                        return query(typeof request?.retry==='function'?request.retry(false):request,signal);
                    },{timeoutMs});
                    if (response?.error) throw response.error;
                    return settle(entry,response?.data,current);
                } catch (_) { return {state:current()?'unknown':'cancelled'}; }
            }
            return Object.freeze({read:saved.read,start,confirm});
        }
    });
})(window);
;
/* shared/child_direct_consent.js */
/* v1.0.7 — Refresh the current owned request after a shared result read. */
(function () {
  'use strict';
  let opening = false, current = null, dialog = null;
  const tasks = new Map();
  let revision = 0;
  const valid = ctx => { try { return ctx?.isCurrent === undefined || (typeof ctx.isCurrent === 'function' && ctx.isCurrent() === true); } catch (_) { return false; } };
  const messages = {
    CHILD_GUARDIAN_REQUIRED: '법정대리인 본인의 정조합원 계정으로 신청해 주세요.',
    CHILD_GUARDIAN_PHONE_REQUIRED: '법정대리인 계정의 휴대전화번호를 먼저 확인해 주세요.',
    CHILD_CONSENT_EXPIRED: '동의 화면의 유효시간이 지났습니다. 닫은 뒤 다시 확인해 주세요.',
    CHILD_AGE_INVALID: '가입 신청자의 생년월일을 확인해 주세요. 이 메뉴는 만 19세 미만 신청용입니다.',
    INVALID_BIRTH_DATE: '생년월일을 정확하게 입력해 주세요.',
    CHILD_CONSENT_REQUIRED: '필수 동의 항목을 모두 확인해 주세요.',
    CHILD_ALREADY_REGISTERED: '이미 등록된 신청자입니다. 연결된 계정 목록을 확인해 주세요.',
    CHILD_REQUEST_CHANGED: '이미 접수된 신청과 내용이 다릅니다. 신청 내역을 확인해 주세요.',
    INVALID_CHILD_EMAIL: '가입 신청자의 이메일 형식을 확인해 주세요.',
    DUPLICATE_CHILD_EMAIL: '이미 사용 중인 이메일입니다. 기존 계정 연결을 확인해 주세요.',
    CHILD_CAPITAL_INVALID: '출자금은 10만원 이상, 1만원 단위로 입력해 주세요.'
  };
  function errorText(error) { return window.CoopMemberCapital?.errorMessage(error) || messages[error?.message] || '접수 결과를 확인하지 못했습니다. 같은 화면에서 다시 확인하면 중복 접수되지 않습니다.'; }
  function close() {
    const ctx=current,focus=document.activeElement,inside=dialog?.contains(focus);
    clear();
    const family = document.getElementById('familyModalOverlay');
    if (family) family.style.display = 'flex';
    if(ctx?.task.phase==='failed'){tasks.delete(ctx.owner);keep(ctx.task,true);}
    if(inside&&valid(ctx)&&ctx.returnFocus?.isConnected)ctx.returnFocus.focus({preventScroll:true});
  }
  function clear() {
    ++revision; opening = false;
    for(const r of tasks.values()){let same=false;try{const a=JSON.parse(r.owner),b=JSON.parse(r.getOwner?.()||'null');same=Array.isArray(a)&&Array.isArray(b)&&a[0]===b[0]&&a[1]===b[1];}catch(_){}if(!same){r.data=null;r.lastBodyKey=null;r.consented=false;r.bodyMatches=false;}}
    dialog?.remove(); dialog = null; current = null;
  }
  function clearScope(){
    for(const [owner,r]of tasks){
      if(r.pending||['saving','unknown','not_recorded','registered'].includes(r.phase)){r.data=null;r.lastBodyKey=null;r.consented=false;r.bodyMatches=false;}
      else tasks.delete(owner);
    }
    clear();
  }
  function node(tag, text, className) {
    const el = document.createElement(tag); if (text) el.textContent = text; if (className) el.className = className; return el;
  }
  const key = options => options.owner || 'current-child-form';
  const normalized = data => Object.freeze({...data,rrn2:String(data?.rrn2||'').charAt(0)});
  const dataKey = data => JSON.stringify(['name','rrn1','rrn2','email','capital','relationship','bank','acc'].map(k=>normalized(data)[k]));
  function keep(r,remove=false){try{const k='coop-child-direct:v1:'+r.owner;if(remove){if(sessionStorage.getItem(k)===r.id)sessionStorage.removeItem(k);}else sessionStorage.setItem(k,r.id);}catch(_){/* Memory and the existing exit warning remain. */}}
  function restore(options){try{const id=sessionStorage.getItem('coop-child-direct:v1:'+key(options));if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id||''))return null;
    const r={id,owner:key(options),manager:options.parentId,client:options.client,getOwner:options.getOwner,phase:'unknown',pending:false,everUnknown:true};tasks.set(r.owner,r);return r;
  }catch(_){return null;}}
  const owned = ctx => current===ctx&&dialog&&valid(ctx)&&tasks.get(ctx.owner)===ctx.task;
  const ambiguous = response => !response?.error||response.status===0||response.status>=500||/fetch|network|timeout|abort/i.test(String(response.error?.message||''))||(!response.status&&!response.error?.code&&!/^[A-Z][A-Z0-9_]{3,}$/.test(String(response.error?.message||'')));
  function render(r){const ctx=current;if(!ctx||ctx.task!==r||!owned(ctx))return;
    const status=document.getElementById('childDirectError'),submit=document.getElementById('childDirectSubmit'),read=document.getElementById('childDirectResult'),readFocused=document.activeElement===read;
    status.textContent=r.readPromise?'접수 결과를 확인하고 있습니다.':r.phase==='saving'?'신청을 처리하고 있습니다.':r.phase==='unknown'?'접수 결과를 아직 확인하지 못했습니다. 결과를 다시 확인해 주세요.':r.phase==='registered'?(r.bodyMatches!==false&&r.data&&dataKey(r.data)===dataKey(ctx.data)?'이 신청이 접수되었습니다.':'이전 신청이 접수되었습니다. 현재 작성한 신청은 아직 제출하지 않았습니다.'):r.phase==='not_recorded'?'접수 내역이 확인되지 않았습니다. 입력 내용을 다시 확인해 주세요.':r.phase==='unavailable'?'이전 신청의 준비 정보가 만료되었습니다. 입력 내용을 다시 확인해 주세요.':r.message||'';
    status.className=['ready','registered','saving','not_recorded'].includes(r.phase)?'small mt-3':'text-danger small mt-3';
    submit.textContent=r.phase==='registered'?'접수 확인':['not_recorded','unavailable'].includes(r.phase)?'입력 내용 다시 확인':'동의하고 신청 접수';
    document.getElementById('childDirectClose').textContent=['ready','failed'].includes(r.phase)?'취소':'닫기';
    submit.disabled=!!r.readPromise||(r.pending&&r.phase!=='registered')||['saving','unknown'].includes(r.phase);
    read.hidden=!['saving','unknown','not_recorded'].includes(r.phase);read.setAttribute('aria-disabled',String(!!r.readPromise));read.setAttribute('aria-busy',String(!!r.readPromise));
    for(const id of ['privacy','membership','guardian']){const input=document.getElementById('childDirect-'+id);if(input)input.disabled=!['ready','failed'].includes(r.phase);}
    if(readFocused&&read.hidden&&!submit.disabled)submit.focus({preventScroll:true});
  }
  async function finish(ctx){if(!owned(ctx))return;const r=ctx.task,same=r.bodyMatches!==false&&!!r.data&&dataKey(r.data)===dataKey(ctx.data);
    tasks.delete(r.owner);keep(r,true);clear();
    if(same)await ctx.onSuccess();else{const family=document.getElementById('familyModalOverlay');if(family)family.style.display='flex';ctx.onError('이전 신청이 접수되었습니다. 현재 작성한 신청은 아직 제출하지 않았습니다.');const b=document.getElementById('btnModalYes');if(b)b.textContent='확인';}
  }
  function check(r){if(r.readPromise)return r.readPromise;const writeRevision=r.writeRevision||0;let timer;
    const request=Promise.race([Promise.resolve().then(()=>r.client.rpc('get_child_direct_request_result',{p_request_id:r.id,p_manager_id:r.manager})),new Promise(resolve=>{timer=setTimeout(()=>resolve({error:{message:'RESULT_TIMEOUT'},status:0}),15000);})]).then(response=>{
      if((r.writeRevision||0)!==writeRevision)return;
      if(r.phase==='registered')return;
      if(response?.error){r.phase='unknown';r.everUnknown=true;return;}
      const value=response?.data;
      if(value?.state==='registered')r.phase='registered';
      else if(value?.state==='not_recorded'&&!r.pending){r.phase='not_recorded';r.request=value.request||r.request;}
      else if(value?.state==='unavailable'&&!r.pending)r.phase='unavailable';else r.phase='unknown';
    },()=>{if((r.writeRevision||0)===writeRevision&&r.phase!=='registered'){r.phase='unknown';r.everUnknown=true;}}).finally(()=>{clearTimeout(timer);if(r.readPromise===request)r.readPromise=null;render(r);});
    r.readPromise=request;render(r);return request;
  }
  async function open(options) {
    // Cached older portal HTML also loads this versioned helper. Its existing
    // owner/profile functions provide the same boundary, never a shared key.
    options={...options,owner:options.owner||(typeof getFamilyRegistrationOwner==='function'?getFamilyRegistrationOwner():''),parentId:options.parentId||(typeof getActiveMemberProfileId==='function'?getActiveMemberProfileId():null),getOwner:options.getOwner||(()=>typeof getFamilyRegistrationOwner==='function'?getFamilyRegistrationOwner():'')};
    if(!options.owner||!options.parentId){if(valid(options))options.onError('로그인 정보를 다시 확인해 주세요.');return;}
    if (opening || dialog || !valid(options)) return;
    const serial = ++revision;
    opening = true;
    try {
      let task=tasks.get(key(options))||restore(options),data,error;
      if(task){data=task.request||{request_id:task.id,terms:{},version:''};}
      else ({data,error}=await options.client.rpc('child_direct_registration', { p_action: 'prepare', p_data: {} }));
      if (serial !== revision || !valid(options)) return;
      if (error) throw error;
      if (!data?.request_id || (!task&&(!data.terms||!data.version))) throw new Error('CHILD_REQUEST_UNAVAILABLE');
      const applicationNotice=options.loadApplicationNotice?await options.loadApplicationNotice():options.applicationNotice;
      if (serial !== revision || !valid(options)) return;
      // Only a masked display identifier is sent; the remaining RR number is never retained.
      if(!task){task={id:data.request_id,owner:key(options),manager:options.parentId,client:options.client,getOwner:options.getOwner,request:data,phase:'ready',pending:false};tasks.set(task.owner,task);}
      const recover=!['ready','failed'].includes(task.phase);
      if(!recover&&task.data&&dataKey(task.data)!==dataKey(options.data)){task.consented=false;}
      current = { ...options, owner:key(options),data:normalized(options.data),request:data,task,returnFocus:document.activeElement };
      const family = document.getElementById('familyModalOverlay'); if (family) family.style.display = 'none';
      dialog = node('div'); dialog.id = 'childDirectConsentDialog';
      dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'childDirectTitle');
      Object.assign(dialog.style, {position:'fixed',inset:'0',zIndex:'2100',background:'rgba(0,0,0,.6)',display:'flex',alignItems:'center',justifyContent:'center',padding:'16px'});
      const card = node('div'); Object.assign(card.style,{background:'var(--theme-surface, #fff)',color:'var(--theme-text, #212529)',padding:'24px',borderRadius:'16px',maxWidth:'650px',width:'100%',maxHeight:'calc(100dvh - 32px)',overflowY:'auto',boxSizing:'border-box',wordBreak:'keep-all',overflowWrap:'anywhere'});
      const title = node('h2','미성년자 가입·법정대리인 동의','h5 fw-bold'); title.id = 'childDirectTitle'; card.append(title);
      const shown=task.data||current.data;card.append(node('p',recover&&!task.data?'이전 신청의 접수 결과를 확인해 주세요.':`${recover?'이전 신청: ':''}${shown.name} · 신청 출자금 ${Number(shown.capital).toLocaleString('ko-KR')}원 · 관계: ${shown.relationship}`,'fw-bold'));
      const labels = {privacy:'개인정보 수집·이용',membership:'가입·출자 동의',guardian:'법정대리인 확인',notice:'동의 접수 안내'};
      for (const [key, label] of Object.entries(labels)) { card.append(node('h3',label,'h6 fw-bold mt-3'),node('p',data.terms[key],'small')); }
      if(typeof applicationNotice==='string'&&applicationNotice){const notice=node('p',applicationNotice,'small mt-3');notice.dataset.applicationNotice='';card.append(notice);}
      card.append(node('p',`안내받을 법정대리인 휴대전화번호 끝 4자리: ${data.phone_tail}`,'small'));
      for (const [id,label] of [['privacy','신청자의 개인정보 수집·이용에 동의합니다.'],['membership','위 신청 내용과 출자금액을 확인하고 가입·출자에 동의합니다.'],['guardian','본인은 적법한 법정대리인이며 위 확인 내용에 동의합니다.']]) {
        const wrap = node('label',null,'d-flex gap-2 my-3 small');
        const input = node('input'); input.type='checkbox'; input.id=`childDirect-${id}`; input.className='form-check-input flex-shrink-0';input.checked=!!task.consented;
        wrap.append(input,node('span',`(필수) ${label}`)); card.append(wrap);
      }
      const errorEl=node('p',null,'text-danger small'); errorEl.id='childDirectError'; errorEl.setAttribute('role','alert'); card.append(errorEl);
      const actions=node('div',null,'d-flex flex-wrap gap-2');
      const cancel=node('button','취소','btn btn-outline-secondary'); cancel.type='button';cancel.id='childDirectClose'; cancel.onclick=close;
      const submit=node('button','동의하고 신청 접수','btn btn-primary flex-grow-1'); submit.type='button'; submit.id='childDirectSubmit'; submit.onclick=send;
      const read=node('button','결과 다시 확인','btn btn-outline-primary');read.type='button';read.id='childDirectResult';read.onclick=()=>owned(current)&&check(task);
      for(const button of [cancel,submit,read]){button.style.minHeight='44px';button.style.whiteSpace='normal';button.style.maxWidth='100%';}
      cancel.textContent=recover?'닫기':'취소';actions.append(cancel,submit,read); card.append(actions); dialog.append(card); document.body.append(dialog);render(task);(submit.disabled?cancel:submit).focus();
      if(recover&&!task.request)check(task);
    } catch(error) { if (serial === revision && valid(options)) options.onError(errorText(error)); } finally { if (serial === revision) opening=false; }
  }
  async function send() {
    if (!current) return;
    if (!valid(current)) { clear(); return; }
    const ctx=current,r=ctx.task;
    if(r.phase==='registered')return finish(ctx);
    if(r.pending||r.readPromise)return;
    if(['saving','unknown'].includes(r.phase))return check(r);
    if(['not_recorded','unavailable'].includes(r.phase)){
      if(r.request?.expired){r.phase='failed';r.message=messages.CHILD_CONSENT_EXPIRED;render(r);return;}
      if(r.phase==='unavailable'){tasks.delete(r.owner);keep(r,true);clear();document.getElementById('familyModalOverlay').style.display='flex';return;}
      r.phase='ready';r.consented=!!r.consented&&!!r.data&&dataKey(r.data)===dataKey(ctx.data);r.data=null;clear();document.getElementById('familyModalOverlay').style.display='flex';return open(ctx);
    }
    const consent = ['privacy','membership','guardian'].every(id=>document.getElementById(`childDirect-${id}`)?.checked);
    const errorEl=document.getElementById('childDirectError');
    if (!consent) { errorEl.textContent=messages.CHILD_CONSENT_REQUIRED; return; }
    const d=ctx.data,body=dataKey(d);if(r.lastBodyKey&&r.lastBodyKey!==body)r.bodyMatches=false;else if(!r.lastBodyKey)r.bodyMatches=!r.everUnknown;r.lastBodyKey=body;
    r.data=d;r.consented=true;r.pending=true;r.phase='saving';r.writeRevision=(r.writeRevision||0)+1;keep(r);render(r);
    const focus=document.activeElement;let timer;
    const operation=Promise.resolve().then(()=>owned(ctx)?ctx.client.rpc('child_direct_registration',{p_action:'submit',p_data:{request_id:r.id,version:ctx.request.version,name:d.name,rrn_display:`${d.rrn1}-${d.rrn2}******`,email:d.email||'',capital:d.capital,relationship:d.relationship,bank:d.bank||'',acc:d.acc||'',privacy_agreed:true,membership_agreed:true,guardian_declared:true}}):{error:{code:'CHILD_REQUEST_CONTEXT_CHANGED',message:'CHILD_REQUEST_CONTEXT_CHANGED'},status:409}).then(async response=>{
      r.pending=false;
      if(response?.data?.ok&&!response.error){r.phase='registered';r.bodyMatches=true;}else if(r.phase!=='registered'){r.everUnknown=r.everUnknown||ambiguous(response);r.phase=r.everUnknown?'unknown':'failed';r.message=errorText(response?.error);if(r.phase==='failed')keep(r,true);}
      render(r);if(owned(ctx)&&r.phase==='registered'&&document.activeElement===focus&&!focus?.matches('input,textarea,select,[contenteditable="true"]'))await finish(ctx);
    },()=>{r.pending=false;r.everUnknown=true;if(r.phase!=='registered')r.phase='unknown';render(r);});
    r.waiter=Promise.race([operation,new Promise(resolve=>{timer=setTimeout(()=>{if(r.pending&&r.phase!=='registered'){r.everUnknown=true;r.phase='unknown';render(r);}resolve();},15000);})]).finally(()=>clearTimeout(timer));return r.waiter;
  }
  document.addEventListener('keydown',event=>{
    if(!dialog||document.getElementById('customModalOverlay')?.style.display==='flex')return;
    if(event.key==='Escape'){event.preventDefault();close();return;}
    if(event.key==='Tab'){const nodes=[...dialog.querySelectorAll('button,input')].filter(n=>!n.disabled&&!n.hidden),first=nodes[0],last=nodes.at(-1);if(!first)return;if(event.shiftKey&&(!nodes.includes(document.activeElement)||document.activeElement===first)){event.preventDefault();last.focus();}else if(!event.shiftKey&&(!nodes.includes(document.activeElement)||document.activeElement===last)){event.preventDefault();first.focus();}}
  });
  window.addEventListener('beforeunload',event=>{if([...tasks.values()].some(r=>r.getOwner?.()===r.owner&&(r.pending||['saving','unknown','not_recorded'].includes(r.phase)))){event.preventDefault();event.returnValue='';}});
  window.ChildDirectConsent=Object.freeze({open,clear,clearScope});
  document.addEventListener('DOMContentLoaded',()=>{
    const host=String(window.CoopRouteGuard?.getPublicRuntimeHost?.()||location.hostname||'').toLowerCase();
    if(!['www.yonginsolar.kr','yonginsolar.kr','localhost','127.0.0.1'].includes(host))return;
    const rrn=document.getElementById('newFamRrn2');
    if(rrn){rrn.maxLength=1;rrn.placeholder='뒤 첫 숫자';rrn.inputMode='numeric';rrn.setAttribute('aria-label','주민등록번호 뒷자리 첫 숫자만 입력');}
  });
})();
;
/* shared/modal_scroll.js */
/* Modal scroll v1.0.0. Geometry only: no focus, input, Auth, network or persistence changes. */
(function(root){'use strict';
 if(root.CoopModalScroll)return;
 const doc=root.document,selector='.modal.show,dialog[open],[role="dialog"],.modal-overlay,.custom-modal-overlay,.center-modal,.modal-backdrop';
 const repaired=new Map(),fileRooms=new Set();let queued=false,reset=false;
 const sheet=doc.createElement('style');sheet.textContent=`
 .coop-scroll-repaired{overflow-y:auto!important}
 .coop-scroll-repaired .modal-content,.coop-scroll-repaired .coop-scroll-card,dialog.coop-scroll-repaired{
  box-sizing:border-box;max-height:calc(100vh - 16px)!important;max-height:calc(100dvh - 16px)!important;overflow-y:auto!important;display:block!important}
 .coop-scroll-repaired .modal-content>form,.coop-scroll-repaired .coop-scroll-card>form{display:block!important;min-height:0!important;overflow:visible!important}
 .coop-scroll-repaired .modal-body{height:auto!important;max-height:none!important;overflow-y:visible!important;flex:none!important}
 .coop-scroll-repaired .modal-body>.sticky-top{position:static!important}
 .coop-file-room[type="file"]{height:auto!important;min-height:calc(1.5em + .75rem + 2px)!important}
 `;doc.head.append(sheet);
 function visible(e){const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&s.display!=='none'&&s.visibility!=='hidden'&&e.getAttribute('aria-hidden')!=='true';}
 function clear(e){const card=repaired.get(e);e.classList.remove('coop-scroll-repaired');card?.classList.remove('coop-scroll-card');repaired.delete(e);}
 function scan(){queued=false;
  for(const e of repaired.keys())if(reset||!e.isConnected||!visible(e))clear(e);
  for(const e of fileRooms)if(reset||!e.isConnected||!e.getBoundingClientRect().height){e.classList.remove('coop-file-room');fileRooms.delete(e);}reset=false;
  for(const e of doc.querySelectorAll(selector)){
   if(!visible(e)||e.closest('.participation-image-lightbox')||e.matches('.modal-backdrop')&&!e.children.length)continue;
   for(const input of e.querySelectorAll('input[type="file"]'))if(input.clientHeight>0&&input.scrollHeight>input.clientHeight+4){input.classList.add('coop-file-room');fileRooms.add(input);}
   if(repaired.has(e))continue;
   if(e.closest('.coop-scroll-repaired'))continue;
   const card=e.querySelector('.modal-content')||e.firstElementChild||e;
   const nodes=[e,card,...e.querySelectorAll('.modal-body,.modal-content>form')];
   const clipped=nodes.some(n=>n.clientHeight>0&&n.scrollHeight>n.clientHeight+4&&/^(hidden|clip)$/.test(getComputedStyle(n).overflowY))||
    [...e.querySelectorAll('.modal-body')].some(n=>n.clientHeight>0&&n.scrollHeight>n.clientHeight+4&&[...n.children].some(c=>getComputedStyle(c).position==='sticky'&&c.getBoundingClientRect().height>=n.clientHeight-4));
   if(clipped){if(card!==e)card.classList.add('coop-scroll-card');repaired.set(e,card===e?null:card);e.classList.add('coop-scroll-repaired');}
  }
 }
 function schedule(){if(queued)return;queued=true;root.requestAnimationFrame(scan);}
 function start(){
  new MutationObserver(records=>{if(records.some(r=>r.type==='childList'||r.oldValue!==r.target.getAttribute(r.attributeName)))schedule();})
   .observe(doc.body,{subtree:true,childList:true,attributes:true,attributeOldValue:true,attributeFilter:['class','style','hidden','open','aria-hidden']});
  for(const event of ['shown.bs.modal','hidden.bs.modal','close'])doc.addEventListener(event,schedule,true);
  root.addEventListener('resize',()=>{reset=true;schedule();});schedule();
 }
 root.CoopModalScroll=Object.freeze({version:'1.0.0',refresh:schedule});
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
