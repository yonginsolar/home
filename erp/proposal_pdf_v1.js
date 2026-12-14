/* Offline A4 export. Only called on an explicit PDF request. */
(() => {
  'use strict';
  const px = mm => mm * 96 / 25.4;
  const pt = mm => mm * 72 / 25.4;
  const xml = new XMLSerializer();

  // Snapshot decoded same-site pictures once, including the current crop/overlays.
  function embedPictures(source, copy) {
    const cache = new Map();
    const originals = Array.from(source.querySelectorAll('img'));
    Array.from(copy.querySelectorAll('img')).forEach((node, index) => {
      const image = originals[index];
      if (!image?.naturalWidth) throw Error('제안서 사진이 준비되지 않았습니다.');
      node.removeAttribute('srcset');
      const key = image.currentSrc || image.src;
      if (/^data:image\/(?:png|jpe?g|webp);base64,/i.test(key)) {
        node.src = key;
        return;
      }
      if (!cache.has(key)) {
        const canvas = document.createElement('canvas');
        const factor = Math.min(1, 2600 / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
        try {
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          const url = canvas.toDataURL('image/png');
          if (!url.startsWith('data:image/png')) throw Error();
          cache.set(key, url);
        } finally { canvas.width = canvas.height = 0; }
      }
      node.src = cache.get(key);
    });
  }

  // A free-form proposal can span multiple pages. Keep photos, titles and text
  // lines whole. Measure at print width, not the phone's preview width.
  async function generalPages(copy, limit) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden','true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-5000px;top:0;width:794px;height:1123px;opacity:0;pointer-events:none;border:0';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument;
      doc.documentElement.replaceWith(doc.importNode(copy.documentElement, true));
      await limit(Promise.all([doc.fonts.ready,...Array.from(doc.images, image => image.decode())]), 'MEASURE');
      const slide = doc.querySelector('.slide'), origin = slide.getBoundingClientRect().top;
      const blocks = [];
      function avoid(top, bottom) {
        if (bottom > top) blocks.push([Math.floor(top - origin), Math.ceil(bottom - origin)]);
      }
      for (const node of slide.querySelectorAll('header,figure,footer,h2,p')) {
        const rect = node.getBoundingClientRect();
        if (node.matches('p')) {
          const range = doc.createRange();
          range.selectNodeContents(node);
          for (const line of range.getClientRects()) avoid(line.top - 2, line.bottom + 2);
        } else avoid(rect.top, rect.bottom + (node.matches('h2') ? 36 : 0));
      }
      const height = Math.ceil(slide.getBoundingClientRect().height);
      const pages = [];
      for (let start = 0; start < height;) {
        let end = Math.min(height, start + Math.floor(px(265)));
        for (let i = blocks.length - 1; i >= 0; --i) {
          const [a,b] = blocks[i];
          if (a > start && a < end && end < b) end = a;
        }
        pages.push({start, height:end-start});
        start = end;
      }
      return pages;
    } finally { frame.remove(); }
  }

  async function raster(markup, width, height, start, limit) {
    const scale = 2;
    const w = Math.ceil(width*scale), h = Math.ceil(height*scale);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+width+' '+height+'">'+
      '<foreignObject width="'+width+'" height="'+height+'"><div xmlns="http://www.w3.org/1999/xhtml" style="width:'+width+'px;transform:translateY(-'+start+'px)">'+markup+'</div></foreignObject></svg>';
    const image = new Image();
    const canvas = document.createElement('canvas');
    try {
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await limit(image.decode(), 'PAGE');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d',{alpha:false});
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,w,h);
      ctx.drawImage(image,0,0);
      const blob = await limit(new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.95)), 'JPEG');
      if (!blob) throw Error('제안서를 PDF로 변환하지 못했습니다.');
      return blob.arrayBuffer();
    } finally {
      image.removeAttribute('src');
      canvas.width = canvas.height = 0;
    }
  }

  async function build({source, copy, general, title, check, report, limit}) {
    const pdf = await window.PDFLib.PDFDocument.create();
    pdf.setTitle(title);
    check();
    embedPictures(source,copy);
    copy.querySelector('.control-bar')?.remove();
    const style = copy.createElement('style');
    style.textContent = 'html,body,.slide{margin:0!important;box-shadow:none!important;border-radius:0!important}body{padding:0!important;background:white!important}' +
      (general ? 'main.slide{width:178mm;max-width:none;padding:0}h1{font-size:39.685px}' : '.slide{width:297mm;height:210mm}');
    copy.head.appendChild(style);
    const css = Array.from(copy.head.querySelectorAll('style'),node=>xml.serializeToString(node)).join('');
    const slides = [...copy.querySelectorAll('.slide')];
    const pages = general ? await generalPages(copy,limit) : slides.map(()=>({start:0, height:px(210)}));
    if (!pages.length) throw Error('저장할 제안서가 없습니다.');
    const width = px(general ? 178 : 297);
    for (let i = 0; i < pages.length; ++i) {
      check();
      report(i+1,pages.length);
      const {start,height} = pages[i];
      const slide = general ? slides[0] : slides[i];
      const markup = '<html xmlns="http://www.w3.org/1999/xhtml" lang="ko"><head>'+css+'</head><body>'+xml.serializeToString(slide)+'</body></html>';
      const image = await pdf.embedJpg(await raster(markup,width,height,start,limit));
      check();
      const page = pdf.addPage(general ? [pt(210),pt(297)] : [pt(297),pt(210)]);
      const margin = general ? pt(16) : 0;
      page.drawImage(image,{x:margin,y:page.getHeight()-margin-height*.75,width:width*.75,height:height*.75});
    }
    return new Blob([await limit(pdf.save(), 'PDF')],{type:'application/pdf'});
  }
  window.ProposalPdf = Object.freeze({build});
})();
