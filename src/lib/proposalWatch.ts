import { Prisma } from "@prisma/client";
import { localDay } from "./office/time";
import { normalizePostcode } from "./marketObjects";
import { prisma } from "./prisma";

export type ProposalEvidence = {
  objectId: string;
  broker: string | null;
  type: string;
  kind: string | null;
  date: string | null;
  sourceAt: string | null;
  receivedAt: string;
  label: string;
  askingPrice: number | null;
  transactionPrice: number | null;
};

export type ProposalWatchItem = {
  projectId: string;
  proposalId: string;
  address: string;
  createdAt: string;
  expiresAt: string | null;
  expired: boolean;
  state: "signal" | "review" | "none" | "own";
  reason: string;
  blockers: string[];
  evidence: ProposalEvidence[];
  linkConflict?: boolean;
  mailSignal?: {
    receivedAt: string;
    kind: "other_broker" | "verify_sender";
  } | null;
};

export type ProposalWatch = {
  checkedAt: string;
  mailCheckedAt?: string | null;
  sourceAt: string | null;
  fresh: boolean;
  items: ProposalWatchItem[];
};

const mutationSelect = {
  exchangeObjectId: true,
  street: true,
  houseNumber: true,
  city: true,
  postcode: true,
  mutationType: true,
  mutationLabel: true,
  mutationDate: true,
  objectKind: true,
  objectSubType: true,
  brokerName: true,
  sourceDate: true,
  receivedAt: true,
  askingPrice: true,
  transactionPrice: true,
  rawText: true,
} as const;
type Mutation = Prisma.RealworksObjectMutationGetPayload<{
  select: typeof mutationSelect;
}>;
type Address = {
  woningAdres: string | null;
  woningPostcode: string | null;
  woningPlaats: string | null;
};
type Offer = { id: string; createdAt: Date; expiresAt: Date | null };

function norm(s: string | null) {
  return (s || "").normalize("NFC").trim().toLowerCase().replace(/\s+/gu, " ");
}

// Niet op alleen straat of de cijfers van een huisnummer vergelijken.
// Onbekende vormen van splitsing (zoals 8-2) blijven voor handmatige controle.
function key(p: Address) {
  const pc = normalizePostcode(p.woningPostcode);
  const city = norm(p.woningPlaats);
  const match = norm(p.woningAdres).match(
    /^(.+?) ([1-9]\d{0,4})(?:[ -]?([a-z]{1,3}))?$/u,
  );
  return pc && city && match
    ? JSON.stringify([pc, city, match[1], match[2], match[3] || ""])
    : null;
}

function mutationKey(
  m: Pick<Mutation, "street" | "houseNumber" | "city" | "postcode">,
) {
  if (!m.street || !m.houseNumber) return null;
  return key({
    woningAdres: m.street.trim() + " " + m.houseNumber.trim(),
    woningPlaats: m.city,
    woningPostcode: m.postcode,
  });
}

function broker(name: string | null) {
  const first = name
    ?.trim()
    .split(/[\r\n]/)[0]
    .trim();
  return first &&
    first.length >= 3 &&
    first.length <= 95 &&
    !/@|\d{7}|telefoon|https?:|[<>]/i.test(first)
    ? first
    : null;
}
const isOwn = (s: string | null) => /de\s*vree|vree makel/i.test(norm(s));

// Een oude parser zette soms de mutatiekop in objectKind. Herstel dan uitsluitend
// het type uit dezelfde kop. Nooit uit vrije tekst, een buurtbeschrijving of prijs.
function kind(m: Mutation) {
  const typed = m.objectKind?.trim();
  if (
    typed &&
    !/^(?:aangemeld per|prijswijziging|verkocht \/ verhuurd per|ingetrokken per)/i.test(
      typed,
    )
  )
    return /^[\p{L} ()/-]{2,60}$/u.test(typed) ? typed : null;
  const header = norm(m.rawText.slice(0, 200));
  const label = norm(m.mutationLabel);
  return label && header.startsWith(label + " ")
    ? header.slice(label.length + 1).match(/^(appartement|woonhuis)\b/i)?.[1] ||
        null
    : null;
}

