// v1.0.0 — local invalidation only. The SDK and server own authentication and access.
(() => {
  'use strict';
  const key = 'sb-ifdqlwxgqgsvnawmhlfc-auth-token';
  function storedOwner(storageKey) {
    let raw;
    try { raw = localStorage.getItem(storageKey); } catch { return undefined; }
    try { return raw ? JSON.parse(raw)?.user?.id || null : null; } catch { return null; }
  }
  // An SDK broadcast can be queued behind a newer login. A stale sign-out
  // must not run expired-session recovery against that newer account.
  function current(event, session, storageKey = key) {
    if (!['SIGNED_OUT','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED'].includes(event)) return true;
    const id = storedOwner(storageKey);
    return id === undefined || id === (event === 'SIGNED_OUT' ? null : session?.user?.id || null);
  }
  function watch(owner, invalidate, storageKey = key) {
    function check() {
      const active = owner();
      if (!active) return;
      const next = storedOwner(storageKey);
      if (next !== undefined && active !== next) invalidate(Boolean(next));
    }
    // An inactive or restored document can miss the SDK's BroadcastChannel.
    // Read the latest value: queued events may already describe an old session.
    window.addEventListener('storage', e => {
      if ((e.key === storageKey || e.key === null) && e.storageArea === localStorage) check();
    });
    window.addEventListener('pageshow', e => { if (e.persisted) check(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    window.addEventListener('focus', check);
    return check;
  }
  window.CoopSessionOwner = Object.freeze({watch,current});
})();
