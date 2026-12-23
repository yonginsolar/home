/* Generated from the following same-directory sources: reles/stage_20261212_first_menu/pack.cjs */
/* shared/scroll_boundary.js */
/* Scroll boundary v1.0.0. No Auth, network, persistence, input edits or page reloads. */
(function(root){
 'use strict';
 if(root.CoopScrollBoundary)return;
 const doc=root.document,style=doc.createElement('style');
 style.id='coop-scroll-boundary';
 style.textContent='html,body{overscroll-behavior-y:none}';
 doc.head.append(style);
 let gesture=null;
 function editable(node){return !!node?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="slider"],[data-scroll-boundary-native]');}
 function clear(){gesture=null;}
 doc.addEventListener('touchstart',event=>{
  gesture=null;
  if(event.touches.length!==1||editable(event.target)||!root.getSelection?.()?.isCollapsed)return;
  const t=event.touches[0];gesture={id:t.identifier,x:t.clientX,y:t.clientY,target:event.target};
 },{passive:true,capture:true});
 doc.addEventListener('touchmove',event=>{
  const g=gesture;
  if(!g||event.touches.length!==1){gesture=null;return;}
  const t=event.touches[0];
  if(t.identifier!==g.id||editable(event.target)||!root.getSelection?.()?.isCollapsed)return;
  const dx=t.clientX-g.x,dy=t.clientY-g.y;
  // Only the downward vertical boundary gesture is cancelled. Upward scrolling,
  // horizontal photo swipes, pinch zoom, text selection and native inputs stay native.
  if(dy<=0||dy<=Math.abs(dx)*1.2||!event.cancelable)return;
  const scrolling=doc.scrollingElement||doc.documentElement;
  if(Math.max(scrolling.scrollTop,root.scrollY||0)>1)return;
  let node=g.target?.nodeType===1?g.target:g.target?.parentElement;
  while(node&&node!==scrolling&&node!==doc.body&&node!==doc.documentElement){
   if(node.scrollTop>1&&node.scrollHeight>node.clientHeight+1&&/^(auto|scroll|overlay)$/.test(root.getComputedStyle(node).overflowY))return;
   node=node.parentElement;
  }
  event.preventDefault();
 },{passive:false,capture:true});
 doc.addEventListener('touchend',clear,{passive:true,capture:true});
 doc.addEventListener('touchcancel',clear,{passive:true,capture:true});
 root.addEventListener('pagehide',clear);
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)clear();});
 root.CoopScrollBoundary=Object.freeze({version:'1.0.0'});
})(window);
;
/* shared/coop_dialog.js */
/* Cooperative dialogs v1.0.2 | 2026-11-12
 * Text-only, async choices. No Auth, network, storage or native-alert fallback. */
