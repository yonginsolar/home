// Internal corporate originals. State is per active tab, never persisted.
(()=>{'use strict';
const kinds={basic:'기본 법인 서류',certification:'인증·신고·면허',periodic:'정기·유효기간 서류',other:'기타'};
const access={office_only:'사무국 전용',erp_shared:'임원·ERP 직원 공유'};
const presets={
 "기본": {
  "사업자등록증": "basic",
  "협동조합 설립(변경)신고확인증": "basic",
  "법인등기부등본": "basic",
  "통장사본": "basic"
 },
 "증명·입찰": {
  "국세 납세증명서": "periodic",
  "지방세 납세증명서": "periodic",
  "4대보험 완납증명서": "periodic",
  "중소기업확인서": "periodic",
  "경쟁입찰참가자격등록증": "certification",
  "직접생산확인증명서": "certification"
 },
 "인증·재무": {
  "사회적기업 인증서": "certification",
  "예비사회적기업 지정서": "certification",
  "표준재무제표증명": "other",
  "부가가치세 과세표준증명": "other"
 },
 "발전소": {
  "발전사업허가증": "certification",
  "사용전검사확인증": "certification",
  "사업개시 신고수리 공문": "certification",
  "전력수급계약서": "other",
  "임대차계약서": "other",
  "보험증권": "periodic"
 }
};
const coopPresets=Object.freeze({
 'a4e65bb0-aa8e-4cef-a895-cd7865a67fef':{'SW사업자 신고확인증(SWIT)':'certification'}
});
const helpers={CoopDocumentMail:["/erp/coop_document_mail_v2.js?v=cf-182f9a3c2e7f0344263366990ed9f4bb","sha384-7ms/Z28X8F39ZgpoHZyzb6XIdBmNm+A/9QvT6nF/Up2yMBb6nVkpr2fgoN7FuWuE"],CoopDocumentZip:["/erp/coop_document_zip.js?v=cf-77933d381cbdcf932952c070b75cd159","sha384-e+6B1PmweZyRv6ZuISnpDqFVm/4AV1138vRio+5B1TYmA7WyUOeTdo9zfTe3w6Lq"],CoopRegistryPreviewSheets:["/erp/registry_preview_sheets_v3.js?v=cf-c26559298e1d37901b9f6e206a6d78c0","sha384-qZW387gXEFgSe5KUSszJaUMddqBT5mWxFnsYcVk+UvRarLZi1a2t7FCTW4Vq26dC"]};
const jobs={};
function tool(name){
 if(window[name])return Promise.resolve(window[name]);
 return jobs[name]??=new Promise((resolve,reject)=>{
  const s=document.createElement('script');[s.src,s.integrity]=helpers[name];s.crossOrigin='anonymous';
  s.onerror=()=>{delete jobs[name];s.remove();reject(Error('helper'));};
  s.onload=()=>window[name]?resolve(window[name]):s.onerror();
  document.head.append(s);
 });
}
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const button=(label,fn,variant='outline-secondary')=>{
 const b=el('button','btn btn-sm btn-'+variant,label);b.type='button';b.onclick=fn;return b;
};
const row='d-flex flex-wrap align-items-center gap-2';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',dateStyle:'short'}).format(new Date());
function badge(until){
 if(!until)return ['none','기한 없음','secondary'];
 const days=(Date.parse(until)-Date.parse(today()))/86400000;
 return days<0?['expired','만료됨','danger']:days<=30?['soon','만료 임박 (D-'+days+')','warning']:['valid','유효 (~'+until+')','success'];
}
function externalUrl(raw){
 if(typeof raw!=='string'||raw.length>8192||!/^https:\/\/[^/]/i.test(raw)||/[\s\\\u0000-\u001f\u007f]/.test(raw))return null;
 try{
  const u=new URL(raw),host=u.hostname;
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>8192||host.length>253||
     !/^[a-z0-9][a-z0-9.-]*[.][a-z][a-z0-9-]*$/.test(host)||
     host.split('.').some(x=>!x||x.length>63||x.startsWith('-')||x.endsWith('-')))return null;
  return u;
 }catch{return null;}
}
function safe(name){
 return String(name).normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'_')
 .replace(/^[. ]+|[. ]+$/g,'').replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i,'_$1$2')||'서류';
}
const stamp=d=>({id:d.id,updated_at:d.updated_at});
let active;
function clear(){active?.dispose();active=null;}
function open({root,db,coop,manager,valid,onDenied}){
 if(!valid())return;
 if(active?.current()&&active.root===root)return;
 clear();
 const ctl=new AbortController(), urls=new Set();
 let dialog,preview,rows=[],name='',category='',state='',query='',busy=false;
 let plants=[],energy=false,plantFilter='';
 const plantLabel=d=>d.plant_name?(d.plant_id?d.plant_name:d.plant_name+' (등록 해제)'):'';
 const docTitle=d=>[plantLabel(d),d.title].filter(Boolean).join(' · ');
 // Compare the old national tax label as an alias without rewriting saved titles.
 const nationalTaxKey='국세납세증명서';
 function titleKey(title){
  const key=title.normalize('NFC').replace(/\s/g,'').replace(/[A-Z]/g,c=>c.toLowerCase());
  return key==='납세증명서'?nationalTaxKey:key;
 }
 const plantOptions=()=>Object.fromEntries(plants.map(t=>[t.id,t.name]));
 const inPlant=d=>!plantFilter||plantFilter===(d.plant_id||(d.plant_name?'retired':'common'));
 const selected=new Set();
 const current=()=>!ctl.signal.aborted&&root.isConnected&&valid();
 const release=url=>{if(url&&urls.delete(url))URL.revokeObjectURL(url);};
 function close(){
  preview?.abort();preview=null;
  if(!dialog)return;
  if(dialog.paper)window.CoopRegistryPreviewSheets?.clear(dialog.paper);
  release(dialog.url);dialog.close();dialog.replaceChildren();dialog.remove();dialog=null;
 }
 function dispose(){
  ctl.abort();close();urls.forEach(release);selected.clear();rows=[];visible=[];plants=[];root.replaceChildren();
 }
 active={dispose,current,root};
 const box=el('section','card p-3 gap-3 corporate-docs');
 const head=el('div',row+' corp-head'),tools=el('div','d-grid gap-2'),body=el('div'),msg=el('div','text-danger');
 const cleanup=el('div',row);
 cleanup.hidden=true;
 const heading=el(manager?'h3':'h6','fw-bold mb-0','조합 서류·확인증');
 const style=el('style','',`
 #corporateRoot .corp-bulk:not([hidden]){position:sticky;top:0;z-index:3;box-shadow:0 0 0 2px var(--bs-body-bg)}
 #corporateRoot .corp-head{justify-content:flex-end}
 #corporateRoot .corp-head>:first-child{margin-right:auto}
 #corporateRoot .corp-bulk:has(input:checked){background:var(--erp-bg,#f3f7fb)}
 #corporateRoot .corp-head button{padding-inline:9px}
 #corporateRoot .corp-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
 #corporateRoot .corp-filter{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:7px}
 #corporateRoot .corp-bulk{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:var(--erp-bg,#f3f7fb);padding:4px 8px 4px 0;border-radius:8px}
 #corporateRoot .corp-row:has(input:checked){background:color-mix(in srgb,var(--doc-accent) 8%,var(--bs-body-bg))}
 #corporateRoot .corp-row{display:grid;grid-template-columns:44px minmax(0,1fr);align-items:stretch;border-top:1px solid var(--bs-border-color)}
 #corporateRoot .corp-check{display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;cursor:pointer;gap:12px;font-size:14px;font-weight:600}
 #corporateRoot .corp-bulk .corp-check{padding:0 12px}
 #corporateRoot button.corp-data{display:block;width:100%;border:0;background:transparent;color:inherit;font:inherit;line-height:1.55;text-align:left;padding:12px 0;cursor:pointer;min-height:48px;overflow-wrap:anywhere}
 #corporateRoot .corp-title{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 9px}
 #corporateRoot .corp-title strong{font-size:16px;min-width:0;overflow-wrap:anywhere}
 #corporateRoot button.corp-data:is(:hover,:focus-visible) strong{color:var(--doc-accent);text-decoration:underline}
 #corporateRoot .corp-data .corp-file-hint{margin-top:4px}
 #corporateRoot .corp-info{display:flex;flex-direction:column;overflow:hidden;max-height:92dvh;gap:9px}
 #corporateRoot .corp-info:not([open]){display:none}
 #corporateRoot .corp-info h5,#corporateRoot .corp-mail h5{margin:0;flex:1 1 125px;min-width:0}
 #corporateRoot .corp-viewport{min-height:0;overflow:auto;overscroll-behavior:contain;padding:2px}
 #corporateRoot .corp-actions{border-top:1px solid var(--bs-border-color);padding-top:10px}
 #corporateRoot .corp-actions .btn-outline-danger{margin-inline-start:auto}
 #corporateRoot .corp-versions summary{cursor:pointer;padding:10px 0;color:var(--doc-accent);font-weight:600}
 #corporateRoot .corp-versions button{display:block;text-align:left;width:100%;margin-bottom:5px}
 #corporateRoot .corp-batch-hint{font-size:13px}
 html[data-theme=dark] #corporateRoot .corp-bulk{background:#233349}
 @media(max-width:600px){
 #corporateRoot .corp-info,#corporateRoot .corp-mail{padding:12px}
 #corporateRoot .corp-bulk>div{padding-left:8px;flex:1 1 100%}
 #corporateRoot .corp-bulk>div .btn{flex:1;padding-inline:4px}
 #corporateRoot .corp-bulk>div:empty{display:none}
 #corporateRoot .corp-bulk .corp-batch-hint{flex-basis:100%}
 #corporateRoot .corp-title strong{font-size:15px}
 #corporateRoot .corp-toolbar .form-control{padding-inline:7px}
 #corporateRoot .corp-info .btn,#corporateRoot .corp-bulk .btn,#corporateRoot .corp-shelf .btn{min-height:44px}
 }
 .corporate-docs,.corp-dialog {min-width:0;max-width:100%;overflow-wrap:anywhere}
 .corporate-docs .btn,.corp-dialog .btn {white-space:normal;min-height:40px;word-break:keep-all}
 .corporate-docs .btn[aria-pressed=true]{font-weight:700}
 .corporate-docs :is(.form-control,.form-select),.corp-dialog :is(.form-control,.form-select){min-width:0;max-width:100%;width:100%}
 .corp-dialog {width:min(700px,95vw);max-height:92dvh;padding:1rem;border:1px solid var(--bs-border-color);border-radius:16px;background:var(--bs-body-bg);color:var(--bs-body-color);margin:auto}
 .corp-dialog::backdrop{background:rgba(17,28,47,.52)}
 .corp-dialog canvas,.corp-dialog img {display:block;max-width:100%;height:auto;margin:10px auto}
 .corp-dialog .corp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:12px}
 .corporate-docs .corp-data{flex:1 1 185px;min-width:0}
 .corporate-docs .badge{white-space:normal}
 .corporate-docs [hidden]{display:none!important}
 #corporateRoot {padding-top:16px;--bs-body-bg:var(--erp-surface,#fff);--bs-body-color:inherit;--bs-border-color:var(--erp-border,#d3deea);--doc-accent:#145d96;--doc-contrast:white;color:inherit}
 html[data-theme=dark] #corporateRoot{--bs-body-bg:#182435;--bs-body-color:#eef5ff;--bs-border-color:#485b71;--doc-accent:#9dceff;--doc-contrast:#162737}
 #corporateRoot .d-flex{display:flex;align-items:center;flex-wrap:wrap}
 #corporateRoot .justify-content-between{justify-content:space-between}
 #corporateRoot :is(.corporate-docs,.d-grid){display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
 #corporateRoot .gap-2{gap:8px}
 #corporateRoot .gap-1{gap:5px;align-content:start}
 #corporateRoot *,#corporateRoot *::before,#corporateRoot *::after{box-sizing:border-box}
 #corporateRoot .corp-grid{align-items:start}
 #corporateRoot .corp-grid :is(input:not([type=file]),select){height:44px}
 #corporateRoot .corp-grid label {min-width:0}
 #corporateRoot .corp-grid .corp-label{font-weight:600;font-size:14px}
 #corporateRoot .corp-optional,#corporateRoot .corp-file-hint{font-size:13px;font-weight:400;color:var(--erp-muted,#52647a)}
 #corporateRoot .corp-dialog [hidden]{display:none!important}
 #corporateRoot .corp-attach{grid-column:1/-1}
 #corporateRoot .corp-drop{display:grid;grid-template-columns:minmax(0,1fr);position:relative;gap:5px;justify-items:center;text-align:center;min-width:0;padding:12px;border:1.5px dashed #b5c6d9;border-radius:12px;background:#f8fafc;cursor:pointer}
 #corporateRoot .corp-drop-title{font-weight:600;color:var(--doc-accent);font-size:14px}
 #corporateRoot .corp-drop input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
 #corporateRoot .corp-drop:is(:hover,:focus-within,.is-dragover){border-color:var(--doc-accent);background:#eef5ff}
 #corporateRoot .corp-drop:is(:focus-within,.is-dragover){outline:2px solid var(--doc-accent);outline-offset:2px}
 html[data-theme=dark] #corporateRoot :is(.corp-optional,.corp-file-hint){color:#c0cfe0}
 html[data-theme=dark] #corporateRoot .corp-drop{background:#1f3046;border-color:#7088a1}
 html[data-theme=dark] #corporateRoot .corp-drop:is(:hover,:focus-within,.is-dragover){background:#263f5b;border-color:var(--doc-accent)}
 #corporateRoot .corp-plant-filter{flex:0 1 205px;min-height:42px}
 #corporateRoot .corp-quick .btn{min-height:36px;padding:6px 9px;font-size:14px}
 @media(max-width:575px){#corporateRoot .corp-plant-filter{flex-basis:100%}#corporateRoot .corp-quick .btn{min-height:40px;padding:5px 7px;font-size:13px}}
 #corporateRoot .corp-edit>form{gap:12px}
 #corporateRoot .corp-edit .corp-grid{row-gap:10px}
 #corporateRoot .corp-edit textarea{height:44px;resize:vertical;min-height:44px}
 #corporateRoot .corp-edit .mb-3{margin-bottom:12px}
 #corporateRoot .corp-edit [role=alert]:empty{display:none}
 @media(pointer:coarse){#corporateRoot .corp-drop-title{font-size:15px}}
 #corporateRoot :is(h3,h5,h6){font-size:18px;margin:0}
 #corporateRoot .mb-3{margin-bottom:16px}
 #corporateRoot .border-top{border-top:1px solid var(--bs-border-color);padding:14px 0}
 #corporateRoot .w-100{width:100%;padding-left:10px}
 #corporateRoot .small{font-size:13px;margin-top:5px;opacity:.86}
 #corporateRoot .badge{font-size:12px;display:inline-block;border-radius:6px;background:#71819824;margin-left:6px;padding:3px 6px}
 #corporateRoot .text-bg-warning{background:#fff1c7;color:#805006}
 #corporateRoot .text-bg-danger{background:#ffe6ea;color:#9b223c}
 #corporateRoot .text-bg-success{background:#d8f6e8;color:#07573b}
 #corporateRoot .text-danger{color:#c02945}
 #corporateRoot :is(.btn,.form-control,.form-select){background:var(--bs-body-bg);font:inherit;font-size:14px;color:inherit;padding:9px 10px;border:1px solid var(--bs-border-color);border-radius:9px;max-width:100%;min-width:0;min-height:42px}
 #corporateRoot .btn{font-weight:600;cursor:pointer}
 #corporateRoot .btn-outline-primary{color:var(--doc-accent)}
 #corporateRoot .btn:is(:hover,:focus-visible){border-color:var(--doc-accent)}
 #corporateRoot .btn-primary{color:var(--doc-contrast);background:var(--doc-accent);border-color:var(--doc-accent)}
 #corporateRoot .btn-danger{background:#aa1737;color:white}
 #corporateRoot .btn-outline-danger{color:#aa1737}
 html[data-theme=dark] #corporateRoot :is(.text-danger,.btn-outline-danger){color:#ffacb6}
 #corporateRoot .btn:disabled{cursor:default;opacity:.6}
 #corporateRoot .form-check-input{width:19px;height:19px;margin:0}
 #corporateRoot .corp-dialog{color:var(--bs-body-color);line-height:1.55}
 @media(max-width:600px){
  #corporateRoot :is(.form-select,.form-control){font-size:16px}
  #corporateRoot .border-top>.d-flex{width:100%;gap:6px}
  #corporateRoot .border-top>.d-flex>.btn{flex:1 0 auto;padding:8px;font-size:13px}
 }
 `);
 msg.setAttribute('role','alert');msg.hidden=true;
 head.append(heading);box.append(style,head,tools,cleanup,msg,body);root.replaceChildren(box);
 const error=(text,target=dialog?.notice||msg)=>{target.textContent=text;target.hidden=!text;};
 function modal(title){
  close();dialog=el('dialog','corp-dialog');dialog.setAttribute('aria-label',title);
  const bar=el('div',row+' justify-content-between mb-3');
  bar.append(el('h5','fw-bold mb-0',title),button('닫기',close));dialog.append(bar);
  dialog.oncancel=e=>{e.preventDefault();if(!dialog.inert)close();};
  root.append(dialog);return dialog;
 }
 function deny(){
  clear();if(onDenied)return onDenied();root.replaceChildren(el('div','alert alert-warning','현재 권한으로 서류를 열 수 없습니다.'));
 }

 async function request(action,p,file,signal=ctl.signal){
  if(!current()||signal.aborted)throw Error('inactive');
  const form=new FormData();
  form.set('request',JSON.stringify({action,coop,p}));
  if(file)form.set('file',file);
  const {data,error:failure}=await db.functions.invoke('coop-corporate-documents',{body:form,signal,headers:{'x-erp-host':window.CoopRouteGuard?.getErpRuntimeHost(location)||location.hostname}});
  if(failure){
   const status=failure.context?.status;
   if(current()&&[401,403].includes(status))deny();
   throw Error(String(status||'retry'));
  }
  if(!current()||signal.aborted||!data)throw Error('inactive');
  return data;
 }
 async function fileOf(action,d,v,signal){
  const blob=await request(action,{id:d.id,version:v.id},null,signal);
  if(!(blob instanceof Blob)||blob.size!==v.file_size)throw Error('file');
  return blob.slice(0,blob.size,v.mime_type);
 }
 function save(blob,filename){
  if(!current())return;
  const a=el('a');a.href=URL.createObjectURL(blob);urls.add(a.href);
  a.download=safe(filename);a.click();setTimeout(()=>release(a.href),30000);
 }
 async function downloads(d,v,docs,latest=false){
  if(busy||!current())return;
  busy=true;box.inert=true;error('');
  try{
   if(v){save(await fileOf(latest?'zip':'download',d,v),v.file_name);return;}
   if(!docs.length||docs.length>65535||docs.reduce((sum,doc)=>sum+doc.versions[0].file_size,0)>0xff000000)throw Error('limit');
   const zip=await tool('CoopDocumentZip'),files=[],used=new Set();
   for(const doc of docs){
    const item=doc.versions[0];
    const original=safe(item.file_name);let n=1,key=original;
    while(used.has(key.toLowerCase()))key=(++n)+'_'+original;
    used.add(key.toLowerCase());files.push([key,await fileOf('zip',doc,item)]);
   }
   save(await zip(files),name+'_법인서류_'+today()+'.zip');
  }catch(e){
   if(current()&&e.message==='409')await refreshMissing();
   else if(current())error(e.message==='limit'?'서류를 나눠 선택해 주세요.':'서류를 받지 못했습니다. 목록과 권한을 확인해 주세요.');}
  finally{box.inert=busy=false;}
 }

 async function openLink(d,v){
  if(busy||!current())return;
  error('');
  // Create the tab within the click, never expose the ERP window to the destination.
  const tab=window.open('about:blank','_blank');
  if(!tab||tab.closed)return error('팝업을 허용한 뒤 다시 열어 주세요.');
  busy=true;box.inert=true;
  const cancel=()=>{if(!tab.closed)tab.close();};
  ctl.signal.addEventListener('abort',cancel,{once:true});
  try{
   tab.opener=null;
   const data=await request('link',{id:d.id,version:v.id});
   const url=externalUrl(data.url);
   if(!url||url.hostname!==v.link_host)throw Error('link');
   if(!current()||tab.closed)return cancel();
   const a=tab.document.createElement('a');
   a.referrerPolicy='no-referrer';a.rel='noreferrer';a.href=url.href;a.target='_self';a.click();
  }catch(e){
   cancel();
   if(current()&&e.message==='409')await refreshMissing();
   else if(current())error('외부 링크를 열지 못했습니다. 다시 시도해 주세요.');
  }finally{ctl.signal.removeEventListener('abort',cancel);box.inert=busy=false;}
 }
 async function show(d,v){
  const old=v.id!==d.current_version_id;
  const m=modal(docTitle(d)+' · 제'+v.version_no+'판');
  m.classList.add('corp-info');
  const actions=el('div',row),bottom=el('div',row+' corp-actions'),viewport=el('div','corp-viewport');
  const info=el('div','corp-file-hint',[manager?access[d.visibility_scope]:'',d.issuer,d.document_no,v.issued_on,badge(v.valid_until)[1],v.link_host].filter(Boolean).join(' · '));
  if(v.link_host)actions.append(button('원본 열기',()=>openLink(d,v),'primary'));
  else{
   actions.append(button('다운로드',()=>downloads(d,v),'primary'));
   if(manager&&!old)actions.append(button('이메일',()=>mail([d]),'outline-primary'));
  }
  if(old)actions.append(button('최신본',()=>show(d,d.versions[0])));
  const status=el('div','corp-file-hint'),paper=m.paper=el('div');
  status.setAttribute('role','status');
  m.notice=el('div','text-danger');m.notice.hidden=true;m.notice.setAttribute('role','alert');
  m.append(actions,m.notice,viewport);
  viewport.append(info);
  if(d.memo||v.change_note)viewport.append(el('div','small',[d.memo,v.change_note].filter(Boolean).join(' · ')));
  if(!old&&d.versions.length>1){
   const history=el('details','corp-versions');
   history.append(el('summary','','이전 판본 '+(d.versions.length-1)+'건'));
   for(const x of d.versions.slice(1)){
    const label=['제'+x.version_no+'판',x.issued_on,x.change_note,x.link_host].filter(Boolean).join(' · ');
    history.append(button(label,()=>show(d,x)));
   }
   viewport.append(history);
  }
  viewport.append(status,paper);
  if(manager){
   if(!old)bottom.append(button('수정',()=>edit(d)),button('갱신',()=>edit(d,true)));
   bottom.append(button(old?'이전 판본 삭제':'삭제',()=>remove([d],old?v:null),'outline-danger'));
   m.append(bottom);
  }
  m.showModal();
  if(v.link_host)return;
  preview=new AbortController();
  const {signal}=preview,live=()=>current()&&dialog===m&&!signal.aborted;
  status.textContent='불러오는 중…';
  try{
   const viewer=v.mime_type==='application/pdf'
    ? tool('CoopRegistryPreviewSheets').then(async pdf=>{await pdf.prepare();return pdf;}).catch(()=>null)
    : null;
   const blob=await fileOf('preview',d,v,signal);if(!live())return;
   if(v.mime_type==='application/pdf'){
    const [pdf,data]=await Promise.all([viewer,blob.arrayBuffer()]);if(!live())return;
    if(!pdf)throw Error('preview');
    await pdf.render(paper,new Uint8Array(data),{signal,current:live,onPage:(n,total)=>{
     status.textContent=n===total?total+'쪽':n+' / '+total+'쪽';
    }});
   }else{
    const img=el('img');img.alt=d.title;m.url=URL.createObjectURL(blob);urls.add(m.url);
    img.src=m.url;await img.decode();if(live()){paper.append(img);status.textContent='';}
   }
  }catch(e){
   if(live()&&e.message==='409')await refreshMissing();
   else if(live())error('미리보기를 열지 못했습니다.',status);
  }
 }
 async function refreshMissing(){
  // A version disappeared or its visibility changed after the list was read.
  close();selected.clear();
  if(await load())error('서류가 변경되었거나 공유가 해제되어 목록을 갱신했습니다.');
 }
 async function change(action,p,file,status,m){
  if(busy||!current())return;
  busy=true;m.inert=true;error('',status);
  try{
   const data=await request(action,p,file);
   close();selected.clear();
   if(action==='create')category=state=query='';
   if(plantFilter&&Object.hasOwn(p,'plant_id')&&['create','edit'].includes(action)){
    const next=p.plant_id||'common';
    if(plantFilter!==next){plantFilter=next;category=state=query='';}
   }
   await load(true,data.message==='pending');
  }catch(e){
   if(current()&&action!=='cleanup'&&!['400','413'].includes(e.message)){
    // One read after a conflict or ambiguous write. Never retry against a newer revision.
    if(await load()&&current()){
     if(action==='create'&&rows.some(d=>d.id===p.submission_id)){
      category=state=query='';if(plantFilter)plantFilter=p.plant_id||'common';controls();paint();close();return;
     }
     if(action!=='create'){
      const latest=new Map(rows.map(d=>[d.id,d.updated_at]));
      const targets=p.items||[p];
      if(targets.some(d=>!latest.has(d.id)||latest.get(d.id)!==d.updated_at)){
       const message='서류가 변경되거나 삭제되어 목록을 갱신했습니다. 최신 내역을 확인해 주세요.';
       const form=m.querySelector('form');
       if(!form||!latest.has(p.id)){close();error(message);return;}
       // Preserve entered details for review; the server stamp belongs to the old version.
       form.dataset.stale='true';
       for(const field of form.elements){
        if(field.matches('textarea,input:not([type=file])'))field.readOnly=true;
        else field.disabled=true;
       }
       const notice=el('div','alert alert-warning',message);
       notice.setAttribute('role','alert');
       form.before(notice);m.scrollTop=0;
       return;
      }
     }
     if(m.refreshTitles?.()){m.querySelector('[name="title"]')?.scrollIntoView({block:'center'});return;}
    }
   }
   if(current()&&action==='cleanup')error('파일을 정리하지 못했습니다. 다시 시도해 주세요.',status);
   else if(current())error(e.message==='409'?'서류가 변경됐거나 파일을 확인할 수 없습니다. 목록을 다시 확인해 주세요.':e.message==='400'?'파일 형식과 입력값을 확인해 주세요.':'저장 결과를 확인하지 못했습니다. 목록을 다시 확인해 주세요.',status);
  }finally{m.inert=busy=false;}
 }
 function remove(docs,old=null,batch=false){
  if(!docs.length||!manager||!current()||busy)return;
  const m=modal(old?'이전 판본 삭제':batch?'선택 서류 삭제':'서류 전체 삭제');
  const list=el('ul'),status=el('div','text-danger');let count=0,links=0;
  for(const d of docs){
   const versions=old?[old]:d.versions;
   count+=versions.length;links+=versions.filter(v=>v.link_host).length;
   list.append(el('li','',docTitle(d)+(old?' · 제'+old.version_no+'판':' · 최신본 포함 '+d.versions.length+'건')));}
  const confirm=button('완전 삭제',()=>change(old?'old':'remove',{items:docs.map(stamp),version:old?.id},null,status,m),'danger');
  const summary=[count>links?'파일 '+(count-links)+'개':'',links?'링크 '+links+'개':''].filter(Boolean).join(' · ');
  m.append(list,el('p','',links?summary+'를 완전히 삭제할까요?':'총 '+count+'개 파일을 완전히 삭제할까요?'));
  if(links)m.append(el('p','','외부 원본은 유지됩니다.'));
  m.append(status,confirm);m.showModal();
 }
 const fileHint='PDF, PNG, JPG, WEBP · 최대 20MB';
 function fileProblem(files){
  if(!files?.length)return '첨부할 파일을 선택해 주세요.';
  if(files.length!==1)return '파일은 한 번에 1개만 첨부해 주세요.';
  const f=files[0];
  if(!f.size||f.size>20971520||!/[.](pdf|png|jpe?g|webp)$/i.test(f.name))
   return '20MB 이하 PDF·PNG·JPG·WEBP 파일을 선택해 주세요.';
  return '';
 }
 function attachFile(m,n,status){
  const label=n.parentElement,zone=el('span','corp-drop'),title=el('span','corp-drop-title'),hint=el('span','corp-file-hint');
  label.classList.add('corp-attach');
  n.className='';n.setAttribute('aria-label','파일');n.setAttribute('aria-describedby','corpFileHint');
  hint.id='corpFileHint';title.setAttribute('aria-live','polite');
  const touch=matchMedia('(pointer:coarse)').matches;
  function paint(){
   const name=n.files?.[0]?.name;
   title.textContent=name||(touch?'파일을 끌어놓거나 눌러서 선택하세요.':'파일을 끌어놓거나 클릭해 선택하세요.');
   hint.textContent=name?(touch?'파일을 바꾸려면 누르거나 새 파일을 끌어놓으세요.':'파일을 바꾸려면 클릭하거나 새 파일을 끌어놓으세요.'):fileHint;
  }
  zone.append(title,hint,n);label.append(zone);paint();
  function update(problem){
   if(problem)n.value='';
   paint();error(problem,status);
  }
  n.onchange=()=>update(fileProblem(n.files));
  const filesOnly=e=>Array.from(e.dataTransfer?.types||[]).includes('Files')||!!e.dataTransfer?.files?.length;
  const accepts=e=>zone.contains(e.target)&&!n.disabled&&!busy&&dialog===m&&current();
  // Some browsers cancel an external drag without a final dragleave.
  let dragTimer;
  function clearDrag(){clearTimeout(dragTimer);zone.classList.remove('is-dragover');}
  m.ondragenter=m.ondragover=e=>{
   if(!filesOnly(e))return;
   e.preventDefault();
   const over=accepts(e);
   clearTimeout(dragTimer);
   zone.classList.toggle('is-dragover',over);
   if(over)dragTimer=setTimeout(clearDrag,1200);
   e.dataTransfer.dropEffect=over?'copy':'none';
  };
  zone.ondragleave=e=>{if(!zone.contains(e.relatedTarget))clearDrag();};
  m.ondrop=e=>{
   clearDrag();
   if(!filesOnly(e))return;
   e.preventDefault();
   if(!accepts(e))return;
   const files=e.dataTransfer.files,problem=fileProblem(files);
   if(problem)return update(problem);
   try{n.value='';n.files=files;}catch{return update('파일 선택 영역을 눌러 첨부해 주세요.');}
   n.dispatchEvent(new Event('change',{bubbles:true}));
  };
 }
 function sourceField(grid,n,status){
  const wrap=n.parentElement,area=el('div','corp-attach d-grid gap-1');
  wrap.querySelector('.corp-label').hidden=true;
  const modes=el('div',row),url=el('input','form-control'),hint=el('span','corp-file-hint','원본의 접근 권한은 외부 서비스에서 관리합니다.');
  url.type='url';url.autocomplete='off';url.spellcheck=false;url.maxLength=8192;
  url.placeholder='https://drive.google.com/…';url.setAttribute('aria-label','외부 링크');url.name='link_url';
  url.oninput=()=>error('',status);
  const fileMode=button('파일 첨부',()=>pick(false)),linkMode=button('외부 링크',()=>pick(true));
  modes.append(fileMode,linkMode);area.append(modes,wrap,url,hint);grid.append(area);
  attachFile(dialog,n,status);
  function pick(link){
   for(const [b,chosen] of [[fileMode,!link],[linkMode,link]]){
    b.setAttribute('aria-pressed',String(chosen));
    b.className='btn btn-sm btn-'+(chosen?'primary':'outline-secondary');
   }
   n.required=!link;n.disabled=wrap.hidden=link;
   url.required=link;url.disabled=url.hidden=hint.hidden=!link;
   error('',status);
   if(link)url.focus();
  }
  pick(false);
  return url;
 }
 function edit(d,renew=false){
  const action=!d?'create':renew?'renew':'edit',old=renew?null:d?.versions[0];
  const m=modal(!d?'서류 등록':(renew?'갱신 · ':'수정 · ')+docTitle(d)),form=el('form','d-grid gap-3'),grid=el('div','corp-grid');
  m.classList.add('corp-edit');
  const fields={},submissionId=d?null:crypto.randomUUID();
  function input(k,label,type='text',options){
   const optional=['issuer','document_no','issued_on','valid_until','memo','change_note'].includes(k);
   const wrap=el('label','d-grid gap-1'),caption=el('span','corp-label',label);
   if(optional)caption.append(el('span','corp-optional',' (선택사항)'));
   wrap.append(caption);
   const n=fields[k]=el(options?'select':type==='textarea'?'textarea':'input',options?'form-select':'form-control');n.name=k;
   if(options)for(const [key,label] of Object.entries(options))n.add(new Option(label,key));
   else if(type!=='textarea')n.type=type;
   n.required=!optional&&k!=='plant_id';
   if(type==='file')n.accept='.pdf,.png,.jpg,.jpeg,.webp';
   else{if(type==='text'||type==='textarea')n.maxLength=k==='title'?180:2048;
    n.value=(old?.[k]??d?.[k]??n.value);}
   wrap.append(n);grid.append(wrap);return n;
  }
  let plant;
  if(!renew&&energy&&(plants.length||d?.plant_name)){
   const retired=d?.plant_name&&!d.plant_id;
   plant=input('plant_id','등록 대상','select',{'':'조합 공통',...plantOptions(),
    ...(retired?{retired:plantLabel(d)}:{})});
   plant.value=d?(retired?'retired':d.plant_id||''):plants.some(t=>t.id===plantFilter)?plantFilter:'';
   plant.parentElement.style.gridColumn='1/-1';
  }
  // Include every document in the current management list, even when a filter hides it.
  const titles=new Set();
  const scopedKey=(site,title)=>(site||'')+'|'+titleKey(title);
  const taken=title=>titles.has(scopedKey(plant?.value,title));
  let refreshQuick;
  if(!d){
   const quick=el('div','d-grid gap-2 corp-quick'),groups=el('div',row+' gap-1'),chips=el('div',row+' gap-1');
   let commonGroup='기본',linked=Boolean(plant?.value),autoTitle='',autoKind='';
   const available=group=>Object.entries(group==='기본'?{...presets[group],...coopPresets[coop]}:presets[group])
    .filter(([title])=>!taken(title));
   function showGroup(group){
    if(!linked)commonGroup=group;
    for(const b of groups.children){
     const on=b.textContent===group;
     b.className='btn btn-sm btn-'+(on?'primary':'outline-secondary');
     b.setAttribute('aria-pressed',String(on));
    }
    chips.replaceChildren();
    for(const [title,kind] of available(group))chips.append(button(title,()=>{
     fields.title.value=autoTitle=title;fields.category.value=autoKind=kind;
     checkTitle();fields.title.focus();
    }));
    quick.hidden=!chips.childElementCount;
   }
   refreshQuick=()=>{
    groups.replaceChildren();
    const choices=linked?[]:Object.keys(presets).filter(k=>k!=='발전소'&&available(k).length);
    for(const group of choices)groups.append(button(group,()=>showGroup(group)));
    groups.hidden=choices.length<2;
    if(!linked&&!choices.length){chips.replaceChildren();quick.hidden=true;return;}
    showGroup(linked?'발전소':choices.includes(commonGroup)?commonGroup:choices[0]);
   };
   if(plant){
    const target=el('div','corp-grid');
    target.append(plant.parentElement);form.append(target);
    form.addEventListener('input',e=>{
     if(e.target===fields.title)autoTitle='';
     if(e.target===fields.category)autoKind='';
    });
    plant.onchange=()=>{
     const switched=linked!==Boolean(plant.value);
     linked=Boolean(plant.value);
     if(switched||taken(autoTitle)){
      if(autoTitle&&fields.title.value===autoTitle){
       fields.title.value='';
       if(fields.category.value===autoKind)fields.category.selectedIndex=0;
      }
      autoTitle=autoKind='';
     }
     refreshQuick();checkTitle();
    };
   }
   quick.append(groups,chips);form.append(quick);
  }
  form.append(grid);
  if(!renew){
   input('category','분류','select',kinds);input('title','서류명');
   input('issuer','발급기관');input('document_no','문서번호');
  }
  input('issued_on','발급일','date');input('valid_until','만료일','date');
  if(!renew){input('visibility_scope','공유 범위','select',access);input('memo','메모','textarea');}
  else input('change_note','갱신 사유');
  if(renew||!d)input('file','파일','file');
  const status=el('div','text-danger'),submit=el('button','btn btn-primary',renew?'갱신':'저장');
  status.setAttribute('role','alert');
  const duplicate=el('div','text-danger small');
  function checkTitle(){
   const exists=!renew&&taken(fields.title.value);
   duplicate.hidden=!exists;submit.disabled=exists;
   if(!renew)fields.title.setAttribute('aria-invalid',String(exists));
   return exists;
  }
  if(!renew){
   duplicate.style.gridColumn='1/-1';duplicate.setAttribute('role','status');
   duplicate.textContent=d?'같은 대상에 이미 등록된 서류명입니다.':'이미 등록된 서류입니다. 목록에서 수정하거나 갱신해 주세요.';
   fields.title.parentElement.after(duplicate);
   fields.title.oninput=checkTitle;
   if(plant&&d)plant.onchange=checkTitle;
   m.refreshTitles=()=>{
    titles.clear();
    for(const item of rows){
     if(item.id!==d?.id&&(item.plant_id||!item.plant_name))titles.add(scopedKey(item.plant_id,item.title));
    }
    refreshQuick?.();return checkTitle();
   };
   m.refreshTitles();
  }
  const url=fields.file&&sourceField(grid,fields.file,status);
  submit.type='submit';form.append(status,submit);m.append(form);
  form.onsubmit=async e=>{
   e.preventDefault();if(busy||form.dataset.stale)return;
   if(checkTitle()){fields.title.focus();return;}
   const p=d?stamp(d):{submission_id:submissionId};
   for(const [k,n] of Object.entries(fields))if(k!=='file')p[k]=n.value.trim();
   if(p.plant_id==='retired')delete p.plant_id;
   if(!renew&&!p.title)return error('서류명을 입력해 주세요.',status);
   if(p.valid_until&&p.issued_on>p.valid_until)return error('만료일은 발급일 이후로 입력해 주세요.',status);
   if(action==='edit'&&Object.keys(p).filter(k=>Object.hasOwn(fields,k)).every(k=>p[k]===String(old?.[k]??d[k]??'').trim())){
    close();return;
   }
   if(url&&!url.disabled){
    const target=externalUrl(url.value.trim());
    if(!target){url.focus();return error('https://로 시작하는 외부 링크를 확인해 주세요.',status);}
    p.link_url=target.href;
    return change(action,p,null,status,m);
   }
   const f=fields.file?.files[0];
   const problem=fields.file&&fileProblem(fields.file.files);
   if(problem)return error(problem,status);
   await change(action,p,f,status,m);
  };
  m.showModal();
 }

 function mail(documents){
  if(!manager||!current())return;
  const m=modal('이메일 발송'),abort=new AbortController();
  preview=abort;
  const wait=el('div','corp-file-hint','불러오는 중…');m.append(wait);m.showModal();
  tool('CoopDocumentMail').then(helper=>{
   if(dialog!==m||!current()||abort.signal.aborted)return;
   wait.remove();
   helper.open({db,coop,el,button,row,today,docTitle,dialog:m,current,deny,signal:abort.signal,documents,available:visible});
  }).catch(()=>{
   if(dialog!==m||!current())return;
   wait.textContent='메일 화면을 불러오지 못했습니다. ';wait.append(button('다시 시도',()=>mail(documents)));
  });
 }
 function line(d,v){
  const block=el('div','corp-row'),pick=el('input','form-check-input'),target=el('label','corp-check');
  pick.type='checkbox';pick.checked=selected.has(d.id);pick.setAttribute('aria-label',docTitle(d)+' 선택');
  pick.onchange=()=>{pick.checked?selected.add(d.id):selected.delete(d.id);selection();};
  const data=button('',()=>show(d,v)),heading=el('span','corp-title'),[kind,title,cls]=badge(v.valid_until);
  data.className='corp-data';data.setAttribute('aria-haspopup','dialog');
  heading.append(el('strong','',docTitle(d)));
  if(kind!=='none')heading.append(el('span','badge text-bg-'+cls,title));
  const info=[v.link_host?'외부 링크':v.mime_type?.split('/').at(-1)?.toUpperCase(),manager?access[d.visibility_scope]:'',d.issuer,d.document_no,v.issued_on,v.version_no>1?'제'+v.version_no+'판':'',v.link_host,d.memo];
  data.append(heading,el('div','corp-file-hint',info.filter(Boolean).join(' · ')));
  target.append(pick);block.append(target,data);return block;
 }
 const bulk=el('div','corp-bulk'),all=el('input','form-check-input'),count=el('span'),group=el('div',row),selectLabel=el('label','corp-check');
 const sendMail=button('이메일 발송',()=>mail([]));
 let visible=[],expanded=false;
 all.type='checkbox';all.setAttribute('aria-label','현재 목록 전체 선택');
 all.onchange=()=>{
  selected.clear();
  if(all.checked)for(const d of visible)selected.add(d.id);
  for(const c of body.querySelectorAll('.corp-check input'))c.checked=all.checked;
  selection();
 };
 count.setAttribute('aria-live','polite');selectLabel.append(all,count);bulk.append(selectLabel,group);
 function selection(){
  const docs=visible.filter(d=>selected.has(d.id));
  const files=docs.filter(d=>!d.versions[0].link_host),n=docs.length,excluded=n-files.length;
  all.disabled=!visible.length;all.checked=!!n&&n===visible.length;all.indeterminate=!!n&&!all.checked;
  count.textContent=n?n+'건 선택':'전체 선택 · '+visible.length+'건';
  sendMail.hidden=!!n;
  group.replaceChildren();
  if(!n)return;
  if(excluded)group.append(el('span','corp-batch-hint',(manager?'다운로드·이메일':'다운로드')+'에서 링크 '+excluded+'건 제외'));
  if(files.length){
   group.append(button('다운로드',()=>files.length===1?downloads(files[0],files[0].versions[0],null,true):downloads(null,null,files),'primary'));
   if(manager)group.append(button('이메일',()=>mail(docs),'outline-primary'));
  }
  if(manager)group.append(button('삭제',()=>remove(docs,null,true),'outline-danger'));
 }
 function paint(){
  selected.clear();
  const nationalMatch=query&&nationalTaxKey.includes(titleKey(query));
  const filtered=visible=rows.filter(d=>inPlant(d)&&(!category||category===d.category)
   &&(!state||(state==='shared'?d.visibility_scope==='erp_shared':badge(d.versions[0].valid_until)[0]===state))
   &&(!query||[d.title,d.issuer,d.document_no,d.plant_name].some(v=>v?.toLowerCase().includes(query))
    ||(nationalMatch&&titleKey(d.title)===nationalTaxKey)));
  selection();
  body.replaceChildren(...filtered.map(d=>line(d,d.versions[0])));
  if(!filtered.length)body.textContent='조건에 맞는 서류가 없습니다.';
 }

 function controls(){
  const bar=el('div','corp-toolbar'),find=el('input','form-control'),filters=el('div','corp-filter');
  const toggle=button('필터',()=>{expanded=!expanded;sync();});
  const sync=()=>{
   const n=[category,state,plantFilter].filter(Boolean).length;
   toggle.textContent=n?'필터 '+n:'필터';toggle.setAttribute('aria-expanded',String(expanded));
   filters.hidden=!expanded;
  };
  function choose(label,options,key,set){
   const input=el('select','form-select');input.setAttribute('aria-label',label);
   for(const [id,text] of Object.entries(options))input.add(new Option(text,id));
   input.value=key;input.onchange=()=>{set(input.value);sync();paint();};
   filters.append(input);
  }
  choose('서류 분류',{'':'분류 전체',...kinds},category,v=>category=v);
  choose('서류 상태',{'':'상태 전체',soon:'만료 임박(30일 이내)',expired:'만료됨',...(manager?{shared:'임원·직원 공유'}:{})},state,v=>state=v);
  if(energy&&(plants.length||rows.some(d=>d.plant_name))){
   const options={'':'발전소 구분 없이 전체',common:'조합 공통',...plantOptions()};
   if(rows.some(d=>d.plant_name&&!d.plant_id))options.retired='등록 해제된 발전소';
   if(!Object.hasOwn(options,plantFilter))plantFilter='';
   choose('발전소별 서류',options,plantFilter,v=>plantFilter=v);
  }else plantFilter='';
  find.type='search';find.value=query;find.placeholder='서류명·발급기관·문서번호';find.setAttribute('aria-label',find.placeholder);
  find.oninput=()=>{query=find.value.trim().toLowerCase();paint();};
  sync();bar.append(find,toggle);tools.replaceChildren(bar,filters);bulk.hidden=false;body.before(bulk);
 }
 const register=button('서류 등록',()=>edit(null),'primary');
 // Expose management controls only after the server confirms the current role.
 async function load(saved=false,pending=false){
  cleanup.hidden=true;cleanup.replaceChildren();rows=[];visible=[];plants=[];energy=false;selected.clear();
  bulk.hidden=true;group.replaceChildren();tools.replaceChildren();body.textContent='서류를 불러오는 중…';error('');sendMail.hidden=false;sendMail.disabled=register.disabled=true;
  try{
   const r=await db.rpc('erp_corporate_list',{p_coop:coop}).abortSignal(ctl.signal);
   if(!current())return;
   if(r.status===401||r.status===403||r.error?.code==='42501')return deny();
   if(r.error||!Array.isArray(r.data?.rows)||typeof r.data.manage!=='boolean')throw Error('list');
   if(manager!==undefined&&manager!==r.data.manage)return deny();
   manager=r.data.manage;
   if(manager&&!register.isConnected)head.append(sendMail,register);
   rows=r.data.rows;name=r.data.name;sendMail.disabled=register.disabled=false;
   energy=r.data.energy===true;
   if(energy){
    plants=manager?r.data.plants:Array.from(new Map(rows.filter(d=>d.plant_id).map(d=>[d.plant_id,{id:d.plant_id,name:d.plant_name}])).values());
   }
   if(!rows.length)plantFilter=category=state=query='';
   if(rows.length){controls();paint();}
   else body.textContent=manager?'등록된 서류가 없습니다.':'현재 임원·직원과 공유된 조합 서류가 없습니다.';
   if(manager&&(r.data.pending||pending)){
    cleanup.hidden=false;
    cleanup.append('저장소에서 정리할 파일이 남았습니다.',button('파일 정리 다시 시도',()=>change('cleanup',{},null,msg,box)));
   }
   return true;
  }catch{
   if(current()){
    rows=[];tools.replaceChildren();body.textContent=saved?'처리 후 목록을 다시 불러오지 못했습니다. ':'서류 목록을 불러오지 못했습니다. ';
    body.append(button('다시 시도',()=>load()));
   }
  }
 }
 void load();
}
window.CoopCorporateDocuments={open,clear};
})();
