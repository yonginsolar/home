/* ERP shell only: projected counts, never raw RPC rows or persistent storage. */
(() => {
  'use strict';
  const screens = new Set(['approval', 'home']);
  const taskKeys = new Set(['approval','signup','extra_capital','member','insurance','receipts','inventory','material',
    'tax','contract_target','contract_missing','contract_terms','contract_signatures','badge_reply','assembly_audit']);
  const approvalTabs = new Set(['draft','todo','pending','history','upcoming','review']);
  const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 1e8 ? n : undefined;
  function copyCounts(value, keys) {
    return Object.fromEntries(keys.flatMap(k => count(value?.[k]) === undefined ? [] : [[k, value[k]]]));
  }
  function project(screen, value) {
    if (!value || typeof value !== 'object') return null;
    if (screen === 'approval') {
      const result = copyCounts(value, ['todo_count','pending_count','history_count']);
      if (result.todo_count === undefined) return null;
      if (approvalTabs.has(value.active_tab)) result.active_tab = value.active_tab;
      return result;
    }
    if (screen === 'home' && Array.isArray(value.items)) {
      const items = value.items.slice(0, 40).flatMap(x => taskKeys.has(x?.key) && count(x?.count) !== undefined
        ? [{key:x.key,count:x.count}] : []);
      return {items};
    }
    return null;
  }
  function create({now=Date.now, ttl=180000}={}) {
    const values=new Map();
    let scope='', generation=0;
    const key = screen => screens.has(screen) && scope ? scope+'|'+screen+'|1' : '';
    function reset(actor='', coop='') {
      scope=actor && coop ? JSON.stringify([actor,coop]) : '';
      generation++;values.clear();
    }
    function begin(screen) { return key(screen) ? Object.freeze({key:key(screen),screen,generation}) : null; }
    function write(ticket, value) {
      if (!ticket || ticket.generation!==generation || !key(ticket.screen) || key(ticket.screen)!==ticket.key) return false;
      const safe=project(ticket.screen,value);
      if (!safe) return false;
      values.set(ticket.key,{value:safe,at:now()});
      return true;
    }
    function get(screen) {
      const k=key(screen), cached=values.get(k);
      if (!cached) return null;
      const age=now()-cached.at;
      if (age<0||age>ttl) {values.delete(k);return null;}
      return structuredClone(cached.value);
    }
    function invalidate() { generation++;values.clear(); }
    return Object.freeze({reset,begin,write,get,invalidate});
  }
  globalThis.ErpSwrCache=Object.freeze({create});
})();
