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

  async function start() {
    if (pending || button.disabled) return;
    const attempt = pending = {};
    button.disabled = true;
    status.textContent = '본인인증 테스트 진행 중…';
    try {
      const identityVerificationId = 'idv-yongin-test-' + signupRequestUuid();
      const result = await window.PortOne.requestIdentityVerification({
        storeId: 'store-b4eb7716-a4a2-48b9-8ce5-0bed681d0ec8',
        channelKey: 'channel-key-74eff4de-7a34-4c42-9766-3ebc8955ff8d',
        identityVerificationId,
        redirectUrl: location.origin + '/signup?portone_test=1&portone_return=1',
      });
      if (pending === attempt) showResult(result, identityVerificationId);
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
    button.textContent = label;
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(false), 15000);
    function finish(ok) {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (!ok) {
        script.remove();
        button.textContent = '다시 불러오기';
        loading.textContent = '본인인증창을 불러오지 못했습니다.';
      } else {
        loading.textContent = '';
      }
      button.onclick = ok ? start : prepare;
      button.disabled = false;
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
  if (response) showResult(response);
  window.addEventListener('pageshow', event => {
    if (event.persisted && pending) {
      pending = null;
      button.disabled = false;
      status.textContent = '';
    }
  });
  prepare();
})();
