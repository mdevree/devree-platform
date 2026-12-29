import test from "node:test";
import assert from "node:assert/strict";
import type { OfficeReview } from "@prisma/client";
import { prisma } from "../prisma";
import { nextStep } from "./searchReview";
import {
  confirmRequest,
  sendSearch,
  target,
  tokensFor,
} from "./searchDelivery";
import standard from "../../../scripts/move/realworks-standaard.json";
import { Stale } from "./work";

const chat = {
  id: "chat",
  waPhone: "31600000000@s.whatsapp.net",
  mauticContactId: 99,
  status: "OPEN",
};
const item = {
  key: "zoekadvies/99/test",
  id: 99,
  cause: { key: "vraag/test" },
  input: { messages: [{ conversation: chat }] },
  s: { clientEmail: "test@example.invalid", relationSystemId: null },
} as unknown as Parameters<typeof sendSearch>[2];
const row = {
  id: "fixture",
  contactId: 99,
  version: 2,
  kind: "zoekadvies",
  state: "signaal",
  sourceKey: item.key,
  evidence: "hash controle",
  body: "oud",
} as OfficeReview;
const wa = target(item, "WhatsApp")!,
  mail = target(item, "E-mail")!;
const current = (channel: string) =>
  ({
    id: 99,
    key: item.key,
    hash: "hash",
    window: true,
    channel,
  }) as Parameters<typeof sendSearch>[3];
