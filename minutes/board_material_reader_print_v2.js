/* Read-only rendering for publication, the document box, and printing published annexes. */
const TAGS=new Set('A ARTICLE B BLOCKQUOTE BR CAPTION DD DIV DL DT EM H1 H2 H3 H4 H5 H6 HEADER HR I IMG LI OL P SECTION SMALL SPAN STRONG SUB SUP TABLE TBODY TD TFOOT TH THEAD TR U UL'.split(' '));
const DROP=new Set('AUDIO BUTTON EMBED FORM IFRAME INPUT LINK MATH META OBJECT SCRIPT SELECT STYLE SVG TEMPLATE TEXTAREA VIDEO'.split(' '));
const CLASS=/^(?:board-(?:one-paper|text-annex|rule-annex|agenda-private-label|annex-(?:heading|body|article|private-notice|agenda-label)|memo-space|memo-line)|meeting-meta|source-agenda-(?:row|body|detail)|empty-line|(?:chapter|section|article|addenda)-title)$/;
const safeImage=/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i;
const annexTitle=/^(?:\[\s*별표\s*\d+\s*\]|별(?:표|첨)\s*\d+(?:\s|[.:]|$))/;
const chapterTitle=/^제\s*\d+(?:의\d+)?\s*장(?:\s|[(:.]|$)/;
const sectionTitle=/^제\s*\d+(?:의\d+)?\s*절(?:\s|[(:.]|$)/;
const articleTitle=/^제\s*\d+\s*조(?:의\s*\d+)?(?:\s|[(:.]|$)/;
const clause=/^[①-⑳㉑-㉟㊱-㊿]\s*/;
const item=/^(?:\d{1,3}[.)]|[가-하][.)])(?:\s|(?=\D))/;
const PDF_LIMIT_MS=10000;
let regulationId=0;
const boardAgendaIds=new WeakMap();

export const boardAgendaPrivacyCss=`
  .board-agenda-private-label{
    display:block;box-sizing:border-box;width:fit-content;max-width:100%;margin:6px 0 2px;padding:3px 8px;
    color:#704715;background:#fff3d5;border:1px solid #e8d3a5;border-radius:8px;font-size:15px;
    line-height:1.45;word-break:keep-all;overflow-wrap:anywhere;
  }
  html[data-theme="dark"] .board-agenda-private-label{
    color:#ffdfa2;background:#4a371d;border-color:#856138;
  }
`;
export const boardMaterialPrintCss=`
  ${boardAgendaPrivacyCss}
  .board-material-read,.regulation-read{min-width:0;color:var(--theme-text,#172822);font-size:16px;line-height:1.65;word-break:keep-all;overflow-wrap:anywhere;}
  .board-material-read h1 { font-size:1.35em; margin:.35em 0 1rem; text-align:center; }
  .board-material-read h2 { font-size:1.12em; margin:1em 0 .4em; }
  .board-material-read :is(small,span):not(.board-agenda-private-label) { font-size:inherit; }
  .board-material-read img { max-width:100%; height:auto; }
  .board-material-read table.meeting-meta { width:100%;border-collapse:collapse;border:1px solid var(--theme-border,#d3e2d8);margin:0 0 1rem;background:var(--theme-surface,#fff); }
  .board-material-read .meeting-meta :is(th,td) { padding:.45rem .65rem;text-align:start;vertical-align:top;border-bottom:1px solid var(--theme-border,#d3e2d8); }
  .board-material-read .meeting-meta th { width:5rem;background:var(--theme-surface-alt,#f1f6f3);white-space:nowrap; }
  .board-material-read .source-agenda-row { margin:0;padding:.55rem 0;border-bottom:1px solid var(--theme-border,#d3e2d8); }
  .board-material-read .source-agenda-row:has(> .source-agenda-body) { display:grid;grid-template-columns:minmax(5.4em,auto) minmax(0,1fr);align-items:start;gap:.55rem; }
  .board-material-read .source-agenda-row:has(> .source-agenda-body) > strong { white-space:nowrap; }
  .board-material-read .source-agenda-body { min-width:0; }
  .board-material-read .source-agenda-body > small { display:block;color:var(--theme-muted,#475569); }
  .board-material-read .empty-line { margin:.3rem 0 .6rem;color:var(--theme-muted,#475569); }
  .board-material-read .board-annexes { margin-block:1.125rem; }
  .board-annex-controls,.board-annex-chips,.board-annex-end { display:flex; align-items:center; gap:6px 10px; flex-wrap:wrap; min-width:0; }
  .board-annex-controls { justify-content:space-between; margin-bottom:6px; }
  .board-material-read button,.document-pdf-loader button {
    min-height:44px; padding:4px 10px; border:1px solid var(--theme-border,#d3e2d8); border-radius:8px;
    background:var(--theme-surface,#fff); color:var(--theme-text,#172822); font:inherit; cursor:pointer;
  }
  .board-material-read button:focus-visible,.board-annex-summary:focus-visible,.regulation-read summary:focus-visible {
    outline:2px solid var(--theme-accent,#08724c);outline-offset:-2px;
  }
  .board-annex-accordion,.regulation-appendix,.regulation-toc {
    border:1px solid var(--theme-border,#d3e2d8); border-radius:12px; margin:.5rem 0;
    background:var(--theme-surface,#fff); min-width:0; max-width:100%;
  }
  .board-annex-summary,.regulation-read summary{cursor:pointer;min-height:44px;padding:.55rem .7rem;font-size:15px}
  .board-annex-summary { display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.65rem;align-items:start;list-style:none; }
  .board-annex-summary::-webkit-details-marker { display:none; }
  .board-annex-title-group { min-width:0; }
  .board-annex-title-group > strong { display:block;margin-top:.2rem;min-width:0; }
  .board-annex-title-group .board-annex-withheld { display:block;width:fit-content;max-width:100%;margin-top:6px; }
  .board-annex-summary .board-annex-end { flex-wrap:nowrap; }
  .board-annex-arrow { width:.58rem;height:.58rem;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin-inline:.35rem; }
  .board-annex-accordion[open]>.board-annex-summary .board-annex-arrow {transform:rotate(225deg);}
  .board-annex-content { padding:0 .7rem .7rem; min-width:0; }
  .board-annex-chip { padding:1px 7px;border-radius:6px;background:var(--theme-surface-alt,#eaf4ee);color:var(--theme-text,#184c36);font-size:15px; }
  .board-material-read :is(.board-annex-private-notice,.board-annex-withheld){
    color:#704715;background:#fff3d5;border:1px solid #e8d3a5;border-radius:8px;
  }
  .board-material-read .board-annex-private-notice { padding:.55rem .7rem;margin:.5rem 0; }
  html[data-theme="dark"] .board-material-read :is(.board-annex-private-notice,.board-annex-withheld){
    color:#ffdfa2!important;background:#4a371d!important;border-color:#856138!important;
  }
  .regulation-read { max-width:780px;margin-inline:auto;font-size:16px;line-height:1.78; }
  .regulation-read :is(.regulation-chapter,.regulation-section,.regulation-article,.regulation-addenda){
    margin-block:1rem .4rem;padding:.3rem .55rem;font-weight:800;scroll-margin-block:1rem;
  }
  .regulation-read :is(.regulation-chapter,.regulation-article){background:var(--theme-surface-alt,#eef6f0);border-inline-start:3px solid var(--theme-accent,#08724c);}
  .regulation-read .regulation-addenda { border-top:1px solid var(--theme-border,#d3e2d8); }
  .regulation-read :is(.regulation-clause,.regulation-item) { margin-block:8px;padding-inline-start:1.4em;text-indent:-1.4em; }
  .regulation-read .regulation-item { margin-inline-start:1em; margin-block:4px; }
  .regulation-read .regulation-subitem { margin-inline-start:2em; }
  .regulation-toc :is(ul,ol) { margin:.1rem .75rem .8rem;padding-inline-start:1.25rem; }
  .regulation-toc a {display:inline-block;color:var(--theme-link,#08724c);padding-block:3px;text-decoration:underline;}
  .regulation-appendix-body {padding:0 .7rem .7rem;}
  .document-table-scroll { max-width:100%;min-width:0;overflow:auto; }
  .document-table-scroll:focus-visible {outline:2px solid var(--theme-accent,#08724c);outline-offset:-2px;}
  :is(.regulation-read,.board-material-read) .document-table-scroll table {display:table!important;width:100%;max-width:none;border-collapse:collapse;color:var(--theme-text,#172822)!important;font-size:15px!important;}
  :is(.regulation-read,.board-material-read) .document-table-scroll :is(td,th) {font-size:15px!important;min-width:7.5rem;border:1px solid var(--theme-border,#d3e2d8);padding:.35em .5em;vertical-align:top;}
  .regulation-read :is(th,td,p,span,div,li,b,strong,em)[style*="font-size"]{font-size:inherit!important}
  .regulation-read :is(td,th,table,tbody,tr,span,p,div)[style*="background"]{background-color:transparent!important}
  .regulation-read .document-table-scroll th {background:var(--theme-surface-alt,#eef6f0)!important;}
  html[data-theme="dark"] .regulation-read [style*="color"] {color:var(--theme-text,#f0f5f1)!important}
  @media print {
    .board-material-read,.regulation-read {color:#0f172a;background:#fff;max-width:none;}
    .board-annex-controls,.board-annex-arrow,.regulation-toc,.document-pdf-loader {display:none!important;}
    .board-annex-accordion:not(.board-annex-pdf) {break-before:page;}
    .board-annex-accordion::details-content,.regulation-appendix::details-content {display:block;content-visibility:visible!important;}
    .board-annex-accordion,.regulation-appendix {border:0;border-radius:0;}
    .document-table-scroll {overflow:visible;}
  }
`;

function createModuleCache(path,integrity){
  let saved,sequence=0;
  function preload(doc,url,signal){
    const link=doc.createElement('link');link.rel='modulepreload';link.href=url;
    link.integrity=integrity;link.crossOrigin='anonymous';
    const pending=new Promise((resolve,reject)=>{
      const abort=()=>{link.remove();finish(false);};
      function finish(ok){
        link.onload=link.onerror=null;
        if(ok)resolve();else reject(Error('PDF_MODULE'));
      }
      link.onload=()=>finish(true);link.onerror=()=>finish(false);
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted)abort();else doc.head.append(link);
    });
    return pending.then(()=>{signal.throwIfAborted();return import(url);}).finally(()=>link.remove());
  }
  function load(doc,signal){
    signal?.throwIfAborted();
    if(!saved){
      const attempt={attempt:sequence++,module:null};
      const url=new URL(path,import.meta.url);
      if(attempt.attempt)url.searchParams.set('retry',String(attempt.attempt));
      saved=attempt;
      attempt.promise=window.ERPReadDeadline.run(owned=>preload(doc,url.href,owned))
        .then(module=>{attempt.module=module;return attempt;})
        .catch(error=>{reset(attempt);throw error;});
    }
    const active=saved,forget=()=>{if(!active.module)reset(active);};
    if(active.module||!signal)return active.promise;
    signal.addEventListener('abort',forget,{once:true});
    return active.promise.finally(()=>signal.removeEventListener('abort',forget));
  }
  function reset(attempt){if(attempt&&saved===attempt)saved=null;}
  return {load,reset};
}

