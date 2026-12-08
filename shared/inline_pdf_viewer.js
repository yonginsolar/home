import { beginPdfDocument } from './pdf-page-renderer.js?v=1.0.2';

const MAX_BYTES=64*1024*1024;
const DEADLINE_MS=10000;
const css=`
.inline-pdf-viewer{box-sizing:border-box;min-width:0;max-width:100%;margin:.5rem 0;border:1px solid var(--theme-border,#dbe5df);border-radius:12px;background:var(--theme-surface,#fff);color:var(--theme-text,#172822);font:inherit;font-size:15px;line-height:1.5}
.inline-pdf-viewer *, .inline-pdf-viewer *::before{box-sizing:border-box}
.inline-pdf-viewer [hidden]{display:none!important}
.inline-pdf-tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:8px;border-bottom:1px solid var(--theme-border,#dbe5df)}
.inline-pdf-tools>span{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px;font-variant-numeric:tabular-nums}
.inline-pdf-viewer :is(button,a){min-height:44px;padding:4px 9px;border:1px solid var(--theme-border,#dbe5df);border-radius:8px;background:var(--theme-surface,#fff);color:var(--theme-text,#172822);font:inherit;cursor:pointer;text-decoration:none}
.inline-pdf-viewer a{display:inline-flex;align-items:center}
.inline-pdf-viewer button:disabled{opacity:.5;cursor:default}
.inline-pdf-viewer :is(a,button,.inline-pdf-canvas-view):focus-visible{outline:2px solid var(--theme-accent,#08724c);outline-offset:-2px}
.inline-pdf-canvas-view{max-width:100%;min-width:0;max-height:min(72vh,60rem);overflow:auto;overscroll-behavior:contain;background:var(--theme-surface-alt,#f1f6f3);padding:8px}
.inline-pdf-canvas-view canvas{max-width:none;display:block;margin-inline:auto;background:white}
.inline-pdf-status:not(:empty){padding:9px 12px;color:var(--theme-muted,#4b6057)}
.inline-pdf-status[aria-busy="true"]::before{content:"";display:inline-block;width:.8em;height:.8em;margin-inline-end:8px;vertical-align:baseline;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:inline-pdf-spin .8s linear infinite}
@keyframes inline-pdf-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.inline-pdf-status[aria-busy="true"]::before{animation:none}}
@media print{.inline-pdf-viewer{display:none!important}}
`;

async function checkedPdf(value,signal,limit){
  if(value instanceof Blob){
    if(!value.size||value.size>limit)throw Error('PDF_SIZE');
    if(!(await value.slice(0,1024).text()).includes('%PDF-'))throw Error('PDF_FORMAT');
    return value.slice(0,value.size,'application/pdf');
  }
  if(!(value instanceof Response)||!value.ok)throw Error('PDF_READ');
  if(Number(value.headers.get('Content-Length'))>limit||!value.body)throw Error('PDF_SIZE');
  const reader=value.body.getReader(),chunks=[];
  const cancel=()=>void reader.cancel().catch(()=>{});
  signal.addEventListener('abort',cancel,{once:true});
  let size=0;
  try{
    if(signal.aborted)throw Error('PDF_ABORT');
    for(;;){
      const {done,value:part}=await reader.read();
      if(signal.aborted)throw Error('PDF_ABORT');
      if(done)break;
      size+=part.byteLength;
      if(size>limit)throw Error('PDF_SIZE');
      chunks.push(part);
    }
  }catch(error){cancel();throw error;}
  finally{signal.removeEventListener('abort',cancel);}
  return checkedPdf(new Blob(chunks,{type:'application/pdf'}),signal,limit);
}

