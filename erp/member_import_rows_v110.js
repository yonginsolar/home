/* Shared member import: original template examples and lossless identifier cells. */
(function(root){
 'use strict';
 const nameKeys=['name','이름','성명','단체명','법인명','상호','이름·단체명'];
 const numberKeys=['member_id','조합원번호','회원번호'];
 const names=new Map([['예시개인','예시 개인'],['예시단체','예시 단체']]);
 const numbers=new Map([['274367567117','예시 개인'],['896009243251','예시 단체']]);
 const label='양식 예시 행 (자동 제외)';
 const collapse=(value,number=false)=>String(value??'').replace(number?/[^\S\r\n]|[-\r\n]/g:/\s/g,'');
 function describe(row,rowNo){
  const name=nameKeys.map(k=>names.get(collapse(row[k]))).find(Boolean)
    ||numberKeys.map(k=>numbers.get(collapse(row[k],true))).find(Boolean);
  return name?{rowNo,name}:null;
 }
 function split(rows){
  const real=[],samples=[];
  for(let i=0;i<rows.length;i++){
   const row=rows[i], sample=describe(row,Number.isInteger(row.__rowNum__)?row.__rowNum__+1:i+2);
   if(sample)samples.push(sample);else real.push(row);
  }
  return {real,samples};
 }
 function summary(count){return count>0?'양식 예시 행 '+count+'건은 자동으로 제외했습니다.':'';}
 function append(tbody,samples,columns){
  for(const sample of samples){
   const tr=document.createElement('tr'),first=document.createElement('td'),detail=document.createElement('td'),badge=document.createElement('span');
   first.textContent=(sample.sheet?sample.sheet+' ':'')+sample.rowNo;
   detail.colSpan=Math.max(1,columns-1);badge.className='badge text-bg-light border text-dark';
   badge.textContent=label;detail.append(document.createTextNode(sample.name+' '),badge);tr.append(first,detail);tbody.append(tr);
  }
 }
 // Read the actual cell, not just sheet_to_json's coercion. Never derive a
 // number from rounded display text. Only an explicit zero mask supplies width.
 const labels={
  phone:['연락처','전화번호','휴대전화','휴대전화번호','휴대폰','phone'],
  rrn:['주민등록번호','주민번호','rrn'],
  business:['사업자번호','사업자등록번호','고유번호','사업자·고유번호','business_number'],
  corp:['법인번호','법인등록번호','corp_number'],
  account:['계좌번호']
 };
 function invalid(label,row){
  const error=Error(row+'행 '+label+': 원본 번호를 확인해 셀 서식을 텍스트로 바꾼 뒤 다시 입력해 주세요.');
  error.code='IMPORT_IDENTIFIER';
  throw error;
 }
 function identifier(cell,kind,label,row,X){
  const fail=()=>invalid(label,row);
  if(cell?.f||cell?.F||cell?.t==='e')fail();
  if(!cell||cell.v==null||cell.t==='z')return '';
  const numeric=cell.t==='n';
  let value = String(cell.v).trim();
  if(numeric){
   if(!Number.isSafeInteger(cell.v)||cell.v<0||value.length>15||X.SSF.is_date(cell.z||'General'))fail();
   const mask=(cell.z||'General').split(';')[0].replace(/\\([ -])|"([0 -]*)"/g,'$1$2');
   if(/^0[0 -]+$/.test(mask)){
    const width=mask.replace(/[ -]/g,'').length;
    if(width>30)fail();
    value=value.padStart(width,'0');
   }else if(!/^(?:General|@|0|#,##0|0(?:\.0+)?E[+-]0+)$/i.test(mask))fail();
  }else if(typeof cell.v!=='string')fail();
  if(!value)return '';
  if(kind==='phone'){
   if(!/^(?:\+?82[ .-]?)?(?:\(?\d{2,3}\)[ .-]?)?\d+(?:[ .-]\d+)*$/.test(value))fail();
   let digits=value.replace(/\D/g,'');
   if(digits.startsWith('82'))digits='0'+digits.slice(2).replace(/^0/,'');
   // A domestic prefix lost by Excel is recoverable only for a known length.
   else if(!digits.startsWith('0')&&(numeric||/^\d{10}$/.test(value))&&
     /^(?:10\d{8}|1[16789]\d{7,8}|2\d{7,8}|(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]|70)\d{7,8})$/.test(digits))digits='0'+digits;
   if(!/^0\d{8,10}$/.test(digits)||/^010/.test(digits)&&digits.length!==11||/^02/.test(digits)&&digits.length>10)fail();
   return digits;
  }
  return value;
 }
 function rows(sheet,X,mode){
  const result=X.utils.sheet_to_json(sheet,{raw:true,defval:''});
  const range=sheet['!ref'];
  if(!range)return result;
  const b=X.utils.decode_range(range),fields=[];
  for(let c=b.s.c;c<=b.e.c;c++){
   const label=String(sheet[X.utils.encode_cell({r:b.s.r,c})]?.v??'').trim();
   const kind=Object.keys(labels).find(k=>labels[k].includes(label));
   if(!kind||mode==='payment'&&kind!=='phone'||mode==='bank'&&!['phone','account'].includes(kind))continue;
   if(fields.some(f=>f.label===label))throw Object.assign(Error(label+' 열은 한 개만 사용해 주세요.'),{code:'IMPORT_IDENTIFIER'});
   fields.push({label,kind,c});
  }
  for(const row of result){
   if(describe(row,row.__rowNum__+1))continue;
   const r=row.__rowNum__,seen={};
   for(const {label,kind,c} of fields){
    const cell=sheet[X.utils.encode_cell({r,c})];
    const value=identifier(cell,kind,label,r+1,X);
    if(cell?.v!=null)row[label]=value;
    if(!value)continue;
    if(seen[kind]&&seen[kind].replace(/[ -]/g,'')!==value.replace(/[ -]/g,''))invalid(label,r+1);
    seen[kind]=value;
    if(mode==='memberOnly'&&kind==='account')throw Object.assign(Error('계좌번호가 있는 시트 이름을 조합원으로 변경해 통합 양식으로 올려 주세요.'),{code:'IMPORT_IDENTIFIER'});
    if(kind==='account'&&cell.t==='n')row['계좌번호 원본확인']='필요';
   }
   if(seen.phone&&!row['연락처']&&!row['전화번호'])row['연락처']=seen.phone;
  }
  return result;
 }
 root.MemberImportCells=Object.freeze({rows,identifier,labels});
 root.MemberImportExamples=Object.freeze({version:'1.1.0',describe,split,summary,append});
})(window);
