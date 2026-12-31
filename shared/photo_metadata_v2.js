/* 1.0.1 | Photo fields only. Lossless container cleanup; checked-upload still validates the result. */
(function(root){
  'use strict';
  const ascii=(b,p,n)=>String.fromCharCode(...b.subarray(p,p+n));
  const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
  function check(ok){if(!ok)throw Object.assign(new Error('사진의 파일 형식을 확인해 주세요.'),{code:'FILE_FORMAT'});}

  // Read IFD0 only. Never follow GPS, thumbnail or manufacturer pointers.
  function orientation(b){
    if(ascii(b,0,6)==='Exif\0\0')b=b.subarray(6);
    const order=ascii(b,0,2),little=order==='II',v=view(b);
    check((little||order==='MM')&&b.length>=8&&v.getUint16(2,little)===42);
    const base=v.getUint32(4,little);
    if(!base)return 1;
    check(base>=8&&base+2<=b.length);
    const count=v.getUint16(base,little);
    check(base+2+count*12<=b.length);
    for(let p=base+2;p<base+2+count*12;p+=12){
      if(v.getUint16(p,little)!==274)continue;
      // Some messenger JPEGs use LONG (including 0) instead of SHORT.
      // Orientation is optional. Read only one inline value; never follow an offset.
      const type=v.getUint16(p+2,little);
      if((type!==3&&type!==4)||v.getUint32(p+4,little)!==1)return 1;
      const value=type===4?v.getUint32(p+8,little):v.getUint16(p+8,little);
      return value>=1&&value<=8?value:1;
    }
    return 1;
  }
  const tiff=n=>[73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,n,0,0,0,0,0,0,0];
  const exif=[69,120,105,102,0,0];

  // Walk marker lengths, then entropy-coded scans (including stuffed FF and restart markers).
  // A thumbnail inside APP1 is not the end of the full-size picture.
  function jpeg(b,start=0,out=null,stillOnly=false){
    check(b[start]===255&&b[start+1]===216);
    let p=start+2,from=start,scan=false,scans=0,n=1,markers=0;
    const v=view(b);
    while(p<b.length){
      if(scan){
        p=b.indexOf(255,p);
        check(p>=0);
      }
      const marker=p;
      check(b[p++]===255);
      while(b[p]===255)p++;
      const tag=b[p++];
      if(scan&&(tag===0||(tag>=208&&tag<=215)))continue;
      scan=false;
      check(++markers<8192);
      if(tag===217){
        check(scans>0);
        if(out){
          out.push(b.subarray(from,p));
          if(p<b.length&&cameraSuffix(b,p)===false&&!stillOnly)out.push(b.subarray(p));
        }
        return p;
      }
      check(tag>=192&&(tag<208||tag>216)&&p+2<=b.length);
      const len=v.getUint16(p),end=p+len;
      check(len>=2&&end<=b.length);
      if(tag===218){scan=true;scans++;}
      if(out&&(tag===254||(tag>=224&&tag<=239))){
        const data=b.subarray(p+2,end);
        const keep=(tag===226&&ascii(data,0,12)==='ICC_PROFILE\0')||
          (tag===238&&ascii(data,0,5)==='Adobe')||(tag===224&&ascii(data,0,5)==='JFIF\0'&&len===16);
        if(!keep){
          out.push(b.subarray(from,marker));
          if(tag===225&&ascii(data,0,6)==='Exif\0\0'){
            const pos=orientation(data);
            if(pos!==1&&n===1){
              n=pos;
              out.push(Uint8Array.from([255,225,0,34,...exif,...tiff(n)]));
            }
          }else if(tag===224&&len>16&&ascii(data,0,5)==='JFIF\0'){
            out.push(Uint8Array.from([255,224,0,16,...data.subarray(0,12),0,0]));
          }
          from=end;
        }
      }
      p=end;
    }
    check(false);
  }

  function sef(b,start){
    const v=view(b),footer=b.length-8;
    if(footer-start<24||ascii(b,footer+4,4)!=='SEFT')return false;
    const dir=footer-v.getUint32(footer,true);
    if(dir<start||dir+12>footer||ascii(b,dir,4)!=='SEFH')return false;
    const count=v.getUint32(dir+8,true);
    if(!count||count>256||dir+12+12*count!==footer)return false;
    let cursor=start;
    for(let i=dir+12;i<footer;i+=12){
      const pos=dir-v.getUint32(i+4,true),end=pos+v.getUint32(i+8,true);
      if(cursor!==pos||end>dir||end<pos+8||v.getUint32(pos,true)!==v.getUint32(i,true))return false;
      const len=v.getUint32(pos+4,true);
      if(!len||len>128||pos+8+len>end||!/^[\w.-]+$/.test(ascii(b,pos+8,len)))return false;
      cursor=end;
    }
    return cursor===dir;
  }
  function videoTail(view, b, p) {
    if (p + 16 > b.length || ascii(b, p + 4, 4) !== 'ftyp') return false;
    const size = view.getUint32(p);
    if (size < 16 || p + size > b.length) return false;
    p += size;
    let media = false;
    while (p + 8 <= b.length) {
      const length = view.getUint32(p), tag = ascii(b, p + 4, 4);
      if (length < 8 || p + length > b.length || !/^[a-z0-9 ]{4}$/i.test(tag)) break;
      if (tag === 'mdat' && length > 8) media = true;
      p += length;
    }
    if (!media) return false;
    while (b[p] === 0) p++;
    return p === b.length || (p + 8 <= b.length && ascii(b, b.length - 4, 4) === 'SEFT');
  }
  function cameraSuffix(b,p){
    // Do not turn arbitrary appended data or an incomplete second image into an accepted upload.
    const decoder=new TextDecoder('latin1'),v=view(b);
    for(let i=p;i<b.length;i+=16384){
      check(!/<(?:!doctype\s+html|html\b|head\b|body\b|script\b|iframe\b|svg\b|object\b|embed\b|\?php\b)|javascript\s*:/i.test(decoder.decode(b.subarray(i,i+16448))));
    }
    let count=0;
    while(p<b.length){
      check(++count<=64);
      const start=p;
      while(b[p]===0)p++;
      if(p===b.length)return;
      if(p-start>=2&&sef(b,p-2))return;
      if(b[p]===255&&b[p+1]===216){p=jpeg(b,p);continue;}
      if(b[p]===255&&b[p+1]>=224&&b[p+1]<=239&&p+4<=b.length){
        const len=v.getUint16(p+2);
        check(len>=2&&p+2+len<=b.length);
        p+=2+len;continue;
      }
      const prefix=ascii(b,p,100);
      if(/^(?:(?:Exif\0\0|MPF\0)(?:II\*\0|MM\0\*)|http:\/\/ns\.adobe\.com\/(?:xap|xmp)\/|<\?xpacket\b|<x:xmpmeta\b|<rdf:RDF\b)/i.test(prefix))return;
      // Motion-photo video is media, not EXIF. Keep it for the existing server's full check.
      const offset=prefix.indexOf('MotionPhoto_Data');
      if(offset===0||([4,6].includes(offset)&&b[p]===48&&b[p+1]===10)){
        check(videoTail(v,b,p+offset+16));
        return false;
      }
      for(let j=p;j>=Math.max(start,p-3);j--)if(videoTail(v,b,j))return false;
      check(false);
    }
  }

  function png(b){
    const v=view(b),out=[];
    check(ascii(b,0,8)==='\x89PNG\r\n\x1a\n');
    let from=0,p=8,chunks=0;
    while(p+12<=b.length){
      const len=v.getUint32(p),end=p+12+len,type=ascii(b,p+4,4);
      check(++chunks<65536&&end<=b.length&&(p!==8||type==='IHDR'));
      if(['eXIf','tEXt','iTXt','zTXt','tIME'].includes(type)){
        out.push(b.subarray(from,p));
        if(type==='eXIf'){
          const pos=orientation(b.subarray(p+8,end-4));
          if(pos!==1){
            const data=Uint8Array.from([0,0,0,26,101,88,73,102,...tiff(pos),0,0,0,0]);
            let crc=-1;
            for(const byte of data.subarray(4,-4)){
              crc^=byte;
              for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
            }
            view(data).setUint32(data.length-4,~crc);
            out.push(data);
          }
        }
        from=end;
      }
      p=end;
      if(type==='IEND'){check(p===b.length&&!len);return from?[...out,b.subarray(from)]:null;}
    }
    check(false);
  }

  function webp(b){
    const v=view(b);
    check(ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP'&&v.getUint32(4,true)+8===b.length);
    const header=b.slice(0,12),out=[header];
    let p=12,flags=null,changed=false,hasExif=false,chunks=0;
    while(p<b.length){
      check(p+8<=b.length&&++chunks<65536);
      const type=ascii(b,p,4),len=v.getUint32(p+4,true),end=p+8+len+(len&1);
      check(end<=b.length);
      if(type==='VP8X'){
        check(!flags&&len===10);
        flags=b.slice(p,end);
        out.push(flags);
      }else if(type==='EXIF'||type==='XMP '){
        changed=true;
        if(type==='EXIF'){
          const pos=orientation(b.subarray(p+8,p+8+len));
          if(pos!==1&&!hasExif){
            const prefix=ascii(b,p+8,6)==='Exif\0\0'?exif:[];
            out.push(Uint8Array.from([69,88,73,70,26+prefix.length,0,0,0,...prefix,...tiff(pos)]));
            hasExif=true;
          }
        }
      }else out.push(b.subarray(p,end));
      p=end;
    }
    if(!changed)return null;
    if(flags)flags[8]=(flags[8]&~12)|(hasExif?8:0);
    view(header).setUint32(4,out.reduce((n,a)=>n+a.length,0)-8,true);
    return out;
  }

  async function clean(file,{stillOnly=false}={}){
    const ext=String(file.name||'').split('.').pop().toLowerCase();
    const fallback={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};
    const mime=String(file.type||fallback[ext]||'').toLowerCase();
    if(!['image/jpeg','image/png','image/webp'].includes(mime))return file;
    const bytes=new Uint8Array(await file.arrayBuffer());
    let parts;
    if(mime==='image/jpeg'){parts=[];jpeg(bytes,0,parts,stillOnly);}
    else parts=mime==='image/png'?png(bytes):webp(bytes);
    if(!parts||(parts.length===1&&parts[0].length===bytes.length)){
      if(file.type)return file;
      parts=[file];
    }
    const result=new File(parts,file.name,{type:mime,lastModified:file.lastModified});
    check(result.size>0&&result.size<=file.size);
    return result;
  }
  root.CoopPhotoMetadata=Object.freeze({version:'1.0.1',clean});
})(globalThis);