(function (root) {
  'use strict';
  if (root.CoopDialog) return;
  const queue = [];
  let active = null, sequence = 0;
  const cancelled = kind => kind === 'prompt' ? null : kind === 'confirm' ? false : undefined;
  function visible(owner) {
    try {
      let current=owner;
      while (current) {
        if (current.closed) return false;
        const frame=current.frameElement;
        if (!frame) return true;
        if (!frame.isConnected || frame.hidden || frame.closest('[hidden]')) return false;
        current=current.parent;
      }
      return false;
    }
    catch (_) { return false; }
  }
  function host() {
    try { return root.parent !== root && root.parent.location.origin === root.location.origin && root.parent.CoopDialog; }
    catch (_) { return null; }
  }
  function style() {
    if (root.document.getElementById('coop-dialog-style')) return;
    const node = root.document.createElement('style'); node.id = 'coop-dialog-style';
    node.textContent = `
      dialog.coop-dialog{box-sizing:border-box;width:min(560px,calc(100vw - 32px));max-height:calc(100dvh - 40px);padding:0;border:1px solid #cbd5e1;border-radius:16px;background:#fff;color:#172033;box-shadow:0 24px 70px #0f172a40;font:16px/1.65 Pretendard,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow:auto;color-scheme:light}
      dialog.coop-dialog:not([open]){display:none}dialog.coop-dialog::backdrop{background:#0f172a75}
      .coop-dialog-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 24px;border-bottom:1px solid #e2e8f0}.coop-dialog-heading h2{margin:0;font-family:inherit;font-weight:700;font-size:19px;line-height:1.5}.coop-dialog-close{border:0;background:none;color:inherit;padding:4px 8px;font-family:inherit;font-size:24px;line-height:1;cursor:pointer}
      .coop-dialog-message{margin:0;padding:22px 24px;white-space:pre-wrap;overflow-wrap:break-word}dialog.coop-dialog .coop-dialog-input{box-sizing:border-box;display:block;min-width:0;max-width:calc(100% - 48px);width:calc(100% - 48px);margin:0 24px 20px;padding:11px 12px;border:1px solid #94a3b8;border-radius:8px;background:#fff;color:#172033;font:inherit}
      .coop-dialog-actions{display:flex;justify-content:flex-end;gap:10px;padding:16px 24px;border-top:1px solid #e2e8f0}.coop-dialog-button{border:1px solid #94a3b8;background:#fff;color:#172033;border-radius:8px;padding:9px 20px;font-family:inherit;font-weight:600;font-size:16px;line-height:1.5;cursor:pointer}.coop-dialog-button[data-choice="yes"]{background:#166534;border-color:#166534;color:#fff}.coop-dialog-button:hover{filter:brightness(.95)}.coop-dialog-button:focus-visible,.coop-dialog-close:focus-visible,.coop-dialog-input:focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
      dialog.coop-dialog[data-theme="dark"]{background:#172033;color:#f1f5f9;border-color:#475569;color-scheme:dark}dialog.coop-dialog[data-theme="dark"] .coop-dialog-heading,dialog.coop-dialog[data-theme="dark"] .coop-dialog-actions{border-color:#475569}dialog.coop-dialog[data-theme="dark"] .coop-dialog-input,dialog.coop-dialog[data-theme="dark"] .coop-dialog-button{background:#253149;color:#f1f5f9;border-color:#64748b}dialog.coop-dialog[data-theme="dark"] .coop-dialog-button[data-choice="yes"]{background:#166534;color:#fff}
      @media(max-width:480px){.coop-dialog-heading,.coop-dialog-actions{padding:14px 18px}.coop-dialog-message{padding:18px}dialog.coop-dialog .coop-dialog-input{max-width:calc(100% - 36px);width:calc(100% - 36px);margin-left:18px;margin-right:18px}}@media print{dialog.coop-dialog,dialog.coop-dialog::backdrop{display:none!important}}
    `;
    root.document.head.append(node);
  }
  function captureSelection(item) {
    try {
      const field = item.focus;
      item.textControl = /^(INPUT|TEXTAREA)$/.test(field?.tagName);
      item.selection = null; item.range = null;
      if (item.textControl) {
        if (typeof field.selectionStart === 'number') item.selection = {
          start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,
          value:field.value,scrollTop:field.scrollTop,scrollLeft:field.scrollLeft
        };
      } else {
        const selection = item.owner.getSelection();
        if (selection?.rangeCount) item.range = selection.getRangeAt(0).cloneRange();
      }
    } catch (_) {}
  }
  function finish(item, value) {
    if (active !== item || item.done) return;
    if (!visible(item.owner)) value=cancelled(item.kind);
    const focused = root.document.activeElement;
    const returnFocus = focused === item.focus || focused === root.document.body || item.dialog?.contains(focused);
    item.done = true; active = null;
    if (item.dialog?.open) item.dialog.close();
    item.dialog?.remove();
    if (returnFocus && visible(item.owner) && item.focus?.isConnected && !item.focus.disabled
        && !item.focus.closest('[hidden],[inert]') && item.focus.getClientRects().length
        && (item.owner === root || item.owner.document.activeElement === item.focus
            || item.owner.document.activeElement === item.owner.document.body)) {
      try {
        item.focus.focus({preventScroll:true});
        if (item.textControl) {
          if (item.selection && item.selection.value === item.focus.value) {
            const saved = item.selection;
            item.focus.setSelectionRange(saved.start,saved.end,saved.direction);
            item.focus.scrollTop=saved.scrollTop;item.focus.scrollLeft=saved.scrollLeft;
          }
        } else if (item.range && item.range.startContainer.isConnected && item.range.endContainer.isConnected) {
          const selection = item.owner.getSelection(); selection.removeAllRanges(); selection.addRange(item.range);
        }
      } catch (_) {}
    }
    item.resolve(value);
    root.queueMicrotask(showNext);
  }
  function showNext() {
    if (active || !queue.length) return;
    const item = queue.shift();
    if (!visible(item.owner) || !root.document.body) { item.resolve(cancelled(item.kind)); root.queueMicrotask(showNext); return; }
    active = item;
    try {
      if (item.owner.document.activeElement === item.focus) captureSelection(item);
      style();
      const doc = root.document, dialog = doc.createElement('dialog'); item.dialog = dialog;
      dialog.className = 'coop-dialog'; dialog.dataset.coopDialog = 'true'; dialog.setAttribute('role','alertdialog');
      const id = 'coop-dialog-' + (++sequence);
      dialog.setAttribute('aria-labelledby',id+'-title');dialog.setAttribute('aria-describedby',id+'-message');
      const erp = root.__COOP_ROUTE_APP__ === 'erp' || !!root.ErpRuntimeGuard || /^\/erp(?:\/|$)/.test(root.location.pathname);
      if (!erp && (doc.documentElement.dataset.theme === 'dark' || doc.body.dataset.theme === 'dark')) dialog.dataset.theme='dark';
      const heading = doc.createElement('div');heading.className='coop-dialog-heading';
      const title = doc.createElement('h2');title.id=id+'-title';title.textContent=item.options.title || (item.kind==='alert'?'안내':item.kind==='prompt'?'입력':'확인');
      const close = doc.createElement('button');close.type='button';close.className='coop-dialog-close';close.setAttribute('aria-label','닫기');close.textContent='×';close.onclick=()=>finish(item,cancelled(item.kind));
      heading.append(title,close);
      const message = doc.createElement('p');message.className='coop-dialog-message';message.id=id+'-message';message.textContent=item.message;
      const actions = doc.createElement('div');actions.className='coop-dialog-actions';
      dialog.append(heading,message);
      let input;
      if (item.kind==='prompt') {
        input=doc.createElement('input');input.type='text';input.className='coop-dialog-input';input.value=item.value;
        input.setAttribute('aria-label',item.options.inputLabel || item.message);input.dataset.erpQueryControl='';
        input.autocomplete='off';input.maxLength=item.options.maxLength || 2000;dialog.append(input);
      }
      const add = (choice,label) => {const button=doc.createElement('button');button.type='button';button.className='coop-dialog-button';button.dataset.choice=choice;button.textContent=label;button.onclick=()=>finish(item,choice==='yes'?(item.kind==='prompt'?input.value:true):cancelled(item.kind));actions.append(button);return button;};
      const cancel = item.kind!=='alert' ? add('no',item.options.cancelText||'취소') : null;
      const accept = add('yes',item.options.confirmText||'확인');dialog.append(actions);
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(item,cancelled(item.kind));});
      dialog.addEventListener('close',()=>{if(!item.done)finish(item,cancelled(item.kind));});
      // The choice belongs to this dialog, not an editor/Bootstrap modal behind it.
      dialog.addEventListener('click',event=>event.stopPropagation());
      dialog.addEventListener('keydown',event=>{
        event.stopPropagation();
        if(event.key==='Escape'){event.preventDefault();finish(item,cancelled(item.kind));}
        else if(event.key==='Enter'&&item.kind==='prompt'&&!event.isComposing){event.preventDefault();accept.click();}
      });
      // A standalone Bootstrap editor's focus trap accepts descendants of its own modal.
      (doc.querySelector('.modal.show')||doc.body).append(dialog);
      dialog.showModal();(input||cancel||accept).focus({preventScroll:true});if(input)input.select();
    } catch (_) { finish(item,cancelled(item.kind)); }
  }
  function localRequest(kind,message,value,options={},owner=root) {
    if (!visible(owner)) return Promise.resolve(cancelled(kind));
    const text=String(message??'');
    if (kind==='alert') {
      const existing=[active,...queue].find(item=>item?.kind===kind&&item.owner===owner&&item.message===text);
      if(existing)return existing.promise;
    }
    if (queue.length>=10) return Promise.resolve(cancelled(kind));
    const item={kind,message:text,value:String(value??''),options:options&&typeof options==='object'?options:{},owner,done:false};
    try {
      item.focus=owner.document.activeElement;
      if(active?.owner===owner && active.dialog?.contains(item.focus))item.focus=active.focus;
      captureSelection(item);
    }catch(_){}
    item.promise=new Promise(resolve=>{item.resolve=resolve;});queue.push(item);showNext();return item.promise;
  }
  function request(kind,message,value,options) {
    const parent=host();return parent?parent.forOwner(root,kind,message,value,options):localRequest(kind,message,value,options);
  }
  function cancelAll(owner) {
    const parent=host();if(parent)return parent.cancelAll(owner||root);
    for(let i=queue.length-1;i>=0;i--)if(!owner||queue[i].owner===owner){const item=queue.splice(i,1)[0];item.resolve(cancelled(item.kind));}
    if(active&&(!owner||active.owner===owner))finish(active,cancelled(active.kind));
  }
  root.CoopDialog=Object.freeze({
    alert:(message,options)=>request('alert',message,'',options),
    confirm:(message,options)=>request('confirm',message,'',options),
    prompt:(message,value='',options)=>request('prompt',message,value,options),
    forOwner:(owner,kind,message,value,options)=>{const up=host();return up?up.forOwner(owner,kind,message,value,options):localRequest(kind,message,value,options,owner);},cancelAll,
    hasPending:()=>!!active||queue.length>0,version:'1.0.2'
  });
  root.addEventListener('pagehide',()=>cancelAll(root));
})(window);
;
/* shared/hero_banner_platform_v1.js */
/* Optional banners: selected display image only, no Auth/DB writes or original fetch. */
(function(root){
 'use strict';
 let settings=null,slides=[],current=0,timer=null,signature='',hero,controls,link,mobileImage,photoFrame,manualPause=false,hover=false,transition,imageTicket=0;
 let photoStatus,photoText,photoRetry,photoTimer=null,photoURL='',photoState='idle',linkURL='',linkTitle='';
 let inView=typeof root.IntersectionObserver!=='function';
 let gesture=null,suppressClickUntil=0;
 const preview=new URLSearchParams(location.search).get('home_preview')==='1';
 let memberShortcut=false;
 const signupLink=value=>{try{const u=new URL(value,location.href);
  return u.origin===location.origin&&!u.search&&!u.hash&&['/signup','/signup.html','/join','/join.html'].includes(u.pathname);
 }catch(_){return false;}};
 const extraCapital='/membermanage#extra-capital';
 let memberMode='checking',buttonSpec=null,paintedButton=null;
 const reduced=root.matchMedia?.('(prefers-reduced-motion: reduce)');
 const phone=root.matchMedia?.('(max-width:767.98px)');
 function safeLink(value){const v=String(value||'').trim();if(!v||/[\x00-\x20<>"'\\]/.test(v)||/^\/\//.test(v))return '';if(/^#[A-Za-z0-9_-]+$/.test(v)||/^\/[^/]/.test(v))return v;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?v:'';}catch(_){return '';}}
 function image(value){const v=String(value||'');if(preview&&/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(v))return v;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?(root.CoopDisplayImages?.display(v)||v):'';}catch(_){return '';}}
 function stop(){if(timer)clearTimeout(timer);timer=null;}
 function start(){stop();if(inView&&slides.length>1&&photoState!=='loading'&&settings.hero_autoplay!==false&&!manualPause&&!hover&&!document.hidden&&!hero.contains(document.activeElement)&&!preview)timer=setTimeout(()=>choose((current+1)%slides.length),8000);}
 function action(value){return memberShortcut&&signupLink(value)?memberMode==='checking'?'':memberMode==='active'?extraCapital:value:value;}
 function linked(value,title){linkURL=safeLink(value);linkTitle=String(title||'');const href=action(linkURL);link.hidden=preview||!href||['loading','error'].includes(photoState);hero.classList.toggle('is-hero-linked',!link.hidden);if(href){link.href=href;link.setAttribute('aria-label',href===extraCapital&&linkURL!==extraCapital?'증좌하기':title?title+' · 자세히 보기':'배너 안내 페이지로 이동');}else link.removeAttribute('href');}
 function applyMemberButton(force=false){
  const button=document.getElementById('public-hero-cta');
  if(!button||!buttonSpec)return;
  const {label,value,styles}=buttonSpec;
  const changed=memberShortcut&&signupLink(value)&&['조합원 가입하기','조합원 가입'].includes(label.trim());
  if(!changed){if(paintedButton===button){button.removeAttribute('aria-disabled');delete button.dataset.heroMemberAction;}paintedButton=null;return;}
  if(!force&&paintedButton===button&&button.dataset.heroMemberAction===memberMode)return;
  paintedButton=button;button.dataset.heroMemberAction=memberMode;
  const href=action(value);
  if(href)button.setAttribute('href',href);else button.removeAttribute('href');
  if(href)button.removeAttribute('aria-disabled');else button.setAttribute('aria-disabled','true');
  if(memberMode==='original'&&styles&&root.CoopTextStyles)root.CoopTextStyles.paint(button,label,styles);
  else button.textContent=memberMode==='checking'?'가입 상태 확인 중':memberMode==='active'?'증좌하기':label;
 }
 function setMemberAction(context,state){
  const nextAllowed=!preview&&root===root.top&&location.protocol==='https:'&&!location.port
   && !!context?.coop_id&&context.hostname===location.hostname&&context.platform_features?.hero_join_to_capital===true;
  const next=nextAllowed&&['active','original'].includes(state)?state:'checking';
  if(next===memberMode&&memberShortcut===nextAllowed)return;memberMode=next;memberShortcut=nextAllowed;
  applyMemberButton();
  if(link)linked(linkURL,linkTitle);
 }
 function caption(node,value){if(!node)return;node.textContent=String(value||'');node.hidden=!node.textContent.trim();}
 function photoSource(s,p){
  const src=image(phone?.matches&&p?.mobile_image_source!=='desktop'&&s?.mobile_image_url?s.mobile_image_url:s?.image_url);
  return root.CoopHomeWaveImages?.heroUrl(src)||src;
 }
 function selectedImage(s){return photoSource(s,slides.length?settings?.home_display_options?.slides?.[current]:settings?.home_display_options?.hero);}
 let firstPhoto=null;
 function prepareFirst(value){
  if(preview||!value||settings||firstPhoto)return;
  const slide=value.hero_slides_enabled===true&&Array.isArray(value.hero_slides)&&value.hero_slides.find(s=>s&&image(s.image_url));
  const url=slide?photoSource(slide,value.home_display_options?.slides?.[0]):photoSource({
   image_url:value.hero_image_url,mobile_image_url:value.hero_mobile_image_url
  },value.home_display_options?.hero);
  if(!url)return;
  const probe=new Image();probe.fetchPriority='high';firstPhoto={url,probe};probe.src=url;
 }
 function showPhoto(url,force=false){
  if(!force&&photoURL===url)return;
  if(photoTimer)clearTimeout(photoTimer);photoTimer=null;const ticket=++imageTicket;photoURL=url;photoState=url?'loading':'idle';
  hero.classList.toggle('has-mobile-image',!!url);photoFrame.hidden=!url;mobileImage.hidden=true;mobileImage.removeAttribute('src');photoStatus.hidden=!url;photoRetry.hidden=true;photoText.textContent=url?'사진을 불러오는 중입니다…':'';linked(linkURL,linkTitle);
  if(!url)return;
  if(!slides.length&&url.startsWith('/assets/home-wave1/hero-'))hero.style.setProperty('--hero-background-image',`url(${JSON.stringify(url)})`);
  const finish=ok=>{if(ticket!==imageTicket||photoState!=='loading')return;if(photoTimer)clearTimeout(photoTimer);photoTimer=null;photoState=ok?'ready':'error';photoStatus.hidden=ok;photoRetry.hidden=ok;photoText.textContent=ok?'':'사진을 불러오지 못했습니다.';if(ok){mobileImage.src=url;mobileImage.hidden=false;}linked(linkURL,linkTitle);root.AOS?.refresh?.();start();};
  photoTimer=setTimeout(()=>finish(false),15000);
  const ready=!force&&firstPhoto?.url===url?firstPhoto.probe:null;
  firstPhoto=null;
  const probe=ready||new Image();probe.onload=()=>finish(true);probe.onerror=()=>finish(false);
  if(!ready){probe.fetchPriority=force||current===0?'high':'auto';probe.src=url;}
  else if(probe.complete)finish(probe.naturalWidth>0);
 }
 function choose(index){
  if(!hero||!slides.length)return;current=Math.max(0,Math.min(slides.length-1,index));const s=slides[current],url=selectedImage(s);
  stop();transition.style.opacity='0';if(url)hero.style.setProperty('--hero-background-image',`url(${JSON.stringify(url)})`);else if(preview)hero.style.setProperty('--hero-background-image','none');
  hero.style.setProperty('--hero-background-position',s.image_position||'center');hero.style.setProperty('--hero-overlay-opacity',String(Number(s.overlay??35)/100));hero.style.setProperty('--hero-text-align',s.text_align||'center');hero.style.setProperty('--hero-content-align',{top:'flex-start',center:'center',bottom:'flex-end'}[s.text_position]||'center');
  caption(document.getElementById('public-hero-title'),s.title);caption(document.getElementById('public-hero-subtitle'),s.subtitle);
  const button=document.getElementById('public-hero-cta'),buttonHref=safeLink(s.button_url);caption(button,s.button_label);if(buttonHref)button.href=buttonHref;else button.removeAttribute('href');button.hidden=!String(s.button_label||'').trim()||!buttonHref;
  buttonSpec={label:String(s.button_label||''),value:buttonHref};applyMemberButton(true);
  const content=hero.querySelector(':scope > .container');if(content)content.hidden=settings.hero_content_visible===false||![s.title,s.subtitle,s.button_label&&buttonHref].some(v=>String(v||'').trim());
  showPhoto(url);root.CoopHomeDisplay?.apply(settings,current);linked(s.link_url,s.title||settings.coop_name);for(const b of controls.querySelectorAll('[data-banner-index]')){const active=Number(b.dataset.bannerIndex)===current;b.setAttribute('aria-current',String(active));b.classList.toggle('active',active);}
  const status=controls.querySelector('[data-banner-count]');status.textContent=(current+1)+' / '+slides.length;
  const play=controls.querySelector('[data-banner-play]'),paused=manualPause||settings.hero_autoplay===false;play.innerHTML=icon(paused?'play':'pause');play.setAttribute('aria-label',paused?'배너 자동 재생':'배너 자동 재생 정지');play.title=play.getAttribute('aria-label');start();
 }
 function icon(name){return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="'+({previous:'M14.5 5 7.5 12l7 7',next:'m9.5 5 7 7-7 7',pause:'M8 5v14M16 5v14',play:'m9 5 10 7-10 7Z'}[name])+'" fill="'+(name==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';}
 function mount(){
  hero=document.getElementById('hero');if(!hero||controls)return;
  photoFrame=document.createElement('div');photoFrame.className='hero-device-frame';photoFrame.hidden=true;mobileImage=document.createElement('img');mobileImage.className='hero-mobile-image';mobileImage.alt='';mobileImage.setAttribute('aria-hidden','true');mobileImage.decoding='async';mobileImage.onload=()=>root.AOS?.refresh?.();photoFrame.append(mobileImage);hero.prepend(photoFrame);
  photoStatus=document.createElement('div');photoStatus.className='hero-photo-status';photoStatus.hidden=true;photoText=document.createElement('span');photoText.setAttribute('role','status');photoText.setAttribute('aria-live','polite');photoRetry=document.createElement('button');photoRetry.type='button';photoRetry.textContent='다시 불러오기';photoRetry.hidden=true;photoRetry.onclick=event=>{event.preventDefault();event.stopPropagation();const url=slides.length?selectedImage(slides[current]):selectedImage({image_url:settings?.hero_image_url,mobile_image_url:settings?.hero_mobile_image_url});if(photoState==='error'&&url===photoURL){stop();showPhoto(url,true);}};photoStatus.append(photoText,photoRetry);photoFrame.append(photoStatus);
  transition=document.createElement('div');transition.className='hero-banner-transition';transition.setAttribute('aria-hidden','true');hero.append(transition);
  link=document.createElement('a');link.className='hero-banner-link';link.hidden=true;link.id='hero-banner-link';hero.append(link);
  controls=document.createElement('div');controls.className='hero-banner-controls';controls.setAttribute('role','group');controls.setAttribute('aria-label','메인 배너 사진');controls.hidden=true;photoFrame.append(controls);
  const pagination=document.createElement('div');pagination.className='hero-banner-pagination';const dots=document.createElement('div');dots.className='hero-banner-dots';pagination.append(dots);
  for(const [name,text,action] of [['previous','이전 사진',()=>choose((current+slides.length-1)%slides.length)],['next','다음 사진',()=>choose((current+1)%slides.length)],['play','배너 자동 재생 정지',()=>{manualPause=!manualPause;if(settings.hero_autoplay===false){settings={...settings,hero_autoplay:true};manualPause=false;}choose(current);}]]){const b=document.createElement('button');b.type='button';b.innerHTML=icon(name==='play'?'pause':name);b.setAttribute('aria-label',text);b.title=text;b.dataset['banner'+name[0].toUpperCase()+name.slice(1)]='';b.onclick=action;(name==='play'?pagination:controls).append(b);}
  const count=document.createElement('span');count.className='hero-banner-sr';count.dataset.bannerCount='';count.setAttribute('aria-live','off');pagination.append(count);controls.append(pagination);
  hero.addEventListener('pointerdown',event=>{
   gesture=null;suppressClickUntil=0;
   if(preview||slides.length<2||event.pointerType!=='touch'||event.isPrimary===false||event.target.closest('button,input,select,textarea,[contenteditable],a:not(.hero-banner-link)'))return;
   const rect=photoFrame.getBoundingClientRect();if(event.clientY<rect.top||event.clientY>rect.bottom)return;
   gesture={id:event.pointerId,x:event.clientX,y:event.clientY,time:performance.now()};stop();
  },{passive:true});
  hero.addEventListener('pointerup',event=>{
   const from=gesture;gesture=null;if(!from||from.id!==event.pointerId)return;
   const dx=event.clientX-from.x,dy=event.clientY-from.y;
   if(!preview&&slides.length>1&&performance.now()-from.time<1000&&Math.abs(dx)>=48&&Math.abs(dx)>Math.abs(dy)*1.5){suppressClickUntil=performance.now()+400;choose((current+(dx<0?1:slides.length-1))%slides.length);}else start();
  },{passive:true});
  hero.addEventListener('pointercancel',()=>{gesture=null;start();},{passive:true});
  hero.addEventListener('click',event=>{if(event.detail>0&&performance.now()<suppressClickUntil){suppressClickUntil=0;event.preventDefault();event.stopPropagation();}},{capture:true});
  // Do not rotate or fetch the next banner while the visitor is reading another section.
  if(!preview&&!inView){
   const viewport=new root.IntersectionObserver(entries=>{
    inView=entries[entries.length-1].isIntersecting;
    if(inView)start();else stop();
   });
   viewport.observe(hero);
  }
  hero.addEventListener('pointerenter',()=>{hover=true;stop();});hero.addEventListener('pointerleave',()=>{hover=false;start();});hero.addEventListener('focusin',stop);hero.addEventListener('focusout',()=>{if(!hero.contains(document.activeElement))start();});document.addEventListener('visibilitychange',()=>document.hidden?stop():start());
  reduced?.addEventListener?.('change',event=>{if(event.matches){manualPause=true;stop();if(slides.length)choose(current);}});
  phone?.addEventListener?.('change',()=>{if(!settings)return;if(slides.length)choose(current);else showPhoto(selectedImage({image_url:settings.hero_image_url,mobile_image_url:settings.hero_mobile_image_url}));root.AOS?.refresh?.();});
 }
 function apply(value){
  mount();if(!hero||!value||typeof value!=='object')return;
  if(!preview){
   buttonSpec={label:String(value.hero_cta_label||''),value:String(value.hero_cta_url||'').trim(),styles:value.text_styles?.heroButton};
  }
  const next=JSON.stringify([value.hero_slides_enabled,value.hero_slides,value.hero_autoplay,value.hero_content_visible,value.hero_banner_link,value.coop_name,value.hero_text_position,preview?value.mobile_editor?.slideIndex:null,value.home_display_options]);
  settings=value;if(next===signature){if(slides.length)choose(current);else{applyMemberButton(true);showPhoto(selectedImage({image_url:value.hero_image_url,mobile_image_url:value.hero_mobile_image_url}));linked(value.hero_banner_link,value.hero_title||value.coop_name);}return;}signature=next;gesture=null;suppressClickUntil=0;stop();
  slides=value.hero_slides_enabled===true&&Array.isArray(value.hero_slides)?value.hero_slides.filter(s=>s&&(preview||image(s.image_url))).slice(0,4):[];hero.classList.toggle('is-slider-banner',slides.length>0);hero.classList.toggle('has-mobile-cover-slide',slides.length>1&&slides.some((s,i)=>value.home_display_options?.slides?.[i]?.mobile_fit==='cover'));controls.hidden=preview||slides.length<2;
  controls.querySelectorAll('[data-banner-index]').forEach(n=>n.remove());
  slides.forEach((s,i)=>{const b=document.createElement('button');b.type='button';b.dataset.bannerIndex=String(i);b.setAttribute('aria-label',(i+1)+'번째 배너 사진');b.title=b.getAttribute('aria-label');b.onclick=()=>choose(i);controls.querySelector('.hero-banner-dots').append(b);});
  manualPause=reduced?.matches===true;current=Math.min(preview?Number(value.mobile_editor?.slideIndex)||0:current,Math.max(0,slides.length-1));
  hero.classList.toggle('is-caption-positioned',!slides.length&&['top','bottom'].includes(value.hero_text_position));
  if(slides.length)choose(current);else{applyMemberButton(true);transition.style.opacity='0';showPhoto(selectedImage({image_url:value.hero_image_url,mobile_image_url:value.hero_mobile_image_url}));hero.style.setProperty('--hero-content-align',{top:'flex-start',center:'center',bottom:'flex-end'}[value.hero_text_position]||'center');linked(value.hero_banner_link,value.hero_title||value.coop_name);}
 }
 // Text-only descriptors: measuring a slide must never load its picture.
 function captionLayouts(){return slides.length>1?slides.map((s,i)=>({title:String(s.title||''),subtitle:String(s.subtitle||''),button_label:String(s.button_label||''),button_url:safeLink(s.button_url),visible:settings.hero_content_visible!==false,display:settings.home_display_options?.slides?.[i]||{}})):[];}
 root.CoopHeroBanner=Object.freeze({apply,prepareFirst,captionLayouts,setMemberAction,version:'1.6.2'});
 if(root.__COOP_HERO_PENDING__){const pending=root.__COOP_HERO_PENDING__;delete root.__COOP_HERO_PENDING__;apply(pending);}
})(window);
;
/* shared/site_text_styles.js */
/* Plain text stays plain: optional, validated text runs carry visual formatting only. */
(function(root){
 'use strict';
 const keys=['bold','italic','underline','color','highlight'];
 const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
 // Night colors are presentation-only. Inline day colors remain the source of truth.
 const nightAttrs=['data-coop-night-color','data-coop-night-highlight'];
 const nightProps=['--coop-night-color','--coop-night-highlight'];
 const publicScopes='#public-hero-title,#public-hero-subtitle,#public-hero-cta,#public-impact-title,#public-impact-description,#public-impact-kicker,#public-impact-cta,#about-title,#about-subtitle,#about-content,#about-list,#public-contact-phone,#public-contact-email,#public-contact-address,.activity-card-title,#activityDetailTitle,#activityDetailContent,#home-preview-activity-article';
 function rgb(value){
  if(color(value))return [1,3,5].map(i=>parseInt(value.slice(i,i+2),16)).concat(1);
  const m=String(value||'').match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  return m?m.slice(1,4).map(v=>Math.max(0,Math.min(255,Number(v)))).concat(m[4]===undefined?1:Math.max(0,Math.min(1,Number(m[4])))):null;
 }
 function hex(c){return '#'+c.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');}
 function luminance(c){const v=c.slice(0,3).map(n=>{n/=255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4);});return v[0]*.2126+v[1]*.7152+v[2]*.0722;}
 function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
 function hsl(c){
  const [r,g,b]=c.slice(0,3).map(n=>n/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
  if(!d)return [0,0,l];const s=d/(1-Math.abs(2*l-1));let h=max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4;return [h/6,s,l];
 }
 function fromHsl(h,s,l){
  const hue=(p,q,t)=>{if(t<0)t++;if(t>1)t--;return t<1/6?p+(q-p)*6*t:t<1/2?q:t<2/3?p+(q-p)*(2/3-t)*6:p;};
  const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;return (s?[hue(p,q,h+1/3),hue(p,q,h),hue(p,q,h-1/3)]:[l,l,l]).map(v=>Math.round(v*255)).concat(1);
 }
 function readable(fg,bg){
  if(contrast(fg,bg)>=4.55)return fg;
  const [h,s,l]=hsl(fg),candidates=[];
  if(luminance(fg)<.03&&s<=.5&&l<.2&&luminance(bg)<.15){const neutral=rgb('#e8edf5');if(contrast(neutral,bg)>=4.55)return neutral;}
  // Find the nearest same-hue lightness that meets the contrast target.
  for(const edge of [0,1]){let fail=l,pass=edge,c=fromHsl(h,s,edge);if(contrast(c,bg)<4.55)continue;for(let i=0;i<18;i++){const mid=(fail+pass)/2,next=fromHsl(h,s,mid);if(contrast(next,bg)>=4.55){pass=mid;c=next;}else fail=mid;}candidates.push({c,d:Math.abs(pass-l)});}
  candidates.sort((a,b)=>a.d-b.d);return candidates[0]?.c||fg;
 }
 function nightStyle(foreground,background){
  const bg=rgb(background)||rgb('#111b2e'),fg=rgb(foreground)||rgb('#e8edf5');return {color:hex(readable(fg,bg))};
 }
 function stripNight(node){
  for(const n of [node,...node.querySelectorAll('*')]){for(const a of nightAttrs)n.removeAttribute(a);for(const p of nightProps)n.style.removeProperty(p);if(n.getAttribute('style')==='')n.removeAttribute('style');}
 }
 function sourceHtml(node){const clone=node.cloneNode(true);stripNight(clone);return clone.innerHTML;}
 function backdrop(node){
  const layers=[];for(let n=node;n&&n.nodeType===1;n=n.parentElement){const c=rgb(root.getComputedStyle(n).backgroundColor);if(c&&c[3]>0){layers.push(c);if(c[3]===1)break;}}
  let base=rgb('#0b1220');for(const c of layers.reverse())base=c.slice(0,3).map((v,i)=>v*c[3]+base[i]*(1-c[3])).concat(1);return base;
 }
 function adapt(scope){
  if(!scope?.isConnected)return;
  const nodes=[scope,...scope.querySelectorAll('[style],[data-coop-night-color],[data-coop-night-highlight]')];
  for(const n of nodes){for(const a of nightAttrs)n.removeAttribute(a);for(const p of nightProps)n.style.removeProperty(p);}
  if(document.documentElement.dataset.theme!=='dark')return;
  if(!document.getElementById('coop-night-text-styles')){
   const css=document.createElement('style');css.id='coop-night-text-styles';
   const areas=':is(#hero,#main,#activityDetailModal,#home-preview-activity-article)';
   css.textContent=nightAttrs.map((a,i)=>`html[data-theme="dark"] body ${areas}[${a}],html[data-theme="dark"] body ${areas} [${a}]{${i?'background-color':'color'}:var(${nightProps[i]})!important}`).join('');document.head.append(css);
  }
  // Backgrounds first, so nested text is checked against its displayed highlight.
  for(const n of nodes){const c=rgb(n.style.backgroundColor);if(!c||c[3]===0)continue;const [h,s,l]=hsl(c);n.style.setProperty(nightProps[1],hex(fromHsl(h,s*.75,Math.min(l,.2))));n.setAttribute(nightAttrs[1],'');}
  for(const n of nodes){const fg=rgb(n.style.color);if(!fg&&!n.hasAttribute(nightAttrs[1]))continue;const actual=fg||rgb(root.getComputedStyle(n).color)||rgb('#e8edf5');n.style.setProperty(nightProps[0],hex(readable(actual,backdrop(n))));n.setAttribute(nightAttrs[0],'');}
 }
 function adaptPublic(){for(const n of document.querySelectorAll(publicScopes))adapt(n);}
 function normalize(value,runs){
  if(!Array.isArray(runs)||runs.length>256||runs.some(r=>!r||typeof r.text!=='string'||Object.keys(r).some(k=>k!=='text'&&!keys.includes(k))))return [];
  if(runs.map(r=>r.text).join('')!==String(value??''))return [];
  const clean=[];
  for(const r of runs){const row={text:r.text};for(const k of keys){if(['color','highlight'].includes(k)){if(r[k]!==undefined&&!color(r[k]))return [];if(r[k])row[k]=r[k].toLowerCase();}else{if(r[k]!==undefined&&typeof r[k]!=='boolean')return [];if(r[k])row[k]=true;}}if(row.text)clean.push(row);}
  return clean.some(r=>Object.keys(r).length>1)?clean:[];
 }
 function paint(node,value,runs){
  if(!node)return;const clean=normalize(value,runs);node.replaceChildren();
  for(const r of clean.length?clean:[{text:String(value??'')}]){
   const span=document.createElement('span');span.textContent=r.text;
   if(r.bold)span.style.fontWeight='700';if(r.italic)span.style.fontStyle='italic';if(r.underline)span.style.textDecoration='underline';
   span.style.color=r.color||'inherit';if(r.highlight)span.style.backgroundColor=r.highlight;
   span.style.whiteSpace='pre-wrap';if(Object.keys(r).length===1)node.append(document.createTextNode(r.text));else node.append(span);
  }
  adapt(node);
 }
 function read(node,splitLists=false){
  const rows=[],groups=[];
  const boundary=()=>{if(rows.length)groups.push(rows.splice(0));};
  function walk(n,attrs){
   if(n.nodeType===3){if(n.data)rows.push({text:n.data,...attrs});return;}
   if(n.nodeType!==1)return;if(n.tagName==='BR'){rows.push({text:'\n',...attrs});return;}
   const listBoundary=splitLists&&['UL','OL','LI'].includes(n.tagName);if(listBoundary)boundary();
   const a={...attrs},s=n.style;
   if(['STRONG','B'].includes(n.tagName)||s.fontWeight==='700'||s.fontWeight==='bold')a.bold=true;
   if(['EM','I'].includes(n.tagName)||s.fontStyle==='italic')a.italic=true;
   if(n.tagName==='U'||s.textDecoration.includes('underline'))a.underline=true;
   for(const [k,p] of [['color','color'],['highlight','backgroundColor']]){const v=s[p];if(v){const rgb=v.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);const hex=rgb?'#'+rgb.slice(1).map(x=>Number(x).toString(16).padStart(2,'0')).join(''):v;if(color(hex))a[k]=hex.toLowerCase();}}
   for(const child of n.childNodes)walk(child,a);
   if(listBoundary)boundary();
  }for(const child of node.childNodes)walk(child,{});
  if(splitLists){
   boundary();
   for(const group of groups){const value=group.map(r=>r.text).join(''),text=value.trim();if(!text)continue;if(rows.length)rows.push({text:'\n'});const clean=trim(value,group);rows.push(...(clean.length?clean:[{text}]));}
  }
  const merged=[];for(const r of rows){const last=merged.at(-1);if(last&&keys.every(k=>last[k]===r[k]))last.text+=r.text;else merged.push(r);}
  const value=merged.map(r=>r.text).join('');return {value,runs:normalize(value,merged)};
 }
 function format(value,runs,start,end,kind,v){
  const source=normalize(value,runs),out=[];let offset=0;
  for(const r of source.length?source:[{text:value}]){
   const a=offset,b=offset+r.text.length;for(const [lo,hi] of [[a,Math.min(b,start)],[Math.max(a,start),Math.min(b,end)],[Math.max(a,end),b]]){
    if(hi<=lo)continue;const next={...r,text:r.text.slice(lo-a,hi-a)};
    if(lo>=start&&hi<=end){if(kind==='clear')for(const k of keys)delete next[k];else if(v===false)delete next[kind];else next[kind]=v;}out.push(next);
   }offset=b;
  }return normalize(value,out);
 }
 function trim(value,runs){const text=String(value??''),start=text.length-text.trimStart().length,end=text.trimEnd().length;let at=0;const result=[];for(const r of normalize(text,runs)){const lo=Math.max(start,at),hi=Math.min(end,at+r.text.length);if(hi>lo)result.push({...r,text:r.text.slice(lo-at,hi-at)});at+=r.text.length;}return normalize(text.trim(),result);}
 // Legacy lists stay unchanged in the original field until an actual edit/save.
 // An inert template extracts visible text and supported formatting, not markup.
 function editableList(value,runs){
  const raw=String(value??'');if(!/<li[\s>]/i.test(raw))return {value:raw,runs:normalize(raw,runs)};
  const template=document.createElement('template');template.innerHTML=raw;
  template.content.querySelectorAll('script,style,iframe,object,embed,svg,math').forEach(n=>n.remove());
  const lines=[];for(const li of template.content.querySelectorAll('li')){
   // Traverse only outer items. Inner items split the same traversal so child
   // text is read once, in DOM order, including a parent's trailing text.
   if(li.parentElement?.closest('li'))continue;
   const container=document.createElement('span');container.append(li.cloneNode(true));
   const part=read(container,true),text=part.value.trim();if(!text)continue;
   if(lines.length)lines.push({text:'\n'});lines.push(...(trim(part.value,part.runs).length?trim(part.value,part.runs):[{text}]));
  }
  const text=lines.map(r=>r.text).join('');return {value:text,runs:normalize(text,runs).length?normalize(text,runs):normalize(text,lines)};
 }
 function html(value,runs){const n=document.createElement('span');paint(n,value,runs);return n.innerHTML;}
 root.CoopTextStyles=Object.freeze({normalize,paint,read,format,trim,editableList,html,adapt,adaptPublic,sourceHtml,nightStyle});
 root.addEventListener('coop-theme-change',adaptPublic);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',adaptPublic,{once:true});else adaptPublic();
})(window);
;
/* shared/home_display_options.js */
/* Bounded visual presentation only. No Auth, HTTP requests, persistence or HTML parsing. */
(function(root){
 'use strict';
 const targets={heroTitle:'#public-hero-title',heroSubtitle:'#public-hero-subtitle',heroButton:'#public-hero-cta',impactTitle:'#public-impact-title',impactDescription:'#public-impact-description',impactKicker:'#public-impact-kicker span',impactButton:'#public-impact-cta',aboutTitle:'#about-title',aboutSubtitle:'#about-subtitle',aboutContent:'#about-content',aboutList:'#about-list',contactPhone:'#public-contact-phone',contactEmail:'#public-contact-email',contactAddress:'#public-contact-address',activityTitle:'#home-preview-activity-article h3',activityContent:'#home-preview-activity-body'};
 let settings=null,index=0;
 function text(key,config,node){const n=node||document.querySelector(targets[key]);if(!n)return;n.style.removeProperty('font-size');n.style.removeProperty('text-align');
  if(['left','center','right'].includes(config?.align)){n.style.textAlign=config.align;if(key==='heroButton'){const p=n.parentElement;p.style.justifyContent={left:'flex-start',center:'center',right:'flex-end'}[config.align];}}
  if(['small','large'].includes(config?.size)){const base=parseFloat(root.getComputedStyle(n).fontSize)||16,phone=document.documentElement.clientWidth<768,cap=/Title$/.test(key)?(phone?52:76):(phone?26:40);n.style.fontSize=Math.max(14,Math.min(cap,base*(config.size==='small'?.85:1.2)))+'px';}
 }
 function apply(value,slideIndex=0){settings=value;index=slideIndex;if(!value)return;const o=value.home_display_options||{};for(const key of Object.keys(targets))text(key,o.text?.[key]);
  const slide=value.hero_slides_enabled===true?value.hero_slides?.[slideIndex]:null,p=slide?o.slides?.[slideIndex]||{}:o.hero||{};
  if(slide)for(const key of ['heroTitle','heroSubtitle','heroButton']){text(key,p.text?.[key]);const field={heroTitle:'title',heroSubtitle:'subtitle',heroButton:'button_label'}[key],n=document.querySelector(targets[key]);if(p.text_styles?.[key]&&!n?.classList.contains('home-inline-active'))root.CoopTextStyles?.paint(n,slide[field]||'',p.text_styles[key]);}
  for(const [key,name]of [['heroTitle','title'],['heroSubtitle','subtitle'],['heroButton','button']]){const n=document.querySelector(targets[key]);if(!n)continue;const content=value.hero_content_visible!==false;const v=slide?slide[{title:'title',subtitle:'subtitle',button:'button_label'}[name]]:value[{title:'hero_title',subtitle:'hero_subtitle',button:'hero_cta_label'}[name]];n.hidden=!content||p[name+'_visible']===false||!String(v||'').trim()||(name==='button'&&!(slide?.button_url||value.hero_cta_url));}
  const hero=document.getElementById('hero');if(hero){hero.classList.toggle('is-mobile-cover',p.mobile_fit==='cover');if(Number.isFinite(p.image_x)&&Number.isFinite(p.image_y))hero.style.setProperty('--hero-background-position',p.image_x+'% '+p.image_y+'%');else hero.style.setProperty('--hero-background-position',slide?.image_position||value.hero_image_position||'center');const positions={center:'center',top:'center top',bottom:'center bottom',left:'left center',right:'right center'};hero.style.setProperty('--hero-mobile-fit',p.mobile_fit==='cover'?'cover':'contain');hero.style.setProperty('--hero-mobile-position',positions[p.mobile_position]||'center');hero.style.setProperty('--hero-desktop-fit',p.desktop_fit==='cover'?'cover':'contain');if(positions[p.desktop_position]||p.desktop_fit==='cover')hero.style.setProperty('--hero-desktop-position',positions[p.desktop_position]||'center');else hero.style.removeProperty('--hero-desktop-position');}
 }
 root.CoopHomeDisplay=Object.freeze({apply,targets,styleText:text});root.addEventListener('resize',()=>{if(settings)apply(settings,index);});
})(window);
