import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const load = createRequire(__filename);
function stub(path: string, exports: unknown) {
  const id = load.resolve(path);
  load.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const msg = {
  id: "w",
  conversationId: "conv",
  evolutionMsgId: "provider",
  createdAt: new Date(),
  body: "Graag een tuin",
  direction: "INBOUND",
  conversation: { waPhone: "31611111111", mauticContactId: 42 },
};
let job = { messageId: "w", status: "pending", attempts: 0, retryAt: 0 };
let reads = 0,
  writes = 0,
  models = 0,
  fail = true;
const profile = {
  id: 42,
  aiProfile: '{"eigen":1}',
  zoekerData: '{"realworks":{"a":1}}',
};
stub("../contactProfileLock", {
  withProfileLock: (_k: string, f: () => unknown) => f(),
});
stub("../actionOpportunities", {
  refreshWhatsAppPreferenceContext: async () => {},
});
stub("../mautic", {
  getContactFull: async () => ({ ...profile }),
  searchContactByPhone: async () => ({ id: 42 }),
  updateContact: async (_id: number, data: Record<string, string>) => {
    writes++;
    if (fail) throw Error("offline");
    profile.aiProfile = data.ai_profiel_data;
    profile.zoekerData = data.zoeker_data;
    return { id: 42 };
  },
});
stub("../prisma", {
  prisma: {
    appSetting: {
      findUnique: async ({ where }: { where: { key: string } }) =>
        where.key === "wa_preference_scan"
          ? { value: { at: new Date(), id: "a" } }
          : null,
      findMany: async ({
        where,
      }: {
        where: { key: { startsWith: string } };
      }) =>
        where.key.startsWith === "wa_preference_job:" &&
        job.status === "pending"
          ? [{ key: "wa_preference_job:w", value: structuredClone(job) }]
          : [],
      update: async ({ data }: { data: { value: typeof job } }) => {
        job = structuredClone(data.value);
      },
      upsert: async () => ({}),
    },
    waMessage: {
      findMany: async () => [],
      findUnique: async () => {
        reads++;
        return msg;
      },
    },
  },
});
const { runPreferenceWorker } = load("../whatsappPreferenceWorker");
test("One WA analysis for repeated writes, retained unknown fields, no second analysis on replay", async (t) => {
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
  });
  global.fetch = async () => {
    models++;
    const preferences = [
      {
        key: "garden",
        value: true,
        label: "Tuin",
        hardRequirement: false,
        scope: "general",
        operation: "set",
        polarity: "want",
        confidence: 1,
        quote: msg.body,
      },
    ];
    return Response.json({
      output: [
        {
          content: [
            { type: "output_text", text: JSON.stringify({ preferences }) },
          ],
        },
      ],
    });
  };
  await runPreferenceWorker();
  assert.equal(job.attempts, 1);
  assert.equal(job.status, "pending");
  fail = false;
  job.retryAt = 0;
  await runPreferenceWorker();
  assert.equal(job.status, "processed");
  assert.equal(JSON.parse(profile.aiProfile).eigen, 1);
  assert.equal(JSON.parse(profile.zoekerData).realworks.a, 1);
  assert.equal(JSON.parse(profile.aiProfile).actuele_woonvoorkeuren.length, 1);
  job = { messageId: "w", status: "pending", attempts: 0, retryAt: 0 };
  await runPreferenceWorker();
  assert.equal(job.status, "processed");
  assert.equal(models, 1);
  assert.equal(writes, 2);
  assert.equal(reads, 6);
});
