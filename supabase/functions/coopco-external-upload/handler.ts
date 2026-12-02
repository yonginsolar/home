import { dbError,envelope,hmacKey,object,only,read,shaHex,sign,str,unhex,uuid } from "../_shared/coopco_phase3_edge.ts";
import type { Actor } from "../_shared/coopco_phase3_edge.ts";

const actions=new Set(["preview","commit","rollback","history"]);
type Env=(key:string)=>string|undefined;

export function makeUploadHandler(env:Env,authenticate:(req:Request)=>Promise<Actor|null>) {
  return async (req:Request)=>{
    const {reply,action,stop}=envelope(req,actions);
    if(stop)return stop;
    const bad=()=>reply(400,{ok:false,code:"COOPCO_INVALID_REQUEST"});
    try{
      const actor=await authenticate(req);
      if(!actor)return reply(401,{ok:false,code:"COOPCO_SESSION_REQUIRED"});
      const pepper=str(env("COOPCO_MATCH_HMAC_PEPPER"));
      if(env("COOPCO_EXTERNAL_UPLOAD_ENABLED")!=="true"||!shaHex.test(pepper))
        return reply(503,{ok:false,code:"COOPCO_EXTERNAL_NOT_ENABLED"});
      let parsed;
      try{parsed=await read(req,action==="preview"?1100000:3500000);}catch{return bad();}
      if(!parsed||!uuid.test(str(parsed.external_coop_id)))return bad();
      const externalId=str(parsed.external_coop_id);
      const rpc=(p_data:Record<string,unknown>,passPepper=false)=>actor.rpc("coopco_external_upload_internal",{
        p_user:actor.userId,p_session:actor.sessionId,p_coop:externalId,p_action:action,p_data,
        ...(passPepper?{p_pepper:pepper}:{})
      });
      if(action==="preview"){
        if(!only(parsed,["external_coop_id","rows","upload_mode"])||!Array.isArray(parsed.rows)||parsed.rows.length>5000||
          (parsed.upload_mode!==undefined&&parsed.upload_mode!=="funding"))return bad();
        const seen=new Set<number>();
        for(const r of parsed.rows){
          if(!object(r)||!only(r,["row_index","phone_sha256","name_sha256"])||
            typeof r.row_index!=="number"||!Number.isInteger(r.row_index)||r.row_index<1||r.row_index>5001||seen.has(r.row_index)||
            !shaHex.test(str(r.phone_sha256))||!shaHex.test(str(r.name_sha256)))return bad();
          seen.add(r.row_index);
        }
        const key=await hmacKey(unhex(pepper));
        const rows=[];
        for(let i=0;i<parsed.rows.length;i+=100){
          rows.push(...await Promise.all(parsed.rows.slice(i,i+100).map(async r=>({
            row_index:r.row_index,phone_key:await sign(key,unhex(r.phone_sha256)),name_key:await sign(key,unhex(r.name_sha256))
          }))));
        }
        const r=await rpc({rows,...(parsed.upload_mode==="funding"?{upload_mode:"funding"}:{})},true);
        return r.error?dbError(reply,r.error):reply(object(r.data)&&r.data.ok?200:429,object(r.data)?r.data:{ok:false});
      }
      if(action==="rollback"&&(!only(parsed,["external_coop_id","batch_id"])||!uuid.test(str(parsed.batch_id))))return bad();
      if(action==="history"&&!only(parsed,["external_coop_id"]))return bad();
      if(action==="commit"&&(!uuid.test(str(parsed.preview_id))||
        (parsed.base_batch_id!==null&&!uuid.test(str(parsed.base_batch_id)))))return bad();
      const r=await rpc(parsed,action==="commit");
      return r.error?dbError(reply,r.error):reply(object(r.data)&&r.data.ok?200:409,object(r.data)?r.data:{ok:false});
    }catch{return reply(500,{ok:false,code:"COOPCO_REQUEST_FAILED"});}
  };
}
