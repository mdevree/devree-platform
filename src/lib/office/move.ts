import type { MoveCase, MoveSource, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { prisma } from "../prisma";
import { newsletterMautic } from "../mautic";
import { Hold, serviceContext } from "../profile/serviceContext";
import {
  approvedVersion,
  command,
  DAY,
  digest,
  dueDate,
  emailDigest,
  fingerprint,
  noticeId,
  noticeText,
  validCopy,
  validText,
} from "./moveRules";
import { localDay } from "./time";
import type { Db } from "./audit";
import { Stale } from "./work";

type Input = Record<string, unknown>;
type Patch = Partial<
  Pick<
    MoveCase,
    | "state"
    | "due"
    | "subject"
    | "body"
    | "feedback"
    | "reason"
    | "until"
    | "contextHash"
    | "notBefore"
  >
>;
const clean = {
  subject: null,
  body: null,
  feedback: null,
  contextHash: null,
  until: null,
};
const pending = ["wachten", "schrijven", "controle", "nakijken"];
const norm = (s: string | null) => s?.trim().toLowerCase().replace(/\s+/g, " ");
const office = "info@devreemakelaardij.nl";
async function audit(tx: Db, c: MoveCase, actor: string, action: string) {
  const { id, version, ...snapshot } = c;
  await tx.moveChange.create({
    data: {
      caseId: id,
      version,
      actor,
      action,
      snapshot: JSON.parse(JSON.stringify({ ...snapshot, notice: undefined })),
    },
  });
}
async function revise(
  tx: Db,
  c: MoveCase,
  actor: string,
  action: string,
  patch: Patch,
) {
  const touched = await tx.moveCase.updateMany({
    where: { id: c.id, version: c.version, state: c.state },
    data: { ...patch, notice: null, version: { increment: 1 } },
  });
  if (touched.count !== 1) throw new Stale();
  const next = await tx.moveCase.findUniqueOrThrow({ where: { id: c.id } });
  await audit(tx, next, actor, action);
  return next;
}
function change(c: MoveCase, actor: string, action: string, patch: Patch) {
  return prisma.$transaction((tx) => revise(tx, c, actor, action, patch));
}
async function link(
  src: Pick<
    MoveSource,
    "sourceKey" | "emailHash" | "address" | "city" | "received"
  >,
) {
  const rows = await prisma.realworksSearcher.findMany({
    where: { reference: src.sourceKey.split("-")[0] },
    take: 2,
  });
  const z = rows[0];
  if (
    rows.length !== 1 ||
    !z.mauticContactId ||
    z.status !== "LOPEND" ||
    z.type !== "BUYING" ||
    !z.clientEmail ||
    emailDigest(z.clientEmail) !== src.emailHash
  )
    throw new Hold("Controleer de actuele zoekopdracht en de relatie.");
  const matches = await prisma.realworksSearchResult.findMany({
    where: {
      searcherId: z.searcherId,
      objectAddress: src.address,
      objectCity: src.city,
      dateSent: { not: null, lte: new Date(+src.received + 60000) },
    },
    select: {
      exchangeObjectId: true,
      objectAddress: true,
      objectCity: true,
      dateSent: true,
    },
    take: 2,
  });
  if (
    matches.length !== 1 ||
    !matches[0].exchangeObjectId ||
    norm(matches[0].objectAddress) !== norm(src.address) ||
    norm(matches[0].objectCity) !== norm(src.city)
  )
    throw new Hold("Controleer de woning bij de zoekopdracht.");
  return {
    contactId: z.mauticContactId,
    objectId: matches[0].exchangeObjectId,
    systemId: z.relationSystemId,
    synced: z.lastSyncedAt,
  };
}
export async function ingest(d: Input) {
  const { sourceKey, address, city, email, moments } = d;
  const received = new Date(String(d.received));
  if (
    !validText(sourceKey, 60) ||
    !/^Z\d{3,16}-\d{3,20}$/.test(sourceKey) ||
    !validText(address, 140) ||
    !validText(city, 90) ||
    !validText(email, 254) ||
    !Array.isArray(moments) ||
    moments.some((x) => typeof x !== "string") ||
    !Number.isFinite(+received) ||
    +received > Date.now() + 60000
  )
    throw new Stale();
  const emailHash = emailDigest(email),
    fp = fingerprint(sourceKey, address, city, emailHash, moments);
  const stored = await prisma.moveSource.findUnique({
    where: { fingerprint: fp },
  });
  const orphan = stored
    ? await prisma.moveCase.findFirst({
        where: { id: stored.caseId, contactId: null, state: "nakijken" },
      })
    : null;
  if (stored && !orphan) return "bekend";
  const data = {
    sourceKey,
    address,
    city,
    emailHash,
    received,
    moments,
    fingerprint: fp,
  };
  const date = dueDate(moments);
  let contactId: number | null = null,
    problem = "";
  try {
    contactId = (await link(data)).contactId;
  } catch (e) {
    if (!(e instanceof Hold)) throw e;
    problem = e.message;
  }
  if (!date)
    problem =
      "Geen betrouwbaar laatste voorkeursmoment. Controleer de aanvraag.";
  if (orphan && !contactId) return "nakijken";
  const due = date || received;
  return prisma.$transaction(async (tx) => {
    const collision = await tx.moveSource.findFirst({
      where: { sourceKey, NOT: { fingerprint: fp } },
    });
    if (
      collision &&
      (collision.emailHash !== emailHash ||
        collision.address !== address ||
        collision.city !== city)
    )
      problem = "Tegenstrijdige kopieën. Controleer de koppeling.";
    const current = contactId
      ? await tx.moveCase.findUnique({ where: { contactId } })
      : null;
    if (
      collision &&
      problem &&
      collision.caseId !== current?.id &&
      collision.caseId !== orphan?.id
    ) {
      const prior = await tx.moveCase.findUnique({
        where: { id: collision.caseId },
      });
      if (prior && pending.includes(prior.state))
        await revise(tx, prior, "Move", "conflict", {
          state: "nakijken",
          reason: problem,
          until: null,
        });
    }
    if (current && ["verzenden", "onzeker"].includes(current.state)) {
      if (orphan) return "nakijken";
      const id = randomUUID();
      const blocked = await tx.moveCase.create({
        data: {
          id,
          state: "nakijken",
          due,
          reason: "Controleer eerst de eerdere verzending.",
        },
      });
      await audit(tx, blocked, "Move", "geparkeerd");
      await tx.moveSource.create({ data: { ...data, due, caseId: id } });
      return "nakijken";
    }
    const reason =
      problem ||
      "Kopie van een aanvraag. Afspraak en bezoek zijn nog onbekend.";
    const state = problem ? "nakijken" : "wachten";
    const id = current?.id || randomUUID();
    if (current) {
      const open = pending.includes(current.state);
      const nextDue = Math.max(
        Number(current.notBefore),
        open ? Math.min(+current.due, +due) : +due,
      );
      await revise(tx, current, "Move", "ontvangen", {
        ...clean,
        state: current.state === "nakijken" ? "nakijken" : state,
        reason: current.state === "nakijken" ? current.reason : reason,
        due: new Date(nextDue),
      });
    } else {
      const row = await tx.moveCase.create({
        data: { id, contactId, state, due, reason },
      });
      await audit(tx, row, "Move", "ontvangen");
    }
    if (orphan) {
      await revise(tx, orphan, "Move", "gekoppeld", {
        state: "gekoppeld",
        reason: "Toegevoegd aan het juiste dossier.",
      });
      await tx.moveSource.update({
        where: { fingerprint: fp },
        data: { caseId: id, createdAt: new Date() },
      });
    } else await tx.moveSource.create({ data: { ...data, due, caseId: id } });
    return state;
  });
}

async function sources(c: MoveCase) {
  const closed = await prisma.moveChange.findFirst({
    where: { caseId: c.id, action: { in: ["verzonden", "overslaan"] } },
    orderBy: { version: "desc" },
  });
  return prisma.moveSource.findMany({
    where: {
      caseId: c.id,
      ...(closed ? { createdAt: { gt: closed.createdAt } } : {}),
    },
    orderBy: [{ received: "desc" }, { fingerprint: "asc" }],
  });
}
async function context(c: MoveCase, now = new Date(), inspect = false) {
  if (c.notBefore && c.notBefore > now) throw new Hold("Wachttijd nog actief.");
  if (!c.contactId)
    throw new Hold("Geen eenduidige koppeling. Controleer Realworks.");
  const rows = await sources(c);
  const all = rows.filter(
    (r, i) => rows.findIndex((x) => x.sourceKey === r.sourceKey) === i,
  );
  if (
    !all.length ||
    all.some(
      (r) =>
        !dueDate(r.moments as string[]) ||
        r.emailHash !== all[0].emailHash ||
        (!inspect && r.due > now),
    )
  )
    throw new Hold(
      "Controleer de voorkeursmomenten en ontvanger van de gebundelde aanvragen.",
    );
  if (+now - Number(all[0].due) > 21 * DAY)
    throw new Hold("De aanvraag is te oud voor een actuele opvolgmail.");
  const items = [];
  for (const src of all) {
    const other = await prisma.moveSource.findFirst({
      where: {
        sourceKey: src.sourceKey,
        OR: [
          { emailHash: { not: src.emailHash } },
          { address: { not: src.address } },
          { city: { not: src.city } },
        ],
      },
    });
    if (other)
      throw new Hold("Tegenstrijdige kopieën. Controleer de aanvraag.");
    const ref = await link(src);
    if (ref.contactId !== c.contactId || +now - Number(ref.synced) > 10 * DAY)
      throw new Hold("Controleer de koppeling of ververs de zoekopdracht.");
    const mutations = await prisma.realworksObjectMutation.findMany({
      where: { exchangeObjectId: ref.objectId },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: 5,
      select: {
        mutationDate: true,
        sourceDate: true,
        mutationType: true,
        street: true,
        houseNumber: true,
        city: true,
      },
    });
    items.push({
      woning: src.address,
      plaats: src.city,
      aanvraag: localDay(src.received),
      voorkeuren: src.moments,
      systemId: ref.systemId,
      signalen: mutations
        .filter(
          (m) =>
            norm([m.street, m.houseNumber].join(" ")) === norm(src.address) &&
            norm(m.city) === norm(src.city),
        )
        .map((m) => ({
          soort: m.mutationType,
          datum: m.mutationDate || m.sourceDate,
        })),
    });
  }
  const profile = await serviceContext(
    c.contactId,
    all[0].emailHash,
    items.map((r) => r.woning),
    now,
  );
  if (
    items.some(
      (x) =>
        x.systemId &&
        profile.systemId &&
        x.systemId !== profile.systemId &&
        profile.code !== profile.systemId,
    )
  )
    throw new Hold("De relaties in Mautic en Realworks verschillen.");
  const history = await prisma.moveChange.findMany({
    where: { caseId: c.id, action: "verzonden" },
    orderBy: { version: "desc" },
    take: 4,
  });
  const previous = history.map((r) => ({
    datum: r.createdAt,
    body: (r.snapshot as Prisma.JsonObject).body,
  }));
  const info = {
    vandaag: localDay(now),
    aanvragen: items.map((r) => ({
      woning: r.woning,
      plaats: r.plaats,
      aanvraag: r.aanvraag,
      voorkeuren: r.voorkeuren,
      signalen: r.signalen,
    })),
    ...profile.facts,
    vorigeMails: previous,
    paginas: profile.pages.filter(
      (p) => !JSON.stringify(previous).includes(p.url),
    ),
  };
  return {
    hash: digest([profile.hash, items, previous]),
    info,
    urls: info.paginas.map((p) => p.url),
    recipient: profile.recipient,
    name: profile.name,
  };
}
async function hold(c: MoveCase, e: unknown) {
  const reason =
    e instanceof Hold
      ? e.message
      : "Gegevens tijdelijk niet volledig beschikbaar. Controleer de bronnen en probeer opnieuw.";
  await change(c, "Kantoor", "controle", {
    state: "nakijken",
    reason,
    until: null,
  });
}
export async function claim() {
  const now = new Date();
  const expired = await prisma.moveCase.findFirst({
    where: { state: "controle", until: { lte: now } },
  });
  if (expired)
    await hold(
      expired,
      new Hold(
        "Concept verlopen. Controleer of een nieuw concept wenselijk is.",
      ),
    );
  const c = await prisma.moveCase.findFirst({
    where: { state: { in: ["wachten", "schrijven"] }, due: { lte: now } },
    orderBy: { due: "asc" },
  });
  if (!c) return null;
  const rows = await sources(c);
  const last = Math.max(...rows.map((r) => +r.due));
  if (last > +now) {
    const long = last - Math.min(...rows.map((r) => +r.due)) > 7 * DAY;
    await change(c, "Kantoor", "bundelen", {
      state: long ? "nakijken" : "wachten",
      due: new Date(last),
      reason: long
        ? "Controleer de spreiding van de aanvragen."
        : "Eén reactie na het laatste voorkeursmoment.",
    });
    return null;
  }
  try {
    const attempts = await prisma.moveChange.count({
      where: {
        caseId: c.id,
        action: "schrijfopdracht",
        createdAt: { gte: new Date(+now - 3600000) },
      },
    });
    if (attempts >= 3 && c.state === "schrijven")
      throw new Hold(
        "Schrijven is drie keer niet afgerond. Controleer Umbrel.",
      );
    const x = await context(c, now);
    const next = await change(c, "Umbrel", "schrijfopdracht", {
      state: "schrijven",
      due: new Date(Date.now() + 15 * 60000),
      contextHash: x.hash,
    });
    return {
      id: c.id,
      version: next.version,
      info: x.info,
      feedback: c.feedback,
      vorigeVersie: c.body,
    };
  } catch (e) {
    if (e instanceof Stale) throw e;
    await hold(c, e);
    return null;
  }
}
export async function draft(c: MoveCase, data: Input, actor: string) {
  const remote = actor === "Umbrel";
  if (remote ? c.state !== "schrijven" : c.state !== "controle")
    throw new Stale();
  const { subject, body, reason } = data;
  if (!validText(reason, 700)) throw new Stale();
  if (remote && data.decision === "nakijken") {
    await change(c, actor, "nakijken", { ...clean, state: "nakijken", reason });
    return;
  }
  const x = await context(c);
  if (c.contextHash !== x.hash) {
    await hold(c, new Hold("Dossier gewijzigd. Vraag een nieuwe versie aan."));
    return;
  }
  if (
    (remote && data.decision !== "concept") ||
    typeof body !== "string" ||
    typeof subject !== "string" ||
    !validCopy(subject, body, x.urls)
  ) {
    if (!remote) throw new Stale();
    await hold(
      c,
      new Hold(
        "Het concept bevatte een ongeldige tekst of een onbekende link. Controleer de aanvraag.",
      ),
    );
    return;
  }
  await change(c, actor, "concept", {
    state: "controle",
    reason,
    subject,
    body,
    until: new Date(Date.now() + 2 * DAY),
  });
}

export async function versioned(d: Input) {
  if (typeof d.id !== "string" || !Number.isInteger(d.version))
    throw new Stale();
  const c = await prisma.moveCase.findUnique({ where: { id: d.id } });
  if (!c || c.version !== d.version) throw new Stale();
  return c;
}
async function checkTemplate() {
  const { email: t } = await newsletterMautic<{
    email: Record<string, unknown>;
  }>("/api/emails/20");
  if (
    !t ||
    t.id !== 20 ||
    t.name !== "Move bezichtiging · individuele opvolging v1" ||
    t.revision !== 1 ||
    t.sendToDnc !== false ||
    t.useOwnerAsMailer !== false ||
    t.fromAddress !== office ||
    t.replyToAddress !== office ||
    t.bccAddress ||
    t.emailType !== "template" ||
    t.publicPreview !== false ||
    t.subject !== "{dvonderwerp}" ||
    t.plainText !== "{dvplat}" ||
    t.customHtml !==
      '<!DOCTYPE html><html lang="nl"><body><div style="font:16px/1.55 Arial,sans-serif;color:#233b36">{dvtekst}</div>{tracking_pixel}</body></html>' ||
    [t.headers, t.assetAttachments, t.variantChildren, t.lists].some(
      (x) => !Array.isArray(x) || x.length,
    )
  )
    throw new Hold("Mautic-sjabloon 20 is gewijzigd. Laat het controleren.");
}
const smtp = nodemailer.createTransport({
  host: "127.0.0.1",
  port: 25,
  ignoreTLS: true,
  connectionTimeout: 5000,
  socketTimeout: 15000,
});
async function internal(subject: string, text: string, notice?: string) {
  const sent = await smtp.sendMail({
    from: office,
    to: office,
    replyTo: office,
    subject,
    text,
    ...(notice
      ? { messageId: "<move-" + notice + "@devreemakelaardij.nl>" }
      : {}),
    headers: {
      "Auto-Submitted": "auto-generated",
      "X-Auto-Response-Suppress": "All",
    },
  });
  if (!sent.accepted?.length) throw new Error();
}
async function deliver(c: MoveCase, actor: string) {
  if (
    !c.subject ||
    !c.body ||
    !c.contactId ||
    c.state !== "controle" ||
    !c.until ||
    c.until <= new Date()
  )
    throw new Stale();
  let x;
  try {
    await checkTemplate();
    x = await context(c);
    if (
      !approvedVersion(c, c.version, x.hash, new Date()) ||
      !validCopy(c.subject, c.body, x.urls)
    )
      throw new Hold(
        "De informatie is gewijzigd. Vraag een nieuwe versie aan.",
      );
  } catch (e) {
    await hold(c, e);
    return "geblokkeerd";
  }
  // The durable claim commits before the only outbound attempt, including on a timeout.
  const locked = await change(c, actor, "akkoord", {
    state: "verzenden",
    until: null,
  });
  const tokens = {
    dvonderwerp: c.subject,
    dvtekst: c.body.replace(/&/g, "&amp;").replace(/\n/g, "<br>"),
    dvplat: c.body,
  };
  let ok = false;
  try {
    const result = await newsletterMautic<{ success: boolean }>(
      "/api/emails/20/contact/" + c.contactId + "/send",
      { method: "POST", body: JSON.stringify({ tokens }) },
    );
    ok = result.success === true;
  } catch {}
  if (!ok) {
    await change(locked, "Mautic", "onzeker", {
      state: "onzeker",
      reason:
        "Geen zekere bevestiging. Controleer Mautic vóór verdere actie. Geen automatische herhaling.",
    });
    return "onzeker";
  }
  const done = await change(locked, "Mautic", "verzonden", {
    state: "verzonden",
    notBefore: new Date(Date.now() + 14 * DAY),
    reason:
      "Mautic heeft de individuele opdracht bevestigd. Controleer ontvangst en Realworks apart.",
  });
  try {
    await internal(
      "Kantoorkopie Move · " + c.subject,
      "Mautic heeft de verzending aan " +
        x.recipient +
        " bevestigd.\n\n" +
        c.body,
    );
  } catch {
    await change(done, "Kantoor", "kopie mislukt", {
      reason:
        "Mautic bevestigde de opdracht. De kantoorkopie is niet bevestigd.",
    });
  }
  return "verzonden";
}
export async function act(c: MoveCase, d: Input, actor: string) {
  if (!pending.includes(c.state)) throw new Stale();
  const a = d.action;
  if (a === "send") return deliver(c, actor);
  if (a === "edit") {
    await draft(c, d, actor);
    return "bewaard";
  }
  if (a === "skip") {
    await change(c, actor, "overslaan", {
      state: "gesloten",
      until: null,
      reason: "Overgeslagen door kantoor.",
    });
    return "gesloten";
  }
  if (!c.contactId || !["rewrite", "wait", "refresh"].includes(String(a)))
    throw new Stale();
  const feedback = a === "rewrite" ? String(d.feedback ?? "").trim() : null;
  if (a === "rewrite" && (!feedback || feedback.length > 1500))
    throw new Stale();
  const rows = await sources(c);
  const notBefore = new Date(
    Math.max(Number(c.notBefore), Date.now() + (a === "wait" ? 2 * DAY : 0)),
  );
  const earliest = Math.max(+notBefore, ...rows.map((r) => +r.due));
  await change(c, actor, String(a), {
    state: "wachten",
    notBefore,
    due: new Date(earliest),
    feedback,
    until: null,
    contextHash: null,
    reason:
      a === "wait"
        ? "Twee dagen uitgesteld."
        : "Een nieuwe beoordeling is aangevraagd.",
  });
  return "wachten";
}
export async function reply(d: Input) {
  if (
    typeof d.notice !== "string" ||
    !/^[a-f0-9]{48}$/.test(d.notice) ||
    typeof d.feedback !== "string" ||
    !d.feedback.trim() ||
    ![office, "melvin@devreemakelaardij.nl"].includes(String(d.who))
  )
    throw new Stale();
  const row = await prisma.moveCase.findFirst({
    where: { notice: d.notice, state: "controle" },
  });
  if (!row || !row.until || row.until <= new Date()) return "niet meer actueel";
  return act(
    row,
    { action: command(d.feedback), feedback: d.feedback },
    "Mail " + d.who,
  );
}
export async function notify() {
  const c = await prisma.moveCase.findFirst({
    where: { state: "controle", notice: null, until: { gt: new Date() } },
    orderBy: { updatedAt: "asc" },
  });
  if (!c) {
    const check = await prisma.moveCase.findFirst({
      where: { state: "nakijken", notice: null, due: { lte: new Date() } },
      orderBy: { updatedAt: "asc" },
    });
    if (!check) return "geen nieuwe beoordeling";
    if (
      (
        await prisma.moveCase.updateMany({
          where: {
            id: check.id,
            version: check.version,
            state: "nakijken",
            notice: null,
          },
          data: { notice: "controlepunt" },
        })
      ).count !== 1
    )
      return "gewijzigd";
    await internal(
      "Move · controle nodig · " + check.id.slice(0, 8),
      "Controleer deze aanvraag in Kantoor. Er is geen klantmail klaargezet.\n\n" +
        check.reason +
        "\n\nhttps://kantoor.devreemakelaardij.nl/opvolging/move#" +
        check.id,
    );
    return "controle gemeld";
  }
  let x;
  try {
    x = await context(c);
    if (
      !approvedVersion(c, c.version, x.hash, new Date()) ||
      !validCopy(c.subject, c.body, x.urls)
    )
      throw new Hold("Dossier is veranderd. Controleer en vernieuw.");
  } catch (e) {
    await hold(c, e);
    return "geblokkeerd";
  }
  const notice = noticeId();
  if (
    (
      await prisma.moveCase.updateMany({
        where: {
          id: c.id,
          version: c.version,
          state: "controle",
          notice: null,
        },
        data: { notice },
      })
    ).count !== 1
  )
    return "gewijzigd";
  try {
    await internal(
      "Ter controle · Move · " + c.id.slice(0, 8) + " · v" + c.version,
      noticeText(c, x.name + " <" + x.recipient + ">"),
      notice,
    );
  } catch {
    await hold(
      c,
      new Hold(
        "Bezorging van het interne concept onzeker. Controleer de inbox.",
      ),
    );
    return "onzeker";
  }
  return "intern aangeboden";
}
export async function list() {
  const rows = await prisma.moveCase.findMany({
    where: { state: { not: "gekoppeld" } },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true,
      contactId: true,
      version: true,
      reason: true,
      state: true,
      due: true,
      until: true,
      subject: true,
      body: true,
    },
  });
  return Promise.all(
    rows.map(async (c) => {
      const [events, changes, recipient] = await Promise.all([
        prisma.moveSource.findMany({
          where: { caseId: c.id },
          select: {
            address: true,
            city: true,
            sourceKey: true,
            moments: true,
            received: true,
          },
          orderBy: { received: "desc" },
          take: 12,
        }),
        prisma.moveChange.findMany({
          where: { caseId: c.id },
          orderBy: { version: "desc" },
          take: 20,
          select: { version: true, action: true, actor: true, createdAt: true },
        }),
        c.state === "controle" && c.contactId
          ? prisma.realworksSearcher.findFirst({
              where: {
                mauticContactId: c.contactId,
                reference: (
                  await prisma.moveSource.findFirst({
                    where: { caseId: c.id },
                    orderBy: { received: "desc" },
                  })
                )?.sourceKey.split("-")[0],
              },
              select: { clientName: true, clientEmail: true },
            })
          : null,
      ]);
      return { ...c, events, changes, recipient };
    }),
  );
}

export async function inspect() {
  await checkTemplate();
  const cases = await prisma.moveCase.findMany({
    where: { state: "wachten", contactId: { not: null } },
    take: 6,
  });
  return Promise.all(
    cases.map(async (c) => {
      try {
        const x = await context(c, new Date(), true);
        return {
          due: c.due,
          sources: x.info.aanvragen.length,
          agenda: x.info.agenda.length,
          mail: x.info.mail.length,
          context: true,
        };
      } catch (e) {
        return {
          due: c.due,
          context: false,
          reason: e instanceof Hold ? e.message : "broncontrole mislukt",
        };
      }
    }),
  );
}
