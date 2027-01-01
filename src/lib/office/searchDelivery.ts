import { purchaseChecks } from "./buyer";
import type { OfficeReview } from "@prisma/client";
import { reviewEmail } from "../listingSearch";
import { prisma } from "../prisma";
import { sendWhatsAppMessage } from "../whatsapp";
import { newsletterMautic } from "../mautic";
import { DAY, digest, emailDigest, validText } from "./moveRules";
import { checkPrefix, followPrefix } from "./searchCheck";
import { insertReview, revise, Stale } from "./work";
import { Hold, identity } from "../profile/serviceContext";
import type { assess, shortlist } from "./searchCandidates";

type Item = Awaited<ReturnType<typeof shortlist>>[number];
type Checked = NonNullable<Awaited<ReturnType<typeof assess>>>;
type Destination = {
  channel: "WhatsApp" | "E-mail";
  recipient: string;
  subject: string;
};
const office = "info@devreemakelaardij.nl";
const mailPath = "/api/emails/21";

export async function verifyStandard() {
  const { email: t } = await newsletterMautic<{
    email: Record<string, unknown>;
  }>(mailPath);
  if (
    !t ||
    t.id !== 21 ||
    t.name !== "Persoonlijk zoekadvies · Realworks Standaard 100111" ||
    t.revision !== 1 ||
    t.translationParent !== null ||
    t.variantParent !== null ||
    t.language !== "nl" ||
    t.emailType !== "template" ||
    t.publicPreview !== false ||
    t.isPublished !== false ||
    t.useOwnerAsMailer !== false ||
    t.sendToDnc !== false ||
    t.bccAddress !== office ||
    t.fromAddress !== office ||
    t.replyToAddress !== office ||
    t.fromName !== "Melvin de Vree - De Vree Makelaardij" ||
    t.subject !== "{dvonderwerp}" ||
    t.plainText !== "{dvplat}" ||
    digest(t.customHtml) !==
      "95257b98ebfd9c14a404d136cb41334878fedee5203435cc8996ea5df534fcab" ||
    [
      t.headers,
      t.assetAttachments,
      t.variantChildren,
      t.translationChildren,
      t.lists,
    ].some((x) => !Array.isArray(x) || x.length)
  )
    throw new Hold("Controleer het Realworks-sjabloon en de bcc in Mautic.");
}

export function target(item: Item, channel: string): Destination | null {
  if (channel === "WhatsApp") {
    const c = item.input.messages[0]?.conversation;
    if (
      !item.cause.key.startsWith("vraag/") ||
      !c ||
      c.status !== "OPEN" ||
      c.mauticContactId !== item.id ||
      !/^[1-9]\d{9,14}@s\.whatsapp\.net$/.test(c.waPhone)
    )
      return null;
    return { channel, recipient: "+" + c.waPhone.split("@")[0], subject: "" };
  }
  if (channel === "E-mail") {
    const recipient = item.s.clientEmail?.trim().toLowerCase();
    if (
      !recipient ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(recipient) ||
      recipient === office
    )
      return null;
    const subject = item.cause.key.startsWith("prijs/")
      ? "Een woning uit uw zoekopdracht is in prijs verlaagd"
      : item.cause.project
        ? "Hoe gaat het met uw zoektocht?"
        : "Uw zoektocht naar een woning";
    return { channel, recipient, subject };
  }
  return null;
}

export function tokensFor(subject: string, body: string) {
  if (
    !validText(body, 1800) ||
    !validText(subject, 120) ||
    subject.includes("\n")
  )
    throw new Stale();
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replace(/\n/g, "<br />");
  const parts = body.split(/\n{2,}/);
  const html = parts
    .map((p, i) => {
      if (i === parts.length - 1 && p.endsWith("\nMelvin de Vree")) {
        const greeting = p.slice(0, -"\nMelvin de Vree".length);
        return (
          '<p style="margin:28px 0 0;">' +
          escape(greeting) +
          '</p><p style="margin:4px 0 0;font-size:15px;line-height:1.5;color:#1a1a17;"><strong>Melvin de Vree</strong><br /><span style="font-size:13px;color:#6b6a63;">NVM Makelaar &amp; Register-Taxateur</span></p>'
        );
      }
      return (
        '<p style="margin:' +
        (i ? "12px 0 0" : "0") +
        ';">' +
        escape(p) +
        "</p>"
      );
    })
    .join("");
  return {
    dvonderwerp: subject,
    dvtekst: html,
    dvplat:
      body +
      "\n\nDe Vree Makelaardij B.V.\nDe Zoom 3 (Maasboulevard), 3207 BX Spijkenisse\ninfo@devreemakelaardij.nl · 0181-611919",
  };
}

export function confirmRequest(
  row: OfficeReview,
  d: Record<string, unknown>,
  to: Destination,
) {
  if (
    row.kind !== "zoekadvies" ||
    !row.contactId ||
    row.state !== "signaal" ||
    row.version !== d.version ||
    row.id !== d.id ||
    d.cmd !== "versturen" ||
    d.checked !== true ||
    d.channel !== to.channel ||
    d.recipient !== to.recipient ||
    d.subject !== to.subject ||
    !validText(d.body, 1800)
  )
    throw new Stale();
  return d.body;
}

