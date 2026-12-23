/* Keep the original tab nodes, rights and preview controller as the navigation source. */
(() => {
  'use strict';
  const groups = [
    ['screen','화면·소개',[['sections','표시 영역·순서'],['home-settings','메인 화면'],['about','조합 소개']]],
    ['news','소식·기록',[['activities','우리 소식'],['external-news','외부 소식'],['history','연혁'],['faqs','자주 묻는 질문']]],
    ['plants','발전소·파트너',[['plants','발전소 현황'],['generation','발전량 현황'],['certifications','공식 인증·지정'],['partners','함께하는 단체']]],
    ['documents','규정·문서',[['legal','가입 안내·약관'],['docs','규정·정관 관리 ↗']]]
  ];
  let controller;
  function bindSignupPreview(){
    const entry=document.getElementById('site-home-entry');
    if(!entry)return;
    entry.addEventListener('click',event=>{
      const trigger=event.target.closest('button[data-signup-preview]');
      const kind=trigger?.dataset.signupPreview;
      if(!['signup','join'].includes(kind)||document.getElementById('signup-page-preview'))return;
      const owner=g_adminMemberRuntime,coop=owner?.coop_id;
      const valid=()=>coop&&owner===g_adminMemberRuntime&&canAccessAdminMemberTab('site')&&entry.getClientRects().length;
      if(!valid()||!getSiteEditorDraft('home').refresh().loaded)return;
      const dialog=document.createElement('dialog');
      dialog.id='signup-page-preview';
      const title=trigger.getAttribute('aria-label');
      dialog.setAttribute('aria-label',title);
      const header=document.createElement('header');
      header.className='d-flex align-items-center justify-content-between gap-2 p-2 ps-3 border-bottom';
      const label=document.createElement('strong');label.textContent=title;
      const close=document.createElement('button');close.type='button';close.className='btn btn-sm btn-outline-secondary px-3 py-2';
      close.textContent='닫기';header.append(label,close);
      const status=document.createElement('div');status.setAttribute('role','status');
      status.textContent='미리보기를 불러오고 있습니다.';
      const frame=document.createElement('iframe');frame.title=title;frame.hidden=true;
      frame.referrerPolicy='origin';
      const channel=new MessageChannel();
      const events=new AbortController(),options={signal:events.signal};
      let timer;
      function dispose(){
        observer.disconnect();events.abort();clearTimeout(timer);channel.port1.close();frame.remove();
      }
      function end(){
        if(!dialog.isConnected)return;
        dispose();dialog.close();dialog.remove();
        if(valid())trigger.focus({preventScroll:true});
      }
      function failed(){
        dispose();status.hidden=false;status.textContent='가입 화면을 불러오지 못했습니다.';
      }
      dialog.append(header,status);document.body.append(dialog);
      dialog.addEventListener('cancel',e=>{e.preventDefault();end();});
      close.onclick=end;dialog.showModal();
      const observer=new MutationObserver(()=>{if(!valid())end();});
      observer.observe(document.getElementById('tab-site'),{subtree:true,attributes:true,attributeFilter:['hidden','class']});
      dialog.addEventListener('close',()=>{observer.disconnect();dispose();dialog.remove();},{once:true});
      window.addEventListener('pagehide',end,{once:true,signal:events.signal});
      try{
        const url=new URL('/'+kind+'#erp-signup-preview',getHomePreviewUrl());
        if(url.protocol!=='https:')return failed();
        frame.addEventListener('load',()=>{
          if(!valid())return end();
          frame.contentWindow.postMessage('erp-signup-preview',url.origin,[channel.port2]);
        },{once:true,signal:events.signal});
        window.addEventListener('message',e=>{
          if(e.source===frame.contentWindow&&e.origin===url.origin&&e.data==='erp-signup-close')end();
        },options);
        channel.port1.onmessage=e=>{
          if(!valid())return end();
          if(e.data?.coop!==coop)return failed();
          clearTimeout(timer);channel.port1.close();status.hidden=true;frame.hidden=false;
        };
        timer=setTimeout(failed,15000);
        frame.src=url.href;dialog.append(frame);
      }catch(_){failed();}
    });
  }
  function mount(){
    if(controller)return controller;
    const pane=document.getElementById('tab-site'),tabs=document.getElementById('site-content-tabs');
    const original=document.getElementById('site-home-mode-tabs'), note=document.getElementById('site-documents-moved-note');
    const extras=document.getElementById('site-home-extra-picker');
    if(!pane||!tabs||!original||!note||!extras)return null;
    bindSignupPreview();
    let selectedGroup='';
    const lastByGroup=new Map(), groupButtons=new Map(), tabButtons=new Map();
    const make=(tag)=>document.createElement(tag);
    const groupBar=make('nav'), subBar=make('div'), docsPane=make('div'), extraArea=make('div');
    groupBar.className='site-home-mode-tabs site-batch-group-bar';groupBar.setAttribute('aria-label','홈페이지 관리 그룹');
    subBar.className='site-batch-sub-bar';subBar.setAttribute('role','group');subBar.setAttribute('aria-label','그룹 하위 메뉴');
    docsPane.className='site-batch-documents';docsPane.hidden=true;docsPane.append(note);
    extraArea.className='site-batch-main-extras';
    // The grouped view replaces the original quick buttons as well as the
    // extra picker. Keep their permissions and the same editor/draft.
    const editor=window.CoopHomeVisualEditor;
    const choices=document.getElementById('site-home-task-choices');
    const mainPicker=make('select');
    mainPicker.id='site-main-editor-picker';
    mainPicker.className='form-select';
    mainPicker.setAttribute('aria-label','메인 화면 편집 항목');
    const sources=new Map();
    for(const button of choices.querySelectorAll('[data-home-quick-area]')){
      const area=button.dataset.homeQuickArea;
      if(area==='hero'||area==='design')sources.set(area,button);
    }
    for(const option of extras.options)if(option.value)sources.set(option.value,option);
    for(const [area,source]of sources){
      const option=make('option'); option.value=area;
      option.textContent=area==='design'?'가입 화면 · 전체 디자인':source.textContent;
      mainPicker.append(option);
    }
    const syncMain=()=>{
      mainPicker.disabled=extras.disabled;
      for(const option of mainPicker.options){
        const source=sources.get(option.value);
        option.hidden=source.hidden;option.disabled=source.disabled;
      }
      mainPicker.value=editor.current();
    };
    const revealSettings=area=>{
      if(area!=='hero')window.CoopSiteInlineHost?.keepSettingsOpen?.();
      document.getElementById('site-home-settings-pane')?.scrollTo(0,0);
    };
    mainPicker.onchange=()=>{
      const area=mainPicker.value;
      if(!extras.disabled&&!mainPicker.selectedOptions[0]?.hidden&&editor.select(area)){
        revealSettings(area);
      }
      syncMain();
    };
    extraArea.append(mainPicker);
    const link=id=>tabs.querySelector(`a[href="#sub-${id}"]`);
    const available=id=>{
      if(id==='docs')return !note.hidden&&!note.classList.contains('hidden');
      if(['plants','generation'].includes(id)&&typeof hasEnergySite==='function'&&!hasEnergySite())return false;
      const a=link(id);
      return !!a&&!a.hidden&&!a.parentElement.hidden&&!a.classList.contains('hidden')&&
        !a.classList.contains('disabled')&&!a.parentElement.classList.contains('hidden')&&a.getAttribute('aria-disabled')!=='true';
    };
    const activePane=()=>tabs.querySelector('a.active')?.getAttribute('href')?.replace('#sub-','')||'';
    const groupFor=id=>groups.find(g=>g[2].some(row=>row[0]===id));
    function sync(){
      const active=activePane(), originalGroup=groupFor(active);
      if(originalGroup&&active!=='docs'&&available(active)){
        selectedGroup=originalGroup[0];lastByGroup.set(selectedGroup,active);
      }
      for(const [key,,rows] of groups){
        const groupButton=groupButtons.get(key);
        if(key==='plants')groupButton.textContent=typeof hasEnergySite==='function'&&!hasEnergySite()?'인증·파트너':'발전소·파트너';
        const on=key===selectedGroup;
        groupButton.hidden=!rows.some(([id])=>id!=='docs'&&available(id));
        groupButton.setAttribute('aria-pressed',String(on));
        groupButton.classList.toggle('active',on);
        for(const [id] of rows){
          const button=tabButtons.get(id);
          button.hidden=!on||!available(id);
          button.setAttribute('aria-pressed',String(on&&id!=='docs'&&id===active));
        }
      }
      pane.dataset.siteGroup=selectedGroup;
      extraArea.hidden=active!=='home-settings';
      if(!extraArea.hidden)syncMain();
    }
    function select(id){
      if(!available(id))return false;
      if(id==='home-settings'){
        if(!editor.select('design',activePane()===id))return false;
        revealSettings('design');
        sync();return true;
      }
      if(id==='docs'){note.querySelector('button')?.click();return true;}
      {
        lastByGroup.set(groupFor(id)[0],id);
        const status = {history:'history-list-status',partners:'partner-list-status',legal:'site-legal-assets-status'}[id];
        // A click on a selected list tab only repeats a failed read, never pulls a confirmed editor draft again.
        if(id!==activePane() || (status && document.getElementById(status)?.dataset.readState==='error')) link(id).click();
      }
      sync();return true;
    }
    function chooseGroup(key){
      const group=groups.find(row=>row[0]===key);
      if(!group)return false;
      const last=lastByGroup.get(key);
      const item=last&&available(last)?last:group[2].find(([id])=>available(id))?.[0];
      return !!item&&select(item);
    }
    for(const [key,label,rows] of groups){
      const button=make('button');button.type='button';button.textContent=label;
      button.onclick=()=>chooseGroup(key);groupButtons.set(key,button);groupBar.append(button);
      for(const [id,caption] of rows){
        const sub=make('button');sub.type='button';sub.className='btn btn-outline-secondary';
        sub.dataset.siteSub=id;sub.textContent=caption;
        sub.onclick=()=>select(id);
        tabButtons.set(id,sub);subBar.append(sub);
      }
    }
    original.before(groupBar,subBar,extraArea,docsPane);
    pane.classList.add('site-batch-grouped');
    tabs.addEventListener('shown.bs.tab',sync);
    const observe=new MutationObserver(sync);
    observe.observe(tabs,{subtree:true,attributes:true,attributeFilter:['class','hidden','aria-disabled']});
    observe.observe(note,{attributes:true,attributeFilter:['class','hidden']});
    new MutationObserver(syncMain).observe(choices,{subtree:true,attributes:true,attributeFilter:['aria-pressed','hidden','disabled']});
    controller={select,sync};sync();
    // The initial Bootstrap tab is resolved by the visual editor first.
    queueMicrotask(()=>{
      if(activePane()==='home-settings'&&editor.current()==='hero'&&available('home-settings')){
        editor.select('design',false);
        syncMain();
      }
    });
    return controller;
  }
  window.ErpSiteAdminGroups=Object.freeze({mount});
})();
