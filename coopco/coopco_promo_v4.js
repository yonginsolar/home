(() => {
  'use strict';
  const ui=window.CoopcoPromoBlocks;
  const {node,button,display,categories,number,safeHttps}=ui;
  const origins=new Set(['https://www.yonginsolar.kr','https://hcrec.kr']);
  function mount({api,rpc,active,canAct,onUpdate,portalLink,owner}) {
    const images=ui.imageLoader(api,'x-public-host',active);
    const viewKey='coopco-promo-views:'+owner;
    let savedViews=[];
    try{savedViews=JSON.parse(sessionStorage.getItem(viewKey)||'[]');}catch{}
    const views=new Set(Array.isArray(savedViews)?savedViews:[]);
    let category='', selected=null, trigger=null, dialog=null, fundingJoin=null, busy=false, renderEpoch=0, applicationNotice=null;
    function clear(resetCategory=false){
      renderEpoch++;selected=null;trigger=null;busy=false;applicationNotice=null;images.reset();
      if(dialog?.open)dialog.close();
      dialog?.replaceChildren();
      if(fundingJoin?.open)fundingJoin.close();
      fundingJoin?.remove();fundingJoin=null;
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
        return button(label,()=>{
          if(!canAct()||fundingJoin?.open)return;
          const d=node('dialog',null,'cp-promo-dialog'), content=node('div',null,'dialog-body');
          fundingJoin=d;d.setAttribute('aria-label','가입 및 시민펀딩 참여 안내');
          const steps=node('ol');
          for(const title of ['조합원 가입 신청','조합 가입 승인','시민펀딩 참여 확정'])steps.append(node('li',title));
          const actions=node('div',null,'actions'),link=node('a','조합원 가입 신청으로 이동 ↗');
          link.href=join.href;link.rel='noreferrer noopener';
          link.addEventListener('click',e=>{if(!canAct())e.preventDefault();else saveMetric(p,'click');});
          actions.append(link,button('닫기',()=>d.close()));content.append(node('h2','가입 및 시민펀딩 참여 안내'),steps,actions);
          d.append(content);document.body.append(d);
          d.addEventListener('close',()=>{d.remove();if(fundingJoin===d)fundingJoin=null;},{once:true});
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
          saveMetric(p,'click');location.assign(origin+'/signup.html');
        });
      }
      let href;
      if(p.cta_preset==='signup'&&origins.has(origin))href=origin+'/signup.html';
      else if(p.cta_preset==='event'&&origins.has(origin)){
        const url=safeHttps(p.target_url);
        if(url?.origin===origin&&url.pathname==='/education_response_v1.html'&&url.searchParams.get('purpose')==='application')href=url.href;
      }else if(p.cta_preset==='external')href=safeHttps(p.target_url)?.href;
      if(!href)return null;
      const a=node('a',label);a.href=href;a.rel='noreferrer noopener';
      a.addEventListener('click',e=>{if(!canAct())e.preventDefault();else saveMetric(p,'click');});return a;
    }
    function showDialog(p,source){
      if(!canAct())return;
      selected=p;trigger=source;
      if(!dialog){
        dialog=node('dialog',null,'cp-promo-dialog');
        dialog.setAttribute('aria-label','소식 상세');
        dialog.addEventListener('close',()=>{
          const prior=trigger;renderEpoch++;selected=null;trigger=null;busy=false;applicationNotice=null;dialog.replaceChildren();
          if(prior?.isConnected)prior.focus({preventScroll:true});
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
    }
    function details(p,previous=null){
      const priorAnswer=dialog.querySelector('[data-promo-answer]'),priorConsent=dialog.querySelector('[data-promo-consent]');
      const sameQuestion=previous?.id===p.id&&previous.apply_extra_question===p.apply_extra_question;
      const terms=x=>JSON.stringify([x?.coop_id,x?.display_name,x?.apply_fee_amount,x?.apply_fee_guide,x?.my_applicant_preview]);
      const draft=sameQuestion?{answer:priorAnswer?.value,consent:terms(previous)===terms(p)&&priorConsent?.checked,
        focus:document.activeElement===priorAnswer?'answer':document.activeElement===priorConsent?'consent':null}:null;
      const scroll=dialog.scrollTop;
      const wrap=node('div',null,'dialog-body');
      const close=button('닫기',()=>dialog.close());close.autofocus=true;
      wrap.append(display(p,{detail:true,images,cta:cta(p)}));
      if(p.apply_enabled||p.my_application?.applied)wrap.append(application(p,draft));
      const footer=node('div',null,'actions');footer.append(close);wrap.append(footer);
      dialog.replaceChildren(wrap);
      dialog.scrollTop=scroll;
      if(draft?.focus)wrap.querySelector('[data-promo-'+draft.focus+']')?.focus({preventScroll:true});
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
      if(applied)box.append(node('p','신청 완료'+(free?'':p.my_application.fee_paid?' · 납부 확인':' · 납부 대기')));
      let answer, consent, submit;
      const feedback=node('p');feedback.setAttribute('role','status');feedback.hidden=true;
      const report=msg=>{feedback.textContent=msg;feedback.hidden=false;};
      if(applicationNotice?.post===p.id)report(applicationNotice.text);
      async function send(cancel){
        if(!canAct()||busy||selected?.id!==p.id)return;
        const key=renderEpoch;busy=true;applicationNotice=null;feedback.hidden=true;
        let stale=false;
        if(submit)submit.disabled=true;
        try {
          if(cancel){
            if(!p.my_application.created_at)throw new Error('COOPCO_PROMO_APPLICATION_REFRESH_REQUIRED');
            const ok=await rpc('coopco_cancel_my_promo_application_v2',{p_application_id:p.my_application.id,
              p_expected_created_at:p.my_application.created_at});
            if(ok!==true)throw new Error('PROMO_CANCEL_RESPONSE');
          }
          else await rpc('coopco_submit_promo_application',{p_post_id:p.id,p_info_consent:consent.checked,p_extra_answer:answer?.value||null});
          if(active()&&key===renderEpoch){report(cancel?'신청을 취소했습니다.':'신청했습니다.');await onUpdate();}
        }catch(e){
          if(active()&&key===renderEpoch){
            stale=cancel&&/^COOPCO_PROMO_APPLICATION_(CHANGED|REFRESH_REQUIRED)$/.test(e?.message||'');
            if(stale){
              applicationNotice={post:p.id,text:'신청 정보가 바뀌었습니다. 최신 신청을 확인해 주세요.'};
              report(applicationNotice.text);
              await onUpdate();
            }else report(e?.message==='COOPCO_PROMO_FULL'?'모집 정원이 찼습니다.':'처리하지 못했습니다. 다시 시도해 주세요.');
          }
        }finally{if(key===renderEpoch){busy=false;if(submit)submit.disabled=stale;}}
      }
      if(applied){
        submit=button('신청 취소',()=>{if(window.confirm('신청을 취소할까요?'))void send(true);});form.append(submit);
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
        form.addEventListener('submit',e=>{e.preventDefault();if(consent.checked)void send(false);});
      }
      form.append(feedback);box.append(form);return box;
    }
    function render(area, items) {
      if(!active())return;
      const filters=node('div',null,'cp-category-filters'),list=node('div',null,'promo-grid');
      function rows(){
        const filtered=items.filter(p=>!category||category===p.category);
        list.replaceChildren(...filtered.map(p=>display(p,{images,cta:cta(p),open:e=>showDialog(p,e.currentTarget)})));
        if(!filtered.length)list.append(node('p','게시된 소식이 없습니다.'));
      }
      for(const [value,label] of [['','전체'],...categories.map(c=>[c,c])]){
        const chip=button(label,()=>{
          category=value;
          for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.category===value));
          rows();
        });
        chip.dataset.category=value;chip.setAttribute('aria-pressed',String(category===value));filters.append(chip);
      }
      rows();area.replaceChildren(filters,list);
      if(selected&&dialog?.open){
        const item=items.find(p=>p.id===selected.id);
        if(!item)clear();
        else {
          const prev=selected;selected=item;
          if(JSON.stringify(prev)!==JSON.stringify(item))details(item,prev);
        }
      }
    }
    function showRecheckError(retry){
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
    return {render,clear,showRecheckError,hideRecheckError};
  }
  window.CoopcoPromo=Object.freeze({mount});
})();
