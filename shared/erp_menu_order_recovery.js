/* Only menu IDs and a random request marker are stored; never an actor, tenant or session. */
(function(root){
    'use strict';
    const prefix='erp.menu-order.pending.v1.';
    const attempts=new Map();
    const valid=order=>Array.isArray(order)&&order.length>=1&&order.length<=64
        &&order.every(id=>typeof id==='string'&&/^btn[A-Za-z0-9_-]{1,80}$/.test(id))
        &&new Set(order).size===order.length;
    const same=(a,b)=>valid(a)&&valid(b)&&a.length===b.length&&a.every((id,i)=>id===b[i]);
    async function scope(actor,coopId) {
        if(!actor||!coopId)throw Error('MENU_ORDER_SCOPE');
        const bytes=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([actor,coopId])));
        return prefix+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
    }
    function read(key){
        try{
            const raw=root.localStorage.getItem(key);
            if(!raw)return {record:null};
            const parsed=JSON.parse(raw);
            if(!/^[0-9a-f-]{36}$/i.test(parsed?.id)||!valid(parsed.order))throw Error();
            return {record:parsed};
        }catch(_){return {record:null,blocked:true};}
    }
    function clear(key,record){
        if(read(key).record?.id!==record.id)return false;
        try{root.localStorage.removeItem(key);attempts.delete(record.id);return true;}
        catch(_){return false;}
    }
    async function claim(key,order,current){
        const insert=()=>{
            const state=read(key);
            if(!current()||state.record||state.blocked)return null;
            const entry={id:root.crypto.randomUUID(),order:order.slice(),receipt:2};
            root.localStorage.setItem(key,JSON.stringify(entry));
            return read(key).record?.id===entry.id?entry:null;
        };
        try{return root.navigator.locks?.request?await root.navigator.locks.request(key,insert):insert();}
        catch(_){return null;}
    }
    const definite=new Set(['22023','23505','42501','PGRST301','PGRST302']);
    function completed(result){
        if(!result?.error&&result?.data?.state==='not_received')return {state:'not_received'};
        const order=result?.data?.menu_order??result?.data;
        if(!result?.error&&result?.data?.state==='saved'&&valid(order))return {state:'saved',order,changed:result.data?.changed!==false};
        if(result?.error&&definite.has(String(result.error.code||''))&&result.status>=400&&result.status<500)
            return {state:'rejected'};
        return {state:'pending'};
    }
    function limited(promise,timeoutMs,onTimeout){
        let timer;
        const stop=new Promise(resolve=>{timer=setTimeout(()=>{onTimeout?.();resolve(null);},timeoutMs);});
        return Promise.race([promise,stop]).finally(()=>clearTimeout(timer));
    }
    async function save(key,{order,client,coopId,current,onlyIfMissing=false,timeoutMs=10000}){
        if(!current()||!coopId||!valid(order))return {state:'stopped'};
        const prev=read(key);
        if(prev.record||prev.blocked)return {state:'pending'};
        const record=await claim(key,order,current);
        if(!record)return {state:current()?'pending':'stopped'};
        if(!current()){clear(key,record);return {state:'stopped'};}
        let request;
        try{
            request=client.rpc('erp_save_menu_order_request',{p_coop_id:coopId,p_request_id:record.id,
                p_menu_order:record.order,p_only_if_missing:onlyIfMissing});
            if(typeof request?.retry==='function')request=request.retry(false);
            else {clear(key,record);return {state:'rejected'};}
        }catch(_){clear(key,record);return {state:'rejected'};}
        const flight={phase:'sending'};attempts.set(record.id,flight);
        const settled=Promise.resolve(request).then(completed,()=>({state:'pending'})).then(result=>{
            flight.phase=result.state;
            return result;
        });
        const result=await limited(settled,timeoutMs)||{state:'pending'};
        if(!current()||read(key).record?.id!==record.id)return {state:'stopped'};
        if(result.state!=='pending'&&!clear(key,record))return {state:'pending'};
        return result.state==='not_received'?{...result,draft:record.order}:result;
    }
    async function confirm(key,{client,coopId,current,timeoutMs=10000}){
        const {record,blocked}=read(key);
        if(!current())return {state:'stopped'};
        if(blocked)return {state:'pending'};
        const controller=new AbortController();
        let response,receipt;
        const finish=Date.now()+timeoutMs;
        const readBeforeTimeout=query=>limited(Promise.resolve(typeof query?.abortSignal==='function'?query.abortSignal(controller.signal):query),
            Math.max(1,finish-Date.now()),()=>controller.abort());
        try{
            if(record?.receipt===2){
                if(!coopId)return {state:'pending'};
                let request=client.rpc('erp_get_atomic_write_outcome',{p_coop_id:coopId,p_kind:'menu',p_request_id:record.id});
                if(typeof request?.retry==='function')request=request.retry(false);
                receipt=await readBeforeTimeout(request);
                if(!current()||read(key).record?.id!==record.id)return {state:'stopped'};
                if(receipt?.error||!['saved','not_received'].includes(receipt?.data?.state))return {state:'pending'};
                if(receipt.data.state==='not_received'){
                    return clear(key,record)?{state:'not_received',draft:record.order}:{state:'pending'};
                }
            }
            response=await readBeforeTimeout(client.rpc('erp_get_menu_order'));
        }catch(_){return {state:'pending'};}
        if(!current()||read(key).record?.id!==record?.id)return {state:'stopped'};
        if(!response||response.error||(response.data!==null&&!valid(response.data)))return {state:'pending'};
        if(!record)return {state:'latest',order:response.data};
        const phase=attempts.get(record.id)?.phase,order=response.data;
        if(receipt?.data?.state==='saved'){
            const savedOrder=receipt.data.menu_order;
            return clear(key,record)?{state:same(order,savedOrder)?'confirmed':'latest',order}:{state:'pending'};
        }
        // A different read alone does not prove that a late write did not commit.
        // It cannot release the receipt. A definite late server response can.
        const outcome=phase==='sending'?'pending':same(order,record.order)?'confirmed':phase==='saved'?'latest':phase==='rejected'?'rejected':'pending';
        if(outcome!=='pending'&&!clear(key,record))return {state:'pending'};
        return {state:outcome,order};
    }
    root.ErpMenuOrderRecovery=Object.freeze({scope,read,save,confirm});
})(window);
