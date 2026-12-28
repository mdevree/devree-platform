import test from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";

test("twee Realworks-vensters, verlies van antwoord, telefonie en gedeeld nummer", async (t) => {
  const globals = globalThis as typeof globalThis & { prisma?: PrismaClient };
  const before = globals.prisma;
  let busy = false,
    creates = 0,
    updates = 0,
    fail = false,
    lose = false;
  const active = new Set<string>(),
    tasks: { fieldValue: string }[] = [];
  const call = {
    id: "proef",
    direction: "inbound",
    callerNumber: "0612345678",
    destinationNumber: "",
    mauticContactId: null as number | null,
  };
  const tx = {
    $queryRaw: async () => [{ id: "lock" }],
    realworksTask: {
      findMany: async () => tasks,
      findFirst: async () => null,
      create: async ({ data }: { data: { fieldValue: string } }) =>
        tasks.push(data),
    },
    call: {
      findUnique: async () => call,
      update: async ({ data }: { data: { mauticContactId: number } }) =>
        Object.assign(call, data),
    },
    appSetting: {
      deleteMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in.forEach((k) => active.delete(k)),
    },
  };
  globals.prisma = {
    $executeRaw: async () => 1,
    appSetting: {
      findUnique: async () => ({ id: "lock" }),
      createMany: async ({ data }: { data: { key: string }[] }) => {
        if (data.some((k) => active.has(k.key))) throw Error("pending");
        data.forEach((k) => active.add(k.key));
      },
    },
    $transaction: async (fn: (ctx: typeof tx) => Promise<unknown>) => {
      assert.equal(
        busy,
        false,
        "waiting saves must not occupy the connection pool",
      );
      busy = true;
      try {
        return await fn(tx);
      } finally {
        busy = false;
      }
    },
  } as unknown as PrismaClient;
  const locks = globalThis as typeof globalThis & {
    contactReservations?: PrismaClient;
  };
  locks.contactReservations = globals.prisma;
  t.after(() => {
    delete locks.contactReservations;
  });
  t.after(() => {
    globals.prisma = before;
  });
  const { mappedContact, saveMappedContact } = await import("./contactSave");
  const { savePhoneContact } = await import("./phoneContactSave");
  type Contact = { id: number; fields: { all: Record<string, string> } };
  const cards: Contact[] = [];
  t.mock.method(globalThis, "fetch", async (raw: string, opt: RequestInit) => {
    const url = new URL(raw);
    if (url.pathname === "/oauth/v2/token")
      return Response.json({ access_token: "test", expires_in: 3600 });
    if (url.pathname === "/api/contacts") {
      if (fail) return new Response(null, { status: 503 });
      const q = url.searchParams;
      const hits = cards.filter((c) =>
        [...q.entries()].some(
          ([key, val]) =>
            key.endsWith("[col]") &&
            c.fields.all[val] === q.get(key.replace("[col]", "[val]")),
        ),
      );
      return Response.json({ contacts: hits, total: hits.length });
    }
    if (url.pathname === "/api/contacts/new") {
      creates++;
      await new Promise((done) => setTimeout(done, 15));
      if (lose) throw Error("timeout");
      const contact = {
        id: cards.length + 1,
        fields: { all: JSON.parse(String(opt.body)) },
      };
      cards.push(contact);
      return Response.json({ contact }, { status: 201 });
    }
    const contact = cards[Number(url.pathname.split("/")[3]) - 1];
    if (opt.method === "PATCH") {
      updates++;
      Object.assign(contact.fields.all, JSON.parse(String(opt.body)));
    }
    return Response.json({ contact });
  });
  const a = {
    firstname: "Anna",
    lastname: "Proef",
    systemid: "888",
    realworks_code: "333",
    mobile: "+31612345678",
    email: "test@example.invalid",
  };
  assert.equal(mappedContact({ email: "ongeldig" }), null);
  assert.equal((await saveMappedContact(a, true)).status, "preview");
  assert.equal(creates, 0);
  const results = await Promise.all([
    saveMappedContact(a),
    saveMappedContact({ ...a, otd_aanhef: "Mw." }),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    ["ok", "ok"],
  );
  assert.equal(creates, 1);
  assert.equal(updates, 1);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].fieldValue, "1");
  assert.equal(cards[0].fields.all.otd_aanhef, "Mw.");
  const otherHome = mappedContact({ systemid: "999", lastname: "Ander", _homePhone: "0612345678" });
  assert.ok(otherHome);
  assert.deepEqual(await saveMappedContact(otherHome, true), {
    status: "preview", method: "POST", mauticContactId: null, matchStrategy: "new",
    homeSkipped: "shared", homeField: undefined,
  });
  const phone = {
    firstname: "Anna",
    lastname: "Proef",
    phone: "06 12 34 56 78",
  };
  const first = await savePhoneContact(phone, { callId: "proef" });
  assert.equal(first.status, 409);
  if (!("review" in first.body)) throw Error("geen keuze");
  assert.equal(first.body.canSeparate, false);
  assert.equal(
    (
      await savePhoneContact(phone, {
        callId: "proef",
        review: first.body.review,
        selected: 1,
      })
    ).status,
    200,
  );
  assert.equal(call.mauticContactId, 1);
  assert.equal(
    (await savePhoneContact(phone, { callId: "proef" })).status,
    409,
  );
  const partner = { ...phone, firstname: "Piet" };
  const review = await savePhoneContact(partner, {});
  if (!("review" in review.body)) throw Error("geen keuze");
  assert.equal(
    (
      await savePhoneContact(partner, {
        review: review.body.review,
        different: true,
      })
    ).status,
    200,
  );
  assert.equal(cards[1].fields.all.phone, a.mobile);
  assert.equal(
    (
      await savePhoneContact(partner, {
        review: review.body.review,
        different: true,
      })
    ).status,
    409,
  );
  fail = true;
  await assert.rejects(savePhoneContact(phone, {}));
  fail = false;
  lose = true;
  const other = { firstname: "Test", email: "ander@example.invalid" };
  await assert.rejects(saveMappedContact(other), /timeout/);
  lose = false;
  await assert.rejects(saveMappedContact(other), /pending/);
  assert.equal(creates, 3);
  cards.push({ ...cards[0], id: 3 });
  assert.equal((await saveMappedContact(a)).status, "error");
});