function evidenceFor(m: Mutation): ProposalEvidence {
  return {
    objectId: /^\d+$/.test(m.exchangeObjectId) ? m.exchangeObjectId : "",
    broker: broker(m.brokerName),
    type: m.mutationType,
    kind: kind(m),
    // Datum in de mutatie is een kalenderdag, geen ontvangstmoment.
    date: m.mutationDate?.toISOString().slice(0, 10) || null,
    sourceAt: m.sourceDate?.toISOString() || null,
    receivedAt: m.receivedAt.toISOString(),
    label:
      /^(?:Aangemeld per|Ingetrokken per|Verkocht \/ Verhuurd per) \d{2}-\d{2}-\d{4}$|^Prijswijziging$/i.test(
        m.mutationLabel.trim(),
      )
        ? m.mutationLabel.trim()
        : "Label controleren",
    askingPrice: m.askingPrice,
    transactionPrice: m.transactionPrice,
  };
}

function eventDay(e: ProposalEvidence) {
  return e.date || (e.sourceAt ? localDay(new Date(e.sourceAt)) : "");
}

function history(rows: Mutation[]) {
  // Bewaar bij een herhaald bronbericht de vroegste ontvangst van dezelfde feiten.
  const seen = new Map<string, ProposalEvidence>();
  for (const row of rows) {
    const e = evidenceFor(row);
    const id = JSON.stringify([
      e.objectId,
      e.type,
      eventDay(e),
      norm(e.broker),
      norm(e.kind),
      e.askingPrice,
      e.transactionPrice,
      e.label,
    ]);
    if (!seen.has(id) || seen.get(id)!.receivedAt > e.receivedAt)
      seen.set(id, e);
  }
  return [...seen.values()].sort(
    (a, b) =>
      eventDay(a).localeCompare(eventDay(b)) ||
      a.receivedAt.localeCompare(b.receivedAt),
  );
}

