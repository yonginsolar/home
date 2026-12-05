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
    root.ERPReadDeadline = Object.freeze({run, query});
})(window);
