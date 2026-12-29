(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag,text) => {
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    return node;
  };
  const layout=$('guideLayout'), gate=$('guideGate'), body=$('guideBody'), reader=$('guideReader');
  const search=$('guideSearch'), matches=$('guideMatches'), titleBar=$('guideLocation'), toggleSteps=$('guideToggleSteps');
  const previous=$('guidePrevious'), next=$('guideNext');
  const catalog=window.ErpGuideIndex;
  const origin='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
  const publicKey='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
  const host=location.hostname;
  if(!window.supabase||!window.ErpRuntimeGuard||!catalog){
    gate.textContent='가이드를 불러오지 못했습니다.';
    return;
  }
  const client=window.supabase.createClient(origin,publicKey,{global:{headers:{'x-erp-host':host}},auth:{detectSessionInUrl:false}});
  let owner='', coop='', sector='', token='', expiresAt=0, generation=0, expiryTimer, pendingAuth;
  let sessionController=new AbortController(), viewController=null;
  let current=null, authCandidate='', cards=[], pendingOpen=null;
  const chapters=new Map(), pictures=new Map(), catalogButtons=new Map();

  function clear(message='로그인 상태를 확인하는 중입니다.'){
    generation++;clearTimeout(expiryTimer);clearTimeout(pendingAuth);
    sessionController.abort();viewController?.abort();sessionController=new AbortController();viewController=null;
    owner=coop=sector=token=authCandidate='';expiresAt=0;current=null;cards=[];pendingOpen=null;
    chapters.clear();
    for(const url of pictures.values())URL.revokeObjectURL(url);
    pictures.clear();body.replaceChildren();reader.hidden=layout.hidden=true;
    for(const button of catalogButtons.values())button.removeAttribute('aria-current');
    titleBar.textContent=titleBar.title='';
    body.setAttribute('aria-busy','false');
    matches.replaceChildren();matches.hidden=true;search.value='';$('guideMatchStatus').textContent='';
    gate.textContent=message;gate.hidden=false;
  }
  const loginRequired=()=>{
    clear();
    window.ErpRuntimeGuard.redirectToLogin({redirectUrl:'index.html'});
  };
  function refreshToken(session){
    token=session.access_token;
    expiresAt=Number(session.expires_at)*1000;
    clearTimeout(expiryTimer);
    if(expiresAt)expiryTimer=setTimeout(loginRequired,Math.max(0,expiresAt-Date.now()));
  }
  async function recover(){
    const ticket=generation;
    try {
      const {data,error}=await client.auth.getSession();
      if(ticket!==generation)return;
      if(error)throw error;
      if(!data?.session?.user?.id)return loginRequired();
      const latest=await window.ErpRuntimeGuard.getRuntime(client);
      if(ticket!==generation)return;
      if(!latest?.coop_id||latest.is_active===false)return clear('활성 조합에서 ERP 이용 가이드를 열 수 있습니다.');
      if(data.session.user.id!==owner||latest.coop_id!==coop||(latest.sector||'')!==sector){
        clear();void authorize();
      }else refreshToken(data.session);
    }catch(error){
      if(ticket===generation){if(window.ErpRuntimeGuard.isAuthError(error))loginRequired();else clear('로그인 상태를 확인하지 못했습니다.');}
    }
  }
  async function authorize(){
    const ticket=generation;
    try{
      const user=await window.ErpRuntimeGuard.requireUser(client,{redirectUrl:'index.html',alertFn:message=>{if(ticket===generation)gate.textContent=message;}});
      if(!user.ok||ticket!==generation)return;
      if(authCandidate&&authCandidate!==user.authUser?.id){clear();void authorize();return;}
      authCandidate=user.authUser?.id||'';
      const runtime=await window.ErpRuntimeGuard.getRuntime(client);
      if(ticket!==generation)return;
      const state=await client.auth.getSession();
      if(ticket!==generation)return;
      if(state.error)throw state.error;
      const session=state.data?.session;
      if(!runtime?.coop_id||runtime.is_active===false){clear('활성 조합에서 ERP 이용 가이드를 열 수 있습니다.');return;}
      if(!session?.access_token||!user.authUser?.id)return loginRequired();
      if(session.user.id!==user.authUser.id){clear();void authorize();return;}
      owner=user.authUser.id;coop=runtime.coop_id;sector=runtime.sector||'';refreshToken(session);
      gate.hidden=true;layout.hidden=false;
    }catch(error){
      if(ticket===generation){if(window.ErpRuntimeGuard.isAuthError(error))loginRequired();else clear('가이드를 불러오지 못했습니다.');}
    }
  }
  async function request(kind,key,signal){
    const ticket=generation;
    if(!token||(expiresAt&&Date.now()>=expiresAt))throw Error('AUTH');
    const result=await fetch(origin+'/functions/v1/erp-guide-reader',{
      method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
      headers:{authorization:'Bearer '+token,apikey:publicKey,'Content-Type':'application/json','x-erp-host':host},
      body:JSON.stringify({kind,key}),signal:AbortSignal.any([signal,sessionController.signal,AbortSignal.timeout(12000)])
    });
    if(ticket!==generation||signal.aborted)throw Error('STALE');
    if(result.status===401){loginRequired();throw Error('AUTH');}
    if(result.status===403){clear('현재 조합에서 ERP 이용 가이드를 열 수 없습니다.');throw Error('SCOPE');}
    if(!result.ok)throw Error('READ');
    return result;
  }
  async function chapter(key,signal){
    if(chapters.has(key))return chapters.get(key);
    const data=await (await request('chapter',key,signal)).json();
    if(signal.aborted)throw Error('STALE');
    if(data?.id!==key||!Array.isArray(data.sections)||!Array.isArray(data.quick?.steps))throw Error('CONTENT');
    chapters.set(key,data);return data;
  }

  function inline(container,value){
    const text=String(value??'');
    const markers=/\*\*([^*]+?)\*\*|\*([^*]+?)\*|`([^`]+)`/g;
    let last=0;
    for(const match of text.matchAll(markers)){
      container.append(text.slice(last,match.index));
      const node=el(match[1]?'strong':match[2]?'em':'code');
      if(match[3])node.textContent=match[3];else inline(node,match[1]||match[2]);
      container.append(node);last=match.index+match[0].length;
    }
    container.append(text.slice(last));return container;
  }
  const textBlock=(tag,value)=>inline(el(tag),value);
  async function loadPicture(img,caption,signal){
    const {key}=img.dataset;
    try{
      let url=pictures.get(key);
      if(!url){
        const result=await request('chapter-media',key,signal);
        if(result.headers.get('content-type')!=='image/jpeg')throw Error('MEDIA');
        const blob=await result.blob();
        if(signal.aborted||!img.isConnected)return;
        if(!blob.size||blob.size>768*1024)throw Error('MEDIA');
        url=pictures.get(key);
        if(!url){
          // A successful HTTP response may still be a truncated screenshot.
          const candidate=URL.createObjectURL(blob);
          try{
            const probe=new Image();
            await new Promise((resolve,reject)=>{probe.onload=resolve;probe.onerror=reject;probe.src=candidate;});
            if(signal.aborted||!img.isConnected)return;
            url=pictures.get(key);
            if(!url){url=candidate;pictures.set(key,url);}
          }finally{
            if(pictures.get(key)!==candidate)URL.revokeObjectURL(candidate);
          }
        }
      }
      if(!signal.aborted&&img.isConnected)img.src=url;
    }catch{
      if(!signal.aborted&&img.isConnected){
        const retry=el('button','캡처 다시 불러오기');retry.type='button';
        retry.onclick=()=>{retry.remove();void loadPicture(img,caption,signal);};
        caption.append(' ',retry);
      }
    }
  }
  function block(value,signals){
    switch(value.type){
      case 'quote':return textBlock('blockquote',value.text);
      case 'table':{
        const container=el('div');container.className='erg-table';
        const table=el('table'), head=el('thead'), tbody=el('tbody'), header=el('tr');
        for(const cell of value.header){const th=textBlock('th',cell);th.scope='col';header.append(th);}
        head.append(header);
        for(const cells of value.rows){const row=el('tr');for(const cell of cells)row.append(textBlock('td',cell));tbody.append(row);}
        table.append(head,tbody);container.append(table);return container;
      }
      case 'list':{
        const list=el(value.ordered?'ol':'ul');if(value.start)list.start=value.start;
        for(const item of value.items){const li=textBlock('li',item.text);for(const child of item.children)li.append(block(child,signals));list.append(li);}
        return list;
      }
      case 'image':{
        const figure=el('figure'), img=el('img'), caption=el('figcaption',value.caption);
        img.alt=value.caption;img.decoding='async';img.dataset.key=value.key;
        figure.append(img,caption);signals.push([img,caption]);return figure;
      }
      default:return textBlock('p',value.text);
    }
  }
  function cardData(data){
    const splitId={ch1:'ch1-intro',ch7:'ch7-1'}[data.id];
    const intro=[],steps=[];
    for(const section of data.sections){
      if(section.id===splitId){
        const list=section.blocks.find(block=>block.type==='list'&&block.ordered);
        const expected=data.id==='ch1'?4:6;
        if(list?.items.length!==expected)throw Error('CONTENT');
        intro.push(...section.blocks.filter(block=>block!==list));
        for(const [i,item] of list.items.entries()){
          steps.push({id:data.id+'-'+(i+1),heading:item.text,blocks:item.children});
        }
      }else if(section.heading)steps.push(section);
      else intro.push(...section.blocks);
    }
    return {intro:intro.filter(block=>!(data.id==='ch1'&&block.type==='paragraph'&&block.text===data.quick.summary)),steps};
  }
  function render(data,visibleCards,signal){
    const article=el('article');article.className='erg-chapter';article.id=data.id;
    article.append(el('h2',data.order+'장. '+(data.fullTitle||data.title)));
    const {intro,steps}=cardData(data), leadImages=[];
    if(data.quick.summary)article.append(textBlock('p',data.quick.summary));
    for(const item of intro)article.append(block(item,leadImages));
    if(data.quick.pitfall){
      const box=el('aside');box.className='erg-pitfall';box.setAttribute('aria-label','자주 하는 실수');
      box.append(el('strong','자주 하는 실수'),textBlock('div',data.quick.pitfall));article.append(box);
    }
    // The published guide's figures live in steps, never in the chapter lead.
    if(leadImages.length)throw Error('CONTENT');
    const stepList=el('div');stepList.className='erg-steps';
    for(const [i,detail] of steps.entries()){
      const section=el('section');section.id=detail.id;section.className='erg-step';
      const heading=el('h3'), button=el('button'), panel=el('div'), glyph=el('span','▾');
      button.type='button';button.className='erg-step-button';button.id=detail.id+'-button';
      const badge=el('span',String(i+1));badge.className='erg-step-badge';badge.setAttribute('aria-hidden','true');
      glyph.className='erg-step-glyph';glyph.setAttribute('aria-hidden','true');
      button.append(badge,textBlock('span',detail.heading.replace(/^\d+-\d+\.\s+/,'')),glyph);
      panel.id=detail.id+'-detail';panel.className='erg-step-detail';panel.setAttribute('aria-labelledby',button.id);
      button.setAttribute('aria-controls',panel.id);
      heading.append(button);section.append(heading,panel);stepList.append(section);
      const images=[];
      for(const item of detail.blocks)panel.append(block(item,images));
      let opening;
      const card={section,button,open:false,set(expanded){
        const changed=card.open!==expanded;
        card.open=expanded;panel.hidden=!expanded;button.setAttribute('aria-expanded',String(expanded));
        glyph.textContent=expanded?'▴':'▾';
        if(!changed)return;
        if(!expanded){opening?.abort();return;}
        opening=new AbortController();
        const mediaSignal=AbortSignal.any([opening.signal,signal]);
        for(const [img,caption] of images){
          caption.querySelector('button')?.remove();
          if(!img.hasAttribute('src'))void loadPicture(img,caption,mediaSignal);
        }
      }};
      card.set(false);
      button.onclick=()=>{card.set(!card.open);updateToggle();};
      visibleCards.push(card);
    }
    article.append(stepList);
    return article;
  }
  function updateToggle(){
    const expanded=cards.length>0&&cards.every(card=>card.open);
    toggleSteps.disabled=current==='all'||!cards.length;
    toggleSteps.setAttribute('aria-pressed',String(current!=='all'&&expanded));
    toggleSteps.textContent=current!=='all'&&expanded?'요약만 보기':'모두 펼치기';
  }
  function updateControls(){
    const index=catalog.findIndex(item=>item.id===current);
    for(const [id,button] of catalogButtons)button.toggleAttribute('aria-current',id===current);
    if(current&&catalogButtons.has(current))catalogButtons.get(current).setAttribute('aria-current','true');
    titleBar.textContent=index<0?'전체 매뉴얼 (0~8장)':catalog[index].order+'장 · '+catalog[index].title;
    titleBar.title=titleBar.textContent;
    updateToggle();
    previous.setAttribute('aria-disabled',String(index<=0));
    next.setAttribute('aria-disabled',String(index<0||index===catalog.length-1));
  }
  function revealChapter(){
    const mobile=matchMedia('(max-width:767.98px)').matches;
    const first=body.querySelector('h2,button')?.getBoundingClientRect();
    if(!mobile&&reader.getBoundingClientRect().top>=0&&first&&first.bottom<=innerHeight)return;
    reader.style.setProperty('--erg-workspace-offset',mobile&&window.frameElement?'64px':'0px');
    reader.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  async function open(key,target='',reveal=false){
    if(!owner||layout.hidden)return;
    // Keep the in-flight read; a later search may request another step in this same chapter.
    if(pendingOpen?.key===key){
      pendingOpen.target=target;
      pendingOpen.reveal=reveal;
      return;
    }
    const intent=pendingOpen={key,target,reveal};
    let failed=false;
    viewController?.abort();
    const controller=viewController=new AbortController(), signal=controller.signal;
    current=key;cards=[];
    reader.hidden=false;updateControls();
    const keys=key==='all'?catalog.map(item=>item.id):[key];
    const busy=keys.some(id=>!chapters.has(id));
    body.setAttribute('aria-busy',String(busy));
    if(busy){const message=el('p','가이드를 불러오는 중입니다.');message.role='status';body.replaceChildren(message);}
    try{
      const loaded=[];
      for(let i=0;i<keys.length;i+=3)loaded.push(...await Promise.all(keys.slice(i,i+3).map(id=>chapter(id,signal))));
      if(signal.aborted)return;
      const visibleCards=[];
      body.replaceChildren(...loaded.map(data=>render(data,visibleCards,signal)));
      cards=visibleCards;
      if(key==='all')for(const card of cards)card.set(true);
      if(intent.target){
        const card=cards.find(item=>item.section.id===intent.target);
        if(card){
          card.set(true);card.section.classList.add('erg-target');
          card.button.focus({preventScroll:true});card.section.scrollIntoView({block:'start'});
        }
      }
    }catch{
      if(signal.aborted)return;
      failed=true;
      const message=el('p','가이드를 불러오지 못했습니다.');message.role='alert';
      const retry=el('button','다시 불러오기');retry.type='button';retry.onclick=()=>void open(key,intent.target,intent.reveal);
      body.replaceChildren(message,retry);
    }finally{
      if(pendingOpen===intent)pendingOpen=null;
      if(!signal.aborted){
        body.setAttribute('aria-busy','false');
        updateToggle();
        if(intent.reveal||failed)revealChapter();
      }
    }
  }
  for(const data of catalog){
    const button=el('button',data.order+'장. '+data.title);button.type='button';button.dataset.chapter=data.id;
    button.onclick=()=>void open(data.id,'',true);
    catalogButtons.set(data.id,button);
    const row=el('li');row.append(button);$('guideChapters').append(row);
  }
  toggleSteps.onclick=()=>{
    if(toggleSteps.disabled)return;
    const expanded=cards.some(card=>!card.open);
    for(const card of cards)card.set(expanded);
    updateToggle();
  };
  $('guideAll').onclick=()=>void open('all','',true);
  function shift(step){
    const index=catalog.findIndex(item=>item.id===current);
    if(index>=0&&catalog[index+step])void open(catalog[index+step].id,'',true);
  }
  previous.onclick=()=>shift(-1);
  next.onclick=()=>shift(1);
  const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  function renderSearch(){
    const term=normalize(search.value);
    const hits=term?catalog.flatMap(item=>item.sections.filter(s=>[s.label,...s.terms,...(sector==='energy'?s.energyTerms??[]:[]),...(s.coopTerms?.[coop]??[])].some(value=>normalize(value).includes(term))).map(s=>[item,s])):[];
    // Prioritize a literal rate over a section number (2.2% vs 2-2); keep other fuzzy hits.
    const rate=search.value.normalize('NFKC').trim().match(/^(\d+\.\d+)\s*%?$/);
    if(rate){
      const exact=([,section])=>Number(section.terms.includes(rate[1]+'%'));
      hits.sort((a,b)=>exact(b)-exact(a));
    }
    // A chapter name is a search destination, not a keyword on every step.
    if(term){
      for(const item of catalog){
        const title=normalize(item.title);
        if(title===term)hits.unshift([item,null]);
        else if(term.length>1&&title.includes(term)&&!hits.some(([found])=>found===item))
          hits.push([item,null]);
      }
    }
    matches.replaceChildren();matches.hidden=!term||!hits.length;
    $('guideMatchStatus').textContent=term?(hits.length?'검색 결과 '+hits.length+'개':'검색 결과가 없습니다.'):'';
    $('guideMatchStatus').classList.toggle('erg-sr',!term||hits.length>0);
    for(const [item,result] of hits){
      const row=el('li'),button=el('button',item.order+'장 · '+(result?.label||item.title));button.type='button';
      button.onclick=()=>void open(item.id,result?.id||'',!result);row.append(button);matches.append(row);
    }
  }
  search.addEventListener('input',renderSearch);
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||((owner||authCandidate)&&session?.user?.id!==(owner||authCandidate)&&(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'))){
      clear();
      if(!session){pendingAuth=setTimeout(loginRequired,0);return;}
      pendingAuth=setTimeout(()=>void authorize(),0);
    }else if(owner&&session?.user?.id===owner&&event==='TOKEN_REFRESHED'){
      refreshToken(session);
      pendingAuth=setTimeout(()=>void recover(),0);
    }
  });
  window.addEventListener('pagehide',()=>clear());
  window.addEventListener('pageshow',event=>{if(event.persisted)void authorize();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&owner)void recover();});
  void authorize();
})();
