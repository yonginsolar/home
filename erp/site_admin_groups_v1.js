/* Keep the original tab nodes, rights and preview controller as the navigation source. */
(() => {
  'use strict';
  const groups = [
    ['screen','화면·소개',[['sections','표시 영역·순서'],['home-settings','메인 화면'],['about','조합 소개'],['legal','가입 안내·약관']]],
    ['news','소식·기록',[['activities','우리 소식'],['external-news','외부 소식'],['history','연혁'],['faqs','자주 묻는 질문']]],
    ['plants','발전소·파트너',[['plants','발전소 현황'],['generation','발전량 현황'],['certifications','공식 인증·지정'],['partners','함께하는 단체']]],
    ['documents','규정·문서',[['docs','문서 관리 (정관/규약/규정)']]]
  ];
  let controller;
  function mount(){
    if(controller)return controller;
    const pane=document.getElementById('tab-site'),tabs=document.getElementById('site-content-tabs');
    const original=document.getElementById('site-home-mode-tabs'), note=document.getElementById('site-documents-moved-note');
    const extras=document.getElementById('site-home-extra-picker');
    if(!pane||!tabs||!original||!note||!extras)return null;
    let selectedGroup='', lastPane='', docsSelected=false;
    const lastByGroup=new Map(), groupButtons=new Map(), tabButtons=new Map();
    const make=(tag)=>document.createElement(tag);
    const groupBar=make('nav'), subBar=make('div'), docsPane=make('div'), extraArea=make('div');
    groupBar.className='site-home-mode-tabs site-batch-group-bar';groupBar.setAttribute('aria-label','홈페이지 관리 그룹');
    subBar.className='site-batch-sub-bar';subBar.setAttribute('role','group');subBar.setAttribute('aria-label','그룹 하위 메뉴');
    docsPane.className='site-batch-documents';docsPane.append(note);
    extraArea.className='site-batch-main-extras';
    const extraLabel=pane.querySelector('label[for="site-home-extra-picker"]');
    if(extraLabel)extraArea.append(extraLabel);
    extraArea.append(extras);
    const link=id=>tabs.querySelector(`a[href="#sub-${id}"]`);
    const available=id=>{
      if(id==='docs')return !note.hidden&&!note.classList.contains('hidden');
      const a=link(id);
      return !!a&&!a.hidden&&!a.parentElement.hidden&&!a.classList.contains('hidden')&&
        !a.classList.contains('disabled')&&!a.parentElement.classList.contains('hidden')&&a.getAttribute('aria-disabled')!=='true';
    };
    const activePane=()=>tabs.querySelector('a.active')?.getAttribute('href')?.replace('#sub-','')||'';
    const groupFor=id=>groups.find(g=>g[2].some(row=>row[0]===id));
    function sync(){
      const active=activePane(), originalGroup=groupFor(active);
      if(active!==lastPane){docsSelected=false;lastPane=active;}
      if(docsSelected&&!available('docs'))docsSelected=false;
      if(!docsSelected&&originalGroup?.[0]!=='documents'&&available(active)){
        selectedGroup=originalGroup[0];lastByGroup.set(selectedGroup,active);
      }else if(docsSelected)selectedGroup='documents';
      for(const [key,,rows] of groups){
        const groupButton=groupButtons.get(key);
        const on=key===selectedGroup;
        groupButton.hidden=!rows.some(([id])=>available(id));
        groupButton.setAttribute('aria-pressed',String(on));
        groupButton.classList.toggle('active',on);
        for(const [id] of rows){
          const button=tabButtons.get(id);
          button.hidden=!on||!available(id);
          button.setAttribute('aria-pressed',String(on&&(id==='docs'||id===active)));
        }
      }
      pane.dataset.siteGroup=selectedGroup;
      docsPane.hidden=!docsSelected; extraArea.hidden=docsSelected||active!=='home-settings';
    }
    function select(id){
      if(!available(id))return false;
      if(id==='docs'){lastPane=activePane();docsSelected=true;}
      else{
        docsSelected=false;lastByGroup.set(groupFor(id)[0],id);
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
        sub.onclick=()=>id==='docs'?note.querySelector('button')?.click():select(id);
        tabButtons.set(id,sub);subBar.append(sub);
      }
    }
    original.before(groupBar,subBar,extraArea,docsPane);
    pane.classList.add('site-batch-grouped');
    tabs.addEventListener('show.bs.tab',()=>{docsSelected=false;});
    tabs.addEventListener('shown.bs.tab',sync);
    const observe=new MutationObserver(sync);
    observe.observe(tabs,{subtree:true,attributes:true,attributeFilter:['class','hidden','aria-disabled']});
    observe.observe(note,{attributes:true,attributeFilter:['class','hidden']});
    controller={select,sync};sync();return controller;
  }
  window.ErpSiteAdminGroups=Object.freeze({mount});
})();
