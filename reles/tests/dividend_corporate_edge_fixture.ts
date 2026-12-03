import { strict as assert } from "node:assert";
import { PNG } from "npm:pngjs@7.0.0";
import { handle } from "../../supabase/functions/member-official-document/handler.ts";
const font=await Deno.readFile("assets/certificate-fonts/Pretendard-SemiBold.5e1c548732af.ttf");
const seal=new PNG({width:3,height:3});seal.data.fill(150);
const bytes=PNG.sync.write(seal);
Deno.env.set("SUPABASE_URL","https://fixture.supabase.invalid");
Deno.env.set("SUPABASE_ANON_KEY","local-fixture-anon");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY","local-fixture-service");
const coop="11111111-1111-4111-8111-111111111111", member="11111111-1111-4111-8111-111111111112", actor="11111111-1111-4111-8111-111111111113";
const origin="https://fixture.member.invalid";
const payload={coop,member,member_no:"SYNTHETIC",member_type:"단체",name:"가상 내국법인",coop_name:"가상 조합",today:"2026-12-03",business_number:"0018123456",corp_number:"0101111234567",
 rows:[{fiscal_year:2025,paid_on:"2026-01-12",gross:30000,net:30000,tax:0,domestic_corp_excluded:true}]};
let mode="", seq=0;
const calls:string[]=[];
const native=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const req=new Request(input,init), u=new URL(req.url);
 if(u.origin==="https://www.yonginsolar.kr"){
  assert.match(u.pathname,/^\/assets\/certificate-fonts\//);
  return new Response(font);
 }
 assert.equal(u.origin,"https://fixture.supabase.invalid");
 assert.equal(req.headers.get("x-public-host"),"fixture.member.invalid");
 const isUser=req.headers.get("authorization")==="Bearer fixture-test-jwt";
 calls.push(u.pathname);
 if(u.pathname==="/auth/v1/user"){
  assert.ok(isUser);
  return Response.json({id:actor,aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-01-10"});
 }
 if(u.pathname.endsWith("/member_get_official_document_payload")){
  assert.ok(isUser);
  const p=await req.json();
  assert.equal(p.p_coop,coop);assert.equal(p.p_member,member);
  if(p.p_kind!=="dividend"||mode==="deny")return Response.json({message:"OFFICIAL_PORTAL_FORBIDDEN",code:"42501"},{status:403});
  assert.equal(p.p_official,null);
  seq++;
  return Response.json(mode==="unpaid"?{...payload,rows:[]}:mode==="revoke"&&seq===2?{...payload,member_no:"CHANGED"}:payload);
 }
 if(u.pathname.endsWith("/member_official_private_asset")){
  assert.equal(isUser,false);
  const p=await req.json();
  assert.equal(p.p_kind,"dividend_seal");
  assert.equal(p.p_actor,actor);assert.equal(p.p_coop,coop);assert.equal(p.p_member,member);assert.equal(p.p_official,null);
  return Response.json("company-seals/"+coop+"/fixture.png");
 }
 if(u.pathname.startsWith("/storage/v1/object/")){
  assert.equal(isUser,false);
  assert.ok(u.pathname.endsWith("attachments/company-seals/"+coop+"/fixture.png"));
  assert.equal(req.method,"GET");
  return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"image/png"}});
 }
 throw Error("Unexpected fixture request "+req.url);
};
function query(kind="dividend",withToken=true) {
 const h:HeadersInit={Origin:origin,"Content-Type":"application/json"};
 if(withToken)h.Authorization="Bearer fixture-test-jwt";
 return new Request("https://fixture.supabase.invalid/functions/v1/member-official-document",{method:"POST",headers:h,body:JSON.stringify({coop,member,kind,official:"12"})});
}
try {
 for(const [name,kind,withToken,status] of [["ok","dividend",true,200],["unpaid","dividend",true,409],["deny","dividend",true,403],
  ["revoke","dividend",true,409],["group-appointment","appointment",true,403],["group-resignation","resign",true,403],["signed-out","dividend",false,403]] as const){
  mode=name;seq=0;calls.length=0;
  const response=await handle(query(kind,withToken));
  assert.equal(response.status,status,name);
  assert.equal(response.headers.get("cache-control"),"no-store");
  if(name==="ok"){
   assert.equal(response.headers.get("content-type"),"application/pdf");
   assert.equal(new TextDecoder().decode((await response.bytes()).slice(0,5)),"%PDF-");
  }
  const expectAsset=["ok","revoke"].includes(name);
  assert.equal(calls.filter(p=>p.endsWith("member_official_private_asset")).length,Number(expectAsset));
  assert.equal(calls.filter(p=>p.includes("/storage/")).length,Number(expectAsset));
  assert.equal(seq,expectAsset?2:name==="unpaid"?1:0);
 }
 console.log("7 isolated Edge handler paths: PDF, private seal, recheck, revoked, unpaid, wrong document, signed out");
} finally {globalThis.fetch=native;}
