/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* Persistent ERP workspace v1.3 — scoped leases and bounded arranged editors. */
(() => {
  'use strict';
  let frame = document.getElementById('erpWorkspaceFrame');
  const status = document.getElementById('erpWorkspaceStatus');
  const error = document.getElementById('erpWorkspaceError');
  const meetingWaiting = document.getElementById('erpWorkspaceMeetingWaiting');
  const meetingStatusLabel = meetingWaiting.querySelector('h2');
  const meetingStatusText = meetingWaiting.querySelector('p');
  const originalRoutes = window.ErpWorkspaceRoute;
  const policy = window.ErpWorkspacePhase2;
  const summaries = window.ErpSwrCache.create();
  const isHomeTask = value => policy.fastRoute(value,location.origin)==='home';
  const routes = Object.create(originalRoutes);
  routes.route = value => isHomeTask(value) ? '/erp/' : originalRoutes.route(value);
  routes.address = value => isHomeTask(value) ? new URL('/erp/workspace?view=%2Ferp%2F',location.origin).href : originalRoutes.address(value);
  const governanceRail = document.getElementById('erpGovernanceTabsRail');
  const governanceCompact = matchMedia('(max-width:991.98px)');
  const governanceAssets = new Map(), governanceChildren = new WeakMap();
  let current = '', requested = '', client, ready = false, leaving = false, timer, slowTimer, probeTimer;
  let activeEntry = {frame, route:'', fields:new Map()}, accessKey = '', accessCoop = '', userId = '', transition = 0;
  const retained = new Map(), attached = new WeakSet(), pendingReadyDocuments = new WeakSet();
  const mountedStartupPages = new Set();
  const startupPages = new Set(['accounting','approval','mypage','admin_member','governance','officials_admin','permissions','registry_hub','admin_employee']);
  const poolCompact=matchMedia('(max-width: 767.98px)');
  const poolLimit=()=>poolCompact.matches?2:4;
  let accessLease=null, sessionEpoch=0, expiryTimer, refreshLeaseTask, authSubscription, scopeSuspended=false, employeeKey;
  const attemptedPrefetch=new Set(), prefetchLinks=new Set();
  let prefetchTimer, prefetchAnchor;
  let accessPending = null, startupPending = null, startupAttempt = 0;
  let printableEntry = null, navigationPending = false, gateAbort = null, meetingRecheck = '';
  let menuIntent = null;
  let verifiedRuntime = null, governanceBar = null, governanceBarKey = '', governanceTarget = '';
  let governanceAssetsReady = false, governanceAssetFailure = -1, governanceExpiryTimer;
  document.documentElement.setAttribute('data-erp-print-locked', '');
  function governancePage(target) {
    if (!target || window.ErpBoardFlow?.parse(target)) return null;
    const url = new URL(target, location.origin), path = url.pathname;
    if (routes.isDocumentBox(target) && !url.searchParams.has('portalEmbed')) return 'box';
    if (routes.isSignatureBox(target)) return 'sign';
    if (path === '/minutes/admin_minutes.html') return 'minutes';
    if (path === '/minutes/meeting_workspace.html') return 'meeting';
    if (path === '/erp/admin_member.html' && url.searchParams.get('scope') === 'documents_admin') return 'rules';
    return null;
  }
  function loadGovernanceAsset(path, integrity, css = false) {
    if (governanceAssets.has(path)) return governanceAssets.get(path);
    const task = new Promise((resolve,reject)=>{
      const node = document.createElement(css?'link':'script');
      if (css) { node.rel='stylesheet'; node.href=path; } else node.src=path;
      node.integrity=integrity; node.crossOrigin='anonymous';
      const done = ok => {
        clearTimeout(timer);node.onload=node.onerror=null;
        if(ok)resolve();else{node.remove();reject(Error('GOVERNANCE_RAIL_ASSET'));}
      };
      node.onload=()=>done(true);node.onerror=()=>done(false);
      const timer=setTimeout(()=>done(false),12000);
      document.head.append(node);
    }).catch(cause=>{governanceAssets.delete(path);throw cause;});
    governanceAssets.set(path,task);
    return task;
  }
  function clearGovernanceRail() {
    clearTimeout(governanceExpiryTimer);
    governanceTarget='';governanceBarKey='';
    governanceBar?.destroy();governanceBar=null;
    if(governanceRail){governanceRail.hidden=true;governanceRail.replaceChildren();}
  }
  function revokeGovernanceRail() {
    verifiedRuntime=null;
    clearGovernanceRail();
  }
  function confirmGovernanceRail(target,access,ticket) {
    if(!ready||leaving||ticket!==transition||target!==(requested||current))return;
    if(!access||access.id!==userId||access.key!==accessKey||access.runtime.coop_id!==accessCoop
      ||!initialOverlayAllows({route:target},access.runtime)){
      revokeGovernanceRail();
      return;
    }
    verifiedRuntime=access.runtime;
    updateGovernanceRail(target);
  }
  function childGovernanceRegistration(child,doc) {
    const entry=activeEntry, target=requested||current;
    try{
      if(!ready||leaving||entry.frame!==frame||!frame.isConnected||frame.hidden||entry.errorDocument
        ||child!==frame.contentWindow||doc!==frame.contentDocument||routes.route(child.location.href)!==target
        ||!governancePage(target))return null;
      return governanceChildren.get(doc)||null;
    }catch(_){return null;}
  }
  function visibleGovernanceChild(page) {
    if(requested||activeEntry.frame.inert||governanceRail?.hidden||governancePage(current)!==page)return null;
    try {
      const registered=childGovernanceRegistration(frame.contentWindow,frame.contentDocument);
      return registered?.page===page&&registered.active()===true?registered:null;
    }catch(_){return null;}
  }
  function activeRuleAction() {
    const registered=visibleGovernanceChild('rules'), show=registered?.rule();
    return show?restore=>show(()=>{if(visibleGovernanceChild('rules')===registered)restore();}):null;
  }
  function activeBackfillAction() {
    const registered=visibleGovernanceChild('minutes'), run=registered?.backfill();
    return run?()=>{if(visibleGovernanceChild('minutes')===registered)run();}:null;
  }
  function syncGovernanceChild(hosted = true) {
    if(hosted&&!hasGovernanceRail())return;
    try {
      const child=childGovernanceRegistration(frame.contentWindow,frame.contentDocument);
      if(child?.active()===true)child.setHosted(hosted);
    }catch(_){}
    if(hosted)governanceBar.syncActions();
  }
  function registerGovernanceChild(child,doc,details) {
    try{
      const target=requested||current;
      if(!ready||leaving||!details||details.page!==governancePage(target)||!details.page
        ||activeEntry.frame!==frame||!frame.isConnected||frame.hidden||activeEntry.errorDocument
        ||frame.contentWindow!==child||frame.contentDocument!==doc||routes.route(child.location.href)!==target
        ||typeof details.active!=='function'||typeof details.setHosted!=='function'
        ||typeof details.rule!=='function'||typeof details.backfill!=='function')return false;
      governanceChildren.set(doc,details);
      const hosted=hasGovernanceRail();
      if(hosted)governanceBar.syncActions();
      return hosted;
    }catch(_){return false;}
  }
  function hasGovernanceRail() {
    return !!governanceBar&&!governanceRail.hidden&&governanceTarget===(requested||current);
  }
  function updateGovernanceRail(target, begin = false) {
    if(!governanceRail)return;
    clearTimeout(governanceExpiryTimer);
    // This is navigation only. The active stage still owns its checks and its toolbar.
    const stage=window.ErpBoardFlow?.parse(target);
    const page=stage?'meeting':governancePage(target), snapshot=verifiedRuntime, ticket=transition;
    governanceRail.toggleAttribute('data-meeting-stage',!!stage);
    let runtime=snapshot;
    governanceTarget=page?target:'';
    if(!page||!runtime||runtime.coop_id!==accessCoop){
      governanceBar?.begin(null);governanceRail.hidden=true;return;
    }
    if(!stage&&governanceCompact.matches&&page!=='box'&&page!=='sign'){
      governanceBar?.begin(null);governanceRail.hidden=true;syncGovernanceChild(false);return;
    }
    const expires=Date.parse(snapshot.initial_setup?.expires_at||'');
    if(snapshot.initial_setup?.active===true&&Array.isArray(snapshot.base_effective_permissions)&&Number.isFinite(expires)){
      if(expires<=Date.now())runtime={...snapshot,effective_permissions:snapshot.base_effective_permissions,initial_setup:null};
      else governanceExpiryTimer=setTimeout(()=>updateGovernanceRail(requested||current),Math.min(expires-Date.now()+1,2147483647));
    }
    if(!initialOverlayAllows({route:target},runtime)){clearGovernanceRail();return;}
    const paint=()=>{
      if(!ready||leaving||ticket!==transition||governanceTarget!==target||verifiedRuntime!==snapshot)return;
      const api=window.CoopGovernanceTabs;
      if(!api?.createBar)return;
      const measured=api.access(runtime),compact=governanceCompact.matches;
      const caps=compact?{...measured,meetings:false,documentAdmin:false,signerAdmin:false}:measured;
      if(!caps.documents&&!caps.signature&&!caps.meetings&&!caps.documentAdmin){clearGovernanceRail();return;}
      const key=JSON.stringify([userId,accessKey,caps]);
      if(!governanceBar||key!==governanceBarKey){
        governanceBar?.destroy();governanceBarKey=key;
        governanceBar=api.createBar(governanceRail,{page,runtime,getRuntime:()=>verifiedRuntime,caps,client,go:navigate,
          active:()=>hasGovernanceRail()&&ready&&!leaving&&governanceBarKey===key,
          ruleAction:activeRuleAction,backfillAction:activeBackfillAction});
      }else if(begin)governanceBar.begin(page);
      governanceRail.hidden=false;
      syncGovernanceChild();
    };
    if(governanceAssetsReady){paint();return;}
    if(governanceAssetFailure===ticket)return;
    void Promise.all([
      loadGovernanceAsset('/shared/governance_tabs_v1.css?v=cf-05933e4f1d9139cbac728c0fa53d2015','sha384-Pvzp1NeKbJeJlHupfjlcrZXN+rnKYz7kLA1l4DixFPb7bqdztfchZhEb49qiZEkE',true),
      loadGovernanceAsset('/shared/governance_tabs_v3.js?v=cf-00bd1f809c86b1f128c5574bca45b5b5','sha384-z8QM5nwBvKoi945ylfKAm3aNVtc+n4nfPtJFjorxuQEfHgaciYKQEKe8eC7sbIZJ')
    ]).then(()=>{governanceAssetsReady=true;paint();}).catch(()=>{
      if(ticket===transition)governanceAssetFailure=ticket; // An authorized child retains its own tabs.
    });
  }
  governanceCompact.addEventListener('change',()=>updateGovernanceRail(requested||current));
  function routeIntent(value){
    let target;try{target=new URL(value,location.origin);}catch(_){return {route:null,feature:''};}
    if(target.origin===location.origin&&!target.username&&!target.password&&!target.hash
      &&/^\/erp\/workspace(?:\.html)?$/.test(target.pathname)&&target.searchParams.size===1&&target.searchParams.has('view')){
      try{target=new URL(target.searchParams.get('view'),location.origin);}catch(_){return {route:null,feature:''};}
    }
    if(target.origin===location.origin && !target.username && !target.password
      && (/^\/erp\/officials_signature_admin(?:\.html)?\/?$/.test(target.pathname)
        || (/^erp\./.test(location.hostname) && /^\/officials_signature_admin(?:\.html)?\/?$/.test(target.pathname)))) {
      target=new URL('/erp/officials_admin?tab=signature',location.origin);
    }
    const tab=window.ErpWorkspaceFeatureTabs?.intent(target);
    if(tab)return {route:routes.route(tab.route),feature:'tab:'+tab.key};
    const booklet=target.origin===location.origin&&/^\/minutes\/meeting_workspace(?:\.html)?\/?$/.test(target.pathname)
      && !target.search && target.hash==='#assembly-booklet';
    if(booklet)target.hash='';
    return {route:routes.route(target.href),feature:booklet?'assembly-booklet':''};
  }
  const addressView=()=>routeIntent(new URLSearchParams(location.search).get('view')||'');
  function featureAddress(route,feature){
    const tab=feature?.startsWith('tab:')&&window.ErpWorkspaceFeatureTabs?.fromKey(feature.slice(4));
    return tab && window.ErpWorkspaceFeatureTabs.sameRoute(tab,route) ? window.ErpWorkspaceFeatureTabs.href(route,tab.key) : route;
  }
  function setFeature(entry,feature){
    clearTimeout(entry.featureWait);
    entry.feature=feature;entry.addressFeature=feature;entry.featureBusy=null;
    entry.featureStarted=Date.now();entry.featureWait=null;
  }
  const legalSetupLink = target => {
    const url=new URL(target,location.origin);
    return /\/admin_member(?:\.html)?\/?$/.test(url.pathname)&&url.searchParams.get('scope')==='site_admin'&&url.searchParams.get('sub')==='legal';
  };
  const home = target => {
    const next = new URL('/erp/', location.origin);
    if (target && target!=='/erp/') next.searchParams.set('next', routes.isDocumentBox?.(target) || routes.isSignatureBox?.(target)
      ? routes.address(target) : new URL(target, location.origin).href);
    location.replace(next.href);
  };
  function isQueryControl(node) {
    return node.type === 'search' || node.hasAttribute('data-erp-query-control')
      || !!node.closest('[data-erp-query-root], [role="search"], [data-coop-dialog]');
  }
  function isHiddenInDocument(node) {
    if (node.closest('dialog:not([open]), [hidden]')) return true;
    // Legacy overlays sometimes use .modal with their own visible CSS.
    if (node.closest('.modal:not(.show):is(.fade,[aria-hidden="true"])')) return true;
    const modal = node.closest('.modal:not(.show), .d-none, .hidden');
    return !!modal && (modal.style.display === 'none' || node.ownerDocument.defaultView.getComputedStyle(modal).display === 'none');
  }
  function visibleDraftField(node) {
    return node.isConnected && !isQueryControl(node) && !isHiddenInDocument(node) && node.getClientRects().length > 0;
  }
  const unknownFieldBaseline = Symbol('workspace field has no pre-input baseline');
  // Dynamic lists and modals replace controls repeatedly. Keep the baseline
  // while a node is reachable (including an editor that reattaches it), but
  // don't pin removed controls, their files or their old document in the shell.
  function draftFields() {
    if (typeof WeakRef !== 'function') return new Map();
    let values=new WeakMap();
    const refs=new Set();
    function* keys() {
      for (const ref of refs) {
        const node=ref.deref();
        if (node) yield node;
        else refs.delete(ref);
      }
    }
    let sweep=128;
    return {
      has:node=>values.has(node),
      get size(){return refs.size;},
      keys,
      set(node,original) {
        if (refs.size>=sweep) {
          for (const ref of refs) if (!ref.deref()) refs.delete(ref);
          sweep=Math.max(128,refs.size*2);
        }
        const ref=values.get(node)?.ref || new WeakRef(node);
        refs.add(ref);
        values.set(node,{original,ref});
      },
      delete(node) {
        refs.delete(values.get(node)?.ref);
        values.delete(node);
      },
      clear(){refs.clear();values=new WeakMap();},
      *[Symbol.iterator]() {for (const node of keys()) yield [node,values.get(node).original];}
    };
  }
  function changed(entry = activeEntry, unload = null) {
    if (!entry?.frame.contentWindow || !entry.route) return false;
    // A later error document cannot say whether its previous editor was dirty.
    if (entry.errorDocument) return !entry.initialFrameFailed || entry.openedDocument || !entry.frame.inert || entry.fields.size !== 0;
    try {
      const child = entry.frame.contentWindow;
      const event = new child.Event('beforeunload', {cancelable:true});
      child.dispatchEvent(event);
      if (event.defaultPrevented) {
        // A real navigation already runs the activated child's own guard.
        // The shell still protects generic fields and frames without activation.
        if (unload && child.navigator.userActivation?.hasBeenActive) unload.childGuard = true;
        return true;
      }
      // Whole-page opt-in replaces only generic DOM tracking, not a page's
      // independent native guards. Missing/failed contracts fall back safely.
      try {
        const declared = task(entry)?.hasUnsavedDraft?.();
        if (typeof declared === 'boolean') return declared;
      } catch (_) {}
      // Reuse the approval editor's saved snapshot instead of treating search/filter changes as edits.
      const approvalState = child.getApprovalWorkspaceComposerState?.();
      const draftStatus = approvalState ?? child.document.getElementById('approvalDraftStatusText')?.dataset.state;
      if (draftStatus === 'saving' || draftStatus === 'error') return true;
      if (draftStatus === 'dirty' && (approvalState === 'dirty' || child.hasMeaningfulApprovalDraftContentForReplacement?.())) return true;
      for (const [node, original] of entry.fields) {
        if (entry.frame.hidden) {
          if (!entry.parkedFields?.has(node) || !node.isConnected || isQueryControl(node) || isHiddenInDocument(node)) continue;
        } else if (!visibleDraftField(node)) continue;
        // The composer already compares its current payload with the last successful save.
        // Keep the generic guard for other open dialogs, not for a saved composer.
        if (draftStatus === 'saved' && node.closest('#draftForm')) continue;
        if (original === unknownFieldBaseline || fieldValue(node) !== original) return true;
      }
    } catch (_) {
      return !(entry.initialFrameFailed && !entry.openedDocument && entry.frame.inert && entry.fields.size === 0);
    }
    return false;
  }
  function fieldValue(node) {
    if(node.hasAttribute('data-number-group'))return String(node.value||'').replace(/,/g,'');
    if(node.isContentEditable && !node.textContent.trim() && !node.querySelector('img,video,audio,table,hr,iframe,svg,canvas'))return '';
    return node.type === 'checkbox' || node.type === 'radio' ? node.checked
      : node.type === 'file' ? JSON.stringify(Array.from(node.files||[]).map(f=>[f.name,f.size,f.type,f.lastModified])) : node.isContentEditable ? node.innerHTML : node.value;
  }
  // Called only by an editor's successful save or explicit discard. Never rebase other drafts.
  function checkpoint(root) {
    if (!root?.ownerDocument) return false;
    const entry = [...new Set([activeEntry,...retained.values()])]
      .find(item => item.frame.isConnected && item.frame.contentDocument === root.ownerDocument);
    if (!entry) return false;
    if(changed(entry))summaries.invalidate();
    for (const node of entry.fields.keys()) {
      if (node === root || root.contains(node)) {
        entry.fields.delete(node);
        entry.parkedFields?.delete(node);
        entry.fieldBaselines?.delete(node);
      }
    }
    // A focused field can emit a trusted change when it later blurs, even
    // after a saved or discarded value has already been rendered in place.
    const focused=root.ownerDocument.activeElement;
    if(focused && (focused===root || root.contains(focused))
      && focused.matches('input,textarea,select,[contenteditable="true"]') && !isQueryControl(focused)){
      entry.fieldBaselines?.set(focused,fieldValue(focused));
    }
    return true;
  }
  function activePrintState(entry = activeEntry) {
    return ready && !leaving && !scopeSuspended && !requested && entry === activeEntry && entry === printableEntry
      && entry.frame === frame && frame.isConnected && !frame.hidden && current === entry.route;
  }
  function canPrint(entry = activeEntry) {
    try {
      return activePrintState(entry) && routes.route(frame.contentWindow.location.href) === current;
    } catch (_) { return false; }
  }
  function setPrintLock(entry, locked) {
    try { entry.frame.contentDocument?.documentElement.toggleAttribute('data-erp-print-locked', locked); } catch (_) {}
  }
  function lockPrint() {
    printableEntry = null;
    document.documentElement.setAttribute('data-erp-print-locked', '');
    restorePrint();
    for (const entry of new Set([activeEntry,...retained.values()])) setPrintLock(entry,true);
  }
  function printTask(entry = activeEntry) {
    if (!canPrint(entry)) return;
    const adapter = task(entry);
    if (typeof adapter?.requestPrint === 'function') return adapter.requestPrint();
    entry.frame.contentWindow.print();
  }
  async function canLeave(next) {
    const slot=next&&retained.get(next);
    const canSwap=slot&&slot!==activeEntry&&slot.frame.isConnected&&
      task(activeEntry)?.ready===true&&typeof task(activeEntry)?.refresh==='function';
    return leaving || canSwap || canRetain(activeEntry) || !changed() || await window.CoopDialog.confirm('저장하지 않은 내용이 있습니다. 저장하지 않고 이동할까요?');
  }
  function eligible(entry) {
    if (!entry?.route||!entry.frame.isConnected) return false;
    return routes.route(entry.route) === entry.route;
  }
  function task(entry) { try { return entry.frame.contentWindow.ErpWorkspaceTask; } catch (_) { return null; } }
  function memberAlias(target) {
    // The child validates scope, all parameters and open editors. Other pages,
    // deep links, tenants and business identifiers are never canonicalized here.
    return [...new Set([activeEntry,...retained.values()])].find(entry => {
      try { const adapter=task(entry);return canRetain(entry) && (adapter?.canNavigateTaskRoute?.(target) === true || adapter?.canNavigateMemberRoute?.(target) === true); }
      catch (_) { return false; }
    });
  }
  function canRetain(entry) {
    const adapter = task(entry);
    if (!eligible(entry) || adapter?.ready !== true || typeof adapter.refresh !== 'function') return false;
    if (retained.has(entry.route) || retained.size < poolLimit()-1) return true;
    return [...retained.values()].some(item => item !== entry && !changed(item));
  }
  function removeEntry(entry) {
    if (!entry) return;
    if(entry===unfocusedHome)unfocusedHome=null;
    if(entry.route==='/erp/'&&entry.frame.isConnected)notifyLifecycle(entry,'erp:workspace-disposed');
    try { window.CoopDialog.cancelAll(entry.frame.contentWindow); } catch (_) {}
    if (retained.get(entry.route) === entry) retained.delete(entry.route);
    clearTimeout(entry.featureWait);
    entry.featureWait=entry.featureBusy=entry.resumeVerified=null;
    entry.firstAccess=entry.meetingGate=entry.parkedFields=null;
    entry.frame.hidden=true;entry.frame.inert=true;entry.frame.remove(); entry.fields.clear();
  }
  function purge() {
    menuIntent=null;
    ++sessionEpoch;accessLease=null;employeeKey=undefined;clearTimeout(expiryTimer);checkOnShow=false;summaries.reset();
    setScopeSuspended(false);
    accessPending?.controller?.abort();
    accessPending=null;refreshLeaseTask=null;clearPrefetch();
    revokeGovernanceRail();
    window.ErpBoardFlow?.sync(null);
    hideMeetingStatus();
    cancelLoading();
    lockPrint();
    window.CoopDialog.cancelAll();
    transition += 1;
    for (const entry of new Set([...retained.values(), activeEntry])) removeEntry(entry);
    retained.clear(); window.ErpWorkspace.detachDocument(); window.ErpWorkspace.clear();
  }
  function park() {
    lockPrint();
    window.ErpWorkspace.detachDocument();
    if (canRetain(activeEntry)) {
      while (!retained.has(activeEntry.route) && retained.size >= poolLimit()-1) {
        const victim = [...retained.values()].find(item => item !== activeEntry && !changed(item));
        if(!victim)break; // Existing drafts survive a viewport resize.
        removeEntry(victim);
      }
      retained.delete(activeEntry.route); retained.set(activeEntry.route, activeEntry);
      try { window.CoopDialog.cancelAll(activeEntry.frame.contentWindow); } catch (_) {}
      // The frame itself will soon have no layout. Preserve only fields that
      // were eligible while it still had a layout, not closed panels.
      if(!activeEntry.frame.hidden){
        try { activeEntry.parkedFields = new WeakSet([...activeEntry.fields.keys()].filter(visibleDraftField)); }
        catch (_) { activeEntry.parkedFields = new WeakSet(activeEntry.fields.keys()); }
        notifyLifecycle(activeEntry,'erp:workspace-deactivated');
      }
      activeEntry.frame.hidden = true;activeEntry.frame.inert=true; activeEntry.frame.removeAttribute('id');
    } else removeEntry(activeEntry);
  }
  poolCompact.addEventListener('change',()=>{
    for(const entry of retained.values()){
      if(retained.size<poolLimit())break;
      if (entry!==activeEntry&&!changed(entry))removeEntry(entry);
    }
  });
  function notifyLifecycle(entry,type) {
    try { const child=entry.frame.contentWindow;
      child.document.dispatchEvent(new child.CustomEvent(type)); }
    catch (_) {}
  }
  function activeLease() {
    return !scopeSuspended && !document.hidden && policy.fresh(accessLease,userId,accessCoop,sessionEpoch)
      && !accessLease.runtime.initial_setup?.active && !window.ExpoRuntimeBridge ? accessLease:null;
  }
  function killProtectedWorkspace(message) {
    purge();current='';requested='';ready=false;
    // No automatic reload loop if a protected read was refused.
    frame=document.createElement('iframe');frame.hidden=true;frame.inert=true;
    activeEntry={frame,route:'',fields:new Map()};
    status.hidden=true;error.querySelector('p').textContent=message;error.hidden=false;
  }
  function setScopeSuspended(value){
    scopeSuspended=value;
    document.documentElement.toggleAttribute('data-erp-phase2-checking',value);
    if(activeEntry?.frame.isConnected){
      if(value)activeEntry.frame.inert=true;
      else if(!requested&&current&&activeEntry===printableEntry)activeEntry.frame.inert=false;
    }
  }
  // A short UI lease never schedules a read. Only the actual login expiry
  // needs the SDK, and only if the user can see this workspace.
  let checkOnShow=false;
  // A document refusal isn't a workspace decision. Throttle only confirmed
  // document-level 403s, never a fresh 401 or a different session.
  let verifiedDenialEpoch=-1,verifiedDenialUntil=0;
  function recheckVisibleLease(background=false) {
    if(!ready||leaving||window.ExpoRuntimeBridge)return;
    if(!background)setScopeSuspended(true);
    checkOnShow=document.hidden;
    if(!checkOnShow)void refreshLease(background);
  }
  function armExpiry(expiresAt) {
    if(!Number.isFinite(expiresAt)||expiresAt<=0||window.ExpoRuntimeBridge)return;
    clearTimeout(expiryTimer);
    const epoch=sessionEpoch;
    expiryTimer=setTimeout(()=>{
      if(!ready||leaving||epoch!==sessionEpoch)return;
      if(Date.now()<expiresAt){armExpiry(expiresAt);return;}
      accessLease=null;summaries.invalidate();clearPrefetch();
      recheckVisibleLease(document.hidden && !scopeSuspended);
    },Math.min(Math.max(0,expiresAt-Date.now()+1),2147483647));
  }
  function commitLease(access) {
    if(!access||access.epoch!==sessionEpoch||access.id!==userId||access.runtime.coop_id!==accessCoop
      ||access.key!==accessKey)return false;
    if(access.employeeKnown){
      const row=access.employee;
      const key=row?JSON.stringify([row.id,row.emp_id,row.role,row.position,row.auth_level,row.resign_date,row.is_active]):null;
      if(employeeKey!==undefined&&key!==employeeKey){
        killProtectedWorkspace('직원 정보가 변경되었습니다. 다시 확인해 주세요.');return false;
      }
      employeeKey=key;
    }
    const recovered=ready&&(scopeSuspended||!policy.fresh(accessLease,userId,accessCoop,sessionEpoch));
    checkOnShow=false;accessLease=access;verifiedRuntime=access.runtime;
    armExpiry(access.expiresAt);
    if(scopeSuspended){
      setScopeSuspended(false);
      if(!requested||!meetingWaiting.hidden&&!meetingWaiting.hasAttribute('aria-busy')){status.hidden=true;error.hidden=true;}
      else if(activeEntry.resumeVerified){
        const resume=activeEntry.resumeVerified;
        activeEntry.resumeVerified=null;
        resume(access);
      }
      else if(activeEntry.deferredLoad){
        activeEntry.deferredLoad=false;
        frameLoaded(activeEntry);
      }
    }
    if(recovered){
      window.ErpWorkspace.refreshMenuContext?.();
      if(activeEntry.route==='/erp/'&&!activeEntry.frame.hidden)notifyLifecycle(activeEntry,'erp:workspace-scope-confirmed');
      else if(activeEntry.resumeQueue) resumeQueue(activeEntry);
    }
    return true;
  }
  function refreshLease(background=false) {
    if(refreshLeaseTask)return refreshLeaseTask;
    const epoch=sessionEpoch;
    const job=serverAccess().then(access=>{
      if(!ready||leaving||epoch!==sessionEpoch)return;
      if(!access||access.id!==userId||access.runtime.coop_id!==accessCoop||access.key!==accessKey) {
        killProtectedWorkspace('접근 권한이 변경되었습니다. 다시 확인해 주세요.');return;
      }
      if(commitLease(access)){
        window.ErpWorkspace.updateSetupRuntime?.(client,access.runtime);
        if(requested||current)updateGovernanceRail(requested||current);
        return access;
      }
    }).catch(cause=>{
      if(!ready||leaving||epoch!==sessionEpoch)return;
      if (ready&&epoch===sessionEpoch&&['ERP_LOGIN_REQUIRED','ERP_ACCESS_REVOKED'].includes(cause?.message))
        killProtectedWorkspace(cause.message==='ERP_LOGIN_REQUIRED'?'로그인 시간이 만료되었습니다. 다시 확인해 주세요.':'로그인 또는 접근 권한을 다시 확인해 주세요.');
      else if(background && !scopeSuspended && !menuIntent?.checking){
        // Keep the current document, but force a new check before navigation.
        accessLease=null;summaries.invalidate();clearPrefetch();
      }else {
        setScopeSuspended(true);
        status.hidden=true;error.querySelector('p').textContent='접속 권한을 다시 확인하지 못했습니다. 작성 중인 내용은 유지됩니다.';error.hidden=false;
      }
    }).finally(()=>{if(refreshLeaseTask===job)refreshLeaseTask=null;});
    refreshLeaseTask=job;return job;
  }
  // OS focus can land on the shell OR the focused task's window. Keep the
  // handler on each document, but share a single return marker and lease.
  // Other operators do not share this user's task channel. Ask only a
  // visible queue to re-read on a real return, after the access check.
  function resumeQueue(entry) {
    if(!entry||entry.route==='/erp/'||entry!==activeEntry||!ready||leaving||document.hidden||
       requested||entry.frame.hidden||entry.errorDocument||window.ExpoRuntimeBridge)return;
    entry.resumeQueue=true;
    if(!activeLease()||entry.resumeFrame)return;
    const doc=entry.frame.contentDocument;
    entry.resumeFrame=requestAnimationFrame(()=>{
      entry.resumeFrame=null;
      if(!entry.resumeQueue||!activeLease()||!ready||leaving||entry!==activeEntry||
         requested||entry.frame.hidden||entry.frame.contentDocument!==doc)return;
      // A child can receive visibilitychange after its parent.
      if(doc?.hidden){
        if(!waitingForQueue.has(doc)){
          waitingForQueue.add(doc);
          doc.addEventListener('visibilitychange',()=>{
            waitingForQueue.delete(doc);
            if(entry.resumeQueue&&entry.frame.contentDocument===doc)resumeQueue(entry);
          },{once:true});
        }
        return;
      }
      entry.resumeQueue=false;
      notifyLifecycle(entry,'erp:workspace-queue-return');
    });
  }
  const waitingForQueue=new WeakSet();
  let unfocusedHome=null;
  function workspaceBlur() {
    unfocusedHome=null;
    if(!ready||leaving||document.hidden||document.hasFocus()||!activeEntry||activeEntry.frame.hidden)return;
    unfocusedHome=activeEntry;
    if(activeEntry.route==='/erp/')notifyLifecycle(activeEntry,'erp:workspace-home-away');
  }
  function workspaceFocus() {
    const entry=unfocusedHome;unfocusedHome=null;
    if(!entry||entry!==activeEntry||!ready||leaving||scopeSuspended||document.hidden||entry.frame.hidden)return;
    if(entry.route!=='/erp/')resumeQueue(entry);
    if(!policy.fresh(accessLease,userId,accessCoop,sessionEpoch))recheckVisibleLease(true);
    else if(entry.route==='/erp/')notifyLifecycle(entry,'erp:workspace-home-return');
  }
  window.addEventListener('blur',workspaceBlur);
  window.addEventListener('focus',workspaceFocus);
  document.addEventListener('visibilitychange',()=>{
    unfocusedHome=null;
    if(document.hidden){
      clearPrefetch();
      if(ready&&activeEntry&&activeEntry.route!=='/erp/'&&!activeEntry.frame.hidden)activeEntry.resumeQueue=true;
    } else if(checkOnShow||(!scopeSuspended&&!policy.fresh(accessLease,userId,accessCoop,sessionEpoch)))recheckVisibleLease(!scopeSuspended);
    else if(activeEntry?.resumeQueue)resumeQueue(activeEntry);
  });
  window.addEventListener('pagehide',event=>{
    if(event.persisted&&ready&&!leaving&&!window.ExpoRuntimeBridge){
      menuIntent=null;
      setScopeSuspended(true);accessLease=null;summaries.invalidate();clearPrefetch();
    }
  });
  window.addEventListener('pageshow',event=>{
    if(event.persisted)recheckVisibleLease();
  });
  function leavePreviousSession(target) {
    if(!ready||leaving)return;
    const returnTo=requested||current||target;
    ready=false; leaving=true; purge(); home(returnTo);
  }
  const checkOwner=window.CoopSessionOwner?.watch(
    ()=>ready&&!leaving&&!window.ExpoRuntimeBridge?userId:null,()=>leavePreviousSession()
  );
  function entryForDocument(child,doc,visibleOnly=false) {
    if(!ready||leaving||!child||!doc)return null;
    for(const entry of new Set([activeEntry,...retained.values()])){
      try {
        if ((!visibleOnly||entry===activeEntry&&!entry.frame.hidden) && entry.frame.isConnected && !entry.errorDocument
          && entry.frame.contentWindow===child && entry.frame.contentDocument===doc
          && entry.route===routes.route(child.location.href))return entry;
      } catch (_) {}
    }
    return null;
  }
  async function beginScopeExit(child,doc){
    const entry=entryForDocument(child,doc,true),trip=transition;
    if(entry?.route!=='/erp/')return null;
    if([activeEntry,...retained.values()].some(item=>changed(item))
       &&!await window.CoopDialog.confirm('저장하지 않은 내용이 있습니다. 저장하지 않고 조합을 이동할까요?'))return null;
    return trip===transition&&entry===entryForDocument(child,doc,true)?Object.freeze({trip}):null;
  }
  function finishScopeExit(child,doc,exit,value){
    if(exit?.trip!==transition||entryForDocument(child,doc,true)?.route!=='/erp/')return false;
    let target;try{target=new URL(value);}catch(_){return false;}
    if(target.protocol!=='https:'||target.username||target.password||target.pathname!=='/erp/'||target.search||target.hash)return false;
    ready=false;leaving=true;purge();
    window.location.replace(target.href);
    return true;
  }
  function readWorkspaceContext(child,doc,actor,coop) {
    const entry=entryForDocument(child,doc,true), access=activeLease();
    if(!entry||!access||!actor||actor!==access.id||coop&&coop!==accessCoop)return null;
    // Meeting approvals use the same verified identity as the inbox. The meeting
    // and document still have their own scoped server reads, never cached here.
    const screen=policy.fastRoute(entry.route,location.origin);
    // A deep link still performs its own runtime and permissions checks. Offer
    // only the first employee lookup, once, to the exact document just started.
    if(!screen && coop===undefined && ['admin_member','approval','accounting','admin_employee'].includes(reusableStartupPage(entry.route))){
      const grant=initialWorkspaceGrant(child,doc), employee=access.employee;
      const age=Date.now()-access.checkedAt;
      if(!grant || grant.doc!==doc || grant.employeeRead || grant.access!==access || access.key!==accessKey
          || !(age>=0 && age<=8000) || employee?.auth_user_id!==actor || employee.coop_id!==accessCoop
          || employee.is_active!==true || (employee.resign_date
            && employee.resign_date<new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())))return null;
      grant.employeeRead=true;
      return {employee:structuredClone(employee)};
    }
    if(!screen && (window.ExpoRuntimeBridge || window.ErpBoardFlow?.parse(entry.route)?.stage!=='approval'
       || !access.employee || access.employee.is_active===false || (access.employee.resign_date
          && access.employee.resign_date<new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date()))))return null;
    try { if(child.performance.getEntriesByType('navigation')[0]?.type==='reload')return null; }catch(_){return null;}
    const employee=screen==='mypage'||!access.employee ? null:access.employee;
    return structuredClone({runtime:access.runtime,employee,revision:sessionEpoch,actorId:userId,coopId:accessCoop});
  }
  function readHomeMenuLease(child,doc,actor,coop) {
    const entry=entryForDocument(child,doc,true);
    if(entry?.route!=='/erp/'||actor!==userId||coop!==accessCoop||scopeSuspended||document.hidden)return null;
    if(window.ExpoRuntimeBridge)return {revision:sessionEpoch,share:false};
    if(!policy.fresh(accessLease,userId,accessCoop,sessionEpoch))return null;
    // Do not share setup-overlay data; keep the verified independent read path.
    return {revision:sessionEpoch,share:!accessLease.runtime.initial_setup?.active};
  }
  function notifyHomeMenuOrder(coop,order) {
    if(!ready||leaving||!userId||coop!==accessCoop||!Array.isArray(order))return false;
    for (const entry of new Set([activeEntry,...retained.values()])) {
      if(entry?.route!=='/erp/')continue;
      try {
        const child=entry.frame.contentWindow,doc=entry.frame.contentDocument;
        if(entryForDocument(child,doc)!==entry)continue;
        doc.dispatchEvent(new child.CustomEvent('erp:workspace-menu-order',{
          detail:{actor:userId,coopId:coop,order:order.slice()}
        }));
      } catch (_) {}
    }
    return true;
  }
  function syncHomeMenuOrder(child,doc,actor,coop,order) {
    if(entryForDocument(child,doc)?.route!=='/erp/'||actor!==userId||coop!==accessCoop
       || scopeSuspended || !Array.isArray(order))return false;
    return window.ErpWorkspace.syncOrder(order,coop)&&notifyHomeMenuOrder(coop,order);
  }
  // A different tenant or changed task entitlements are evidence to recheck
  // the existing workspace lease, not a permission decision by the child.
  function checkHomeScope(child,doc) {
    if(!ready||leaving||scopeSuspended||window.ExpoRuntimeBridge||
       entryForDocument(child,doc,true)?.route!=='/erp/')return;
    summaries.invalidate();
    if(document.hidden){checkOnShow=true;return;}
    return refreshLease(true);
  }
  // Scope the hint to the signed-in workspace, not a document, person, or amount.
  function notifyTaskChange(child,doc,kind) {
    if(!userId||!accessCoop||!entryForDocument(child,doc)||scopeSuspended||
       !['approval','signature','insurance','festival','tax'].includes(kind))return false;
    summaries.invalidate();
    const name='erp.work.tasks:'+JSON.stringify([userId,accessCoop]);
    try{
      const bus=new BroadcastChannel(name);
      bus.postMessage(kind);
      bus.close();
    }catch(_){window.dispatchEvent(new CustomEvent(name,{detail:kind}));}
    return true;
  }
  function permitsSummary(child,doc,screen) {
    const entry=entryForDocument(child,doc,true);
    return !!entry && !!activeLease()&&policy.fastRoute(entry.route,location.origin)===screen;
  }
  const workspaceSummary=(child,doc,screen)=>permitsSummary(child,doc,screen)?summaries.get(screen):null;
  const beginWorkspaceSummary=(child,doc,screen)=>permitsSummary(child,doc,screen)?summaries.begin(screen):null;
  const writeWorkspaceSummary=(child,doc,ticket,value)=>permitsSummary(child,doc,ticket?.screen)&&summaries.write(ticket,value);
  function transportUrl(value) {try{return new URL(value);}catch(_){return null;}}
  function bindWorkspaceTransport(child,doc) {
    return entryForDocument(child,doc) ? Object.freeze({epoch:sessionEpoch}) : null;
  }
  function finishWorkspaceTransport(child,doc,gate,value,method,statusCode) {
    if(gate?.epoch!==sessionEpoch||!entryForDocument(child,doc))return;
    const kind=policy.classifyTransport(transportUrl(value),method,statusCode);
    if(kind==='write')summaries.invalidate();
    if(kind!=='denied')return;
    if(statusCode===403 && verifiedDenialEpoch===sessionEpoch && Date.now()<verifiedDenialUntil)return;
    if(document.hidden){checkOnShow=true;return;}
    void refreshLease(true).then(access=>{
      if(!access || access.epoch!==sessionEpoch || access!==accessLease || !ready || leaving)return;
      verifiedDenialEpoch=access.epoch;
      verifiedDenialUntil=Date.now()+5000;
    });
  }
  function clearPrefetch() {
    clearTimeout(prefetchTimer);prefetchAnchor=null;attemptedPrefetch.clear();
    for(const node of prefetchLinks)node.remove();
    prefetchLinks.clear();
  }
  function schedulePrefetch(event) {
    const anchor=event.target.closest?.('a.erp-workspace-link[data-menu-id]');
    const connection=navigator.connection;
    if(!anchor||!activeLease()||connection?.saveData||/^(slow-)?2g$/.test(connection?.effectiveType||'')
      ||!anchor.isConnected||anchor.closest('[hidden],[inert]')||!anchor.getClientRects().length)return;
    const path=policy.prefetchUrl(anchor.href,location.origin);
    if(!path||attemptedPrefetch.has(path)||attemptedPrefetch.size>=8)return;
    const route=routes.route(path);
    if(route===current||route===requested||retained.has(route))return;
    clearTimeout(prefetchTimer);prefetchAnchor=anchor;
    prefetchTimer=setTimeout(()=>{
      if(prefetchAnchor!==anchor||!anchor.isConnected||!anchor.getClientRects().length||!activeLease()
        ||navigator.connection?.saveData||attemptedPrefetch.has(path)||anchor.closest('[hidden],[inert]'))return;
      attemptedPrefetch.add(path);
      const link=document.createElement('link');link.rel='prefetch';link.as='document';link.href=path;link.referrerPolicy='same-origin';
      prefetchLinks.add(link);document.head.append(link);
    },100);
  }
  function cancelHover(event){
    if(prefetchAnchor?.contains(event.target)&&!prefetchAnchor.contains(event.relatedTarget)){
      clearTimeout(prefetchTimer);prefetchAnchor=null;
    }
  }
  document.addEventListener('pointerenter',schedulePrefetch,true);
  document.addEventListener('focusin',schedulePrefetch);
  document.addEventListener('pointerleave',cancelHover,true);
  document.addEventListener('focusout',cancelHover);
  function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));
    return value;
  }
  function runtimeKey(runtime) {
    const value={...runtime,effective_permissions:runtime.effective_permissions.slice().sort()};
    // Public presentation changes do not revoke an ERP workspace. Preserve
    // every unknown flag and all access-bearing features (including referrals).
    delete value.coop_name;
    if (runtime.platform_features && typeof runtime.platform_features==='object' && !Array.isArray(runtime.platform_features)) {
      const features={...runtime.platform_features};
      for (const key of ['portal_login_providers','compact_public_plant_layout','about_default_layout','hero_join_to_capital','signup_office_help'])
        delete features[key];
      if (Object.keys(features).length) value.platform_features=features;
      else delete value.platform_features;
    }
    // Only the expiring setup overlay is independent of base business authority.
    // Real identity, coop, modules, employee blocks and base permission changes still purge.
    if (Array.isArray(runtime.base_effective_permissions)) {
      value.effective_permissions=runtime.base_effective_permissions.slice().sort();
      delete value.initial_setup; delete value.base_effective_permissions;
      if (runtime.runtime_profile==='site_member' && runtime.module_access) {
        value.module_access={...runtime.module_access,site_admin:runtime.base_effective_permissions.includes('site.admin')};
      }
    }
    return JSON.stringify(stable(value));
  }
  function initialOverlayAllows(entry,runtime) {
    const target=new URL(entry.route,location.origin),leaf=target.pathname.replace(/\.html$/,'').split('/').pop();
    if ((runtime?.sector||'energy')!=='energy' && (['coop_power_plants','power_monitor_admin','power_monitor','sun_income_village','village_energy_monthly'].includes(leaf) ||
      (leaf==='quiz_admin'&&runtime?.modules?.quiz_admin!==true))) return false;
    if (!Array.isArray(runtime?.base_effective_permissions)) return true;
    const scoped=leaf==='admin_member' && target.searchParams.get('scope')==='member_admin';
    if (scoped) return true; // This page never derives member rights from the setup overlay.
    const usesSite=['admin_member','quiz_admin','proposal_builder','governance','admin_minutes','meeting_workspace'].includes(leaf);
    if (!usesSite) return true;
    const ordinary=runtime.base_effective_permissions;
    const rights=leaf==='governance'||leaf==='admin_minutes'||leaf==='meeting_workspace'
      ? ['site.admin','member.admin','minutes.manage','documents.manage','signature.manage']
      : leaf==='admin_member' && target.searchParams.get('scope')==='documents_admin'
        ? ['site.admin','member.admin','documents.manage'] : ['site.admin','member.admin'];
    if (rights.some(k=>ordinary.includes(k))) return true;
    return runtime.initial_setup?.active===true && runtime.initial_setup?.areas?.site===true
      && runtime.effective_permissions.includes('site.admin');
  }
  function checkedSession(result) {
    const error=result?.error;
    if(error){
      if(error.name==='AuthSessionMissingError'||[401,403].includes(error.status)||
        ['session_not_found','session_expired','refresh_token_not_found','refresh_token_already_used','bad_jwt'].includes(error.code))
        throw new Error('ERP_LOGIN_REQUIRED');
      throw new Error('ERP_ACCESS_UNAVAILABLE');
    }
    const session=result?.data?.session;
    if(!session?.user?.id)throw new Error('ERP_LOGIN_REQUIRED');
    if(ready&&userId&&session.user.id!==userId)throw new Error('ERP_LOGIN_REQUIRED');
    return session;
  }
  async function currentLogin(source,stillCurrent) {
    // getSession uses the SDK's own refresh lock and adopts a renewal from
    // another tab. Do not rotate again if the SDK already returned a new login.
    const read=async fn=>{
      const response=await fn().catch(error=>({error}));
      if(!stillCurrent())throw new Error('ERP_ACCESS_OBSOLETE');
      return checkedSession(response);
    };
    let session=await read(()=>source.auth.getSession());
    if(Number(session.expires_at)*1000<=Date.now()){
      session=await read(()=>source.auth.refreshSession());
    }
    if(!(Number(session.expires_at)*1000>Date.now()))throw new Error('ERP_ACCESS_UNAVAILABLE');
    return session;
  }
  async function serverAccess(isolated = false) {
    const source = client;
    if (!isolated && accessPending?.client === source) return accessPending.promise;
    const controller = new AbortController();
    const epoch=sessionEpoch;
    let deadline;
    const work = Promise.resolve().then(async () => {
      const query = request => request.abortSignal ? request.abortSignal(controller.signal) : request;
      const stillCurrent=()=>!controller.signal.aborted&&epoch===sessionEpoch&&source===client;
      const left=window.ExpoRuntimeBridge?null:await currentLogin(source,stillCurrent);
      if(controller.signal.aborted||epoch!==sessionEpoch||source!==client)throw new Error('ERP_ACCESS_OBSOLETE');
      const request = source.rpc('get_my_erp_runtime');
      const [identity, access, employeeRead] = await Promise.all([source.auth.getUser(), query(request),
        Promise.resolve(query(source.rpc('erp_get_bound_login_employee'))).catch(()=>null)]);
      if(!stillCurrent())throw new Error('ERP_ACCESS_OBSOLETE');
      if (identity.error?.name==='AuthSessionMissingError'||identity.error?.code==='session_not_found'||[401,403].includes(identity.error?.status))
        throw new Error('ERP_LOGIN_REQUIRED');
      if(access.status===401 || access.error?.status===401)throw new Error('ERP_LOGIN_REQUIRED');
      if(access.error?.code==='42501'||access.status===403||access.error?.status===403)throw new Error('ERP_ACCESS_REVOKED');
      if (identity.error || access.error) throw new Error('ERP_ACCESS_UNAVAILABLE');
      if(ready && employeeKey!==undefined && (!employeeRead || employeeRead.error)){
        if([401,403].includes(employeeRead?.status)||employeeRead?.error?.code==='42501')
          throw new Error('ERP_ACCESS_REVOKED');
        throw new Error('ERP_ACCESS_UNAVAILABLE');
      }
      const id = identity.data?.user?.id, runtime = access.data;
      if (!id || !runtime?.coop_id || runtime.is_active === false || !Array.isArray(runtime.effective_permissions)) return null;
      const after=left?await source.auth.getSession().catch(error=>({error})):null;
      if(!stillCurrent())throw new Error('ERP_ACCESS_OBSOLETE');
      const local=left?checkedSession(after):null;
      if(left&&(left.user.id!==id||local.user.id!==id))throw new Error('ERP_LOGIN_REQUIRED');
      const expiresAt=local?Number(local.expires_at)*1000:0;
      if(local&&(!Number.isFinite(expiresAt)||expiresAt<=Date.now()))throw new Error('ERP_ACCESS_UNAVAILABLE');
      const row=employeeRead?.error?null:employeeRead?.data;
      // Only shell startup fields. The mypage's own contact/bank/profile read stays separate.
      const employee=row?.coop_id===runtime.coop_id&&row.emp_id&&(row.auth_user_id===id||!row.auth_user_id)
        ? Object.fromEntries(['id','coop_id','emp_id','emp_name','auth_user_id','role','position','auth_level','member_id','department','hire_date','resign_date','is_active']
          .filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]])) : null;
      return {id,runtime,key:runtimeKey(runtime),checkedAt:Date.now(),epoch,expiresAt,employee,employeeKnown:!!employeeRead&&!employeeRead.error};
    });
    const job = {client:source,controller,promise:null};
    job.promise = Promise.race([work, new Promise((_, reject) => {
      deadline = setTimeout(() => { reject(new Error('ERP_ACCESS_TIMEOUT')); controller.abort(); }, 15000);
    })]).finally(() => { clearTimeout(deadline); if (accessPending === job) accessPending = null; });
    if (!isolated) accessPending = job;
    return job.promise; // Late getUser results cannot settle a timed-out attempt or unlock a task.
  }
  function cancelLoading() {
    clearTimeout(slowTimer); clearTimeout(timer); clearTimeout(probeTimer);
    gateAbort?.abort();gateAbort=null;
  }
  function preparedFrame(entry, ticket) {
    if (ticket !== transition || entry !== activeEntry || !ready || leaving
      || requested !== entry.route || !entry.frame.isConnected || entry.frame.hidden) return false;
    try {
      const doc = entry.frame.contentDocument;
      // Ignore the initial empty browsing context and foreign/redirecting documents.
      // Task registration is performed after that page's normal authorization/bootstrap.
      if (!doc?.body || routes.route(entry.frame.contentWindow.location.href) !== entry.route) return false;
      const adapter = task(entry);
      if (doc.readyState !== 'complete'
        && !(doc.readyState === 'interactive' && adapter?.ready === true && typeof adapter.refresh === 'function')) return false;
      frameLoaded(entry);
      return requested === '' && current === entry.route && error.hidden;
    } catch (_) { return false; }
  }
  function watchFrame(entry, ticket) {
    clearTimeout(probeTimer);
    const inspect = () => {
      if (ticket !== transition || entry !== activeEntry || !requested || !ready || leaving) return;
      if (!preparedFrame(entry, ticket) && error.hidden) probeTimer = setTimeout(inspect, 250);
    };
    probeTimer = setTimeout(inspect, 250);
  }
  function notifyTaskReady(child, doc) {
    const entry = activeEntry, ticket = transition;
    try {
      if(!requested&&entry.feature?.startsWith('tab:')&&entry.frame.contentWindow===child
         &&entry.frame.contentDocument===doc&&activePrintState(entry)&&task(entry)?.ready===true){
        deliverFeature(entry);return true;
      }
      if (!ready || leaving || !requested || entry.frame.hidden || !entry.frame.isConnected
        || entry.frame.contentWindow !== child || entry.frame.contentDocument !== doc
        || !doc.body || routes.route(child.location.href) !== requested
        || task(entry)?.ready !== true || typeof task(entry).refresh !== 'function') return false;
      if (doc.readyState === 'loading') {
        if (!pendingReadyDocuments.has(doc)) {
          pendingReadyDocuments.add(doc);
          doc.addEventListener('DOMContentLoaded', () => {
            if (ticket === transition) notifyTaskReady(child, doc);
          }, {once:true});
        }
        return false;
      }
      return preparedFrame(entry,ticket);
    } catch (_) { return false; }
  }
  function hideMeetingStatus(){
    meetingRecheck='';window.ErpBoardFlow?.setRecheck();
    meetingWaiting.hidden=true;meetingWaiting.removeAttribute('aria-busy');
  }
  function showMeetingStatus(target,label,message){
    meetingRecheck=target;window.ErpBoardFlow?.setRecheck(target);
    meetingStatusLabel.textContent=label;meetingStatusText.textContent=message;
    meetingWaiting.removeAttribute('aria-busy');meetingWaiting.hidden=false;
    if(!scopeSuspended){status.hidden=true;error.hidden=true;}
  }
  const stageRailVisible=()=>document.getElementById('erpBoardFlowRail')?.hidden===false;
  function meetingStatusTitle(route,row){
    if(row.status==='CANCELLED')return '회의 무산';
    if(route.stage==='notice')return window.ErpBoardFlow.approved(row.approvalStatus)?'소집 공문 미연결':'결재 대기';
    if(route.stage==='meeting')return '회의 결과 기록 전';
    return row.minuteId?'서명·마감 전':'의사록 저장 전';
  }
  function meetingStatusError(target){
    showMeetingStatus(target,'조회 실패','회의 진행 정보를 불러오지 못했어요. 위 단계 탭을 다시 눌러 주세요.');
  }
  function loading(keepMeetingStatus=false) {
    const text = error.querySelector('p');
    if (text) text.textContent = '화면을 불러오지 못했습니다.';
    error.hidden = true;
    if(keepMeetingStatus){
      meetingRecheck='';window.ErpBoardFlow?.setRecheck();
      meetingWaiting.setAttribute('aria-busy','true');meetingStatusLabel.textContent='확인 중';
      status.hidden=true;
    }else hideMeetingStatus();
    cancelLoading();
    if(!keepMeetingStatus)slowTimer = setTimeout(() => { status.textContent = '화면을 불러오고 있습니다…'; status.hidden = false; }, 300);
    timer = setTimeout(() => {
      clearTimeout(probeTimer);
      if (preparedFrame(activeEntry, transition)) return;
      const gatePending=!!gateAbort;
      gateAbort?.abort();gateAbort=null;
      if(gatePending&&stageRailVisible()){meetingStatusError(requested);return;}
      hideMeetingStatus();
      noteInitialFrameFailure(activeEntry);
      status.hidden = true; error.hidden = false;
    }, 25000);
  }
  function load(target, force = false, feature = '', firstAccess = null, keepMeetingStatus=false, freshNavigation=false) {
    menuIntent=null;
    const previous = activeEntry;
    // A retry of the visible prepared task must not manufacture a second context.
    const cached = force ? null : target === activeEntry.route && canRetain(activeEntry)
      ? activeEntry : retained.get(target) || memberAlias(target);
    if (force && retained.has(target) && !changed(retained.get(target))) removeEntry(retained.get(target));
    if(cached&&cached!==activeEntry&&retained.get(cached.route)===cached)retained.delete(cached.route);
    park(); requested = target;
    window.ErpBoardFlow?.begin(target,accessCoop);
    loading(keepMeetingStatus);
    const ticket = ++transition;
    updateGovernanceRail(target,true);
    if (cached?.frame.isConnected) {
      if(retained.get(cached.route)===cached)retained.delete(cached.route);
      activeEntry = cached; setFeature(activeEntry,feature); frame = cached.frame; frame.id = 'erpWorkspaceFrame';
      const warm=cached.route===target&&policy.fastRoute(target,location.origin)&&typeof task(cached)?.authorizeAccess==='function'
        ? activeLease():null;
      // Deep links, expired leases and older adapters keep the full server gate.
      cached.resumeVerified=null;
      const reopen=async verified=>{
        const epoch=sessionEpoch;
        const interrupted=()=>{
          if(ticket!==transition||activeEntry!==cached||!ready||leaving)return true;
          if(scopeSuspended){cached.resumeVerified=reopen;return true;}
          if(epoch!==sessionEpoch){void reopen(activeLease());return true;}
          return false;
        };
        try {
          const access = verified || await serverAccess();
          if (interrupted()) return;
          if (!access || access.id !== userId) { purge(); ready=false; leaving=true; home(target); return; }
          if(access.runtime.coop_id!==accessCoop){killProtectedWorkspace('접속한 조합을 다시 확인해 주세요.');return;}
          const retainedAdapter=task(cached);
          if (access.key===accessKey && typeof retainedAdapter?.authorizeAccess==='function'
              && retainedAdapter.authorizeAccess({runtime:access.runtime,actorId:access.id})!==true) {
            if(!window.ExpoRuntimeBridge){killProtectedWorkspace('현재 권한으로 이 화면을 열 수 없습니다.');return;}
            // The demo preserves its existing held-draft policy.
            window.ErpBoardFlow?.sync(null);
            revokeGovernanceRail();
            cancelLoading();status.textContent='현재 권한으로 이 화면을 열 수 없습니다. 작성 내용은 보존됩니다.';
            status.hidden=false;error.hidden=false;return;
          }
          if (access.key !== accessKey) {
            const demo=window.ExpoRuntimeBridge?.status();
            if (demo?.verified && !demo.stopped && demo.workspace===window.ExpoImmutableWorkspace && access.runtime.coop_id===accessCoop) {
              // Only this authenticated visitor's exact DOM/File survives a
              // demo permission change. Every return still runs its fresh task
              // authority check before the held frame becomes visible.
              accessKey=access.key;
              revokeGovernanceRail();
              window.ErpWorkspace.clear();await window.ErpWorkspace.connect(client,access.runtime,access.id,access.employee?.role);
              if(ticket!==transition||!ready)return;
            } else {
              killProtectedWorkspace('접근 권한이 변경되었습니다. 다시 확인해 주세요.');return;
            }
          }
          if(access!==accessLease&&!commitLease(access))return;
          window.ErpWorkspace.updateSetupRuntime?.(client, access.runtime);
          if (!initialOverlayAllows(cached,access.runtime)) {
            // Keep this owner's held draft locked; other unchanged-authority tasks survive.
            window.ErpBoardFlow?.sync(null);
            revokeGovernanceRail();
            cancelLoading(); // A definitive denial must not be overwritten by obsolete loading timers.
            status.textContent='초기 설정 권한이 종료되어 화면을 열 수 없습니다. 작성 내용은 보존됩니다.';
            status.hidden=false; error.hidden=false; return;
          }
          confirmGovernanceRail(target,access,ticket);
          const adapter=task(cached);
          const context={runtime:access.runtime,actorId:access.id,dirty:changed(cached),routeChanged:cached.route!==target};
          const canRevealBeforeRead=typeof adapter.authorizeAccess==='function';
          if (canRevealBeforeRead) {
            if (adapter.authorizeAccess(context)!==true) throw new Error('ERP_TASK_ACCESS_DENIED');
            if(adapter.verifyRetainedAccess&&await adapter.verifyRetainedAccess(context)!==true)throw new Error('ERP_TASK_ACCESS_DENIED');
          } else await adapter.refresh(context);
          if (interrupted()) return;
          if (cached.route !== target && task(cached)?.navigateTaskRoute?.(target) !== true && task(cached)?.navigateMemberRoute?.(target) !== true) {
            cancelLoading();status.textContent='작성 중인 화면을 보존했습니다. 창을 닫은 뒤 메뉴를 다시 선택해 주세요.';
            status.hidden=false;error.hidden=false;return;
          }
          frame.hidden=false;
          if (!syncFrame()) return;
          attachDocument(frame.contentDocument,cached);
          frame.inert=false;
          if(cached.route==='/erp/')window.ErpWorkspace.refreshMenuContext?.(true);
          cached.resumeQueue=false;
          notifyLifecycle(cached,'erp:workspace-activated');
          if (canRevealBeforeRead&&(cached.route==='/erp/'||!warm||cached.refreshAt==null||Date.now()-cached.refreshAt>5000)) {
            cached.refreshAt=Date.now();
            void Promise.resolve().then(()=>{
              if(ticket===transition && activeEntry===cached && !cached.frame.hidden) return adapter.refresh(context);
            }).catch(cause=>{
              if(ticket===transition&&cause?.message==='ERP_TASK_ACCESS_DENIED')
                killProtectedWorkspace('접근 권한을 다시 확인해 주세요.');
            });
          } else if(canRevealBeforeRead&&!context.routeChanged)resumeQueue(cached);
        } catch (failure) {
          if (interrupted()) return;
          if (['ERP_TASK_ACCESS_DENIED','ERP_ACCESS_REVOKED','ERP_LOGIN_REQUIRED'].includes(failure?.message)) {
            const demo=window.ExpoRuntimeBridge?.status();
            if(demo?.verified&&!demo.stopped&&demo.workspace===window.ExpoImmutableWorkspace){
              window.ErpBoardFlow?.sync(null);
              revokeGovernanceRail();
              cancelLoading();status.textContent='현재 권한으로 이 화면을 열 수 없습니다. 작성 내용은 보존됩니다.';status.hidden=false;error.hidden=false;return;
            }
            purge(); ready=false; leaving=true; home(target); return;
          }
          cancelLoading(); status.hidden=true; error.hidden=false;
        }
      };
      void reopen(warm);
      return;
    }
    const startupPage = reusableStartupPage(target);
    if (!firstAccess && startupPage && !mountedStartupPages.has(startupPage) && freshNavigation && !force && !activeLease()) {
      // Overlap a fresh parent authority check with iframe navigation, not with a second child runtime read.
      firstAccess = serverAccess(true).catch(() => null);
    }
    if(governancePage(target)){
      // Reuse the startup/child authority read when present. The rail does not
      // consume the child's one-time grant or inherit any child-supplied rights.
      const access=firstAccess||activeLease()||serverAccess().catch(()=>null);
      void Promise.resolve(access).then(answer=>confirmGovernanceRail(target,answer,ticket));
    }
    const flow=window.ErpBoardFlow, meeting=flow?.parse(target);
    if(!flow?.gated(meeting)){mount(target,feature,previous,ticket,firstAccess);return;}
    // A waiting stage does not require the document manager or any of its assets.
    // The existing scoped state RPC covers this read; it grants no edit/write authority.
    const pending={frame:document.createElement('iframe'),route:'',fields:new Map()};
    frame=pending.frame;activeEntry=pending;setFeature(pending,feature);
    const signal=(gateAbort=new AbortController()).signal,actor=userId,coop=accessCoop;
    const same=()=>ticket===transition&&ready&&!leaving&&!signal.aborted&&activeEntry===pending&&userId===actor&&accessCoop===coop;
    void flow.read(client,coop,meeting,signal).then(row=>{
      if(!same())return;
      const reason=flow.waitReason(meeting,row);
      flow.show(meeting,row);
      if(!reason){hideMeetingStatus();mount(target,feature,previous,ticket,firstAccess,{row,actor,checkedAt:Date.now()});return;}
      cancelLoading();showMeetingStatus(target,meetingStatusTitle(meeting,row),reason);
    }).catch(cause=>{
      if(!same())return;
      cancelLoading();status.hidden=true;
      if(cause?.code==='42501')flow.sync(null);
      if(stageRailVisible()){meetingStatusError(target);return;}
      hideMeetingStatus();
      error.querySelector('p').textContent='회의 진행 정보를 불러오지 못했어요. 다시 확인해 주세요.';
      error.hidden=false;
    });
  }
  function recheckMeetingStage(value){
    if(!ready||leaving||!requested||meetingRecheck!==requested||value!==requested||meetingWaiting.hidden)return false;
    load(requested,false,activeEntry.addressFeature||'',null,true);
    return true;
  }
  function mount(target,feature,previous,ticket,firstAccess,meetingGate=null){
    // Only replace the task browsing context after its own unsaved guard has been checked.
    // Removing the old context avoids a second native prompt and nested history entry;
    // the outer sidebar, focus, scroll and layout are untouched.
    const nextFrame = document.createElement('iframe');
    const taskUrl = new URL(target, location.origin);
    // Cloudflare Pages redirects *.html to extensionless paths. Go directly to the same resource.
    // Query/hash and the allowlisted route remain unchanged; no task or permission data is cached.
    taskUrl.pathname = taskUrl.pathname.replace(/\.html$/, '');
    nextFrame.id = 'erpWorkspaceFrame'; nextFrame.className='erp-workspace-task';
    nextFrame.title = previous.frame.title; nextFrame.loading = 'eager'; nextFrame.inert = true;
    activeEntry={frame:nextFrame,route:target,fields:new Map()};
    setFeature(activeEntry,feature);
    const entry=activeEntry;
    if(meetingGate)entry.meetingGate={...meetingGate,ticket};
    const startupPage = reusableStartupPage(target);
    if (startupPage) {
      if (firstAccess && !mountedStartupPages.has(startupPage)) entry.firstAccess={access:firstAccess,ticket,doc:null};
      mountedStartupPages.add(startupPage);
    }
    nextFrame.addEventListener('load',()=>frameLoaded(entry));
    // Mount with the allowed destination already set, without an intermediate
    // about:blank load event. Register the listener before the context is mounted.
    frame=nextFrame;
    nextFrame.src = taskUrl.href;
    document.getElementById('erpWorkspaceContent').append(nextFrame);
    watchFrame(entry,ticket);
  }
  // A failed read may be retried, not an action. Re-enter the normal leave/draft
  // guard only on the same task and only for the last selected destination.
  async function checkMenuIntent(intent) {
    if(intent.checking)return;
    intent.checking=true;
    const slow=setTimeout(()=>{
      if(menuIntent===intent&&error.hidden&&status.hidden){
        status.textContent='화면을 불러오고 있습니다…';status.hidden=false;intent.progress=true;
      }
    },800);
    let access;
    try { access=await refreshLease(); }
    finally {
      clearTimeout(slow);intent.checking=false;
      if(menuIntent===intent&&intent.progress){status.hidden=true;intent.progress=false;}
    }
    if(menuIntent!==intent)return;
    if(!ready||leaving||intent.entry!==activeEntry||intent.ticket!==transition||intent.epoch!==sessionEpoch){
      menuIntent=null;return;
    }
    if(!access&&scopeSuspended)return;
    menuIntent=null;
    if(access&&access===accessLease&&!scopeSuspended)navigateChecked(...intent.destination,access);
  }
  function navigate(value, replaceEntry = false) {
    let target;
    try { target = new URL(value, location.origin); } catch (_) { return false; }
    if (target.origin !== location.origin) return false;
    const {route:next,feature} = routeIntent(target.href);
    const isHome = /^\/erp\/?$|^\/erp\/index(?:\.html)?\/?$/.test(target.pathname);
    if (!next && !isHome) return false;
    if (!ready || leaving || scopeSuspended) return true;
    // Do not revalidate a no-op click. Never skip a feature command or a real transition.
    if(!requested && !menuIntent && next && next!=='/erp/' && !feature && next===current && activeEntry.route===next
        && !activeEntry.errorDocument && !activeEntry.frame.hidden && error.hidden) return true;
    // Retained tasks already revalidate inside load(). For cold tasks and same-page
    // menu commands check on demand, before changing history or detaching a draft.
    if (!requested && !window.ExpoRuntimeBridge && (menuIntent?.checking ||
        (!retained.has(next)&&!policy.fresh(accessLease,userId,accessCoop,sessionEpoch)))) {
      if(navigationPending)return true;
      if(!menuIntent?.checking)menuIntent={entry:activeEntry,ticket:transition,epoch:sessionEpoch};
      menuIntent.destination=[next,feature,isHome,target,replaceEntry];
      void checkMenuIntent(menuIntent);
      return true;
    }
    menuIntent=null;
    return navigateChecked(next,feature,isHome,target,replaceEntry);
  }
  function navigateChecked(next,feature,isHome,target,replaceEntry,verified=null) {
    if (next && (next === requested || (next === current && !requested))) {
      if(next==='/erp/'&&!feature&&!requested&&activeEntry.route===next&&!activeEntry.frame.hidden&&!activeEntry.errorDocument&&error.hidden)
        notifyLifecycle(activeEntry,'erp:workspace-home-request');
      if(!feature&&!requested&&activeEntry.route===next&&error.hidden)resumeQueue(activeEntry);
      if(feature&&activeEntry.route===next){
        if(feature.startsWith('tab:')&&activeEntry.addressFeature!==feature) {
          const previousTab=activePrintState(activeEntry)&&window.ErpWorkspaceFeatureTabs?.activeTab(activeEntry.frame.contentDocument);
          if(previousTab)
            history.replaceState({erpWorkspace:true}, '', routes.address(featureAddress(next,'tab:'+previousTab.key)));
          history.pushState({erpWorkspace:true}, '', routes.address(featureAddress(next,feature)));
        }
        setFeature(activeEntry,feature);deliverFeature(activeEntry,verified);
      }
      return true;
    }
    if (navigationPending) return true;
    navigationPending = true;
    const entry = activeEntry, ticket = transition;
    void (async () => {
      const allowed = isHome && next!=='/erp/' ? ![activeEntry,...retained.values()].some(item=>changed(item))
        || await window.CoopDialog.confirm('저장하지 않은 내용이 있습니다. 저장하지 않고 전체 메뉴로 이동할까요?') : await canLeave(next);
      if (!allowed || !ready || leaving || scopeSuspended || entry !== activeEntry || ticket !== transition) return;
      if (isHome && next!=='/erp/') { purge(); leaving=true; location.assign(target.href); return; }
      history[replaceEntry===true?'replaceState':'pushState']({erpWorkspace:true}, '', routes.address(featureAddress(next,feature)));
      load(next,false,feature,verified===accessLease?verified:null,false,true); window.ErpWorkspace.closeDrawer();
    })().catch(() => { status.textContent='화면을 이동하지 못했습니다. 작성 중인 내용은 유지됩니다.';status.hidden=false; })
      .finally(() => { navigationPending=false; });
    // Claim the link synchronously; callers must prevent native navigation before awaiting a choice.
    return true;
  }
  const taskTabControl = 'button.nav-link,a.nav-link,[role="tab"]';
  function rememberSelectedTab(entry, doc, control) {
    if (!control?.matches(taskTabControl) || !control.matches('.active,[aria-selected="true"]')
      || !control.closest('.nav-tabs,.nav-pills,[role="tablist"],.erp-local-navigation .sidebar-menu')
      || control.closest('dialog,.modal,[hidden],.hidden,.d-none,[inert]')
      || !activePrintState(entry) || frame.inert || frame.contentDocument !== doc || task(entry)?.ready !== true
      || entry.feature || entry.featureBusy || new URL(entry.route,location.origin).hash) return;
    // Never rewrite another visit, a pending deep link or a non-tab route.
    const visit = addressView();
    if (visit.route !== entry.route || visit.feature !== entry.addressFeature
      || (visit.feature && !visit.feature.startsWith('tab:'))) return;
    const tabs = window.ErpWorkspaceFeatureTabs;
    const active = tabs?.activeTab(doc);
    if (active && (tabs.visibleControl(active,doc) !== control
      || !tabs.sameRoute(active,entry.route) || !tabs.usable(active,verifiedRuntime))) return;
    // Non-indexed tabs stay in the retained document. Don't force an older
    // indexed tab over them when opening the same visit from browser history.
    const feature = active ? 'tab:'+active.key : '';
    if (feature === visit.feature) return;
    const address = new URL(location.href);
    address.searchParams.set('view',featureAddress(entry.route,feature));
    history.replaceState(history.state,'',address.href);
    entry.addressFeature = feature;
  }
  function attachDocument(doc, entry = activeEntry) {
    if (attached.has(doc)) return;
    for(const [type,handler] of [['blur',workspaceBlur],['focus',workspaceFocus]]) {
      doc.defaultView?.addEventListener(type,()=>{
        if(entry===activeEntry && !entry.frame.hidden && entry.frame.contentDocument===doc)handler();
      });
    }
    attached.add(doc); entry.fields = draftFields(); entry.parkedFields=null;
    if (entry.firstAccess?.doc && entry.firstAccess.doc!==doc) entry.firstAccess=null;
    doc.addEventListener('pointerdown',()=>{if(entry===activeEntry)governanceBar?.closeMenus();},true);
    const baselines = entry.fieldBaselines = new WeakMap();
    const editable = event => {
      const target = event.target, node = target?.closest?.('input,textarea,select,[contenteditable="true"]') || target?.closest?.('label')?.control;
      if (!event.isTrusted || !node?.matches?.('input,textarea,select,[contenteditable="true"]')) return null;
      // Also protect editors built without a form wrapper (proposals, meeting text, website fields).
      if (node.disabled || node.readOnly || node.type === 'hidden' || isQueryControl(node)) return null;
      return node;
    };
    const remember = event => {
      const node = editable(event);
      if (!node || entry.fields.has(node)) return;
      // Merely focusing a field must not turn later initialization into a user edit.
      baselines.set(node, fieldValue(node));
      // Focus and initialization are not edits. Native editor input commands and
      // each task's own payload/draft guard still protect formatting and content.
    };
    const edited = event => {
      const node = editable(event);
      if (!node || entry.fields.has(node)) return;
      entry.fields.set(node, baselines.has(node) ? baselines.get(node) : unknownFieldBaseline);
    };
    for (const name of ['focusin','beforeinput','pointerdown','keydown']) doc.addEventListener(name, remember, true);
    for (const name of ['input','change']) doc.addEventListener(name, edited, true);
    doc.addEventListener('click', event => rememberSelectedTab(entry,doc,event.target.closest?.(taskTabControl)));
    doc.addEventListener('shown.bs.tab', event => rememberSelectedTab(entry,doc,event.target));
    doc.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
      // Local fragments/actions belong to the child document, not the task router.
      const rawHref = anchor.getAttribute('href')?.trim();
      if (!rawHref || rawHref.startsWith('#')) return;
      const target = new URL(anchor.href, doc.baseURI);
      const here = new URL(doc.location.href);
      if (target.origin === here.origin && target.pathname === here.pathname && target.search === here.search && target.hash) return;
      if (navigate(anchor.href)) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    doc.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault(); printTask(entry);
      }
    });
    // Native menu/programmatic child printing must obey the same gate as keyboard printing.
    const printGuard = doc.createElement('style');
    printGuard.textContent = '@media print{html[data-erp-print-locked] body{display:none!important}}';
    doc.head.append(printGuard);
    entry.frame.contentWindow.addEventListener('beforeprint', () => setPrintLock(entry,!canPrint(entry)));
    entry.frame.contentWindow.addEventListener('hashchange', () => { if (activePrintState(entry)) syncFrame(); });
  }
  function noteInitialFrameFailure(entry) {
    if (entry !== activeEntry || entry.openedDocument || !entry.frame.inert || requested !== entry.route) return;
    // Allow replacement only if the unreadable frame has never accepted task input.
    try { void entry.frame.contentWindow.location.href; }
    catch (_) { entry.initialFrameFailed = true; }
  }
  function taskDocumentFailed(child, doc) {
    try {
      const code = child.performance?.getEntriesByType('navigation')?.[0]?.responseStatus;
      if (code === 503) return true;
    } catch (_) {}
    // Safari and other clients may not expose the status. Every allowed task has
    // the workspace boot script or revision marker (including the async document box).
    if (doc.readyState !== 'complete') return false;
    return !doc.querySelector('meta[name="erp-workspace-revision"]')
      && !Array.from(doc.scripts).some(script => script.getAttribute('src')?.includes('/erp/workspace_boot.js')
        || (!script.src && script.textContent.includes('/erp/workspace_boot.js')));
  }
  function syncFrame() {
    try {
      const child = frame.contentWindow, href = child.location.href;
      if (href === 'about:blank') return;
      const next = routes.route(href);
      if (!next) {
        // Authentication, OAuth callbacks, public screens and cooperative switches leave the shell.
        const target = new URL(href);
        if (target.origin === location.origin) { leaving = true; purge(); location.replace(target.href); }
        else { lockPrint(); status.hidden = true; error.hidden = false; }
        return;
      }
      const doc = child.document;
      if (taskDocumentFailed(child,doc)) {
        activeEntry.errorDocument = doc;
        activeEntry.initialFrameFailed = !activeEntry.openedDocument && frame.inert && requested === activeEntry.route;
        const hint=error.querySelector('p');
        if (hint) hint.textContent='업무 화면을 불러오지 못했습니다. 다시 시도해 주세요.';
        cancelLoading(); lockPrint(); status.hidden=true; error.hidden=false;
        return false;
      }
      activeEntry.openedDocument = true;
      activeEntry.initialFrameFailed = false;
      activeEntry.errorDocument = null;
      if (retained.get(activeEntry.route)===activeEntry && activeEntry.route!==next) retained.delete(activeEntry.route);
      activeEntry.route = next; current = next; requested = '';
      printableEntry = activeEntry;
      document.documentElement.removeAttribute('data-erp-print-locked');
      setPrintLock(activeEntry,false);
      history.replaceState({erpWorkspace:true}, '', routes.address(featureAddress(next,activeEntry.addressFeature)));
      document.title = doc.title;
      frame.title = doc.title || 'ERP 업무 화면';
      window.ErpWorkspace.setDocument(doc, href);
      window.ErpBoardFlow?.sync(child,next,accessCoop);
      updateGovernanceRail(next,governanceTarget!==next);
      deliverFeature(activeEntry);
      status.hidden = true; error.hidden = true; cancelLoading();
      return true;
    } catch (_) {
      noteInitialFrameFailure(activeEntry);
      cancelLoading(); lockPrint(); status.hidden = true; error.hidden = false;
    }
  }
  function deliverFeature(entry,verified=null){
    if(entry.feature?.startsWith('tab:')){
      const tabs=window.ErpWorkspaceFeatureTabs, tab=tabs?.fromKey(entry.feature.slice(4));
      if(!tab||!activePrintState(entry)||!tabs.sameRoute(tab,entry.route)||entry.featureBusy)return;
      if(task(entry)?.ready!==true||!tabs.visibleControl(tab,entry.frame.contentDocument)){
        if(Date.now()-entry.featureStarted>=12000){
          entry.feature='';status.textContent='이 항목을 열 수 없어요. 메뉴와 권한을 확인해 주세요.';status.hidden=false;
        } else if(!entry.featureWait) {
          const wait=entry.feature;
          entry.featureWait=setTimeout(()=>{
            entry.featureWait=null;
            if(entry.feature===wait)deliverFeature(entry);
          },200);
        }
        return;
      }
      clearTimeout(entry.featureWait);entry.featureWait=null;
      const work={intent:entry.feature, ticket:transition};
      entry.featureBusy=work;
      const still=()=>activePrintState(entry)&&entry.featureBusy===work&&entry.feature===work.intent&&transition===work.ticket;
      const targetDoc=entry.frame.contentDocument;
      const finish=()=>{
        if(!still())return false;
        entry.feature='';entry.featureBusy=null;return true;
      };
      const blocked=()=>{
        if(!finish())return;
        status.textContent='이 항목을 열 수 없어요. 메뉴와 권한을 확인해 주세요.';
        status.hidden=false;
      };
      const interrupted=event=>{if(event.isTrusted)finish();};
      targetDoc?.addEventListener('pointerdown',interrupted,true);
      targetDoc?.addEventListener('keydown',interrupted,true);
      // Reuse only the result fetched by this very click. A deferred tab,
      // a fresh click or a changed scope still needs its normal check.
      const sameClick=verified && verified===activeLease();
      void (sameClick ? Promise.resolve(verified) : serverAccess()).then(access=>{
        if(!still())return;
        const allowed=access?.id===userId&&access.key===accessKey&&access.runtime.coop_id===accessCoop&&tabs.usable(tab,access.runtime);
        const control=allowed&&tabs.visibleControl(tab,entry.frame.contentDocument);
        if(!control){blocked();return;}
        if(finish()){
          if(tab.key==='mypage-preferences')targetDoc.dispatchEvent(new targetDoc.defaultView.CustomEvent('erp-mypage-open-settings'));
          else {
            // Inspect the held composer before a tab click can change what's visible.
            const draft=!!tab.form && changed(entry);
            if(!control.matches('.active,[aria-selected="true"]'))control.click();
            if(tab.form){
              const result=tabs.applyApprovalForm(tab,targetDoc,()=>draft||changed(entry));
              if(result!=='ready'){
                const message=result==='draft'?'작성 중인 결재가 있어 기존 초안을 열었습니다.':'현재 사용할 수 없는 결재 양식입니다.';
                if(typeof targetDoc.defaultView.showAlert==='function')targetDoc.defaultView.showAlert(message);
                else {status.textContent=message;status.hidden=false;}
              }
            }
          }
        }
      }).catch(blocked).finally(()=>{
        targetDoc?.removeEventListener('pointerdown',interrupted,true);
        targetDoc?.removeEventListener('keydown',interrupted,true);
      });
      return;
    }
    if(entry.feature!=='assembly-booklet'||!activePrintState(entry)||entry.route!=='/minutes/meeting_workspace.html')return;
    const child=entry.frame.contentWindow;
    if(child?.document&&child.location.origin===location.origin){
      entry.feature='';child.document.dispatchEvent(new child.CustomEvent('erp-assembly-booklet'));
    }
  }
  function frameLoaded(entry = activeEntry) {
    if (!ready) return;
    // An image/resource can finish after the user has parked this exact editor.
    // It is still owned by the retained map, not a superseded disposable frame.
    if (entry !== activeEntry) { if (retained.get(entry.route) !== entry) removeEntry(entry); return; }
    if (entry.frame.hidden) return;
    // A late load must not hide the access retry under the suspended mask.
    if(scopeSuspended){entry.deferredLoad=true;return;}
    try {
      if (entry.frame.contentWindow.location.href === 'about:blank') return;
      if (!requested && current === entry.route && attached.has(entry.frame.contentDocument)) return;
    } catch (_) {}
    if (syncFrame()) {
      try { attachDocument(frame.contentDocument, entry); }
      catch (_) {}
      finally { entry.frame.inert = false; notifyLifecycle(entry,'erp:workspace-activated'); }
      syncGovernanceChild();
    }
  }
  function reusableHrRoute(value) {
    const url=new URL(value,location.origin), params=url.searchParams;
    return url.pathname==='/erp/admin_employee.html' && !url.hash
      && (!url.search || ([...params].length===1 && params.get('section')==='settings'));
  }
  function reusableStartupPage(value) {
    const url=new URL(value,location.origin);
    const page=/^\/erp\/([a-z_]+)\.html$/.exec(url.pathname)?.[1];
    if (!startupPages.has(page) || (page==='admin_employee' && !reusableHrRoute(value))) return '';
    return page;
  }
  function initialWorkspaceGrant(child,doc) {
    const entry=activeEntry, grant=entry.firstAccess;
    if (!grant) return null;
    try {
      if (!ready || leaving || grant.ticket!==transition || !entry.frame.isConnected || entry.frame.hidden
          || child!==entry.frame.contentWindow || doc!==entry.frame.contentDocument || entry.errorDocument
          || (requested||current)!==entry.route || routes.route(child.location.href)!==entry.route
          || child.performance.getEntriesByType('navigation')[0]?.type!=='navigate'
          || (grant.doc && grant.doc!==doc)) return null;
      return grant;
    } catch (_) { return null; }
  }
  function registerInitialWorkspaceDocument(child,doc) {
    const grant=initialWorkspaceGrant(child,doc);
    if (grant && !grant.doc) grant.doc=doc;
    return !!grant;
  }
  function hasInitialWorkspaceAccess(child,doc) {
    const grant=initialWorkspaceGrant(child,doc);
    return !!grant && grant.doc===doc;
  }
  function consumeInitialWorkspaceAccess(child,doc,actorId,coopId,grant,access) {
    try {
      if (!access || initialWorkspaceGrant(child,doc)!==grant) return null;
      const age=Date.now()-access.checkedAt;
      if (!actorId || !coopId || actorId!==userId || actorId!==access.id || coopId!==accessCoop
          || coopId!==access.runtime.coop_id || access.key!==accessKey || !Number.isFinite(age) || age<0 || age>8000) return null;
      activeEntry.firstAccess=null; // Never carry a grant through a retry, reload, or retained-frame visit.
      return structuredClone(access.runtime);
    } catch (_) { return null; }
  }
  async function takeInitialWorkspaceAccess(child,doc,actorId,coopId) {
    const grant=initialWorkspaceGrant(child,doc);
    if (!grant || grant.doc!==doc || actorId!==userId || coopId!==accessCoop) return null;
    const access=await grant.access;
    return consumeInitialWorkspaceAccess(child,doc,actorId,coopId,grant,access);
  }
  function takeInitialHrAccess(child,doc,actorId,coopId) {
    const grant=initialWorkspaceGrant(child,doc);
    if (!grant || !reusableHrRoute(activeEntry.route) || typeof grant.access?.then==='function') return null;
    return consumeInitialWorkspaceAccess(child,doc,actorId,coopId,grant,grant.access);
  }
  function takeMeetingGate(child,doc,actorId,coopId){
    const entry=activeEntry,gate=entry.meetingGate;
    if(!gate)return null;
    try{
      const age=Date.now()-gate.checkedAt;
      if(!ready||leaving||gate.ticket!==transition||!entry.frame.isConnected||entry.frame.hidden||entry.errorDocument
        ||child!==entry.frame.contentWindow||doc!==entry.frame.contentDocument||routes.route(child.location.href)!==entry.route
        ||actorId!==userId||actorId!==gate.actor||coopId!==accessCoop||coopId!==gate.row.coopId||age<0||age>8000)return null;
      entry.meetingGate=null;
      return structuredClone(gate.row);
    }catch(_){return null;}
  }
  async function authorizeGovernanceBox(child, doc, routeCheck, moduleKey) {
    const entry = activeEntry, ticket = transition;
    const isCurrent = () => {
      try {
        return ready && !leaving && entry === activeEntry && entry.frame === frame
          && frame.isConnected && !frame.hidden && frame.contentWindow === child && frame.contentDocument === doc
          && (requested || current) === entry.route && routeCheck(entry.route)
          && routes.route(child.location.href) === entry.route;
      } catch (_) { return false; }
    };
    if (ticket !== transition || !isCurrent()) return null;
    let access;
    try {
      access = (moduleKey==='documents'&&policy.fastRoute(entry.route,location.origin)==='documents'&&activeLease()) || await serverAccess();
    } catch(error) {
      if(ticket===transition && isCurrent() && ['ERP_LOGIN_REQUIRED','ERP_ACCESS_REVOKED'].includes(error?.message)){
        killProtectedWorkspace('접근 권한이 변경되었습니다. 다시 확인해 주세요.'); return null;
      }
      throw error;
    }
    if (ticket !== transition || !isCurrent()) return null;
    if (!access || access.id !== userId || access.runtime.coop_id !== accessCoop
      || (access.key!==accessKey&&!window.ExpoRuntimeBridge)) {
      killProtectedWorkspace('접근 권한이 변경되었습니다. 다시 확인해 주세요.');return null;
    }
    if (!window.ErpRuntimeGuard.isModuleEnabled(access.runtime, moduleKey)
      || !window.ErpRuntimeGuard.isModuleAssigned(access.runtime, moduleKey)) return null;
    confirmGovernanceRail(entry.route,access,ticket);
    return {userId:access.id, coopId:access.runtime.coop_id, runtime:access.runtime, isCurrent,
      goBack:() => { if (isCurrent()) history.back(); }};
  }
  const authorizeDocumentBox = (child, doc) => authorizeGovernanceBox(child, doc, routes.isDocumentBox, 'documents');
  const authorizeSignatureBox = (child, doc) => authorizeGovernanceBox(child, doc, routes.isSignatureBox, 'signature');
  function bindContractEmployee(child, employeeId) {
    const entry = activeEntry;
    try {
      if (!ready || leaving || navigationPending || entry.frame !== frame || child !== frame.contentWindow || !entry.route) return false;
      const target = new URL(child.location.href), id = String(employeeId || '');
      const route = routes.route(target.href);
      if (route !== entry.route || new URL(route, location.origin).pathname !== '/erp/employment_contracts.html'
        || target.searchParams.has('employee') || !id || child.document.getElementById('employeeSelect')?.value !== id || changed(entry)) return false;
      target.searchParams.set('employee', id);
      const next = routes.route(target.href);
      if (retained.has(next) && retained.get(next) !== entry) {
        // Prefer the existing owner's exact DOM/File, with the usual fresh server check.
        history.replaceState({erpWorkspace:true}, '', routes.address(next));
        load(next);
        return 'reuse';
      }
      child.history.replaceState(child.history.state, '', target.href);
      syncFrame();
      return 'bound';
    } catch (_) { return false; }
  }
  document.addEventListener('click', event => {
    const anchor = event.target.closest?.('a.erp-workspace-link');
    if (!anchor || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (navigate(anchor.href)) event.preventDefault();
  });
  window.addEventListener('blur',()=>governanceBar?.closeMenus());
  window.addEventListener('popstate', async () => {
    menuIntent=null;
    if(scopeSuspended){
      if(requested||current)history.replaceState({erpWorkspace:true},'',routes.address(featureAddress(requested||current,activeEntry.addressFeature)));
      return;
    }
    const {route:next,feature} = addressView();
    if (!next) {
      history.replaceState({erpWorkspace:true}, '', routes.address(current));
      navigate(new URL('index.html',location.href).href);return;
    }
    // Back may return to the visible-before-loading route. It must cancel the
    // pending destination too, and recheck the restored task before revealing it.
    if (next === requested || (next === current && !requested)) {
      if(activeEntry.route===next&&activeEntry.addressFeature!==feature){setFeature(activeEntry,feature);deliverFeature(activeEntry);}
      return;
    }
    const restore=()=>routes.address(featureAddress(current,activeEntry.addressFeature));
    if (navigationPending) { history.replaceState({erpWorkspace:true}, '', restore());return; }
    const entry=activeEntry,ticket=transition;navigationPending=true;
    try {
      if (!await canLeave(next)) { history.pushState({erpWorkspace:true}, '', restore()); return; }
      if (ready && !leaving && entry===activeEntry && ticket===transition) load(next,false,feature);
    } catch (_) {
      history.replaceState({erpWorkspace:true}, '', restore());
      status.textContent='화면을 이동하지 못했습니다. 작성 중인 내용은 유지됩니다.';status.hidden=false;
    } finally { navigationPending=false; }
  });
  window.addEventListener('beforeunload', event => {
    if (leaving) return;
    const unload = {childGuard:false};
    const dirty = [...new Set([activeEntry,...retained.values()])].some(entry=>changed(entry,unload));
    if (dirty && !(event.isTrusted && unload.childGuard)) { event.preventDefault(); event.returnValue = ''; }
  });
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
      event.preventDefault(); printTask();
    }
  });
  window.addEventListener('keydown', event => {
    // A modal stops bubbling; repeated meeting print shortcuts must not fall
    // through to the browser's native print while its choice is still pending.
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p'
      && typeof task(activeEntry)?.requestPrint === 'function' && window.CoopDialog?.hasPending()) event.preventDefault();
  }, true);
  // Browser-menu print needs a paginated document, not a clipped screen-height iframe.
  // A transient, script-free snapshot uses the task's exact styles; it is never saved or cached.
  let printCopy, printStyles = [], printClasses;
  function restorePrint() {
    printCopy?.remove(); printCopy = null; printStyles.forEach(node=>node.remove()); printStyles = [];
    if (printClasses !== undefined) { document.body.className = printClasses; printClasses = undefined; }
  }
  window.addEventListener('beforeprint', () => {
    if (!canPrint()) { lockPrint(); return; }
    if (printCopy) return;
    const doc = frame.contentDocument;
    printClasses = document.body.className;
    document.body.className = doc.body.className + ' erp-shell-printing';
    printCopy = document.createElement('div'); printCopy.id = 'erpWorkspacePrint';
    const copy = doc.body.cloneNode(true);
    copy.querySelectorAll('script').forEach(node=>node.remove());
    const originalImages = doc.body.querySelectorAll('img');
    copy.querySelectorAll('img').forEach((node,i)=>{node.src=originalImages[i].src;});
    const canvases = doc.body.querySelectorAll('canvas');
    copy.querySelectorAll('canvas').forEach((node,i)=>{
      node.width=canvases[i].width; node.height=canvases[i].height;
      try { node.getContext('2d').drawImage(canvases[i],0,0); } catch (_) {}
    });
    const originals = doc.body.querySelectorAll('input,textarea,select');
    copy.querySelectorAll('input,textarea,select').forEach((node,i)=>{
      node.value=originals[i].value; if(node.type==='checkbox'||node.type==='radio')node.checked=originals[i].checked;
      if(node.tagName==='TEXTAREA')node.textContent=originals[i].value;
    });
    for (const original of doc.querySelectorAll('style,link[rel="stylesheet"]')) {
      const node=original.cloneNode(true); if(node.tagName==='LINK')node.href=original.href;
      document.head.append(node); printStyles.push(node);
    }
    printCopy.append(...copy.childNodes); document.body.append(printCopy);
  });
  window.addEventListener('afterprint', restorePrint);
  document.getElementById('erpWorkspaceRetry').onclick = async () => {
    if(scopeSuspended&&ready){
      error.hidden=true;status.textContent='권한을 확인하고 있습니다…';status.hidden=false;
      if(menuIntent&&menuIntent.epoch===sessionEpoch)void checkMenuIntent(menuIntent);
      else void refreshLease();
      return;
    }
    if (requested || current) {
      // Never silently replace text/files on a page whose adapter is not ready yet.
      if (!canRetain(activeEntry) && changed(activeEntry)) {
        await window.CoopDialog.alert('작성 중인 내용은 유지했습니다. 화면이 준비된 후 다시 시도해 주세요.');
        return;
      }
      load(requested || current,false,activeEntry.addressFeature||'');
    } else void start(client);
  };
  async function start(configuredClient) {
    if (startupPending) return startupPending;
    const firstAttempt = ++startupAttempt === 1;
    client = configuredClient;
    const {route:target,feature}=addressView();
    if (!target) return home();
    const retry = document.getElementById('erpWorkspaceRetry');
    const login=document.getElementById('erpWorkspaceLegalLogin');
    if(login)login.hidden=true;
    retry.hidden=false;
    error.hidden = true; status.textContent = '권한을 확인하고 있습니다…'; status.hidden = false;
    retry.disabled = true;
    const pending = (async () => { try {
      const access = await serverAccess();
      if (!access) return home(target);
      const runtime=access.runtime; userId=access.id; accessKey=access.key;accessCoop=runtime.coop_id;verifiedRuntime=runtime;
      summaries.reset(userId,accessCoop);commitLease(access);
      void window.ErpWorkspace.connect(client, runtime, access.id,access.employee?.role);
      ready = true;
      checkOwner?.();
      if(!ready||leaving)return;
      authSubscription?.unsubscribe();
      authSubscription=client.auth.onAuthStateChange((event,session) => {
        if(!window.ExpoRuntimeBridge && window.CoopSessionOwner?.current(event,session)===false)return;
        if (event === 'SIGNED_OUT' || (session?.user?.id && session.user.id!==userId)) {
          leavePreviousSession(target);
        }else if(event==='TOKEN_REFRESHED'&&session?.user?.id===userId){
          // The SDK renewed the same login. Never extend its permission snapshot.
          const renewedUntil=Number(session.expires_at)*1000;
          if(Number.isFinite(renewedUntil)&&renewedUntil>Date.now()){
            if(accessLease?.id===userId && accessLease.runtime?.coop_id===accessCoop && accessLease.epoch===sessionEpoch)
              accessLease.expiresAt=renewedUntil;
            armExpiry(renewedUntil);
          }
        }else if (event==='USER_UPDATED'||event==='TOKEN_REFRESHED') {
          if(!window.ExpoRuntimeBridge)setScopeSuspended(true);
          ++sessionEpoch;accessLease=null;accessPending?.controller?.abort();accessPending=null;refreshLeaseTask=null;
          summaries.invalidate();clearPrefetch();
          setTimeout(()=>{if(ready&&!leaving){if(window.ExpoRuntimeBridge)void refreshLease();else recheckVisibleLease();}},0);
        }
      }).data?.subscription;
      const initialNavigation=performance.getEntriesByType('navigation')[0]?.type==='navigate';
      const directEntry=new URLSearchParams(location.search).get('entry')==='standalone';
      load(target,false,feature,firstAttempt&&initialNavigation&&!directEntry?access:null);
    } catch (cause) {
      const text = error.querySelector('p');
      const legal=legalSetupLink(target),needsLogin=cause?.message==='ERP_LOGIN_REQUIRED';
      if(needsLogin&&!legal){ready=false;leaving=true;purge();home(target);return;}
      if (text) text.textContent = legal?(needsLogin?'가입 문서를 준비하려면 이 조합의 ERP에서 먼저 로그인해 주세요.':'가입 문서 접근 권한을 확인하지 못했습니다. 아직 로그인하지 않았다면 이 조합의 ERP에서 먼저 로그인해 주세요.'):'접근 권한을 확인하지 못했습니다. 다시 시도해 주세요.';
      if(legal&&login){
        const next=new URL('/erp/',location.origin);next.searchParams.set('next',new URL(target,location.origin).href);
        login.href=next.href;login.hidden=false;retry.hidden=needsLogin;
      }
      status.hidden = true; error.hidden = false;
    } })();
    startupPending = pending;
    try { await pending; }
    finally { if (startupPending === pending) { startupPending = null; retry.disabled = false; } }
  }
  function matchesTaskScope(child,doc,actor,coop) {
    return !!actor && actor===userId && !!coop && coop===accessCoop && !!entryForDocument(child,doc);
  }
  window.ErpWorkspaceShell = {matchesTaskScope, start, navigate, checkpoint, bindContractEmployee, notifyTaskReady, authorizeDocumentBox, authorizeSignatureBox, registerGovernanceChild, hasGovernanceRail, registerInitialWorkspaceDocument, hasInitialWorkspaceAccess, takeInitialWorkspaceAccess, takeInitialHrAccess, takeMeetingGate, recheckMeetingStage,
    notifyTaskChange, checkHomeScope, readWorkspaceContext, readHomeMenuLease, notifyHomeMenuOrder, syncHomeMenuOrder, workspaceSummary, beginWorkspaceSummary, writeWorkspaceSummary, bindWorkspaceTransport, finishWorkspaceTransport, beginScopeExit, finishScopeExit, version:'20261222.task.1'};
})();