const pdfViewer=createModuleCache('/shared/inline_pdf_viewer_revision_v1.js?v=cf-f486a8fe8cb1c7f40456ae6c82a61097','sha384-VYXzaQ9W+Ho7Jam5OWF8MQP6/ddtRkEWSos6kzLgg0/phbpFOmlO7ODAfujJPPYS');
const pdfEngine=createModuleCache('/shared/vendor/pdfjs/pdf.mjs','sha384-0OgWHZfXor+qczHagCPClXPhU5PNRmQHN/nLlm+WoS1ia5Q91mavvN5QmkBVNq6F');

const pdfPrintEngine=createModuleCache('/shared/pdf-page-renderer.js?v=cf-9ef5bc2e05ebab932c948160d493327c',
    'sha384-NpCWbUQXk2uCzJOu7s7tJKElYDDzqf75ZijjLCeJAJEzRrmG1UZLrYWAPBP8j3DA');

export const boardPdfPagesPrintCss=`
  @page {size:A4;margin:16mm 18mm;}
  @page board-annex-portrait {size:A4 portrait;margin:0;}
  @page board-annex-landscape {size:A4 landscape;margin:0;}
  .board-pdf-print-page img{display:block;width:100%;height:100%;max-width:none;object-fit:contain;}
  @media print{
    body{margin:0;}
    .board-material-read > .board-annexes{display:contents;}
    .board-pdf-print-page{page:board-annex-portrait;break-before:page;break-inside:avoid;width:210mm;height:296.5mm;}
    .board-pdf-print-page.landscape{page:board-annex-landscape;width:297mm;height:209.5mm;}
  }
`;

