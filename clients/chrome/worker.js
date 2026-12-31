const base = "https://kantoor.devreemakelaardij.nl";
const session = chrome.storage.session;
const state = chrome.storage.local;
const current = async () =>
  (await chrome.tabs.query({ lastFocusedWindow: true, active: true }))[0];
async function show(path) {
  const all = await chrome.tabs.query({ url: base + "/*" });
  const tab = all.find((t) => t.url === base + path);
  if (!tab) return chrome.tabs.create({ url: base + path });
  await chrome.windows.update(tab.windowId, { focused: true });
  return chrome.tabs.update(tab.id, { active: true });
}
async function api(body) {
  const tabs = await chrome.tabs.query({ url: base + "/*" });
  for (const t of tabs.filter((t) => !t.discarded)) {
    const result = await chrome.tabs
      .sendMessage(t.id, { api: true, body })
      .catch(() => null);
    if (result) return result;
  }
  throw Error("Open of vernieuw Kantoor en meld je aan.");
}
async function fingerprint(tab) {
  if (!tab?.url) return "";
  const pieces = [tab.url];
  if (tab.url.startsWith("https://crm.realworks.nl/")) {
    const frames = await chrome.scripting
      .executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => [
          location.href,
          document.title,
          document.querySelector("h1")?.textContent?.trim().slice(0, 160),
        ],
      })
      .catch(() => []);
    if (!frames.length) return "";
    pieces.push(JSON.stringify(frames.map((f) => f.result)));
  }
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(pieces.join(" ")),
  );
  return Array.from(new Uint8Array(hash)).join("-");
}
async function remember(call) {
  const { place } = await session.get("place");
  if (
    place &&
    Date.now() - place.at < 7200000 &&
    (call
      ? call === place.call || (!place.call && Date.now() - place.at < 60000)
      : !!place.call && Date.now() - place.at < 60000)
  )
    return;
  const tab = await current();
  if (!tab || tab.incognito || tab.url?.startsWith(base + "/telefonie")) return;
  const mark = await fingerprint(tab);
  if (mark)
    await session.set({
      place: { tab: tab.id, win: tab.windowId, at: Date.now(), mark, call },
    });
}
async function indicate(message, badge) {
  await state.set({ message });
  await chrome.action.setBadgeText({ text: badge });
  await chrome.action.setTitle({ title: message });
  return message;
}
async function stopCapture() {
  const { capturing } = await session.get("capturing");
  if (!capturing) return;
  await session.set({ capturing: false });
  await api({
    action: "mac",
    work: "Stop",
    project: "",
    id: crypto.randomUUID(),
  });
}
async function capture(tab) {
  const u = tab?.url;
  if (
    !u ||
    tab.incognito ||
    !(await chrome.windows.get(tab.windowId)).focused ||
    (await chrome.idle.queryState(180)) !== "active"
  )
    return stopCapture();
  let work,
    project = "";
  if (u.startsWith(base + "/projecten/")) {
    project = new URL(u).pathname.split("/")[2];
    if (!/^[a-zA-Z0-9_-]+$/.test(project)) return;
    work = "Administratie";
  } else if (u.startsWith("https://crm.realworks.nl/")) {
    work = /taxat/i.test(tab.title || "") ? "Taxatie" : "Overig";
  } else return stopCapture();
  await api({ action: "mac", work, project, id: crypto.randomUUID() });
  await session.set({ capturing: true });
}
let polling = false;
async function pulse() {
  if (polling) return;
  polling = true;
  try {
    const now = Date.now(),
      {
        last = 0,
        active,
        recorded = 0,
      } = await session.get(["last", "active", "recorded"]);
    if (now - last < 3500) return;
    await session.set({ last: now });
    const { monitor, track } = await state.get(["monitor", "track"]);
    if (monitor) {
      const status = await api();
      if (status.active && status.active !== active)
        await remember(status.active);
      await session.set({ active: status.active });
    }
    const today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "Europe/Amsterdam",
    });
    if (track && track !== today) await state.set({ track: "" });
    if (track === today && now - recorded >= 5 * 60000) {
      await session.set({ recorded: now });
      await capture(await current());
    }
  } finally {
    polling = false;
  }
}
async function run(action) {
  try {
    if (action === "pulse") return await pulse();
    if (action === "day") {
      await show("/werkdag");
      return indicate("Mijn werkdag", "");
    }
    if (action === "phone") {
      await remember("");
      await show("/telefonie");
      return indicate("Telefoon · links om terug te gaan", "←");
    }
    if (action === "resume") {
      const { place } = await session.get("place");
      const tab = place
        ? await chrome.tabs.get(place.tab).catch(() => null)
        : null;
      if (
        !tab ||
        Date.now() - place.at >= 7200000 ||
        place.win !== tab.windowId ||
        place.mark !== (await fingerprint(tab))
      ) {
        await session.remove("place");
        return indicate(
          "Tabblad gewijzigd of gesloten. Kies zelf je dossier.",
          "?",
        );
      }
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(tab.id, { active: true });
      await session.remove("place");
      return indicate("Werk hervat", "");
    }
    if (action === "focus") {
      const last = await api();
      const on = last.focus <= Date.now();
      await api({ action: "focus", on });
      await indicate("Wijziging aangevraagd · wacht op de centrale", "…");
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2400));
        const s = await api();
        if (s.ack < 0) continue;
        if (s.manual)
          return indicate("Handmatig Niet storen blijft actief", "DND");
        if (s.ack > Date.now() && (!on || s.ack >= s.focus - 1000))
          return indicate(
            "Niet storen tot " + new Date(s.ack).toLocaleTimeString("nl-NL"),
            "DND",
          );
        if (!on && !s.ack) return indicate("Focus gestopt", "");
      }
      return indicate(
        "Geen bevestiging van de centrale. Controleer Kantoor.",
        "?",
      );
    }
  } catch (e) {
    if (action !== "pulse")
      return indicate(e.message || "Controleer het tabblad.", "?");
  }
}
chrome.commands.onCommand.addListener((name) => void run(name));
chrome.runtime.onMessage.addListener((m, from, send) => {
  if (from.id !== chrome.runtime.id || (from.tab && m.action !== "pulse"))
    return;
  run(m.action).then(send);
  return true;
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const { track } = await state.get("track");
  if (
    track ===
    new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" })
  ) {
    try {
      await session.set({ recorded: Date.now() });
      await capture(await chrome.tabs.get(tabId));
    } catch {
      /* No signed-in office tab. */
    }
  }
});

chrome.idle.setDetectionInterval(180);
chrome.idle.onStateChanged.addListener((s) => {
  if (s !== "active") void stopCapture().catch(() => {});
});
chrome.storage.onChanged.addListener((d, area) => {
  if (area === "local" && d.track && !d.track.newValue)
    void stopCapture().catch(() => {});
});
chrome.windows.onFocusChanged.addListener((id) => {
  if (id === chrome.windows.WINDOW_ID_NONE) void stopCapture().catch(() => {});
});
chrome.tabs.onUpdated.addListener((id, changes, t) => {
  if (t.active && changes.url)
    void state
      .get("track")
      .then((s) => {
        if (
          s.track ===
          new Date().toLocaleDateString("sv-SE", {
            timeZone: "Europe/Amsterdam",
          })
        )
          return capture(t);
      })
      .catch(() => {});
});
