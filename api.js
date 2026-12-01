/*
 * Stock Room — connection to the Apps Script API, shared by index.html and tap.html.
 * - Sends each request with this phone's sign-in key.
 * - Stock changes made with no internet wait in an outbox on the phone and are sent,
 *   in order, as soon as the internet is back. Each has a request id, so a resend never counts twice.
 */
(function () {
  const LS = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} },
    json(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } },
  };
  const apiUrl = () => ((window.SR_CONFIG || {}).API_URL || '').trim();
  const configured = () => /^(https:\/\/|http:\/\/localhost[:/])/.test(apiUrl()) && !apiUrl().includes('PASTE_');
  const rid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);

  function netError(e) { const x = new Error('NET'); x.net = true; x.cause = e; return x; }
  const isNet = e => !!(e && (e.net || e.message === 'NET'));

  /** One request to the server. Throws Error('NET') when there is no connection, Error('AUTH') when signed out. */
  async function call(fn, args, extra) {
    if (!configured()) throw new Error('NO_API');
    const body = JSON.stringify(Object.assign({ fn, args: args || [], token: LS.get('sr-token') }, extra || {}));
    let res;
    try {
      res = await fetch(apiUrl(), { method: 'POST', body, redirect: 'follow', cache: 'no-store' });
    } catch (e) { throw netError(e); }
    let j;
    try { j = await res.json(); } catch (e) { throw netError(e); }
    if (!j.ok) {
      const err = new Error(j.error || 'ERROR');
      if (j.error === 'AUTH') signedOut();
      throw err;
    }
    return j.data;
  }

  // ---------- sign-in ----------
  const me = () => LS.json('sr-me', null);
  const signedIn = () => !!LS.get('sr-token') && !!me();
  async function login(username, password) {
    const r = await call('login', [username, password]);
    LS.set('sr-token', r.token);
    LS.set('sr-me', JSON.stringify({ name: r.name, username: r.username }));
    return r;
  }
  function signedOut() {
    LS.set('sr-token', ''); LS.set('sr-me', '');
    window.dispatchEvent(new CustomEvent('sr-auth'));
  }

  // ---------- outbox ----------
  const outbox = () => LS.json('sr-outbox', []);
  const saveOutbox = q => { LS.set('sr-outbox', q.length ? JSON.stringify(q) : ''); window.dispatchEvent(new CustomEvent('sr-outbox', { detail: q.length })); };
  /** Put a stock change in the outbox and try to send it. Returns its id. */
  function queue(fn, args) {
    const job = { rid: rid(), fn, args, at: Date.now() };
    const q = outbox(); q.push(job); saveOutbox(q);
    flush();
    return job.rid;
  }
  /** Take a job back out before it was sent (for Undo). True if it was still waiting. */
  function unqueue(id) {
    const q = outbox(); const i = q.findIndex(j => j.rid === id);
    if (i < 0 || flushing === id) return false;
    q.splice(i, 1); saveOutbox(q); return true;
  }
  let flushing = null;
  async function flush() {
    if (flushing || !signedIn()) return;
    while (true) {
      const job = outbox()[0];
      if (!job) break;
      flushing = job.rid;
      try {
        const result = await call(job.fn, job.args, { rid: job.rid, at: job.at });
        saveOutbox(outbox().filter(j => j.rid !== job.rid));
        window.dispatchEvent(new CustomEvent('sr-sent', { detail: { job, result } }));
      } catch (e) {
        if (isNet(e) || e.message === 'BUSY' || e.message === 'AUTH') break;   // try again later
        saveOutbox(outbox().filter(j => j.rid !== job.rid));
        window.dispatchEvent(new CustomEvent('sr-failed', { detail: { job, error: e } }));
      } finally { flushing = null; }
    }
  }
  /** Was this job sent yet? */
  const waiting = id => outbox().some(j => j.rid === id);
  window.addEventListener('online', flush);
  setInterval(() => { if (outbox().length) flush(); }, 15000);

  // ---------- local copy of the items (so screens open instantly) ----------
  const cachedItems = () => LS.json('sr-items', []);
  const cacheItems = list => LS.set('sr-items', JSON.stringify(list));
  const cachedSettings = () => LS.json('sr-settings', {});
  const cacheSettings = s => LS.set('sr-settings', JSON.stringify(s || {}));

  /** Folder of the site, e.g. https://name.github.io/stock-room/ */
  const siteUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');

  window.SR = { LS, call, login, signedIn, me, signedOut, queue, unqueue, flush, waiting, outbox, isNet, configured,
    cachedItems, cacheItems, cachedSettings, cacheSettings, siteUrl, rid };

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
