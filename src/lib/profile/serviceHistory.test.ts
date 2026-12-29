import { test } from "node:test";
import assert from "node:assert/strict";
import {
  serviceMail,
  relevantMeeting,
  reviewContactRequest,
  mailSelection,
  serviceAgenda,
  mentions,
  officeSummary,
} from "./serviceHistory";
import { advise } from "../office/channel";
const email = "test@example.org";
const now = new Date("2026-12-29T11:00:00Z");
const note = (id: number, incoming: boolean, body: string) => ({
  id,
  type: "email",
  dateTime: new Date(+now - id * 60000).toISOString(),
  text:
    "📧 Email " +
    (incoming ? "ontvangen" : "verzonden") +
    " - datum\n" +
    (incoming ? "Van: " : "Aan: ") +
    email +
    "\nOnderwerp: Woning\n\n" +
    body,
});
test("Alleen eigen woorden van de klant tellen mee voor de voorkeur", () => {
  const rows = serviceMail(
    [
      note(
        5,
        true,
        "Liever via WhatsApp.\n\nOp dinsdag schreef kantoor:\n> Automatisch antwoord. Bel mij.",
      ),
      {
        ...note(4, true, "Ik zoek een woning"),
        text: note(4, true, "Ik zoek een woning").text.replace(
          "Onderwerp: Woning",
          "Onderwerp: Automatisch antwoord",
        ),
      },
      note(3, false, "Bel me"),
      note(1, false, "Bel me"),
      note(2, false, "Bel me"),
      note(6, false, "Bel me"),
    ],
    email,
    new Date(0),
  );
  assert.equal(rows[0].direction, "verzonden");
  const selected = mailSelection(rows);
  assert.equal(selected.length, 4);
  assert.equal(selected.at(-1)?.text, "Liever via WhatsApp.");
  const signals = {
    notes: [],
    calls: [],
    confirmed: [],
    messages: [],
    incomingMail: rows.find((m) => m.direction === "ontvangen")?.text,
  };
  assert.equal(advise(signals, "E-mail").channelAdvice, "WhatsApp");
  assert.equal(
    advise({ ...signals, confirmed: ["Graag terugbellen"] }, "E-mail")
      .channelAdvice,
    "Eerst controleren",
  );
});
test("Onbevestigde afzender en citaten leveren geen wens", () => {
  const items = serviceMail(
    [note(1, true, "Graag terugbellen")],
    "ander@example.org",
    new Date(0),
  );
  assert.deepEqual([items[0].direction, items[0].text], ["onbekend", ""]);
  assert.equal(
    serviceMail([note(2, true, "> Graag terugbellen")], email, new Date(0))[0]
      .text,
    "",
  );
});
test("Controle gebruikt het hele huisnummer en de eerstvolgende geldige afspraak", () => {
  const m = {
    agtype: "Bezichtiging",
    agstatus: "Definitief",
    aglocation: "Proef 10",
    agbegin: now,
  };
  const a = serviceAgenda(
    [
      { ...m, agbegin: new Date(+now + 30000) },
      { ...m, agbegin: new Date(+now - 60000) },
      { ...m, agstatus: "Geannuleerd" },
      { ...m, agstatus: "Voorlopig", agbegin: new Date(+now + 1000) },
    ],
    now,
  );
  assert.ok(reviewContactRequest("Over deze woning niet meer appen"));
  assert(!relevantMeeting([{ ...m, agtype: "Taxatie" }], ["Proef 12"]));
  assert(relevantMeeting(a.future, ["Proef 12"]));
  assert.equal(a.agenda.length, 3);
  assert.equal(a.agenda[0].status, "Voorlopig");
  assert.equal(a.agenda[2].komend, false);
  assert.match(officeSummary([], a), /nog controleren/);
  assert.ok(
    mentions(
      "Afspraak bij A.M.  de Jongstraat 34, morgen",
      "A.M. de Jongstraat 34",
    ),
  );
  for (const t of [
    "Proef 101",
    "Proef 10A",
    "Proef 10 A",
    "Proef 10-1",
    "Zijproef 10",
  ])
    assert(!mentions(t, "Proef 10"));
});
