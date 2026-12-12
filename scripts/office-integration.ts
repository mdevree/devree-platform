import { readOptions, configure, suggestions } from "../src/lib/office/rollout";
import { reviewEmail } from "../src/lib/listingSearch";
import { syncManualTask } from "../src/lib/office/work";
import { addressKey, templates } from "../src/lib/housingAlerts";
import { receiveHousingMail } from "../src/lib/housingAlertService";
import { sendFollowUpDraft } from "../src/lib/aiBelassistent";
// Only a disposable, freshly initialized loopback DB with synthetic data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { act, feedbackText } from "../src/lib/office/decisions";
import { registerSteps, sellerInput } from "../src/lib/office/work";
import { checkWaiting } from "../src/lib/office/worker";
import { suggest } from "../src/lib/office/notes";
import { origins, saveOrigin } from "../src/lib/office/origins";
import {
  registerQuestion,
  proposalQuestion,
} from "../src/lib/office/questions";
import { heldAppointments } from "../src/lib/office/hold";
import { buildOfflineConversionExport } from "../src/lib/adsAttribution";
async function run() {
  const u = new URL(process.env.DATABASE_URL!);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/kantoorflow_test");
  assert.equal(u.protocol, "mysql:");
  const seed = randomUUID(),
    contactId = Math.floor(Math.random() * 1000000000) + 10000;
  const person = await prisma.user.create({
    data: {
      email: seed + "@example.invalid",
      password: "disabled",
      name: "Test",
    },
  });
  const project = await prisma.project.create({
    data: { name: "Test", projectStatus: "ACTIEF" },
  });
  const appointment = () =>
    prisma.agendaAfspraak.create({
      data: {
        agbegin: new Date(Date.now() - 86400000),
        agstatus: "Definitief",
        agtype: "Bezichtiging",
        aginactive: false,
        systemid: Math.floor(Math.random() * 1000000000) + 1,
        projectId: project.id,
        mauticContactId: contactId,
      },
    });
  const a = await appointment();
  const { steps } = suggest(
    "Kijker belt zelf. Ik stuur de plattegrond morgen voor 12 uur.",
    "",
    a.agbegin!,
  );
  const save = () =>
    prisma.$transaction(async (tx) => {
      await registerSteps(tx, a, steps, person.id);
      await sellerInput(tx, a, ["tuin_plus"], person.id);
    });
  const pair = await Promise.allSettled([save(), save()]);
  assert.equal(pair.filter((x) => x.status === "fulfilled").length, 1);
  const records = await prisma.officeReview.findMany({
    where: { projectId: project.id },
  });
  assert.equal(records.length, 4);
  assert.equal(
    await prisma.task.count({ where: { projectId: project.id } }),
    2,
  );
  const promise = records.find((r) => r.kind === "promise")!,
    wait = records.find((r) => r.kind === "wait")!,
    seller = records.find((r) => r.kind === "seller")!;
  const approve = () =>
    prisma.$transaction((tx) =>
      act(tx, promise.id, 1, "goedkeuren", "Gecorrigeerde tekst", person.id),
    );
  const race = await Promise.allSettled([approve(), approve()]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  const original = await prisma.officeReview.findUniqueOrThrow({
    where: { id: promise.id },
  });
  assert.equal(original.version, 2);
  assert.equal(original.state, "goedgekeurd");
  assert.equal(
    await prisma.officeChange.count({
      where: { domain: "opvolging", recordId: promise.id },
    }),
    2,
  );
  assert.equal(
    await prisma.followUpDraft.count({ where: { projectId: project.id } }),
    0,
  );
  const chat = await prisma.waConversation.create({
    data: { waPhone: seed, mauticContactId: contactId },
  });
  const inbound = (body: string) =>
    prisma.waMessage.create({
      data: { conversationId: chat.id, direction: "INBOUND", body },
    });
  await inbound("Dank je!");
  await checkWaiting();
  const state = async (id: string) =>
    (await prisma.officeReview.findUniqueOrThrow({ where: { id } })).state;
  assert.equal(await state(wait.id), "wachten");
  assert.equal(await state(promise.id), "goedgekeurd");
  await inbound("Ik heb een vraag over de aanbouw?");
  await checkWaiting();
  assert.equal(await state(wait.id), "controle");
  assert.equal(await state(promise.id), "controle");
  assert.equal(
    (await prisma.task.findUniqueOrThrow({ where: { id: wait.taskId! } }))
      .status,
    "open",
  );
  await prisma.$transaction((tx) =>
    act(tx, seller.id, 1, "goedkeuren", "Mijn eigen advies", person.id),
  );
  const a2 = await appointment();
  await prisma.$transaction((tx) =>
    sellerInput(tx, a2, ["ruimte_min"], person.id),
  );
  const edited = await prisma.officeReview.findUniqueOrThrow({
    where: { id: seller.id },
  });
  assert.equal(edited.state, "controle");
  assert.equal(edited.body, "Mijn eigen advies");
  assert.match((await feedbackText(prisma, edited))!, /1 kijkreactie\./);
  assert.doesNotMatch((await feedbackText(prisma, edited))!, /tuin/);
  await prisma.agendaAfspraak.update({
    where: { id: a2.id },
    data: { agstatus: "Geannuleerd" },
  });
  assert.equal(await feedbackText(prisma, edited), null);
  await assert.rejects(
    prisma.$transaction((tx) =>
      act(tx, edited.id, edited.version, "goedkeuren", edited.body, person.id),
    ),
  );
  const project2 = await prisma.project.create({
    data: {
      name: "Tweede verkoop",
      contacts: { create: { mauticContactId: contactId } },
    },
  });
  const origin = async () =>
    (await origins(new Date(0), new Date(), project2.id))[0];
  assert.equal((await origin()).origin.channel, "Onbekend");
  assert.equal((await origin()).prior?.id, a.id);
  const confirmed = {
    channel: "Website",
    reason: "Aanbeveling",
    evidence: "Gespreksverslag 8 december",
  };
  await saveOrigin(project2.id, confirmed, person.id, 0);
  await assert.rejects(saveOrigin(project2.id, confirmed, person.id, 0));
  assert.deepEqual((await origin()).origin, confirmed);
  const prop = await prisma.projectProposal.create({
    data: {
      projectId: project2.id,
      tokenHash: seed,
      selectedRemarks: "Wat zijn de kosten?",
    },
  });
  for (let i = 0; i < 2; i++)
    await prisma.$transaction((tx) =>
      registerQuestion(tx, prop, prop.selectedRemarks),
    );
  const q = await prisma.officeReview.findUniqueOrThrow({
    where: { sourceKey: "voorstel:" + prop.id },
  });
  assert.equal(q.version, 1);
  assert.equal(await proposalQuestion(prisma, q), prop.selectedRemarks);
  await prisma.$transaction((tx) =>
    act(tx, q.id, 1, "goedkeuren", "Mijn antwoord", person.id),
  );
  const prop2 = await prisma.projectProposal.update({
    where: { id: prop.id },
    data: { selectedRemarks: "Wat is de planning?" },
  });
  await prisma.$transaction((tx) =>
    registerQuestion(tx, prop2, prop2.selectedRemarks),
  );
  const q2 = await prisma.officeReview.findUniqueOrThrow({
    where: { id: q.id },
  });
  assert.equal(q2.state, "controle");
  assert.equal(q2.body, "Mijn antwoord");
  assert.equal(await proposalQuestion(prisma, q), null);
  await prisma.projectProposal.update({
    where: { id: prop.id },
    data: { status: "ACCEPTED", documensoDocumentId: 42 },
  });
  assert.equal((await origin()).signed, false);
  await prisma.appSetting.create({
    data: {
      key: "signed:" + prop.id,
      value: {
        projectId: project2.id,
        documentId: 42,
        at: new Date().toISOString(),
      },
    },
  });
  assert.equal((await origin()).signed, true);
  const occurredAt = new Date();
  const tp = await prisma.adsTouchpoint.create({
    data: {
      eventType: "phone_click",
      dedupeKey: seed,
      gclid: seed,
      occurredAt,
    },
  });
  await prisma.call.create({
    data: {
      direction: "inbound",
      reason: "completed",
      status: "ended",
      timestamp: new Date(+occurredAt + 60000),
      callerNumber: "000",
      destinationNumber: "111",
      callId: seed,
      mauticContactId: contactId,
      projectId: project2.id,
    },
  });
  const batch = await buildOfflineConversionExport({
    from: occurredAt,
    to: occurredAt,
    markExported: true,
  });
  assert.equal(batch.uploadableRows, 0);
  assert.match(batch.reviewCsv, /unconfirmed_phone_click/);
  assert.equal(
    (await prisma.adsTouchpoint.findUniqueOrThrow({ where: { id: tp.id } }))
      .exportedAt,
    null,
  );
  const third = await appointment();
  await prisma.$transaction((tx) =>
    registerSteps(
      tx,
      third,
      [{ kind: "pause", title: "Niet meer bellen", due: "" }],
      person.id,
    ),
  );
  const pause = await prisma.officeReview.findFirstOrThrow({
    where: { appointmentId: third.id },
  });
  const check = () =>
    heldAppointments(prisma, [
      { agendaAfspraakId: "ander-" + seed, mauticContactId: contactId },
    ]);
  assert.equal((await check()).size, 1);
  await prisma.$transaction((tx) =>
    act(tx, pause.id, 1, "afronden", "", person.id),
  );
  assert.equal((await check()).size, 0);
  const settings = await readOptions(prisma);
  assert.deepEqual(await suggestions(prisma, reviewEmail), {
    actions: true,
    feedback: true,
  });
  assert.deepEqual(await suggestions(prisma, person.email), {
    actions: false,
    feedback: false,
  });
  assert.ok(
    await prisma.$transaction((tx) =>
      configure(tx, { ...settings, notes: "kantoor" }, person.id),
    ),
  );
  assert.equal(
    await prisma.$transaction((tx) => configure(tx, settings, person.id)),
    false,
  );
  assert.deepEqual(await suggestions(prisma, person.email), {
    actions: true,
    feedback: false,
  });
  assert.ok(
    await prisma.$transaction((tx) =>
      configure(tx, { ...settings, version: settings.version + 1 }, person.id),
    ),
  );
  const editTask = async (status: string) =>
    prisma.$transaction(async (tx) => {
      const old = await tx.task.findUniqueOrThrow({
        where: { id: promise.taskId! },
      });
      const fresh = await tx.task.update({
        where: { id: old.id },
        data: {
          status,
          manualAt: new Date(),
          completedAt: status === "afgerond" ? new Date() : null,
        },
      });
      await syncManualTask(tx, old, fresh, person.id);
    });
  await editTask("afgerond");
  assert.equal(await state(promise.id), "afgerond");
  await editTask("open");
  await checkWaiting();
  assert.equal(await state(promise.id), "open");
  console.log("OK pilot, stale change, manual reopen");
  const address = "Proefstraat " + ((contactId % 8999) + 1),
    city = "Testplaats";
  const rule = await prisma.housingAlertRule.create({
    data: {
      contactId,
      firstName: "Proef",
      recipientName: "Testcontact",
      phone: "+31600000000",
      address,
      city,
      addressKey: addressKey(address, city),
      kind: "sold",
      mode: "auto",
      template: templates.sold,
      activeFrom: new Date("2025-01-01"),
    },
  });
  const oldFetch = globalThis.fetch;
  let external = 0;
  globalThis.fetch = async () => {
    external++;
    throw Error("Geen extern verkeer in de proef");
  };
  try {
    process.env.HOUSING_ALERT_MODE = "live";
    const mail = {
      messageId: seed,
      from: "no-reply@realworks.nl",
      verified: true,
      receivedAt: new Date().toISOString(),
      subject:
        "Notificatie voor uitwisseling object: " + address + " te " + city,
      text:
        "Bij " +
        address +
        " te " +
        city +
        " is de volgende wijziging doorgevoerd: Dit object is nu Verkocht met Transactieprijs: € 377.500,- en datum transport 04-01-2027.",
    };
    await receiveHousingMail(mail);
    await receiveHousingMail(mail);
    const deliveries = await prisma.housingAlertDelivery.findMany({
      where: { ruleId: rule.id },
      include: { draft: true },
    });
    assert.equal(deliveries.length, 1);
    const alert = deliveries[0].draft!;
    assert.equal(alert.status, "draft");
    assert.equal(alert.sentAt, null);
    assert.equal(
      await prisma.officeChange.count({
        where: { recordId: alert.id, domain: "concept" },
      }),
      1,
    );
    await assert.rejects(
      sendFollowUpDraft(alert.id, "Woningmeldingen"),
      /goedkeuren/,
    );
    await assert.rejects(
      sendFollowUpDraft(alert.id, person.id, person.id, alert.updatedAt),
      /goedkeuren/,
    );
    assert.equal(external, 0);
    console.log(
      "OK legacy auto rule in live mode, one draft, no external traffic",
    );
  } finally {
    globalThis.fetch = oldFetch;
  }
  console.log(
    "OK pause, verified source, signature, proposal question, Ads exclusion",
  );
  console.log(
    "OK duplicate, race, audit, wait, question, manual changes, seller, cancellation, no outbox",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
