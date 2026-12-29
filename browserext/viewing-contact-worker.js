// Deliver only appointment-specific, read-only CRM evidence to the office platform.
(() => {
  const api = 'https://kantoor.devreemakelaardij.nl/api/agenda/contact-import';
  const prefix = 'viewingContact:';
  let running;
  let pendingAt = 0;
  let cached = [];
  async function call(body, recovery = false) {
    const key = await loadWebhookSecret();
    if (!key) throw Error('Kantoorverbinding ontbreekt');
    const response = await fetch(recovery ? api + '?recovery=1' : api, {
      method: body ? 'POST' : 'GET',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-webhook-secret': key },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(45000),
    });
    if (!response.ok) throw Error('Kantoorplatform tijdelijk niet beschikbaar');
    return response.json();
  }
  async function pending() {
    if (Date.now() - pendingAt > 30000) {
      const result = await call();
      cached = result.pending;
      pendingAt = Date.now();
    }
    return { pending: cached };
  }
  async function flush() {
    const keys = (await chrome.storage.local.getKeys()).filter((key) => key.startsWith(prefix));
    for (const key of keys) {
      const entry = (await chrome.storage.local.get(key))[key];
      if (!entry) continue;
      if (Date.now() - entry.at < 2 * 86400000) {
        let result;
        try {
          result = await call(entry.row);
        } catch {
          continue;
        }
        if (result.status === 'not_imported') continue;
        if (!['linked', 'ineligible', 'changed', 'review', 'awaiting_details'].includes(result.status))
          continue;
      }
      const current = (await chrome.storage.local.get(key))[key];
      if (current?.at === entry.at) await chrome.storage.local.remove(key);
    }
  }
  function drain() {
    if (!running)
      running = flush().finally(() => {
        running = null;
      });
    return running;
  }
  chrome.runtime.onMessage.addListener((msg, sender, answer) => {
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith('https://crm.realworks.nl/')) return;
    if (msg?.type === 'AGENDA_RECOVERY_PENDING') {
      call(null,true).then(answer, () => answer({ pending: [] }));
      return true;
    }
    if (msg?.type === 'AGENDA_RECOVERY_ROW') {
      const row = msg.row;
      if (!Number.isSafeInteger(row?.systemid) || typeof row.html!=='string' || row.html.length>5000) return;
      call({...row,kind:'P',recovery:true},true).then(answer, () => answer({status:'failed'}));
      return true;
    }
    if (msg?.type === 'DEVREE_VIEWING_PENDING') {
      pending().then(answer, () => answer({ pending: [] }));
      return true;
    }
    if (msg?.type !== 'DEVREE_VIEWING_ROWS' || !Array.isArray(msg.rows)) return;
    const updates = {};
    for (const row of msg.rows.slice(0, 100)) {
      if (
        !Number.isSafeInteger(row.systemid) ||
        row.systemid <= 0 ||
        typeof row.code !== 'string' ||
        !/^[1-9]\d{0,17}$/.test(row.code) ||
        typeof row.relationId !== 'string' ||
        !/^[1-9]\d{0,17}$/.test(row.relationId) ||
        typeof row.html !== 'string' ||
        !row.html ||
        row.html.length > 5000
      )
        continue;
      updates[prefix + row.systemid] = {
        at: Date.now(),
        row: { systemid: row.systemid, code: row.code, relationId: row.relationId, html: row.html, kind: row.kind },
      };
    }
    chrome.storage.local
      .set(updates)
      .then(drain)
      .then(
        () => answer({ ok: true }),
        () => answer({ ok: false }),
      );
    return true;
  });
  chrome.alarms.create('viewing-contact-retry', { periodInMinutes: 5 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'viewing-contact-retry') drain().catch(() => {});
  });
})();
