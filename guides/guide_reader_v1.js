(() => {
  'use strict';
  const mount=document.getElementById('guideContent'), gate=document.getElementById('guideGate');
  const message=document.getElementById('guideStatus'), login=document.getElementById('guideLogin'), retry=document.getElementById('guideRetry');
  const keys=new Set(['index','start','registry','meetings','accounting','members','approval','people']);
  const key=(location.pathname.match(/^\/guides\/(\w+?)(?:\.html)?\/?$/)?.[1]||'index');
  const base='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
  // The same publishable project and session storage as ERP login.
  const publicKey='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
  let generation=0,controller,owner='',accessToken='',loaded=false,reading=false,observer;
  const objectUrls=new Set();
  function status(text,action){
    message.textContent=text;gate.hidden=false;login.hidden=action!=='login';retry.hidden=action!=='retry';
  }
  function clear() {
    generation++;controller?.abort();observer?.disconnect();observer=null;
    for(const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls.clear();mount.replaceChildren();mount.hidden=true;owner='';accessToken='';reading=false;loaded=false;
    status('로그인 상태를 확인하는 중입니다.');
  }
  if(!window.supabase||!keys.has(key)){
    status('가이드를 준비하지 못했습니다.','retry');
    retry.onclick=()=>location.reload();return;
  }
  const client=window.supabase.createClient(base,publicKey,{auth:{detectSessionInUrl:false}});
  function read(kind,item,token,signal){
    return fetch(base+'/functions/v1/erp-guide-reader',{
      method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
      headers:{authorization:'Bearer '+token,apikey:publicKey,'Content-Type':'application/json','x-erp-host':location.hostname},
      body:JSON.stringify({kind,key:item}),signal,
    });
  }
  function show(body,ticket,signal){
    const template=document.createElement('template');
    template.innerHTML=body;
    if(template.content.querySelector('script,iframe,object,embed,base,link,meta,form,svg,math'))throw Error('GUIDE_MARKUP');
    for(const node of template.content.querySelectorAll('*')){
      for(const attr of node.attributes){
        if(/^on/i.test(attr.name)||(['href','src'].includes(attr.name)&&!attr.value.startsWith('/')&&!attr.value.startsWith('#'))||attr.value.startsWith('//'))throw Error('GUIDE_MARKUP');
      }
    }
    const guarded=[...template.content.querySelectorAll('img[src^="/guides/media/"]')];
    for(const img of guarded){
      const file=img.getAttribute('src').split('/').pop();
      img.removeAttribute('src');img.dataset.guideMedia=file;
      const width=Number(img.getAttribute('width')),height=Number(img.getAttribute('height'));
      if(width>0&&height>0)img.style.aspectRatio=width+' / '+height;
      for(const a of img.closest('figure')?.querySelectorAll('a[href^="/guides/media/"]')||[]){
        if(a.getAttribute('href')!=='/guides/media/'+file)continue;
        a.removeAttribute('href');a.dataset.guideOriginal=file;
      }
    }
    mount.replaceChildren(template.content);mount.hidden=false;gate.hidden=true;
    if(guarded.length){
      const open=async img=>{
        const name=img.dataset.guideMedia;
        try{
          if(ticket!==generation||!accessToken)return;
          const result=await read('media',name,accessToken,signal);
          if(!result.ok||result.headers.get('content-type')!=='image/jpeg')throw Error('MEDIA');
          const picture=await result.blob();
          if(ticket!==generation||!img.isConnected)return;
          if(picture.size>512*1024)throw Error('MEDIA');
          const url=URL.createObjectURL(picture);objectUrls.add(url);img.src=url;
          for(const a of img.closest('figure')?.querySelectorAll('[data-guide-original]')||[]){
            if(a.dataset.guideOriginal===name)a.href=url;
          }
        }catch{
          if(ticket===generation&&img.isConnected){
            const placeholder=document.createElement('span');
            placeholder.textContent=img.alt;
            for(const a of img.closest('figure')?.querySelectorAll('[data-guide-original]')||[])a.remove();
            img.replaceWith(placeholder);
          }
        }
      };
      if('IntersectionObserver' in window){
        observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer?.unobserve(entry.target);void open(entry.target);}});
        for(const img of guarded)observer.observe(img);
      }else for(const img of guarded)void open(img);
    }
    try{if(location.hash)document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();}catch{}
  }
  async function load(session,force=false){
    if(!session?.access_token||!session.user?.id){clear();status('로그인 후 ERP 이용 가이드를 볼 수 있습니다.','login');return;}
    if(!force&&owner===session.user.id&&(reading||loaded)){accessToken=session.access_token;return;}
    clear(); owner=session.user.id;accessToken=session.access_token;reading=true;
    controller=new AbortController();const signal=controller.signal,ticket=generation;
    const timeout=setTimeout(()=>{if(ticket===generation)controller.abort();},12000);
    try{
      const result=await read('page',key,session.access_token,signal);
      if(ticket!==generation)return;
      if(result.status===401){status('ERP에 다시 로그인해 주세요.','login');return;}
      if(result.status===403){status('현재 계정에서 이 조합의 ERP 이용 가이드를 열 수 없습니다.','login');return;}
      if(!result.ok)throw Error('READ');
      const data=await result.json();
      if(ticket!==generation)return;
      if(typeof data?.html!=='string'||!data.html)throw Error('READ');
      show(data.html,ticket,signal);loaded=true;
    }catch{if(ticket===generation)status('가이드를 불러오지 못했습니다.','retry');}
    finally{clearTimeout(timeout);if(ticket===generation)reading=false;}
  }
  async function check(force){
    const generationAtStart=generation;
    try{
      const {data,error}=await client.auth.getSession();
      if(generationAtStart!==generation)return;
      if(error)throw error;
      void load(data?.session,force);
    }catch{if(generationAtStart===generation)status('로그인 상태를 확인하지 못했습니다.','retry');}
  }
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'){clear();status('로그인 후 ERP 이용 가이드를 볼 수 있습니다.','login');}
    else if(['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED'].includes(event)) {
      const ticket=generation;
      setTimeout(()=>{if(ticket===generation)void load(session);},0);
    }
  });
  retry.addEventListener('click',()=>void check(true));
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',event=>{if(event.persisted)void check(true);});
  void check(false);
})();
