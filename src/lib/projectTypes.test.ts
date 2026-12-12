import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_STATUSES,
  OTD_STATUSES,
  PIPELINE_STAGES_AANKOOP,
  PIPELINE_STAGES_TAXATIE,
  PIPELINE_STAGES_VERKOOP,
  STATUS_FLOW,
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
