const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const pdfPath=process.env.OFFICIAL_TEST_PDF;
assert.ok(pdfPath?.startsWith('/private/tmp/member-official-pdf.'));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url()==='https://fixture.invalid/'?r.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>[hidden]{display:none!important}canvas{width:100%}dialog{box-sizing:border-box}iframe{max-width:100%}</style>
    <section id="positions"></section><section id="certs"></section></body>`}):r.abort());
  await page.goto('https://fixture.invalid/');
  await page.addScriptTag({path:'shared/member_official_portal_v1.js'});
  await page.addScriptTag({path:'erp/official_resign_admin_v1.js'});
  await page.evaluate(pdf=>{
   window.calls=[];window.CoopDialog={confirm:async()=>true};window.ctx={actor:'test',member:'self',coop:'fixture',key:'one',allowed:true};
   const current={id:'101',role:'이사장',registered:true,status:'active',term_start:'2020-01-01',term_end:'2030-01-01',appointment:true};
   const delegate={id:'102',role:'대의원',registered:false,status:'active',term_start:'2020-01-01',term_end:'2030-01-01',appointment:true};
   const pending={id:'103',role:'감사',registered:true,status:'resignation_pending',effective_on:'2026-09-01'};
   const reqId='11111111-1111-1111-1111-111111111111';
   window.positions=[current,delegate,pending];window.pdf=()=>new Blob([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],{type:'application/pdf'});
   const read=async(name,a)=>{
    calls.push({name,a});
    if(name==='member_get_official_document_payload')return {office:a.p_official,boundary:{active_count:3,min_count:3},signature_available:true};
    if(name==='member_official_dividend_available')return true;
    if(name==='member_list_my_official_positions')return positions;
    if(name==='member_withdraw_official_resignation'){delete current.request;return true;}
    if(name==='member_official_resignation_document')return 'fake';
   };
   window.ui=MemberOfficialPortal.attach({positions:document.getElementById('positions'),certificates:document.getElementById('certs'),
    getContext:()=>ctx,read,invoke:async data=>{
     calls.push({name:'doc',data});if(data.kind!=='submit')return window.pdf();
     current.request={id:reqId,date:data.date,scope:data.scope};return {id:data.id};
    },file:async()=>window.pdf(),changed:()=>{}});
   ui.activate(ctx,window.positions,'official');
   window.erp=OfficialResignAdmin.attach({getContext:()=>ctx,
    rpc:async(name,a)=>{
     calls.push({name,a});
     if(name==='erp_list_official_resignation_requests')return [{id:reqId,name:'가상 이사장',role:'이사장',scope:'chair_only',registered:true,document:'fake',requested_on:'2026-01-01',boundary:{min_count:3,active_count:3}}];
     if(name==='erp_process_official_resignation_request')return {status:'linked_registry'};
    },file:async()=>window.pdf()});
  },fs.readFileSync(pdfPath).toString('base64'));
  const heading=page.getByText('내 직책',{exact:true});await heading.waitFor();
  assert.equal(await page.getByRole('button',{name:'사임 신청',exact:true}).count(),2);
  assert.equal(await page.getByText('사임 등기 진행 중').count(),1);
  assert.equal(await page.getByText(/정관 제/).count(),0);
  assert.equal(await page.getByRole('button',{name:'미리보기',exact:true}).count(),0);
  await page.getByText('이사장',{exact:true}).locator('xpath=ancestor::article').getByRole('button',{name:'사임 신청'}).click();
  await page.getByText('직무대행 확인 필요').waitFor();
  await page.getByText('이사장직만 사임 (이사 유지)',{exact:true}).click();
  assert.equal(await page.getByText(/현재 재임/).isVisible(),false);
  await page.getByText('이사장 · 이사직 모두 사임',{exact:true}).click();
  await page.getByText(/후임 선임 시까지/).waitFor();
  await page.getByText('이사장직만 사임 (이사 유지)',{exact:true}).click();
  await page.getByRole('button',{name:'사임서 접수',exact:true}).click();
  await page.getByText('서명을 입력해 주세요.').waitFor();
  const canvas=page.locator('canvas'), b=await canvas.boundingBox();
  await page.mouse.move(b.x+18,b.y+56);await page.mouse.down();await page.mouse.move(b.x+144,b.y+40,{steps:7});await page.mouse.up();
  await page.getByRole('button',{name:'미리보기',exact:true}).click();await page.getByTitle('이사장 사임서',{exact:true}).waitFor();
  await page.getByRole('button',{name:'닫기',exact:true}).click();
  await page.getByRole('button',{name:'사임서 접수',exact:true}).click();
  await page.getByText(/사임 접수 대기/).waitFor();
  const log=await page.evaluate(()=>calls.filter(x=>x.name==='doc').map(x=>({kind:x.data.kind,scope:x.data.scope,ink:!!x.data.signature})));
  assert.deepEqual(log,[{kind:'resign',scope:'chair_only',ink:true},{kind:'submit',scope:'chair_only',ink:true}]);
  await page.getByRole('button',{name:'접수 철회',exact:true}).click();
  await page.getByText(/사임 접수 대기/).waitFor({state:'detached'});
  await page.evaluate(()=>ui.activate(ctx,window.positions,'cert'));
  await page.getByText('배당금 지급 확인서',{exact:true}).waitFor();
  assert.equal(await page.getByText('감사 위촉장',{exact:true}).count(),0);
  await page.evaluate(()=>{ctx=null;ui.clear();});
  assert.equal(await page.getByText('배당금 지급 확인서',{exact:true}).count(),0);
  await page.evaluate(()=>{ctx={key:'admin',coop:'fixture',allowed:true};void erp.queue();});
  await page.getByText('이사장직만 사임(이사 유지)',{exact:true}).waitFor();
  await page.getByRole('button',{name:'사임 등기 절차로 연결',exact:true}).click();
  await page.getByText('이사장 자격만 중지하며 이사 자격은 유지합니다.').waitFor();
  await page.getByRole('button',{name:'사임 등기 절차로 연결',exact:true}).click();
  await page.getByRole('link',{name:'등기·변경신고 열기'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS Chrome '+width+': official list, chair scope, e-signature, preview, submit/withdraw, certificates, ERP handoff and no overflow');
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
