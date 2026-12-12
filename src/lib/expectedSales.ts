import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { localDay } from "./office/time";
import { readOptions } from "./office/rollout";
import {
  eventsFor,
  inspectProposal,
  marketAddressKey,
  mutationAddressKey,
  ownBroker,
  type ProposalEvidence,
  watchSourceFresh,
} from "./proposalWatch";

export type ExpectedSignal = {
  kind: "whatsapp" | "call" | "proposal" | "market" | "mail";
  at: string;
  review: boolean;
  summary: string;
  evidence?: ProposalEvidence[];
};

export type ExpectedSale = {
  projectId: string;
  address: string;
  verbalAgreementAt: string | null;
  signals: ExpectedSignal[];
  warnings: string[];
};

export type ExpectedSales = {
  checkedAt: string;
  sourceAt: string | null;
  fresh: boolean;
  mailCheckedAt?: string | null;
  count: number;
  items: ExpectedSale[];
};

const select = {
  id: true,
  verbalAgreementAt: true,
  woningAdres: true,
  woningPostcode: true,
  woningPlaats: true,
  contacts: {
    where: { role: "opdrachtgever" },
    select: { mauticContactId: true },
  },
  proposals: { select: { id: true, acceptedAt: true } },
} satisfies Prisma.ProjectSelect;
type Sale = Prisma.ProjectGetPayload<{ select: typeof select }>;
type Mutations = Awaited<ReturnType<typeof eventsFor>>;

// De registratie is een tijdgrens, geen bewijs van verzending of ondertekening.
// Bron- en ontvangstdatums kunnen na de registratie vallen bij een oudere mutatie.
function marketChange(
  sale: Sale,
  start: Date,
  rows: Mutations,
  now: Date,
  fresh: boolean,
  item: ExpectedSale,
) {
  const addressKey = marketAddressKey(sale);
  if (!addressKey) {
    item.warnings.push(
      "Adres of huisnummertoevoeging niet eenduidig. Controleer de mutaties handmatig.",
    );
    return;
  }
  // Gebruik dezelfde objectgeschiedenis en veiligheidscontroles als voor offertes.
  // De vergelijking krijgt alleen de registratiedatum. Er hoeft geen link te bestaan.
  const comparison = inspectProposal(
    sale,
    { id: "", createdAt: start, expiresAt: null },
    rows,
    now,
    fresh,
  );
  const since = localDay(start);
  const conflicting = new Set(
    rows
      .filter((row) => mutationAddressKey(row) !== addressKey)
      .map((row) => row.exchangeObjectId),
  );
  const recent = comparison.evidence.filter((e) => {
    if (ownBroker(e.broker)) return false;
    if (e.date && e.date < since) return false;
    const source = Date.parse(e.sourceAt || "");
    const received = Date.parse(e.receivedAt);
    if (received <= +start) return false;
    if (
      !e.date ||
      e.date === since ||
      !e.broker ||
      !e.objectId ||
      conflicting.has(e.objectId) ||
      !(source > +start && source <= received && received <= +now) ||
      e.date > localDay(new Date(source))
    ) {
      item.warnings.push(
        "Er is een mutatie met een onzekere makelaar, adreskoppeling of datum. Die telt niet als nieuw signaal.",
      );
      return false;
    }
    return true;
  });
  if (!recent.length) return;
  const last = recent[recent.length - 1];
  const listing = recent.some((e) => e.type === "new");
  // Een nieuwe afmelding bij een oudere aanmelding vermeldt alleen de verandering.
  // Nooit een oude aanmelding presenteren als nieuw of als bewijs voor opdrachtverlies.
  const review = comparison.state !== "signal" || !listing;
  const summary = !listing
    ? "Latere objectmutatie bij een ander kantoor. Controleer de oorspronkelijke aanmelding en het object."
    : comparison.state === "review"
      ? "Adresmatch bij een ander kantoor. " + comparison.reason
      : comparison.reason;
  item.signals.push({
    kind: "market",
    at: last.sourceAt!,
    review,
    summary,
    evidence: recent,
  });
}

