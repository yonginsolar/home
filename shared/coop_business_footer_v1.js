/* v1.0.0 — same-origin page, public business fields only. */
(() => {
  'use strict';
  const node = () => document.querySelector('[data-business-footer]');
  const clean = value => typeof value === 'string' ? value.trim() : '';
  let pending;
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
    if (!settings) return;
    const name = clean(settings.business_name) || clean(settings.coop_name);
    const number = clean(settings.business_number).replace(/[- ]/g,'');
    const phone = clean(settings.business_phone ?? settings.contact_phone);
    const digits = phone.replace(/[^0-9+]/g,'');
    const first = document.createElement('div'), second = document.createElement('div');
    row(first,'',name,'name');
    row(first,'대표자',clean(settings.ceo_name),'ceo');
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
      const host = window.CoopRouteGuard?.getPublicRuntimeHost?.(location) || location.hostname;
      pending = fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/rpc/get_public_home_settings', {
        method:'POST', credentials:'omit', cache:'no-store', body:'{}',
        headers:{'Content-Type':'application/json', apikey:'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h','x-public-host':host},
        signal:AbortSignal.timeout(10000)
      }).then(response => {
        if (!response.ok) throw Error('PUBLIC_SETTINGS');
        return response.json();
      });
    }
    return pending;
  }
  function unavailable(root = node()) {
    if (!root) return;
    root.hidden = false;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '사업자정보 다시 불러오기';
    retry.addEventListener('click', () => {
      retry.disabled = true;
      pending = null;
      if (root.dataset.businessFooter === 'full') window.loadStandaloneFooter?.();
      else show();
    },{once:true});
    root.replaceChildren(retry);
  }
  async function show() {
    const root = node();
    if (!root || root.childElementCount && !root.querySelector('button')) return;
    try { render(await load(),root); }
    catch { unavailable(root); }
  }
  window.CoopBusinessFooter = Object.freeze({render,load,show,unavailable});
})();