export async function prepareBoardPdfPrint(body,files,{loadPdf,createUrl,signal,parentDocument=document}){
  const markers=[...body.querySelectorAll('[data-board-print-file]')],byId=new Map(files.map(file=>[String(file.id),file]));
  if(markers.length!==files.length||byId.size!==files.length
    ||new Set(markers.map(node=>node.dataset.boardPrintFile)).size!==files.length
    ||markers.some(node=>!byId.has(node.dataset.boardPrintFile)))throw Error('BOARD_PRINT_ATTACHMENT_LIST');
  if(!markers.length)return;
  const group=new AbortController(),abort=()=>group.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort',abort,{once:true});
  const run=(fn,timeoutMs)=>window.ERPReadDeadline.run(fn,{signal:group.signal,timeoutMs});
  try {
    const {module}=await run(owned=>pdfPrintEngine.load(parentDocument,owned),10000);
    const pages=new Array(markers.length);
    let index=0;
    const worker=async()=>{
      while(index<markers.length){
        const i=index++,file=byId.get(markers[i].dataset.boardPrintFile);
        const source=await run(owned=>loadPdf(file,{signal:owned}),30000);
        const url=URL.createObjectURL(source);
        try{
          const rendered=await run(owned=>module.renderPdfUrlToImages(url,{output:'blob',signal:owned}),60000);
          if(!rendered.length||(Number(file.page_count)>0&&rendered.length!==Number(file.page_count)))
            throw Error('BOARD_PRINT_ATTACHMENT_PAGE_COUNT');
          pages[i]=rendered;
        }finally{URL.revokeObjectURL(url);}
      }
    };
    await Promise.all(Array.from({length:Math.min(2,markers.length)},worker));
    group.signal.throwIfAborted();
    for(const [i,marker] of markers.entries()){
      const file=byId.get(marker.dataset.boardPrintFile),doc=body.ownerDocument;
      marker.replaceWith(...pages[i].map(({blob,width,height,pageNumber})=>{
        const sheet=doc.createElement('section'),image=doc.createElement('img');
        sheet.className='board-pdf-print-page'+(width>height?' landscape':'');
        sheet.dataset.pdfAttachmentId=String(file.id);sheet.dataset.pdfPage=String(pageNumber);
        image.src=createUrl(blob);image.alt=(file.title||file.original_filename||'별첨')+' '+pageNumber+'쪽';
        sheet.append(image);return sheet;
      }));
    }
  }finally{
    group.abort();
    signal?.removeEventListener('abort',abort);
  }
}

