/* ERP PDF previews: the engine can outlive a preview. Document bytes and canvases cannot. */
(function (root) {
 'use strict';
 const base = '/shared/vendor/pdfjs/';
 const owners = new WeakMap();
 let engine, attempt = 0;
 function prepare() {
  if (engine) return engine;
  const source = base + 'pdf.mjs' + (attempt ? '?preview_retry=' + attempt : '');
  const pending = import(source).then(async pdfjs => {
   pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.mjs';
   const worker = pdfjs.PDFWorker.create({});
   try {
    await worker.promise;
    return {pdfjs, worker};
   } catch (err) { worker.destroy(); throw err; }
  }).catch(err => {
   if (engine === pending) { engine = null; attempt++; }
   throw err;
  });
  return engine = pending;
 }
 // Only public assets are prepared in advance. Wait for the caller's access
 // checks before giving bytes to a document-specific transport.
 function begin({pdfjs, worker}, data) {
  return pdfjs.getDocument({
   worker, data, cMapUrl: base + 'cmaps/', cMapPacked: true,
   standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/',
   isEvalSupported: false, enableXfa: false, disableAutoFetch: true,
   disableRange: true, disableStream: true, useSystemFonts: true
  });
 }
 function clear(container) {
  owners.get(container)?.();
  container.hidden = true;
  for (const canvas of container.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
  container.replaceChildren();
 }
 async function render(container, bytes, {signal, current, onPage, targetWidth, maxPages}) {
  if (signal.aborted || !current()) return false;
  clear(container);
  let task, renderer, canvas, teardown, complete = false, stopped = false;
  const valid = () => !stopped && !signal.aborted && owners.get(container) === stop && current();
  const dispose = () => {
   if (task) return teardown ??= task.destroy().catch(() => {});
  };
  function stop() {
   if (stopped) return;
   stopped = true;
   renderer?.cancel();
   if (canvas) canvas.width = canvas.height = 0;
   if (owners.get(container) === stop) {
    owners.delete(container);
    clear(container);
   }
   void dispose();
  }
  owners.set(container, stop);
  signal.addEventListener('abort', stop, {once:true});
  try {
   const ready = await prepare();
   if (!valid()) return false;
   task = begin(ready, bytes.slice());
   const doc = await task.promise;
   if (!valid()) return false;
   if (!doc.numPages || (maxPages && doc.numPages > maxPages)) throw Error('PDF_PAGE_LIMIT');
   for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    if (!valid()) return false;
    const scale = targetWidth ? Math.max(1, targetWidth / page.getViewport({scale:1}).width) : 1.35;
    const viewport = page.getViewport({scale});
    canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label','미리보기 ' + i + '쪽');
    renderer = page.render({canvasContext:canvas.getContext('2d', {alpha:false}), viewport, background:'#fff'});
    await renderer.promise;
    renderer = null;
    page.cleanup();
    if (!valid()) return false;
    container.append(canvas);
    canvas = null;
    container.hidden = false;
    onPage?.(i, doc.numPages);
    if (!valid()) return false;
   }
   complete = true;
   return true;
  } catch (error) {
   if (valid()) throw error;
   return false;
  } finally {
   signal.removeEventListener('abort', stop);
   if (!complete) stop();
   if (owners.get(container) === stop) owners.delete(container);
   await dispose();
  }
 }
 root.addEventListener('pagehide', () => {
  const closing = engine;
  engine = null;
  closing?.then(({worker}) => worker.destroy(), () => {});
 });
 root.CoopRegistryPreviewSheets = Object.freeze({prepare, begin, render, clear});
})(window);
