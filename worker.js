const VERSION='20270102-1';
const SUN_IMAGE='/shared/sun_share.png';
const SUN_ICON='/shared/sun_favicon.svg?v=1.0.0';
const NOINDEX='noindex, nofollow, noarchive, nosnippet';
const PRIVATE_ROBOTS='User-agent: *\nDisallow: /\n';
const COOPCO_HOSTS=new Set(['coopco.kr','www.coopco.kr']);
const validPortal=s=>typeof s==='string'&&s.length<=261&&
  /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s)&&
  !['https://coopco.kr','https://www.coopco.kr','https://auth.coopco.kr'].includes(s);
async function coopcoPortals(){
  try{
    const r=await fetch(BRAND_API.replace('get_public_coop_branding','coopco_list_partner_coops'),{
      method:'POST',headers:{apikey:BRAND_KEY,'Content-Type':'application/json'},
      body:'{}',signal:AbortSignal.timeout(4000),redirect:'manual'});
    if(!r.ok)return null;
    const portals=await r.json();
    return Array.isArray(portals)?portals.map(p=>p?.portal_origin).filter(validPortal):null;
  }catch{return null;}
}
const COOPCO_CONNECT='/coopco-connect';
const COOPCO_SDK='/erp/assets/vendor/supabase-js-2.112.2.a57ec93710be.js';
const COOPCO_SDK_PIN=COOPCO_SDK+'?v=2.112.2';
const COOPCO_BOOT_ASSETS=new Set([
  '/shared/coopco_promo_blocks_v2.css?v=cf-6d0a0ebad343c05feabe5e5de343f607',
  '/shared/coopco_promo_blocks_v5.js?v=cf-9163646595e37a3f07ed159036e7c792',
  '/coopco/coopco_promo_v11.js?v=cf-5c0e9d3c9c943628f4a80d80f4ac9183',
  '/coopco/coopco_promo_v12.js?v=cf-4af9a45805aa5a545e4bdbf76683fa23',
  '/coopco/coopco_promo_v13.js?v=cf-5aa53ae96873174570eb541161199cd9',
  '/coopco/coopco_promo_v14.js?v=cf-7f5da6ed6e6aadc596f4b88eb323d0e4',
  '/coopco/coopco_promo_v10.js?v=cf-d2e4bac496fa5ffbd8f6c9f102280a52',
  '/coopco/coopco_promo_v9.js?v=cf-a5ee220787bac823fc6af729269e1d25',
  '/coopco/coopco_app_v41.js?v=cf-d51ed246b2c266217ad276c2c55f4dc1',
  '/coopco/coopco_app_v43.js?v=cf-4ec2cb27b4c98c76d82b21ac6521c5a5',
  '/coopco/coopco_app_v55.js?v=cf-22b2e4bbdd28707867517f4dd9db0de9',
  '/coopco/coopco_app_v56.js?v=cf-ce6db82bfda3cb04b9b527b50ebb3f1f',
  '/coopco/coopco_app_v61.js?v=cf-17f12e26265259689062c9b3eafa4788',
  '/coopco/coopco_app_v62.js?v=cf-c70b0f6edfe5a543a1e1fca65f0325ea',
  '/coopco/coopco_app_v63.js?v=cf-d2e3b5d0f7d41691385beae02dc013e3',
  '/coopco/coopco_app_v64.js?v=cf-8e66f8feb0cc99c9c69b0596a34403d1',
  '/coopco/coopco_app_v65.js?v=cf-b79cdf5fa84cb93b77d939fd83c6594c',
  '/coopco/coopco_app_v66.js?v=cf-e2f05e64e41c6498e05c29aa40a8bfc8',
  '/coopco/coopco_app_v67.js?v=cf-aced3ac2cd05be7d305e3bc755b8cbbc',
  '/coopco/coopco_app_v68.js?v=cf-24251bfaa8970400b704687441dc3b67',
  '/coopco/coopco_app_v69.js?v=cf-575c1d8d8fb068d3527e61df2d901ec3',
  '/coopco/coopco_app_v70.js?v=cf-2b066f702b4b4625ecfb1c4bfda75f62',
  '/coopco/coopco_app_v71.js?v=cf-acde1ad65b93e14a6f064819571771b7',
  '/coopco/coopco_app_v72.js?v=cf-c22d4afca167cf9bbf96a68ec70bcd1a',
  '/coopco/coopco_app_v73.js?v=cf-0734eb71262edb763b79a27fe0227684',
  '/coopco/coopco_app_v74.js?v=cf-ac46e2c7fadee2785b7a6bc21269648d',
  '/coopco/coopco_app_v75.js?v=cf-67a4755e421ab6b2993c5e9af477025b',
  '/coopco/coopco_app_v76.js?v=cf-b7b1713d3b3f0fd7a6813ea5972579dd',
  '/coopco/coopco_app_v60.js?v=cf-de21a25bc0e84145752f35c48ed879e7',
  '/coopco/coopco_app_v59.js?v=cf-3ff1995ab3f3d2051ea5a10dd353f42d',
  '/coopco/coopco_app_v58.js?v=cf-45d61a28bacbeac90ec648913994f850',
  '/coopco/coopco_app_v57.js?v=cf-ed322caad254bba73ed785cb74bf3750',
  '/coopco/coopco_app_v54.js?v=cf-8ced034fa107af6e90245f34ea07cea6',
  '/coopco/coopco_app_v53.js?v=cf-50aeb789f52b4ef8e2bc6508b50a6380',
  '/coopco/coopco_app_v52.js?v=cf-5bc38aaeefb815b51f0467f8d774edc7',
  '/coopco/coopco_app_v51.js?v=cf-167a9def95cdd82f02a14728e66bfdea',
  '/coopco/coopco_app_v50.js?v=cf-ce73753fc8ad8c6370848f723d1daba6',
  '/coopco/coopco_app_v49.js?v=cf-777f8e29572739e8e712d8a1dc549cb8',
  '/coopco/coopco_app_v48.js?v=cf-5918186736d4ea1a0142a854b72ca8fe',
  '/coopco/coopco_app_v47.js?v=cf-73a249b2c888498428fc47aef5723ab7',
  '/coopco/coopco_app_v46.js?v=cf-9f759749caf2183ee91b480bf233bc10',
  '/coopco/coopco_app_v45.js?v=cf-88d58c2d504e805d49f9dda6ba83c5c6',
  '/shared/session_owner_v1.js?v=cf-7a6dec04fd00ad720669d26bf900fc9f',
  '/coopco/coopco_app_v44.js?v=cf-19df867cd55aa243d798dd78cbbd6d0c',
  '/coopco/coopco_app_v42.js?v=cf-3cc2fb46099c92b984462d43b209479b',
  '/coopco/coopco_app_v40.js?v=cf-99e64e2497bfe3a737359ce964ce0fde',
  '/coopco/coopco_app_v39.js?v=cf-0dd7ad1f6b2bebd90a3fc9f9713b54cd',
  '/coopco/coopco_app_v38.js?v=cf-6f41e9641c15215b96195af1084ca1c1',
  '/coopco/coopco_app_v37.js?v=cf-ac06f84445ba265d90e26661630736d9',
  '/coopco/coopco_promo_v8.js?v=cf-967d305f39240987f443844385beb190',
  '/shared/coopco_promo_blocks_v4.js?v=cf-0ec5537641388e624a96d6d8ef55e4ef',
  '/coopco/coopco_app_v36.js?v=cf-9aecc28b440d7fb206d35141e607614f',
  '/coopco/coopco_promo_v7.js?v=cf-ba96a1e7f1355a278a765517407afe19',
  '/coopco/coopco_handoff_v7.js?v=cf-438abea60496020cd8183f8a45e9dcef',
  '/coopco/coopco_sector_v1.css?v=cf-27e60a188cdf81ea988e4c7bbae3117c',
  '/coopco/coopco_app_v35.js?v=cf-c3fb9842510fa3bd59fcb271b8b6143d',
  '/coopco/coopco_app_v34.js?v=cf-d4cb3ac741eeac7e7b0013fe32bf7c6d',
  '/coopco/coopco_app_v33.js?v=cf-aeef4e875c1a5f5ba2b56702f48b0e91',
  '/shared/coopco_entry_v4.js?v=cf-21fd5cbc9eb55e1069fab886388104a0',
  '/shared/coopco_entry_v3.js?v=cf-c2585f51b7c8e404d131a09c39900299',
  '/shared/member_portal_widgets_v2.css?v=cf-f262c809b3226dc55fef006b4f06f9c1',
  '/coopco/coopco_handoff_v6.js?v=cf-cd6bbac999de1bcf2912f94578a612b4',
  '/coopco/coopco_app_v32.js?v=cf-7dc51bc84e73ad4b0b62f64a0286c325',
  '/shared/coopco_entry_v2.js?v=cf-bcd8a0ff617270d782263e545038c2d2',
  '/coopco/coopco_handoff_v5.js?v=cf-cd7af7ba3b2e4b6498ff887bcc370226',
  '/shared/coopco_entry_v1.js?v=cf-b7d3fb05f59fd30d199ab55233c7a48c',
  // HOME-PINS begin
  '/shared/theme.js?v=cf-41539b7a71782335ab980165576560ba',
  '/coopco/coopco.css?v=cf-9c03594ff5ea5f74cd569bb9f6bb3e35',
  '/shared/member_portal_widgets_v1.css?v=cf-f9723e9154514723c52b03a2f318f50f',
  '/shared/coop_routes.js?v=cf-67ac717b6c75746f75d74aa5022f89db',
  '/shared/member_portal_widgets_v2.js?v=cf-bd0bbd1c55f982376623d5edec20ee20',
  '/coopco/coopco_handoff.js?v=cf-5c52b6dbae1285ed22c959808f709c25',
  // HOME-PINS end
  '/coopco/coopco_handoff.js?v=3','/coopco/coopco_handoff.js?v=4',
  '/coopco/coopco_app.js?v=11','/coopco/coopco_app.js?v=12','/coopco/coopco_app.js?v=13',
  '/coopco/coopco_app.js?v=14','/coopco/coopco_app.js?v=15','/coopco/coopco_app.js?v=16','/coopco/coopco_app.js?v=17',
  '/coopco/coopco_app.js?v=18','/coopco/coopco_app.js?v=19','/coopco/coopco_app.js?v=20',
  '/coopco/coopco_app.js?v=21','/coopco/coopco_app.js?v=22','/coopco/coopco_app.js?v=23','/coopco/coopco_app.js?v=24',
  '/coopco/coopco_app.js?v=25','/coopco/coopco_app.js?v=26','/coopco/coopco_app.js?v=27',
  '/coopco/coopco_app.js?v=28','/coopco/coopco.css?v=12',
  '/coopco/coopco_app_v29.js?v=1','/coopco/coopco_app_v30.js?v=1',
  '/coopco/coopco_app_v30.js?v=cf-719252cd0377123ae6a9772fa69783b3','/shared/energy_unit_format_v1.js?v=cf-a4b28c30ccd7833031c75cacfd7b1502',
  '/shared/energy_unit_format_v1.css?v=cf-e4d66a2d5e841b88d6c109c4b6bef226',
  '/shared/coop_routes.js?v=1','/shared/member_portal_widgets_v2.js?v=1',
  '/shared/theme.js?v=20261026-focus-2','/shared/member_portal_widgets_v1.js?v=1','/shared/member_portal_widgets_v1.css?v=1',
  '/coopco/coopco.css?v=10','/coopco/coopco.css?v=11','/coopco/coopco_promo.js?v=3','/coopco/coopco_promo_v4.js?v=4',
  '/coopco/coopco_promo_v5.js?v=5','/coopco/coopco_promo_v6.js?v=6','/coopco/coopco_app_v31.js?v=cf-de35c7564de5170510a884eeaa1a36fb','/coopco/coopco_handoff_v5.js?v=cf-9dd77225dc8b676d0fff1d03e941e956'
]);
// A page opened before a release can still open its first lazy-loaded panel.
const COOPCO_LAZY_LEGACY=new Map([
  ['/shared/number_input.js?v=1','/shared/number_input_20261216_legacy.js'],
  ['/shared/number_input.js?v=cf-c41a12da1b6abbd9424d307ece0c7b7e','/shared/number_input_20261223_legacy.js'],
  ['/coopco/coopco_app.js?v=11','/coopco/coopco_app_v11_legacy.js'],
  ['/coopco/coopco_app.js?v=12','/coopco/coopco_app_v12_legacy.js'],
  ['/coopco/coopco_app.js?v=13','/coopco/coopco_app_v13_legacy.js'],
  ['/coopco/coopco_app.js?v=14','/coopco/coopco_app_v14_legacy.js'],
  ['/coopco/coopco_app.js?v=15','/coopco/coopco_app_v15_legacy.js'],
  ['/coopco/coopco_app.js?v=16','/coopco/coopco_app_v16_legacy.js'],
  ['/coopco/coopco_app.js?v=17','/coopco/coopco_app_v17_legacy.js'],
  ['/coopco/coopco_app.js?v=18','/coopco/coopco_app_v18_legacy.js'],
  ['/coopco/coopco_app.js?v=19','/coopco/coopco_app_v19_legacy.js'],
  ['/coopco/coopco_app.js?v=20','/coopco/coopco_app_v20_legacy.js'],
  ['/coopco/coopco_app.js?v=21','/coopco/coopco_app_v21_legacy.js'],
  ['/coopco/coopco_app.js?v=22','/coopco/coopco_app_v22_legacy.js'],
  ['/coopco/coopco_app.js?v=23','/coopco/coopco_app_v23_legacy.js'],
  ['/coopco/coopco_app.js?v=24','/coopco/coopco_app_v24_legacy.js'],
  ['/coopco/coopco_app.js?v=25','/coopco/coopco_app_v25_legacy.js'],
  ['/coopco/coopco_app.js?v=26','/coopco/coopco_app_v26_legacy.js'],
  ['/coopco/coopco_app.js?v=27','/coopco/coopco_app_v27_legacy.js'],
  ['/coopco/coopco_handoff.js?v=3','/coopco/coopco_handoff_v3_legacy.js'],
  ['/coopco/coopco.css?v=10','/coopco/coopco_v10_legacy.css'],
  ['/coopco/coopco.css?v=11','/coopco/coopco_v11_legacy.css'],
  ['/coopco/coopco_promo.js?v=2','/coopco/coopco_promo_v2_legacy.js'],
  ['/shared/coopco_promo_blocks.js?v=1','/shared/coopco_promo_blocks_v1_legacy.js'],
  ['/coopco/external_member.js?v=2','/coopco/external_member_v2_legacy.js'],
  ['/coopco/external_workbook.js?v=1','/coopco/external_workbook_v1_legacy.js']
]);
const coopcoBootAsset=request=>{
  const u=new URL(request.url);return COOPCO_BOOT_ASSETS.has(u.pathname+u.search);
};
const COOPCO_ASSETS=new Set([
  '/shared/coopco_promo_blocks_v2.css',
  '/shared/coopco_promo_blocks_v5.js',
  '/coopco/coopco_promo_v11.js',
  '/coopco/coopco_promo_v12.js',
  '/coopco/coopco_promo_v13.js',
  '/coopco/coopco_promo_v14.js',
  '/coopco/coopco_promo_v10.js',
  '/coopco/coopco_promo_v9.js',
  '/coopco/coopco_app_v41.js',
  '/coopco/coopco_app_v43.js',
  '/coopco/coopco_app_v55.js',
  '/coopco/coopco_app_v56.js',
  '/coopco/coopco_app_v61.js',
  '/coopco/coopco_app_v62.js',
  '/coopco/coopco_app_v63.js',
  '/coopco/coopco_app_v64.js',
  '/coopco/coopco_app_v65.js',
  '/coopco/coopco_app_v66.js',
  '/coopco/coopco_app_v67.js',
  '/coopco/coopco_app_v68.js',
  '/coopco/coopco_app_v69.js',
  '/coopco/coopco_app_v70.js',
  '/coopco/coopco_app_v71.js',
  '/coopco/coopco_app_v72.js',
  '/coopco/coopco_app_v73.js',
  '/coopco/coopco_app_v74.js',
  '/coopco/coopco_app_v75.js',
  '/coopco/coopco_app_v76.js',
  '/coopco/coopco_app_v60.js',
  '/coopco/coopco_app_v59.js',
  '/coopco/coopco_app_v58.js',
  '/coopco/coopco_app_v57.js',
  '/coopco/coopco_app_v54.js',
  '/coopco/coopco_app_v53.js',
  '/coopco/coopco_app_v52.js',
  '/coopco/coopco_app_v51.js',
  '/coopco/coopco_app_v50.js',
  '/coopco/coopco_app_v49.js',
  '/coopco/coopco_app_v48.js',
  '/coopco/coopco_app_v47.js',
  '/coopco/coopco_app_v46.js',
  '/coopco/coopco_app_v45.js',
  '/shared/session_owner_v1.js',
  '/coopco/coopco_app_v44.js',
  '/coopco/coopco_app_v42.js',
  '/coopco/coopco_app_v40.js',
  '/coopco/coopco_app_v39.js',
  '/coopco/coopco_app_v38.js',
  '/coopco/coopco_app_v37.js',
  '/coopco/coopco_promo_v8.js',
  '/coopco/coopco_app_v36.js',
  '/coopco/coopco_promo_v7.js',
  '/coopco/coopco_handoff_v7.js',
  '/coopco/coopco_sector_v1.css',
  '/coopco/coopco_app_v35.js','/coopco/external_member_v4.js',
  '/coopco/coopco_app_v34.js',
  '/coopco/coopco_app_v33.js',
  '/shared/coopco_entry_v4.js',
  '/shared/coopco_entry_v3.js',
  '/shared/member_portal_widgets_v2.css',
  '/coopco/coopco_handoff_v6.js',
  '/shared/coopco_entry_v2.js','/coopco/coopco_app_v32.js',
  '/shared/coopco_entry_v1.js',
  '/coopco/coopco_app.js','/coopco/coopco_handoff.js','/coopco/coopco.css','/coopco/manifest.webmanifest','/coopco/coopco_promo.js','/coopco/coopco_promo_v4.js',
  '/coopco/coopco_promo_v5.js','/coopco/coopco_promo_v6.js','/coopco/coopco_app_v31.js','/coopco/coopco_handoff_v5.js',
  '/shared/coopco_promo_blocks.js','/shared/coopco_promo_blocks.css',
  '/shared/coopco_promo_blocks_v4.js',
  '/shared/coopco_promo_blocks_v3.js','/coopco/coopco_promo_images.css',
  '/shared/theme.js','/shared/member_portal_widgets_v1.js','/shared/member_portal_widgets_v1.css',
  '/shared/coop_routes.js','/shared/member_portal_widgets_v2.js','/shared/energy_unit_format_v1.js','/shared/energy_unit_format_v1.css',
  '/coopco/coopco_app_v29.js','/coopco/coopco_app_v30.js','/shared/number_input.js',
  '/coopco/icon-192.png','/coopco/icon-512.png','/coopco/sw.js',
  COOPCO_SDK,
  '/coopco/external_upload_v2.js',
  '/coopco/external_upload.js','/coopco/external_upload.css','/coopco/external_workbook.js',
  '/coopco/external_member.js','/shared/vendor/xlsx-0.20.3.full.min.js','/erp/number_input.js',
]);
const COOPCO_ADMIN_PAGES=new Set(['/external-upload','/coopco/external_upload','/coopco/external_upload.html']);
const SECURITY_VERSION='20261004-1';
const BRAND_API='https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/rpc/get_public_coop_branding';
const BRAND_KEY='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
const BRAND_PREFIX='https://ifdqlwxgqgsvnawmhlfc.supabase.co/storage/v1/object/public/assets/';
const REFERRAL_SEARCH_API='https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/rpc/signup_referral_search';
const referralReply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{
 'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
 'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'
}});
// The review cookie belongs to this host, endpoint and attempt. The browser
// receives the test ID, never the signed receipt or PortOne customer values.
const PORTONE_REVIEW = '/api/signup/portone-test';
async function portoneReview(request,url) {
  const reply = (body, cookie, status=200) => {
    const res = referralReply(status,body);
    if (cookie) res.headers.set('Set-Cookie',cookie);
    return res;
  };
  const invalid = () => reply({status:'invalid'},null,403);
  const unavailable = () => reply({status:'unavailable'},null,503);
  if (url.origin!=='https://www.yonginsolar.kr' || url.search || request.method!=='POST' ||
      request.headers.get('Origin')!==url.origin || request.headers.get('Content-Type')!=='application/json') return invalid();
  const action = request.headers.get('X-Review-Action');
  const id = request.headers.get('X-Review-Id');
  const validId = value => typeof value==='string' && /^idv-yongin-test-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/.test(value);
  const validReceipt = value => typeof value==='string' && /^\d{13}\.[0-9a-f]{64}$/.test(value);
  const name = value => '__Secure-review-'+value.slice(-12)+'=';
  const cookie = (value,receipt) => name(value)+receipt+'; Path='+PORTONE_REVIEW+'; HttpOnly; Secure; SameSite=Strict; Max-Age='+(receipt?900:0);
  // A successful rehearsal can be resumed in this browser for 15 minutes.
  // Never send a real identifier or a signup payload into the simulator.
  const trialName='__Secure-review-trial=';
  const trialCookie=proof=>trialName+proof+'; Path='+PORTONE_REVIEW+'; HttpOnly; Secure; SameSite=Strict; Max-Age='+(proof?900:0);
  if(action==='trial-reset'&&!id) return reply({status:'reset'},trialCookie(''));
  const proof=(request.headers.get('Cookie')||'').split(/;\s*/).find(s=>s.startsWith(trialName))?.slice(trialName.length);
  const body = {action};
  if(validReceipt(proof)) body.trialProof=proof;
  const scenario=request.headers.get('X-Review-Trial');
  if(scenario!==null) {
    if(action!=='check'||!['member','new'].includes(scenario))return invalid();
    body.scenario=scenario;
  }
  if (action==='check') {
    if (!validId(id)) return invalid();
    const receipt = (request.headers.get('Cookie')||'').split(/;\s*/).find(s=>s.startsWith(name(id)))?.slice(name(id).length);
    if (!validReceipt(receipt)) return invalid();
    Object.assign(body,{id,receipt});
  } else if (action!=='prepare'||id) return invalid();
  try {
    const res=await fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/functions/v1/yongin-portone-test',{
      method:'POST',headers:{'Content-Type':'application/json','Origin':url.origin},
      body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(10000)
    });
    if (!res.ok) return res.status===403 ? invalid() : unavailable();
    const data=await res.json();
    if (action==='prepare') {
      if (data.status!=='prepared'||!validId(data.id)||!validReceipt(data.receipt)) return unavailable();
      const resumed=Number.isInteger(data.remaining)&&data.remaining>0&&data.remaining<=900000;
      return reply({status:'prepared',id:data.id,...(resumed?{remaining:data.remaining}:{})},cookie(data.id,data.receipt));
    }
    if (data.status==='pending') return reply({status:'pending'});
    if (data.status==='failed') return reply({status:'failed'},cookie(id,''));
    if (data.status!=='verified'||!Array.isArray(data.fields)) return unavailable();
    const fields=['name','phoneNumber','birthDate','gender','isForeigner','ci','di','operator','id','email'].filter(k=>data.fields.includes(k));
    const result={status:'verified',fields};
    if(scenario) {
      if(scenario==='member' && data.trial==='first' && validReceipt(data.trialProof)){
        const res=reply({...result,trial:'first',remaining:900000},cookie(id,''));
        res.headers.append('Set-Cookie',trialCookie(data.trialProof));
        return res;
      }
      if(scenario==='member' && data.trial==='existing' && Number.isInteger(data.remaining) && data.remaining>0 && data.remaining<=900000)
        Object.assign(result,{trial:'existing',remaining:data.remaining});
      else if(scenario==='new' && data.trial==='new' && data.form?.name==='가상신규' &&
        data.form.birthDate==='2000-01-01' && data.form.phoneNumber==='01000000002' && data.form.gender==='FEMALE'){
        const {name,birthDate,phoneNumber,gender}=data.form;
        Object.assign(result,{trial:'new',form:{name,birthDate,phoneNumber,gender}});
        if(Number.isInteger(data.remaining)&&data.remaining>0&&data.remaining<=900000) result.remaining=data.remaining;
      } else result.trial=data.trial==='incomplete'?'incomplete':'review';
    }
    return reply(result,cookie(id,''));
  } catch { return unavailable(); }
}
async function signupReferralSearch(request,env,url,hostname){
 // The upstream RPC requires the existing trusted gateway and resolves this
 // exact request host to an active, feature-enabled cooperative.
 if(url.protocol!=='https:'||url.port||!hostname||hostname.startsWith('erp.')||url.search)
   return referralReply(404,{status:'unavailable'});
 if(request.method!=='POST')return referralReply(405,{status:'unavailable'});
 if(request.headers.get('Origin')!==url.origin||!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))
   return referralReply(403,{status:'unavailable'});
 const bearer=request.headers.get('Authorization')||'', secret=env.SIGNUP_REFERRAL_GATEWAY_KEY||'';
 const ip=request.headers.get('CF-Connecting-IP')||'';
 const direct=url.pathname==='/api/join/referral-search',sid=request.headers.get('x-join-session');
 if(direct?!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(sid):bearer.length>8192||!/^Bearer [\w.-]+$/.test(bearer))return referralReply(401,{status:'unavailable'});
 if(!/^[a-f0-9]{64}$/.test(secret)||!/^[:.a-fA-F0-9]{3,45}$/.test(ip))
   return referralReply(503,{status:'unavailable'});
 try{
   const reader=request.body?.getReader();if(!reader)return referralReply(400,{status:'unavailable'});
   const chunks=[];let length=0;
   while(true){
     const {done,value}=await reader.read();if(done)break;length+=value.byteLength;
     if(length>1024){void reader.cancel().catch(()=>{});return referralReply(413,{status:'unavailable'});}
     chunks.push(value);
   }
   const input=JSON.parse(await new Response(new Blob(chunks)).text());
   const name=typeof input?.name==='string'?input.name.trim():'';
   if(!input||Object.keys(input).length!==1||!name||Array.from(name).length>80||/[\u0000-\u001f\u007f]/.test(name))
     return referralReply(400,{status:'unavailable'});
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret+'|rate|'+ip));
   const rate=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
   const upstream=await fetch(direct?REFERRAL_SEARCH_API.replace('/signup_referral_search','/join_referral_search'):REFERRAL_SEARCH_API,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6500),
     headers:{'Content-Type':'application/json',apikey:BRAND_KEY,...(direct?{}:{Authorization:bearer}),
       'x-public-host':hostname,'x-signup-referral-gateway':secret,'x-signup-referral-rate':rate},
     body:JSON.stringify(direct?{p_name:name,p_session:sid}:{p_name:name})});
   if(!upstream.ok)return referralReply(upstream.status===401||upstream.status===403?403:503,{status:'unavailable'});
   const result=await upstream.json();
   if(result?.status==='found'&&Array.isArray(result.choices)&&result.choices.length>=1&&result.choices.length<=5&&
      typeof result.valid_until==='string'&&result.choices.every(c=>typeof c?.name==='string'&&/^[0-9]{4}$/.test(c.phone_last4)&&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(c.selection))){
      return referralReply(200,{status:'found',valid_until:result.valid_until,
        choices:result.choices.map(({name,phone_last4,selection})=>({name,phone_last4,selection}))});
   }
   return referralReply(200,{status:result?.status==='rate_limited'?'rate_limited':'unavailable'});
 }catch(_){return referralReply(503,{status:'unavailable'});}
}
function brandAsset(value){try{const u=new URL(value);return u.href.startsWith(BRAND_PREFIX)&&!u.search&&!u.hash&&!u.username&&!u.password&&/\.(png|jpg|webp)$/.test(u.pathname)?u.href:'';}catch(_){return '';}}
const brandRefreshAfter=new Map();
const brandKey=u=>new Request(u.origin+'/__public_branding_cache_v2');
async function readBrandCache(u){
  try{
    const r=await caches.default.match(brandKey(u));
    return r?{value:await r.json(),fresh:Number(r.headers.get('x-coop-brand-fresh-until'))>Date.now()}:null;
  }catch(_){return null;}
}
async function refreshPublicBrand(u,env){
  try{
    const req=new Request(BRAND_API,{method:'POST',headers:{apikey:BRAND_KEY,'Content-Type':'application/json','x-public-host':u.hostname},body:'{}',signal:AbortSignal.timeout(4000)});
    const r=await (env.BRANDING?env.BRANDING.fetch(req):fetch(req));if(!r.ok)return null;
    const j=await r.json(),value={coop_name:String(j.coop_name||''),display_url:brandAsset(j.display_url),icon_url:brandAsset(j.icon_url)};
    try{await caches.default.put(brandKey(u),new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json','Cache-Control':'public,max-age=86400','x-coop-brand-fresh-until':String(Date.now()+300000)}}));}catch(_){}
    return value;
  }catch(_){return null;}
}
async function publicBrand(request,env){
 const u=new URL(request.url),p=getProfile(u.hostname);
 if(p.id==='unregistered'||p.id==='auth')return {};
 const cached=await readBrandCache(u);if(cached?.fresh)return cached.value;
 return await refreshPublicBrand(u,env)||cached?.value||{};
}
async function brandForHtml(request,env,ctx){
  const u=new URL(request.url),p=getProfile(u.hostname);
  if(p.id==='unregistered'||p.id==='auth')return {value:{},mode:'default'};
  const cached=await readBrandCache(u);
  if(!cached?.fresh&&ctx?.waitUntil&&Date.now()>=(brandRefreshAfter.get(u.origin)||0)){
    brandRefreshAfter.set(u.origin,Date.now()+30000);
    ctx.waitUntil(refreshPublicBrand(u,env));
  }
  return {value:cached?.value||{},mode:cached?(cached.fresh?'cached':'stale'):'default'};
}
const SUPABASE_REST='https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1';
const seoRefreshAfter=new Map();
const seoKey=origin=>new Request(origin+'/__public_seo_cache_v1');
const feedKey=origin=>new Request(origin+'/__public_feed_cache_v1');
const stripXmlCtrl=s=>String(s||'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'');
const plainExcerpt=(html,max=260)=>{
  const text=stripXmlCtrl(html).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  return text.length>max?text.slice(0,max-1).trimEnd()+'…':text;
};
const validIsoDate=value=>{
  const d=value?new Date(value):null;
  return d&&!Number.isNaN(d.getTime())?d:null;
};
async function readSeoCache(origin){
  try{
    const r=await caches.default.match(seoKey(origin));
    return r?{value:await r.json(),fresh:Number(r.headers.get('x-coop-seo-fresh-until'))>Date.now()}:null;
  }catch(_){return null;}
}
async function refreshPublicSeo(p,u){
  const origin=p.origin||u.origin;
  const hostHeader=p.origin?new URL(p.origin).hostname:u.hostname;
  const headers={apikey:BRAND_KEY,'x-public-host':hostHeader};
  try{
    const [settingsRes,faqsRes]=await Promise.allSettled([
      fetch(SUPABASE_REST+'/rpc/get_public_home_settings',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'manual',signal:AbortSignal.timeout(3000)}),
      fetch(SUPABASE_REST+'/site_faqs?select=question,answer&is_visible=eq.true&order=display_order.asc&limit=30',{method:'GET',headers,redirect:'manual',signal:AbortSignal.timeout(3000)})
    ]);
    let phone='',email='',address='';
    if(settingsRes.status==='fulfilled'&&settingsRes.value.ok){
      const s=await settingsRes.value.json();
      if(s&&typeof s==='object'){
        phone=stripXmlCtrl(s.contact_phone).trim().slice(0,80);
        email=stripXmlCtrl(s.contact_email).trim().slice(0,120);
        address=stripXmlCtrl(s.contact_address).trim().slice(0,240);
      }
    }
    let faqs=[];
    if(faqsRes.status==='fulfilled'&&faqsRes.value.ok){
      const list=await faqsRes.value.json();
      if(Array.isArray(list)){
        faqs=list.map(row=>({
          q:plainExcerpt(row?.question,300),
          a:plainExcerpt(row?.answer,1200)
        })).filter(item=>item.q&&item.a);
      }
    }
    const value={phone,email,address,faqs};
    try{await caches.default.put(seoKey(origin),new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json','Cache-Control':'public,max-age=86400','x-coop-seo-fresh-until':String(Date.now()+300000)}}));}catch(_){}
    return value;
  }catch(_){return null;}
}
async function seoForHtml(request,ctx){
  const u=new URL(request.url),p=getProfile(u.hostname);
  if(!isPublic(p,u.hostname)||cleanPath(u.pathname)!=='/')return null;
  const origin=p.origin||u.origin;
  const cached=await readSeoCache(origin);
  if(cached?.fresh)return cached.value;
  if(cached){
    if(ctx?.waitUntil&&Date.now()>=(seoRefreshAfter.get(origin)||0)){
      seoRefreshAfter.set(origin,Date.now()+30000);
      ctx.waitUntil(refreshPublicSeo(p,u));
    }
    return cached.value;
  }
  const task=refreshPublicSeo(p,u);
  if(ctx?.waitUntil)ctx.waitUntil(task);
  let timer;
  try{
    return await Promise.race([task,new Promise(r=>{timer=setTimeout(()=>r(null),1200);})]);
  }finally{clearTimeout(timer);}
}
async function publicFeedData(p,u){
  const origin=p.origin||u.origin;
  try{
    const hit=await caches.default.match(feedKey(origin));
    if(hit)return await hit.json();
  }catch(_){}
  const hostHeader=p.origin?new URL(p.origin).hostname:u.hostname;
  const headers={apikey:BRAND_KEY,'x-public-host':hostHeader};
  const [noticesRes,legalRes]=await Promise.allSettled([
    fetch(SUPABASE_REST+'/coop_notices?select=id,title,content,category,created_at,updated_at&status=eq.published&is_members_only=eq.false&order=created_at.desc&limit=20',{method:'GET',headers,redirect:'manual',signal:AbortSignal.timeout(2500)}),
    fetch(SUPABASE_REST+'/rpc/get_public_site_legal_status',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'manual',signal:AbortSignal.timeout(2500)})
  ]);
  let notices=[],ok=false;
  if(noticesRes.status==='fulfilled'&&noticesRes.value.ok){
    const rows=await noticesRes.value.json();
    if(Array.isArray(rows)){
      ok=true;
      notices=rows.filter(r=>r&&r.id!=null&&typeof r.title==='string'&&r.title.trim()).map(r=>({
        id:String(r.id),
        title:stripXmlCtrl(r.title).trim().slice(0,200),
        category:stripXmlCtrl(r.category||'공지').trim().slice(0,40),
        summary:plainExcerpt(r.content,260),
        date:r.updated_at||r.created_at||''
      }));
    }
  }
  let legal={privacy:true,terms:true};
  if(legalRes.status==='fulfilled'&&legalRes.value.ok){
    const st=await legalRes.value.json();
    if(st&&typeof st==='object'){
      ok=true;
      legal={privacy:Boolean(st.privacy),terms:Boolean(st.terms)};
    }
  }
  const value={notices,legal,fetchedAt:new Date().toISOString()};
  if(ok){
    try{await caches.default.put(feedKey(origin),new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json','Cache-Control':'public,max-age=300'}}));}catch(_){}
  }
  return value;
}
function buildDynamicSitemap(p,feed){
  const origin=p.origin;
  const latestNotice=validIsoDate(feed?.notices?.[0]?.date);
  const lastmod=(latestNotice?latestNotice.toISOString():'2027-01-02').slice(0,10);
  const legal=feed?.legal||{privacy:true,terms:true};
  const paths=['/','/signup'];
  if(p.id==='main')paths.push('/rules','/coop_system','/quiz');
  if(legal.privacy)paths.push('/privacy');
  if(legal.terms)paths.push('/terms');
  const urls=paths.map(path=>`  <url>\n    <loc>${esc(origin+path)}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
function buildDynamicRss(p,feed){
  const origin=p.origin;
  const notices=Array.isArray(feed?.notices)?feed.notices:[];
  const legal=feed?.legal||{privacy:true,terms:true};
  const fallbackDate=new Date('2027-01-02T00:00:00Z');
  const newestDate=validIsoDate(notices[0]?.date)||fallbackDate;
  const items=[];
  for(const n of notices){
    const pub=validIsoDate(n.date)||newestDate;
    const desc=n.summary||`${p.name} 공개 공지사항입니다.`;
    items.push(`    <item>\n      <title>${esc(n.title)}</title>\n      <link>${esc(origin+'/#documents')}</link>\n      <guid isPermaLink="false">${esc(origin+'/notice/'+n.id)}</guid>\n      <pubDate>${pub.toUTCString()}</pubDate>${n.category?`\n      <category>${esc(n.category)}</category>`:''}\n      <description>${esc(desc)}</description>\n    </item>`);
  }
  const core=[
    {title:`${p.name} 홈페이지`,path:'/',desc:p.description},
    {title:'조합원 가입 안내',path:'/signup',desc:`${p.name} 조합원 가입 절차와 출자 참여 안내입니다.`}
  ];
  if(p.id==='main'){
    core.push(
      {title:'조합 규정집',path:'/rules',desc:'조합의 정관과 운영 규약, 조합원 권리와 의무를 확인할 수 있습니다.'},
      {title:'협동조합 운영 시스템',path:'/coop_system',desc:'조합원 관리, 전자결재, 문서함과 임직원 관리를 연결한 협동조합 운영 시스템을 소개합니다.'},
      {title:'햇빛 퀴즈',path:'/quiz',desc:'태양광과 에너지 전환을 쉽고 재미있게 알아보는 햇빛 퀴즈입니다.'}
    );
  }
  if(legal.privacy)core.push({title:'개인정보 처리방침',path:'/privacy',desc:`${p.name} 개인정보 처리방침입니다.`});
  if(legal.terms)core.push({title:'서비스 이용약관',path:'/terms',desc:`${p.name} 홈페이지 서비스 이용약관입니다.`});
  const corePub=fallbackDate.toUTCString();
  for(const c of core){
    const link=origin+c.path;
    items.push(`    <item>\n      <title>${esc(c.title)}</title>\n      <link>${esc(link)}</link>\n      <guid isPermaLink="true">${esc(link)}</guid>\n      <pubDate>${corePub}</pubDate>\n      <description>${esc(c.desc)}</description>\n    </item>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${esc(p.name)}</title>\n    <link>${esc(origin+'/')}</link>\n    <description>${esc(p.description)}</description>\n    <language>ko-KR</language>\n    <lastBuildDate>${newestDate.toUTCString()}</lastBuildDate>\n    <atom:link href="${esc(origin+'/rss.xml')}" rel="self" type="application/rss+xml" />\n${items.join('\n')}\n  </channel>\n</rss>\n`;
}
function buildOrgSchema(origin,name,logo,seo,includeFaq){
  const org={'@type':'Organization','@id':origin+'#organization',name,url:origin,logo};
  if(seo?.phone)org.telephone=seo.phone;
  if(seo?.email)org.email=seo.email;
  if(seo?.address)org.address={'@type':'PostalAddress',streetAddress:seo.address,addressCountry:'KR'};
  const graph=[
    org,
    {'@type':'WebSite','@id':origin+'#website',url:origin,name,inLanguage:'ko-KR',publisher:{'@id':origin+'#organization'}}
  ];
  if(includeFaq&&Array.isArray(seo?.faqs)&&seo.faqs.length>0){
    graph.push({
      '@type':'FAQPage','@id':origin+'#faq',url:origin,inLanguage:'ko-KR',
      mainEntity:seo.faqs.map(({q,a})=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))
    });
  }
  return {'@context':'https://schema.org','@graph':graph};
}
function brandIconVersion(url){
  let hash=2166136261;
  for(let i=0;i<url.length;i++)hash=Math.imul(hash^url.charCodeAt(i),16777619);
  return (hash>>>0).toString(36);
}
const brandIcon=(path,url)=>path+'?v='+brandIconVersion(url);
function markHtmlBrand(response,mode){
  const headers=new Headers(response.headers);headers.set('X-Coop-Brand-Mode',mode);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

const profile=(id,name,appName,description,origin,publicHosts=[],extra={})=>Object.freeze({
  id,name,appName,description,origin,publicHosts:new Set(publicHosts),...extra
});

const PROFILES=Object.freeze({
  main:profile('main','용인모두의햇빛협동조합','용인모두의햇빛협동조합','용인 시민이 함께 출자하고 운영하는 재생에너지 협동조합입니다.','https://www.yonginsolar.kr',['yonginsolar.kr','www.yonginsolar.kr'],{passThrough:true}),
  mainErp:profile('main-erp','용인모두의햇빛협동조합','용인모두의햇빛협동조합 ERP','용인모두의햇빛협동조합 업무 시스템입니다.','https://erp.yonginsolar.kr'),
  citizen:profile('citizen','용인시민햇빛발전협동조합','용인시민햇빛발전협동조합','용인시민햇빛발전협동조합의 조합 소개, 활동 소식과 조합원 가입 안내를 확인하세요.','https://yonginsun.kr',['yonginsun.kr','www.yonginsun.kr'],{
    imageOrigin:'https://yonginsun.kr',feedOrigin:'https://yonginsun.kr',naver:'f70e8afa4d0653dd97262e5ace51522cdecb34d1'
  }),
  citizenErp:profile('citizen-erp','용인시민햇빛발전협동조합','용인시민햇빛발전협동조합 ERP','용인시민햇빛발전협동조합 업무 시스템입니다.','https://erp.yonginsun.kr',[],{imageOrigin:'https://yonginsun.kr'}),
  citizenTemporary:profile('citizen-temporary','용인시민햇빛발전협동조합','용인시민햇빛발전협동조합','용인시민햇빛발전협동조합 임시 접속 주소입니다.','https://yonginsun.kr',[],{imageOrigin:'https://yonginsun.kr'}),
  hwaseong:profile('hwaseong','화성시민재생에너지발전협동조합','화성시민재생에너지발전협동조합','화성시민재생에너지발전협동조합의 조합 소개, 활동 소식과 조합원 가입 안내를 확인하세요.','https://hcrec.kr',['hcrec.kr','www.hcrec.kr'],{imageOrigin:'https://hcrec.kr',feedOrigin:'https://hcrec.kr',naver:'b775e688ea1a29e44ac01841801da14229aae609'}),
  hwaseongErp:profile('hwaseong-erp','화성시민재생에너지발전협동조합','화성시민재생에너지발전협동조합 ERP','화성시민재생에너지발전협동조합 업무 시스템입니다.','https://erp.hcrec.kr',[],{imageOrigin:'https://hcrec.kr'}),
  sunVillage:profile('sun-village','햇빛소득마을','햇빛소득마을 운영관리','햇빛소득마을 협동조합 운영관리 시스템입니다.','https://sunvillage-demo.coopco.kr'),
  gyeonggiEnergy:profile('gyeonggi-energy','경기에너지협동조합','경기에너지협동조합 운영관리','경기에너지협동조합 운영관리 시스템입니다.','https://ggenergy.coopco.kr'),
  auth:profile('auth','협동조합 인증','협동조합 인증','협동조합 서비스의 안전한 로그인과 인증을 처리합니다.','https://auth.coopco.kr'),
  neutral:profile('unregistered','협동조합 운영시스템','협동조합 운영시스템','협동조합 운영을 위한 전용 시스템입니다.','')
});

const HOST_PROFILES=new Map([
  ['yonginsolar.kr',PROFILES.main],['www.yonginsolar.kr',PROFILES.main],['erp.yonginsolar.kr',PROFILES.mainErp],
  ['yonginsun.kr',PROFILES.citizen],['www.yonginsun.kr',PROFILES.citizen],['erp.yonginsun.kr',PROFILES.citizenErp],
  ['yonginsun.coopco.kr',PROFILES.citizenTemporary],['sunvillage-demo.coopco.kr',PROFILES.sunVillage],
  ['hcrec.kr',PROFILES.hwaseong],['www.hcrec.kr',PROFILES.hwaseong],['erp.hcrec.kr',PROFILES.hwaseongErp],
  ['ggenergy.coopco.kr',PROFILES.gyeonggiEnergy],['auth.coopco.kr',PROFILES.auth]
]);
const INSTRUCTOR_REGISTRATION='/instructor_register';
const PRIVATE_PREFIXES=['/erp','/membermanage','/auth_callback','/auth_broker','/guardian_consent',INSTRUCTOR_REGISTRATION,'/vote','/minutes','/bak'];

// Old ERP bookmarks must land on existing app entry points, not on a generic
// fallback. Auth/API callbacks and unrelated or unknown paths are not aliases.
const ERP_LEGACY_PAGES=new Set([
  'accounting','admin_employee','admin_member','approval','audit_logs','coop_power_plants',
  'coopco_funding_admin','coopco_promo_admin','document_retention','employment_contracts',
  'erp_guide','festival_receipts','governance','hr_insurance','initial_setup','member_admin',
  'mypage','officials_admin','officials_signature_admin','participation','participation_analytics',
  'permissions','platform_admin','power_monitor_admin','proposal_builder','quiz_admin',
  'registry','registry_guide','registry_hub','service_contracts','site_admin','vote_hub','workspace'
]);
const VOTE_CLIENT_ENTRIES=new Set([
  '/vote','/vote/index','/vote/admin','/vote/admin_setup','/vote/candidate_apply',
  '/vote/poll_admin','/vote/poll_setup','/vote/poll_vote','/vote/results',
  '/vote/vote','/vote/vote_login'
]);
const ERP_PREFIXED_LEGACY_PAGES=new Set([
  '/membermanage','/member_audit','/signup','/join',
  '/minutes/admin_minutes','/minutes/assembly_proxy','/minutes/materials_admin',
  '/minutes/meeting_attendance','/minutes/meeting_workspace','/minutes/minutes_admin',
  '/minutes/minutes_sign','/minutes/minutes_view','/minutes/notices_admin','/minutes/sign_login',
  '/vote/monitor',...VOTE_CLIENT_ENTRIES
]);

function legacyErpRedirect(request,url,hostname){
  if(request.method!=='GET'&&request.method!=='HEAD')return null;
  const path=url.pathname.replace(/\/+$/,'').replace(/\.html$/,'');
  let destination;
  if(hostname==='erp.hcrec.kr'&&ERP_LEGACY_PAGES.has(path.slice(1))){
    destination='https://erp.hcrec.kr/erp'+path;
  }else if((hostname==='www.yonginsolar.kr'||hostname==='erp.hcrec.kr')&&path.startsWith('/erp/')){
    // The Yongin ERP subdomain's earlier redirect can already be cached in the
    // browser. Also recover known mis-prefixed bookmarks saved on either host.
    const original=path.slice(4);
    if(original==='/erp'||original==='/erp/index'){
      destination='https://'+hostname+'/erp/';
    }else if(original.startsWith('/erp/')&&ERP_LEGACY_PAGES.has(original.slice(5))){
      destination='https://'+hostname+original;
    }else if(ERP_PREFIXED_LEGACY_PAGES.has(original)||url.pathname==='/erp/shared/coop_routes.js'){
      destination='https://'+hostname+(original==='/vote'?'/vote/':original);
    }
  }
  if(!destination)return null;
  // The browser carries the original fragment across a redirect with no new
  // fragment. Keep the raw query so app-owned deep links and versions survive.
  return new Response(null,{status:307,headers:{
    Location:destination+url.search,'Cache-Control':'no-store','X-Robots-Tag':NOINDEX
  }});
}

const CITIZEN_ROBOTS=`User-agent: *
Allow: /
Disallow: /erp
Disallow: /membermanage
Disallow: /auth_callback
Disallow: /auth_broker
Disallow: /guardian_consent
Disallow: /vote
Disallow: /minutes/
Disallow: /bak/

Sitemap: https://yonginsun.kr/sitemap.xml
`;
const CITIZEN_SITEMAP=`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://yonginsun.kr/</loc></url>
  <url><loc>https://yonginsun.kr/signup</loc></url>
</urlset>
`;
const CITIZEN_RSS=`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>용인시민햇빛발전협동조합</title>
    <link>https://yonginsun.kr/</link>
    <description><![CDATA[용인시민햇빛발전협동조합의 조합 소개와 조합원 가입 안내입니다.]]></description>
    <language>ko-KR</language>
    <lastBuildDate>Wed, 16 Sep 2026 04:00:00 GMT</lastBuildDate>
    <atom:link href="https://yonginsun.kr/rss.xml" rel="self" type="application/rss+xml" />
    <item>
      <title>용인시민햇빛발전협동조합 홈페이지</title>
      <link>https://yonginsun.kr/</link>
      <guid isPermaLink="true">https://yonginsun.kr/</guid>
      <pubDate>Wed, 16 Sep 2026 04:00:00 GMT</pubDate>
      <description><![CDATA[용인시민햇빛발전협동조합의 조합 소개, 시민참여형 태양광 활동과 조합원 참여 안내를 확인할 수 있습니다.]]></description>
    </item>
    <item>
      <title>조합원 가입 안내</title>
      <link>https://yonginsun.kr/signup</link>
      <guid isPermaLink="true">https://yonginsun.kr/signup</guid>
      <pubDate>Wed, 16 Sep 2026 04:00:00 GMT</pubDate>
      <description><![CDATA[용인시민햇빛발전협동조합 조합원 가입 신청에 필요한 정보와 출자 참여 절차를 확인하고 온라인으로 가입을 신청할 수 있습니다.]]></description>
    </item>
  </channel>
</rss>
`;

// Only this registered public cooperative gets these files; private hosts never
// inherit another cooperative's feeds or search ownership verification.
const HWASEONG_ROBOTS=CITIZEN_ROBOTS.replaceAll('https://yonginsun.kr','https://hcrec.kr');
const HWASEONG_SITEMAP=CITIZEN_SITEMAP.replaceAll('https://yonginsun.kr','https://hcrec.kr');
const HWASEONG_RSS=`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>화성시민재생에너지발전협동조합</title>
    <link>https://hcrec.kr/</link>
    <description>화성시민재생에너지발전협동조합의 조합 소개와 조합원 가입 안내입니다.</description>
    <language>ko-KR</language>
    <atom:link href="https://hcrec.kr/rss.xml" rel="self" type="application/rss+xml" />
    <item>
      <title>화성시민재생에너지발전협동조합 홈페이지</title>
      <link>https://hcrec.kr/</link>
      <guid isPermaLink="true">https://hcrec.kr/</guid>
      <description>조합 소개와 활동 소식, 조합원 가입 안내를 확인하세요.</description>
    </item>
    <item>
      <title>조합원 가입 안내</title>
      <link>https://hcrec.kr/signup</link>
      <guid isPermaLink="true">https://hcrec.kr/signup</guid>
      <description>화성시민재생에너지발전협동조합의 조합원 가입 안내입니다.</description>
    </item>
  </channel>
</rss>
`;

const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const host=value=>String(value||'').trim().toLowerCase().replace(/\.$/,'');
const cleanPath=value=>{
  const result=String(value||'/').replace(/\/+$/,'').replace(/\.html$/i,'')||'/';
  return result==='/index'?'/':result;
};
const getProfile=hostname=>HOST_PROFILES.get(host(hostname))||PROFILES.neutral;
const isPublic=(p,hostname)=>p.publicHosts.has(host(hostname));
const noIndex=(p,hostname,pathname)=>{
  if(!isPublic(p,hostname))return true;
  const value=cleanPath(pathname).toLowerCase();
  return PRIVATE_PREFIXES.some(prefix=>value===prefix||value.startsWith(prefix+'/'));
};

function textResponse(request,body,type,status=200){
  return new Response(request.method==='HEAD'?null:body,{status,headers:{
    'Content-Type':type,'Cache-Control':status===200?'public, max-age=300':'public, max-age=60',
    'X-Content-Type-Options':'nosniff','X-Tenant-Metadata-Version':VERSION
  }});
}

function labelFor(p,pathname){
  if(p.id==='federation-public')return '';
  const value=cleanPath(pathname).toLowerCase();
  const labels={
    '/coop_system':'협동조합 운영 시스템','/rules':'조합 규정집','/pay':'출자금 입금','/minutes/sign_login':'전자서명 로그인','/signup':'조합원 가입','/join':'조합원 가입신청서','/membermanage':'조합원 관리','/privacy':'개인정보 처리방침','/terms':'이용약관',
    '/guardian_consent':'법정대리인 동의','/auth_broker_start':'로그인','/auth_broker_complete':'로그인 완료'
  };
  if(labels[value])return labels[value];
  if(value==='/erp'||value.startsWith('/erp/'))return 'ERP';
  if(p.id==='auth'&&value!=='/')return '인증';
  return '';
}

// A link unfurler never needs an account, a minute lookup, or the free-form
// title. Reconstruct only the meeting kind and ordinal from a closed grammar.
function minuteShareCard(p,url){
  if(cleanPath(url.pathname)!=='/minutes/minutes_sign'||p.id==='unregistered'||p.id==='auth')return null;
  const q=url.searchParams,id=q.get('minuteId');
  if(q.get('review')!=='1'||q.has('erpWorkspace')||q.getAll('minuteId').length!==1
    ||!id||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return null;
  const code=q.get('card')||'';
  const match=/^(board|assembly|delegates)(?:-([1-9]\d{0,3})(c|h))?$/.exec(code);
  const kind=match?{board:'이사회',assembly:'총회',delegates:'대의원총회'}[match[1]]:'';
  const ordinal=match?.[2]?'제'+match[2]+(match[3]==='h'?'회 ':'차 '):'';
  const canonical=new URL('/minutes/minutes_sign',url.origin);
  canonical.searchParams.set('minuteId',id);
  canonical.searchParams.set('review','1');
  if(match)canonical.searchParams.set('card',code);
  return {title:kind?ordinal+kind+' 의사록':'의사록 열람·서명',canonical:canonical.href};
}

const profilePages=new Set(['/','/signup','/join','/membermanage','/erp','/erp/index','/minutes/sign_login','/pay','/rules','/coop_system','/privacy','/terms']);
function pageProfile(p,url,branding) {
  const path=cleanPath(url.pathname);
  if(!profilePages.has(path) || ['auth','unregistered','federation-public'].includes(p.id))return p;
  const fallback=(path==='/privacy'||path==='/terms')?p.name:'협동조합';
  const name=branding.coop_name?.trim()||fallback;
  return {...p,name,appName:(p.appName||p.name).replaceAll(p.name,()=>name),description:(p.description||'').replaceAll(p.name,()=>name)};
}
// Keep the main site's SEO text, verification tags and schema. Substitute only
// the marked organization fields, using the already scoped origin cache.
function mainProfileHtml(rewriter,p,url,branding,seo=null){
  const {name}=pageProfile(p,url,branding);
  const isHome=cleanPath(url.pathname)==='/';
  return rewriter
    .on('head',{element(e){e.prepend('<meta name="coop-tenant-name" content="'+esc(name)+'">',{html:true});}})
    .on('title[data-org-title]',{element(e){e.setInnerContent(e.getAttribute('data-org-title').replace('{name}',()=>name));}})
    .on('meta[data-org-title],link[data-org-title]',{element(e){
      e.setAttribute(e.tagName==='link'?'title':'content',esc(e.getAttribute('data-org-title').replace('{name}',()=>name)));
    }})
    .on('#siteBrandName,#opsContactOrgName,[data-public-coop-name]',{element(e){e.setInnerContent(name);}})
    .on('script[data-org-schema]',{element(e){
      const origin=url.origin+'/';
      const schema=buildOrgSchema(origin,name,e.getAttribute('data-org-schema'),seo,isHome);
      e.setInnerContent(JSON.stringify(schema).replaceAll('<','\\u003c'),{html:true});
    }});
}
function headMetadata(p,url,branding={},card=null,seo=null){
  const pathname=cleanPath(url.pathname),blocked=noIndex(p,url.hostname,url.pathname),label=labelFor(p,url.pathname);
  p=pageProfile(p,url,branding);
  const title=card?card.title:label?`${label} | ${p.name}`:p.appName;
  const description=card?p.name+' · 의사록 열람 및 전자서명':label?`${p.name} ${label} 페이지입니다.`:p.description;
  const origin=p.origin||`${url.protocol}//${url.host}`;
  const canonical=card?card.canonical:origin+pathname;
  const image=branding.icon_url?origin+brandIcon('/coop-logo-icon.png',branding.icon_url):(p.imageOrigin||origin)+SUN_IMAGE+'?v='+VERSION;
  const icon=branding.icon_url?'<link rel="icon" type="image/png" sizes="512x512" href="'+brandIcon('/coop-favicon.png',branding.icon_url)+'">':'<link rel="icon" type="image/svg+xml" href="'+SUN_ICON+'">';
  const meta=(kind,name,value)=>`<meta ${kind}="${name}" content="${esc(value)}">`;
  let result='<meta charset="utf-8"><title>'+esc(title)+'</title>'
    +'<link rel="canonical" href="'+esc(canonical)+'">'
    +meta('name','robots',blocked?NOINDEX:'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1')
    +meta('name','description',description)+meta('name','application-name',p.appName)
    +meta('name','apple-mobile-web-app-title',p.appName)+meta('name','coop-tenant-profile',p.id)
    +meta('name','coop-tenant-name',p.name)+meta('name','tenant-metadata-version',VERSION)
    +meta('property','og:type','website')+meta('property','og:site_name',p.name)+meta('property','og:title',title)
    +meta('property','og:description',description)+meta('property','og:url',canonical)+meta('property','og:image',image)
    +meta('property','og:image:type','image/png')+meta('property','og:image:width','512')+meta('property','og:image:height','512')
    +meta('property','og:image:alt',p.name+(branding.icon_url?' 로고':' 태양'))+meta('name','twitter:card','summary')
    +meta('name','twitter:title',title)+meta('name','twitter:description',description)+meta('name','twitter:image',image)
    +icon+'<link rel="apple-touch-icon" href="'+esc(image)+'">';
  if(!blocked&&p.naver)result+=meta('name','naver-site-verification',p.naver);
  if(!blocked&&p.feedOrigin)result+='<link rel="alternate" type="application/rss+xml" title="'+esc(p.name)+' RSS" href="'+p.feedOrigin+'/rss.xml">';
  if(!blocked)result+='<script type="application/ld+json">'+JSON.stringify(buildOrgSchema(origin+'/',p.name,image,seo,pathname==='/')).replaceAll('<','\\u003c')+'</script>';
  return result;
}

function addProfileHeaders(headers,p,blocked,revalidate=true){
  headers.set('X-Tenant-Metadata-Version',VERSION);
  headers.set('X-Tenant-Profile',p.id);
  if(revalidate)headers.set('Cache-Control','public, max-age=0, must-revalidate');
  if(p.id.startsWith('citizen'))headers.set('X-Citizen-Brand-Version',VERSION);
  if(blocked)headers.set('X-Robots-Tag',NOINDEX);
}

function withProfileHeaders(response,p,blocked,headRequest=false,revalidate=false){
  const headers=new Headers(response.headers);
  if(revalidate)headers.delete('etag');
  headers.delete('content-length');addProfileHeaders(headers,p,blocked,revalidate);
  return new Response(headRequest?null:response.body,{status:response.status,statusText:response.statusText,headers});
}

class RemoveElement{element(element){element.remove();}}

function federationResponse(request,response){
  const url=new URL(request.url),p=profile('federation-public','연합회 현황판','연합회 현황판','조합원·출자금·운영 발전소와 발전량 집계를 확인하는 공개 현황판입니다.',url.origin);
  if(request.method==='HEAD')return withProfileHeaders(response,p,true,true,true);
  const rewritten=new HTMLRewriter()
    .on('head',{element(e){e.prepend(headMetadata(p,url)+'<meta name="federation-public-head" content="1.0.0">',{html:true});}})
    .on('head title, head link[rel="canonical"], head link[rel*="icon"], head link[rel="alternate"][type="application/rss+xml"], head script[type="application/ld+json"]',new RemoveElement())
    .on('head meta',{element(e){const n=(e.getAttribute('name')||e.getAttribute('property')||'').toLowerCase();if(e.hasAttribute('charset')||n.startsWith('og:')||n.startsWith('twitter:')||['robots','description','keywords','application-name','apple-mobile-web-app-title','coop-tenant-profile','coop-tenant-name','tenant-metadata-version','federation-public-head'].includes(n))e.remove();}}).transform(response);
  return withProfileHeaders(rewritten,p,true,false,true);
}

// Keep normal scripts, social popups, PDF workers and preview frames usable.
// Public homepage previews may be embedded by the registered ERP hosts only;
// private screens cannot be framed by another origin.
function secureResponse(request,response){
  const url=new URL(request.url),headers=new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('X-Coop-Security-Version',SECURITY_VERSION);
  const portal=COOPCO_HOSTS.has(url.hostname)||url.pathname===COOPCO_CONNECT;
  const privatePath=portal||noIndex(getProfile(url.hostname),url.hostname,url.pathname)||url.pathname.startsWith('/ai/');
  const recoveryRedirect=response.status===303&&headers.get('Location')===OAUTH_RECOVERY_URL;
  headers.set('Referrer-Policy',privatePath||recoveryRedirect?'no-referrer':'strict-origin-when-cross-origin');
  if(url.protocol==='https:')headers.set('Strict-Transport-Security','max-age=86400');
  // Keep automatic analytics scripts off the invitation form, including its .html alias.
  if(cleanPath(url.pathname).toLowerCase()===INSTRUCTOR_REGISTRATION){
    headers.set('Cache-Control','no-store, no-transform');
    headers.set('X-Robots-Tag',NOINDEX);
  }
  if((headers.get('Content-Type')||'').toLowerCase().includes('text/html')){
    const parents=privatePath?"'self'":
      "'self' "+[...HOST_PROFILES.keys()].filter(h=>h!=='auth.coopco.kr').map(h=>'https://'+h).join(' ');
    headers.set('Content-Security-Policy',`base-uri 'self'; object-src 'none'; frame-ancestors ${parents}`);
    if(portal){
      const images=COOPCO_HOSTS.has(url.hostname)?"'self' blob:":"'self'";
      headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src "+images+"; connect-src 'self' https://ifdqlwxgqgsvnawmhlfc.supabase.co; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
      headers.set('Cache-Control','no-store, no-transform');
    }
    if(privatePath)headers.set('X-Frame-Options','SAMEORIGIN');
  }
  enforceStaticAssetCache(request,url,response.status,headers);
  return new Response(request.method==='HEAD'?null:response.body,{status:response.status,statusText:response.statusText,headers});
}

// Workers Assets gives each representation a BLAKE3 asset ETag. Treat only
// a version that names the bytes served as immutable, not an arbitrary ?v=.
// An old pin that no longer matches stays on revalidation, and legacy maps
// can still serve an older file with its own matching ETag.
function enforceStaticAssetCache(request,url,status,headers){
  if(!['GET','HEAD'].includes(request.method)||![200,304].includes(status))return;
  const type=(headers.get('Content-Type')||'').toLowerCase();
  if(type.includes('text/html')||url.pathname.startsWith('/api/'))return;
  const hub=COOPCO_HOSTS.has(url.hostname);
  if(hub&&(!COOPCO_ASSETS.has(url.pathname)||!coopcoBootAsset(request)||!/[.](js|css)$/.test(url.pathname)))return;
  const staticPath=/^\/(?:erp\/|minutes\/|shared\/|vote\/|assets\/)[\w./-]+\.(?:m?js|css|woff2?|ttf|otf)$/.test(url.pathname)
    || hub || ['/style.css','/telegram_bot.js','/footer.js','/home_patch_note.js',
      '/demos/sun-income-village/app.js','/demos/sun-income-village/styles.css'].includes(url.pathname);
  if(!staticPath
    ||(type&&!/(?:javascript|ecmascript|text\/css|font|opentype|truetype|octet-stream)/.test(type)))return;
  const params=[...url.searchParams];
  if(params.length!==1||params[0][0]!=='v')return;
  const tag=params[0][1].match(/^cf-([a-f0-9]{32})$/)?.[1];
  if(!tag||headers.get('ETag')!=='"'+tag+'"'||/\b(?:private|no-store)\b/i.test(headers.get('Cache-Control')||'')
    ||headers.has('Set-Cookie')||/\b(?:cookie|authorization)\b/i.test(headers.get('Vary')||''))return;
  headers.set('Cache-Control','public, max-age=31536000, immutable');
}

// Register the partner banner on the same streaming pass as the site's
// branding. Do not parse the entire portal a second time for the banner.
function coopcoMemberBanner(request,response,env,url){
  if(env.COOPCO_MEMBER_BANNER!=='verified-20261201'||url.protocol!=='https:'||
    !validPortal(url.origin)||!/^\/membermanage(?:\.html)?$/.test(url.pathname)||
    request.method!=='GET'||!response.ok||!(response.headers.get('content-type')||'').includes('text/html'))return null;
  const fragment=new URLSearchParams({action:'start',source:url.origin,next:'/'});
  return new HTMLRewriter()
    .on('[data-coopco-banner] a',{element(e){e.setAttribute('data-coopco-href','https://coopco.kr'+COOPCO_CONNECT+'#'+fragment);}});
}

// The build imports only the public, pre-authentication HTML templates.
// No response, tenant data, user fields, or headers are shared between requests.
function entryKind(request,url) {
  if(request.method!=='GET'||url.search||request.headers.has('range')||
     request.headers.has('if-match')||request.headers.has('if-unmodified-since')||
     request.headers.has('if-modified-since')||request.headers.has('if-none-match'))return '';
  if(COOPCO_HOSTS.has(url.hostname))return url.pathname==='/'?'portal':'';
  if(url.pathname==='/erp/')return 'erp';
  const profile=getProfile(url.hostname);
  // Only the plain portal entry. Keep callback/deep links and conditional
  // requests on the asset route, and run all per-host transforms as usual.
  if(url.pathname==='/membermanage'&&isPublic(profile,url.hostname))return 'member';
  return url.pathname==='/'&&isPublic(profile,url.hostname)?'home':'';
}
async function entryHtml(kind) {
  if(kind==='home')return (await import('./index.html')).default;
  if(kind==='erp')return (await import('./erp/index.html')).default;
  if(kind==='portal')return (await import('./coopco/index.html')).default;
  if(kind==='member')return (await import('./membermanage.html')).default;
}
async function entryAsset(request,env,kind){
  if(kind){
    try{
      const source=await entryHtml(kind);
      if(typeof source==='string'&&source.length>0)
        return new Response(source,{headers:{'Content-Type':kind==='member'?'text/html; charset=utf-8':'text/html','Cache-Control':'public, max-age=0, must-revalidate','X-Coop-Entry-Version':kind==='member'||kind==='portal'?'20261217.1':'20261212.1'}});
    }catch{ /* Older hosts without template imports keep the static asset path. */ }
  }
  return env.ASSETS.fetch(request);
}
async function entryAndBrand(request,assetRequest,env,ctx,url) {
  const kind=entryKind(request,url);
  const brand=kind?brandForHtml(request,env,ctx):null;
  const response=await entryAsset(assetRequest,env,kind);
  return {response,brand};
}
async function coopcoRoute(request,env,url){
  const common={'X-Robots-Tag':NOINDEX,'Cache-Control':'no-store'};
  const plain=(value,status)=>new Response(value,{status,headers:{...common,'Content-Type':'text/plain; charset=utf-8'}});
  if(!['GET','HEAD'].includes(request.method))return plain('Method Not Allowed\n',405);
  const pages=['/','/coopco','/coopco/','/coopco/index','/coopco/index.html','/auth_callback'];
  if(url.pathname==='/robots.txt')return plain(PRIVATE_ROBOTS,200);
  if(!pages.includes(url.pathname)&&!COOPCO_ADMIN_PAGES.has(url.pathname)&&!COOPCO_ASSETS.has(url.pathname))return plain('Not Found\n',404);
  if(url.hostname==='www.coopco.kr'||url.protocol!=='https:'){
    const target=new URL(url.href);target.hostname='coopco.kr';target.protocol='https:';
    // Never forward credentials from the noncanonical host or cleartext URL.
    target.search='';target.port='';
    return new Response(null,{status:url.hostname==='www.coopco.kr'?301:308,headers:{...common,Location:target.href}});
  }
  const adminPage=COOPCO_ADMIN_PAGES.has(url.pathname);
  const page=pages.includes(url.pathname)||adminPage;
  const target=new URL(url.href);
  if(page){target.pathname=adminPage?'/coopco/external_upload':'/coopco/';target.search='';}
  else if(COOPCO_LAZY_LEGACY.has(url.pathname+url.search)){
    target.pathname=COOPCO_LAZY_LEGACY.get(url.pathname+url.search);target.search='';
  }
  const response=await entryAsset(new Request(target,{method:request.method}),env,entryKind(request,url));
  if(!response.ok || (page && !(response.headers.get('Content-Type')||'').includes('text/html')))
    return plain('Not Found\n',404);
  const headers=new Headers(response.headers);
  for(const [key,value] of Object.entries(common))headers.set(key,value);
  if(!page&&coopcoBootAsset(request))headers.set('Cache-Control','public, max-age=300');
  // Cache only the exact, fingerprinted, public SDK; not HTML or any data.
  if(url.pathname+url.search===COOPCO_SDK_PIN&&/javascript/i.test(headers.get('Content-Type')||''))
    headers.set('Cache-Control','public, max-age=86400, immutable');
  if(url.pathname==='/coopco/sw.js')headers.set('Service-Worker-Allowed','/');
  const shaped=new Response(response.body,{status:response.status,headers});
  if(page&&!adminPage&&request.method==='GET'&&env.COOPCO_EXTERNAL_MEMBER_UI==='true')
    return new HTMLRewriter().on('body',{element(e){e.setAttribute('data-external-coops','enabled');}}).transform(shaped);
  return shaped;
}

async function coopcoHandoffRoute(request,env,url){
  const headers={'Cache-Control':'no-store','X-Robots-Tag':NOINDEX,'Referrer-Policy':'no-referrer'};
  if(url.protocol!=='https:'||url.search||
    (!validPortal(url.origin)&&url.origin!=='https://coopco.kr')||
    !['GET','HEAD'].includes(request.method))
    return new Response('Not Found\n',{status:404,headers});
  const html=url.pathname===COOPCO_CONNECT;
  const hubPage=html&&url.hostname==='coopco.kr';
  const asset=new URL(hubPage?'/coopco/':html?'/coopco/connect':url.pathname,url.origin);
  const [response,portals]=await Promise.all([
    env.ASSETS.fetch(new Request(asset,{method:request.method})),html?coopcoPortals():null
  ]);
  if(html&&!portals)return new Response('연결 주소를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.',{status:503,headers});
  if(html&&!hubPage&&!portals.includes(url.origin))return new Response('Not Found',{status:404,headers});
  if(!response.ok)return new Response('Not Found\n',{status:404,headers});
  const merged=new Headers(response.headers);
  for(const [name,value] of Object.entries(headers))merged.set(name,value);
  if(!html&&coopcoBootAsset(request))merged.set('Cache-Control','public, max-age=300');
  const shaped=new Response(response.body,{status:response.status,headers:merged});
  if(!html||request.method!=='GET')return shaped;
  // Activate the inert script only for this entry, before the deferred app.
  const rewriter=new HTMLRewriter().on('head',{element(e){
    e.prepend('<meta name="coopco-portals" content="'+portals.join(' ')+'">',{html:true});
  }});
  if(hubPage)rewriter.on('head template[data-coopco-connect-script]',{
    element(e){e.removeAndKeepContent();}
  });
  if(hubPage&&env.COOPCO_EXTERNAL_MEMBER_UI==='true')
    rewriter.on('body',{element(e){e.setAttribute('data-external-coops','enabled');}});
  const changed=rewriter.transform(shaped);
  changed.headers.delete('etag');
  changed.headers.delete('content-length');
  return changed;
}

// Only the preview iframe uses these two modules. Keep its original parser/defer order.
function skipHomeEditor(url){
  return ['/', '/index', '/index.html'].includes(url.pathname)&&url.searchParams.get('home_preview')!=='1';
}
// Only pages using the shared ES module client. Keep the client factory, upload
// guard and tenant headers unchanged. Pin the same SDK as the home/ERP shell.
// Register the map before any modulepreload; defer runs before the page module.
const CLIENT_ENTRIES=new Set([
  '/member_audit','/minutes/minutes_view','/minutes/minutes_sign',
  '/minutes/meeting_workspace','/minutes/admin_minutes',
  '/minutes/meeting_attendance','/minutes/assembly_proxy'
]);
const CLIENT_HEAD=`<script src="/erp/assets/vendor/supabase-js-2.112.2.a57ec93710be.js?v=cf-a90ee5bc1eac40e5b2526befd4c35c07" integrity="sha384-B2duOBIryCXbX4eDE4BdJwtNkQMRQde3o6IsjfPW28E6aH1CYE96hHeZRG3zY56O" crossorigin="anonymous" defer></script>
<script type="importmap">{"imports":{"https://esm.sh/@supabase/supabase-js@2.112.2":"/erp/workspace_sdk_bridge.js?v=cf-13c431612ca15483cc664967a7651c42","/shared/checked_upload.js?v=20261004-1":"/shared/checked_upload.js?v=cf-e7a0020ad625d4f6c57b0164ad1ef20d","/shared/supabase-client.js":"/shared/supabase-client.js?v=cf-f3234c86ebfeb41b5de46ab158a5f57b"}}</script>
<link rel="modulepreload" href="/erp/workspace_sdk_bridge.js?v=cf-13c431612ca15483cc664967a7651c42" integrity="sha384-O9tEfv8C75clGbk/QT9GDIvMi7tZhqIkTkg2/VEzPGgSeUVoFlLMLCd6GinEsK1I" crossorigin="anonymous">
<link rel="modulepreload" href="/shared/checked_upload.js?v=cf-e7a0020ad625d4f6c57b0164ad1ef20d" integrity="sha384-tJ3YiLPOSOzoJuLHE/aQaoCNgseXZ1x2XPEhGXlGiLZZ6zdDRWRrM6hbsho/gUcv" crossorigin="anonymous">
<link rel="modulepreload" href="/shared/supabase-client.js?v=cf-f3234c86ebfeb41b5de46ab158a5f57b" integrity="sha384-Dd/jGUFTli6miG2/kpvAJys1HTyDnEVLRwLQ7yRYa5Llzh7UCTKSJglgWKS+nIYe" crossorigin="anonymous">`;
function needsClient(url){
  const path=cleanPath(url.pathname);
  return CLIENT_ENTRIES.has(path)||VOTE_CLIENT_ENTRIES.has(path);
}
function homeScripts(rewriter,url){
  if(needsClient(url)){
    rewriter.on('head meta[charset]',{element(e){e.after(CLIENT_HEAD,{html:true});}});
  }
  return skipHomeEditor(url)?rewriter.on('script[data-home-editor]',new RemoveElement()):rewriter;
}

const OAUTH_RECOVERY_URL='https://auth.coopco.kr/auth_broker_complete#recover';
async function routeRequest(request,env,ctx){
  const url=new URL(request.url),hostname=host(url.hostname),p=getProfile(hostname);
  // An expired OAuth flow has lost its per-site redirect. Intercept only
  // these Supabase errors at the default Site URL, before requesting home data.
  if((hostname==='www.yonginsolar.kr'||hostname==='yonginsolar.kr')&&url.pathname==='/'&&
      (request.method==='GET'||request.method==='HEAD')&&url.searchParams.has('error')&&
      ['bad_oauth_state','flow_state_not_found','flow_state_expired','flow_state_already_used'].includes(url.searchParams.get('error_code'))){
    return new Response(null,{status:303,headers:{
      'Location':OAUTH_RECOVERY_URL,
      'Cache-Control':'private, no-store','X-Robots-Tag':NOINDEX,'Referrer-Policy':'no-referrer'
    }});
  }
  if(url.pathname===COOPCO_CONNECT)return coopcoHandoffRoute(request,env,url);
  if(COOPCO_HOSTS.has(hostname))return coopcoRoute(request,env,url);
  if(url.pathname==='/shared/coopco_promo_blocks.js'&&['GET','HEAD'].includes(request.method)){
    const retained=COOPCO_LAZY_LEGACY.get(url.pathname+url.search);
    if(retained){
      const target=new URL(retained,url);const response=await env.ASSETS.fetch(new Request(target,request));
      return p.passThrough?response:withProfileHeaders(response,p,true,request.method==='HEAD');
    }
  }
  if(validPortal(url.origin)&&['/coopco/coopco_handoff_v7.js','/coopco/coopco_sector_v1.css','/coopco/coopco_handoff.js','/coopco/coopco_handoff_v5.js','/coopco/coopco.css'].includes(url.pathname)){
    const target=new URL(url);
    target.pathname=COOPCO_LAZY_LEGACY.get(url.pathname+url.search)||url.pathname;
    target.search='';
    return coopcoHandoffRoute(request,env,target);
  }
  // ERP and the isolated upload page share only the pure workbook parser.
  if(/^\/coopco(?:\/|$)/.test(url.pathname)&&url.pathname!=='/coopco/external_workbook.js')
    return new Response('Not Found\n',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':NOINDEX}});
  if(hostname==='www.hcrec.kr'){
    const target=new URL(request.url);target.hostname='hcrec.kr';target.protocol='https:';
    return Response.redirect(target.href,308);
  }
  if(url.pathname===PORTONE_REVIEW)return portoneReview(request,url);
  if(url.pathname==='/api/signup/referral-search'||url.pathname==='/api/join/referral-search')return signupReferralSearch(request,env,url,hostname);
  if(hostname==='erp.hcrec.kr'&&['/','/index','/index.html'].includes(url.pathname)){
    const target=new URL(request.url);target.pathname='/erp/';target.protocol='https:';
    return Response.redirect(target.href,307);
  }
  const legacyErp=legacyErpRedirect(request,url,hostname);
  if(legacyErp)return legacyErp;
  const aiRoute = url.pathname === '/ai/mcp' ? '/mcp/' + hostname
    : /^\/ai\/oauth\/(register|authorize|token)$/.test(url.pathname) ? '/oauth/' + hostname + '/' + url.pathname.split('/').pop()
    : url.pathname === '/.well-known/oauth-protected-resource/ai/mcp' ? '/.well-known/oauth-protected-resource/mcp/' + hostname
    : url.pathname === '/.well-known/oauth-authorization-server/ai/oauth' ? '/.well-known/oauth-authorization-server/oauth/' + hostname : null;
  if(aiRoute){
    if(p.id==='unregistered'||p.id==='auth')return new Response('Not Found',{status:404,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
    const target=new URL('https://ifdqlwxgqgsvnawmhlfc.supabase.co/functions/v1/erp-ai'+aiRoute);
    target.search=url.search;
    const forwarded=new Headers();
    for(const key of ['Authorization','Content-Type','Accept','Origin','MCP-Protocol-Version']){
      const value=request.headers.get(key);if(value)forwarded.set(key,value);
    }
    const upstream=await fetch(target,{method:request.method,headers:forwarded,
      body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});
    const headers=new Headers(upstream.headers);headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex,nofollow');
    headers.delete('Set-Cookie');
    return new Response(upstream.body,{status:upstream.status,headers});
  }
  if(url.pathname==='/coop-branding.json'){
    const value=await publicBrand(request,env);
    const response=textResponse(request,JSON.stringify(value),'application/json; charset=utf-8',p.id==='unregistered'||p.id==='auth'?404:200);
    // The tenant-keyed internal lookup cache is independent of client/API caching.
    response.headers.set('Cache-Control','no-store');
    return response;
  }
  if(['/coop-favicon.png','/coop-logo-icon.png','/favicon.ico','/apple-touch-icon.png'].includes(url.pathname)){
    const {value:branding}=await brandForHtml(request,env,ctx);
    if(branding.icon_url){try{const r=await fetch(branding.icon_url,{redirect:'manual',signal:AbortSignal.timeout(4000)});if(r.ok&&(r.headers.get('content-type')||'').startsWith('image/png')){
      const branded=withProfileHeaders(r,p,false,request.method==='HEAD');
      branded.headers.set('Cache-Control',url.searchParams.get('v')===brandIconVersion(branding.icon_url)?'public, max-age=86400, immutable':'public, max-age=60');
      return branded;
    }}catch(_){/* Keep the local fallback usable without following a redirect. */}}
    const iconUrl=new URL(request.url);iconUrl.pathname=SUN_IMAGE;iconUrl.search='';
    const fallback=await env.ASSETS.fetch(new Request(iconUrl,request));
    const headers=new Headers(fallback.headers);headers.set('Cache-Control','public, max-age=60');
    return new Response(fallback.body,{status:fallback.status,statusText:fallback.statusText,headers});
  }
  if(cleanPath(url.pathname)==='/erp/federation'&&['GET','HEAD'].includes(request.method)){
    const response=await env.ASSETS.fetch(request);
    if((response.headers.get('content-type')||'').toLowerCase().includes('text/html'))return federationResponse(request,response);
    return response;
  }
  // Preserve pinned SRI contracts without refreshing existing ERP drafts.
  if(url.pathname==='/erp/member_capital_workbook.js'&&['1.5.1','1.5.2','1.5.3','1.5.4'].includes(url.searchParams.get('v'))&&['GET','HEAD'].includes(request.method)){
    const target=new URL(request.url);target.pathname='/erp/member_capital_workbook_'+url.searchParams.get('v').replaceAll('.','_')+'_legacy.js';target.search='';
    const response=await env.ASSETS.fetch(new Request(target,request));
    return p.passThrough?response:withProfileHeaders(response,p,noIndex(p,hostname,url.pathname),request.method==='HEAD');
  }
  if(url.pathname==='/erp/admin_member_dashboard.js'&&url.searchParams.get('v')==='20261104-region-list-1'&&['GET','HEAD'].includes(request.method)){
    const target=new URL(request.url);target.pathname='/erp/admin_member_dashboard_20261104_legacy.js';target.search='';
    const response=await env.ASSETS.fetch(new Request(target,request));
    return p.passThrough?response:withProfileHeaders(response,p,noIndex(p,hostname,url.pathname),request.method==='HEAD');
  }
  if(url.pathname==='/erp/admin_member_site.js'&&url.searchParams.get('v')==='20261026-external-read-2'&&['GET','HEAD'].includes(request.method)){
    const target=new URL(request.url);target.pathname='/erp/admin_member_site_20261026_legacy.js';target.search='';
    const response=await env.ASSETS.fetch(new Request(target,request));
    return p.passThrough?response:withProfileHeaders(response,p,noIndex(p,hostname,url.pathname),request.method==='HEAD');
  }
  if(url.pathname==='/erp/admin_member_site.js'&&url.searchParams.get('v')==='20261109-sunlit-1'&&['GET','HEAD'].includes(request.method)){
    const target=new URL(request.url);target.pathname='/erp/admin_member_site_20261109_sunlit_legacy.js';target.search='';
    const response=await env.ASSETS.fetch(new Request(target,request));
    return p.passThrough?response:withProfileHeaders(response,p,noIndex(p,hostname,url.pathname),request.method==='HEAD');
  }
  if(['GET','HEAD'].includes(request.method)){
    const version=url.searchParams.get('v');
    const retainedEditor={
      '/shared/number_input.js?cf-d59128de986f025267989eb4386a75e0':'/shared/number_input_20261224_legacy.js',
      '/erp/instructor_module_v1.js?cf-7224fe866f2eb9a38ecf1a5bfeafe544':'/erp/instructor_module_v1_20261224_legacy.js',
      '/erp/coop_certificate_setup.js?20261110-write-lock':'/erp/coop_certificate_setup_20261224_legacy.js',
      '/shared/member_information_v2.js?cf-41cc9cf772283bee9c821a3ccd21c583':'/shared/member_information_v2_20261224_legacy.js',
      '/shared/public_signup_form_v1.js?cf-3d679cfde5c19cf7411b45bedadca08f':'/shared/public_signup_form_v1_20261224_legacy.js',
      '/erp/instructor_module_v1.js?cf-4f3c93a7b3448d61dad2ca2291039428':'/erp/instructor_module_v1_20261223_legacy.js',
      '/erp/admin_member_site_platform_v12.js?cf-46414b3c0c8379bba92c3eb9531a5d2f':'/erp/admin_member_site_platform_v12_20261223_legacy.js',
      '/shared/number_input.js?1':'/shared/number_input_20261216_legacy.js',
      '/shared/number_input.js?cf-9d0e902fa4552f982b9587b4e926572a':'/shared/number_input_20261216_legacy.js',
      '/shared/number_input.js?cf-c41a12da1b6abbd9424d307ece0c7b7e':'/shared/number_input_20261223_legacy.js',
      '/shared/number_input.js?cf-ff74a778597cd02b07cc2352995a8c2d':'/shared/number_input_20261223_legacy.js',
      '/shared/number_input.js?cf-9dfd9f03c14575a41b907c59018cd55c':'/shared/number_input_20261223_legacy.js',
      '/shared/home_progressive.js?20261023-3':'/shared/home_progressive_20261023_legacy.js',
      '/shared/home_preview_editor.js?20261109-photo-intent-1':'/shared/home_preview_editor_20261109_intent_legacy.js',
      '/shared/public_power_monitor.js?20261007-4':'/shared/public_power_monitor_20261007_legacy.js',
      '/shared/public_power_monitor.js?20261109-1':'/shared/public_power_monitor_20261109_legacy.js',
      '/shared/public_power_monitor.js?20261109-plant-details-1':'/shared/public_power_monitor_20261109_plant_details_legacy.js',
      '/erp/admin_member_assets.js?20261109-photo-return-1':'/erp/admin_member_assets_20261109_return_legacy.js',
      '/erp/admin_member_assets.js?20261109-photo-return-2':'/erp/admin_member_assets_20261109_return_legacy.js',
      '/erp/admin_member_site.js?20261109-editor-continuity-1':'/erp/admin_member_site_20261109_continuity_legacy.js',
      '/erp/home_visual_editor.js?20261109-photo-return-1':'/erp/home_visual_editor_20261109_return_legacy.js',
      '/shared/home_preview_editor.js?20261109-photo-return-1':'/shared/home_preview_editor_20261109_return_legacy.js',
      '/erp/admin_member_assets.js?20261109-photo-navigation-1':'/erp/admin_member_assets_20261109_navigation_legacy.js',
      '/erp/home_visual_editor.js?20261109-photo-navigation-1':'/erp/home_visual_editor_20261109_navigation_legacy.js',
      '/shared/home_preview_editor.js?20261109-photo-navigation-1':'/shared/home_preview_editor_20261109_navigation_legacy.js',
      '/erp/admin_member_assets.js?20261109-editor-continuity-1':'/erp/admin_member_assets_20261109_continuity_legacy.js',
      '/erp/home_visual_editor.js?20261109-editor-continuity-1':'/erp/home_visual_editor_20261109_continuity_legacy.js',
      '/shared/home_preview_editor.js?20261109-editor-continuity-1':'/shared/home_preview_editor_20261109_continuity_legacy.js',
      '/erp/admin_member_assets.js?20261109-editor-usability-1':'/erp/admin_member_assets_20261109_usability_legacy.js',
      '/erp/admin_member_site.js?20261109-editor-usability-1':'/erp/admin_member_site_20261109_usability_legacy.js',
      '/erp/home_visual_editor.js?20261109-editor-usability-1':'/erp/home_visual_editor_20261109_usability_legacy.js',
      '/shared/home_preview_editor.js?20261109-editor-usability-1':'/shared/home_preview_editor_20261109_usability_legacy.js',
      '/erp/admin_member_assets.js?20261109-photo-safety-1':'/erp/admin_member_assets_20261109_photo_safety_legacy.js',
      '/erp/admin_member_site.js?20261109-photo-safety-1':'/erp/admin_member_site_20261109_photo_safety_legacy.js',
      '/erp/home_visual_editor.js?20261022-help-1':'/erp/home_visual_editor_20261022_help_legacy.js',
      '/erp/site_inline_editor.js?20261025-cert-intent-1':'/erp/site_inline_editor_20261025_cert_intent_legacy.js',
      '/erp/admin_member_core_v1518.js?20261122-demand-1':'/erp/admin_member_core_v1518_20261122_demand_legacy.js',
      '/erp/permission_settings.js?1.2.2':'/erp/permission_settings_legacy_v1_2_2.js',
      '/erp/dividend_workflow.js?20261120-calculated-archive-1':'/erp/dividend_workflow_20261120_archive_legacy.js',
      // Exact historical bytes for pinned pre-template-hardening clients; current URLs are unchanged.
      '/erp/capital_excel_import.js?1.1.0':'/erp/capital_excel_import_1_1_0_legacy.js',
      '/erp/member_bank_import.js?1.2.1':'/erp/member_bank_import_1_2_1_legacy.js',
      '/erp/member_capital_workbook_v158.js?1.5.8':'/erp/member_capital_workbook_1_5_8_legacy.js',
      '/erp/member_capital_workbook_v159.js?1.5.9':'/erp/member_capital_workbook_1_5_9_legacy.js',
    }[url.pathname+'?'+version];
    if(retainedEditor){
      const target=new URL(request.url);target.pathname=retainedEditor;target.search='';
      const response=await env.ASSETS.fetch(new Request(target,request));
      return p.passThrough?response:withProfileHeaders(response,p,noIndex(p,hostname,url.pathname),request.method==='HEAD');
    }
    const legacyPath=url.pathname==='/erp/admin_member_site.js'&&version==='20261109-enhancements-1'
      ? '/erp/admin_member_site_20261109_enhancements_legacy.js'
      : version==='1.0.0'&&['/shared/home_enhancements.js','/shared/home_enhancements.css'].includes(url.pathname)
        ? url.pathname.replace(/\.(js|css)$/,'_1_0_0_legacy.$1') : '';
    if(legacyPath){
      const target=new URL(request.url);target.pathname=legacyPath;target.search='';
      const response=await env.ASSETS.fetch(new Request(target,request));
      return p.passThrough?response:withProfileHeaders(response,p,noIndex(p,hostname,url.pathname),request.method==='HEAD');
    }
  }
  if(isPublic(p,hostname)&&['GET','HEAD'].includes(request.method)){
    if(url.pathname==='/sitemap.xml'){
      const feed=await publicFeedData(p,url);
      return textResponse(request,buildDynamicSitemap(p,feed),'application/xml; charset=utf-8');
    }
    if(url.pathname==='/rss.xml'||url.pathname==='/feed.xml'){
      const feed=await publicFeedData(p,url);
      return textResponse(request,buildDynamicRss(p,feed),'application/rss+xml; charset=utf-8');
    }
  }
  const minuteCard=minuteShareCard(p,url);
  if(p.passThrough&&!minuteCard&&cleanPath(url.pathname)!=='/join'){
    const seoPromise=request.method==='GET'?seoForHtml(request,ctx):null;
    const {response,brand}=await entryAndBrand(request,request,env,ctx,url);
    if(request.method!=='GET'||!(response.headers.get('content-type')||'').includes('text/html'))return response;
    const [{value:branding,mode},seo]=await Promise.all([brand||brandForHtml(request,env,ctx),seoPromise]);
    let banner=coopcoMemberBanner(request,response,env,url);
    if(profilePages.has(cleanPath(url.pathname)))banner=mainProfileHtml(banner||new HTMLRewriter(),p,url,branding,seo);
    if(!branding.icon_url){
      if(banner||skipHomeEditor(url)||needsClient(url)){
        const home=homeScripts(banner||new HTMLRewriter(),url).transform(response);
        home.headers.delete('etag');home.headers.delete('content-length');
        return markHtmlBrand(home,mode);
      }
      return markHtmlBrand(response,mode);
    }
    const icon=brandIcon('/coop-favicon.png',branding.icon_url),touch=brandIcon('/coop-logo-icon.png',branding.icon_url);
    const rewritten=homeScripts(banner||new HTMLRewriter(),url).on('head',{element(e){e.prepend('<link rel="icon" type="image/png" sizes="512x512" href="'+icon+'"><link rel="apple-touch-icon" href="'+touch+'">',{html:true});}}).on('head link[rel*="icon"]',new RemoveElement()).transform(response);
    rewritten.headers.delete('etag');rewritten.headers.delete('content-length');return markHtmlBrand(rewritten,mode);
  }

  if(p.id==='hwaseong'&&isPublic(p,hostname)){
    if(url.pathname==='/robots.txt')return textResponse(request,HWASEONG_ROBOTS,'text/plain; charset=utf-8');
    if(url.pathname==='/sitemap.xml')return textResponse(request,HWASEONG_SITEMAP,'application/xml; charset=utf-8');
    if(url.pathname==='/rss.xml'||url.pathname==='/feed.xml')return textResponse(request,HWASEONG_RSS,'application/rss+xml; charset=utf-8');
  }

  if(url.pathname==='/robots.txt')return textResponse(request,p.id==='citizen'&&isPublic(p,hostname)?CITIZEN_ROBOTS:PRIVATE_ROBOTS,'text/plain; charset=utf-8');
  if(url.pathname==='/sitemap.xml')return p.id==='citizen'&&isPublic(p,hostname)
    ?textResponse(request,CITIZEN_SITEMAP,'application/xml; charset=utf-8')
    :textResponse(request,'Not Found\n','text/plain; charset=utf-8',404);
  if(url.pathname==='/rss.xml'||url.pathname==='/feed.xml')return p.id==='citizen'&&isPublic(p,hostname)
    ?textResponse(request,CITIZEN_RSS,'application/rss+xml; charset=utf-8')
    :textResponse(request,'Not Found\n','text/plain; charset=utf-8',404);

  const leaf=url.pathname.split('/').pop()||'',headRequest=request.method==='HEAD';
  let assetRequest=request;
  if(!leaf.includes('.')||/\.html?$/i.test(leaf)){
    const headers=new Headers(request.headers);headers.delete('if-none-match');headers.delete('if-modified-since');
    assetRequest=new Request(request,{method:headRequest?'GET':request.method,headers});
  }
  const seoPromise=!headRequest&&request.method==='GET'?seoForHtml(request,ctx):null;
  const {response,brand}=await entryAndBrand(request,assetRequest,env,ctx,url),blocked=noIndex(p,hostname,url.pathname);
  if(!(response.headers.get('content-type')||'').toLowerCase().includes('text/html'))return withProfileHeaders(response,p,blocked,headRequest);
  if(headRequest)return withProfileHeaders(response,p,blocked,true,true);

  const [{value:branding,mode},seo]=await Promise.all([brand||brandForHtml(request,env,ctx),seoPromise]);
  const rewritten=homeScripts(coopcoMemberBanner(request,response,env,url)||new HTMLRewriter(),url)
    .on('head',{element(element){element.prepend(headMetadata(p,url,branding,minuteCard,seo),{html:true});}})
    .on('head title, head link[rel="canonical"], head link[rel*="icon"], head link[rel="alternate"][type="application/rss+xml"], head script[type="application/ld+json"]',new RemoveElement())
    .on('head meta',{element(element){
      const name=(element.getAttribute('name')||element.getAttribute('property')||'').toLowerCase();
      if(element.hasAttribute('charset')||name.startsWith('og:')||name.startsWith('twitter:')||[
        'robots','description','keywords','application-name','apple-mobile-web-app-title','naver-site-verification',
        'citizen-brand-version','coop-tenant-profile','coop-tenant-name','tenant-metadata-version'
      ].includes(name))element.remove();
    }})
    .on('script[src*="tenant_head.js"]',{element(e){
      if(!/^\/shared\/tenant_head\.js\?v=cf-[a-f0-9]{32}$/.test(e.getAttribute('src')))
        e.setAttribute('src','/shared/tenant_head.js?v=20261013-1');
    }})
    .on('#siteBrandName, #public-hero-title, #opsContactOrgName, [data-public-coop-name]',{element(element){
      if(!p.passThrough)element.setInnerContent(pageProfile(p,url,branding).name);
    }})
    .on('#public-contact-email-wrap, #public-contact-phone-wrap, #public-contact-address-wrap, #opsContactPhone, #opsContactEmail',{element(element){
      if(!p.passThrough)element.setAttribute('hidden','');
    }})
    .on('#public-contact-email, #public-contact-phone, #public-contact-address, #opsContactPhone, #opsContactEmail',{element(element){
      // Hidden text can still be collected for snippets. Remove inherited text
      // from the actual response; the page fills only its own public settings.
      if(!p.passThrough)element.setInnerContent('');
    }})
    .on('#contact, #opsContactModal, #public-contact-pending, #opsContactPending',{element(element){
      element.setAttribute('data-nosnippet','');
    }})
    .on('#about-title, #about-subtitle, #about-content, #about-list',{element(element){
      if(p.id==='hwaseong')element.setInnerContent('');
    }})
    .on('#about-img-src',{element(element){
      if(p.id==='hwaseong')element.removeAttribute('src');
    }}).transform(response);
  rewritten.headers.delete('etag');rewritten.headers.delete('content-length');addProfileHeaders(rewritten.headers,p,blocked);
  if(minuteCard)rewritten.headers.set('Cache-Control','private, no-store');
  return markHtmlBrand(rewritten,mode);
}

export default{async fetch(request,env,ctx){
  return secureResponse(request,await routeRequest(request,env,ctx));
}};
