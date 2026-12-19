import {CHECK,SWEEP_KEY,managedIds} from "@/lib/zoekerProtocol";
import type {SweepLease} from "@/lib/searcherSweepLease";
import {serialIngest} from "@/lib/realworksSearcherSync";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { recalculateActionOpportunities } from "@/lib/actionOpportunities";
import { kadasterRegelFromRealworksFields } from "@/lib/otd";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-webhook-secret",
};

const MAX_RESPONSE_BODY_CHARS = 200000;

type RealworksNetworkCapture = {
  source?: string;
  captured_at?: string;
  page_url?: string;
  host?: string;
  path?: string;
  query?: string;
  hints?: string[];
  transport?: string;
  method?: string;
  url?: string;
  status?: number;
  content_type?: string;
  request_body_preview?: string;
  response_truncated?: boolean;
  response_body?: string;
  link_text?: string;
  link_target?: string;
  onclick_preview?: string;
  popup_target?: string;
  popup_features?: string;
  form_target?: string;
  form_name?: string;
  form_id?: string;
  form_trigger?: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asDate(value: unknown): Date | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function jsonValue(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  return value === null || value === undefined
    ? Prisma.JsonNull
    : (value as Prisma.InputJsonValue);
}

function parsePreviewRecord(value: string | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return asRecord(parsed);
  } catch {}

  const params = new URLSearchParams(value);
  const record: Record<string, unknown> = {};
  params.forEach((paramValue, key) => {
    record[key] = paramValue;
  });
  return record;
}

