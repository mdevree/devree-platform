const el = (id) => document.getElementById(id);
const kinds = [
  "Taxatie",
  "Verkoop",
  "Aankoop",
  "Bezichtiging",
  "Reistijd",
  "Nawerk",
  "Administratie",
  "Marketing",
  "Overleg",
  "Ontwikkeling",
  "Overig",
];
for (const type of kinds) el("kind").add(new Option(type, type));
const slots = [
  [50, 13],
  [83, 31],
  [83, 69],
  [50, 87],
  [17, 69],
  [17, 31],
];
let data,
  busy = false,
  choices = [];
function message(text, error = false) {
  el("message").textContent = text;
  el("message").classList.toggle("error", error);
}
async function request(action, extra = {}) {
  const res = await chrome.runtime.sendMessage({ action, ...extra });
  if (!res || res.error)
    throw Error(res?.error || "Controleer je aanmelding in Kantoor.");
  return res;
}
function workFor(p) {
  if (el("kind").value) return el("kind").value;
  const recent = data.recent.find(
    (r) => r.project === p.id && kinds.includes(r.work),
  );
  if (data.desk?.project === p.id) return data.desk.work;
  if (p.internal && kinds.includes(p.work)) return p.work;
  if (p.valuation) return "Taxatie";
  if (recent) return recent.work;
  if (kinds.includes(p.work)) return p.work;
  if (/\baankoop\b/i.test(p.name)) return "Aankoop";
  if (/\bverkoop\b/i.test(p.name)) return "Verkoop";
  return "Overig";
}
function layout() {
  const prev = data.desk?.history?.[0];
  const seen = new Set(),
    tiles = [];
  function add(i, id, role, back = false) {
    const p = choices.find((p) => p.id === id);
    if (!p || (seen.has(id) && !back) || (p.archived && i !== 0 && !back))
      return;
    tiles[i] = { ...p, role, back };
    seen.add(id);
  }
  add(0, data.desk?.project, "Nu");
  add(1, prev?.project, "Terug", true);
  add(2, data.next, "Afspraak");
  add(5, "dv-intern-kantoor", "Intern");
  const recent = new Set(data.recent.map((r) => r.project));
  const upcoming = choices
    .filter((p) => !p.archived && !p.internal && !seen.has(p.id))
    .sort(
      (a, b) =>
        Number(recent.has(b.id)) - Number(recent.has(a.id)) ||
        Number(!!b.priority) - Number(!!a.priority),
    );
  for (const i of [3, 4, 0, 1, 2, 5])
    if (!tiles[i]) {
      const p = upcoming.shift();
      if (p)
        add(
          i,
          p.id,
          recent.has(p.id) ? "Recent" : p.priority ? "Actief" : "Dossier",
        );
    }
  return tiles;
}
function renderProjects() {
  if (!data) return;
  const term = el("search").value.trim().toLowerCase();
  el("wheel").hidden = !!term;
  el("results").hidden = !term;
  const target = el(term ? "results" : "items");
  target.replaceChildren();
  const matches = term
    ? term === "intern"
      ? choices.filter((p) => p.internal)
      : choices.filter((p) =>
          term
            .split(/\s+/)
            .every((word) => p.name.toLowerCase().includes(word)),
        )
    : layout();
  if (term && !matches.length) target.textContent = "Geen dossier gevonden.";
  for (const [i, p] of matches.slice(0, term ? 60 : 6).entries()) {
    if (!p) continue;
    const btn = document.createElement("button"),
      name = document.createElement("b"),
      work = document.createElement("small");
    const type = p.back ? data.desk.history[0].work : workFor(p);
    const selected = data.desk?.project === p.id && data.desk.work === type;
    btn.className = term ? "result" : "tile";
    if (!term) {
      const [x, y] = slots[i];
      btn.style.setProperty("--x", x + "%");
      btn.style.setProperty("--y", y + "%");
    }
    const short = p.name
      .replace(/^(taxatie|aankoop|verkoop)\s*[:·-]?\s+/i, "")
      .replace(/\s*,?\s*\b\d{4}\s?[A-Z]{2}\b.*$/i, "")
      .replace(/\s*,\s*$/, "")
      .trim();
    name.textContent = term ? p.name : short || p.name;
    work.textContent =
      (p.role ? p.role + " · " : "") + type + (selected ? " ✓" : "");
    btn.title =
      (p.role ? p.role + " · " : "") +
      p.name +
      " · " +
      type +
      (p.archived ? " · Archief" : "");
    if (p.archived) work.textContent += " · Archief";
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-pressed", String(selected));
    btn.disabled = busy || !data.current || !data.enabled;
    btn.append(name, work);
    if (!term) {
      const showName = () => {
        if (!busy) message(btn.title);
      };
      const resetName = () => {
        if (!busy) message(hint());
      };
      btn.onmouseenter = btn.onfocus = showName;
      btn.onmouseleave = btn.onblur = resetName;
    }
    btn.onclick = () => {
      if (selected && data.desk.mode === "pin") window.close();
      else change("pin", { project: p.id, work: type, back: !!p.back });
    };
    target.append(btn);
  }
  if (term && matches.length > 60)
    target.append("Meer dan 60 resultaten. Verfijn je zoekopdracht.");
}
function closed() {
  return (
    Number(
      new Date(Date.now()).toLocaleTimeString("nl-NL", {
        timeZone: "Europe/Amsterdam",
        hourCycle: "h23",
        hour: "2-digit",
      }),
    ) >= 21
  );
}
function render() {
  const { desk, current, enabled } = data;
  const paused = desk?.mode === "pause";
  const active = choices.find((p) => p.id === desk?.project);
  document.body.dataset.mode = current ? desk?.mode || "auto" : "off";
  el("state").textContent = !current
    ? "Werkdag uit"
    : paused
      ? "Mac gepauzeerd"
      : desk?.mode === "pin"
        ? "Dossier gekozen"
        : "Voorstellen";
  el("active").textContent = active
    ? active.name
    : current
      ? current.desktop
        ? "Mac zonder gps"
        : "Via iPhone"
      : "";
  el("active").title = el("active").textContent;
  el("internal").disabled =
    el("search").disabled =
    el("kind").disabled =
      busy || !enabled || !current;
  el("toggle").disabled = busy || (!enabled && (!current || paused));
  el("verb").textContent = !current
    ? "Start op Mac"
    : paused
      ? "Hervat"
      : "Pauzeer";
  el("detail").textContent = current ? "Mac-tijd" : "zonder gps";
  el("symbol").setAttribute(
    "d",
    !current || paused ? "M9 5 27 16 9 27Z" : "M7 6H14V26H7ZM18 6H25V26H18Z",
  );
  el("toggle").onclick = () =>
    change(!current ? "start" : paused ? "resume" : "pause");
  el("note").textContent =
    current && !current.desktop
      ? "Gps stop je op je iPhone"
      : "Esc om te sluiten";
  if (closed()) {
    el("state").textContent = "Werkdag afgelopen";
    el("verb").textContent = "Gesloten";
    el("detail").textContent = "vanaf 21.00";
    el("toggle").disabled = true;
  }
  renderProjects();
  message(hint());
}
function hint() {
  if (!data) return "";
  if (closed()) return "Vanaf morgen kun je je werkdag weer starten.";
  if (!data.enabled) return "Zet werkblokvoorstellen aan in de extensie.";
  if (!data.current) return "Start eerst je werkdag. Je gps blijft uit.";
  if (data.desk?.mode === "pause")
    return "Hervat hetzelfde dossier of kies een ander.";
  return "Kies een dossier voor alle apps. Ook privétijd kan meetellen.";
}
async function load() {
  if (busy) return;
  busy = true;
  el("refresh").disabled = true;
  el("toggle").disabled =
    el("internal").disabled =
    el("search").disabled =
    el("kind").disabled =
      true;
  el("items").replaceChildren();
  el("results").replaceChildren();
  el("search").value = el("kind").value = "";
  el("results").hidden = true;
  el("wheel").hidden = false;
  try {
    data = await request("wheelData");
    const ids = new Map(data.projects.map((p) => [p.id, p]));
    choices = [
      ...new Set([
        data.desk?.project,
        ...data.recent.map((r) => r.project),
        ...ids.keys(),
      ]),
    ]
      .map((id) => ids.get(id))
      .filter(Boolean);
    busy = false;
    render();
  } catch {
    data = null;
    choices = [];
    busy = false;
    el("state").textContent = "Geen verbinding";
    el("active").textContent = "";
    el("verb").textContent = "Offline";
    el("detail").textContent = "";
    message("Open Mijn werkdag, meld je aan en vernieuw het wiel.", true);
  } finally {
    el("refresh").disabled = false;
  }
}
async function change(mode, extra = {}) {
  if (!data || busy) return;
  if (closed()) {
    render();
    return;
  }
  busy = true;
  el("toggle").disabled =
    el("search").disabled =
    el("kind").disabled =
    el("refresh").disabled =
      true;
  renderProjects();
  message("Kantoor controleert je keuze…");
  try {
    const result = await request("wheelChange", {
      day: data.day,
      latest: data.latest,
      start: data.current?.start ?? 0,
      revision: data.desk?.revision ?? 0,
      mode,
      ...extra,
    });
    if (mode === "start") {
      busy = false;
      await load();
      return;
    }
    el("search").value = "";
    el("results").hidden = true;
    el("wheel").hidden = false;
    el("items").replaceChildren();
    el("verb").textContent = "Gelukt";
    el("detail").textContent = "";
    el("symbol").setAttribute("d", "M3 16 6 13 13 20 26 6 29 9 13 26Z");
    message(
      mode === "pause"
        ? "Mac gepauzeerd"
        : mode === "resume"
          ? "Mac hervat"
          : extra.back && !result.restored
            ? "Tijd hervat. Geen ongewijzigd tabblad gevonden."
            : "Dossier gekozen",
    );
    setTimeout(
      () => window.close(),
      extra.back && !result.restored ? 2200 : 560,
    );
  } catch (e) {
    busy = false;
    await load();
    message(e.message, true);
  }
}
el("internal").onclick = () => {
  if (!busy) {
    el("search").value = el("search").value === "intern" ? "" : "intern";
    renderProjects();
  }
};
el("refresh").onclick = load;
el("overview").onclick = async () => {
  if (!busy || !data) {
    await request("overview");
    window.close();
  }
};
el("kind").onchange = renderProjects;
el("search").oninput = renderProjects;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (el("search").value) {
      e.preventDefault();
      el("search").value = "";
      renderProjects();
    } else window.close();
  }
});
window.addEventListener("focus", () => {
  if (data && !busy) void load();
});
void load();
