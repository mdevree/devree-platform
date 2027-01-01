import { purchaseChecks } from "./buyer";
import {
  hasContact,
  type Attempt,
  checkKey,
  checkPrefix,
  type CheckCard,
} from "./searchCheck";
import { prisma } from "../prisma";
import { CHECK, SWEEP_KEY } from "../zoekerProtocol";
import type { SweepLease } from "../searcherSweepLease";
import {
  isCurrentListing,
  sourceSelection,
  verifiedDay,
} from "../marketMutationOrder";
import {
  activePreferences,
  type PreferenceEvent,
} from "../whatsappPreferences";
import {
  choice,
  followThrough,
  applySearchHistory,
  decrease,
  improved,
  type Alternative,
  type Drop,
} from "./searchSignals";
import { DAY, emailDigest, digest } from "./moveRules";
import { localDay } from "./time";
import { serviceContext } from "../profile/serviceContext";
import { mentions } from "../profile/serviceHistory";
import { availableForViewing } from "./viewingCase";
import { toWhatsAppJid } from "../phone";
import { windowFits } from "./channel";

export async function shortlist(
  now: Date,
  only?: number,
  rounds: CheckCard[] = [],
) {
  const recent = new Date(+now - 14 * DAY),
    fresh = new Date(+now - DAY);
  const [searches, lease, checks, prices] = await Promise.all([
    prisma.realworksSearcher.findMany({
      where: {
        type: "BUYING",
        status: "LOPEND",
        mauticContactId: only ?? { not: null },
      },
      select: {
        id: true,
        searcherId: true,
        mauticContactId: true,
        clientEmail: true,
        relationSystemId: true,
        lastSyncedAt: true,
        priceMin: true,
        priceMax: true,
      },
    }),
    prisma.appSetting.findUnique({ where: { key: SWEEP_KEY } }),
    prisma.appSetting.findMany({
      where: { key: { startsWith: CHECK } },
      select: { key: true },
    }),
    prisma.actionOpportunity.findMany({
      where: {
        sourceType: "realworks_object_match",
        sourceKey: { endsWith: ":price_changed" },
        mauticContactId: only ?? { not: null },
        createdAt: { gte: recent },
        status: "open",
        taskId: null,
        draftStatus: null,
        draftText: null,
      },
      select: {
        exchangeObjectId: true,
        mauticContactId: true,
        realworksSearcherId: true,
      },
    }),
  ]);
  const objects = prices.flatMap((p) =>
    p.exchangeObjectId ? [p.exchangeObjectId] : [],
  );
  const mutations = objects.length
    ? await prisma.realworksObjectMutation.findMany({
        where: {
          exchangeObjectId: { in: objects },
          receivedAt: { gte: recent, lte: now },
          mutationType: "price_changed",
        },
        select: {
          exchangeObjectId: true,
          mutationType: true,
          sourceMessageId: true,
          sourceDate: true,
          mutationDate: true,
          receivedAt: true,
          rawText: true,
          askingPrice: true,
        },
        orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      })
    : [];
  const sweep = lease?.value as SweepLease | null;
  const held = new Set([
    ...(sweep?.lastReviewIds ?? []),
    ...(sweep?.reviewIds ?? []),
  ]);
  const buyers = await purchaseChecks(
    searches.flatMap((s) =>
      s.mauticContactId && s.lastSyncedAt >= fresh ? [s.mauticContactId] : [],
    ),
    now,
  );
  const unique = searches.filter(
    (s) =>
      !buyers.has(s.mauticContactId!) &&
      s.clientEmail &&
      s.relationSystemId &&
      s.lastSyncedAt >= fresh &&
      !held.has(s.searcherId) &&
      !checks.some((r) => r.key === CHECK + s.id) &&
      searches.filter((t) => t.mauticContactId === s.mauticContactId).length ===
        1,
  );
  const contacts = unique.map((s) => s.mauticContactId!);
  const [results, messages, meetings, sources, preferences] = await Promise.all(
    [
      prisma.realworksSearchResult.findMany({
        where: {
          searcherId: { in: unique.map((s) => s.searcherId) },
          lastSyncedAt: { gte: fresh },
          OR: [
            { dateSent: { gte: recent } },
            { isLiked: false, dateSent: { lte: now } },
            { dateContactFormClicked: { gte: recent } },
            { exchangeObjectId: { in: objects } },
          ],
        },
        select: {
          searcherId: true,
          isLiked: true,
          searchResultStatus: true,
          dateSent: true,
          dateViewed: true,
          dateContactFormClicked: true,
          matchingPercentage: true,
          objectAddress: true,
          objectCity: true,
          objectPrice: true,
          exchangeObjectId: true,
        },
        orderBy: { exchangeObjectId: "asc" },
      }),
      prisma.waMessage.findMany({
        where: {
          conversation: { mauticContactId: { in: contacts } },
          createdAt: { gte: new Date(+now - 90 * DAY) },
          direction: "INBOUND",
        },
        select: {
          body: true,
          direction: true,
          createdAt: true,
          conversation: {
            select: {
              id: true,
              status: true,
              mauticContactId: true,
              waPhone: true,
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.agendaAfspraak.findMany({
        where: {
          mauticContactId: { in: contacts },
          agbegin: { gte: new Date(+now - 90 * DAY), lt: now },
          agstatus: "Definitief",
          aginactive: false,
        },
        select: {
          agbegin: true,
          agtype: true,
          aglocation: true,
          mauticContactId: true,
          project: {
            select: {
              id: true,
              projectStatus: true,
              cancelledAt: true,
              verbalAgreementAt: true,
              type: true,
              realworksId: true,
              contacts: {
                where: { role: "opdrachtgever" },
                select: { mauticContactId: true },
              },
              _count: { select: { proposals: true } },
            },
          },
        },
        orderBy: { agbegin: "desc" },
      }),
      prisma.marketObjectSource.findMany({
        where: { source: "realworks", sourceObjectId: { in: objects } },
        select: {
          sourceObjectId: true,
          marketObject: {
            select: {
              status: true,
              closedAt: true,
              lastSeenAt: true,
              lastMutationAt: true,
              sources: sourceSelection,
            },
          },
        },
      }),
      prisma.appSetting.findMany({
        where: { key: { in: contacts.map((id) => "wa_preferences:" + id) } },
        select: { key: true, value: true },
      }),
    ],
  );
  const interested = unique
    .filter((s) =>
      preferences.some((p) => p.key === "wa_preferences:" + s.mauticContactId),
    )
    .map((s) => s.searcherId);
  const related = results.filter((r) => interested.includes(r.searcherId));
  const alternatives = related.length
    ? await prisma.marketObjectSource.findMany({
        where: {
          source: "realworks",
          sourceObjectId: { in: related.map((r) => r.exchangeObjectId) },
        },
        select: {
          sourceObjectId: true,
          marketObject: {
            select: {
              status: true,
              closedAt: true,
              askingPrice: true,
              bedrooms: true,
              livingArea: true,
              sources: {
                where: { source: "realworks" },
                select: { sourceObjectId: true },
              },
            },
          },
        },
      })
    : [];
  const byId = new Map(
    alternatives
      .filter((a) => a.marketObject.sources.length === 1)
      .map((a) => [a.sourceObjectId, a.marketObject]),
  );
  const drops = new Map<string, ReturnType<typeof decrease>>();
  for (const m of mutations) {
    const obj = sources.find(
      (s) => s.sourceObjectId === m.exchangeObjectId,
    )?.marketObject;
    const amount = decrease(m.rawText, m.askingPrice);
    if (
      !amount ||
      !isCurrentListing(obj ?? null, m) ||
      !verifiedDay(m, m.receivedAt) ||
      amount.day < localDay(recent) ||
      amount.day > localDay(now) ||
      amount.day > localDay(m.receivedAt)
    )
      continue;
    drops.set(m.exchangeObjectId, amount);
  }
  const out = [];
  for (const s of unique) {
    const id = s.mauticContactId!,
      rs = results.filter(
        (r) =>
          r.searcherId === s.searcherId &&
          ((r.dateSent && (r.dateSent >= recent || r.isLiked === false)) ||
            (r.dateContactFormClicked && r.dateContactFormClicked >= recent) ||
            prices.some(
              (p) =>
                p.realworksSearcherId === s.searcherId &&
                p.exchangeObjectId === r.exchangeObjectId,
            )),
      );
    const wa = messages.filter((m) => m.conversation.mauticContactId === id);
    const appointments = meetings.filter((a) => a.mauticContactId === id);
    const sale = appointments.find(
      (a) =>
        a.agtype === "Bestaande Bouw" &&
        a.agbegin! >= new Date(+now - 30 * DAY) &&
        a.agbegin! < fresh &&
        a.project?.type === "VERKOOP" &&
        a.project.projectStatus === "LEAD" &&
        !a.project.cancelledAt &&
        !a.project.verbalAgreementAt &&
        !a.project._count.proposals &&
        a.project.contacts.some((c) => c.mauticContactId === id),
    );
    let drop: Drop | undefined;
    for (const r of rs) {
      const change = drops.get(r.exchangeObjectId);
      if (
        !change ||
        r.searchResultStatus !== "SENT" ||
        r.isLiked === false ||
        !prices.some(
          (p) =>
            p.exchangeObjectId === r.exchangeObjectId &&
            p.mauticContactId === id &&
            p.realworksSearcherId === s.searcherId,
        ) ||
        r.objectPrice !== change.price ||
        !r.objectAddress ||
        !r.objectCity ||
        !r.dateSent ||
        localDay(r.dateSent) >= change.day ||
        (r.dateViewed && localDay(r.dateViewed) >= change.day) ||
        r.matchingPercentage !== 100 ||
        !s.priceMax ||
        change.price > s.priceMax ||
        change.price < (s.priceMin ?? 0)
      )
        continue;
      const visited = appointments.some(
        (a) =>
          /bezichtig/i.test(a.agtype ?? "") &&
          localDay(a.agbegin!) < change.day &&
          mentions(a.aglocation || "", r.objectAddress!) &&
          mentions(a.aglocation || "", r.objectCity!),
      );
      if (!drop || visited)
        drop = {
          id: r.exchangeObjectId,
          ...change,
          address: r.objectAddress + " in " + r.objectCity,
          visited,
        };
    }
    const history = preferences.find((p) => p.key === "wa_preferences:" + id)
      ?.value as { events?: PreferenceEvent[] } | undefined;
    const events = history?.events ?? [];
    let alternativeMatch: Alternative | undefined;
    for (const pref of activePreferences(events)) {
      if (
        !["bedrooms", "living_space"].includes(pref.key) ||
        pref.polarity !== "want" ||
        typeof pref.value !== "number" ||
        !pref.quote
      )
        continue;
      const event = events.find((e) => e.preferences.includes(pref));
      if (!event || !event.sourceText.includes(pref.quote)) continue;
      const when = new Date(event.receivedAt);
      if (!Number.isFinite(+when) || when > now) continue;
      const field = pref.key === "bedrooms" ? "bedrooms" : "livingArea";
      for (const r of rs) {
        const property = byId.get(r.exchangeObjectId);
        if (
          !property ||
          property.status !== "active" ||
          property.closedAt ||
          !property.askingPrice ||
          !s.priceMax ||
          property.askingPrice > s.priceMax ||
          property.askingPrice !== r.objectPrice ||
          r.matchingPercentage !== 100 ||
          !r.dateSent ||
          r.dateSent <= when ||
          r.isLiked === false ||
          r.searchResultStatus !== "SENT"
        )
          continue;
        for (const earlier of rs.filter(
          (e) => e.isLiked === false && e.dateSent && e.dateSent < when,
        )) {
          const feature = improved(
            pref.key,
            pref.value,
            byId.get(earlier.exchangeObjectId)?.[field] ?? null,
            property[field],
          );
          if (feature)
            alternativeMatch = {
              object: r.exchangeObjectId,
              feature,
              when,
              previous: earlier.exchangeObjectId,
              wanted: pref.value,
            };
        }
      }
    }
    const input = {
      alternativeMatch,
      now,
      results: rs,
      messages: wa,
      sale: sale
        ? { project: sale.project!.id, when: sale.agbegin! }
        : undefined,
      drop,
      searcher: s.searcherId,
    };
    const round = rounds.find((r) => r.contactId === id);
    if (round) {
      if (
        round.sourceKey ===
        checkKey(id, s.searcherId, s.relationSystemId!, s.clientEmail!)
      ) {
        out.push({
          id,
          s,
          input: { ...input, priceOnly: false },
          key: round.sourceKey,
          cause: {
            key: round.sourceKey,
            title: "Zoekopdracht",
            body: round.body,
            project: undefined,
            when: round.createdAt,
            reason: round.evidence.slice(65),
            weight: 6,
          },
        });
      }
      continue;
    }
    const cause = choice({ ...input, name: "" });
    if (!cause) continue;
    const options = [{ cause, priceOnly: false }];
    // Keep an independently verified price change available when the general
    // question was already answered. Use its own source key and every normal guard.
    if (drop && !cause.key.startsWith("prijs/")) {
      const price = choice({ ...input, name: "", priceOnly: true });
      if (price) options.push({ cause: price, priceOnly: true });
    }
    for (const option of options) {
      const selected = option.cause;
      out.push({
        id,
        s,
        input: { ...input, priceOnly: option.priceOnly },
        cause: selected,
        key:
          "zoekadvies/" +
          id +
          "/" +
          (selected.key.startsWith("prijs/")
            ? selected.key
            : digest(selected.key)),
      });
    }
  }
  return out.sort(
    (a, b) =>
      b.cause.weight - a.cause.weight ||
      +b.cause.when - +a.cause.when ||
      a.id - b.id,
  );
}
type Candidate = Awaited<ReturnType<typeof shortlist>>[number];

export async function assess(item: Candidate, now: Date, attempt?: Attempt) {
  const { id, s, cause, input } = item,
    quiet = new Date(+now - 3 * DAY),
    rest = new Date(+now - 14 * DAY);
  const [move, review, task, draft, reply, action, alert] = await Promise.all([
    prisma.moveCase.findUnique({ where: { contactId: id } }),
    prisma.officeReview.findFirst({
      where: {
        contactId: id,
        kind: { not: "zoekadvies" },
        state: { in: ["open", "wachten", "controle", "rust", "goedgekeurd"] },
      },
      select: { id: true },
    }),
    prisma.task.findFirst({
      where: {
        OR: [
          { contactId: id },
          ...(input.sale ? [{ projectId: input.sale.project }] : []),
        ],
        status: { in: ["open", "bezig"] },
      },
      select: { id: true },
    }),
    prisma.followUpDraft.findFirst({
      where: {
        mauticContactId: id,
        OR: [
          {
            status: {
              in: ["draft", "approved", "sending", "uncertain", "failed"],
            },
          },
          { sentAt: { gte: rest } },
        ],
      },
      select: { id: true },
    }),
    prisma.waReplyDraft.findFirst({
      where: {
        mauticContactId: id,
        status: { in: ["pending", "ready", "failed", "uncertain", "sending"] },
      },
      select: { id: true },
    }),
    prisma.actionOpportunity.findFirst({
      where: {
        mauticContactId: id,
        OR: [
          { status: "picked_up" },
          {
            status: "open",
            OR: [{ draftStatus: { not: null } }, { taskId: { not: null } }],
          },
          { status: { in: ["done", "dismissed"] }, updatedAt: { gte: rest } },
        ],
      },
      select: { id: true },
    }),
    prisma.housingAlertRule.findFirst({
      where: { contactId: id, state: "active" },
      select: { id: true },
    }),
  ]);
  if (
    (move &&
      (!availableForViewing(move, now) ||
        move.state === "wachten" ||
        move.outcome === "Geen behoefte" ||
        move.updatedAt >= rest)) ||
    review ||
    draft ||
    task ||
    reply ||
    action ||
    alert
  )
    return null;
  if (cause.key.startsWith("prijs/") && input.drop && input.drop.id) {
    const match = await prisma.actionOpportunity.findFirst({
      where: {
        sourceKey:
          "realworks:" + s.searcherId + ":" + input.drop.id + ":price_changed",
        mauticContactId: id,
        status: "open",
        createdAt: { gte: rest },
        taskId: null,
        draftStatus: null,
        draftText: null,
      },
      select: { id: true },
    });
    if (!match) return null;
  }
  const wa = cause.key.startsWith("vraag/");
  const jid = input.messages[0]?.conversation.waPhone;
  const dest = wa
    ? { phone: "+" + jid?.split("@")[0] }
    : emailDigest(s.clientEmail!);
  if (typeof dest !== "string" && (!jid || toWhatsAppJid(dest.phone) !== jid))
    return null;
  const x = await serviceContext(id, dest, [], now, move, rest, false);
  if (
    x.systemId !== s.relationSystemId ||
    !x.recipient ||
    emailDigest(x.recipient) !== emailDigest(s.clientEmail!)
  )
    return null;
  const f = x.facts;
  if (x.searchId && x.searchId !== s.searcherId) return null;
  if (
    cause.key.startsWith("prijs/") &&
    input.drop &&
    x.rejected.has(input.drop.id)
  )
    return null;
  if (cause.key.startsWith("alternatief/") && input.alternativeMatch) {
    const a = input.alternativeMatch;
    if (
      !x.searchId ||
      !a.previous ||
      !f.wensen?.some(
        (w) =>
          w.onderwerp === a.feature &&
          w.richting === "gewenst" &&
          w.waarde === a.wanted &&
          w.datum === localDay(a.when),
      ) ||
      !x.rejected.has(a.previous) ||
      x.rejected.has(a.object)
    )
      return null;
  }
  if (
    f.agenda.some((a) => a.komend) ||
    f.openstaand.length ||
    (!attempt && f.contactmomenten.some((t) => t.timestamp >= quiet)) ||
    f.mail.some((m) => m.datum >= quiet) ||
    (!attempt && f.berichten.some((m) => m.datum >= quiet)) ||
    f.agenda.some((a) => a.datum! >= quiet) ||
    f.formulieren.some((a) => a.occurredAt >= quiet)
  )
    return null;
  if (
    (cause.project &&
      [...f.mail, ...f.berichten].some((m) => m.datum >= cause.when)) ||
    (cause.project && f.contactmomenten.some((t) => t.timestamp >= cause.when))
  )
    return null;
  const channel = x.advice.channelAdvice;
  if (channel === "Eerst controleren" || (channel === "WhatsApp" && !wa))
    return null;
  if (f.controleWoonwensen) return null;
  const feedback = f.zoekopvolging;
  if (cause.key.startsWith(checkPrefix)) {
    if (
      channel !== "E-mail" ||
      !x.code ||
      x.searchId !== s.searcherId ||
      feedback.controle ||
      f.aankoopdossiers.length ||
      hasContact(cause.when, x.lastContactAt, x.attempts, attempt) ||
      !cause.reason.startsWith("RW " + x.code + " ") ||
      now.getTime() - cause.when.getTime() > 90 * DAY ||
      (await prisma.realworksSearchResult.findFirst({
        where: {
          searcherId: s.searcherId,
          dateContactFormClicked: { gte: cause.when },
        },
        select: { id: true },
      }))
    )
      return null;
    return {
      key: item.key,
      id,
      name: x.code,
      channel,
      hash: digest([x.hash, item.key, x.code, cause.reason]),
      body: cause.body,
      title: cause.title,
      reason: cause.reason,
      project: undefined,
      window: !move || windowFits(move, now),
    };
  }
  const cutoff = +(feedback.besproken ?? 0);
  const freshAlternative = input.results.some(
    (r) =>
      r.exchangeObjectId === input.alternativeMatch?.object &&
      r.dateSent &&
      +r.dateSent > cutoff,
  );
  const shape = (c: NonNullable<ReturnType<typeof choice>> | null) =>
    c &&
    applySearchHistory(c, {
      summary: f.profielTerControle.zoekverleden,
      motives: f.profielTerControle.verhuismotiefControleren,
      wishes: f.wensen,
      budget: f.profielTerControle.budgetOpnieuwToetsen,
      previous: f.profielTerControle.eerdereZoekadviezen?.onderwerpen,
    });
  if (input.priceOnly) {
    const first = choice({ ...input, name: "", priceOnly: false });
    if (!first || shape(followThrough(first, feedback, now, freshAlternative)))
      return null;
  }
  const tailored = followThrough(
    choice({ ...input, name: "" })!,
    feedback,
    now,
    freshAlternative,
  );
  if (!tailored) return null;
  const proposal = shape(tailored);
  if (!proposal) return null;
  if (f.aanspreekvorm)
    proposal.body = proposal.body.replace(/^Goedendag,/, f.aanspreekvorm);
  const hash = digest([
    x.hash,
    input.results.map((r) => [
      r.exchangeObjectId,
      r.dateSent,
      r.isLiked,
      r.searchResultStatus,
    ]),
    move?.version,
    proposal.key,
    input.alternativeMatch,
    proposal.reason,
    proposal.body,
    s.searcherId,
    s.priceMin,
    s.priceMax,
    channel,
  ]);
  return {
    key: item.key,
    id,
    name: x.name,
    channel,
    hash,
    body: proposal.body,
    title: proposal.title,
    reason: proposal.reason,
    project: cause.project,
    window: !move || windowFits(move, now),
  };
}
