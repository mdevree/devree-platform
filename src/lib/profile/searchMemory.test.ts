import test from "node:test";
import assert from "node:assert/strict";
import { advise } from "../office/channel";
import { DAY } from "../office/moveRules";
import {
  choice,
  followThrough,
  applySearchHistory,
} from "../office/searchSignals";
import {
  currentSearch,
  lastingPreferences,
  searchMemory,
} from "./searchMemory";
import { searchFeedback } from "./searchFeedback";
import { serviceMail } from "./serviceHistory";
const now = new Date("2026-12-29T11:00:00Z");
const before = (d: number) => new Date(+now - d * DAY);
const links = [{ searcherId: "s1", relationSystemId: "r1", lastSyncedAt: now }];
const result = {
  exchangeObjectId: "42",
  dateSent: before(600).toISOString(),
  isLiked: false,
  objectAddress: "Voorbeeld 21",
  objectCity: "Stad",
  searchResultStatus: "SENT",
};
const profile = {
  searcherId: "s1",
  type: "BUYING",
  status: "LOPEND",
  sourceDetails: {
    dateIn: "2024-02-01",
    dateLastChanged: "2026-12-24",
    properties: { numOfBedroomsFrom: 3 },
  },
  results: [result],
};
const search = { realworks: { searchers: [profile] } };
const active = currentSearch(search, links, "r1", now)!;
const empty = lastingPreferences({}, {}, undefined, now);
const data = { now, ai: {}, mail: [], wishes: empty, active };
const question =
  "Sluiten de woningen die u van ons ontvangt nog aan bij uw wensen?";
