import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../prisma";
import nodemailer from "nodemailer";
import { DAY } from "./moveRules";
import { localDay } from "./time";
import type { MoveCase, MoveSource } from "@prisma/client";

test("Move van bron tot dubbele goedkeuring, ook na herplanning en mutatie", async (t) => {
  const delivered: { to: string; text: string; messageId?: string }[] = [];
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async (mail: (typeof delivered)[number]) => {
      delivered.push(mail);
      return { accepted: [mail.to] };
    },
  }));
  const { act, claim, draft, ingest, reply, notify } = await import("./move");
  const email = "test@example.org";
  let successful = false;
  const notes: { id: number; type: string; text: string; dateTime: string }[] =
    [];
  let current: MoveCase;
  const sources: MoveSource[] = [],
    log: string[] = [];
  let writes = 0,
    blocked = false;
  const mock = (obj: object, key: string, fn: unknown) =>
    Object.assign(obj, { [key]: fn });
  mock(prisma, "$transaction", (fn: (arg: typeof prisma) => unknown) =>
    fn(prisma),
  );
  mock(prisma, "$queryRaw", async () => []);
  for (const table of [
    prisma.waMessage,
    prisma.agendaAfspraak,
    prisma.task,
    prisma.officeReview,
    prisma.call,
    prisma.followUpDraft,
    prisma.project,
    prisma.mauticEvent,
    prisma.realworksObjectMutation,
    prisma.aiLinkCatalogItem,
    prisma.appSetting,
  ])
    mock(table, "findMany", async () => []);
  mock(prisma.appSetting, "findUnique", async () => null);
  const oldDate = new Date(Date.now() - 490 * DAY);
  mock(prisma.followUpDraft, "aggregate", async () => ({
    _max: { sentAt: oldDate },
    _count: { id: 2 },
  }));
  mock(prisma.followUpDraft, "findFirst", () => null);
  mock(prisma.realworksSearcher, "findMany", async () => [
    {
      mauticContactId: 12,
      clientEmail: email,
      searcherId: "r",
      lastSyncedAt: new Date(),
      status: "LOPEND",
      type: "BUYING",
    },
  ]);
  mock(prisma.realworksSearchResult, "findMany", async () => [
    {
      objectAddress: "Voorbeeld 1",
      objectCity: "Testdorp",
      exchangeObjectId: "4",
    },
  ]);
  mock(prisma.moveSource, "findUnique", ({ where }: { where: MoveSource }) =>
    sources.find((r) => r.fingerprint === where.fingerprint),
  );
  mock(prisma.moveSource, "findFirst", () => null);
  mock(prisma.moveSource, "findMany", () => sources);
  mock(prisma.moveSource, "create", ({ data }: { data: MoveSource }) =>
    sources.push(data),
  );
  mock(prisma.moveChange, "findFirst", () => null);
  mock(prisma.moveChange, "findMany", () => []);
  mock(prisma.moveChange, "count", () => 0);
  mock(prisma.moveChange, "create", ({ data }: { data: { action: string } }) =>
    log.push(data.action),
  );
  mock(
    prisma.moveCase,
    "create",
    ({ data }: { data: MoveCase }) =>
      (current = { ...data, id: "fictief", notBefore: null, version: 1 }),
  );
  mock(
    prisma.moveCase,
    "findFirst",
    ({ where }: { where: { until?: { lte?: Date }; notice?: string } }) =>
      "contactId" in where || where.until?.lte
        ? null
        : where.notice && where.notice !== current.notice
          ? null
          : current,
  );
  for (const key of ["findUnique", "findUniqueOrThrow"])
    mock(prisma.moveCase, key, () => current);
  mock(
    prisma.moveCase,
    "updateMany",
    ({ where, data }: { where: MoveCase; data: MoveCase }) => {
      if (current.version !== where.version || current.state !== where.state)
        return { count: 0 };
      current = {
        ...current,
        ...data,
        version: current.version + (data.version ? 1 : 0),
      };
      return { count: 1 };
    },
  );
  t.mock.method(globalThis, "fetch", async (raw: string) => {
    const path = new URL(raw).pathname;
    const ok = Response.json;
    if (path === "/oauth/v2/token")
      return ok({ access_token: "test", expires_in: 3600 });
    const contact = {
      id: 12,
      doNotContact: blocked ? [{ channel: "email" }] : [],
      fields: { all: { email } },
    };
    if (path === "/api/contacts/12") return ok({ contact });
    if (path === "/api/contacts") return ok({ contacts: [contact], total: 1 });
    if (path.endsWith("/notes")) return ok({ notes, total: notes.length });
    if (path === "/api/emails/20") {
      const office = "info@devreemakelaardij.nl";
      return ok({
        email: {
          id: 20,
          name: "Move bezichtiging · individuele opvolging v1",
          revision: 1,
          sendToDnc: false,
          useOwnerAsMailer: false,
          fromAddress: office,
          replyToAddress: office,
          emailType: "template",
          publicPreview: false,
          subject: "{dvonderwerp}",
          plainText: "{dvplat}",
          customHtml:
            '<!DOCTYPE html><html lang="nl"><body><div style="font:16px/1.55 Arial,sans-serif;color:#233b36">{dvtekst}</div>{tracking_pixel}</body></html>',
          headers: [],
          assetAttachments: [],
          variantChildren: [],
          lists: [],
        },
      });
    }
    if (path === "/api/emails/20/contact/12/send") {
      writes++;
      if (successful) return ok({ success: true });
      throw Error("timeout");
    }
    throw Error("offline");
  });
  const row = {
    sourceKey: "Z123-456",
    email,
    address: "Voorbeeld 1",
    city: "Testdorp",
    moments: [localDay(new Date(), -10) + "T15:00"],
    received: new Date(Date.now() - 12 * DAY),
  };
  await ingest(row);
  assert.equal(await ingest(row), "bekend");
  assert.equal(sources.length, 1);
  const get = () => current;
  await act(get(), { action: "wait" }, "kantoor");
  const due = +get().due;
  await ingest({ ...row, sourceKey: "Z123-457" });
  assert.equal(+get().due, due);
  current = { ...get(), notBefore: null, due: new Date() };
  const concept = {
    decision: "concept",
    subject: "Een vraag",
    body: "Is het gelukt?",
    reason: "Aanvraag",
  };
  const before = { ...get() };
  const checkJob = await claim();
  assert.ok(checkJob);
  await draft(
    get(),
    {
      decision: "geen_aanleiding",
      reason: "Antwoord is al gegeven.",
      body: "",
      subject: "",
    },
    "Umbrel",
  );
  assert.equal(get().state, "gesloten");
  assert.equal(delivered.length, 0);
  assert.equal(writes, 0);
  current = { ...before };
  await act(get(), { action: "purchase" }, "kantoor");
  assert.equal(get().state, "gesloten");
  assert.equal(get().outcome, "Gekocht via kantoor");
  assert.equal(delivered.length, 0);
  current = { ...before };
  const firstClaim = await claim();
  assert.ok(firstClaim, get().reason);
  assert.deepEqual(firstClaim.info.profielTerControle.eerdereOpvolging, {
    aantal: 2,
    laatste: oldDate,
  });
  await draft(get(), concept, "Umbrel");
  assert.equal(await notify(), "intern aangeboden");
  const notice = get().notice!;
  assert.equal(
    delivered[0].messageId,
    "<move-" + notice + "@devreemakelaardij.nl>",
  );
  assert.match(delivered[0].text, /Is het gelukt/);
  assert.equal(delivered[0].to, "info@devreemakelaardij.nl");
  const msg = { notice, who: "info@devreemakelaardij.nl", feedback: "akkoord" };
  await reply({ ...msg, feedback: "Akkoord maar korter" });
  assert.equal(get().state, "wachten");
  assert.equal(await reply(msg), "niet meer actueel");
  const rewrite = await claim();
  assert.equal(rewrite?.feedback, "Akkoord maar korter");
  assert.equal(rewrite?.vorigeVersie, concept.body);
  await draft(get(), { ...concept, body: "Lukte het?" }, "Umbrel");
  assert.equal(await notify(), "intern aangeboden");
  assert.notEqual(get().notice, notice);
  assert.equal(await reply(msg), "niet meer actueel");
  assert.match(delivered[1].text, /Lukte het/);
  const ready = get();
  notes.push({
    id: 42,
    type: "email",
    dateTime: new Date().toISOString(),
    text: "Email ontvangen\nVan: test@example.org\nOnderwerp: Voorbeeld 1\nDe afspraak is al geregeld.",
  });
  assert.equal(await reply({ ...msg, notice: ready.notice }), "geblokkeerd");
  assert.equal(writes, 0);
  notes.pop();
  await act(get(), { action: "refresh" }, "kantoor");
  assert.ok(await claim());
  await draft(get(), concept, "Umbrel");
  blocked = true;
  assert.equal(await act(get(), { action: "send" }, "kantoor"), "geblokkeerd");
  assert.equal(writes, 0);
  blocked = false;
  await act(get(), { action: "refresh" }, "kantoor");
  assert.ok(await claim());
  await draft(get(), concept, "Umbrel");
  await notify();
  const latest = { ...msg, notice: get().notice };
  await Promise.allSettled([reply(latest), reply(latest)]);
  assert.equal(writes, 1);
  assert.equal(get().state, "onzeker");
  assert.equal(log.filter((v) => v === "akkoord").length, 1);
  await reply(latest);
  assert.equal(writes, 1);
  // A separate synthetic run with confirmation from both delivery doubles.
  current = ready;
  successful = true;
  assert.equal(await reply({ ...msg, notice: ready.notice }), "verzonden");
  assert.equal(get().state, "verzonden");
  assert.equal(delivered.at(-1)?.to, "info@devreemakelaardij.nl");
  assert.match(delivered.at(-1)!.text, /Lukte het/);
  assert.equal(
    await reply({ ...msg, notice: ready.notice }),
    "niet meer actueel",
  );
  assert.equal(writes, 2);
});
