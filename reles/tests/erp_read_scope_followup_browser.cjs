'use strict';
// Exact ERP shell/pages and pinned local assets. All database/Edge calls stay in the synthetic SDK.
const assert = require('node:assert/strict');
const {chromium, setup, origin, events, withheld, wait, hold, release, count, shown, absent, status} = require('./erp_load_recovery_browser.cjs');
const nav = (page, path) => page.goto(origin+'/erp/'+path,{waitUntil:'domcontentloaded',timeout:10000});
const doc=(id,title)=>({id,coop_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title,doc_type:'일반품의',status:'완료',drafter_id:'001',content:'가상 문서 본문',file_links:[],approval_line:[]});

async function checkIncome(browser,width){
    const f=await setup(browser,width,{events}), p=f.page;
    const key='festival_event_records:income', select=p.locator('#saleEvent');
    const pickerReady=()=>p.waitForFunction(()=>!document.getElementById('saleEvent').disabled);
    const list=p.locator('#festivalIncomeRoot .income-list');
    const incomeStatus='#festivalIncomeRoot [role=status]';
    const retry=p.locator('#festivalIncomeRoot').getByRole('button',{name:'새로고침',exact:true});
    const result=(id,name)=>({items:[{id,version:1,payer_name:name,expected_amount:42000,received_amount:0,outstanding_amount:42000}],total:1,summary:{outstanding_amount:42000,plan_count:1}});
    const newForm=p.locator('#festivalIncomeRoot details.sub-panel');
    const payer=newForm.locator('[name=payer_name]');
    try{
        await p.clock.install();await nav(p,'festival_receipts_fixture.html');
        await select.locator('option[value=event-a]').waitFor({state:'attached'});
        await hold(p,key);await select.selectOption('event-a');await wait(p,key);
        await release(p,key,result('a','A 가상 재료비'));
        await status(p,'#festivalIncomeRoot .income-list','A 가상 재료비');await pickerReady();
        if(!await payer.isVisible()) await newForm.locator('summary').click();
        await payer.fill('A의 작성 중인 등록');
        await hold(p,key);await select.selectOption('event-b');await wait(p,key);await pickerReady();
        assert.match(await p.locator('#selectedEventTitle').textContent(),/합성 축제 B/);
        assert.equal(await list.locator('.income-item').count(),0);
        assert.equal(await list.getByRole('button',{name:'입금 확인',exact:true}).count(),0);
        await p.clock.fastForward(8200);
        await status(p,incomeStatus,'조회가 지연');
        assert.equal(await p.evaluate(k=>fixture.aborted(k),key),true);
        await release(p,key,result('late','시간 초과 뒤 응답'));
        assert.equal(await list.locator('.income-item').count(),0);

        await hold(p,key);await retry.click();await wait(p,key);
        await release(p,key,null,withheld);await status(p,incomeStatus,'재료비를 불러오지 못했습니다.');
        assert.equal(await list.locator('.income-item').count(),0);
        await hold(p,key);await retry.click();await wait(p,key);
        assert.equal(await p.evaluate(k=>fixture.requests.filter(v=>v.key===k).at(-1).args.p_data.event_id,key),'event-b');
        await release(p,key,result('b','B 가상 재료비'));await status(p,'#festivalIncomeRoot .income-list','B 가상 재료비');
        assert.equal(await list.getByRole('button',{name:'입금 확인',exact:true}).isEnabled(),true);

        // Two festival reads may overlap; the superseded B answer cannot re-enter A.
        await hold(p,key);await retry.click();await wait(p,key);
        await select.selectOption('event-a');await pickerReady();
        assert.equal(await payer.inputValue(),'A의 작성 중인 등록');
        await release(p,key,result('b','폐기할 B 내역'));
        await p.waitForFunction(()=>!document.querySelector('#festivalIncomeRoot .income-list').hasAttribute('aria-busy'));
        assert.doesNotMatch(await list.textContent(),/폐기할 B 내역/);

        await hold(p,key);await retry.click();await wait(p,key);
        await p.evaluate(()=>fixture.scope());
        await release(p,key,result('lost','전환 전 계정 자료'));
        await absent(p,'#adminPanel');
        assert.equal(await list.locator('.income-item').count(),0);
        await f.end();
    }finally{await f.context.close();}
}

