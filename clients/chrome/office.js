(() => {
  if (globalThis.deVreeWorkBridge) return;
  globalThis.deVreeWorkBridge = true;
  // Use the active Kantoor login. Page scripts have no command channel to the extension.
  chrome.runtime.onMessage.addListener((m, from, send) => {
    if (from.id !== chrome.runtime.id || m.api !== true) return;
    const path = m.body || m.choices ? "" : "/status?workblocks=1";
    fetch("/api/werkdag" + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
      ...(m.body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Werkdag": "1" },
            body: JSON.stringify(m.body),
          }
        : {}),
    })
      .then(async (r) => {
        if (!r.ok) return send(m.choices || m.wheel ? { error: true } : null);
        const data = await r.json();
        if (!m.choices) return send(data);
        // Keep contact, call and location details inside the authenticated tab.
        const { current, latest, desk } = data.macStatus;
        const recent = data.blocks
          .filter((b) => b.project && !b.call && b.work !== "Pauze")
          .sort((a, b) => b.end - a.end);
        send({
          day: data.day,
          current,
          latest,
          desk,
          next: (data.visits || [])
            .filter((v) => !v.skip && v.project && v.start > Date.now())
            .sort((a, b) => a.start - b.start)[0]?.project,
          projects: data.projects.map(
            ({ id, name, valuation, work, priority, archived, internal }) => ({
              work,
              priority,
              archived,
              internal,
              id,
              name,
              valuation,
            }),
          ),
          recent: [
            ...(desk?.history || []),
            ...recent.map(({ project, work }) => ({ project, work })),
          ],
        });
      })
      .catch(() => send(null));
    return true;
  });
  async function pulse() {
    if (!chrome.runtime?.id) return;
    try {
      const s = await chrome.storage.local.get(["monitor", "autoWork"]);
      if (location.pathname === "/werkdag") {
        document.documentElement.dataset.dvDesk = s.autoWork
          ? String(Date.now())
          : "off";
      }
      if (s.monitor || s.autoWork)
        await chrome.runtime.sendMessage({ action: "pulse" });
    } catch {
      /* Extension was reloaded. */
    }
  }
  setInterval(pulse, 4500);
  void pulse();
})();
