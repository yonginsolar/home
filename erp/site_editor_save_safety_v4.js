/* Website editor only: bounded upload and scoped, replay-safe result checks. */
(function(root){
  'use strict';
  const TIMEOUT=10000;
  const acknowledged=new Set(['saved','unchanged','conflict','changed','missing']);
  const knownDatabaseError=e=>/^(?:22|23|25|40|42|55|P0|PT)\w{3}$/.test(e?.code||'')||e?.code==='PGRST202';
  const message=()=>new Error('응답 시간이 초과되었습니다.');
  function limited(run,ms=TIMEOUT) {
    const controller=new AbortController();
    let timer;
    const deadline=new Promise((_,reject)=>{timer=root.setTimeout(()=>{reject(message());controller.abort();},ms);});
    return Promise.race([Promise.resolve().then(()=>run(controller.signal)),deadline]).finally(()=>root.clearTimeout(timer));
  }
  function create({client,scope,onChange=()=>{}}) {
    const pending=new Map(),retired=new Set();
    let uploads=new WeakMap();
    let owner='';
    const current=()=>{
      const next=scope()||'';
      if(next!==owner){owner=next;pending.clear();uploads=new WeakMap();retired.clear();}
      return next;
    };
    const owned=(job)=>!!job.owner&&current()===job.owner;
    const valid=job=>owned(job)&&pending.get(job.key)===job;
    function notify(job,phase){
      if(!valid(job))return;
      job.phase=phase;onChange();
    }
    const status=key=>{current();return pending.get(key)?.phase||'';};
    const rpc=(name,args)=>limited(async signal=>{
      const {data,error}=await client.rpc(name,args).abortSignal(signal);
      if(error)throw error;
      return data;
    });
    async function settle(job,result){
      if(!valid(job))return false;
      pending.delete(job.key);
      onChange();
      return job.onResult(result);
    }
    async function check(job,{resend=false,allowRetry=true}={}){
      if(!valid(job))return false;
      notify(job,'checking');
      let result;
      try{result=await rpc('get_homepage_editor_result',{p_request_id:job.args.p_request_id});}
      catch(error){if(valid(job))notify(job,'verify');if(knownDatabaseError(error))throw error;return false;}
      if(!valid(job))return false;
      if(result?.status==='saved'||result?.status==='unchanged')return settle(job,result);
      if(result?.status==='not_confirmed'){
        if(resend)return send(job);
        notify(job,allowRetry?'retry':'verify');
      }else notify(job,'verify');
      return false;
    }
    async function send(job){
      if(!valid(job))return false;
      notify(job,'sending');
      let result;
      try{result=await rpc('apply_homepage_editor_save',job.args);}
      catch(error){
        if(!valid(job))return false;
        // A classified database rejection rolled its transaction back. An
        // absent/ambiguous transport answer is never a fresh create.
        if(!job.uncertain&&knownDatabaseError(error)){
          pending.delete(job.key);onChange();throw error;
        }
        job.uncertain=true;
        return check(job);
      }
      if(!valid(job))return false;
      if(!acknowledged.has(result?.status)){job.uncertain=true;return check(job);}
      return settle(job,result);
    }
    function start(key,kind,itemId,expected,payload,onResult){
      const who=current();
      if(!who||pending.has(key))return Promise.resolve(false);
      const args=JSON.parse(JSON.stringify({p_request_id:root.crypto.randomUUID(),p_kind:kind,p_item_id:itemId||null,p_expected_at:expected??null,p_payload:payload}));
      const job={owner:who,key,args,phase:'sending',onResult};
      pending.set(key,job);
      return send(job);
    }
    function recover(key){
      current();
      const job=pending.get(key);
      if(!job||job.phase==='sending'||job.phase==='checking')return Promise.resolve(false);
      // Even the retry button reads first, then reuses exactly the same ID,
      // row revision, and immutable payload if the first result is absent.
      return check(job,{resend:job.phase==='retry'});
    }
    const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/heic':'heic','image/heif':'heif'};
    const ownerError=()=>new Error('현재 홈페이지 관리 권한을 다시 확인해 주세요.');
    const ambiguous=()=>new Error('사진 저장 여부를 확인하지 못했습니다. 선택한 사진은 그대로입니다. 다시 저장하면 기존 업로드부터 확인합니다.');
    const fileErrors=Object.freeze({
      FILE_FORMAT:'사진이 손상되었거나 실제 형식과 확장자가 다릅니다. 원본을 JPG 또는 PNG로 다시 저장해 선택해 주세요.',
      FILE_SIZE:'사진 용량을 확인해 주세요. 0바이트를 초과하고 10MB 이하인 사진만 올릴 수 있습니다.',
      IMAGE_REQUIRED:'사진 파일만 올릴 수 있습니다. 이미지 파일을 선택해 주세요.',
      FILE_BLOCKED:'허용되지 않는 파일 확장자입니다.',
      FILE_UNSUPPORTED:'지원하지 않는 사진 형식입니다. JPG 또는 PNG로 저장해 주세요.',
      UPLOAD_LIMIT:'잠시 뒤 사진을 다시 저장해 주세요.',
      AUTH_REQUIRED:'로그인과 홈페이지 관리 권한을 확인해 주세요.',
      UPLOAD_PATH:'사진 저장 경로를 확인해 주세요.',
      UPLOAD_BUCKET:'사진 저장 위치를 확인해 주세요.'
    });
    function assetUrl(path){
      const url=client.storage.from('assets').getPublicUrl(path)?.data?.publicUrl;
      if(typeof url!=='string'||!url)throw Error('사진 주소를 확인하지 못했습니다.');
      return url;
    }
    async function transfer(part,job){
      if(!owned(job))throw ownerError();
      if(part.attempted){
        let saved;
        try{saved=await rpc('homepage_editor_photo_saved',{p_path:part.path,p_bytes:part.file.size});}
        catch(error){if(!owned(job))throw ownerError();throw ambiguous();}
        if(!owned(job))throw ownerError();
        if(saved===true)return assetUrl(part.path);
        if(saved!==false)throw ambiguous();
      }
      part.attempted=true;
      let errorCode='';
      try{
        const accepted=await limited(async signal=>{
          const body=new FormData();
          body.set('bucket','assets');body.set('path',part.path);body.set('upsert','false');
          body.set('cacheControl',part.variant?'31536000':'3600');
          body.set('file',part.file,part.file.name);
          const {data,error}=await client.functions.invoke('checked-upload',{body,signal});
          if(data?.ok===true&&!error)return true;
          errorCode=String(data?.code||'');
          if(!errorCode&&error?.context?.json){try{errorCode=String((await error.context.json())?.code||'');}catch(_){}}
          return false;
        });
        if(!owned(job))throw ownerError();
        if(accepted)return assetUrl(part.path);
      }catch(_){if(!owned(job))throw ownerError();}
      if(Object.hasOwn(fileErrors,errorCode)){
        part.attempted=false;
        throw Error(fileErrors[errorCode]);
      }
      // The Edge response may be lost after Storage committed. Query its exact
      // checked, non-overwriting path; never delete or issue a different path.
      let saved;
      try{saved=await rpc('homepage_editor_photo_saved',{p_path:part.path,p_bytes:part.file.size});}catch(_){}
      if(!owned(job))throw ownerError();
      if(saved===true)return assetUrl(part.path);
      throw ambiguous();
    }
    async function upload(file,folder,identity=file){
      file=root.CoopPhotoInput.file(file);
      const who=current(),ext=extensions[file?.type];
      if(!who)throw ownerError();
      if(!ext)throw Error(file?.type?.startsWith('image/')?fileErrors.FILE_UNSUPPORTED:fileErrors.IMAGE_REQUIRED);
      if(!file.size||file.size>10485760)throw Error(fileErrors.FILE_SIZE);
      let byFolder=uploads.get(identity);
      if(!byFolder){byFolder=new Map();uploads.set(identity,byFolder);}
      const key=JSON.stringify([who,folder]);
      let job=byFolder.get(key);
      if(!job||retired.delete(job.original.path)){
        const path=folder+'/'+root.crypto.randomUUID()+'.'+ext;
        job={owner:who,original:{file,path,attempted:false},prepared:false,url:null,run:null};
        byFolder.set(key,job);
      }
      if(job.url)return job.url;
      if(job.run)return job.run;
      job.run=(async()=>{
        // Keep the same File identity for retries; the receipt must match the actual bytes sent.
        if(!job.prepared){
          const prepared=await limited(()=>root.CoopDisplayImages.clean(file));
          if(!owned(job))throw ownerError();
          job.original.file=prepared;
          job.prepared=true;
        }
        const original=await transfer(job.original,job);
        if(!owned(job))throw ownerError();
        // The display copy is optional. Never prevent using a confirmed original
        // if resizing or the second transport cannot finish.
        let view;
        try{view=await limited(()=>root.CoopDisplayImages?.prepare(job.original.file),3000);}catch(_){}
        if(!owned(job))throw ownerError();
        if(view){
          try{job.url=await transfer({file:view,path:job.original.path+'.screen.webp',attempted:false,variant:true},job);}
          catch(_){if(!owned(job))throw ownerError();}
        }
        return job.url ||= original;
      })().finally(()=>{job.run=null;});
      return job.run;
    }
    function forgetPhoto(path){if(current())retired.add(path);}
    return Object.freeze({start,recover,status,upload,limited,forgetPhoto});
  }
  root.CoopHomepageSaveSafety=Object.freeze({version:'1.2.0',create});
})(window);
