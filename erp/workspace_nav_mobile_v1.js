/* ERP workspace navigation v1.9.4 — canonical task URLs. */
(() => {
  'use strict';
  // Embedded task panels keep their parent workspace navigation rather than nesting a second rail.
  if (window.top !== window.self) return;
  const VERSION = '20261222.scope-navigation';
  const catalog = [
    ['btnApproval', '전자결재', 'approval', 'approval', ['approval.view'], '✎', true],
    ['btnMypage', '마이페이지', 'mypage', 'mypage', ['mypage.view'], '◎', true],
    ['btnAccounting', '회계 관리', 'accounting', 'accounting', ['accounting.view'], '▤'],
    ['btnAdmin', '직원 관리', 'admin_employee', 'hr', ['hr.admin'], '♙', true],
    ['btnCoopSettings', '조합 기본 설정', 'admin_employee?section=settings', '', [], '⚙', true],
    ['btnInitialSetup', '초기 설정', 'initial_setup', '', [], '⚙', true],
    ['btnMemberAdmin', '조합원 관리', 'admin_member?scope=member_admin&tab=dashboard', 'member_admin', ['member.admin'], '♧', true],
    ['btnParticipationAnalytics', '조합원 참여 현황', 'participation_analytics', 'member_admin', ['member.admin'], '▥'],
    ['btnEducationParticipants', '교육·행사 관리', 'participation?view=education', 'education', ['member.admin', 'education.manage'], '▣'],
    ['btnSiteAdmin', '홈페이지 관리', 'admin_member?scope=site_admin&tab=site', 'site_admin', ['site.admin', 'member.admin'], '◫'],
    ['btnQuizAdmin', '퀴즈 관리', 'quiz_admin', 'site_admin', ['site.admin', 'member.admin'], '?'],
    ['btnProposalBuilder', '제안서 만들기', 'proposal_builder', 'site_admin', ['site.admin', 'member.admin'], '▧'],
    ['btnOfficialsAdmin', '임원·위원회 관리', 'officials_admin', '', ['member.admin', 'signature.manage'], '♙'],
    ['btnGovernanceHub', '회의·문서', 'governance', '', ['member.admin', 'site.admin', 'minutes.manage', 'documents.manage', 'signature.manage'], '▱', true],
    ['btnRegistryHub', 'ERP 이용 가이드', 'erp_guide', '', [], '▧', true],
    ['btnRegistryWork', '등기·변경신고', 'registry_hub', '', [], '▱', true],
    ['btnAudit', '감사 로그', 'audit_logs', 'audit', ['audit.view'], '◷'],
    ['btnPerm', '권한 관리', 'permissions', 'permission', ['permission.manage'], '⚿']
  ];
  const extraLabels = {btnCoopcoPromo:'통합 소식·모집 관리',btnVoteHub:'선거·투표 관리',btnServiceContracts:'이용계약·청구서',btnFestivalReceipts:'매출·재고 관리',btnPowerMonitorAdmin:'발전소 관리',btnPlatform:'조합 생성·운영 제어',btnSunVillageDemo:'햇빛소득마을',btnVillageEnergy:'발전·정산 현황'};
  const labels = new Map([...catalog.map(item=>[item[0],item[1]]),...Object.entries(extraLabels)]);
  const compare = (a,b) => a.localeCompare(b,'ko-KR') || (a<b?-1:a>b?1:0);
  const cleanOrder = order => [...new Set((Array.isArray(order)?order:[]).filter(id=>typeof id==='string' && /^btn[A-Za-z0-9_-]{1,80}$/.test(id)))];
  function defaultOrder(ids, fallback = id=>id) { return [...ids].sort((a,b)=>compare(labels.get(a)||fallback(a),labels.get(b)||fallback(b)) || compare(a,b)); }
  const menuGroups = Object.freeze([
    ['내 업무', ['btnApproval','btnMypage','btnDocuments','btnSignature']],
    ['조합원 · 참여', ['btnMemberAdmin','btnEducationParticipants','btnQuizAdmin','btnParticipationAnalytics','btnVoteHub']],
    ['회계 · 행정 · 총회', ['btnAccounting','btnVillageEnergy','btnGovernanceHub','btnOfficialsAdmin','btnRegistryWork','btnFestivalReceipts','btnServiceContracts']],
    ['홈페이지 · 발전소 · 사업', ['btnSiteAdmin','btnPowerMonitorAdmin','btnProposalBuilder','btnSunVillageDemo','btnCoopcoPromo','btnCoopFunding']],
    ['설정 · 시스템', ['btnAdmin','btnCoopSettings','btnInitialSetup','btnPerm','btnAudit','btnRegistryHub','btnPlatform']]
  ].map(([title,ids])=>Object.freeze([title,Object.freeze(ids)])));
  let state = null, generation = 0, panel, list, brand, brandImage, brandSun, toggle, backdrop, returnFocus, orderButton, orderDialog, orderDraft, orderBusy=false;
  let orderPending=false,orderOperation=null,menuRecoveryAsset;
  const orderRecoveryPin=document.currentScript?.dataset||{};
  let connections = new WeakMap();
  const authBound = new WeakSet();
  const menuActors = new WeakMap();
  const menuFields = {
    erp_get_menu_order:null, is_election_admin:null,
    platform_get_context:['is_platform_admin'],
    sun_village_total_manager_context:['enabled','is_total_manager'],
    erp_service_contract:['admin','platform','representative','draft_reviewer','pending_draft_reviews'],
    coopco_promo_admin_context:['allowed','platform','current_coop'],
    coop_funding_context:['allowed','coop_id'],
    festival_receipts_admin:['allowed'], coop_power_plants:['allowed','coop_id'],
    get_my_power_monitor_entry:['allowed','url']
  };
  const menuArgs = {
    erp_service_contract:{p_action:'context'}, festival_receipts_admin:{p_action:'access',p_data:{}},
    coop_power_plants:{p_action:'access'}
  };
  const staleMenu = () => ({data:null,error:{code:'ERP_MENU_CONTEXT_STALE'},retryable:true});
  let featureSearch, searchSerial = 0;
  const searchSources = new WeakMap();
  const narrowScreen = () => matchMedia('(max-width: 991.98px)').matches;
  let setupExpiryTimer;
  const localRoots = '.erp-local-navigation .sidebar-menu,.nav-tabs,.nav-pills,[role="tablist"],.step-tabs,.doc-tabs,.tabs,.sub-tabs,[data-workspace-submenu]';
  let submenu, submenuOwner, submenuRows = [], localNavigationRoots = [], submenuFrame;
  const hubDocuments = new Map(), rowButtons = new WeakMap(), rowExpansion = new WeakMap();
  const isDocumentBox = u => window.ErpWorkspaceRoute?.isDocumentBox?.(u) === true;
  const isSignatureBox = u => window.ErpWorkspaceRoute?.isSignatureBox?.(u) === true;
  const hubBranches = {
    btnVoteHub: {root:'vote_hub',branches:[
      ['cardVoteCreate','새 선거 만들기',u=>/\/vote\/admin_setup(?:\.html)?\/?$/.test(u.pathname)&&u.searchParams.get('mode')==='create'],
      ['cardVoteSetup','선거 설정·명부',u=>/\/vote\/admin_setup(?:\.html)?\/?$/.test(u.pathname)&&u.searchParams.get('mode')!=='create'],
      ['cardVoteAdmin','선거 진행 관리',u=>/\/vote\/admin(?:\.html)?\/?$/.test(u.pathname)],
      ['cardPrefPollCreate','새 선호도 조사 만들기',u=>/\/vote\/poll_setup(?:\.html)?\/?$/.test(u.pathname)],
      ['cardPrefPollAdmin','선호도 조사 관리',u=>/\/vote\/poll_admin(?:\.html)?\/?$/.test(u.pathname)]
    ]}
  };
  // Layout only: new task groups start folded; permissions always come from the server.
  let openSubmenus = new Set();
  try { openSubmenus = new Set(cleanOrder(JSON.parse(localStorage.getItem('erp_workspace_open_submenus_v2') || '[]'))); } catch (_) {}
  let pageUrl = new URL(location.href), taskDocument = document, localObserver, observedDocument, localClick;
  let path = pageUrl.pathname.replace(/\.html$/, '').replace(/\/$/, '').split('/').pop() || 'index';
  let params = new URLSearchParams(pageUrl.search);
  const isIndex = path === 'index' || path === 'erp';
  const base = '/erp/';
  const url = route => {
    const target=new URL(route,new URL(base,location.origin));
    if (target.origin!==location.origin || target.username || target.password) return target.href;
    const canonical=window.CoopRoutes?.cleanTask(target.href,location.origin);
    if (canonical) return new URL(canonical,location.origin).href;
    if (target.pathname==='/erp/index' || target.pathname==='/erp/index.html') target.pathname='/erp/';
    else if (/^\/(?:erp|minutes|vote)\/[A-Za-z0-9_/-]+\.html$/.test(target.pathname)) target.pathname=target.pathname.slice(0,-5);
    return target.href;
  };
  const isEnergySector = runtime => (runtime?.sector || 'energy') === 'energy';
  const menuAllowedForSector = (runtime, id) => isEnergySector(runtime)
    || (id === 'btnQuizAdmin' ? runtime?.modules?.quiz_admin === true
        : !['btnPowerMonitorAdmin','btnSunVillageDemo','btnVillageEnergy'].includes(id));
  const groupsFor = runtime => isEnergySector(runtime) ? menuGroups : menuGroups.map(([title, ids]) => [
    ids.includes('btnPowerMonitorAdmin') ? '홈페이지 · 사업' : title,
    ids.filter(id => menuAllowedForSector(runtime, id))
  ]);
  const enabled = (runtime, key) => !key || runtime.modules?.[key] !== false;
  const permissions = runtime => new Set(Array.isArray(runtime.effective_permissions) ? runtime.effective_permissions : []);
  const any = (set, keys) => keys.some(key => set.has(key));

  function activeInitialSetup(runtime) {
    const setup = runtime?.initial_setup;
    const expires = Date.parse(setup?.expires_at || '');
    return runtime?.coop_id && runtime.is_active !== false && Array.isArray(runtime.effective_permissions)
      && setup?.active === true && (!Number.isFinite(expires) || expires > Date.now()) ? setup : null;
  }

  // Keep the existing destinations and guard them independently. Temporary
  // setup rights never turn into a permanent HR or member/site entry.
  function coopSettingsRoute(runtime) {
    if (!runtime?.coop_id || runtime.is_active === false || !Array.isArray(runtime.effective_permissions)) return null;
    const baseRights = new Set(Array.isArray(runtime.base_effective_permissions)
      ? runtime.base_effective_permissions : runtime.effective_permissions);
    if (runtime.runtime_profile === 'site_member') {
      const assigned = key => enabled(runtime, key) && runtime.module_access?.[key] === true;
      const member = baseRights.has('member.admin');
      const scope = member && assigned('member_admin') ? 'member_admin'
        : ((member || baseRights.has('site.admin')) && assigned('site_admin') ? 'site_admin' : '');
      if (scope) return `admin_member?scope=${scope}&sub=certificate-settings&entry=coop-basic`;
    } else if (enabled(runtime, 'hr') && baseRights.has('hr.admin')) {
      return 'admin_employee?section=settings';
    }
    return activeInitialSetup(runtime)?.areas?.basic === true ? 'initial_setup' : null;
  }

  function initialSetupRoute(runtime) {
    const areas = activeInitialSetup(runtime)?.areas;
    return (areas?.site === true || areas?.capital === true) && coopSettingsRoute(runtime) !== 'initial_setup'
      ? 'initial_setup' : null;
  }

  function active(route, menuId) {
    const target = new URL(route, new URL(base, location.origin));
    const leaf = target.pathname.replace(/\.html$/, '').split('/').pop();
    if (leaf === 'admin_member') {
      const scope = params.get('scope') || 'member_admin';
      return path === leaf && scope === target.searchParams.get('scope')
        && (params.get('entry') === 'coop-basic') === (target.searchParams.get('entry') === 'coop-basic');
    }
    if (leaf === 'admin_employee') {
      const settings = target.searchParams.get('section') === 'settings';
      if (path === leaf) return (params.get('section') === 'settings') === settings;
      return !settings && ['hr_insurance', 'employment_contracts', 'village_company_info'].includes(path);
    }
    if (leaf === 'registry_hub') return ['registry_hub', 'registry', 'registry_guide'].includes(path);
    if (menuId === 'btnGovernanceHub') return ['governance', 'meeting_workspace', 'admin_minutes', 'officials_signature_admin'].includes(path)
      || isDocumentBox(pageUrl) || isSignatureBox(pageUrl)
      || (path === 'admin_member' && params.get('scope') === 'documents_admin')
      || (path === 'participation' && params.get('view') === 'meeting');
    if (leaf === 'participation') return path === leaf && (params.get('view') || 'education') === (target.searchParams.get('view') || 'education');
    if (leaf === 'vote_hub') return path === leaf || /\/vote\/(?:admin|admin_setup|poll_admin|poll_setup|results)(?:\.html)?\/?$/.test(pageUrl.pathname);
    return path === leaf;
  }

  // Runtime and all capability answers come from existing authenticated, tenant-scoped RPCs.
  // This does not grant access: destination pages and servers retain their checks.
  const meetingsRoute = window.CoopRoutes?.meeting() || '/minutes/meeting_workspace';
  const documentRoute = window.CoopRoutes?.document({mode:'erp'}) || window.ErpWorkspaceRoute?.documentBox || '/minutes/minutes_view?erpWorkspace=documents';
  const minutesRoute = window.CoopRoutes?.minutesAdmin() || '/minutes/admin_minutes';
  const signatureRoute = window.CoopRoutes?.signature({mode:'erp'}) || window.ErpWorkspaceRoute?.signatureBox || '/minutes/minutes_sign?erpWorkspace=signature';
  function governanceAccess(runtime) {
    const rights=permissions(runtime);
    const base=new Set(runtime.initial_setup?.active && Array.isArray(runtime.base_effective_permissions)?runtime.base_effective_permissions:rights);
    const has=keys=>keys.some(key=>rights.has(key)&&base.has(key));
    return {
      meetings: enabled(runtime,'minutes')&&has(['member.admin','site.admin','minutes.manage']),
      documents: enabled(runtime,'documents'),
      documentAdmin:enabled(runtime,'documents')&&has(['member.admin','site.admin','documents.manage']),
      signature: enabled(runtime,'signature')
    };
  }
  function governanceRows(runtime) {
    const access=governanceAccess(runtime);
    return [
      [access.documents,'documents','📚 문서함',documentRoute,isDocumentBox(pageUrl)],
      [access.meetings||access.signature,'manage',access.meetings?'📝 의사록·전자서명':'📝 전자서명',
        access.meetings?minutesRoute:signatureRoute,path==='admin_minutes'||isSignatureBox(pageUrl)],
      [access.meetings,'progress','🗓️ 회의 진행',meetingsRoute,path==='meeting_workspace'],
      [access.documentAdmin,'rules','⚖️ 규정·정관','admin_member?scope=documents_admin&tab=site',path==='admin_member'&&params.get('scope')==='documents_admin']
    ].filter(([allowed])=>allowed).map(([,key,label,route,selected])=>({key:'governance:'+key,label,href:url(route),selected,parent:null,children:[]}));
  }
  function canOpenRegistryHub(runtime) {
    return !!runtime?.coop_id&&runtime.is_active!==false&&runtime.modules?.member_admin!==false&&Array.isArray(runtime.effective_permissions)&&runtime.effective_permissions.includes('member.admin')&&(!Array.isArray(runtime.base_effective_permissions)||runtime.base_effective_permissions.includes('member.admin'))&&(runtime.runtime_profile!=='site_member'||runtime.module_access?.member_admin===true);
  }
  function allowedItems(runtime) {
    const set = permissions(runtime);
    const narrow = runtime.runtime_profile === 'site_member';
    const baseSet = new Set(runtime.base_effective_permissions || [...set]);
    const settingsRoute = coopSettingsRoute(runtime);
    const items = catalog.filter(item => {
      const [id, , , key, rights] = item;
      if (!menuAllowedForSector(runtime,id)) return false;
      if (id === 'btnCoopSettings') return !!settingsRoute;
      if (id === 'btnInitialSetup') return !!initialSetupRoute(runtime);
      if (id === 'btnRegistryHub') return !!runtime?.coop_id && runtime.is_active!==false;
      if (id === 'btnRegistryWork') return canOpenRegistryHub(runtime);
      if (id === 'btnGovernanceHub') {
        if(narrow)return false;
        const access=governanceAccess(runtime);
        return access.documents||access.signature||access.meetings||access.documentAdmin;
      }
      if (!enabled(runtime, key) || !any(set, rights)) return false;
      if (runtime.initial_setup?.active && !any(baseSet, rights) && !(id==='btnSiteAdmin'&&activeInitialSetup(runtime)?.areas?.site===true)) return false;
      if (id === 'btnOfficialsAdmin' && !['member_admin', 'signature'].some(k => enabled(runtime, k))) return false;
      if (id === 'btnPerm' && runtime.runtime_profile === 'workforce_lite') return false;
      if (narrow) {
        if (!['btnMemberAdmin', 'btnSiteAdmin', 'btnAudit', 'btnRegistryHub'].includes(id)) return false;
        if (['member_admin', 'site_admin'].includes(key) && runtime.module_access?.[key] !== true) return false;
      }
      return true;
    }).map(item => {
      if (item[0] === 'btnCoopSettings') return [item[0], item[1], settingsRoute, ...item.slice(3)];
      if (item[0] === 'btnGovernanceHub') {
        const access=governanceAccess(runtime);
        return [item[0],item[1],access.documents?documentRoute:access.meetings?minutesRoute:access.signature?signatureRoute:item[2],...item.slice(3)];
      }
      return item;
    });
    if (!narrow && runtime.initial_setup?.can_manage && !items.some(item=>item[0]==='btnAdmin')) items.push(['btnAdmin','직원 관리','admin_employee?section=initial_setup','',[],'♙']);
    const roster=window.CoopRoutes?.instructorEntry?.(runtime);
    if(roster&&!items.some(row=>row[0]===roster.id))items.push([roster.id,roster.label,roster.href,'approval',['approval.view'],'▣']);
    return items;
  }

  // UI comparison only, matching the shell's unchanged-base draft boundary.
  // This never authorizes a task or replaces its server permission checks.
  function setupBaseKey(runtime) {
    const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])) : value;
    const value = {...runtime,effective_permissions:runtime.effective_permissions.slice().sort()};
    if (Array.isArray(runtime.base_effective_permissions)) {
      value.effective_permissions=runtime.base_effective_permissions.slice().sort();
      delete value.initial_setup; delete value.base_effective_permissions;
      if (runtime.runtime_profile==='site_member' && runtime.module_access) {
        value.module_access={...runtime.module_access,site_admin:runtime.base_effective_permissions.includes('site.admin')};
      }
    }
    return JSON.stringify(stable(value));
  }
  function setupMenuRuntime(runtime) {
    const expires = Date.parse(runtime.initial_setup?.expires_at || '');
    if (!Array.isArray(runtime.base_effective_permissions) || runtime.initial_setup?.active !== true
      || !Number.isFinite(expires)) return runtime;
    if (Date.now() < expires && state?.expiredSetupDeadline !== expires) return runtime;
    if (state?.runtime === runtime) state.expiredSetupDeadline = expires;
    // The known deadline can only remove temporary menu entries, never grant rights.
    return {...runtime,effective_permissions:runtime.base_effective_permissions.slice(),
      initial_setup:{...runtime.initial_setup,active:false,areas:{}}};
  }
  function refreshSetupMenus() {
    clearTimeout(setupExpiryTimer);
    if (!state) return;
    const runtime=setupMenuRuntime(state.runtime);
    const signature=JSON.stringify([runtime.coop_id,runtime.sector||'energy',runtime.modules?.quiz_admin===true,runtime.initial_setup,runtime.effective_permissions,state.staffScope]);
    if (state.setupMenuSignature !== signature) {
      const allowed=new Map(allowedItems(runtime).map(item=>[item[0],item]));
      if(runtime.runtime_profile==='site_member'&&!state.basicSettingsAdmin)allowed.delete('btnCoopSettings');
      const staffUnconfirmed = ['pending','unverified'].includes(state.staffScope);
      if(state.staffScope==='village') {
        allowed.delete('btnMypage');
        const scope=window.CoopRoutes.menuScope(runtime);
        if(enabled(runtime,'accounting')&&(scope.has('accounting.view')||scope.has('accounting.edit')))
          allowed.set('btnVillageEnergy',['btnVillageEnergy','발전·정산 현황','village_energy_monthly','',[],'☀']);
      } else if(state.staffScope==='pending')allowed.delete('btnMypage');
      if (state.staffScope === 'village' || staffUnconfirmed) {
        allowed.delete('btnCoopSettings');
        allowed.delete('btnInitialSetup');
      }
      if (staffUnconfirmed) allowed.delete('btnAdmin');
      else if (state.staffScope === 'village' && allowed.has('btnAdmin')) {
        const item = allowed.get('btnAdmin');
        allowed.set('btnAdmin',[item[0],'마을 기본정보','village_company_info',...item.slice(3)]);
      }
      const catalogIds=new Set(catalog.map(item=>item[0])); catalogIds.add('btnVillageEnergy');
      if(!permissions(runtime).has('site.admin')&&state.items.some(([id,,route])=>id==='btnPowerMonitorAdmin'&&route==='coop_power_plants')){
        catalogIds.add('btnPowerMonitorAdmin');
        state.shared.delete('coop_power_plants');
      }
      state.items=[...allowed.values(),...state.items.filter(item=>!catalogIds.has(item[0]) && menuAllowedForSector(runtime,item[0]))];
      const couldOrder=state.canOrder,rights=permissions(runtime);
      state.canOrder=runtime.runtime_profile!=='site_member'
        && (state.platformAdmin===true || rights.has('member.admin') || rights.has('site.admin'));
      state.setupMenuSignature=signature; render();
      if (orderDialog?.open) {
        // Refresh both directions without replacing the draft or interrupting a pending save.
        if (!orderBusy && couldOrder!==state.canOrder) orderDialog.querySelector('.erp-order-status').textContent=state.canOrder
          ? '현재 권한을 확인했습니다. 변경한 순서는 유지됩니다.'
          : '현재 권한으로 메뉴 순서를 저장할 수 없습니다. 변경한 순서는 유지됩니다.';
        renderOrder();
      }
    }
    const expires=Date.parse(state.runtime.initial_setup?.expires_at || '');
    if (state.runtime.initial_setup?.active===true && Array.isArray(state.runtime.base_effective_permissions)
      && Number.isFinite(expires) && expires>Date.now()) {
      setupExpiryTimer=setTimeout(refreshSetupMenus,Math.min(expires-Date.now()+1,2147483647));
    }
  }
  function updateSetupRuntime(client, runtime) {
    if (!state || state.client!==client || !runtime?.coop_id || runtime.coop_id!==state.runtime.coop_id
      || runtime.is_active===false || !Array.isArray(runtime.effective_permissions)
      || setupBaseKey(runtime)!==state.baseKey) return false;
    state.runtime=runtime; refreshSetupMenus(); return true;
  }

  function link(item) {
    let [id, label, route, , , symbol] = item;
    const mobile = window.CoopRoutes?.mobile?.forRoute(id, route);
    if (narrowScreen() && mobile) ({label, href:route} = mobile);
    const anchor = document.createElement('a');
    anchor.className = 'erp-workspace-link';
    anchor.dataset.menuId = id;
    anchor.dataset.mobile = id === 'home' || mobile ? 'true' : 'false';
    anchor.href = /^https:\/\//.test(route) ? route : url(route);
    if (route === '/guides/') { anchor.target = '_blank'; anchor.rel = 'noopener'; }
    anchor.title = label;
    const selected = id==='btnDocuments' ? isDocumentBox(pageUrl) : id==='btnSignature' ? isSignatureBox(pageUrl) : active(route,id);
    if (selected) { anchor.classList.add('active'); anchor.setAttribute('aria-current', 'page'); }
    const icon = document.createElement('span');
    icon.className = 'erp-workspace-icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = symbol;
    const text = document.createElement('span'); text.className = 'erp-workspace-label'; text.textContent = label;
    anchor.append(icon, text);
    return anchor;
  }

  function updateBrandLogo(logo) {
    if (!brandImage) return;
    if (logo && brandImage.getAttribute('src') === logo) {
      brandImage.alt = brand.textContent;
      return;
    }
    if (!logo && !brandImage.hasAttribute('src')) return;

    brand.hidden = brandSun.hidden = false;
    // Replacing the image keeps late load/error events from a previous coop
    // from changing the visibility of the current coop's name.
    const next = brandImage.cloneNode();
    next.removeAttribute('src');
    next.hidden = true;
    next.alt = logo ? brand.textContent : '';
    brandImage.replaceWith(next);
    brandImage = next;
    if (!logo) return;
    const showLogo = () => {
      if (brandImage !== next) return;
      const loaded = next.complete && next.naturalWidth > 0;
      next.hidden = !loaded;
      brand.hidden = brandSun.hidden = loaded;
    };
    next.addEventListener('load', showLogo);
    next.addEventListener('error', showLogo);
    next.src = logo;
  }

  function render() {
    if (!panel || !state) return;
    brand.textContent = state.runtime.coop_name || '협동조합 ERP';
    updateBrandLogo(safeBrandAsset(state.branding?.display_url));
    const scopedItems=state.items.filter(([id])=>id!=='btnPlatform'||['ordinary','unneeded'].includes(state.staffScope));
    const mobile=window.CoopRoutes?.mobile;
    if(narrowScreen()&&mobile&&state.runtime.runtime_profile!=='site_member'){
      const access=governanceAccess(setupMenuRuntime(state.runtime));
      for(const [id, allowed, icon] of [['btnDocuments',access.documents,'▱'],['btnSignature',access.signature,'✍']]){
        const entry=mobile.get(id);
        if(allowed&&entry)scopedItems.push([id,entry.label,entry.href,'',[],icon]);
      }
    }
    const ordered = scopedItems.sort((a, b) => {
      const rank = id => { const n = state.order.indexOf(id); return n < 0 ? 1000 : n; };
      return rank(a[0]) - rank(b[0]) || compare(a[1],b[1]) || compare(a[0],b[0]);
    });
    const focused = list.contains(document.activeElement) ? document.activeElement.closest('[data-menu-id]')?.dataset.menuId : null;
    const home = link(['home', '전체 메뉴', 'index', '', [], '⌂', true]);
    const items = new Map(ordered.map(item=>[item[0],item]));
    const defaults = defaultOrder([...items.keys()]);
    // A custom sequence can interleave groups; never silently change that sequence.
    const custom = state.order.some(id=>items.has(id)) && ordered.some((item,index)=>item[0]!==defaults[index]);
    const nodes = [];
    if (!custom) {
      for (const [title,ids] of groupsFor(state.runtime)) {
        const links = ids.filter(id=>items.has(id)).map(id=>{
          const element = link(items.get(id)); items.delete(id); return element;
        });
        if (!links.length) continue;
        const group = document.createElement('div');
        group.className = 'erp-workspace-menu-group';
        const heading = document.createElement('h2');
        heading.textContent = title; group.append(heading,...links); nodes.push(group);
      }
    }
    list.replaceChildren(home, ...nodes, ...[...items.values()].map(link));
    if (isIndex) list.firstElementChild.setAttribute('aria-current', 'page');
    document.body.classList.toggle('erp-workspace-election', state.items.some(item => item[0] === 'btnVoteHub'));
    orderButton.hidden = !(state.canOrder && state.orderLoaded && state.items.length > 1);
    syncSubmenu();
    if (focused) [...list.querySelectorAll('[data-menu-id]')].find(anchor=>anchor.dataset.menuId===focused)?.focus({preventScroll:true});
  }

  function localVisible(node) {
    if (!node?.isConnected || node.closest('.modal,dialog,#rptTab,#erpWorkspaceSidebar,[data-erp-home-link]')) return false;
    const doc=node.ownerDocument, view=liveView(doc);
    if (!view) return false;
    for (let parent = node; parent && parent !== doc.body; parent = parent.parentElement) {
      if (parent.hidden || parent.matches('.hidden,.d-none')) return false;
      const style=view.getComputedStyle(parent);
      if (style.display==='none'||style.visibility==='hidden') return false;
      if (parent.matches('.tab-pane,.tab-panel,.step-panel,.sub-panel') && !parent.classList.contains('active')) return false;
    }
    return true;
  }
  function localLabel(node) {
    if (node.matches('[data-workspace-submenu]') && node.querySelector('strong')) return node.querySelector('strong').textContent.trim();
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.badge,i,svg,.sidebar-return-meta,.visually-hidden').forEach(el => el.remove());
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }
  function localDisabled(node) { return node.disabled || node.matches('.disabled,[aria-disabled="true"]') || !!node.closest('.nav-item.disabled,[inert]'); }
  function localSelected(node) { return node.classList.contains('active') || node.getAttribute('aria-selected') === 'true'; }
  function clearSubmenu() {
    if (submenuOwner) {
      submenuOwner.removeAttribute('aria-expanded'); submenuOwner.removeAttribute('aria-controls');
      delete submenuOwner.dataset.hasSubmenu;
    }
    submenu?.remove(); submenu = null; submenuOwner = null; submenuRows = [];
    featureSearch?.refresh();
  }
  function setSubmenuOpen(open) {
    if (!submenu || !submenuOwner) return false;
    if (open && document.body.classList.contains('erp-workspace-collapsed') && !matchMedia('(max-width: 991.98px)').matches) {
      panel.querySelector('.erp-workspace-collapse')?.click();
    }
    submenu.hidden = !open; submenuOwner.setAttribute('aria-expanded', String(open));
    if (open) openSubmenus.add(submenuOwner.dataset.menuId); else openSubmenus.delete(submenuOwner.dataset.menuId);
    try { localStorage.setItem('erp_workspace_open_submenus_v2', JSON.stringify([...openSubmenus])); } catch (_) {}
    return true;
  }
  function toggleCurrentMenu(event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const owner = event.target.closest?.('a.erp-workspace-link.active');
    if (!owner || owner !== submenuOwner || !submenu) return;
    event.preventDefault(); event.stopPropagation();
    const collapsed = document.body.classList.contains('erp-workspace-collapsed') && !matchMedia('(max-width: 991.98px)').matches;
    setSubmenuOpen(collapsed || submenu.hidden); // Disclosure never navigates, confirms discard or reloads a task.
  }
  function liveView(doc) {
    const view=doc?.defaultView;
    if (!view) return null;
    if (doc===document) return view;
    const frame=view.frameElement;
    return frame?.isConnected && frame.contentDocument===doc && view.location.origin===location.origin ? view : null;
  }
  function sourceAlive(source) {
    return !!source?.isConnected && !!liveView(source.ownerDocument);
  }
  function paneFor(source) {
    const doc=source.ownerDocument;
    let target=source.getAttribute('data-bs-target') || source.getAttribute('href');
    if (target?.startsWith('#') && /^#[\w-]+$/.test(target)) return doc.getElementById(target.slice(1));
    target=source.getAttribute('aria-controls');
    if (target && /^[\w-]+$/.test(target)) return doc.getElementById(target);
    if (source.dataset.step) return [...doc.querySelectorAll('.step-panel[data-panel]')].find(n=>n.dataset.panel===source.dataset.step) || null;
    if (source.id.startsWith('tab-btn-')) return doc.getElementById('tab-'+source.id.slice(8));
    if (source.id.startsWith('sub-tab-')) return doc.getElementById('sub-panel-'+source.id.slice(8));
    if (source.id.startsWith('nav-')) return doc.getElementById('tab-'+source.id.slice(4));
    return null;
  }
  function hierarchyRows(owner,sources) {
    if (owner.dataset.menuId === 'btnGovernanceHub') return governanceRows(setupMenuRuntime(state.runtime));
    if (owner.dataset.menuId === 'btnRegistryWork' && canOpenRegistryHub(state.runtime)) return [
      ['catalog','등기·변경신고','registry_hub',path==='registry_hub'&&!pageUrl.hash],
      ['city','시청 변경신고','registry',path==='registry'],
      ['guide','변경등기 가이드','registry_guide',path==='registry_guide'],
      ['disclosure','경영공시','registry_hub#disclosure',path==='registry_hub'&&pageUrl.hash==='#disclosure']
    ].map(([key,label,route,selected])=>({key:'registry:'+key,label,href:url(route),selected,parent:null,children:[],registryHash:key==='catalog'?'':key==='disclosure'?key:null}));
    let current=sources.map(source=>({source,label:localLabel(source),selected:localSelected(source),pane:paneFor(source),parent:null}));
    const hub=hubBranches[owner.dataset.menuId];
    let rows=current,branch=null;
    // Retain only live navigation controls from a previously authorized hub, never its business data.
    for (const [key,record] of hubDocuments) if (record.coopId!==state.runtime.coop_id || !sourceAlive(record.doc.body)) hubDocuments.delete(key);
    const taskPath=taskDocument.defaultView?.location.pathname.replace(/\.html$/,'').replace(/\/$/,'').split('/').pop();
    if (hub && path===hub.root && taskPath===hub.root) hubDocuments.set(owner.dataset.menuId,{doc:taskDocument,coopId:state.runtime.coop_id});
    if (hub && path!==hub.root) {
      const match=hub.branches.find(item=>item[2](pageUrl));
      const parent=hubDocuments.get(owner.dataset.menuId);
      const controls=parent?[...parent.doc.querySelectorAll('[data-workspace-submenu]')].filter(n=>sourceAlive(n)&&localVisible(n)&&localLabel(n)):[];
      if (match && controls.some(n=>n.id===match[0])) {
        const ancestors=controls.map(source=>({source,label:localLabel(source),selected:source.id===match[0],pane:null,parent:null}));
        branch=ancestors.find(row=>row.source.id===match[0]); rows=[...ancestors,...current];
      } else {
        // Direct entry/evicted hub: use its existing navigation route; do not fetch or invent permissions/cards.
        const href=owner.href;
        const back={key:owner.dataset.menuId+':hub',label:owner.title+' 메뉴',href,selected:false,parent:null};
        branch={key:owner.dataset.menuId+':current',label:match?.[1]||taskDocument.title.split('|')[0].trim(),selected:true,parent:null,current:true};
        rows=[back,branch,...current];
      }
    }
    for (const row of current) {
      const business=row.source.closest('#settingTab') && row.source.ownerDocument.querySelector('#coopSettingCategories [data-category="business"]');
      let candidates=current.filter(other=>other!==row && other.pane?.contains(row.source));
      if (business) candidates=current.filter(other=>other.source===business);
      candidates=candidates.filter(other=>!candidates.some(n=>n!==other&&other.pane?.contains(n.pane)&&other.pane!==n.pane));
      row.parent=candidates.length===1?candidates[0]:candidates.find(other=>other.selected)||branch;
      if (!row.parent && branch) row.parent=branch;
    }
    for (const row of rows) row.children=rows.filter(child=>child.parent===row);
    return rows;
  }
  function rowDisabled(row) { return row.source ? !sourceAlive(row.source)||localDisabled(row.source) : false; }
  function rowOpen(row) { return row.source&&rowExpansion.has(row.source)?rowExpansion.get(row.source):row.selected; }
  function setRowOpen(row,open) {
    if (!row.group) return;
    if (row.source) rowExpansion.set(row.source,open); else row.open=open;
    row.group.hidden=!open; row.button.setAttribute('aria-expanded',String(open));
  }
  function activateRow(button) {
    const row=rowButtons.get(button);
    if (!state || !row || !submenuRows.includes(row) || rowDisabled(row)) return scheduleSubmenu();
    if (row.source && !localVisible(row.source)) return scheduleSubmenu();
    if (row.group && row.selected) { setRowOpen(row,row.group.hidden); return; }
    if (row.source) {
      const source = row.source;
      // A route or group keeps its own confirmation/disclosure behavior. Only
      // reveal a leaf tab after the current child has actually selected it.
      const localTab = !row.group && source.ownerDocument === taskDocument
        && source.matches('button.nav-link,a.nav-link:not([href]),a.nav-link[href^="#"],[role="tab"],.step-tab[data-step]');
      source.click();
      if (localTab && narrowScreen() && document.body.classList.contains('erp-workspace-drawer-open')
        && source.ownerDocument === taskDocument && localVisible(source) && localSelected(source)) setDrawer(false);
    } else if (row.href) {
      if (row.registryHash!=null && path==='registry_hub' && taskDocument.defaultView) {
        // The live hub retains its form and filters between local views.
        taskDocument.defaultView.location.hash=row.registryHash;
        window.ErpWorkspace.closeDrawer();
        return;
      }
      // The parent shell handles changes between distinct tasks.
      if (!window.ErpWorkspaceShell?.navigate(row.href)) location.href=row.href;
    }
    scheduleSubmenu();
  }
  function featureSearchMenus(includeEntries=true) {
    if (!state || !panel || panel.hidden) return null;
    if (!includeEntries) return {owner:generation};
    const mobile = narrowScreen();
    const baseIds = new Set(catalog.map(item => item[0]));
    const allowedIds = new Set(allowedItems(setupMenuRuntime(state.runtime)).map(item => item[0]));
    const canSearch = link => menuAllowedForSector(state.runtime,link.dataset.menuId) && (!mobile || link.dataset.mobile === 'true')
      && (!baseIds.has(link.dataset.menuId) || allowedIds.has(link.dataset.menuId));
    const menuLinks = [...list.querySelectorAll('.erp-workspace-link')].filter(canSearch);
    const entries = menuLinks.map(link => ({
      key:'menu:'+link.dataset.menuId+':'+link.href, menuId:link.dataset.menuId, label:link.title,
      aliases:window.ErpWorkspaceSearch.menuAliases(link.dataset.menuId,link.title,setupMenuRuntime(state.runtime)), run:() => link.click()
    }));
    const search=window.ErpWorkspaceSearch;
    if(mobile)return {owner:generation,entries};
    search.addReaderEntries(entries,setupMenuRuntime(state.runtime),href=>{if(!window.ErpWorkspaceShell?.navigate(href))location.href=href;});
    if(entries.some(entry=>entry.key.startsWith('menu:btnGovernanceHub:'))&&search.canUseBooklet(setupMenuRuntime(state.runtime)))
      entries.push(search.bookletEntry(()=>{const href=url(search.bookletRoute);if(!window.ErpWorkspaceShell?.navigate(href))location.href=href;}));
    const tabSearch=window.ErpWorkspaceFeatureTabs;
    const view=liveView(taskDocument);
    if (view && !view.frameElement?.hidden && submenuOwner?.isConnected && canSearch(submenuOwner)) {
      for (const row of submenuRows) {
        const source = row.source;
        if (source && (source.ownerDocument !== taskDocument || rowDisabled(row) || !localVisible(source)
          || !source.matches('[role="tab"],.nav-link,.step-tab[data-step],[data-workspace-submenu]') || localLabel(source) !== row.label)) continue;
        if (!source && !row.key?.startsWith('registry:')) continue;
        if (source && !searchSources.has(source)) searchSources.set(source,++searchSerial);
        entries.push({key:source ? `local:${searchSources.get(source)}:${row.label}` : row.key,
          label:row.label, section:submenuOwner.title, aliases:search.localAliases(row.label), run:() => activateRow(row.button)});
      }
    }
    if(tabSearch){
      const names=new Map(menuLinks.map(link=>[link.dataset.menuId,link.title]));
      const local=entries.filter(item=>item.key.startsWith('local:'));
      const indexed=tabSearch.entries(setupMenuRuntime(state.runtime),names,view&&!view.frameElement?.hidden?taskDocument:null,target=>{
        if(!window.ErpWorkspaceShell?.navigate(target)) location.href=window.ErpWorkspaceRoute?.address(target)||target;
      });
      const labelKey=value=>value.replace(/[^\p{L}\p{N}]/gu,'');
      for(const t of indexed){
        const match=local.find(l=>l.section===t.section&&labelKey(l.label)===labelKey(t.label));
        if(match){match.aliases=[...new Set([...match.aliases,...t.aliases])];match.run=t.run;}
        else entries.push(t);
      }
    }
    return {owner:generation, entries};
  }
  function rowKeydown(event,button) {
    if (event.altKey||event.ctrlKey||event.metaKey||event.shiftKey) return;
    const row=rowButtons.get(button); if (!row) return;
    if (event.key==='ArrowRight' && row.group) {
      event.preventDefault(); setRowOpen(row,true); row.children[0]?.button.focus({preventScroll:true});
    } else if (event.key==='ArrowLeft' && (row.group&&!row.group.hidden || row.parent)) {
      event.preventDefault(); if (row.group&&!row.group.hidden) setRowOpen(row,false); else row.parent.button.focus({preventScroll:true});
    }
  }
  function syncSubmenu() {
    if (submenuFrame!=null) cancelAnimationFrame(submenuFrame);
    submenuFrame = null;
    if(!liveView(taskDocument)){clearSubmenu();return;}
    const owner = state && list?.querySelector('.erp-workspace-link.active');
    localNavigationRoots = [...taskDocument.querySelectorAll(localRoots)].filter(root => !root.closest('.modal,dialog,#rptTab,#erpWorkspaceSidebar'));
    const sources = [...new Set(localNavigationRoots.flatMap(root => root.matches('[data-workspace-submenu]') ? [root]
      : [...root.querySelectorAll('button,a.nav-link,[role="tab"]')]))]
      .filter(node => localVisible(node) && localLabel(node) && !node.closest('.erp-workspace-footer')
        && !(node.id === 'nav-vote-hub' && state?.items.some(item => item[0] === 'btnVoteHub')));
    if (!owner) {
      clearSubmenu(); return;
    }
    const rows=hierarchyRows(owner,sources);
    if (!rows.length) { clearSubmenu(); return; }
    const previous=submenuRows;
    const focused=document.activeElement,focusRow=previous.find(row=>row.button===focused);
    const sameOwner=submenuOwner===owner;
    if (!submenu || !sameOwner) {
      clearSubmenu(); submenu = document.createElement('div'); submenu.className = 'erp-workspace-submenu';
      submenu.setAttribute('role', 'group'); submenu.setAttribute('aria-label', `${owner.title} 세부 메뉴`);
      submenu.dataset.mobile = owner.dataset.mobile; submenuOwner = owner;
      submenu.id = 'erpWorkspaceSubmenu'; owner.dataset.hasSubmenu = 'true';
      owner.setAttribute('aria-controls', submenu.id);
      submenu.hidden = !openSubmenus.has(owner.dataset.menuId);
      owner.setAttribute('aria-expanded', String(!submenu.hidden));
      owner.after(submenu);
    }
    const equivalent=(a,b)=>a&&b&&(a.source?a.source===b.source:a.key===b.key);
    const structural=!sameOwner || rows.length!==previous.length || rows.some((row,i)=>!equivalent(row,previous[i])||!equivalent(row.parent,previous[i]?.parent)&&!!(row.parent||previous[i]?.parent));
    for (const row of rows) {
      const old=previous.find(other=>equivalent(row,other));
      row.button=old?.button||document.createElement('button');
      const button=row.button;
      if (!old) { button.type='button';button.className='erp-workspace-sublink';button.addEventListener('click',()=>activateRow(button));button.addEventListener('keydown',event=>rowKeydown(event,button)); }
      rowButtons.set(button,row); button.textContent=row.label;button.setAttribute('aria-label',row.label);button.disabled=!!rowDisabled(row);button.classList.toggle('active',row.selected);
      if(row.selected)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
      if(row.children.length) {
        row.group=old?.group||document.createElement('div');row.group.className='erp-workspace-subgroup';row.group.setAttribute('role','group');row.group.setAttribute('aria-label',row.label+' 하위 메뉴');
        button.dataset.hasChildren='true';setRowOpen(row,row.source?rowOpen(row):old?.group?!old.group.hidden:row.selected);
      } else { delete button.dataset.hasChildren;button.removeAttribute('aria-expanded'); }
    }
    submenuRows=rows;
    if(structural) {
      const append=(parent,container)=>{const nodes=[];for(const row of rows.filter(item=>item.parent===parent)){nodes.push(row.button);if(row.group){append(row,row.group);nodes.push(row.group);}}container.replaceChildren(...nodes);};
      append(null,submenu);
      if(focusRow) { let next=rows.find(row=>equivalent(row,focusRow));if(!next)next=rows.find(row=>equivalent(row,focusRow.parent));(next?.button||owner).focus({preventScroll:true}); }
    }
    featureSearch?.refresh();
  }
  function scheduleSubmenu() {
    if (!state || submenuFrame != null) return;
    submenuFrame = requestAnimationFrame(syncSubmenu);
  }
  function observeLocalNavigation() {
    localObserver?.disconnect();
    if (observedDocument && localClick) observedDocument.removeEventListener('click', localClick);
    observedDocument = taskDocument;
    localObserver = new MutationObserver(records => {
      if (!state) return;
      const relevant = records.some(record => {
        const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (!node || node.closest('#erpWorkspaceSidebar,.erp-order-dialog')) return false;
        const parentDoc=hubDocuments.get(list?.querySelector('.erp-workspace-link.active')?.dataset.menuId)?.doc;
        if(node.ownerDocument===parentDoc&&node.closest('[data-workspace-submenu]'))return true;
        if (localNavigationRoots.some(root => root === node || root.contains(node) || node.contains(root))) return true;
        return record.type === 'childList' && [...record.addedNodes].some(child => child.nodeType === 1
          && (child.matches(localRoots) || child.querySelector(localRoots)));
      });
      if (relevant) scheduleSubmenu();
    });
    localObserver.observe(taskDocument.body, {subtree:true,childList:true,characterData:true,attributes:true,
      attributeFilter:['class','style','hidden','disabled','inert','aria-selected','aria-pressed','aria-disabled']});
    const parentDoc=hubDocuments.get(list?.querySelector('.erp-workspace-link.active')?.dataset.menuId)?.doc;
    if(parentDoc&&parentDoc!==taskDocument&&sourceAlive(parentDoc.body))localObserver.observe(parentDoc.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','hidden','disabled','aria-disabled']});
    localClick = event => { if (event.target.closest?.(localRoots)) scheduleSubmenu(); };
    taskDocument.addEventListener('click', localClick);
  }

  function prepareLocalDocument(doc, footer) {
    const sidebar = doc.querySelector('#main-system .sidebar'), content = doc.querySelector('#main-system > .main-content');
    if (sidebar && content) {
      sidebar.classList.add('erp-local-navigation');
      const actions = sidebar.querySelector('.sidebar-menu > div:last-child') || doc.querySelector('.erp-workspace-embedded-actions');
      if (actions?.querySelector('[onclick*="logout"]')) {
        if (doc === document) footer.append(actions);
        else {
          // Keep inline handlers in their original window. The outer footer activates that exact control.
          actions.classList.add('erp-workspace-embedded-actions'); doc.body.append(actions);
          for (const original of actions.querySelectorAll('button,a')) {
            if (original.hasAttribute('data-erp-home-link')) continue;
            const proxy = document.createElement('button'); proxy.type = 'button'; proxy.className = 'nav-link';
            proxy.textContent = original.textContent.trim(); proxy.onclick = () => original.click(); footer.append(proxy);
          }
        }
      }
      if (sidebar.parentElement !== content) content.prepend(sidebar);
      sidebar.querySelectorAll('.sidebar-menu > a:not([href])').forEach(anchor => {
        anchor.setAttribute('role', 'button'); anchor.tabIndex = 0;
        if (!anchor.dataset.erpWorkspaceKeyboard) {
          anchor.dataset.erpWorkspaceKeyboard='1';
          anchor.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); anchor.click(); } });
        }
      });
    }
    doc.querySelectorAll('.nav-tabs').forEach(nav => { if (!nav.closest('.modal')) nav.classList.add('erp-workspace-tabs'); });
  }

  function setDocument(doc, href) {
    if (!state || !panel || !doc?.body || !liveView(doc)) return false;
    taskDocument = doc; pageUrl = new URL(href); params = new URLSearchParams(pageUrl.search);
    featureSearch?.bindChild(doc);
    path = pageUrl.pathname.replace(/\.html$/, '').replace(/\/$/, '').split('/').pop();
    doc.body.classList.add('erp-workspace', 'erp-workspace-embedded'); doc.body.dataset.erpWorkspaceRevision = VERSION;
    doc.body.classList.toggle('erp-workspace-election', state.items.some(item => item[0] === 'btnVoteHub'));
    const footer = panel.querySelector('.erp-workspace-footer'); footer.replaceChildren();
    prepareLocalDocument(doc, footer);
    list.querySelectorAll('.erp-workspace-link').forEach(anchor => {
      const selected = active(anchor.href,anchor.dataset.menuId); anchor.classList.toggle('active', selected);
      if (selected) anchor.setAttribute('aria-current','page'); else anchor.removeAttribute('aria-current');
    });
    document.querySelector('.erp-workspace-mobile-bar strong').textContent = doc.title.split('|')[0].trim();
    observeLocalNavigation(); syncSubmenu(); return true;
  }
  function detachDocument() {
    taskDocument=document;
    if (submenuFrame!=null) cancelAnimationFrame(submenuFrame);
    submenuFrame=null;
    localObserver?.disconnect();
    if (observedDocument && localClick) observedDocument.removeEventListener('click',localClick);
    clearSubmenu(); localNavigationRoots=[];
    panel?.querySelector('.erp-workspace-footer').replaceChildren();
    featureSearch?.bindChild(null); featureSearch?.reset();
  }

  function fullOrder() {
    return cleanOrder([...state.order,...defaultOrder([...labels.keys()]),...state.items.map(item=>item[0])]).filter(id=>id!=='btnCoopFunding');
  }
  function syncOrder(order, coopId) {
    if(!state || state.runtime.coop_id!==coopId || !Array.isArray(order)) return false;
    const confirmed=Object.freeze(cleanOrder(order));
    // A pending initial read must not overwrite a newer confirmed save.
    state.shared.set('erp_get_menu_order',{at:Date.now(),settled:true,promise:Promise.resolve({ok:true,data:confirmed,error:null})});
    state.order=confirmed;state.orderLoaded=true;render();return true;
  }
  function closeOrder(){orderDialog?.close();orderDraft=null;orderButton?.focus();}
  function loadMenuOrderRecovery(){
    if(window.ErpMenuOrderRecovery)return Promise.resolve(window.ErpMenuOrderRecovery);
    if(!menuRecoveryAsset)menuRecoveryAsset=new Promise((resolve,reject)=>{
      const {menuRecoverySrc,menuRecoverySri}=orderRecoveryPin;
      if(!menuRecoverySrc||!menuRecoverySri){reject(Error('MENU_ORDER_ASSET'));return;}
      const script=document.createElement('script');script.src=menuRecoverySrc;script.integrity=menuRecoverySri;script.crossOrigin='anonymous';
      const end=ok=>{
        clearTimeout(timer);script.onload=script.onerror=null;
        if(ok&&window.ErpMenuOrderRecovery)resolve(window.ErpMenuOrderRecovery);
        else{script.remove();reject(Error('MENU_ORDER_ASSET'));}
      };
      const timer=setTimeout(()=>end(false),10000);
      script.onload=()=>end(true);script.onerror=()=>end(false);document.head.append(script);
    }).catch(error=>{menuRecoveryAsset=null;throw error;});
    return menuRecoveryAsset;
  }
  async function runOrderAction(mode){
    if(orderBusy||!state?.canOrder)return;
    const ticket=generation,context=state,coopId=context.runtime.coop_id,client=context.client,actor=menuActors.get(client);
    const draft=orderDraft?.slice(),op={};
    const current=()=>orderOperation===op&&ticket===generation&&state===context&&state?.canOrder
      &&menuActors.get(client)===actor&&context.runtime.coop_id===coopId;
    const notice=message=>{if(orderDialog?.open)orderDialog.querySelector('.erp-order-status').textContent=message;};
    orderOperation=op;orderBusy=true;
    if(orderDialog?.open)renderOrder();
    if(mode!=='inspect')notice(mode==='confirm'?'저장 결과를 확인하고 있습니다…':'저장 중입니다…');
    try{
      const api=await loadMenuOrderRecovery(),key=await api.scope(actor,coopId);
      if(!current())return;
      const existing=api.read(key);
      const wasPending=orderPending;
      orderPending=!!existing.record||existing.blocked===true;
      if(mode==='inspect'){
        if(orderPending)notice('앞선 순서의 저장 결과가 아직 확인되지 않았습니다.');
        else if(wasPending)notice('조합 공용 순서를 확인했습니다.');
        return;
      }
      const result=mode==='confirm'||orderPending
        ?await api.confirm(key,{client,coopId,current}):await api.save(key,{client,coopId,current,order:draft});
      if(!current())return;
      orderPending=!!api.read(key).record||result.state==='pending';
      if(orderPending){notice('저장 여부를 확인하지 못했습니다. 다시 저장하지 않고 결과만 확인합니다.');return;}
      if(result.state==='not_received'){
        if(orderDialog?.open&&result.draft)orderDraft=result.draft;
        notice('앞선 요청이 접수되지 않은 것으로 확인했습니다. 변경한 순서를 다시 저장할 수 있습니다.');
        return;
      }
      if(result.state==='rejected'){notice('저장되지 않았습니다. 변경한 순서는 남아 있습니다.');return;}
      if(!['saved','confirmed','latest'].includes(result.state))return;
      const saved=result.order||defaultOrder(fullOrder());
      syncOrder(saved,coopId);
      if(orderDialog?.open)orderDraft=fullOrder();
      window.ErpWorkspaceShell?.notifyHomeMenuOrder?.(coopId,saved);
      notice(result.state==='latest'?'최신 공용 순서를 표시합니다.':result.state==='confirmed'?'공용 순서에 반영된 것을 확인했습니다.':'저장되었습니다.');
    }catch(_){if(current())notice('순서 저장 도구를 확인하지 못했습니다. 화면을 다시 열어 주세요.');}
    finally{
      if(orderOperation===op){
        const paint=current();orderOperation=null;orderBusy=false;
        if(paint&&orderDialog?.open&&orderDraft)renderOrder();
      }
    }
  }
  function renderOrder() {
    const rows=orderDialog.querySelector('.erp-order-list'); rows.replaceChildren();
    const blocked=orderBusy||orderPending||!state?.canOrder;
    const visible=new Map(state.items.map(item=>[item[0],item[1]]));
    const ids=orderDraft.filter(id=>visible.has(id));
    const move=(id,target)=>{
      if(blocked || !visible.has(id) || !visible.has(target))return;
      const next=ids.slice(),from=next.indexOf(id),to=next.indexOf(target);
      next.splice(from,1);next.splice(to,0,id);
      let index=0;orderDraft=orderDraft.map(item=>visible.has(item)?next[index++]:item);
      renderOrder();orderDialog.querySelector('.erp-order-status').textContent='저장하지 않은 변경사항이 있습니다.';
    };
    ids.forEach((id,index)=>{
      const row=document.createElement('div');row.className='erp-order-row';row.draggable=!blocked;
      const name=document.createElement('strong');name.textContent=visible.get(id);
      const actions=document.createElement('span');actions.className='erp-order-arrows';
      for(const [step,symbol,word] of [[-1,'↑','위로'],[1,'↓','아래로']]) {
        const button=document.createElement('button');button.type='button';button.textContent=symbol;
        button.setAttribute('aria-label',`${visible.get(id)} ${word} 이동`);
        button.disabled=blocked || index+step<0 || index+step>=ids.length;
        button.onclick=()=>move(id,ids[index+step]);actions.append(button);
      }
      row.append(name,actions);rows.append(row);
      row.addEventListener('dragstart',event=>{if(blocked)return event.preventDefault();event.dataTransfer.setData('text/plain',id);});
      row.addEventListener('dragover',event=>{if(!blocked)event.preventDefault();});
      row.addEventListener('drop',event=>{event.preventDefault();move(event.dataTransfer.getData('text/plain'),id);});
    });
    orderDialog.querySelector('[data-action="reset"]').disabled=blocked;
    orderDialog.querySelector('[data-action="save"]').disabled=blocked;
    const confirm=orderDialog.querySelector('[data-action="verify"]');
    confirm.hidden=!orderPending;confirm.disabled=orderBusy||!state?.canOrder;
  }
  function openOrder() {
    if(!state?.canOrder || !state.orderLoaded || orderDialog?.open)return;
    if(!orderDialog) {
      orderDialog=document.createElement('dialog');orderDialog.className='erp-order-dialog';orderDialog.setAttribute('aria-labelledby','erp-order-title');
      orderDialog.innerHTML='<div class="erp-order-heading"><h2 id="erp-order-title">메뉴 순서</h2><button type="button" class="erp-order-close" aria-label="메뉴 순서 닫기">×</button></div><p>저장한 순서는 현재 조합의 메뉴와 사이드바에 함께 적용됩니다.</p><div class="erp-order-status" role="status"></div><div class="erp-order-list"></div><div class="erp-order-actions"><button type="button" data-action="reset">가나다순으로</button><button type="button" data-action="cancel">취소</button><button type="button" data-action="save">저장</button><button type="button" data-action="verify" hidden>저장 결과 다시 확인</button></div>';
      document.body.append(orderDialog);
      orderDialog.querySelector('.erp-order-close').onclick=closeOrder;
      orderDialog.querySelector('[data-action="cancel"]').onclick=closeOrder;
      orderDialog.addEventListener('cancel',event=>{event.preventDefault();closeOrder();});
      orderDialog.querySelector('[data-action="reset"]').onclick=()=>{orderDraft=defaultOrder(fullOrder());renderOrder();orderDialog.querySelector('.erp-order-status').textContent='저장하면 가나다순으로 적용됩니다.';};
      orderDialog.querySelector('[data-action="save"]').onclick=()=>void runOrderAction('save');
      orderDialog.querySelector('[data-action="verify"]').onclick=()=>void runOrderAction('confirm');
    }
    orderDraft=fullOrder();orderDialog.querySelector('.erp-order-status').textContent=orderBusy?'저장 결과를 확인하고 있습니다…':'';
    renderOrder();orderDialog.showModal();void runOrderAction('inspect');
  }

  function setDrawer(open) {
    if (!panel) return;
    document.body.classList.toggle('erp-workspace-drawer-open', open);
    backdrop.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    panel.inert = matchMedia('(max-width: 991.98px)').matches && !open;
    if (open) { returnFocus = document.activeElement; panel.querySelector('button').focus(); }
    else if (returnFocus?.isConnected) returnFocus.focus();
  }

  function showMenu() {
    if (!state || !panel || panel.hidden) return false;
    if (matchMedia('(max-width: 991.98px)').matches) setDrawer(true);
    else {
      if (document.body.classList.contains('erp-workspace-collapsed')) panel.querySelector('.erp-workspace-collapse')?.click();
      (list.querySelector('a.active') || list.querySelector('a'))?.focus({preventScroll:true});
    }
    return true;
  }

  function mount() {
    if (panel) {
      panel.hidden = false;
      document.body.classList.add('erp-workspace');
      observeLocalNavigation();
      return;
    }
    document.body.classList.add('erp-workspace');
    document.body.dataset.erpWorkspaceRevision = VERSION;
    panel = document.createElement('aside');
    panel.id = 'erpWorkspaceSidebar'; panel.className = 'erp-workspace-sidebar';
    panel.setAttribute('aria-label', 'ERP 업무 메뉴');
    const heading = document.createElement('div'); heading.className = 'erp-workspace-brand';
    const sun = document.createElement('span'); sun.textContent = '☀'; sun.className = 'erp-workspace-sun'; sun.setAttribute('aria-hidden', 'true');brandSun=sun;
    brandImage=document.createElement('img');brandImage.alt='';brandImage.hidden=true;brandImage.style.cssText='width:auto;max-width:100%;height:38px;object-fit:contain;flex:0 1 auto';
    brand = document.createElement('strong'); heading.append(brandImage,sun, brand);
    const collapse = document.createElement('button'); collapse.type = 'button'; collapse.className = 'erp-workspace-collapse';
    collapse.textContent = '‹'; collapse.setAttribute('aria-label', '업무 메뉴 접기');
    collapse.setAttribute('aria-controls', panel.id); collapse.setAttribute('aria-expanded', 'true');
    collapse.addEventListener('click', () => {
      if (matchMedia('(max-width: 991.98px)').matches) return setDrawer(false);
      const closed = document.body.classList.toggle('erp-workspace-collapsed');
      collapse.textContent = closed ? '›' : '‹'; collapse.setAttribute('aria-expanded', String(!closed));
      collapse.setAttribute('aria-label', closed ? '업무 메뉴 펼치기' : '업무 메뉴 접기');
      try { localStorage.setItem('erp_workspace_collapsed_v1', closed ? '1' : '0'); } catch (_) {}
    });
    const head = document.createElement('div'); head.className = 'erp-workspace-heading'; head.append(heading, collapse);
    list = document.createElement('nav'); list.className = 'erp-workspace-menu'; list.setAttribute('aria-label', '업무 선택');
    list.addEventListener('click', toggleCurrentMenu);
    list.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.target !== submenuOwner) return;
      if (event.key === ' ') { event.preventDefault(); submenuOwner.click(); }
      else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault(); setSubmenuOpen(event.key === 'ArrowRight');
      }
    });
    orderButton=document.createElement('button');orderButton.type='button';orderButton.className='erp-workspace-order-button';orderButton.textContent='↕ 메뉴 순서';orderButton.hidden=true;orderButton.onclick=openOrder;
    const footer = document.createElement('div'); footer.className = 'erp-workspace-footer';
    panel.append(head, list, orderButton, footer);
    const mobile = document.createElement('div'); mobile.className = 'erp-workspace-mobile-bar';
    toggle = document.createElement('button'); toggle.type = 'button'; toggle.textContent = '☰';
    toggle.setAttribute('aria-label', '업무 메뉴 열기'); toggle.setAttribute('aria-controls', panel.id); toggle.setAttribute('aria-expanded', 'false');
    const title = document.createElement('strong'); title.textContent = document.title.split('|')[0].trim();
    mobile.append(toggle, title); toggle.addEventListener('click', () => setDrawer(true));
    if (window.ErpWorkspaceSearch && typeof HTMLDialogElement.prototype.showModal === 'function') {
      featureSearch = window.ErpWorkspaceSearch.mount(featureSearchMenus);
      head.after(featureSearch.trigger()); mobile.append(featureSearch.trigger());
    }
    backdrop = document.createElement('button'); backdrop.type = 'button'; backdrop.className = 'erp-workspace-backdrop';
    backdrop.hidden = true; backdrop.setAttribute('aria-label', '업무 메뉴 닫기'); backdrop.addEventListener('click', () => setDrawer(false));
    document.body.prepend(mobile, backdrop, panel);
    prepareLocalDocument(document, footer); // Preserve IDs, handlers, panes and selectors.
    // Approval form and its existing navigation appearance are intentionally unchanged.
    try { if (!matchMedia('(max-width: 991.98px)').matches && localStorage.getItem('erp_workspace_collapsed_v1') === '1') collapse.click(); } catch (_) {}
    const media = matchMedia('(max-width: 991.98px)');
    const resize = () => { setDrawer(false); panel.inert = media.matches; render(); };
    media.addEventListener('change', resize); resize();
    observeLocalNavigation();
    document.addEventListener('keydown', event => {
      if (!document.body.classList.contains('erp-workspace-drawer-open')) return;
      if (event.key === 'Escape') { event.preventDefault(); setDrawer(false); }
      if (event.key !== 'Tab') return;
      const focusables = [...panel.querySelectorAll('a[href],button,summary,[tabindex="0"]')].filter(el => !el.disabled && el.getClientRects().length);
      const first = focusables[0], last = focusables.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    });
    render();
  }

  async function read(client, name, args, result=false, limit=8000, owner=null) {
    const controller = new AbortController();
    const abort=()=>controller.abort();
    if(owner?.signal.aborted)return staleMenu();
    owner?.signal.addEventListener('abort',abort,{once:true});
    let timer;
    try {
      const deadline = new Promise((_,reject) => {
        timer = setTimeout(() => { reject(new Error('ERP_MENU_TIMEOUT')); controller.abort(); }, limit);
      });
      const request = owner?.reader ? owner.reader(name,controller.signal) : client.rpc(name, args);
      const { data, error, status } = await Promise.race([deadline,request.abortSignal ? request.abortSignal(controller.signal) : request]);
      if (!error) return result?{ok:true,data,error:null}:data;
      const denied=[401,403].includes(status??error.status)||['42501','PGRST301','PGRST302'].includes(error.code);
      const retryable=!denied&&[0,408,500,502,503,504].includes(status??error.status);
      return result?{ok:false,data:null,error:{code:denied?'ERP_MENU_DENIED':'ERP_MENU_CONTEXT_UNAVAILABLE'},retryable}:null;
    }
    catch (cause) {
      return result ? {ok:false,data:null,error:{code:'ERP_MENU_CONTEXT_UNAVAILABLE'},
        retryable:cause?.message==='ERP_MENU_TIMEOUT'||cause?.name==='TypeError'}:null;
    } // Never expose unconfirmed capabilities or interrupt the current task.
    finally { clearTimeout(timer);owner?.signal.removeEventListener('abort',abort); }
  }

  function safeMonitor(value) {
    try {
      const target = new URL(value);
      return target.protocol === 'https:' && !target.username && !target.password && !target.search && !target.hash ? target.href : null;
    } catch (_) { return null; }
  }

  function safeBrandAsset(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='ifdqlwxgqgsvnawmhlfc.supabase.co'&&!u.search&&!u.hash&&!u.username&&!u.password&&u.pathname.startsWith('/storage/v1/object/public/assets/')?u.href:null;}catch(_){return null;}}
  async function refreshBrand(client,ticket,coopId){const result=await read(client,'erp_coop_branding',{p_action:'get',p_data:{}});if(ticket!==generation||!state||state.runtime.coop_id!==coopId)return;if(result?.coop_id!==coopId)return;state.branding=result;render();const icon=safeBrandAsset(result.icon_url);if(icon){let el=document.querySelector('link[data-erp-brand-icon]');if(!el){el=document.createElement('link');el.rel='icon';el.type='image/png';el.sizes='512x512';el.dataset.erpBrandIcon='true';document.head.appendChild(el);}el.href=icon;}}

  function menuRead(context,name,args,renew=false,keepSettled=false) {
    const past=context.shared.get(name);
    if (past && (!past.settled || (!renew || !past.retryable)&&(keepSettled||Date.now()-past.at<15000))) return past;
    const entry={at:Date.now(),settled:false,retryable:false};
    context.shared.set(name,entry);
    const current=()=>state===context&&context.shared.get(name)===entry;
    entry.promise=(async()=>{
      let value=await read(context.client,name,args,true,8000,context.menuOwner);
      const remaining=10000-(Date.now()-entry.at);
      if(value.retryable&&remaining>0&&current()&&!document.hidden) value=await read(context.client,name,args,true,Math.min(8000,remaining),context.menuOwner);
      if(!current())return staleMenu();
      entry.settled=true;entry.retryable=!!value.retryable;
      if(!value.ok)return {...value,batchHandled:!!context.menuOwner.reader};
      const fields=menuFields[name],data=value.data;
      return {...value,data:fields&&data?Object.freeze(Object.fromEntries(fields.map(k=>[k,data[k]])))
        :Array.isArray(data)?Object.freeze(data.slice()):data};
    })();
    return entry;
  }

  async function hydrate(client, runtime, verifiedRole) {
    const ticket = ++generation;
    if (!runtime?.coop_id || runtime.is_active === false || !Array.isArray(runtime.effective_permissions)) { clear(); return; }
    const energy=isEnergySector(runtime);
    const scope=window.CoopRoutes.menuScope(runtime);
    const needsStaffScope = scope.village && (allowedItems(runtime).some(item=>['btnAdmin','btnMypage','btnAccounting','btnCoopSettings','btnInitialSetup'].includes(item[0]))
      || (enabled(runtime,'accounting')&&scope.has('accounting.edit')));
    state?.menuOwner.controller.abort();
    state?.shared.clear();
    orderDialog?.close();orderDraft=null;orderOperation=null;orderPending=false;orderBusy=false;
    const controller=new AbortController();
    const context = state = {runtime,client,baseKey:setupBaseKey(runtime),items:[],order:[],orderLoaded:false,canOrder:false,shared:new Map(),painted:new WeakSet(),refreshNeeded:false,
      menuOwner:{controller,signal:controller.signal,reader:window.createErpMenuReader?.(client,runtime.coop_id)},
      basicSettingsAdmin:window.CoopRoutes.basicSettingsAdmin(verifiedRole),
      staffScope:needsStaffScope?'pending':'unneeded'};
    const current = () => ticket === generation && state === context;
    document.querySelector('link[data-erp-brand-icon]')?.remove();
    if (document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    if (!current()) return;
    const narrow = runtime.runtime_profile === 'site_member';
    const full = runtime.runtime_profile === 'legacy_full';
    mount(); refreshSetupMenus();
    void refreshBrand(client,ticket,runtime.coop_id).catch(()=>{});
    let paintQueued = false;
    function queuePaint() {
      if (paintQueued) return;
      paintQueued = true;
      requestAnimationFrame(() => {
        paintQueued = false;
        if (current()) render();
      });
    }
    function add(id,label,route,icon,mobile) {
      context.items=context.items.filter(item=>item[0]!==id);
      context.items.push([id,label,route,'',[],icon,mobile]);
      queuePaint();
    }
    function omit(id) {
      const prev=context.items.length;
      context.items=context.items.filter(item=>item[0]!==id);
      if(prev!==context.items.length)queuePaint();
    }
    function check(name,args,apply,result=false,renew=false) {
      const entry=menuRead(context,name,args,renew,renew);
      return entry.promise.then(value=>{
        if (current()&&context.shared.get(name)===entry&&!context.painted.has(entry)){
          context.painted.add(entry);
          apply(result?value:value.data);
        }
      });
    }
    async function verifyPlant(renew,version) {
      if (permissions(setupMenuRuntime(context.runtime)).has('site.admin')) {
        const entry=menuRead(context,'coop_power_plants',menuArgs.coop_power_plants,renew,renew);
        const {data:plant,retryable}=await entry.promise;
        if(!current()||version!==context.menuVersion||context.shared.get('coop_power_plants')!==entry)return;
        if(retryable){omit('btnPowerMonitorAdmin');return;}
        if(plant?.allowed===true&&plant.coop_id===runtime.coop_id
          &&permissions(setupMenuRuntime(context.runtime)).has('site.admin')){
          add('btnPowerMonitorAdmin','발전소 관리','coop_power_plants','☀',true);return;
        }
      }
      if (!full) {omit('btnPowerMonitorAdmin');return;}
      await check('get_my_power_monitor_entry', undefined, monitor => {
        if(version!==context.menuVersion)return;
        const route = monitor?.allowed === true && safeMonitor(monitor.url);
        if (route) add('btnPowerMonitorAdmin','발전소 모니터링',route,'☀',true);
        else omit('btnPowerMonitorAdmin');
      },false,renew);
    }
    context.menuVersion=0;
    context.refreshMenus=(renew=false)=>{
      const version=++context.menuVersion;
      const promo=()=>check('coopco_promo_admin_context',undefined,data=>{
        if(data?.allowed===true&&(data.platform===true||data.current_coop===runtime.coop_id))
          add('btnCoopcoPromo','통합 소식·모집 관리','coopco_promo_admin','📣');
        else omit('btnCoopcoPromo');
      },false,renew);
      return Promise.allSettled([
      scope.promo&&scope.promoBase&&promo(),
      scope.funding&&check('coop_funding_context',undefined,data=>{
        if(data?.allowed===true&&data.coop_id===runtime.coop_id)
          add('btnCoopFunding','시민펀딩 관리','coopco_funding_admin','▤');
        else omit('btnCoopFunding');
      },false,renew),
      check('erp_get_menu_order',undefined,order => {
        context.orderLoaded=order.ok;
        if(order.ok)context.order=cleanOrder(order.data);
        queuePaint();
      },true,renew),
      !narrow && check('platform_get_context',undefined,platform => {
        context.platformAdmin=platform?.is_platform_admin===true;
        if(scope.promo&&!scope.promoBase){if(context.platformAdmin)void promo();else omit('btnCoopcoPromo');}
        const rights=permissions(setupMenuRuntime(context.runtime));
        context.canOrder=context.platformAdmin||rights.has('member.admin')||rights.has('site.admin');
        if(context.platformAdmin)add('btnPlatform','조합 생성·운영 제어','platform_admin','⚒');
        else {omit('btnPlatform');queuePaint();}
      },false,renew),
      !narrow && check('erp_service_contract',menuArgs.erp_service_contract,service => {
        if (service?.admin || service?.platform || service?.representative || service?.draft_reviewer)
          add('btnServiceContracts','이용계약·청구서','service_contracts','▢');
        else omit('btnServiceContracts');
      },false,renew),
      scope.festival
        && check('festival_receipts_admin',menuArgs.festival_receipts_admin,festival => {
          if (festival?.allowed === true) add('btnFestivalReceipts','매출·재고 관리','festival_receipts','▦',true);
          else omit('btnFestivalReceipts');
        },false,renew),
      scope.village && check('sun_village_total_manager_context',undefined,villages => {
        if (villages?.enabled === true && villages.is_total_manager === true)
          add('btnSunVillageDemo','햇빛소득마을','sun_income_village','⌑');
        else omit('btnSunVillageDemo');
      },false,renew),
      !narrow && enabled(runtime,'vote') && check('is_election_admin',undefined,election => {
        if (election === true) add('btnVoteHub','선거·투표 관리','vote_hub','☑');
        else omit('btnVoteHub');
      },false,renew),
      needsStaffScope && check('sun_village_workspace_context',undefined,workspace => {
        const workspaces = workspace.data?.workspaces;
        const verified = workspace.ok && (!workspace.data?.current_coop_id || workspace.data.current_coop_id === runtime.coop_id)
          && (workspaces == null || Array.isArray(workspaces));
        const village = verified && workspaces?.some(item => item.is_current === true
          && item.coop_id === runtime.coop_id && item.is_management_coop === false);
        context.staffScope = !verified ? 'unverified' : village ? 'village' : 'ordinary';
        refreshSetupMenus();
      },true,renew),
      energy && verifyPlant(renew,version)
      ]);
    };
    await context.refreshMenus();
  }

  function refreshMenuContext(renew=false) {
    if(!state || !state.refreshMenus)return;
    if(!state.refreshNeeded&&(!renew||![...state.shared.values()].some(entry=>entry.retryable)))return;
    state.refreshNeeded=false;
    void state.refreshMenus(renew);
  }

  function getSharedCapabilities(actor,coop,name,child,doc,renew=false) {
    const context=state;
    if(!Object.hasOwn(menuFields,name))return null;
    const lease=()=>state===context&&context&&coop===context.runtime.coop_id&&menuActors.get(context.client)===actor
      ? window.ErpWorkspaceShell?.readHomeMenuLease?.(child,doc,actor,coop):null;
    const scope=lease();
    if(!scope?.share)return null;
    if (!isEnergySector(context.runtime) && ['coop_power_plants','get_my_power_monitor_entry','sun_village_total_manager_context'].includes(name))
      return Promise.resolve({data:null,error:null});
    const cached=menuRead(context,name,menuArgs[name],renew);
    return cached.promise.then(value=>{
      const latest=lease();
      return latest?.share&&latest.revision===scope.revision&&context.shared.get(name)===cached
        ? value : staleMenu();
    });
  }

  function clear() {
    clearTimeout(setupExpiryTimer);
    state?.menuOwner.controller.abort();
    state?.shared.clear();
    generation += 1; state = null; connections = new WeakMap();
    featureSearch?.bindChild(null); featureSearch?.reset();
    orderDialog?.close();orderDraft=null;orderOperation=null;orderPending=false;orderBusy=false;
    if (list) list.replaceChildren();
    if (submenuFrame != null) cancelAnimationFrame(submenuFrame);
    submenuFrame = null; clearSubmenu(); localNavigationRoots = [];
    hubDocuments.clear();
    if (brand) brand.textContent = '협동조합 ERP';
    updateBrandLogo(null);
    document.querySelector('link[data-erp-brand-icon]')?.remove();
    document.body?.classList.remove('erp-workspace', 'erp-workspace-drawer-open', 'erp-workspace-election');
    if (backdrop) backdrop.hidden = true;
    if (panel) panel.hidden = true;
    localObserver?.disconnect();
  }

  function connect(client, runtime, verifiedActor, verifiedRole) {
    if (isIndex) return Promise.resolve(); // The ERP landing page uses its existing menu cards, not a sidebar.
    if (!client?.rpc) return Promise.resolve();
    if(verifiedActor && menuActors.has(client) && menuActors.get(client)!==verifiedActor && state?.client===client) clear();
    if(verifiedActor)menuActors.set(client,verifiedActor);
    if (!authBound.has(client) && client.auth?.onAuthStateChange) {
      authBound.add(client);
      client.auth.onAuthStateChange((event,session) => {
        const nextId=session?.user?.id;
        const actorId=menuActors.get(client);
        if (event === 'SIGNED_OUT' || (actorId && nextId && actorId!==nextId)) {
          if (!state || state.client===client) clear();
        } else if(event==='TOKEN_REFRESHED'&&nextId&&actorId===nextId&&state?.client===client) {
          // Let current reads finish. Revalidate on the next explicit lease refresh.
          state.refreshNeeded=true;
        } else if ((event==='USER_UPDATED'||event==='TOKEN_REFRESHED')&&state?.client===client) {
          state.shared.clear();
          state.refreshNeeded=true;
        }
        if (event === 'SIGNED_OUT') menuActors.delete(client);
        else if(nextId) menuActors.set(client,nextId);
      });
    }
    if (runtime) {
      // A page may enforce several modules. One current-page client shares one menu fetch.
      if (connections.has(client) && updateSetupRuntime(client,runtime)) return connections.get(client);
      if (state || connections.has(client)) clear();
      const promise = hydrate(client, runtime, verifiedRole).catch(() => { if (connections.get(client)===promise) clear(); }); connections.set(client, promise); return promise;
    }
    if (connections.has(client)) return connections.get(client);
    if (state && state.client!==client) clear();
    const ticket = generation;
    const promise = read(client, 'get_my_erp_runtime').then(data => ticket === generation ? hydrate(client, data) : undefined).catch(() => { if (connections.get(client)===promise) clear(); });
    connections.set(client, promise);
    return promise;
  }

  window.ErpWorkspace = { version: VERSION, connect, clear, getSharedCapabilities, refreshMenuContext, defaultOrder, menuGroups, groupsFor, menuAllowedForSector, syncOrder, loadMenuOrderRecovery, setDocument, detachDocument, updateSetupRuntime, showMenu, coopSettingsRoute, initialSetupRoute, refreshBrand:()=>state?refreshBrand(state.client,generation,state.runtime.coop_id):Promise.resolve(), closeDrawer:()=>setDrawer(false) };
  window.addEventListener('pagehide',()=>{
    if(state){state.shared.clear();state.refreshNeeded=true;}
  });
  window.addEventListener('focus', refreshSetupMenus);
  window.addEventListener('erp-workspace-runtime', event => { void connect(event.detail.client, event.detail.runtime); });
  // Used only by classic-script ERP pages with an already configured tenant-aware client.
  window.addEventListener('load', () => {
    if (isIndex) return; // Index explicitly mounts after its employee/runtime checks.
    try { if (typeof _supabase !== 'undefined') void connect(_supabase); } catch (_) {}
  }, { once: true });
})();
