/*
Version: v1.0.5
Change: 2026-12-10 - Encode printable PDF pages as asynchronous Blobs.
Dependency: Mozilla PDF.js 6.3.289 (vendored, Apache-2.0).
*/
import * as pdfjsLib from './vendor/pdfjs/pdf.mjs';

const BASE_URL = new URL('./vendor/pdfjs/', import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', BASE_URL).href;

const documentOptions = (data) => ({
  data,
  cMapUrl: new URL('cmaps/', BASE_URL).href,
  cMapPacked: true,
  standardFontDataUrl: new URL('standard_fonts/', BASE_URL).href,
  wasmUrl: new URL('wasm/', BASE_URL).href,
  isEvalSupported: false
});

export const beginPdfDocument = data => pdfjsLib.getDocument(documentOptions(data));

async function openPdf(data, signal) {
  signal?.throwIfAborted();
  const loadingTask = beginPdfDocument(data);
  let destroying;
  const stop = () => destroying ??= loadingTask.destroy().catch(() => {});
  const dispose = () => {
    signal?.removeEventListener('abort', stop);
    return stop();
  };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const document = await loadingTask.promise;
    signal?.throwIfAborted();
    return { document, dispose };
  } catch (error) {
    await dispose();
    signal?.throwIfAborted();
    if (error?.name === 'PasswordException') {
      throw new Error('암호가 설정되지 않은 PDF만 첨부할 수 있습니다.');
    }
    throw new Error(`PDF를 읽지 못했습니다: ${error?.message || '파일을 확인해 주세요.'}`);
  }
}

export async function inspectPdfFile(file) {
  if (!(file instanceof File) || (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name || ''))) {
    throw new Error('PDF 파일만 첨부할 수 있습니다.');
  }
  const { dispose, document: pdf } = await openPdf(new Uint8Array(await file.arrayBuffer()));
  try {
    if (pdf.numPages < 1 || pdf.numPages > 100) {
      throw new Error('PDF는 1쪽 이상 100쪽 이하만 첨부할 수 있습니다.');
    }
    return { pageCount: pdf.numPages };
  } finally {
    await dispose();
  }
}

function encodeCanvasBlob(canvas,quality,signal) {
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal?.throwIfAborted();
    signal?.addEventListener('abort',abort,{once:true});
    const finish=()=>signal?.removeEventListener('abort',abort);
    try {
      canvas.toBlob(blob=>{
        finish();
        if(signal?.aborted){abort();return;}
        if(blob)resolve(blob);else reject(new Error('PDF 페이지 이미지를 만들지 못했습니다.'));
      },'image/jpeg',quality);
    }catch(error){finish();reject(error);}
  });
}

export async function renderPdfUrlToImages(url, {
  targetWidth = 1600, quality = 0.92, output = 'dataUrl', onProgress, onDownloadProgress, onDownloadComplete, signal
} = {}) {
  let bytes;
  try {
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal });
    if (!response.ok) throw Object.assign(new Error(`첨부 PDF를 불러오지 못했습니다. (${response.status})`), {status:response.status});
    // Keep the browser's buffering path, but report actual bytes (not a synthetic heartbeat).
    const body = onDownloadProgress && response.body ? response.body.pipeThrough(new TransformStream({
      transform(chunk, stream) {
        signal?.throwIfAborted();
        if (chunk.byteLength) onDownloadProgress(chunk.byteLength);
        stream.enqueue(chunk);
      }
    }), {signal}) : null;
    bytes = new Uint8Array(await (body ? new Response(body) : response).arrayBuffer());
  } catch (error) {
    signal?.throwIfAborted();
    if (error?.name === 'TypeError' || error?.name === 'NetworkError') {
      throw Object.assign(new Error('첨부 PDF 연결이 끊겼습니다.'), {code:'PDF_DOWNLOAD_INTERRUPTED'});
    }
    throw error;
  }
  signal?.throwIfAborted();
  onDownloadComplete?.();
  const { dispose, document: pdf } = await openPdf(bytes, signal);
  const images = [];
  try {
    if (pdf.numPages < 1 || pdf.numPages > 100) throw new Error('PDF 쪽수는 1쪽 이상 100쪽 이하여야 합니다.');
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      signal?.throwIfAborted();
      const baseViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.max(1, targetWidth / baseViewport.width) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      const drawing = page.render({ canvasContext: context, viewport, background: '#fff' });
      const cancelDrawing = () => drawing.cancel();
      signal?.addEventListener('abort', cancelDrawing, { once: true });
      try {
        await drawing.promise;
        signal?.throwIfAborted();
        const width=canvas.width,height=canvas.height;
        const content=output==='blob'?{blob:await encodeCanvasBlob(canvas,quality,signal)}
          :{dataUrl:canvas.toDataURL('image/jpeg',quality)};
        signal?.throwIfAborted();
        images.push({pageNumber,width,height,...content});
      } finally {
        signal?.removeEventListener('abort', cancelDrawing);
        page.cleanup();
        canvas.width = canvas.height = 0;
      }
      if (typeof onProgress === 'function') onProgress(pageNumber, pdf.numPages);
    }
    return images;
  } finally {
    await dispose();
  }
}
