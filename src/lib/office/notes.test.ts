import { test } from "node:test";
import assert from "node:assert/strict";
import { draftFor, suggest, validFeedback, validSteps } from "./notes";
import { sellerText } from "./work";
import { decide, meaningfulMessage } from "./decisions";
const base = new Date("2026-12-08T14:30Z");
test("Afzonderlijke afspraak en belofte uit één notitie", () => {
  const { steps } = suggest(
    "Kijker wil overleggen en belt vrijdag zelf. Ik heb beloofd morgen voor twaalf uur de stukken van de aanbouw te mailen.",
    "",
    base,
  );
  assert.deepEqual(
    steps.map((s) => s.kind),
    ["wait", "promise"],
  );
  assert.equal(steps[0].due, "");
  assert.equal(steps[1].due, "2026-12-09T12:00");
  assert.equal(draftFor(steps[0]), "");
  assert.match(draftFor(steps[1]), /aanbouw/);
  assert.equal(validSteps(steps), true);
  assert.equal(validSteps([{ ...steps[0], due: "2026-12-05T10:00" }]), false);
});
test("Rust, twijfel en ontbrekende tijden", () => {
  const { steps } = suggest(
    "Niet meer bellen. Ik zal misschien mailen. Ik bel morgen.",
    "",
    base,
  );
  assert.deepEqual(
    steps.map((s) => s.kind),
    ["pause", "check", "promise"],
  );
  assert.ok(steps.every((s) => !s.due));
  assert.equal(meaningfulMessage("Dank je!"), false);
  assert.equal(meaningfulMessage("Wat is de VvE bijdrage?"), true);
});
test("Vrije tekst komt nooit in de verkopersupdate", () => {
  const { feedback } = suggest(
    "Meneer Jansen financiert 500000. Mooie tuin. Twijfel over de tuin.",
    "",
    base,
  );
  assert.deepEqual(feedback, ["tuin_plus", "tuin_min"]);
  assert.ok(!validFeedback(["Jansen"]));
  assert.ok(!validFeedback(["toString"]));
  assert.doesNotMatch(sellerText([feedback]), /Jansen|500000/);
  assert.match(sellerText([feedback, ["tuin_plus"]]), /2 kijkers/);
});
test("Goedgekeurde tekst na aanpassing weer open. Geen verzendactie", () => {
  const row = { state: "goedgekeurd", body: "a", kind: "seller" };
  assert.equal(decide(row, "bewaren", "b"), "open");
  assert.throws(() => decide(row, "afronden", "b"));
  assert.throws(() => decide({ ...row, state: "open" }, "afronden", "a"));
  assert.throws(() => decide(row, "stuur" as never, "a"));
  assert.throws(() => decide({ ...row, state: "rust" }, "goedkeuren", "b"));
});
