import { createClient } from "npm:@supabase/supabase-js@2.112.2";

const hub="https://coopco.kr";
const origins=new Set([hub,"https://www.yonginsolar.kr","https://hcrec.kr"]);
const path="/coopco-connect";
const fixed=/^[A-Za-z0-9_-]{43}$/;
const varied=/^[A-Za-z0-9_-]{43,128}$/;
const authOptions={persistSession:false,autoRefreshToken:false,detectSessionInUrl:false};
const encoder=new TextEncoder();
const issueToken=()=> btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const hash=async (v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(v))),x=>x.toString(16).padStart(2,"0")).join("");

type Input=Record<string,unknown>;
async function json(req:Request):Promise<Input|null>{
  if(!req.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))return null;
  const reader=req.body?.getReader();
  if(!reader)return null;
  const chunks:Uint8Array[]=[];let size=0;
  while(true){
    const r=await reader.read();if(r.done)break;
    size+=r.value.byteLength;
    if(size>1200){void reader.cancel().catch(()=>{});return null;}
    chunks.push(r.value);
  }
  const all=new Uint8Array(size);let pos=0;
  for(const chunk of chunks){all.set(chunk,pos);pos+=chunk.byteLength;}
  const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(all));
  return result&&typeof result==="object"&&!Array.isArray(result)?result:null;
}
function value(input:Input,key:string){return typeof input[key]==="string"?input[key] as string:"";}
function bearer(req:Request){const header=req.headers.get("Authorization")??"";return /^Bearer [A-Za-z0-9._-]{50,8000}$/.test(header)?header.slice(7):"";}
const configuration=()=>{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return url&&anon&&service?{url,anon,service}:null;
};

Deno.serve(async req=>{
  const origin=req.headers.get("Origin")??"";
  const headers=new Headers({"Cache-Control":"no-store","Content-Type":"application/json; charset=utf-8",
    "Vary":"Origin","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"});
  const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers});
  const fallback=(status=403)=>reply(status,{ok:false,reason:"LOGIN_REQUIRED"});
  if(!origins.has(origin))return fallback();
  headers.set("Access-Control-Allow-Origin",origin);
  headers.set("Access-Control-Allow-Headers","authorization, apikey, content-type, x-client-info");
  headers.set("Access-Control-Allow-Methods","POST, OPTIONS");
  const url=new URL(req.url),action=url.pathname.split("/").at(-1);
  if((action!=="issue"&&action!=="exchange")||url.search)return fallback(404);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return fallback(405);
  if(Deno.env.get("COOPCO_SESSION_HANDOFF_ENABLED")==="false")return fallback(503);
  const config=configuration();
  if(!config)return fallback(503);
  try {
    const input=await json(req);
    if(!input)return fallback(400);
    const source=value(input,"source_origin"),target=value(input,"target_origin"),callback=value(input,"callback_path");
    const state=value(input,"state"),key=bearer(req);
    if(!origins.has(source)||!origins.has(target)||source===target||
      (source!==hub&&target!==hub)||callback!==path||!fixed.test(state)||
      origin!==(action==="issue"?source:target))return fallback();
    const anonClient=createClient(config.url,config.anon,{auth:authOptions});
    const admin=createClient(config.url,config.service,{auth:authOptions});
    const route={p_source:source,p_target:target,p_path:callback,p_state:state};
    const hasAuth=req.headers.has("Authorization");
    // Invalid presented bearer must not be treated as an absent session.
    if(hasAuth&&!key)return fallback();
    const current=key?await anonClient.auth.getUser(key):null;
    if(key&&(current?.error||!current?.data.user))return fallback();
    if(action==="issue"){
      const user=current?.data.user;
      const challenge=value(input,"code_challenge");
      if(!user||user.is_anonymous||!fixed.test(challenge))return fallback();
      const proof=await anonClient.auth.getClaims(key);
      const claims=proof.data?.claims;
      if(proof.error||!claims?.session_id||claims.sub!==user.id||
        !/^[0-9a-f-]{36}$/.test(String(claims.session_id)))return fallback();
      const code=issueToken();
      const result=await admin.rpc("coopco_handoff_issue_internal",{
        ...route,p_user:user.id,p_source_session:claims.session_id,p_challenge:challenge,p_code_hash:await hash(code),
      });
      if(result.error||result.data!==true)return fallback();
      return reply(200,{ok:true,code});
    }
    const code=value(input,"code"),verifier=value(input,"code_verifier");
    if(!fixed.test(code)||!varied.test(verifier))return fallback();
    const existing=current?.data.user?.id??null;
    const result=await admin.rpc("coopco_handoff_consume_internal",{
      ...route,p_code_hash:await hash(code),p_verifier:verifier,p_existing_user:existing,
    });
    if(result.error||typeof result.data!=="string")return fallback();
    const userId=result.data;
    if(existing)return reply(200,{ok:true,retained:true,user_id:userId});
    // Use GoTrue's supported verification path to mint a new session, never
    // transport or reuse the source refresh token. MFA and SSO accounts use the
    // ordinary login path, rather than downgrading assurance or bypassing IdP.
    const found=await admin.auth.admin.getUserById(userId), user=found.data.user;
    if(found.error||!user?.email||!user.email_confirmed_at||user.is_anonymous||
      user.identities?.some(x=>String(x.provider).startsWith("sso:"))||
      (user as {is_sso_user?:boolean}).is_sso_user||user.banned_until&&Date.parse(user.banned_until)>Date.now())return fallback();
    const factors=await admin.auth.admin.mfa.listFactors({userId});
    if(factors.error||!factors.data||factors.data.factors.some(x=>x.status==="verified"))return fallback();
    const generated=await admin.auth.admin.generateLink({type:"magiclink",email:user.email});
    const token=generated.data.properties?.hashed_token;
    if(generated.error||generated.data.user?.id!==userId||!token)return fallback();
    const verified=await anonClient.auth.verifyOtp({type:"magiclink",token_hash:token});
    if(verified.error||verified.data.user?.id!==userId||!verified.data.session)return fallback();
    return reply(200,{ok:true,user_id:userId,session:{
      access_token:verified.data.session.access_token,refresh_token:verified.data.session.refresh_token,
    }});
  }catch{
    // Never log payloads, Auth credentials, or authorization errors.
    return fallback();
  }
});
