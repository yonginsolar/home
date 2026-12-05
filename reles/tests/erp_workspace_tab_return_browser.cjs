'use strict';
// Chrome integration on the checkout's real workspace and tasks. Synthetic
// Auth and RPCs only, all other HTTP intercepted and no business writes allowed.
const assert = require('node:assert/strict');
const {chromium,setup,origin,hold,wait,release} = require('./erp_load_recovery_browser.cjs');
const frameSel = '#erpWorkspaceFrame';
const frame = p => p.frameLocator(frameSel);
const topLink = (p,id) => p.locator('#erpWorkspaceSidebar [data-menu-id="'+id+'"]');
const selected = (p,id) => frame(p).locator('#'+id+'.active').waitFor({timeout:6500});
const currentVisit = p => p.evaluate(() => new URLSearchParams(location.search).get('view'));
const driver = p => p.evaluate(s => {
  const f=document.querySelector(s), drawer=document.querySelector('.erp-workspace-backdrop');
  return { active:f?.contentDocument?.querySelector('#approvalTabNav .nav-link.active')?.id,
    drawer:document.body.classList.contains('erp-workspace-drawer-open'), backdrop:!drawer.hidden,
    history:history.length };
},frameSel);
const onTask = (p,leaf) => p.waitForFunction(([s,l]) => {
  const f=document.querySelector(s);
  return !f?.hidden && !f?.inert && f?.contentWindow?.location.pathname==='/erp/'+l
    && f.contentWindow.ErpWorkspaceTask?.ready===true;
},[frameSel,leaf],{timeout:10000});
const start = (p,view='/erp/approval.html') => p.goto(origin+'/erp/workspace?view='+encodeURIComponent(view));
const turn = (p,direction) => p[direction]({waitUntil:'domcontentloaded',timeout:9500});
const normalize = s => s.replace(/[^\p{L}\p{N}]/gu,'');
const showDrawer = async (p,width) => {
  if(width!==390)return;
  await p.locator('.erp-workspace-mobile-bar button[aria-label="업무 메뉴 열기"]').click();
  await p.locator('body.erp-workspace-drawer-open').waitFor();
};
async function findTab(p,width,label,select=true) {
  const area=width===390?'.erp-workspace-mobile-bar':'#erpWorkspaceSidebar';
  await p.locator(area+' .erp-feature-search-trigger').click();
  const search=p.locator('#erpFeatureSearch');
  await search.locator('input').fill(label);
  const items=await search.locator('[role="option"]').evaluateAll(nodes=>nodes.map(el=>({
    key:el.dataset.key,label:el.querySelector('strong').textContent
  })));
  const exact=items.filter(row=>normalize(row.label)===normalize(label));
  if(select) {
    assert.equal(exact.length,1,JSON.stringify(items));
    await search.locator('[data-key='+JSON.stringify(exact[0].key)+']').click();
  }
  return exact;
}
async function isolated(browser,width,body,options={}) {
  const f=await setup(browser,width,{workspace:true,...options});
  try {
    f.page.setDefaultTimeout(8000);
    await body(f.page);
    const childWrites=await f.page.evaluate(()=>[...document.querySelectorAll('iframe')].flatMap(f=>f.contentWindow?.fixture?.writes||[]));
    assert.deepEqual(childWrites,[]);
    assert.ok(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await f.end();
  } catch (error) {
    console.error(width,await currentVisit(f.page).catch(()=>null),f.faults,f.unexpected);
    throw error;
  } finally { await f.context.close(); }
}

async function historyWithDraft(p,width) {
  await start(p); await onTask(p,'approval'); await selected(p,'tab1');
  const editor=frame(p);
  await editor.locator('#approvalCategoryMiniTabs').getByRole('tab',{name:/일반품의서/}).click();
  await editor.locator('#proposalSubject').fill('메뉴 왕복에도 유지할 합성 제목');
  await editor.locator('#attachFile').setInputFiles({
    name:'synthetic-approval.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nfixture only')
  });
  const baseline=await editor.locator('#attachFile').evaluate(el=>{
    window.fixture.exactDraftAttachment=el.files[0];return {name:el.files[0].name,size:el.files[0].size};
  });
  const historyBefore=(await driver(p)).history;
  await findTab(p,width,'결재 이력'); await selected(p,'tab4');
  assert.match(await currentVisit(p),/#erp-feature-approval-history$/);
  assert.equal((await driver(p)).history,historyBefore+1);
  // Direct user selection updates the current visit without creating a visit.
  await editor.locator('#tab3').click(); await selected(p,'tab3');
  assert.match(await currentVisit(p),/#erp-feature-approval-wait$/);
  assert.equal((await driver(p)).history,historyBefore+1);
  const destination=width===390?'admin_employee':'accounting';
  await showDrawer(p,width); await topLink(p,width===390?'btnAdmin':'btnAccounting').click();
  await onTask(p,destination);
  await turn(p,'goBack'); await onTask(p,'approval'); await selected(p,'tab3');
  assert.match(await currentVisit(p),/#erp-feature-approval-wait$/);
  assert.equal(await editor.locator('#proposalSubject').inputValue(),'메뉴 왕복에도 유지할 합성 제목');
  assert.deepEqual(await editor.locator('#attachFile').evaluate(el=>({
    name:el.files[0].name,size:el.files[0].size,exact:el.files[0]===fixture.exactDraftAttachment
  })),{...baseline,exact:true});
  await turn(p,'goForward'); await onTask(p,destination);
  await turn(p,'goBack'); await onTask(p,'approval'); await selected(p,'tab3');
  await turn(p,'goBack'); await onTask(p,'approval'); await selected(p,'tab1');
  assert.match(await currentVisit(p),/#erp-feature-approval-compose$/);
  assert.equal(await editor.locator('#proposalSubject').inputValue(),'메뉴 왕복에도 유지할 합성 제목');
  await turn(p,'goForward'); await selected(p,'tab3');

  // Leaving the entire workspace is still guarded, unlike a retained-task move.
  await showDrawer(p,width); await topLink(p,'home').click();
  const discard=p.locator('dialog[data-coop-dialog][open]');
  await discard.waitFor({timeout:4500});
  assert.match(await discard.textContent(),/저장하지 않은 내용/);
  await discard.getByRole('button',{name:'취소',exact:true}).click();
  await discard.waitFor({state:'hidden'});
  assert.equal(await editor.locator('#proposalSubject').inputValue(),'메뉴 왕복에도 유지할 합성 제목');
  await selected(p,'tab3');
}

async function samePageSubmenu(p,width) {
  await start(p); await onTask(p,'approval');
  await showDrawer(p,width);
  const owner=topLink(p,'btnApproval');
  await owner.click();
  const submenu=p.locator('#erpWorkspaceSubmenu');
  await submenu.waitFor({state:'visible'});
  if(width===390)assert.equal((await driver(p)).drawer,true,'opening the parent group is not a tab selection');
  const visits=(await driver(p)).history;
  const waitTab=submenu.getByRole('button',{name:/승인 대기/});
  await waitTab.click(); await selected(p,'tab3');
  assert.match(await currentVisit(p),/#erp-feature-approval-wait$/);
  const state=await driver(p);
  assert.equal(state.drawer,false);assert.equal(state.backdrop,false);assert.equal(state.history,visits);
  if(width===390)assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'업무 메뉴 열기');
  else await submenu.waitFor({state:'visible'});
}

async function lateSearch(p,width) {
  await start(p); await onTask(p,'approval'); await selected(p,'tab1');
  await hold(p,'get_my_erp_runtime');
  await findTab(p,width,'결재 이력');
  await wait(p,'get_my_erp_runtime');
  await frame(p).locator('#tab3').click(); await selected(p,'tab3');
  assert.match(await currentVisit(p),/#erp-feature-approval-wait$/);
  await release(p,'get_my_erp_runtime',await p.evaluate(()=>fixture.runtime));
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await selected(p,'tab3');
  assert.match(await currentVisit(p),/#erp-feature-approval-wait$/);
}

async function scopedDeepLink(p) {
  // A task URL with its own parameters is not the regular indexed page.
  await start(p,'/erp/approval.html?fixtureContext=kept'); await onTask(p,'approval');
  await frame(p).locator('#tab3').click(); await selected(p,'tab3');
  assert.equal(await currentVisit(p),'/erp/approval.html?fixtureContext=kept');
}
async function bootstrapTabs(p) {
  await start(p,'/erp/accounting.html'); await onTask(p,'accounting');
  const historyBefore=(await driver(p)).history;
  await frame(p).locator('#accTab [data-bs-target="#tabHistory"]').click();
  await frame(p).locator('#tabHistory.active').waitFor({timeout:6500});
  assert.equal(await currentVisit(p),'/erp/accounting.html#erp-feature-accounting-journal');
  assert.equal((await driver(p)).history,historyBefore);
}
async function unauthorizedTab(p,width) {
  await start(p); await onTask(p,'approval');
  assert.deepEqual(await findTab(p,width,'결재할 문서',false),[]);
  await p.locator('#erpFeatureSearch input').press('Escape');
  await selected(p,'tab1');
  assert.equal(await currentVisit(p),'/erp/approval.html');
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for(const width of [1280,390]){
      for(const test of [historyWithDraft,samePageSubmenu,lateSearch,scopedDeepLink,bootstrapTabs]){
        await isolated(browser,width,p=>test(p,width));
        console.log('PASS',width,test.name);
      }
      await isolated(browser,width,p=>unauthorizedTab(p,width),{permissions:['approval.view','approval.submit']});
      console.log('PASS',width,'unauthorizedTab');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