export function inspectProposal(
  project: Address & { id: string },
  proposal: Offer,
  mutations: Mutation[],
  now: Date,
  fresh: boolean,
  holds: string[] = [],
): ProposalWatchItem {
  const k = key(project);
  const ids = new Set(
    k
      ? mutations
          .filter((m) => mutationKey(m) === k)
          .map((m) => m.exchangeObjectId)
      : [],
  );
  // Haal de volledige geschiedenis per nummer erbij. Een adreswijziging mag
  // niet stilzwijgend een afmelding of tweede makelaar uit de reeks filteren.
  const rows = mutations.filter((m) => ids.has(m.exchangeObjectId));
  const evidence = history(rows);
  const blockers = [...holds];
  if (!fresh) blockers.push("Geen actuele mutatiebron binnen 48 uur.");
  const finish = (
    state: ProposalWatchItem["state"],
    reason: string,
  ): ProposalWatchItem => ({
    projectId: project.id,
    proposalId: proposal.id,
    address: k
      ? [
          project.woningAdres,
          project.woningPostcode,
          project.woningPlaats,
        ].join(", ")
      : "Adres controleren",
    createdAt: proposal.createdAt.toISOString(),
    expiresAt: proposal.expiresAt?.toISOString() || null,
    expired: !!proposal.expiresAt && proposal.expiresAt <= now,
    state: blockers.length && state === "signal" ? "review" : state,
    reason,
    blockers,
    evidence,
  });
  const review = (reason: string) => finish("review", reason);
  if (!k)
    return review("Adres, postcode of huisnummertoevoeging niet eenduidig.");
  if (!rows.length)
    return finish(
      fresh ? "none" : "review",
      "Geen exacte adresmatch in de beschikbare mutaties.",
    );
  if (ids.size !== 1)
    return review(
      "Meerdere objectnummers. Controleer heraanmelding en eigen betrokkenheid.",
    );
  if (
    rows.some((m) => mutationKey(m) !== k || !/^\d+$/.test(m.exchangeObjectId))
  )
    return review("Het objectnummer of adres wisselt of is onvolledig.");
  const today = localDay(now),
    start = localDay(proposal.createdAt);
  if (
    rows.some(
      (m) =>
        !m.sourceDate ||
        m.sourceDate > m.receivedAt ||
        m.receivedAt > now ||
        (!m.mutationDate && m.mutationType !== "price_changed") ||
        (m.mutationDate &&
          (localDay(m.mutationDate) > today ||
            localDay(m.mutationDate) > localDay(m.sourceDate))),
    )
  )
    return review(
      "Controleer ontbrekende of tegenstrijdige mutatie-, bron- en ontvangstdatums.",
    );
  if (
    evidence.some((e) => {
      if (e.type === "price_changed") return false;
      const prefix = (
        {
          new: "Aangemeld per",
          removed: "Verkocht / Verhuurd per",
          withdrawn: "Ingetrokken per",
        } as Record<string, string>
      )[e.type];
      return (
        !e.date ||
        !prefix ||
        norm(e.label) !==
          norm(prefix + " " + e.date.split("-").reverse().join("-"))
      );
    })
  )
    return review(
      "Controleer het type en de datum in de oorspronkelijke mutatie.",
    );
  const listings = evidence.filter((e) => e.type === "new");
  if (!listings.length)
    return review("Geen aanmelding met aangetoonde mutatiedatum.");
  if (listings.length !== 1)
    return review(
      "Meerdere of tegenstrijdige aanmeldingen op hetzelfde objectnummer.",
    );
  const listing = listings[0];
  const first = listing.date!;
  if (first <= start)
    return finish(
      first === start ? "review" : "none",
      "Aanmelding niet aantoonbaar op een dag na het maken van de link.",
    );
  if (
    evidence.some(
      (e) =>
        !["new", "price_changed", "removed", "withdrawn"].includes(e.type) ||
        (e.type !== "new" && eventDay(e) <= first),
    )
  )
    return review("De volgorde of het type van de mutaties is onzeker.");
  const brokers = new Set(evidence.map((e) => norm(e.broker)));
  if (brokers.size !== 1 || !listing.broker)
    return review(
      "Onbekende of wisselende makelaar. Controleer eventuele samenwerking.",
    );
  if (isOwn(listing.broker))
    return finish("own", "Eigen kantoor vermeld bij deze aanmelding.");
  if (rows.some((m) => isOwn(m.brokerName)))
    return review("Controleer de betrokkenheid van het eigen kantoor.");
  const end = evidence.filter(
    (e) => e.type === "removed" || e.type === "withdrawn",
  );
  if (
    end.length > 1 ||
    (end[0] &&
      evidence.some(
        (e) => e.type === "price_changed" && eventDay(e) >= end[0].date!,
      ))
  )
    return review("Afmeldingen of latere wijzigingen spreken elkaar tegen.");
  if (end[0]?.type === "withdrawn")
    return review("Ingetrokken. Uitkomst van de opdracht onbekend.");
  const types = new Set(evidence.map((e) => norm(e.kind)).filter(Boolean));
  if (
    !listing.kind ||
    types.size !== 1 ||
    !["woonhuis", "appartement"].includes([...types][0]) ||
    rows.some((m) =>
      /garage|parkeerplaats|berging|bedrijfspand|bouwgrond/i.test(
        m.objectSubType || "",
      ),
    )
  )
    return review("Controleer of de mutatie dezelfde wooneenheid betreft.");
  const source = rows.filter((m) => m.mutationType === "new");
  if (
    rows.some((m) =>
      /\b(?:huurprijs|te huur|per maand|p\.?\s*\/\s*m|huurwoning|verhuurprijs)\b/i.test(
        m.rawText,
      ),
    ) ||
    !source.every(
      (m) =>
        m.askingPrice &&
        m.askingPrice > 0 &&
        /\b(?:kosten koper|vrij op naam|koopprijs|k\.?\s*k\b|v\.?\s*o\.?\s*n\b)/i.test(
          m.rawText,
        ),
    )
  )
    return review(
      "Koop of huur is onvoldoende duidelijk. Controleer de oorspronkelijke aanbieding.",
    );
  return finish(
    "signal",
    end.length
      ? "Aanmelding bij een ander kantoor en daarna een transactiemelding. Controleer de uitkomst en eventuele samenwerking."
      : "Aanmelding bij een ander kantoor zonder latere afmelding in deze bron. Controleer de actuele status en eventuele samenwerking.",
  );
}

export function watchSourceFresh(source: Date | null, now: Date) {
  return !!source && source <= now && +now - +source < 48 * 3600_000;
}

const projectFields = {
  id: true,
  woningAdres: true,
  woningPostcode: true,
  woningPlaats: true,
  realworksId: true,
  contacts: {
    where: { role: "opdrachtgever" },
    select: { mauticContactId: true },
  },
  proposals: {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      status: true,
      revokedAt: true,
      acceptedAt: true,
      documensoDocumentId: true,
      documensoEnvelopeId: true,
      documensoSigningUrl: true,
      selectedRemarks: true,
    },
  },
} satisfies Prisma.ProjectSelect;
type Project = Prisma.ProjectGetPayload<{ select: typeof projectFields }>;

export function openWatchOffer(p: Project) {
  const latest = p.proposals[0];
  return latest?.status === "OPEN" && !latest.revokedAt ? latest : null;
}

