/* Exact values from the distributed member-only templates, not name patterns. */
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
 root.MemberImportExamples=Object.freeze({version:'1.0.0',describe,split,summary,append});
})(window);
