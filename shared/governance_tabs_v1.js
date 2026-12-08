(() => {
  'use strict';
  const route = Object.freeze({
    get box(){return window.CoopRoutes?.document({mode:'erp'})||window.ErpWorkspaceRoute?.documentBox||'/minutes/minutes_view?erpWorkspace=documents';},
    get minutes(){return window.CoopRoutes?.minutesAdmin()||'/minutes/admin_minutes';},
    get sign(){return window.CoopRoutes?.signature({mode:'erp'})||window.ErpWorkspaceRoute?.signatureBox||'/minutes/minutes_sign?erpWorkspace=signature';},
    get meeting(){return window.CoopRoutes?.meeting()||'/minutes/meeting_workspace';},
    rules:'/erp/admin_member.html?scope=documents_admin&tab=site'
  });
  const names = ['📚 문서함','📝 의사록·전자서명','🗓️ 회의 진행','⚖️ 규정·정관'];
  const make = (name,text,cls) => {
    const el=document.createElement(name);
    if(text)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  };
  function access(runtime) {
    if(!runtime?.coop_id||runtime.is_active===false||!Array.isArray(runtime.effective_permissions))return {};
    const rights=new Set(runtime.effective_permissions);
    const base=new Set(runtime.initial_setup?.active&&Array.isArray(runtime.base_effective_permissions)?runtime.base_effective_permissions:rights);
    const has=(...keys)=>keys.some(key=>rights.has(key)&&base.has(key));
    const on=key=>runtime.modules?.[key]!==false;
    return {documents:on('documents'),signature:on('signature'),
      meetings:on('minutes')&&has('member.admin','site.admin','minutes.manage'),
      documentAdmin:on('documents')&&has('member.admin','site.admin','documents.manage'),
      signerAdmin:on('signature')&&has('member.admin','site.admin','signature.manage')};
  }
  function navigate(href) {
    try { return (window.parent!==window && window.parent.ErpWorkspaceShell?.navigate(href)) || false; }
    catch (_) { window.CoopDialog?.alert('화면을 열지 못했습니다. 다시 시도해 주세요.');return true; }
  }
  function link(label,href,go=navigate) {
    const el=make('a',label,'gov-action');
    el.href=href;
    el.addEventListener('click',e=>{
      if(el.target||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
      if(go(el.href))e.preventDefault();
    });
    return el;
  }
  function eligible(page) {
    const params=new URLSearchParams(location.search), body=document.body;
    if(!body || body.hasAttribute('data-board-stage') || body.hasAttribute('data-board-notice') || body.hasAttribute('data-board-flow'))return false;
    if(page==='box')return !params.has('portalEmbed')&&window.ErpWorkspaceRoute?.isDocumentBox(location.href);
    if(page==='sign')return window.ErpWorkspaceRoute?.isSignatureBox(location.href);
    if(page==='rules')return params.get('scope')==='documents_admin';
    if(page==='meeting')return !window.ErpBoardFlow?.parse(location.href);
    return page==='minutes';
  }
  const assets=new Map();
  function asset(path,integrity,css=false) {
    const absolute=new URL(path,location.origin).href;
    if(assets.has(absolute))return assets.get(absolute);
    const promise=new Promise((resolve,reject)=>{
      const el=document.createElement(css?'link':'script');
      if(css){el.rel='stylesheet';el.href=absolute;}else el.src=absolute;
      el.integrity=integrity;el.crossOrigin='anonymous';
      let timer;
      const finish=ok=>{clearTimeout(timer);el.onload=el.onerror=null;if(ok)resolve();else{el.remove();reject(Error('GOVERNANCE_ASSET_UNAVAILABLE'));}};
      el.onload=()=>finish(true);el.onerror=()=>finish(false);
      timer=setTimeout(()=>finish(false),15000);document.head.append(el);
    }).catch(error=>{assets.delete(absolute);throw error;});
    assets.set(absolute,promise);return promise;
  }
  function createBar(host,{page,runtime,getRuntime=()=>runtime,caps,client,active=()=>true,go=navigate,ruleAction,backfillAction}) {
    let currentPage=page, visit=0, manual=null, backfillButton=null;
    const events=new AbortController();
    const makeLink=(label,href)=>link(label,href,go);
    const tabs=make('nav',null,'gov-tabs');
    tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','회의·문서');
    const rows=[
      ['box',caps.documents,names[0],route.box],
      ['minutes',caps.meetings||caps.signature,caps.meetings?names[1]:'📝 전자서명',caps.meetings?route.minutes:route.sign],
      ['meeting',caps.meetings,names[2],route.meeting],
      ['rules',caps.documentAdmin,names[3],route.rules]
    ];
    for(const [key,allowed,label,url] of rows){
      if(!allowed)continue;
      const a=makeLink(label,url);a.dataset.governanceKey=key;
      a.setAttribute('role','tab');
      tabs.append(a);
    }
    tabs.addEventListener('keydown',e=>{
      const items=[...tabs.children], at=items.indexOf(e.target);
      if(at<0||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();
      const to=items[e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowRight'?1:-1)+items.length)%items.length];
      items.forEach(el=>el.tabIndex=el===to?0:-1);to.focus();
    });
    const actions=make('div',null,'gov-actions'), status=make('span',null,'gov-status');
    status.setAttribute('role','status');
    const closeMenus=()=>{for(const el of actions.querySelectorAll('details[open]'))el.open=false;};
    const syncActions=()=>{if(backfillButton)backfillButton.hidden=!backfillAction?.();};
    function selectPage(next){
      currentPage=next;
      const selected=next==='sign'?'minutes':next;
      const activeTab=[...tabs.children].find(node=>node.dataset.governanceKey===selected);
      for(const node of tabs.children){
        const isSelected=node===activeTab;
        node.setAttribute('aria-selected',String(isSelected));
        node.tabIndex=node===(activeTab||tabs.firstElementChild)?0:-1;
        if(isSelected)node.setAttribute('aria-current','page');else node.removeAttribute('aria-current');
      }
      syncActions();
    }
    const begin=next=>{
      ++visit;closeMenus();manual?.close();status.textContent='';
      selectPage(next);
    };
    function menu(label,children) {
      const el=make('details',null,'gov-menu'), summary=make('summary',label,'gov-action');
      const inner=make('div',null,'gov-menu-items');inner.append(...children);el.append(summary,inner);actions.append(el);
      el.addEventListener('toggle',()=>{if(el.open)for(const other of actions.querySelectorAll('details[open]'))if(other!==el)other.open=false;});
      el.addEventListener('keydown',e=>{if(e.key==='Escape'&&el.open){e.preventDefault();el.open=false;summary.focus();}});
    }
    if(caps.meetings||caps.documentAdmin){
      const items=[];
      if(caps.meetings)items.push(makeLink('📝 새 의사록 작성',route.minutes+'?tab=minutes&sub=editor'),
        makeLink('📥 지난 의사록 업로드',route.minutes+'?tab=minutes&sub=editor&focus=past'),
        makeLink('📦 총회·회의 자료 등록',route.minutes+'?tab=materials'));
      if(caps.documentAdmin&&ruleAction){
        const create=make('button','⚖️ 정관·규정 새 문서 등록','gov-action');
        create.type='button';
        create.onclick=()=>{
          if(!active())return;
          const menu=create.closest('details'), summary=menu.querySelector('summary');
          menu.open=false;
          summary.focus();
          const ticket=visit, close=()=>{if(ticket===visit&&active()&&summary.isConnected)summary.focus();};
          const show=currentPage==='rules'&&ruleAction();
          if(show)show(close);
          else if(currentPage==='rules')status.textContent='화면이 준비된 뒤 다시 눌러 주세요.';
          else if(!go(route.rules))location.assign(route.rules);
        };
        items.push(create);
      }else if(caps.documentAdmin)items.push(makeLink('⚖️ 정관·규정 등록·개정',route.rules));
      menu('＋ 새 문서 등록',items);
    }
    if(caps.meetings){
      const tools=[];
      if(caps.signerAdmin)tools.push(makeLink('✍️ 서명자 준비','/erp/officials_admin.html?tab=signature'));
      if(caps.signature){
        const copy=make('button','🔗 외부 서명 링크 복사','gov-action');copy.type='button';
        copy.onclick=async()=>{
          if(!active())return;
          const ticket=visit;
          const origin=window.CoopRouteGuard?.buildSiteOrigins(location)?.publicOrigin||location.origin;
          try{await navigator.clipboard.writeText(new URL('/minutes/sign_login.html',origin).href);if(ticket===visit&&active())status.textContent='외부 서명 링크를 복사했습니다.';}
          catch(_){if(ticket===visit&&active())status.textContent='링크를 복사하지 못했습니다.';}
        };
        tools.push(copy);
      }
      const retention=makeLink('📁 보존·파기 검토','/erp/document_retention.html?kind=minutes');retention.target='_blank';retention.rel='noopener noreferrer';
      tools.push(makeLink('📋 회의 출석 관리','/erp/participation?view=meeting'),retention);
      if(backfillAction){
        const b=backfillButton=make('button','서명 열람본 점검','gov-action');
        b.type='button';b.onclick=()=>{if(active())backfillAction()?.();};tools.push(b);
      }
      if(client){
        const guide=make('button','📖 회의 업무 가이드','gov-action');guide.type='button';
        guide.onclick=async()=>{
          if(!active())return;
          const ticket=visit;
          guide.disabled=true;
          try{
            const visible=()=>host.isConnected&&active()&&!window.frameElement?.hidden;
            await Promise.all([
              asset('/minutes/meeting_workflow_manual_v12.css','sha384-aFkdOAcaw9wKXdPCXctLVyVLGsUPFzy9k+GYiR0bEFtejSTzzKjdPcqN+PAuUC/v',true),
              window.ErpMeetingManual?null:asset('/minutes/meeting_workflow_manual_v12_labels.js?v=20261206-filing-close-1','sha384-vcCQVZ8Tu/BB8Cbby10CtH0a2kKh3as8VoZPr9/ODS0eM091f0NT1eEpXHqBI408')
            ]);
            if(ticket!==visit||!visible())return;
            manual=window.ErpMeetingManual?.mount({button:guide,client,runtime:getRuntime(),active:visible});
            guide.disabled=false;
            if(guide.dataset.meetingManualBound)guide.click();
            else{status.textContent='현재 권한으로 회의 업무 가이드를 열 수 없습니다.';}
          }catch(_){if(ticket===visit&&active())status.textContent='회의 업무 가이드를 열지 못했습니다. 다시 시도해 주세요.';}
          finally{guide.disabled=false;}
        };tools.push(guide);
      }
      menu('⚙️ 관리 도구',tools);
    }
    document.addEventListener('click',e=>{
      for(const el of actions.querySelectorAll('details[open]'))if(!el.contains(e.target))el.open=false;
    },{signal:events.signal});
    host.replaceChildren(tabs,actions,status);host.hidden=false;
    selectPage(page);
    return {begin,selectPage,syncActions,closeMenus,destroy(){
      ++visit;events.abort();manual?.destroy();host.replaceChildren();host.hidden=true;
    }};
  }
  function ruleInDocument(button,doc=document){
    if(!button?.isConnected||button.disabled)return null;
    const dialog=doc.getElementById('docModal');
    if(!dialog)return null;
    return restore=>{
      if(!button.isConnected||button.disabled)return;
      dialog.addEventListener('hidden.bs.modal',()=>{
        doc.defaultView.requestAnimationFrame(restore);
      },{once:true});
      button.click();
    };
  }
  const childMounts=new WeakMap();
  function mount({page,runtime,client,active=()=>true,onBackfill}={}) {
    const host=document.querySelector('[data-governance-tabs]');
    if(!host||!eligible(page)||!active())return {};
    const caps=access(runtime);
    if(!caps.documents&&!caps.signature&&!caps.meetings&&!caps.documentAdmin)return caps;
    childMounts.get(host)?.destroy();
    document.body.dataset.governancePage=page;
    const localRuleCreate=page==='rules'&&caps.documentAdmin
      ?document.querySelector('[data-governance-rule-create-row] [data-governance-rule-create]'):null;
    let localBar,disposed=false;
    const setHosted=hosted=>{
      if(disposed)return;
      if(hosted){
        localBar?.destroy();localBar=null;
        host.replaceChildren();host.hidden=true;
      }else if(!localBar){
        localBar=createBar(host,{page,runtime,caps,client,active,
          ruleAction:localRuleCreate?()=>ruleInDocument(localRuleCreate):null,
          backfillAction:onBackfill?()=>page==='minutes'&&active()&&onBackfill:null});
      }
      if(localRuleCreate)localRuleCreate.closest('[data-governance-rule-create-row]').hidden=true;
    };
    childMounts.set(host,{destroy(){disposed=true;localBar?.destroy();}});
    let hosted=false;
    try {
      hosted=window.parent!==window && window.parent.ErpWorkspaceShell?.registerGovernanceChild?.(window,document,
        {page,active,setHosted,rule:()=>caps.documentAdmin&&ruleInDocument(localRuleCreate),
          backfill:()=>caps.meetings&&typeof onBackfill==='function'?onBackfill:null})===true;
    }catch(_){}
    setHosted(hosted);
    return caps;
  }
  window.CoopGovernanceTabs=Object.freeze({mount,createBar,access,route,navigate,asset,eligible});
})();
