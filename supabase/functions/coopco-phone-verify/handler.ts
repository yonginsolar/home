import { dbError, digest, envelope, hex, hmacKey, only, object, read, shaHex, sign, str, unhex, utf8, uuid } from "../_shared/coopco_phase3_edge.ts";
import type { Actor, Body } from "../_shared/coopco_phase3_edge.ts";

const actions=new Set(["request","confirm","revoke"]);
const phone=/^01[016789][0-9]{7,8}$/;
type Env=(key:string)=>string|undefined;

function normalize(v: string) {
  if(v.length>40||!/^\+?[0-9() -]+$/.test(v))return "";
  let n=v.replace(/\D/g,"");
  if(v.startsWith("+82")&&n.startsWith("821"))n="0"+n.slice(2);
  if(/^10[0-9]{8}$/.test(n))n="0"+n;
  return phone.test(n)?n:"";
}
function otp() {
  const random=new Uint32Array(1);
  do crypto.getRandomValues(random); while(random[0]>=4294000000);
  return String(random[0]%1000000).padStart(6,"0");
}
type Sender=(to:string,from:string,code:string,env:Env)=>Promise<boolean>;
const send:Sender=async (to,from,code,env)=>{
  const key=env("SOLAPI_API_KEY"),secret=env("SOLAPI_API_SECRET");
  if(!key||!secret)return false;
  const date=new Date().toISOString(),salt=crypto.randomUUID();
  const signature=await sign(await hmacKey(utf8(secret)),utf8(date+salt));
  try {
    const response=await fetch("https://api.solapi.com/messages/v4/send-many/detail",{
      method:"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{"Content-Type":"application/json",Authorization:`HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${signature}`},
      body:JSON.stringify({messages:[{to,from,type:"SMS",text:`[coopco.kr] 본인 확인 인증번호 [${code}]를 입력해 주세요. (5분 유효)`}],strict:true}),
    });
    if(!response.ok)return false;
    const body=await response.json();
    return body.groupInfo?.count?.registeredSuccess===1 && !body.failedMessageList?.length;
  }catch{return false;}
};

export function makePhoneHandler(env:Env,authenticate:(req:Request)=>Promise<Actor|null>,sendOne:Sender=send,makeCode=otp) {
  return async (req:Request)=>{
    const {reply,action,stop}=envelope(req,actions);
    if(stop)return stop;
    const unavailable=()=>reply(503,{ok:false,code:"PHONE_OTP_NOT_ENABLED"});
    const bad=()=>reply(400,{ok:false,code:"COOPCO_INVALID_REQUEST"});
    const sender=str(env("COOPCO_PHONE_OTP_SENDER")).replace(/[- ]/g,"");
    const pepper=str(env("COOPCO_MATCH_HMAC_PEPPER")), otpPepper=str(env("COOPCO_PHONE_OTP_HMAC_KEY"));
    if(action!=="revoke"&&(env("COOPCO_PHONE_OTP_ENABLED")!=="true"||!/^0[0-9]{7,10}$/.test(sender)||
      !shaHex.test(pepper)||!shaHex.test(otpPepper)||pepper===otpPepper))return unavailable();
    try{
      const actor=await authenticate(req);
      if(!actor)return reply(401,{ok:false,code:"COOPCO_SESSION_REQUIRED"});
      let body:Body|null;
      try{body=await read(req,800);}catch{return bad();}
      if(!body)return bad();
      const rpc=(p_action:string,p_data:Body)=>actor.rpc("coopco_phone_otp_internal",{
        p_user:actor.userId,p_session:actor.sessionId,p_action,p_data
      });
      if(action==="revoke"){
        if(!only(body,[]))return bad();
        const r=await rpc("revoke",{});
        return r.error?dbError(reply,r.error):reply(200,object(r.data)?r.data:{ok:false});
      }
      if(action==="confirm"){
        const id=str(body.challenge_id),code=str(body.code);
        if(!only(body,["challenge_id","code"])||!uuid.test(id)||!/^\d{6}$/.test(code))return bad();
        const hash=await sign(await hmacKey(unhex(otpPepper)),utf8("otp-v1:"+actor.userId+":"+id+":"+code));
        const r=await rpc("confirm",{id,code_hash:hash});
        const data=object(r.data)?r.data:{ok:false};
        return r.error?dbError(reply,r.error):reply(data.ok?200:data.code==="PHONE_OTP_NOT_ENABLED"?503:400,data);
      }
      const to=normalize(str(body.phone));
      if(!only(body,["phone"])||!to)return bad();
      const id=crypto.randomUUID(),code=makeCode(), phoneHash=await digest(utf8(to));
      const [phoneKey,codeHash]=await Promise.all([
        hmacKey(unhex(pepper)).then(k=>sign(k,phoneHash)),
        hmacKey(unhex(otpPepper)).then(k=>sign(k,utf8("otp-v1:"+actor.userId+":"+id+":"+code))),
      ]);
      const reservation=await rpc("reserve",{id,phone_sha256:hex(phoneHash),phone_key:phoneKey,phone_last4:to.slice(-4),code_hash:codeHash});
      if(reservation.error)return dbError(reply,reservation.error);
      const state=object(reservation.data)?reservation.data:{ok:false};
      if(!state.ok)return reply(state.code==="OTP_RATE_LIMIT"?429:503,state);
      if(!await sendOne(to,sender,code,env))return reply(503,{ok:false,code:"OTP_DELIVERY_UNCONFIRMED"});
      const accepted=await rpc("delivered",{id});
      if(accepted.error||!object(accepted.data)||!accepted.data.ok)return reply(503,{ok:false,code:"OTP_DELIVERY_UNCONFIRMED"});
      return reply(200,{ok:true,challenge_id:id,expires_in:300});
    }catch{return reply(500,{ok:false,code:"COOPCO_REQUEST_FAILED"});}
  };
}
