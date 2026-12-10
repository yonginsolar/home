const MAX_BYTES=64*1024*1024;
const DEADLINE_MS=10000;
const VENDOR_BASE=new URL('./vendor/pdfjs/',import.meta.url);
const budget=()=>performance.now()+DEADLINE_MS;
function withBudget(work,expiresAt,signal){
  const timeoutMs=expiresAt-performance.now();
  return timeoutMs>0?window.ERPReadDeadline.run(work,{timeoutMs,signal}):Promise.reject(Error('PDF_TIMEOUT'));
}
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

export function mountInlinePdf(host,{loadPdf,loadEngine,resetEngine,authorizeExport,expiresAt=budget(),filename='첨부.pdf',current=()=>true,byteLimit=MAX_BYTES}={}){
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
  let destroyed=false,number=1,zoom=1,pdf,task,request,drawing,blobUrl,resizeObserver,failedDraw=false,exporting;
  let resizeId=0,lastWidth=0;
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
  const gated=typeof authorizeExport==='function';
  const open=make(gated?'button':'a','','새 창으로 열기'),download=make(gated?'button':'a','','다운로드');
  if(gated){open.type=download.type='button';}
  else{open.target='_blank';open.rel='noopener noreferrer';download.download=downloadName;}
  links.append(open,download);
  const fallback=button(links,'다운로드',()=>void start(true));
  const retry=button(links,'다시 시도',()=>void start());
  function bar(){
    pages.textContent=pdf?number+' / '+pdf.numPages+'쪽':'—';
    percent.textContent=Math.round(100*zoom)+'%';
    back.disabled=!!request||!pdf||number<=1;next.disabled=!!request||!pdf||number>=pdf.numPages;
    minus.disabled=!!request||!pdf||zoom<=.5;plus.disabled=!!request||!pdf||zoom>=2.5;fit.disabled=!!request||!pdf||zoom===1;
    for(const a of [open,download]){
      a.hidden=!blobUrl;
      if(gated)a.disabled=!!exporting;
      else if(blobUrl)a.href=blobUrl;else a.removeAttribute('href');
    }
  }
  function show(text='',loading=false){
    status.textContent=text;status.setAttribute('aria-busy',String(loading));bar();
  }
  function changePage(step){if(request||!pdf||!active())return;number=Math.max(1,Math.min(pdf.numPages,number+step));void draw(true);}
  function changeZoom(step){if(request||!pdf||!active())return;zoom=Math.min(2.5,Math.max(.5,zoom+step));void draw(true);}
  function clearPdf(){
    const oldDrawing=drawing;drawing=null;oldDrawing?.abort();
    const oldTask=task;task=null;pdf=null;
    if(oldTask)void oldTask.destroy().catch(()=>{});
    viewport.replaceChildren();viewport.hidden=true;
  }
  // A canceled page decode or paint cannot change the visible canvas even
  // when its promise settles late. The new page is drawn into a detached canvas.
  async function paint(ownedPdf,pageNumber,pageZoom,signal,valid,resetScroll){
    viewport.replaceChildren();
    show('PDF 쪽을 그리는 중…',true);
    let page,renderTask;
    const cancel=()=>renderTask?.cancel();
    try{
      page=await ownedPdf.getPage(pageNumber);
      if(signal.aborted||!valid())return;
      const base=page.getViewport({scale:1}),available=Math.max(120,viewport.clientWidth-16);
      const size=page.getViewport({scale:available/base.width*pageZoom});
      const resolution=Math.min(win.devicePixelRatio||1,2.5,Math.sqrt(8000000/(size.width*size.height)),4096/Math.max(size.width,size.height));
      const canvas=make('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','PDF '+pageNumber+'쪽');
      canvas.width=Math.max(1,Math.ceil(size.width*resolution));canvas.height=Math.max(1,Math.ceil(size.height*resolution));
      canvas.style.width=Math.floor(size.width)+'px';canvas.style.height=Math.floor(size.height)+'px';
      renderTask=page.render({canvas,viewport:size,transform:[resolution,0,0,resolution,0,0],background:'#fff'});
      signal.addEventListener('abort',cancel,{once:true});
      await renderTask.promise;
      if(signal.aborted||!valid())return;
      viewport.replaceChildren(canvas);if(resetScroll)viewport.scrollTo(0,0);
    }finally{signal.removeEventListener('abort',cancel);page?.cleanup();}
  }
  function fail(text){
    clearPdf();failedDraw=true;show(text);retry.hidden=false;fallback.hidden=!!blobUrl;
  }
  async function draw(resetScroll=false){
    if(request||!pdf||!active())return;
    drawing?.abort();
    const controller=new AbortController(),ownedPdf=pdf,pageNumber=number,pageZoom=zoom;
    drawing=controller;
    const valid=()=>active()&&pdf===ownedPdf&&drawing===controller;
    try{
      await withBudget(signal=>paint(ownedPdf,pageNumber,pageZoom,signal,valid,resetScroll),budget(),controller.signal);
      if(valid()){retry.hidden=true;show();}
    }catch(_){
      if(valid())fail('PDF 쪽을 표시하지 못했습니다.');
    }finally{if(drawing===controller)drawing=null;}
  }
  async function exportVerified(newWindow){
    if(!gated||!active()||!blobUrl||exporting)return;
    // Reserve the tab during the user click, without giving it the old URL.
    const popup=newWindow?win.open('about:blank','_blank'):null;
    if(newWindow&&!popup){show('새 창을 열 수 없습니다. 팝업을 허용한 뒤 다시 눌러 주세요.');return;}
    if(popup)popup.opener=null;
    const owner={controller:new AbortController(),popup};exporting=owner;
    const url=blobUrl;
    let completed=false;
    show('최신 배포본을 확인하는 중…',true);
    try{
      const confirmed=await withBudget(signal=>authorizeExport({signal}),budget(),owner.controller.signal);
      if(!active()||exporting!==owner||blobUrl!==url||confirmed!==true||popup?.closed)return;
      if(popup)popup.location.replace(url);
      else{
        const anchor=doc.createElement('a');anchor.href=url;anchor.download=downloadName;
        doc.body.append(anchor);try{anchor.click();}finally{anchor.remove();}
      }
      completed=true;
      show();
      return true;
    }catch(_){if(active()&&exporting===owner)show('최신 배포본을 확인하지 못했습니다. 다시 시도해 주세요.');}
    finally{
      if(!completed&&popup&&!popup.closed)popup.close();
      if(exporting===owner)exporting=null;
      if(active())bar();
    }
  }
  async function start(downloadOnly=false,deadline=budget()){
    if(request||!active())return;
    const controller=new AbortController();request=controller;
    const currentLoad=()=>active()&&request===controller;
    const pageNumber=failedDraw?number:1,pageZoom=failedDraw?zoom:1;
    let stage='file',engine;
    retry.hidden=true;fallback.hidden=true;
    show('PDF를 불러오는 중…',true);
    try{
      if(!downloadOnly)clearPdf();
      await withBudget(async signal=>{
        const guard=()=>{signal.throwIfAborted();if(!currentLoad())throw Error('PDF_SUPERSEDED');};
        const prepareFile=async()=>{
          const blob=await checkedPdf(await loadPdf({signal}),signal,byteLimit);
          guard();
          if(blobUrl)URL.revokeObjectURL(blobUrl);
          blobUrl=URL.createObjectURL(blob);
          bar();
          if(downloadOnly){if(gated){if(!await exportVerified(false))throw Error('PDF_EXPORT_UNCONFIRMED');}else download.click();return;}
          return new Uint8Array(await blob.arrayBuffer());
        };
        if(downloadOnly){await prepareFile();return;}
        const [bytes,loadedEngine]=await Promise.all([prepareFile(),loadEngine(signal)]);
        engine=loadedEngine;
        guard();
        stage='decode';
        const workerUrl=new URL('pdf.worker.mjs',VENDOR_BASE);
        if(engine.attempt)workerUrl.searchParams.set('inline_retry',String(engine.attempt));
        engine.module.GlobalWorkerOptions.workerSrc=workerUrl.href;
        task=engine.module.getDocument({data:bytes,cMapUrl:new URL('cmaps/',VENDOR_BASE).href,cMapPacked:true,
          standardFontDataUrl:new URL('standard_fonts/',VENDOR_BASE).href,wasmUrl:new URL('wasm/',VENDOR_BASE).href,isEvalSupported:false});
        const loaded=await task.promise;
        guard();
        pdf=loaded;number=Math.max(1,Math.min(loaded.numPages,pageNumber));zoom=pageZoom;
        viewport.hidden=false;lastWidth=viewport.clientWidth;
        stage='paint';
        await paint(loaded,number,zoom,signal,currentLoad,true);
        guard();
      },deadline,controller.signal);
      if(currentLoad()){if(!downloadOnly)failedDraw=false;retry.hidden=!downloadOnly||!!pdf;show();}
    }catch(error){
      if(!currentLoad())return;
      if(stage==='decode'&&(error?.code==='ERP_READ_TIMEOUT'||String(error?.message).includes('Setting up fake worker failed')))resetEngine?.(engine);
      if(downloadOnly){show('PDF를 불러오지 못했습니다.');retry.hidden=false;fallback.hidden=!!blobUrl;}
      else fail(stage==='paint'?'PDF 쪽을 표시하지 못했습니다.':'PDF를 불러오지 못했습니다.');
    }finally{controller.abort();if(request===controller){request=null;if(active())bar();}}
  }
  if(win.ResizeObserver){
    resizeObserver=new win.ResizeObserver(()=>{
      const width=viewport.clientWidth;
      if(request||!pdf||!width||width===lastWidth)return;
      lastWidth=width;win.cancelAnimationFrame(resizeId);resizeId=win.requestAnimationFrame(()=>void draw());
    });
    resizeObserver.observe(viewport);
  }
  if(gated){
    open.onclick=()=>void exportVerified(true);download.onclick=()=>void exportVerified(false);
  }else for(const anchor of [open,download])anchor.addEventListener('click',event=>{if(!active()||!blobUrl)event.preventDefault();});
  void start(false,expiresAt);
  return ()=>{
    if(destroyed)return;
    destroyed=true;request?.abort();request=null;exporting?.controller.abort();
    if(exporting?.popup&&!exporting.popup.closed)exporting.popup.close();exporting=null;
    resizeObserver?.disconnect();win.cancelAnimationFrame(resizeId);
    clearPdf();if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;root.remove();
  };
}
