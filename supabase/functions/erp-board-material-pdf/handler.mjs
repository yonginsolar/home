const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const ID = new RegExp('^'+uuid+'$','i');
const PATH = new RegExp('^'+uuid+'/'+uuid+'/'+uuid+'[.]pdf$','i');

export function createBoardPdfHandler({baseUrl, publicKey, serviceKey, fetcher=fetch}) {
  return async request => {
    const headers=new Headers({
      'Cache-Control':'private, no-store, max-age=0','Content-Type':'application/json; charset=utf-8',
      'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, noarchive','Vary':'Origin, Authorization'
    });
    const respond=(status,error)=>new Response(error?JSON.stringify({error}):null,{status,headers});
    const origin=request.headers.get('origin')||'';
    let host;
    try {
      const url=new URL(origin);
      if(url.protocol!=='https:'||url.origin!==origin||url.port)return respond(403,'ORIGIN');
      host=url.hostname;
    } catch { return respond(403,'ORIGIN'); }
    headers.set('Access-Control-Allow-Origin',origin);
    headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers','authorization, apikey, content-type, x-client-info, x-public-host, x-erp-host');
    if(request.method==='OPTIONS')return respond(204);
    if(request.method!=='POST')return respond(405,'METHOD');
    const authorization=request.headers.get('authorization')||'';
    if(!/^Bearer [\w.-]+$/.test(authorization)||authorization.length>8192)return respond(401,'AUTH');
    // Never let a browser request an attachment under another origin's tenant header.
    const erp=request.headers.get('x-erp-host')||'';
    const portal=request.headers.get('x-public-host')||'';
    if((erp&&erp!==host)||(portal&&portal!==host))return respond(403,'ORIGIN');
    if(!baseUrl||!publicKey||!serviceKey)return respond(503,'CONFIG');
    if(Number(request.headers.get('content-length')||0)>512)return respond(413,'SIZE');
    let input;
    try {
      const body=await request.text();
      if(body.length>512)return respond(413,'SIZE');
      input=JSON.parse(body);
    } catch { return respond(400,'REQUEST'); }
    if(typeof input?.minute_id!=='string'||typeof input?.attachment_id!=='string'
      ||!ID.test(input.minute_id)||!ID.test(input.attachment_id))return respond(400,'REQUEST');
    const revision=input.revision;
    if(revision!==undefined&&(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)))return respond(400,'REQUEST');
    let file;
    try {
      const rpc=revision?'erp_board_material_read':'get_board_meeting_material_files';
      const args={p_minute_id:input.minute_id,p_attachment_id:input.attachment_id};
      if(revision)args.p_revision=revision;
      const check=await fetcher(baseUrl+'/rest/v1/rpc/'+rpc,{
        method:'POST',headers:{authorization,apikey:publicKey,'content-type':'application/json',
          'x-public-host':host,...(erp?{'x-erp-host':host}:{})},
        body:JSON.stringify(args),
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
      });
      if(check.status===401)return respond(401,'AUTH');
      if(revision&&check.status===409)return respond(409,'REVISION_CHANGED');
      if(!check.ok)return respond(check.status===403?404:503,check.status===403?'FILE':'ACCESS');
      file=await check.json();
    } catch { return respond(503,'ACCESS'); }
    if(file?.id!==input.attachment_id||!PATH.test(file.storage_path)||!Number.isInteger(file.size)
      ||file.size<1||file.size>20*1024*1024)return respond(404,'FILE');
    try {
      const result=await fetcher(baseUrl+'/storage/v1/object/authenticated/meeting-package-files/'+file.storage_path,{
        headers:{authorization:'Bearer '+serviceKey,apikey:serviceKey},
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)
      });
      if(!result.ok||!result.body)return respond(result.status===404?404:503,'FILE');
      if(!/^application\/pdf(?:;|$)/i.test(result.headers.get('content-type')||''))return respond(404,'FILE');
      const length=result.headers.get('content-length');
      if(length&&Number(length)!==file.size)return respond(404,'FILE');
      headers.set('Content-Type','application/pdf');
      headers.set('Content-Disposition','attachment; filename="board-attachment.pdf"');
      return new Response(result.body,{status:200,headers});
    } catch { return respond(503,'FILE'); }
  };
}
