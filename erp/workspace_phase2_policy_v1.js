/* Pure route, lease and transport policy for persistent ERP workspaces. */
(() => {
  'use strict';
  const maxAge=300000, minTokenLife=12000;
  function fresh(access, actor, coop, epoch, now=Date.now()) {
    const elapsed=now-(access?.checkedAt||0);
    return !!actor && !!coop && access?.id===actor && access.runtime?.coop_id===coop
      && access.epoch===epoch && elapsed>=0 && elapsed<maxAge && access.expiresAt-now>minTokenLife;
  }
  function fastRoute(value, base) {
    try {
      const u=new URL(value,base), own=new URL(base);
      if(u.origin!==own.origin||u.username||u.password||u.hash)return '';
      const path=u.pathname.replace(/\.html$/,'');
      const q=u.searchParams;
      if (['/erp/','/erp','/erp/index'].includes(path) && !u.search) return 'home';
      if (['/erp/approval','/erp/accounting','/erp/mypage','/minutes/meeting_workspace'].includes(path) && !u.search)
        return path.split('/').pop();
      if (path==='/erp/admin_member'&&q.get('scope')==='member_admin'
          && [...q.keys()].every(k=>['scope','tab'].includes(k)&&q.getAll(k).length===1))return 'admin_member';
      if (path==='/minutes/minutes_view'&&q.get('erpWorkspace')==='documents'&&q.size===1)return 'documents';
      return '';
    } catch (_) {return '';}
  }
  function prefetchUrl(value, base) {
    const screen=fastRoute(value,base);
    if(!screen||screen==='home')return '';
    const url=new URL(value,base);
    url.pathname=url.pathname.replace(/\.html$/,'');
    if(screen==='admin_member'&&url.searchParams.has('tab')&&url.searchParams.get('tab')!=='dashboard')return '';
    return url.href;
  }
  // Exact operation semantics are preserved: only classification for volatile UI hints.
  const readsPreservingHints = new Set(['erp_get_approval_bootstrap_summary','erp_get_home_dashboard_snapshot',
    'get_my_erp_runtime','erp_get_my_effective_permissions','erp_get_bound_login_employee']);
  const knownMutation=/^(?:set|save|insert|delete|remove|update|upsert|register|submit|approve|reject|complete|confirm|cancel|revert|reverse|apply|publish|unpublish|record|mark|issue|finalize|link|unlink|import|grant|revoke|write|create|wipe|replace)(?:_|$)/;
  function classifyTransport(url, method, status) {
    if (!url || url.protocol!=='https:'||url.hostname!=='ifdqlwxgqgsvnawmhlfc.supabase.co')return '';
    if (!/^\/(?:rest|auth|storage|functions)\/v1\//.test(url.pathname))return '';
    if (status===401||status===403)return 'denied';
    if (status<200||status>=300)return '';
    const verb=String(method||'GET').toUpperCase();
    if(['PUT','PATCH','DELETE'].includes(verb))return 'write';
    if(verb!=='POST')return '';
    if(/^\/(?:rest\/v1\/(?!rpc\/)|storage\/v1\/object\/)/.test(url.pathname))return 'write';
    const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/)?.[1];
    if(!rpc||readsPreservingHints.has(rpc))return '';
    return rpc.split('_').some((_,i,words)=>knownMutation.test(words.slice(i).join('_'))) ? 'write' : '';
  }
  globalThis.ErpWorkspacePhase2=Object.freeze({fresh,fastRoute,prefetchUrl,classifyTransport,maxAge});
})();
