(() => {
  'use strict';
  const origin = 'https://ifdqlwxgqgsvnawmhlfc.supabase.co';
  const publicKey = 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
  const categories = Object.freeze(['조합원 모집','추가출자 모집','교육·행사·견학','조합원 소식','공동 캠페인','홍보','기타','시민펀딩 모집']);
  const fundingMethods=Object.freeze({bullet:'만기 일시상환',equal_pi:'원리금 균등분할상환',equal_p:'원금 균등분할상환'});
  const fundingCycles=Object.freeze({annual:'연 1회',semiannual:'반기',monthly:'매월',maturity:'만기 일시'});
  const tags = Object.freeze(['인터뷰','가게·행사 홍보','경조사','나눔·소식']);
  const blockTypes = Object.freeze({qa:'Q&A (인터뷰)',heading:'소제목',paragraph:'본문 문단',callout:'강조 박스',
    list:'글머리 목록',image:'본문 이미지',divider:'구분선'});
  const number = new Intl.NumberFormat('ko-KR');
  const node = (type,text,cls) => {
    const n=document.createElement(type);
    if(text!=null)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  };
  function text(container,value) {
    const source=String(value??'');
    const marker=/\*\*([^*\n]+)\*\*/g;
    let start=0;
    for(const m of source.matchAll(marker)){
      container.append(document.createTextNode(source.slice(start,m.index)),node('strong',m[1]));
      start=m.index+m[0].length;
    }
    container.append(document.createTextNode(source.slice(start)));
    return container;
  }
  function safeHttps(value) {
    try {
      if(!/^https:\/\/[\w.-]+(?::\d{1,5})?(?:[/?#][^\s\\]*)?$/i.test(value??''))return null;
      const u=new URL(value);
      return u.protocol==='https:'&&!u.username&&!u.password ? u : null;
    } catch { return null; }
  }
  const button=(label,handler,cls='')=>{
    const b=node('button',label,cls);b.type='button';b.addEventListener('click',handler);return b;
  };
  function image(path,resolver,cls) {
    const existing=resolver?.reuse?.(path,cls);
    if(existing)return existing;
    const slot=node('div',null,cls==='cp-cover'?'cp-image-slot is-cover':'cp-image-slot');
    const img=node('img',null,cls);
    img.loading='lazy';img.decoding='async';img.alt='';
    slot.append(img);
    if(!path||!resolver?.observe(slot,img,path))slot.hidden=true;
    return slot;
  }
  function imageLoader(api,headerName,active=()=>true) {
    const entries=new WeakMap(), jobs=new Map(), urls=new Map();
    let generation=0;
    // Requests are local to this signed-in feed. A detail and its card may
    // decode the same blob; removing either must not abort the other's read.
    const pending=new Map(), deferred=new Set();
    function acquire(path){
      let read=pending.get(path);
      if(!read){
        const controller=new AbortController(), {signal}=controller, turn=generation;
        const guard=()=>{
          if(signal.aborted||turn!==generation||!active())throw new DOMException('Inactive image','AbortError');
        };
        const promise=(async()=>{
          const {data,error}=await api.auth.getSession();
          guard();
          if(error||!data?.session?.access_token)throw new Error('IMAGE_SESSION');
          const result=await fetch(origin+'/functions/v1/coopco-promo-image?path='+encodeURIComponent(path),{
            headers:{authorization:'Bearer '+data.session.access_token,apikey:publicKey,[headerName]:location.hostname},
            cache:'no-store',signal
          });
          guard();
          if(!result.ok||!['image/png','image/webp','image/jpeg'].includes(result.headers.get('content-type')))
            throw new Error('IMAGE_RESPONSE');
          const blob=await result.blob();
          guard();
          if(!blob.size||blob.size>5*1024*1024)throw new Error('IMAGE_SIZE');
          return blob;
        })();
        read={promise,controller,count:0};
        pending.set(path,read);
      }
      read.count++;
      return read;
    }
    function release(path,read){
      if(!read||--read.count)return;
      if(pending.get(path)===read)pending.delete(path);
      read.controller.abort();
    }
    function onVisible(){
      if(document.hidden)return;
      document.removeEventListener('visibilitychange',onVisible);
      for(const slot of deferred)if(slot.isConnected)visible.observe(slot);
      deferred.clear();
    }
    const visible=new IntersectionObserver(records=>{
      for(const e of records)if(e.isIntersecting){
        visible.unobserve(e.target);
        if(document.hidden){
          deferred.add(e.target);
          document.addEventListener('visibilitychange',onVisible);
        }else void start(e.target);
      }
    },{rootMargin:'96px'});
    const detached=new MutationObserver(()=>{
      for(const [slot,controller] of jobs)if(!slot.isConnected)controller.abort();
    });

    async function start(slot) {
      const entry=entries.get(slot);
      if(!entry||entry.generation!==generation||!active()||!slot.isConnected||jobs.has(slot)||slot.dataset.photoState==='ready')return;
      const {img,path,feedback,status,retry}=entry;
      const controller=new AbortController(),{signal}=controller;
      const valid=()=>entry.generation===generation&&active()&&slot.isConnected&&jobs.get(slot)===controller;
      const guard=()=>{
        if(signal.aborted||!valid())throw signal.reason||new DOMException('Inactive image','AbortError');
      };
      const retrying=slot.dataset.photoState==='error';
      slot.dataset.photoState='loading';
      if(retrying)status.textContent='사진을 불러오는 중입니다.';
      retry.setAttribute('aria-disabled','true');
      jobs.set(slot,controller);
      if(jobs.size===1)detached.observe(document.body,{childList:true,subtree:true});
      let temporary='',onAbort,shared;
      const timer=setTimeout(()=>controller.abort(new DOMException('Image read deadline','TimeoutError')),10000);
      const stopped=new Promise((_,reject)=>{
        onAbort=()=>reject(signal.reason);
        signal.addEventListener('abort',onAbort,{once:true});
      });
      try{
        await Promise.race([stopped,(async()=>{
          let url=urls.get(path);
          if(!url){
            shared=acquire(path);
            const blob=await shared.promise;
            guard();
            url=temporary=URL.createObjectURL(blob);
          }
          guard();
          img.src=url;
          await img.decode();
          guard();
          if(temporary){
            const prior=urls.get(path);
            if(prior)img.src=prior;
            else{urls.set(path,temporary);temporary='';}
          }
        })()]);
        if(!valid())return;
        slot.dataset.photoState='ready';
        if(document.activeElement===retry)slot.focus({preventScroll:true});
        feedback.hidden=true;
      }catch(error){
        if(!valid())return;
        img.removeAttribute('src');
        slot.dataset.photoState='error';
        status.textContent=error?.name==='TimeoutError'?'사진 조회 시간이 초과됐습니다.':'사진을 불러오지 못했습니다.';
        retry.setAttribute('aria-disabled','false');
        feedback.hidden=false;
      }finally{
        clearTimeout(timer);
        signal.removeEventListener('abort',onAbort);
        release(path,shared);
        if(temporary)URL.revokeObjectURL(temporary);
        if(jobs.get(slot)===controller)jobs.delete(slot);
        if(!jobs.size)detached.disconnect();
      }
    }

    return Object.freeze({
      reset(){
        generation++;
        visible.disconnect();detached.disconnect();
        deferred.clear();document.removeEventListener('visibilitychange',onVisible);
        for(const {controller} of pending.values())controller.abort();
        pending.clear();
        for(const controller of jobs.values())controller.abort();
        jobs.clear();
        for(const url of urls.values())URL.revokeObjectURL(url);
        urls.clear();
      },
      // Preserve an already observed preview across edits, including an in-flight
      // image, without carrying detached elements over to the next render.
      reuseFrom(root){
        const slots=[...root.querySelectorAll('.cp-image-slot')];
        return {observe:this.observe,reuse(path,cls){
          const i=slots.findIndex(slot=>{
            const entry=entries.get(slot);
            return entry?.generation===generation&&entry.path===path&&entry.img.className===cls;
          });
          return i<0?null:slots.splice(i,1)[0];
        }};
      },
      async retire(path){
        if(headerName!=='x-erp-host'||!path||!active())return false;
        const key=generation;
        const {data}=await api.auth.getSession();
        if(!data?.session?.access_token||!active()||key!==generation)return false;
        const response=await fetch(origin+'/functions/v1/coopco-promo-image?path='+encodeURIComponent(path),{
          method:'DELETE',headers:{authorization:'Bearer '+data.session.access_token,apikey:publicKey,[headerName]:location.hostname},cache:'no-store'
        });
        return response.status===204;
      },
      observe(slot,img,path){
        if(!/^coopco-promo\/(?:shared|[a-f0-9-]{36})\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(path))return false;
        const feedback=node('div',null,'cp-image-feedback'),status=node('span',null,'cp-image-message');
        const retry=button('사진 다시 불러오기',()=>void start(slot));
        status.setAttribute('role','status');
        slot.tabIndex=-1;feedback.hidden=true;
        feedback.append(status,retry);slot.append(feedback);
        entries.set(slot,{generation,img,path,status,feedback,retry});
        visible.observe(slot);
        return true;
      }
    });
  }
  function body(blocks,images) {
    const output=node('div',null,'cp-body');
    for(const b of Array.isArray(blocks)?blocks:[]){
      if(!b||!Object.hasOwn(blockTypes,b.type))continue;
      if(b.type==='heading')output.append(text(node('h3'),b.text));
      else if(b.type==='paragraph'||b.type==='callout')output.append(text(node('p',null,b.type==='callout'?'cp-callout':''),b.text));
      else if(b.type==='qa'){
        const q=node('section',null,'cp-qa');
        const question=node('h3');question.append(node('span','Q','cp-qa-key'));text(question,b.q);
        const answer=node('p');answer.append(node('span','A','cp-qa-key'));text(answer,b.a);
        q.append(question,answer);output.append(q);
      }else if(b.type==='list'){
        const ul=node('ul');
        for(const row of String(b.text??'').split(/\r?\n/).filter(row=>row.trim()))ul.append(text(node('li'),row));
        output.append(ul);
      }else if(b.type==='divider')output.append(node('hr'));
      else {
        const f=node('figure');f.append(image(b.path,images));
        if(b.caption)f.append(node('figcaption',b.caption));output.append(f);
      }
    }
    return output;
  }
  function badges(p) {
    const wrap=node('div',null,'cp-badges');
    if(p.is_pinned)wrap.append(node('span','중요','cp-important'));
    for(const label of [p.category,p.sub_tag,p.display_name||(!p.coop_id?'공동 캠페인':''),
      p.apply_enabled?(p.apply_has_fee?'간편신청 · 회비':'간편신청'):'']) if(label)wrap.append(node('span',label));
    return wrap;
  }
  const detailLabel=p=>p.apply_enabled?'자세히 보기 · 신청':p.sub_tag==='인터뷰'?'인터뷰 읽기':'자세히 보기';
  function display(p,options={}) {
    const {detail,images,open,cta}=options;
    const card=node('article',null,detail?'cp-detail':'panel promo-card cp-card');
    if(p.cover_image_path)card.append(image(p.cover_image_path,images,'cp-cover'));
    card.append(badges(p),node(detail?'h2':'h3',p.title||'제목'));
    if(p.member_intro_label)card.append(node('p',p.member_intro_label,'cp-intro'));
    if(p.summary)card.append(node('p',p.summary));
    if(p.category==='시민펀딩 모집'&&p.funding_terms){
      const t=p.funding_terms, terms=node('ul',null,'cp-callout');
      for(const value of [
        t.annual_rate_pct!=null&&'연 '+t.annual_rate_pct+'% 단리',
        t.term_years!=null&&String(t.term_years).padStart(2,'0')+'년 약정',
        [fundingMethods[t.repayment_method],fundingCycles[t.payout_cycle]].filter(Boolean).join(' · '),
        t.limit_note&&'참여 한도 · '+t.limit_note
      ])if(value)terms.append(node('li',value));
      if(terms.childElementCount)card.append(terms);
    }
    if(p.starts_at||p.ends_at)card.append(node('p',[p.starts_at,p.ends_at].filter(Boolean).join(' ~ '),'cp-meta'));
    if(detail){
      card.append(body(p.body_blocks,images));
      if(p.member_contact_note)card.append(node('p',p.member_contact_note,'cp-callout'));
    }
    const actions=node('div',null,'cp-actions');
    if(!detail&&open)actions.append(button(detailLabel(p),open));
    if(cta) actions.append(cta);
    if(actions.childElementCount)card.append(actions);
    return card;
  }
  function ctaText(p) {
    if(p.cta_preset==='funding')return p.is_approved_member===true?'시민펀딩 참여하기 ↗':'가입 및 펀딩 참여 ↗';
    if(p.cta_preset==='signup')return p.cta_label||'조합원 가입하기';
    if(p.cta_preset==='extra_capital')return p.is_member_of_post_coop===false
      ? (p.display_name||'해당 조합')+' 가입 후 추가출자' : p.cta_label||'추가출자 신청하기';
    if(p.cta_preset==='event')return p.cta_label||'교육·행사 신청하기';
    if(p.cta_preset==='external')return p.cta_label||'자세히 보기';
    return '';
  }
  window.CoopcoPromoBlocks=Object.freeze({categories,tags,blockTypes,node,number,text,button,safeHttps,imageLoader,body,display,ctaText,fundingMethods,fundingCycles});
})();
