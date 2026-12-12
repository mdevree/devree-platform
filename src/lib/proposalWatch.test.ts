import test from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";
import {
  inspectProposal,
  openWatchOffer,
  proposalHolds,
  readProposalWatch,
  watchSourceFresh,
} from "./proposalWatch";

const now = new Date("2026-12-12T10:00:00Z");
const offer = {
  id: "voorstel",
  status: "OPEN",
  createdAt: new Date("2026-09-11T22:15Z"),
  expiresAt: new Date("2026-10-12T00:00Z"),
  acceptedAt: null,
  revokedAt: null,
  selectedRemarks: null,
  documensoDocumentId: null,
  documensoEnvelopeId: null,
  documensoSigningUrl: null,
};
const project = {
  id: "project",
  woningAdres: "Voorbeeldstraat 23B",
  woningPostcode: "1234 ZZ",
  woningPlaats: "TESTDAM",
  realworksId: null,
  proposals: [offer],
  contacts: [{ mauticContactId: 42 }],
};
type Mutation = Parameters<typeof inspectProposal>[2][number];
const listing: Mutation = {
  exchangeObjectId: "18",
  street: "Voorbeeldstraat",
  houseNumber: "23-B",
  postcode: "1234zz",
  city: "Testdam",
  mutationLabel: "Aangemeld per 01-10-2026",
  mutationType: "new",
  mutationDate: new Date("2026-10-01"),
  sourceDate: new Date("2026-10-02T03:00Z"),
  receivedAt: new Date("2026-11-29T04:14Z"),
  objectKind: "Appartement",
  objectSubType: null,
  brokerName: "Voorbeeld Makelaardij\n Testdam",
  askingPrice: 300000,
  transactionPrice: null,
  rawText: "Vraagprijs € 300.000,00 kosten koper. PRIVÉ",
};
const sold: Mutation = {
  ...listing,
  mutationType: "removed",
  mutationDate: new Date("2026-10-10"),
  mutationLabel: "Verkocht / Verhuurd per 10-10-2026",
  transactionPrice: 315000,
  sourceDate: new Date("2026-10-20T03:00Z"),
  receivedAt: new Date("2026-10-20T05:30Z"),
};
const inspect = (...rows: Mutation[]) =>
  inspectProposal(project, offer, rows, now, true);

test("latere ontvangst van oude aanmelding en dubbele afmelding veranderen de volgorde niet", () => {
  const item = inspect(
    { ...sold, receivedAt: new Date("2026-11-01") },
    listing,
    sold,
  );
  assert.equal(item.state, "signal");
  assert.equal(item.expired, true);
  assert.deepEqual(
    item.evidence.map((e) => e.type),
    ["new", "removed"],
  );
  assert.equal(item.evidence[1].receivedAt, sold.receivedAt.toISOString());
  assert.equal(item.evidence[0].broker, "Voorbeeld Makelaardij");
  assert(!JSON.stringify(item).includes("PRIVÉ"));
});

test("postcode, volledige toevoeging, plaats en straat zijn alle vereist", () => {
  for (const change of [
    { postcode: "1235 ZZ" },
    { houseNumber: "23" },
    { houseNumber: "23A" },
    { city: "Testdorp" },
    { street: "Voorbeeldweg" },
  ]) {
    assert.equal(inspect({ ...listing, ...change }).state, "none");
  }
  assert.equal(inspect({ ...listing, houseNumber: "23 b" }).state, "signal");
  assert.equal(
    inspectProposal(
      { ...project, woningAdres: "Voorbeeldstraat 23-2" },
      offer,
      [listing],
      now,
      true,
    ).state,
    "review",
  );
});

test("eigen kantoor, heraanmelding, conflicterend nummer en gemengde kantoren", () => {
  const own = { ...listing, brokerName: "De Vree Makelaardij B.V." };
  assert.equal(inspect(own).state, "own");
  for (const other of [
    own,
    { ...sold, exchangeObjectId: "222" },
    { ...sold, postcode: "9999 XY" },
    { ...sold, brokerName: null },
    { ...sold, brokerName: "Andere makelaar" },
    {
      ...listing,
      mutationDate: new Date("2026-10-02"),
      mutationLabel: "Aangemeld per 02-10-2026",
    },
  ]) {
    assert.equal(inspect(listing, other).state, "review");
  }
});

test("Nederlandse kalenderdag van linkaanmaak, bronmoment, actualiteit en chronologie", () => {
  const same = {
    ...listing,
    mutationDate: new Date("2026-09-12"),
    mutationLabel: "Aangemeld per 12-09-2026",
  };
  assert.equal(inspect(same).state, "review");
  assert.equal(
    inspect({
      ...same,
      mutationDate: new Date("2026-09-11"),
      mutationLabel: "Aangemeld per 11-09-2026",
    }).state,
    "none",
  );
  for (const change of [
    { sourceDate: null },
    { mutationDate: null },
    { mutationLabel: "Aangemeld per 02-10-2026" },
    { receivedAt: new Date("2026-10-01") },
    { sourceDate: new Date("2026-09-29") },
    { receivedAt: new Date("2026-12-20") },
  ]) {
    assert.equal(inspect({ ...listing, ...change }).state, "review");
  }
  assert.equal(watchSourceFresh(new Date(+now - 48 * 3600000), now), false);
  assert.equal(watchSourceFresh(new Date(+now + 1), now), false);
  assert.equal(watchSourceFresh(null, now), false);
  assert.equal(
    inspectProposal(project, offer, [listing], now, false).state,
    "review",
  );
});

