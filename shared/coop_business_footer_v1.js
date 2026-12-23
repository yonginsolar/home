/* v1.0.2 — same-origin page, public business fields only. */
(() => {
  'use strict';
  const node = () => document.querySelector('[data-business-footer]');
  const clean = value => typeof value === 'string' ? value.trim() : '';
  let pending;
  const runtimeHost = () => (document.getElementById('erpBrandTitle')
    ? window.CoopRouteGuard?.getErpRuntimeHost?.(location)
    : window.CoopRouteGuard?.getPublicRuntimeHost?.(location)) || location.hostname;
  function matches(settings, scope) {
    const host = runtimeHost(), id = settings?.business_coop_id || settings?.coop_id;
    if (!id || !clean(settings.coop_name) || (settings.business_host && settings.business_host !== host)) return false;
    if (settings.coop_id && settings.coop_id !== id) return false;
    return !scope || (scope.coop_id === id && (!scope.hostname || scope.hostname === host));
  }
  function syncName(name) {
    if (!name) return;
    document.querySelectorAll('[data-public-coop-name]').forEach(el => { el.textContent = name; });
    document.querySelectorAll('meta[name="coop-tenant-name"],meta[property="og:site_name"]').forEach(el => { el.content = name; });
    const label = document.querySelector('[data-public-page-label]')?.dataset.publicPageLabel;
    if (label) document.title = label + ' | ' + name;
    document.dispatchEvent(new CustomEvent('coop:public-profile',{detail:{name}}));
  }
  function row(parent, label, value, key, link = '') {
    if (!value) return;
    const line = document.createElement('span');
    line.dataset.businessField = key;
    const part = document.createElement(link ? 'a' : 'span');
    if (link) part.href = link;
    if (label) line.append(label + ' ');
    part.textContent = value;
    line.append(part);
    parent.append(line);
  }
  function render(settings, root = node()) {
    if (!root) return;
    root.replaceChildren();
    root.hidden = true;
    if (!matches(settings)) return;
    syncName(clean(settings.coop_name));
    const name = clean(settings.business_name) || clean(settings.coop_name);
    const number = clean(settings.business_number).replace(/[- ]/g,'');
    const phone = clean(settings.business_phone ?? settings.contact_phone);
    const digits = phone.replace(/[^0-9+]/g,'');
    const first = document.createElement('div'), second = document.createElement('div');
    row(first,'',name,'name');
    row(first,'이사장',clean(settings.ceo_name),'ceo');
    if (/^\d{10}$/.test(number)) row(first,'사업자등록번호',number.slice(0,3)+'-'+number.slice(3,5)+'-'+number.slice(5),'number');
    row(second,'사업장 주소',clean(settings.business_address) || clean(settings.contact_address),'address');
    row(second,'전화번호',phone,'phone',/^\+?\d{7,20}$/.test(digits) ? 'tel:'+digits : '');
    if (first.childElementCount) root.append(first);
    if (second.childElementCount) root.append(second);
    if (root.dataset.businessFooter !== 'full') {
      const links = document.createElement('div');
      if (settings.terms_published === true) row(links,'','이용약관','terms','/terms.html');
      if (settings.privacy_published === true) row(links,'','개인정보처리방침','privacy','/privacy.html');
      if (links.childElementCount) root.append(links);
    }
    root.hidden = !root.childElementCount;
  }
  function load() {
    if (!pending) {
      const host = runtimeHost();
      pending = fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/rpc/get_public_home_settings', {
        method:'POST', credentials:'omit', cache:'no-store', body:'{}',
        headers:{'Content-Type':'application/json', apikey:'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h','x-public-host':host},
        signal:AbortSignal.timeout(10000)
      }).then(response => {
        if (!response.ok) throw Error('PUBLIC_SETTINGS');
        return response.json();
      }).then(settings => {
        if (!matches(settings)) throw Error('PUBLIC_SETTINGS');
        return settings;
      });
    }
    return pending;
  }
  function unavailable(root = node(), reload) {
    if (!root) return;
    root.hidden = false;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '사업자정보 다시 불러오기';
    retry.addEventListener('click', () => {
      retry.disabled = true;
      pending = null;
      if (reload) { void reload(); return; }
      if (root.dataset.businessFooter === 'full') window.loadStandaloneFooter?.();
      else show();
    },{once:true});
    root.replaceChildren(retry);
  }
  async function show() {
    const root = node();
    if (!root || root.childElementCount && !root.querySelector('button')) return;
    try { const settings = await load(); render(settings,root); return settings; }
    catch { unavailable(root); }
  }
  window.CoopBusinessFooter = Object.freeze({matches,render,load,show,unavailable});
})();
