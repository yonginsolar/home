/* erp/workspace_feature_tabs_v1_3.js */
/* Searchable common tabs. Selection always uses the real, authorized tab control. */
(() => {
  'use strict';
  const modules = {
    approval: ['btnApproval','/erp/approval','approval','approval.view'],
    mypage: ['btnMypage','/erp/mypage','mypage','mypage.view'],
    accounting: ['btnAccounting','/erp/accounting','accounting','accounting.view'],
    members: ['btnMemberAdmin','/erp/admin_member?scope=member_admin&tab=dashboard','member_admin','member.admin'],
    governance: ['btnGovernanceHub','/erp/governance','minutes',null],
  };
  const rows = [
    ['approval','approval-compose','결재 올리기','#tab1',['기안','상신','일반품의','휴가 신청'],'approval.submit'],
    ['approval','approval-inbox','결재할 문서','#tab2',['받은 결재','결재 메일함'],'approval.process'],
    ['approval','approval-wait','승인 대기','#tab3',['승인대기','결재 대기']],
    ['approval','approval-history','결재 이력','#tab4',['결재 완료','지난 문서']],
    ['mypage','mypage-work','근무·휴가','#tab-work-btn',['내 근무','연차','시간차','휴가']],
    ['mypage','mypage-pay','급여','#tab-salary-btn',['급여명세','월별 명세서']],
    ['mypage','mypage-docs','증명서·계약','#tab-cert-btn',['내 근로계약서','재직증명서']],
    ['mypage','mypage-info','내 정보 · 알림 설정','#tab-info-btn',['개인정보','직원 내정보','알림·설정','AI 연결','내 AI','디자인 설정']],
    ['mypage','mypage-preferences','내 정보 · 알림 설정','#tab-info-btn',[]],
    ['mypage','mypage-calendar','전사 일정','#tab-calendar-btn',['달력','공용 일정']],
    ['mypage','mypage-notices','공지사항','#tab-notice-btn',['공지']],
    ['accounting','accounting-entry','수입·지출 입력','#accTab button[data-bs-target="#tabForm"]',['전표 입력'],'accounting.edit'],
    ['accounting','accounting-money','업무별 입력·카드 환급','#accTab button[data-bs-target="#tabMoney"]',['환급','카드 취소']],
    ['accounting','accounting-prepaid','선급·미수 관리','#accTab button[data-bs-target="#tabPrepay"]',['선급금','미수금']],
    ['accounting','accounting-assets','자산·재고','#accTab button[data-bs-target="#tabAssets"]',['자산','재고']],
    ['accounting','accounting-sync','결재·입금 가져오기','#accTab button[data-bs-target="#tabSync"]',['전자결재 연동','입금 연동']],
    ['accounting','accounting-journal','장부 찾아보기','#accTab button[data-bs-target="#tabHistory"]',['전표 검색','장부 검색']],
    ['accounting','accounting-statements','재무제표 등록·분석','#accTab button[data-bs-target="#tabStatements"]',['재무제표','재무상태표','손익']],
    ['accounting','accounting-tax','세무 할 일','#accTab button[data-bs-target="#tabTaxes"]',['원천세','부가세']],
    ['accounting','accounting-guide','신고·결산 매뉴얼','#accTab button[data-bs-target="#tabGuide"]',['신고·결산 따라 하기','결산 안내','Smart A']],
    ['members','member-roster','조합원 명부','#nav-members',['회원 명부','회원 찾기','엑셀 명부']],
    ['members','member-applications','업무 신청 관리','#nav-applications',['가입 승인','가입 신청','출자 신청']],
    ['members','member-funds','자금 및 이용고 배당 관리','#nav-funds-manage',['출자금','배당','이용실적 보상']],
    ['governance','meeting-packages','회의 진행','#cardMeetingPackages',['회의 꾸러미 만들기','회의자료','시나리오','회의 안건']],
  ];
  const items = rows.map(([group,key,label,selector,aliases,right])=>{
    const [menu,route,module,baseRight]=modules[group];
    return Object.freeze({group,key,label,selector,aliases:Object.freeze(aliases),right,menu,route,module,baseRight});
  });
  const byKey = new Map(items.map(x=>[x.key,x]));
  // Home shortcuts are explicit one-shot intents, not additional search tabs.
  const compose=byKey.get('approval-compose');
  for(const [key,form] of [['expense','지출결의'],['leave','휴가'],['proposal','일반품의'],['notice','공문']]){
    const id='approval-form-'+key;
    byKey.set(id,Object.freeze({...compose,key:id,form}));
  }
  const normalizedPath = u => u.pathname.replace(/\/$/,'').replace(/\.html$/,'');
  const href = (route,key) => `${route}#erp-feature-${key}`;
  function sameRoute(tab,value){
    try{
      const a=new URL(value,location.origin),b=new URL(tab.route,location.origin);
      return a.origin===b.origin&&!a.username&&!a.password&&normalizedPath(a)===normalizedPath(b)&&a.search===b.search;
    }catch{return false;}
  }
  function intent(url) {
    const key=url.hash.match(/^#erp-feature-([a-z][a-z0-9-]{1,45})$/)?.[1];
    const tab=byKey.get(key);
    return tab&&sameRoute(tab,url.href)?tab:null;
  }
  function usable(tab,runtime){
    if(!tab||!runtime?.coop_id||runtime.is_active===false||runtime.modules?.[tab.module]===false)return false;
    const p=Array.isArray(runtime.base_effective_permissions)?runtime.base_effective_permissions:runtime.effective_permissions;
    if(!Array.isArray(p)||[tab.baseRight,tab.right].some(r=>r&&!p.includes(r)))return false;
    if(tab.form&&(!Array.isArray(runtime.effective_permissions)
      ||[tab.baseRight,tab.right].some(r=>!runtime.effective_permissions.includes(r))))return false;
    if(tab.group==='governance'&&!['member.admin','site.admin','minutes.manage'].some(r=>p.includes(r)))return false;
    if(tab.group==='members'&&runtime.runtime_profile==='site_member'
      &&(tab.key==='member-funds'||runtime.module_access?.member_admin!==true))return false;
    return true;
  }
  function visibleControl(tab,doc){
    const child=doc?.defaultView;
    if(!child||!sameRoute(tab,child.location.href))return null;
    const found=doc.querySelectorAll(tab.selector);
    if(found.length!==1)return null;
    const node=found[0];
    if(!node.matches('button.nav-link,button[role="tab"],a.nav-link,button[data-workspace-submenu]')
      || node.disabled || node.closest('dialog,.modal,[inert],[aria-disabled="true"],.disabled,[hidden],.hidden,.d-none'))return null;
    for(let p=node;p&&p!==doc.body;p=p.parentElement){
      const style=child.getComputedStyle(p);
      if(style.display==='none'||style.visibility==='hidden')return null;
    }
    return node;
  }
  function applyApprovalForm(tab,doc,hasEdits){
    const child=doc?.defaultView,select=doc?.querySelector('#draftForm #appCategory');
    if(!tab.form||!child||!select)return 'unavailable';
    if(select.value===tab.form)return 'ready';
    if(typeof child.hasMeaningfulApprovalDraftContentForReplacement!=='function'
      ||hasEdits()||child.hasMeaningfulApprovalDraftContentForReplacement({ignoreAutomaticNoticeTitle:true}))return 'draft';
    const option=[...select.options].find(node=>node.value===tab.form);
    if(select.disabled||!option||option.disabled||option.hidden||option.parentElement?.disabled
      ||!child.isApprovalDocEnabledForCurrentProfile?.(tab.form))return 'unavailable';
    select.value=tab.form;
    select.dispatchEvent(new child.Event('change',{bubbles:true}));
    return select.value===tab.form?'ready':'unavailable';
  }
  const fromKey=key=>byKey.get(key);
  function activeTab(doc){
    return items.find(tab=>visibleControl(tab,doc)?.matches('.active,[aria-selected="true"]'))||null;
  }
  const owns=(tab,menus)=>menus.has(tab.menu) && (tab.menu!=='btnGovernanceHub'||menus.get(tab.menu)==='회의·문서');
  function entries(runtime,menus,current,run){
    return items.filter(t=>t.key!=='mypage-preferences'&&usable(t,runtime)&&owns(t,menus)
      &&(!current||!sameRoute(t,current.defaultView?.location.href)||!!visibleControl(t,current)))
      .map(t=>({key:'tab:'+t.key,label:t.label,section:menus.get(t.menu),aliases:t.aliases,
        run:()=>run(t.group==='governance'?(window.CoopRoutes?.meeting()||'/minutes/meeting_workspace'):href(t.route,t.key))}));
  }
  window.ErpWorkspaceFeatureTabs=Object.freeze({fromKey,href,intent,sameRoute,usable,entries,visibleControl,activeTab,applyApprovalForm});
})();
;
/* erp/workspace_nav_landing_mobile_v1.js */
/* ERP standalone navigation — canonical task URLs, same independently confirmed entries. */
(() => {
  'use strict';
  // Embedded task panels keep their parent workspace navigation rather than nesting a second rail.
  if (window.top !== window.self) return;
  const VERSION = '20261204.verified-menus';
  const catalog = [
    ['btnApproval', '전자결재', 'approval.html', 'approval', ['approval.view'], '✎', true],
    ['btnMypage', '마이페이지', 'mypage.html', 'mypage', ['mypage.view'], '◎', true],
    ['btnAccounting', '회계 관리', 'accounting.html', 'accounting', ['accounting.view'], '▤'],
    ['btnAdmin', '직원 관리', 'admin_employee.html', 'hr', ['hr.admin'], '♙', true],
    ['btnCoopSettings', '조합 기본 설정', 'admin_employee.html?section=settings', '', [], '⚙', true],
    ['btnInitialSetup', '초기 설정', 'initial_setup.html', '', [], '⚙', true],
    ['btnMemberAdmin', '조합원 관리', 'admin_member.html?scope=member_admin&tab=dashboard', 'member_admin', ['member.admin'], '♧', true],
    ['btnParticipationAnalytics', '조합원 참여 현황', 'participation_analytics.html', 'member_admin', ['member.admin'], '▥'],
    ['btnEducationParticipants', '교육·행사 관리', 'participation.html?view=education', 'education', ['member.admin', 'education.manage'], '▣'],
    ['btnSiteAdmin', '홈페이지 관리', 'admin_member.html?scope=site_admin&tab=site', 'site_admin', ['site.admin', 'member.admin'], '◫'],
    ['btnQuizAdmin', '퀴즈 관리', 'quiz_admin.html', 'site_admin', ['site.admin', 'member.admin'], '?'],
    ['btnProposalBuilder', '제안서 만들기', 'proposal_builder.html', 'site_admin', ['site.admin', 'member.admin'], '▧'],
    ['btnOfficialsAdmin', '임원·위원회 관리', 'officials_admin.html', '', ['member.admin', 'signature.manage'], '♙'],
    ['btnGovernanceHub', '회의·문서', 'governance.html', '', ['member.admin', 'site.admin', 'minutes.manage', 'documents.manage', 'signature.manage'], '▱', true],
    ['btnRegistryHub', 'ERP 이용 가이드', 'erp_guide.html', '', [], '▧', true],
    ['btnRegistryWork', '등기·변경신고', 'registry_hub.html', '', [], '▱', true],
    ['btnAudit', '감사 로그', 'audit_logs.html', 'audit', ['audit.view'], '◷'],
    ['btnPerm', '권한 관리', 'permissions.html', 'permission', ['permission.manage'], '⚿']
  ];
  const extraLabels = {btnVoteHub:'선거·투표 관리',btnServiceContracts:'이용계약·청구서',btnFestivalReceipts:'매출·재고 관리',btnPowerMonitorAdmin:'발전소 관리',btnPlatform:'조합 생성·운영 제어',btnSunVillageDemo:'햇빛소득마을',btnVillageEnergy:'발전·정산 현황'};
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
  let connections = new WeakMap();
  const authBound = new WeakSet();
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
      if (scope) return `admin_member.html?scope=${scope}&sub=certificate-settings&entry=coop-basic`;
    } else if (enabled(runtime, 'hr') && baseRights.has('hr.admin')) {
      return 'admin_employee.html?section=settings';
    }
    return activeInitialSetup(runtime)?.areas?.basic === true ? 'initial_setup.html' : null;
  }

  function initialSetupRoute(runtime) {
    const areas = activeInitialSetup(runtime)?.areas;
    return (areas?.site === true || areas?.capital === true) && coopSettingsRoute(runtime) !== 'initial_setup.html'
      ? 'initial_setup.html' : null;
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
    if (leaf === 'participation') return path === leaf && (params.get('view') || 'education') === 'education';
    if (leaf === 'vote_hub') return path === leaf || /\/vote\/(?:admin|admin_setup|poll_admin|poll_setup|results)(?:\.html)?\/?$/.test(pageUrl.pathname);
    return path === leaf;
  }

  // Runtime and all capability answers come from existing authenticated, tenant-scoped RPCs.
  // This does not grant access: destination pages and servers retain their checks.
  const meetingsRoute = '/minutes/meeting_workspace.html';
  const documentRoute = '/minutes/minutes_view.html?erpWorkspace=documents';
  const minutesRoute = '/minutes/admin_minutes.html';
  const signatureRoute = '/minutes/minutes_sign.html?erpWorkspace=signature';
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
      [access.documentAdmin,'rules','⚖️ 규정·정관','admin_member.html?scope=documents_admin&tab=site',path==='admin_member'&&params.get('scope')==='documents_admin']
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
      if (id === 'btnCoopSettings') return !!settingsRoute;
      if (id === 'btnInitialSetup') return !!initialSetupRoute(runtime);
      if (id === 'btnRegistryHub') return !!runtime?.coop_id && runtime.is_active!==false;
      if (id === 'btnRegistryWork') return canOpenRegistryHub(runtime);
      if (id === 'btnGovernanceHub') {
        const access=governanceAccess(runtime);
        return access.documents||access.signature||access.meetings||access.documentAdmin;
      }
      if (!enabled(runtime, key) || !any(set, rights)) return false;
      if (runtime.initial_setup?.active && !any(baseSet, rights) && id !== 'btnSiteAdmin') return false;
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
    if (!narrow && runtime.initial_setup?.can_manage && !items.some(item=>item[0]==='btnAdmin')) items.push(['btnAdmin','직원 관리','admin_employee.html?section=initial_setup','',[],'♙']);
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
    const signature=JSON.stringify([runtime.initial_setup,runtime.effective_permissions,state.staffScope]);
    if (state.setupMenuSignature !== signature) {
      const allowed=new Map(allowedItems(runtime).map(item=>[item[0],item]));
      const staffUnconfirmed = ['pending','unverified'].includes(state.staffScope);
      if (state.staffScope === 'village' || staffUnconfirmed) {
        allowed.delete('btnCoopSettings');
        allowed.delete('btnInitialSetup');
      }
      if (staffUnconfirmed) allowed.delete('btnAdmin');
      else if (state.staffScope === 'village' && allowed.has('btnAdmin')) {
        const item = allowed.get('btnAdmin');
        allowed.set('btnAdmin',[item[0],'마을 기본정보','village_company_info.html',...item.slice(3)]);
      }
      const catalogIds=new Set(catalog.map(item=>item[0]));
      state.items=[...allowed.values(),...state.items.filter(item=>!catalogIds.has(item[0]))];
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
      || setupBaseKey(runtime)!==setupBaseKey(state.runtime)) return false;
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
    const scopedItems=[...state.items];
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
    const home = link(['home', '전체 메뉴', 'index.html', '', [], '⌂', true]);
    const items = new Map(ordered.map(item=>[item[0],item]));
    const defaults = defaultOrder([...items.keys()]);
    // A custom sequence can interleave groups; never silently change that sequence.
    const custom = state.order.some(id=>items.has(id)) && ordered.some((item,index)=>item[0]!==defaults[index]);
    const nodes = [];
    if (!custom) {
      for (const [title,ids] of menuGroups) {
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
      ['catalog','등기·변경신고','registry_hub.html',path==='registry_hub'&&!pageUrl.hash],
      ['city','시청 변경신고','registry.html',path==='registry'],
      ['guide','변경등기 가이드','registry_guide.html',path==='registry_guide'],
      ['disclosure','경영공시','registry_hub.html#disclosure',path==='registry_hub'&&pageUrl.hash==='#disclosure']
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
    if (row.source) row.source.click();
    else if (row.href) {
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
    const canSearch = link => (!mobile || link.dataset.mobile === 'true')
      && (!baseIds.has(link.dataset.menuId) || allowedIds.has(link.dataset.menuId));
    const menuLinks = [...list.querySelectorAll('.erp-workspace-link')].filter(canSearch);
    const entries = menuLinks.map(link => ({
      key:'menu:'+link.dataset.menuId+':'+link.href, menuId:link.dataset.menuId, label:link.title,
      aliases:window.ErpWorkspaceSearch.menuAliases(link.dataset.menuId,link.title), run:() => link.click()
    }));
    const search=window.ErpWorkspaceSearch;
    if(mobile)return {owner:generation,entries};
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
    return cleanOrder([...state.order,...defaultOrder([...labels.keys()]),...state.items.map(item=>item[0])]);
  }
  function syncOrder(order, coopId) {
    if(!state || state.runtime.coop_id!==coopId || !Array.isArray(order)) return false;
    state.order=cleanOrder(order);render();return true;
  }
  function closeOrder() { if(orderBusy)return; orderDialog?.close();orderDraft=null;orderButton?.focus(); }
  function renderOrder() {
    const rows=orderDialog.querySelector('.erp-order-list'); rows.replaceChildren();
    const visible=new Map(state.items.map(item=>[item[0],item[1]]));
    const ids=orderDraft.filter(id=>visible.has(id));
    const move=(id,target)=>{
      if(orderBusy || !visible.has(id) || !visible.has(target))return;
      const next=ids.slice(),from=next.indexOf(id),to=next.indexOf(target);
      next.splice(from,1);next.splice(to,0,id);
      let index=0;orderDraft=orderDraft.map(item=>visible.has(item)?next[index++]:item);
      renderOrder();orderDialog.querySelector('.erp-order-status').textContent='저장하지 않은 변경사항이 있습니다.';
    };
    ids.forEach((id,index)=>{
      const row=document.createElement('div');row.className='erp-order-row';row.draggable=!orderBusy;
      const name=document.createElement('strong');name.textContent=visible.get(id);
      const actions=document.createElement('span');actions.className='erp-order-arrows';
      for(const [step,symbol,word] of [[-1,'↑','위로'],[1,'↓','아래로']]) {
        const button=document.createElement('button');button.type='button';button.textContent=symbol;
        button.setAttribute('aria-label',`${visible.get(id)} ${word} 이동`);
        button.disabled=orderBusy || index+step<0 || index+step>=ids.length;
        button.onclick=()=>move(id,ids[index+step]);actions.append(button);
      }
      row.append(name,actions);rows.append(row);
      row.addEventListener('dragstart',event=>{if(orderBusy)return event.preventDefault();event.dataTransfer.setData('text/plain',id);});
      row.addEventListener('dragover',event=>{if(!orderBusy)event.preventDefault();});
      row.addEventListener('drop',event=>{event.preventDefault();move(event.dataTransfer.getData('text/plain'),id);});
    });
    orderDialog.querySelectorAll('.erp-order-actions button,.erp-order-close').forEach(button=>button.disabled=orderBusy);
    orderDialog.querySelector('[data-action="save"]').disabled=orderBusy || !state?.canOrder;
  }
  function openOrder() {
    if(!state?.canOrder || !state.orderLoaded || orderBusy)return;
    if(!orderDialog) {
      orderDialog=document.createElement('dialog');orderDialog.className='erp-order-dialog';orderDialog.setAttribute('aria-labelledby','erp-order-title');
      orderDialog.innerHTML='<div class="erp-order-heading"><h2 id="erp-order-title">메뉴 순서</h2><button type="button" class="erp-order-close" aria-label="메뉴 순서 닫기">×</button></div><p>저장한 순서는 현재 조합의 메뉴와 사이드바에 함께 적용됩니다.</p><div class="erp-order-status" role="status"></div><div class="erp-order-list"></div><div class="erp-order-actions"><button type="button" data-action="reset">가나다순으로</button><button type="button" data-action="cancel">취소</button><button type="button" data-action="save">저장</button></div>';
      document.body.append(orderDialog);
      orderDialog.querySelector('.erp-order-close').onclick=closeOrder;
      orderDialog.querySelector('[data-action="cancel"]').onclick=closeOrder;
      orderDialog.addEventListener('cancel',event=>{event.preventDefault();closeOrder();});
      orderDialog.querySelector('[data-action="reset"]').onclick=()=>{orderDraft=defaultOrder(fullOrder());renderOrder();orderDialog.querySelector('.erp-order-status').textContent='저장하면 가나다순으로 적용됩니다.';};
      orderDialog.querySelector('[data-action="save"]').onclick=async()=>{
        if(orderBusy || !state?.canOrder)return;
        const ticket=generation,coopId=state.runtime.coop_id,client=state.client;
        orderBusy=true;renderOrder();orderDialog.querySelector('.erp-order-status').textContent='저장 중입니다…';
        try {
          const {data,error}=await client.rpc('erp_save_menu_order',{p_menu_order:orderDraft.slice(),p_only_if_missing:false});
          if(error)throw error;
          const saved=Array.isArray(data?.menu_order)?data.menu_order:Array.isArray(data)?data:null;
          if(!saved)throw new Error('INVALID_ORDER_RESPONSE');
          if(ticket!==generation || state?.runtime.coop_id!==coopId)return;
          syncOrder(saved,coopId);orderDraft=fullOrder();
          window.dispatchEvent(new CustomEvent('erp-menu-order-saved',{detail:{coopId,order:saved}}));
          orderDialog.querySelector('.erp-order-status').textContent='저장되었습니다.';
        } catch(_) { if(ticket===generation && state)orderDialog.querySelector('.erp-order-status').textContent='저장하지 못했습니다. 변경한 순서는 남아 있습니다. 다시 시도해 주세요.'; }
        finally {orderBusy=false;if(ticket===generation && state && orderDraft)renderOrder();}
      };
    }
    orderDraft=fullOrder();orderDialog.querySelector('.erp-order-status').textContent='';renderOrder();orderDialog.showModal();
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

  async function read(client, name, args, result=false) {
    const controller = new AbortController();
    let timer;
    try {
      const deadline = new Promise((_,reject) => {
        timer = setTimeout(() => { reject(new Error('ERP_MENU_TIMEOUT')); controller.abort(); }, 8000);
      });
      const request = client.rpc(name, args);
      const { data, error } = await Promise.race([deadline,request.abortSignal ? request.abortSignal(controller.signal) : request]);
      return result ? {ok:!error,data:error?null:data} : error ? null : data;
    }
    catch (_) { return result ? {ok:false,data:null} : null; } // Never expose unconfirmed capabilities or interrupt the current task.
    finally { clearTimeout(timer); }
  }

  function safeMonitor(value) {
    try {
      const target = new URL(value);
      return target.protocol === 'https:' && !target.username && !target.password && !target.search && !target.hash ? target.href : null;
    } catch (_) { return null; }
  }

  function safeBrandAsset(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='ifdqlwxgqgsvnawmhlfc.supabase.co'&&!u.search&&!u.hash&&!u.username&&!u.password&&u.pathname.startsWith('/storage/v1/object/public/assets/')?u.href:null;}catch(_){return null;}}
  async function refreshBrand(client,ticket,coopId){const result=await read(client,'erp_coop_branding',{p_action:'get',p_data:{}});if(ticket!==generation||!state||state.runtime.coop_id!==coopId)return;if(result?.coop_id!==coopId)return;state.branding=result;render();const icon=safeBrandAsset(result.icon_url);if(icon){let el=document.querySelector('link[data-erp-brand-icon]');if(!el){el=document.createElement('link');el.rel='icon';el.type='image/png';el.sizes='512x512';el.dataset.erpBrandIcon='true';document.head.appendChild(el);}el.href=icon;}}

  async function hydrate(client, runtime) {
    const ticket = ++generation;
    if (!runtime?.coop_id || runtime.is_active === false || !Array.isArray(runtime.effective_permissions)) { clear(); return; }
    const needsStaffScope = allowedItems(runtime).some(item=>item[0]==='btnAdmin');
    const context = state = {runtime,client,items:[],order:[],orderLoaded:false,canOrder:false,
      staffScope:needsStaffScope?'pending':'unneeded'};
    const current = () => ticket === generation && state === context;
    document.querySelector('link[data-erp-brand-icon]')?.remove();
    if (document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    if (!current()) return;
    const narrow = runtime.runtime_profile === 'site_member';
    const full = runtime.runtime_profile === 'legacy_full';
    const set = permissions(runtime);
    if (!narrow && enabled(runtime, 'accounting') && set.has('accounting.view') && /^village_/.test(path)) {
      context.items.push(['btnVillageEnergy', '발전·정산 현황', 'village_energy_monthly.html', '', [], '☀']);
    }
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
      context.items.push([id,label,route,'',[],icon,mobile]);
      queuePaint();
    }
    function check(name,args,apply,result=false) {
      return read(client,name,args,result).then(value => { if (current()) apply(value); });
    }
    async function verifyPlant() {
      if (set.has('site.admin')) {
        const plant = await read(client,'coop_power_plants',{p_action:'access'});
        if (!current()) return;
        if (plant?.allowed === true && plant.coop_id === runtime.coop_id
          && permissions(setupMenuRuntime(context.runtime)).has('site.admin')) {
          add('btnPowerMonitorAdmin','발전소 관리','coop_power_plants.html','☀',true);
          return;
        }
      }
      if (!full) return;
      await check('get_my_power_monitor_entry', undefined, monitor => {
        const route = monitor?.allowed === true && safeMonitor(monitor.url);
        if (route) add('btnPowerMonitorAdmin','발전소 모니터링',route,'☀',true);
      });
    }
    await Promise.allSettled([
      check('erp_get_menu_order',undefined,order => {
        context.orderLoaded=order.ok; context.order=cleanOrder(order.data); queuePaint();
      },true),
      !narrow && check('platform_get_context',undefined,platform => {
        if (platform?.is_platform_admin !== true) return;
        context.platformAdmin = true;
        context.canOrder = true;
        add('btnPlatform','조합 생성·운영 제어','platform_admin.html','⚒');
      }),
      !narrow && check('erp_service_contract',{p_action:'context'},service => {
        if (service?.admin || service?.platform || service?.representative || service?.draft_reviewer)
          add('btnServiceContracts','이용계약·청구서','service_contracts.html','▢');
      }),
      full && enabled(runtime,'accounting') && set.has('accounting.view')
        && check('festival_receipts_admin',{p_action:'access',p_data:{}},festival => {
          if (festival?.allowed === true) add('btnFestivalReceipts','매출·재고 관리','festival_receipts.html','▦',true);
        }),
      !narrow && check('sun_village_total_manager_context',undefined,villages => {
        if (villages?.enabled === true && villages.is_total_manager === true)
          add('btnSunVillageDemo','햇빛소득마을','sun_income_village.html','⌑');
      }),
      !narrow && enabled(runtime,'vote') && check('is_election_admin',undefined,election => {
        if (election === true) add('btnVoteHub','선거·투표 관리','vote_hub.html','☑');
      }),
      needsStaffScope && check('sun_village_workspace_context',undefined,workspace => {
        const workspaces = workspace.data?.workspaces;
        const verified = workspace.ok && (!workspace.data?.current_coop_id || workspace.data.current_coop_id === runtime.coop_id)
          && (workspaces == null || Array.isArray(workspaces));
        const village = verified && workspaces?.some(item => item.is_current === true
          && item.coop_id === runtime.coop_id && item.is_management_coop === false);
        context.staffScope = !verified ? 'unverified' : village ? 'village' : 'ordinary';
        refreshSetupMenus();
      },true),
      verifyPlant()
    ]);
  }

  function clear() {
    clearTimeout(setupExpiryTimer);
    generation += 1; state = null; connections = new WeakMap();
    featureSearch?.bindChild(null); featureSearch?.reset();
    orderDialog?.close();orderDraft=null;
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

  function connect(client, runtime) {
    if (isIndex) return Promise.resolve(); // The ERP landing page uses its existing menu cards, not a sidebar.
    if (!client?.rpc) return Promise.resolve();
    if (!authBound.has(client) && client.auth?.onAuthStateChange) {
      authBound.add(client);
      let actorId;
      client.auth.onAuthStateChange((event,session) => {
        const nextId=session?.user?.id;
        if (event === 'SIGNED_OUT' || (actorId && nextId && actorId!==nextId)) {
          if (!state || state.client===client) clear();
        }
        if (event === 'SIGNED_OUT' || nextId) actorId=nextId;
      });
    }
    if (runtime) {
      // A page may enforce several modules. One current-page client shares one menu fetch.
      if (connections.has(client)) { updateSetupRuntime(client,runtime); return connections.get(client); }
      const promise = hydrate(client, runtime).catch(() => { clear(); }); connections.set(client, promise); return promise;
    }
    if (connections.has(client)) return connections.get(client);
    const ticket = generation;
    const promise = read(client, 'get_my_erp_runtime').then(data => ticket === generation ? hydrate(client, data) : undefined).catch(() => { clear(); });
    connections.set(client, promise);
    return promise;
  }

  window.ErpWorkspace = { version: VERSION, connect, clear, defaultOrder, menuGroups, syncOrder, setDocument, detachDocument, updateSetupRuntime, showMenu, coopSettingsRoute, initialSetupRoute, refreshBrand:()=>state?refreshBrand(state.client,generation,state.runtime.coop_id):Promise.resolve(), closeDrawer:()=>setDrawer(false) };
  window.addEventListener('focus', refreshSetupMenus);
  window.addEventListener('erp-workspace-runtime', event => { void connect(event.detail.client, event.detail.runtime); });
  // Used only by classic-script ERP pages with an already configured tenant-aware client.
  window.addEventListener('load', () => {
    if (isIndex) return; // Index explicitly mounts after its employee/runtime checks.
    try { if (typeof _supabase !== 'undefined') void connect(_supabase); } catch (_) {}
  }, { once: true });
})();
;
/* erp/workspace_search_mobile_v1.js */
/* ERP 기능 검색: 검색어는 열린 창에서만 유지한다. 이동은 기존 메뉴가 처리한다. */
(() => {
  'use strict';
  if (window.self !== window.top) return;

  const aliases = Object.freeze({
    home: ['처음', '대시보드'], btnApproval: ['결재', '상신', '기안', '품의', '지출결의', '휴가 신청', '연차 신청', '시간차 신청', '실물결재'],
    btnMypage: ['내 정보', '전사 일정', '내 일정', '급여명세', '연차', '근무시간', '달력', '내 휴가'],
    btnAccounting: ['회계', '통장', '장부', '분개', '전표', '결산', '원천세', '결산보고서', '은행 대조', '전자결재 연동'],
    btnAdmin: ['인사', '직원', '근로계약', '직원 명부', '근태', '급여대장', '인사카드'],
    btnCoopSettings: ['설정', '초기설정', '기본정보', '납입기한', '직인', '조합 설정 점검표'],
    btnMemberAdmin: ['회원', '명부', '출자금', '조합원 명부', '가입 승인', '배당', '회원 엑셀', '출자금 등록'],
    btnParticipationAnalytics: ['참여 통계', '참여율'], btnEducationParticipants: ['교육', '행사', '참석자'],
    btnSiteAdmin: ['웹사이트', '홈페이지 편집', '가입 약관', '디자인', '게시판'], btnQuizAdmin: ['문제', '설문 퀴즈', '정답'],
    btnProposalBuilder: ['제안서', '학교 제안서', '범용 제안서'],
    btnOfficialsAdmin: ['임원', '위원회', '이사장', '선관위원', '사외이사', '임원 엑셀'], btnGovernanceHub: ['회의', '이사회', '총회', '의사록', '문서 꾸러미', '회의 꾸러미'],
    btnRegistryHub: ['이용 가이드', '설명서', '매뉴얼'], btnRegistryWork: ['등기', '공시', '변경 신고'], btnAudit: ['감사', '변경 이력'], btnPerm: ['권한', '접근 권한', '직급 권한'],
    btnVoteHub: ['선거', '투표'], btnFestivalReceipts: ['축제', '매출', '재고'],
    btnPowerMonitorAdmin: ['발전소', '발전량', '모니터링', '발전소 이력'], btnServiceContracts: ['이용계약', '청구서', '이용료'],
    btnDocuments: ['정관', '규약', '공개 문서'],
    btnSignature: ['서명', '전자서명 요청'],
    btnVillageEnergy: ['발전 정산', '수익 배분'], btnSunVillageDemo: ['마을 관리'], btnPlatform: ['조합 추가', '조합 운영']
  });
  // Aliases describe a menu; they never add an action or replace an authenticated label.
  const menuAliases = (id, label) => id === 'btnAdmin' && label === '마을 기본정보' ? ['마을', '기본정보'] : aliases[id] || [];
  const bookletRoute=window.CoopRoutes?.meeting({hash:'#assembly-booklet'})||'/minutes/meeting_workspace#assembly-booklet';
  const canUseBooklet=runtime=>!!runtime?.coop_id&&runtime.is_active!==false&&runtime.modules?.minutes!==false
    && ['minutes.manage','member.admin','site.admin'].some(key=>
      (runtime.base_effective_permissions||runtime.effective_permissions||[]).includes(key));
  const bookletEntry=run=>({key:'feature:assembly-booklet',label:'총회 자료집',section:'문서 꾸러미',
    aliases:['예산','수입 예산','지출 예산','자료집','정기총회 자료집','사업계획','사업보고','차입금 한도'],run});
  const localAliases=label=>({
    '결재 올리기':['기안','상신','문서 작성'], '결재할 문서':['받은 결재','메일함'], '승인 대기':['승인대기','결재 대기'],
    '결재 이력':['결재 완료','지난 문서'], '장부 찾아보기':['전표 검색','장부 검색'], '전사 일정':['달력','전체 일정'],
    '내 근무·휴가':['시간차','연차','근무시간'], '조합원 명부':['회원 찾기','회원 목록'],
    '규정·정관 관리':['정관 개정','규약'], '회의 꾸러미 만들기':['회의자료','시나리오','문서 꾸러미'],
    '선거 설정·명부':['선거구','선거인 명부'], '경영공시':['공시','공시 복사'], '시청 변경신고':['협동조합 변경 신고'],
    '변경등기 가이드':['등기 안내','법원 등기']
  })[label]||[];
  const normalized = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const compact = value => normalized(value).replace(/ /g, '');
  function match(entries, query) {
    const term = compact(query);
    if (!term) return entries;
    const tokens = normalized(query).split(' ');
    return entries.map(entry => {
      const name = compact(entry.label), tags = (entry.aliases || []).map(compact);
      const fields = [name, ...tags, compact(entry.section)];
      const score = name === term ? 6 : name.startsWith(term) ? 5 : tags.includes(term) ? 4
        : name.includes(term) ? 3 : fields.some(field => field.includes(term)) ? 2
          : tokens.every(token => fields.some(field => field.includes(token))) ? 1 : 0;
      return {entry, score};
    }).filter(item => item.score).sort((a,b) => b.score-a.score).map(item => item.entry);
  }

  const editable = node => node?.nodeType === 1 && !!node.closest('input,textarea,select,[role="textbox"],[contenteditable]:not([contenteditable="false"])');
  const visible = node => !!node?.isConnected && !!node.ownerDocument?.defaultView && !node.closest('[hidden],[inert]') && node.getClientRects().length > 0
    && node.ownerDocument.defaultView.getComputedStyle(node).visibility === 'visible';
  function modalOpen(doc, except) {
    return !!doc && (doc.defaultView?.CoopDialog?.hasPending?.() || [...doc.querySelectorAll('dialog[open],.modal.show,[aria-modal="true"]')]
      .some(node => node !== except && visible(node)));
  }

  function mount(read) {
    const doc = document;
    let child, owner, origin, composing = false, activeKey, results = [], keyboardLock = '', closeStamp = 0;
    const buttons = [];
    const make = (tag, className, value) => {
      const el = doc.createElement(tag); if (className) el.className = className; if (value) el.textContent = value; return el;
    };
    const dialog = make('dialog', 'erp-feature-search');
    dialog.id = 'erpFeatureSearch'; dialog.setAttribute('aria-labelledby', 'erpFeatureSearchTitle');
    const head = make('div', 'erp-feature-search-head');
    const title = make('h2', '', '기능 검색'); title.id = 'erpFeatureSearchTitle';
    const dismiss = make('button', 'erp-feature-search-close', '닫기'); dismiss.type = 'button';
    const input = make('input', 'erp-feature-search-input'); input.type = 'search'; input.autocomplete = 'off';
    input.placeholder = '메뉴나 기능 이름을 입력하세요'; input.setAttribute('aria-label', '메뉴나 기능 이름');
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded','false');
    const status = make('p', 'erp-feature-search-status'); status.setAttribute('role', 'status');
    const list = make('ul', 'erp-feature-search-results'); list.id = 'erpFeatureSearchResults'; list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', '검색 결과'); input.setAttribute('aria-controls',list.id);
    head.append(title,dismiss); dialog.append(head,input,status,list); doc.body.append(dialog);

    function mark(scroll) {
      for (const item of list.children) item.setAttribute('aria-selected',String(item.dataset.key === activeKey));
      const option = [...list.children].find(item => item.dataset.key === activeKey);
      if (option) {
        input.setAttribute('aria-activedescendant',option.id);
        if (scroll) option.scrollIntoView?.({block:'nearest'});
      } else input.removeAttribute('aria-activedescendant');
    }
    function refresh(resetSelection = false) {
      const current = read(dialog.open);
      for (const button of buttons) button.hidden = !current?.owner;
      if (!dialog.open) return;
      if (!current?.owner || current.owner !== owner) { close(false); return; }
      const narrow=window.CoopRoutes?.mobile?.narrow();
      const items=narrow?(current.entries||[]).filter(entry=>window.CoopRoutes.mobile.get(entry.menuId)):current.entries;
      const next = match(items, input.value);
      const unchanged = next.length === results.length && next.every((entry,i) => entry.key === results[i].key
        && entry.label === results[i].label && entry.section === results[i].section);
      if(resetSelection&&list.contains(doc.activeElement))input.focus({preventScroll:true});
      results = next;
      if (resetSelection || !unchanged || !results.some(entry => entry.key === activeKey)) activeKey = undefined;
      if (!unchanged) {
        const wasOnOption=list.contains(doc.activeElement);
        list.replaceChildren(...results.map((entry,i) => {
          const option = make('li','erp-feature-search-result'); option.id = `erpFeatureSearchOption${i}`;
          option.dataset.key = entry.key; option.setAttribute('role','option'); option.tabIndex=-1;
          option.append(make('strong','',entry.label));
          if (entry.section) option.append(make('small','',entry.section));
          return option;
        }));
        if(wasOnOption)input.focus({preventScroll:true});
      }
      status.textContent = results.length ? (compact(input.value) ? `검색 결과 ${results.length}개` : '열 수 있는 메뉴와 기능') : (compact(input.value) ? '검색 결과가 없습니다.' : '지금 열 수 있는 메뉴가 없습니다.');
      input.setAttribute('aria-expanded', String(results.length > 0));
      if (resetSelection) list.scrollTop = 0;
      mark(false);
    }
    function syncHeight() {
      if (dialog.open && window.visualViewport) dialog.style.setProperty('--erp-search-viewport', `${window.visualViewport.height}px`);
    }
    function close(restore = true) {
      if (!dialog.open) return;
      const target = origin, closingChild = child, stamp = ++closeStamp;
      owner = origin = activeKey = undefined; results = []; composing = false;
      dialog.close(); input.value = ''; list.replaceChildren(); status.textContent = '';
      input.removeAttribute('aria-activedescendant'); input.setAttribute('aria-expanded','false');
      window.visualViewport?.removeEventListener('resize',syncHeight);
      dialog.style.removeProperty('--erp-search-viewport');
      if (!restore) return;
      // Native dialog focus may already be restored; don't overwrite a new modal or input.
      requestAnimationFrame(() => {
        if (stamp !== closeStamp || dialog.open || !visible(target) || modalOpen(doc,dialog) || modalOpen(child)) return;
        if (target.ownerDocument !== doc && (child !== closingChild || target.ownerDocument !== child)) return;
        const focused = doc.activeElement;
        const fromChild = target.ownerDocument !== doc;
        if (focused !== doc.body && focused !== target && !dialog.contains(focused)
          && !(fromChild && focused === child.defaultView.frameElement)) return;
        if (fromChild && child.activeElement !== child.body && child.activeElement !== target) return;
        target.focus({preventScroll:true});
      });
    }
    function open(target) {
      if (dialog.open || modalOpen(doc,dialog) || modalOpen(child)) return false;
      const current = read(false); if (!current?.owner) return false;
      ++closeStamp; owner = current.owner; origin = target;
      dialog.showModal(); syncHeight(); window.visualViewport?.addEventListener('resize',syncHeight);
      refresh(true); input.focus({preventScroll:true}); return true;
    }
    function pick(key) {
      const current = read(true);
      if (!dialog.open || !current?.owner || current.owner !== owner) { close(false); return; }
      const entry = current.entries.find(item => item.key === key);
      if (!entry) { refresh(); return; }
      close(); entry.run();
    }
    function shortcut(event) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
        || event.key.toLowerCase() !== 'k' || event.ctrlKey === event.metaKey || event.altKey || event.shiftKey
        || event.composedPath().some(editable)) return;
      if (open((event.target.ownerDocument || event.currentTarget).activeElement)) event.preventDefault();
    }
    function repeatGuard(event) {
      if (!keyboardLock) return;
      if (event.type === 'keyup' || !event.repeat) { if (event.key === keyboardLock) keyboardLock = ''; return; }
      if (event.key === keyboardLock) { event.preventDefault(); event.stopImmediatePropagation(); }
    }
    function bindKeys(target, add) {
      const method = add ? 'addEventListener' : 'removeEventListener';
      target?.[method]('keydown',shortcut);
      target?.[method]('keydown',repeatGuard,true);
      target?.[method]('keyup',repeatGuard,true);
    }
    bindKeys(doc,true);
    window.addEventListener('blur', () => { keyboardLock = ''; });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      // Native close requests (such as Android Back) need the same state and
      // focus cleanup as the close button, without interrupting composition.
      if (!composing) close();
    });
    dismiss.addEventListener('click', () => close());
    input.addEventListener('input', () => { if (!composing) refresh(true); });
    input.addEventListener('compositionstart',() => { composing = true; });
    input.addEventListener('compositionend',() => { composing = false; refresh(true); });
    list.addEventListener('pointerdown',event => { if (event.pointerType === 'mouse' && event.target.closest('li')) event.preventDefault(); });
    list.addEventListener('click',event => { const option = event.target.closest('li'); if (option) pick(option.dataset.key); });
    function focusResult(index){
      const option=list.children[index];if(!option)return false;
      activeKey=option.dataset.key;mark(true);option.focus({preventScroll:true});return true;
    }
    dialog.addEventListener('keydown',event => {
      const {key} = event;
      if (composing || event.isComposing || event.keyCode === 229) { event.stopPropagation(); return; }
      if (key === 'Escape') {
        keyboardLock = key; event.preventDefault(); event.stopPropagation(); close();
      } else if (key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault(); event.stopPropagation();
        if(doc.activeElement===input&&!event.shiftKey&&focusResult(0))return;
        if(doc.activeElement===dismiss&&event.shiftKey&&focusResult(0))return;
        (doc.activeElement===input||list.contains(doc.activeElement)&&!event.shiftKey ? dismiss : input).focus();
      } else if ((event.target === input||list.contains(event.target)) && !event.altKey && !event.metaKey && !event.ctrlKey
          && (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key===' '&&event.target!==input)) {
        event.preventDefault(); event.stopPropagation();
        if (key === 'Enter'||key===' ') {
          const option=event.target.closest?.('li[role="option"]');
          if(!event.repeat&&option&&list.contains(option)&&doc.activeElement===option&&option.dataset.key===activeKey){keyboardLock=key;pick(activeKey);}
          return;
        }
        if (!results.length) return;
        const advance=key==='ArrowDown'?1:-1;
        const index=event.target===input?(advance===1?-1:0):results.findIndex(entry=>entry.key===activeKey);
        focusResult((index+advance+results.length)%results.length);
      } else if (key === 'Enter' && event.target === dismiss && !event.repeat) keyboardLock = key;
    });
    function trigger(button = make('button','erp-feature-search-trigger')) {
      button.type = 'button'; button.classList.add('erp-feature-search-trigger'); button.hidden = true;
      button.title='기능 검색 (⌘K / Ctrl+K)';
      button.setAttribute('aria-label','기능 검색'); button.setAttribute('aria-haspopup','dialog');
      button.setAttribute('aria-controls',dialog.id); button.setAttribute('aria-keyshortcuts','Control+K Meta+K');
      const icon = make('span','erp-feature-search-icon'); icon.setAttribute('aria-hidden','true');
      button.replaceChildren(icon,make('span','erp-feature-search-trigger-text','기능 검색'));
      button.addEventListener('click',() => open(button)); buttons.push(button); return button;
    }
    const viewport = window.matchMedia('(max-width: 991.98px)');
    viewport.addEventListener('change',() => refresh());
    window.addEventListener('pagehide',() => { close(false); keyboardLock = ''; });
    return {trigger,refresh:() => refresh(),reset:() => { close(false); refresh(); }, bindChild(next) {
      const newChild = next === doc ? null : next;
      if (child === newChild) return;
      close(false); bindKeys(child,false); child = newChild; bindKeys(child,true);
    }};
  }
  window.ErpWorkspaceSearch = Object.freeze({mount,menuAliases,localAliases,visible,bookletRoute,bookletEntry,canUseBooklet});
})();
