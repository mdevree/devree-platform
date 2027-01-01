import test from "node:test";
import assert from "node:assert/strict";
import { buyerObservation } from "./buyerObservation";
import {
  buyerBlocks,
  buyerReason,
  roleReason,
  signingReason,
  ambiguousReason,
} from "./buyer";
import { applySearchHistory, choice } from "./searchSignals";
import { searchFeedback } from "../profile/searchFeedback";
import { DAY } from "./moveRules";

const now = new Date("2027-01-01T10:00:00Z");
const before = (d: number) => new Date(+now - d * DAY);
const p = {
  id: "p",
  realworksId: "SE12345",
  realworksSystemId: "9999999",
  realworksProjectSystemId: "12345",
  projectStatus: "ACTIEF",
  cancelledAt: null,
};
const fields = {
  objectcode: p.realworksId,
  _systemid: p.realworksSystemId,
  lisrcode: "123456",
  lisstbuyer: "123457",
  lisstbuyer_input: "123457",
  lisstbuypa: "123458",
  lisstate: "1",
  capturedAt: before(2).toISOString(),
  lisstbuyer_result: "Privé",
  lisstprice: "EUR",
};
test("Separate buyer evidence, no client details or seller role, retry safe", () => {
  const r = buyerObservation(fields, p, now)!;
  assert.equal(r.payload.keys.length, 2);
  assert.doesNotMatch(JSON.stringify(r.payload), /123457|123458|Privé|EUR/);
  assert.equal(
    buyerObservation({ ...fields, lisstprice: "changed" }, p, now)?.payloadHash,
    r.payloadHash,
  );
  assert.equal(
    buyerObservation({ ...fields, lisstbuypa: "123457" }, p, now)?.payload.keys
      .length,
    1,
  );
});
test("Do not guess identities from address, partial forms, inconsistent keys, rental or cancelled listing", () => {
  for (const patch of [
    { lisstbuyer: "" },
    { lisstbuyer_input: "123459" },
    { lisstbuypa: fields.lisrcode },
    { lisrcode: "" },
    { objectcode: "SE44444" },
    { _systemid: "43" },
    { lisnr: "SE55555" },
    { project_systemid: "64" },
    { lisstate: "11" },
    { lisstate: "6", lisstate_label: "Verhuurd" },
    { lissalecon_label: "per maand" },
    { capturedAt: "geen datum" },
  ])
    assert.equal(buyerObservation({ ...fields, ...patch }, p, now), undefined);
  assert.equal(
    buyerObservation(fields, { ...p, projectStatus: "GEANNULEERD" }, now),
    undefined,
  );
});
test("No inference from anonymous bids, interest, seller roles or signing alone", () => {
  const evidence = (kind: string, d = 3) => ({
    kind,
    contactId: 5,
    at: before(d),
  });
  for (const kind of [
    "Overeenstemming",
    "viewing_only",
    "opdrachtgever",
    "opened",
  ])
    assert.equal(buyerBlocks([evidence(kind)], now).size, 0);
  for (const [kind, reason] of [
    ["confirmed", buyerReason],
    ["signing", signingReason],
    ["linked", roleReason],
    ["ambiguous", ambiguousReason],
  ]) {
    assert.equal(buyerBlocks([evidence(kind)], now).get(5), reason);
    assert.equal(
      buyerBlocks([evidence("resume", 1), evidence(kind)], now).size,
      0,
    );
  }
  assert.equal(
    buyerBlocks(
      [
        evidence("confirmed", 380),
        evidence("signing"),
        evidence("viewing_only", 0),
      ],
      now,
    ).get(5),
    buyerReason,
  );
  assert.equal(
    buyerBlocks([evidence("confirmed", 2), evidence("resume", 2)], now).get(5),
    buyerReason,
  );
  assert.equal(
    buyerBlocks([evidence("confirmed", 1), evidence("resume", 2)], now).get(5),
    buyerReason,
  );
});
test("A purchase outside 90 days remains relevant until a clear new request", () => {
  const input = {
    now,
    profile: {},
    mail: [],
    history: [],
    notes: [],
    calls: [],
  };
  const m = {
    createdAt: before(390),
    body: "Wij hebben een huis gekocht.",
    direction: "INBOUND",
  };
  assert.ok(searchFeedback({ ...input, messages: [m] }).controle);
  assert.equal(
    searchFeedback({ ...input, searchStart: before(15), messages: [m] })
      .controle,
    undefined,
  );
  assert.equal(
    searchFeedback({ ...input, messages: [{ ...m, direction: "OUTBOUND" }] })
      .controle,
    undefined,
  );
  assert.equal(
    searchFeedback({
      ...input,
      messages: [
        m,
        {
          ...m,
          createdAt: before(1),
          body: "We zijn opnieuw op zoek naar een woning.",
        },
      ],
    }).controle,
    undefined,
  );
});
test("Activity alone is not useful, a specific preference gives the check a purpose", () => {
  const results = [1, 2, 3].map((i) => ({
    exchangeObjectId: String(i),
    dateSent: before(5),
    dateViewed: before(i),
    searchResultStatus: "SENT",
    isLiked: null,
    dateContactFormClicked: null,
    objectPrice: 200000,
    matchingPercentage: 99,
  }));
  const c = choice({ now, results, searcher: "z", messages: [], name: "" })!;
  assert.equal(applySearchHistory(c, {}), null);
  assert.ok(applySearchHistory(c, { wishes: [{ onderwerp: "tuin" }] }));
});
