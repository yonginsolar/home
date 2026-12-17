/* Version 1.2.0 — Public display copies; original requests are user initiated. */
(function(global){
 'use strict';
 const prefix='/storage/v1/object/public/assets/',host='ifdqlwxgqgsvnawmhlfc.supabase.co',suffix='.screen.webp';
 function storageUrl(value){try{const u=new URL(String(value||''));return u.protocol==='https:'&&u.hostname===host&&!u.username&&!u.password&&!u.search&&u.pathname.startsWith(prefix)?u:null;}catch(_){return null;}}
 function original(value){const u=storageUrl(value);if(!u)return String(value||'');if(u.pathname.endsWith(suffix))u.pathname=u.pathname.slice(0,-suffix.length);return u.href;}
 function display(value,size='large'){
  const u=storageUrl(value);if(!u)return String(value||'');
  if(u.pathname.endsWith(suffix))return u.href;
  let name;try{name=decodeURIComponent(u.pathname.slice(prefix.length));}catch(_){return u.href;}
  return global.CoopPublicImageIndex?.[name]?.[size==='small'?'small':'large']||u.href;
 }
 async function prepare(file){
  if(!file||file.size<64000||!/^image\/(png|jpeg|webp)$/.test(file.type||''))return null;
  let bitmap,objectUrl;
  try{
   if(global.createImageBitmap)bitmap=await global.createImageBitmap(file,{imageOrientation:'from-image'});
   else {objectUrl=URL.createObjectURL(file);bitmap=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('IMAGE_DECODE_FAILED'));im.src=objectUrl;});}
   const w=bitmap.width||bitmap.naturalWidth,h=bitmap.height||bitmap.naturalHeight;
   if(!w||!h||w*h>50000000)throw Error('IMAGE_DIMENSION_LIMIT');
   const ratio=Math.min(1,1600/Math.max(w,h)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('IMAGE_CANVAS_UNAVAILABLE');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.86));
   if(!blob||blob.type!=='image/webp'||blob.size>=file.size)return null;
   return new File([blob],String(file.name||'image')+suffix,{type:'image/webp'});
  }finally{bitmap?.close?.();if(objectUrl)URL.revokeObjectURL(objectUrl);}
 }
 let loading;
 async function clean(file,options){
  if(file?.type&&!/^image\/(?:jpeg|webp|png)$/.test(file.type))return file;
  if(!global.CoopPhotoMetadata){
   if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const timer=setTimeout(()=>finish(false),8000);
    function finish(ok){
     clearTimeout(timer);script.onload=script.onerror=null;
     if(ok)resolve();
     else{script.remove();reject(Error('사진 처리 기능을 불러오지 못했습니다. 다시 시도해 주세요.'));}
    }
    script.src='/shared/photo_metadata_v1.js?v=cf-e043c42a5747a2eca17c95332e986dea';
    script.integrity='sha384-C1ajfZS/NZmZCC36DFOQL9Gw1KNPUaNktORxqfwVOgh/diH7Lm7dCFBk8hkOC+vy';script.crossOrigin='anonymous';
    script.onload=()=>finish(global.CoopPhotoMetadata?.version==='1.0.0');
    script.onerror=()=>finish(false);document.head.append(script);
   }).finally(()=>{loading=null;});
   await loading;
  }
  return global.CoopPhotoMetadata.clean(file,options);
 }
 // A rollback may only touch this attempt's acknowledged, non-overwriting writes.
 function uploadReceipt(client,sameOwner){
  const created=new Set();
  return {
   recorded(path){created.add(path);},
   async rollback(){
    if(!created.size||!sameOwner())return;
    const paths=[...created];created.clear();
    try{await client.storage.from('assets').remove(paths);}catch(_){/* Never retry under a different owner. */}
   }
  };
 }
 async function upload(client,file,path,current=()=>true,onSend=()=>{},receipt=null){
  file=await clean(file);
  if(!current())throw Error('PHOTO_REQUEST_CANCELLED');
  // Both files go through checked-upload using the same caller and Storage RLS.
  let variant;try{variant=await prepare(file);}catch(_){variant=null;}
  if(!current())throw Error('PHOTO_REQUEST_CANCELLED');
  const bucket=client.storage.from('assets');
  onSend();
  const first=await bucket.upload(path,file,{upsert:false});if(first.error)throw first.error;
  if(first.data?.path===path)receipt?.recorded(path);
  if(variant&&current()){try{const second=await bucket.upload(path+suffix,variant,{upsert:false,cacheControl:'31536000'});if(!second.error){
    if(second.data?.path===path+suffix)receipt?.recorded(path+suffix);
    return bucket.getPublicUrl(path+suffix).data.publicUrl;
   }}catch(_){/* Original was saved; a display-copy failure must not discard it. */}}
  return bucket.getPublicUrl(path).data.publicUrl;
 }
 // Compare the saved addresses as logical images. The DELETE policy checks
 // live references across screens again in the Storage transaction.
 function photoFamilies(value,coop,dashboard){
  const found=new Map(),id=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if(!id.test(coop||''))return found;
  const walk=v=>{
   if(v&&typeof v==='object'){Object.values(v).forEach(walk);return;}
   if(typeof v!=='string'||!v.startsWith('https://'+host+prefix))return;
   const u=storageUrl(v);
   if(!u||u.hash||u.port||u.href!==v||v.includes('%')||v.includes('\\'))return;
   const key=u.pathname.slice(prefix.length),base=key.endsWith(suffix)?key.slice(0,-suffix.length):key;
   const [family,tenant]=base.split('/');
   if(tenant!==coop&&!(family==='power-monitors'&&dashboard&&tenant===dashboard))return;
   if(!/^(?:(?:(?:site-home\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(?:(?:about|certifications|power-plants)\/)?|site-activities\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|power-monitors\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9]{13}_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[.](?:jpe?g|png|webp|heic|heif))$/.test(base))return;
   found.set(base,found.get(base)||key!==base);
  };
  walk(value);return found;
 }
 async function askRemoval(client,{before,after,coop,dashboard,current,forgetPhoto}){
  const visible=()=>current()&&!document.hidden&&!global.frameElement?.hidden;
  let selected=false;
  try{
   const prior=photoFamilies(before,coop,dashboard);
   if(!prior.size||!visible())return;
   for(const key of photoFamilies(after,coop,dashboard).keys())prior.delete(key);
   if(!prior.size)return;
   selected=await global.CoopDialog.confirm('이전 사진 '+prior.size+'장을 저장소에서도 삭제할까요?\n다른 곳에서 사용하는 사진은 보관합니다.',{
    title:'이전 사진 정리',cancelText:'보관',confirmText:'삭제'
   });
   if(!selected||!visible())return;
   const paths=[...prior.keys()].flatMap(name=>[name,name+suffix]);
   // A lost deletion response must not leave a reusable URL in this editor.
   if(forgetPhoto)for(const key of prior.keys())forgetPhoto(key);
   const {data,error}=await client.storage.from('assets').remove(paths);
   if(!visible())return;
   if(error||!Array.isArray(data))throw Error('UNCONFIRMED');
   const deleted=new Set(data.map(row=>row?.name));
   const kept=[...prior].filter(([path,pair])=>!deleted.has(path)||pair&&!deleted.has(path+suffix)).length;
   if(kept)await global.CoopDialog.alert('다른 곳에서 사용 중이거나 삭제를 확인하지 못한 사진이 '+kept+'장 있습니다.');
  }catch(_){
   if(selected&&visible())await global.CoopDialog?.alert('저장소에서 이전 사진의 삭제 여부를 확인하지 못했습니다.');
  }
 }
 function view(value,alt='사진'){
  const source=original(value);if(!storageUrl(source)||new URLSearchParams(global.location?.search||'').get('home_preview')==='1')return;
  const dialog=document.createElement('dialog');dialog.className='coop-image-viewer';dialog.setAttribute('aria-label','사진 크게 보기');
  const header=document.createElement('div'),close=document.createElement('button'),image=document.createElement('img'),link=document.createElement('a');
  close.type='button';close.textContent='닫기';link.textContent='원본 보기';link.href=source;link.target='_blank';link.rel='noopener noreferrer';
  header.append(link,close);image.alt=String(alt||'사진');image.src=display(value,'large');image.decoding='async';dialog.append(header,image);
  document.body.appendChild(dialog);close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{image.removeAttribute('src');dialog.remove();});dialog.showModal();
 }
 function enableImage(image){
  if(!canViewImage(image))return;
  image.dataset.imageViewer='true';image.setAttribute('tabindex','0');image.setAttribute('role','button');image.setAttribute('aria-label',(image.alt||'사진')+' 크게 보기');
 }
 function canViewImage(image){
  if(!storageUrl(image.dataset.originalSrc||'')||image.closest('a,button,[onclick],.partner-logo-renderer')||new URLSearchParams(global.location?.search||'').get('home_preview')==='1'||global.location?.pathname?.startsWith('/erp/'))return false;
  for(let n=image;n&&n!==document.body;n=n.parentElement){if(typeof n.onclick==='function'||(n!==image&&n.getAttribute('role')==='button'))return false;}
  return true;
 }
 if(global.document&&!/^erp\./.test(global.location?.hostname||'')&&!global.location?.pathname?.startsWith('/erp/')&&!global.location?.pathname?.startsWith('/membermanage')&&new URLSearchParams(global.location?.search||'').get('home_preview')!=='1'){
  const style=document.createElement('style');style.textContent='.coop-image-viewer{width:min(94vw,1100px);max-height:94vh;padding:16px;border:0;border-radius:12px;background:var(--bs-body-bg,#fff);color:var(--bs-body-color,#20252a);word-break:keep-all}html[data-theme=dark] .coop-image-viewer{background:#1f2723;color:#f1f5f2}.coop-image-viewer::backdrop{background:#0009}.coop-image-viewer>div{display:flex;justify-content:flex-end;align-items:center;gap:20px;margin-bottom:12px}.coop-image-viewer button{background:#186841;color:#fff;border:0;border-radius:6px;padding:8px 18px}.coop-image-viewer a{color:inherit;text-decoration:underline}.coop-image-viewer img{max-width:100%;max-height:78vh;display:block;margin:auto;object-fit:contain}img[data-image-viewer=true]{cursor:zoom-in}';document.head.appendChild(style);
  document.addEventListener('click',event=>{const im=event.target.closest?.('img[data-image-viewer=true]');if(im&&canViewImage(im)){event.preventDefault();view(im.dataset.originalSrc,im.alt);}});
  document.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)&&event.target.matches?.('img[data-image-viewer=true]')&&canViewImage(event.target)){event.preventDefault();view(event.target.dataset.originalSrc,event.target.alt);}});
  const scan=root=>{if(root.matches?.('img[data-original-src]'))enableImage(root);root.querySelectorAll?.('img[data-original-src]').forEach(enableImage);};
  document.addEventListener('DOMContentLoaded',()=>{scan(document.body);new MutationObserver(changes=>{for(const change of changes){if(change.type==='attributes')enableImage(change.target);else change.addedNodes.forEach(node=>scan(node));}}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-original-src']});});
 }
 global.CoopDisplayImages=Object.freeze({display,original,prepare,clean,upload,uploadReceipt,askRemoval,view,version:'1.2.0'});
})(window);
