/* Shared display contract for the public homepage and both ERP plant editors. */
(function(root){
  'use strict';
  const stages=Object.freeze([
    [0,'후보지 선정','준비중'],
    [20,'부지 확보','준비중'],
    [40,'인허가','준비중'],
    [60,'착공·시공','공사중'],
    [80,'사용전검사·계통연계','공사중'],
    [100,'완공·상업운전','운영중']
  ].map(([value,title,status])=>Object.freeze({value,title,status})));
  const focus=Object.freeze(['left top','center top','right top','left center','center center','right center','left bottom','center bottom','right bottom']);
  function rate(value){
    if(!['string','number'].includes(typeof value)||String(value).trim()==='')return null;
    const n=Number(value);
    return Number.isFinite(n)&&n>=0&&n<=100?n:null;
  }
  function stage(value){
    const n=rate(value);
    if(n===null)return null;
    let i=0;
    while(i+1<stages.length&&n>=stages[i+1].value)i++;
    const current=stages[i],next=stages[i+1];
    return {current,next,currentTitle:current.title,nextTitle:next?.title||'운영 발전소로 전환',
      position:i+1,total:stages.length,barWidth:(i+1)/stages.length*100};
  }
  function photo(plant){
    return {fit:plant?.image_fit==='contain'?'contain':'cover',
      focus:focus.includes(plant?.image_focus)?plant.image_focus:'center center'};
  }
  function applyPhoto(img,plant){
    if(!img)return;
    const p=photo(plant);
    img.classList.add('coop-plant-photo');
    img.dataset.plantFit=p.fit;
    img.dataset.plantFocus=p.focus;
  }
  function photoAttrs(plant){
    const p=photo(plant);
    return `data-plant-fit="${p.fit}" data-plant-focus="${p.focus}"`;
  }
  const presentation=Object.freeze({stages,focus,rate,stage,photo,applyPhoto,photoAttrs});
  if(typeof module==='object'&&module.exports)module.exports=presentation;
  else root.CoopPlantPresentation=presentation;
})(typeof window==='object'?window:globalThis);
