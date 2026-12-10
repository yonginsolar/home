/* v1.0 — One persisted opaque intent; reconcile before permitting another write. */
(function(root) {
    'use strict';
    const ready=()=>!!(root.ERPReadDeadline?.run&&root.ERPWriteResult?.send&&root.ERPWriteResult?.store);
    async function keyFor(area, parts) {
        if (!ready() || !parts.every(value=>value!==null&&value!==undefined&&String(value).trim())) return null;
        try { return 'coop.erp.result.'+area+'.v1:'+await root.ERPWriteResult.hash(parts); }
        catch (_) { return null; }
    }
    function storeFor(key, validMeta=()=>true) {
        return root.ERPWriteResult.store(key,entry=>validMeta(Object.fromEntries(Object.entries(entry).filter(([k])=>k!=='request'))));
    }
    async function create(area, parts, {validMeta=meta=>Object.keys(meta).length===0,verify}={}) {
        const key=await keyFor(area,parts), store=storeFor(key,validMeta);
        const read=store.read, release=store.clear;
        const accept=(entry, data, current)=>{
            if(!current()||!store.matches(entry))return {state:'cancelled'};
            if(data?.state==='saved'&&verify?.(data,entry))return {state:'saved',data,entry};
            if(data?.state==='processing'||data?.state==='changed')return {state:data.state};
            if(data?.state==='conflict'&&data.current&&store.clear(entry))return {state:'conflict',data};
            if(data?.state==='not_received'&&store.clear(entry))return {state:'not_received'};
            return {state:'unknown'};
        };
        async function start(meta,current,build){
            const entry=await store.claim(meta,current);
            if(!entry)return {state:current()?'blocked':'cancelled'};
            if(!current()){store.clear(entry);return {state:'cancelled'};}
            const r=await root.ERPWriteResult.send(()=>build(entry));
            if(r.state==='rejected'||r.state==='not_sent'){
                // A definitive HTTP validation error rolls back the single
                // transaction. 5xx, resets and timeouts are never in this branch.
                store.clear(entry);
                return current()?{state:r.state,error:r.error}:{state:'cancelled'};
            }
            if(!current())return {state:'cancelled'};
            return r.state==='acknowledged'?accept(entry,r.data,current):{state:'unknown'};
        }
        async function check(current,build){
            const {entry,blocked}=store.read();
            if(!entry)return {state:blocked?'blocked':'none'};
            try {
                const response=await root.ERPReadDeadline.run(signal=>{
                    if(!current()||!store.matches(entry)||signal.aborted)throw new Error('RECEIPT_CONTEXT_CHANGED');
                    let r=build(entry);if(typeof r?.retry==='function')r=r.retry(false);
                    return root.ERPReadDeadline.query(r,signal);
                });
                if(response?.error)throw response.error;
                return accept(entry,response?.data,current);
            }catch(error){return current()?{state:'unknown',error}:{state:'cancelled'};}
        }
        return Object.freeze({read,release,start,check});
    }
    async function certificate(client,{actor,coop,member}){
        const durable=await create('certificate',[actor,coop,member],{verify:cert=>
            typeof cert.cert_number==='string'&&!!cert.cert_number&&Number.isSafeInteger(Number(cert.amount))
            &&Number(cert.amount)>0&&/^\d{4}-\d{2}-\d{2}$/.test(cert.display_date||'')});
        const rpc=(action,entry,params={})=>client.rpc('erp_contribution_certificate_request',{
            p_action:action,p_coop:coop,p_member:member,p_request:entry.request,...params
        });
        return Object.freeze({
            read:durable.read,release:durable.release,
            issue:(current,amount,displayDate)=>durable.start({},current,entry=>rpc('issue',entry,{
                p_amount:amount,p_display_date:displayDate||null
            })),
            check:current=>durable.check(current,entry=>rpc('result',entry))
        });
    }
    function showCertificateResult(preview,outcome,checkAgain,issueAgain) {
        if(!preview?.isCurrent()||outcome.state==='cancelled'||outcome.state==='saved')return;
        if(outcome.state==='not_received')
            return preview.fail('이전 발급 요청은 접수되지 않았습니다. 다시 발급할 수 있습니다.',{retry:issueAgain,retryLabel:'다시 발급'});
        if(outcome.state==='none')
            return preview.fail('이 창에서 확인할 발급 요청이 없습니다. 다른 창에서 확인했다면 그 결과를 확인해 주세요.');
        if(outcome.state==='processing')
            return preview.fail('기존 발급 요청을 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.',{retry:checkAgain});
        if(outcome.state==='changed')
            return preview.fail('발급 기록이 변경되었습니다. 새로 발급하지 않고 관리자에게 기존 기록을 확인해 주세요.');
        if(outcome.state==='rejected'){
            if(outcome.error?.message==='CERTIFICATE_AMOUNT_MISMATCH')
                return preview.fail('준비 중 납입 출자금이 바뀌었습니다. 최신 원장으로 다시 확인해 주세요.',{retry:issueAgain});
            if(outcome.error?.code==='42501')return preview.fail('발급 권한을 확인해 주세요.');
            return preview.fail('증명서를 발급하지 못했습니다. 입력 내용을 확인해 주세요.',{retry:issueAgain});
        }
        if(outcome.state==='not_sent')return preview.fail('발급 요청을 보내지 못했습니다.',{retry:issueAgain});
        preview.fail('발급 결과를 확인하지 못했습니다. 새로 발급하기 전에 결과를 다시 확인해 주세요.',{retry:checkAgain});
    }
    root.CoopWriteReceipt=Object.freeze({create,certificate,showCertificateResult});
})(window);