async function ingestSearchersCapture(capture: RealworksNetworkCapture) {
  if (!capture.source?.includes("realworks_search")) return null;
  let preview: Record<string, unknown>;
  try {
    preview = JSON.parse(capture.request_body_preview || "{}");
  } catch {
    return null;
  }

  // Legacy discovery captures are already archived. They must not bypass a frozen
  // profile or overwrite a staged assignment during a mixed-version rollout.
  const round=await prisma.appSetting.findUnique({where:{key:SWEEP_KEY},select:{value:true}});
  const lease=round?.value as SweepLease|undefined;
  const held=await prisma.appSetting.findMany({where:{key:{startsWith:CHECK}},select:{key:true}});
  const blocked=new Set((await prisma.realworksSearcher.findMany({where:{id:{in:held.map(r=>r.key.slice(CHECK.length))}},select:{searcherId:true}})).map(s=>s.searcherId));
  for(const id of managedIds(lease??{}))blocked.add(id);
  let searchersUpserted = 0;
  let resultsUpserted = 0;

  for (const item of asArray(preview.searchers)) {
    const searcher = asRecord(asRecord(item).node || item);
    const client = asRecord(asArray(searcher.clients)[0]);
    const price = asRecord(searcher.price);
    const moveAccountDetails = asRecord(client.moveAccountDetails);
    const emails = asArray(client.emailAddresses).map(asRecord);
    const phones = asArray(client.phoneNumbers).map(asRecord);
    const searcherId = firstString(searcher.id, searcher.searcherId);
    if (!searcherId || blocked.has(searcherId)) continue;

    await prisma.realworksSearcher.upsert({
      where: { searcherId },
      update: {
        type: firstString(searcher.type),
        status: firstString(searcher.status),
        reference: firstString(searcher.reference),
        objectKind: firstString(searcher.objectKind),
        relationSystemId: firstString(moveAccountDetails.relationSystemId, client.relationSystemId),
        clientName: firstString(client.name, client.fullName, searcher.clientName),
        clientEmail: firstString(emails[0]?.email, emails[0]?.value, client.email),
        clientPhone: firstString(phones[0]?.number, phones[0]?.value, client.phone, client.mobile),
        mauticContactId: asNumber(searcher.mauticContactId),
        priceMin: asNumber(price.from ?? price.min),
        priceMax: asNumber(price.to ?? price.max),
        locations: jsonValue(searcher.locationFilters ?? searcher.allLocInfo ?? null),
        criteria: jsonValue({
          properties: searcher.properties ?? null,
          hardSoftCriteria: searcher.hardSoftCriteria ?? null,
          houseTypes: searcher.houseTypes ?? null,
          apartmentTypes: searcher.apartmentTypes ?? null,
        }),
        notes: firstString(searcher.notes),
        raw: jsonValue(searcher),
        lastSyncedAt: new Date(),
      },
      create: {
        searcherId,
        type: firstString(searcher.type),
        status: firstString(searcher.status),
        reference: firstString(searcher.reference),
        objectKind: firstString(searcher.objectKind),
        relationSystemId: firstString(moveAccountDetails.relationSystemId, client.relationSystemId),
        clientName: firstString(client.name, client.fullName, searcher.clientName),
        clientEmail: firstString(emails[0]?.email, emails[0]?.value, client.email),
        clientPhone: firstString(phones[0]?.number, phones[0]?.value, client.phone, client.mobile),
        mauticContactId: asNumber(searcher.mauticContactId),
        priceMin: asNumber(price.from ?? price.min),
        priceMax: asNumber(price.to ?? price.max),
        locations: jsonValue(searcher.locationFilters ?? searcher.allLocInfo ?? null),
        criteria: jsonValue({
          properties: searcher.properties ?? null,
          hardSoftCriteria: searcher.hardSoftCriteria ?? null,
          houseTypes: searcher.houseTypes ?? null,
          apartmentTypes: searcher.apartmentTypes ?? null,
        }),
        notes: firstString(searcher.notes),
        raw: jsonValue(searcher),
      },
    });
    searchersUpserted += 1;
  }

  for (const item of asArray(preview.results)) {
    const result = asRecord(asRecord(item).node || item);
    const exchangeObject = asRecord(result.exchangeObject);
    const address = asRecord(exchangeObject.address);
    const price = asRecord(exchangeObject.price);
    const searcherId = firstString(result.searcherId);
    const exchangeObjectId = firstString(result.exchangeObjectId, exchangeObject.id);
    if (!searcherId || !exchangeObjectId || blocked.has(searcherId)) continue;

    await prisma.realworksSearchResult.upsert({
      where: { searcherId_exchangeObjectId: { searcherId, exchangeObjectId } },
      update: {
        searchResultsId: firstString(result.searchResultsId, result.id),
        exchangeObjectEntityType: firstString(result.exchangeObjectEntityType),
        searchResultStatus: firstString(result.searchResultStatus),
        matchingPercentage: asNumber(result.matchingPercentage),
        dateFound: asDate(result.dateFound),
        dateSent: asDate(result.dateSent),
        dateViewed: asDate(result.dateViewed),
        dateContactFormClicked: asDate(result.dateContactFormClicked),
        isLiked: typeof result.isLiked === "boolean" ? result.isLiked : null,
        objectAddress: firstString(
          exchangeObject.addressLine,
          exchangeObject.displayAddress,
          address.description,
          [address.street ?? address.streetName, address.houseNumber, address.houseNumberAddition ?? address.houseNumberExtension].filter(Boolean).join(" ")
        ),
        objectCity: firstString(address.city, exchangeObject.city),
        objectPrice: asNumber(price.amount ?? price.value ?? price.sellingPrice ?? price.rentingPrice ?? exchangeObject.price),
        objectUrl: firstString(exchangeObject.url, exchangeObject.moveUrl),
        matchedCriteria: jsonValue(result.matchedSearchCriteria ?? null),
        nonMatchedCriteria: jsonValue(result.nonMatchedSearchCriteria ?? null),
        raw: jsonValue(result),
        lastSyncedAt: new Date(),
      },
      create: {
        searcherId,
        searchResultsId: firstString(result.searchResultsId, result.id),
        exchangeObjectId,
        exchangeObjectEntityType: firstString(result.exchangeObjectEntityType),
        searchResultStatus: firstString(result.searchResultStatus),
        matchingPercentage: asNumber(result.matchingPercentage),
        dateFound: asDate(result.dateFound),
        dateSent: asDate(result.dateSent),
        dateViewed: asDate(result.dateViewed),
        dateContactFormClicked: asDate(result.dateContactFormClicked),
        isLiked: typeof result.isLiked === "boolean" ? result.isLiked : null,
        objectAddress: firstString(
          exchangeObject.addressLine,
          exchangeObject.displayAddress,
          address.description,
          [address.street ?? address.streetName, address.houseNumber, address.houseNumberAddition ?? address.houseNumberExtension].filter(Boolean).join(" ")
        ),
        objectCity: firstString(address.city, exchangeObject.city),
        objectPrice: asNumber(price.amount ?? price.value ?? price.sellingPrice ?? price.rentingPrice ?? exchangeObject.price),
        objectUrl: firstString(exchangeObject.url, exchangeObject.moveUrl),
        matchedCriteria: jsonValue(result.matchedSearchCriteria ?? null),
        nonMatchedCriteria: jsonValue(result.nonMatchedSearchCriteria ?? null),
        raw: jsonValue(result),
      },
    });
    resultsUpserted += 1;
  }

  if (!searchersUpserted && !resultsUpserted) return null;
  const opportunities = await recalculateActionOpportunities();
  return { searchers: searchersUpserted, results: resultsUpserted, opportunities };
}

