"use client";
import { useCallback, useEffect, useState } from "react";
import { amsterdamTime } from "@/lib/pbx/core";
import {
  allocate,
  dayOf,
  kinds,
  minute,
  journeys,
  type Day,
  type Block,
  type DayCall,
} from "@/lib/werkdag/core";
import { dayInsight } from "@/lib/werkdag/insights";
import type { revenue } from "@/lib/werkdag/revenue";
import styles from "./werkdag.module.css";
const clock = (time: number) =>
  new Date(time).toLocaleTimeString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    hour: "2-digit",
    minute: "2-digit",
  });
const duration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return (
    Math.floor(s / 3600) +
    "u " +
    String(Math.floor(s / 60) % 60).padStart(2, "0") +
    "m " +
    String(s % 60).padStart(2, "0") +
    "s"
  );
};
const root = "/api/werkdag";
async function request(path: string, body?: object) {
  const r = await fetch(root + path, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Werkdag": "1" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!r.ok)
    throw Error("Controleer de invoer, je verbinding en je aanmelding.");
  return r.json();
}
type Act = (b: Record<string, unknown>) => Promise<boolean>;
function projectName(day: Day, id: string) {
  return day.projects.find((p) => p.id === id)?.name || "Zonder dossier";
}
function Project({
  externalOnly = false,
  day,
  value,
  change,
}: {
  day: Day;
  value: string;
  externalOnly?: boolean;
  change: (s: string) => void;
}) {
  return (
    <select
      value={value}
      aria-label="Dossier"
      onChange={(e) => change(e.target.value)}
    >
      <option value="">Zonder dossier</option>
      {day.projects
        .filter((p) => !externalOnly || !p.internal)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
    </select>
  );
}
function CallEditor({
  call: c,
  day,
  act,
}: {
  call: DayCall;
  day: Day;
  act: Act;
}) {
  const [project, setProject] = useState(c.project);
  const [seconds, setSeconds] = useState(
    c.end ? String(Math.round((c.end - c.start) / 1000)) : "",
  );
  const [none, setNone] = useState(false);
  const save = (opts: object) =>
    act({
      action: "call",
      id: c.id,
      duration: Number(seconds) * 1000,
      project,
      noProject: none,
      ...opts,
    });
  return (
    <section>
      <strong>
        {clock(c.start)} · {c.name || c.number || "Onbekende relatie"}
      </strong>
      {!c.checked && <p>Opnieuw controleren is nog niet gelukt.</p>}
      {!c.contact && (
        <p>
          <a
            href={
              "/telefonie?nieuw=" +
              encodeURIComponent(c.number) +
              "&gesprek=" +
              encodeURIComponent(c.id) +
              "&search=" +
              encodeURIComponent(c.number)
            }
            target="_blank"
            rel="noreferrer"
          >
            Relatie zoeken of aanmaken bij dit gesprek ↗
          </a>
        </p>
      )}
      <div>
        <label>
          {c.end ? "Duur in seconden" : "Duur ontbreekt · vul seconden in"}{" "}
          <input
            type="number"
            placeholder="Onbekend"
            min="1"
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
          />
        </label>
        <Project externalOnly day={day} value={project} change={setProject} />
        {!c.project && c.context && !project && (
          <button
            onClick={() => {
              setNone(false);
              setProject(c.context!);
            }}
          >
            Gesprek koppelen bij bevestigen aan {projectName(day, c.context)}{" "}
            (actief bij aanvang)
          </button>
        )}
        {!project && !c.project && (
          <label>
            <input
              type="checkbox"
              checked={none}
              onChange={(e) => setNone(e.target.checked)}
            />{" "}
            Geen project van toepassing
          </label>
        )}
        <button
          disabled={!c.contact || !seconds || (!project && !none)}
          onClick={() => save({ confirmed: true })}
        >
          Gesprek bevestigen
        </button>
        <button onClick={() => save({ later: true })}>Later</button>
        <button onClick={() => save({ skip: true })}>Geen klantgesprek</button>
      </div>
    </section>
  );
}
function Editor({
  block,
  day,
  act,
  close,
}: {
  block: Block;
  day: Day;
  act: Act;
  close: () => void;
}) {
  const [project, setProject] = useState(block.project);
  useEffect(() => {
    document.getElementById("werkblok")?.scrollIntoView({ block: "center" });
  }, []);
  const [work, setWork] = useState(block.work);
  const [start, from] = useState(clock(block.start));
  const [end, to] = useState(clock(block.end));
  function ms(s: string, original: number) {
    if (s === clock(original)) return original;
    const [h, m] = s.split(":").map(Number);
    return +amsterdamTime(day.day, h * 60 + m);
  }
  return (
    <form
      id="werkblok"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await act({
            action: "save",
            id: block.id,
            measuredEnd: block.measuredEnd ?? block.end,
            start: ms(start, block.start),
            end: ms(end, block.end),
            work,
            project,
          })
        )
          close();
      }}
    >
      <strong>Werkblok controleren</strong>
      <div>
        <label>
          Van{" "}
          <input
            type="time"
            required
            value={start}
            onChange={(e) => from(e.target.value)}
          />
        </label>
        <label>
          Tot{" "}
          <input
            type="time"
            required
            value={end}
            onChange={(e) => to(e.target.value)}
          />
        </label>
        <select
          aria-label="Werksoort"
          value={work}
          onChange={(e) => setWork(e.target.value)}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <Project day={day} value={project} change={setProject} />
        <button className={styles.main}>Opslaan</button>
        <button type="button" onClick={close}>
          Annuleren
        </button>
        {day.blocks.some((b) => b.id === block.id) && (
          <button
            type="button"
            onClick={async () => {
              if (
                confirm("Dit werkblok verwijderen?") &&
                (await act({
                  action: "remove",
                  id: block.id,
                  measuredEnd: block.measuredEnd ?? block.end,
                }))
              )
                close();
            }}
          >
            Verwijderen
          </button>
        )}
      </div>
    </form>
  );
}
function Route({ tracks }: { tracks: Day["tracks"] }) {
  const points = tracks.flatMap((t) => t.points);
  if (!points.length) return null;
  const k = Math.cos((points[0].lat * Math.PI) / 180);
  const xs = points.map((p) => p.lon * k),
    ys = points.map((p) => -p.lat);
  const minX = Math.min(...xs),
    minY = Math.min(...ys),
    w = Math.max(...xs) - minX,
    h = Math.max(...ys) - minY;
  const s = Math.min(560 / Math.max(0.001, w), 200 / Math.max(0.001, h));
  return (
    <figure>
      <svg
        role="img"
        aria-label="Schematische route met het noorden boven"
        viewBox="0 0 600 240"
        style={{ width: "100%", background: "#eff6f4", borderRadius: 14 }}
      >
        {tracks.map((t) => (
          <g key={t.id}>
            <path
              d={t.points
                .map(
                  (p, i) =>
                    (!i || p.t - t.points[i - 1].t > 5 * minute ? "M" : "L") +
                    (300 + (p.lon * k - minX - w / 2) * s) +
                    " " +
                    (120 + (-p.lat - minY - h / 2) * s),
                )
                .join(" ")}
              stroke="#087469"
              strokeWidth="3"
              fill="none"
              strokeLinejoin="round"
            />
            {t.points
              .filter((_, i) => !i || i === t.points.length - 1)
              .map((p, i) => (
                <circle
                  key={p.t}
                  cx={300 + (p.lon * k - minX - w / 2) * s}
                  cy={120 + (-p.lat - minY - h / 2) * s}
                  r="6"
                  fill={i ? "#b4561c" : "#087469"}
                >
                  <title>{clock(p.t)}</title>
                </circle>
              ))}
          </g>
        ))}
      </svg>
      <figcaption>
        Groen is het begin, oranje het laatste punt. Meetgaten boven vijf
        minuten blijven open.
      </figcaption>
    </figure>
  );
}
type LineState = {
  focus: number;
  changedAt: number;
  acknowledgedAt: number;
  ack: number;
  manual: boolean;
};

