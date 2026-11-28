// Isolated CRM content script. Only the extension worker can call the office API.
window.addEventListener('message', async (event) => {
  if (event.source !== window || event.origin !== 'https://crm.realworks.nl') return;
  const msg = event.data;
  if (msg?.type !== 'DEVREE_VIEWING_ROWS' && msg?.type !== 'DEVREE_VIEWING_PENDING') return;
  try {
    const reply = await chrome.runtime.sendMessage(msg);
    if (msg.type === 'DEVREE_VIEWING_PENDING') {
      window.postMessage(
        { type: 'DEVREE_VIEWING_DATES', nonce: msg.nonce, pending: reply?.pending || [] },
        event.origin,
      );
    }
  } catch {
    /* A new extension version may have invalidated this page. */
  }
});
