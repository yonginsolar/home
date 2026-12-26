// Loaded only with the existing "내 정보 · 알림 설정" tab.
(function(root){
 'use strict';
 let view,version=0;
 function clear(){
   version++;
   view?.drop();
   view=null;
 }
 function mount(ctx,initial){
   const host=document.getElementById('staffMailRoot');
   if(!host||!ctx.same())return;
   if(view?.owner===ctx.owner){
     view.update(initial);
     return;
   }
   clear();
   const node=document.createElement('div');
   node.className='telegram-connect-card mt-3';
   node.innerHTML=`<div class="d-flex justify-content-between align-items-center mb-2">
     <h3 class="h6 fw-bold m-0">이메일 알림</h3>
     <span id="staffMailBadge" class="badge bg-secondary">확인 중</span>
    </div>
    <div id="staffMailSaved" class="small text-break mb-2"></div>
    <div id="staffMailForm" hidden>
     <label for="staffMailMode" class="small form-label">수신 방법</label>
     <select id="staffMailMode" class="form-select">
      <option value="off">받지 않음</option>
      <option value="profile">등록된 이메일</option>
      <option value="custom">다른 이메일 직접 입력</option>
     </select>
     <div class="small text-break mt-2" id="staffProfileMail"></div>
     <div id="staffMailNew" class="mt-2" hidden>
      <label for="staffMailInput" class="small form-label">수신 이메일</label>
      <input id="staffMailInput" type="email" inputmode="email" autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="254" class="form-control" placeholder="name@example.org">
     </div>
     <div id="staffMailVerify" class="mt-2" hidden>
      <label for="staffMailCode" class="small form-label">인증번호 6자리</label>
      <input id="staffMailCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="form-control">
     </div>
    </div>
    <div class="small mt-2" role="status" aria-live="polite" id="staffMailHint"></div>
    <div class="d-flex flex-wrap gap-2 mt-2">
     <button id="staffMailApply" class="btn btn-sm btn-primary" type="button">저장</button>
     <button id="staffMailAgain" class="btn btn-sm btn-outline-secondary" type="button" hidden>인증번호 다시 받기</button>
    </div>`;
   host.replaceChildren(node);
   const get=id=>node.querySelector('#staffMail'+id);
   const mode=get('Mode'),email=get('Input'),code=get('Code'),btn=get('Apply'),again=get('Again'),hint=get('Hint');
   let data=null,busy=false,reload=false,challenge=null,dead=false;
   const same=()=>!dead&&ctx.same()&&node.isConnected;
   function status(text='',error=false){hint.classList.toggle('text-danger',error);hint.textContent=text;}
   function reset(){challenge=null;code.value='';status();}
   const dirty=()=>data&&(mode.value!==data.mode||(mode.value==='custom'&&email.value.trim()!==data.custom));
   function paint(){
     const custom=mode.value==='custom',profile=mode.value==='profile';
     for(const el of [mode,email,code,again])el.disabled=busy||reload;
     get('Form').hidden=!data;
     get('New').hidden=!custom;
     get('Verify').hidden=again.hidden=!custom||!challenge||reload;
     document.getElementById('staffProfileMail').textContent=profile&&(!data?.profile||data.mode!=='profile')?(data?.profile||'내 정보에 이메일을 등록하거나 다른 이메일을 입력해 주세요.'):'';
     btn.textContent=reload?'다시 불러오기':custom&&dirty()?challenge?'인증하고 저장':'인증번호 받기':'저장';
     btn.disabled=busy||(!reload&&(!dirty()||(profile&&!data?.profile)));
   }
   function markUnavailable(msg){
     get('Saved').textContent='';get('Badge').textContent='확인 실패';get('Badge').className='badge bg-secondary';
     status(msg||'수신 설정을 불러오지 못했습니다.',true);
   }
   function fail(msg){
     data=null;reload=true;reset();email.value='';
     markUnavailable(msg);paint();
   }
   const owned=v=>v&&v.emp===ctx.emp&&v.coop===ctx.coop&&(!ctx.actor||v.owner===ctx.actor);
   function show(value){
     if(!owned(value)||!['profile','custom','off'].includes(value.mode)
        ||typeof value.profile!=='string'||typeof value.custom!=='string')return fail();
     data=value;reload=false;reset();mode.value=data.mode;email.value=data.custom;
     const dest=data.mode==='custom'?data.custom:data.mode==='profile'?data.profile:'';
     get('Badge').textContent=dest?'수신 중':data.mode==='profile'?'주소 확인 필요':'꺼짐';
     get('Badge').className=dest?'badge bg-success':'badge bg-secondary';
     get('Saved').textContent=dest;
     paint();
   }
   async function run(resend=false){
     if(!same()||busy||!ctx.visible()||(!resend&&btn.disabled))return;
     const target=email.value.trim();
     const asking=!reload&&mode.value==='custom'&&(!challenge||resend);
     if(asking&&(!email.validity.valid||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target))){
       status('수신 이메일을 확인해 주세요.',true);email.focus();return;
     }
     if(!asking&&!reload&&challenge&&!/^\d{6}$/.test(code.value)){
       status('인증번호 6자리를 입력해 주세요.',true);code.focus();return;
     }
     version++;busy=true;paint();status(reload?'불러오는 중입니다.':asking?'인증번호를 보내는 중입니다.':'저장 중입니다.');
     try{
       if(reload){const v=await ctx.read();if(same())show(v);return;}
       if(asking){
         const r=await ctx.send({email:target,coop:ctx.coop,revision:data.revision});
         if(!same())return;
         if(r.result==='STALE')return fail('다른 창에서 알림 설정이 변경됐습니다. 최신 설정을 확인해 주세요.');
         if(r.result==='RATE'){status('인증번호는 1분 간격으로 시간당 5회까지 받을 수 있습니다.',true);return;}
         if(!r.challenge||!['SENT','UNCERTAIN'].includes(r.result)){
           status(r.result==='INVALID'?'이메일 주소를 확인해 주세요.':'인증번호를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.',true);return;
         }
         reset();challenge=r.challenge;
         status(r.result==='UNCERTAIN'?'발송 결과를 확인하지 못했습니다. 메일이 왔다면 인증번호를 입력해 주세요.':'인증번호를 보냈습니다. 유효시간 10분.');
       }else{
         const result=await ctx.save({p_coop:ctx.coop,p_mode:mode.value,p_revision:data.revision,p_challenge:challenge,p_code:challenge?code.value:null});
         if(!same())return;
         if(result.error==='STALE')return fail('다른 창에서 알림 설정이 변경됐습니다. 최신 설정을 확인해 주세요.');
         if(result.error==='EXPIRED'){reset();status('인증번호를 새로 받아 주세요.',true);return;}
         if(result.error==='CODE'){code.value='';status('인증번호가 맞지 않습니다.',true);return;}
         if(result.error==='PROFILE')return fail('등록된 이메일을 다시 확인해 주세요.');
         show(result);
         if(data)status(data.mode==='off'?'개인 이메일 알림을 껐습니다.':'저장했습니다.');
       }
     }catch(e){
       if(!same())return;
       if(reload||e?.code==='42501'||e?.status===403||e?.status===401)fail();
       else status(asking?'메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.':'저장 결과를 확인하지 못했습니다. 다시 저장해 주세요.',true);
     }finally{
       busy=false;if(same())version++;
       if(same()){paint();if(challenge&&!reload&&ctx.visible())code.focus();}
     }
   }
   mode.onchange=email.oninput=()=>{reset();paint();};
   btn.onclick=()=>run();again.onclick=()=>run(true);
   email.onkeydown=code.onkeydown=ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();btn.click();}};
   view={owner:ctx.owner,drop(){dead=true;data=null;challenge=null;email.value=code.value='';node.remove();},
     update(v){
       if(busy)return;
       if(!dirty()||(v&&!owned(v)))return show(v);
       if(!v)markUnavailable();
     },
     profile(v){if(!busy&&data&&typeof v==='string'&&data.profile!==v){version++;data.profile=v;if(!dirty())show(data);else paint();}}};
   show(initial);
 }
 root.ERPStaffMail=Object.freeze({mount,clear,profile(v){view?.profile(v);},
   // A Telegram refresh shares the read, not the lifetime of a mail operation.
   snapshot(){const start=version;return ()=>version===start;}
 });
})(window);
