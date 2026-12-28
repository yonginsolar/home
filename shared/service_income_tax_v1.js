// 소득세법 제129조제1항제3호·법률 제22151호 부칙 제16조. Dates are Korean calendar dates.
(function(root) {
 'use strict';
 const classes=Object.freeze({
  other:'기타소득 · 일시적 강연 등', business:'사업소득 · 일반 인적용역',
  medical:'법정 의료보건 용역', insurance:'보험모집 수당',
  sales:'방문·후원방문판매 수당', beverage:'음료품 계약배달 판매수당',
  athlete:'프로구단 계약 외국인 직업운동가'
 });
 const rates=Object.freeze({'2.2':'사업소득','3.3':'사업소득','8.8':'기타소득','22':'사업소득'});
 const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 function classify(key){
  if(typeof key!=='string')return '';
  if(key==='3.3'||key==='2.2')return 'business'; // Old roster entries were rate codes, not elections.
  if(key==='8.8')return 'other';
  return Object.hasOwn(classes,key)?key:'';
 }
 function rateFor(key,day){
  const type=classify(key);
  if(!type||typeof day!=='string'||!/^20\d\d-\d\d-\d\d$/.test(day)||
      !Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return '';
  if(type==='other')return '8.8';
  if(type==='athlete')return '22';
  return type==='business'&&day>='2027-01-01'?'2.2':'3.3';
 }
 function calculate(input,key,paidOn){
  const raw=String(input), rate=rateFor(key,paidOn);
  if(!rate||!/^\d{1,12}$/.test(raw)||Number(raw)<1)return null;
  const gross=Number(raw),exempt=(rate==='8.8'&&gross<=125000)||(key==='medical'&&gross*3<100000);
  // Integer products stay below MAX_SAFE_INTEGER. Drop fractional tens on EACH tax.
  const pct={'2.2':2,'3.3':3,'8.8':8,'22':20}[rate];
  const national=exempt?0:Math.floor(gross*pct/1000)*10;
  const local=Math.floor(national/100)*10;
  return {income_class:classify(key),rate,kind:rates[rate],gross,exempt,national,local,net:gross-national-local};
 }
 function fill(select,value,day,blank=false){
  const doc=select.ownerDocument, group=doc.createElement('optgroup');
  group.label='사업소득 · 예외';
  const append=(parent,key,label)=>{
   const o=doc.createElement('option');o.value=key;o.textContent=label;parent.append(o);
  };
  select.replaceChildren();
  if(blank)append(select,'','선택');
  for(const [key,label] of Object.entries(classes)){
   const r=day&&rateFor(key,day);
   append(['business','other'].includes(key)?select:group,key,label+(r?' ('+r+'%)':''));
  }
  select.append(group);select.value=classify(value);
 }
 function label(rate){
  return typeof rate==='string'&&Object.hasOwn(rates,rate)?rates[rate]+' '+rate+'%':'';
 }
 const api=Object.freeze({classes,today,classify,rateFor,calculate,fill,label});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.ServiceIncomeTax=api;
})(globalThis);
