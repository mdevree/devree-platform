import test from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";
import { readExpectedSales } from "./expectedSales";

const now = new Date("2026-12-12T10:00Z");
const start = new Date("2026-10-10T22:15Z"); // 11 oktober in Nederland.
const later = new Date("2026-10-15T12:00Z");
const earlier = new Date("2026-10-10T22:14Z");
const owner = { mauticContactId: 42 };
const project = {
  id: "project",
  woningAdres: "Plein 7B",
  woningPostcode: "1234 ZZ",
  woningPlaats: "Testdam",
  verbalAgreementAt: start,
  contacts: [owner],
  proposals: [],
};
const listing = {
  exchangeObjectId: "12",
  street: "Plein",
  houseNumber: "7-B",
  postcode: "1234ZZ",
  city: "Testdam",
  mutationLabel: "Aangemeld per 12-10-2026",
  mutationType: "new",
  mutationDate: new Date("2026-10-12"),
  sourceDate: new Date("2026-10-13T04:30Z"),
  receivedAt: new Date("2026-11-02T10:12Z"),
  objectKind: "Woonhuis",
  objectSubType: null,
  brokerName: "Voorbeeld Makelaardij\n Testdam",
  askingPrice: 300000,
  transactionPrice: null,
  rawText: "Vraagprijs € 300.000,00 kosten koper. PRIVÉ",
};
const query = (rows: unknown[] = []) => ({ findMany: async () => rows });
function load(extra: object = {}, events: object[] = []) {
  const tx = {
    project: {
      findMany: async ({
        where,
        select,
      }: {
        where: object;
        select: { contacts: { where: object } };
      }) => {
        assert.deepEqual(where, {
          type: "VERKOOP",
          projectStatus: "MONDELING_AKKOORD",
          cancelledAt: null,
        });
        assert.deepEqual(select.contacts.where, { role: "opdrachtgever" });
        return [project];
      },
    },
    realworksMutationIngestRun: {
      findFirst: async () => ({ sourceDate: new Date(+now - 60000) }),
    },
    $queryRaw: async () => events,
    realworksObjectMutation: query(events),
    waMessage: query(),
    call: query(),
    appSetting: { findUnique: async () => null },
    officeChange: query(),
    ...extra,
  };
  return readExpectedSales(tx as unknown as Prisma.TransactionClient, now);
}
test("een mondeling akkoord zonder voorstel telt ook zonder nieuwe activiteit", async () => {
  const result = await load();
  assert.equal(result.count, 1);
  assert.equal(result.items[0].projectId, project.id);
  assert.deepEqual(result.items[0].signals, []);
  assert.equal((await load({ project: query() })).count, 0);
});
test("zonder betrouwbare registratiedatum wel tellen, nooit een verandering veronderstellen", async () => {
  const result = await load(
    {
      project: query([
        { ...project, verbalAgreementAt: null },
        { ...project, id: "ander", verbalAgreementAt: new Date(+now + 1) },
      ]),
    },
    [listing],
  );
  assert.equal(result.count, 2);
  assert(
    result.items.every((item) => item.warnings.length && !item.signals.length),
  );
});
test("alleen inkomende contacten na de eigen registratietijd, zonder inhoud of andere projectgesprekken", async () => {
  const call = {
    ...owner,
    projectId: project.id,
    timestamp: later,
    status: "ended",
    reason: "completed",
  };
  const result = await load({
    project: query([
      project,
      { ...project, id: "ander", verbalAgreementAt: later },
    ]),
    waMessage: {
      findMany: ({ where }: { where: { direction: string } }) => {
        assert.equal(where.direction, "INBOUND");
        return [earlier, start, later, new Date(+now + 1)].map((createdAt) => ({
          conversation: owner,
          createdAt,
          body: "PRIVÉ",
        }));
      },
    },
    call: {
      findMany: ({ where }: { where: { direction: string } }) => {
        assert.equal(where.direction, "inbound");
        return [
          call,
          { ...call, timestamp: earlier },
          { ...call, timestamp: start },
          { ...call, projectId: "vreemd" },
          { ...call, mauticContactId: 17 },
          { ...call, projectId: null, reason: "no-answer" },
        ];
      },
    },
  });
  assert.deepEqual(
    result.items[0].signals.map((s) => s.kind),
    ["whatsapp", "call", "call"],
  );
  assert.deepEqual(
    result.items[0].signals.map((s) => s.review),
    [true, false, true],
  );
  assert(!JSON.stringify(result).includes("PRIVÉ"));
  assert.deepEqual(result.items[1].signals, []);
});
test("alleen actie uit het vraaglog of acceptatie, geen paginaweergave of oude vraag", async () => {
  const p = {
    ...project,
    proposals: [
      { id: "p", acceptedAt: start, updatedAt: later, lastViewedAt: later },
      { id: "q", acceptedAt: now },
    ],
  };
  const result = await load({
    project: query([p]),
    officeChange: {
      findMany: ({
        where,
      }: {
        where: { action: object; domain: string; actor: string };
      }) => {
        assert.equal(where.domain, "opvolging");
        assert.equal(where.actor, "system");
        assert.deepEqual(where.action, {
          in: ["aangemaakt", "voorstelreactie gewijzigd"],
        });
        return [
          { source: "voorstel:p", createdAt: start, action: "aangemaakt" },
          {
            source: "voorstel:p",
            createdAt: later,
            action: "voorstelreactie gewijzigd",
          },
          { source: "voorstel:vreemd", createdAt: later, action: "aangemaakt" },
        ];
      },
    },
  });
  assert.deepEqual(
    result.items[0].signals.map((s) => s.at),
    [now.toISOString(), later.toISOString()],
  );
});

