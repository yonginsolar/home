/* A fixed navigation hint. This never authenticates or submits an application. */
(function(root){
 'use strict';
 const route='/membermanage#extra-capital';
 const host=where=>String(where?.hostname||'').toLowerCase().replace(/\.$/,'');
 const allowed=context=>!!context?.coop_id&&context.platform_features?.capital_shortcut===true;
 const isPortalCoop=(id,context,where=root.location)=>allowed(context)&&String(id||'')===String(context.coop_id)&&
  where.protocol==='https:'&&!where.port&&host(where)===host(context);
 const isEditor=(runtime,where=root.location)=>allowed(runtime)&&runtime.is_active===true&&where.protocol==='https:'&&!where.port;
 function hasIntent(where=root.location){
  return where.protocol==='https:'&&!where.port
    &&where.pathname==='/membermanage'&&!where.search&&where.hash==='#extra-capital';
 }
 function setPreset(select,allowed){
  if(!select)return;
  const prior=select.value,old=select.querySelector('option[data-hcrec-capital-preset]');
  if(allowed&&!old){
   const option=document.createElement('option');option.value=route;option.textContent='증좌하기';option.dataset.hcrecCapitalPreset='';
   const join=Array.from(select.options).find(x=>x.value==='/signup.html');
   select.insertBefore(option,join?.nextElementSibling||null);select.value=prior;
  }else if(!allowed&&old)old.remove();
 }
 function enter(options){
  if(!hasIntent(options.where)||!options.actor||!options.current())return false;
  // A settled member dashboard, not a requested ID or an OAuth flag, owns the shortcut.
  const eligible=options.mode==='current'&&isPortalCoop(options.coop,options.context,options.where)
    &&isPortalCoop(options.member?.coop_id,options.context,options.where)
    &&!!options.member?.id&&String(options.member.id)===String(options.rootProfile||'')
    &&(!options.member.auth_user_id||String(options.member.auth_user_id)===String(options.actor))
    &&options.eligible===true;
  if(!eligible){options.consume();return false;}
  if(!options.showFunds()||!options.current())return false;
  options.consume();options.openExtra();return true;
 }
 root.CoopCapitalShortcut=root.CoopHcrecCapitalShortcut=Object.freeze({route,isPortalCoop,isEditor,hasIntent,setPreset,enter});
})(window);
