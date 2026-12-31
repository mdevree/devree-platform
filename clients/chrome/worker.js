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
async function api(body, options = {}) {
  const tabs = await chrome.tabs.query({ url: base + "/*" });
  for (const t of tabs.filter((t) => !t.discarded && !t.incognito)) {
    const result = await chrome.tabs
      .sendMessage(t.id, { api: true, body, ...options })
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
  const { place, active } = await session.get(["place", "active"]);
  if (place && Date.now() - place.at < 7200000) {
    // If Telefoon opened first, tie the original tab to the answered call.
    if (call && !place.call && Date.now() - place.at < 60000) {
      await session.set({ place: { ...place, call } });
      return;
    }
    if (call && call === place.call) return;
    // Looking up a second dossier during a long call must not displace the first one.
    if (
      !call &&
      place.call &&
      (place.call === active || Date.now() - place.at < 60000)
    )
      return;
  }
  // A different call must not inherit a previous customer if capture fails.
  if (call && place) await session.remove("place");
  const tab = await current();
  if (
    !tab ||
    tab.incognito ||
    tab.url?.startsWith(base + "/telefonie") ||
    !(
      tab.url?.startsWith(base + "/") ||
      tab.url?.startsWith("https://crm.realworks.nl/")
    )
  )
    return;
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
const off = "Automatisch voorstellen staat uit.";
const missing = "Uit · open Kantoor en controleer je aanmelding.";
function closed(now) {
  return (
    Number(
      new Date(now).toLocaleTimeString("nl-NL", {
        timeZone: "Europe/Amsterdam",
        hourCycle: "h23",
        hour: "2-digit",
      }),
    ) >= 21
  );
}
const ready = () =>
  closed(Date.now())
    ? "Uit · de werkdag is afgelopen. Je kunt morgen opnieuw starten."
    : "Uit · start in Mijn werkdag op de Mac of op je iPhone.";
const running = "Aan · werkdag actief.";
const unavailable = "Uit · werkdagstatus niet beschikbaar.";
async function record(workStart, work, project = "", revision) {
  return api({
    action: "mac",
    revision,
    work,
    project,
    workStart,
    id: crypto.randomUUID(),
  });
}
async function stopCapture() {
  const { recording } = await session.get("recording");
  if (!recording) return;
  await session.remove("recording");
  await record(recording.start, "Stop", "", recording.revision).catch(() => {});
}
async function activeWork() {
  const tab = await current();
  if (
    !tab?.url ||
    tab.incognito ||
    !(await chrome.windows.get(tab.windowId)).focused ||
    (await chrome.idle.queryState(180)) !== "active"
  )
    return;
  if (tab.url.startsWith(base + "/projecten/")) {
    const project = new URL(tab.url).pathname.split("/")[2];
    if (/^[a-zA-Z0-9_-]+$/.test(project))
      return { work: "Administratie", project };
  } else if (tab.url.startsWith("https://crm.realworks.nl/")) {
    return {
      work:
        new URL(tab.url).pathname.startsWith(
          "/servlets/objects/broker.taxatie/",
        ) || /taxat/i.test(tab.title || "")
          ? "Taxatie"
          : "Overig",
      project: "",
    };
  }
}
// Display only. The optional local companion cannot change a workday.
let port,
  lastAck = 0,
  bridgeError = "";
function bridgeStatus() {
  if (bridgeError) return "Mac-menubalk · " + bridgeError;
  if (port && lastAck && Date.now() - lastAck < 70000)
    return "Mac-menubalk verbonden";
  return "Wachten op de Mac-menubalk…";
}
async function localStatus(payload) {
  if (
    !chrome.permissions ||
    !(await chrome.permissions.contains({ permissions: ["nativeMessaging"] }))
  )
    return;
  if (!port) {
    lastAck = 0;
    bridgeError = "";
    const connection = chrome.runtime.connectNative("nl.devree.werkdag");
    port = connection;
    connection.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError?.message;
      if (port !== connection) return;
      port = undefined;
      lastAck = 0;
      bridgeError = error || "Verbinding verbroken";
    });
    connection.onMessage.addListener((m) => {
      if (port !== connection) return;
      if (m?.action === "ready") {
        lastAck = Date.now();
        bridgeError = "";
      }
      if (m?.action === "openWheel") void openWheel().catch(() => {});
    });
  }
  port.postMessage(payload);
}
chrome.permissions?.onRemoved?.addListener((p) => {
  if (p.permissions?.includes("nativeMessaging")) {
    lastAck = 0;
    bridgeError = "";
    port?.disconnect();
    port = undefined;
  }
});
async function reminder(running, allow) {
  const now = Date.now();
  const day = new Date(now).toLocaleDateString("sv-SE", {
    timeZone: "Europe/Amsterdam",
  });
  let { nudge } = await session.get("nudge");
  if (!nudge || nudge.day !== day) nudge = { day };
  if (running) {
    await session.set({ nudge: { day, done: true } });
    return false;
  }
  if (nudge.done) return false;
  const tab = allow ? await current() : null;
  if (
    !tab ||
    tab.incognito ||
    !tab.url?.startsWith("https://crm.realworks.nl/") ||
    !(await chrome.windows.get(tab.windowId)).focused ||
    (await chrome.idle.queryState(60)) !== "active" ||
    closed(now)
  ) {
    if (nudge.at) await session.set({ nudge: { day, done: !!nudge.shown } });
    return false;
  }
  if (!nudge.at || now - nudge.at > 65000 || now < nudge.at)
    nudge = { day, since: now };
  nudge.at = now;
  if (now - nudge.since >= 300000) nudge.shown ??= now;
  const prompt = !!nudge.shown && now - nudge.shown < 90000;
  if (nudge.shown && !prompt) nudge.done = true;
  await session.set({ nudge });
  return prompt;
}
async function display(text, s = {}, allow = false) {
  const now = Date.now(),
    w = s.workWindow,
    d = s.desk;
  const active = !!(w?.start <= now && now < w.limit);
  const paused = active && d?.mode === "pause";
  const { recording } = await session.get("recording");
  const live =
    active &&
    !paused &&
    text.startsWith("Aan") &&
    recording?.start === w.start &&
    recording.revision === d?.revision;
  const nudge = await reminder(
    active || s.hasWorked,
    allow && s.workWindow === null,
  ).catch(() => false);
  const focus = s.ack > now || s.manual ? "DND" : s.focus > now ? "Focus?" : "";
  const phone = !!(active && !paused && s.active);
  const label =
    live && d?.mode === "pin" ? String(d.label || d.work).slice(0, 55) : "";
  const since = live ? recording.since || recording.at : 0;
  const mode = nudge
    ? "Start werkdag?"
    : text === missing || text === unavailable
      ? "Offline"
      : paused
        ? "Pauze"
        : text === off
          ? "Uit"
          : !active
            ? "Werkdag uit"
            : live
              ? label || "Voorstel"
              : d?.mode === "pin"
                ? "Inactief"
                : "Voorstellen";
  const parts = [
    phone ? "Gesprek" : "",
    focus,
    mode,
    live && d?.work !== label ? d?.work : "",
    since
      ? "sinds " +
        new Date(since).toLocaleTimeString("nl-NL", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "",
  ].filter(Boolean);
  const badge = nudge
    ? "Aan?"
    : mode === "Offline"
      ? "?"
      : paused
        ? "Ⅱ"
        : phone
          ? "Tel"
          : focus || (live ? "▶" : active ? "…" : "");
  await chrome.action.setBadgeText({ text: badge });
  await chrome.action.setTitle({
    title: "Mijn werkdag · " + parts.join(" · "),
  });
  await localStatus({
    mode,
    since,
    phone,
    focus,
    limit: active ? w.limit : 0,
  }).catch((e) => {
    bridgeError = e.message || "Geen verbinding";
    port?.disconnect();
    port = undefined;
    lastAck = 0;
  });
}
async function saveSpot() {
  const tab = await current();
  if (
    !tab ||
    tab.incognito ||
    tab.discarded ||
    tab.pendingUrl ||
    !(await chrome.windows.get(tab.windowId)).focused ||
    !(isObject(tab) || tab.url?.startsWith(base + "/projecten/"))
  )
    return;
  const mark = await fingerprint(tab);
  if (mark) return { tab: tab.id, win: tab.windowId, at: Date.now(), mark };
}
async function validSpot(spot) {
  if (!spot || Date.now() - spot.at >= 7200000) return;
  const t = await chrome.tabs.get(spot.tab).catch(() => null);
  if (
    t &&
    !t.incognito &&
    !t.discarded &&
    !t.pendingUrl &&
    spot.win === t.windowId &&
    spot.mark === (await fingerprint(t))
  )
    return t;
}
// Bind only a matching tab, never a reference property viewed during this job.
function belongs(tab, id, projects) {
  if (!tab || !id) return false;
  if (tab.url?.startsWith(base + "/projecten/"))
    return new URL(tab.url).pathname.split("/")[2] === id;
  if (!isObject(tab) || !tab.title) return false;
  const valuation = new URL(tab.url).pathname.includes("broker.taxatie/");
  const clean = (s) =>
    s
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const title = clean(tab.title);
  const matched = projects.filter((p) => {
    if (p.internal || !!p.valuation !== valuation) return false;
    const addr = clean(p.name.split(",")[0]).replace(
      /^(taxatie|aankoop|verkoop) /,
      "",
    );
    if (!/\p{L}.* \d+[a-z]?(?: [a-z0-9]{1,4})?$/u.test(addr)) return false;
    const after = (" " + title + " ").split(" " + addr + " ");
    // Fail closed on ambiguous house-number additions.
    return after.length === 2 && !/^(?:[a-z]|\d{1,3})\b/.test(after[1]);
  });
  return matched.length === 1 && matched[0].id === id;
}
async function switchSpot(s, body) {
  const { origin, spots } = await session.get(["origin", "spots"]);
  const saved = spots?.start === s.current.start ? spots.entries : [];
  const key = s.desk?.project;
  const prev = body.back
    ? saved.find((p) => p.project === body.project && p.work === body.work)
    : undefined;
  if (
    key &&
    s.desk.mode === "pin" &&
    origin &&
    belongs(await validSpot(origin), key, s.projects)
  ) {
    await session.set({
      spots: {
        start: s.current.start,
        entries: [
          { ...origin, project: key, work: s.desk.work },
          ...saved.filter((p) => p.project !== key || p.work !== s.desk.work),
        ].slice(0, 12),
      },
    });
  }
  await session.remove("origin");
  const tab = await validSpot(prev);
  if (!belongs(tab, body.project, s.projects)) return false;
  if (tab) {
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(tab.id, { active: true });
  }
  return !!tab;
}

async function syncWork(force = false) {
  const report = {};
  const text = await capture(force, report);
  if (text) await display(text, report.status, report.allow).catch(() => {});
  return text;
}
async function capture(force, report) {
  const settings = await state.get(["monitor", "autoWork"]);
  const {
    last = 0,
    active,
    recording,
  } = await session.get(["last", "active", "recording"]);
  if (!settings.autoWork && !settings.monitor) {
    await stopCapture();
    return off;
  }
  if (!force && Date.now() - last < 3500) return;
  await session.set({ last: Date.now() });
  try {
    const status = await api();
    report.status = status;
    report.allow = settings.autoWork;
    const previousAccount = (await session.get("account")).account;
    if (status.account && status.account !== previousAccount) {
      if (previousAccount) {
        for (const key of ["place", "spots", "origin", "recording", "active"])
          await session.remove(key);
      }
      await session.set({ account: status.account });
      if (previousAccount) return unavailable;
    }
    const valid =
      status.workWindow?.start <= Date.now() &&
      status.workWindow?.limit > Date.now();
    const runningNow = valid && status.desk?.mode !== "pause";
    if (!valid) {
      await session.remove("spots");
      await session.remove("origin");
    }
    if (!runningNow || !settings.monitor) {
      if (active) await session.remove("active");
      if ((await session.get("place")).place?.call)
        await session.remove("place");
    } else {
      if (status.active && status.active !== active)
        await remember(status.active).catch(() => {});
      await session.set({ active: status.active || "" });
    }
    const w = status.workWindow;
    if (!settings.autoWork) {
      await stopCapture();
      return off;
    }
    if (
      !Number.isSafeInteger(w?.start) ||
      !Number.isSafeInteger(w?.limit) ||
      w.start > Date.now() ||
      w.limit <= Date.now()
    ) {
      // The server closes the old segment at the actual phone stop time.
      await session.remove("recording");
      return w === null ? ready() : unavailable;
    }
    if (recording && recording.start !== w.start)
      await session.remove("recording");
    const desk = status.desk;
    if (desk && (desk.start !== w.start || desk.mode === "pause")) {
      // The server already closed the previous interval on the user's click.
      await session.remove("recording");
      return "Mac gepauzeerd · hervat in Mijn werkdag.";
    }
    const pinned = desk?.mode === "pin";
    const revision = desk?.revision;
    const label = pinned ? "Aan · " + desk.work + " in alle apps." : running;
    // Explicit choice needs no foreground app, title, URL or new host access.
    const work = pinned
      ? (await chrome.idle.queryState(180)) === "active"
        ? desk
        : undefined
      : await activeWork();
    if (!work || !(await state.get("autoWork")).autoWork) {
      await stopCapture();
      return pinned ? "Mac inactief · automatisch hervatten." : running;
    }
    const key = work.work + "|" + work.project;
    if (
      recording?.start === w.start &&
      recording.key === key &&
      recording.revision === revision &&
      Date.now() - recording.at < (pinned ? 30000 : 4 * 60000)
    )
      return label;
    if (w.limit <= Date.now()) return ready();
    const saved = await record(w.start, work.work, work.project, revision);
    if (!saved.ok) throw Error("Werkdag gestopt");
    await session.set({
      recording: {
        start: w.start,
        at: Date.now(),
        key,
        revision,
        since:
          recording?.start === w.start &&
          recording.key === key &&
          recording.revision === revision &&
          Date.now() - recording.at <= (pinned ? 95000 : 360000)
            ? recording.since || recording.at
            : Date.now(),
      },
    });
    return label;
  } catch {
    await session.remove("recording");
    return missing;
  }
}
// Serialize status checks and changes so an older response cannot re-enable capture.
let queue = Promise.resolve();
function schedule(force = false) {
  const job = queue.then(() => syncWork(force)).catch(() => missing);
  queue = job.then(() => {});
  return job;
}
async function run(action) {
  try {
    if (action === "pulse") return await schedule();
    if (action === "wheel") {
      await openWheel();
      return "Projectwiel geopend";
    }
    if (action === "workStatus") return await schedule(true);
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
      const changed = await api(
        { action: "focus", on, expected: last.changedAt ?? 0 },
        { wheel: true },
      );
      if (!changed?.ok || !Number.isSafeInteger(changed.changedAt))
        return indicate("Focus niet bevestigd. Controleer Mijn werkdag.", "?");
      await indicate("Wijziging aangevraagd · wacht op de centrale", "…");
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2400));
        const s = await api();
        if (s.changedAt !== changed.changedAt)
          return indicate(
            "Focus is inmiddels gewijzigd. Controleer Mijn werkdag.",
            "?",
          );
        if (
          s.ack < 0 ||
          !s.acknowledgedAt ||
          s.acknowledgedAt <= changed.changedAt
        )
          continue;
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
// The existing right-hand shortcut opens a small extension window. No scripts
// are injected into the site the user was working in.
async function openWheel() {
  const url = chrome.runtime.getURL("wheel.html");
  const parent = await chrome.windows.getLastFocused();
  if (parent.incognito) return;
  const { wheelTab, recording } = await session.get(["wheelTab", "recording"]);
  if (recording && parent.focused) {
    const origin = await saveSpot().catch(() => null);
    if (origin) await session.set({ origin });
    else await session.remove("origin");
  } else await session.remove("origin");
  const existing = wheelTab
    ? await chrome.tabs.get(wheelTab).catch(() => null)
    : null;
  if (existing?.url === url) {
    await chrome.windows.update(existing.windowId, { focused: true });
    await chrome.tabs.update(existing.id, { active: true });
    return;
  }
  const width = Math.min(570, Math.max(450, parent.width - 22));
  const height = Math.min(654, Math.max(550, parent.height - 22));
  const created = await chrome.windows.create({
    url,
    type: "popup",
    focused: true,
    width,
    height,
    left: Math.round(parent.left + (parent.width - width) / 2),
    top: Math.round(parent.top + Math.max(0, (parent.height - height) / 2)),
  });
  const wheel = created?.tabs?.[0];
  if (wheel?.id) await session.set({ wheelTab: wheel.id });
}
async function wheelData() {
  const s = await api(undefined, { choices: true });
  if (!s?.day || !Array.isArray(s.projects)) throw Error(missing);
  return { ...s, enabled: !!(await state.get("autoWork")).autoWork };
}
async function wheelChange(m) {
  const s = await wheelData();
  const rev = s.desk?.revision ?? 0;
  if (
    m.day !== s.day ||
    m.latest !== s.latest ||
    m.start !== (s.current?.start ?? 0) ||
    m.revision !== rev
  )
    throw Error("Je werkdag is gewijzigd. Controleer de nieuwe stand.");
  if (!s.enabled && m.mode !== "pause") throw Error(off);
  let body;
  if (m.mode === "start" && !s.current) {
    body = { action: "desktopStart", expected: s.latest, day: s.day };
  } else {
    if (!s.current) throw Error(ready());
    body = {
      action: "desk",
      day: s.day,
      workStart: s.current.start,
      revision: rev,
    };
    if (m.mode === "pause" && s.desk?.mode !== "pause") body.mode = "pause";
    else if (m.mode === "resume" && s.desk?.mode === "pause") {
      Object.assign(body, {
        mode: s.desk.project ? "pin" : "auto",
        project: s.desk.project,
        work: s.desk.work,
      });
    } else if (m.mode === "pin" && s.projects.some((p) => p.id === m.project)) {
      Object.assign(body, {
        mode: "pin",
        project: m.project,
        work: m.work,
        back: m.back === true,
      });
    } else throw Error("Controleer je dossier en de werkdag.");
  }
  const result = await api(body, { wheel: true });
  if (!result?.ok)
    throw Error("Wijziging niet bevestigd. Controleer Mijn werkdag.");
  const restored =
    m.mode === "pin" ? await switchSpot(s, body).catch(() => false) : false;
  const measured = await schedule(true);
  if (body.mode === "pin" && (!measured || !measured.startsWith("Aan")))
    throw Error(
      "Dossier gekozen. Nog geen actieve meting. Controleer Mijn werkdag.",
    );
  return { ok: true, restored };
}
let changing = false;
async function wheelAction(m) {
  if (m.action === "wheelData") return wheelData();
  if (m.action === "overview") {
    await show("/werkdag");
    return { ok: true };
  }
  if (m.action !== "wheelChange" || changing) throw Error("Even geduld.");
  changing = true;
  try {
    return await wheelChange(m);
  } finally {
    changing = false;
  }
}

chrome.commands.onCommand.addListener((name) => {
  if (name === "day") void openWheel().catch(() => run("day"));
  else void run(name);
});
chrome.runtime.onMessage.addListener((m, from, send) => {
  if (
    from.id === chrome.runtime.id &&
    !from.tab?.incognito &&
    from.url === chrome.runtime.getURL("wheel.html")
  ) {
    wheelAction(m)
      .then(send)
      .catch((e) => send({ error: e.message || missing }));
    return true;
  }
  if (from.id !== chrome.runtime.id || (from.tab && m.action !== "pulse"))
    return;
  if (
    m.action === "bridgeStatus" &&
    from.url === chrome.runtime.getURL("menu.html")
  ) {
    send(bridgeStatus());
    return;
  }
  run(m.action).then(send);
  return true;
});
chrome.tabs.onActivated.addListener(() => void schedule(true));
chrome.tabs.onUpdated.addListener((id, changes, t) => {
  if (t.active && (changes.url || changes.status === "complete"))
    void schedule(true);
});
chrome.idle.setDetectionInterval(180);
chrome.idle.onStateChanged.addListener(() => void schedule(true));
chrome.windows.onFocusChanged.addListener(() => void schedule(true));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.autoWork || changes.monitor))
    void schedule(true);
});
async function initialize() {
  await state.remove("track");
  await chrome.alarms.create("work-sync", { periodInMinutes: 0.5 });
  const tabs = await chrome.tabs.query({ url: base + "/*" });
  await Promise.all(
    tabs
      .filter((t) => !t.discarded && !t.incognito)
      .map((t) =>
        chrome.scripting
          .executeScript({ target: { tabId: t.id }, files: ["office.js"] })
          .catch(() => {}),
      ),
  );
  await schedule(true);
}
chrome.runtime.onInstalled.addListener(() => void initialize());
chrome.runtime.onStartup.addListener(() => void initialize());
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "work-sync") void schedule();
});

