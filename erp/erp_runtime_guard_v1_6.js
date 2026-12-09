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
