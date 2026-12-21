/* v2.0.0 — Shared notice attachment references. Access is enforced by Storage RLS. */
(function (root) {
    'use strict';
    function parse(value) {
        const raw = String(value || '').trim();
        if (!raw.startsWith('attachments/notices/')) return null;
        const path = raw.split('?')[0].slice('attachments/'.length);
        if (!/^notices\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{1,10}$/i.test(path)) return null;
        return { bucket: 'attachments', path };
    }
    function isPrivate(value) { return String(value || '').trim().startsWith('attachments/notices/'); }
    function safeHttp(value) {
        try {
            const url = new URL(String(value || '').trim());
            return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
        } catch (_) { return ''; }
    }
    async function resolve(client, value) {
        if (!isPrivate(value)) return safeHttp(value);
        const ref = parse(value);
        if (!ref || !client?.storage) return '';
        const { data, error } = await client.storage.from(ref.bucket).createSignedUrl(ref.path, 900);
        return error ? '' : safeHttp(data?.signedUrl);
    }
    // Stored names are literal, not URI-encoded. Decode only a URL fallback.
    function fileName(value, stored) {
        if (typeof stored === 'string' && stored.trim()) return stored;
        const raw = String(value || '');
        const params = new URLSearchParams(raw.split('?')[1]?.split('#')[0] || '');
        const label = params.get('display_name') || params.get('download');
        if (label && label !== 'true') return label;
        const base = raw.split(/[?#]/)[0].split('/').pop() || '첨부파일';
        try { return decodeURIComponent(base); } catch (_) { return base; }
    }
    function legacyUrl(client, value) {
        try {
            const url = new URL(safeHttp(value));
            if (url.origin === new URL(client.supabaseUrl).origin &&
                url.pathname.startsWith('/storage/v1/object/public/assets/notices/')) return url.href;
        } catch (_) {}
        return '';
    }
    function extension(value) {
        return /\.(hwpx?|docx?|xlsx?|pptx?|csv)$/i.exec(value)?.[0].toLowerCase();
    }
    function canDownload(client, value) {
        const path = parse(value)?.path || legacyUrl(client, value);
        return !!path && !!extension(path.split(/[?#]/)[0]);
    }
    function bindDownload(link, client, value, stored, onError) {
        const ref = parse(value);
        const legacy = ref ? '' : legacyUrl(client, value);
        const path = (ref?.path || legacy).split(/[?#]/)[0];
        const name = fileName(value, stored);
        const suffix = extension(path);
        // Never let a stored label substitute an unrelated executable extension.
        const filename = extension(name) === suffix ? name : name + suffix;
        link.href = '#';
        link.removeAttribute('target');
        link.addEventListener('click', async event => {
            event.preventDefault();
            if (link.hasAttribute('aria-busy')) return;
            link.setAttribute('aria-busy', 'true');
            try {
                let blob;
                if (ref) {
                    const { data, error } = await client.storage.from(ref.bucket).download(ref.path);
                    if (error || !data) throw Error('NOTICE_ATTACHMENT_UNAVAILABLE');
                    blob = data;
                } else {
                    const response = await fetch(legacy, { credentials: 'omit', redirect: 'error' });
                    if (!response.ok) throw Error('NOTICE_ATTACHMENT_UNAVAILABLE');
                    blob = await response.blob();
                }
                if (!link.isConnected) return;
                const anchor = document.createElement('a');
                const href = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'));
                try {
                    anchor.href = href;
                    anchor.download = filename;
                    document.body.append(anchor);
                    anchor.click();
                } finally {
                    anchor.remove();
                    setTimeout(() => URL.revokeObjectURL(href), 30000);
                }
            } catch (_) {
                if (link.isConnected) onError?.('첨부파일을 내려받지 못했습니다. 열람 권한과 연결 상태를 확인해 주세요.');
            } finally { link.removeAttribute('aria-busy'); }
        });
    }
    function bindLink(link, client, value, onError, stored) {
        if (canDownload(client, value)) return bindDownload(link, client, value, stored, onError);
        if (!isPrivate(value)) { link.href = safeHttp(value); return; }
        link.href = '#';
        let opening = false;
        link.addEventListener('click', async event => {
            event.preventDefault();
            if (opening) return;
            opening = true;
            // Open synchronously to avoid popup blocking, never expose the raw private path.
            const tab = root.open('', '_blank');
            if (tab) tab.opener = null;
            try {
                const url = await resolve(client, value);
                if (!url) throw new Error('NOTICE_ATTACHMENT_UNAVAILABLE');
                if (tab) tab.location.replace(url);
                else onError?.('파일을 열려면 브라우저의 팝업 차단을 해제해 주세요.');
            } catch (_) {
                tab?.close();
                onError?.('첨부파일을 열 수 없습니다. 로그인 상태와 열람 권한을 확인해 주세요.');
            } finally { opening = false; }
        });
    }
    root.NoticeAttachments = Object.freeze({ parse, isPrivate, safeHttp, resolve, fileName, canDownload, bindLink });
})(globalThis);
