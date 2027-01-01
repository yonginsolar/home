// A meeting attachment is never a bearer link. Authorize every new file
// request as the current user. A fresh nonce avoids reusing a prior CDN hit.
((root)=>{
 'use strict';
 function reference(raw) {
  const value=String(raw||'').trim();
  if(!value)return null;
  if(/^https?:\/\//i.test(value)){
   try{
    const url=new URL(value);
    if(url.username||url.password)return null;
    const m=url.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
    if(m)return {bucket:m[1],path:decodeURIComponent(m[2])};
    if(/\/storage\/v1\/|[?&]token=/i.test(value))return null;
    return {url:url.href};
   }catch{return null;}
  }
  if(/^(?:[\w+.-]+:|\/\/)/.test(value))return null;
  const name=value.split(/[?#]/,1)[0].replace(/^\/+/,'');
  const m=name.match(/^(attachments|assets|contracts|candidates|candidate_proofs|signature-previews|meeting-package-files)\/(.+)$/);
  return m?{bucket:m[1],path:m[2]}:{bucket:'attachments',path:name};
 }
 async function read(client,bucket,path,signal){
  signal?.throwIfAborted();
  if(!/^[a-zA-Z0-9_-]+$/.test(bucket)||!path||/[?#\\\x00-\x1f]/.test(path)
     ||path.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('MEETING_FILE_PATH');
  const api=client.storage.from(bucket);
  // Storage.from returns a new instance. Keep tenant headers and the SDK's
  // session handling; don't change the shared client or log a Storage URL.
  const send=api.fetch.bind(api);
  api.fetch=(input,options)=>{
   const url=new URL(input);
   url.searchParams.set('cacheNonce',crypto.randomUUID());
   signal?.throwIfAborted();
   return send(url.href,{...options,signal,cache:'no-store',redirect:'error'});
  };
  const {data,error}=await api.download(path,{}, {signal,cache:'no-store'});
  signal?.throwIfAborted();
  if(error)throw error;
  if(!(data instanceof Blob)||!data.size)throw Error('MEETING_FILE_UNAVAILABLE');
  return data;
 }
 async function image(client,bucket,path,signal){
  const data=await read(client,bucket,path,signal);
  if(!/^image\/(?:png|jpeg|webp|gif)(?:;|$)/i.test(data.type))throw Error('MEETING_IMAGE_TYPE');
  return data;
 }
 async function imageData(client,bucket,path,signal){
  const blob=await image(client,bucket,path,signal);
  return new Promise((resolve,reject)=>{
   const rd=new FileReader();
   rd.onload=()=>signal?.aborted?reject(signal.reason):resolve(rd.result);
   rd.onerror=()=>reject(Error('MEETING_IMAGE_READ'));
   rd.readAsDataURL(blob);
  });
 }
 function save(file,name){
  const a=document.createElement('a');
  a.download=String(name||'첨부파일').replace(/[\\/\x00-\x1f]/g,'_');
  const url=URL.createObjectURL(file);
  a.href=url;
  try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
 }
 root.MeetingLiveFiles=Object.freeze({reference,read,image,imageData,save});
})(window);
