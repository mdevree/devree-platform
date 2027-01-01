import {purchaseChecks,bought,buyerReason} from "./buyer";
import {archivedMove,waitingMove,type Tab} from "./hub";
import { channels, periods, outcomes, windowFits } from "./channel";
import {
  original,
  viewingContext,
  otherViewing,
  updateOriginal,
  unchangedLinks,
} from "./viewingCase";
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
import { Stale } from "./work";

type Input = Record<string, unknown>;
import { audit, revise, change, clean, pending } from "./caseStore";
const norm = (s: string | null) => s?.trim().toLowerCase().replace(/\s+/g, " ");
const office = "info@devreemakelaardij.nl";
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
    if (current?.viewingDraftId) {
      // Preserve the actual WhatsApp draft and any staff feedback. Never reuse an earlier permission.
      await revise(tx, current, "Move", "ontvangen bij bezichtiging", {
        state: "nakijken",
        contextHash: null,
        until: null,
        due: new Date(Math.max(Date.now(), Number(current.notBefore))),
        reason:
          "Er is ook een Move-aanvraag. Controleer het bestaande WhatsApp-concept en vraag zo nodig een nieuwe beoordeling aan.",
      });
    } else if (current) {
      const open = pending.includes(current.state);
      const nextDue = Math.max(
        Number(current.notBefore),
        open ? Math.min(+current.due, +due) : +due,
      );
      await revise(tx, current, "Move", "ontvangen", {
        ...clean,
        channelAdvice: null,
        adviceReason: null,
        outcome: current.outcome === "Afmelding" ? "Afmelding" : null,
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
    where: {
      caseId: c.id,
      action: {
        in: [
          "verzonden",
          "overslaan",
          "Handmatig Bellen",
          "Handmatig E-mail",
          "Handmatig WhatsApp",
        ],
      },
    },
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
  if (c.outcome === "Afmelding")
    throw new Hold(
      "Deze klant heeft zich afgemeld. Controleer het contactprofiel.",
    );
  if (c.notBefore && c.notBefore > now) throw new Hold("Wachttijd nog actief.");
  if (!c.contactId)
    throw new Hold("Geen eenduidige koppeling. Controleer Realworks.");
  if (c.viewingDraftId) throw new Stale();
  if (await otherViewing(prisma, c.contactId))
    throw new Hold(
      "Er bestaat al een opvolging voor een eigen bezichtiging. Controleer die eerst.",
    );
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
    c,
    new Date(Math.min(...all.map((r) => +r.received))),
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
    advice: profile.advice,
    hash: digest([profile.hash, items, previous]),
    info,
    urls: info.paginas.map((p) => p.url),
    recipient: profile.recipient,
    name: profile.name,
  };
}
// Skip just the current Move round. Never dismiss a staff edit, a pending
// WhatsApp, a service task or an ambiguous delivery. Keep its version history.
async function quiet(c:MoveCase, reason:string) {
  if (c.viewingDraftId || c.feedback || c.body || !c.contactId ||
      !["wachten","schrijven","nakijken"].includes(c.state) || c.outcome==="Afmelding")
    return false;
  await change(c,"Kantoor","overslaan",{...clean,state:"gesloten",reason,channelAdvice:null,adviceReason:null});
  return true;
}
async function hold(c: MoveCase, e: unknown) {
  const reason =
    e instanceof Hold
      ? e.message
      : "Gegevens tijdelijk niet volledig beschikbaar. Controleer de bronnen en probeer opnieuw.";
  if(e instanceof Hold && e.message===buyerReason && await quiet(c,buyerReason)) return;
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
  const rows = c.viewingDraftId ? [] : await sources(c);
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
    if(c.contactId && !c.viewingDraftId) {
      const block=(await purchaseChecks([c.contactId],now)).get(c.contactId);
      if(block)throw new Hold(block);
    }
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
    const x = c.viewingDraftId
      ? await viewingContext(c)
      : await context(c, now);
    if (x.advice.channelAdvice !== (c.viewingDraftId ? "WhatsApp" : "E-mail")) {
      await change(c, "Kantoor", "kanaal controleren", {
        ...x.advice,
        state: "nakijken",
        until: null,
        reason:
          "Controleer het voorgestelde kanaal en de contactafspraak. Handel zo nodig persoonlijk af.",
      });
      return null;
    }
    const next = await change(c, "Umbrel", "schrijfopdracht", {
      ...x.advice,
      state: "schrijven",
      due: new Date(Date.now() + 15 * 60000),
      contextHash: x.hash,
    });
    return {
      id: c.id,
      version: next.version,
      info: x.info,
      feedback: c.feedback,
      vorigeVersie: "d" in x ? x.d.body : c.body,
    };
  } catch (e) {
    if (e instanceof Stale) {
      const live = await prisma.moveCase.findUnique({ where: { id: c.id } });
      if (live?.version === c.version)
        await hold(
          c,
          new Hold(
            "Het gekoppelde concept wijkt af. Controleer het oorspronkelijke dossier.",
          ),
        );
      return null;
    }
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
  if(remote && !c.viewingDraftId && data.decision==="geen_aanleiding"){
    if(subject!=="" || body!=="")throw new Stale();
    const x=await context(c);
    if(c.contextHash!==x.hash || x.info.openstaand.length || !(await quiet(c,"Geen aanvullende hulp nodig. "+reason)))
      await hold(c,new Hold("Dossier gewijzigd, feedback of afspraak open. Controleer de aanleiding."));
    return;
  }
  if (remote && data.decision === "nakijken") {
    await change(c, actor, "nakijken", { ...clean, state: "nakijken", reason });
    return;
  }
  if (c.viewingDraftId) {
    const x = await viewingContext(c);
    if (
      c.contextHash !== x.hash ||
      typeof body !== "string" ||
      !unchangedLinks(x.d.body, body) ||
      (remote && data.decision !== "concept")
    ) {
      if (!remote) throw new Stale();
      await hold(
        c,
        new Hold("Dossier of link gewijzigd. Controleer het WhatsApp-concept."),
      );
      return;
    }
    await updateOriginal(c, x.d, actor, "draft", body, {
      hash: x.hash,
      reason: remote ? reason : c.reason,
    });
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
  if (!windowFits(c, new Date())) {
    await hold(
      c,
      new Hold(
        "Buiten het afgesproken dagdeel. Vraag een nieuwe beoordeling aan.",
      ),
    );
    return "geblokkeerd";
  }
  if (c.viewingDraftId) {
    if (c.state !== "controle" || !c.until || c.until <= new Date())
      throw new Stale();
    const d = await original(c);
    const approved = await updateOriginal(c, d, actor, "approved", d.body);
    const { sendFollowUpDraft, FollowUpDraftConflict } = await import(
      "../aiBelassistent"
    );
    const fromMail = actor.startsWith("Mail ");
    try {
      const sent = await sendFollowUpDraft(
        approved.id,
        actor,
        fromMail ? null : actor,
        approved.updatedAt,
        fromMail ? { caseId: c.id, version: c.version + 1, actor } : undefined,
      );
      return sent.status === "sent"
        ? "verzonden"
        : sent.status === "uncertain"
          ? "onzeker"
          : "geblokkeerd";
    } catch (e) {
      if (!(e instanceof FollowUpDraftConflict)) throw e;
      const latest = await versioned({ id: c.id, version: c.version + 1 });
      await hold(
        latest,
        new Hold(
          "WhatsApp niet verstuurd. Controleer de afspraak, de ontvanger en het nieuwste contact.",
        ),
      );
      return "geblokkeerd";
    }
  }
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
      x.advice.channelAdvice !== "E-mail" ||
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
  const contactId=c.contactId;
  const locked=await prisma.$transaction(async tx=>{
    if((await purchaseChecks([contactId],new Date(),tx)).size)throw new Stale();
    return revise(tx,c,actor,"akkoord",{state:"verzenden",until:null});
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
  const a = d.action;
  if (a==="resumeSearch" && c.contactId && !c.viewingDraftId && c.outcome!=="Afmelding" &&
      ["gesloten","verzonden","nakijken"].includes(c.state)) {
    if(!(await purchaseChecks([c.contactId])).has(c.contactId))throw new Stale();
    await change(c,actor,"zoektocht hervat",{
      reason:"Kantoor heeft bevestigd dat deze relatie opnieuw zoekt. Alleen nieuwe aanleidingen beoordelen.",

      outcome:c.outcome===bought?null:c.outcome,
    });
    return "bewaard";
  }
  if (
    a === "outcome" &&
    c.contactId &&
    ["verzonden", "gesloten", "wachten"].includes(c.state) &&
    !c.viewingDraftId
  ) {
    const last = await prisma.moveChange.findFirst({
      where: {
        caseId: c.id,
        action: {
          in: [
            "verzonden",
            "WhatsApp verzonden",
            "overslaan",
            "WhatsApp overgeslagen",
            "ontvangen",
            "Handmatig Bellen",
            "Handmatig E-mail",
            "Handmatig WhatsApp",
          ],
        },
      },
      orderBy: { version: "desc" },
    });
    if (
      !last ||
      (!last.action.includes("verzonden") &&
        !last.action.startsWith("Handmatig ")) ||
      !outcomes.includes(String(d.outcome))
    )
      throw new Stale();
    await change(c, actor, "resultaat", { outcome: String(d.outcome) });
    return "bewaard";
  }
  if (!pending.includes(c.state) || (c.outcome === "Afmelding" && a !== "skip"))
    throw new Stale();
  if (a === "preference" && c.contactId) {
    const channel = String(d.channel || ""),
      slot = String(d.period || "");
    if (
      (channel && !channels.some((x) => x === channel)) ||
      (slot && !periods.includes(slot))
    )
      throw new Stale();
    const keep = c.state === "wachten";
    await change(c, actor, "klantvoorkeur", {
      preferredChannel: channel || null,
      preferredWindow: slot || null,
      preferenceAt: new Date(),
      channelAdvice: channel || null,
      adviceReason: "Klantvoorkeur bijgewerkt door kantoor.",
      until: null,
      contextHash: null,
      state: "wachten",
      due: keep ? c.due : new Date(Math.max(Date.now(), Number(c.notBefore))),
      reason: "Klantvoorkeur bijgewerkt. Een eerder akkoord is vervallen.",
    });
    return "wachten";
  }
  if (a === "manual" && c.contactId) {
    const channel = String(d.channel || ""),
      outcome = String(d.outcome);
    if (!channels.some((ch) => ch === channel) || !outcomes.includes(outcome))
      throw new Stale();
    if (c.viewingDraftId) {
      const orig = await original(c);
      await updateOriginal(c, orig, actor, "rejected", orig.body, undefined, {
        channel,
        outcome,
      });
    } else
      await change(c, actor, "Handmatig " + channel, {
        state: "gesloten",
        until: null,
        outcome,
        reason: "Persoonlijk afgehandeld via " + channel + ".",
        notBefore: new Date(
          Math.max(Number(c.notBefore), Date.now() + 14 * DAY),
        ),
      });
    return "gesloten";
  }
  if (a === "send") return deliver(c, actor);
  if (a === "edit") {
    await draft(c, d, actor);
    return "bewaard";
  }
  if(a==="purchase" && c.contactId){
    if(c.viewingDraftId){
      const d=await original(c);
      await updateOriginal(c,d,actor,"rejected",d.body,undefined,{purchase:true});
    }else{
      await change(c,actor,"overslaan",{...clean,state:"gesloten",outcome:bought,reason:buyerReason,channelAdvice:null,adviceReason:null});
    }
    return "gesloten";
  }
  if (a === "skip") {
    if (c.viewingDraftId) {
      const d = await original(c);
      await updateOriginal(c, d, actor, "rejected", d.body);
      return "overgeslagen";
    }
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
  const rows = c.viewingDraftId ? [] : await sources(c);
  const notBefore = new Date(
    Math.max(Number(c.notBefore), Date.now() + (a === "wait" ? 2 * DAY : 0)),
  );
  const earliest = Math.max(+notBefore, ...rows.map((r) => +r.due));
  await change(c, actor, String(a), {
    state: "wachten",
    notBefore,
    due: new Date(earliest),
    feedback: feedback || (a === "wait" ? c.feedback : null),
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
    if(check.contactId && !check.viewingDraftId){
      const block=(await purchaseChecks([check.contactId])).get(check.contactId);
      if(block===buyerReason && await quiet(check,block))return "overgeslagen";
      if(block && check.reason!==block){
        await change(check,"Kantoor","controle",{reason:block,channelAdvice:null,adviceReason:null});
        return "gewijzigd";
      }
    }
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
      (check.viewingDraftId ? "Bezichtiging · " : "Move · ") +
        "controle nodig · " +
        check.id.slice(0, 8),
      "Controleer de opvolging in Kantoor. Er is geen bericht vrijgegeven.\n\n" +
        check.reason +
        (check.channelAdvice
          ? "\n\nAdvies " + check.channelAdvice + " · " + check.adviceReason
          : "") +
        "\n\nhttps://kantoor.devreemakelaardij.nl/opvolging/move#" +
        check.id,
    );
    return "controle gemeld";
  }
  let x;
  let copy = c;
  try {
    if (c.viewingDraftId) {
      const v = await viewingContext(c);
      x = { name: v.name, recipient: v.recipient };
      if (
        v.advice.channelAdvice !== "WhatsApp" ||
        !approvedVersion(c, c.version, v.hash, new Date())
      )
        throw new Hold("Dossier gewijzigd. Controleer het WhatsApp-concept.");
      copy = { ...c, body: v.d.body };
    } else {
      const m = await context(c);
      x = m;
      if (
        m.advice.channelAdvice !== "E-mail" ||
        !approvedVersion(c, c.version, m.hash, new Date()) ||
        !validCopy(c.subject, c.body, m.urls)
      )
        throw new Hold("Dossier is veranderd. Controleer en vernieuw.");
    }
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
      (c.viewingDraftId
        ? "Ter controle · WhatsApp bezichtiging · "
        : "Ter controle · Move · ") +
        c.id.slice(0, 8) +
        " · v" +
        c.version,
      noticeText(copy, x.name + " <" + x.recipient + ">"),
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
export async function list(focus?:string,tab?:Tab,page=1) {
  const archived = archivedMove;
  const recent = focus || tab ? [] : await prisma.moveCase.findMany({
    where: { state: { in: archived } },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: { id: true },
  });
  const rows = await prisma.moveCase.findMany({
    where: focus?{id:focus,state:{not:"gekoppeld"}}:
      tab==="archief"?{state:{in:archived}}:
      tab==="wacht"?{state:{in:waitingMove}}:
      tab==="werk"?{state:{notIn:[...archived,...waitingMove,"gekoppeld"]}}:{
      OR: [
        { state: { notIn: [...archived, "gekoppeld"] } },
        { id: { in: recent.map((r) => r.id) }, state: { in: archived } },
      ],
    },
    orderBy: [{ updatedAt:"desc" },{id:"desc"}],
    ...(!focus&&tab==="archief"?{skip:(page-1)*100,take:101}:{}),
    select: {
      id: true,
      channelAdvice: true,
      adviceReason: true,
      preferredChannel: true,
      preferredWindow: true,
      preferenceAt: true,
      outcome: true,
      viewingDraftId: true,
      viewingVersion: true,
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
  const buyers=await purchaseChecks(rows.flatMap(c=>c.contactId?[c.contactId]:[]));
  return Promise.all(
    rows.map(async (row) => {
      const c={...row,buyerCheck:row.contactId?buyers.get(row.contactId):undefined};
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
        !c.viewingDraftId && c.state === "controle" && c.contactId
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
      if (c.viewingDraftId) {
        const d = await prisma.followUpDraft.findUnique({
          where: { id: c.viewingDraftId },
          select: {
            recipientPhone: true,
            recipientName: true,
            body: true,
            agendaAfspraakId: true,
            updatedAt: true,
          },
        });
        const meeting = d?.agendaAfspraakId
          ? await prisma.agendaAfspraak.findUnique({
              where: { id: d.agendaAfspraakId },
              select: {
                agbegin: true,
                project: { select: { woningAdres: true } },
              },
            })
          : null;
        return {
          ...c,
          events,
          changes,
          meeting,
          body: d?.body || null,
          recipient:
            d && c.viewingVersion && +c.viewingVersion === +d.updatedAt
              ? { clientName: d.recipientName, clientEmail: d.recipientPhone }
              : null,
        };
      }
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
        if (c.viewingDraftId) {
          const v = await viewingContext(c);
          return { due: c.due, context: true, kanaal: v.info.kanaal };
        }
        const x = await context(c, new Date(), true);
        return {
          due: c.due,
          sources: x.info.aanvragen.length,
          agenda: x.info.agenda.length,
          mail: x.info.mail.length,
          ontvangen: x.info.mail.filter((m) => m.richting === "ontvangen")
            .length,
          verzonden: x.info.mail.filter((m) => m.richting === "verzonden")
            .length,
          komendeAfspraken: x.info.agenda.filter((m) => m.komend).length,
          kanaal: x.advice.channelAdvice,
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