export async function readExpectedSales(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<ExpectedSales> {
  const projects = await tx.project.findMany({
    where: {
      type: "VERKOOP",
      projectStatus: "MONDELING_AKKOORD",
      cancelledAt: null,
    },
    select,
    orderBy: [{ verbalAgreementAt: "asc" }, { id: "asc" }],
  });
  const ingest = await tx.realworksMutationIngestRun.findFirst({
    where: { status: "success", sourceDate: { not: null }, parsed: { gt: 0 } },
    orderBy: { sourceDate: "desc" },
    select: { sourceDate: true },
  });
  const source = ingest?.sourceDate ?? null;
  const fresh = watchSourceFresh(source, now);
  const result: ExpectedSales = {
    checkedAt: now.toISOString(),
    sourceAt: source?.toISOString() || null,
    fresh,
    count: projects.length,
    items: [],
  };
  const dated = projects.filter(
    (p) => p.verbalAgreementAt && p.verbalAgreementAt <= now,
  );
  const first = new Date(
    Math.min(+now, ...dated.map((p) => +p.verbalAgreementAt!)),
  );
  const owners = {
    in: [
      ...new Set(
        dated
          .flatMap((p) => p.contacts.map((c) => c.mauticContactId))
          .filter((id) => id > 0),
      ),
    ],
  };
  const window = { gt: first, lte: now };
  const messages = owners.in.length
    ? await tx.waMessage.findMany({
        where: {
          direction: "INBOUND",
          conversation: { mauticContactId: owners },
          createdAt: window,
        },
        select: {
          createdAt: true,
          conversation: { select: { mauticContactId: true } },
        },
      })
    : [];
  const calls = dated.length
    ? await tx.call.findMany({
        where: {
          direction: "inbound",
          OR: [
            { projectId: { in: dated.map((p) => p.id) } },
            { projectId: null, mauticContactId: owners },
          ],
          timestamp: window,
        },
        select: {
          mauticContactId: true,
          projectId: true,
          timestamp: true,
          status: true,
          reason: true,
        },
      })
    : [];
  // Alleen de brongerichte acties uit registerQuestion. Een gewijzigde projectfase,
  // het lezen van de pagina en het afhandelen van een oude vraag zijn geen reacties.
  const keys = dated.flatMap((p) => p.proposals.map((r) => "voorstel:" + r.id));
  const questionsEnabled = !keys.length || (await readOptions(tx)).questions;
  const responses = keys.length
    ? await tx.officeChange.findMany({
        where: {
          domain: "opvolging",
          actor: "system",
          source: { in: keys },
          action: { in: ["aangemaakt", "voorstelreactie gewijzigd"] },
          createdAt: window,
        },
        select: { source: true, createdAt: true, action: true },
      })
    : [];
  const mutations = await eventsFor(tx, dated);
  for (const sale of projects) {
    const start = sale.verbalAgreementAt;
    const item: ExpectedSale = {
      projectId: sale.id,
      address:
        [sale.woningAdres, sale.woningPostcode, sale.woningPlaats]
          .filter(Boolean)
          .join(", ") || "Adres controleren",
      verbalAgreementAt: start?.toISOString() ?? null,
      signals: [],
      warnings: [],
    };
    result.items.push(item);
    if (!start || start > now) {
      item.warnings.push(
        "Registratiemoment ontbreekt of ligt in de toekomst. Nieuwe activiteit is niet vast te stellen.",
      );
      continue;
    }
    const after = (date: Date) => date > start && date <= now;
    const ids = new Set(
      sale.contacts.map((c) => c.mauticContactId).filter((id) => id > 0),
    );
    if (!ids.size)
      item.warnings.push(
        "Geen gekoppelde opdrachtgever. Controleer telefonie en WhatsApp handmatig.",
      );
    for (const m of messages) {
      if (
        !m.conversation.mauticContactId ||
        !ids.has(m.conversation.mauticContactId) ||
        !after(m.createdAt)
      )
        continue;
      item.signals.push({
        kind: "whatsapp",
        at: m.createdAt.toISOString(),
        review: true,
        summary:
          "Inkomende WhatsApp bij de opdrachtgever geregistreerd. Controleer op welk dossier het bericht betrekking heeft.",
      });
    }
    for (const c of calls) {
      if (
        !after(c.timestamp) ||
        (c.projectId !== null && c.projectId !== sale.id)
      )
        continue;
      const projectOnly = c.projectId === sale.id && c.mauticContactId === null;
      if (
        !projectOnly &&
        (c.mauticContactId === null || !ids.has(c.mauticContactId))
      ) {
        if (c.projectId === sale.id)
          item.warnings.push(
            "Het contact van een inkomende oproep bij dit project is niet als opdrachtgever gekoppeld. Controleer de relatie.",
          );
        continue;
      }
      const complete = c.status === "ended" && c.reason === "completed";
      const outcome = complete
        ? "Afgeronde inkomende oproep"
        : c.reason === "no-answer"
          ? "Onbeantwoorde inkomende oproep"
          : "Inkomende oproep met onzekere uitkomst";
      item.signals.push({
        kind: "call",
        at: c.timestamp.toISOString(),
        review: projectOnly || !complete || !c.projectId,
        summary:
          outcome +
          (projectOnly
            ? " bij dit project zonder gekoppeld contact. Controleer wie er belde."
            : c.projectId
              ? " bij dit project. Controleer de inhoud."
              : " bij de opdrachtgever. Controleer de projectkoppeling."),
      });
    }
    if (sale.proposals.length && !questionsEnabled)
      item.warnings.push(
        "Registratie van nieuwe voorstelvragen staat uit. Controleer het voorstel afzonderlijk.",
      );
    for (const r of sale.proposals) {
      if (r.acceptedAt && after(r.acceptedAt))
        item.signals.push({
          kind: "proposal",
          at: r.acceptedAt.toISOString(),
          review: false,
          summary:
            "Voorstel geaccepteerd. Controleer de ondertekening afzonderlijk.",
        });
      for (const comment of responses) {
        if (comment.source !== "voorstel:" + r.id || !after(comment.createdAt))
          continue;
        item.signals.push({
          kind: "proposal",
          at: comment.createdAt.toISOString(),
          review: false,
          summary:
            comment.action === "aangemaakt"
              ? "Vraag of opmerking bij het voorstel ontvangen."
              : "Reactie op het voorstel gewijzigd.",
        });
      }
    }
    marketChange(sale, start, mutations, now, fresh, item);
    item.warnings = [...new Set(item.warnings)];
    item.signals.sort((a, b) => b.at.localeCompare(a.at));
  }
  return result;
}

export function expectedSales(now = new Date()): Promise<ExpectedSales> {
  return prisma.$transaction((tx) => readExpectedSales(tx, now), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}
