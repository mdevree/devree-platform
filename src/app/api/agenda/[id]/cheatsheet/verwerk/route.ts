import { logChange } from "@/lib/office/audit";
import { geldigeInvoer } from "@/lib/bezichtigingsverslag";
import { NextRequest, NextResponse } from "next/server";
import { withProfileLock } from "@/lib/contactProfileLock";
import type { Verslag } from "@/lib/bezichtigingsverslag";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { createHash } from "node:crypto";
import { deliverMobileNote } from "@/lib/mobileCalls";
import {
  whatsappMobileActor,
  sameWhatsAppMobileOrigin,
} from "@/lib/whatsappMobileAccess";
import {
  updateContact,
  createMobileMauticNote,
  findMobileMauticNote,
  verifyMobileMauticNote,
  addContactPoints,
} from "@/lib/mautic";

/**
 * POST /api/agenda/[id]/cheatsheet/verwerk
 *
 * Terugverwerking van de Boox-aantekeningen: n8n leest de geannoteerde PDF via
 * OCR en stuurt de herkende waarden hierheen. We schrijven ze naar Mautic.
 *
 * Vanwege OCR-onzekerheid is `bevestigd` standaard false: dan slaan we de
 * herkende waarden alleen als notitie op (concept) en wijzigen we geen velden.
 * Pas met `bevestigd: true` worden de Mautic-velden daadwerkelijk bijgewerkt.
 *
 * Body:
 * {
 *   mauticContactId?: number,
 *   bevestigd?: boolean,
 *   bezichtigingNotities?: string,
 *   bezichtigingInteresse?: number,   // 0-100
 *   verkoopgesprekStatus?: string,
 *   vervolgactie?: string
 * }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const webhook =
    !!process.env.N8N_WEBHOOK_SECRET &&
    req.headers.get("x-webhook-secret") === process.env.N8N_WEBHOOK_SECRET;
  const actor = webhook ? "pdf" : (await whatsappMobileActor())?.id;
  if (!actor || (!webhook && !sameWhatsAppMobileOrigin(req)))
    return NextResponse.json({ error: "Log opnieuw in." }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Ongeldige JSON" }, { status: 400 });
  }

  const key = "bezichtigingsverslag:" + id;
  return withProfileLock(key, async () => {
    const digitaal = await prisma.appSetting.findUnique({ where: { key } });
    const status = (digitaal?.value as Verslag | undefined)?.status;
    if (status === "verwerkt")
      return NextResponse.json({ ok: true, status: "al_verwerkt" });
    if (status === "verwerken")
      return NextResponse.json(
        { error: "Digitaal verslag wordt verwerkt." },
        { status: 409 },
      );
    const afspraak = await prisma.agendaAfspraak.findUnique({ where: { id } });
    if (!afspraak) {
      return NextResponse.json(
        { error: "Afspraak niet gevonden" },
        { status: 404 },
      );
    }

    const mauticContactId: number | null =
      body.mauticContactId ?? afspraak.mauticContactId ?? null;
    if (!mauticContactId) {
      return NextResponse.json(
        { error: "Geen Mautic-contact gekoppeld aan deze afspraak" },
        { status: 422 },
      );
    }

    // Boox kan hetzelfde bestand opnieuw synchroniseren. Verwerk een afspraak
    // daarom maximaal één keer, onafhankelijk van n8n-bestandsmetadata.
    if (afspraak.cheatsheetStatus === "verwerkt") {
      return NextResponse.json({
        ok: true,
        status: "al_verwerkt",
        bericht: "Deze bezichtigingsaantekeningen waren al verwerkt.",
      });
    }

    const bevestigd = body.bevestigd === true;
    if (afspraak.mauticContactId !== mauticContactId)
      return NextResponse.json(
        { error: "Controleer eerst de contactkoppeling." },
        { status: 409 },
      );
    const invoer = {
      notities: body.bezichtigingNotities ?? "",
      vervolgactie: body.vervolgactie ?? "",
      interesse: String(body.bezichtigingInteresse ?? ""),
      verkoopstatus: body.verkoopgesprekStatus ?? "",
    };
    if (!geldigeInvoer(invoer))
      return NextResponse.json(
        { error: "Controleer de herkende waarden." },
        { status: 422 },
      );
    if (digitaal)
      return NextResponse.json(
        {
          error:
            "Er is al een digitaal verslag. Controleer dit bij de afspraak.",
        },
        { status: 409 },
      );

    // Bouw een leesbare samenvatting van de herkende aantekeningen.
    const regels: string[] = [];
    if (body.bezichtigingInteresse !== undefined)
      regels.push(`Interesse: ${body.bezichtigingInteresse}/100`);
    if (body.bezichtigingNotities)
      regels.push(`Notities: ${body.bezichtigingNotities}`);
    if (body.verkoopgesprekStatus)
      regels.push(`Status: ${body.verkoopgesprekStatus}`);
    if (body.vervolgactie) regels.push(`Vervolgactie: ${body.vervolgactie}`);

    const samenvatting = regels.join("\n");

    const digest = createHash("sha256")
      .update(JSON.stringify([id, mauticContactId, invoer, bevestigd]))
      .digest("hex");
    const marker = "[BezichtigingPDF:" + digest + "]";
    const receipt = "pdf_poging:" + digest;
    const when = (afspraak.agbegin || new Date()).toISOString();
    const title = bevestigd
      ? "Bezichtiging-aantekeningen"
      : "Concept bezichtiging-aantekeningen (OCR, te bevestigen)";
    const html =
      "<p>" +
      [title, samenvatting, marker]
        .join("\n")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\n/g, "<br>") +
      "</p>";
    const previous = (
      await prisma.appSetting.findUnique({ where: { key: receipt } })
    )?.value as { poging?: number; notitieId?: number } | undefined;
    let notitieId: number;
    try {
      notitieId = await deliverMobileNote(
        {
          find: async () =>
            previous?.notitieId ||
            (await findMobileMauticNote(mauticContactId, marker)),
          create: () =>
            createMobileMauticNote(mauticContactId, html, when, "general"),
          verify: (n) =>
            verifyMobileMauticNote(n, mauticContactId, marker, html),
          beforeCreate: async () => {
            const v = {
              poging: Date.now(),
              invoer,
              contactId: mauticContactId,
              status: "verwerken",
            };
            await prisma.$transaction(async (tx) => {
              await tx.appSetting.upsert({
                where: { key: receipt },
                create: { key: receipt, value: v },
                update: { value: v },
              });
              await logChange(
                tx,
                "verslag",
                id,
                actor,
                "PDF-notitie gestart",
                previous || null,
                v,
                receipt,
              );
            });
          },
        },
        previous?.poging,
      );
      if (!previous?.notitieId)
        await prisma.$transaction(async (tx) => {
          const v = {
            notitieId,
            status: bevestigd ? "notitie bevestigd" : "concept",
          };
          await tx.appSetting.upsert({
            where: { key: receipt },
            create: { key: receipt, value: v },
            update: { value: v },
          });
          await logChange(
            tx,
            "verslag",
            id,
            actor,
            "PDF-notitie gecontroleerd",
            null,
            v,
            receipt,
          );
        });
    } catch {
      return NextResponse.json(
        { error: "PDF-notitie nog niet bevestigd. Controleer de verwerking." },
        { status: 503 },
      );
    }

    if (!bevestigd) {
      return NextResponse.json({
        ok: true,
        status: "concept",
        bericht:
          "Als notitie opgeslagen; velden niet gewijzigd tot bevestiging.",
      });
    }

    // Bevestigd: werk de Mautic-velden bij.
    const velden: Record<string, string | number | null> = {};
    if (body.bezichtigingNotities !== undefined)
      velden.bezichtiging_notities = body.bezichtigingNotities;
    if (body.bezichtigingInteresse !== undefined)
      velden.bezichtiging_interesse = Number(body.bezichtigingInteresse);
    if (body.verkoopgesprekStatus !== undefined)
      velden.verkoopgesprek_status = body.verkoopgesprekStatus;

    if (Object.keys(velden).length > 0) {
      if (
        !(await updateContact(
          mauticContactId,
          velden,
          AbortSignal.timeout(15000),
        ))
      )
        return NextResponse.json(
          { error: "Contactvelden nog niet bevestigd." },
          { status: 503 },
        );
    }

    // Markeer de bezichtiging als verwerkt zodat de UI de cyclus sluit.
    await prisma.$transaction(async (tx) => {
      await tx.agendaAfspraak.update({
        where: { id, mauticContactId },
        data: { cheatsheetStatus: "verwerkt" },
      });
      const v: Verslag = {
        pdf: true,
        notitieId,
        versie: 1,
        tijdstip: (afspraak.agbegin || new Date()).toISOString(),
        status: "concept",
        invoer,
        contactId: mauticContactId,
        projectId: afspraak.projectId,
      };
      await tx.appSetting.create({ data: { key, value: v } });
      await logChange(
        tx,
        "verslag",
        id,
        actor,
        "PDF verwerkt, vervolg wacht op medewerker",
        null,
        v,
        key,
      );
    });

    // Een afgeronde bezichtiging met hoge interesse is een sterk koopsignaal.
    const interesse = Number(body.bezichtigingInteresse);
    if (!Number.isNaN(interesse) && interesse >= 60) {
      try {
        await addContactPoints(mauticContactId, 5);
      } catch (err) {
        console.error("Kon bezichtiging-punten niet toekennen:", err);
      }
    }

    return NextResponse.json({ ok: true, status: "bijgewerkt", velden });
  });
}
