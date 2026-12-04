import assert from 'node:assert/strict';
import {createBoardPdfHandler} from '../../supabase/functions/erp-board-material-pdf/handler.mjs';
const baseUrl='https://supabase.invalid',origin='https://tenant.invalid';
const minute_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',attachment_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const path='cccccccc-cccc-4ccc-8ccc-cccccccccccc/dddddddd-dddd-4ddd-8ddd-dddddddddddd/'+attachment_id+'.pdf';
let entitled=true, pathOverride=path, storageReads=0, rpcReads=0;
const bytes='%PDF-1.4\nsynthetic';
const handler=createBoardPdfHandler({baseUrl,publicKey:'pub',serviceKey:'priv',fetcher:async(url,init)=>{
  if(url===baseUrl+'/rest/v1/rpc/get_board_meeting_material_files'){
    rpcReads++;assert.equal(init.headers.authorization,'Bearer synthetic.token');
    assert.equal(init.headers['x-public-host'],'tenant.invalid');
    assert.deepEqual(JSON.parse(init.body),{p_minute_id:minute_id,p_attachment_id:attachment_id});
    return entitled?Response.json({id:attachment_id,size:bytes.length,storage_path:pathOverride}):Response.json({},{status:403});
  }
  storageReads++;assert.equal(url,baseUrl+'/storage/v1/object/authenticated/meeting-package-files/'+path);
  assert.equal(init.headers.authorization,'Bearer priv');
  return new Response(bytes,{headers:{'content-type':'application/pdf','content-length':String(bytes.length)}});
}});
const make=(headers={},input={minute_id,attachment_id})=>new Request(origin,{method:'POST',
  headers:{origin,authorization:'Bearer synthetic.token','x-public-host':'tenant.invalid',...headers},body:JSON.stringify(input)});
assert.equal((await handler(make({authorization:''}))).status,401);
assert.equal((await handler(make({'x-erp-host':'other-tenant.invalid'}))).status,403);
assert.equal((await handler(make({}, {minute_id,attachment_id:'invalid'}))).status,400);
assert.equal(rpcReads,0);assert.equal(storageReads,0);
const pass=await handler(make());
assert.equal(pass.status,200);assert.equal(pass.headers.get('content-type'),'application/pdf');
assert.match(pass.headers.get('cache-control'),/private, no-store/);
assert.equal(await pass.text(),bytes);assert.equal(storageReads,1);
entitled=false;assert.equal((await handler(make())).status,404);assert.equal(storageReads,1);
entitled=true;pathOverride='../other/private.pdf';
assert.equal((await handler(make())).status,404);assert.equal(storageReads,1);
console.log('PASS PDF gateway: authorized bytes; no token URL, no-store, no foreign host, no replay after revocation, invalid key fails closed');
