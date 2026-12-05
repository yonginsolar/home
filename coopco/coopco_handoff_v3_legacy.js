(() => {
  'use strict';
  const hub='https://coopco.kr';
  const portals=new Set(['https://www.yonginsolar.kr','https://hcrec.kr']);
  const callback='/coopco-connect';
  const endpoint='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
  const apikey='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
  const home=origin=>origin===hub?'/':'/membermanage.html';
  const storageKey=location.origin===hub?'coopco-member-auth-v1':'sb-ifdqlwxgqgsvnawmhlfc-auth-token';
  const pendingKey='coopco-handoff:pending:v1';
  const fixed=/^[A-Za-z0-9_-]{43}$/;
  const doc=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const route=(source,target)=>(source===hub&&portals.has(target))||(target===hub&&portals.has(source));
  const path=(origin,value)=>{
    if(value===home(origin))return value;
    if(portals.has(origin)&&value==='/membermanage#extra-capital')return value;
    if(!portals.has(origin)||typeof value!=='string'||!value.startsWith('/minutes/minutes_sign?minuteId='))return null;
    const id=value.slice('/minutes/minutes_sign?minuteId='.length);
    return doc.test(id)?'/minutes/minutes_sign?minuteId='+id:null;
  };
  const url=(origin,params)=>origin+callback+'#'+new URLSearchParams(params);
  function startURL(target,next=home(target)) {
    return route(location.origin,target)&&path(target,next)?
      url(target,{action:'start',source:location.origin,next}):target+home(target);
  }
  const available=Boolean(globalThis.crypto?.subtle&&navigator.locks?.request&&
    (location.origin===hub||portals.has(location.origin)));
  if(location.pathname!==callback){
    globalThis.CoopcoHandoff=Object.freeze({canStart:available,startURL});
    return;
  }

  const portalDocument=location.origin===hub&&Boolean(document.getElementById('app'));
  const raw=location.hash.slice(1);
  history.replaceState(null,'',callback);
  const fragment=new URLSearchParams(raw);
  const value=key=>fragment.getAll(key).length===1?fragment.get(key):'';
  const say=t=>{document.getElementById(portalDocument?'status':'connect-status').textContent=t;};
  const fallback=next=>{
    const a=document.getElementById('connect-fallback');
    a.href=path(location.origin,next)||home(location.origin);
    a.hidden=false;
    say('연결 로그인을 완료하지 못했습니다. 기존 로그인 상태는 유지됩니다.');
    document.getElementById('app')?.setAttribute('aria-busy','false');
    return false;
  };
  const finish=next=>{
    if(portalDocument&&next==='/'){
      history.replaceState(null,'',next);
      return true;
    }
    location.replace(next);
    return false;
  };
  const encoded=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  const random=()=>encoded(crypto.getRandomValues(new Uint8Array(32)));
  const challenge=async verifier=>encoded(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const parsed=raw=>{
    if(!raw)return null;
    try {return JSON.parse(raw);} catch {return {};}
  };
  async function send(action,input,token) {
    const headers={'Content-Type':'application/json',apikey};
    if(token)headers.Authorization='Bearer '+token;
    const res=await fetch(endpoint+'/functions/v1/coopco-session-handoff/'+action,{
      method:'POST',headers,body:JSON.stringify(input),cache:'no-store',redirect:'error',
      credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000),
    });
    if(!res.ok)throw new Error('HANDOFF_REQUIRED');
    return await res.json();
  }
  const authClient=(overrides={})=>globalThis.supabase.createClient(endpoint,apikey,{
    auth:{storageKey,flowType:'pkce',detectSessionInUrl:false,autoRefreshToken:false,...overrides}
  }).auth;
  async function start() {
    if(!available)return fallback();
    const action=value('action'), source=value('source'), target=value('target'), state=value('state');
    if(action==='start'){
      const next=path(location.origin,value('next'));
      if(!route(source,location.origin)||!next)return fallback(next);
      const verifier=random(), started=Date.now(), requestState=random();
      sessionStorage.setItem(pendingKey,JSON.stringify({source,next,verifier,state:requestState,started}));
      location.replace(url(source,{action:'issue',target:location.origin,challenge:await challenge(verifier),state:requestState}));
      return;
    }
    if(action==='issue'){
      const codeChallenge=value('challenge');
      if(!route(location.origin,target)||!fixed.test(state)||!fixed.test(codeChallenge))return fallback();
      let result;
      try {
        const {data,error}=await authClient().getSession();
        if(error||!data.session?.access_token)throw new Error('SOURCE_LOGIN');
        result=await send('issue',{source_origin:location.origin,target_origin:target,callback_path:callback,
          code_challenge:codeChallenge,state},data.session.access_token);
      } catch {
        location.replace(url(target,{action:'fallback',state}));
        return;
      }
      location.replace(url(target,{action:result.ok&&fixed.test(result.code)?'exchange':'fallback',state,code:result.code||''}));
      return;
    }
    if(action!=='exchange'&&action!=='fallback')return fallback();
    const pending=parsed(sessionStorage.getItem(pendingKey));
    if(!pending||!route(pending.source,location.origin)||!fixed.test(state)||
      pending.state!==state||Date.now()-pending.started>120000)return fallback();
    sessionStorage.removeItem(pendingKey);
    const next=path(location.origin,pending.next)||home(location.origin);
    if(action==='fallback')return finish(next);
    const code=value('code');
    if(!fixed.test(code)||!fixed.test(pending.verifier))return fallback(next);
    try {
      // Match GoTrue's per-storage-key lock and also reject a changed local value
      // at the point of saving, including a sign-in completing in a second tab.
      await navigator.locks.request('lock:'+storageKey,{mode:'exclusive'},async()=>{
        const before=localStorage.getItem(storageKey), existing=parsed(before);
        if(before!==null&&(!existing?.access_token||!existing.user?.id))throw new Error('EXISTING_SESSION');
        const result=await send('exchange',{source_origin:pending.source,target_origin:location.origin,callback_path:callback,
          code,code_verifier:pending.verifier,state},existing?.access_token);
        if(localStorage.getItem(storageKey)!==before)throw new Error('SESSION_CHANGED');
        if(existing){
          if(!result.ok||!result.retained||result.user_id!==existing.user.id)throw new Error('SESSION_CHANGED');
          return;
        }
        if(!result.ok||!result.session?.access_token||!result.session.refresh_token||result.retained)
          throw new Error('HANDOFF_REQUIRED');
        const storage={
          getItem:key=>localStorage.getItem(key),
          removeItem:()=>{},
          setItem(key,v){
            if(key!==storageKey||localStorage.getItem(key)!==before||parsed(v)?.user?.id!==result.user_id)
              throw new Error('SESSION_CHANGED');
            localStorage.setItem(key,v);
          }
        };
        const auth=authClient({storage,lock:async(_name,_timeout,task)=>await task()});
        const {data,error}=await auth.setSession(result.session);
        if(error||data.user?.id!==result.user_id||parsed(localStorage.getItem(storageKey))?.user?.id!==result.user_id)
          throw new Error('SESSION_CHANGED');
      });
      return finish(next);
    } catch { return fallback(next); }
  }
  const ready=start().catch(()=>fallback());
  globalThis.CoopcoHandoff=Object.freeze({canStart:available,startURL,ready});
})();
