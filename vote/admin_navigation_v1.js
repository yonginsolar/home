/* Links and labels only; election authority and state changes stay with each page. */
(() => {
  const labels=Object.freeze({
    DRAFT:'작성 중', PREPARE:'준비 중', NOMINATION:'후보 등록', READY:'준비 완료',
    OPEN:'투표 중', PAUSED:'일시 정지', CLOSED:'투표 마감', PUBLISHED:'결과 공포', ENDED:'종료'
  });
  const validId=id=>typeof id==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  const href=(page,id)=>{
    const url=new URL(page==='setup'?'/vote/admin_setup.html':'/vote/admin.html',location.origin);
    if(validId(id))url.searchParams.set('id',id);
    return url.pathname+url.search;
  };
  const select=(page,id)=>{
    const link=document.querySelector('[data-election-switch]');
    if(!link)return;
    link.hidden=!validId(id);
    link.href=href(page,id);
  };
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[data-vote-workspace-link]');
    if(!link || event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
    event.preventDefault();
    window.ErpWorkspaceResume.navigate(link.getAttribute('href'));
  });
  window.VoteAdminNavigation=Object.freeze({validId,href,select,label:value=>Object.hasOwn(labels,value)?labels[value]:'상태 확인 필요'});
})();