async function ingestKadasterSaveCapture(capture: RealworksNetworkCapture) {
  if (!capture.path?.includes("/servlets/objects/broker.kadaster/save")) return null;

  const fields = parsePreviewRecord(capture.request_body_preview);
  const objectCode = firstString(fields.kadlisnr, fields.objectCode, fields.objectcode, fields.lisnr);
  const kadaster = kadasterRegelFromRealworksFields(fields);
  if (!objectCode || !kadaster) {
    return { ignored: true, ignoredReason: "Geen objectcode of kadasterdata in broker.kadaster/save" };
  }

  const project = await prisma.project.findFirst({
    where: { realworksId: objectCode },
    orderBy: { updatedAt: "desc" },
  });

  if (!project) {
    return { ignored: true, ignoredReason: "Geen project gevonden voor kadaster-save", objectCode, kadaster };
  }

  await prisma.project.update({
    where: { id: project.id },
    data: {
      kadGemeente: kadaster.gemeente ?? project.kadGemeente,
      kadSectie: kadaster.sectie ?? project.kadSectie,
      kadNummer: kadaster.nummer ?? project.kadNummer,
      kadGrootte: kadaster.grootteM2 ?? project.kadGrootte,
    },
  });

  return { updated: true, projectId: project.id, objectCode, kadaster };
}

function parseOptionalDate(value: unknown) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