export function mountDocumentPdf(host,options){
  let disposed=false,destroy,attempt;
  const current=()=>!disposed&&host.isConnected&&(!options.current||options.current());
  const load=async(expiresAt=performance.now()+PDF_LIMIT_MS)=>{
    if(attempt||!current())return;
    const owned=new AbortController();attempt=owned;
    const state=host.ownerDocument.createElement('div');state.className='document-pdf-loader';
    state.setAttribute('role','status');state.textContent='PDF를 불러오는 중…';host.replaceChildren(state);
    try{
      const timeoutMs=expiresAt-performance.now();
      if(timeoutMs<=0)throw Error('PDF_TIMEOUT');
      const {module}=await window.ERPReadDeadline.run(
        signal=>pdfViewer.load(host.ownerDocument,signal),{signal:owned.signal,timeoutMs}
      );
      if(!current()||attempt!==owned)return;
      if(performance.now()>=expiresAt)throw Error('PDF_TIMEOUT');
      destroy=module.mountInlinePdf(host,{...options,expiresAt,current,
        loadEngine:signal=>pdfEngine.load(host.ownerDocument,signal),resetEngine:pdfEngine.reset});
    }catch(_){
      if(!current()||attempt!==owned||owned.signal.aborted)return;
      const retry=host.ownerDocument.createElement('button');retry.type='button';retry.textContent='다시 시도';
      retry.addEventListener('click',()=>void load(),{once:true});
      state.replaceChildren(host.ownerDocument.createTextNode('PDF를 불러오지 못했습니다. '),retry);
    }finally{if(attempt===owned)attempt=null;}
  };
  void load(options.expiresAt);
  return ()=>{disposed=true;attempt?.abort();attempt=null;destroy?.();host.replaceChildren();};
}

