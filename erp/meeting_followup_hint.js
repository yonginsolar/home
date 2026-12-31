/* Read only on a signed-minute referral. Do not map resolution dates to term starts or filing dates. */
(() => {
 const types = Object.freeze({
   charter:['정관 변경','articles'],charter_registry:['정관 변경','articles'],charter_name:['조합 명칭 변경','name'],
   charter_purpose:['사업 목적 변경','purpose'],office:['주사무소 이전','office'],chair:['이사장 변경','chair'],
   officer:['임원 변경',''],capital:['출자금 변경','capital']
 });
 window.CoopResolutionHint=async({client,root,valid,prefill})=>{
  const q=new URLSearchParams(location.search),mid=q.get('sourceMeetingId'),key=q.get('sourceAgenda');
  if(!root||!valid()||!mid||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(mid)||!/^[a-f0-9]{32}$/.test(key))return;
  const box=document.createElement('div');
  box.className='alert alert-light border small mb-3';box.dataset.resolution='';box.setAttribute('role','status');box.style.overflowWrap='anywhere';
  root.querySelector('[data-resolution]')?.remove();root.prepend(box);
  const live=()=>valid()&&box.isConnected;
  const read=async()=>{
   if(!live())return;
   box.textContent='의결 내역 확인 중…';
   try{
    const {data,error}=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(
      client.rpc('erp_meeting_followups',{p_minute_id:mid,p_key:key}),signal),{timeoutMs:10000});
    if(!live())return;
    if(error)throw error;
    const row=data?.[0];
    if(data?.length!==1||!Object.hasOwn(types,row.type)||row.key!==key||(!prefill&&!['chair','officer'].includes(row.type))){
        box.textContent='참조할 수 있는 의결 내역이 없습니다.';return;
    }
    const [name,kind]=types[row.type];
    box.textContent=row.meeting+' · 의결일 '+row.date+' · '+name+' · '+row.title;
    if(kind&&prefill)prefill(kind);
   }catch{
    if(!live())return;
    box.textContent='의결 내역을 불러오지 못했습니다. ';
    const retry=document.createElement('button');retry.type='button';retry.className='btn btn-sm btn-outline-secondary';retry.textContent='다시 확인';
    retry.onclick=read;box.append(retry);
   }
  };
  await read();
 };
})();
