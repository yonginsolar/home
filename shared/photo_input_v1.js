/* Shared photo inputs: infer only missing/generic types. The original bytes
   still have to pass the format parser and the server's upload policy. */
(function(global){
 'use strict';
 const types=Object.freeze({jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp',gif:'gif',avif:'avif',heic:'heic',heif:'heif'});
 const normalized=new WeakMap();
 function file(input){
  if(!input)return input;
  const raw=String(input.type||'').toLowerCase();
  if(raw&&raw!=='application/octet-stream'&&raw!=='image/jpg')return input;
  if(normalized.has(input))return normalized.get(input);
  const ext=/\.([a-z]+)$/i.exec(input.name||'')?.[1].toLowerCase();
  const kind=raw==='image/jpg'?'jpeg':Object.hasOwn(types,ext)?types[ext]:null;
  if(!kind)return input;
  const result=new File([input],input.name,{type:'image/'+kind,lastModified:input.lastModified});
  normalized.set(input,result);
  return result;
 }
 let loading;
 async function clean(input,options){
  const photo=file(input);
  if(photo?.type&&!/^image\/(?:jpeg|webp|png)$/.test(photo.type))return photo;
  if(global.CoopPhotoMetadata?.version!=='1.0.1'){
   if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const timer=setTimeout(()=>finish(false),8000);
    function finish(ok){
     clearTimeout(timer);script.onload=script.onerror=null;
     if(ok)resolve();
     else{script.remove();reject(Error('사진 처리 기능을 불러오지 못했습니다. 다시 시도해 주세요.'));}
    }
    script.src='/shared/photo_metadata_v2.js?v=cf-94c44265c125e68591ce0d66a6c4c7e3';
    script.integrity='sha384-VCVcxQLtYFC4ITDYjn+BctdTwKOiQ4Xf30lp7ZX/L8UbOmcPeMK1XXtE+ZmugYuW';script.crossOrigin='anonymous';
    script.onload=()=>finish(global.CoopPhotoMetadata?.version==='1.0.1');
    script.onerror=()=>finish(false);document.head.append(script);
   }).finally(()=>{loading=null;});
   await loading;
  }
  return global.CoopPhotoMetadata.clean(photo,options);
 }
 global.CoopPhotoInput=Object.freeze({version:'1.0.0',file,clean});
})(globalThis);
