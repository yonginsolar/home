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
    const attempt = pending = {};
    button.disabled = true;
    retry.hidden = true;
    const line = '\nidentityVerificationId: ' + id;
    status.textContent = '테스트 응답 완료 · 서버 확인 중…' + line;
    try {
      const result = await server('check',id);
      if (pending !== attempt) return;
      if (result.status === 'verified' && Array.isArray(result.fields)) {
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
      }
    }
  }

  let prepared;
  async function start() {
    if (pending || button.disabled) return;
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
      const identityVerificationId = ticket.id;
      status.textContent = '본인인증 테스트 진행 중…';
      const result = await window.PortOne.requestIdentityVerification({
        storeId: 'store-b4eb7716-a4a2-48b9-8ce5-0bed681d0ec8',
        channelKey: 'channel-key-74eff4de-7a34-4c42-9766-3ebc8955ff8d',
        identityVerificationId,
        redirectUrl: location.origin + '/signup?portone_test=1&portone_return=1',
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
          const ticket = await server('prepare');
          if (ticket.status === 'prepared') prepared = {...ticket, time:Date.now()};
        }
        loading.textContent = '';
      }
      button.onclick = ok ? start : prepare;
      button.disabled = !!pending;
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
  if (response?.identityVerificationId && !response.code) {
    if (/^idv-yongin-test-[0-9a-f-]{36}$/.test(response.identityVerificationId)) {
      void verify(response.identityVerificationId);
    } else {
      status.textContent = '테스트 응답을 확인할 수 없습니다. 다시 시도해 주세요.';
    }
  } else if (response) showResult(response);
  window.addEventListener('pageshow', event => {
    if (event.persisted && pending) {
      pending = null;
      button.disabled = !button.onclick;
      status.textContent = '';
    }
  });
  prepare();
})();
