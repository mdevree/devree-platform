import test from "node:test";
import assert from "node:assert/strict";
import { serviceMail, mailSelection } from "./serviceHistory";
import { profileWishes, searchFeedback } from "./searchFeedback";
import { choice, followThrough } from "../office/searchSignals";
import { DAY } from "../office/moveRules";

const sent = new Date("2026-12-29T11:39:09Z"),
  at = new Date("2026-12-29T11:40:00Z");
const now = new Date(+at + 16 * DAY);
const question =
  "Sluiten de woningen die we u toesturen aan bij uw wensen, of wilt u iets aanpassen?";
const previous = {
  title: "Aansluiting van de zoekopdracht · Voorbeeld · E-mail",
  updatedAt: sent,
  body:
    "Goedendag,\n\n" + question + "\n\nMet vriendelijke groet,\nMelvin de Vree",
};
const profile = {
  situatie: {
    motivatie_aankoop: "Zoekt een woning; heeft nog niets gevonden.",
  },
};
const email = "klant@example.org";
function input(
  reply = "Nog niks gevonden helaas",
  subject = "Re: Uw zoektocht naar een woning",
  to = email,
) {
  const notes = [
    {
      id: 1,
      dateTime: at.toISOString(),
      type: "email",
      text:
        "📧 Email ontvangen - datum\nVan: " +
        email +
        "\nAan: kantoor@example.org\nOnderwerp: " +
        subject +
        "\n\n" +
        reply +
        "\n\nOp di 29 december schreef kantoor:\n> Goedendag,\n> " +
        question.replace("uw wensen", "uw\n> wensen") +
        "\n> Groet",
    },
  ];
  return {
    now,
    profile,
    mail: serviceMail(notes, to, new Date(0)),
    notes,
    messages: [],
    history: [previous],
    calls: [],
  };
}
const price = choice({
  now,
  searcher: "a",
  name: "",
  messages: [],
  results: [],
  drop: {
    day: "2027-01-13",
    address: "Test 1",
    old: 251000,
    price: 240000,
    visited: false,
    id: "p",
  },
})!;
test("Short answer and Mautic motivation describe one dated reply, never a new lead", () => {
  const i = input(),
    f = searchFeedback(i);
  assert.equal(i.mail[0].text, "Nog niks gevonden helaas");
  assert.equal(f.bevestigd?.profielBevestigt, true);
  assert.equal(f.bevestigd?.kanaal, "E-mail");
  assert.equal(f.reactie?.binnenMinuten, 2);
  assert.equal(f.profiel, undefined);
  assert.ok(!JSON.stringify(f).includes("Voorbeeld"));
  assert.equal(
    followThrough({ ...price, key: "selectie/ander" }, f, now),
    null,
  );
  assert.equal(
    followThrough({ ...price, key: "verkoop/a", project: "a" }, f, now),
    null,
  );
  assert.equal(
    followThrough({ ...price, key: "vraag/a", when: sent }, f, now),
    null,
  );
  const specific = followThrough(price, f, now)!;
  assert.match(specific.body, /nog op zoek was/);
  assert.match(specific.body, /Test 1/);
  assert.doesNotMatch(specific.body, /Mautic|minuten|2026|profiel/i);
  assert.match(specific.reason, /2026-12-29/);
  assert.equal(followThrough({ ...price, when: sent }, f, now), null);
  assert.equal(followThrough({ ...price, key: "alternatief/a" }, f, now), null);
  assert.match(
    followThrough({ ...price, key: "alternatief/a" }, f, now, true)!.body,
    /sindsdien/,
  );
});
test("Doubled profile and note do not count as separate replies; ambiguous sends have no timer", () => {
  const i = input();
  assert.deepEqual(
    searchFeedback({ ...i, mail: i.mail.concat(i.mail) }),
    searchFeedback(i),
  );
  assert.equal(
    searchFeedback({ ...i, history: [previous, previous] }).reactie,
    undefined,
  );
  assert.equal(
    searchFeedback({
      ...i,
      history: [
        { ...previous, body: previous.body.replace("woningen", "huizen") },
      ],
    }).reactie,
    undefined,
  );
  assert.equal(
    searchFeedback({ ...i, history: [{ ...previous, updatedAt: now }] })
      .reactie,
    undefined,
  );
  assert.equal(
    searchFeedback({
      ...i,
      history: [{ ...previous, title: "Vraag · X · WhatsApp" }],
    }).reactie,
    undefined,
  );
});
test("Wrong address, vacation message, unrelated short reply and quoted question are not evidence", () => {
  for (const item of [
    input(undefined, undefined, "other@example.org"),
    input(undefined, "Automatisch antwoord: Woning"),
    { ...input(undefined, "Re: Sleutel"), history: [] },
    input("Bedankt"),
    input(""),
    input("Nog niks gevonden helaas, bel mijn arts"),
  ]) {
    const f = searchFeedback(item);
    assert.equal(f.bevestigd, undefined);
    assert.doesNotMatch(followThrough(price, f, now)!.body, /nog op zoek was/);
  }
});
test("Profile is a hint only, including legacy motivation, not a basis for a customer claim", () => {
  const f = searchFeedback({
    ...input(),
    profile: {},
    motivation: "Nog op zoek",
    mail: [],
  });
  assert.ok(f.profiel);
  assert.equal(f.bevestigd, undefined);
  assert.equal(followThrough(price, f, now)?.body, price.body);
});
test("Reply expires, later conversation and conflicting channels invalidate personal language", () => {
  const i = input();
  for (const f of [
    searchFeedback({ ...i, calls: [{ timestamp: now }] }),
    searchFeedback({
      ...i,
      messages: [{ direction: "INBOUND", createdAt: at, body: "Andere vraag" }],
    }),
    searchFeedback({
      ...i,
      messages: [{ direction: "INBOUND", createdAt: now, body: "Bedankt" }],
    }),
    searchFeedback({ ...i, now: new Date(+at + 91 * DAY) }),
  ]) {
    assert.equal(f.bevestigd, undefined);
    assert.equal(followThrough(price, f, now)?.body, price.body);
  }
  assert.equal(
    followThrough(price, searchFeedback(i), new Date(+at + 31 * DAY))?.body,
    price.body,
  );
});
test("Stop or purchase blocks the draft, a negated purchase does not signal a purchase", () => {
  for (const f of [
    searchFeedback(input("We hebben een huis gekocht.")),
    searchFeedback({ ...input(), motivation: "Niet meer op zoek" }),
    searchFeedback(input("Graag afmelden")),
  ]) {
    assert.equal(followThrough(price, f, now), null);
  }
  const f = searchFeedback(input("Nog geen woning gevonden."));
  assert.ok(f.bevestigd);
  assert.equal(f.controle, undefined);
});
test("Only a clear inbound WhatsApp statement supplies a dated signal", () => {
  const msg = {
    body: "Ik ben nog op zoek naar een woning.",
    direction: "INBOUND",
    createdAt: now,
  };
  const i = { ...input(), mail: [], profile: {} };
  assert.equal(
    searchFeedback({ ...i, messages: [msg] }).bevestigd?.kanaal,
    "WhatsApp",
  );
  assert.equal(
    searchFeedback({ ...i, messages: [{ ...msg, direction: "OUTBOUND" }] })
      .bevestigd,
    undefined,
  );
});
test("One set of mirrored preferences, fallback when absent, no union on conflict", () => {
  const values = [{ key: "bedrooms", value: 3 }];
  const a = { activePersonalPreferences: values },
    b = { actuele_woonvoorkeuren: structuredClone(values) };
  for (const v of [
    profileWishes(a, b),
    profileWishes({}, b),
    profileWishes(a, {}),
  ])
    assert.deepEqual(v, { conflict: false, values });
  assert.deepEqual(profileWishes({ activePersonalPreferences: [] }, b), {
    conflict: true,
  });
});
test("A vague WhatsApp is not a housing statement. A later thanks suppresses repetition but cannot personalize", () => {
  const i = { ...input(), mail: [], profile: {} };
  const msg = {
    body: "Ik ben nog op zoek",
    direction: "INBOUND",
    createdAt: at,
  };
  assert.equal(searchFeedback({ ...i, messages: [msg] }).bevestigd, undefined);
  const f = searchFeedback({
    ...i,
    messages: [
      { ...msg, body: "Wij zoeken nog een woning." },
      { ...msg, body: "Dank je", createdAt: now },
    ],
  });
  assert.equal(f.bevestigd, undefined);
  assert.ok(f.besproken);
  assert.equal(
    followThrough({ ...price, key: "selectie/ander" }, f, now),
    null,
  );
  assert.equal(followThrough(price, f, now)?.body, price.body);
});
test("A new price change survives an answered sale question without overriding other stops", () => {
  const f = searchFeedback(input());
  const opts = {
    now,
    searcher: "a",
    name: "",
    messages: [],
    results: [
      {
        dateSent: new Date(+now - DAY),
        dateViewed: now,
        exchangeObjectId: "r",
        searchResultStatus: "SENT",
        isLiked: null,
        dateContactFormClicked: null,
        objectPrice: 240000,
        matchingPercentage: 100,
      },
    ],
    sale: { project: "project", when: sent },
    drop: {
      day: "2027-01-13",
      address: "Test 1",
      old: 251000,
      price: 240000,
      visited: false,
      id: "p",
    },
  };
  assert.ok(choice(opts)?.project);
  assert.equal(followThrough(choice(opts)!, f, now), null);
  assert.ok(
    followThrough(
      choice({ ...opts, priceOnly: true })!,
      f,
      now,
    )?.key.startsWith("prijs/"),
  );
  assert.equal(
    choice({
      ...opts,
      priceOnly: true,
      messages: [{ body: "Stop", direction: "INBOUND", createdAt: now }],
    }),
    null,
  );
});

test("Repeated imports do not crowd older correspondence out of context", () => {
  const [m] = input().mail;
  const old = { ...m, id: 5, at: sent, text: "Andere vraag" };
  assert.deepEqual(mailSelection([m, { ...m, id: 2 }, { ...m, id: 3 }, old]), [
    m,
    old,
  ]);
});
