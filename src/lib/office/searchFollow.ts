import { purchaseChecks, buyerReason } from "./buyer";
import type { OfficeReview } from "@prisma/client";
import { prisma } from "../prisma";
import { Hold } from "../profile/serviceContext";
import { reviewEmail } from "../listingSearch";
import { assess, shortlist } from "./searchCandidates";
import { dateStep, followPrefix, logStep, visibleSteps } from "./searchCheck";
import { revise, Stale } from "./work";
import { localDay } from "./time";

export async function inspectFollow(row: OfficeReview, now: Date) {
  const [binding, channel, stamp] = row.evidence.split("|");
  const attempt = channel ? { channel, at: Number(stamp) } : undefined;
  if (
    ["na_poging", "eindcontrole"].includes(row.state) !== !!attempt ||
    (attempt &&
      (!Number.isSafeInteger(attempt.at) ||
        !["tel", "wa"].includes(attempt.channel) ||
        attempt.at < +row.createdAt ||
        attempt.at > +now))
  )
    return false;
  const parent = await prisma.officeReview.findUnique({
    where: { id: row.sourceKey.slice(followPrefix.length) },
  });
  if (
    !row.contactId ||
    !parent ||
    parent.state !== "verzonden" ||
    parent.contactId !== row.contactId ||
    parent.kind !== "zoekadvies" ||
    parent.sourceKey !== binding
  )
    return false;
  const other = await prisma.officeReview.findFirst({
    where: {
      contactId: row.contactId,
      kind: "zoekadvies",
      id: { notIn: [row.id, parent.id] },
      updatedAt: { gte: parent.updatedAt },
    },
  });
  if (other) return false;
  const item = (
    await shortlist(now, row.contactId, [
      { ...parent, createdAt: parent.updatedAt },
    ])
  ).find((x) => x.key === parent.sourceKey);
  if (!item) return false;
  try {
    const c = await assess(item, now, attempt);
    return (
      !!c &&
      c.window &&
      parent.evidence.slice(65).includes("RW " + c.name + " ")
    );
  } catch (e) {
    if (e instanceof Hold) return false;
    throw e;
  }
}

export async function scanFollow(now: Date) {
  const rows = await prisma.officeReview.findMany({
    where: {
      kind: "zoekadvies",
      sourceKey: { startsWith: followPrefix },
      state: {
        in: ["reactietermijn", "na_poging", "kanaalcheck", "eindcontrole"],
      },
    },
  });
  const buyers = await purchaseChecks(
    rows.flatMap((r) => (r.contactId ? [r.contactId] : [])),
    now,
  );
  let errors = 0;
  for (const row of rows) {
    if (row.contactId && buyers.get(row.contactId) === buyerReason) {
      try {
        await prisma.$transaction((tx) =>
          revise(tx, row, "Kantoor", "aankoop bevestigd", {
            state: "afgehandeld",
          }),
        );
      } catch {
        errors++;
      }
      continue;
    }
    const due = dateStep(row.state, row.updatedAt, now);
    if (!due && !visibleSteps.includes(row.state)) continue;
    try {
      const clear = await inspectFollow(row, now);
      if (clear && !due) continue;
      const state = !clear
        ? "dossiercheck"
        : row.state === "na_poging"
          ? "eindcontrole"
          : "kanaalcheck";
      await prisma.$transaction((tx) =>
        revise(tx, row, "Kantoor", "controle tweede kanaal", { state }),
      );
    } catch {
      errors++;
    }
  }
  return errors;
}

export function followReason(
  r: Pick<OfficeReview, "state" | "createdAt" | "body">,
) {
  const start = "E-mail " + localDay(r.createdAt) + ". ";
  if (r.state === "dossiercheck")
    return (
      start +
      "Controle nodig wegens contact of gewijzigde gegevens. Pauzeer deze ronde en bekijk het dossier."
    );
  if (r.state === "eindcontrole")
    return (
      start +
      r.body +
      " Controleer de actuele Realworks-historie en zoekopdracht. Stilte is geen afmelding. Alleen de zoekopdracht eventueel handmatig beëindigen. Bewaar de relatie."
    );
  return (
    start +
    "Controleer eerst correspondentie, nummer, toestemming en kanaalafspraken in Realworks. Bel hoogstens eenmaal of gebruik een bestaand, passend WhatsApp-gesprek. Zonder geschikt kanaal de ronde sluiten."
  );
}
export async function decideFollow(
  row: OfficeReview,
  d: Record<string, unknown>,
) {
  const state = logStep(row, d);
  const now = new Date();
  const evidence =
    state === "na_poging"
      ? row.evidence +
        "|" +
        (d.cmd === "gebeld_geen_gehoor" ? "tel" : "wa") +
        "|" +
        now.getTime()
      : row.evidence;
  if (
    state === "na_poging" &&
    !(await inspectFollow({ ...row, state, evidence }, now))
  ) {
    await prisma.$transaction((tx) =>
      revise(tx, row, reviewEmail, "contact controleren", {
        state: "dossiercheck",
      }),
    );
    throw new Stale();
  }
  // Only a human can record an actual attempt. Nothing here contacts a customer or changes Realworks.
  await prisma.$transaction((tx) =>
    revise(tx, row, reviewEmail, String(d.cmd), {
      state,
      evidence,
      ...(state === "na_poging"
        ? {
            body:
              (d.cmd === "gebeld_geen_gehoor"
                ? "Gebeld zonder gehoor"
                : "Handmatig geappt") +
              " op " +
              localDay(new Date()) +
              ".",
          }
        : {}),
    }),
  );
  return { ok: true };
}