const input = {
  ...wa,
  id: row.id,
  version: 2,
  checked: true,
  cmd: "versturen",
  body: "Een aangepaste tekst.",
};
test("Per-channel consent binds contact, exact destination, subject and version", () => {
  assert.equal(nextStep(row, input), "verzenden");
  for (const patch of [
    { cmd: "akkoord" },
    { id: "andere" },
    { version: 1 },
    { recipient: "niet" },
    { channel: "E-mail" },
    { subject: "ander" },
    { checked: false },
    { body: "" },
    { body: "{contactfield=email}" },
  ])
    assert.throws(() => confirmRequest(row, { ...input, ...patch }, wa), Stale);
  for (const state of [
    "akkoord",
    "herzien",
    "verzenden",
    "onzeker",
    "verzonden",
  ])
    assert.throws(() => nextStep({ ...row, state }, input), Stale);
  assert.equal(
    nextStep(row, { ...input, cmd: "akkoord", body: row.body }),
    "akkoord",
  );
  assert.equal(target(item, "Bellen"), null);
});
test("Standard email uses one edited signature, supports plain text and has one blind copy", () => {
  const tokens = tokensFor(
    "Uw zoektocht",
    "Goedendag,\n\nTest & controle\nTweede regel\n\nMet vriendelijke groet,\nMelvin de Vree",
  );
  const html = standard.customHtml.replace("{dvtekst}", tokens.dvtekst);
  assert.equal(html.match(/Melvin de Vree/g)?.length, 1);
  assert.match(html, /Test &amp; controle<br \/>Tweede regel/);
  assert.equal(standard.bccAddress, "info@devreemakelaardij.nl");
  assert.match(tokens.dvplat, /Test & controle\nTweede regel/);
  assert.doesNotMatch(html, /mtracking\.gif|tracking_pixel|\$data|#if/);
  assert.match(html, /rcode=\{contactfield=realworks_code\}/);
  assert.doesNotMatch(tokensFor("Test", "Groet,\nAnja").dvtekst, /Melvin/);
});
test("Single claim before transport, no retry after failure and no send after new reply", async (t) => {
  let saved = row,
    recent = false,
    flaky = false,
    wrongBcc = false;
  const out: { path: string; data: Record<string, unknown> }[] = [];
  const mock = (obj: object, key: string, value: unknown) =>
    Object.assign(obj, { [key]: value });
  mock(prisma, "$transaction", (fn: (arg: typeof prisma) => unknown) =>
    fn(prisma),
  );
  mock(prisma.officeReview, "findFirst", () => null);
  mock(prisma.officeReview, "findUniqueOrThrow", () => saved);
  mock(
    prisma.officeReview,
    "updateMany",
    ({ where, data }: { where: OfficeReview; data: OfficeReview }) => {
      if (saved.version !== where.version) return { count: 0 };
      saved = { ...saved, ...data, version: saved.version + 1 };
      return { count: 1 };
    },
  );
  mock(prisma.officeChange, "create", () => ({}));
  const baselines: { key: string; value: unknown }[] = [];
  mock(prisma.appSetting, "upsert", ({ create }: { create: { key: string; value: unknown } }) => {
    baselines.push(create);
    return create;
  });
  mock(prisma, "$queryRaw", () => []);
  mock(prisma.moveCase, "findUnique", () => null);
  mock(prisma.followUpDraft, "findFirst", () => null);
  mock(prisma.waConversation, "findFirst", () => null);
  mock(prisma.waConversation, "findMany", () => [chat]);
  mock(prisma.waConversation, "updateMany", () => ({ count: 1 }));
  mock(prisma.waMessage, "findFirst", () => (recent ? {} : null));
  mock(prisma.waMessage, "upsert", ({ create }: { create: object }) => ({
    ...create,
    id: "out",
    createdAt: new Date(),
  }));
  Object.assign(process.env, {
    WHATSAPP_PROVIDER: "waha",
    WAHA_API_KEY: "fake",
    WAHA_API_URL: "https://example.invalid",
    WAHA_SESSION: "fake",
  });
  t.mock.method(globalThis, "fetch", async (raw: string, opts: RequestInit) => {
    const path = new URL(raw).pathname;
    if (path === "/oauth/v2/token")
      return Response.json({ access_token: "test", expires_in: 3600 });
    const contact = {
      id: 99,
      doNotContact: [],
      fields: { all: { mobile: wa.recipient, email: mail.recipient } },
    };
    if (path === "/api/contacts/99") return Response.json({ contact });
    if (path === "/api/contacts")
      return Response.json({ contacts: { "99": contact }, total: 1 });
    if (path === "/api/emails/21")
      return Response.json({
        email: {
          ...standard,
          id: 21,
          revision: 1,
          translationParent: null,
          translationChildren: [],
          variantParent: null,
          headers: [],
          assetAttachments: [],
          variantChildren: [],
          lists: [],
          ...(wrongBcc ? { bccAddress: null } : {}),
        },
      });
    assert.equal(saved.state, "verzenden");
    out.push({ path, data: JSON.parse(String(opts.body)) });
    if (flaky) throw Error("timeout");
    if (path === "/api/sendText")
      return Response.json({ id: "true_31600000000@c.us_provider" });
    if (path === "/api/emails/21/contact/99/send")
      return Response.json({ success: true });
    throw Error("offline");
  });
  const go = () =>
    sendSearch(row, input, item, current("WhatsApp"), new Date());
  recent = true;
  await assert.rejects(go(), Stale);
  recent = false;
  await assert.rejects(
    sendSearch(
      row,
      input,
      item,
      { ...current("WhatsApp"), hash: "nieuw" },
      new Date(),
    ),
    Stale,
  );
  assert.equal(out.length, 0);
  const double = await Promise.allSettled([go(), go()]);
  assert.equal(double.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(out.length, 1);
  assert.equal(out[0].data.text, input.body);
  assert.equal(out[0].data.chatId, "31600000000@c.us");
  assert.equal(saved.state, "verzonden");
  saved = row;
  const email = () =>
    sendSearch(row, { ...input, ...mail }, item, current("E-mail"), new Date());
  wrongBcc = true;
  await assert.rejects(email());
  assert.equal(out.length, 1);
  wrongBcc = false;
  await email();
  assert.equal(saved.state, "verzonden");
  assert.equal(out[1].path, "/api/emails/21/contact/99/send");
  assert.deepEqual(out[1].data.tokens, tokensFor(mail.subject, input.body));
  saved = row;
  flaky = true;
  await email();
  assert.equal(saved.state, "onzeker");
  await assert.rejects(email(), Stale);
  assert.equal(out.length, 3);
  assert.equal(baselines.length, 2);
  const children: OfficeReview[] = [];
  mock(prisma.officeReview, "create", ({ data }: { data: OfficeReview }) => {
    children.push(data);
    return { ...data, id: "child" };
  });
  const key = "zoekcheck/99/123/test";
  const testRow = {
    ...row,
    sourceKey: key,
    title: "Zoekopdracht · mevrouw De Wit · E-mail",
  };
  saved = testRow;
  const check = () =>
    sendSearch(
      testRow,
      { ...input, ...mail },
      { ...item, key },
      { ...current("E-mail"), key },
      new Date(),
    );
  await check();
  assert.equal(saved.state, "onzeker");
  assert.equal(children.length, 0);
  flaky = false;
  saved = testRow;
  await check();
  assert.equal(saved.state, "verzonden");
  assert.deepEqual(
    children.map((c) => [c.sourceKey, c.state, c.contactId, c.evidence]),
    [["zoekvervolg/fixture", "reactietermijn", 99, key]],
  );
  await assert.rejects(check(), Stale);
  assert.equal(children.length, 1);
  assert.equal(baselines.length, 3);
  for (const entry of baselines) {
    assert.equal(entry.key, "profile_review:search:v1:base:fixture");
    assert.ok(!JSON.stringify(entry.value).includes(mail.recipient));
    assert.ok(!JSON.stringify(entry.value).includes(input.body));
  }
});
