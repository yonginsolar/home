(() => {
  'use strict';
  const hub='https://coopco.kr';
  const validPortal=s=>typeof s==='string'&&s.length<=261&&
    /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s)&&
    !['https://coopco.kr','https://www.coopco.kr','https://auth.coopco.kr'].includes(s);
  const portals=new Set((document.querySelector('meta[name=coopco-portals]')?.content||'').split(' ').filter(validPortal));
  const callback='/coopco-connect';
  const endpoint='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
  const apikey='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
  const home=origin=>origin===hub?'/':'/membermanage.html';
  const storageKey=location.origin===hub?'coopco-member-auth-v1':'sb-ifdqlwxgqgsvnawmhlfc-auth-token';
  const pendingKey='coopco-handoff:pending:v1';
  const waitMs=9000;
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
      url(target,{action:'start',source:location.origin,next}):home(location.origin);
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
  const app=document.getElementById('app');
  const retryButton=document.getElementById('connect-retry');
  const loginLink=document.getElementById('connect-fallback');
  let activeStage=null, retryContext=null, leaving=false;
  const say=t=>{document.getElementById(portalDocument?'status':'connect-status').textContent=t;};
  const fallback=(next,retry=null,timedOut=false)=>{
    if(leaving)return false;
    loginLink.href=path(location.origin,next)||home(location.origin);
    loginLink.hidden=false;
    if(retryButton){
      retryButton.hidden=!retry;
      retryButton.disabled=false;
      retryButton.onclick=retry?()=>{if(!activeStage)void begin(retry.source,retry.next);}:null;
    }
    say(timedOut?'연결 확인 시간이 초과됐습니다. 다시 시도해 주세요.':
      '연결 로그인을 완료하지 못했습니다. 기존 로그인 상태는 유지됩니다.');
    app?.setAttribute('aria-busy','false');
    return false;
  };
  let arrival=null;
  function takeArrival(){
    const value=arrival;
    arrival=null;
    return value;
  }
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
  const ensureActive=signal=>{if(signal.aborted)throw signal.reason;};
  // Bound both the queue and the work. A transport that ignores cancellation
  // must not retain the lock or apply a session after the attempt has expired.
  function abortable(signal,task) {
    if(signal.aborted)return Promise.reject(signal.reason);
    return new Promise((resolve,reject)=>{
      const abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
      const end=(settle,result)=>{signal.removeEventListener('abort',abort);settle(result);};
      Promise.resolve().then(()=>{ensureActive(signal);return task();})
        .then(result=>end(resolve,result),error=>end(reject,error));
    });
  }
  async function bounded(task) {
    const controller=new AbortController();
    activeStage=controller;
    const timer=setTimeout(()=>controller.abort(new DOMException('HANDOFF_TIMEOUT','TimeoutError')),waitMs);
    try{return await abortable(controller.signal,()=>task(controller.signal));}
    finally{clearTimeout(timer);if(activeStage===controller)activeStage=null;}
  }
  window.addEventListener('pagehide',()=>{leaving=true;activeStage?.abort();});
  window.addEventListener('pageshow',e=>{
    if(e.persisted&&leaving&&location.pathname===callback){
      leaving=false;
      fallback(retryContext?.next,retryContext);
    }
  });
  async function send(action,input,token,signal) {
    ensureActive(signal);
    const headers={'Content-Type':'application/json',apikey};
    if(token)headers.Authorization='Bearer '+token;
    const res=await fetch(endpoint+'/functions/v1/coopco-session-handoff/'+action,{
      method:'POST',headers,body:JSON.stringify(input),cache:'no-store',redirect:'error',
      credentials:'omit',referrerPolicy:'no-referrer',signal,
    });
    if(!res.ok)throw new Error('HANDOFF_REQUIRED');
    return await res.json();
  }
  const authClient=(signal,overrides={})=>globalThis.supabase.createClient(endpoint,apikey,{
    auth:{storageKey,flowType:'pkce',detectSessionInUrl:false,autoRefreshToken:false,...overrides},
    global:{fetch:(resource,options)=>{ensureActive(signal);return fetch(resource,{...options,signal});}}
  }).auth;
  async function begin(source,next) {
    if(!route(source,location.origin)||!path(location.origin,next))return fallback(next);
    retryContext={source,next};
    if(retryButton){retryButton.disabled=true;retryButton.hidden=true;}
    loginLink.hidden=true;
    say('연결 상태를 확인하고 있습니다.');
    app?.setAttribute('aria-busy','true');
    try {
      const verifier=random(), started=Date.now(), requestState=random();
      const codeChallenge=await bounded(()=>challenge(verifier));
      if(leaving)return false;
      sessionStorage.setItem(pendingKey,JSON.stringify({source,next,verifier,state:requestState,started}));
      location.replace(url(source,{action:'issue',target:location.origin,challenge:codeChallenge,state:requestState}));
    } catch(error) { return fallback(next,retryContext,error?.name==='TimeoutError'); }
    return false;
  }
  async function start() {
    if(!available)return fallback();
    const action=value('action'), source=value('source'), target=value('target'), state=value('state');
    if(action==='start'){
      return begin(source,path(location.origin,value('next')));
    }
    if(action==='issue'){
      const codeChallenge=value('challenge');
      if(!route(location.origin,target)||!fixed.test(state)||!fixed.test(codeChallenge))return fallback();
      let result;
      try {
        result=await bounded(async signal=>{
          const {data,error}=await authClient(signal).getSession();
          ensureActive(signal);
          if(error)throw error;
          if(!data.session?.access_token)return null;
          return send('issue',{source_origin:location.origin,target_origin:target,callback_path:callback,
            code_challenge:codeChallenge,state},data.session.access_token,signal);
        });
      } catch(error) {
        if(!leaving)location.replace(url(target,{action:'fallback',state,retry:error?.name==='TimeoutError'?'timeout':'error'}));
        return false;
      }
      if(leaving)return false;
      const issued=result?.ok&&fixed.test(result.code);
      location.replace(url(target,issued?{action:'exchange',state,code:result.code}:
        {action:'fallback',state,...(result?{retry:'error'}:{})}));
      return false;
    }
    if(action!=='exchange'&&action!=='fallback')return fallback();
    const pending=parsed(sessionStorage.getItem(pendingKey));
    if(!pending||!route(pending.source,location.origin)||!fixed.test(state)||
      pending.state!==state||Date.now()-pending.started>120000)return fallback();
    sessionStorage.removeItem(pendingKey);
    const next=path(location.origin,pending.next)||home(location.origin);
    retryContext={source:pending.source,next};
    if(action==='fallback'){
      const retry=value('retry');
      return retry==='timeout'||retry==='error'?fallback(next,retryContext,retry==='timeout'):finish(next);
    }
    const code=value('code');
    if(!fixed.test(code)||!fixed.test(pending.verifier))return fallback(next);
    try {
      let confirmedOwner=null;
      // Match GoTrue's per-storage-key lock and also reject a changed local value
      // at the point of saving, including a sign-in completing in a second tab.
      await bounded(signal=>navigator.locks.request('lock:'+storageKey,{mode:'exclusive',signal},()=>abortable(signal,async()=>{
        const before=localStorage.getItem(storageKey), existing=parsed(before);
        if(before!==null&&(!existing?.access_token||!existing.user?.id))throw new Error('EXISTING_SESSION');
        const result=await send('exchange',{source_origin:pending.source,target_origin:location.origin,callback_path:callback,
          code,code_verifier:pending.verifier,state},existing?.access_token,signal);
        ensureActive(signal);
        if(localStorage.getItem(storageKey)!==before)throw new Error('SESSION_CHANGED');
        confirmedOwner=result.user_id;
        if(existing){
          if(!result.ok||!result.retained||result.user_id!==existing.user.id)throw new Error('SESSION_CHANGED');
          return;
        }
        if(!result.ok||typeof result.user_id!=='string'||!result.user_id||
          !result.session?.access_token||!result.session.refresh_token||result.retained)
          throw new Error('HANDOFF_REQUIRED');
        let candidate=null;
        const storage={
          getItem:key=>key===storageKey?candidate:null,
          removeItem:()=>{},
          setItem(key,v){
            ensureActive(signal);
            if(key!==storageKey||localStorage.getItem(key)!==before||parsed(v)?.user?.id!==result.user_id)
              throw new Error('SESSION_CHANGED');
            candidate=v;
          }
        };
        const auth=authClient(signal,{storage,lock:async(_name,_timeout,task)=>await task()});
        const {data,error}=await auth.setSession(result.session);
        ensureActive(signal);
        if(error||data.user?.id!==result.user_id||parsed(candidate)?.user?.id!==result.user_id||
          localStorage.getItem(storageKey)!==before)
          throw new Error('SESSION_CHANGED');
        localStorage.setItem(storageKey,candidate);
      })));
      if(leaving)return false;
      if(portalDocument&&next==='/'&&confirmedOwner)arrival={source:pending.source,owner:confirmedOwner};
      return finish(next);
    } catch(error) {
      const conflict=['EXISTING_SESSION','SESSION_CHANGED'].includes(error?.message);
      return fallback(next,conflict?null:retryContext,error?.name==='TimeoutError');
    }
  }
  const ready=start().catch(()=>fallback());
  globalThis.CoopcoHandoff=Object.freeze({canStart:available,startURL,ready,takeArrival});
})();
