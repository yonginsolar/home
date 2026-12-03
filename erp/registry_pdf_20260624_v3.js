/* 0.8.0 · 2026-06-24 개정 별지 제7호 원본 앞·뒤면. */
(function(root){
 'use strict';
 let toolsPending;
 function script(src,test){if(test())return Promise.resolve();return new Promise((resolve,reject)=>{const s=document.createElement('script');let done=false;const finish=error=>{if(done)return;done=true;clearTimeout(timer);if(error){s.remove();reject(Error('PDF 도구를 불러오지 못했습니다. 다시 눌러 주세요.'));}else resolve();};const timer=setTimeout(()=>finish(true),20000);s.src=src;s.onload=()=>finish(!test());s.onerror=()=>finish(true);document.head.append(s);});}
 async function tools(){if(root.PDFLib&&root.fontkit)return;if(!toolsPending)toolsPending=script('/erp/assets/vendor/pdf-lib-1.17.1.min.js',()=>!!root.PDFLib).then(()=>script('/erp/assets/vendor/pdf-fontkit-1.1.1.min.js',()=>!!root.fontkit)).catch(e=>{toolsPending=null;throw e;});return toolsPending;}
 async function load(path){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);try{const r=await fetch(path,{cache:'force-cache',signal:controller.signal});if(!r.ok)throw Error('공식 서식·글꼴 파일을 불러오지 못했습니다.');return new Uint8Array(await r.arrayBuffer());}finally{clearTimeout(timer);}}
 function wrap(text,font,size,width){const lines=[];let line='';for(const ch of String(text??'')){if(ch==='\n'){lines.push(line);line='';continue;}if(line&&font.widthOfTextAtSize(line+ch,size)>width){lines.push(line);line=ch;}else line+=ch;}if(line||!lines.length)lines.push(line);return lines;}
 async function create(model,provided,scope){
  const check=()=>{if(scope?.signal?.aborted||scope?.current&&!scope.current())throw Error('출력 준비가 취소되었습니다.');};check();
  if(!provided)await tools();const lib=provided?.lib||root.PDFLib,kit=provided?.fontkit||root.fontkit;
  const original=provided?.original||await load('/erp/registry-assets/change-report-20260624.pdf'),fontBytes=provided?.font||await load('/erp/assets/hr-forms/NanumGothic-Regular.ttf');
  check();const source=await lib.PDFDocument.load(original);if(source.getPageCount()!==2)throw Error('개정 신고서의 앞·뒤면을 확인해 주세요.');
  const doc=await lib.PDFDocument.create();doc.registerFontkit(kit);const font=await doc.embedFont(fontBytes,{subset:false});
  // 관인·서명과 공무원 작성란은 원본 그대로 남긴다.
  check();const embedded=await doc.embedPages(source.getPages());check();for(const p of embedded){const page=doc.addPage([p.width,p.height]);page.drawPage(p);page.pushOperators(lib.setTextRenderingMode(0));}
  const page=doc.getPages()[0],D=x=>x==null?'':typeof x==='number'?x.toLocaleString('ko-KR'):String(x);
  const overflow=[];
  function box(text,x,top,width,height,label,{size=11,reference=false,pg=page,minSize=null,twoLineTop=null}={}){
   const raw=String(text??'').trim(),t=minSize?raw.replace(/\s+/gu,' '):raw;if(!t)return;
   if(minSize)while(size>minSize&&font.widthOfTextAtSize(t,size)>width-4)size=Math.max(minSize,size-.25);
   let lines=wrap(t,font,size,width-4);
   let step=size+2;
   if(twoLineTop!==null&&lines.length===2){
    top=twoLineTop;step=size+1;
   }else if(lines.length*step>height+2){
    if(!reference)overflow.push([label,t]);lines=['첨부서류 참조'];
   }
   lines.forEach((s,i)=>pg.drawText(s,{x:x+2,y:pg.getHeight()-top-size-i*step,size,font}));
  }
  const d=model.input,provisional=model.annual&&d.asOf&&d.asOf<d.fiscalEnd,actualDate=provisional?d.asOf:d.fiscalEnd;
  const verifiedMaterials=scope?.outputVerified||scope?.preview===true&&scope?.previewVerified===true&&scope?.coop===d.coopId;
  box('V',179,82,15,15,'조합 구분');
  const reporter=d.submissionMode?{name:d.reporterName,birth:d.reporterBirth,address:d.reporterAddress,phone:d.reporterPhone}:{name:d.applicant,birth:d.applicantBirth,address:d.applicantAddress,phone:d.applicantPhone};
  box(reporter.name,115,185,250,15,'신고인 성명');box(reporter.birth,375,185,158,15,'신고인 생년월일·법인등록번호');
  box(reporter.address,115,214,250,12,'신고인 주소',{size:10,minSize:8.5,twoLineTop:211.5});box(reporter.phone,375,214,158,15,'신고인 전화');
  box(d.companyName,115,248,250,14,'조합명');box(d.companyPhone,375,248,158,14,'조합 전화');box(d.officeAddress,115,275,420,14,'주사무소 소재지',{minSize:8.5});
  box(d.chairName,115,302,250,14,'이사장 성명');box(String(d.chairIdentity||'').replace(/^(\d{6})-?(\d{7})$/,'$1-$2'),375,302,158,14,'이사장 식별정보');
  box(d.chairPhone,115,329,250,14,'이사장 전화번호');box(d.companyEmail,375,329,158,14,'이사장 전자우편주소');box(d.chairAddress,115,356,420,14,'이사장 개인 주소',{minSize:8.5});
  const changeCells=[
   [407,['articles','name','purpose']],[434,['office']],[462,['chair','appointment','renewal','retirement','resignation']],
   [492,['chairAddress']],[519,['capital']],[546,['members']]
  ];
  for(const [top,keys] of changeCells){
   const rows=model.rows.filter(row=>keys.includes(row.key));if(!rows.length)continue;
   const values=['before','after'].map(key=>rows.map(row=>{
    if(row[key]==null||row[key]==='')return '';
    const label=rows.length>1||row.key==='name'||row.key==='purpose'?row.label+': ':'';
    return label+D(row[key])+(row.key==='capital'?'원':row.key==='members'?'명':'');
   }).filter(Boolean).join(' / '));
   const overflow=values.some(value=>wrap(value,font,11,133).length>1);
   for(const [i,x] of [253,397].entries())box(values[i]&&overflow?'첨부서류 참조':values[i],x,top,137,20,rows[0].label,{reference:true});
  }
  if(/^\d{4}-\d{2}-\d{2}$/.test(d.printDate)){const [y,m,day]=d.printDate.split('-');box(y,420,697,32,15,'작성 연도');box(String(Number(m)),466,697,18,15,'작성 월');box(String(Number(day)),498,697,18,15,'작성 일');}
  box(reporter.name,343,733,122,16,'하단 신고인');
  box(reporter.name,344,578,122,16,'뒷면 신고인',{pg:doc.getPages()[1]});
  function stamp(pg){if(provided?.test)pg.drawText('합성 검증용',{x:60,y:pg.getHeight()-(pg===page?12:35),size:11,font,color:lib.rgb(.65,.15,.1)});}
  doc.getPages().forEach(stamp);
  let current,y;const changePages=[];
  function newPage(title){current=doc.addPage([595,842]);stamp(current);const change=title.startsWith('변경하려는 내용을 적은 서류'),size=change?15:17;if(change)changePages.push(current);y=change?715:775;current.drawText(title,{x:change?(595-font.widthOfTextAtSize(title,size))/2:45,y,size,font});y=change?657:739;}
  newPage('변경하려는 내용을 적은 서류');
  function changeTable(){const width=231.6;function row(cells,heading=false){const lines=cells.map(s=>wrap(s,font,11,width-16)),count=Math.max(...lines.map(a=>a.length));let offset=0;do{if(y<155){newPage('변경하려는 내용을 적은 서류 · 계속');row(['변경전','변경후'],true);}const take=Math.min(count-offset,Math.max(1,Math.floor((y-128)/18))),height=Math.max(30,take*18+14);for(let i=0;i<2;i++){const x=66.1+i*width;current.drawRectangle({x,y:y-height,width,height,borderWidth:.5,borderColor:lib.rgb(.5,.5,.5)});lines[i].slice(offset,offset+take).forEach((s,j)=>current.drawText(s,{x:heading?x+(width-font.widthOfTextAtSize(s,11))/2:x+8,y:y-19-j*18,size:11,font}));}y-=height;offset+=take;}while(offset<count);}
   row(['변경전','변경후'],true);for(const r of model.rows){const cells=[r.before,r.after].map(v=>r.key==='resignation'?'임원 사임\n'+D(v)+(v===r.after&&model.input.resignationCase?.effectiveOn?'\n사임일 '+model.input.resignationCase.effectiveOn:''):r.key==='capital'?D(v)+'원':r.key==='members'?'조합원\n'+D(v)+'명':r.label+'\n'+D(v));row(cells);}}
  changeTable();const companyLines=wrap(d.companyName||'',font,11,463.2);if(companyLines.length>2)throw Error('조합명이 변경사항 문서 하단 칸보다 깁니다.');for(const pg of changePages){const date=String(d.printDate||'').replaceAll('-','.');pg.drawText(date,{x:(595-font.widthOfTextAtSize(date,11))/2,y:91,size:11,font});companyLines.forEach((line,i)=>pg.drawText(line,{x:(595-font.widthOfTextAtSize(line,11))/2,y:73-i*14,size:11,font}));}
  if(overflow.length){
   newPage('신고서 입력란 별지');
   for(const [label,value] of overflow){
    if(y<95)newPage('신고서 입력란 별지 · 계속');
    current.drawText(label,{x:45,y,size:12,font});y-=21;
    for(const line of wrap(value,font,11,505)){
     if(y<65)newPage('신고서 입력란 별지 · 계속');
     current.drawText(line,{x:45,y,size:11,font});y-=16;
    }
    y-=12;
   }
  }
  if(model.annual){
   current=doc.addPage([595,841]);stamp(current);const pg=current;
   const draw=(text,x,top,width,height,size=11,center=false)=>{const lines=wrap(text,font,size,width);if(lines.length*(size+2)>height+2)throw Error('확인서 입력 칸보다 내용이 깁니다.');lines.forEach((s,i)=>pg.drawText(s,{x:center?x+(width-font.widthOfTextAtSize(s,size))/2:x,y:841-top-size-i*(size+2),size,font}));};
   pg.drawRectangle({x:86.473,y:102.368,width:429.01,height:638.062,borderWidth:.5,borderColor:lib.rgb(0,0,0)});
   pg.drawLine({start:{x:86.473,y:703.63},end:{x:515.483,y:703.63},thickness:.5});
   draw('출자금 변동내역 확인서',90,111,422,20,14,true);
   let fieldTop=168;for(const [label,value]of [['협동조합명',d.companyName],['법인등록번호',String(d.corporateNumber||'').replace(/^(\d{6})-?(\d{7})$/,'$1-$2')],['소재지',d.officeAddress],['출자금',D(model.unit)+'원']]){const height=Math.max(21,wrap(value||'',font,11,292).length*13+4);if(fieldTop+height>280)throw Error('확인서 기본정보가 입력 칸보다 깁니다.');draw(label+' :',114,fieldTop,95,18);draw(value||'',210,fieldTop,292,height);fieldTop+=height;}
   draw('출자금 변동내역 ('+D(d.beforeDate)+' 기준 ~ '+D(actualDate)+')',114,287,390,18);
   let top=309.501;const widths=[101.106,101.106,101.225,101.106];
   const cells=[['구분','조합원수','출자좌수','출자금'],...['before','increase','decrease','after'].map((key,i)=>[i===0?((d.beforeLabel||'변경 전')+'\n'+(d.beforeDate||'')):i===1?'당기증가':i===2?'당기감소':D(actualDate).replaceAll('-','.'),D(model.values[key+'Members']),D(model.values[key+'Shares']),D(model.values[key+'Capital'])])];
   for(const row of cells){let x=99.666;const height=row===cells[1]?40:24;row.forEach((s,i)=>{pg.drawRectangle({x,y:841-top-height,width:widths[i],height,borderWidth:.45,borderColor:lib.rgb(0,0,0)});draw(s,x+4,top+5,widths[i]-8,height-4,11,true);x+=widths[i];});top+=height;}
   draw('위 출자금 변동사항은 사실과 같음을 확인합니다.',104,465,400,30,11,true);
   draw(String(d.printDate||'').replaceAll('-','.'),114,521,390,22,12,true);
   draw(D(d.companyName)+' 이사장 '+D(d.chairName),104,578,340,32,12,true);
   if(scope?.seal){if(!verifiedMaterials)throw Error('직인 출력 권한을 확인해 주세요.');check();const seal=await doc.embedPng(scope.seal);check();const scale=Math.min(55/seal.width,55/seal.height);pg.drawImage(seal,{x:442.322+(55-seal.width*scale)/2,y:229.908+(55-seal.height*scale)/2,width:seal.width*scale,height:seal.height*scale});}
  }
  if(scope?.roster){
   const r=scope.roster,today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date()),temporary=r.provisional===true;
   if(!verifiedMaterials||r.coop!==scope.coop||r.unit!==model.unit||!Array.isArray(r.rows)||!r.rows.length||
      (temporary?!(scope.preview===true&&scope.previewVerified===true&&d.fiscalEnd>today&&r.targetCutoff===d.fiscalEnd&&r.cutoff===today):r.cutoff!==d.fiscalEnd))throw Error('시청용 명부의 권한·기준일을 확인해 주세요.');
   if(!temporary&&(model.values.afterMembers!==r.rows.length||model.values.afterCapital!==r.totalCapital))throw Error('신고서와 시청용 명부의 인원·출자금이 다릅니다.');
   const widths=[35,102,130,65,105,65],headers=['연번','성명\n(법인명)','생년월일\n(법인등록번호)','출자좌수','출자금액','비율'];let index=0;
   while(index<r.rows.length){check();newPage(D(d.companyName)+' 출자자 명부'+(temporary?' · 임시':''));current.drawText('기준일: '+r.cutoff,{x:36,y:695,size:11,font});current.drawText('1좌당 금액: '+D(r.unit)+'원',{x:36,y:676,size:11,font});y=640;
    const row=(values,height)=>{let x=36;values.forEach((s,i)=>{const lines=wrap(String(s),font,11,widths[i]-6);if(lines.length*13>height-6)throw Error('명부 입력 칸보다 내용이 깁니다.');current.drawRectangle({x,y:y-height,width:widths[i],height,borderWidth:.4,borderColor:lib.rgb(0,0,0)});lines.forEach((t,j)=>current.drawText(t,{x:x+(widths[i]-font.widthOfTextAtSize(t,11))/2,y:y-16-j*13,size:11,font}));x+=widths[i];});y-=height;};
    row(headers,40);while(index<r.rows.length){const v=r.rows[index],values=[v['연번'],v['성명(법인명)'],v['생년월일(법인등록번호)'],v['출자좌수'],v['출자금액'],Number(v['비율']).toFixed(2)],height=Math.max(22,...values.map((s,i)=>wrap(String(s),font,11,widths[i]-6).length*13+8));if(height>540)throw Error('명부 입력 칸보다 내용이 깁니다.');if(y-height<60)break;row(values,height);index++;}
   }
  }
  if(scope?.documents){if(!root.CoopRegistryDocumentsPdf)throw Error('첨부 출력 도구를 불러오지 못했습니다.');await root.CoopRegistryDocumentsPdf.append(doc,model,scope.documents,{lib,font,load,check,test:provided?.test,templates:provided?.templates});}
  if(scope?.preview===true&&model.draft)for(const pg of doc.getPages())pg.drawText('검토용 · 작성 중',{x:445,y:pg.getHeight()-20,size:10,font,color:lib.rgb(.5,.2,.2)});
  for(const [i,pg]of doc.getPages().entries())if(i>=2)pg.drawText(String(i+1)+' / '+doc.getPageCount(),{x:500,y:30,size:11,font});
  check();doc.setTitle('시청 변경신고 작성자료');doc.setCreator('협동조합 운영시스템');const bytes=await doc.save();try{check();return bytes;}catch(e){bytes.fill(0);throw e;}
 }
 async function createOfficers(rows,provided,scope){
  const check=()=>{if(scope.signal?.aborted||!scope.current())throw Error('임원명부 준비가 취소되었습니다.');};
  check();if(!scope.coop||!rows?.length||!root.CoopRegistryDocumentsPdf)throw Error('임원명부를 확인해 주세요.');
  if(!provided)await tools();const lib=provided?.lib||root.PDFLib,kit=provided?.fontkit||root.fontkit;
  const fontBytes=provided?.font||await load('/erp/assets/hr-forms/NanumGothic-Regular.ttf');
  check();const doc=await lib.PDFDocument.create();doc.registerFontkit(kit);const font=await doc.embedFont(fontBytes,{subset:false});
  await root.CoopRegistryDocumentsPdf.append(doc,{input:{coopId:scope.coop,documentBundle:{revision:0}}},
   {coop:scope.coop,revision:0,verified:true,officers:rows},{lib,font,load,check,test:provided?.test,templates:provided?.templates});
  check();doc.setTitle('변경 후 임원명부');const bytes=await doc.save();try{check();return bytes;}catch(e){bytes.fill(0);throw e;}
 }
 async function createResignationCopies(input,scope){
  const check=()=>{if(scope.signal.aborted||!scope.current())throw Error('사임서 준비가 취소되었습니다.');};
  check();if(!input.coopId||!input.companyName||!input.resignationCase)throw Error('사임 등록과 조합명을 확인해 주세요.');
  await tools();const lib=root.PDFLib,doc=await lib.PDFDocument.create();doc.registerFontkit(root.fontkit);
  const font=await doc.embedFont(await load('/erp/assets/hr-forms/NanumGothic-Regular.ttf'),{subset:false});check();
  await root.CoopRegistryDocumentsPdf.append(doc,{input:{...input,documentBundle:{revision:0}}},
   {coop:input.coopId,revision:0,verified:true,resignation:input.resignationCase},{lib,font,load,check});
  check();const bytes=await doc.save();try{check();return bytes;}catch(e){bytes.fill(0);throw e;}
 }
 root.CoopRegistryPdf={create,createOfficers,createResignationCopies,wrap,tools,version:'0.9.0'};
})(typeof window==='undefined'?globalThis:window);