export function proposalHolds(p: Project, signed: Set<string>) {
  const holds: string[] = [];
  if (!p.contacts.some((c) => c.mauticContactId > 0))
    holds.push("Opdrachtgever niet bevestigd.");
  if (p.proposals.filter((r) => r.status === "OPEN").length > 1)
    holds.push("Meerdere open voorstellinks.");
  if (
    p.proposals.some(
      (r) =>
        r.status === "ACCEPTED" ||
        r.status === "ACCEPTING" ||
        r.acceptedAt ||
        r.documensoDocumentId !== null ||
        r.documensoEnvelopeId !== null ||
        r.documensoSigningUrl !== null ||
        signed.has("signed:" + r.id),
    )
  )
    holds.push("Akkoord of ondertekening aanwezig. Controleer het contract.");
  if (p.proposals[0]?.selectedRemarks?.trim())
    holds.push("Controleer de reactie op het voorstel.");
  return holds;
}

export { isOwn as ownBroker, key as marketAddressKey, mutationKey as mutationAddressKey };

export async function eventsFor(tx: Prisma.TransactionClient, projects: Address[]) {
  const pcs = [
    ...new Set(
      projects
        .map((p) => normalizePostcode(p.woningPostcode))
        .filter((v): v is string => !!v),
    ),
  ];
  if (!pcs.length) return [];
  // Selecteer eerst de nummers. Lees daarna ook mutaties van hetzelfde nummer
  // die inmiddels een andere postcode hebben of onvolledig zijn.
  const possible = await tx.$queryRaw<
    {
      exchangeObjectId: string;
      street: string | null;
      houseNumber: string | null;
      city: string | null;
      postcode: string | null;
    }[]
  >`
    SELECT DISTINCT exchangeObjectId, street, houseNumber, city, postcode
    FROM realworks_object_mutations
    WHERE UPPER(REPLACE(postcode,' ','')) IN (${Prisma.join(pcs)})`;
  const keys = new Set(projects.map(key).filter(Boolean));
  const ids = [
    ...new Set(
      possible
        .filter((row) => keys.has(mutationKey(row)))
        .map((r) => r.exchangeObjectId),
    ),
  ];
  return ids.length
    ? tx.realworksObjectMutation.findMany({
        where: { exchangeObjectId: { in: ids } },
        select: mutationSelect,
      })
    : [];
}

