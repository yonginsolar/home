import { withSupabase } from 'npm:@supabase/server@1.9.0';

const pathPattern = /^coopco-promo\/(?:shared|[a-f0-9-]{36})\/[a-f0-9-]{36}\.(jpg|png|webp)$/;
const types: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

Deno.serve(async (req) => {
  const forwarded: Record<string,string> = {};
  for (const k of ['x-erp-host', 'x-public-host']) {
    const host = req.headers.get(k) ?? '';
    if (/^[a-z0-9.-]{1,253}$/i.test(host)) forwarded[k] = host;
  }
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-erp-host, x-public-host',
    'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  };
  const serve = withSupabase({ auth: 'user', cors: { headers: cors }, supabaseOptions: {global:{headers:forwarded}} }, async (request, context) => {
    const headers = { ...cors, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
    const fail = (status: number) => new Response(null, { status, headers });
    if (!['GET','DELETE'].includes(request.method)) return fail(405);
    const path = new URL(request.url).searchParams.get('path') ?? '';
    const match = pathPattern.exec(path);
    if (!match) return fail(404);
    const { data: identity, error: authError } = await context.supabase.auth.getUser();
    if (authError || !identity.user || identity.user.is_anonymous) return fail(401);
    if (request.method==='DELETE') {
      const { data, error } = await context.supabase.rpc('coopco_promo_retire_image',{p_path:path});
      if (error) return fail(404);
      if (data!==true) return fail(409);
      const deleted=await context.supabaseAdmin.storage.from('attachments').remove([path]);
      return fail(deleted.error?503:204);
    }
    const { data: allowed, error } = await context.supabase.rpc('coopco_promo_image_access', { p_path: path });
    if (error || allowed !== true) return fail(404);
    const { data: blob, error: storageError } = await context.supabaseAdmin.storage.from('attachments').download(path);
    if (storageError || !blob || blob.size > 5*1024*1024 || blob.type !== types[match[1]]) return fail(404);
    // Recheck in case the post was taken down or consent was revoked during the download.
    const again = await context.supabase.rpc('coopco_promo_image_access', { p_path: path });
    if (again.error || again.data !== true) return fail(404);
    return new Response(blob, { headers: { ...headers, 'Content-Type': types[match[1]] } });
  });
  return serve(req);
});