const generic = {
  key: "selectie/zoeker",
  reason: "controle",
  body: question,
  when: now,
  title: "Test",
  weight: 1,
};
const mail = (t: string, d: number) => ({
  id: d,
  direction: "ontvangen" as const,
  subject: "woning",
  text: t,
  at: before(d),
});
test("Only a unique fresh search from this relation supplies duration; no technical dates", () => {
  assert.ok(active);
  for (const other of [
    { status: "GESTOPT" },
    { type: "RENT" },
    { searcherId: "s2" },
    { sourceDetails: { dateLastChanged: "2024-12-29" } },
    { sourceDetails: { dateIn: "2027-01-03" } },
  ]) {
    assert.equal(
      currentSearch(
        { realworks: { searchers: [{ ...profile, ...other }] } },
        links,
        "r1",
        now,
      ),
      undefined,
    );
  }
  assert.equal(currentSearch(search, links, "r2", now), undefined);
  assert.equal(
    currentSearch(search, [...links, ...links], "r1", now),
    undefined,
  );
  assert.equal(
    currentSearch(
      search,
      [{ ...links[0], lastSyncedAt: before(2) }],
      "r1",
      now,
    ),
    undefined,
  );
});
test("A large Mautic search produces bounded counts without addresses, prices, raw mail or personal reasons", () => {
  const results = Array.from({ length: 3000 }, (_, i) => ({
    ...result,
    exchangeObjectId: String(i),
    objectAddress: "Verborgen " + i,
    isLiked: i % 2 === 0 ? false : null,
  }));
  const memory = searchMemory({
    ...data,
    active: {
      ...active,
      s: {
        ...profile,
        results: [
          ...results,
          results[0],
          {
            ...result,
            dateSent: before(1300).toISOString(),
            exchangeObjectId: "oud",
          },
        ],
      },
    },
    motivation: "Een garage vanwege privéomstandigheden",
    budget: "400000",
    mail: [mail("Ik wil een tuin, telefoonnummer 0612345678", 400)],
  });
  assert.equal(memory.summary?.afgewezen, 1500);
  assert.equal(memory.summary?.verzonden, 3000);
  assert.equal(memory.summary?.minSlaapkamers, 3);
  assert.equal(memory.summary?.ouderDan90DagenAfgewezen, 1500);
  assert.equal(memory.checks.budgetOpnieuwToetsen, true);
  const safe = JSON.stringify([memory.checks, memory.summary]);
  assert.ok(safe.length < 800);
  assert.doesNotMatch(safe, /Verborgen|400000|privé|0612345678/);
  assert.match(safe, /garage/);
  assert.match(safe, /tuin/);
});
test("Negative feedback needs an exact property and a valid date, no inference from a dislike", () => {
  assert.deepEqual(
    searchMemory(data).summary?.afwijzingOnderwerpenControleren,
    [],
  );
  const h = {
    adres: "Voorbeeld 21",
    datum: "2025-08-03",
    reden: "te weinig slaapkamers",
  };
  const evaluate = (row: object) =>
    searchMemory({ ...data, ai: { bekeken_woningen: [row] } }).summary
      ?.afwijzingOnderwerpenControleren;
  assert.deepEqual(evaluate(h), ["slaapkamers"]);
  for (const change of [
    { adres: "Voorbeeld 21A" },
    { datum: undefined },
    { datum: "2021-08-03" },
  ])
    assert.deepEqual(evaluate({ ...h, ...change }), []);
});
test("Only verified inbound mail yields an older topic; a later correction wins", () => {
  const old = mail("Ik zoek een garage.", 510);
  const read = (mail: (typeof old)[]) =>
    searchMemory({ ...data, mail }).summary?.oudereMailOnderwerpenControleren;
  assert.equal(read([old])?.[0].onderwerp, "garage");
  assert.deepEqual(read([mail("Garage hoeft niet meer.", 12), old]), []);
  assert.deepEqual(read([mail("Ik wil een tuin.", 1400)]), []);
});
const pref = {
  key: "garage",
  label: "Geheime details",
  operation: "set",
  polarity: "want",
};
const ev = {
  messageId: "one",
  receivedAt: before(540).toISOString(),
  source: "whatsapp",
  preferences: [pref],
};
test("Dated preference in both Mautic fields and the local mirror counts once; removal wins, conflict fails closed", () => {
  const one = lastingPreferences(
    { personalPreferences: [ev] },
    { zoekvoorkeuren_uit_gesprekken: [ev] },
    [ev],
    now,
  );
  assert.equal(one.values?.length, 1);
  assert.equal(one.values?.[0].onderwerp, "garage");
  assert.doesNotMatch(JSON.stringify(one.values), /Geheime/);
  const removal = {
    ...ev,
    messageId: "two",
    receivedAt: before(3).toISOString(),
    preferences: [{ ...pref, operation: "remove" }],
  };
  assert.deepEqual(
    lastingPreferences({ personalPreferences: [ev, removal] }, {}, [ev], now)
      .values,
    [],
  );
  assert.equal(
    lastingPreferences(
      { personalPreferences: [ev, removal], activePersonalPreferences: [pref] },
      {},
      undefined,
      now,
    ).conflict,
    true,
  );
  assert.equal(
    lastingPreferences(
      { personalPreferences: [ev] },
      {},
      [{ ...ev, source: "conflict" }],
      now,
    ).conflict,
    true,
  );
});
test("A long search changes a new question, without triggering a message or repeating an old one", () => {
  const { summary } = searchMemory(data);
  assert.equal(
    choice({ name: "", searcher: "s1", messages: [], results: [], now }),
    null,
  );
  assert.match(applySearchHistory(generic, { summary })!.body, /Wat miste/);
  assert.equal(
    applySearchHistory(generic, {
      summary,
      previous: ["Aansluiting van de zoekopdracht"],
    }),
    null,
  );
  const c = applySearchHistory(generic, {
    summary,
    wishes: [{ onderwerp: "garage" }],
  })!;
  assert.match(c.reason, /garage/);
  assert.doesNotMatch(c.body, /garage|2024|afgewezen/);
});
test("An old reply linked to this search rules out a repeated question but is not a fresh statement", () => {
  const notes = [
    {
      id: 1,
      type: "email",
      dateTime: before(459).toISOString(),
      text:
        "Email ontvangen\nVan: klant@example.org\nOnderwerp: Re: Uw zoektocht\n\nNog niets gevonden\n> " +
        question,
    },
  ];
  const history = [
    {
      updatedAt: before(460),
      title: "Selectie · X · E-mail",
      body: "Dag,\n\n" + question + "\n\nGroet",
    },
  ];
  const f = searchFeedback({
    now,
    history,
    profile: {},
    messages: [],
    calls: [],
    mail: serviceMail(notes, "klant@example.org", new Date(0)),
    notes,
    searchStart: active.start,
  });
  assert.equal(f.bevestigd, undefined);
  assert.ok(f.reactie);
  assert.equal(followThrough(generic, f, now), null);
});
test("Older days support recent behaviour but cannot by themselves override the channel", () => {
  const earlier = Array.from({ length: 10 }, (_, i) => ({
    channel: "WhatsApp" as const,
    at: before(720 + i),
  }));
  const messages = [1, 3].map((d) => ({
    createdAt: before(d),
    body: "Dank je wel",
    direction: "INBOUND",
  }));
  const base = { messages, calls: [], notes: [], confirmed: [], earlier };
  assert.equal(
    advise({ ...base, messages: [] }, "E-mail").channelAdvice,
    "E-mail",
  );
  assert.equal(
    advise({ ...base, earlier: Array(5).fill(earlier[0]) }, "E-mail")
      .channelAdvice,
    "E-mail",
  );
  assert.equal(advise(base, "E-mail").channelAdvice, "WhatsApp");
  assert.equal(
    advise(base, "E-mail", {
      preferredChannel: "Bellen",
      preferredWindow: null,
      preferenceAt: now,
    }).channelAdvice,
    "Bellen",
  );
});
test("An old purchase blocks the current search until an explicit restart. Contact opt-outs stay in force", () => {
  const check = (mail: ReturnType<typeof serviceMail>) =>
    searchFeedback({
      now,
      history: [],
      profile: {},
      messages: [],
      calls: [],
      mail,
      notes: [],
      searchStart: active.start,
    });
  const bought = mail("Wij hebben inmiddels een woning gekocht.", 470);
  const renewed = mail("Wij zijn weer op zoek naar een woning.", 9);
  assert.ok(check([bought, mail("Bedankt", 5)]).controle);
  assert.equal(check([bought, renewed]).controle, undefined);
  assert.ok(check([mail("Graag uitschrijven.", 410), renewed]).controle);
  assert.equal(
    check([mail("Ik ben nog op zoek naar een woning.", 460)]).bevestigd,
    undefined,
  );
});
test("A former search cannot personalize or end a new one even within 90 days", () => {
  const f = searchFeedback({
    now,
    history: [],
    profile: {},
    messages: [],
    calls: [],
    mail: [
      mail("Een woning gekocht", 15),
      mail("Ik ben nog op zoek naar een woning.", 10),
    ],
    notes: [],
    searchStart: before(5),
  });
  assert.equal(f.bevestigd, undefined);
  assert.equal(f.besproken, undefined);
  assert.equal(f.controle, undefined);
});
