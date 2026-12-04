// The bundle has no public assets. Every read uses the existing ERP permission
// lookup with the caller's JWT and checks the tenant against the requested view.
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PATH = '/erp/assets/registry-guide/resign-20261204/';
const FILE = /^(?:s\d{2}(?:_empty)?|pdf[14])\.png$/;

export function canReadRegistryGuide(runtime, coop) {
  return runtime?.coop_id === coop && runtime.is_active === true
    && runtime.modules?.member_admin !== false
    && Array.isArray(runtime.effective_permissions) && runtime.effective_permissions.includes('member.admin')
    && (!Array.isArray(runtime.base_effective_permissions) || runtime.base_effective_permissions.includes('member.admin'))
    && (runtime.runtime_profile !== 'site_member' || runtime.module_access?.member_admin === true);
}

export function createRegistryMediaHandler({baseUrl, publicKey, media, fetcher = fetch}) {
  return async req => {
    const headers = new Headers({
      'cache-control':'private, no-store, max-age=0',
      'content-type':'application/json; charset=utf-8',
      'x-content-type-options':'nosniff',
      'x-robots-tag':'noindex, noarchive',
      'vary':'Origin, Authorization',
    });
    const answer = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), {status, headers});
    let origin;
    try { origin = new URL(req.headers.get('origin')); } catch { return answer(403, {error:'ORIGIN'}); }
    if (origin.protocol !== 'https:' || origin.origin !== req.headers.get('origin')) return answer(403, {error:'ORIGIN'});
    headers.set('access-control-allow-origin', origin.origin);
    headers.set('access-control-allow-methods', 'POST, OPTIONS');
    headers.set('access-control-allow-headers', 'authorization, apikey, content-type, x-erp-host');
    if (req.method === 'OPTIONS') return answer(204);
    if (req.method !== 'POST') return answer(405, {error:'METHOD'});
    const auth = req.headers.get('authorization') || '';
    if (!/^Bearer [A-Za-z0-9_\-.]+$/.test(auth) || auth.length > 8192) return answer(401, {error:'AUTH'});
    if (req.headers.get('x-erp-host') !== origin.hostname) return answer(403, {error:'ORIGIN'});
    if (!baseUrl || !publicKey) return answer(503, {error:'CONFIG'});
    const size = Number(req.headers.get('content-length') || 0);
    if (size > 2048) return answer(413, {error:'SIZE'});
    let input;
    try {
      const raw = await req.text();
      if (raw.length > 2048) return answer(413, {error:'SIZE'});
      input = JSON.parse(raw);
    } catch { return answer(400, {error:'BODY'}); }
    const coop = input?.coop, files = input?.files;
    if (!UUID.test(coop || '') || !Array.isArray(files) || files.length < 1 || files.length > 12
        || new Set(files).size !== files.length
        || files.some(file => typeof file !== 'string' || !file.startsWith(PATH) || !FILE.test(file.slice(PATH.length)))) {
      return answer(400, {error:'BODY'});
    }
    let runtime;
    try {
      const check = await fetcher(baseUrl+'/rest/v1/rpc/get_my_erp_runtime', {
        method:'POST', headers:{authorization:auth, apikey:publicKey, 'x-erp-host':origin.hostname, 'content-type':'application/json'},
        body:'{}', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(8000),
      });
      if (check.status === 401) return answer(401, {error:'AUTH'});
      if (!check.ok) return answer(check.status === 403 ? 403 : 503, {error:'ACCESS'});
      runtime = await check.json();
    } catch { return answer(503, {error:'ACCESS'}); }
    if (!canReadRegistryGuide(runtime, coop)) return answer(403, {error:'SCOPE'});
    // No storage URL, signed URL or privileged token is sent to the browser.
    const payload = {};
    for (const key of files) {
      if (!Object.hasOwn(media, key) || typeof media[key] !== 'string') return answer(404, {error:'FILE'});
      payload[key] = media[key];
    }
    return answer(200, {files:payload});
  };
}
