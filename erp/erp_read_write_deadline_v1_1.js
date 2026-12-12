/* v1.0.0 — Bound read-only ERP requests, including transports that ignore abort. */
(function(root) {
    'use strict';
    function run(work, {timeoutMs = 10000, signal: parentSignal} = {}) {
        const controller = new AbortController();
        let timer;
        const aborted = () => new DOMException('조회가 중단됐습니다.', 'AbortError');
        let cancel;
        const stop = new Promise((_, reject) => {
            cancel = () => { reject(aborted()); controller.abort(); };
            if (parentSignal?.aborted) { cancel(); return; }
            parentSignal?.addEventListener('abort', cancel, {once:true});
            timer = setTimeout(() => {
                reject(Object.assign(new Error('ERP_READ_TIMEOUT'), {code:'ERP_READ_TIMEOUT'}));
                controller.abort();
            }, timeoutMs);
        });
        const read = Promise.resolve().then(() => {
            if (controller.signal.aborted) throw aborted();
            return work(controller.signal);
        });
        return Promise.race([read, stop]).finally(() => {
            clearTimeout(timer);
            parentSignal?.removeEventListener('abort', cancel);
        });
    }
    function query(request, signal) {
        return signal && typeof request?.abortSignal === 'function' ? request.abortSignal(signal) : request;
    }
    // Opt in only for idempotent reads. Keep the original deadline and owner.
    async function initialRead(build, signal, current = () => true) {
        const transient = r => r?.status === 503 || r?.error?.status === 503 ||
            r?.code === 'PGRST002' || r?.error?.code === 'PGRST002';
        const read = () => query(build(), signal);
        try {
            const result = await read();
            if (!transient(result)) return result;
        } catch (err) {
            if (!transient(err)) throw err;
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        if (signal?.aborted || !current()) throw new DOMException('조회가 중단됐습니다.', 'AbortError');
        return read();
    }
    root.ERPReadDeadline = Object.freeze({run, query, initialRead});

    // Hold the original intent before dispatch. A timeout releases the UI,
    // not the receipt: even a transport that ignores cancellation may commit.
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const knownRejections = new Set(['22007','22023','23502','23503','23505','23514','42501','P0001','PT409']);
    async function send(build, timeoutMs = 10000) {
        let request;
        try { request = build(); }
        catch (error) { return {state:'not_sent',error}; }
        if (typeof request?.retry !== 'function') return {state:'not_sent'};
        let timer;
        try {
            const result = await Promise.race([
                Promise.resolve(request.retry(false)),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })
            ]);
            if (result && !result.error && result.status >= 200 && result.status < 300)
                return {state:'acknowledged',data:result.data};
            if (result?.status >= 400 && result.status < 500 && knownRejections.has(result.error?.code))
                return {state:'rejected',error:result.error};
            return {state:'unknown',error:result?.status>=400&&result.status<500?result.error:undefined};
        } catch (_) { return {state:'unknown'}; }
        finally { clearTimeout(timer); }
    }

    function store(key, valid) {
        const read = () => {
            if (!key) return {entry:null,blocked:true};
            try {
                const raw = root.localStorage.getItem(key);
                if (!raw) return {entry:null,blocked:false};
                const entry = JSON.parse(raw);
                if (!uuid.test(entry?.request || '') || !valid(entry)) throw Error('WRITE_RESULT_RECEIPT');
                return {entry,blocked:false};
            } catch (_) { return {entry:null,blocked:true}; }
        };
        const matches = entry => {
            const saved = read().entry;
            return !!saved && saved.request === entry?.request && JSON.stringify(saved) === JSON.stringify(entry);
        };
        const replace = (previous, entry) => {
            try {
                if (!matches(previous) || previous.request !== entry.request || !valid(entry)) return false;
                root.localStorage.setItem(key,JSON.stringify(entry));
                return matches(entry);
            } catch (_) { return false; }
        };
        const clear = entry => {
            try {
                if (!matches(entry)) return false;
                root.localStorage.removeItem(key);
                return true;
            } catch (_) { return false; }
        };
        const claim = async (facts,current) => {
            const create = () => {
                const state = read();
                if (!current() || state.blocked || state.entry || !valid(facts)) return null;
                const entry = {...facts,request:root.crypto.randomUUID()};
                root.localStorage.setItem(key,JSON.stringify(entry));
                return matches(entry) ? entry : null;
            };
            try {
                return typeof root.navigator.locks?.request === 'function'
                    ? await root.navigator.locks.request(key,create) : create();
            } catch (_) { return null; }
        };
        return {read,claim,replace,clear,matches};
    }
    async function hash(value) {
        const buffer = await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
        return Array.from(new Uint8Array(buffer),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
    root.ERPWriteResult = Object.freeze({send,store,hash});
    // Shared request recovery for new writers. Neither a timeout, an HTTP error
    // nor an empty list is evidence that a dispatched request was not accepted.
    root.ERPRecoverableWrite = Object.freeze({
        create({key, valid, verify, timeoutMs = 10000}) {
            const saved = store(key,valid);
            function settle(entry, data, current) {
                if (!current()) return {state:'cancelled'};
                if (data?.state==='processing') return {state:'processing'};
                if (!(data?.state==='not_received' || data?.state==='saved' && verify(entry,data))) return {state:'unknown'};
                if (!saved.clear(entry)) {
                    const now = saved.read();
                    if (now.entry || now.blocked) return {state:'unknown'};
                }
                return {state:data.state,data,entry};
            }
            async function start(facts, current, build) {
                const entry = await saved.claim(facts,current);
                if (!entry) return {state:current()?'blocked':'cancelled'};
                if (!current()) { saved.clear(entry); return {state:'cancelled'}; }
                const outcome = await send(() => build(entry),timeoutMs);
                if (outcome.state==='not_sent') {
                    saved.clear(entry);
                    return {state:current()?'not_sent':'cancelled'};
                }
                if (!current()) return {state:'cancelled'};
                if (outcome.state==='acknowledged') return settle(entry,outcome.data,current);
                return {state:'unknown',error:outcome.error};
            }
            async function confirm(current, build) {
                const {entry,blocked} = saved.read();
                if (!entry) return {state:blocked?'blocked':'none'};
                try {
                    const response = await run(signal => {
                        if (!current()) throw new Error('SCOPE_CHANGED');
                        const request=build(entry);
                        return query(typeof request?.retry==='function'?request.retry(false):request,signal);
                    },{timeoutMs});
                    if (response?.error) throw response.error;
                    return settle(entry,response?.data,current);
                } catch (_) { return {state:current()?'unknown':'cancelled'}; }
            }
            return Object.freeze({read:saved.read,start,confirm});
        }
    });
})(window);
