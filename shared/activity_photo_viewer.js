/* Activity photo viewer 1.0.1. Display-only until an explicit original request. */
(function(root){
 'use strict';let active=null,revision=0;
 function close(){
  revision++;
  if(!active)return;
  const current=active;active=null;
  current.popup?.close();current.popup=null;
  current.image.onerror=null;
  current.image.removeAttribute('src');current.dialog.close();current.dialog.remove();
  current.trigger?.focus?.({preventScroll:true});
 }
 async function open(options){
  close();
  const version=revision,dialog=document.createElement('dialog'),image=document.createElement('img'),bar=document.createElement('div'),original=document.createElement('button'),exit=document.createElement('button');
  const status=document.createElement('p');
  status.hidden=true;status.setAttribute('role','status');
  dialog.className='activity-photo-viewer';dialog.setAttribute('aria-label','사진 크게 보기');image.alt=options.caption||'활동 사진';original.type=exit.type='button';original.textContent='원본 보기';exit.textContent='닫기';bar.append(original,exit);dialog.append(bar,status,image);document.body.append(dialog);
  const owner=active={dialog,image,trigger:options.trigger,popup:null};
  exit.onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.showModal();exit.focus();
  function current(){
   if(revision!==version||active!==owner)return false;
   if(options.isCurrent()&&(!root.frameElement||getComputedStyle(root.frameElement).display!=='none'))return true;
   close();return false;
  }
  function message(text){status.textContent=text;status.hidden=false;}
  function unavailable(){
   if(!current())return;
   image.removeAttribute('src');
   message('미리보기를 불러오지 못했습니다. 원본 보기로 확인해 주세요.');
  }
  image.onerror=unavailable;
  original.onclick=async()=>{
   if(original.disabled||!current())return;
   original.disabled=true;
   // Opening the original can background this tab before a signed URL is ready.
   owner.opening=true;
   try{
    const popup=owner.popup=root.open('about:blank','_blank');
    if(!popup){message('원본을 보려면 팝업을 허용해 주세요.');return;}
    popup.opener=null;
    const url=await options.original();
    if(!current()||popup.closed)return;
    if(!url)throw Error('PHOTO_ORIGINAL_UNAVAILABLE');
    popup.location.replace(url);
    owner.popup=null;
    if(image.hasAttribute('src'))status.hidden=true;
   }catch(_){
    // A separate alert would be inert behind this modal dialog.
    if(current())message('원본 사진을 열지 못했습니다. 로그인과 열람 권한을 확인해 주세요.');
   }finally{
    owner.opening=false;
    owner.popup?.close();owner.popup=null;
    if(current()){original.disabled=false;if(document.hidden)close();}
   }
  };
  try{const url=await options.display();if(!current())return;if(url)image.src=url;else unavailable();}
  catch(_){unavailable();}
 }
 const style=document.createElement('style');style.textContent='.activity-photo-viewer{width:min(94vw,1100px);max-height:94vh;padding:16px;border:0;border-radius:12px;background:#fff;color:#20252a;word-break:keep-all}.activity-photo-viewer::backdrop{background:#0009}.activity-photo-viewer>div{display:flex;justify-content:flex-end;gap:12px;margin-bottom:12px}.activity-photo-viewer button{min-height:44px;border:0;border-radius:6px;padding:8px 18px;background:#186841;color:#fff}.activity-photo-viewer img{max-width:100%;max-height:78vh;display:block;margin:auto;object-fit:contain}.activity-photo-viewer img:not([src]){display:none}.activity-photo-preview-button{padding:0;border:0;background:transparent;cursor:zoom-in}.activity-photo-preview-button:focus-visible{outline:3px solid #186841;outline-offset:3px}';document.head.append(style);
 root.addEventListener('pagehide',close);document.addEventListener('visibilitychange',()=>{if(document.hidden&&!active?.opening)close();});
 root.CoopActivityPhotoViewer=Object.freeze({open,close,version:'1.0.1'});
})(window);
