// Use the active Kantoor login. Page scripts have no command channel to the extension.
chrome.runtime.onMessage.addListener((m, from, send) => {
  if (from.id !== chrome.runtime.id || m.api !== true) return;
  const path = m.body ? "" : "/status";
  fetch("/api/werkdag" + path, {
    cache: "no-store",
    ...(m.body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Werkdag": "1" },
          body: JSON.stringify(m.body),
        }
      : {}),
  })
    .then(async (r) => send(r.ok ? await r.json() : null))
    .catch(() => send(null));
  return true;
});
async function pulse() {
  if (!chrome.runtime?.id) return;
  try {
    const s = await chrome.storage.local.get(["monitor", "track"]);
    if (s.monitor || s.track)
      await chrome.runtime.sendMessage({ action: "pulse" });
  } catch {
    /* Extension was reloaded. */
  }
}
setInterval(pulse, 4500);
