/* 보안 검토 미리보기에는 다운받을 수 있는 PDF 주소를 만들지 않는다. */
(function (root) {
 'use strict';
 const load = () => import('/shared/vendor/pdfjs/pdf.mjs');
 async function render(container, bytes, { signal, current }) {
  const pdfjs = await load();
  if (!current()) return false;
  pdfjs.GlobalWorkerOptions.workerSrc = '/shared/vendor/pdfjs/pdf.worker.mjs';
  const sheets = document.createDocumentFragment(), canvases = [];
  const base = new URL('/shared/vendor/pdfjs/', location.origin);
  const task = pdfjs.getDocument({
   cMapUrl: new URL('cmaps/', base).href, cMapPacked: true,
   standardFontDataUrl: new URL('standard_fonts/', base).href,
   wasmUrl: new URL('wasm/', base).href,
   data: bytes.slice(), isEvalSupported: false, disableAutoFetch: true,
   disableRange: true, disableStream: true, useSystemFonts: true,
  });
  const discard = () => { for (const canvas of canvases) canvas.width = canvas.height = 0; };
  let renderer;
  const abort = () => { renderer?.cancel(); discard(); };
  signal.addEventListener('abort', abort, { once: true });
  try {
   const doc = await task.promise;
   for (let i = 1; i <= doc.numPages; i++) {
    if (!current()) return false;
    const page = await doc.getPage(i);
    if (!current()) return false;
    const viewport = page.getViewport({ scale: 1.35 }), canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '미리보기 ' + i + '쪽');
    canvases.push(canvas);
    renderer = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport });
    await renderer.promise;
    renderer = null;
    page.cleanup();
    sheets.append(canvas);
   }
   if (!current()) return false;
   clear(container);
   container.replaceChildren(sheets);
   container.hidden = false;
   return true;
  } finally {
   signal.removeEventListener('abort', abort);
   if (!current()) discard();
   await task.destroy();
  }
 }
 function clear(container) {
  container.hidden = true;
  for (const canvas of container.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
  container.replaceChildren();
 }
 root.CoopRegistryPreviewSheets = Object.freeze({ render, clear });
})(window);
