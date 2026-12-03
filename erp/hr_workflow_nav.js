/* Shared HR links. Callers supply the employee selected by their authorized list. */
(() => {
  'use strict';
  const pages = Object.freeze({
    employees:'/erp/admin_employee.html',
    contracts:'/erp/employment_contracts.html',
    insurance:'/erp/hr_insurance.html'
  });
  function href(key, employee) {
    if (!Object.hasOwn(pages,key)) return '';
    const target = new URL(pages[key],location.origin);
    if (typeof employee==='string' && employee && employee!=='all') target.searchParams.set('employee',employee);
    return target.pathname+target.search;
  }
  function inWorkspace() {
    try { return window.parent!==window && typeof window.parent.ErpWorkspaceShell?.navigate==='function'; }
    catch (_) { return false; }
  }
  function mount(root, {employee, navigate}) {
    const links=Array.from(root.querySelectorAll('a[data-hr-route]'));
    const update=()=>{for(const link of links)link.href=href(link.dataset.hrRoute,employee());};
    for(const link of links)link.addEventListener('click', event=>{
      if(event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
      event.preventDefault();
      navigate(href(link.dataset.hrRoute,employee()));
    });
    update();
    root.hidden=false;
    return update;
  }
  window.HrWorkflowNav=Object.freeze({href,inWorkspace,mount});
})();
