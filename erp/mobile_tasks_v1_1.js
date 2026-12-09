/* Mobile display only: uses the original nodes and never requests or saves data. */
(() => {
  'use strict';
  const query = matchMedia('(max-width: 991.98px)');
  const el = id => document.getElementById(id);
  function make(tag, cls, text) {
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!=null)node.textContent=text;
    return node;
  }
  function phoneLink(value) {
    const text=String(value||'').trim();
    if (!/^\+?[0-9 ()-]+$/.test(text)) return null;
    const number=text.replace(/[^+0-9]/g,'');
    if (!/^\+?\d{8,15}$/.test(number)) return null;
    const link=make('a','erp-mobile-call',text);
    link.href='tel:'+number;
    link.setAttribute('aria-label',text+' 전화 걸기');
    link.addEventListener('click',event=>event.stopPropagation());
    return link;
  }
  function tableCards(id, roster=false) {
    const body=el(id),table=body?.closest('table');
    if(!table)return;
    let scheduled=false;
    function labelRows() {
      scheduled=false;
      if(!query.matches)return;
      table.classList.add('erp-mobile-card-table');
      if(roster)table.classList.add('erp-mobile-roster');
      const headings=Array.from(table.tHead?.rows[0]?.cells||[]).map(cell=>cell.textContent.trim());
      for(const row of body.rows) {
        Array.from(row.cells).forEach((cell,i)=>{
          const label=cell.colSpan===1&&cell.rowSpan===1?headings[i]||'':'';
          if(label)cell.dataset.mobileLabel=label;
        });
        if(!roster||row.cells.length!==8)continue;
        const phone=row.cells[3];
        if(!phone.querySelector('.erp-mobile-call')){
          const a=phoneLink(phone.textContent);
          if(a){
            const original=make('span','erp-mobile-original-phone',phone.textContent);
            // Rows are populated by the existing paginated list, not by a new query.
            phone.replaceChildren(original,a);
          }
        }
      }
    }
    const paint=()=>{if(!scheduled){scheduled=true;requestAnimationFrame(labelRows);}};
    new MutationObserver(paint).observe(body,{childList:true,subtree:true});
    query.addEventListener('change',paint);
    labelRows();
  }
  function fold(nodes, label) {
    const originals=nodes.filter(Boolean).map(node=>{
      const marker=document.createComment('erp-mobile-original-position');
      node.before(marker);
      return {node,marker};
    });
    if(!originals.length)return null;
    const details=make('details','erp-mobile-fold');
    const summary=make('summary','',label);
    details.append(summary);
    originals[0].marker.before(details);
    for(const {node} of originals)details.append(node);
    // An invalid required input may live in a folded section.
    details.addEventListener('invalid',()=>{details.open=true;},true);
    return {details,restore(){for(const {node,marker} of originals)marker.replaceWith(node);details.remove();}};
  }
  function bindMemberDetails() {
    const modal=el('memberDetailModal'), basic=el('md-tab-basic');
    if(!modal||!basic)return;
    const form=el('md-name')?.closest('.row');
    const tax=el('area-individual')?.parentElement;
    const bank=el('member-detail-bank-heading')?.parentElement;
    const brief=make('section','erp-mobile-member-brief');
    const heading=make('strong'),status=make('span','erp-mobile-status');
    const identity=make('div','erp-mobile-member-identity');identity.append(heading,status);
    const metadata=make('p','erp-mobile-member-meta');
    const call=make('div','erp-mobile-member-contact');
    const amounts=make('dl','erp-mobile-fund-summary');
    const keys=[['capital','출자금'],['donation','기부금'],['point','포인트'],['dividend','배당금']];
    const slots=keys.map(([key,label])=>{
      const card=make('div');
      const dt=make('dt','',label),dd=make('dd');
      card.append(dt,dd);amounts.append(card);return {key,dd,card};
    });
    brief.append(identity,metadata,call,amounts);
    let folds=[];
    function paintFunds() {
      if(!brief.isConnected||!modal.classList.contains('show'))return;
      for(const {key,dd,card} of slots){
        const source=el('md-'+key+'-total');
        const host=source?.closest('.fund-summary-card');
        const value=source?.textContent.trim()||'—';
        card.hidden=!!host&&(host.hidden||host.classList.contains('hidden')||host.classList.contains('d-none')||host.style.display==='none');
        if(dd.textContent!==value)dd.textContent=value;
      }
    }
    function paintIdentity() {
      if(!brief.isConnected)return;
      const name=el('md-name')?.value,alias=el('md-preferred-name')?.value,type=el('md-type')?.value;
      heading.textContent=[name,type==='개인'?alias:''].filter(Boolean).join(' · ')||'조합원';
      const state=el('md-status')?.selectedOptions[0];
      status.textContent=state?.value?state.textContent:'미설정';
      metadata.textContent=[el('md-id-text')?.textContent,el('md-join-date')?.value,el('md-addr')?.value].filter(Boolean).join(' · ');
      call.replaceChildren();
      const phone=phoneLink(el('md-phone')?.value);
      if(phone)call.append(phone);
      call.hidden=!phone;
      paintFunds();
    }
    function position() {
      if(query.matches&&!brief.isConnected&&form){
        const restoreFocus=modal.contains(document.activeElement)?document.activeElement:null;
        basic.prepend(brief);
        const accounts=fold([tax,bank],'계좌·세무 정보');
        if(accounts) {
          // Move the account fold outside the grid before folding the grid.
          form.after(accounts.details);
        }
        const edit=fold([form],'정보 수정 열기');
        folds=[accounts,edit].filter(Boolean);
        if(restoreFocus){const container=restoreFocus.closest('details');if(container)container.open=true;restoreFocus.focus({preventScroll:true});}
        paintIdentity();
      } else if(!query.matches&&brief.isConnected) {
        const restoreFocus=modal.contains(document.activeElement)?document.activeElement:null;
        for(const item of folds)item.restore();
        folds=[];brief.remove();
        restoreFocus?.focus({preventScroll:true});
      }
    }
    modal.addEventListener('show.bs.modal',()=>{
      position();
      for(const item of folds)item.details.open=false;
      paintIdentity();
    });
    modal.addEventListener('shown.bs.modal',paintFunds);
    const funds=el('md-tab-funds');
    if(funds)new MutationObserver(paintFunds).observe(funds,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','class','style']});
    const title=el('md-title');
    if(title)new MutationObserver(paintIdentity).observe(title,{childList:true,characterData:true,subtree:true});
    query.addEventListener('change',position);
    position();
  }
  function bindMemberNav() {
    const labels=[['nav-applications','가입·변경 신청'],['nav-dashboard','요약 현황']];
    const nodes=labels.map(([id,mobile])=>{
      const node=Array.from(el(id)?.childNodes||[]).find(n=>n.nodeType===3&&n.textContent.trim());
      return {node,mobile,pc:node?.textContent};
    });
    const paint=()=>{for(const {node,mobile,pc} of nodes)if(node)node.textContent=query.matches?' '+mobile+' ':pc;};
    query.addEventListener('change',paint);paint();
  }
  function bindPlantEditor() {
    const dialog=el('coopPlantFormDialog'),grid=el('coopPlantForm')?.querySelector('.plant-editor-grid');
    if(!dialog||!grid)return;
    let wrapper;
    function paint(){
      if(query.matches&&!wrapper) {wrapper=fold([grid],'발전소 정보 편집');if(dialog.open&&grid.contains(document.activeElement))wrapper.details.open=true;}
      else if(!query.matches&&wrapper){wrapper.restore();wrapper=null;}
    }
    query.addEventListener('change',paint);
    const readState=new MutationObserver(()=>{
      if(!dialog.open&&wrapper)wrapper.details.open=false;
    });
    readState.observe(dialog,{attributes:true,attributeFilter:['open']});
    paint();
  }
  function start() {
    const task=document.body.dataset.erpMobileTask;
    if(task==='member'){
      tableCards('memberListBody',true);
      ['appListBody','member-information-list-body','md-family-list'].forEach(id=>tableCards(id));
      bindMemberNav();bindMemberDetails();
    } else if(task==='festival') {
      ['salesRows','receiptRows','voucherRows','movementRows','eventInventoryRows','dashboardRows'].forEach(id=>tableCards(id));
    } else if(task==='education') {
      tableCards('boothGuestbookRows');
      const filter=el('educationMobileAttendeeFilter'), roster=el('attendeeList');
      if(filter&&roster) {
        const paint=()=>{
          const name=filter.value.trim().toLocaleLowerCase('ko-KR');
          for(const row of roster.children){
            const label=row.querySelector('.attendee-name')?.textContent?.toLocaleLowerCase('ko-KR');
            row.toggleAttribute('data-mobile-filtered',!!name&&label!=null&&!label.includes(name));
          }
        };
        filter.addEventListener('input',paint);
        el('eventModal')?.addEventListener('hidden.bs.modal',()=>{filter.value='';paint();});
        new MutationObserver(paint).observe(roster,{childList:true,subtree:true});
      }
    } else if(task==='mypage') {
      tableCards('emergencyListBody');
    } else if(task==='monitor')bindPlantEditor();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
