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
;
/* shared/coop_routes.js */
/* CoopRoutes v1.0.0 — address generation only; access is checked by the destination. */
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

  global.CoopRoutes = Object.freeze({
    paths,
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
;
/* shared/member_portal_widgets_v5.js */
(function (global) {
  'use strict';
  const doc=global.document;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const isoDay=/^\d{4}-\d{2}-\d{2}$/;
  const kst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
  const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3});
  const stages={0:'후보지 선정',20:'부지 확보',40:'인허가',60:'착공·시공',80:'사용전검사·계통연계',100:'완공·상업운전'};
  const el=(tag,text,cls)=>{
    const node=doc.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  const https=value=>{
    if(typeof value!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s?#]*)?$/i.test(value))return null;
    try { const url=new URL(value);return url.protocol==='https:'&&url.hostname&&!url.username&&!url.password?url:null; }
    catch(_){return null;}
  };
  const dateOrder=(a,b)=>
    String(a.day||'9999').localeCompare(String(b.day||'9999'))
    ||String(a.at||'24:00').localeCompare(String(b.at||'24:00'))
    ||String(a.id||'').localeCompare(String(b.id||''));
  function documentHref(id,origin) {
    if(!uuid.test(String(id||'')))return '';
    if(origin===undefined)return global.CoopRoutes.document({kind:'minute',id,mode:'direct'});
    const url=https(origin);
    return url&&url.pathname==='/'&&!url.port?global.CoopRoutes.document({kind:'minute',id,mode:'direct',origin:url.origin}):'';
  }
  function icon(kind) {
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');
    path.setAttribute('d',kind==='notice'?'M5 3h9l5 5v13H5z M14 3v5h5 M8 12h8 M8 16h6'
      :'M3 7h7l2 2h9v10H3z M6 5h5l2 2h5');
    path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.65');
    path.setAttribute('stroke-linejoin','round');path.setAttribute('stroke-linecap','round');svg.append(path);
    return svg;
  }
  // Meetings end on their local day. Education, events and votes can span dates.
  function currentSchedule(rows,day=kst.format(new Date())) {
    return (Array.isArray(rows)?rows:[]).filter(row=>row&&
      !(['총회','대의원총회','이사회'].includes(row.category)&&isoDay.test(row.day)&&row.day<day));
  }
  function scheduleItem(row,{origin,coopName='' }={}) {
    const item=el('li',null,'member-widget-event');
    const day=isoDay.test(String(row?.day||''))?row.day:'';
    const at=/^\d{2}:\d{2}/.test(String(row?.at||''))?row.at.slice(0,5):'';
    const tile=el('div',null,'member-widget-date');
    if(day){
      const date=el('time',day.slice(5).replace('-','.'),'member-widget-date-number');date.dateTime=day;tile.append(date);
      const days=Math.round((Date.parse(day)-Date.parse(kst.format(new Date())))/86400000);
      if(days>=0)tile.append(el('span',days===0?'오늘':'D-'+days,'member-widget-date-caption'));
    }
    const body=el('div',null,'member-widget-event-body'),meta=el('div',null,'member-widget-tags');
    if(row.category)meta.append(el('span',row.category,'member-widget-tag'));
    if(coopName)meta.append(el('span',coopName,'member-widget-tag member-widget-coop'));
    const label=[day,at,row.location].filter(Boolean).join(' · ');
    body.append(meta,el('strong',row.title||'','member-widget-event-title'));
    if(label)body.append(el('p',label,'member-widget-event-meta'));
    const actions=el('div',null,'portal-schedule-actions');
    for(const [kind,id,text] of [['notice',row.notice_id,'소집 공고'],['materials',row.material_id,'회의 자료']]){
      const href=documentHref(id,origin);if(!href)continue;
      const a=el('a',null,'portal-schedule-link');a.href=href;a.dataset.kind=kind;a.append(icon(kind),doc.createTextNode(text));
      actions.append(a);
    }
    if(actions.childElementCount)body.append(actions);
    item.append(tile,body);return item;
  }
  function renderSchedule(list,rows,options) {
    list.classList.add('member-widget-schedule');
    list.replaceChildren(...(Array.isArray(rows)?rows:[]).slice().sort(dateOrder).map(row=>scheduleItem(row,options)));
  }
  function plantPeriod(now = Date.now()) {
    const clock = (now + 9 * 3600000) % 86400000;
    const start = 6 * 3600000, end = 21.5 * 3600000;
    const night = clock < start || clock >= end;
    const next = clock < start ? start : clock < end ? end : start + 86400000;
    return {night, label:night ? '🌙 야간 휴식 중' : '운영 중', wait:next - clock};
  }
  // One display-only boundary timer for every cooperative on the page.
  let periodTimer;
  function syncPlantPeriod(){
    global.clearTimeout(periodTimer);
    if(doc.hidden)return;
    const nodes=doc.querySelectorAll('[data-member-power-period]');
    if(!nodes.length)return;
    const period=plantPeriod();
    for(const node of nodes){
      const label=period.label;
      if(node.textContent!==label)node.textContent=label;
    }
    periodTimer=global.setTimeout(syncPlantPeriod,period.wait+1);
  }
  doc.addEventListener('visibilitychange',syncPlantPeriod);
  global.addEventListener('pageshow',syncPlantPeriod);
  global.addEventListener('pagehide',()=>global.clearTimeout(periodTimer));
  function renderPlantRows(list,rows,scheduled){
    list.replaceChildren(...rows.map(p=>{
      const li=el('li'), value=el('p');
      if(p.kw!=null)value.append(number.format(p.kw)+' kW · ');
      if(p.status==='운영중'){
        const label=el('span',scheduled?plantPeriod().label:'운영 중');
        if(scheduled)label.dataset.memberPowerPeriod='row';
        value.append(label);
      }else value.append(stages[p.progress_rate]||p.status||'준비중');
      li.append(el('strong',p.name),value);return li;
    }));
    syncPlantPeriod();
  }
  // Both portals use the same short, scope-aware lazy read of the detailed
  // list. The caller provides only its own already-authorized server read.
  function createPlantCard(root,{prefix='',loadDetails,isCurrent=()=>true}={}){
    const part=(tag,text,name,cls)=>{
      const node=el(tag,text,cls);if(prefix)node.id=prefix+name;return node;
    };
    root.classList.add('member-widget-plants');
    const heading=part('h3','우리 조합 발전소 현황','Heading','member-widget-plant-heading');
    if(prefix)root.setAttribute('aria-labelledby',heading.id);
    const summary=part('p',null,'Summary','member-widget-plant-summary');
    const context=part('p',null,'Context','member-widget-event-meta');
    const trigger=part('button','개별 발전소 상세 보기','Open','member-plant-open');
    trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');
    const details=part('dialog',null,'Details','member-plant-dialog');
    const header=el('div',null,'member-plant-header');
    const title=part('h3','발전소 상세','Title');
    const close=el('button','닫기','member-plant-close');
    close.type='button';header.append(title,close);
    const list=part('ul',null,'Rows','member-widget-plant-rows');
    const monitor=part('a','발전 모니터링 ↗','Monitor','portal-schedule-link');
    monitor.target='_blank';monitor.rel='noopener noreferrer';monitor.dataset.kind='materials';
    list.setAttribute('aria-live','polite');
    details.append(header,list);
    root.replaceChildren(heading,summary,context,trigger,monitor,details);root.hidden=true;
    let scope='',loaded=false,run=null,scheduled=false,detailsKey='';
    const current=()=>root.isConnected&&!root.closest('[hidden],[inert]')&&isCurrent();
    function cancelRead(){
      const previous=run;run=null;
      if(previous){previous.abort();details.removeAttribute('aria-busy');}
    }
    function dismiss(){
      cancelRead();
      if(details.open)details.close();
    }
    function suspend(){
      if(doc.hidden&&root.isConnected)cancelRead();
      else dismiss();
    }
    async function resume(explicit=false){
      // Repainting the same summary is not a request to retry a failed read.
      if(!explicit&&list.querySelector('.member-widget-retry'))return;
      if(!details.open||loaded||run||!current()||typeof loadDetails!=='function')return;
      const controller=new AbortController();run=controller;
      const {signal}=controller;
      const alive=()=>run===controller&&details.open&&current();
      const aborted=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
      const timer=setTimeout(()=>controller.abort(new DOMException('PLANT_READ_TIMEOUT','TimeoutError')),10000);
      details.setAttribute('aria-busy','true');list.replaceChildren(el('li','발전소를 불러오는 중…'));
      try {
        const rows=await Promise.race([loadDetails(signal),aborted]);
        if(!alive()||signal.aborted)return;
        if(!Array.isArray(rows))throw Error('PLANT_READ_UNAVAILABLE');
        if(rows.length)renderPlantRows(list,rows,scheduled);else list.replaceChildren(el('li','등록된 발전소가 없습니다.'));
        loaded=true;
      }catch(_){
        if(!alive())return;
        const li=el('li','발전소를 불러오지 못했습니다. '),retry=el('button','다시 확인','member-widget-retry');
        retry.type='button';retry.onclick=()=>void resume(true);li.append(retry);list.replaceChildren(li);
      }finally{
        clearTimeout(timer);
        if(run===controller){run=null;details.removeAttribute('aria-busy');}
      }
    }
    function update(plants,key,coopName=''){
      title.textContent=coopName?coopName+' 발전소 상세':'우리 조합 발전소 상세';
      details.setAttribute('aria-label',title.textContent);
      const nextSchedule=plants?.half_hour===true;
      const changedScope=key!==scope||!plants?.count;
      const nextKey=JSON.stringify([nextSchedule,plants?.count,plants?.operating,plants?.preparing,plants?.total_kw,plants?.representative]);
      if(changedScope||detailsKey!==nextKey){
        scheduled=nextSchedule;detailsKey=nextKey;
        if(changedScope)dismiss();else cancelRead();
        loaded=false;list.replaceChildren();scope=key;
      }
      root.hidden=!plants?.count;
      if(root.hidden){
        summary.textContent='';context.textContent='';monitor.hidden=true;monitor.removeAttribute('href');return;
      }
      const total=plants.total_kw==null?'':' · 총 '+number.format(plants.total_kw)+' kW';
      const mixed=plants.operating>0&&plants.operating<plants.count;
      summary.textContent=plants.operating
        ? (scheduled?'':'운영 중 ')+plants.operating+'개소'+(mixed?'':total)
        : (plants.preparing?'준비중 '+plants.preparing+'개소':'등록 '+plants.count+'개소')+total;
      if(scheduled&&plants.operating){
        const note=el('span',plantPeriod().label);note.dataset.memberPowerPeriod='summary';
        summary.append(' · ',note);syncPlantPeriod();
      }
      context.textContent=mixed?'전체 '+plants.count+'개소'+total:plants.representative
        ? plants.representative+(plants.count>1?' 외 '+(plants.count-1)+'개소':''):'';
      if(plants.half_hour===true)context.textContent+=(context.textContent?' · ':'')+'발전 시간대(06:00~21:30) 30분마다 자동 수집하며 야간에는 수집을 중단합니다.';
      const url=https(plants.monitor_url);
      monitor.hidden=!url;
      if(url)monitor.href=url.href;else monitor.removeAttribute('href');
      void resume();
    }
    trigger.addEventListener('click',()=>{
      if(!current()||details.open)return;
      details.showModal();
      list.scrollTop=0;
      close.focus({preventScroll:true});
      void resume(true);
    });
    close.addEventListener('click',dismiss);
    details.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
    details.addEventListener('close',()=>{if(!details.open)cancelRead();});
    return {root,update,suspend,resume};
  }
  global.CoopMemberPortalWidgets=Object.freeze({dateOrder,documentHref,currentSchedule,scheduleItem,renderSchedule,createPlantCard});
})(window);
;
/* shared/energy_unit_format_v1.js */
/* Display only: inputs, totals and exports keep their original kWh values. */
(function (root) {
  'use strict';

  const plain = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
  const scaled = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const exact = new Intl.NumberFormat('ko-KR', { maximumSignificantDigits: 21 });
  // Half of the lower unit's last displayed digit, expressed in kWh.
  const mwhAt = 10_000 - 0.05;
  const gwhAt = 1_000_000 - 5;

  function amount(value) {
    const kwh = typeof value === 'number' ? value
      : typeof value === 'string' && /^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?$/i.test(value.trim())
        ? Number(value) : NaN;
    return Number.isFinite(kwh) && kwh >= 0 ? (kwh === 0 ? 0 : kwh) : null;
  }

  function formatParts(value) {
    const kwh = amount(value);
    if (kwh === null) return null;
    const unit = kwh >= gwhAt ? 'GWh' : kwh >= mwhAt ? 'MWh' : 'kWh';
    const converted = unit !== 'kWh';
    const valueText = converted ? scaled.format(kwh / (unit === 'GWh' ? 1_000_000 : 1_000)) : plain.format(kwh);
    return { valueText, unit, text: valueText + ' ' + unit, exactKwhText: exact.format(kwh) + ' kWh', scaled: converted };
  }

  function formatText(value, fallback = '—') {
    return formatParts(value)?.text ?? fallback;
  }

  function formatExactKwh(value, fallback = '—') {
    const kwh = amount(value);
    return kwh === null ? fallback : exact.format(kwh) + ' kWh';
  }

  function highlightUnit(node) {
    // The suffix may follow existing animated digits. Do not replace them or the title.
    const tail = node.lastChild;
    const suffix = tail?.nodeType === 3 && /(^|[ (])([MG])Wh\)?$/.exec(tail.data);
    if (!suffix) return;
    const at = suffix.index + suffix[1].length;
    const prefix = node.ownerDocument.createElement('span');
    prefix.className = 'coop-energy-unit-prefix';
    prefix.dataset.energyPrefix = prefix.textContent = suffix[2];
    tail.replaceWith(tail.data.slice(0, at), prefix, tail.data.slice(at + 1));
  }

  root.CoopEnergyUnitFormat = Object.freeze({ formatParts, formatText, formatExactKwh, highlightUnit });
})(window);
