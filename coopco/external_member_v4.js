(()=>{
  'use strict';
  const E=(tag,msg,cls)=>{const e=document.createElement(tag);if(msg!=null)e.textContent=msg;if(cls)e.className=cls;return e;};
  const btn=(msg,call)=>{const e=E('button',msg);e.type='button';e.onclick=call;return e;};
  const label=(msg,input)=>{const l=E('label',msg);l.append(input);return l;};
  const fmt=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
  const amount=(v,unit)=>v==null?'미기재':fmt.format(v)+unit;
  function input(name,type,pattern,max){
    const e=E('input');e.name=name;e.type=type;e.required=true;e.pattern=pattern;e.maxLength=max;return e;
  }
  function context(api,request,isCurrent,refreshed){
    let stopped=false;
    const live=()=>!stopped&&isCurrent();
    async function phoneCall(action,data){
      const {data:{session}}=await api.auth.getSession();
      if(!session||!live())throw new Error('로그인 상태를 확인해 주세요.');
      const response=await fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/functions/v1/coopco-phone-verify/'+action,
        {method:'POST',headers:{authorization:'Bearer '+session.access_token,'content-type':'application/json'},body:JSON.stringify(data),cache:'no-store'});
      return await response.json();
    }
    async function settings(box){
      box.hidden=false;box.replaceChildren(E('h2','휴대전화번호 본인 인증'));
      const status=E('p');status.setAttribute('role','status');box.append(status);
      try{
        const [phone,coops]=await Promise.all([request('coopco_get_phone_verification_status'),request('coopco_discover_external_coops')]);
        if(!live())return;
        if(!phone?.external_enabled||!phone.phone_otp_enabled){status.textContent='조합 자료 조회 준비 중';return;}
        let challenge=null;
        if(phone.verified){
          box.append(E('p','인증된 휴대전화 · ***-'+phone.phone_last4),
            btn('번호 인증 해제',async()=>{try{
              const result=await phoneCall('revoke',{});if(!live())return;
              if(result.ok)await refreshed();else status.textContent='인증을 해제하지 못했습니다.';
            }catch{if(live())status.textContent='인증을 해제하지 못했습니다.';}}));
        }
        const phoneValue=input('external-phone','tel','',40),otp=input('external-otp','text','[0-9]{6}',6);
        phoneValue.removeAttribute('pattern');phoneValue.dataset.phone='';
        otp.inputMode='numeric';otp.autocomplete='one-time-code';
        const otpForm=E('form');otpForm.hidden=true;otpForm.append(label('인증번호',otp),E('button','번호 확인','primary'));
        const phoneForm=E('form');phoneForm.append(label(phone.verified?'새 휴대전화번호':'휴대전화번호',phoneValue),E('button','인증번호 받기'));
        phoneForm.onsubmit=async e=>{
          e.preventDefault();if(!live())return;
          const send=phoneForm.querySelector('button');send.disabled=true;
          try{
            const out=await phoneCall('request',{phone:phoneValue.value});
            if(!live())return;
            if(out.ok){challenge=out.challenge_id;phoneValue.value='';otpForm.hidden=false;otp.focus();status.textContent='인증번호를 보냈습니다.';}
            else status.textContent=out.code==='OTP_RATE_LIMIT'?'요청 횟수 또는 대기 시간을 확인해 주세요.':'인증번호를 보내지 못했습니다.';
          }catch{if(live())status.textContent='인증번호를 보내지 못했습니다.';}
          finally{if(live())send.disabled=false;}
        };
        otpForm.onsubmit=async e=>{
          e.preventDefault();if(!live()||!challenge)return;
          const send=otpForm.querySelector('button');send.disabled=true;
          try{
            const out=await phoneCall('confirm',{challenge_id:challenge,code:otp.value});
            if(!live())return;
            otp.value='';
            if(out.ok){challenge=null;await refreshed();}
            else status.textContent='인증번호 또는 유효시간을 확인해 주세요.';
          }catch{if(live())status.textContent='번호를 확인하지 못했습니다.';}
          finally{if(live())send.disabled=false;}
        };
        box.append(phoneForm,otpForm);
        if(coops.length){
          const f=E('form');
          f.append(E('h3','조합이 올린 자료 조회'));
          for(const c of coops){
            const i=E('input');i.type='checkbox';i.name='external-coop';i.value=c.id;i.checked=c.consent_active;i.disabled=!phone.verified;
            f.append(label(c.name,i));
          }
          const submit=E('button','조회할 조합 저장','primary');submit.disabled=!phone.verified;f.append(submit);
          f.onsubmit=async e=>{
            e.preventDefault();if(!live()||!phone.verified)return;
            const save=f.querySelector('button');save.disabled=true;
            try{
              await request('coopco_save_external_coop_consents',{p_external_coop_ids:new FormData(f).getAll('external-coop')});
              if(live())status.textContent='조회할 조합을 저장했습니다.';
            }catch{if(live())status.textContent='조회할 조합을 저장하지 못했습니다.';}
            finally{if(live())save.disabled=false;}
          };
          if(!phone.verified)f.append(E('p','휴대전화번호를 먼저 인증해 주세요.'));
          box.append(f);
        }
      }catch{if(live())status.textContent='조합 자료 연결을 확인하지 못했습니다.';}
    }
    async function pending(box){
      try{
        const items=await request('coopco_list_pending_external_confirmations');
        if(!live())return;
        box.hidden=!items.length;
        box.replaceChildren(...(items.length?[E('h2','조합 자료 확인'),...items.map(item=>{
          const section=E('article',null,'record'), status=E('p');status.setAttribute('role','status');
          section.append(E('h3',item.coop_name),E('p',item.coop_name+'에서 확인 요청한 요약 자료가 있습니다. 조합으로부터 안내받은 1회용 확인 코드를 입력해 주세요.'),status);
          const reject=btn('내 자료 아님',()=>void reply(false,reject));
          async function reply(accept,button){
            if(!live())return;
            button.disabled=true;
            try{
              await request('coopco_respond_external_confirmation',{p_confirmation_id:item.id,p_accept:accept});
              if(live())await refreshed();
            }catch{if(live())status.textContent='자료를 반영하지 못했습니다. 확인 상태를 다시 조회해 주세요.';}
            finally{if(live())button.disabled=false;}
          }
          if(item.code_verified&&item.amounts){
            const a=item.amounts;
            section.append(E('p','기준일 '+item.as_of_date));
            if(a.funding_items?.length){
              for(const f of a.funding_items)section.append(E('p',f.product_name+' · 잔여 원금 '+amount(f.remaining_principal,'원')));
            }else section.append(E('p','출자금 '+amount(a.capital_amount,'원')+
              ' · 배당 '+amount(a.latest_dividend_amount,'원')+' · 발전량 '+amount(a.estimated_kwh,' kWh')));
            const approve=btn('본인 자료 맞음',()=>void reply(true,approve));approve.className='primary';
            const row=E('div',null,'actions');row.append(approve,reject);section.append(row);
          }else if(item.locked){
            status.textContent='코드 입력 횟수를 초과했습니다. 조합에 문의해 주세요.';
            section.append(reject);
          }else{
            const f=E('form'), code=input('confirmation-code','text','[0-9a-fA-F]{24}',24),
              verify=E('button','코드 확인');
            code.autocomplete='one-time-code';code.spellcheck=false;
            f.append(label('1회용 코드',code),verify);
            f.onsubmit=async e=>{
              e.preventDefault();if(!live())return;verify.disabled=true;
              try{
                const result=await request('coopco_verify_external_confirmation_code',{p_confirmation_id:item.id,p_code:code.value.trim()});
                if(!live())return;
                code.value='';
                if(result.ok)await pending(box);
                else status.textContent='코드가 일치하지 않거나 더 이상 사용할 수 없습니다.';
              }catch{if(live())status.textContent='코드를 확인하지 못했습니다.';}
              finally{if(live())verify.disabled=false;}
            };
            section.append(f,reject);
          }
          return section;
        })]:[]));
      }catch{if(live()){box.hidden=false;box.replaceChildren(E('p','조합 자료 확인 상태를 불러오지 못했습니다.'));}}
    }
    return {settings,pending,stop:()=>{stopped=true;}};
  }
  globalThis.CoopcoExternalMember=Object.freeze({context});
})();
