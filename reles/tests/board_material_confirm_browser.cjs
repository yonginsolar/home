const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const html=fs.readFileSync('erp/approval.html','utf8');
const piece=(a,b)=>{
  const start=html.indexOf(a), end=html.indexOf(b,start+1);
  assert.ok(start>=0&&end>start,a);
  return html.slice(start,end);
};
const productionFunctions=[
  piece('function approvalMeetingSubmitMode(', 'function renderApprovalSubmitPreviewActions('),
  piece('async function confirmApprovalMeetingNoticeSubmission(', 'function restoreApprovalSubmitConfirmFocus(')
].join('\n');
assert.ok(html.includes("confirmMaterials:!!confirmMaterialsRevision"));
assert.ok(html.includes('confirm_board_materials_revision:confirmMaterialsRevision'));
assert.ok(html.indexOf('confirmApprovalMeetingNoticeSubmission(submissionReview,meetingNoticeSubmissionLink') <
  html.indexOf('await prepareApprovalSubmitAttachments(\'\',{current'));
const markup=`
<form id="draftForm"><button id="btnSubmit" type="submit">상신하기</button><button id="btnSubmitPreview" type="button">상신 미리보기</button></form>
<button id="btnSubmitFromPreview" type="button">상신하기</button><span id="relViewActionHint"></span>
<dialog><p id="question"></p><button id="dialog-cancel">취소</button><button id="dialog-ok"></button></dialog>`;
const bridge=`
const $=id=>document.getElementById(id);
const fixture={stage:'confirmable',kind:'BOARD',id:'meeting-A',linkId:'meeting-A',matchingCoop:true,revision:true,
  pending:false,permission:true,current:true,reads:true,attempted:0,category:'공문',demo:false};
let approvalMeetingNoticeLink,approvalSubmitAttempt=null,approvalSubmitPreviewState=null,ordinaryApprovalResultBusy=false;
const getCurrentDraftMainType=()=>fixture.category;
const getMeetingApprovalRoute=()=>fixture.kind?{id:fixture.id,kind:fixture.kind}:null;
const getApprovalScopedCoopId=()=>'fixture-coop';
const syncRecentApprovalLine=()=>{};
const getApprovalAnnualSubmitBlock=()=>'';
const getApprovalFormReadSubmitBlock=()=>fixture.reads?'':'검증 필요';
const getApprovalDraftAttachmentRemoval=()=>false;
const peekOrdinaryApprovalSubmission=()=>fixture.pending;
const canPerform=()=>fixture.permission;
const isApprovalSubmitSnapshotCurrent=()=>fixture.current&&fixture.permission;
const showAlert=message=>{fixture.error=message;};
const d=document.querySelector('dialog');
window.CoopDialog={confirm(message,opts){
  $('question').textContent=message;$('dialog-ok').textContent=opts.confirmText;d.showModal();
  return new Promise(resolve=>{
    const finish=ok=>{d.close();resolve(ok);};
    $('dialog-ok').onclick=()=>finish(true);$('dialog-cancel').onclick=()=>finish(false);
  });
}};
${productionFunctions}
window.changeFixture=(props)=>{
  Object.assign(fixture,props);document.body.dataset.boardApproval=fixture.stage;
  approvalMeetingNoticeLink={packageId:fixture.linkId,kind:fixture.kind,coopId:fixture.matchingCoop?'fixture-coop':'other',
      materialsRevision:fixture.revision?'a'.repeat(32):null};
  approvalSubmitPreviewState={ready:true,snapshot:{}};
  window.ExpoRuntimeBridge=fixture.demo?{}:undefined;
  syncApprovalSubmitControls();return approvalMeetingSubmitMode();
};
async function submit(event){
  event.preventDefault();
  const mode=approvalMeetingSubmitMode();
  if(mode==='blocked')return;
  // Observe the decision boundary only: no network or mutation.
  if(await confirmApprovalMeetingNoticeSubmission({},approvalMeetingNoticeLink,{confirmMaterials:mode==='confirm'}))fixture.attempted++;
}
$('draftForm').onsubmit=submit;$('btnSubmitFromPreview').onclick=submit;
window.fixture=fixture;
changeFixture({});
`;
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [1280,390]){
      const p=await browser.newPage({viewport:{width,height:850}});
      const errors=[];p.on('pageerror',e=>errors.push(e.message));
      await p.setContent(markup);await p.addScriptTag({content:bridge});
      const submitter=p.locator('#btnSubmit'),dialog=p.locator('dialog');
      assert.equal(await submitter.isEnabled(),true);
      await submitter.click();
      assert.match(await dialog.innerText(),/회의자료를 먼저 확정해야 합니다\./);
      assert.equal(await p.locator('#dialog-ok').innerText(),'확정 후 상신');
      await p.locator('#dialog-cancel').click();
      assert.equal(await p.evaluate(()=>fixture.attempted),0);
      await p.locator('#btnSubmitFromPreview').click();await p.locator('#dialog-ok').click();
      assert.equal(await p.evaluate(()=>fixture.attempted),1);
      await submitter.click();await p.evaluate(()=>{fixture.current=false;});
      await p.locator('#dialog-ok').click();
      assert.equal(await p.evaluate(()=>fixture.attempted),1);
      assert.match(await p.evaluate(()=>fixture.error),/입력이나 로그인 정보가 바뀌었습니다/);
      for(const props of [{pending:true},{permission:false},{matchingCoop:false},{linkId:'B'},{revision:false},
        {kind:'GENERAL_ASSEMBLY'},{stage:'waiting'},{demo:true},{reads:false}]){
        await p.evaluate(props=>changeFixture({stage:'confirmable',kind:'BOARD',id:'meeting-A',linkId:'meeting-A',
            matchingCoop:true,revision:true,pending:false,permission:true,reads:true,current:true,demo:false,...props}),props);
        assert.equal(await submitter.isDisabled(),true,JSON.stringify(props));
      }
      await p.evaluate(()=>changeFixture({stage:'ready',kind:'GENERAL_ASSEMBLY',reads:true,revision:false}));
      await submitter.click();
      assert.equal(await p.locator('#dialog-ok').innerText(),'상신하기');
      await p.locator('#dialog-cancel').click();
      assert.deepEqual(errors,[]);
      console.log('PASS Chrome',width,'single confirmation, cancel, preview, ownership, permission, pending and assembly control');
      await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
