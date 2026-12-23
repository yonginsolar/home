/*
Version: v1.0.10
Change: Keep homepage brand names text-only while retaining ERP logos and favicons.
*/
(function applyTenantHead(global) {
  'use strict';

  const host = String(global.location?.hostname || '').trim().toLowerCase().replace(/\.$/, '');
  const citizenHosts = new Set([
    'yonginsun.coopco.kr',
    'yonginsun.kr',
    'www.yonginsun.kr',
    'erp.yonginsun.kr'
  ]);
  const isCitizenTenant = citizenHosts.has(host);
  const activeCoopName = String(document.querySelector('meta[name="coop-tenant-name"]')?.content || '').trim();
  if (activeCoopName) global.__PUBLIC_SITE_COOP_NAME__ = activeCoopName;
  const publicHome = ['/', '/index', '/index.html'].includes(global.location.pathname);
  if (publicHome && !document.documentElement.dataset.coopHomeMain) {
    document.documentElement.dataset.publicTenantPending = 'true';
  }
  if (isCitizenTenant) global.__CITIZEN_SUNLIGHT_TENANT__ = true;

  const favicon = document.createElement('link');
  favicon.rel = 'icon';
  favicon.type = 'image/svg+xml';
  favicon.sizes = 'any';
  favicon.href = '/shared/sun_favicon.svg?v=1.0.0';
  favicon.dataset.tenantFavicon = 'sun';
  if (!document.querySelector('link[rel="icon"][type="image/png"]')) document.head.appendChild(favicon);
  // These two server profiles deliberately do not expose /coop-branding.json.
  const profile = document.querySelector('meta[name="coop-tenant-profile"]')?.content;
  if (!(global.location.pathname.startsWith('/erp/') && (profile === 'unregistered' || profile === 'auth')) && !document.querySelector('script[data-coop-branding]')) {
    const script=document.createElement('script');script.src='/shared/coop_branding.js?v=cf-9a0b15708a486b04239085541cf84175';
    script.integrity='sha384-WXSkq8P4DYXZJvZQz6fG5JqR/fL3eB/YDMaQv9K4Hztx/5cHUUNmiGGqVNUeclmk';script.crossOrigin='anonymous';
    script.defer=true;script.dataset.coopBranding='true';document.head.appendChild(script);
  }

  global.CoopTenantHead = Object.freeze({
    host,
    isCitizenTenant,
    coopName: activeCoopName
  });
})(window);
