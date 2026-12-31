/* Salary update is deliberately separate from contract signature and historical payroll. */
window.ContractSalaryCompare=(()=>{
 const operations=new WeakMap();
 function clear(root){operations.delete(root);root.replaceChildren();}
 async function mount(root,{db,coop,employee,current,busy,saved}){
   clear(root);
   const ticket={};operations.set(root,ticket);
   const valid=()=>root.isConnected&&operations.get(root)===ticket&&current();
   const action=(label,click)=>{
     const button=document.createElement('button');button.type='button';
     button.className='btn btn-sm btn-outline-primary mt-2 text-wrap';
     button.textContent=label;button.onclick=click;root.replaceChildren(button);return button;
   };
   const who={p_coop:coop,p_employee:employee};
   const send=async(name,body)=>{
     const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
     try{const {data,error}=await db.rpc(name,body).abortSignal(controller.signal);
       if(error?.code==='42501')throw error;
       if(error||!data)throw Error();return data;
     }finally{clearTimeout(timer);}
   };
   const retry=label=>action(label,()=>mount(root,{db,coop,employee,current,busy,saved}));
   try{
     const p=await send('erp_contract_salary_preview',who);
     if(!valid()||!p.contract)return;
     const label='계약서 급여 기준 직원 정보에 반영';
     const won=n=>n==null?'미등록':Number(n).toLocaleString('ko-KR')+'원';
     const button=action(label,async()=>{
       if(!valid()||button.disabled)return;
       if(busy())return window.CoopDialog.alert('작성 중인 내용을 먼저 저장해 주세요.');
       button.disabled=true;
       try{
         if(!await window.CoopDialog.confirm('현재 연봉 '+won(p.before)+' · '+(p.applied||'적용일 미등록')+'\n계약 '+p.version+'판 연봉 '+won(p.amount)+' · '+p.since+'\n직원 정보에 반영할까요?'))return;
         if(!valid()||busy())return;
         const r=await send('erp_apply_contract_salary',{...who,p_expected:p});
         if(!valid())return;
         if(!r.saved||r.contract!==p.contract)throw Error();
         clear(root);root.textContent='직원 정보에 반영했습니다.';saved(r);
       }catch(err){if(valid()){if(err?.code==='42501')clear(root);else retry('반영 결과 다시 확인');}}
       finally{button.disabled=false;}
     });
   }catch(err){if(valid()&&err?.code!=='42501')retry('계약 급여 기준 다시 조회');}
 }
 return {mount,clear};
})();
