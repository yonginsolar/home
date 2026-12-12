/* shared/coop_dialog.js */
/* Cooperative dialogs v1.0.2 | 2026-11-12
 * Text-only, async choices. No Auth, network, storage or native-alert fallback. */
(function (root) {
  'use strict';
  if (root.CoopDialog) return;
  const queue = [];
  let active = null, sequence = 0;
  const cancelled = kind => kind === 'prompt' ? null : kind === 'confirm' ? false : undefined;
  function visible(owner) {
    try {
      let current=owner;
      while (current) {
        if (current.closed) return false;
        const frame=current.frameElement;
        if (!frame) return true;
        if (!frame.isConnected || frame.hidden || frame.closest('[hidden]')) return false;
        current=current.parent;
      }
      return false;
    }
    catch (_) { return false; }
  }
  function host() {
    try { return root.parent !== root && root.parent.location.origin === root.location.origin && root.parent.CoopDialog; }
    catch (_) { return null; }
  }
  function style() {
    if (root.document.getElementById('coop-dialog-style')) return;
    const node = root.document.createElement('style'); node.id = 'coop-dialog-style';
    node.textContent = `
      dialog.coop-dialog{box-sizing:border-box;width:min(560px,calc(100vw - 32px));max-height:calc(100dvh - 40px);padding:0;border:1px solid #cbd5e1;border-radius:16px;background:#fff;color:#172033;box-shadow:0 24px 70px #0f172a40;font:16px/1.65 Pretendard,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow:auto;color-scheme:light}
      dialog.coop-dialog:not([open]){display:none}dialog.coop-dialog::backdrop{background:#0f172a75}
      .coop-dialog-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 24px;border-bottom:1px solid #e2e8f0}.coop-dialog-heading h2{margin:0;font-family:inherit;font-weight:700;font-size:19px;line-height:1.5}.coop-dialog-close{border:0;background:none;color:inherit;padding:4px 8px;font-family:inherit;font-size:24px;line-height:1;cursor:pointer}
      .coop-dialog-message{margin:0;padding:22px 24px;white-space:pre-wrap;overflow-wrap:break-word}dialog.coop-dialog .coop-dialog-input{box-sizing:border-box;display:block;min-width:0;max-width:calc(100% - 48px);width:calc(100% - 48px);margin:0 24px 20px;padding:11px 12px;border:1px solid #94a3b8;border-radius:8px;background:#fff;color:#172033;font:inherit}
      .coop-dialog-actions{display:flex;justify-content:flex-end;gap:10px;padding:16px 24px;border-top:1px solid #e2e8f0}.coop-dialog-button{border:1px solid #94a3b8;background:#fff;color:#172033;border-radius:8px;padding:9px 20px;font-family:inherit;font-weight:600;font-size:16px;line-height:1.5;cursor:pointer}.coop-dialog-button[data-choice="yes"]{background:#166534;border-color:#166534;color:#fff}.coop-dialog-button:hover{filter:brightness(.95)}.coop-dialog-button:focus-visible,.coop-dialog-close:focus-visible,.coop-dialog-input:focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
      dialog.coop-dialog[data-theme="dark"]{background:#172033;color:#f1f5f9;border-color:#475569;color-scheme:dark}dialog.coop-dialog[data-theme="dark"] .coop-dialog-heading,dialog.coop-dialog[data-theme="dark"] .coop-dialog-actions{border-color:#475569}dialog.coop-dialog[data-theme="dark"] .coop-dialog-input,dialog.coop-dialog[data-theme="dark"] .coop-dialog-button{background:#253149;color:#f1f5f9;border-color:#64748b}dialog.coop-dialog[data-theme="dark"] .coop-dialog-button[data-choice="yes"]{background:#166534;color:#fff}
      @media(max-width:480px){.coop-dialog-heading,.coop-dialog-actions{padding:14px 18px}.coop-dialog-message{padding:18px}dialog.coop-dialog .coop-dialog-input{max-width:calc(100% - 36px);width:calc(100% - 36px);margin-left:18px;margin-right:18px}}@media print{dialog.coop-dialog,dialog.coop-dialog::backdrop{display:none!important}}
    `;
    root.document.head.append(node);
  }
  function captureSelection(item) {
    try {
      const field = item.focus;
      item.textControl = /^(INPUT|TEXTAREA)$/.test(field?.tagName);
      item.selection = null; item.range = null;
      if (item.textControl) {
        if (typeof field.selectionStart === 'number') item.selection = {
          start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,
          value:field.value,scrollTop:field.scrollTop,scrollLeft:field.scrollLeft
        };
      } else {
        const selection = item.owner.getSelection();
        if (selection?.rangeCount) item.range = selection.getRangeAt(0).cloneRange();
      }
    } catch (_) {}
  }
  function finish(item, value) {
    if (active !== item || item.done) return;
    if (!visible(item.owner)) value=cancelled(item.kind);
    const focused = root.document.activeElement;
    const returnFocus = focused === item.focus || focused === root.document.body || item.dialog?.contains(focused);
    item.done = true; active = null;
    if (item.dialog?.open) item.dialog.close();
    item.dialog?.remove();
    if (returnFocus && visible(item.owner) && item.focus?.isConnected && !item.focus.disabled
        && !item.focus.closest('[hidden],[inert]') && item.focus.getClientRects().length
        && (item.owner === root || item.owner.document.activeElement === item.focus
            || item.owner.document.activeElement === item.owner.document.body)) {
      try {
        item.focus.focus({preventScroll:true});
        if (item.textControl) {
          if (item.selection && item.selection.value === item.focus.value) {
            const saved = item.selection;
            item.focus.setSelectionRange(saved.start,saved.end,saved.direction);
            item.focus.scrollTop=saved.scrollTop;item.focus.scrollLeft=saved.scrollLeft;
          }
        } else if (item.range && item.range.startContainer.isConnected && item.range.endContainer.isConnected) {
          const selection = item.owner.getSelection(); selection.removeAllRanges(); selection.addRange(item.range);
        }
      } catch (_) {}
    }
    item.resolve(value);
    root.queueMicrotask(showNext);
  }
  function showNext() {
    if (active || !queue.length) return;
    const item = queue.shift();
    if (!visible(item.owner) || !root.document.body) { item.resolve(cancelled(item.kind)); root.queueMicrotask(showNext); return; }
    active = item;
    try {
      if (item.owner.document.activeElement === item.focus) captureSelection(item);
      style();
      const doc = root.document, dialog = doc.createElement('dialog'); item.dialog = dialog;
      dialog.className = 'coop-dialog'; dialog.dataset.coopDialog = 'true'; dialog.setAttribute('role','alertdialog');
      const id = 'coop-dialog-' + (++sequence);
      dialog.setAttribute('aria-labelledby',id+'-title');dialog.setAttribute('aria-describedby',id+'-message');
      const erp = root.__COOP_ROUTE_APP__ === 'erp' || !!root.ErpRuntimeGuard || /^\/erp(?:\/|$)/.test(root.location.pathname);
      if (!erp && (doc.documentElement.dataset.theme === 'dark' || doc.body.dataset.theme === 'dark')) dialog.dataset.theme='dark';
      const heading = doc.createElement('div');heading.className='coop-dialog-heading';
      const title = doc.createElement('h2');title.id=id+'-title';title.textContent=item.options.title || (item.kind==='alert'?'안내':item.kind==='prompt'?'입력':'확인');
      const close = doc.createElement('button');close.type='button';close.className='coop-dialog-close';close.setAttribute('aria-label','닫기');close.textContent='×';close.onclick=()=>finish(item,cancelled(item.kind));
      heading.append(title,close);
      const message = doc.createElement('p');message.className='coop-dialog-message';message.id=id+'-message';message.textContent=item.message;
      const actions = doc.createElement('div');actions.className='coop-dialog-actions';
      dialog.append(heading,message);
      let input;
      if (item.kind==='prompt') {
        input=doc.createElement('input');input.type='text';input.className='coop-dialog-input';input.value=item.value;
        input.setAttribute('aria-label',item.options.inputLabel || item.message);input.dataset.erpQueryControl='';
        input.autocomplete='off';input.maxLength=item.options.maxLength || 2000;dialog.append(input);
      }
      const add = (choice,label) => {const button=doc.createElement('button');button.type='button';button.className='coop-dialog-button';button.dataset.choice=choice;button.textContent=label;button.onclick=()=>finish(item,choice==='yes'?(item.kind==='prompt'?input.value:true):cancelled(item.kind));actions.append(button);return button;};
      const cancel = item.kind!=='alert' ? add('no',item.options.cancelText||'취소') : null;
      const accept = add('yes',item.options.confirmText||'확인');dialog.append(actions);
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(item,cancelled(item.kind));});
      dialog.addEventListener('close',()=>{if(!item.done)finish(item,cancelled(item.kind));});
      // The choice belongs to this dialog, not an editor/Bootstrap modal behind it.
      dialog.addEventListener('click',event=>event.stopPropagation());
      dialog.addEventListener('keydown',event=>{
        event.stopPropagation();
        if(event.key==='Escape'){event.preventDefault();finish(item,cancelled(item.kind));}
        else if(event.key==='Enter'&&item.kind==='prompt'&&!event.isComposing){event.preventDefault();accept.click();}
      });
      // A standalone Bootstrap editor's focus trap accepts descendants of its own modal.
      (doc.querySelector('.modal.show')||doc.body).append(dialog);
      dialog.showModal();(input||cancel||accept).focus({preventScroll:true});if(input)input.select();
    } catch (_) { finish(item,cancelled(item.kind)); }
  }
  function localRequest(kind,message,value,options={},owner=root) {
    if (!visible(owner)) return Promise.resolve(cancelled(kind));
    const text=String(message??'');
    if (kind==='alert') {
      const existing=[active,...queue].find(item=>item?.kind===kind&&item.owner===owner&&item.message===text);
      if(existing)return existing.promise;
    }
    if (queue.length>=10) return Promise.resolve(cancelled(kind));
    const item={kind,message:text,value:String(value??''),options:options&&typeof options==='object'?options:{},owner,done:false};
    try {
      item.focus=owner.document.activeElement;
      if(active?.owner===owner && active.dialog?.contains(item.focus))item.focus=active.focus;
      captureSelection(item);
    }catch(_){}
    item.promise=new Promise(resolve=>{item.resolve=resolve;});queue.push(item);showNext();return item.promise;
  }
  function request(kind,message,value,options) {
    const parent=host();return parent?parent.forOwner(root,kind,message,value,options):localRequest(kind,message,value,options);
  }
  function cancelAll(owner) {
    const parent=host();if(parent)return parent.cancelAll(owner||root);
    for(let i=queue.length-1;i>=0;i--)if(!owner||queue[i].owner===owner){const item=queue.splice(i,1)[0];item.resolve(cancelled(item.kind));}
    if(active&&(!owner||active.owner===owner))finish(active,cancelled(active.kind));
  }
  root.CoopDialog=Object.freeze({
    alert:(message,options)=>request('alert',message,'',options),
    confirm:(message,options)=>request('confirm',message,'',options),
    prompt:(message,value='',options)=>request('prompt',message,value,options),
    forOwner:(owner,kind,message,value,options)=>{const up=host();return up?up.forOwner(owner,kind,message,value,options):localRequest(kind,message,value,options,owner);},cancelAll,
    hasPending:()=>!!active||queue.length>0,version:'1.0.2'
  });
  root.addEventListener('pagehide',()=>cancelAll(root));
})(window);
;
/* shared/coop_routes_v1_2.js */
/* CoopRoutes v1.2.0 — address generation and the mobile menu allowlist, not access control. */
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

  const mobileEntries = Object.freeze([
    ["btnApproval","전자결재","/erp/approval"],
    ["btnSignature","전자서명","/minutes/minutes_sign?erpWorkspace=signature"],
    ["btnDocuments","문서함","/minutes/minutes_view?erpWorkspace=documents"],
    ["btnMypage","마이페이지","/erp/mypage"],
    ["btnMemberAdmin","조합원 관리","/erp/admin_member?scope=member_admin&tab=members"],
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
      const desktop= id==='btnMemberAdmin' ? '/erp/admin_member?scope=member_admin&tab=dashboard' : '';
      return actual&&actual===desktop?entry:null;
    }
  });

  global.CoopRoutes = Object.freeze({
    paths,
    mobile,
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
;
/* erp/workspace_boot_v1_0_7.js */
/* ERP persistent workspace boot v1.0.7. Keep canonical document and signature addresses. */
(() => {
  'use strict';
  const pages = new Set(['approval','mypage','accounting','admin_employee','admin_member','participation_analytics',
    'participation','quiz_admin','proposal_builder','officials_admin','governance','audit_logs','permissions',
    'service_contracts','festival_receipts','power_monitor_admin','coop_power_plants','platform_admin','sun_income_village',
    'village_energy_monthly','village_company_info','employment_contracts','hr_insurance','officials_signature_admin','vote_hub','initial_setup','document_retention','registry','registry_hub','registry_guide','erp_guide',
    'coopco_funding_admin','coopco_promo_admin']);
  // The shared builder is loaded on the pages that produce these links. Older
  // cached pages and unrelated tasks still recognize routes without loading it.
  const documentPath = '/minutes/minutes_view';
  const signaturePath = '/minutes/minutes_sign';
  const cleanPath = value => value.replace(/\/$/, '').replace(/\.html$/, '');
  const documentBoxParameters = new Set(['erpWorkspace','noticeId','libraryId','tab','minuteId','id']);
  const signatureBoxParameters = new Set(['erpWorkspace','minuteId','id']);
  function isDocumentBox(value) {
    try {
      const target = new URL(value, location.href);
      const params = target.searchParams;
      return target.origin === location.origin && !target.username && !target.password
        && cleanPath(target.pathname) === (window.CoopRoutes?.paths.documents ?? documentPath)
        && params.get('erpWorkspace') === 'documents'
        && [...params.keys()].every(key => documentBoxParameters.has(key) && params.getAll(key).length === 1);
    } catch (_) { return false; }
  }
  function isSignatureBox(value) {
    try {
      const target = new URL(value, location.href), params = target.searchParams;
      return target.origin === location.origin && !target.username && !target.password
        && cleanPath(target.pathname) === (window.CoopRoutes?.paths.signature ?? signaturePath)
        && params.get('erpWorkspace') === 'signature'
        && !(params.has('minuteId') && params.has('id'))
        && [...params.keys()].every(key => signatureBoxParameters.has(key) && params.getAll(key).length === 1);
    } catch (_) { return false; }
  }
  function route(value) {
    try {
      const target = new URL(value, location.href);
      if (target.origin !== location.origin || target.username || target.password) return null;
      if (isDocumentBox(target) || isSignatureBox(target)) return cleanPath(target.pathname) + target.search + target.hash;
      let path = target.pathname.replace(/\.html$/, '').replace(/\/$/, '');
      if (/^erp\./.test(location.hostname) && /^\/[^/]+$/.test(path)) path = '/erp' + path;
      const leaf = path.split('/').pop();
      if (!(path === '/erp/' + leaf && pages.has(leaf))
        && !/^\/minutes\/(?:meeting_workspace|admin_minutes)$/.test(path)
        && !/^\/vote\/(?:admin|admin_setup|poll_admin|poll_setup|results)$/.test(path)) return null;
      // Old cash-sale menu links used v only for asset cache busting. It must
      // not create another held editor. Keep event/work/hash and all other tasks.
      if (path === '/erp/festival_receipts' && target.searchParams.has('v')) target.searchParams.delete('v');
      return path + '.html' + target.search + target.hash;
    } catch (_) { return null; }
  }
  function address(view) {
    const target = new URL('/erp/workspace', location.origin);
    // Keep internal task keys stable; only the emitted address is canonical.
    const allowed = route(view);
    let value = view;
    if (allowed) {
      const canonical=new URL(allowed,location.origin);
      value=cleanPath(canonical.pathname)+canonical.search+canonical.hash;
    }
    target.searchParams.set('view', value);
    return target.href;
  }
  window.ErpWorkspaceRoute = {route, address, isDocumentBox, isSignatureBox,
    get documentBox() { return window.CoopRoutes?.document({mode:'erp'}) ?? documentPath + '?erpWorkspace=documents'; },
    get signatureBox() { return window.CoopRoutes?.signature({mode:'erp'}) ?? signaturePath + '?erpWorkspace=signature'; }
  };
  if (window.top !== window.self || /\/erp\/workspace(?:\.html)?\/?$/.test(location.pathname)) return;
  const current = route(location.href);
  if (current) {
    const target=new URL(address(current));
    target.searchParams.set('entry','standalone');
    location.replace(target.href);
  }
})();
