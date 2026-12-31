const el = (id) => document.getElementById(id);
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
chrome.storage.local.get(["monitor", "track", "message"]).then((s) => {
  el("monitor").checked = !!s.monitor;
  el("track").checked = s.track === today();
  if (s.message) el("status").textContent = s.message;
});
el("monitor").onchange = (e) =>
  chrome.storage.local.set({ monitor: e.target.checked });
el("track").onchange = (e) =>
  chrome.storage.local.set({ track: e.target.checked ? today() : "" });
for (const button of document.querySelectorAll("button"))
  button.onclick = async () => {
    el("status").textContent = await chrome.runtime.sendMessage({
      action: button.id,
    });
  };
