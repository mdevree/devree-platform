import type { Prisma, PrismaClient, MarketObject, MarketObjectSource, RealworksObjectMutation } from "@prisma/client";

type Source = Pick<MarketObjectSource, "sourceObjectId" | "lastSeenAt" | "rawPayload">;
type Projection = Pick<MarketObject, "lastMutationAt" | "lastSeenAt" | "closedAt" | "status"> & { sources: Source[] };
type Event = Pick<RealworksObjectMutation, "sourceMessageId" | "exchangeObjectId" | "mutationType" | "mutationDate" | "sourceDate">;
export const sourceSelection = {
  where: { source: "realworks" },
  select: { sourceObjectId: true, lastSeenAt: true, rawPayload: true },
};

// A linked task, draft or prior decision belongs to the office.
export const untouchedOpportunity = {
  sourceType: "realworks_object_match",
  status: "open",
  taskId: null,
  pickedUpAt: null,
  draftText: null,
  draftRequestedAt: null,
  draftCompletedAt: null,
  draftStatus: null,
  draftChannel: null,
  completedAt: null,
  dismissedAt: null,
};

const localDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit",
});

// A parsed mutationDate is a calendar date represented at UTC midnight.
// A mail header is an instant. Arrival time never proves chronological order.
export function mutationDay(event: Pick<Event, "mutationDate" | "sourceDate" | "mutationType">) {
  if (event.mutationDate) return event.mutationDate.toISOString().slice(0, 10);
  return event.mutationType === "price_changed" && event.sourceDate ? localDay.format(event.sourceDate) : null;
}

export function verifiedDay(event: Event, receivedAt: Date) {
  const day = mutationDay(event);
  return day && day <= localDay.format(receivedAt) ? day : null;
}

// Calendar dates have no time of day. On the activation date the existing
// mail and arrival timestamps must still independently pass their checks.
export function listingDayEligible(event: Event & { receivedAt: Date }, activeFrom: Date) {
  const day = verifiedDay(event, event.receivedAt);
  return event.mutationType === "new" && !!day && day >= localDay.format(activeFrom);
}

export function parseMutationDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value.slice(0, 10) ? date : null;
}

function payload(source?: Source) {
  const value = source?.rawPayload;
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function currentDay(object: Projection) {
  return [object.closedAt, object.lastMutationAt]
    .flatMap((date) => date ? [date.toISOString().slice(0, 10)] : [])
    .sort().at(-1);
}

function owner(object: Projection) {
  if (object.sources.length <= 1) return object.sources[0];
  const day = currentDay(object);
  const versions = object.sources.filter((s) => day && payload(s).mutationDay === day);
  if (versions.length) return versions.length === 1 ? versions[0] : undefined;
  // Legacy writes set the exact same lastSeenAt on both rows. Fail closed on ties.
  const legacy = object.sources.filter((s) => +s.lastSeenAt === +object.lastSeenAt);
  return legacy.length === 1 ? legacy[0] : undefined;
}

const priority = new Map([["new", 1], ["price_changed", 2], ["withdrawn", 3], ["removed", 4]]);

export function mutationDecision(object: Projection | null, event: Event) {
  const day = mutationDay(event);
  if (!day || !priority.has(event.mutationType)) return "unverified";
  if (!object) return "apply";
  const previous = currentDay(object);
  if (previous && day < previous) return "older";
  const source = owner(object);
  if (object.sources.length && source?.sourceObjectId !== event.exchangeObjectId &&
      !(event.mutationType === "new" && previous && day > previous)) return "other_listing";
  if (event.mutationType === "price_changed" && (object.closedAt || object.status !== "active")) return "closed";
  if (!previous && (object.closedAt || object.status !== "active")) return "unverified";
  if (previous === day) {
    const priorType = object.status === "active" ? String(payload(source).mutationType) : object.status;
    if (priority.get(event.mutationType)! <= (priority.get(priorType) ?? 2)) return "same_day";
  }
  return "apply";
}

// The immutable history also contains late, duplicate and superseded messages.
// Only the precise message written into the current projection can trigger work.
export function isCurrentListing(object: Projection | null, event: Event) {
  if (!object || object.status !== "active" || object.closedAt ||
      !["new", "price_changed"].includes(event.mutationType)) return false;
  const source = owner(object);
  const version = payload(source);
  return source?.sourceObjectId === event.exchangeObjectId &&
    version.sourceMessageId === event.sourceMessageId && version.mutationType === event.mutationType &&
    mutationDay(event) === currentDay(object);
}

export async function currentListing(db: Prisma.TransactionClient, event: Event) {
  const source = await db.marketObjectSource.findUnique({
    where: { source_sourceObjectId: { source: "realworks", sourceObjectId: event.exchangeObjectId } },
    include: { marketObject: { include: { sources: sourceSelection } } },
  });
  const object = source?.marketObject ?? null;
  return isCurrentListing(object, event) ? object : null;
}

// Serialize lookup + insert as well as updates. InnoDB may abort one writer
// on a concurrent address/source insert. Re-read all state on every attempt.
export async function inMarketTransaction<T>(db: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(work, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 3 || !error || typeof error !== "object" || !("code" in error) ||
          !["P2034", "P2002"].includes(String(error.code))) throw error;
      await new Promise((resolve) => setTimeout(resolve, (10 + Math.random() * 20) * 2 ** attempt));
    }
  }
}
