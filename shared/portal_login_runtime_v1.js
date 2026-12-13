/* Generated member portal entry. Rebuild from the source paths below. */
/* shared/checked_upload.js */
/* Version: 1.0.0 | Validated uploads retain the caller's Storage permissions. */
(function (global) {
  'use strict';
  const guarded = new Set(['assets', 'attachments', 'candidates', 'candidate_proofs', 'official-documents',
    'participation-files', 'contracts', 'meeting-package-files', 'signature-previews', 'sun-village-signatures', 'erp-proposal-library']);
  const installed = new WeakSet();
  const messages = {
    FILE_BLOCKED: '실행 파일·스크립트·HTML·매크로 문서는 첨부할 수 없습니다.',
    FILE_ACTIVE_CONTENT: '매크로나 실행 내용이 포함된 문서는 첨부할 수 없습니다.',
    FILE_FORMAT: '파일 내용과 형식이 맞지 않습니다. 원본 파일을 다시 저장한 뒤 선택해 주세요.',
    FILE_UNSUPPORTED: '지원하지 않는 파일 형식입니다. PDF 또는 일반 업무 문서로 저장해 주세요.',
    FILE_LEGACY_EXCEL: '이 Excel 파일은 매크로 여부를 안전하게 확인할 수 없습니다. XLSX 또는 PDF로 저장해 주세요.',
    FILE_COMPLEX_FORMAT: '이 문서의 내부 형식을 안전하게 확인할 수 없습니다. PDF로 저장한 뒤 첨부해 주세요.',
    FILE_ARCHIVE_LIMIT: '문서 내부 크기가 검사 한도를 넘습니다. PDF로 저장하거나 파일을 나누어 주세요.',
    FILE_ENCRYPTED_OR_FORMAT: '암호가 걸렸거나 내부 형식을 확인할 수 없는 문서입니다. PDF로 저장한 뒤 첨부해 주세요.',
    IMAGE_REQUIRED: '이곳에는 JPG·PNG·WebP·GIF 등의 이미지 파일을 올려 주세요.',
    FILE_SIZE: '빈 파일이나 이 화면의 크기 제한을 넘는 파일은 첨부할 수 없습니다.',
    UPLOAD_FORBIDDEN: '이 파일을 저장할 권한이 없습니다. 로그인과 담당 업무 권한을 확인해 주세요.'
  };
  function install(client) {
    if (!client?.storage || installed.has(client)) return client;
    installed.add(client);
    const original = client.storage.from.bind(client.storage);
    client.storage.from = function (bucket) {
      const storage = original(bucket);
      if (!guarded.has(bucket)) return storage;
      async function send(body) {
        try {
          const { data, error } = await client.functions.invoke('checked-upload', { body });
          if (error || !data?.ok) {
            let code = data?.code;
            if (!code && error?.context?.json) { try { code = (await error.context.json()).code; } catch (_) {} }
            return { data: null, error: { name: 'StorageApiError', message: messages[code] || '파일을 저장하지 못했습니다. 다시 로그인하거나 파일 형식을 확인해 주세요.', code: code || 'UPLOAD_FAILED' } };
          }
          return { data: data.data, error: null };
        } catch (_) { return { data: null, error: { name: 'StorageApiError', message: '파일 전송에 실패했습니다. 연결 상태를 확인해 주세요.', code: 'UPLOAD_FAILED' } }; }
      }
      function upload(path, file, options = {}) {
        const form = new FormData();
        form.set('bucket', bucket); form.set('path', path); form.set('upsert', options.upsert === true ? 'true' : 'false');
        form.set('cacheControl', String(options.cacheControl || '3600'));
        form.set('file', file instanceof Blob ? file : new Blob([file]), String(file?.name || path.split('/').pop()));
        return send(form);
      }
      storage.upload = upload;
      storage.update = (path, file, options = {}) => upload(path, file, { ...options, upsert: true });
      storage.copy = (source, path) => send({ action: 'copy', bucket, source, path });
      return storage;
    };
    return client;
  }
  global.CoopCheckedUploads = Object.freeze({ install, version: '1.0.0' });
  if (global.supabase?.createClient && !global.supabase.__coopCheckedUploads) {
    const create = global.supabase.createClient;
    global.supabase.createClient = function () { return install(create.apply(this, arguments)); };
    global.supabase.__coopCheckedUploads = true;
  }
})(globalThis);
;
/* shared/image_display.js */
/* Version 1.0.1 — Public display copies; original requests are user initiated. */
(function(global){
 'use strict';
 const prefix='/storage/v1/object/public/assets/',host='ifdqlwxgqgsvnawmhlfc.supabase.co',suffix='.screen.webp';
 function storageUrl(value){try{const u=new URL(String(value||''));return u.protocol==='https:'&&u.hostname===host&&!u.username&&!u.password&&!u.search&&u.pathname.startsWith(prefix)?u:null;}catch(_){return null;}}
 function original(value){const u=storageUrl(value);if(!u)return String(value||'');if(u.pathname.endsWith(suffix))u.pathname=u.pathname.slice(0,-suffix.length);return u.href;}
 function display(value,size='large'){
  const u=storageUrl(value);if(!u)return String(value||'');
  if(u.pathname.endsWith(suffix))return u.href;
  let name;try{name=decodeURIComponent(u.pathname.slice(prefix.length));}catch(_){return u.href;}
  return global.CoopPublicImageIndex?.[name]?.[size==='small'?'small':'large']||u.href;
 }
 async function prepare(file){
  if(!file||file.size<64000||!/^image\/(png|jpeg|webp)$/.test(file.type||''))return null;
  let bitmap,objectUrl;
  try{
   if(global.createImageBitmap)bitmap=await global.createImageBitmap(file,{imageOrientation:'from-image'});
   else {objectUrl=URL.createObjectURL(file);bitmap=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('IMAGE_DECODE_FAILED'));im.src=objectUrl;});}
   const w=bitmap.width||bitmap.naturalWidth,h=bitmap.height||bitmap.naturalHeight;
   if(!w||!h||w*h>50000000)throw Error('IMAGE_DIMENSION_LIMIT');
   const ratio=Math.min(1,1600/Math.max(w,h)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('IMAGE_CANVAS_UNAVAILABLE');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.86));
   if(!blob||blob.type!=='image/webp'||blob.size>=file.size)return null;
   return new File([blob],String(file.name||'image')+suffix,{type:'image/webp'});
  }finally{bitmap?.close?.();if(objectUrl)URL.revokeObjectURL(objectUrl);}
 }
 async function upload(client,file,path){
  // Both files go through checked-upload using the same caller and Storage RLS.
  let variant;try{variant=await prepare(file);}catch(_){variant=null;}
  const bucket=client.storage.from('assets');
  const first=await bucket.upload(path,file,{upsert:false});if(first.error)throw first.error;
  if(variant){try{const second=await bucket.upload(path+suffix,variant,{upsert:false,cacheControl:'31536000'});if(!second.error)return bucket.getPublicUrl(path+suffix).data.publicUrl;}catch(_){/* Original was saved; a display-copy failure must not discard it. */}}
  return bucket.getPublicUrl(path).data.publicUrl;
 }
 function view(value,alt='사진'){
  const source=original(value);if(!storageUrl(source)||new URLSearchParams(global.location?.search||'').get('home_preview')==='1')return;
  const dialog=document.createElement('dialog');dialog.className='coop-image-viewer';dialog.setAttribute('aria-label','사진 크게 보기');
  const header=document.createElement('div'),close=document.createElement('button'),image=document.createElement('img'),link=document.createElement('a');
  close.type='button';close.textContent='닫기';link.textContent='원본 보기';link.href=source;link.target='_blank';link.rel='noopener noreferrer';
  header.append(link,close);image.alt=String(alt||'사진');image.src=display(value,'large');image.decoding='async';dialog.append(header,image);
  document.body.appendChild(dialog);close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{image.removeAttribute('src');dialog.remove();});dialog.showModal();
 }
 function enableImage(image){
  if(!canViewImage(image))return;
  image.dataset.imageViewer='true';image.setAttribute('tabindex','0');image.setAttribute('role','button');image.setAttribute('aria-label',(image.alt||'사진')+' 크게 보기');
 }
 function canViewImage(image){
  if(!storageUrl(image.dataset.originalSrc||'')||image.closest('a,button,[onclick],.partner-logo-renderer')||new URLSearchParams(global.location?.search||'').get('home_preview')==='1'||global.location?.pathname?.startsWith('/erp/'))return false;
  for(let n=image;n&&n!==document.body;n=n.parentElement){if(typeof n.onclick==='function'||(n!==image&&n.getAttribute('role')==='button'))return false;}
  return true;
 }
 if(global.document&&!/^erp\./.test(global.location?.hostname||'')&&!global.location?.pathname?.startsWith('/erp/')&&!global.location?.pathname?.startsWith('/membermanage')&&new URLSearchParams(global.location?.search||'').get('home_preview')!=='1'){
  const style=document.createElement('style');style.textContent='.coop-image-viewer{width:min(94vw,1100px);max-height:94vh;padding:16px;border:0;border-radius:12px;background:var(--bs-body-bg,#fff);color:var(--bs-body-color,#20252a);word-break:keep-all}html[data-theme=dark] .coop-image-viewer{background:#1f2723;color:#f1f5f2}.coop-image-viewer::backdrop{background:#0009}.coop-image-viewer>div{display:flex;justify-content:flex-end;align-items:center;gap:20px;margin-bottom:12px}.coop-image-viewer button{background:#186841;color:#fff;border:0;border-radius:6px;padding:8px 18px}.coop-image-viewer a{color:inherit;text-decoration:underline}.coop-image-viewer img{max-width:100%;max-height:78vh;display:block;margin:auto;object-fit:contain}img[data-image-viewer=true]{cursor:zoom-in}';document.head.appendChild(style);
  document.addEventListener('click',event=>{const im=event.target.closest?.('img[data-image-viewer=true]');if(im&&canViewImage(im)){event.preventDefault();view(im.dataset.originalSrc,im.alt);}});
  document.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)&&event.target.matches?.('img[data-image-viewer=true]')&&canViewImage(event.target)){event.preventDefault();view(event.target.dataset.originalSrc,event.target.alt);}});
  const scan=root=>{if(root.matches?.('img[data-original-src]'))enableImage(root);root.querySelectorAll?.('img[data-original-src]').forEach(enableImage);};
  document.addEventListener('DOMContentLoaded',()=>{scan(document.body);new MutationObserver(changes=>{for(const change of changes){if(change.type==='attributes')enableImage(change.target);else change.addedNodes.forEach(node=>scan(node));}}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-original-src']});});
 }
 global.CoopDisplayImages=Object.freeze({display,original,prepare,upload,view,version:'1.0.1'});
})(window);
;
/* shared/boot_guard.js */
/*
Version: v1.0.0
Change: Shared boot guard helpers for success-only cache, single-flight actions, and fatal/transient error classification.
*/
(function attachBootGuard(global) {
  'use strict';

  function getErrorCode(error) {
    if (!error) return '';
    return String(
      error.code ||
      error.error_code ||
      error.statusCode ||
      error.status ||
      ''
    ).trim();
  }

  function getErrorMessage(error) {
    if (!error) return '';
    return String(
      error.message ||
      error.error_description ||
      error.details ||
      error.error ||
      error
    ).trim();
  }

  function matchRule(rule, error, message, code) {
    if (!rule) return false;
    if (typeof rule === 'function') return !!rule(error);
    if (rule instanceof RegExp) return rule.test(message) || rule.test(code);
    if (Array.isArray(rule)) return rule.some((entry) => matchRule(entry, error, message, code));
    const text = String(rule).trim();
    return text === message || text === code;
  }

  function classifyError(error, options) {
    const config = options || {};
    const message = getErrorMessage(error);
    const code = getErrorCode(error);
    const fatalRules = []
      .concat(config.fatalMessages || [])
      .concat(config.fatalCodes || [])
      .concat(config.fatalRules || []);

    if (fatalRules.some((rule) => matchRule(rule, error, message, code))) {
      return 'fatal';
    }
    return 'transient';
  }

  function createSuccessCachedTask(loader) {
    let cachedValue;
    let hasCachedValue = false;
    let inFlight = null;

    async function run(options) {
      const force = !!(options && options.force);
      if (!force && hasCachedValue) return cachedValue;
      if (!force && inFlight) return inFlight;

      inFlight = Promise.resolve()
        .then(() => loader())
        .then((value) => {
          cachedValue = value;
          hasCachedValue = true;
          return value;
        })
        .catch((error) => {
          cachedValue = undefined;
          hasCachedValue = false;
          throw error;
        })
        .finally(() => {
          if (!hasCachedValue) inFlight = null;
        });

      return inFlight;
    }

    function reset() {
      cachedValue = undefined;
      hasCachedValue = false;
      inFlight = null;
    }

    return {
      run,
      reset,
      hasCachedValue: function hasCachedValueFn() {
        return hasCachedValue;
      }
    };
  }

  function createSingleFlightAction(action) {
    let inFlight = null;
    return async function runSingleFlight() {
      if (inFlight) return inFlight;
      const args = arguments;
      inFlight = Promise.resolve()
        .then(() => action.apply(null, args))
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    };
  }

  global.BootGuard = {
    classifyError,
    createSingleFlightAction,
    createSuccessCachedTask,
    getErrorCode,
    getErrorMessage
  };
})(window);
;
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
;
/* shared/theme.js */
(function () {
  'use strict';

  const STORAGE_KEY = 'coop-color-theme';
  const root = document.documentElement;
  const script = document.currentScript;
  const showToggle = script?.dataset.themeToggle !== 'off';
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  const mobileScreen = window.matchMedia('(max-width:767.98px)');
  const editorPreview = new URLSearchParams(window.location.search).get('home_preview') === '1' && window.parent !== window;
  let toggleControl = null;
  let selectedMode = editorPreview ? 'light' : readStoredTheme() || 'auto';

  const routePath = window.location.pathname
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const pageKey = (routePath && window.location.pathname.endsWith('/') ? `${routePath}/index` : routePath)
    .replace(/\.html$/i, '')
    .replace(/\//g, '-') || 'index';
  root.dataset.themePage = pageKey;

  function readStoredTheme() {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (_) {
      return null;
    }
  }

  function writeStoredTheme(value) {
    if (editorPreview) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch (_) {
      // Storage can be unavailable in private or embedded browser contexts.
    }
  }

  function clearStoredTheme() {
    if (editorPreview) return;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
      // Storage can be unavailable in private or embedded browser contexts.
    }
  }

  function preferredTheme() {
    if (selectedMode === 'light' || selectedMode === 'dark') return selectedMode;
    return systemTheme.matches ? 'dark' : 'light';
  }

  function updateThemeColor(theme) {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = theme === 'dark' ? '#0b1220' : '#ffffff';
  }

  function updateToggle(theme) {
    if (!toggleControl) return;
    const resolvedLabel = theme === 'dark' ? '야간' : '주간';
    const modeLabel = selectedMode === 'auto' ? `자동 (현재 ${resolvedLabel})` : resolvedLabel;
    toggleControl.setAttribute('aria-label', `화면 모드: ${modeLabel}`);
    toggleControl.dataset.mode = selectedMode;
    toggleControl.dataset.theme = theme;
    const opener = toggleControl.querySelector('[data-theme-open]');
    if (opener) {
      opener.setAttribute('aria-label', `화면 모드 선택 · ${modeLabel}`);
      opener.title = `화면 모드: ${modeLabel}`;
    }

    toggleControl.querySelectorAll('[data-theme-mode]').forEach(function (button) {
      const active = button.dataset.themeMode === selectedMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function applyTheme(theme, notify) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    root.dataset.theme = resolved;
    root.dataset.bsTheme = resolved;
    root.style.colorScheme = resolved;
    updateThemeColor(resolved);
    updateToggle(resolved);

    if (notify) {
      window.dispatchEvent(new CustomEvent('coop-theme-change', {
        detail: { theme: resolved, mode: selectedMode }
      }));
    }
  }

  function installToggle() {
    if (!showToggle || document.querySelector('.site-theme-toggle')) return;

    toggleControl = document.createElement('div');
    toggleControl.className = 'site-theme-toggle';
    toggleControl.setAttribute('role', 'group');
    toggleControl.innerHTML = [
      '<button type="button" class="site-theme-toggle__open" data-theme-open aria-label="화면 모드 선택" aria-expanded="false" aria-controls="site-theme-options"><span aria-hidden="true">◐</span></button>',
      '<div class="site-theme-toggle__options" id="site-theme-options">',
      '<span class="site-theme-toggle__label" aria-hidden="true">화면 모드</span>',
      '<button type="button" class="site-theme-toggle__option" data-theme-mode="auto" aria-label="자동 모드">자동</button>',
      '<button type="button" class="site-theme-toggle__option" data-theme-mode="light" aria-label="주간 모드">주간</button>',
      '<button type="button" class="site-theme-toggle__option" data-theme-mode="dark" aria-label="야간 모드">야간</button>',
      '</div>'
    ].join('');
    const opener = toggleControl.querySelector('[data-theme-open]');
    // A media query may hide the focused button before its change event runs.
    // Remember only control-owned focus; an outside interaction immediately releases it.
    let lastControlFocus = null;
    function closeOptions(restoreFocus) {
      const open = toggleControl.classList.contains('is-expanded');
      toggleControl.classList.remove('is-expanded');
      opener.setAttribute('aria-expanded', 'false');
      if (open && restoreFocus && mobileScreen.matches && toggleControl.contains(document.activeElement)) opener.focus({ preventScroll:true });
    }
    opener.addEventListener('click', function () {
      if (!mobileScreen.matches) return;
      const open = !toggleControl.classList.contains('is-expanded');
      toggleControl.classList.toggle('is-expanded', open);
      opener.setAttribute('aria-expanded', String(open));
      if (open) toggleControl.querySelector('[data-theme-mode].is-active')?.focus({ preventScroll:true });
    });
    toggleControl.addEventListener('click', function (event) {
      const button = event.target.closest('[data-theme-mode]');
      if (!button || !toggleControl.contains(button)) return;

      const mode = button.dataset.themeMode;
      if (mode !== 'auto' && mode !== 'light' && mode !== 'dark') return;

      selectedMode = mode;
      if (mode === 'auto') clearStoredTheme();
      else writeStoredTheme(mode);
      applyTheme(preferredTheme(), true);
      closeOptions(true);
    });
    toggleControl.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !toggleControl.classList.contains('is-expanded')) return;
      event.preventDefault();event.stopPropagation();closeOptions(true);
    });
    document.addEventListener('pointerdown', event => { if (!toggleControl.contains(event.target)) { lastControlFocus = null; closeOptions(false); } });
    document.addEventListener('focusin', event => {
      if (toggleControl.contains(event.target)) lastControlFocus = event.target;
      else { lastControlFocus = null; closeOptions(false); }
    });
    window.addEventListener('blur', () => { lastControlFocus = null; });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { lastControlFocus = null; closeOptions(false); } });
    const resizeToggle = () => {
      const focused = document.activeElement;
      const wasInside = toggleControl.contains(focused) ||
        (focused === document.body && lastControlFocus?.isConnected && !lastControlFocus.getClientRects().length);
      closeOptions(false);
      if (wasInside && document.hasFocus() && toggleControl.getClientRects().length) {
        const next = mobileScreen.matches ? opener : toggleControl.querySelector('[data-theme-mode].is-active');
        if (next && next !== focused && next.getClientRects().length &&
            (focused === document.body || !focused.getClientRects().length)) next.focus({ preventScroll:true });
      }
    };
    mobileScreen.addEventListener?.('change', resizeToggle);
    document.body.appendChild(toggleControl);
    updateToggle(root.dataset.theme || preferredTheme());
  }

  applyTheme(preferredTheme(), false);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installToggle, { once: true });
  } else {
    installToggle();
  }

  const handleSystemThemeChange = function () {
    if (selectedMode === 'auto') applyTheme(systemTheme.matches ? 'dark' : 'light', true);
  };
  if (typeof systemTheme.addEventListener === 'function') {
    systemTheme.addEventListener('change', handleSystemThemeChange);
  } else if (typeof systemTheme.addListener === 'function') {
    systemTheme.addListener(handleSystemThemeChange);
  }

  window.addEventListener('storage', function (event) {
    if (editorPreview) return;
    if (event.key !== STORAGE_KEY) return;
    if (event.newValue === 'light' || event.newValue === 'dark') {
      selectedMode = event.newValue;
    } else {
      selectedMode = 'auto';
    }
    applyTheme(preferredTheme(), true);
  });

  window.CoopTheme = Object.freeze({
    get: function () { return root.dataset.theme || preferredTheme(); },
    mode: function () { return selectedMode; },
    set: function (theme) {
      if (theme !== 'light' && theme !== 'dark') return;
      selectedMode = theme;
      writeStoredTheme(theme);
      applyTheme(theme, true);
    },
    useSystem: function () {
      selectedMode = 'auto';
      clearStoredTheme();
      applyTheme(preferredTheme(), true);
    }
  });
})();