// The Mac opens this bookmark in a new tab. Existing Realworks forms must
// never be navigated, closed, or reloaded. Do not retain client data here.
const crm = "https://crm.realworks.nl/";
const objectLink = crm + "#dv-open-object";
function isObject(t) {
  if (
    !t ||
    t.incognito ||
    t.discarded ||
    t.pendingUrl ||
    !t.url?.startsWith(crm)
  )
    return false;
  return /^\/servlets\/objects\/broker\.(taxatie|brokerobject)\/(modify|view)\/?$/.test(
    new URL(t.url).pathname,
  );
}
async function goObject(id, created) {
  const tabs = await chrome.tabs.query({ url: crm + "*" });
  const { spots, recording } =
    (await session.get?.(["spots", "recording"])) || {};
  const spot =
    recording && spots?.start === recording.start
      ? spots.entries.find((p) => p.work + "|" + p.project === recording.key)
      : null;
  const known = await validSpot(spot);
  if (spot && !isObject(known))
    return indicate(
      "Eerdere tab gewijzigd. Kies zelf je taxatie of woning.",
      "?",
    );
  const selected =
    known ||
    tabs
      .filter(isObject)
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  if (!selected)
    return indicate(
      "Geen open taxatie of woning. Kies je dossier in Realworks.",
      "",
    );
  const dest = await chrome.tabs.get(selected.id);
  if (!isObject(dest) || dest.url !== selected.url) return;
  await chrome.tabs.update(dest.id, { active: true });
  await chrome.windows.update(dest.windowId, { focused: true });
  if (created) {
    const launcher = await chrome.tabs.get(id).catch(() => null);
    if (
      launcher &&
      launcher.id !== dest.id &&
      !launcher.pinned &&
      !launcher.incognito &&
      !launcher.openerTabId &&
      (!launcher.url ||
        launcher.url === "about:blank" ||
        launcher.url === objectLink) &&
      (launcher.pendingUrl || launcher.url) === objectLink
    )
      await chrome.tabs.remove(launcher.id);
  }
  return indicate("Realworks · laatste open taxatie of woning", "");
}
const justCreated = new Map();
function checkObject(tab) {
  if (tab.incognito || (tab.pendingUrl || tab.url) !== objectLink) return;
  const now = Date.now();
  const stamp = justCreated.get(tab.id);
  if (stamp === -1) return;
  justCreated.set(tab.id, -1);
  void goObject(tab.id, stamp > now - 5000).catch(() =>
    indicate("Open je taxatie of woning in Realworks.", "?"),
  );
}
chrome.tabs.onCreated?.addListener((t) => {
  const now = Date.now();
  for (const [id, at] of justCreated)
    if (at !== -1 && at < now - 5000) justCreated.delete(id);
  justCreated.set(t.id, now);
  checkObject(t);
});
chrome.tabs.onRemoved?.addListener((id) => justCreated.delete(id));
chrome.tabs.onUpdated.addListener((id, change, t) => {
  if (!change.url) return;
  if (change.url === objectLink) checkObject(t);
  else if (justCreated.get(id) === -1) justCreated.delete(id);
});