test("koopbewijs en wooneenheid, zonder vertrouwen op enkel een vraagprijs", () => {
  for (const change of [
    { objectKind: "Garage" },
    { objectSubType: "Parkeerplaats" },
    { objectKind: null },
    { rawText: "Vraagprijs € 300.000" },
    { rawText: "Huurprijs per maand, kosten koper" },
    { askingPrice: null },
  ]) {
    assert.equal(inspect({ ...listing, ...change }).state, "review");
  }
  const header = {
    ...listing,
    objectKind: listing.mutationLabel,
    rawText:
      listing.mutationLabel +
      "\n Appartement (Portiekflat)\n" +
      listing.rawText,
  };
  assert.equal(inspect(header, sold).state, "signal");
});

test("intrekking of wijziging na afmelding is geen verkoopsignaal", () => {
  const withdrawal = {
    ...sold,
    mutationLabel: "Ingetrokken per 10-10-2026",
    mutationType: "withdrawn",
  };
  const price = {
    ...sold,
    mutationDate: null,
    mutationLabel: "Prijswijziging",
    mutationType: "price_changed",
  };
  assert.equal(inspect(listing, withdrawal).state, "review");
  assert.equal(inspect(listing, price, sold).state, "review");
  assert.equal(inspect(listing, price).state, "signal");
  assert.equal(
    inspect(listing, sold, { ...sold, transactionPrice: 320000 }).state,
    "review",
  );
});

test("de laatste link telt, ook een eerdere ondertekening of een eerdere contractaanvraag blokkeert", () => {
  const revoked = { ...offer, id: "ander", status: "REVOKED" };
  assert.equal(
    openWatchOffer({ ...project, proposals: [revoked, offer] }),
    null,
  );
  assert.equal(
    openWatchOffer({ ...project, proposals: [{ ...offer, revokedAt: now }] }),
    null,
  );
  assert.deepEqual(proposalHolds(project, new Set()), []);
  for (const change of [
    { status: "ACCEPTED" },
    { status: "ACCEPTING" },
    { acceptedAt: now },
    { documensoEnvelopeId: "e" },
    { documensoDocumentId: 7 },
    { documensoSigningUrl: "link" },
    { status: "OPEN" },
  ]) {
    assert(
      proposalHolds(
        { ...project, proposals: [offer, { ...revoked, ...change }] },
        new Set(),
      ).length,
    );
  }
  assert(proposalHolds(project, new Set(["signed:voorstel"])).length);
  assert(proposalHolds({ ...project, contacts: [] }, new Set()).length);
});

test("leeslaag beperkt zich tot open verkoop en signaleert werk bij project of opdrachtgever", async () => {
  const find = (...rows: unknown[]) => ({ findMany: async () => rows });
  const base = {
    realworksMutationIngestRun: {
      findFirst: async () => ({ sourceDate: new Date(+now - 1000) }),
    },
    project: {
      findMany: async ({
        where,
      }: {
        where: { projectStatus?: string; type: string; cancelledAt: null };
      }) => {
        assert.equal(where.type, "VERKOOP");
        assert.equal(where.cancelledAt, null);
        if (where.projectStatus)
          assert.equal(where.projectStatus, "OFFERTE_VERSTUURD");
        return [project];
      },
    },
    $queryRaw: async () => [listing],
    realworksObjectMutation: find(listing),
    appSetting: find(),
    task: find(),
    officeReview: find(),
    agendaAfspraak: find(),
    followUpDraft: find(),
    call: find(),
    waConversation: find(),
  };
  const load = async (extra: object) =>
    (
      await readProposalWatch(
        { ...base, ...extra } as unknown as Prisma.TransactionClient,
        now,
      )
    ).items[0];
  assert.equal((await load({})).state, "signal");
  const owner = { mauticContactId: 42, projectId: null };
  for (const change of [
    { task: find({ projectId: project.id }) },
    { officeReview: find({ contactId: 42, state: "rust" }) },
    { agendaAfspraak: find({ ...owner, agbegin: new Date(+now + 1) }) },
    {
      agendaAfspraak: find({
        ...owner,
        agbegin: new Date(+now - 60000),
        agend: new Date(+now + 1),
      }),
    },
    { followUpDraft: find(owner) },
    { call: find({ ...owner, timestamp: now }) },
    { waConversation: find({ ...owner, lastMessageAt: now }) },
    { appSetting: find({ key: "signed:voorstel" }) },
  ]) {
    const row = await load(change);
    assert.equal(row.state, "review");
    assert(row.blockers.length > 0);
  }
});

test("oudere open link bij een gesloten laatste voorstel blijft zichtbaar zonder marktsignaal", async () => {
  const empty = { findMany: async () => [] };
  for (const status of ["REVOKED", "ACCEPTED", "ERROR"]) {
    const closing = {
      ...offer,
      id: "later",
      createdAt: new Date("2026-10-15"),
      status,
    };
    const data = { ...project, proposals: [closing, offer] };
    const tx = {
      realworksMutationIngestRun: {
        findFirst: async () => ({ sourceDate: now }),
      },
      project: { findMany: async () => [data] },
      task: empty,
      officeReview: empty,
      appSetting: empty,
      agendaAfspraak: empty,
      followUpDraft: empty,
      call: empty,
      waConversation: empty,
      $queryRaw: async () =>
        assert.fail("Geen mutaties ophalen voor een verouderde link"),
    } as unknown as Prisma.TransactionClient;
    const { items } = await readProposalWatch(tx, now);
    assert.equal(items.length, 1);
    assert.equal(items[0].state, "review");
    assert.equal(items[0].proposalId, offer.id);
    assert.equal(items[0].linkConflict, true);
    assert.match(items[0].reason, /oudere link/);
    assert.equal(items[0].evidence.length, 0);
  }
});
