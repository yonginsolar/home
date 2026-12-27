/*
Version: v1.2.0
Change: Preserve only a portal's explicit connect flag when opening another browser.
Change: Offer available providers and clean external login addresses.
Change: Allow configured KakaoTalk/Naver app WebView flows by provider while keeping other in-app browsers blocked.
*/
(function attachBrowserEnvGuard(global) {
  'use strict';

  function getConfig() {
    return global.__BROWSER_ENV_GUARD_CONFIG__ || {};
  }

  function getUserAgent() {
    return String((global.navigator && global.navigator.userAgent) || '');
  }

  function parseMajorVersion(ua, pattern) {
    var match = ua.match(pattern);
    if (!match || !match[1]) return 0;
    return parseInt(String(match[1]).split('.')[0], 10) || 0;
  }

  function isNaverAppBrowser(ua) {
    return /NAVER\(inapp/i.test(ua) || /NAVERAPP/i.test(ua);
  }

  function isKakaoAppBrowser(ua) {
    return /KAKAOTALK/i.test(ua);
  }

  function normalizeProvider(value) {
    var raw = String(value || '').trim().toLowerCase();
    if (raw === 'naver') return 'custom:naver';
    return raw;
  }

  function shouldAllowNaverApp(ua) {
    var config = getConfig();
    var allowedProviders = config.allowNaverAppProviders;
    var currentProvider = '';
    if (!config.allowNaverApp || !isNaverAppBrowser(ua)) return false;
    if (!Array.isArray(allowedProviders) || allowedProviders.length === 0) return true;
    try {
      currentProvider = normalizeProvider(new URLSearchParams(global.location && global.location.search || '').get('provider'));
    } catch (_) {
      currentProvider = '';
    }
    return allowedProviders.map(normalizeProvider).indexOf(currentProvider) >= 0;
  }

  function shouldAllowKakaoApp(ua) {
    var config = getConfig();
    var allowedProviders = config.allowKakaoAppProviders;
    var currentProvider = '';
    if (!config.allowKakaoApp || !isKakaoAppBrowser(ua)) return false;
    if (!Array.isArray(allowedProviders) || allowedProviders.length === 0) return true;
    try {
      currentProvider = normalizeProvider(new URLSearchParams(global.location && global.location.search || '').get('provider'));
    } catch (_) {
      currentProvider = '';
    }
    return allowedProviders.map(normalizeProvider).indexOf(currentProvider) >= 0;
  }

  function shouldAllowConfiguredInAppBrowser(ua) {
    return shouldAllowNaverApp(ua) || shouldAllowKakaoApp(ua);
  }

  function isInAppBrowser(ua) {
    var patterns = [
      /KAKAOTALK/i,
      /NAVER\(inapp/i,
      /NAVERAPP/i,
      /DaumApps/i,
      /; wv\)/i,
      /FBAN/i,
      /FBAV/i,
      /Instagram/i,
      /Line\//i
    ];
    var i;
    for (i = 0; i < patterns.length; i += 1) {
      if (patterns[i].test(ua)) return true;
    }
    return false;
  }

  function detectBrowserFamily(ua) {
    if (/Whale\/([0-9.]+)/i.test(ua)) {
      return { family: 'Whale', version: parseMajorVersion(ua, /Whale\/([0-9.]+)/i) };
    }
    if (/Edg\/([0-9.]+)/i.test(ua)) {
      return { family: 'Edge', version: parseMajorVersion(ua, /Edg\/([0-9.]+)/i) };
    }
    if (/CriOS\/([0-9.]+)/i.test(ua)) {
      return { family: 'Chrome', version: parseMajorVersion(ua, /CriOS\/([0-9.]+)/i) };
    }
    if (/Chrome\/([0-9.]+)/i.test(ua) && !/OPR\/|Whale\/|Edg\//i.test(ua)) {
      return { family: 'Chrome', version: parseMajorVersion(ua, /Chrome\/([0-9.]+)/i) };
    }
    if (/FxiOS\/([0-9.]+)/i.test(ua)) {
      return { family: 'Firefox', version: parseMajorVersion(ua, /FxiOS\/([0-9.]+)/i) };
    }
    if (/Firefox\/([0-9.]+)/i.test(ua)) {
      return { family: 'Firefox', version: parseMajorVersion(ua, /Firefox\/([0-9.]+)/i) };
    }
    if (/Version\/([0-9.]+).*Safari/i.test(ua) && !/Chrome|CriOS|Whale|Edg\//i.test(ua)) {
      return { family: 'Safari', version: parseMajorVersion(ua, /Version\/([0-9.]+)/i) };
    }
    return { family: 'Unknown', version: 0 };
  }

  function isFeatureCompatible() {
    var nav = global.navigator || {};
    return !!(
      global.Promise &&
      global.fetch &&
      global.URL &&
      global.URLSearchParams &&
      global.localStorage &&
      global.Array &&
      global.Array.prototype &&
      global.Array.prototype.some &&
      global.Object &&
      global.Object.entries &&
      global.String &&
      global.String.prototype &&
      global.String.prototype.startsWith &&
      nav.userAgent
    );
  }

  function isBrowserOutdated(info) {
    if (!isFeatureCompatible()) return true;
    if (!info || !info.family) return true;

    if (info.family === 'Safari') return info.version < 14;
    if (info.family === 'Chrome') return info.version < 90;
    if (info.family === 'Edge') return info.version < 90;
    if (info.family === 'Whale') return info.version < 3;
    if (info.family === 'Firefox') return info.version < 90;
    return true;
  }

  function buildReasons() {
    var ua = getUserAgent();
    var info = detectBrowserFamily(ua);
    var configuredInAppAllowed = shouldAllowConfiguredInAppBrowser(ua);
    var reasons = [];

    if (isInAppBrowser(ua) && !configuredInAppAllowed) {
      reasons.push('카카오톡·인스타그램 같은 앱 안 브라우저에서 열려 있습니다.');
    }

    if (!configuredInAppAllowed && isBrowserOutdated(info)) {
      reasons.push('브라우저 버전이 오래되었거나 현재 환경을 지원하지 않습니다.');
    }

    return {
      ua: ua,
      browser: info,
      reasons: reasons
    };
  }

  function shouldBlock() {
    return buildReasons().reasons.length > 0;
  }

  // Only public entry paths can leave a webview. Never copy a callback, query or fragment.
  function externalEntry(portalConnect) {
    try {
      var here = global.location;
      var fromBroker = /^\/auth_broker_start(?:\.html)?$/.test(here.pathname);
      var target = fromBroker ? getConfig().externalEntry : here.href;
      if (!target) return '';
      var url = new URL(target);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
      if (!/^\/(?:(?:membermanage|signup|minutes\/sign_login)(?:\.html)?|erp(?:\/(?:index(?:\.html)?)?)?)$/.test(url.pathname)) return '';
      // Rebuild from a fixed flag. Never forward the incoming query, tokens or fragment.
      var connect = !fromBroker && portalConnect === true && /^\/membermanage(?:\.html)?$/.test(url.pathname);
      return url.origin + url.pathname + (connect ? '?connect=1' : '');
    } catch (_) { return ''; }
  }

  function blockedProvider() {
    if (isNaverAppBrowser(getUserAgent())) return 'kakao';
    if (isKakaoAppBrowser(getUserAgent())) return 'naver';
    return '';
  }

  function addExternalActions(container, portalConnect) {
    var entry = externalEntry(portalConnect);
    if (!entry) return;
    var ua = getUserAgent();
    var android = /Android/i.test(ua);
    var ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && global.navigator.maxTouchPoints > 1);
    var group = document.createElement('div');
    group.className = 'browser-exit-actions';
    var status = document.createElement('div');
    status.setAttribute('role', 'status');
    var field;
    if (android) {
      var open = document.createElement('a');
      open.textContent = '외부 브라우저로 열기';
      open.rel = 'noreferrer noopener';
      open.href = isKakaoAppBrowser(ua)
        ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(entry)
        : 'intent://' + entry.slice(8) + '#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end';
      open.onclick = function () { status.textContent = '열리지 않으면 주소를 복사해 주세요.'; };
      group.appendChild(open);
    }
    var copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = ios ? '현재 주소 복사' : '주소 복사';
    function selectAddress() {
      if (!field) {
        field = document.createElement('input');
        field.type = 'text';
        field.readOnly = true;
        field.setAttribute('aria-label', '외부 브라우저에서 열 주소');
        field.value = entry;
        group.appendChild(field);
      }
      status.textContent = '아래 주소를 복사해 주세요.';
      field.focus();
      field.select();
      field.setSelectionRange(0, entry.length);
    }
    copy.onclick = function () {
      try {
        global.navigator.clipboard.writeText(entry).then(function () {
          if (field) { group.removeChild(field); field = null; }
          status.textContent = ios ? '주소를 복사했어요. Safari나 Chrome 주소창에 붙여넣어 열어 주세요.' : '주소를 복사했어요.';
        }, selectAddress);
      } catch (_) { selectAddress(); }
    };
    group.appendChild(copy);
    group.appendChild(status);
    container.appendChild(group);
  }

  function showLoginHelp(container, enabled, portalConnect) {
    if (!container) return;
    var kind = blockedProvider();
    var show = kind && enabled(kind);
    container.hidden = !show;
    if (!show) { container.textContent = ''; return; }
    var mode = portalConnect === true ? 'connect' : 'login';
    if (container.childElementCount && container.dataset.browserEntry === mode) return;
    container.dataset.browserEntry = mode;
    installStyles();
    container.classList.add('browser-login-help');
    container.textContent = (kind === 'kakao' ? '카카오' : '네이버') + '로 로그인하려면 외부 브라우저에서 열어 주세요.';
    addExternalActions(container, portalConnect);
  }

  function installStyles() {
    if (document.getElementById('browser-env-guard-style')) return;
    var style = document.createElement('style');
    style.id = 'browser-env-guard-style';
    style.textContent = [
      '.browser-env-guard-overlay{position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,.78);display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;}',
      '.browser-env-guard-card{width:100%;max-width:520px;background:#fff;border-radius:20px;box-shadow:0 24px 60px rgba(0,0,0,.25);padding:28px 24px;color:#111827;font-family:\"Pretendard Variable\",\"Pretendard\",-apple-system,sans-serif;}',
      '.browser-env-guard-badge{display:inline-block;font-size:12px;font-weight:700;letter-spacing:-0.02em;color:#b91c1c;background:#fee2e2;border-radius:999px;padding:6px 10px;margin-bottom:14px;}',
      '.browser-env-guard-title{font-size:22px;line-height:1.4;font-weight:800;margin:0 0 12px 0;color:#111827;}',
      '.browser-env-guard-copy{font-size:15px;line-height:1.7;color:#374151;margin:0 0 14px 0;}',
      '.browser-env-guard-list{margin:0 0 16px 18px;padding:0;color:#374151;}',
      '.browser-env-guard-list li{margin:0 0 8px 0;line-height:1.6;}',
      '.browser-env-guard-help{margin-top:16px;padding:14px 16px;border-radius:14px;background:#f8fafc;border:1px solid #e5e7eb;font-size:14px;line-height:1.7;color:#374151;}',
      '.browser-env-guard-help strong{color:#111827;}',
      '.browser-env-guard-card{box-sizing:border-box;max-height:100%;overflow:auto;overscroll-behavior:contain}',
      '.browser-login-help,.browser-exit-actions{font-size:14px;line-height:1.55;text-align:center;word-break:keep-all;overflow-wrap:anywhere;margin-top:10px;color:inherit}',
      '.browser-login-help[hidden]{display:none!important}',
      '.browser-exit-actions{display:flex;justify-content:center;flex-wrap:wrap;gap:8px}',
      '.browser-exit-actions>a,.browser-exit-actions>button{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:44px;padding:7px 10px;border:1px solid currentColor;border-radius:9px;font:inherit;font-weight:600;text-decoration:none;background:transparent;color:inherit;cursor:pointer}',
      '.browser-exit-actions>div:empty{display:none}.browser-exit-actions>div,.browser-exit-actions>input{flex:1 0 100%;width:100%;min-width:0;box-sizing:border-box}',
      '.browser-exit-actions>input{padding:8px;font-size:16px;border:1px solid currentColor;border-radius:8px;color:inherit;background:transparent}'
    ].join('');
    document.head.appendChild(style);
  }

  function renderOverlay() {
    var config = getConfig();
    var details = buildReasons();
    if (!details.reasons.length) return;
    if (document.getElementById('browser-env-guard-overlay')) return;

    installStyles();

    var overlay = document.createElement('div');
    overlay.id = 'browser-env-guard-overlay';
    overlay.className = 'browser-env-guard-overlay';

    var recommended = config.recommendedBrowsers || 'Safari, Chrome, Edge 또는 웨일';
    var actionLabel = config.actionLabel || '로그인과 이메일 인증';

    var badge = document.createElement('div');
    badge.className = 'browser-env-guard-badge';
    badge.appendChild(document.createTextNode('지원되지 않는 브라우저 환경'));

    var title = document.createElement('h2');
    title.className = 'browser-env-guard-title';
    title.appendChild(document.createTextNode(config.title || '안전한 브라우저에서 다시 열어 주세요.'));

    var copy = document.createElement('p');
    copy.className = 'browser-env-guard-copy';
    copy.appendChild(document.createTextNode(
      '현재 브라우저에서는 ' + actionLabel + ' 진행이 어렵습니다. 아래 내용을 확인한 뒤 외부 브라우저의 최신 버전에서 다시 시도해 주세요.'
    ));

    var list = document.createElement('ul');
    list.className = 'browser-env-guard-list';

    var i;
    for (i = 0; i < details.reasons.length; i += 1) {
      var li = document.createElement('li');
      li.appendChild(document.createTextNode(details.reasons[i]));
      list.appendChild(li);
    }

    var help = document.createElement('div');
    help.className = 'browser-env-guard-help';
    help.textContent = '권장 브라우저: ' + recommended;
    addExternalActions(help);

    var card = document.createElement('div');
    card.className = 'browser-env-guard-card';
    card.appendChild(badge);
    card.appendChild(title);
    card.appendChild(copy);
    card.appendChild(list);
    card.appendChild(help);

    overlay.appendChild(card);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title.textContent);
    Array.prototype.forEach.call(document.body.children, function (node) { node.inert = true; });
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
  }

  function init() {
    if (!shouldBlock()) return;
    if (document.body) {
      renderOverlay();
      return;
    }
    document.addEventListener('DOMContentLoaded', renderOverlay);
  }

  global.BrowserEnvGuard = {
    blockedProvider: blockedProvider,
    showLoginHelp: showLoginHelp,
    buildReasons: buildReasons,
    isBlocked: shouldBlock,
    isInAppBrowser: function () { return isInAppBrowser(getUserAgent()); },
    isKakaoAppBrowser: function () { return isKakaoAppBrowser(getUserAgent()); },
    isNaverAppBrowser: function () { return isNaverAppBrowser(getUserAgent()); },
    init: init
  };

  if (!document.currentScript || !document.currentScript.hasAttribute('data-detect-only')) init();
})(window);