// Lees de open dossiers en de blokkerende feiten in één consistente momentopname.
// Geef alleen reden en mutatiegegevens door, geen vrije tekst of ondertekenlinks.
export async function proposalWatch(now = new Date()): Promise<ProposalWatch> {
  return prisma.$transaction((tx) => readProposalWatch(tx, now), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}

export async function readProposalWatch(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<ProposalWatch> {
  const latest = await tx.realworksMutationIngestRun.findFirst({
    where: {
      status: "success",
      sourceDate: { not: null },
      parsed: { gt: 0 },
    },
    orderBy: { sourceDate: "desc" },
    select: { sourceDate: true },
  });
  const source = latest?.sourceDate ?? null;
  const fresh = watchSourceFresh(source, now);
  const result: ProposalWatch = {
    checkedAt: now.toISOString(),
    sourceAt: source?.toISOString() || null,
    fresh,
    items: [],
  };
  const projects = (
    await tx.project.findMany({
      where: {
        type: "VERKOOP",
        projectStatus: "OFFERTE_VERSTUURD",
        cancelledAt: null,
        proposals: { some: { status: "OPEN" } },
      },
      select: projectFields,
      orderBy: { id: "asc" },
    })
  ).filter((p) => p.proposals.some((r) => r.status === "OPEN"));
  if (!projects.length) return result;
  const projectId = { in: projects.map((p) => p.id) };
  const contactId = {
    in: projects.flatMap((p) => p.contacts.map((c) => c.mauticContactId)),
  };
  const OR = [{ projectId }, { contactId }];
  const links = [{ projectId }, { mauticContactId: contactId }];
  const since = new Date(
    Math.min(
      ...projects.map(
        (p) => +p.proposals.find((r) => r.status === "OPEN")!.createdAt,
      ),
    ),
  );
  const signed = await tx.appSetting.findMany({
    where: {
      key: {
        in: projects.flatMap((p) => p.proposals.map((r) => "signed:" + r.id)),
      },
    },
    select: { key: true },
  });
  const signatures = new Set(signed.map((r) => r.key));
  const other = await tx.project.findMany({
    where: {
      type: "VERKOOP",
      cancelledAt: null,
      OR: [
        { projectStatus: null },
        { projectStatus: { notIn: ["GEANNULEERD", "AFGEROND"] } },
      ],
    },
    select: {
      id: true,
      woningAdres: true,
      woningPostcode: true,
      woningPlaats: true,
      realworksId: true,
    },
  });
  const tasks = await tx.task.findMany({
    where: { OR, status: { in: ["open", "bezig", "wacht_op_klant"] } },
    select: { projectId: true, contactId: true },
  });
  const reviews = await tx.officeReview.findMany({
    where: {
      OR,
      state: { in: ["rust", "wachten", "controle", "open", "goedgekeurd"] },
      kind: { notIn: ["feedback", "origin"] },
    },
    select: { projectId: true, contactId: true, state: true },
  });
  const appointments = await tx.agendaAfspraak.findMany({
    where: {
      AND: [
        { OR: links },
        { OR: [{ aginactive: false }, { aginactive: null }] },
        { OR: [{ agbegin: { gte: since } }, { agend: { gte: now } }] },
      ],
      agstatus: { in: ["Definitief", "Wacht op bevestiging"] },
    },
    select: {
      projectId: true,
      mauticContactId: true,
      agbegin: true,
      agend: true,
    },
  });
  const drafts = await tx.followUpDraft.findMany({
    where: {
      OR: links,
      status: { in: ["draft", "approved", "sending", "uncertain"] },
    },
    select: { projectId: true, mauticContactId: true },
  });
  const calls = await tx.call.findMany({
    where: {
      OR: links,
      status: "ended",
      reason: "completed",
      timestamp: { gte: since },
    },
    select: { projectId: true, mauticContactId: true, timestamp: true },
  });
  const messages = await tx.waConversation.findMany({
    where: { mauticContactId: contactId, lastMessageAt: { gte: since } },
    select: { mauticContactId: true, lastMessageAt: true },
  });
  const mutations = await eventsFor(tx, projects.filter(openWatchOffer));
  for (const p of projects) {
    // Een eerdere open link hoort bij de interne controle, nooit bij een
    // nieuwe marktvergelijking als het meest recente voorstel is gesloten.
    const current = openWatchOffer(p);
    const offer = current ?? p.proposals.find((r) => r.status === "OPEN")!;
    const holds = proposalHolds(p, signatures);
    const owners = new Set(p.contacts.map((c) => c.mauticContactId));
    const related = (r: {
      projectId: string | null;
      contactId?: number | null;
      mauticContactId?: number | null;
    }) =>
      r.projectId === p.id ||
      owners.has(r.contactId ?? r.mauticContactId ?? -1);
    const addressKey = key(p);
    if (
      other.some(
        (x) =>
          x.id !== p.id &&
          ((addressKey && addressKey === key(x)) ||
            (p.realworksId && p.realworksId === x.realworksId)),
      )
    )
      holds.push("Ander lopend verkoopproject voor deze woning.");
    if (
      appointments.some(
        (a) =>
          related(a) &&
          ((a.agbegin && a.agbegin >= now) || (a.agend && a.agend >= now)),
      )
    )
      holds.push(
        "Lopende of toekomstige afspraak bij project of opdrachtgever.",
      );
    if (
      appointments.some(
        (a) =>
          related(a) &&
          a.agbegin &&
          a.agbegin > offer.createdAt &&
          a.agbegin < now &&
          (!a.agend || a.agend < now),
      )
    )
      holds.push("Latere afspraak gevonden. Controleer de uitkomst.");
    if (tasks.some(related) || drafts.some(related))
      holds.push("Open taak of concept bij project of opdrachtgever.");
    if (reviews.some((r) => related(r) && r.state === "rust"))
      holds.push("Contactbeperking vastgelegd.");
    if (reviews.some((r) => related(r) && r.state !== "rust"))
      holds.push("Lopende opvolging of vraag.");
    if (
      calls.some((c) => related(c) && c.timestamp > offer.createdAt) ||
      messages.some(
        (w) =>
          w.mauticContactId &&
          owners.has(w.mauticContactId) &&
          w.lastMessageAt > offer.createdAt,
      )
    )
      holds.push("Controleer latere telefonie of WhatsApp op afhandeling.");
    if (!current) {
      const reason = offer.revokedAt
        ? "De link staat op OPEN terwijl een intrekking is vastgelegd."
        : "Een oudere link staat nog op OPEN terwijl het nieuwste voorstel niet meer open is.";
      result.items.push({
        ...inspectProposal(p, offer, [], now, fresh, [
          ...holds,
          "Controleer de voorstellinks en de projectfase vóór verdere opvolging.",
        ]),
        state: "review",
        linkConflict: true,
        reason,
      });
    } else {
      result.items.push(
        inspectProposal(p, offer, mutations, now, fresh, holds),
      );
    }
  }
  result.items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return result;
}
