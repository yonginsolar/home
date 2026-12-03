const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { chromium } = require(process.env.COOPCO_PLAYWRIGHT || 'playwright');
const read = file => readFileSync(file, 'utf8');
const workspace = read('minutes/meeting_workspace.html');
const formModule = read('minutes/meeting_workspace_flow_v19.js');
const rail = read('shared/meeting_flow_v12.js');
const from = (name, next) => {
  const start = formModule.indexOf(name), stop = formModule.indexOf(next, start);
  assert.ok(start >= 0 && stop > start, name);
  return formModule.slice(start, stop);
};
for (const file of ['minutes/meeting_workspace.html', 'erp/workspace.html']) {
  for (const [, name, dig] of read(file).matchAll(/src="[^"]*\/(meeting_(?:workspace_flow_v19|flow_v12)\.js)(?:\?[^"]*)?" integrity="sha384-([^"]+)"/g)) {
    const source = name.includes('workspace') ? formModule : rail;
    assert.equal(createHash('sha384').update(source).digest('base64'), dig);
  }
}
const formScripts = [
  from('function collectPackageDraftPayload()', '\nfunction syncWorkingStateFromForms'),
  from('function validateSchedule()', '\nasync function saveInfo'),
  from('async function openAssemblyNoticeFromAgendas()', '\nasync function completeMeetingMaterials')
].join('\n');

(async () => {
  const browser = await chromium.launch({ channel:'chrome', headless:true });
  try {
    for (const width of [1280,390]) {
      const c = await browser.newContext({ viewport:{width,height:900} });
      await c.route('**/*', r => r.fulfill({ status:200, contentType:'text/html',
        body:workspace.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'')
      }));
      const p = await c.newPage();
      const errors = [];
      p.on('pageerror', error => errors.push(error.message));
      await p.goto('https://www.yonginsolar.kr/minutes/meeting_workspace.html?assemblyFlow=11111111-1111-4111-8111-111111111111&stage=agenda');
      await p.addScriptTag({ content:rail });
      await p.addScriptTag({ content:`
        (() => {
          const $=id=>document.getElementById(id);
          const route=window.ErpBoardFlow.parse(location.href);
          const coop='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
          const status={id:route.id,coopId:coop,date:'2026-12-09',start:'10:00',location:'가상 회의실',agendaReady:true};
          const example='<section class="meeting-chapter chapter-bill"><h2>가상 안건</h2></section>';
          const state={current:{id:route.id,title:'가상 회의',notice_date:'2023-01-01'},runtime:{coop_id:coop},agendaDirty:true,infoDirty:true};
          const calls=[];
          const guidedRoute=()=>route, pdfActionOwner=()=>({coopId:coop,packageId:route.id}), pdfActionStillCurrent=()=>true;
          const supabase={rpc:async()=>({data:status})};
          const collectAssemblyBookletData=()=>({}), defaultFiscalYear=()=>2026;
          const collectAgendasFromDom=()=>[{title:'가상 안건'}], buildAssemblyMaterials=()=>example;
          const saveInfo=async()=>calls.push({basics:collectPackagePayload()}), saveAgendas=async()=>calls.push('agendas');
          const MeetingPackageService={getPackageSections:async()=>({data:{documents:[{document_type:'MATERIALS',content_html:example}]}})};
          const openGuidedStage=(id,stage,kind)=>calls.push({id,stage,kind});
          ${formScripts}
          window.testMeeting={collectPackagePayload,openAssemblyNoticeFromAgendas,calls,status};
        })();` });
      const result = await p.evaluate(async () => {
        const $=id=>document.getElementById(id);
        const t=window.testMeeting,f=window.ErpBoardFlow;
        $('meetingType').value='BOARD';$('meetingTitle').value='새 이사회';$('meetingDate').value='2026-12-09';
        $('meetingLocation').value='가상 회의실';$('startTime').value='10:00';$('endTime').value='11:00';
        const board=t.collectPackagePayload();
        $('endTime').value='09:00';
        let bad='';try{t.collectPackagePayload();}catch(e){bad=e.message;}
        $('endTime').value='11:00';$('meetingType').value='GENERAL_ASSEMBLY';
        const next=f.nextStage(t.status,'GENERAL_ASSEMBLY');
        const unposted=f.nextStage({...t.status,materialsSaved:true,approvalStatus:'완료'},'GENERAL_ASSEMBLY');
        await t.openAssemblyNoticeFromAgendas();
        return {board,bad,next,unposted,calls:t.calls,hasNotice:!!$('noticeDate'),hasMeeting:!!$('meetingDate'),
          overflow:document.documentElement.scrollWidth>innerWidth};
      });
      assert.equal(result.hasNotice,false);
      assert.equal(result.hasMeeting,true);
      assert.equal('notice_date' in result.board,false);
      assert.equal(result.bad,'종료 시각은 시작 시각보다 늦어야 합니다.');
      assert.equal(result.next,'approval');
      assert.equal(result.unposted,'notice');
      assert.equal('notice_date' in result.calls[0].basics,false);
      assert.equal(result.calls[1],'agendas');
      assert.equal(result.calls[2].stage,'approval');
      assert.equal(result.overflow,false);
      assert.deepEqual(errors,[]);
      console.log('PASS Chrome',width,'no notice input / payload, preparation → agenda → approval, stage and layout');
      await c.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
