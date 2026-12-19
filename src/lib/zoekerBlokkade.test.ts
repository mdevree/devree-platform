import test from "node:test";
import assert from "node:assert/strict";

test("1.21.3 cannot attach a later result page or a stale capture to a disputed owner", async () => {
  const context = globalThis as unknown as { prisma?: unknown };
  const old = context.prisma;
  let changes = 0;
  const changed = async () => {
    changes++;
    throw Error("unexpected write");
  };
  context.prisma = {
    realworksSearcher: {
      findUnique: async () => ({ id: "old", mauticContactId: 22 }),
      findMany: async () => [{ searcherId: "a" }],
      upsert: changed,
    },
    realworksSearchResult: { upsert: changed },
    appSetting: {
      findUnique: async () => ({ value: "owner" }),
      findMany: async (q: { where: { key: { startsWith: string } } }) =>
        q.where.key.startsWith === "rw-link-review:"
          ? [{ key: "rw-link-review:old" }]
          : [],
      deleteMany: changed,
      upsert: changed,
    },
  };
  try {
    const { ingestSearchers } = await import("./realworksSearcherSync");
    const detail = await ingestSearchers({ searchers: [{ id: "a" }] });
    const page = await ingestSearchers({
      results: [{ searcherId: "a", exchangeObjectId: "42" }],
    });
    for (const entry of [detail, page])
      assert.deepEqual(entry, {
        searchers: 0,
        results: 0,
        profiles: 0,
        profileWarnings: 1,
      });
    assert.equal(changes, 0);
  } finally {
    if (old === undefined) delete context.prisma;
    else context.prisma = old;
  }
});
