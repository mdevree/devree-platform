import test from "node:test";
import assert from "node:assert/strict";
import type { MarketObject, MarketObjectSource, PrismaClient, RealworksObjectMutation } from "@prisma/client";
import { ingestMutation } from "./marketMutationIngest";
import { currentListing, inMarketTransaction, mutationDay, parseMutationDate } from "./marketMutationOrder";
import type { ParsedRealworksMutation } from "./realworksMutations";

const date = (d: number) => new Date(Date.UTC(2026, 11, d));
const incoming: ParsedRealworksMutation = {
  mutationType: "new", mutationLabel: "Test", mutationDate: null,
  exchangeObjectId: "A", moveUrl: "", addressRaw: "Teststraat 1", street: "Teststraat",
  postcode: "1234AA", houseNumber: "1", city: "Teststad", objectKind: "Woonhuis",
  objectSubType: null, askingPrice: 300000, transactionPrice: null, rooms: null,
  bedrooms: null, livingArea: null, plotArea: null, buildYear: null, brokerName: null,
  brokerEmail: null, imageUrl: null, features: {}, rawText: "", rawHtml: "",
};

// In-memory delegates covering the real ingest, projection, queue and worker guard.
// No Prisma connection, mail, or live worker.
function fixture(tombstone?: Date, activeFrom = date(1)) {
  const sources = new Map<string, MarketObjectSource>();
  const history: RealworksObjectMutation[] = [];
  let object: MarketObject | undefined;
  let queued = 0;
  let completed = 0;
  const projection = () => object && { ...object, sources: [...sources.values()] };
  const tx = {
    realworksObjectMutation: {
      findUnique: ({ where }: { where: { sourceMessageId_exchangeObjectId_mutationType: RealworksObjectMutation } }) => {
        const key = where.sourceMessageId_exchangeObjectId_mutationType;
        return history.find((m) => m.sourceMessageId === key.sourceMessageId &&
          m.exchangeObjectId === key.exchangeObjectId && m.mutationType === key.mutationType);
      },
      create: ({ data }: { data: RealworksObjectMutation }) => {
        history.push(data);
        return data;
      },
      aggregate: () => ({ _min: { receivedAt: date(12), sourceDate: date(12) } }),
    },
    marketObjectSource: {
      findUnique: ({ where }: { where: { source_sourceObjectId: { sourceObjectId: string } } }) => {
        const source = sources.get(where.source_sourceObjectId.sourceObjectId);
        return source && { ...source, marketObject: projection() };
      },
      upsert: ({ create }: { create: MarketObjectSource }) => sources.set(create.sourceObjectId!, create),
    },
    marketObject: {
      findUnique: () => object,
      findUniqueOrThrow: projection,
      create: ({ data }: { data: MarketObject }) => (object = { ...data, id: "obj" }),
      update: ({ data }: { data: MarketObject }) => (object = { ...object, ...data }),
    },
    marketObjectTombstone: { findFirst: () => tombstone && { closedAt: tombstone } },
    actionOpportunity: { updateMany: ({ where }: { where: Record<string, unknown> }) => {
      assert.equal(where.sourceType, "realworks_object_match");
      assert.equal(where.status, "open");
      for (const field of ["taskId", "pickedUpAt", "draftStatus", "draftChannel", "draftText",
        "draftRequestedAt", "draftCompletedAt", "completedAt", "dismissedAt"]) assert.equal(where[field], null);
      return completed++;
    } },
    housingAlertRule: { findMany: () => [{ id: "rule", activeFrom }] },
    listingSearchJob: { createMany: () => queued++ },
  };
  const db = {
    ...tx,
    $transaction: (work: (client: typeof tx) => unknown, options: { isolationLevel: string }) => {
      assert.equal(options.isolationLevel, "Serializable");
      return work(tx);
    },
  } as unknown as PrismaClient;
  return {
    add: (mutationType: string, day: number | null, id = "A", message = "m" + history.length) =>
      ingestMutation(db, {
        ...incoming, exchangeObjectId: id, mutationType,
        mutationDate: day ? date(day).toISOString() : null,
        askingPrice: (day ?? 0) * 10000,
        transactionPrice: mutationType === "removed" ? 350000 : null,
      }, { sourceMessageId: message, sourceDate: date(12), sourceSubject: null, receivedAt: date(12) }),
    history, projection, effects: () => [queued, completed],
    current: (i: number) => currentListing(db, history[i]),
  };
}

test("oude aanmelding, afmelding en prijs raken een nieuwere melding noch de wachtrij", async () => {
  const f = fixture();
  await f.add("new", 5);
  await f.add("price_changed", 7);
  const before = f.projection();
  for (const kind of ["new", "withdrawn", "removed", "price_changed"]) {
    assert.equal(await f.add(kind, 4), "older");
  }
  assert.deepEqual(f.projection(), before);
  assert.deepEqual(f.effects(), [1, 0]);
  assert.equal(f.history.length, 6);
  assert.ok(await f.current(1));
  assert.equal(await f.current(0), null);
  assert.equal(await f.current(5), null);
});

