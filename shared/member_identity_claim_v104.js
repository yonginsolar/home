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
