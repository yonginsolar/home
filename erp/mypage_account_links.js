((root)=>{
  'use strict';
  const providers=[
    {name:'카카오',provider:'kakao',scopes:'account_email phone_number profile_nickname',button:'btnLinkKakao',hint:'kakaoLinkHint'},
    {name:'네이버',provider:'custom:naver',scopes:'openid profile',button:'btnLinkNaver',hint:'naverLinkHint'}
  ];
  function mount({client,actor,allowed,editing,showInfo}){
    const doc=root.document,$=id=>doc.getElementById(id);
    const panel=$('mypageAccountLinks'),tab=$('tab-info-btn'),status=$('mypageAccountLinkStatus');
    const guard=root.CoopRouteGuard,broker=root.AuthBrokerHelper;
    if(!actor||!panel||!tab||!guard||!broker||!allowed())return;
    let revision=0, invalidated=false, busy=false;
    const active=()=>!invalidated&&allowed()&&!root.frameElement?.hidden;
    const describe=text=>{status.textContent=text;status.hidden=!text;};
    const belongs=(user,provider)=>{
      const names=[...(user.identities||[]).map(x=>x.provider),...(Array.isArray(user.app_metadata?.providers)?user.app_metadata.providers:[]),user.app_metadata?.provider];
      return names.some(value=>broker.providerMatches(value,provider));
    };
    const hide=()=>{++revision;panel.hidden=true;providers.forEach(info=>{$(info.button).hidden=$(info.hint).hidden=true;});};
    function paint(user){
      panel.hidden=false;
      for(const info of providers){
        const linked=belongs(user,info.provider);
        $(info.button).hidden=linked;$(info.button).disabled=busy;$(info.hint).hidden=!linked;
      }
    }
    async function refresh(){
      if(!active()||!tab.classList.contains('active'))return;
      const ticket=++revision;
      try{
        const {data,error}=await client.auth.getUser();
        if(ticket!==revision||!active()||!tab.classList.contains('active'))return;
        if(error||!data?.user){hide();panel.hidden=false;describe('계정 연결 상태를 확인하지 못했습니다.');return;}
        if(data.user.id!==actor){hide();return;}
        paint(data.user);describe('');
      }catch{if(ticket===revision&&active()){hide();panel.hidden=false;describe('계정 연결 상태를 확인하지 못했습니다.');}}
    }
    function urls(provider){
      const destination=guard.buildAppPageUrl('mypage.html',{app:'erp',params:{'account-link':'1'}});
      const redirectTo=guard.buildAppPageUrl('auth_callback.html',{app:'erp',params:{linking:'true',provider:provider==='custom:naver'?'naver':provider,next:destination}});
      return {destination,redirectTo};
    }
    async function link(info){
      if(busy||!active()||!tab.classList.contains('active'))return;
      if(editing()){describe('내 정보 편집을 마친 뒤 계정을 연결해 주세요.');return;}
      busy=true;describe('');
      const ticket=++revision, current=()=>ticket===revision&&active()&&tab.classList.contains('active')&&!editing();
      providers.forEach(entry=>{$(entry.button).disabled=true;});
      try{
        const {data,error}=await client.auth.getUser();
        if(!current())return;
        if(error||data?.user?.id!==actor){hide();return;}
        if(belongs(data.user,info.provider)){paint(data.user);return;}
        const {destination,redirectTo}=urls(info.provider);
        try{root.localStorage.setItem('erp_auth_destination',destination);}catch(_){}
        const {data:result,error:linkError}=await client.auth.linkIdentity({
          provider:broker.normalizeProvider(info.provider),
          options:{redirectTo,scopes:broker.socialScopes(info.provider,info.scopes),skipBrowserRedirect:true}
        });
        if(!current())return;
        if(linkError||!result?.url)throw linkError||Error('LINK_UNAVAILABLE');
        root.top.location.assign(result.url);
      }catch(error){
        if(current()){
          const reason=String(error?.code||error?.message||'').toLowerCase();
          describe(/already.linked|identity_already_exists/.test(reason)
            ?`다른 계정에 연결된 ${info.name} 계정입니다.`
            :`${info.name} 계정을 연결하지 못했습니다.`);
        }
      }finally{busy=false;providers.forEach(entry=>{$(entry.button).disabled=false;});}
    }
    for(const info of providers)$(info.button).onclick=()=>void link(info);
    tab.addEventListener('shown.bs.tab',()=>void refresh());
    tab.addEventListener('hide.bs.tab',()=>{++revision;});
    root.addEventListener('pagehide',hide);
    root.addEventListener('pageshow',event=>{if(event.persisted)void refresh();});
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT'||(session?.user&&session.user.id!==actor)){invalidated=true;hide();}
      else if(event==='USER_UPDATED'&&session?.user?.id===actor)root.setTimeout(()=>void refresh(),0);
    });
    if(new URL(root.location.href).searchParams.get('account-link')==='1')showInfo();
    if(tab.classList.contains('active'))void refresh();
  }
  root.ErpMypageAccountLinks=Object.freeze({mount});
})(window);