const contractKey='erp_service_contract:get';
const contract={id:'synthetic-contract',state:'review',revision:1,digest:'fixture-digest',terms:{client:{name:'가상 계약 상대'}},approval_text:'가상 계약 최종본'};
async function checkContract(browser,width){
    const f=await setup(browser,width,{hold:[contractKey]}), p=f.page;
    const title=p.locator('#proposalSubject'), retry=p.locator('#serviceContractApprovalStatus').getByRole('button');
    try{
        await nav(p,'approval_fixture.html?tab=draft&service_contract=synthetic-contract');
        await wait(p,contractKey);await shown(p,'#proposalSubject');
        await title.fill('유지할 가상 초안 제목');
        const visual=p.locator('#appDescVisual');
        const editor=await visual.isVisible()?visual:p.locator('#appDesc');
        await editor.fill('유지할 가상 초안 본문');
        await release(p,contractKey,contract);
        await status(p,'#serviceContractApprovalStatus','작성 중인 결재는 그대로 두었습니다');
        await retry.click();
        assert.equal(await count(p,contractKey),1);
        assert.equal(await title.inputValue(),'유지할 가상 초안 제목');
        assert.match(await p.evaluate(()=>getApprovalEditorContent()),/유지할 가상 초안 본문/);
        await absent(p,'#serviceContractApprovalLink');
        assert.equal(await p.evaluate(()=>ServiceContractApproval.snapshot()),null);
        await f.end();
    }finally{await f.context.close();}

    const g=await setup(browser,width,{hold:[contractKey]}), q=g.page;
    try{
        await q.clock.install();await nav(q,'approval_fixture.html?tab=draft&service_contract=synthetic-contract');
        await wait(q,contractKey);await q.clock.fastForward(8200);
        await status(q,'#serviceContractApprovalStatus','조회가 지연');
        assert.equal(await q.evaluate(k=>fixture.aborted(k),contractKey),true);
        await release(q,contractKey,contract);await absent(q,'#serviceContractApprovalLink');
        const retry=q.locator('#serviceContractApprovalStatus').getByRole('button');
        await hold(q,contractKey);await retry.click();await wait(q,contractKey);
        await release(q,contractKey,null,withheld);await status(q,'#serviceContractApprovalStatus','계약 최종본을 불러오지 못했습니다');
        await hold(q,contractKey);await retry.click();await wait(q,contractKey);
        await release(q,contractKey,contract);await shown(q,'#serviceContractApprovalLink');
        assert.match(await q.locator('#proposalSubject').inputValue(),/가상 계약 상대/);
        assert.equal((await q.evaluate(()=>ServiceContractApproval.snapshot())).id,contract.id);
        await g.end();
    }finally{await g.context.close();}

    const h=await setup(browser,width,{hold:[contractKey]}), s=h.page;
    try{
        await nav(s,'approval_fixture.html?tab=draft&service_contract=synthetic-contract');await wait(s,contractKey);
        await s.locator('#tab4').click();
        assert.equal(await s.evaluate(k=>fixture.aborted(k),contractKey),true);
        await release(s,contractKey,contract);
        await s.locator('#tab1').click();await status(s,'#serviceContractApprovalStatus','조회가 중단');
        assert.equal(await s.evaluate(()=>ServiceContractApproval.snapshot()),null);
        assert.equal(await count(s,contractKey),1);
        await h.end();
    }finally{await h.context.close();}
}

