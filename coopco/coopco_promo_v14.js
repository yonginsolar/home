(() => {
  'use strict';
  function mount({api,rpc,active,refreshPosts,canAct,canWrite,onWrite,paintFeedback,onSurfaceChange,portalLink,signupPath,owner,origins,chips,badges}) {
    // Both scripts can arrive in either order. The loader waits for both before mounting.
    const ui=window.CoopcoPromoBlocks;
    const {node,button,display,categories,number,safeHttps}=ui;
    const images=ui.imageLoader(api,'x-public-host',active);
    const viewKey='coopco-promo-views:'+owner;
    let savedViews=[];
    try{savedViews=JSON.parse(sessionStorage.getItem(viewKey)||'[]');}catch{}
    const views=new Set(Array.isArray(savedViews)?savedViews:[]);
    let category='', selected=null, trigger=null, dialog=null, fundingJoin=null;
    let guidePost=null;
    function closeFundingJoin(){
      if(fundingJoin?.open)fundingJoin.close();
      fundingJoin?.remove();fundingJoin=null;guidePost=null;
    }
    // Suspend real links (including open-in-new-tab) until the feed is confirmed.
    // Keep the guide open only while it still describes the same invitation.
    const pendingLinks=new WeakMap();
    function syncLinks(root,ready){
      if(!root?.open)return;
      for(const a of root.querySelectorAll('a')){
        if(!ready&&a.hasAttribute('href')){
          pendingLinks.set(a,a.href);a.removeAttribute('href');
        }else if(ready&&pendingLinks.has(a)){
          a.href=pendingLinks.get(a);pendingLinks.delete(a);
        }
      }
    }
    function clear(resetCategory=false,keepCards=false){
      selected=null;trigger=null;images.reset();
      if(!keepCards)cards.clear();
      if(dialog?.open)dialog.close();
      dialog?.replaceChildren();
      closeFundingJoin();
      if(resetCategory){category='';views.clear();try{sessionStorage.removeItem(viewKey);}catch{}}
    }
    function saveMetric(p,kind){void rpc('coopco_record_promo_metric',{p_post_id:p.id,p_metric:kind}).catch(()=>{});}
    function cta(p){
      const label=ui.ctaText(p), origin=p.post_coop_portal_origin;
      if(!label)return null;
      if(p.cta_preset==='funding'){
        if(p.is_approved_member===true){
          const url=safeHttps(p.funding_apply_url);
          if(!url)return null;
          const a=node('a',label);a.href=url.href;a.rel='noreferrer noopener';
          a.addEventListener('click',e=>{if(!canAct())e.preventDefault();else saveMetric(p,'click');});
          return a;
        }
        const join=safeHttps(p.member_join_url);
        if(!join)return null;
        // Keep dedicated campaign URLs. Only a bare local signup link is an ERP entry point.
        if(join.origin===origin&&!join.search&&!join.hash&&/^\/(?:signup|join)(?:\.html)?\/?$/.test(join.pathname)){
          join.pathname=signupPath(p);
        }
        return button(label,()=>{
          if(!canAct()||fundingJoin?.open)return;
          const d=node('dialog',null,'cp-promo-dialog'), content=node('div',null,'dialog-body');
          fundingJoin=d;guidePost=p;d.setAttribute('aria-label','가입 및 시민펀딩 참여 안내');
          const steps=node('ol');
          for(const title of ['조합원 가입 신청','조합 가입 승인','시민펀딩 참여 확정'])steps.append(node('li',title));
          const actions=node('div',null,'actions'),link=node('a','조합원 가입 신청으로 이동 ↗');
          link.href=join.href;link.rel='noreferrer noopener';
          link.addEventListener('click',e=>{if(!canAct())e.preventDefault();else saveMetric(p,'click');});
          actions.append(link,button('닫기',()=>d.close()));content.append(node('h2','가입 및 시민펀딩 참여 안내'),steps,actions);
          d.append(content);document.body.append(d);
          d.addEventListener('close',()=>{d.remove();if(fundingJoin===d){fundingJoin=null;guidePost=null;}},{once:true});
          d.showModal();
        },'primary');
      }
      if(p.cta_preset==='extra_capital'&&origins.has(origin)){
        if(p.is_member_of_post_coop===true){
          const a=portalLink(label,origin,'/membermanage#extra-capital');
          a.addEventListener('click',e=>{if(!canAct())e.preventDefault();else saveMetric(p,'click');});return a;
        }
        return button(label,()=>{
          if(!canAct()||!window.confirm((p.display_name||'해당 조합')+'의 조합원이 된 뒤 추가출자를 신청할 수 있습니다. 가입 화면으로 이동할까요?'))return;
          saveMetric(p,'click');location.assign(origin+signupPath(p));
        });
      }
      let href;
      if(p.cta_preset==='signup'&&origins.has(origin))href=origin+signupPath(p);
      else if(p.cta_preset==='event'&&origins.has(origin)){
        const url=safeHttps(p.target_url);
        if(url?.origin===origin&&url.pathname==='/education_response_v1.html'&&url.searchParams.get('purpose')==='application')href=url.href;
      }else if(p.cta_preset==='external')href=safeHttps(p.target_url)?.href;
      if(!href)return null;
      const a=node('a',label);a.href=href;a.rel='noreferrer noopener';
      a.addEventListener('click',e=>{if(!canAct())e.preventDefault();else saveMetric(p,'click');});return a;
    }
    // The public directory and the consented feed run in parallel. Change only
    // the affected actions, preserving image loads and open application drafts.
    const portalPosts=new WeakMap();
    function action(p){
      const link=cta(p);
      if(!['signup','event','extra_capital'].includes(p.cta_preset))return link;
      const slot=link||node('span');
      slot.hidden=!link;
      slot.dataset.portalAction='';
      portalPosts.set(slot,p);
      return slot;
    }
    function syncOrigins(){
      if(!active())return;
      for(const slot of document.querySelectorAll('[data-portal-action]')){
        const post=portalPosts.get(slot);
        if(!post||slot.hidden!==origins.has(post.post_coop_portal_origin))continue;
        const next=action(post);
        if(!next.hidden||!slot.hidden)slot.replaceWith(next);
      }
    }
    // A separately edited post can still depend on the notice's visibility.
    // Only the current eligible list knows that relationship, not the CTA.
    let cards=new Map();
    async function openCurrent(id,source){
      if(!canAct()||source.disabled)return;
      source.disabled=true;
      try{
        if(!await refreshPosts(source)||!canAct()||document.hidden)return;
        const entry=cards.get(id);
        if(entry?.button?.isConnected)showDialog(entry.post,entry.button);
      }finally{source.disabled=false;}
    }
    function showDialog(p,source){
      if(!canAct())return;
      selected=p;trigger=source;
      if(!dialog){
        dialog=node('dialog',null,'cp-promo-dialog');
        dialog.setAttribute('aria-label','소식 상세');
        dialog.addEventListener('close',()=>{
          if(dialog.open)return;
          const prior=cards.get(selected?.id)?.button || trigger;selected=null;trigger=null;dialog.replaceChildren();
          if(prior?.isConnected)prior.focus({preventScroll:true});
          else document.querySelector('[data-tab="promo"][aria-pressed="true"]')?.focus({preventScroll:true});
          onSurfaceChange();
        });
        document.body.append(dialog);
      }
      details(p);
      if(!dialog.open){
        dialog.showModal();
        if(!views.has(p.id)){
          views.add(p.id);try{sessionStorage.setItem(viewKey,JSON.stringify([...views].slice(-300)));}catch{}
          saveMetric(p,'view');
        }
      }
      onSurfaceChange();
    }
    function details(p,previous=null){
      const priorAnswer=dialog.querySelector('[data-promo-answer]'),priorConsent=dialog.querySelector('[data-promo-consent]');
      const sameQuestion=previous?.id===p.id&&previous.apply_extra_question===p.apply_extra_question;
      const terms=x=>JSON.stringify([x?.updated_at,x?.coop_id,x?.display_name,x?.apply_has_fee,x?.apply_fee_amount,x?.apply_fee_guide,x?.my_applicant_preview]);
      const draft=sameQuestion?{answer:priorAnswer?.value,consent:terms(previous)===terms(p)&&priorConsent?.checked,
        focus:document.activeElement===priorAnswer?'answer':document.activeElement===priorConsent?'consent':null}:null;
      const scroll=dialog.scrollTop;
      const wrap=node('div',null,'dialog-body');
      const close=button('닫기',()=>dialog.close());close.autofocus=true;
      wrap.append(display(p,{detail:true,images,cta:action(p)}));
      if(p.apply_enabled||p.my_application?.applied)wrap.append(application(p,draft));
      const feedback=node('div',null,'bar');feedback.dataset.promoDetailWriteNotice='';feedback.hidden=true;
      wrap.append(feedback);
      const footer=node('div',null,'actions');footer.append(close);wrap.append(footer);
      dialog.replaceChildren(wrap);
      dialog.scrollTop=scroll;
      if(draft?.focus)wrap.querySelector('[data-promo-'+draft.focus+']')?.focus({preventScroll:true});
      paintWrite();
    }
    function application(p,draft){
      const box=node('section',null,'cp-application'),form=node('form');
      box.append(node('h3','간편 신청'));
      const preview=p.my_applicant_preview, applied=p.my_application?.applied===true, free=p.apply_has_fee!==true;
      if(preview)box.append(node('p',[preview.name,preview.coop_name,preview.phone_masked].filter(Boolean).join(' · ')));
      box.append(node('p',free?'무료':'회비 · '+number.format(p.apply_fee_amount)+'원'));
      if(!free&&p.apply_fee_guide)box.append(node('p',p.apply_fee_guide));
      if(p.apply_capacity>0)box.append(node('p',number.format(p.applied_count||0)+' / '+number.format(p.apply_capacity)+'명'));
      if(p.apply_deadline)box.append(node('p','신청 마감 · '+p.apply_deadline));
      if(applied){
        const state=node('p','신청 완료'+(free?'':p.my_application.fee_paid?' · 납부 확인':' · 납부 대기'));
        state.dataset.promoApplicationState='';box.append(state);
      }
      let answer, consent, submit;
      function send(cancel){
        if(!canAct()||!canWrite()||selected?.id!==p.id)return;
        if(cancel){
          if(!window.confirm('신청을 취소할까요?'))return;
          void onWrite('cancel',{p_application_id:p.my_application.id,p_expected_created_at:p.my_application.created_at},p.id);
        }else if(consent.checked){
          // Use the server timestamp verbatim, including fractional seconds.
          void onWrite('apply',{p_post_id:p.id,p_expected_created_at:p.updated_at,p_info_consent:true,p_extra_answer:answer?.value||null},p.id);
        }
      }
      if(applied){
        submit=button('신청 취소',()=>send(true));form.append(submit);
      }else if(!p.application_open)box.append(node('p','신청이 마감되었습니다.'));
      else if(!preview)box.append(node('p','승인된 조합원만 신청할 수 있습니다.'));
      else if(p.apply_capacity>0&&p.applied_count>=p.apply_capacity)box.append(node('p','모집 정원이 찼습니다.'));
      else{
        if(p.apply_extra_question){
          const l=node('label',p.apply_extra_question);answer=node('textarea');answer.maxLength=300;
          answer.dataset.promoAnswer='';answer.value=draft?.answer??'';l.append(answer);form.append(l);
        }
        const l=node('label');consent=node('input');consent.type='checkbox';consent.required=true;
        consent.dataset.promoConsent='';consent.checked=!!draft?.consent;
        l.append(consent,document.createTextNode(' 성명·소속 조합·연락처를 '+(p.display_name||'공동 캠페인 담당자')+'에게 제공하는 데 동의합니다.'));
        submit=node('button','신청하기','primary');submit.type='submit';
        form.append(l,submit);
        form.addEventListener('submit',e=>{e.preventDefault();send(false);});
      }
      if(submit){submit.dataset.promoWriteAction='';submit.disabled=!canAct()||!canWrite();}
      box.append(form);return box;
    }
    let selectedSector='';
    function render(area, items) {
      if(!active())return;
      const filters=node('div',null,'cp-category-filters'),list=node('div',null,'promo-grid');
      function rows(){
        cards=new Map();
        const filtered=items.filter(p=>(!category||category===p.category)&&(!selectedSector||p.sector===selectedSector));
        list.replaceChildren(...filtered.map(p=>{
          const card=display(p,{images,cta:action(p),open:e=>openCurrent(p.id,e.currentTarget)});
          cards.set(p.id,{post:p,button:card.querySelector('.cp-actions button')});
          if(p.sector)card.querySelector('.cp-badges')?.after(badges(p));
          return card;
        }));
        if(!filtered.length)list.append(node('p','게시된 소식이 없습니다.'));
      }
      for(const [value,label] of [['','전체'],...categories.concat("상품·서비스").map(c=>[c,c])]){
        const chip=button(label,()=>{
          category=value;
          for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.category===value));
          rows();
        });
        chip.dataset.category=value;chip.setAttribute('aria-pressed',String(category===value));filters.append(chip);
      }
      const sectors=node('div',null,'filter-chips sector-filters');
      selectedSector=chips(sectors,items,'sector',selectedSector,v=>{selectedSector=v;rows();});
      rows();area.replaceChildren(filters,sectors,list);
      if(selected&&dialog?.open){
        const item=items.find(p=>p.id===selected.id);
        if(!item)clear(false,true);
        else {
          const prev=selected;selected=item;
          if(JSON.stringify(prev)!==JSON.stringify(item))details(item,prev);
        }
      }
      if(fundingJoin?.open){
        const current=items.find(p=>p.id===guidePost.id);
        if(!current||current.coop_id!==guidePost.coop_id||current.cta_preset!=='funding'||
           current.is_approved_member===true||current.member_join_url!==guidePost.member_join_url||
           current.post_coop_portal_origin!==guidePost.post_coop_portal_origin||signupPath(current)!==signupPath(guidePost)||
           current.updated_at!==guidePost.updated_at){
          closeFundingJoin();
          const target=dialog?.open?dialog.querySelector('.cp-actions a, .cp-actions button'):
            current&&cards.get(current.id)?.button;
          (target||document.querySelector('[data-tab="promo"][aria-pressed="true"]'))?.focus({preventScroll:true});
        }
      }
      syncLinks(fundingJoin,true);syncLinks(dialog,true);
    }
    function showRecheckError(retry){
      closeFundingJoin();
      cards.clear();
      if(!dialog?.open)return false;
      const old=dialog.querySelector('.cp-recheck-error');
      if(old)return true;
      const row=node('div',null,'dialog-body cp-recheck-error'),message=node('p','수신 상태를 확인하지 못했습니다.');
      message.setAttribute('role','status');
      row.append(message,button('다시 시도',()=>{row.remove();retry();}));
      dialog.prepend(row);
      return true;
    }
    function hideRecheckError(){dialog?.querySelector('.cp-recheck-error')?.remove();}
    function paintWrite(){
      if(!canAct()){syncLinks(fundingJoin,false);syncLinks(dialog,false);}
      if(!dialog?.open)return false;
      const action=dialog.querySelector('[data-promo-write-action]');
      if(action)action.disabled=!canAct()||!canWrite();
      const state=dialog.querySelector('[data-promo-application-state]');
      if(state)state.hidden=!canAct();
      paintFeedback(dialog.querySelector('[data-promo-detail-write-notice]'),true,selected?.id);
      return true;
    }
    return {render,clear,syncOrigins,showRecheckError,hideRecheckError,paintWrite};
  }
  window.CoopcoPromo=Object.freeze({mount});
})();