test("afmelding blijft staan bij oude aanmelding, latere prijs en onbekende datum", async () => {
  const f = fixture();
  await f.add("removed", 6);
  const closed = f.projection();
  assert.equal(await f.add("new", 5), "older");
  assert.equal(await f.add("new", null), "unverified");
  assert.equal(await f.add("price_changed", 7), "closed");
  assert.deepEqual(f.projection(), closed);
  assert.deepEqual(f.effects(), [0, 1]);
  assert.equal(await f.current(1), null);
  assert.equal(await f.add("new", 7), "apply");
  assert.equal(f.projection()?.closedAt, null);
  assert.equal(f.projection()?.deleteAfter, null);
  assert.equal(f.projection()?.transactionPrice, null);
  assert.ok(await f.current(4));
});

test("gelijke dag geeft afmelding voorrang, ongeacht volgorde", async () => {
  for (const order of [["new", "price_changed", "withdrawn", "removed"], ["removed", "withdrawn", "price_changed", "new"]]) {
    const f = fixture();
    for (const type of order) await f.add(type, 6);
    assert.equal(f.projection()?.status, "removed");
    assert.equal(await f.current(order.indexOf("new")), null);
  }
});

test("een replay kan ook met gewijzigde mailinhoud de eerdere rij niet vervangen", async () => {
  const f = fixture();
  await f.add("new", 4);
  assert.equal(await f.add("new", 9, "A", "m0"), "replay");
  assert.equal(await f.add("new", 4), "same_day");
  assert.deepEqual(f.effects(), [1, 0]);
  assert.equal(f.history.length, 2);
  assert.equal(f.projection()?.askingPrice, 40000);
  assert.ok(await f.current(0));
  assert.equal(await f.current(1), null);
});

test("oude objectcode kan heraanmelding op hetzelfde adres niet intrekken", async () => {
  const f = fixture();
  await f.add("new", 2);
  await f.add("new", 5, "B");
  assert.equal(await f.add("withdrawn", 8), "other_listing");
  assert.equal(await f.add("price_changed", 9), "other_listing");
  assert.deepEqual(f.effects(), [2, 1]);
  assert.equal(await f.current(0), null);
  assert.ok(await f.current(1));
});

test("na opschoning geen herstel van oude mail of heropening door prijs", async () => {
  const f = fixture(date(5));
  assert.equal(await f.add("new", 4), "retained_closure");
  assert.equal(await f.add("new", 5), "retained_closure");
  assert.equal(await f.add("price_changed", 8), "retained_closure");
  assert.equal(f.history.length, 0);
  assert.equal(await f.add("new", 6), "apply");
  assert.equal(await f.add("new", 3, "A", "earlier"), "retained_closure");
  assert.equal(f.history.length, 1);
  assert.deepEqual(f.effects(), [1, 0]);
});

test("bronmaildatum wordt in Amsterdam geïnterpreteerd en onmogelijke datums vallen af", () => {
  const sourceDate = new Date("2026-07-01T22:30:00Z");
  assert.equal(mutationDay({ sourceDate, mutationDate: null, mutationType: "price_changed" }), "2026-07-02");
  assert.equal(mutationDay({ sourceDate, mutationDate: null, mutationType: "new" }), null);
  assert.equal(mutationDay({ sourceDate, mutationDate: date(4), mutationType: "new" }), "2026-12-04");
  assert.equal(parseMutationDate("2026-02-31T00:00:00.000Z"), null);
});

test("gelijktijdige insert of deadlock herleest binnen een begrensde transactie", async () => {
  let tries = 0;
  const db = { $transaction: (work: () => unknown) => work() } as unknown as PrismaClient;
  const result = await inMarketTransaction(db, async () => {
    if (++tries === 1) throw { code: "P2034" };
    if (tries === 2) throw { code: "P2002" };
    return "replay";
  });
  assert.equal(result, "replay");
  assert.equal(tries, 3);
  tries = 0;
  await assert.rejects(inMarketTransaction(db, async () => {
    tries++;
    throw Object.assign(new Error("conflict"), { code: "P2034" });
  }), /conflict/);
  assert.equal(tries, 4);
});

test("latere mail rechtvaardigt geen ongedateerde of toekomstige heropening na opschoning", async () => {
  const f = fixture(date(5));
  assert.equal(await f.add("new", null), "retained_closure");
  assert.equal(await f.add("new", 13), "retained_closure");
  assert.equal(f.projection(), undefined);
  assert.deepEqual(f.effects(), [0, 0]);
});

test("doorgestuurde aanmelding vóór activeringsdag geeft geen zoekmelding, dezelfde dag kan wel", async () => {
  const start = new Date("2026-12-04T23:45:00Z"); // 5 december om 00.45 in Amsterdam
  const older = fixture(undefined, start);
  assert.equal(await older.add("new", 4), "apply");
  assert.deepEqual(older.effects(), [0, 0]);
  const same = fixture(undefined, start);
  assert.equal(await same.add("new", 5), "apply");
  assert.deepEqual(same.effects(), [1, 0]);
  const beforeActivationTime = fixture(undefined, new Date("2026-12-12T10:00:00Z"));
  assert.equal(await beforeActivationTime.add("new", 12), "apply");
  assert.deepEqual(beforeActivationTime.effects(), [0, 0]);
});
