/* v1.0.3 — Observe only an existing document node, including early redirect documents. */
(function(root){
 'use strict';
 let data=null,request=null;
 const style=document.createElement('style');style.textContent='.coop-brand-logo-host{display:inline-flex!important;align-items:center;gap:10px;max-width:100%;min-width:0}.coop-brand-logo-host>img[data-coop-logo]{flex:0 0 auto}.coop-brand-logo-label{min-width:0;word-break:keep-all;overflow-wrap:break-word}@media(max-width:640px){.coop-brand-logo-host>img[data-coop-logo]{max-width:64px!important;height:28px!important}}';document.head.appendChild(style);
 function safe(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='ifdqlwxgqgsvnawmhlfc.supabase.co'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.startsWith('/storage/v1/object/public/assets/')?u.href:'';}catch(_){return '';}}
 // Match the Worker version without sharing icon URLs between tenants.
 function iconVersion(url){
  let hash=2166136261;
  for(let i=0;i<url.length;i++)hash=Math.imul(hash^url.charCodeAt(i),16777619);
  return (hash>>>0).toString(36);
 }
 function apply(value){data=value;const logo=safe(value?.display_url),icon=safe(value?.icon_url);
  for(const id of ['siteBrandName','footer-coop-name']){const node=document.getElementById(id);if(!node)continue;node.querySelectorAll('[data-coop-logo]').forEach(image=>image.remove());for(const label of [...node.children].filter(child=>child.classList.contains('coop-brand-logo-label')))label.replaceWith(...label.childNodes);node.classList.remove('coop-brand-logo-host');}
  for(const id of ['erpBrandTitle']){const node=document.getElementById(id);if(!node)continue;let image=node.querySelector('[data-coop-logo]');if(!logo){image?.remove();node.classList.remove('coop-brand-logo-host');continue;}if(!image){const label=document.createElement('span');label.className='coop-brand-logo-label';while(node.firstChild)label.append(node.firstChild);image=document.createElement('img');image.dataset.coopLogo='true';image.alt='';image.setAttribute('aria-hidden','true');image.style.cssText='display:inline-block;width:auto;max-width:140px;height:38px;object-fit:contain;vertical-align:middle';node.append(image,label);}node.classList.add('coop-brand-logo-host');image.src=logo;}
  if(icon){
   const href='/coop-favicon.png?v='+iconVersion(value.icon_url);
   let link=document.querySelector('link[rel="icon"][href^="/coop-favicon.png"],link[data-coop-logo-icon]');
   if(!link){
    link=document.createElement('link');link.rel='icon';link.type='image/png';link.sizes='512x512';
    link.href=href;document.head.appendChild(link);
   }else if(link.getAttribute('href')!==href)link.href=href;
   link.dataset.coopLogoIcon='true';
  }
 }
 async function load(){if(request)return request;request=(async()=>{try{const r=await fetch('/coop-branding.json',{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6000)});if(r.ok){const value=await r.json();apply(value);return value;}}catch(_){}return null;})();return request;}
 function ready(){
  const target=document.body||document.documentElement;
  if(!target){document.addEventListener('DOMContentLoaded',ready,{once:true});return;}
  void load();
  const observer=new MutationObserver(changes=>{if(data&&changes.some(c=>[...c.addedNodes].some(n=>n.nodeType===3||n.id==='erpBrandTitle'||n.id==='siteBrandName'||n.id==='footer-coop-name')))apply(data);});
  observer.observe(target,{childList:true,subtree:true});
  root.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect();});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
 root.CoopBranding=Object.freeze({apply,load,safe,version:'1.0.3'});
})(window);
