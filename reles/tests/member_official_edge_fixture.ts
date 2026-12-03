import { handle } from "../../supabase/functions/member-official-document/handler.ts";
import { PNG } from "npm:pngjs@7.0.0";
import { strict as assert } from "node:assert";

const base="https://supabase.fixture.invalid", origin="https://portal.fixture.invalid";
const actor="10000000-0000-0000-0000-000000000001",coop="20000000-0000-0000-0000-000000000001",
 member="30000000-0000-0000-0000-000000000001",id="40000000-0000-0000-0000-000000000001";
const user={id:actor,app_metadata:{},user_metadata:{},aud:"authenticated",created_at:"2026-01-01"};
Deno.env.set("SUPABASE_URL",base);Deno.env.set("SUPABASE_ANON_KEY","fixture-anon");Deno.env.set("SUPABASE_SERVICE_ROLE_KEY","fixture-service");
const sig=new PNG({width:140,height:60});sig.data.fill(0);
for(let i=8;i<115;i++)for(let y=20;y<23;y++)sig.data[(y*140+i)*4+3]=255;
const img=new Uint8Array(PNG.sync.write(sig)),font=await Deno.readFile("assets/certificate-fonts/Pretendard-SemiBold.5e1c548732af.ttf");
const ink="data:image/png;base64,"+btoa(String.fromCharCode(...img));
let uploaded=0,saved=0,privateReads=0,document=false;
const requests:string[]=[];
globalThis.fetch=async (resource,init)=>{
 const r=new Request(resource,init),u=new URL(r.url);
 requests.push(r.method+" "+u.pathname);
 if(u.hostname==="www.yonginsolar.kr"){
  assert.match(u.pathname,/Pretendard/);return new Response(font);
 }
 assert.equal(u.origin,base);
 if(u.pathname==="/auth/v1/user"){
  if(r.headers.get("authorization")!=="Bearer fixture-user")return Response.json({message:"denied"},{status:401});
  return Response.json(user);
 }
 if(u.pathname.startsWith("/rest/v1/rpc/")){
  assert.equal(r.headers.get("x-public-host"),new URL(origin).hostname);
  const args=await r.json();
  assert.equal(args.p_coop,coop);
  if(args.p_member!==member)return Response.json({code:"42501",message:"denied"},{status:403});
  const f=u.pathname.split("/").at(-1);
  if(f==="member_get_official_document_payload")return Response.json({coop,member,name:"가상 조합원",member_no:"TEST-1",coop_name:"가상조합",today:"2026-12-03",
   role:"이사장",term_start:"2025-01-01",term_end:"2028-01-01",identity:["101"],acting_chair:null,signature_available:true,
   chair:"가상 이사장",basis:"정관 제47조",rows:[{fiscal_year:2025,paid_on:"2026-01-01",gross:3000,tax:300,net:2700}]});
  if(f==="member_official_private_asset"){
   assert.equal(r.headers.get("authorization"),"Bearer fixture-service");assert.equal(args.p_actor,actor);
   privateReads++;return Response.json(args.p_kind==="seal"?"company-seals/fixture.png":"official_seals/fixture.png");
  }
  if(f==="member_official_resignation_document")return Response.json(document?`${coop}/resignations/101/portal-${id}.pdf`:null);
  if(f==="member_submit_official_resignation"){
   assert.equal(r.headers.get("authorization"),"Bearer fixture-service");
   assert.equal(args.p_actor,actor);assert.equal(args.p_id,id);assert.match(args.p_intent,/^[0-9a-f]{64}$/);
   assert.equal(args.p_scope,"chair_only");assert.equal(uploaded,1);saved++;document=true;
   return Response.json(id);
  }
 }
 if(u.pathname.startsWith("/storage/v1/object/")&&u.pathname.includes("/attachments/"))
  return new Response(img,{headers:{"Content-Type":"image/png"}});
 if(r.method==="POST"&&u.pathname.startsWith("/storage/v1/object/official-documents/")){
  assert.equal(r.headers.get("authorization"),"Bearer fixture-service");
  assert.equal(r.headers.get("x-upsert"),"false");assert.match(u.pathname,/portal-40000000/);
  assert.ok(r.headers.get("x-metadata"));assert.ok((await r.arrayBuffer()).byteLength>1000);
  uploaded++;return Response.json({Key:"official-documents/fixture",Id:id});
 }
 throw Error("Unexpected synthetic call "+u.pathname);
};
const query=(data:Record<string,unknown>,token="fixture-user")=>handle(new Request("https://edge.fixture.invalid/",{
 method:"POST",headers:{"content-type":"application/json",Authorization:"Bearer "+token,Origin:origin},body:JSON.stringify({coop,member,official:"101",...data})}));
assert.equal((await query({kind:"dividend"},"wrong")).status,403);
assert.equal((await query({kind:"appointment",member:"30000000-0000-0000-0000-000000000003"})).status,403);
const res=await query({kind:"appointment"});assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"no-store");
assert.equal(new TextDecoder().decode((new Uint8Array(await res.arrayBuffer())).slice(0,5)),"%PDF-");
assert.equal(privateReads,1);
const resignation={date:"2026-12-03",reason:"가상 사임",scope:"chair_only",id};
assert.equal((await query({...resignation,kind:"submit",signature:"invalid"})).status,400);
assert.equal(uploaded,0);
const draft=await query({...resignation,kind:"resign",registered:true});assert.equal(draft.status,200);assert.equal(uploaded,0);
const success=await query({...resignation,kind:"submit",signature:ink});assert.equal(success.status,200);assert.equal(saved,1);
assert.deepEqual(await (await query({...resignation,kind:"submit",signature:ink})).json(),{id});
assert.equal(uploaded,1);assert.equal(saved,1);
console.log("PASS Edge: owner authorization, proof-only PDF, stamp, saved signature, invalid signature and one submit/retry (stub only)");
