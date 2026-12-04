/* Shared, read-only rendering for the publication preview and the document box. */
const TAGS=new Set('A ARTICLE B BLOCKQUOTE BR CAPTION DD DIV DL DT EM H1 H2 H3 H4 H5 H6 HEADER HR I IMG LI OL P SECTION SMALL SPAN STRONG TABLE TBODY TD TH THEAD TR U UL'.split(' '));
const DROP=new Set('AUDIO BUTTON EMBED FORM IFRAME INPUT LINK MATH META OBJECT SCRIPT SELECT STYLE SVG TEMPLATE TEXTAREA VIDEO'.split(' '));
const CLASS=/^(?:board-(?:one-paper|text-annex|annex-heading|annex-body|memo-space|memo-line)|meeting-meta|source-agenda-(?:row|detail))$/;
const safeImage=/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i;

export const boardMaterialPrintCss=`
  .board-material-read { color:#0f172a; line-height:1.65; overflow-wrap:anywhere; }
  .board-material-read h1 { font-size:1.28em; margin:.35em 0; }
  .board-material-read h2 { font-size:1.12em; margin:1em 0 .4em; }
  .board-material-read img { max-width:100%; height:auto; }
  .board-material-read .meeting-meta { display:flex; gap:.35rem 1rem; flex-wrap:wrap; padding:.7rem; background:#f2f6fb; }
  .board-material-read .source-agenda-row { display:flex; flex-wrap:wrap; gap:.25rem .65rem; margin:.4rem 0; }
  .board-material-read .board-text-annex,.board-material-read .board-reader-file { margin:1rem 0; padding:.8rem; border:1px solid #dbe5ef; border-radius:10px; }
  .board-material-read .board-annex-heading > span { font-size:.85em; color:#475569; }
  .board-material-read .board-reader-file { display:flex; gap:.45rem .8rem; align-items:center; flex-wrap:wrap; }
  .board-material-read .board-reader-file strong,.board-material-read .board-reader-file span { min-width:0; }
  .board-material-read .board-reader-file button { cursor:pointer; border-radius:7px; color:var(--erp-ink,#1a3b61); background:#fff; border:1px solid #b8cce2; padding:.38rem .6rem; font:inherit; }
  .board-material-read .board-reader-file button:disabled { cursor:wait; opacity:.65; }
  .board-material-read table { display:block; max-width:100%; overflow:auto; border-collapse:collapse; }
  .board-material-read :is(td,th) { border:1px solid #dbe5ef; padding:.3em .45em; }
  @media print {
    .board-material-read .board-reader-file button,.board-material-read .board-reader-file [role="status"] { display:none!important; }
    .board-material-read .board-text-annex { break-before:page; }
    .board-material-read table { display:table; overflow:visible; }
  }
`;

export function renderBoardMaterial(root,{content='',files=[],openPdf,downloadPdf,current=()=>true}={}){
  const document=root.ownerDocument, template=document.createElement('template');
  template.innerHTML=String(content||'');
  const byId=new Map(files.map(file=>[file.id,file])), seen=new Set();
  root.classList.add('board-material-read');
  // Passing an iframe/HTML document between screens would import active content.
  // Rebuild only the document elements, never controls or URLs from the input HTML.
  const fileRow=(file,label)=>{
    seen.add(file.id);
    const row=document.createElement('section'), title=document.createElement('strong'), status=document.createElement('span');
    row.className='board-reader-file';row.dataset.boardPdf=file.id;
    title.textContent=[label,file.title||file.original_filename||'별첨','PDF'].filter(Boolean).join(' · ');
    row.append(title);status.setAttribute('role','status');
    for(const [name,action] of [['PDF 보기',openPdf],['다운로드',downloadPdf]]){
      if(!action)continue;
      const button=document.createElement('button');
      button.type='button';button.textContent=name;button.setAttribute('aria-label',title.textContent+' '+name);
      button.addEventListener('click',async()=>{
        if(button.disabled||!current())return;
        button.disabled=true;status.textContent='';
        try{await action(file);}
        catch(_){if(current())status.textContent='PDF를 열 수 없습니다. 열람 권한 또는 공개 상태를 확인해 주세요.';}
        finally{button.disabled=false;}
      });
      row.append(button);
    }
    row.append(status);return row;
  };
  const copy=(source,parent)=>{
    if(source.nodeType===3){parent.append(document.createTextNode(source.nodeValue));return;}
    if(source.nodeType!==1||DROP.has(source.tagName)||source.classList.contains('board-annex-toggle'))return;
    if(source.classList.contains('board-pdf-annex')){
      const file=byId.get(source.dataset.boardPdfId);
      if(file&&!seen.has(file.id))parent.append(fileRow(file,source.querySelector('.board-annex-heading > span')?.textContent.trim()));
      return;
    }
    if(!TAGS.has(source.tagName)){for(const child of source.childNodes)copy(child,parent);return;}
    const safe=document.createElement(source.tagName), classes=[...source.classList].filter(c=>CLASS.test(c));
    if(classes.length)safe.className=classes.join(' ');
    if(source.tagName==='IMG'){
      const src=source.getAttribute('src')||'';
      if(!safeImage.test(src))return;
      safe.src=src;safe.alt=source.getAttribute('alt')||'';
    }
    for(const attr of ['rowspan','colspan','start']){
      const value=source.getAttribute(attr);
      if(value&&/^\d{1,3}$/.test(value))safe.setAttribute(attr,value);
    }
    for(const prop of ['textAlign','fontWeight','fontStyle','textDecorationLine','color','backgroundColor']){
      const value=source.style?.[prop];
      if(value&&/^[\w\s#,.()%+-]+$/.test(value)&&!/url|var|image/i.test(value))safe.style[prop]=value;
    }
    for(const child of source.childNodes)copy(child,safe);
    parent.append(safe);
  };
  const output=document.createDocumentFragment();
  for(const child of template.content.childNodes)copy(child,output);
  for(const file of files)if(!seen.has(file.id))output.append(fileRow(file,'별첨'));
  root.replaceChildren(output);
}

export function prepareBoardPdfOpen(open=window.open.bind(window)){
  const popup=open('','_blank');
  if(!popup)throw Error('POPUP');
  popup.opener=null;popup.document.body.textContent='PDF를 불러오는 중입니다…';
  return popup;
}
