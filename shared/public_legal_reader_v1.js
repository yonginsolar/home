/* Public legal documents only. Never initialize an account or upload client. */
(function(root) {
  'use strict';
  async function read(name, args, signal) {
    const headers = root.CoopRouteGuard.buildSupabaseGlobalHeaders(root.location, {
      apikey: 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h', 'Content-Type':'application/json'
    });
    const response = await fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/rpc/' + name, {
      method:'POST', headers, credentials:'omit', cache:'no-store', signal, body:JSON.stringify(args)
    });
    if (!response.ok) throw Error('PUBLIC_DOCUMENT_READ_FAILED');
    return response.json();
  }

  function mount(type, main, reveal, render) {
    const status = document.createElement('div');
    status.className = 'wrap';
    const message = document.createElement('p');
    message.setAttribute('role','status');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '다시 조회';
    status.append(message, retry);
    main.before(status);
    main.hidden = true;
    let loading = false;
    async function load() {
      if (loading || !status.isConnected) return;
      loading = true;
      retry.disabled = retry.hidden = true;
      message.textContent = '문서를 불러오는 중입니다.';
      reveal();
      try {
        const [doc, settings] = await root.ERPReadDeadline.run(async signal => {
          const doc = await read('get_public_site_legal_document', {p_document_type:type}, signal);
          const expected = document.querySelector('meta[name="coop-tenant-name"]')?.content?.trim();
          if (doc !== null) {
            if (doc?.document_type !== type || typeof doc.content !== 'string' || !doc.content.trim()
                || typeof doc.coop_name !== 'string' || !doc.coop_name.trim()
                || (expected && expected !== doc.coop_name.trim())) throw Error('INVALID_DOCUMENT');
            return [doc];
          }
          if (expected || type !== 'privacy') return [null, {coop_name:expected}];
          if (signal.aborted) throw Error('READ_CANCELLED');
          const data = await read('get_public_home_settings', {}, signal);
          const settings = Array.isArray(data) ? data[0] : data;
          if (!settings?.coop_name && !settings?.runtime_profile) throw Error('PUBLIC_SETTINGS_UNAVAILABLE');
          return [doc, settings];
        });
        await render(doc, settings);
        status.remove();
        main.hidden = false;
      } catch (_) {
        message.textContent = '문서를 불러오지 못했습니다.';
        retry.disabled = retry.hidden = false;
      } finally {
        loading = false;
      }
    }
    retry.addEventListener('click', load);
    void load();
  }
  root.CoopLegalReader = Object.freeze({ mount });
})(window);