// Independent of the heavier daily review and its potentially stale responses.
function FocusPanel({ day }: { day: Day }) {
  const [line, update] = useState<LineState>(() => ({
    focus: day.focus,
    ack: day.ack,
    manual: day.manual,
    changedAt: day.focusChangedAt ?? 0,
    acknowledgedAt: day.acknowledgedAt ?? 0,
  }));
  const [saving, save] = useState(false);
  const [error, showError] = useState("");
  const [now, tick] = useState(() => Date.now());
  const active = line.focus > now;
  const waiting =
    now - line.changedAt < 14000 &&
    (line.acknowledgedAt <= line.changedAt ||
      (active ? line.ack < line.focus - 1000 : line.ack > now));

  useEffect(() => {
    if (saving) return;
    let disposed = false;
    let reading = false;
    async function read() {
      if (document.hidden || reading) return;
      reading = true;
      try {
        const { focus, ack, manual, changedAt, acknowledgedAt }: LineState =
          await request("/status");
        if (disposed || !Number.isFinite(focus) || !Number.isFinite(ack))
          return;
        update((prev) =>
          (changedAt ?? 0) < prev.changedAt
            ? prev
            : {
                focus,
                ack,
                manual,
                changedAt: changedAt ?? 0,
                acknowledgedAt: acknowledgedAt ?? 0,
              },
        );
      } catch {
        if (!disposed)
          update((prev) => ({ ...prev, ack: -1, acknowledgedAt: 0 }));
      } finally {
        if (!disposed) tick(Date.now());
        reading = false;
      }
    }
    const first = setTimeout(read, 0);
    const timer = setInterval(read, waiting ? 2000 : 10000);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      disposed = true;
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [saving, waiting]);

  async function toggle() {
    if (saving) return;
    save(true);
    showError("");
    try {
      const result = await request("", {
        action: "focus",
        on: !active,
        expected: line.changedAt,
        day: day.day,
      });
      if (!Number.isFinite(result.focus)) throw Error();
      tick(Date.now());
      update((prev) => ({
        ...prev,
        focus: result.focus,
        changedAt: result.changedAt,
        acknowledgedAt: 0,
        ack: -1,
      }));
    } catch {
      showError(
        "Wijziging niet bevestigd. Controleer je verbinding en probeer opnieuw.",
      );
    } finally {
      save(false);
    }
  }
  const status =
    line.manual &&
    line.ack >= 0 &&
    line.acknowledgedAt > line.changedAt &&
    now - line.acknowledgedAt < 15000
      ? "Handmatig Niet storen staat aan."
      : waiting
        ? "Wacht op bevestiging van de centrale…"
        : line.ack < 0 ||
            line.acknowledgedAt <= line.changedAt ||
            now - line.acknowledgedAt >= 15000
          ? "Geen actuele bevestiging van de centrale."
          : line.ack > now
            ? "Niet storen tot " +
              clock(line.ack) +
              (active ? "" : " · controleer de afspraakinstellingen.")
            : active
              ? "De centrale heeft Focus nog niet bevestigd."
              : "Niet storen staat uit op je persoonlijke lijn.";
  return (
    <section
      aria-label="Focus op je persoonlijke lijn"
      className={styles.focusPanel}
    >
      <div>
        <strong>
          {active ? "Focus tot " + clock(line.focus) : "Focus uit"}
        </strong>
        <button
          type="button"
          className={active ? styles.stopFocus : styles.main}
          onClick={toggle}
          disabled={saving}
        >
          {saving
            ? active
              ? "Focus stoppen…"
              : "Focus starten…"
            : active
              ? "Focus stoppen"
              : "Focus starten · 45 min"}
        </button>
      </div>
      <p aria-live="polite">{status}</p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function MacGroup({
  name,
  blocks,
  act,
  busy,
}: {
  name: string;
  blocks: Block[];
  act: Act;
  busy: boolean;
}) {
  const [chosen, pick] = useState<Block[]>([]);
  const valid = chosen.every((c) =>
    blocks.some(
      (b) =>
        b.id === c.id &&
        b.end === c.end &&
        b.start === c.start &&
        b.work === c.work,
    ),
  );
  const total = chosen.reduce((n, b) => n + b.end - b.start, 0);
  return (
    <details className={styles.batch}>
      <summary>
        {blocks.length} Mac-metingen samen beoordelen · {name}
      </summary>
      <p>
        Kies wat bij deze taxatie hoort. De gemeten tijden blijven apart.
        Gesprekken en tussenliggende gaten blijven buiten je selectie.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => pick(blocks.slice(0, 60))}
      >
        {blocks.length > 60 ? "Eerste 60 selecteren" : "Alles selecteren"}
      </button>
      <button type="button" disabled={busy} onClick={() => pick([])}>
        Selectie wissen
      </button>
      {blocks.map((b) => (
        <label key={b.id}>
          <input
            type="checkbox"
            checked={chosen.some((c) => c.id === b.id)}
            disabled={busy}
            onChange={(e) =>
              pick(
                e.target.checked
                  ? [...chosen, b]
                  : chosen.filter((c) => c.id !== b.id),
              )
            }
          />
          {clock(b.start)} – {clock(b.end)} · {duration(b.end - b.start)} ·{" "}
          {b.work}
        </label>
      ))}
      {!valid && (
        <p role="alert">Metingen gewijzigd. Kies je selectie opnieuw.</p>
      )}
      <button
        type="button"
        className={styles.main}
        disabled={busy || !chosen.length || chosen.length > 60 || !valid}
        onClick={async () => {
          if (
            await act({
              action: "macGroup",
              project: blocks[0].project,
              selection: chosen.map(({ id, start, end, work }) => ({
                id,
                start,
                end,
                work,
              })),
            })
          )
            pick([]);
        }}
      >
        {chosen.length} opslaan als Taxatie · {duration(total)}
      </button>
    </details>
  );
}
function DossierKeuze({
  status,
  projects,
  busy,
  act,
  now,
}: {
  status: NonNullable<Day["macStatus"]>;
  projects: Day["projects"];
  busy: boolean;
  act: Act;
  now: number;
}) {
  const { desk, current, last } = status;
  const [search, find] = useState("");
  const [project, select] = useState("");
  const [work, choose] = useState("Taxatie");
  const [show, toggle] = useState(!desk?.project);
  const [bridge, setBridge] = useState("");
  useEffect(() => {
    function read() {
      setBridge(document.documentElement.dataset.dvDesk || "");
    }
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-dv-desk"],
    });
    read();
    return () => watch.disconnect();
  }, []);
  if (!current) return null;
  const enabled = now - Number(bridge) < 15000 && Number(bridge) <= now + 2000;
  const paused = desk?.mode === "pause";
  const name = projects.find((p) => p.id === desk?.project)?.name;
  const visible = projects.filter(
    (p) =>
      (!p.archived || !!search.trim()) &&
      p.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  function change(
    mode: "pin" | "auto" | "pause",
    id = "",
    kind = "",
    back = false,
  ) {
    return act({
      action: "desk",
      back,
      workStart: current!.start,
      revision: desk?.revision ?? 0,
      mode,
      project: id,
      work: kind,
    });
  }
  return (
    <>
      {desk?.project && (
        <p>
          <strong>
            {desk.work} · {name || "Gekozen dossier"}
          </strong>
        </p>
      )}
      <p role="status">
        {paused
          ? "Mac gepauzeerd. Alleen handmatig hervatten."
          : desk?.mode === "pin"
            ? !last || last.work === "Stop"
              ? "Wacht op Mac-activiteit."
              : now - last.at > 95000
                ? "Geen recente meting. Controleer Chrome en Kantoor."
                : "Telt mee in alle apps · laatste meting " + clock(last.at)
            : "Automatische voorstellen in Realworks en Kantoor. Bevestig ze om de tijd mee te tellen."}
      </p>
      <div>
        {paused ? (
          <button
            className={styles.main}
            disabled={busy || !enabled}
            onClick={() =>
              change(desk.project ? "pin" : "auto", desk.project, desk.work)
            }
          >
            Hervat Mac
          </button>
        ) : (
          <button disabled={busy} onClick={() => change("pause")}>
            Pauzeer Mac
          </button>
        )}
        {desk?.project && (
          <>
            {!paused &&
              desk.history?.slice(0, 1).map((h) => (
                <button
                  key={h.project}
                  disabled={busy || !enabled}
                  onClick={() => change("pin", h.project, h.work, true)}
                >
                  Terug naar{" "}
                  {projects.find((p) => p.id === h.project)?.name ||
                    "vorige opdracht"}{" "}
                  · {h.work}
                </button>
              ))}
            <button disabled={busy} onClick={() => toggle(!show)}>
              {show ? "Annuleer wissel" : "Wissel dossier"}
            </button>
            <button disabled={busy} onClick={() => change("auto")}>
              Terug naar voorstellen
            </button>
          </>
        )}
      </div>
      {enabled && show && (
        <div>
          <input
            aria-label="Zoek dossier"
            placeholder="Zoek adres of dossier"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              select("");
            }}
          />
          <select
            aria-label="Dossier voor alle apps"
            value={project}
            onChange={(e) => {
              select(e.target.value);
              const p = visible.find((p) => p.id === e.target.value);
              choose(p?.work || (p?.valuation ? "Taxatie" : "Overig"));
            }}
          >
            <option value="">
              {visible.length ? "Kies dossier" : "Geen dossier gevonden"}
            </option>
            {visible.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Werksoort voor alle apps"
            value={work}
            onChange={(e) => choose(e.target.value)}
          >
            {kinds
              .filter((k) => !["Pauze", "Telefoon"].includes(k))
              .map((k) => (
                <option key={k}>{k}</option>
              ))}
          </select>
          <button
            className={styles.main}
            disabled={busy || !project}
            onClick={() => change("pin", project, work)}
          >
            {paused ? "Start en hervat Mac" : "Start dossier"}
          </button>
        </div>
      )}
      <small>
        {enabled
          ? "Een gekozen dossier telt direct mee in alle apps. Vergrendeling of 3 minuten inactiviteit pauzeert de meting vanzelf. Houd Kantoor open in Chrome."
          : bridge === "off"
            ? "Zet ‘Werkblokken automatisch voorstellen’ aan in de Chrome-extensie."
            : "Voor een vast dossier heb je Mijn werkdag 1.3.0 of hoger in Chrome op de Mac nodig."}
        {current.desktop
          ? " Start op je iPhone neemt de werkdag over."
          : " De gps stop je op je iPhone via Route aan → Privépauze."}
      </small>
    </>
  );
}
function MacPanel({
  projects,
  status,
  busy,
  act,
  day,
}: {
  projects: Day["projects"];
  status: NonNullable<Day["macStatus"]>;
  busy: boolean;
  act: Act;
  day: string;
}) {
  const { current, last, latest } = status;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), current ? 1000 : 30000);
    return () => clearInterval(timer);
  }, [current]);
  const closed = now >= +amsterdamTime(day, 1260);
  const recent = last && now - last.at <= 6 * minute;
  return (
    <section aria-label="Tijdregistratie op de Mac" className={styles.macPanel}>
      <div className={styles.row}>
        <strong>
          {closed
            ? "Werkdag afgelopen"
            : current
              ? (current.desktop ? "Mac zonder gps" : "Gestart via iPhone") +
                " · sinds " +
                clock(current.start)
              : "Mac-registratie uit"}
        </strong>
        {!closed && (!current || current.desktop) && (
          <button
            className={styles.main}
            disabled={busy}
            onClick={() =>
              act({
                action: current ? "desktopStop" : "desktopStart",
                expected: latest,
              })
            }
          >
            {current ? "Stop op Mac" : "Start op Mac"}
          </button>
        )}
      </div>
      {closed ? (
        <p>Vanaf morgen kun je opnieuw starten.</p>
      ) : !current ? (
        <p>
          Start zonder gps. Houd Kantoor open in Chrome. De registratie stopt
          uiterlijk om 21.00 uur.
        </p>
      ) : (
        <>
          {current.desktop && (
            <small>
              Stop op Mac beëindigt ook tijdelijke Focus. Handmatig Niet storen
              en afspraken blijven gelden.
            </small>
          )}
          <DossierKeuze
            key={current.start + "-" + (status.desk?.revision ?? 0)}
            projects={projects}
            status={status}
            busy={busy}
            act={act}
            now={now}
          />
          {(!status.desk || status.desk.mode === "auto") && (
            <p>
              {!last
                ? "Wacht op de eerste meting."
                : last.work === "Stop"
                  ? "Meting gepauzeerd om " + clock(last.at)
                  : (recent ? "Laatste meting" : "Geen recente meting") +
                    " · " +
                    last.work +
                    " om " +
                    clock(last.at)}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export default function Werkdag() {
  const [date, setDate] = useState(() => dayOf(Date.now()));
  const [now, tick] = useState(() => Date.now());
  const [day, set] = useState<Day>();
  const [edit, open] = useState<Block>();
  const [error, msg] = useState("");
  const [review, check] = useState(false);
  const [busy, lock] = useState(false);
  const [group, groupBy] = useState<"work" | "project">("work");
  const load = useCallback(async () => {
    try {
      set(await request("?day=" + date));
    } catch {
      msg("Kan de werkdag nog niet ophalen. Controleer je sessie.");
    }
  }, [date]);
  useEffect(() => {
    const first = setTimeout(() => {
      request("", { action: "review", day: date })
        .then(set)
        .catch(() => void load());
    }, 0);
    const timer = setInterval(() => {
      tick(Date.now());
      if (!document.hidden) void load();
    }, 30000);
    const again = () =>
      request("", { action: "review", day: date })
        .then(set)
        .catch(() => void load());
    window.addEventListener("focus", again);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
      window.removeEventListener("focus", again);
    };
  }, [load, date]);
  async function act(data: Record<string, unknown>) {
    if (busy) return false;
    lock(true);
    msg("");
    try {
      const r = await request("", { ...data, day: date });
      if (data.action === "review") {
        set(r);
        check(true);
      } else await load();
      return true;
    } catch {
      if (data.action === "macGroup") {
        await load();
        msg("Controleer de actuele metingen en selecteer opnieuw.");
        return false;
      }
      if (
        data.action === "desk" ||
        data.action === "desktopStart" ||
        data.action === "desktopStop"
      ) {
        await load();
        msg(
          "Controleer de actuele status van de Mac-registratie. De werkdag kan intussen gewijzigd zijn.",
        );
        return false;
      }
      msg(
        "Opslaan mislukt. Controleer tijd, relatie en dossier en vernieuw de dag.",
      );
      return false;
    } finally {
      lock(false);
    }
  }
  async function push() {
    try {
      const { key } = await request("/balie");
      if (!key || !("serviceWorker" in navigator)) throw Error();
      const reg = await navigator.serviceWorker.register("/werkdag-push.js", {
        scope: "/werkdag/",
      });
      if (!reg.active) await new Promise((r) => setTimeout(r, 1500));
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
      await request("/balie", { subscription });
      msg("Dit apparaat is aangemeld voor balieberichten.");
    } catch {
      msg(
        "Geen pushverbinding. Open Kantoor via het beginscherm en controleer de meldingsrechten.",
      );
    }
  }
  if (!day || day.day !== date)
    return (
      <div>
        {error || "Werkdag laden…"} <button onClick={load}>Vernieuwen</button>
      </div>
    );
  const today = dayOf(now) === date;
  const report = dayInsight(day.blocks);
  const entries = allocate(day.blocks).sort((a, b) => a.start - b.start);
  const total = entries.reduce((s, b) => s + b.net, 0);
  const grouped = new Map<string, number>();
  entries.forEach((b) =>
    grouped.set(b[group], (grouped.get(b[group]) || 0) + b.net),
  );
  const points = day.tracks.flatMap((t) => t.points).sort((a, b) => a.t - b.t);
  const km =
    day.tracks.flatMap(journeys).reduce((s, t) => s + t.distance, 0) / 1000;
  const partial = day.calls.filter((c) => c.needsReview);
  const options = day.suggestions.filter(
    (b) => !b.call && (review || !b.later),
  );
  const groups = new Map<string, Block[]>();
  const valuations = new Set(
    day.projects.filter((p) => p.valuation).map((p) => p.id),
  );
  for (const b of options) {
    if (
      !b.id.startsWith("mac-") ||
      b.later ||
      !valuations.has(b.project) ||
      !["Overig", "Taxatie", "Nawerk", "Administratie"].includes(b.work)
    )
      continue;
    const list = groups.get(b.project) ?? [];
    list.push(b);
    groups.set(b.project, list);
  }
  const max = today ? now : +amsterdamTime(date, 1439);
  const newItem = () =>
    open({
      id: crypto.randomUUID(),
      work: "Taxatie",
      project: "",
      start: Math.max(+amsterdamTime(date, 0), max - 30 * minute),
      end: max,
    });
  return (
    <div className={styles.wrap}>
      <header>
        <div>
          <small>DE VREE · PERSOONLIJK</small>
          <h1>Mijn werkdag</h1>
        </div>
        <input
          aria-label="Datum"
          type="date"
          value={date}
          max={dayOf(now)}
          onChange={(e) => {
            if (e.target.value) {
              open(undefined);
              check(false);
              setDate(e.target.value);
            }
          }}
        />
      </header>
      {today && day.macStatus && (
        <MacPanel
          key={day.day}
          projects={day.projects}
          status={day.macStatus}
          busy={busy}
          act={act}
          day={date}
        />
      )}
      {today && <FocusPanel key={day.day} day={day} />}
      {error && <p role="status">{error}</p>}
      {day.alerts
        .filter((a) => !a.seen)
        .map((a) => (
          <section key={a.id}>
            <strong>{a.message}</strong>{" "}
            <button onClick={() => act({ action: "seen", id: a.id })}>
              Gezien
            </button>
          </section>
        ))}
      <div className={styles.metrics}>
        <article>
          <small>Bevestigd</small>
          <b>{duration(total)}</b>
        </article>
        <article>
          <small>Te beoordelen</small>
          <b>
            {day.suggestions.filter((b) => !b.call).length + partial.length}
          </b>
        </article>
        <article>
          <small>Geschatte ritten</small>
          <b>{km.toFixed(1)} km</b>
        </article>
      </div>
      <div>
        <section>
          <h2>Dagoverzicht</h2>
          <p>
            Langste aaneengesloten werkblok zonder gesprek{" "}
            <strong>{duration(report.longest)}</strong> · {day.changes ?? 0}{" "}
            dossierwissels op de Mac · {report.calls}{" "}
            {report.calls === 1 ? "gesprek" : "gesprekken"}, waarvan{" "}
            {report.interruptions} tijdens werk aan een ander dossier.
          </p>
          {[...report.projects]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([id, t]) => (
              <div key={id} className={styles.row}>
                <strong>{projectName(day, id)}</strong>
                <span>{duration(t)}</span>
              </div>
            ))}
          <small>
            Alleen bevestigde en gemeten tijd. Open punten zijn inclusief
            uitgestelde voorstellen.
          </small>
        </section>
        <button className={styles.main} onClick={newItem}>
          + Werkblok
        </button>
        <button
          disabled={busy}
          onClick={() => act({ action: "review", daily: true })}
        >
          Dagcontrole · relaties opnieuw zoeken
        </button>
      </div>
      {edit && (
        <Editor
          key={edit.id}
          day={day}
          block={edit}
          act={act}
          close={() => open(undefined)}
        />
      )}
      {today && (
        <section>
          <strong>Niet storen bij afspraken</strong>
          <p>Deze instelling werkt los van je focusblok.</p>
          <label>
            <input
              type="checkbox"
              checked={day.automatic}
              onChange={(e) => act({ action: "auto", on: e.target.checked })}
            />{" "}
            Vandaag automatisch bij externe afspraken
          </label>
          {day.visits
            .filter((a) => a.external)
            .map((a) => (
              <div key={a.id}>
                <span>
                  {clock(a.start)} · {a.address} ·{" "}
                  {a.pin ? "gps + agenda" : "agenda"}
                </span>
                <button
                  onClick={() =>
                    act({ action: "visit", id: a.id, skip: !a.skip })
                  }
                >
                  {a.skip ? "Rust herstellen" : "Bereikbaar blijven"}
                </button>
                {points.length > 0 &&
                  Math.abs(now - points.at(-1)!.t) < 5 * minute && (
                    <button
                      onClick={() =>
                        act({
                          action: "visit",
                          id: a.id,
                          skip: a.skip,
                          pin: points.at(-1),
                        })
                      }
                    >
                      Ik ben op dit adres
                    </button>
                  )}
              </div>
            ))}
        </section>
      )}
      <section>
        <h2>Tijdlijn</h2>
        {!entries.length && (
          <p>Bevestig een voorstel of voeg een werkblok toe.</p>
        )}
        {entries.map((b) => (
          <div className={styles.row} key={b.id}>
            <span>
              {clock(b.start)} – {clock(b.end)}
            </span>
            <strong>
              {b.work} · {projectName(day, b.project)}
            </strong>
            <span>
              {duration(b.net)}
              {b.net !== b.elapsed ? " van " + duration(b.elapsed) : ""}
            </span>
            {!b.call && <button onClick={() => open(b)}>Wijzig</button>}
            {b.call &&
              day.calls
                .filter(
                  (c) =>
                    c.id === b.call &&
                    (c.timeProject || (c.context && c.context !== c.project)),
                )
                .map((c) => (
                  <div key={c.id}>
                    <small>
                      Telefonie blijft op {projectName(day, c.project)}.
                    </small>
                    <button
                      disabled={busy}
                      onClick={() =>
                        act({
                          action: "callTime",
                          id: c.id,
                          project: c.timeProject ? "" : c.context,
                        })
                      }
                    >
                      {c.timeProject
                        ? "Herstel tijd volgens Telefonie"
                        : "Alleen tijd bij " + projectName(day, c.context!)}
                    </button>
                  </div>
                ))}
          </div>
        ))}
      </section>
      <Inzicht key={date} day={day} />
      <section>
        <h2>Verdeling</h2>
        <button aria-pressed={group === "work"} onClick={() => groupBy("work")}>
          Werksoort
        </button>
        <button
          aria-pressed={group === "project"}
          onClick={() => groupBy("project")}
        >
          Dossier
        </button>
        {[...grouped]
          .sort((a, b) => b[1] - a[1])
          .map(([key, val]) => (
            <div className={styles.row} key={key}>
              <strong>{group === "work" ? key : projectName(day, key)}</strong>
              <progress value={val} max={total || 1} />
              <span>{duration(val)}</span>
            </div>
          ))}
      </section>
      <section>
        <h2>Gesprekken · {partial.length} open</h2>
        {day.calls
          .filter((c) => review || (c.needsReview && !c.later))
          .map((c) => (
            <CallEditor
              key={c.id + String(c.checked) + c.project + c.contact}
              call={c}
              act={act}
              day={day}
            />
          ))}
        {partial.some((c) => c.later) && !review && (
          <p>Uitgestelde vragen staan bij Dagcontrole.</p>
        )}
      </section>
      <section>
        <h2>Voorstellen</h2>
        <p>
          Alleen bevestigde tijd telt mee. Ontbrekende metingen blijven open.
        </p>
        {!review && day.suggestions.some((b) => b.later) && (
          <p>Uitgestelde werkblokken staan bij Dagcontrole.</p>
        )}
        {Array.from(groups).map(
          ([id, list]) =>
            list.length > 1 && (
              <MacGroup
                key={date + id}
                name={projectName(day, id)}
                blocks={list}
                act={act}
                busy={busy}
              />
            ),
        )}
        {options.map((b) => (
          <div className={styles.row} key={b.id}>
            <span>
              {clock(b.start)} – {clock(b.end)} · {duration(b.end - b.start)}
            </span>
            <strong>
              {b.source} · {b.work} · {projectName(day, b.project)}
            </strong>
            <button
              onClick={() => {
                open(b);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              Controleren
            </button>
            {!b.later && (
              <button onClick={() => act({ action: "later", id: b.id })}>
                Later
              </button>
            )}
            <button onClick={() => act({ action: "hide", id: b.id })}>
              Afwijzen
            </button>
          </div>
        ))}
      </section>
      <section>
        <h2>Werkroute · {points.length} gps-punten</h2>
        <Route tracks={day.tracks} />
        {day.tracks.map((t) => (
          <details key={t.id}>
            <summary>
              {clock(t.start)} –{" "}
              {t.end
                ? clock(t.end)
                : now >= t.limit
                  ? "21:00"
                  : "geen stop ontvangen"}{" "}
              · {t.points.length} punten
            </summary>
            <div className={styles.scroll}>
              {t.points.map((p) => (
                <p key={p.t}>
                  {clock(p.t)} · {p.lat.toFixed(5)}, {p.lon.toFixed(5)} · ±{" "}
                  {Math.round(p.accuracy)} m
                </p>
              ))}
            </div>
          </details>
        ))}
        <button onClick={push}>Balieberichten op dit apparaat ontvangen</button>
      </section>
    </div>
  );
}

const euro = (amount: number) =>
  amount.toLocaleString("nl-NL", { style: "currency", currency: "EUR" });
function Rekenregel({
  row,
  day,
}: {
  row: ReturnType<typeof revenue>[number];
  day: Day;
}) {
  const [ready, confirm] = useState(false);
  const [cost, setCost] = useState(""),
    [rate, setRate] = useState("");
  const hours = row.ms / 3600000;
  const clean = (v: string) =>
    /^\d+([.,]\d{1,2})?$/.test(v) ? Number(v.replace(",", ".")) : NaN;
  const costs = clean(cost) + hours * clean(rate);
  const internal = day.projects.find((p) => p.id === row.id)?.internal;
  return (
    <article>
      <strong>{projectName(day, row.id)}</strong> ·{" "}
      {hours ? duration(row.ms) : "Geen uren geregistreerd"} ·{" "}
      {internal
        ? "Intern"
        : row.amount === null
          ? "Omzet onbekend"
          : euro(row.amount / 100) + " excl. btw (" + row.count + " facturen)"}
      {!!row.excluded && (
        <p>
          {row.excluded} facturen buiten beschouwing. Controleer status,
          koppeling en synchronisatie.
        </p>
      )}
      {row.amount !== null && hours > 0 && !row.excluded && !internal && (
        <div>
          <label>
            <input
              type="checkbox"
              checked={ready}
              onChange={(e) => confirm(e.target.checked)}
            />{" "}
            Uren en facturen voor dit dossier zijn compleet
          </label>
          {ready && (
            <>
              <p>
                <strong>{euro(row.amount / 100 / hours)} per eigen uur</strong>
              </p>
              <label>
                Overige kosten (€ excl. btw){" "}
                <input
                  inputMode="decimal"
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                />
              </label>
              <label>
                Eigen kostprijs per uur (€){" "}
                <input
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </label>
              <p>
                {Number.isFinite(costs)
                  ? "Indicatief resultaat na ingevulde kosten " +
                    euro(row.amount / 100 - costs)
                  : "Vul beide bedragen in om een indicatie te berekenen. Deze invoer blijft alleen in dit scherm."}
              </p>
            </>
          )}
        </div>
      )}
    </article>
  );
}
function Inzicht({ day }: { day: Day }) {
  const [data, set] = useState<{
    from: string;
    today: string;
    rows: ReturnType<typeof revenue>;
  }>();
  const [state, status] = useState("");
  async function read() {
    set(undefined);
    status("Bezig…");
    try {
      set(await request("/inzicht"));
      status("");
    } catch {
      status("Ophalen mislukt. Probeer opnieuw.");
    }
  }
  return (
    <section>
      <details
        onToggle={(e) => {
          if (e.currentTarget.open && !data && !state) void read();
        }}
      >
        <summary>Uren en omzet per dossier · alle werkdagen</summary>
        <p>
          Momentopname van jouw nettotijd en gekoppelde openstaande en betaalde
          facturen over het hele dossier. Kosten en uren van collega’s
          ontbreken. Controleer de volledigheid per dossier.
        </p>
        <button disabled={state === "Bezig…"} onClick={read}>
          Vernieuwen
        </button>{" "}
        {state}
        {data && (
          <>
            <p>
              Werkdagen van {data.from} t/m {data.today}
            </p>
            {!data.rows.length && <p>Nog geen uren of facturen gekoppeld.</p>}
            {data.rows.map((row) => (
              <Rekenregel key={JSON.stringify(row)} row={row} day={day} />
            ))}
          </>
        )}
      </details>
    </section>
  );
}
