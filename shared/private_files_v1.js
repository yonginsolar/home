// Authenticated Storage reads. Never expose an expiring bearer link in the DOM.
((root)=>{
 'use strict';
 const active=new Set(),pending=new Set();
 function clear(){
   for(const req of pending)req.abort();
   pending.clear();
   for(const url of active)URL.revokeObjectURL(url);
   active.clear();
 }
 root.addEventListener('pagehide',clear);
 function apiFor(client,bucket,path,signal){
  signal?.throwIfAborted();
  if(!/^[a-zA-Z0-9_-]+$/.test(bucket)||!path||/[?#\\\x00-\x1f]/.test(path)
     ||path.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('PRIVATE_FILE_PATH');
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
  return api;
 }
 async function request(client,bucket,path,signal,info=false){
  signal?.throwIfAborted();
  const req=new AbortController(),stop=()=>req.abort();
  const timer=setTimeout(stop,signal?120000:45000);
  pending.add(req);signal?.addEventListener('abort',stop,{once:true});
  try{
   const api=apiFor(client,bucket,path,req.signal);
   const {data,error}=await (info?api.info(path):api.download(path,{}, {signal:req.signal,cache:'no-store'}));
   req.signal.throwIfAborted();
   if(error)throw error;
   if(!data||(!info&&(!(data instanceof Blob)||!data.size)))throw Error('FILE_UNAVAILABLE');
   return data;
  }finally{
   signal?.removeEventListener('abort',stop);pending.delete(req);clearTimeout(timer);
  }
 }
 const info=(client,bucket,path,signal)=>request(client,bucket,path,signal,true);
 const read=(client,bucket,path,signal)=>request(client,bucket,path,signal);
 async function image(client,bucket,path,signal){
  const data=await read(client,bucket,path,signal);
  if(!/^image\/(?:png|jpeg|webp|gif|avif|heic|heif)(?:;|$)/i.test(data.type))throw Error('PRIVATE_IMAGE_TYPE');
  return data;
 }
 async function imageData(client,bucket,path,signal){
  const blob=await image(client,bucket,path,signal);
  return new Promise((resolve,reject)=>{
   const rd=new FileReader();
   rd.onload=()=>signal?.aborted?reject(signal.reason):resolve(rd.result);
   rd.onerror=()=>reject(Error('PRIVATE_IMAGE_READ'));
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
 async function photoUrl(client,bucket,path,signal){
  const file=await image(client,bucket,path,signal);
  const url=URL.createObjectURL(file);active.add(url);
  setTimeout(()=>{active.delete(url);URL.revokeObjectURL(url)},60000);
  return url;
 }
 function locate(value,bucket){
  const raw=String(value||'').trim();
  if(!/^https?:\/\//i.test(raw))return {path:raw};
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password)throw Error('PRIVATE_FILE_ADDRESS');
  const m=u.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
  if(m&&m[1]===bucket)return {path:decodeURIComponent(m[2])};
  if(/\/storage\/v1\/|[?&]token=/i.test(raw))throw Error('PRIVATE_FILE_ADDRESS');
  return {external:u.href};
 }
 async function candidate(client,value,publicKey=false){
  const raw=String(value||'').trim();
  if(!raw)return '';
  if(/^https?:\/\//i.test(raw)){
   const url=new URL(raw);
   if(url.username||url.password||url.protocol!=='https:')throw Error('PRIVATE_FILE_ADDRESS');
   if(url.pathname.startsWith('/storage/v1/object/public/candidates/'))return url.href;
  }else if(publicKey){
   return client.storage.from('candidates').getPublicUrl(raw).data?.publicUrl||'';
  }
  const ref=locate(raw,'candidate_proofs');
  return ref.external||imageData(client,'candidate_proofs',ref.path);
 }
 async function seal(client,value,signal){
  const raw=String(value||'').trim();
  if(!raw)return '';
  const ref=locate(raw,'attachments');
  return ref.external||imageData(client,'attachments',ref.path,signal);
 }
 function reserve(){
  const tab=root.open('about:blank','_blank');
  if(tab)tab.opener=null;
  return tab;
 }
 function usable(tab){
  try{return !!tab&&!tab.closed&&tab.location.href==='about:blank'}catch{return false}
 }
 function cancel(tab){if(usable(tab))tab.close();}
 function show(tab,blob,filename){
  if(!usable(tab))throw Error('FILE_WINDOW_CLOSED');
  if(!/^(?:application\/pdf|image\/(?:png|jpeg|webp|gif|avif|heic|heif)|text\/plain)(?:;|$)/i.test(blob.type)){
   tab.close();save(blob.slice(0,blob.size,'application/octet-stream'),filename);return;
  }
  const url=URL.createObjectURL(blob);active.add(url);
  try{tab.location.replace(url);}
  finally{setTimeout(()=>{active.delete(url);URL.revokeObjectURL(url)},60000)}
 }
 root.CoopPrivateFiles=Object.freeze({candidate,seal,read,info,image,imageData,photoUrl,locate,save,reserve,cancel,show,clear});
})(window);
