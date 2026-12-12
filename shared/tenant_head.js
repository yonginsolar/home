/*
Version: v1.0.9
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
  const hwaseongHosts = new Set(['hcrec.kr', 'www.hcrec.kr', 'erp.hcrec.kr']);
  const serverCoopName = String(document.querySelector('meta[name="coop-tenant-name"]')?.content || '').trim();
  const activeCoopName = serverCoopName || (hwaseongHosts.has(host) ? '화성시민재생에너지발전협동조합' : (isCitizenTenant ? '용인시민햇빛발전협동조합' : ''));
  if (activeCoopName) global.__PUBLIC_SITE_COOP_NAME__ = activeCoopName;
  const oldName = '용인모두의햇빛협동조합';
  const publicHome = ['/', '/index.html'].includes(global.location.pathname);
  if (publicHome && activeCoopName && activeCoopName !== oldName) {
    document.documentElement.dataset.publicTenantPending = 'true';
  }
  const coopName = '용인시민햇빛발전협동조합';

  function replaceLegacyText(value) {
    return String(value || '')
      .replaceAll(oldName, coopName)
      .replaceAll('https://www.yonginsolar.kr', global.location.origin)
      .replaceAll('https://yonginsolar.kr', global.location.origin);
  }

  if (isCitizenTenant) {
    global.__PUBLIC_SITE_COOP_NAME__ = coopName;
    global.__CITIZEN_SUNLIGHT_TENANT__ = true;
    document.title = replaceLegacyText(document.title);

    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.href = `${global.location.origin}${global.location.pathname || '/'}`;

    document.querySelectorAll('meta[content]').forEach((meta) => {
      const key = String(meta.getAttribute('name') || meta.getAttribute('property') || '').toLowerCase();
      if (key === 'og:image' || key === 'twitter:image') {
        meta.setAttribute('content', 'https://yonginsun.kr/shared/sun_share.png?v=20260916-1');
        return;
      }
      const content = meta.getAttribute('content');
      if (content) meta.setAttribute('content', replaceLegacyText(content));
    });

    document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
      script.textContent = replaceLegacyText(script.textContent);
    });
  }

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
