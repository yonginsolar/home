const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const html=fs.readFileSync('minutes/meeting_workspace.html','utf8');
const js=fs.readFileSync('minutes/meeting_workspace_flow_v20.js','utf8');
const sri='sha384-'+crypto.createHash('sha384').update(js).digest('base64');
assert.ok(html.includes('integrity="'+sri+'"'));
const css=html.match(/<style>([\s\S]*?)<\/style>/)[1];
const toolbar=html.slice(html.indexOf('<div class="document-toolbar">'),html.indexOf('<div class="help" id="bookPrintHelp"'));
const actions=js.slice(js.indexOf('function boardAgendaParts('),js.indexOf('async function generateAllDocuments('));
const headings=['1. 보고 안건','2. 의결 안건','3. 토의 안건','4. 기타 안건'];
const makePaper=(titles,manual='')=>'<article class="board-one-paper" data-chapter-id="board-materials"><h1>원본 자료</h1>'+
  headings.map((heading,i)=>'<h2>'+heading+'</h2>'+(i||!titles.length?'<p class="empty-line">등록된 안건이 없습니다.</p>':
    titles.map((t,k)=>'<div class="source-agenda-row"><strong>보고 제'+(k+1)+'호</strong><span>'+t+'</span></div>').join(''))).join('')+
  '<h2>[메모]</h2><p>메모 '+manual+'</p></article>'+manual;

(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1280,390]){
   const page=await browser.newPage({viewport:{width,height:800}}), errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.setContent('<style>'+css+'</style><body data-board-materials>'+toolbar+
     '<button id="completeMaterialsButton">자료 확정</button>');
   await page.addScriptTag({content:`
     const $=id=>document.getElementById(id),state={loading:false,current:{status:'DRAFT'},agendas:['old'],documents:new Map(),pendingDocuments:new Set(),documentDirty:false};
     const fixture={saved:null,approved:true,rows:[],reads:0,edits:0,source:[],generated:'',matches:true};
     const documentSavedRows=new Map(),documentConflicts=new Set(),documentEditStates=new Map(),documentEditEpoch=1,agendasLoaded=true;
     const owner={packageId:'fixture'},guidedRoute=()=>({kind:'BOARD',stage:'materials',href:'materials'});
     const pdfActionOwner=()=>owner,pdfActionStillCurrent=()=>fixture.matches;
     const documentEditKey=t=>t,pendingSection=()=>false,documentEditingAllowed=()=>false,isScenarioDocument=()=>false;
     const sanitizeHtml=v=>v,agendaTypes=v=>v,renderAgendaList=()=>{},renderActiveDocument=()=>renderBoardAgendaState();
     const generatedDocumentRows=()=>[{type:'MATERIALS',title:'generated',content:fixture.generated}];
     const rememberActiveDocument=()=>{fixture.remembered=true;},showToast=v=>fixture.toast=v;
     const boardPublicationSaved=async v=>showToast(v);
     const documentValue=v=>JSON.stringify([v?.title||'',v?.content_html||'']);
     const lease={owned:false};
     const acquireDocumentSet=async()=>{fixture.edits++;lease.owned=true;},applySavedDocuments=(_,rows)=>documentSavedRows.set('MATERIALS',rows[0]);
     const MeetingPackageService={documentEdits:{hasPending:()=>false,inspect:()=>lease,manage:async(_,t,action)=>{if(action==='release'){lease.owned=false;fixture.released=true;}}},
         getPackageSections:async()=>{fixture.reads++;return {data:{agendas:fixture.source,documents:fixture.saved?[fixture.saved]:[]}};},
         saveDocuments:async(_,rows)=>{fixture.rows.push(...rows);fixture.saved=rows[0];return {data:rows};}};
     window.CoopDialog={confirm:async()=>fixture.approved};
     ${actions}
     window.verify=async payload=>{
       const saved={document_type:'MATERIALS',title:'보존 제목',content_html:payload.before,manually_edited:true,version:2};
       fixture.saved=saved;fixture.generated=payload.after;
       state.documents.set('MATERIALS',saved);documentSavedRows.set('MATERIALS',saved);
       const merged=mergeBoardAgendaRows(payload.before,payload.after);
       const reverse=mergeBoardAgendaRows(payload.after,payload.before);
       renderBoardAgendaState();const label=$('boardAgendaState').textContent;
       const count=fixture.rows.length;
       fixture.approved=false;await applyBoardAgendaChanges();const canceled=fixture.rows.length===count;
       fixture.approved=true;await applyBoardAgendaChanges();
       const noOpCount=fixture.rows.length; await applyBoardAgendaChanges();
       return {merged,reverse,latest:$('boardAgendaState').textContent,label,canceled,
         writes:fixture.rows,edits:fixture.edits,released:fixture.released,noop:fixture.rows.length===noOpCount,
         unsupported:mergeBoardAgendaRows('<p>자유 양식</p>',payload.after)};
     };
     $('boardMaterialToolsMenu').append($('generateAllButton'),$('saveDocumentButton'));
     $('boardMaterialTools').hidden=false;$('boardMaterialActions').hidden=false;
   `});
   const annex='<section class="board-text-annex">별첨 원본</section><section class="board-pdf-annex" data-src-id="pdf-1"></section>';
   const result=await page.evaluate(payload=>verify(payload),{before:makePaper(['기존 안건'],annex),after:makePaper(['변경 안건','추가 안건']).replace('원본 자료','다른 제목')});
   assert.equal(result.label,'안건 변경사항 있음');
   assert.equal(result.latest,'최신 안건 반영됨');
   assert.equal(result.canceled,true);assert.equal(result.noop,true);
   assert.equal(result.writes.length,1);assert.equal(result.edits,1);assert.equal(result.released,true);
   assert.equal(result.writes[0].title,'보존 제목');
   assert.match(result.writes[0].content_html,/원본 자료/);
   assert.match(result.writes[0].content_html,/변경 안건[\s\S]*추가 안건[\s\S]*메모[\s\S]*별첨 원본[\s\S]*pdf-1/);
   assert.doesNotMatch(result.writes[0].content_html,/기존 안건|다른 제목/);
   assert.doesNotMatch(result.reverse.content,/추가 안건/);
   assert.equal(result.unsupported,null);
   await page.locator('#boardMaterialTools summary').click();
   const [a,b]=await Promise.all([page.locator('#generateAllButton').boundingBox(),page.locator('#saveDocumentButton').boundingBox()]);
   assert.equal(a.y,b.y);assert.ok(Math.abs(a.width-b.width)<1);assert.equal(a.height,b.height);
   assert.ok(b.x+b.width<=width);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   assert.deepEqual(errors,[]);
   await page.close();
   console.log('PASS board agenda rows, preserved memo/annex, no-op/cancel, aligned tools:',width);
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
