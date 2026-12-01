import { createClient } from "npm:@supabase/supabase-js@2.112.2";

export const origin = "https://coopco.kr";
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const shaHex = /^[a-f0-9]{64}$/;
export type Body = Record<string, unknown>;
export type Reply = (status: number, body?: Body) => Response;
export type Actor = {
  userId: string;
  sessionId: string;
  rpc: (name: string, args: Body) => Promise<{data: unknown; error: null | {code?: string}}>;
};

const auth = {persistSession:false,autoRefreshToken:false,detectSessionInUrl:false};
const encoder = new TextEncoder();
export const utf8 = (s: string) => encoder.encode(s);
export const hex = (v: ArrayBuffer | Uint8Array) => Array.from(
  v instanceof Uint8Array ? v : new Uint8Array(v), b => b.toString(16).padStart(2,"0")
).join("");
export function unhex(s: string) {
  if (!shaHex.test(s)) throw new Error("INVALID_KEY");
  return Uint8Array.from(s.match(/../g)!, part => Number.parseInt(part,16));
}
const binary = (data: ArrayBuffer | Uint8Array) => data instanceof Uint8Array ? new Uint8Array(data).buffer : data;
export const digest = (data: Uint8Array) => crypto.subtle.digest("SHA-256", binary(data));
export const hmacKey = (secret: Uint8Array) => crypto.subtle.importKey("raw",binary(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
export const sign = async (key: CryptoKey, data: ArrayBuffer | Uint8Array) => hex(await crypto.subtle.sign("HMAC",key,binary(data)));
export const str = (value: unknown) => typeof value === "string" ? value : "";
export const object = (value: unknown): value is Body => !!value && typeof value === "object" && !Array.isArray(value);
export const only = (b: Body, names: string[]) => Object.keys(b).every(k => names.includes(k));

export function envelope(req: Request, actions: ReadonlySet<string>) {
  const url = new URL(req.url);
  const action = url.pathname.split("/").at(-1) || "";
  const headers = new Headers({
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Vary":"Origin",
  });
  const reply: Reply = (status,body) => new Response(body ? JSON.stringify(body) : null,{status,headers});
  if (req.headers.get("Origin") !== origin) return {reply, action, stop:reply(403,{ok:false,code:"ORIGIN_DENIED"})};
  headers.set("Access-Control-Allow-Origin",origin);
  headers.set("Access-Control-Allow-Headers","apikey, authorization, content-type, x-client-info");
  headers.set("Access-Control-Allow-Methods","POST, OPTIONS");
  if (url.search || !actions.has(action)) return {reply,action,stop:reply(404,{ok:false,code:"NOT_FOUND"})};
  if (req.method === "OPTIONS") return {reply,action,stop:reply(204)};
  if (req.method !== "POST") return {reply,action,stop:reply(405,{ok:false,code:"METHOD_DENIED"})};
  return {reply,action,stop:null};
}

export async function read(req: Request, cap: number): Promise<Body | null> {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type")||"") ||
      Number(req.headers.get("Content-Length")) > cap) return null;
  const reader=req.body?.getReader();
  if(!reader)return null;
  let data="",size=0;
  const decoder=new TextDecoder("utf-8",{fatal:true});
  for (;;) {
    const chunk=await reader.read();
    if(chunk.done)break;
    size+=chunk.value.byteLength;
    if(size>cap){void reader.cancel().catch(()=>{});return null;}
    data+=decoder.decode(chunk.value,{stream:true});
  }
  const out=JSON.parse(data+decoder.decode());
  return object(out)?out:null;
}

export async function verifyActor(req: Request, env: (key: string) => string | undefined): Promise<Actor | null> {
  const header=req.headers.get("Authorization")||"";
  if(!/^Bearer [A-Za-z0-9._-]{50,12000}$/.test(header))return null;
  const jwt=header.slice(7);
  const url=env("SUPABASE_URL"), publicKey=env("SUPABASE_ANON_KEY"), serverKey=env("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!publicKey||!serverKey)return null;
  const client=createClient(url,publicKey,{auth});
  const {data,error}=await client.auth.getUser(jwt);
  const user=data.user;
  if(error||!user||user.is_anonymous||!uuid.test(user.id)||user.banned_until&&Date.parse(user.banned_until)>Date.now())return null;
  const claims=await client.auth.getClaims(jwt);
  const sessionId=str(claims.data?.claims?.session_id);
  if(claims.error||claims.data?.claims?.sub!==user.id||!uuid.test(sessionId))return null;
  const server=createClient(url,serverKey,{auth});
  return {userId:user.id,sessionId,rpc:async (name,args)=>await server.rpc(name,args)};
}

const safeDatabaseCodes = new Set([
  "COOPCO_INVALID_REQUEST","COOPCO_INVALID_AMOUNT","COOPCO_INVALID_YEAR","COOPCO_INVALID_OPENING",
  "COOPCO_OPENING_REQUIRED","COOPCO_INVALID_LEDGER","COOPCO_BALANCE_MISMATCH","COOPCO_INVALID_TOKEN",
  "COOPCO_EXTERNAL_ADMIN_REQUIRED","COOPCO_SESSION_REQUIRED",
]);
export function dbError(reply: Reply,error: {code?: string; message?: string}) {
  const status=error.code==="42501"?403:error.code?.startsWith("22")||error.code==="23505"?400:500;
  return reply(status,{ok:false,code:safeDatabaseCodes.has(error.message||"")?error.message:"COOPCO_REQUEST_FAILED"});
}