async function checkAccounting(browser,width){
    const f=await setup(browser,width,{workspace:true}), p=f.page;
    const key='get_accounting_dashboard_summary', access='get_my_erp_runtime';
    const frame=(leaf)=>p.frames().find(x=>new URL(x.url(),origin).pathname==='/erp/'+leaf);
    const current=(leaf)=>p.waitForFunction(name=>{
        const fr=document.querySelector('#erpWorkspaceFrame');
        return !fr?.hidden&&fr?.contentWindow?.location.pathname==='/erp/'+name&&fr.contentWindow.ErpWorkspaceTask?.ready===true;
    },leaf,{timeout:7000});
    const navigate=(leaf)=>p.evaluate(name=>window.ErpWorkspaceShell.navigate('/erp/'+name+'.html'),leaf);
    try{
        await nav(p,'workspace.html?view=%2Ferp%2Faccounting.html');await current('accounting');
        const accounting=frame('accounting');await status(accounting,'#valRev','300');
        const runtime=await p.evaluate(()=>fixture.runtime);
        assert.equal(await accounting.evaluate(({runtime})=>ErpWorkspaceTask.authorizeAccess({runtime,actorId:'wrong-fixture-actor'}),{runtime}),false);
        const bankCount=await count(accounting,key);
        await navigate('approval');await current('approval');const approval=frame('approval');
        await hold(p,access);await hold(accounting,key);
        await navigate('accounting');await wait(p,access);
        assert.equal(await p.locator('#erpWorkspaceFrame').evaluate(fr=>fr.hidden),true);
        assert.equal(await count(accounting,key),bankCount);
        await release(p,access,runtime);
        await wait(accounting,key);await current('accounting');
        await shown(accounting,'#inputDesc');await absent(p,'#erpWorkspaceStatus');
        await status(accounting,'#valOtherRev','조회 중');
        await release(accounting,key,null,withheld);await shown(accounting,'#accountingDashboardRetry');
        await absent(p,'#erpWorkspaceError');
        await accounting.locator('#accountingDashboardRetry').click();
        await status(accounting,'#valOtherRev','1,000');

        await accounting.locator('#inputDesc').fill('회계 가상 초안 보존');
        const refreshed=await count(accounting,key);
        await navigate('approval');await current('approval');await navigate('accounting');await current('accounting');
        assert.equal(await accounting.locator('#inputDesc').inputValue(),'회계 가상 초안 보존');
        assert.equal(await count(accounting,key),refreshed,'dirty retained composer was not refreshed');

        await navigate('approval');await current('approval');
        const detailKey='approval:detail:176';
        await hold(approval,detailKey);await approval.evaluate(()=>{void openRelView(176);});await wait(approval,detailKey);
        await navigate('accounting');await current('accounting');
        await approval.waitForFunction(k=>fixture.aborted(k),detailKey);
        await release(approval,detailKey,doc(176,'메뉴를 떠난 뒤 도착한 문서'));
        await navigate('approval');await current('approval');
        await status(approval,'#relViewContent','조회가 중단');
        await hold(approval,detailKey);await approval.locator('#approvalDocumentReadRetry').click();await wait(approval,detailKey);
        await release(approval,detailKey,doc(176,'재진입 후 확인한 문서'));
        await status(approval,'#relViewContent','재진입 후 확인한 문서');
        assert.deepEqual(await accounting.evaluate(()=>fixture.writes),[]);
        assert.deepEqual(await approval.evaluate(()=>fixture.writes),[]);
        await f.end();
    }finally{await f.context.close();}
}

async function checkDetail(browser,width){
    const key=id=>'approval:detail:'+id, id=173;
    const f=await setup(browser,width,{hold:[key(id)]}), p=f.page;
    const close=async()=>{await p.locator('#relViewModal .btn-close').click();await absent(p,'#relViewModal');};
    try{
        await p.clock.install();await nav(p,'approval_fixture.html?doc=173');await wait(p,key(id));
        await shown(p,'#relViewModal');await status(p,'#relViewContent','문서를 불러오는 중입니다.');
        await p.clock.fastForward(8200);await status(p,'#relViewContent','조회가 지연');
        assert.equal(await p.evaluate(k=>fixture.aborted(k),key(id)),true);
        await release(p,key(id),doc(id,'폐기할 시간 초과 응답'));
        assert.doesNotMatch(await p.locator('#relViewContent').textContent(),/폐기할/);
        const retry=p.locator('#approvalDocumentReadRetry');
        await hold(p,key(id));await retry.click();await wait(p,key(id));await release(p,key(id),null,withheld);
        await status(p,'#relViewContent','문서를 불러오지 못했습니다.');
        await hold(p,key(id));await retry.click();await wait(p,key(id));
        await release(p,key(id),doc(id,'재시도로 조회된 가상 문서'));
        await status(p,'#relViewContent','재시도로 조회된 가상 문서');await absent(p,'#approvalDocumentReadRetry');
        await close();

        // Only the current detail visit can display an answer or leave actions behind.
        await hold(p,key(174));await p.evaluate(()=>{void openRelView(174);});await wait(p,key(174));
        await p.clock.fastForward(350);await close();
        assert.equal(await p.evaluate(k=>fixture.aborted(k),key(174)),true);
        await hold(p,key(175));await p.evaluate(()=>{void openRelView(175);});await wait(p,key(175));
        await release(p,key(174),doc(174,'옛 모달의 늦은 응답'));
        await release(p,key(175),doc(175,'현재 가상 문서'));
        await status(p,'#relViewContent','현재 가상 문서');
        assert.doesNotMatch(await p.locator('#relViewContent').textContent(),/옛 모달/);
        await f.end();
    }finally{await f.context.close();}
}

(async()=>{
    const browser=await chromium.launch({channel:'chrome',headless:true});
    try{
        const cases={income:checkIncome,contract:checkContract,accounting:checkAccounting,detail:checkDetail};
        for(const width of [1280,390]){
            for(const [name,run] of Object.entries(cases)){
                if(process.env.ERP_FOLLOWUP_CASE&&process.env.ERP_FOLLOWUP_CASE!==name)continue;
                try{await run(browser,width);console.log(`PASS ${width}px ${name}: scoped delay, failure and safe recovery`);}
                catch(error){console.error(`FAIL ${width}px ${name}`,error);process.exitCode=1;}
            }
        }
    }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
