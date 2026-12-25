import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { searchProgress, type SearchEvidence } from "./searchProgress";
import { renderBriefing } from "./briefing";

const base: SearchEvidence = {
  call_ref: "first",
  happened: new Date("2026-12-24T11:00:00Z"),
  latest: new Date("2026-12-25T09:00:00Z"),
  checked_at: null,
  stage: "waiting",
  project_id: null,
  relaxed: BigInt(1),
  same_area: 1,
  priority_promise: 1,
  similar: 1,
  received_via: null,
};
test("Gekoppelde afspraak, status en losstaande toezeggingen", () => {
  const progress = searchProgress(base)!;
  assert.match(progress.preference!, /zonder haast in dezelfde omgeving/);
  assert.match(progress.lines.join(" "), /Controleer de woning/);
  assert.match(progress.lines.join(" "), /als eerste/);
  const linked = searchProgress({ ...base, project_id: "auto" })!;
  assert.match(linked.priority!, /bij welke woning/);
  assert.match(linked.lines.join(" "), /Controleer de woning/);
  const existing = searchProgress({
    ...base,
    stage: "active_review",
    checked_at: new Date(),
  })!;
  assert.match(existing.description, /meest recente woonwensen/);
  assert.doesNotMatch(existing.title, /Nieuwe inschrijving/);
  assert.match(progress.similar!, /vergelijkbaar/);
  assert.equal(searchProgress(base, { id: "first", project: "ander" }), null);
  assert.equal(searchProgress(base, { id: "later", project: null }), null);
  assert.equal(searchProgress({ ...base, stage: "registered" }), null);
  assert.equal(searchProgress({ ...base, stage: "received" }), null);
  assert.equal(searchProgress({ ...base, stage: "untrusted" }), null);
  for (const via of ["mail", "whatsapp"]) {
    const next = searchProgress({
      ...base,
      stage: "received",
      received_via: via,
    })!;
    assert.match(next.description, /aan zet/);
    assert.match(next.title, /ontvangen/);
    assert.doesNotMatch(next.title, /nog niet/);
  }
  const done = searchProgress({
    ...base,
    stage: "registered",
    checked_at: new Date(),
  })!;
  assert.match(done.title, /actief in Realworks/);
  assert.doesNotMatch(
    done.lines.join(" "),
    /woonwensen nog|controleer inschrijving/i,
  );
  assert.ok(done.priority);
  for (const stage of ["restriction", "recheck", "verify_reply"]) {
    const stop = searchProgress({ ...base, stage })!;
    assert.equal(stop.priority, null);
    assert.equal(stop.similar, null);
    assert.equal(stop.preference, null);
  }
});
test("Afspraak en contactbeperkingen behouden voorrang op de belkaart", () => {
  const e = {
    upcoming: { agtype: "Taxatie", agbegin: base.latest },
    previous: null,
    searching: false,
    lastMessage: null,
    lastCall: base.happened,
    progress: searchProgress(base)!.lines,
  };
  const card = renderBriefing({ ...e, restricted: false });
  assert.match(card[0], /Taxatie/);
  assert.equal(card.length, 3);
  assert.match(card[1], /Woonwensen/);
  const protectedCard = renderBriefing({ ...e, restricted: true });
  assert.match(protectedCard[0], /beperkingen/);
  assert.doesNotMatch(protectedCard.join(" "), /Woonwensen/);
});
const load = createRequire(__filename);
function stub(path: string, exports: unknown) {
  const id = load.resolve(path);
  load.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
let allowed = false,
  reads = 0;
let rows = [base];
stub("../auth", { auth: async () => ({ user: { id: "desk" } }) });
stub("../pbx/spraakView", {
  speechAccess: async () => ({ shared: allowed ? "allowed" : null }),
});
stub("../prisma", {
  prisma: {
    $queryRaw: async () => {
      reads++;
      return rows;
    },
  },
});
const { GET } = load("../../app/api/calls/progress/route");
const get = (id = "41") =>
  GET(new Request("https://example.test/api/calls/progress?contact=" + id));
test("Afgeschermde klantkaart geeft geen sleutels of broninhoud vrij", async () => {
  assert.equal((await get()).status, 403);
  assert.equal(reads, 0);
  allowed = true;
  assert.equal((await get("41xyz")).status, 400);
  const res = await get();
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const text = await res.text();
  assert.match(text, /zonder haast/);
  assert.doesNotMatch(text, /first|project_id|call_ref/);
  rows = [base, base];
  assert.equal(await (await get()).json(), null);
});