async function storeBackupCapture(capture: RealworksNetworkCapture & {
  received_at?: string;
  response_body: string;
}) {
  try {
    await prisma.realworksBackupCapture.create({
      data: {
        source: firstString(capture.source),
        capturedAt: parseOptionalDate(capture.captured_at),
        receivedAt: parseOptionalDate(capture.received_at) || new Date(),
        host: firstString(capture.host) || "",
        path: firstString(capture.path) || "",
        query: firstString(capture.query),
        url: firstString(capture.url) || "",
        pageUrl: firstString(capture.page_url),
        method: firstString(capture.method),
        status: typeof capture.status === "number" ? capture.status : null,
        contentType: firstString(capture.content_type),
        transport: firstString(capture.transport),
        hints: jsonValue(capture.hints ?? null),
        requestBodyPreview: firstString(capture.request_body_preview),
        responseBody: firstString(capture.response_body),
        responseTruncated: Boolean(capture.response_truncated),
        linkText: firstString(capture.link_text),
        linkTarget: firstString(capture.link_target),
        onclickPreview: firstString(capture.onclick_preview),
        popupTarget: firstString(capture.popup_target),
        formTarget: firstString(capture.form_target),
        formName: firstString(capture.form_name),
        formId: firstString(capture.form_id),
        formTrigger: firstString(capture.form_trigger),
      },
    });
  } catch (error) {
    console.warn("[realworks-backup-capture] opslaan mislukt:", error);
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: NextRequest) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401, headers: CORS_HEADERS });
  }

  const capture = await request.json() as RealworksNetworkCapture;
  if (!capture?.url || typeof capture.url !== "string") {
    return NextResponse.json({ error: "url is verplicht" }, { status: 400, headers: CORS_HEADERS });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(capture.url);
  } catch {
    return NextResponse.json({ error: "url is ongeldig" }, { status: 400, headers: CORS_HEADERS });
  }

  if (!["backup.realworks.nl", "crm.realworks.nl"].includes(parsedUrl.hostname)) {
    return NextResponse.json(
      { error: "Alleen Realworks hosts zijn toegestaan" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const normalizedCapture = {
    ...capture,
    received_at: new Date().toISOString(),
    host: parsedUrl.hostname,
    path: parsedUrl.pathname,
    query: parsedUrl.search,
    response_body: typeof capture.response_body === "string"
      ? capture.response_body.slice(0, MAX_RESPONSE_BODY_CHARS)
      : "",
  };

  console.log("[realworks-backup-capture]", {
    source: normalizedCapture.source,
    host: normalizedCapture.host,
    path: normalizedCapture.path,
    query: normalizedCapture.query,
    url: normalizedCapture.url,
    pageUrl: normalizedCapture.page_url,
    method: normalizedCapture.method,
    status: normalizedCapture.status,
    contentType: normalizedCapture.content_type,
    responseChars: normalizedCapture.response_body.length,
    truncated: normalizedCapture.response_truncated,
    transport: normalizedCapture.transport,
    linkText: "link_text" in normalizedCapture ? normalizedCapture.link_text : undefined,
    linkTarget: "link_target" in normalizedCapture ? normalizedCapture.link_target : undefined,
    popupTarget: "popup_target" in normalizedCapture ? normalizedCapture.popup_target : undefined,
    onclickPreview: "onclick_preview" in normalizedCapture ? normalizedCapture.onclick_preview : undefined,
    formTarget: "form_target" in normalizedCapture ? normalizedCapture.form_target : undefined,
    formName: "form_name" in normalizedCapture ? normalizedCapture.form_name : undefined,
    formId: "form_id" in normalizedCapture ? normalizedCapture.form_id : undefined,
    formTrigger: "form_trigger" in normalizedCapture ? normalizedCapture.form_trigger : undefined,
    requestBodyPreview: normalizedCapture.request_body_preview?.slice(0, 4000),
  });

  await storeBackupCapture(normalizedCapture);
  const ingestResult = normalizedCapture.source?.includes("realworks_search") ? await serialIngest(()=>ingestSearchersCapture(normalizedCapture)) : null;
  const kadasterIngestResult = await ingestKadasterSaveCapture(normalizedCapture);

  const configuredWebhookUrl = process.env.REALWORKS_BACKUP_CAPTURE_WEBHOOK_URL;
  const n8nUrl = process.env.N8N_URL;
  const webhookUrl = configuredWebhookUrl
    || (n8nUrl ? `${n8nUrl.replace(/\/$/, "")}/webhook/realworks-backup-capture` : null);

  if (!webhookUrl) {
    return NextResponse.json(
      { success: true, forwarded: false, reason: "Geen capture webhook geconfigureerd", ingest: ingestResult, kadasterIngest: kadasterIngestResult },
      { headers: CORS_HEADERS }
    );
  }

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.N8N_WEBHOOK_SECRET
          ? { "x-webhook-secret": process.env.N8N_WEBHOOK_SECRET }
          : {}),
      },
      body: JSON.stringify(normalizedCapture),
    });

    return NextResponse.json(
      { success: true, forwarded: res.ok, webhookStatus: res.status, ingest: ingestResult, kadasterIngest: kadasterIngestResult },
      { headers: CORS_HEADERS }
    );
  } catch (error) {
    console.warn("[realworks-backup-capture] webhook forward mislukt:", error);
    return NextResponse.json(
      { success: true, forwarded: false, error: "Webhook forward mislukt", ingest: ingestResult, kadasterIngest: kadasterIngestResult },
      { headers: CORS_HEADERS }
    );
  }
}
