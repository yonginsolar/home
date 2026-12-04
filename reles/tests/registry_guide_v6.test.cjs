const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const A='a104cd79-0834-4ae7-8f30-7bd65446fdce',B='b104cd79-0834-4ae7-8f30-7bd65446fdce';
const base='/erp/assets/registry-guide/resign-20261204/';

(async()=>{
 const {createRegistryMediaHandler,canReadRegistryGuide}=await import('../../supabase/functions/erp-registry-guide-media/handler.mjs');
 let reads=0,who={coop_id:A,is_active:true,runtime_profile:'standard',modules:{member_admin:true},effective_permissions:['member.admin'],base_effective_permissions:['member.admin']};
 const handle=createRegistryMediaHandler({baseUrl:'https://db.invalid',publicKey:'public',media:{[base+'s14.png']:'PRIVATE_MOCK'},
  fetcher:async(u,q)=>{reads++;assert.equal(u,'https://db.invalid/rest/v1/rpc/get_my_erp_runtime');assert.equal(q.headers['x-erp-host'],'erp.example.invalid');return new Response(JSON.stringify(who),{status:200});}});
 const request=(p={coop:A,files:[base+'s14.png']},modify={})=>handle(new Request('https://edge.invalid',{
  method:'POST',headers:{origin:'https://erp.example.invalid',authorization:'Bearer synthetic','x-erp-host':'erp.example.invalid'},body:JSON.stringify(p),...modify,
 }));
 const val=await request();assert.equal(val.status,200);assert.match(val.headers.get('cache-control'),/no-store/);
 assert.equal((await val.json()).files[base+'s14.png'],'PRIVATE_MOCK');
 assert.equal((await request({coop:B,files:[base+'s14.png']})).status,403);
 for(const off of [{is_active:false},{modules:{member_admin:false}},{effective_permissions:[]},{base_effective_permissions:[]},{runtime_profile:'site_member',module_access:{}}]){
  const old=who;who={...who,...off};assert.equal((await request()).status,403);who=old;
 }
 assert.equal(canReadRegistryGuide({...who,runtime_profile:'site_member',module_access:{member_admin:true}},A),true);
 const denied=reads;
 assert.equal((await request(undefined,{headers:{origin:'https://erp.example.invalid'}})).status,401);
 assert.equal((await request(undefined,{headers:{authorization:'Bearer synthetic',origin:'https://different.invalid','x-erp-host':'erp.example.invalid'}})).status,403);
 for(const file of ['../s14.png',base+'../s14.png','https://not-allowed.invalid/s14.png',base+'../pdf1.png'])assert.equal((await request({coop:A,files:[file]})).status,400);
 assert.equal(reads,denied);
 assert.equal((await request({coop:A,files:[base+'s10.png']})).status,404);
 assert.equal((await request(undefined,{method:'GET',body:undefined})).status,405);

 for(const file of ['registry_model.js','registry_guide_inputs.js','registry_guide_capital.js','registry_guide_v6_catalog.js','registry_guide_v6.js'])require(path.join(root,'erp',file));
 const r=global.CoopRegistryGuideV6,model=global.CoopRegistryModel;
 const a={id:'off-A',name:'한가람',role:'이사',category:'executive',is_registered:true,status:'active'},b={...a,id:'off-B',name:'정나라'},c={...a,id:'off-C',name:'홍다솜',term_start_date:'2026-12-03'};
 const state={kind:'resignation',date:'2026-12-03',selected:new Set(),follow:false,successor:''},of={officials:[a,b,c]};
 assert.equal(r.causeFor('officers',state,of).text,'');
 state.selected.add(a.id);assert.match(r.causeFor('officers',state,of).text,/한가람이 사임/);
 state.selected.add(b.id);assert.match(r.causeFor('officers',state,of).text,/한가람, 이사 정나라가 사임/);
 state.follow=true;assert.equal(r.causeFor('officers',state,of).text,'');
 state.successor=c.id;assert.match(r.causeFor('officers',state,of).text,/같은 날 이사 홍다솜이 취임/);
 assert.equal(r.causeFor('officers',{...state,date:'2026-12-04'},of).text,'');
 assert.equal(r.causeFor('capital',{}, {capital:{year:2025,cutoff:'2025-12-31',total:1050000,provisional:false}}).text,global.CoopRegistryCapitalGuide.cause({year:2025,cutoff:'2025-12-31',total:1050000,provisional:false}).text);
 const payment=global.CoopRegistryGuideInputs.payment,p={topic:'officers',entity:'ordinary',date:'2026-12-04',scope:'single',treatment:'standard'};
 assert.deepEqual([payment(p).registration,payment(p).education,payment(p).fee],[40200,8040,5000]);
 assert.equal(payment({...p,entity:'other'}).registration,null);
 assert.equal(payment({...p,scope:'other'}).fee,null);
 assert.equal(payment({...p,topic:'office'}).registration,null);
 assert.equal(model.access({coop_id:A,is_active:true,effective_permissions:['member.admin'],base_effective_permissions:[]}),false);
 const {shots,route}=global.CoopRegistryGuideCatalog;
 assert.equal(route.length,8);
 assert.equal(Object.values(shots).filter(s=>s.private).length,40);
 assert.ok(Object.values(shots).every(s=>!s.private||!fs.existsSync(path.join(root,base,s.file))));
 assert.equal(shots.f06.boxes.length,1);assert.equal(shots.s08.boxes[0].t,53.8);assert.equal(shots.s08.boxes[0].h,4.5);
 assert.ok(route[4].includes('s21_empty'));assert.deepEqual(route[7],['pdf1','s22','pdf4','s24']);
 const html=fs.readFileSync(path.join(root,'erp/registry_guide.html'),'utf8');
 let sri=0;
 for(const m of html.matchAll(/(?:src|href)="([^"]+)"[^>]*integrity="(sha384-[^"]+)"/g)){
  const f=m[1].split('?')[0],file=path.join(root,f[0]==='/'?f:'erp/'+f);
  assert.equal('sha384-'+crypto.createHash('sha384').update(fs.readFileSync(file)).digest('base64'),m[2],f);sri++;
 }
 console.log('PASS: protected media, all tenant/permission denials, cause and tax boundaries, 40 private assets, '+sri+' SRI');
})().catch(e=>{console.error(e);process.exitCode=1;});