export async function sendSearch(
  row: OfficeReview,
  d: Record<string, unknown>,
  item: Item,
  c: Checked,
  started: Date,
) {
  const to = target(item, c.channel);
  if (
    !to ||
    !c.window ||
    item.key !== row.sourceKey ||
    item.id !== row.contactId ||
    c.id !== row.contactId ||
    c.key !== item.key ||
    !row.evidence.startsWith(c.hash + " ")
  )
    throw new Stale();
  const body = confirmRequest(row, d, to);
  const contactId = item.id;
  const chat =
    to.channel === "WhatsApp" ? item.input.messages[0]?.conversation : null;
  if (to.channel === "E-mail") await verifyStandard();
  const verified = await identity(
    contactId,
    chat ? { phone: to.recipient } : emailDigest(to.recipient),
  );
  if (
    verified.realworksSystemId !== item.s.relationSystemId ||
    !verified.email ||
    !item.s.clientEmail ||
    emailDigest(verified.email) !== emailDigest(item.s.clientEmail)
  )
    throw new Stale();
  const claim = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM office_reviews WHERE contactId=${contactId} FOR UPDATE`;
    if ((await purchaseChecks([contactId], new Date(), tx)).size)
      throw new Stale();
    const recentSend = new Date(Date.now() - 14 * DAY);
    const move = await tx.moveCase.findUnique({
      where: { contactId },
      select: { state: true, updatedAt: true, notBefore: true, outcome: true },
    });
    if (
      move &&
      (!["gesloten", "verzonden"].includes(move.state) ||
        move.updatedAt >= recentSend ||
        (move.notBefore && move.notBefore > new Date()) ||
        ["Afmelding", "Geen behoefte"].includes(move.outcome || ""))
    )
      throw new Stale();
    const competing = await tx.followUpDraft.findFirst({
      where: {
        mauticContactId: contactId,
        OR: [
          {
            status: {
              in: ["draft", "approved", "sending", "uncertain", "failed"],
            },
          },
          { sentAt: { gte: recentSend } },
        ],
      },
      select: { id: true },
    });
    if (competing) throw new Stale();
    // Commit the sole authorization before any outbound request, including on double taps.
    if (chat) {
      const chats = await tx.waConversation.findMany({
        where: { waPhone: chat.waPhone, status: "OPEN" },
        select: { id: true, mauticContactId: true },
        take: 2,
      });
      if (
        chats.length !== 1 ||
        chats[0].id !== chat.id ||
        chats[0].mauticContactId !== contactId
      )
        throw new Stale();
    }
    const recent = await tx.waMessage.findFirst({
      where: {
        conversation: { mauticContactId: contactId },
        createdAt: { gte: started },
      },
      select: { id: true },
    });
    const other = await tx.officeReview.findFirst({
      where: {
        contactId,
        kind: row.kind,
        id: { not: row.id },
        OR: [
          { state: { in: ["verzenden", "onzeker"] } },
          { state: "verzonden", updatedAt: { gte: recentSend } },
        ],
      },
      select: { id: true },
    });
    if (recent || other) throw new Stale();
    return revise(
      tx,
      row,
      reviewEmail,
      "goedgekeurd voor " + to.channel,
      { state: "verzenden", body },
      digest([row.id, row.version, to, body]),
    );
  });
  let receipt: string | null = null;
  try {
    if (chat) {
      const providerId = await sendWhatsAppMessage(chat.waPhone, claim.body);
      if (!providerId || typeof providerId !== "string") throw new Error();
      // The provider webhook can have recorded this message first.
      const msg = await prisma.waMessage.upsert({
        where: { evolutionMsgId: providerId },
        create: {
          evolutionMsgId: providerId,
          conversationId: chat.id,
          body: claim.body,
          direction: "OUTBOUND",
          deliveryStatus: "SENT",
        },
        update: {},
      });
      if (
        msg.conversationId !== chat.id ||
        msg.direction !== "OUTBOUND" ||
        msg.body !== claim.body ||
        msg.deliveryStatus === "FAILED"
      )
        throw new Error();
      await prisma.waConversation.updateMany({
        where: {
          id: chat.id,
          mauticContactId: contactId,
          lastMessageAt: { lt: msg.createdAt },
        },
        data: { lastMessageAt: msg.createdAt },
      });
      receipt = "WhatsApp/" + msg.id;
    } else if (to.channel === "E-mail") {
      const tokens = tokensFor(to.subject, claim.body);
      const response = await newsletterMautic<{
        success: boolean;
        failed?: unknown;
      }>(mailPath + "/contact/" + contactId + "/send", {
        method: "POST",
        redirect: "error",
        body: JSON.stringify({ tokens }),
      });
      if (response.success === true && !("failed" in response))
        receipt = "Mautic/21/" + contactId;
    }
  } catch {
    /* no retry on timeout or a missing provider acknowledgement */
  }
  const state = receipt ? "verzonden" : "onzeker";
  await prisma.$transaction(async (tx) => {
    await revise(
      tx,
      claim,
      to.channel === "WhatsApp" ? "WhatsApp" : "Mautic",
      state,
      { state },
      receipt || row.sourceKey,
    );
    if (
      receipt &&
      row.sourceKey.startsWith(checkPrefix) &&
      to.channel === "E-mail"
    ) {
      await insertReview(
        tx,
        {
          kind: "zoekadvies",
          contactId,
          ownerId: row.ownerId,
          state: "reactietermijn",
          sourceKey: followPrefix + row.id,
          evidence: row.sourceKey,
          title: row.title.replace(" · E-mail", " · Tweede kanaal"),
          body: "Is uw zoekopdracht nog actueel, of wilt u de selectie aanpassen of stopzetten?",
        },
        "Kantoor",
      );
    }
  });
  if (receipt) {
    // Use the pre-send profile already verified above. Never retry a send for a metric.
    try {
      const { saveBaseline } = await import("./searchEvaluation");
      await saveBaseline(row.id, verified);
    } catch {
      console.error("Nulmeting zoekadvies niet beschikbaar");
    }
  }
  return { status: state };
}
