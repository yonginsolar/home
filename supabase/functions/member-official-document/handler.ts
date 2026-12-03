import { createClient } from "npm:@supabase/supabase-js@2.112.2";
import { checkDrawnImage, render, type DocumentData } from "./render.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex = (v: ArrayBuffer) => Array.from(new Uint8Array(v), n=>n.toString(16).padStart(2,"0")).join("");
const sha = async (v: Uint8Array) => hex(await crypto.subtle.digest("SHA-256",new Uint8Array(v).buffer));
const fontPath = "https://www.yonginsolar.kr/assets/certificate-fonts/Pretendard-SemiBold.5e1c548732af.ttf";
let fontReady: Promise<Uint8Array>|null = null;
function font() {
  if (!fontReady) fontReady=(async()=>{
    const r=await fetch(fontPath,{redirect:"error",signal:AbortSignal.timeout(8500)});
    if (!r.ok) throw Error("FONT_UNAVAILABLE");
    const b=new Uint8Array(await r.arrayBuffer());
    if (await sha(b)!=="5e1c548732af70873103066c16e1369b9a8a871f0b38c321a1d5bc73e43cea2d") throw Error("FONT_UNAVAILABLE");
    return b;
  })().catch(e=>{fontReady=null;throw e;});
  return fontReady;
}
async function parseBody(r: Request) {
  const reader=r.body?.getReader(); if(!reader)throw Error("BAD_INPUT");
  let total=0;const chunks:Uint8Array[]=[];
  try {
    for(;;){const {value,done}=await reader.read();if(done)break;if(!value)continue;
      total+=value.length;if(total>295000){await reader.cancel();throw Error("BAD_INPUT");}chunks.push(value);}
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(total);let offset=0;for(const b of chunks){bytes.set(b,offset);offset+=b.length;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
function normalizeOrigin(r: Request) {
  let u: URL;
  try { u=new URL(r.headers.get("Origin")||""); } catch { return null; }
  if (u.protocol!=="https:"||u.port||u.username||u.password||u.origin!==r.headers.get("Origin")||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(u.hostname)) return null;
  return u;
}
function imagePath(text: unknown,dir: string) {
  return typeof text==="string"&&text.startsWith(dir+"/")&&text.length<280&&
    !text.includes("..")&&/^[\w\-./]+$/u.test(text) ? text : null;
}

export async function handle(req: Request): Promise<Response> {
  const origin=normalizeOrigin(req);
  if(!origin)return new Response(null,{status:403});
  const headers={ "Access-Control-Allow-Origin":origin.origin,"Vary":"Origin","Cache-Control":"no-store",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-public-host, x-erp-host",
    "Access-Control-Allow-Methods":"POST,OPTIONS","X-Content-Type-Options":"nosniff" };
  const reply=(code: string,status: number)=>Response.json({code},{status,headers});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply("METHOD",405);
  const authz=req.headers.get("Authorization")||"";
  if(!/^Bearer [\w.-]+$/.test(authz))return reply("FORBIDDEN",403);
  let input;
  try{input=await parseBody(req);}catch{return reply("BAD_INPUT",400);}
  const {coop,member,official,kind,id,date,reason,scope,signature,registered}=input||{};
  if(!uuid.test(coop||"")||!uuid.test(member||"")||!["appointment","dividend","resign","submit"].includes(kind)||
    (kind!=="dividend"&&!/^[1-9][0-9]{0,15}$/.test(official||"")))return reply("BAD_INPUT",400);
  const gateway=Deno.env.get("SUPABASE_URL")!, userKey=Deno.env.get("SUPABASE_ANON_KEY")!, serverKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth={persistSession:false,autoRefreshToken:false,detectSessionInUrl:false};
  const host={"x-public-host":origin.hostname};
  const client=createClient(gateway,userKey,{auth,global:{headers:{...host,Authorization:authz}}});
  const admin=createClient(gateway,serverKey,{auth,global:{headers:host}});
  const me=await client.auth.getUser(authz.slice(7));
  if(me.error||!me.data.user)return reply("FORBIDDEN",403);
  const actor=me.data.user.id;
  const ownerArgs={p_coop:coop,p_member:member};
  const base={...ownerArgs,p_official:kind==="dividend"?null:official,p_kind:kind==="submit"?"resign":kind};
  try {
    // A lost success response is recoverable without generating or mutating a second document.
    if(kind==="submit"&&uuid.test(id||"")){
      const prior=await client.rpc("member_official_resignation_document",{...ownerArgs,p_id:id});
      if(typeof prior.data==="string"&&prior.data===`${coop}/resignations/${official}/portal-${id}.pdf`)
        return Response.json({id},{headers});
    }
    const confirmed=await client.rpc("member_get_official_document_payload",base);
    if(confirmed.error||!confirmed.data)return reply("UNAVAILABLE",confirmed.error?.code==="42501"?403:409);
    const d=confirmed.data as DocumentData & {identity?: unknown; acting_chair?: string; signature_available?: boolean};
    if(d.coop!==coop||d.member!==member)return reply("FORBIDDEN",403);
    async function artFor(p_kind: string) {
      const {data,error}=await admin.rpc("member_official_private_asset",{...ownerArgs,p_actor:actor,p_official:base.p_official,p_kind});
      const isSeal=p_kind!=="signature", dir=isSeal?"company-seals":"official_seals", path=imagePath(data,dir);
      if(error||!path)throw Error(isSeal?"SEAL_UNAVAILABLE":"INVALID_SIGNATURE");
      const found=await admin.storage.from("attachments").download(path);
      if(found.error||!found.data?.size||found.data.size>5000000)throw Error(isSeal?"SEAL_UNAVAILABLE":"INVALID_SIGNATURE");
      const bytes=new Uint8Array(await found.data.arrayBuffer());
      if(bytes[0]!==137&&!(bytes[0]===255&&bytes[1]===216))throw Error("INVALID_ARTWORK");
      return bytes;
    }
    if(kind==="appointment"||kind==="dividend"){
      if(kind==="dividend"&&!d.rows?.length)return reply("NO_PAID_DIVIDEND",409);
      const [face,art]=await Promise.all([font(),artFor(kind==="dividend"?"dividend_seal":"seal")]);
      const bytes=await render(kind,d,face,art);
      const again=await client.rpc("member_get_official_document_payload",base);
      if(again.error||JSON.stringify(again.data)!==JSON.stringify(confirmed.data))return reply("UNAVAILABLE",409);
      return new Response(new Uint8Array(bytes).buffer,{headers:{...headers,"Content-Type":"application/pdf"}});
    }
    if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<(d.term_start||"")||date>(d.term_end||"")||
      !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
      typeof reason!=="string"||![...reason.trim()].length||[...reason.trim()].length>300||
      (d.role==="이사장"?!["chair_only","chair_and_director"].includes(scope):scope!==null&&scope!==undefined)||
      (kind==="submit"&&!uuid.test(id||"")))return reply("BAD_INPUT",400);
    let ink:Uint8Array|undefined;
    if(registered===true){
      if(d.signature_available!==true||signature)return reply("INVALID_SIGNATURE",400);
      ink=await artFor("signature");
    }else if(signature!==null&&signature!==undefined){
      if(typeof signature!=="string"||!/^data:image\/png;base64,[A-Za-z0-9+/=]{1,270000}$/.test(signature))
        return reply("INVALID_SIGNATURE",400);
      ink=Uint8Array.from(atob(signature.slice(22)),s=>s.charCodeAt(0));
      try{checkDrawnImage(ink);}catch{return reply("INVALID_SIGNATURE",400);}
    }
    if(kind==="submit"&&!ink)return reply("INVALID_SIGNATURE",400);
    const values={date,reason:reason.trim(),scope:scope||null};
    const bytes=await render("resign",d,await font(),ink,values);
    if(kind==="resign"){
      const again=await client.rpc("member_get_official_document_payload",base);
      if(again.error||JSON.stringify(again.data)!==JSON.stringify(confirmed.data))return reply("UNAVAILABLE",409);
      return new Response(new Uint8Array(bytes).buffer,{headers:{...headers,"Content-Type":"application/pdf"}});
    }
    const intent=await sha(new TextEncoder().encode(JSON.stringify([actor,coop,member,official,id,values,d.identity,d.name,d.birth,d.acting_chair,await sha(ink!)])));
    const path=`${coop}/resignations/${official}/portal-${id}.pdf`;
    const stored=await admin.storage.from("official-documents").upload(path,new Uint8Array(bytes),{
      contentType:"application/pdf",upsert:false,cacheControl:"0",metadata:{portal_intent:intent}});
    if(stored.error&&!/already exists|Duplicate/i.test(stored.error.message))return reply("DOCUMENT_UNAVAILABLE",503);
    const saved=await admin.rpc("member_submit_official_resignation",{...ownerArgs,p_actor:actor,p_official:official,
      p_id:id,p_date:date,p_reason:values.reason,p_scope:values.scope,p_acting:d.acting_chair||null,
      p_identity:d.identity,p_name:d.name,p_intent:intent});
    if(saved.error||saved.data!==id)return reply("UNAVAILABLE",409);
    return Response.json({id},{headers});
  }catch(e){
    const message=(e as Error)?.message;
    if(message==="SEAL_UNAVAILABLE")return reply("SEAL_UNAVAILABLE",409);
    if(message==="INVALID_SIGNATURE")return reply("INVALID_SIGNATURE",400);
    return reply("DOCUMENT_UNAVAILABLE",503);
  }
}
