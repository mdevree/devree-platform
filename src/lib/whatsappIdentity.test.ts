import test from "node:test";
import assert from "node:assert/strict";
import { officeChatIdentity } from "./whatsappIdentity";

const outgoing = { waPhone: "31612345678@s.whatsapp.net", fromMe: true, waName: "De Vree Makelaardij" };
const known = { id: 8, name: "Anna Proef" };
const empty = { waName: null, mauticContactId: null };

test("uitgaand neemt nooit de afzender over en gebruikt alleen een unieke kaart", async () => {
  for (const waName of [outgoing.waName, "Medewerker", undefined]) {
    assert.deepEqual(await officeChatIdentity({ ...outgoing, waName }, null, async () => []), empty);
  }
  assert.deepEqual(await officeChatIdentity(outgoing, null, async number => {
    assert.equal(number, "+31612345678");
    return [known];
  }), { waName: known.name, mauticContactId: known.id });
  assert.deepEqual(await officeChatIdentity(outgoing, null, async () => [known, { ...known, id: 9 }]), empty);
});

test("inkomend herstelt lege chats en houdt kantoor uit de klantnaam", async () => {
  const incoming = { ...outgoing, fromMe: false, waName: "Anna" };
  assert.deepEqual(await officeChatIdentity(incoming, empty, async () => []), { ...empty, waName: "Anna" });
  assert.deepEqual(await officeChatIdentity({ ...incoming, waName: "DE VREE  MAKELAARDIJ." }, empty, async () => []), empty);
  assert.deepEqual(await officeChatIdentity(incoming, { ...empty, waName: outgoing.waName }, async () => [known]),
    { waName: known.name, mauticContactId: known.id });
  const fixed = { waName: "Gecontroleerd", mauticContactId: 7 };
  assert.deepEqual(await officeChatIdentity(incoming, fixed, async () => [known]), fixed);
});

test("een LID is geen nummer en een bestaande kaart wordt niet vervangen", async () => {
  let used = false;
  assert.deepEqual(await officeChatIdentity({ ...outgoing, waPhone: "31612345678@lid" }, null,
    async () => { used = true; return [known]; }), empty);
  assert.equal(used, false);
  assert.deepEqual(await officeChatIdentity(outgoing, { waName: outgoing.waName, mauticContactId: 9 }, async () => [known]),
    { waName: null, mauticContactId: 9 });
});
