import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_STATUSES,
  OTD_STATUSES,
  PIPELINE_STAGES_AANKOOP,
  PIPELINE_STAGES_TAXATIE,
  PIPELINE_STAGES_VERKOOP,
  STATUS_COLORS,
  STATUS_FLOW,
  TERMINAL_STATUSES,
  canRecordVerbalAgreement,
  getStatusLabel,
  projectProgressStages,
} from "./projectTypes";

const waiting = "MONDELING_AKKOORD";

test("mondeling akkoord heeft één eigen verkoopkolom en telt niet als getekend", () => {
  assert.equal(getStatusLabel(waiting, "VERKOOP"), "Mondeling akkoord – wacht op klant");
  assert.ok(ACTIVE_STATUSES.includes(waiting));
  assert.ok(!OTD_STATUSES.includes(waiting));
  assert.ok(PIPELINE_STAGES_VERKOOP.includes("OTD_VERSTUURD"));
  assert.ok(STATUS_FLOW.VERKOOP.includes(waiting));
  assert.equal(PIPELINE_STAGES_VERKOOP.filter((s) => s === waiting).length, 1);
  for (const stages of [STATUS_FLOW.AANKOOP, STATUS_FLOW.TAXATIE, PIPELINE_STAGES_AANKOOP, PIPELINE_STAGES_TAXATIE]) {
    assert.ok(!stages.includes(waiting));
  }
});

test("een verwachte opdracht is optioneel en bewijst geen eerdere stappen", () => {
  assert.deepEqual(projectProgressStages("VERKOOP", waiting), []);
  for (const status of ["LEAD", "OFFERTE_VERSTUURD", "OTD_ONDERTEKEND", "ACTIEF"]) {
    const stages = projectProgressStages("VERKOOP", status);
    assert.ok(!stages.includes(waiting));
    assert.equal(stages[stages.indexOf("OFFERTE_VERSTUURD") + 1], "OTD_ONDERTEKEND");
  }
  for (const type of ["AANKOOP", "TAXATIE"]) {
    assert.deepEqual(projectProgressStages(type, "LEAD"), STATUS_FLOW[type]);
  }
});

test("alleen bij een verkoop vóór ondertekening mag de wachtfase worden gekozen", () => {
  for (const status of [null, "LEAD", "GESPREK_GEPLAND", "OFFERTE_VERSTUURD"]) {
    assert.equal(canRecordVerbalAgreement("VERKOOP", status), true);
    assert.equal(canRecordVerbalAgreement("TAXATIE", status), false);
    assert.equal(canRecordVerbalAgreement("AANKOOP", status), false);
  }
  for (const status of ["OTD_ONDERTEKEND", "ACTIEF", "AFGEROND", "GEANNULEERD", "ONBEKEND"]) {
    assert.equal(canRecordVerbalAgreement("VERKOOP", status), false);
  }
});

const verkoopfasen = ["ONDER_BOD", "KOOPAKTE", "VERKOCHT_OV", "VERKOCHT"];

test("actieve verkoopfasen hebben per fase één kolom, label en projectbadge", () => {
  for (const stages of [STATUS_FLOW.VERKOOP, PIPELINE_STAGES_VERKOOP, ACTIVE_STATUSES]) {
    const start = stages.indexOf("ACTIEF");
    assert.deepEqual(stages.slice(start, start + 6), ["ACTIEF", ...verkoopfasen, "GEPASSEERD"]);
    for (const stage of verkoopfasen) assert.equal(stages.filter(s => s === stage).length, 1);
  }
  assert.deepEqual(verkoopfasen.map(stage => getStatusLabel(stage, "VERKOOP")), [
    "Onder bod", "Koopakte", "Verkocht onder voorbehoud", "Verkocht"
  ]);
  for (const stage of verkoopfasen) {
    assert.ok(STATUS_COLORS[stage]);
    assert.ok(!TERMINAL_STATUSES.includes(stage));
    assert.ok(!canRecordVerbalAgreement("VERKOOP", stage));
  }
  assert.ok(!PIPELINE_STAGES_VERKOOP.includes("AFGEROND"));
});

test("alleen verkoop krijgt bied- en verkoopfasen, aankoop behoudt de koopakte", () => {
  for (const stages of [STATUS_FLOW.AANKOOP, STATUS_FLOW.TAXATIE, PIPELINE_STAGES_AANKOOP, PIPELINE_STAGES_TAXATIE]) {
    for (const stage of ["ONDER_BOD", "VERKOCHT_OV", "VERKOCHT"]) {
      assert.ok(!stages.includes(stage));
    }
  }
  assert.ok(STATUS_FLOW.AANKOOP.includes("KOOPAKTE"));
  assert.ok(PIPELINE_STAGES_AANKOOP.includes("KOOPAKTE"));
  assert.ok(!STATUS_FLOW.TAXATIE.includes("KOOPAKTE"));
});

test("een verkoopstatus suggereert geen fictieve koopakte, bieding of voorbehoud", () => {
  for (const stage of verkoopfasen) {
    const flow = projectProgressStages("VERKOOP", stage);
    assert.deepEqual(flow, [stage, "GEPASSEERD", "AFGEROND"]);
  }
  for (const stage of ["ACTIEF", "GEPASSEERD", "AFGEROND"]) {
    assert.deepEqual(projectProgressStages("VERKOOP", stage).filter(s => verkoopfasen.includes(s)), []);
  }
});
