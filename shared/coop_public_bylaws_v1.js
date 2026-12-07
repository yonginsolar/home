(function(root){
 'use strict';
 const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
 function restrict(query,coop){
  if(!uuid.test(String(coop||'')))throw new Error('PUBLIC_BYLAWS_CONTEXT_MISSING');
  return query.eq('coop_id',coop).eq('category','doc').eq('is_active',true)
   .ilike('title','%규약%').not('title','ilike','%정관%').or('access_scope.eq.PUBLIC,access_scope.is.null');
 }
 function setAvailable(node,shown){node?.toggleAttribute('data-bylaws-available',shown===true);}
 root.CoopPublicBylaws=Object.freeze({restrict,setAvailable});
})(window);