export function mountInlinePdf(host,{loadPdf,filename='첨부.pdf',current=()=>true,byteLimit=MAX_BYTES}={}){
  const doc=host.ownerDocument,win=doc.defaultView;
  const make=(tag,cls,label)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(label)n.textContent=label;return n;};
  const style=make('style');style.textContent=css;
  const root=make('section','inline-pdf-viewer'),tools=make('div','inline-pdf-tools'),status=make('div','inline-pdf-status');
  root.setAttribute('aria-label','PDF 바로 보기');status.setAttribute('role','status');
  const viewport=make('div','inline-pdf-canvas-view');
  viewport.hidden=true;viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label','PDF 페이지');
  root.append(style,tools,status,viewport);host.replaceChildren(root);
  const filenameSafe=String(filename).replace(/[\\/\u0000-\u001f]/g,'_').slice(0,160);
  const downloadName=/\.pdf$/i.test(filenameSafe)?filenameSafe:(filenameSafe||'첨부')+'.pdf';
  let destroyed=false,number=1,zoom=1,pdf,task,request,drawing,blobUrl,resizeObserver;
  let loadEpoch=0,drawEpoch=0,resizeId=0,lastWidth=0;
  const active=()=>!destroyed&&host.isConnected&&current();
  const button=(parent,title,fn,label)=>{const b=make('button','',title);b.type='button';if(label)b.setAttribute('aria-label',label);b.addEventListener('click',fn);parent.append(b);return b;};
  const nav=make('span'),scaleTools=make('span'),links=make('span');tools.append(nav,scaleTools,links);
  const back=button(nav,'이전 쪽',()=>changePage(-1));
  const pages=make('output','','—');nav.append(pages);
  const next=button(nav,'다음 쪽',()=>changePage(1));
  const minus=button(scaleTools,'−',()=>changeZoom(-.25),'축소');
  const percent=make('output','','100%');scaleTools.append(percent);
  const plus=button(scaleTools,'+',()=>changeZoom(.25),'확대');
  const fit=button(scaleTools,'폭 맞춤',()=>{zoom=1;void draw(true);});
  const open=make('a','','새 창으로 열기'),download=make('a','','다운로드');
  open.target='_blank';open.rel='noopener noreferrer';download.download=downloadName;
  links.append(open,download);
  const fallback=button(links,'다운로드',()=>void start(true));
  const retry=button(links,'다시 시도',()=>void start());
  function bar(){
    pages.textContent=pdf?number+' / '+pdf.numPages+'쪽':'—';
    percent.textContent=Math.round(100*zoom)+'%';
    back.disabled=!pdf||number<=1;next.disabled=!pdf||number>=pdf.numPages;
    minus.disabled=!pdf||zoom<=.5;plus.disabled=!pdf||zoom>=2.5;fit.disabled=!pdf||zoom===1;
    for(const a of [open,download]){a.hidden=!blobUrl;if(blobUrl)a.href=blobUrl;else a.removeAttribute('href');}
  }
  function show(text='',loading=false){
    status.textContent=text;status.setAttribute('aria-busy',String(loading));bar();
  }
  function changePage(step){if(!pdf||!active())return;number=Math.max(1,Math.min(pdf.numPages,number+step));void draw(true);}
  function changeZoom(step){if(!pdf||!active())return;zoom=Math.min(2.5,Math.max(.5,zoom+step));void draw(true);}
  function clearPdf(){
    drawEpoch+=1;drawing?.cancel();drawing=null;
    const oldTask=task;task=null;pdf=null;
    if(oldTask)void oldTask.destroy().catch(()=>{});
    viewport.replaceChildren();viewport.hidden=true;
  }
  async function draw(resetScroll=false){
    if(!pdf||!active())return;
    const version=++drawEpoch,ownedPdf=pdf,pageNumber=number;
    const valid=()=>active()&&pdf===ownedPdf&&version===drawEpoch;
    drawing?.cancel();drawing=null;
    show('PDF 쪽을 그리는 중…',true);
    let page,renderTask;
    try{
      page=await ownedPdf.getPage(pageNumber);
      if(!valid())return;
      const base=page.getViewport({scale:1}),available=Math.max(120,viewport.clientWidth-16);
      const size=page.getViewport({scale:available/base.width*zoom});
      const resolution=Math.min(win.devicePixelRatio||1,2.5,Math.sqrt(8000000/(size.width*size.height)),4096/Math.max(size.width,size.height));
      const canvas=make('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','PDF '+pageNumber+'쪽');
      canvas.width=Math.max(1,Math.ceil(size.width*resolution));canvas.height=Math.max(1,Math.ceil(size.height*resolution));
      canvas.style.width=Math.floor(size.width)+'px';canvas.style.height=Math.floor(size.height)+'px';
      renderTask=page.render({canvas,viewport:size,transform:[resolution,0,0,resolution,0,0],background:'#fff'});
      drawing=renderTask;await renderTask.promise;
      if(!valid())return;
      viewport.replaceChildren(canvas);if(resetScroll)viewport.scrollTo(0,0);
      retry.hidden=true;show();
    }catch(error){
      if(valid()&&error?.name!=='RenderingCancelledException'){show('PDF 쪽을 표시하지 못했습니다.');retry.hidden=false;}
    }finally{if(renderTask&&drawing===renderTask)drawing=null;page?.cleanup();}
  }
  async function start(downloadOnly=false){
    if(request||!active())return;
    const version=++loadEpoch,controller=new AbortController();request=controller;
    const currentLoad=()=>active()&&version===loadEpoch;
    let timedOut=false;
    const timer=setTimeout(()=>{
      if(!currentLoad())return;
      timedOut=true;controller.abort();request=null;
      if(!downloadOnly)clearPdf();
      show('PDF를 불러오지 못했습니다.');retry.hidden=false;fallback.hidden=!!blobUrl;
    },DEADLINE_MS);
    retry.hidden=true;fallback.hidden=true;
    show('PDF를 불러오는 중…',true);
    try{
      if(!downloadOnly)clearPdf();
      const blob=await checkedPdf(await loadPdf({signal:controller.signal}),controller.signal,byteLimit);
      if(!currentLoad()||controller.signal.aborted)return;
      if(blobUrl)URL.revokeObjectURL(blobUrl);
      blobUrl=URL.createObjectURL(blob);
      if(downloadOnly){show();download.click();retry.hidden=!!pdf;return;}
      const bytes=new Uint8Array(await blob.arrayBuffer());
      if(!currentLoad()||controller.signal.aborted)return;
      task=beginPdfDocument(bytes);
      const loaded=await task.promise;
      if(!currentLoad()||controller.signal.aborted)return;
      pdf=loaded;number=1;zoom=1;
      viewport.hidden=false;lastWidth=viewport.clientWidth;
      clearTimeout(timer);
      await draw(true);
    }catch(_){
      if(currentLoad()&&!timedOut){if(!downloadOnly)clearPdf();show('PDF를 불러오지 못했습니다.');retry.hidden=false;fallback.hidden=!!blobUrl;}
    }finally{clearTimeout(timer);if(currentLoad()&&request===controller)request=null;}
  }
  if(win.ResizeObserver){
    resizeObserver=new win.ResizeObserver(()=>{
      const width=viewport.clientWidth;
      if(!pdf||!width||width===lastWidth)return;
      lastWidth=width;win.cancelAnimationFrame(resizeId);resizeId=win.requestAnimationFrame(()=>void draw());
    });
    resizeObserver.observe(viewport);
  }
  for(const anchor of [open,download])anchor.addEventListener('click',event=>{if(!active()||!blobUrl)event.preventDefault();});
  void start();
  return ()=>{
    if(destroyed)return;
    destroyed=true;loadEpoch+=1;request?.abort();request=null;resizeObserver?.disconnect();win.cancelAnimationFrame(resizeId);
    clearPdf();if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;root.remove();
  };
}
