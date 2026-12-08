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
