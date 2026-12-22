// Same portable ZIP writer as service_contracts_v1_7. Loaded only for exports.
(()=>{'use strict';
 const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
 function crc(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
 async function zip(entries){
  const enc=new TextEncoder(),parts=[],central=[],now=new Date();let off=0;
  const dosTime=(now.getHours()<<11)|(now.getMinutes()<<5)|Math.floor(now.getSeconds()/2),dosDate=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  for(const [name,blob] of entries){
   const n=enc.encode(name),bytes=new Uint8Array(await blob.arrayBuffer()),c=crc(bytes);let packed=bytes,method=0;
   if(typeof CompressionStream==='function'&&bytes.length<10*1024*1024){
    try{const compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());if(compressed.length<bytes.length){packed=compressed;method=8;}}catch{/* STORE is a valid ZIP fallback. */}
   }
   const h=new Uint8Array(30+n.length),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(8,method,true);v.setUint16(10,dosTime,true);v.setUint16(12,dosDate,true);v.setUint32(14,c,true);v.setUint32(18,packed.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,n.length,true);h.set(n,30);parts.push(h,packed);
   const x=new Uint8Array(46+n.length),w=new DataView(x.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(10,method,true);w.setUint16(12,dosTime,true);w.setUint16(14,dosDate,true);w.setUint32(16,c,true);w.setUint32(20,packed.length,true);w.setUint32(24,bytes.length,true);w.setUint16(28,n.length,true);w.setUint32(42,off,true);x.set(n,46);central.push(x);off+=h.length+packed.length;
  }
  const clen=central.reduce((s,p)=>s+p.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,clen,true);v.setUint32(16,off,true);return new Blob([...parts,...central,end],{type:'application/zip'});
 }
 window.CoopDocumentZip=zip;
})();
