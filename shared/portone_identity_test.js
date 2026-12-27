// PortOne V2 · KG이니시스 심사용. 가입·로그인 상태와 독립된 브라우저 응답만 표시한다.
(() => {
  'use strict';
  const panel = document.getElementById('portone-identity-test-panel');
  if (!panel || panel.hidden) return;

  const button = panel.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  const sdkUrl = 'https://cdn.portone.io/v2/browser-sdk.js';
  const label = button.textContent;
  let pending = null;
  const scenario = panel.querySelector('#review-case');
  const outcome = panel.querySelector('#review-outcome');
  const reset = panel.querySelector('#review-reset');
  // null means the trial cookie has not been checked in this document;
  // in particular a mobile cancellation has no verification response.
  let memberUntil = null;
  let resumeOnShow = false;
  let revision = 0;
  let channel;
  function connect() {
    try {
      channel = new BroadcastChannel('portone-review-v1');
      channel.onmessage = ({data}) => {
        if(data!=='reset' && data!=='changed') return;
        revision++;
        memberUntil = data==='reset' ? 0 : null;
        if (!pending && scenario.value==='member' && !scenario.disabled) choose();
      };
    } catch { channel = null; }
  }
  connect();
  window.addEventListener('pagehide',()=>{channel?.close();channel=null;});
  let expiry;
  function clearTrial() {
    resumeOnShow=false;
    clearTimeout(expiry);
    outcome.replaceChildren();
    outcome.hidden = reset.hidden = true;
    button.hidden = false;
  }
  function showTrial(message) {
    outcome.hidden=false;
    const heading=document.createElement('strong');
    heading.className='d-block text-success mb-1';
    heading.textContent=message;
    outcome.replaceChildren(heading);
  }
  function showMember(first=false) {
    button.hidden=true;
    reset.hidden=false;
    showTrial(first?'기존 조합원 · 최초 본인인증 완료':'기존 조합원 · 본인인증 완료');
    outcome.append('같은 브라우저에서 최초 인증 후 15분간 재방문을 시험할 수 있습니다.');
    clearTimeout(expiry);
    expiry=setTimeout(()=>{ memberUntil=0; clearTrial(); status.textContent=''; }, Math.max(0,memberUntil-Date.now()));
  }
  function choose() {
    if (!pending) button.disabled=!button.onclick;
    clearTrial();
    status.textContent='';
    retry.hidden=true;
    retry.onclick=null;
    if(scenario.value!=='member') return;
    if(memberUntil>Date.now()) showMember();
    else if (memberUntil===null) void syncMember();
  }
  // One explicit check on entry after an unverified return. Reuse the
  // issued ticket for the next click, never poll a hidden or idle tab.
  async function syncMember() {
    if (pending || scenario.value!=='member' || memberUntil!==null) return;
    button.hidden=button.disabled=true;
    status.textContent='기존 인증 상태 확인 중…';
    resumeOnShow=document.hidden;
    if (resumeOnShow) return;
    const attempt=pending={}, seen=revision;
    scenario.disabled=true;
    try {
      const ticket=await server('prepare');
      if (pending!==attempt) return;
      if (seen!==revision) return;
      if (ticket.status!=='prepared') {
        status.textContent='기존 인증 상태를 확인하지 못했습니다.';
        retry.onclick=()=>{ retry.hidden=true; status.textContent=''; void syncMember(); };
        retry.hidden=false;
        button.hidden=true;
        return;
      }
      status.textContent='';
      prepared={...ticket,time:Date.now()};
      button.hidden=false;
      memberUntil=ticket.remaining>0 ? Date.now()+ticket.remaining : 0;
      if (memberUntil) showMember();
    } finally {
      if (pending===attempt) {
        pending=null;
        scenario.disabled=false;
        button.disabled=!button.onclick;
        if(seen!==revision) choose();
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden && resumeOnShow) void syncMember();
  });
  scenario.onchange=choose;
  // The live application and its draft are separate. Preview fields have no
  // form owner, submit action, identity-number suffix or duplicate checks.
  function prefill({name,birthDate,gender,phoneNumber}) {
    showTrial('신규 가입 · 가상 정보 자동 입력');
    const form=document.getElementById('joinForm');
    if (!form) return showTrial('가입 양식을 준비하지 못했습니다. 다시 시도해 주세요.');
    // Reuse the signup input layout, without binding the real form's validation,
    // inline handlers, IDs or applicant values to this preview.
    function field(title,ids,values) {
      const group=document.createElement('fieldset');
      group.className='mt-2';
      const legend=document.createElement('legend');
      legend.className='float-none small fw-bold mb-1';
      legend.textContent=title;
      group.append(legend);
      const row=document.createElement('div');
      row.className='d-flex gap-2 align-items-center';
      const parts=ids.map(id=>'trial-'+id);
      ids.forEach((id,i)=>{
        const original=form.querySelector('#'+id);
        const input=document.createElement('input');
        input.id=parts[i];
        input.type=original.type;
        input.className=original.className;
        input.readOnly=true;
        input.autocomplete='off';
        input.setAttribute('aria-label',title+(ids.length>1?' '+(i+1):''));
        if (original.maxLength>0) input.maxLength=original.maxLength;
        if (ids.length>1) input.dataset.numberParts=parts.join(' ');
        input.value=values[i];
        if(id==='rrn2') input.placeholder='뒷자리 제외';
        if(i) row.append('–');
        row.append(input);
      });
      group.append(row);
      outcome.append(group);
    }
    field('이름 (실명)',['userName'],[name]);
    const summary=document.createElement('div');
    summary.className='form-text';
    summary.textContent='생년월일 '+birthDate+' · '+(gender==='FEMALE'?'여성':'남성');
    outcome.append(summary);
    field('주민등록번호 앞자리',['rrn1','rrn2'],[birthDate.slice(2).replaceAll('-',''),'']);
    field('연락처',['p1','p2','p3'],ERPNumberInput.phone(phoneNumber).split('-'));
  }
  reset.onclick=async()=>{
    if(pending) return;
    const attempt=pending={};
    scenario.disabled=reset.disabled=true;
    try {
      const result=await server('trial-reset');
      if(pending!==attempt) return;
      if(result.status==='reset'){
        memberUntil=0;
        channel?.postMessage('reset');
        choose();
      }
      else status.textContent='초기화하지 못했습니다. 다시 시도해 주세요.';
    } finally {
      if(pending===attempt) {pending=null;scenario.disabled=reset.disabled=false;}
    }
  };

  function showResult(result, expectedId, failed = false) {
    const { identityVerificationId: id, code, message } = result || {};
    const lines = [];
    if (failed || code) {
      const cancelled = /cancel|취소/i.test([code, message].join(' '));
      lines.push(cancelled ? '본인인증 테스트 취소' : '본인인증 테스트 실패');
    } else if (!id || (expectedId && id !== expectedId)) {
      lines.push('테스트 응답을 확인할 수 없습니다. 다시 시도해 주세요.');
    } else {
      lines.push('본인인증 테스트 응답 완료');
    }
    if (id) lines.push('identityVerificationId: ' + id);
    if (code) lines.push('code: ' + code);
    if (message) lines.push('message: ' + message);
    status.textContent = lines.join('\n');
  }

  const labels = {
    name:'이름', phoneNumber:'휴대전화번호', birthDate:'생년월일', gender:'성별',
    isForeigner:'외국인 여부', ci:'CI', di:'DI', operator:'통신사', id:'고객 ID', email:'이메일',
  };
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn btn-outline-secondary w-100 mt-2';
  retry.hidden = true;
  retry.textContent = '서버에서 다시 확인';
  status.after(retry);

  async function server(action, id) {
    const headers = {'Content-Type':'application/json','X-Review-Action':action};
    if (id) headers['X-Review-Id'] = id;
    if (action==='check' && scenario.value) headers['X-Review-Trial']=scenario.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 13000);
    try {
      const res = await fetch('/api/signup/portone-test', {
        method:'POST', headers, credentials:'same-origin', redirect:'error',
        cache:'no-store', referrerPolicy:'no-referrer', signal:controller.signal,
      });
      if (res.status === 403) return {status:'invalid'};
      if (res.ok) return await res.json();
    } catch { /* The browser result remains visible during network errors. */ }
    finally { clearTimeout(timer); }
    return {status:'unavailable'};
  }

  async function verify(id) {
    if (pending || !id) return;
    clearTrial();
    scenario.disabled=true;
    const attempt = pending = {};
    button.disabled = true;
    retry.hidden = true;
    const line = '\nidentityVerificationId: ' + id;
    status.textContent = '테스트 응답 완료 · 서버 확인 중…' + line;
    try {
      const seen=revision;
      const result = await server('check',id);
      if (result.trial==='new' && !document.getElementById('joinForm') && document.readyState==='loading') {
        await new Promise(done=>document.addEventListener('DOMContentLoaded',done,{once:true}));
      }
      if (pending !== attempt) return;
      if (result.status === 'verified' && Array.isArray(result.fields)) {
        if (scenario.value) {
          if (scenario.value==='member' && ['first','existing'].includes(result.trial)) {
            if(result.trial==='first') channel?.postMessage('changed');
            if(seen===revision || result.trial==='first') {
              memberUntil=Date.now()+result.remaining;
              showMember(result.trial==='first');
            }
          } else if(scenario.value==='new' && result.trial==='new' && result.form) {
            if(seen===revision) memberUntil=result.remaining>0 ? Date.now()+result.remaining : 0;
            prefill(result.form);
          }
          else showTrial(result.trial==='incomplete'?'인증 항목이 부족해 확인을 보류했습니다.':'가상 명부를 확인하지 못했습니다.');
        }
        const provided = [], absent = [];
        for (const [key,label] of Object.entries(labels)) {
          (result.fields.includes(key) ? provided : absent).push(label);
        }
        status.textContent = ['본인인증 테스트 · 서버 확인 완료 (VERIFIED)',
          '제공: ' + (provided.join(' · ') || '없음'),
          absent.length ? '미제공: ' + absent.join(' · ') : '',
          line.trim()].filter(Boolean).join('\n');
      } else if (result.status === 'invalid') {
        status.textContent = '이 브라우저에서 확인할 수 없는 요청입니다. 테스트를 다시 시작해 주세요.' + line;
      } else if (result.status === 'failed') {
        status.textContent = '서버 확인 결과: 본인인증 테스트 실패' + line;
      } else {
        status.textContent = (result.status === 'pending' ? '인증 결과가 아직 처리 중입니다.' :
          '테스트 응답은 받았지만 서버에서 확인하지 못했습니다.') + line;
        retry.onclick = () => verify(id);
        retry.hidden = false;
      }
    } finally {
      if (pending === attempt) {
        pending = null;
        button.disabled = !button.onclick;
        scenario.disabled=false;
      }
    }
  }

  // The mobile SDK can replace the entire document. Never send the real
  // application through its redirect or copy draft fields to another tab.
  function protectDraft() {
    if (panel.hidden) return true;
    if (!window.CoopSignupDraft?.changed()) return false;
    const link = document.createElement('a');
    link.href = '/signup?portone_test=1';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '본인인증 테스트 새 탭에서 열기';
    status.replaceChildren('작성 중인 가입 정보는 이 탭에 남습니다. ', link);
    return true;
  }

  let prepared;
  async function start() {
    if (pending || button.disabled || button.hidden || protectDraft()) return;
    clearTrial();
    scenario.disabled=true;
    const attempt = pending = {};
    button.disabled = true;
    retry.hidden = true;
    retry.onclick = null;
    status.textContent = '본인인증 테스트 준비 중…';
    try {
      const current = prepared;
      prepared = null;
      const ticket = current && Date.now() - current.time < 600000 ? current : await server('prepare');
      if (pending !== attempt) return;
      if (ticket.status !== 'prepared' || !ticket.id) {
        status.textContent = '테스트 요청을 준비하지 못했습니다. 다시 시도해 주세요.';
        return;
      }
      if (scenario.value==='member' && !current && ticket.remaining>0) {
        memberUntil=Date.now()+ticket.remaining;
        prepared={...ticket,time:Date.now()};
        status.textContent='';
        showMember();
        return;
      }
      if (protectDraft()) return;
      const identityVerificationId = ticket.id;
      status.textContent = '본인인증 테스트 진행 중…';
      const result = await window.PortOne.requestIdentityVerification({
        storeId: 'store-b4eb7716-a4a2-48b9-8ce5-0bed681d0ec8',
        channelKey: 'channel-key-74eff4de-7a34-4c42-9766-3ebc8955ff8d',
        identityVerificationId,
        redirectUrl: location.origin + '/signup?portone_test=1&portone_return=1' +
          (scenario.value?'&trial='+scenario.value:''),
      });
      if (pending !== attempt) return;
      if (result?.identityVerificationId === identityVerificationId && !result.code) {
        pending = null;
        return verify(identityVerificationId);
      }
      showResult(result, identityVerificationId);
    } catch (error) {
      if (pending === attempt) showResult(error, null, true);
    } finally {
      if (pending === attempt) {
        pending = null;
        button.disabled = false;
        scenario.disabled=false;
      }
    }
  }

  // SDK를 먼저 준비해 클릭과 팝업 호출 사이에 다운로드를 기다리지 않는다.
  function prepare() {
    button.disabled = true;
    button.onclick = null;
    button.textContent = label;
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(false), 15000);
    async function finish(ok) {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (!ok) {
        script.remove();
        button.textContent = '다시 불러오기';
        loading.textContent = '본인인증창을 불러오지 못했습니다.';
      } else {
        if (!response) {
          const seen=revision;
          const ticket = await server('prepare');
          if (ticket.status === 'prepared') {
            prepared = {...ticket, time:Date.now()};
            if (seen===revision) memberUntil=0;
            if(seen===revision && ticket.remaining>0){
              memberUntil=Date.now()+ticket.remaining;
              scenario.value='member';
              showMember();
            }
          }
        }
        loading.textContent = '';
      }
      button.onclick = ok ? start : prepare;
      button.disabled = !!pending;
      scenario.disabled=!!pending || !ok;
    }
    loading.textContent = '본인인증창 준비 중…';
    script.src = sdkUrl;
    script.referrerPolicy = 'no-referrer';
    script.onload = () => finish(typeof window.PortOne?.requestIdentityVerification === 'function');
    script.onerror = () => finish(false);
    document.head.append(script);
  }

  const loading = panel.querySelector('[role="alert"]');
  const response = document.currentScript.reviewResponse;
  delete document.currentScript.reviewResponse;
  scenario.value=['member','new'].includes(response?.trial)?response.trial:'';
  if (response?.identityVerificationId && !response.code) {
    if (/^idv-yongin-test-[0-9a-f-]{36}$/.test(response.identityVerificationId)) {
      void verify(response.identityVerificationId);
    } else {
      status.textContent = '테스트 응답을 확인할 수 없습니다. 다시 시도해 주세요.';
    }
  } else if (response) showResult(response);
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      revision++;
      if(!channel) connect();
      pending=null;
      memberUntil=null;
      prepared=null;
      reset.disabled=false;
      scenario.disabled=!button.onclick;
      choose();
    }
  });
  prepare();
})();
