const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const xlsx=require('../../shared/vendor/xlsx-0.20.3.full.min.js');
const admin='https://erp.yonginsolar.kr',hub='https://coopco.kr';
const backend='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
const A='a0000000-0000-0000-0000-000000000000';
const B='b0000000-0000-0000-0000-000000000000';
const ID='dd000000-0000-0000-0000-000000000000';
const ASSET='coopco-promo/'+A+'/ee000000-0000-0000-0000-000000000000.png';
const file=p=>fs.readFileSync(p);
const sdk=String.raw`
globalThis.supabase={createClient(){
  const client={storage:{from:()=>({})},functions:{invoke:async(n,o)=>{
    const response=await fetch('/mock/'+n,{method:'POST',body:o.body});const payload=await response.json();
    return response.ok?{data:payload,error:null}:{data:null,error:payload};
  }},rpc:async(name,args)=>{
    const response=await fetch('/mock/'+name,{method:'POST',body:JSON.stringify(args||{})});
    const payload=await response.json();return response.ok?{data:payload,error:null}:{data:null,error:payload};
  },auth:{
    getSession:async()=>({data:{session:{access_token:'synthetic',user:{id:'test-user'}}}}),
    getUser:async()=>({data:{user:{id:'test-user'}}}),
    onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
  }};return client;
}};
`;
const markup=p=>file(p).toString().replace(/(src="[^"]*supabase-js[^"]*")[^>]*>/,'$1>');
const headers={'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self' "+backend};
let assertions=0;
function eq(a,b,label){assert.equal(a,b,label);assertions++;}
async function cases(browser,w){
  const c=await browser.newContext({viewport:{width:w,height:950},acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
  let root=true,opted=false,applied=false,joined=true,feePaid=false;
  let published=true,question='추가 응답',postSummary='가상 요약',feeHistory=[];
  let posted=[],metrics=[],uploadCount=0,fetchImages=0,allRequests=[];
  const post={id:ID,coop_id:A,category:'조합원 소식',sub_tag:'인터뷰',title:'가상 조합 인터뷰',summary:'가상 요약',
    display_name:'가상 조합 A',status_label:'게시 중',is_published:true,updated_at:new Date().toISOString(),view_count:0,click_count:0,
    cta_preset:'extra_capital',post_coop_portal_origin:'https://www.yonginsolar.kr',apply_enabled:true,apply_has_fee:true,apply_fee_amount:10000,
    apply_capacity:2,application_open:true,my_applicant_preview:{name:'가상 신청자',coop_name:'가상 조합 A',phone_masked:'***-****-0001'},
    cover_image_path:ASSET,body_blocks:[{type:'qa',q:'가상 질문',a:'가상 **답변**'},{type:'paragraph',text:'<em>문자 그대로</em>'}]};
  await c.route('**/*',async(route)=>{
    const req=route.request(), u=new URL(req.url()), p=u.pathname;
    const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',json:value});
    allRequests.push(p);
    if(u.origin===backend&&p==='/functions/v1/coopco-promo-image'){
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'authorization, apikey, x-erp-host, x-public-host'}});
      fetchImages++;return route.fulfill({contentType:'image/png',headers:{'access-control-allow-origin':'*','cache-control':'no-store'},body:file('coopco/icon-192.png')});
    }
    if(p.startsWith('/mock/')){
      if(p.endsWith('/checked-upload')){
        uploadCount++;
        assert.match(req.postDataBuffer().toString(),/coopco-promo\//);
        assert.match(req.postDataBuffer().toString(),/attachments/);
        return json({ok:true,data:{}});
      }
      const n=p.split('/').at(-1),args=req.postDataJSON();
      if(n==='coopco_promo_admin_context')return json({allowed:root!==null,platform:root,can_enqueue:root!==null,current_coop:A,
        coops:[{id:A,name:'가상 조합 A',events:[]}].concat(root?[{id:B,name:'가상 조합 B',events:[]}]:[])});
      if(n==='coopco_promo_admin_list_posts')return json([{...post,has_application_history:true,has_application_records:true}]);
      if(n==='coopco_promo_admin_save_post'){posted.push(args.p_payload);return json({...post,...args.p_payload});}
      if(n==='coopco_promo_admin_list_import_sources')return json([{source_kind:args.p_kind,source_ref_id:'1',coop_id:A,title:'가상 원본',summary:'가상 요약',body:'가상 본문'}]);
      if(n==='coopco_promo_admin_list_applications')return json([{id:ID,applicant_name:'가상 신청자',applicant_coop_name:'가상 조합 A',
        applicant_phone:'010-0000-0001',extra_answer:'=2+3',fee_paid:feePaid,created_at:new Date().toISOString(),status:'applied',fee_history:feeHistory}]);
      if(n==='coopco_promo_admin_set_fee_paid'){feePaid=args.p_paid;feeHistory=[{paid:feePaid,fee_amount:10000,changed_at:new Date().toISOString()}];return json(true);}
      if(n==='coopco_get_my_dashboard')return json([{coop_id:A,display_name:'가상 조합 A',portal_origin:'https://www.yonginsolar.kr',notices:[],schedule:[]}]);
      if(n==='coopco_discover_my_coops')return json([{coop_id:A,display_name:'가상 조합 A',consent_status:'active'}]);
      if(n==='coopco_set_promo_opt_in'){opted=args.p_opt_in;return json({opt_in:opted,consented_at:'2026-12-02'});}
      if(n==='coopco_get_promo_preference')return json({opt_in:opted,consented_at:'2026-12-02'});
      if(n==='coopco_list_promo_posts')return json({opt_in:opted,consented_at:'2026-12-02',
        items:opted&&published?[{...post,summary:postSummary,apply_extra_question:question,
          is_member_of_post_coop:joined,my_application:applied?{id:ID,applied:true,fee_paid:false}:null}]:[]});
      if(n==='coopco_submit_promo_application'){eq(args.p_info_consent,true,'explicit consent');applied=true;return json({applied});}
      if(n==='coopco_list_my_promo_applications')return json(applied?[{id:ID,title:post.title,fee_paid:false,created_at:'2026-12-02'}]:[]);
      if(n==='coopco_cancel_my_promo_application'){eq(args.p_application_id,ID,'cancel by own application ID');applied=false;return json(true);}
      if(n==='coopco_record_promo_metric'){metrics.push(args.p_metric);return json(true);}
      return json([]);
    }
    if(p.includes('supabase-js-'))return route.fulfill({contentType:'text/javascript',body:sdk});
    if(p==='/erp/coopco_promo_admin.html')return route.fulfill({contentType:'text/html',body:markup('erp/coopco_promo_admin.html')});
    if(p==='/'&&u.origin===hub)return route.fulfill({contentType:'text/html',body:markup('coopco/index.html'),headers});
    if(p==='/signup.html'||p==='/membermanage'||p==='/coopco-connect')return route.fulfill({contentType:'text/html',body:'<!doctype html><p>가상 목적지</p>'});
    if(p==='/coopco/sw.js')return route.fulfill({status:404,body:''});
    if(/\.(js|css|png|webmanifest)$/.test(p)&&fs.existsSync('.'+p))return route.fulfill({path:'.'+p});
    return route.fulfill({status:200,body:''});
  });
  const page=await c.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error'&&/Content.Security.Policy|valid digest|Uncaught/i.test(msg.text()))errors.push(msg.text());});
  page.on('dialog',d=>d.accept());
  for(const isPlatform of [false,true]){
    root=isPlatform;await page.goto(admin+'/erp/coopco_promo_admin.html');
    await page.getByRole('button',{name:'내리기',exact:true}).waitFor();
    eq(await page.locator('#pa-posts').getByRole('button',{name:'삭제',exact:true}).count(),0,'no delete for application history');
    await page.getByRole('button',{name:'＋ 새 글 작성'}).click();
    eq(await page.locator('input[name=is_pinned]').count(),isPlatform?1:0,'pin DOM');
    eq(await page.locator('select[name=sub_tag] option').count(),5,'four member story tags');
    await page.getByLabel('제목',{exact:true}).fill('가상 사진·회비');
    await page.getByLabel('요약',{exact:true}).fill('가상 요약');
    await page.getByRole('button',{name:'＋ Q&A (인터뷰)'}).click();
    await page.getByLabel('질문',{exact:true}).fill('가상 질문');
    await page.getByLabel('답변',{exact:true}).fill('가상 **답변**');
    eq(await page.locator('#pa-preview strong').last().textContent(),'답변','safe bold');
    await page.getByRole('button',{name:'＋ 구분선'}).click();
    await page.getByRole('button',{name:'위로 이동'}).last().click();
    eq(await page.locator('#pa-blocks .pa-block').first().locator('strong').textContent(),'구분선');
    await page.locator('#pa-blocks .pa-block').first().getByRole('button',{name:'삭제'}).click();
    await page.getByLabel('대표 이미지 선택').setInputFiles({name:'합성.png',mimeType:'image/png',buffer:file('coopco/icon-192.png')});
    await page.locator('#pa-preview').scrollIntoViewIfNeeded();
    await page.locator('#pa-preview img[src^="blob:"]').waitFor();
    await page.getByLabel('이 글에서 간편 신청 받기').check();
    await page.getByLabel('참가비 · 회비 있음').check();
    const amount=page.getByLabel('금액 (원)');
    if(isPlatform){await amount.fill('10000');}
    else{
      await page.evaluate(()=>navigator.clipboard.writeText('10,000'));
      await amount.focus();await page.keyboard.press(process.platform==='darwin'?'Meta+V':'Control+V');
    }
    eq(await amount.inputValue(),'10,000','commas');
    await page.getByRole('button',{name:'모바일 390px'}).click();
    eq(await page.locator('#pa-preview').evaluate(e=>Math.round(e.getBoundingClientRect().width)<=390),true);
    await page.getByRole('button',{name:'저장',exact:true}).click();
    await page.getByText('저장했습니다.',{exact:true}).waitFor();
    eq(posted.at(-1).apply_fee_amount,10000,'numeric save');
    await page.getByRole('button',{name:'신청자',exact:true}).click();
    await page.getByRole('button',{name:'납부 대기'}).click();
    await page.getByRole('button',{name:'납부 확인'}).waitFor();
    await page.getByText('납부 이력',{exact:true}).click();
    await page.getByText(/납부 확인 · 10,000원/).waitFor();
    const d=page.waitForEvent('download');
    await page.getByRole('button',{name:'엑셀 내려받기'}).click();
    const workbook=xlsx.read(file(await (await d).path()),{cellDates:true});
    const sheet=workbook.Sheets['신청자 명부'];
    eq(sheet.C2.v,'010-0000-0001','phone text preserved');
    eq(sheet.D2.v,'=2+3','text cell, not formula');eq(sheet.D2.f,undefined);
    eq(sheet.F2.t,'d','typed date');eq(await page.evaluate(()=>document.documentElement.scrollWidth),w);
    feePaid=false;
  }
  root=null;await page.goto(admin+'/erp/coopco_promo_admin.html');await page.getByText('이 업무에 접근할 권한이 없습니다.').waitFor();
  // Run the actual homepage permission block and notice editor handler with synthetic dependencies.
  const erpIndex=file('erp/index.html').toString();
  const home=erpIndex.slice(erpIndex.indexOf("    const promoEntry=document.getElementById("),erpIndex.indexOf("    const settingsEntries ="));
  await page.goto(admin+'/isolated-test');
  for(const [profile,permitted,platform,want] of [['legacy_full',true,false,true],['legacy_full',false,false,false],
    ['legacy_full',false,true,true],['site_member',true,false,false],['workforce_lite',true,false,false]]){
    await page.setContent('<button id="btnCoopcoPromo" class="hidden">통합 소식·모집 관리</button>');
    eq(await page.evaluate(async ({home,profile,permitted,platform})=>{
      const execute=new Function('runtime','hasPermission','platformCtx','currentAuthUser','isCurrentMenuCheck','retiredGraceAccess',
        'isSiteMemberProfile','_supabase','revealLandingMenuButton',home);
      execute({runtime_profile:profile,coop_id:'test-coop',is_active:true},()=>permitted,{is_platform_admin:platform},{id:'synthetic'},
        ()=>true,false,profile==='site_member',{rpc:async()=>({data:{allowed:true,current_coop:'test-coop',platform}})},b=>b.classList.remove('hidden'));
      await new Promise(resolve=>setTimeout(resolve,0));
      return !document.getElementById('btnCoopcoPromo').classList.contains('hidden');
    },{home,profile,permitted,platform}),want);
  }
  const adminMember=file('erp/admin_member_core_v1530_points_payout.js').toString();
  const functions=adminMember.slice(adminMember.indexOf('let noticeCoopcoOwner='),adminMember.indexOf('\n}',adminMember.indexOf('function checkNoticeCoopcoOption'))+2);
  const noticeSave=adminMember.slice(adminMember.indexOf('async function saveNotice()'),adminMember.indexOf('// [기능 4]'));
  await page.setContent(`<div id="noticeModal" class="show"></div><div id="notice-coopco-option" hidden><input type="checkbox" id="notice-coopco-send"></div>
    <input type="checkbox" id="notice-public"><select id="notice-status"><option value="published">게시</option><option value="draft">초안</option></select>
    <input id="notice-title" value="가상 공지"><input id="notice-id"><input id="notice-content" value="본문"><input id="notice-category">
    <input id="notice-doc-no"><input type="file" id="notice-file"><input id="notice-file-original" value="[]"><input id="notice-file-urls" value="[]">
    <input id="notice-file-names" value="[]"><input id="notice-file-removed" value="0">`);
  eq(await page.evaluate(async ({functions,noticeSave})=>{
    const execute=new Function(functions+noticeSave+`
      let g_adminMemberRuntime={coop_id:'test-coop'},g_noticeOpening=false,g_noticeSaving=false;
      let g_noticeRequest=null,g_noticeUploadedFiles=new Map(),g_current_notice_id=null;
      let gateAllowed=false,fail=false;const calls=[],messages=[];
      const _supabase={rpc:async(name,args)=>{calls.push(name);if(name==='coopco_promo_admin_context')return {data:{can_enqueue:gateAllowed,current_coop:'test-coop'}};
       if(name==='save_site_notice_secure')return {data:{id:1}};
       return {error:fail?new Error('isolated'):null};}};
      const g_noticeEditorBridge={getEditor:()=>null,syncToSource:()=>true},ensureNoticeRichEditor=()=>{},showLoading=()=>{},
       lockSiteMutationModal=()=>()=>{},safeParseArray=JSON.parse,sanitizeAboutHtml=x=>x,setNoticeFileState=()=>{},labelNoticeRichEditor=()=>{},
       closeSiteMutationModal=()=>document.getElementById('noticeModal').dispatchEvent(new Event('hide.bs.modal')),
       fetchNotices=()=>true,myAlert=msg=>messages.push(msg),CoopSafeLog={error:()=>{}};
      return (async()=>{const modal=document.getElementById('noticeModal'),off=document.getElementById('notice-coopco-option'),
        input=document.getElementById('notice-coopco-send'),pub=document.getElementById('notice-public'),s=document.getElementById('notice-status');
        const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
        checkNoticeCoopcoOption(modal);await tick();if(!off.hidden)return 'nonpartner visible';
        gateAllowed=true;checkNoticeCoopcoOption(modal);await tick();if(off.hidden||!input.disabled)return 'internal visible';
        pub.checked=true;pub.onchange();if(input.disabled)return 'public blocked';
        input.checked=true;s.value='draft';s.onchange();if(!input.disabled||input.checked)return 'draft not cleared';
        s.value='published';s.onchange();input.checked=true;fail=true;await saveNotice();
        const matched=calls.filter(x=>x==='save_site_notice_secure'||x==='coopco_promo_admin_enqueue_from_notice');
        if(matched.join(',')!=='save_site_notice_secure,coopco_promo_admin_enqueue_from_notice'||!messages.at(-1)?.includes('공지는 저장했습니다'))return 'save order or message';
        return 'PASS';})();`);
    return execute();
  },{functions,noticeSave}),'PASS','notice failure preserves original commit');
  await page.goto(hub+'/');await page.getByRole('button',{name:/통합 소식·모집/}).click();
  await page.getByRole('button',{name:'광고성 정보 수신에 동의하고 소식 보기'}).waitFor();
  eq(allRequests.filter(n=>n==='/coopco/coopco_promo.js').length,0,'not loaded before opt-in');
  await page.getByRole('button',{name:'광고성 정보 수신에 동의하고 소식 보기'}).click();
  await page.getByRole('heading',{name:post.title}).waitFor();
  await page.locator('.promo-card img[src^="blob:"]').waitFor();
  eq(new URL(await page.getByRole('link',{name:'추가출자 신청하기'}).getAttribute('href')).hash.includes('next=%2Fmembermanage%23extra-capital'),true);
  await page.getByRole('button',{name:'자세히 보기 · 신청'}).click();
  const detail=page.locator('dialog.cp-promo-dialog');
  eq(await detail.locator('strong').last().textContent(),'답변');eq(await detail.locator('em').count(),0,'HTML not interpreted');
  await detail.getByRole('textbox',{name:'추가 응답'}).fill('임시 입력 내용');
  await detail.getByRole('checkbox').check();
  postSummary='수정된 가상 요약';
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await detail.getByText(postSummary,{exact:true}).waitFor();
  eq(await detail.getByRole('textbox',{name:'추가 응답'}).inputValue(),'임시 입력 내용','draft survives recheck');
  eq(await detail.getByRole('checkbox').isChecked(),true,'same terms retain consent');
  question='변경된 질문';
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await detail.getByRole('textbox',{name:question}).waitFor();
  eq(await detail.getByRole('textbox',{name:question}).inputValue(),'','changed questions discard incompatible answer');
  eq(await detail.getByRole('checkbox').isChecked(),false,'changed question discards consent');
  await detail.getByRole('checkbox').check();
  await detail.getByRole('button',{name:'신청하기',exact:true}).click();
  await detail.getByText('신청 완료 · 납부 대기',{exact:true}).waitFor();
  await detail.getByRole('button',{name:'신청 취소',exact:true}).click();
  await detail.getByRole('button',{name:'신청하기',exact:true}).waitFor();
  await detail.getByRole('button',{name:'닫기',exact:true}).click();
  await page.getByRole('button',{name:'자세히 보기 · 신청'}).click();
  eq(metrics.filter(x=>x==='view').length,1,'one view in session');
  await detail.getByRole('checkbox').check();
  await detail.getByRole('button',{name:'신청하기',exact:true}).click();
  await detail.getByText('신청 완료 · 납부 대기',{exact:true}).waitFor();
  published=false;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await detail.waitFor({state:'hidden'});await page.getByText('게시된 소식이 없습니다.').waitFor();
  await page.getByRole('button',{name:'수신 동의 해제',exact:true}).click();
  await page.getByRole('button',{name:'내 신청',exact:true}).click();
  const mine=page.locator('#my-promo-applications');
  await mine.getByText(post.title,{exact:true}).waitFor();
  await mine.getByRole('button',{name:'신청 취소',exact:true}).click();
  await mine.getByText('신청 내역이 없습니다.',{exact:true}).waitFor();eq(applied,false);
  await mine.getByRole('button',{name:'닫기',exact:true}).click();published=true;
  await page.getByRole('button',{name:'광고성 정보 수신에 동의하고 소식 보기'}).click();
  await page.getByRole('button',{name:'자세히 보기 · 신청'}).click();
  await detail.getByRole('button',{name:'닫기',exact:true}).click();
  joined=false;await page.reload();await page.getByRole('button',{name:/통합 소식·모집/}).click();
  await page.getByRole('button',{name:'가상 조합 A 가입 후 추가출자'}).click();
  await page.waitForURL('**/signup.html');eq(metrics.filter(x=>x==='click').length,1);
  eq(uploadCount,2);assert(fetchImages>=3);eq(errors.join('\n'),'','JS / CSP / SRI errors');
  await c.close();console.log('PASS Chrome',w,'admin, photo, amounts, XLSX, application, CTA, opt-in');
}
for(const p of ['erp/coopco_promo_admin.html','coopco/index.html','coopco/connect.html','coopco/external_upload.html']){
  for(const m of file(p).toString().matchAll(/(?:href|src)="(\/[^"?]+)[^"]*" integrity="sha384-([^"]+)"/g))
    eq(crypto.createHash('sha384').update(file('.'+m[1])).digest('base64'),m[2],m[1]);
}
(async()=>{const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  try{for(const w of [1280,390])await cases(browser,w);console.log('assertions:',assertions);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