test("alleen nieuwe mutatiedagen van hetzelfde object bij een ander kantoor", async () => {
  const previous = {
    ...listing,
    mutationDate: new Date("2026-10-10"),
    mutationLabel: "Aangemeld per 10-10-2026",
  };
  for (const rows of [
    [previous],
    [{ ...listing, brokerName: "De Vree Makelaardij B.V." }],
    [{ ...listing, houseNumber: "7A" }],
    [{ ...listing, mutationDate: new Date("2026-10-11") }],
    [{ ...listing, sourceDate: earlier }],
    [{ ...listing, receivedAt: new Date(+now + 1) }],
    [previous, { ...listing, postcode: "5678 XX" }],
  ]) {
    assert.deepEqual((await load({}, rows)).items[0].signals, []);
  }
  const exact = (await load({}, [listing])).items[0].signals;
  assert.equal(exact.length, 1);
  assert.equal(exact[0].review, false);
  assert.equal(exact[0].at, listing.sourceDate.toISOString());
  assert(!JSON.stringify(exact).includes("PRIVÉ"));
  const relisted = (
    await load({}, [previous, { ...listing, exchangeObjectId: "24" }])
  ).items[0].signals;
  assert.equal(relisted[0].review, true);
  assert.equal(relisted[0].evidence?.length, 1);
  const closed = (
    await load({}, [
      previous,
      {
        ...listing,
        mutationType: "removed",
        mutationLabel: "Verkocht / Verhuurd per 12-10-2026",
      },
    ])
  ).items[0].signals;
  assert.equal(closed[0].review, true);
  assert.deepEqual(
    closed[0].evidence?.map((e) => e.type),
    ["removed"],
  );
});

test("onzekere koop, bronuitval en ontbrekende opdrachtgever zijn herkenbaar", async () => {
  const uncertain = await load(
    {
      project: query([{ ...project, contacts: [] }]),
      realworksMutationIngestRun: { findFirst: async () => null },
    },
    [listing],
  );
  assert.equal(uncertain.fresh, false);
  assert(uncertain.items[0].warnings.some((w) => w.includes("opdrachtgever")));
  assert.equal(uncertain.items[0].signals[0].review, true);
  const rent = await load({}, [{ ...listing, rawText: "Huurprijs per maand" }]);
  assert.equal(rent.items[0].signals[0].review, true);
});

test("uitgeschakelde registratie geeft een waarschuwing en geen veronderstelde reactie", async () => {
  const data = await load({
    project: query([
      {
        ...project,
        proposals: [
          {
            id: "p",
            acceptedAt: null,
            selectedRemarks: "privé",
            updatedAt: later,
          },
        ],
      },
    ]),
    appSetting: { findUnique: async () => ({ value: { questions: false } }) },
  });
  assert(data.items[0].warnings.some((w) => w.includes("voorstelvragen")));
  assert.deepEqual(data.items[0].signals, []);
});

test("exacte projectoproep zonder contact vraagt controle, ook zonder gekoppelde opdrachtgever", async () => {
  const call = {
    projectId: project.id,
    mauticContactId: null,
    timestamp: later,
    status: "ended",
    reason: "completed",
  };
  for (const contacts of [[], [owner]]) {
    const result = await load({
      project: query([{ ...project, contacts }]),
      call: {
        findMany: ({
          where,
        }: {
          where: { direction: string; OR: object[] };
        }) => {
          assert.equal(where.direction, "inbound");
          assert.deepEqual(where.OR, [
            { projectId: { in: [project.id] } },
            {
              projectId: null,
              mauticContactId: { in: contacts.map((c) => c.mauticContactId) },
            },
          ]);
          return [
            call,
            { ...call, timestamp: start },
            { ...call, timestamp: earlier },
            { ...call, projectId: null },
            { ...call, projectId: "vreemd" },
            { ...call, mauticContactId: 17 },
          ];
        },
      },
    });
    const row = result.items[0];
    assert.equal(row.signals.length, 1);
    assert.equal(row.signals[0].kind, "call");
    assert.equal(row.signals[0].review, true);
    assert.match(row.signals[0].summary, /zonder gekoppeld contact/);
    assert(
      row.warnings.some((w) => w.includes("niet als opdrachtgever gekoppeld")),
    );
    assert.equal(
      row.warnings.some((w) => w.includes("Geen gekoppelde opdrachtgever")),
      !contacts.length,
    );
  }
});