function wrapTables(root){
  for(const table of root.querySelectorAll('table')){
    if(table.matches('table.meeting-meta')||table.parentElement.classList.contains('document-table-scroll'))continue;
    const wrap=root.ownerDocument.createElement('div');wrap.className='document-table-scroll';wrap.tabIndex=0;
    wrap.setAttribute('role','region');wrap.setAttribute('aria-label',table.caption?.textContent.trim()||'표');
    table.before(wrap);wrap.append(table);
  }
}

export function renderRegulationLayout(root,{print=false}={}){
  const doc=root.ownerDocument;
  root.classList.add('regulation-read');wrapTables(root);
  const tocItems=[],prefix='doc-regulation-'+(++regulationId)+'-';
  for(const body of root.querySelectorAll('p,.article-content,.board-annex-body')){
    if(!body.querySelector(':scope > br')||body.querySelector(':scope > :is(p,div,table,ul,ol)'))continue;
    const split=doc.createDocumentFragment();
    let row=doc.createElement('div');row.className='regulation-line';
    for(const node of [...body.childNodes]){
      if(node.nodeName==='BR'){if(row.textContent.trim())split.append(row);row=doc.createElement('div');row.className='regulation-line';}
      else row.append(node);
    }
    if(row.childNodes.length)split.append(row);
    if(body.tagName==='P')body.replaceWith(split);else body.replaceChildren(split);
  }
  const titles=new Set();
  for(const node of root.querySelectorAll('h1,h2,h3,h4,h5,p,.regulation-line,.chapter-title,.section-title,.article-title,.addenda-title')){
    if(node.closest('table'))continue;
    const title=node.textContent.trim();
    if(annexTitle.test(title)){titles.add(node);continue;}
    let kind;
    if(chapterTitle.test(title))kind='chapter';
    else if(sectionTitle.test(title))kind='section';
    else if(/^부\s*칙(?:\s|$)/.test(title))kind='addenda';
    else if(articleTitle.test(title))kind='article';
    else if(clause.test(title))kind='clause';
    else if(item.test(title)){
      kind='item';if(/^[가-하]/.test(title))node.classList.add('regulation-subitem');
    }
    if(!kind)continue;
    node.classList.add('regulation-'+kind);
    if(kind==='chapter'||kind==='article'){node.id=prefix+tocItems.length;tocItems.push({node,title,kind});}
  }
  const headers=[...titles].map(title=>title.parentElement.matches('.article-card')?title.parentElement:title);
  for(const header of headers){
    if(!header.isConnected&&!root.contains(header))continue;
    const details=doc.createElement('details'),summary=doc.createElement('summary'),body=doc.createElement('div');
    details.className='regulation-appendix';summary.textContent=header.querySelector('.article-title')?.textContent.trim()||header.textContent.trim();
    body.className='regulation-appendix-body';details.open=print;
    let following=header.nextElementSibling;
    if(header.matches('.article-card')){
      for(const child of [...header.children])if(!child.matches('.article-title'))body.append(child);
    }
    header.replaceWith(details);details.append(summary,body);
    while(following&&!headers.includes(following)&&!following.matches('.regulation-chapter,.regulation-article,.regulation-addenda')&&
        !following.querySelector('.regulation-chapter,.regulation-article,.regulation-addenda')){
      const next=following.nextElementSibling;body.append(following);following=next;
    }
  }
  if(!print&&tocItems.filter(x=>x.kind==='article').length>=5){
    const details=doc.createElement('details'),summary=doc.createElement('summary'),list=doc.createElement('ul');
    details.className='regulation-toc';summary.textContent='목차 보기 (장·조)';
    for(const {node,title} of tocItems){
      const li=doc.createElement('li'),a=doc.createElement('a');
      a.href='#'+node.id;a.textContent=title;
      a.addEventListener('click',event=>{
        event.preventDefault();node.setAttribute('tabindex','-1');node.focus({preventScroll:true});
        node.scrollIntoView({block:'start',behavior:doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      });
      li.append(a);list.append(li);
    }
    details.append(summary,list);root.prepend(details);
  }
}

function agendaTitle(row){
  const body=row.querySelector(':scope > .source-agenda-body');
  return (body||row).querySelector(':scope > span:not(.board-agenda-private-label),:scope > h3,:scope > h4');
}

function layoutBoardAgendaRows(root){
  for(const row of root.querySelectorAll('.source-agenda-row')){
    if(row.querySelector(':scope > .source-agenda-body'))continue;
    const number=row.querySelector(':scope > strong'),title=agendaTitle(row);
    if(!number||!title)continue;
    const body=root.ownerDocument.createElement('div');
    body.className='source-agenda-body';
    for(const child of [...row.childNodes]){
      if(child!==number)body.append(child);
    }
    row.append(body);
  }
}

const normalizedAgendaTitle=value=>String(value||'').trim().replace(
  /^(?:(?:보고|의결|토의|기타)\s*)?(?:제\s*)?\d+\s*(?:호|[.)])\s*[:：.-]?\s*/u,''
);

// These badges are only positional presentation. Callers provide metadata after
// the original document access check; no title or reason is inferred or revealed
// in a member copy. Prefer the typed agenda number to disambiguate equal titles.
export function markBoardPrivateAgendas(root,rows=[]){
  const doc=root.ownerDocument,used=new Set();
  const agenda=[...root.querySelectorAll('.source-agenda-row')].map(row=>({
    title:agendaTitle(row),number:row.querySelector(':scope > strong')?.textContent.trim(),id:boardAgendaIds.get(row)
  })).filter(item=>item.title);
  const headings=[...new Set([...root.querySelectorAll('h2,h3,h4,strong')].filter(node=>
    !node.closest('.source-agenda-row,.board-annexes,.board-agenda-private-label')
  ).map(node=>node.closest('h2,h3,h4')||node))];
  for(const item of rows){
    const title=String(item?.title||'').trim(),reason=String(item?.reason||'').trim();
    if(!title||!reason)continue;
    const matches=agenda.filter(x=>x.title.textContent.trim()===title);
    const id=String(item.id||item.agenda_id||'');
    const byIdentity=id?agenda.find(x=>x.id===id):null;
    let destination=byIdentity?.title||(item.number
      ?matches.find(x=>x.number===String(item.number).trim())?.title
      :matches.length===1?matches[0].title:null);
    if(used.has(destination))destination=null;
    if(!destination&&!matches.length){
      const matchesLegacy=headings.filter(node=>!used.has(node)&&normalizedAgendaTitle(node.textContent)===normalizedAgendaTitle(title));
      if(matchesLegacy.length===1)destination=matchesLegacy[0];
    }
    const label=doc.createElement('span');label.className='board-agenda-private-label';
    label.textContent='조합원 비공개 · 사유: '+reason;
    if(destination){
      used.add(destination);
      destination.after(label);
    }else{
      // Older, manually composed documents may not contain a matchable heading.
      // Keep the reason with its title instead of labelling a different agenda.
      const info=doc.createElement('div'),name=doc.createElement('strong');
      name.textContent=title;info.append(name,label);root.append(info);
    }
  }
}

export function renderBoardMaterial(root,{title='',content='',files=[],privacy=[],confidentialAgendas=[],loadPdf,authorizePdfExport,openPdf,downloadPdf,current=()=>true,print=false}={}){
  const doc=root.ownerDocument,template=doc.createElement('template');
  const element=(tag,cls,label)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(label)el.textContent=label;return el;};
  template.innerHTML=String(content||'');
  const byId=new Map(files.map(file=>[file.id,file])), seen=new Set(), stop=new Set(), folds=[];
  const privateByKey=new Map(privacy.map(row=>[row.key,row]));
  const annexes=element('div','board-annexes');
  let count=0,sourcePosition=0,disposed=false;
  root.classList.add('board-material-read');
  const active=()=>!disposed&&current();
  const chip=(text,cls)=>element('span','board-annex-chip'+(cls?' '+cls:''),text);
  function makeAnnex(source,file){
    const ordinal=++count;
    const annexKey=file?'pdf:'+file.id:source?.dataset.boardEntryKey||'text:'+(source?.dataset.boardAnnexId||sourcePosition);
    const meta=privateByKey.get(annexKey)||(!file&&!source?.dataset.boardAnnexId
      ?privacy.find(row=>row.key.startsWith('text:legacy-')&&row.source_rank===sourcePosition):null);
    const heading=source?.querySelector('.board-annex-heading');
    const origTitle=file?.title||file?.original_filename||heading?.querySelector('h1,h2,h3')?.textContent.trim()||'별첨';
    const kind=file?(Number.isInteger(file.page_count)?'PDF · '+file.page_count+'쪽':'PDF')
      :(source?.matches('.board-rule-annex')||source?.querySelector('.board-rule-annex,.board-annex-article')||
        /제\s*\d+\s*[장조]/.test(source?.querySelector('.board-annex-body')?.textContent||'')?'규정':'문서');
    const number=meta?.ordinal||heading?.querySelector('span')?.textContent.match(/별첨\s*(\d+)/)?.[1]||ordinal;
    const label=meta?.agenda_label||heading?.querySelector('.board-annex-agenda-label')?.textContent||
      heading?.querySelector('span')?.textContent.match(/^((?:보고|의결|토의|기타) 안건 \d+호 첨부|제\d+호 안건|공통 자료)/)?.[1];
    const agenda=label?.replace(/^(보고|의결|토의|기타) 제(\d+)호$/,'$1 안건 $2호 첨부');
    const details=element('details','board-annex-accordion'+(file?' board-annex-pdf':''));
    const summary=element('summary','board-annex-summary'),titleGroup=element('span','board-annex-title-group'),
      leading=element('span','board-annex-chips'),end=element('span','board-annex-end');
    leading.append(chip('별첨 '+number));if(agenda)leading.append(chip(agenda));
    titleGroup.append(leading,element('strong','',origTitle));
    if(meta&&!meta.included)titleGroup.append(chip('조합원 비공개'+(meta.reason?' · 사유: '+meta.reason:''),'board-annex-withheld'));
    end.append(chip(kind));
    const arrow=element('span','board-annex-arrow');arrow.setAttribute('aria-hidden','true');end.append(arrow);
    summary.append(titleGroup,end);details.append(summary);folds.push(details);
    if(print){
      if(file)details.dataset.boardPrintFile=String(file.id);
      else details.open=true;
    }
    const body=element('div','board-annex-content');details.append(body);
    if(!file){
      const raw=source.querySelector('.board-annex-body')||source;
      for(const child of raw.childNodes)if(child!==heading)copy(child,body,false);
      if(kind==='규정')renderRegulationLayout(body,{print});else wrapTables(body);
    }else if(loadPdf&&!print){
      let clear;
      const close=()=>{clear?.();clear=null;};
      stop.add(close);
      details.addEventListener('toggle',()=>{
        if(!details.open||!active()){close();return;}
        if(!clear)clear=mountDocumentPdf(body,{current:()=>active()&&details.open,
          filename:file.original_filename||file.title,loadPdf:options=>loadPdf(file,options),authorizeExport:authorizePdfExport});
      });
    }else if(!print){
      const status=element('span');status.setAttribute('role','status');
      for(const [label,fn] of [['PDF 보기',openPdf],['다운로드',downloadPdf]]){
        if(!fn)continue;
        const b=element('button','',label);b.type='button';
        b.addEventListener('click',async()=>{
          if(b.disabled||!active())return;b.disabled=true;status.textContent='';
          try{await fn(file);}catch(_){if(active())status.textContent='PDF를 불러오지 못했습니다.';}finally{b.disabled=false;}
        });
        body.append(b);
      }
      body.append(status);
    }
    return details;
  }
  function copy(source,parent,extract=true){
    if(source.nodeType===3){parent.append(doc.createTextNode(source.nodeValue));return;}
    if(source.nodeType!==1||DROP.has(source.tagName)||source.classList.contains('board-annex-toggle'))return;
    if(extract&&source.matches('.board-annex-private-notice')){
      ++count;annexes.append(element('div','board-annex-private-notice',source.textContent));return;
    }
    if(extract&&source.matches('.board-pdf-annex,.board-text-annex,.board-rule-annex')){
      sourcePosition++;
      if(!source.classList.contains('board-pdf-annex'))annexes.append(makeAnnex(source,null));
      else {
        const file=byId.get(source.dataset.boardPdfId);
        if(print&&source.dataset.boardPdfId&&!file)throw Error('BOARD_PRINT_ATTACHMENT_LIST');
        if(file&&!seen.has(file.id)){seen.add(file.id);annexes.append(makeAnnex(source,file));}
      }
      return;
    }
    if(!TAGS.has(source.tagName)){for(const child of source.childNodes)copy(child,parent,extract);return;}
    const safe=element(source.tagName),classes=[...source.classList].filter(c=>CLASS.test(c));
    if(classes.length)safe.className=classes.join(' ');
    const agendaId=source.dataset.boardSourceAgendaId;
    if(source.matches('.source-agenda-row')&&/^[0-9a-f-]{36}$/i.test(agendaId||''))boardAgendaIds.set(safe,agendaId);
    if(source.tagName==='IMG'){
      const src=source.getAttribute('src')||'';if(!safeImage.test(src))return;
      safe.src=src;safe.alt=source.getAttribute('alt')||'';
    }
    for(const attr of ['rowspan','colspan','start']){
      const value=source.getAttribute(attr);if(value&&/^\d{1,3}$/.test(value))safe.setAttribute(attr,value);
    }
    for(const prop of ['textAlign','fontWeight','fontStyle','textDecorationLine']){
      const value=source.style?.[prop];if(value&&/^[\w\s-]+$/.test(value))safe.style[prop]=value;
    }
    for(const child of source.childNodes)copy(child,safe,extract);
    parent.append(safe);
  }
  const output=doc.createDocumentFragment();
  for(const child of template.content.childNodes)copy(child,output);
  for(const file of files)if(!seen.has(file.id))annexes.append(makeAnnex(null,file));
  if(count){
    const bar=element('div','board-annex-controls'),controls=element('div','board-annex-end');
    bar.append(element('strong','','별첨 '+count+'건'));
    if(!print&&folds.length)for(const [label,open] of [['모두 펼치기',true],['모두 접기',false]]){
      const b=element('button','',label);b.type='button';b.addEventListener('click',()=>{if(active())folds.forEach(row=>{row.open=open;});});controls.append(b);
    }
    bar.append(controls);annexes.prepend(bar);output.append(annexes);
  }
  const confirmedTitle=String(title||'').trim();
  if(confirmedTitle){
    const heading=output.querySelector('.board-one-paper > h1')||output.querySelector('h1');
    if(heading)heading.textContent=confirmedTitle;
    else output.prepend(element('h1','',confirmedTitle));
  }
  root.replaceChildren(output);
  layoutBoardAgendaRows(root);
  markBoardPrivateAgendas(root,confidentialAgendas);
  wrapTables(root);
  return ()=>{disposed=true;for(const close of stop)close();stop.clear();};
}

export function prepareBoardPdfOpen(open=window.open.bind(window)){
  const popup=open('','_blank');
  if(!popup)throw Error('POPUP');
  popup.opener=null;popup.document.body.textContent='PDF를 불러오는 중입니다…';
  return popup;
}
