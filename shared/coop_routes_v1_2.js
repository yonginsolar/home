/* CoopRoutes v1.2.1 — address generation and the mobile menu allowlist, not access control. */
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

  // One menu slot: use the existing education tab when it is accessible.
  const rosterEntry=Object.freeze({id:'btnEducationParticipants',label:'강사·출연자 관리',href:'/erp/participation?view=instructors'});
  function instructorEntry(runtime) {
    if(!runtime?.coop_id||runtime.is_active===false||runtime.runtime_profile==='site_member'||global.ExpoRuntimeBridge)return null;
    const rights=new Set(runtime.effective_permissions||[]),base=new Set(runtime.base_effective_permissions||rights);
    const has=k=>rights.has(k)&&base.has(k);
    if(runtime.modules?.education!==false&&(has('education.manage')||has('member.admin')))return null;
    return runtime.modules?.approval!==false && has('approval.view')
      && ['approval.submit','accounting.edit','education.manage','member.admin'].some(has)?rosterEntry:null;
  }
  const mobileEntries = Object.freeze([
    ["btnApproval","전자결재","/erp/approval"],
    ["btnCoopSettings","조합 기본 설정","/erp/admin_employee?section=settings"],
    ["btnInitialSetup","초기 설정","/erp/initial_setup"],
    ["btnSignature","전자서명","/minutes/minutes_sign?erpWorkspace=signature"],
    ["btnDocuments","문서함","/minutes/minutes_view?erpWorkspace=documents"],
    ["btnMypage","마이페이지","/erp/mypage"],
    ["btnMemberAdmin","조합원 관리","/erp/admin_member?scope=member_admin&tab=members"],
    ["btnSiteAdmin","홈페이지 관리","/erp/admin_member?scope=site_admin&tab=site"],
    ["btnPowerMonitorAdmin","발전소 관리","/erp/coop_power_plants"],
    ["btnEducationParticipants","교육·행사 관리","/erp/participation?view=education"],
    ["btnFestivalReceipts","현금매출·재고·영수증","/erp/festival_receipts"],
  ].map(([id, label, href]) => Object.freeze({ id, label, href })));
  const mobileById = new Map(mobileEntries.map(entry => [entry.id, entry]));
  const mobileQuery = '(max-width: 991.98px)';
  const mobile = Object.freeze({
    entries: mobileEntries,
    query: mobileQuery,
    narrow: () => global.matchMedia?.(mobileQuery).matches === true,
    get: id => mobileById.get(id),
    // Use only AFTER permission/assignment has been confirmed. Alternate PC
    // routes on the same button (external monitoring, homepage/admin scopes)
    // are not upgraded to the mobile task.
    forRoute(id, candidate) {
      const entry=mobileById.get(id);
      if(!entry||!candidate||!global.location?.origin)return null;
      const actual=cleanTask(candidate,new URL('/erp/',global.location.origin).href);
      if(actual===entry.href)return entry;
      if(id==='btnCoopSettings'&&actual===mobileById.get('btnInitialSetup').href)
        return {...entry,href:actual};
      if(id===rosterEntry.id&&actual===rosterEntry.href)return rosterEntry;
      const desktop= id==='btnMemberAdmin' ? '/erp/admin_member?scope=member_admin&tab=dashboard' : '';
      return actual&&actual===desktop?entry:null;
    }
  });

  // Shared preconditions for optional reads. Server decisions still gate each link.
  function menuScope(runtime) {
    const effective=new Set(runtime?.effective_permissions||[]);
    const base=new Set(runtime?.base_effective_permissions||effective);
    const has=key=>effective.has(key)&&base.has(key);
    const profile=runtime?.runtime_profile||'legacy_full';
    const full=profile==='legacy_full', narrow=profile==='site_member';
    const active=!!runtime?.coop_id&&runtime.is_active!==false;
    const standard=active&&!narrow&&profile!=='workforce_lite';
    const finance=standard&&runtime.modules?.accounting!==false&&(has('accounting.view')||has('accounting.edit'));
    return {
      has, full, narrow, promo:standard, promoBase:has('member.admin')||has('site.admin'),
      funding:finance&&runtime.coop_legal_type==='social', festival:finance&&full,
      village:active&&!narrow&&(runtime.sector||'energy')==='energy'
    };
  }

  global.CoopRoutes = Object.freeze({
    paths,
    mobile,
    instructorEntry,
    menuScope,
    basicSettingsAdmin:role=>['admin','admin_all'].includes(String(role||'').toLowerCase()),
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
