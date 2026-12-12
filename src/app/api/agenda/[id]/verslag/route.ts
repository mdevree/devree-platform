import { suggestions } from "@/lib/office/rollout";
import { logChange } from "@/lib/office/audit";
import { registerSteps, sellerInput, eligible, Stale } from "@/lib/office/work";
import { validSteps, validFeedback, suggest } from "@/lib/office/notes";
import {
  whatsappMobileActor,
  sameWhatsAppMobileOrigin,
} from "@/lib/whatsappMobileAccess";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withProfileLock } from "@/lib/contactProfileLock";
import { deliverMobileNote } from "@/lib/mobileCalls";
import {
  createMobileMauticNote,
  findMobileMauticNote,
  verifyMobileMauticNote,
  updateContact,
} from "@/lib/mautic";
import { geldigeInvoer, type Verslag } from "@/lib/bezichtigingsverslag";

type Params = { params: Promise<{ id: string }> };
const keyFor = (id: string) => "bezichtigingsverslag:" + id;
const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status });

export async function GET(_req: NextRequest, { params }: Params) {
  const reader = await whatsappMobileActor();
  if (!reader) return error("Log opnieuw in.", 401);
  const { id } = await params;
  const row = await prisma.appSetting.findUnique({
    where: { key: keyFor(id) },
  });
  const a = await prisma.agendaAfspraak.findUnique({ where: { id } });
  const briefing: { title: string; href: string }[] = [];
  if (a?.mauticContactId) {
    const tasks = await prisma.task.findMany({
      where: {
        contactId: a.mauticContactId,
        status: { in: ["open", "bezig", "wacht_op_klant"] },
        taskKind: { in: ["office_wait", "office_promise"] },
      },
      orderBy: { updatedAt: "desc" },
      take: 4,
    });
    for (const t of tasks)
      briefing.push({
        title:
          (t.status === "wacht_op_klant" ? "Klant aan zet · " : "Open · ") +
          t.title,
        href: "/opvolging?taak=" + t.id,
      });
    const prior = await prisma.agendaAfspraak.findFirst({
      where: {
        mauticContactId: a.mauticContactId,
        id: { not: id },
        agbegin: { lt: a.agbegin || new Date() },
        agstatus: "Definitief",
        aginactive: false,
        agtype: { contains: "Bezichtiging" },
      },
      orderBy: { agbegin: "desc" },
    });
    if (prior?.agbegin) {
      const r = await prisma.appSetting.findUnique({
        where: { key: keyFor(prior.id) },
      });
      const v = r?.value as Verslag | undefined;
      const reaction =
        v?.status === "verwerkt" && v.contactId === a.mauticContactId
          ? v.invoer.notities.slice(0, 200)
          : "";
      briefing.push({
        title:
          "Eerdere afspraak " +
          prior.agbegin.toLocaleDateString("nl-NL", {
            timeZone: "Europe/Amsterdam",
          }) +
          (reaction ? " · " + reaction : ""),
        href: "/agenda?afspraak=" + prior.id,
      });
    }
  }
  return NextResponse.json(
    {
      verslag: row?.value ?? null,
      briefing,
      automatic: await suggestions(prisma, reader.email),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: NextRequest, { params }: Params) {
  if (!(await auth())?.user) return error("Log opnieuw in.", 401);
  const user = await whatsappMobileActor();
  if (!user || !sameWhatsAppMobileOrigin(req))
    return error("Log opnieuw in.", 403);
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(process.env.NEXTAUTH_URL || req.url).origin)
    return error("Onbekende herkomst.", 403);
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (
    !body ||
    !validSteps(body.acties ?? []) ||
    !validFeedback(body.feedback ?? []) ||
    !geldigeInvoer(body.invoer) ||
    !Number.isSafeInteger(body.versie) ||
    !["concept", "verwerk"].includes(body.actie)
  )
    return error("Controleer de invoer en vul minstens één veld in.", 400);
  const key = keyFor(id);
  try {
    return await withProfileLock(key, async () => {
      const afspraak = await prisma.agendaAfspraak.findUnique({
        where: { id },
      });
      if (!afspraak?.agtype?.toLowerCase().includes("bezichtiging"))
        return error("Bezichtiging niet gevonden.", 404);
      const row = await prisma.appSetting.findUnique({ where: { key } });
      const oud = row?.value as Verslag | undefined;
      if (oud?.status === "verwerkt")
        return error(
          "Dit verslag is al verwerkt. Open de afspraak opnieuw.",
          409,
        );
      if (oud?.status !== "verwerken" && (oud?.versie ?? 0) !== body.versie)
        return error(
          "Het verslag is intussen gewijzigd. Open de afspraak opnieuw om de opgeslagen versie te bekijken.",
          409,
        );
      const opslaan = async (v: Verslag, start = false) =>
        prisma.$transaction(async (tx) => {
          const current = await tx.appSetting.findUnique({ where: { key } });
          if (start) {
            const fresh = await tx.agendaAfspraak.findUniqueOrThrow({
              where: { id },
            });
            if (
              fresh.mauticContactId !== v.contactId ||
              fresh.projectId !== v.projectId ||
              fresh.agbegin?.getTime() !== afspraak.agbegin?.getTime()
            )
              throw new Stale();
            if (v.acties?.length)
              await registerSteps(tx, fresh, v.acties, user.id);
            if (v.pdf) await sellerInput(tx, fresh, v.feedback || [], user.id);
            const offered = suggest(
              v.invoer.notities,
              v.invoer.vervolgactie,
              fresh.agbegin || new Date(),
            );
            const automatic = await suggestions(tx, user.email);
            if (automatic.actions || automatic.feedback)
              await logChange(
                tx,
                "verslag",
                id,
                user.id,
                "voorstel beoordeeld",
                {
                  acties: automatic.actions ? offered.steps : v.acties,
                  feedback: automatic.feedback ? offered.feedback : v.feedback,
                },
                { acties: v.acties, feedback: v.feedback },
                key,
              );
            await logChange(
              tx,
              "meting",
              id,
              user.id,
              "afronden",
              null,
              {
                seconds:
                  Number.isInteger(body.seconds) &&
                  body.seconds >= 0 &&
                  body.seconds <= 3600
                    ? body.seconds
                    : null,
                actions: v.acties?.length,
                suggested: offered.steps.length,
                edited:
                  JSON.stringify(v.acties) !== JSON.stringify(offered.steps),
                mode: automatic.actions ? "voorstel" : "meten",
              },
              key,
            );
          }
          await tx.appSetting.upsert({
            where: { key },
            create: { key, value: v },
            update: { value: v },
          });
          await logChange(
            tx,
            "verslag",
            id,
            user.id,
            v.status,
            current?.value as object | null,
            v,
            key,
          );
        });
      const verslag: Verslag =
        oud?.status === "verwerken"
          ? oud
          : {
              acties: body.acties || [],
              feedback: body.feedback || [],
              ...(oud?.pdf ? { pdf: true, contactId: oud.contactId } : {}),
              actor: user.id,
              projectId: afspraak.projectId,
              invoer: body.invoer,
              versie: body.versie + 1,
              status: "concept",
              tijdstip: new Date().toISOString(),
            };
      if (oud?.pdf) {
        if (
          oud.contactId !== afspraak.mauticContactId ||
          oud.projectId !== afspraak.projectId ||
          Object.keys(oud.invoer).some(
            (k) =>
              Reflect.get(oud.invoer, k) !== Reflect.get(verslag.invoer, k),
          )
        )
          return error("Controleer het al verwerkte PDF-verslag.", 409);
        if (body.actie === "verwerk") {
          if (
            body.contactId !== oud.contactId ||
            !eligible(afspraak) ||
            body.begin !== afspraak.agbegin?.toISOString()
          )
            return error("Controleer de afspraak.", 409);
          verslag.status = "verwerkt";
          verslag.tijdstip = oud.tijdstip;
          await opslaan(verslag, true);
          return NextResponse.json({ verslag });
        }
      }
      if (verslag.status === "concept") {
        if (body.actie === "concept") {
          await opslaan(verslag);
          return NextResponse.json({ verslag });
        }
        if (
          !afspraak.mauticContactId ||
          body.contactId !== afspraak.mauticContactId
        )
          return error(
            "Controleer eerst het gekoppelde Mautic-contact. Je kunt het verslag als concept bewaren.",
            409,
          );
        if (afspraak.cheatsheetStatus === "verwerkt")
          return error(
            "Deze afspraak is al via de PDF verwerkt. Je kunt aanvullende aantekeningen als concept bewaren.",
            409,
          );
        if (
          (verslag.acties?.length || verslag.feedback?.length) &&
          (!eligible(afspraak) ||
            body.begin !== afspraak.agbegin?.toISOString())
        )
          return error(
            "Controleer het type, tijdstip en de status van deze bezichtiging.",
            409,
          );
        verslag.contactId = afspraak.mauticContactId;
        verslag.tijdstip = afspraak.agbegin?.toISOString() || verslag.tijdstip;
        verslag.status = "verwerken";
        await opslaan(verslag, true);
      }
      const cid = verslag.contactId!;
      if (
        cid !== afspraak.mauticContactId ||
        (verslag.projectId !== undefined &&
          verslag.projectId !== afspraak.projectId)
      )
        return error(
          "De contactkoppeling is gewijzigd. Controleer het dossier.",
          409,
        );
      const v = verslag.invoer;
      const marker = "[Bezichtigingsverslag:" + id + "]";
      const lines = [
        "Bezichtiging",
        v.notities,
        v.interesse && "Interesse: " + v.interesse + "/100",
        v.verkoopstatus && "Verkoopgesprek: " + v.verkoopstatus,
        v.vervolgactie && "Vervolgactie: " + v.vervolgactie,
        marker,
      ];
      const html =
        "<p>" +
        lines
          .filter(Boolean)
          .join("\n")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/\n/g, "<br>") +
        "</p>";
      try {
        if (!verslag.notitieId) {
          verslag.notitieId = await deliverMobileNote(
            {
              find: () => findMobileMauticNote(cid, marker),
              verify: (n) => verifyMobileMauticNote(n, cid, marker, html),
              create: () =>
                createMobileMauticNote(cid, html, verslag.tijdstip, "general"),
              beforeCreate: async () => {
                verslag.poging = Date.now();
                await opslaan(verslag);
              },
            },
            verslag.poging,
          );
          await opslaan(verslag);
        }
        const velden: Record<string, string | number> = {};
        if (v.notities) velden.bezichtiging_notities = v.notities;
        if (v.interesse) velden.bezichtiging_interesse = Number(v.interesse);
        if (v.verkoopstatus) velden.verkoopgesprek_status = v.verkoopstatus;
        if (
          Object.keys(velden).length &&
          !(await updateContact(cid, velden, AbortSignal.timeout(15000)))
        )
          throw Error("Mautic");
      } catch {
        return NextResponse.json(
          {
            verslag,
            melding:
              "Opgeslagen bij de afspraak. De verwerking in Mautic is nog niet bevestigd. Probeer opnieuw.",
          },
          { status: 202 },
        );
      }
      verslag.status = "verwerkt";
      await prisma.$transaction(async (tx) => {
        const fresh = await tx.agendaAfspraak.update({
          where: { id, mauticContactId: cid, projectId: afspraak.projectId },
          data: { cheatsheetStatus: "verwerkt" },
        });
        await tx.appSetting.update({
          where: { key },
          data: { value: verslag },
        });
        await logChange(
          tx,
          "verslag",
          id,
          user.id,
          "verwerkt",
          { ...verslag, status: "verwerken" },
          verslag,
          key,
        );
        await sellerInput(
          tx,
          fresh,
          verslag.feedback || [],
          verslag.actor || user.id,
        );
      });
      return NextResponse.json({ verslag });
    });
  } catch (e) {
    if (e instanceof Stale)
      return error("Afspraak gewijzigd, controleer de gegevens.", 409);
    return error("Opslaan niet bevestigd. Probeer het opnieuw.", 503);
  }
}
