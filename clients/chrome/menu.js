const el = (id) => document.getElementById(id);
const state = chrome.storage.local;
async function sync() {
  const text = await chrome.runtime
    .sendMessage({ action: "workStatus" })
    .catch(() => null);
  el("workState").textContent = text || "Geen verbinding met Kantoor.";
}
async function init() {
  const s = await state.get(["monitor", "autoWork", "message"]);
  el("monitor").checked = !!s.monitor;
  el("autoWork").checked = !!s.autoWork;
  if (s.message) el("status").textContent = s.message;
  if (chrome.runtime.getManifest().version !== "1.5.5") {
    el("workState").textContent =
      "Klik op Update toepassen voor het projectwiel en de pauzeknop. Je voorkeuren blijven behouden.";
    el("update").hidden = false;
    el("update").onclick = () => chrome.runtime.reload();
    return;
  }
  const command = (await chrome.commands.getAll().catch(() => [])).find(
    (c) => c.name === "day",
  );
  el("wheel").textContent = command?.shortcut
    ? "Projectwiel openen · " + command.shortcut
    : "Projectwiel openen · geen sneltoets";
  el("wheel").onclick = async () => {
    await chrome.runtime.sendMessage({ action: "wheel" });
    window.close();
  };
  const permission = { permissions: ["nativeMessaging"] };
  el("connect").hidden = await chrome.permissions.contains(permission);
  const bridge = async () => {
    el("bridge").textContent = el("connect").hidden
      ? await chrome.runtime
          .sendMessage({ action: "bridgeStatus" })
          .catch(() => "Geen verbinding met de extensie")
      : "";
  };
  void bridge();
  setInterval(bridge, 1500);
  el("connect").onclick = async () => {
    if (await chrome.permissions.request(permission)) {
      // Start a fresh worker with the newly granted native messaging API.
      chrome.runtime.reload();
    }
  };
  el("autoWork").disabled = false;
  el("autoWork").onchange = async (e) => {
    await state.set({ autoWork: e.target.checked });
    await sync();
  };
  await sync();
  setInterval(sync, 10000);
}
el("monitor").onchange = (e) => state.set({ monitor: e.target.checked });
for (const button of document.querySelectorAll("main button"))
  button.onclick = async () => {
    el("status").textContent = await chrome.runtime.sendMessage({
      action: button.id,
    });
  };
void init();
