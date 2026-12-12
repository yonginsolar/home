/* shared/route_guard.js */
/*
Version: v1.1.5
Change: Allow private LAN development hosts to use local public/ERP host overrides for mobile device QA.
*/
(function attachCoopRouteGuard(global) {
  'use strict';

  const LOCAL_PUBLIC_HOST_PARAM = 'public_host';
  const LOCAL_PUBLIC_HOST_OVERRIDE_KEY = 'local_public_host_override_v1';
  const LOCAL_ERP_HOST_PARAM = 'erp_host';
  const LOCAL_ERP_HOST_OVERRIDE_KEY = 'local_erp_host_override_v1';

  function isLocalHostname(hostname) {
    const normalized = normalizeHostname(hostname);
    return normalized === 'localhost' || normalized === '127.0.0.1' || isPrivateLanHostname(normalized);
  }

  function isPrivateLanHostname(hostname) {
    const normalized = String(hostname || '').trim().toLowerCase();
    const parts = normalized.split('.');
    const octets = parts.map((part) => {
      if (!/^\d+$/.test(part)) return NaN;
      return Number(part);
    });
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
      return false;
    }
    if (octets[0] === 10) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    return octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31;
  }

  function normalizeHostname(hostname) {
    return String(hostname || '')
      .trim()
      .toLowerCase()
      .replace(/\.$/, '');
  }

  function getRouteAppHint() {
    return String(global.__COOP_ROUTE_APP__ || '')
      .trim()
      .toLowerCase();
  }

  function readLocalHostOverride(locationLike, paramName, storageKey) {
    const loc = locationLike || global.location;
    const actualHost = normalizeHostname(loc && loc.hostname);
    if (!isLocalHostname(actualHost)) return '';

    let queryOverride = '';
    try {
      const params = new URLSearchParams(String(loc.search || ''));
      queryOverride = normalizeHostname(params.get(paramName));
    } catch (_) {
      queryOverride = '';
    }

    if (queryOverride && !isLocalHostname(queryOverride)) {
      try {
        global.localStorage?.setItem(storageKey, queryOverride);
      } catch (_) {}
      return queryOverride;
    }

    try {
      const stored = normalizeHostname(global.localStorage?.getItem(storageKey));
      if (stored && !isLocalHostname(stored)) return stored;
    } catch (_) {}

    return '';
  }

  function readLocalPublicHostOverride(locationLike) {
    return readLocalHostOverride(locationLike, LOCAL_PUBLIC_HOST_PARAM, LOCAL_PUBLIC_HOST_OVERRIDE_KEY);
  }

  function readLocalErpHostOverride(locationLike) {
    return readLocalHostOverride(locationLike, LOCAL_ERP_HOST_PARAM, LOCAL_ERP_HOST_OVERRIDE_KEY);
  }

  function clearLocalPublicHostOverride() {
    try {
      global.localStorage?.removeItem(LOCAL_PUBLIC_HOST_OVERRIDE_KEY);
    } catch (_) {}
  }

  function clearLocalErpHostOverride() {
    try {
      global.localStorage?.removeItem(LOCAL_ERP_HOST_OVERRIDE_KEY);
    } catch (_) {}
  }

  function getBaseHostname(hostname) {
    return String(hostname || '')
      .trim()
      .replace(/^www\./i, '')
      .replace(/^erp\./i, '');
  }

  function buildSiteOrigins(locationLike) {
    const loc = locationLike || global.location;
    const protocol = loc.protocol || 'https:';
    const hostname = normalizeHostname(loc.hostname);
    const pathname = String(loc.pathname || '').trim();
    const appHint = getRouteAppHint();
    const port = loc.port ? `:${loc.port}` : '';
    const origins = new Set([loc.origin]);
    const currentServesErpPath = pathname === '/erp' || pathname === '/erp/' || pathname.startsWith('/erp/');

    if (isLocalHostname(hostname)) {
      const bareOrigin = `${protocol}//${hostname || 'localhost'}${port}`;
      const erpBaseUrl = new URL(appHint === 'erp' && !currentServesErpPath ? '/' : '/erp/', `${bareOrigin}/`).href;
      origins.add(`${protocol}//localhost${port}`);
      origins.add(`${protocol}//127.0.0.1${port}`);
      return {
        currentOrigin: loc.origin,
        publicOrigin: loc.origin,
        erpOrigin: loc.origin,
        bareOrigin,
        erpBaseUrl,
        allowOrigins: Array.from(origins)
      };
    }

    const baseHostname = getBaseHostname(hostname);
    if (appHint === 'erp') {
      const isLegacyErpHost = /^erp\./i.test(hostname);
      const publicOrigin = isLegacyErpHost ? `${protocol}//www.${baseHostname}${port}` : loc.origin;
      const bareOrigin = isLegacyErpHost ? `${protocol}//${baseHostname}${port}` : loc.origin;
      const erpBaseUrl = new URL(currentServesErpPath ? '/erp/' : '/', `${loc.origin}/`).href;

      origins.add(publicOrigin);
      origins.add(bareOrigin);

      return {
        currentOrigin: loc.origin,
        publicOrigin,
        erpOrigin: loc.origin,
        bareOrigin,
        erpBaseUrl,
        allowOrigins: Array.from(origins)
      };
    }

    const publicOrigin = `${protocol}//www.${baseHostname}${port}`;
    const erpOrigin = `${protocol}//erp.${baseHostname}${port}`;
    const bareOrigin = `${protocol}//${baseHostname}${port}`;
    const isErpHost = /^erp\./i.test(hostname);
    let erpBaseUrl = new URL('/erp/', `${loc.origin}/`).href;
    if (isErpHost && !currentServesErpPath) {
      erpBaseUrl = new URL('/', `${loc.origin}/`).href;
    }

    origins.add(publicOrigin);
    origins.add(erpOrigin);
    origins.add(bareOrigin);

    return {
      currentOrigin: loc.origin,
      publicOrigin,
      erpOrigin,
      bareOrigin,
      erpBaseUrl,
      allowOrigins: Array.from(origins)
    };
  }

  function remapLegacyErpPathDestination(dest, locationLike) {
    if (!(dest instanceof URL)) return dest;
    const origins = buildSiteOrigins(locationLike);
    const path = String(dest.pathname || '').trim();
    const erpBaseUrl = String(origins.erpBaseUrl || '').trim();
    const hasDistinctErpOrigin = String(origins.erpOrigin || '') !== String(origins.currentOrigin || '');
    const isLegacyPublicErpPath = (
      dest.origin === origins.publicOrigin ||
      dest.origin === origins.bareOrigin ||
      dest.origin === origins.currentOrigin
    ) && (path === '/erp' || path === '/erp/' || path.startsWith('/erp/'));

    if (isLegacyPublicErpPath && erpBaseUrl) {
      const mapped = new URL(erpBaseUrl);
      mapped.pathname = path.replace(/\/{2,}/g, '/');
      mapped.search = dest.search;
      mapped.hash = dest.hash;
      return mapped;
    }

    const isLegacyErpOriginPath = hasDistinctErpOrigin && dest.origin === origins.erpOrigin;
    if (!isLegacyErpOriginPath || !erpBaseUrl) return dest;

    const mapped = new URL(erpBaseUrl);
    const strippedPath = path === '/' ? '/' : `/erp/${path.replace(/^\/+/, '')}`;
    mapped.pathname = strippedPath.replace(/\/{2,}/g, '/');
    mapped.search = dest.search;
    mapped.hash = dest.hash;
    return mapped;
  }

  function buildFallbackUrl(fallback, locationLike) {
    const loc = locationLike || global.location;
    const rawFallback = fallback || '/';
    try {
      return new URL(rawFallback, loc.origin);
    } catch (_) {
      return new URL('/', loc.origin);
    }
  }

  function tryNormalizeDestination(raw, options) {
    const opts = options || {};
    const loc = opts.currentLocation || global.location;
    const fallbackUrl = buildFallbackUrl(opts.fallback, loc);
    if (!raw) return opts.returnFallback ? fallbackUrl : null;

    try {
      let dest = new URL(raw, loc.origin);
      dest = remapLegacyErpPathDestination(dest, loc);
      const origins = buildSiteOrigins(loc);
      if (!origins.allowOrigins.includes(dest.origin)) {
        return opts.returnFallback ? fallbackUrl : null;
      }
      return dest;
    } catch (_) {
      return opts.returnFallback ? fallbackUrl : null;
    }
  }

  function normalizeDestination(raw, options) {
    const dest = tryNormalizeDestination(raw, Object.assign({}, options, { returnFallback: true }));
    return dest ? dest.href : buildFallbackUrl((options || {}).fallback, (options || {}).currentLocation || global.location).href;
  }

  function getPublicRuntimeHost(locationLike) {
    const loc = locationLike || global.location;
    const actualHost = normalizeHostname(loc && loc.hostname);
    const localOverride = readLocalPublicHostOverride(loc);
    return localOverride || actualHost;
  }

  function getErpRuntimeHost(locationLike) {
    const loc = locationLike || global.location;
    const actualHost = normalizeHostname(loc && loc.hostname);
    const localOverride = readLocalErpHostOverride(loc);
    return localOverride || actualHost;
  }

  function buildSupabaseGlobalHeaders(locationLike, extraHeaders) {
    const headers = Object.assign({}, extraHeaders || {});
    const host = getPublicRuntimeHost(locationLike);
    if (host) headers['x-public-host'] = host;
    return headers;
  }

  function createSupabaseClient(supabaseLib, url, key, options) {
    if (!supabaseLib || typeof supabaseLib.createClient !== 'function') {
      throw new Error('SUPABASE_LIB_REQUIRED');
    }
    const opts = Object.assign({}, options || {});
    const currentLocation = opts.currentLocation || global.location;
    const globalOptions = Object.assign({}, opts.global || {});
    globalOptions.headers = buildSupabaseGlobalHeaders(currentLocation, globalOptions.headers);
    opts.global = globalOptions;
    delete opts.currentLocation;
    return supabaseLib.createClient(url, key, opts);
  }

  function buildSiblingPageUrl(pageName, extraParams, options) {
    const opts = options || {};
    const loc = opts.currentLocation || global.location;
    const rawName = String(pageName || '').trim() || '';
    const target = new URL(rawName || './', loc.href);
    Object.entries(extraParams || {}).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') return;
      target.searchParams.set(key, String(value));
    });
    return target.href;
  }

  function buildAppPageUrl(pathName, options) {
    const opts = options || {};
    const loc = opts.currentLocation || global.location;
    const origins = buildSiteOrigins(loc);
    const app = String(opts.app || '').trim().toLowerCase();
    let baseHref = `${loc.origin}/`;
    if (app === 'erp') {
      baseHref = origins.erpBaseUrl || `${loc.origin.replace(/\/+$/, '')}/erp/`;
    } else if (app === 'public') {
      baseHref = `${(origins.publicOrigin || loc.origin).replace(/\/+$/, '')}/`;
    } else if (app === 'bare') {
      baseHref = `${(origins.bareOrigin || loc.origin).replace(/\/+$/, '')}/`;
    }

    const rawPath = String(pathName || '').trim();
    const normalizedPath = app === 'erp'
      ? rawPath.replace(/^\/+/, '') || ''
      : (rawPath.startsWith('/') ? rawPath : `/${rawPath || ''}`);
    const target = new URL(normalizedPath || './', baseHref);
    Object.entries(opts.params || {}).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') return;
      target.searchParams.set(key, String(value));
    });
    return target.href;
  }

  function isErpDestination(raw, options) {
    const loc = (options || {}).currentLocation || global.location;
    const dest = tryNormalizeDestination(raw, Object.assign({}, options, { returnFallback: false }));
    if (!dest) return false;
    const origins = buildSiteOrigins(loc);
    if (dest.origin === origins.erpOrigin) return true;
    return dest.pathname === '/erp' || dest.pathname === '/erp/' || dest.pathname.startsWith('/erp/');
  }

  global.CoopRouteGuard = {
    buildSiteOrigins,
    buildSiblingPageUrl,
    buildAppPageUrl,
    buildSupabaseGlobalHeaders,
    createSupabaseClient,
    clearLocalErpHostOverride,
    clearLocalPublicHostOverride,
    getErpRuntimeHost,
    getPublicRuntimeHost,
    isErpDestination,
    normalizeHostname,
    normalizeDestination,
    remapLegacyErpPathDestination,
    tryNormalizeDestination
  };
})(window);
;
/* shared/auth_email_helper.js */
/*
Version: v1.0.0
Change: Attach the current public/ERP host to Supabase email OTP requests so the server can select the correct cooperative email brand.
*/
(function attachCoopAuthEmail(global) {
  'use strict';

  function normalizeHostname(value) {
    return String(value || '').trim().toLowerCase().replace(/\.$/, '');
  }

  function isLocalHostname(value) {
    const host = normalizeHostname(value);
    return host === 'localhost'
      || host === '127.0.0.1'
      || /^10\./.test(host)
      || /^192\.168\./.test(host)
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  }

  function getRuntimeHostname(locationLike) {
    const loc = locationLike || global.location;
    const routeGuard = global.CoopRouteGuard;
    const app = String(global.__COOP_ROUTE_APP__ || '').trim().toLowerCase();
    if (routeGuard) {
      const getter = app === 'erp'
        ? routeGuard.getErpRuntimeHost
        : routeGuard.getPublicRuntimeHost;
      if (typeof getter === 'function') {
        const routedHost = normalizeHostname(getter(loc));
        if (routedHost) return routedHost;
      }
    }
    return normalizeHostname(loc && loc.hostname);
  }

  function getRedirectUrl(options) {
    const opts = options || {};
    const loc = opts.location || global.location;
    const actualHost = normalizeHostname(loc && loc.hostname);
    const runtimeHost = getRuntimeHostname(loc);
    const target = new URL(String(opts.url || loc.href), loc.href);

    if (runtimeHost && runtimeHost !== actualHost && isLocalHostname(actualHost)) {
      target.protocol = 'https:';
      target.hostname = runtimeHost;
      target.port = '';
    }

    target.username = '';
    target.password = '';
    target.search = '';
    target.hash = '';
    return target.href;
  }

  function withOtpOptions(baseOptions, options) {
    return Object.assign({}, baseOptions || {}, {
      emailRedirectTo: getRedirectUrl(options)
    });
  }

  global.CoopAuthEmail = Object.freeze({
    getRedirectUrl,
    getRuntimeHostname,
    withOtpOptions
  });
})(window);
;
/* shared/login_request_guard.js */
/* v1.1.1 — Distinguish active Auth requests from result-only recovery. */
(function(root) {
  'use strict';
  function boundedFetch(fetcher, baseUrl) {
    const origin = new URL(baseUrl).origin;
    return async function(input, init) {
      const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
      if (url.origin !== origin || !['/auth/v1/otp','/auth/v1/verify'].includes(url.pathname)
        || String(init?.method || input?.method || 'GET').toUpperCase() !== 'POST') return fetcher(input, init);
      const controller = new AbortController(), signal = init?.signal || input?.signal;
      const abort = () => controller.abort();
      if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, {once:true});
      let timer, status = null;
      try {
        const response = await Promise.race([
          (async () => {
            const result = await fetcher(input, Object.assign({}, init, {signal:controller.signal}));
            status = result.status;
            // Include a stalled response body in the deadline; pass its original
            // status/headers/body to the SDK unchanged after it is fully readable.
            await result.clone().arrayBuffer();
            return result;
          })(),
          new Promise((_, reject) => { timer = root.setTimeout(() => {
            reject(Error([401,403,429].includes(status) ? `LOGIN_AUTH_HTTP_${status}_BODY_TIMEOUT` : 'LOGIN_AUTH_RESPONSE_TIMEOUT'));
            controller.abort();
          }, 15000); })
        ]);
        return response;
      } finally { root.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
    };
  }
  function create(options) {
    const emailInput = options.emailInput, codeInput = options.codeInput;
    let email = readEmail(), revision = 0, active = null, recipient = '';
    let owner = readOwner(), recovery = null, checking = null, sessionRead = null, notice = '';
    const region = root.document.createElement('div');
    region.className = 'small mt-2'; region.hidden = true;
    const message = root.document.createElement('p'); message.className = 'mb-2';
    message.setAttribute('role','status'); message.setAttribute('aria-live','polite');
    const retry = root.document.createElement('button'); retry.type = 'button';
    retry.className = 'btn btn-outline-secondary btn-sm'; retry.textContent = '결과 다시 확인';
    retry.onclick = () => { void recheck(); };
    region.append(message,retry);
    (options.statusElement || codeInput?.parentElement || emailInput?.parentElement)?.after(region);
    function readEmail() { return String(emailInput?.value || '').trim().toLowerCase(); }
    function readOwner() { return String(options.getOwner?.() || ''); }
    function readScope() { return String(options.getScope?.() || root.location.origin); }
    function sync() {
      message.textContent = notice; region.hidden = !notice;
      retry.hidden = !recovery; retry.disabled = !!active;
      retry.setAttribute('aria-disabled',String(!!checking || !!active));
      retry.textContent = checking ? '확인 중…' : '결과 다시 확인';
      options.onStateChange?.();
    }
    function invalidate(reason) {
      const keep = reason === 'pagehide' && recovery && matches(recovery);
      revision++; recipient = '';
      recovery = keep ? Object.assign({}, recovery, {revision}) : null;
      if (!recovery) notice = '';
      options.onReset?.(reason);
      sync();
    }
    function observeEmail() {
      const next = readEmail();
      if (email === next) return;
      email = next;
      invalidate('email');
    }
    function authChanged() {
      const next = readOwner();
      if (next === owner) return;
      // verifyOtp itself emits SIGNED_IN before resolving. Accept that transition
      // only when its returned user also matches the current Auth owner below.
      const ownVerification = active?.kind === 'verify' && !active.owner && next;
      owner = next;
      if (!ownVerification) invalidate('auth');
    }
    function begin(kind, token) {
      observeEmail();
      if (active || recovery || checking || !email || (kind === 'verify' && recipient !== email)) return null;
      const request = {kind, email, token:String(token || ''), revision, owner:readOwner(), scope:readScope()};
      active = request;
      notice = '';
      if (kind === 'send') { recipient = ''; options.onReset?.('send'); }
      sync();
      return request;
    }
    function matches(request, user) {
      if (!request || revision !== request.revision
        || readEmail() !== request.email || readScope() !== request.scope) return false;
      if (request.kind === 'verify' && String(codeInput?.value || '').trim() !== request.token) return false;
      const nowOwner = readOwner();
      return nowOwner === request.owner
        || request.kind === 'verify' && !request.owner && !!user?.id && nowOwner === String(user.id);
    }
    function current(request, user) { return active === request && matches(request,user); }
    function captureFailure(request, error) {
      if (!current(request)) return true;
      const known = String(error?.message || '').match(/LOGIN_AUTH_HTTP_(401|403|429)_BODY_TIMEOUT/);
      if (known) {
        if(options.statusElement)options.statusElement.textContent='';
        notice = known[1] === '429' ? '인증 요청이 많습니다. 잠시 후 다시 시도해 주세요.' : '인증 요청을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.';
        sync(); return true;
      }
      if (error?.name !== 'AuthRetryableFetchError' && !String(error?.message || '').includes('LOGIN_AUTH_RESPONSE_TIMEOUT')) return false;
      if(options.statusElement)options.statusElement.textContent='';
      recovery = request; notice = '인증 응답을 확인하지 못했습니다. 결과를 다시 확인해 주세요.';
      sync(); return true;
    }
    async function recheck() {
      if (checking) return checking;
      const request = recovery;
      if (!request || active || !matches(request)) return;
      const hadFocus = root.document.activeElement === retry;
      const task = Promise.resolve().then(async () => {
        let timer;
        try {
          if(!sessionRead || sessionRead.request!==request){
            const read={request,promise:null};
            read.promise=Promise.resolve().then(()=>options.readSession()).finally(()=>{if(sessionRead===read)sessionRead=null;});
            sessionRead=read;
          }
          const result = await Promise.race([
            sessionRead.promise,
            new Promise((_,reject) => {timer=root.setTimeout(()=>reject(Error('LOGIN_RESULT_READ_TIMEOUT')),6000);})
          ]);
          if (recovery !== request || !matches(request)) return;
          if (result.error) throw result.error;
          const user = result.data?.session?.user;
          if (request.kind === 'verify' && user?.id && String(user.email || '').trim().toLowerCase() === request.email
            && (!readOwner() || readOwner() === String(user.id))) {
            notice = ''; recipient = '';
            await options.onVerified(user, () => recovery === request && matches(request,user));
            if (recovery === request) recovery = null;
          } else {
            recovery = null; recipient = request.email;
            notice = '메일로 받은 코드를 입력해 주세요. 새 코드는 재전송 대기 후 받을 수 있습니다.';
            options.onResume?.();
            if (hadFocus && root.document.activeElement === retry) codeInput?.focus();
          }
        } catch (_) {
          if (recovery === request && matches(request)) notice = '인증 결과를 불러오지 못했습니다. 다시 확인해 주세요.';
        } finally {
          root.clearTimeout(timer);
          if (checking === task) { checking = null; sync(); }
        }
      });
      checking = task; sync(); return task;
    }
    function sent(request) {
      if (!current(request)) return false;
      recipient = request.email;
      return true;
    }
    function finish(request) {
      if (active !== request) return;
      active = null;
      sync();
    }
    function verified(request, user) {
      if (!current(request, user)) return false;
      recipient = '';
      return true;
    }
    emailInput?.addEventListener('input', observeEmail);
    codeInput?.addEventListener('input', () => {
      if(!recovery)return;
      ++revision; recovery=null; notice=''; recipient=readEmail(); sync();
    });
    root.addEventListener('pagehide', () => invalidate('pagehide'));
    return Object.freeze({begin, current, sent, verified, finish, authChanged, captureFailure, recheck,
      invalidate:() => invalidate('navigation'),
      isBusy:() => !!active || !!recovery || !!checking, isVerifying:() => active?.kind === 'verify',
      busyLabel:() => active ? (active.kind === 'verify' ? '코드 확인 중...' : '전송 중...')
        : checking ? '결과 확인 중...' : recovery ? '결과 확인 필요' : '',
      recipient:() => recipient});
  }
  root.CoopLoginRequestGuard = Object.freeze({create,boundedFetch});
})(window);
;
/* erp/erp_runtime_guard_v1_6.js */
const erpRuntimeBootActors = new WeakMap();
const erpEmployeeHintFields = Object.freeze([
  'id','coop_id','emp_id','auth_user_id','emp_name','role','position','auth_level','member_id','is_active'
]);
function erpEmployeeHint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const hint = {};
  for (const key of erpEmployeeHintFields) {
    if (!Object.hasOwn(value,key)) continue;
    const item = value[key];
    if (item===null || typeof item==='string' || typeof item==='boolean' || Number.isFinite(item)) hint[key]=item;
  }
  return hint;
}
function cleanErpEmployeeStorage() {
  for (const kind of ['localStorage','sessionStorage']) {
    let storage;
    try {
      storage=window[kind];
      const raw=storage.getItem('erp_user');
      if (raw===null) continue;
      const hint=erpEmployeeHint(JSON.parse(raw));
      if (!hint) storage.removeItem('erp_user');
      else {
        const safe=JSON.stringify(hint);
        if (safe!==raw) storage.setItem('erp_user',safe);
      }
    } catch (_) {
      try { storage?.removeItem('erp_user'); } catch (_) {}
    }
  }
}
function rememberErpEmployee(employee) {
  cleanErpEmployeeStorage();
  try {
    const hint=erpEmployeeHint(employee);
    if (hint) window.localStorage.setItem('erp_user',JSON.stringify(hint));
  } catch (_) {}
}
cleanErpEmployeeStorage();
// A still-open old page may write a legacy value before its next navigation.
window.addEventListener?.('storage',event=>{
  if (event.key==='erp_user'&&event.newValue!==null) cleanErpEmployeeStorage();
});
function erpRuntimeShell() {
  try { return window.parent===window ? null : window.parent.ErpWorkspaceShell; }
  catch (_) { return null; }
}
window.ErpRuntimeGuard = {
  version: '1.6.1',
  showInlineAlert: function(message) {
    const text = String(message || '확인이 필요합니다.').trim() || '확인이 필요합니다.';
    try {
      const existing = document.getElementById('__erpRuntimeGuardAlert');
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      const alertBox = document.createElement('div');
      alertBox.id = '__erpRuntimeGuardAlert';
      alertBox.setAttribute('role', 'alert');
      alertBox.style.cssText = [
        'position:fixed',
        'top:24px',
        'left:50%',
        'transform:translateX(-50%)',
        'z-index:99999',
        'max-width:min(92vw,420px)',
        'padding:14px 16px',
        'border-radius:14px',
        'border:1px solid #fdba74',
        'background:#fff7ed',
        'color:#9a3412',
        'box-shadow:0 16px 40px rgba(15,23,42,0.18)',
        'font-family:\"Malgun Gothic\",\"Apple SD Gothic Neo\",sans-serif',
        'font-size:14px',
        'line-height:1.6',
        'white-space:pre-wrap'
      ].join(';');
      alertBox.textContent = text;
      document.body.appendChild(alertBox);
      setTimeout(function() {
        if (alertBox.parentNode) alertBox.parentNode.removeChild(alertBox);
      }, 3200);
    } catch (error) {
      console.error('ErpRuntimeGuard inline alert failed:', error, text);
    }
  },
  getRuntime: async function(_supabase) {
    const runtime = await window.ErpRuntimeGuard.readRuntime(_supabase);
    return window.ErpRuntimeGuard.applyRuntime(_supabase, runtime);
  },
  readRuntime: async function(_supabase) {
    const { data, error } = await _supabase.rpc('get_my_erp_runtime');
    if (error) throw error;
    return data || null;
  },
  workspaceContext: function(actorId, coopId) {
    try { return erpRuntimeShell()?.readWorkspaceContext?.(window,document,actorId,coopId) || null; }
    catch (_) { return null; }
  },
  workspacePermissions: function(gate) {
    const shared=window.ErpRuntimeGuard.workspaceContext(gate?.authUser?.id,gate?.user?.coop_id);
    return Array.isArray(shared?.runtime?.effective_permissions) ? new Set(shared.runtime.effective_permissions) : null;
  },
  workspaceSummary: function(screen) {
    try { return erpRuntimeShell()?.workspaceSummary?.(window,document,screen) || null; }
    catch (_) { return null; }
  },
  beginWorkspaceSummary: function(screen) {
    try { return erpRuntimeShell()?.beginWorkspaceSummary?.(window,document,screen) || null; }
    catch (_) { return null; }
  },
  writeWorkspaceSummary: function(ticket,value) {
    try { return erpRuntimeShell()?.writeWorkspaceSummary?.(window,document,ticket,value)===true; }
    catch (_) { return false; }
  },
  inManagedWorkspace: function() {
    try { return !!erpRuntimeShell()?.readWorkspaceContext; } catch (_) {return false;}
  },
  rememberEmployee: rememberErpEmployee,
  workspaceFetch: async function(input, init) {
    // No request/response contents or Auth credentials are read by the shell.
    const shell=erpRuntimeShell();
    let gate,url;
    try {
      url=new URL(typeof input==='string'||input instanceof URL ? input : input?.url);
      gate=shell?.bindWorkspaceTransport?.(window,document,url.href);
    } catch (_) {}
    const response=await globalThis.fetch(input,init);
    if(gate) {
      try { shell.finishWorkspaceTransport(window,document,gate,url.href,init?.method||input?.method||'GET',response.status); }
      catch (_) {}
    }
    return response;
  },
  workspaceIdentity: function(gate, options = {}) {
    return {...options,actorId:String(gate?.authUser?.id || ''),coopId:String(gate?.user?.coop_id || '')};
  },
  beginRuntimeRead: function(_supabase, options = {}) {
    const guard = window.ErpRuntimeGuard;
    const legacyHr = options.moduleKey === 'hr' && !options.workspaceStartup;
    const startup = options.workspaceStartup || (legacyHr ? options.employeeStartup : null);
    const actor = startup?.actorId, coop = startup?.coopId;
    let identity = erpRuntimeBootActors.get(_supabase);
    if (actor && !identity) {
      identity = {actor, revision:0};
      erpRuntimeBootActors.set(_supabase,identity);
      _supabase.auth?.onAuthStateChange?.((event,session) => {
        const next = session?.user?.id || '';
        if ((event==='SIGNED_OUT'||next) && next!==identity.actor) {
          identity.actor=next; ++identity.revision;
        }
      });
    }
    const revision = identity?.revision;
    const current = () => !actor || (identity.actor===actor && identity.revision===revision);
    const afterLocalSignOut = () => current() || (identity.actor==='' && identity.revision===revision+1);
    const eligible = (runtime, rights) => {
      if (runtime?.coop_id !== coop || runtime.is_active === false || !Array.isArray(runtime.effective_permissions)) return false;
      const keys = options.moduleKeysAny;
      if (!guard.isModuleEnabled(runtime,options.moduleKey) || !guard.isModuleAssigned(runtime,options.moduleKey)
          || !guard.isAnyModuleAssigned(runtime,keys)) return false;
      if (rights) {
        const fromRuntime = new Set(runtime.effective_permissions.map(x=>String(x||'').trim()).filter(Boolean));
        if (fromRuntime.size!==rights.size || [...rights].some(key=>!fromRuntime.has(key))) return false;
      }
      return !startup.accepts || startup.accepts(runtime,rights)===true;
    };
    const promise = (async () => {
      if (options.reuseWorkspace !== false && actor && coop && window.parent !== window) {
        try {
          const shell=window.parent.ErpWorkspaceShell;
          const lease=guard.workspaceContext(actor,coop);
          if (lease && current()) {
            const rights=startup.permissions ? await startup.permissions : null;
            if(current() && (!startup.beforeReuse || await startup.beforeReuse()===true) && current()) {
              const still=guard.workspaceContext(actor,coop);
              if(still?.revision===lease.revision && eligible(still.runtime,rights))return {runtime:still.runtime};
            }
          }
          if (shell?.hasInitialWorkspaceAccess?.(window,document)) {
            // Keep the permission RPC independent; it must agree before reusing the snapshot.
            const rights = startup.permissions ? await startup.permissions : null;
            if (current() && (!startup.beforeReuse || await startup.beforeReuse()===true) && current()) {
              const runtime=await shell.takeInitialWorkspaceAccess(window,document,actor,coop);
              if (current() && eligible(runtime,rights)) return {runtime};
            }
          } else if (legacyHr && !shell?.takeInitialWorkspaceAccess && !window.performance.getEntriesByType('navigation').some(item=>item.type==='reload')) {
            const rights = startup.permissions ? await startup.permissions : null;
            if (!current()) return {runtime:null};
            const runtime=shell?.takeInitialHrAccess?.(window,document,actor,coop);
            if (current() && eligible(runtime,rights)) return {runtime};
          }
        } catch (_) {} // An unverifiable or mixed-version frame uses the existing server read.
      }
      if (!current()) return {runtime:null};
      const runtime=await guard.requestWithRetry(()=>guard.readRuntime(_supabase), {attempts:2,delayMs:180});
      return {runtime};
    })().catch(error => ({error}));
    return {promise,current,afterLocalSignOut,coop};
  },
  applyRuntime: function(_supabase, runtime) {
    // The layout reuses this server-owned answer; business/auth checks below are unchanged.
    if (window.ErpWorkspace) void window.ErpWorkspace.connect(_supabase, runtime);
    if (runtime && Array.isArray(runtime.effective_permissions)) {
      try {
        localStorage.setItem('erp_permissions', JSON.stringify(runtime.effective_permissions));
      } catch (_) {}
    }
    return runtime;
  },
  getEffectivePermissions: async function(_supabase) {
    const { data, error } = await _supabase.rpc('erp_get_my_effective_permissions');
    if (error) throw error;
    return Array.isArray(data)
      ? data.map(function(item) { return String(item || '').trim(); }).filter(Boolean)
      : [];
  },
  getErrorStatus: function(error) {
    const value = Number(error?.status || error?.statusCode || error?.context?.status || 0);
    return Number.isFinite(value) ? value : 0;
  },
  isAuthError: function(error) {
    if (!error) return false;
    const status = window.ErpRuntimeGuard.getErrorStatus(error);
    const code = String(error?.code || error?.name || '').trim().toUpperCase();
    const message = String(error?.message || error || '').trim().toUpperCase();
    // PostgREST maps 42501 to 403 for authenticated users (401 otherwise).
    // A permissions failure must not be treated as an expired login.
    if (code === '42501') return false;
    if (code === 'PGRST301' || code === 'AUTHSESSIONMISSINGERROR') return true;
    if (message.includes('JWT EXPIRED')
      || message.includes('INVALID JWT')
      || message.includes('AUTH SESSION MISSING')
      || message.includes('REFRESH TOKEN')) return true;
    return status === 401;
  },
  waitForRetry: function(delayMs) {
    return new Promise(function(resolve) {
      setTimeout(resolve, Math.max(0, Number(delayMs || 0)));
    });
  },
  requestWithRetry: async function(requestFn, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const attempts = Math.max(1, Number(opts.attempts || 2));
    const delayMs = Math.max(0, Number(opts.delayMs || 180));
    let lastError = null;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        return await requestFn();
      } catch (error) {
        lastError = error;
        if (window.ErpRuntimeGuard.isAuthError(error) || attempt >= attempts - 1) break;
        await window.ErpRuntimeGuard.waitForRetry(delayMs);
      }
    }
    throw lastError || new Error('ERP_REQUEST_FAILED');
  },
  getSessionState: async function(_supabase) {
    try {
      const { data, error } = await _supabase.auth.getSession();
      if (error) throw error;
      const session = data?.session || null;
      if (!session?.user) {
        return { ok: false, reason: 'auth_required', session: null, user: null, error: null };
      }
      return { ok: true, reason: null, session: session, user: session.user, error: null };
    } catch (error) {
      return {
        ok: false,
        reason: window.ErpRuntimeGuard.isAuthError(error) ? 'auth_required' : 'auth_unavailable',
        session: null,
        user: null,
        error: error
      };
    }
  },
  buildLoginRedirectUrl: function(redirectUrl, preserveNext) {
    const fallback = String(redirectUrl || 'index.html').trim() || 'index.html';
    let target = null;
    try {
      target = new URL(fallback, window.location.href);
    } catch (_) {
      return fallback;
    }
    const currentPath = String(window.location.pathname || '');
    const targetPath = String(target.pathname || '');
    const isAlreadyTarget = currentPath === targetPath;
    if (preserveNext !== false && !isAlreadyTarget) {
      target.searchParams.set('next', window.location.href);
    }
    return target.href;
  },
  redirectToLogin: function(options) {
    const opts = options && typeof options === 'object' ? options : {};
    try {
      localStorage.removeItem('erp_user');
      localStorage.removeItem('erp_permissions');
    } catch (_) {}
    const targetUrl = window.ErpRuntimeGuard.buildLoginRedirectUrl(
      opts.redirectUrl || 'index.html',
      opts.preserveNext
    );
    window.location.replace(targetUrl);
  },
  getBoundEmployee: async function(_supabase) {
    return window.ErpRuntimeGuard.requestWithRetry(async function() {
      const { data, error } = await _supabase.rpc('erp_get_bound_login_employee');
      if (error) throw error;
      return data || null;
    }, { attempts: 2, delayMs: 180 });
  },
  redirectEndedService: async function(_supabase, isCurrent = () => true) {
    try {
      const { data, error } = await _supabase.rpc('erp_service_access_state');
      if (!error && isCurrent() && data?.closed === true) {
        location.replace('service_contracts.html');
        return true;
      }
    } catch (_) {}
    return false;
  },
  requireUser: async function(_supabase, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const alertFn = typeof opts.alertFn === 'function'
      ? opts.alertFn
      : function(msg) {
          window.ErpRuntimeGuard.showInlineAlert(String(msg || '확인이 필요합니다.'));
        };
    const sessionState = await window.ErpRuntimeGuard.getSessionState(_supabase);
    if (!sessionState.ok) {
      if (sessionState.reason === 'auth_required') {
        window.ErpRuntimeGuard.redirectToLogin(opts);
      } else {
        console.error('ErpRuntimeGuard session check failed:', sessionState.error);
        alertFn('로그인 상태를 확인하지 못했습니다.\n연결 상태를 확인한 뒤 새로고침해 주세요.');
      }
      return {
        ok: false,
        reason: sessionState.reason,
        user: null,
        authUser: null,
        session: null,
        error: sessionState.error
      };
    }

    let employee = null;
    try {
      const lease=opts.workspaceBoot===true ? window.ErpRuntimeGuard.workspaceContext(sessionState.user.id) : null;
      employee = lease?.employee || await window.ErpRuntimeGuard.getBoundEmployee(_supabase);
    } catch (error) {
      if (await window.ErpRuntimeGuard.redirectEndedService(_supabase)) return { ok: false, reason: 'service_ended', user: null };
      console.error('ErpRuntimeGuard employee load failed:', error);
      if (window.ErpRuntimeGuard.isAuthError(error)) {
        window.ErpRuntimeGuard.redirectToLogin(opts);
        return {
          ok: false,
          reason: 'auth_required',
          user: null,
          authUser: null,
          session: null,
          error: error
        };
      }
      alertFn('직원 정보를 확인하지 못했습니다.\n연결 상태를 확인한 뒤 새로고침해 주세요.');
      return {
        ok: false,
        reason: 'employee_unavailable',
        user: null,
        authUser: sessionState.user,
        session: sessionState.session,
        error: error
      };
    }

    if (!employee) {
      window.ErpRuntimeGuard.redirectToLogin(opts);
      return {
        ok: false,
        reason: 'employee_missing',
        user: null,
        authUser: sessionState.user,
        session: sessionState.session,
        error: null
      };
    }

    window.ErpRuntimeGuard.rememberEmployee(employee);
    return {
      ok: true,
      reason: null,
      user: employee,
      authUser: sessionState.user,
      session: sessionState.session,
      error: null
    };
  },
  isModuleEnabled: function(runtime, moduleKey) {
    if (!moduleKey) return true;
    if (!runtime || typeof runtime !== 'object') return false;
    const modules = runtime.modules && typeof runtime.modules === 'object' ? runtime.modules : null;
    if (!modules || !(moduleKey in modules)) return true;
    return modules[moduleKey] !== false;
  },
  isAnyModuleEnabled: function(runtime, moduleKeys) {
    const keys = Array.isArray(moduleKeys) ? moduleKeys : [];
    if (keys.length === 0) return true;
    return keys.some(function(moduleKey) {
      return window.ErpRuntimeGuard.isModuleEnabled(runtime, moduleKey);
    });
  },
  isModuleAssigned: function(runtime, moduleKey) {
    const safeKey = String(moduleKey || '').trim();
    if (!safeKey) return true;
    if (String(runtime?.runtime_profile || '') !== 'site_member') return true;
    if (!['member_admin', 'site_admin'].includes(safeKey)) return true;
    const access = runtime?.module_access && typeof runtime.module_access === 'object'
      ? runtime.module_access
      : {};
    return access[safeKey] === true;
  },
  isAnyModuleAssigned: function(runtime, moduleKeys) {
    const keys = Array.isArray(moduleKeys) ? moduleKeys : [];
    if (keys.length === 0) return true;
    return keys.some(function(moduleKey) {
      return window.ErpRuntimeGuard.isModuleEnabled(runtime, moduleKey)
        && window.ErpRuntimeGuard.isModuleAssigned(runtime, moduleKey);
    });
  },
  enforce: async function(_supabase, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const moduleKey = String(opts.moduleKey || '').trim();
    const moduleKeysAny = Array.isArray(opts.moduleKeysAny)
      ? opts.moduleKeysAny.map(function(item) { return String(item || '').trim(); }).filter(Boolean)
      : [];
    const moduleLabel = String(opts.moduleLabel || '이 기능').trim() || '이 기능';
    const redirectUrl = String(opts.redirectUrl || 'index.html').trim() || 'index.html';
    const signOutOnInactive = opts.signOutOnInactive !== false;
    const alertFn = typeof opts.alertFn === 'function'
      ? opts.alertFn
      : function(msg) {
          window.ErpRuntimeGuard.showInlineAlert(String(msg || '확인이 필요합니다.'));
        };

    const read = opts.runtimeRead || window.ErpRuntimeGuard.beginRuntimeRead(_supabase,opts);
    const obsolete = {ok:false,reason:'runtime_read_obsolete',runtime:null,error:null};
    let runtime = null;
    try {
      const reply = await read.promise;
      if (!read.current()) return obsolete;
      if (reply.error) throw reply.error;
      if (read.coop && reply.runtime?.coop_id && reply.runtime.coop_id!==read.coop) {
        alertFn('현재 조합을 다시 확인한 뒤 이 화면을 열어 주세요.');
        return obsolete;
      }
      runtime = window.ErpRuntimeGuard.applyRuntime(_supabase,reply.runtime);
    } catch (error) {
      if (!read.current()) return obsolete;
      if (await window.ErpRuntimeGuard.redirectEndedService(_supabase,read.current)) return { ok: false, reason: 'service_ended', runtime: null };
      if (!read.current()) return obsolete;
      console.error('ErpRuntimeGuard.getRuntime failed:', error);
      if (window.ErpRuntimeGuard.isAuthError(error)) {
        alertFn('로그인 세션이 만료되었습니다.\n다시 로그인해 주세요.');
        window.ErpRuntimeGuard.redirectToLogin({ redirectUrl: redirectUrl });
        return { ok: false, reason: 'auth_required', runtime: null, error: error };
      }
      alertFn('조합 실행 정보를 확인하지 못했습니다.\n연결 상태를 확인한 뒤 새로고침해 주세요.');
      return { ok: false, reason: 'runtime_unavailable', runtime: null, error: error };
    }

    if (!runtime || !runtime.coop_id) {
      alertFn('조합 실행 정보가 준비되지 않았습니다.\n잠시 후 새로고침해 주세요.');
      return { ok: false, reason: 'runtime_missing', runtime: runtime, error: null };
    }

    if (runtime.is_active === false) {
      alertFn('현재 조합 ERP 사용이 중지되었습니다.\n통합 관리자에게 문의해주세요.');
      try {
        localStorage.removeItem('erp_user');
        localStorage.removeItem('erp_permissions');
      } catch (_) {}
      if (signOutOnInactive) {
        try {
          await _supabase.auth.signOut({ scope: 'local' });
        } catch (_) {}
      }
      setTimeout(function() {
        if (signOutOnInactive ? read.afterLocalSignOut() : read.current()) location.href = redirectUrl;
      }, 1200);
      return { ok: false, reason: 'coop_inactive', runtime: runtime, error: null };
    }

    if (moduleKey && !window.ErpRuntimeGuard.isModuleEnabled(runtime, moduleKey)) {
      alertFn(moduleLabel + ' 모듈 사용이 중지되었습니다.\n통합 관리자에게 문의해주세요.');
      setTimeout(function() {
        if (read.current()) location.href = redirectUrl;
      }, 1200);
      return { ok: false, reason: 'module_disabled', runtime: runtime, error: null };
    }

    if (moduleKey && !window.ErpRuntimeGuard.isModuleAssigned(runtime, moduleKey)) {
      alertFn(moduleLabel + ' 담당 관리자로 지정되지 않았습니다.\n통합 관리자에게 담당자 지정을 요청해주세요.');
      setTimeout(function() {
        if (read.current()) location.href = redirectUrl;
      }, 1200);
      return { ok: false, reason: 'module_admin_required', runtime: runtime, error: null };
    }

    if (moduleKeysAny.length > 0 && !window.ErpRuntimeGuard.isAnyModuleEnabled(runtime, moduleKeysAny)) {
      alertFn(moduleLabel + ' 모듈 사용이 중지되었습니다.\n통합 관리자에게 문의해주세요.');
      setTimeout(function() {
        if (read.current()) location.href = redirectUrl;
      }, 1200);
      return { ok: false, reason: 'module_group_disabled', runtime: runtime, error: null };
    }

    if (moduleKeysAny.length > 0 && !window.ErpRuntimeGuard.isAnyModuleAssigned(runtime, moduleKeysAny)) {
      alertFn(moduleLabel + ' 담당 관리자로 지정되지 않았습니다.\n통합 관리자에게 담당자 지정을 요청해주세요.');
      setTimeout(function() {
        if (read.current()) location.href = redirectUrl;
      }, 1200);
      return { ok: false, reason: 'module_admin_required', runtime: runtime, error: null };
    }

    return { ok: true, reason: null, runtime: runtime, error: null };
  }
};
if (window.parent !== window) {
  try { window.parent.ErpWorkspaceShell?.registerInitialWorkspaceDocument?.(window,document); }
  catch (_) {} // Cross-origin frames have no handoff.
}
;
/* shared/auth_broker_helper.js */
/*
Version: v1.0.8
Change: Select cooperative-specific social providers and validate callback/provider pairs.
*/
(function attachAuthBrokerHelper(global) {
  'use strict';

  var EXACT_ALLOWED_HOSTS = {
    'localhost': true,
    '127.0.0.1': true,
    'yonginsolar.kr': true,
    'www.yonginsolar.kr': true,
    'erp.yonginsolar.kr': true,
    'yonginsun.kr': true,
    'www.yonginsun.kr': true,
    'erp.yonginsun.kr': true,
    'hcrec.kr': true,
    'www.hcrec.kr': true,
    'erp.hcrec.kr': true,
    'auth.coopco.kr': true
  };

  var ALLOWED_HOST_SUFFIXES = [
    '.yonginsolar.kr',
    '.yonginsun.kr',
    '.coopco.kr'
  ];

  var ALLOWED_CALLBACK_PATHS = {
    '/auth_callback': true,
    '/auth_callback.html': true,
    '/erp/auth_callback': true,
    '/erp/auth_callback.html': true
  };

  function normalizeHost(value) {
    return String(value || '').trim().toLowerCase().replace(/\.$/, '');
  }

  function getConfig() {
    return global.__AUTH_BROKER_CONFIG__ || {};
  }

  function isHwaseongHost(hostname) {
    return ['hcrec.kr', 'www.hcrec.kr', 'erp.hcrec.kr'].indexOf(normalizeHost(hostname)) >= 0;
  }

  function normalizeProvider(provider, hostname) {
    var raw = String(provider || '').trim().toLowerCase();
    var host = hostname === undefined ? global.location && global.location.hostname : hostname;
    if (isHwaseongHost(host)) {
      if (raw === 'kakao') return 'custom:hcrec-kakao';
      if (raw === 'naver' || raw === 'custom:naver') return 'custom:hcrec-naver';
    }
    if (raw === 'naver') return 'custom:naver';
    return raw;
  }

  function providerMatches(candidate, provider) {
    var raw = String(candidate || '').trim().toLowerCase();
    var expected = normalizeProvider(provider);
    return raw === expected || (expected === 'custom:naver' && raw === 'naver');
  }

  function providerKind(provider) {
    var raw = String(provider || '').trim().toLowerCase();
    if (raw === 'kakao' || raw === 'custom:hcrec-kakao') return 'kakao';
    if (raw === 'naver' || raw === 'custom:naver' || raw === 'custom:hcrec-naver') return 'naver';
    return '';
  }

  function socialScopes(provider, legacyScopes) {
    var selected = normalizeProvider(provider);
    if (selected === 'custom:hcrec-kakao') return 'openid account_email';
    if (selected === 'custom:hcrec-naver') return '';
    return legacyScopes;
  }

  function isProviderAllowedForCallback(provider, callback) {
    var parsed = parseCallbackUrl(callback);
    var raw = String(provider || '').trim().toLowerCase();
    if (!parsed || !providerKind(raw)) return false;
    if (isHwaseongHost(parsed.hostname)) {
      return raw === 'custom:hcrec-kakao' || raw === 'custom:hcrec-naver';
    }
    return raw === 'kakao' || raw === 'custom:naver';
  }

  function getBrokerOrigin() {
    var origin = String(getConfig().origin || '').trim();
    if (!origin) return '';
    try {
      return new URL(origin).origin;
    } catch (_) {
      return '';
    }
  }

  function isProviderEnabled(provider) {
    var normalized = normalizeProvider(provider);
    var enabledProviders = getConfig().enabledProviders || {};
    if (typeof enabledProviders === 'boolean') return enabledProviders;
    if (Array.isArray(enabledProviders)) {
      return enabledProviders.indexOf(normalized) >= 0;
    }
    if (Object.prototype.hasOwnProperty.call(enabledProviders, normalized)) return !!enabledProviders[normalized];
    var legacyKey = providerKind(normalized) === 'naver' ? 'custom:naver' : providerKind(normalized);
    return !!enabledProviders[legacyKey];
  }

  function isModeSupported(mode) {
    var list = getConfig().supportedModes;
    var normalizedMode = String(mode || 'login').trim().toLowerCase();
    if (!Array.isArray(list) || !list.length) return normalizedMode === 'login';
    return list.indexOf(normalizedMode) >= 0;
  }

  function isAllowedHost(hostname) {
    var normalized = normalizeHost(hostname);
    var i;
    if (!normalized) return false;
    if (EXACT_ALLOWED_HOSTS[normalized]) return true;
    for (i = 0; i < ALLOWED_HOST_SUFFIXES.length; i += 1) {
      if (normalized.length > ALLOWED_HOST_SUFFIXES[i].length && normalized.slice(-ALLOWED_HOST_SUFFIXES[i].length) === ALLOWED_HOST_SUFFIXES[i]) {
        return true;
      }
    }
    return false;
  }

  function parseCallbackUrl(raw) {
    try {
      var parsed = new URL(String(raw || ''), global.location && global.location.href ? global.location.href : 'https://auth.coopco.kr/');
      if (!/^https?:$/i.test(parsed.protocol)) return null;
      if (!isAllowedHost(parsed.hostname)) return null;
      if (!ALLOWED_CALLBACK_PATHS[parsed.pathname]) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function buildStartUrl(options) {
    var opts = options || {};
    var provider = normalizeProvider(opts.provider);
    var mode = String(opts.mode || 'login').trim().toLowerCase();
    var brokerOrigin = getBrokerOrigin();
    var callbackUrl = parseCallbackUrl(opts.callback);
    var startUrl;

    if (!brokerOrigin) return '';
    if (!provider || !isProviderEnabled(provider)) return '';
    if (!isModeSupported(mode)) return '';
    if (!callbackUrl) return '';
    if (!isProviderAllowedForCallback(provider, callbackUrl.href)) return '';

    startUrl = new URL('/auth_broker_start', brokerOrigin);
    startUrl.searchParams.set('provider', provider);
    startUrl.searchParams.set('mode', mode);
    startUrl.searchParams.set('callback', callbackUrl.href);

    if (opts.app) startUrl.searchParams.set('app', String(opts.app));
    var scopes = socialScopes(provider, opts.scopes);
    if (scopes) startUrl.searchParams.set('scopes', String(scopes));
    if (opts.queryParams && typeof opts.queryParams === 'object') {
      Object.keys(opts.queryParams).forEach(function (key) {
        var value = opts.queryParams[key];
        if (value === null || value === undefined || value === '') return;
        startUrl.searchParams.set('qp_' + String(key), String(value));
      });
    }

    return startUrl.href;
  }

  function isSignupPageLocation() {
    try {
      var pathname = String(global.location && global.location.pathname || '').toLowerCase();
      return pathname === '/signup' || pathname === '/signup.html';
    } catch (_) {
      return false;
    }
  }

  function installSignupAuthStateCallbackDeferrer() {
    if (!isSignupPageLocation()) return;
    if (!global.supabase || typeof global.supabase.createClient !== 'function') return;
    if (global.supabase.__coopSignupAuthStateDeferrerInstalled) return;

    var originalCreateClient = global.supabase.createClient;
    global.supabase.createClient = function createClientWithSignupAuthDeferrer() {
      var client = originalCreateClient.apply(this, arguments);

      try {
        if (
          client &&
          client.auth &&
          typeof client.auth.onAuthStateChange === 'function' &&
          !client.auth.__coopSignupAuthStateDeferrerInstalled
        ) {
          var originalOnAuthStateChange = client.auth.onAuthStateChange.bind(client.auth);
          client.auth.onAuthStateChange = function onAuthStateChangeOutsideSignupLock(callback) {
            if (typeof callback !== 'function') {
              return originalOnAuthStateChange(callback);
            }

            return originalOnAuthStateChange(function deferSignupAuthStateCallback(event, session) {
              global.setTimeout(function runDeferredSignupAuthStateCallback() {
                try {
                  callback(event, session);
                } catch (error) {
                  console.warn('[auth-broker-helper] deferred signup auth callback failed');
                }
              }, 0);
            });
          };
          client.auth.__coopSignupAuthStateDeferrerInstalled = true;
        }
      } catch (error) {
        console.warn('[auth-broker-helper] signup auth deferrer install failed');
      }

      return client;
    };
    global.supabase.__coopSignupAuthStateDeferrerInstalled = true;
  }
  // End of installSignupAuthStateCallbackDeferrer

  var signupSocialReturnResumeLockedUntil = 0;

  function isSignupSocialReturnLocation() {
    try {
      if (!isSignupPageLocation()) return false;
      return new URLSearchParams(global.location.search || '').has('auth_return');
    } catch (_) {
      return false;
    }
  }

  function triggerSignupSocialReturnResume(reason) {
    var now = Date.now();
    if (!isSignupSocialReturnLocation()) return;
    if (now < signupSocialReturnResumeLockedUntil) return;
    signupSocialReturnResumeLockedUntil = now + 6500;

    global.setTimeout(function () {
      var result = null;
      try {
        if (typeof global.checkCurrentSignupSessionOnLoad === 'function') {
          result = global.checkCurrentSignupSessionOnLoad({
            reason: 'auth-broker-helper:' + String(reason || 'return'),
            showFailure: true
          });
        } else if (typeof global.resumeSignupFromCurrentSession === 'function') {
          result = global.resumeSignupFromCurrentSession('auth-broker-helper:' + String(reason || 'return'));
        }
      } catch (error) {
        console.warn('[auth-broker-helper] signup social return resume failed');
      }

      if (result && typeof result.finally === 'function') {
        result.finally(function () {
          signupSocialReturnResumeLockedUntil = Date.now() + 250;
        });
      } else {
        signupSocialReturnResumeLockedUntil = Date.now() + 250;
      }
    }, 0);
  }

  function attachSignupSocialReturnResumeHooks() {
    if (!global.addEventListener) return;

    global.addEventListener('pageshow', function (event) {
      if (event && event.persisted) triggerSignupSocialReturnResume('pageshow');
    });

    global.addEventListener('focus', function () {
      triggerSignupSocialReturnResume('focus');
    });

    if (global.document && global.document.addEventListener) {
      global.document.addEventListener('visibilitychange', function () {
        if (global.document.hidden) return;
        triggerSignupSocialReturnResume('visibilitychange');
      });
    }
  }

  global.AuthBrokerHelper = {
    getBrokerOrigin: getBrokerOrigin,
    normalizeProvider: normalizeProvider,
    providerMatches: providerMatches,
    providerKind: providerKind,
    socialScopes: socialScopes,
    isHwaseongHost: isHwaseongHost,
    isProviderAllowedForCallback: isProviderAllowedForCallback,
    isProviderEnabled: isProviderEnabled,
    parseCallbackUrl: parseCallbackUrl,
    buildStartUrl: buildStartUrl
  };

  installSignupAuthStateCallbackDeferrer();
  attachSignupSocialReturnResumeHooks();
})(window);
