"use client";

import VoorstelIntrekken from "@/components/VoorstelIntrekken";
import Link from "next/link";
import { ProjectBids } from "@/components/projecten/Biedingen";
import { LijstVanZaken } from "@/components/projecten/LijstVanZaken";
import ProjectSocial from "@/components/social/ProjectSocial";
import CancelProject from "@/components/projects/CancelProject";
import ProjectPromotion from "@/components/promotie/ProjectPromotion";
import { readPromotion, type Promotion } from "@/lib/promotion";

import { ReferralButton } from "@/components/hypotheek/ReferralForm";
import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  ArrowLeftIcon,
  PencilIcon,
  FolderIcon,
  HomeModernIcon,
  MapPinIcon,
  PhoneIcon,
  EnvelopeIcon,
  UserIcon,
  PlusIcon,
  ClipboardDocumentListIcon,
  CheckCircleIcon,
  ClockIcon,
  ExclamationCircleIcon,
  XMarkIcon,
  CalendarIcon,
  PhoneArrowDownLeftIcon,
  PhoneArrowUpRightIcon,
  ArrowTopRightOnSquareIcon,
  ChatBubbleLeftEllipsisIcon,
  UserCircleIcon,
  CheckIcon,
  TrashIcon,
  LinkSlashIcon,
  ArrowPathIcon,
  ArrowDownTrayIcon,
  PlayCircleIcon,
  SparklesIcon,
  DocumentTextIcon,
  BanknotesIcon,
  ChevronDownIcon,
  UserGroupIcon,
  EyeIcon,
} from "@heroicons/react/24/outline";
import {
  PROJECT_TYPE_LABELS,
  PROJECT_TYPE_COLORS,
  STATUS_FLOW,
  projectProgressStages,
  canRecordVerbalAgreement,
  STATUS_LABELS,
  STATUS_COLORS,
  VERKOOPMETHODE_LABELS,
  VERKOOPSTART_LABELS,
} from "@/lib/projectTypes";
import { AANKOOP_WERKGEBIED_DEFAULT, aankoopTarievenFromProject } from "@/lib/otdAankoop";
import { getProjectInvoiceIdempotencyKey, type ProjectInvoiceType } from "@/lib/debiteurenInvoicePayload";
import TaxatieControlePanel from "./TaxatieControlePanel";

const MAUTIC_URL =
  process.env.NEXT_PUBLIC_MAUTIC_URL || "https://connect.devreemakelaardij.nl";
const DEBITEUREN_URL =
  process.env.NEXT_PUBLIC_DEBITEUREN_URL || "https://debiteuren.devreemakelaardij.nl";

const OTD_PROPOSAL_OPTIONS = [
  {
    value: "DIRECT",
    label: "Direct starten",
    description: "Akkoord betekent opdracht tekenen en starten.",
  },
  {
    value: "SLAPEND",
    label: "Stille verkoop",
    description: "Wel akkoord, nog niet breed zichtbaar.",
  },
  {
    value: "UITGESTELD",
    label: "Toekomstig aanbod",
    description: "Akkoord vastleggen met latere start.",
  },
];

function projectInvoiceType(projectType?: string | null): ProjectInvoiceType | null {
  if (projectType === "TAXATIE") return "taxatie";
  if (projectType === "VERKOOP") return "verkoop";
  if (projectType === "AANKOOP") return "aankoop";
  return null;
}

function projectInvoiceTitle(invoiceType: ProjectInvoiceType | null) {
  if (invoiceType === "verkoop") return "Verkoopfactuur voorbereiden";
  if (invoiceType === "aankoop") return "Aankoopfactuur voorbereiden";
  return "Taxatiefactuur voorbereiden";
}

function projectInvoiceDefaultDescription(invoiceType: ProjectInvoiceType | null) {
  if (invoiceType === "verkoop") return "Courtage verkoop";
  if (invoiceType === "aankoop") return "Aankoopbegeleiding";
  return "Taxatierapport";
}

interface User {
  id: string;
  name: string;
  role: string;
}

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  category: string | null;
  assignee: User;
  creator: { id: string; name: string };
  completedAt: string | null;
  createdAt: string;
}

interface Call {
  id: string;
  callId: string;
  timestamp: string;
  status: string;
  reason: string | null;
  direction: string;
  callerNumber: string;
  callerName: string | null;
  destinationNumber: string;
  destinationUser: string | null;
  contactName: string | null;
  mauticContactId: number | null;
  _count: { notes: number };
}

interface CallNote {
  id: string;
  note: string;
  createdBy: string;
  createdAt: string;
}

interface MauticContactFull {
  id: number;
  firstname: string;
  lastname: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  company: string | null;
  points: number;
  lastActive: string | null;
  address1: string | null;
  city: string | null;
  zipcode: string | null;
  country: string | null;
  website: string | null;
  aiProfile: string | null;
  tags: string[];
  dateAdded: string | null;
}

interface WoningData {
  id: number;
  slug: string;
  link: string;
  title: string;
  featuredImage: string | null;
  acf: {
    status?: string;           // "Beschikbaar", "Verkocht o.v.", "Verkocht", "Verhuurd", "Onder bod"
    koopsom?: number;
    koopprijs_label?: string;
    huurprijs?: number;
    koopconditie?: string;
    aanvaarding?: string;
    woonoppervlakte?: number;
    kadastrale_oppervlakte?: number;
    inhoud?: number;
    aantal_kamers?: number;
    bouwjaar?: string;
    bouwvorm?: string;
    woonhuissoort?: string;
    woonhuistype?: string;
    energielabel_datum?: string;
    gemeente?: string;
    provincie?: string;
    energieklasse?: string;
    straat?: string;
    huisnummer?: string;
    postcode?: string;
    plaats?: string;
    wijk?: string;
    realworks_id?: string;
    aanbiedingstekst?: string;
    intro_tekst_ai?: string;
    woning_beschrijving_ai?: string;
    buiten_beschrijving_ai?: string;
    indeling_beschrijving_ai?: string;
    locatie_beschrijving_ai?: string;
    meta_description_ai?: string;
    floorplanner_fml?: string;
    tour_360_url?: string;
    woning_video_url?: string;
    isolatievormen?: string;
    verwarming?: string;
    voorzieningen?: string;
    ligging?: string;
    coordinaten_x?: string;
    coordinaten_y?: string;
    [key: string]: unknown;
  };
}

interface WoningWebsiteEdit {
  title: string;
  slug: string;
  postStatus: string;
  realworks_id: string;
  status: string;
  koopsom: string;
  koopprijs_label: string;
  huurprijs: string;
  koopconditie: string;
  aanvaarding: string;
  woonoppervlakte: string;
  kadastrale_oppervlakte: string;
  inhoud: string;
  aantal_kamers: string;
  bouwjaar: string;
  bouwvorm: string;
  woonhuissoort: string;
  woonhuistype: string;
  energieklasse: string;
  energielabel_datum: string;
  straat: string;
  huisnummer: string;
  postcode: string;
  plaats: string;
  gemeente: string;
  provincie: string;
  wijk: string;
  coordinaten_x: string;
  coordinaten_y: string;
  ligging: string;
  isolatievormen: string;
  verwarming: string;
  voorzieningen: string;
  aanbiedingstekst: string;
  intro_tekst_ai: string;
  woning_beschrijving_ai: string;
  buiten_beschrijving_ai: string;
  indeling_beschrijving_ai: string;
  locatie_beschrijving_ai: string;
  meta_description_ai: string;
  floorplanner_fml: string;
  tour_360_url: string;
  woning_video_url: string;
  foto_urls: string;
  interne_notitie: string;
}

interface ProjectContact {
  id: string;
  mauticContactId: number;
  role: string;
  label: string | null;
  addedAt: string;
  // Verrijkt na ophalen uit Mautic
  name?: string;
  points?: number;
  lastActive?: string | null;
}

interface ProjectProposal {
  revokedAt?: string | null;
  id: string;
  publicUrl: string | null;
  status: string;
  selectedVerkoopstart: string | null;
  selectedStartdatum: string | null;
  selectedStartReden: string | null;
  selectedSilentSale: boolean | null;
  selectedRemarks: string | null;
  documensoDocumentId: number | null;
  documensoEnvelopeId: string | null;
  documensoSigningUrl: string | null;
  errorMessage: string | null;
  expiresAt: string | null;
  viewedAt: string | null;
  lastViewedAt: string | null;
  viewCount: number;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
  events?: ProjectProposalEvent[];
}

interface ProjectProposalEvent {
  id: string;
  eventType: string;
  sessionId: string | null;
  activeSeconds: number | null;
  path: string | null;
  referrer: string | null;
  userAgent: string | null;
  viewport: string | null;
  createdAt: string;
}

interface Project {
  id: string;
  name: string;
  description: string | null;
  type: string;
  status: string; // legacy
  projectStatus: string | null; // nieuw
  verbalAgreementAt?: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  verkoopstart: string | null;
  startdatum: string | null;
  startReden: string | null;
  address: string | null;
  // Woning
  woningAdres: string | null;
  woningPostcode: string | null;
  woningPlaats: string | null;
  kadGemeente: string | null;
  kadSectie: string | null;
  kadNummer: string | null;
  kadGrootte: string | null;
  woningOppervlakte: string | null;
  // Commercieel
  vraagprijs: number | null;
  courtagePercentage: string | null;
  aanvaarding: string | null;
  verkoopmethode: string | null;
  bijzondereAfspraken: string | null;
  // Kosten
  promotion: Promotion | null;
  kostenPubliciteit: number | null;
  kostenEnergielabel: number | null;
  kostenJuridisch: number | null;
  kostenBouwkundig: number | null;
  kostenIntrekking: number | null;
  kostenBedenktijd: number | null;
  // Aankooptarieven (alleen type=AANKOOP; null = platformdefault)
  aankoopTariefVast: number | null;
  aankoopToeslagExtraWoning: number | null;
  aankoopMaxWoningen: number | null;
  aankoopKostenNietDoorzetten: number | null;
  aankoopWerkgebied: string | null;
  // Overig
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  notionPageId: string | null;
  mauticContactId: number | null;
  realworksId: string | null;
  // Hypotheekadviseur (alleen relevant bij TAXATIE)
  hypotheekAdviseurId: string | null;
  hypotheekAdviseur: { id: string; naam: string; bedrijf: string | null } | null;
  contacts: ProjectContact[];
  proposals: ProjectProposal[];
  tasks: Task[];
  calls: Call[];
  createdAt: string;
  updatedAt: string;
}

const WEBSITE_POST_STATUS_OPTIONS = [
  { value: "publish", label: "Gepubliceerd" },
  { value: "draft", label: "Concept" },
  { value: "pending", label: "Wacht op review" },
  { value: "private", label: "Prive" },
];

const WEBSITE_TEXT_FIELDS: Array<{ key: keyof WoningWebsiteEdit; label: string; rows?: number }> = [
  { key: "aanbiedingstekst", label: "Aanbiedingstekst", rows: 7 },
  { key: "intro_tekst_ai", label: "Intro tekst AI", rows: 3 },
  { key: "woning_beschrijving_ai", label: "Woning beschrijving AI", rows: 5 },
  { key: "indeling_beschrijving_ai", label: "Indeling beschrijving AI", rows: 5 },
  { key: "buiten_beschrijving_ai", label: "Buiten beschrijving AI", rows: 4 },
  { key: "locatie_beschrijving_ai", label: "Locatie beschrijving AI", rows: 4 },
  { key: "meta_description_ai", label: "Meta description AI", rows: 2 },
];

function valueAsString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function numericOrNull(value: string): number | null {
  const clean = value.replace(/\./g, "").replace(",", ".").trim();
  if (!clean) return null;
  const number = Number(clean);
  return Number.isFinite(number) ? number : null;
}

function textOrEmpty(value: string): string {
  return value.trim();
}

function emptyWebsiteEdit(): WoningWebsiteEdit {
  return {
    title: "",
    slug: "",
    postStatus: "publish",
    realworks_id: "",
    status: "Beschikbaar",
    koopsom: "",
    koopprijs_label: "",
    huurprijs: "",
    koopconditie: "",
    aanvaarding: "",
    woonoppervlakte: "",
    kadastrale_oppervlakte: "",
    inhoud: "",
    aantal_kamers: "",
    bouwjaar: "",
    bouwvorm: "",
    woonhuissoort: "",
    woonhuistype: "",
    energieklasse: "",
    energielabel_datum: "",
    straat: "",
    huisnummer: "",
    postcode: "",
    plaats: "",
    gemeente: "",
    provincie: "",
    wijk: "",
    coordinaten_x: "",
    coordinaten_y: "",
    ligging: "",
    isolatievormen: "",
    verwarming: "",
    voorzieningen: "",
    aanbiedingstekst: "",
    intro_tekst_ai: "",
    woning_beschrijving_ai: "",
    buiten_beschrijving_ai: "",
    indeling_beschrijving_ai: "",
    locatie_beschrijving_ai: "",
    meta_description_ai: "",
    floorplanner_fml: "",
    tour_360_url: "",
    woning_video_url: "",
    foto_urls: "",
    interne_notitie: "",
  };
}

function websiteEditFromData(project: Project, woning: WoningData | null): WoningWebsiteEdit {
  const acf = woning?.acf || {};
  return {
    ...emptyWebsiteEdit(),
    title: woning?.title || project.name || "",
    slug: woning?.slug || "",
    realworks_id: valueAsString(acf.realworks_id || project.realworksId || ""),
    status: valueAsString(acf.status || "Beschikbaar"),
    koopsom: valueAsString(acf.koopsom ?? project.vraagprijs ?? ""),
    koopprijs_label: valueAsString(acf.koopprijs_label || ""),
    huurprijs: valueAsString(acf.huurprijs || ""),
    koopconditie: valueAsString(acf.koopconditie || ""),
    aanvaarding: valueAsString(acf.aanvaarding || project.aanvaarding || ""),
    woonoppervlakte: valueAsString(acf.woonoppervlakte || project.woningOppervlakte || ""),
    kadastrale_oppervlakte: valueAsString(acf.kadastrale_oppervlakte || project.kadGrootte || ""),
    inhoud: valueAsString(acf.inhoud || ""),
    aantal_kamers: valueAsString(acf.aantal_kamers || ""),
    bouwjaar: valueAsString(acf.bouwjaar || ""),
    bouwvorm: valueAsString(acf.bouwvorm || ""),
    woonhuissoort: valueAsString(acf.woonhuissoort || ""),
    woonhuistype: valueAsString(acf.woonhuistype || ""),
    energieklasse: valueAsString(acf.energieklasse || ""),
    energielabel_datum: valueAsString(acf.energielabel_datum || ""),
    straat: valueAsString(acf.straat || project.woningAdres || ""),
    huisnummer: valueAsString(acf.huisnummer || ""),
    postcode: valueAsString(acf.postcode || project.woningPostcode || ""),
    plaats: valueAsString(acf.plaats || project.woningPlaats || ""),
    gemeente: valueAsString(acf.gemeente || project.kadGemeente || ""),
    provincie: valueAsString(acf.provincie || ""),
    wijk: valueAsString(acf.wijk || ""),
    coordinaten_x: valueAsString(acf.coordinaten_x || ""),
    coordinaten_y: valueAsString(acf.coordinaten_y || ""),
    ligging: valueAsString(acf.ligging || ""),
    isolatievormen: valueAsString(acf.isolatievormen || ""),
    verwarming: valueAsString(acf.verwarming || ""),
    voorzieningen: valueAsString(acf.voorzieningen || ""),
    aanbiedingstekst: valueAsString(acf.aanbiedingstekst || ""),
    intro_tekst_ai: valueAsString(acf.intro_tekst_ai || ""),
    woning_beschrijving_ai: valueAsString(acf.woning_beschrijving_ai || ""),
    buiten_beschrijving_ai: valueAsString(acf.buiten_beschrijving_ai || ""),
    indeling_beschrijving_ai: valueAsString(acf.indeling_beschrijving_ai || ""),
    locatie_beschrijving_ai: valueAsString(acf.locatie_beschrijving_ai || ""),
    meta_description_ai: valueAsString(acf.meta_description_ai || ""),
    floorplanner_fml: valueAsString(acf.floorplanner_fml || ""),
    tour_360_url: valueAsString(acf.tour_360_url || ""),
    woning_video_url: valueAsString(acf.woning_video_url || ""),
    foto_urls: woning?.featuredImage || "",
  };
}

function acfFromWebsiteEdit(edit: WoningWebsiteEdit) {
  return {
    realworks_id: textOrEmpty(edit.realworks_id),
    status: textOrEmpty(edit.status),
    koopsom: numericOrNull(edit.koopsom),
    koopprijs_label: textOrEmpty(edit.koopprijs_label),
    huurprijs: numericOrNull(edit.huurprijs),
    koopconditie: textOrEmpty(edit.koopconditie),
    aanvaarding: textOrEmpty(edit.aanvaarding),
    woonoppervlakte: numericOrNull(edit.woonoppervlakte),
    kadastrale_oppervlakte: numericOrNull(edit.kadastrale_oppervlakte),
    inhoud: numericOrNull(edit.inhoud),
    aantal_kamers: numericOrNull(edit.aantal_kamers),
    bouwjaar: textOrEmpty(edit.bouwjaar),
    bouwvorm: textOrEmpty(edit.bouwvorm),
    woonhuissoort: textOrEmpty(edit.woonhuissoort),
    woonhuistype: textOrEmpty(edit.woonhuistype),
    energieklasse: textOrEmpty(edit.energieklasse),
    energielabel_datum: textOrEmpty(edit.energielabel_datum),
    straat: textOrEmpty(edit.straat),
    huisnummer: textOrEmpty(edit.huisnummer),
    postcode: textOrEmpty(edit.postcode),
    plaats: textOrEmpty(edit.plaats),
    gemeente: textOrEmpty(edit.gemeente),
    provincie: textOrEmpty(edit.provincie),
    wijk: textOrEmpty(edit.wijk),
    coordinaten_x: textOrEmpty(edit.coordinaten_x),
    coordinaten_y: textOrEmpty(edit.coordinaten_y),
    ligging: textOrEmpty(edit.ligging),
    isolatievormen: textOrEmpty(edit.isolatievormen),
    verwarming: textOrEmpty(edit.verwarming),
    voorzieningen: textOrEmpty(edit.voorzieningen),
    aanbiedingstekst: edit.aanbiedingstekst,
    intro_tekst_ai: edit.intro_tekst_ai,
    woning_beschrijving_ai: edit.woning_beschrijving_ai,
    buiten_beschrijving_ai: edit.buiten_beschrijving_ai,
    indeling_beschrijving_ai: edit.indeling_beschrijving_ai,
    locatie_beschrijving_ai: edit.locatie_beschrijving_ai,
    meta_description_ai: edit.meta_description_ai,
    floorplanner_fml: textOrEmpty(edit.floorplanner_fml),
    tour_360_url: textOrEmpty(edit.tour_360_url),
    woning_video_url: textOrEmpty(edit.woning_video_url),
  };
}

function normalizeRealworksPaste(raw: string) {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
}

function pastedValue(raw: string, key: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const quoted = raw.match(new RegExp(`"${escapedKey}"\\s*:\\s*"([^"]*)"`, "i"));
  if (quoted) return quoted[1].trim();
  const bare = raw.match(new RegExp(`"${escapedKey}"\\s*:\\s*([^,}\\n\\r]*)`, "i"));
  return bare ? bare[1].replace(/^"+|"+$/g, "").trim() : "";
}

function pastedNumber(raw: string, key: string): string {
  return pastedValue(raw, key).replace(/[^\d.,-]/g, "");
}

function pastedHouseNumber(raw: string): string {
  const hoofdnummer = pastedValue(raw, "hoofdnummer");
  const toevoeging = pastedValue(raw, "toevoeging");
  return [hoofdnummer, toevoeging].filter(Boolean).join("");
}

function pastedPhotoUrls(raw: string): string {
  const urls = Array.from(raw.matchAll(/"link"\s*:\s*"([^"]+)"/gi))
    .map((match) => match[1])
    .filter((url) => /^https?:\/\//i.test(url));
  return Array.from(new Set(urls)).join("\n");
}

function titleFromPastedAddress(raw: string, fallback: string) {
  const street = pastedValue(raw, "straat");
  const number = pastedHouseNumber(raw);
  const city = pastedValue(raw, "plaats");
  return [[street, number].filter(Boolean).join(" "), city].filter(Boolean).join(", ") || fallback;
}

function websiteEditFromRealworksPaste(current: WoningWebsiteEdit, rawInput: string): WoningWebsiteEdit {
  const raw = normalizeRealworksPaste(rawInput);
  const koopprijs = pastedNumber(raw, "koopprijs");
  const prijsvoorvoegsel = pastedValue(raw, "koopprijsvoorvoegsel");
  const koopconditie = pastedValue(raw, "koopconditie");
  const fotoUrls = pastedPhotoUrls(raw);
  const status = pastedValue(raw, "status");

  return {
    ...current,
    title: titleFromPastedAddress(raw, current.title),
    realworks_id: pastedValue(raw, "id") || current.realworks_id,
    status: status || current.status,
    straat: pastedValue(raw, "straat") || current.straat,
    huisnummer: pastedHouseNumber(raw) || current.huisnummer,
    postcode: pastedValue(raw, "postcode") || current.postcode,
    plaats: pastedValue(raw, "plaats") || current.plaats,
    provincie: pastedValue(raw, "provincie") || current.provincie,
    koopsom: koopprijs || current.koopsom,
    koopprijs_label: [prijsvoorvoegsel, koopprijs ? `EUR ${koopprijs}` : "", koopconditie].filter(Boolean).join(" ") || current.koopprijs_label,
    koopconditie: koopconditie || current.koopconditie,
    aanvaarding: pastedValue(raw, "aanvaarding") || current.aanvaarding,
    aantal_kamers: pastedNumber(raw, "aantalKamers") || current.aantal_kamers,
    bouwjaar: pastedValue(raw, "bouwjaar") || current.bouwjaar,
    bouwvorm: pastedValue(raw, "bouwvorm") || current.bouwvorm,
    energieklasse: pastedValue(raw, "energieklasse") || current.energieklasse,
    energielabel_datum: pastedValue(raw, "energiedatum").slice(0, 10) || current.energielabel_datum,
    inhoud: pastedNumber(raw, "inhoud") || current.inhoud,
    kadastrale_oppervlakte: pastedNumber(raw, "totaleKadestraleOppervlakte") || current.kadastrale_oppervlakte,
    woonoppervlakte: pastedNumber(raw, "woonoppervlakte") || current.woonoppervlakte,
    woonhuissoort: pastedValue(raw, "woonhuissoort") || current.woonhuissoort,
    woonhuistype: pastedValue(raw, "woonhuistype") || current.woonhuistype,
    isolatievormen: pastedValue(raw, "isolatievormen") || current.isolatievormen,
    ligging: pastedValue(raw, "liggingen") || current.ligging,
    verwarming: pastedValue(raw, "verwarmingsoorten") || current.verwarming,
    voorzieningen: pastedValue(raw, "voorzieningenWonen") || current.voorzieningen,
    foto_urls: fotoUrls || current.foto_urls,
    interne_notitie: fotoUrls
      ? `Geimporteerd uit Realworks JSON met ${fotoUrls.split("\n").length} media-link(s).`
      : current.interne_notitie,
  };
}

interface DebiteurenKlant {
  id: number;
  naam: string;
  email: string | null;
  telefoon: string | null;
  adres: string | null;
  postcode: string | null;
  plaats: string | null;
}

interface DebiteurenFactuur {
  id: number;
  factuurnummer: number;
  betreft: string;
  datum: string | null;
  vervaldatum: string | null;
  betaaldOp: string | null;
  bedragIncl: number;
  betaald: boolean;
  verlopen: boolean;
  hash: string | null;
}

interface DebiteurenData {
  link: {
    id: string;
    debiteurenKlantId: number;
    klantNaam: string | null;
    klantEmail: string | null;
    klantAdres: string | null;
    lastCheckedAt: string | null;
  } | null;
  summary: {
    klant: DebiteurenKlant;
    samenvatting: {
      openstaandBedrag: number;
      verlopenBedrag: number;
      openFacturen: number;
      verlopenFacturen: number;
      laatsteFacturen: DebiteurenFactuur[];
    };
  } | null;
  invoices?: ProjectDebiteurenInvoice[];
  debiteurenUrl?: string;
  error?: string;
}

interface ProjectDebiteurenInvoice {
  id: string;
  debiteurenKlantId: number;
  debiteurenFactuurId: number;
  factuurnummer: number | null;
  invoiceType: string;
  subject: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  amountExcl: number;
  amountIncl: number;
  status: string | null;
  paidAt: string | null;
  overdue: boolean;
  hash: string | null;
  idempotencyKey: string;
  lastSyncedAt: string | null;
  syncError: string | null;
  createdBy: string | null;
  createdAt: string;
  invoiceUrl: string;
}

interface ContactNormalizationWarning {
  code: string;
  field: string | null;
  message: string;
}

interface DebiteurenInvoicePreviewData {
  preview: {
    result: string;
    invoice: {
      subject: string;
      invoiceDate: string;
      dueDate: string;
      paymentTerms: string;
      amountExcl: number;
      amountIncl: number;
      lines: Array<{
        description: string;
        amountExcl: number;
        vatRate: number;
        vatAmount: number;
        amountIncl: number;
      }>;
    } | null;
  };
}

interface DebiteurenInvoiceCreateData {
  success?: boolean;
  result: string;
  invoice: {
    id: number;
    invoiceNumber: number;
    customerId: number;
    subject: string;
    invoiceDate: string | null;
    dueDate: string | null;
    amountExcl: number;
    amountIncl: number;
    hash: string | null;
  } | null;
  platformInvoice: ProjectDebiteurenInvoice | null;
  invoiceUrl: string | null;
  message?: string;
}

type ActiveTab = "social" | "taken" | "telefonie" | "woning" | "kijkers" | "dossier" | "taxatieControle";

interface KijkerLead {
  id: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  status: string;
  prioriteit: string;
  mauticContactId: string | null;
  gekoppeldOp: string;
}

interface Bezichtiging {
  id: string;
  agbegin: string | null;
  agend: string | null;
  aglocation: string | null;
  medewerkerFullname: string | null;
  agowner: string | null;
  contactNaam: string | null;
  contactEmail: string | null;
  contactTelefoon: string | null;
  leadId: string | null;
  enrichmentStatus: string | null;
  cheatsheetStatus: string | null;
  cheatsheetUrl: string | null;
  lead: { id: string; status: string; prioriteit: string } | null;
}

interface BezichtigingenData {
  bezichtigingen: Bezichtiging[];
  kijkers: KijkerLead[];
}

interface MauticEvent {
  id: string;
  mauticContactId: number;
  eventType: string;
  emailName: string | null;
  clickedUrl: string | null;
  occurredAt: string;
}

function EmailActivitySection({ contactId }: { contactId: number }) {
  const [events, setEvents] = useState<MauticEvent[]>([]);
  const [loading, setLoading] = useState(true);
  // Stabiel referentiemoment voor "X dagen geleden"-labels (één keer per mount).
  const [now] = useState(() => Date.now());

  useEffect(() => {
    // Bewuste laadindicator bij (her)ophalen uit de externe Mautic-API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetch(`/api/mautic/events?contactId=${contactId}&limit=10`)
      .then((r) => r.json())
      .then((data) => setEvents(data.events || []))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, [contactId]);

  const hasRecentClick = events.some((e) => {
    if (e.eventType !== "email.click") return false;
    const daysSince = (now - new Date(e.occurredAt).getTime()) / (1000 * 60 * 60 * 24);
    return daysSince < 14;
  });

  if (loading) {
    return (
      <div className="mb-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Email activiteit</p>
        <p className="text-xs text-gray-400">Laden...</p>
      </div>
    );
  }

  if (events.length === 0) return null;

  return (
    <div className="mb-4">
      <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Email activiteit</p>
      {hasRecentClick && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
          </span>
          Actief in de afgelopen 2 weken
        </div>
      )}
      <div className="space-y-1">
        {events.map((event) => {
          const daysSince = Math.floor((now - new Date(event.occurredAt).getTime()) / (1000 * 60 * 60 * 24));
          const timeLabel = daysSince === 0 ? "Vandaag" : daysSince === 1 ? "Gisteren" : `${daysSince} dagen geleden`;
          const isClick = event.eventType === "email.click";
          return (
            <div key={event.id} className="flex items-start gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-gray-50">
              <span className={`mt-0.5 flex-shrink-0 rounded-full px-1.5 py-0.5 font-medium ${isClick ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-600"}`}>
                {isClick ? "Click" : "Open"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-gray-700">{event.emailName || "Email"}</p>
                {event.clickedUrl && (
                  <p className="truncate text-gray-400">{event.clickedUrl}</p>
                )}
              </div>
              <span className="flex-shrink-0 text-gray-400">{timeLabel}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function getProjectStatusLabel(project: Project): string {
  if (project.projectStatus && STATUS_LABELS[project.projectStatus]) {
    return STATUS_LABELS[project.projectStatus];
  }
  const legacyMap: Record<string, string> = {
    lead: "Lead", actief: "Actief", afgerond: "Afgerond", geannuleerd: "Geannuleerd",
  };
  return legacyMap[project.status] || project.status;
}

function getProjectStatusColor(project: Project): string {
  if (project.projectStatus && STATUS_COLORS[project.projectStatus]) {
    return `${STATUS_COLORS[project.projectStatus]} border border-transparent`;
  }
  const legacyMap: Record<string, string> = {
    lead: "bg-gray-100 text-gray-600 border-gray-200",
    actief: "bg-green-100 text-green-700 border-green-200",
    afgerond: "bg-gray-100 text-gray-600 border-gray-200",
    geannuleerd: "bg-red-100 text-red-600 border-red-200",
  };
  return legacyMap[project.status] || "bg-gray-100 text-gray-600 border-gray-200";
}

function StatusProgressBar({ project }: { project: Project }) {
  const currentStatus = project.projectStatus;
  if (!currentStatus) return null;
  const flow = projectProgressStages(project.type, currentStatus);
  const currentIndex = flow.indexOf(currentStatus);
  if (currentIndex === -1) return null;

  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {flow.map((step, i) => {
          const isDone = i < currentIndex;
          const isCurrent = i === currentIndex;
          return (
            <div key={step} className="flex shrink-0 items-center gap-1">
              <div className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium whitespace-nowrap ${
                isCurrent
                  ? `${STATUS_COLORS[step] || "bg-primary/10 text-primary"} ring-1 ring-current`
                  : isDone
                  ? "bg-green-50 text-green-600"
                  : "bg-gray-50 text-gray-400"
              }`}>
                {isDone && <CheckIcon className="h-2.5 w-2.5" />}
                {STATUS_LABELS[step] || step}
              </div>
              {i < flow.length - 1 && (
                <div className={`h-0.5 w-3 rounded ${isDone ? "bg-green-300" : "bg-gray-200"}`} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const priorityColors: Record<string, string> = {
  urgent: "bg-red-100 text-red-700 border-red-200",
  hoog: "bg-orange-100 text-orange-700 border-orange-200",
  normaal: "bg-blue-100 text-blue-700 border-blue-200",
  laag: "bg-gray-100 text-gray-600 border-gray-200",
};

const statusGroups = [
  { key: "open", label: "Open", icon: ExclamationCircleIcon, color: "text-amber-500" },
  { key: "bezig", label: "Bezig", icon: ClockIcon, color: "text-blue-500" },
  { key: "afgerond", label: "Afgerond", icon: CheckCircleIcon, color: "text-green-500" },
];

export default function ProjectDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const projectId = params.id as string;
  const facturatieRef = useRef<HTMLDivElement | null>(null);
  const focusDebiteuren = searchParams.get("focus") === "debiteuren";

  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>("taken");
  const [users, setUsers] = useState<User[]>([]);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab && ["taken", "telefonie", "woning", "kijkers", "dossier", "taxatieControle", "social"].includes(tab)) {
      setActiveTab(tab as ActiveTab);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!focusDebiteuren || loading || !facturatieRef.current) return;
    const timeout = window.setTimeout(() => {
      facturatieRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);

    return () => window.clearTimeout(timeout);
  }, [focusDebiteuren, loading]);

  // Woning
  const [woning, setWoning] = useState<WoningData | null>(null);
  const [woningLoading, setWoningLoading] = useState(false);
  const [woningError, setWoningError] = useState<string | null>(null);
  const [woningLookupId, setWoningLookupId] = useState<string | null>(null);
  const [woningStatusSaving, setWoningStatusSaving] = useState(false);
  const [woningStatusMessage, setWoningStatusMessage] = useState("");
  const [websiteEdit, setWebsiteEdit] = useState<WoningWebsiteEdit>(() => emptyWebsiteEdit());
  const [websiteEditSaving, setWebsiteEditSaving] = useState(false);
  const [websiteEditMessage, setWebsiteEditMessage] = useState("");
  const [websiteJsonCopied, setWebsiteJsonCopied] = useState(false);
  const [websitePasteText, setWebsitePasteText] = useState("");
  const [websiteWorkflowAction, setWebsiteWorkflowAction] = useState<"aanmelding" | "ai" | null>(null);

  // Kijkers & bezichtigingen
  const [kijkersData, setKijkersData] = useState<BezichtigingenData | null>(null);
  const [kijkersLoading, setKijkersLoading] = useState(false);

  // Edit project modal
  const [showEdit, setShowEdit] = useState(false);
  const [editData, setEditData] = useState({
    updatedAt: "",
    name: "", description: "", status: "", address: "",
    contactName: "", contactPhone: "", contactEmail: "",
    realworksId: "",
    // Nieuw
    type: "VERKOOP", projectStatus: "LEAD",
    verkoopstart: "", startdatum: "", startReden: "",
    woningAdres: "", woningPostcode: "", woningPlaats: "",
    kadGemeente: "", kadSectie: "", kadNummer: "", kadGrootte: "", woningOppervlakte: "",
    vraagprijs: "", courtagePercentage: "", aanvaarding: "", verkoopmethode: "", bijzondereAfspraken: "",
    kostenPubliciteit: "", kostenEnergielabel: "", kostenJuridisch: "",
    kostenBouwkundig: "", kostenIntrekking: "", kostenBedenktijd: "",
    aankoopTariefVast: "", aankoopToeslagExtraWoning: "", aankoopMaxWoningen: "",
    aankoopKostenNietDoorzetten: "", aankoopWerkgebied: "",
  });
  const [editSaving, setEditSaving] = useState(false);
  const [existingProject,setExistingProject]=useState<string|null>(null);
  const [editError, setEditError] = useState("");
  const [showEditWoning, setShowEditWoning] = useState(false);
  const [showEditCommercieel, setShowEditCommercieel] = useState(false);

  // Nieuwe taak modal
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTask, setNewTask] = useState({
    title: "", description: "", priority: "normaal",
    category: "", dueDate: "", assigneeId: "",
  });
  const [taskSaving, setTaskSaving] = useState(false);

  // Notitie modal
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteCallId, setNoteCallId] = useState("");
  const [noteCallName, setNoteCallName] = useState("");
  const [notes, setNotes] = useState<CallNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);

  // Contact detail panel
  const [showContactPanel, setShowContactPanel] = useState(false);
  const [contactDetail, setContactDetail] = useState<MauticContactFull | null>(null);
  const [contactDetailLoading, setContactDetailLoading] = useState(false);
  const [editingContact, setEditingContact] = useState(false);
  const [contactEditData, setContactEditData] = useState({
    firstname: "", lastname: "", email: "", phone: "", mobile: "",
    company: "", address1: "", city: "", zipcode: "", country: "", website: "",
  });
  const [contactEditSaving, setContactEditSaving] = useState(false);
  const [contactEditMessage, setContactEditMessage] = useState("");

  // Contact koppelen aan project
  const [showAddContact, setShowAddContact] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactSearchResults, setContactSearchResults] = useState<Array<{ id: number; firstname: string; lastname: string; email: string | null; phone: string | null; points: number }>>([]);
  const [contactSearchLoading, setContactSearchLoading] = useState(false);
  const [contactLinkSaving, setContactLinkSaving] = useState(false);
  // Inline nieuw contact aanmaken vanuit koppelpanel
  const [showInlineNewContact, setShowInlineNewContact] = useState(false);
  const [inlineNewContact, setInlineNewContact] = useState({ firstname: "", lastname: "", email: "", phone: "", mobile: "", company: "" });
  const [inlineNewContactSaving, setInlineNewContactSaving] = useState(false);
  const [inlineNewContactError, setInlineNewContactError] = useState("");

  // Debiteuren koppeling
  const [debiteurenData, setDebiteurenData] = useState<DebiteurenData | null>(null);
  const [debiteurenLoading, setDebiteurenLoading] = useState(false);
  const [debiteurenError, setDebiteurenError] = useState("");
  const [showDebiteurenSearch, setShowDebiteurenSearch] = useState(false);
  const [debiteurenSearch, setDebiteurenSearch] = useState("");
  const [debiteurenSearchResults, setDebiteurenSearchResults] = useState<DebiteurenKlant[]>([]);
  const [debiteurenSearchLoading, setDebiteurenSearchLoading] = useState(false);
  const [debiteurenLinkSaving, setDebiteurenLinkSaving] = useState(false);
  const [debiteurenMauticSaving, setDebiteurenMauticSaving] = useState(false);
  const [debiteurenMauticWarnings, setDebiteurenMauticWarnings] = useState<ContactNormalizationWarning[]>([]);
  const [projectInvoiceAmount, setProjectInvoiceAmount] = useState("");
  const [projectInvoiceAmountType, setProjectInvoiceAmountType] = useState<"excl" | "incl">("excl");
  const [projectInvoiceSubject, setProjectInvoiceSubject] = useState("");
  const [projectInvoiceDescription, setProjectInvoiceDescription] = useState("");
  const [projectInvoiceBank, setProjectInvoiceBank] = useState<"rabo" | "abn">("rabo");
  const [projectInvoiceDate, setProjectInvoiceDate] = useState("");
  const [projectInvoiceDueDate, setProjectInvoiceDueDate] = useState("");
  const [projectInvoicePreview, setProjectInvoicePreview] = useState<DebiteurenInvoicePreviewData | null>(null);
  const [projectInvoiceCreated, setProjectInvoiceCreated] = useState<DebiteurenInvoiceCreateData | null>(null);
  const [projectInvoiceLoading, setProjectInvoiceLoading] = useState(false);
  const [projectInvoiceCreating, setProjectInvoiceCreating] = useState(false);
  const [projectInvoiceError, setProjectInvoiceError] = useState("");
  const currentProjectInvoiceType = projectInvoiceType(project?.type);

  const existingProjectPlatformInvoice = currentProjectInvoiceType ? debiteurenData?.invoices?.find(
    (invoice) => invoice.idempotencyKey === getProjectInvoiceIdempotencyKey(projectId, currentProjectInvoiceType)
  ) || null : null;

  // Samenvoegen (merge) modal
  const [showMerge, setShowMerge] = useState(false);
  const [mergeSearch, setMergeSearch] = useState("");
  const [mergeSearchResults, setMergeSearchResults] = useState<Array<{
    id: string; name: string; status: string; address: string | null;
    _count: { tasks: number; calls: number };
  }>>([]);
  const [mergeSearchLoading, setMergeSearchLoading] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState<string | null>(null);
  const [mergePreview, setMergePreview] = useState<{
    source: { id: string; name: string; status: string };
    target: { id: string; name: string; status: string };
    tasksToTransfer: number;
    callsToTransfer: number;
    contactsToTransfer: number;
    contactsAlreadyLinked: number;
    metadataFieldsToFill: string[];
  } | null>(null);
  const [mergePreviewLoading, setMergePreviewLoading] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState("");

  // Hypotheekadviseurs (voor TAXATIE koppeling)
  const [adviseurs, setAdviseurs] = useState<{ id: string; naam: string; bedrijf: string | null }[]>([]);
  const [adviseursFetched, setAdviseursFetched] = useState(false);
  const [adviseurSaving, setAdviseurSaving] = useState(false);

  // Verrijkte contact namen (geladen na project fetch)
  const [enrichedContacts, setEnrichedContacts] = useState<Record<number, { name: string; points: number; lastActive: string | null }>>({});
  const [documensoSaving, setDocumensoSaving] = useState(false);
  const [documensoError, setDocumensoError] = useState("");
  const [documensoConcept, setDocumensoConcept] = useState<{
    documentId: number;
    envelopeId: string;
    documentUrl: string;
    editUrl: string;
    warnings: string[];
  } | null>(null);
  const [proposalData, setProposalData] = useState({
    verkoopstart: "DIRECT",
    startdatum: "",
    startReden: "",
  });
  const [proposalSaving, setProposalSaving] = useState(false);
  const [proposalError, setProposalError] = useState("");
  const [proposalMessage, setProposalMessage] = useState("");
  const [proposalLinkSaving, setProposalLinkSaving] = useState(false);
  const [proposalLinkError, setProposalLinkError] = useState("");
  const [proposalLink, setProposalLink] = useState("");
  const [proposalLinkCopied, setProposalLinkCopied] = useState(false);

  const categories = ["binnendienst", "verkoop", "aankoop", "taxatie", "administratie"];

  const fetchProject = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/projecten/${projectId}`);
      if (!response.ok) { router.push("/projecten"); return; }
      const data = await response.json();
      setProject(data.project);
    } catch { console.error("Fout bij ophalen project"); }
    setLoading(false);
  }, [projectId, router]);

  const fetchUsers = useCallback(async () => {
    try {
      const response = await fetch("/api/users");
      const data = await response.json();
      setUsers(data.users || []);
    } catch { console.error("Fout bij ophalen gebruikers"); }
  }, []);

  const fetchDebiteuren = useCallback(async () => {
    setDebiteurenLoading(true);
    setDebiteurenError("");
    try {
      const response = await fetch(`/api/projecten/${projectId}/debiteuren`);
      const data = await response.json();
      setDebiteurenData(data);
      if (!response.ok) {
        setDebiteurenError(data.error || "Facturatiegegevens niet beschikbaar");
      }
    } catch {
      setDebiteurenError("Kan debiteuren niet bereiken");
    }
    setDebiteurenLoading(false);
  }, [projectId]);

  const fetchWoning = useCallback(async (realworksId: string) => {
    setWoningLookupId(realworksId);
    setWoningLoading(true);
    setWoningError(null);
    setWoning(null);
    try {
      const res = await fetch(`/api/wordpress/woning?realworksId=${encodeURIComponent(realworksId)}`);
      const data = await res.json();
      if (res.ok && data?.found !== false && !data?.error) {
        setWoning(data);
      } else {
        setWoningError(data?.error || "Woning niet gevonden");
      }
    } catch {
      setWoningError("Kan WordPress niet bereiken");
    }
    setWoningLoading(false);
  }, []);

  useEffect(() => { fetchProject(); fetchUsers(); }, [fetchProject, fetchUsers]);

  useEffect(() => {
    if (!project) return;
    const latestProposal = project.proposals?.[0];
    setProposalData({
      verkoopstart: project.verkoopstart || "DIRECT",
      startdatum: project.startdatum ? project.startdatum.split("T")[0] : "",
      startReden: project.startReden || "",
    });
    setProposalLink(project.projectStatus !== "GEANNULEERD" && latestProposal?.status === "OPEN" && (!latestProposal.expiresAt || Date.parse(latestProposal.expiresAt)>Date.now()) ? latestProposal.publicUrl || "" : "");
    setProposalLinkCopied(false);
  }, [project]);

  useEffect(() => {
    if (project?.id) {
      fetchDebiteuren();
    }
  }, [project?.id, fetchDebiteuren]);

  // Laad hypotheekadviseurs zodra project TAXATIE is of een adviseur heeft
  useEffect(() => {
    if ((project?.type === "TAXATIE" || project?.hypotheekAdviseur) && !adviseursFetched) {
      setAdviseursFetched(true);
      fetch("/api/hypotheekadviseurs?actief=true")
        .then((r) => r.json())
        .then((d) => setAdviseurs(d.adviseurs || []));
    }
  }, [project?.type, project?.hypotheekAdviseur, adviseursFetched]);

  async function handleAdviseurChange(adviseurId: string) {
    if (!project) return;
    setAdviseurSaving(true);
    try {
      const res = await fetch(`/api/projecten/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hypotheekAdviseurId: adviseurId || null }),
      });
      if (res.ok) {
        await fetchProject();
      }
    } finally {
      setAdviseurSaving(false);
    }
  }

  // Laad woning zodra de woning-tab actief wordt
  useEffect(() => {
    if (activeTab === "woning" && project?.realworksId && woningLookupId !== project.realworksId && !woningLoading) {
      fetchWoning(project.realworksId);
    }
  }, [activeTab, project?.realworksId, woningLookupId, woningLoading, fetchWoning]);

  useEffect(() => {
    if (!project) return;
    setWebsiteEdit(websiteEditFromData(project, woning));
    setWebsiteEditMessage("");
    setWebsiteJsonCopied(false);
  }, [project, woning]);

  // Laad kijkers & bezichtigingen zodra de kijkers-tab actief wordt
  useEffect(() => {
    if (activeTab === "kijkers" && projectId && !kijkersData && !kijkersLoading) {
      setKijkersLoading(true);
      fetch(`/api/projecten/${projectId}/bezichtigingen`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setKijkersData(d))
        .finally(() => setKijkersLoading(false));
    }
  }, [activeTab, projectId, kijkersData, kijkersLoading]);

  async function handleWoningStatusChange(newStatus: string) {
    if (!woning) return;
    setWoningStatusSaving(true);
    setWoningStatusMessage("");
    try {
      const res = await fetch("/api/wordpress/woning", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wpPostId: woning.id, acf: { status: newStatus } }),
      });
      const data = await res.json();
      if (data.success) {
        setWoning((prev) => prev ? { ...prev, acf: { ...prev.acf, status: newStatus } } : prev);
        setWoningStatusMessage("Status bijgewerkt op website");
        setTimeout(() => setWoningStatusMessage(""), 3000);
      } else {
        setWoningStatusMessage(data.error || "Fout bij opslaan");
      }
    } catch {
      setWoningStatusMessage("Netwerkfout");
    }
    setWoningStatusSaving(false);
  }

  function updateWebsiteEditField(key: keyof WoningWebsiteEdit, value: string) {
    setWebsiteEdit((current) => ({ ...current, [key]: value }));
    setWebsiteEditMessage("");
    setWebsiteJsonCopied(false);
  }

  function handleImportWebsitePaste() {
    if (!websitePasteText.trim()) {
      setWebsiteEditMessage("Plak eerst de Realworks JSON uit de e-mail.");
      return;
    }
    setWebsiteEdit((current) => websiteEditFromRealworksPaste(current, websitePasteText));
    const photoCount = pastedPhotoUrls(normalizeRealworksPaste(websitePasteText)).split("\n").filter(Boolean).length;
    setWebsiteEditMessage(`Realworks JSON ingelezen${photoCount ? ` met ${photoCount} foto-link(s)` : ""}.`);
    setWebsiteJsonCopied(false);
  }

  function buildWebsiteWorkflowPayload() {
    if (!project) return null;
    const fotoUrls = websiteEdit.foto_urls
      .split(/\r?\n/)
      .map((url) => url.trim())
      .filter(Boolean);

    return {
      source: "devree-platform",
      action: woning ? "woning_website_update" : "woning_website_aanmelding",
      generatedAt: new Date().toISOString(),
      project: {
        id: project.id,
        name: project.name,
        realworksId: project.realworksId,
        realworksSystemId: project.realworksId,
        contactName: project.contactName,
        contactEmail: project.contactEmail,
        contactPhone: project.contactPhone,
      },
      wordpress: woning
        ? { wpPostId: woning.id, link: woning.link, slug: woning.slug }
        : { wpPostId: null, link: null, slug: websiteEdit.slug || null },
      post: {
        title: websiteEdit.title,
        slug: websiteEdit.slug || null,
        status: websiteEdit.postStatus,
      },
      acf: acfFromWebsiteEdit(websiteEdit),
      media: {
        fotoUrls,
        featuredImageUrl: fotoUrls[0] || woning?.featuredImage || null,
      },
      originalRealworksJson: websitePasteText.trim() || null,
      note: websiteEdit.interne_notitie || null,
    };
  }

  async function handleCopyWebsiteWorkflowPayload() {
    const payload = buildWebsiteWorkflowPayload();
    if (!payload || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      .then(() => {
        setWebsiteJsonCopied(true);
        setWebsiteEditMessage("Workflow-JSON gekopieerd");
        setTimeout(() => setWebsiteJsonCopied(false), 2500);
      })
      .catch(() => setWebsiteEditMessage("Kopieren mislukt"));
  }

  async function handleSaveWebsiteWoning() {
    if (!woning) {
      setWebsiteEditMessage("Deze woning bestaat nog niet in WordPress. Kopieer eerst de workflow-JSON voor aanmelding.");
      return;
    }
    const realworksId = project?.realworksId;
    setWebsiteEditSaving(true);
    setWebsiteEditMessage("");
    try {
      const res = await fetch("/api/wordpress/woning", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wpPostId: woning.id,
          title: websiteEdit.title,
          slug: websiteEdit.slug || undefined,
          postStatus: websiteEdit.postStatus || undefined,
          acf: acfFromWebsiteEdit(websiteEdit),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setWebsiteEditMessage(data.error || "Opslaan naar WordPress mislukt");
        return;
      }
      setWoning((current) => current ? {
        ...current,
        title: websiteEdit.title || current.title,
        slug: websiteEdit.slug || current.slug,
        acf: { ...current.acf, ...(data.acf || acfFromWebsiteEdit(websiteEdit)) },
      } : current);
      setWebsiteEditMessage("Websitevelden opgeslagen");
      if (realworksId) await fetchWoning(realworksId);
    } catch {
      setWebsiteEditMessage("Kan WordPress niet bereiken");
    } finally {
      setWebsiteEditSaving(false);
    }
  }

  async function handleStartWebsiteWorkflow(action: "aanmelding" | "ai") {
    if (!project?.id) return;
    if (action === "aanmelding" && !websitePasteText.trim()) {
      setWebsiteEditMessage("Plak eerst de Realworks JSON uit de e-mail.");
      return;
    }

    setWebsiteWorkflowAction(action);
    setWebsiteEditMessage("");
    try {
      const res = await fetch(`/api/projecten/${project.id}/woning-workflows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          payload: action === "aanmelding" ? buildWebsiteWorkflowPayload() : {
            realworksId: project.realworksId,
            wpPostId: woning?.id || null,
            title: websiteEdit.title || woning?.title || project.name,
          },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWebsiteEditMessage(data?.error || "Workflow starten mislukt");
        return;
      }
      setWebsiteEditMessage(
        action === "aanmelding"
          ? "Woning-workflow gestart. Controleer over enkele momenten met Vernieuwen."
          : "AI-aanvulling gestart. Controleer over enkele momenten met Vernieuwen.",
      );
      if (action === "ai" && project.realworksId) {
        setTimeout(() => fetchWoning(project.realworksId!), 3000);
      }
    } catch {
      setWebsiteEditMessage("Kan n8n niet bereiken");
    } finally {
      setWebsiteWorkflowAction(null);
    }
  }

  function openEdit() {
    if (!project) return;
    setEditData({
      updatedAt: project.updatedAt,
      name: project.name, description: project.description || "",
      status: project.status, address: project.address || "",
      contactName: project.contactName || "", contactPhone: project.contactPhone || "",
      contactEmail: project.contactEmail || "",
      realworksId: project.realworksId || "",
      // Nieuw
      type: project.type || "VERKOOP",
      projectStatus: project.projectStatus || "LEAD",
      verkoopstart: project.verkoopstart || "",
      startdatum: project.startdatum ? project.startdatum.split("T")[0] : "",
      startReden: project.startReden || "",
      woningAdres: project.woningAdres || "",
      woningPostcode: project.woningPostcode || "",
      woningPlaats: project.woningPlaats || "",
      kadGemeente: project.kadGemeente || "",
      kadSectie: project.kadSectie || "",
      kadNummer: project.kadNummer || "",
      kadGrootte: project.kadGrootte || "",
      woningOppervlakte: project.woningOppervlakte || "",
      vraagprijs: project.vraagprijs != null ? String(project.vraagprijs) : "",
      courtagePercentage: project.courtagePercentage || "",
      aanvaarding: project.aanvaarding || "",
      verkoopmethode: project.verkoopmethode || "",
      bijzondereAfspraken: project.bijzondereAfspraken || "",
      kostenPubliciteit: project.kostenPubliciteit != null ? String(project.kostenPubliciteit) : "",
      kostenEnergielabel: project.kostenEnergielabel != null ? String(project.kostenEnergielabel) : "",
      kostenJuridisch: project.kostenJuridisch != null ? String(project.kostenJuridisch) : "",
      kostenBouwkundig: project.kostenBouwkundig != null ? String(project.kostenBouwkundig) : "",
      kostenIntrekking: project.kostenIntrekking != null ? String(project.kostenIntrekking) : "",
      kostenBedenktijd: project.kostenBedenktijd != null ? String(project.kostenBedenktijd) : "",
      aankoopTariefVast: project.aankoopTariefVast != null ? String(project.aankoopTariefVast) : "",
      aankoopToeslagExtraWoning: project.aankoopToeslagExtraWoning != null ? String(project.aankoopToeslagExtraWoning) : "",
      aankoopMaxWoningen: project.aankoopMaxWoningen != null ? String(project.aankoopMaxWoningen) : "",
      aankoopKostenNietDoorzetten: project.aankoopKostenNietDoorzetten != null ? String(project.aankoopKostenNietDoorzetten) : "",
      aankoopWerkgebied: project.aankoopWerkgebied || "",
    });
    setEditError("");
    setExistingProject(null);
    setShowEdit(true);
  }

  function openOtdEdit() {
    setShowEditWoning(true);
    setShowEditCommercieel(true);
    openEdit();
  }

  async function handleSaveOtdProposal() {
    if (!project) return;
    setProposalSaving(true);
    setProposalError("");
    setProposalMessage("");
    try {
      const res = await fetch(`/api/projecten/${project.id}/otd/proposal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(proposalData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setProposalError(data.error || "Voorstel kon niet worden opgeslagen");
        return;
      }
      setProposalMessage("Voorstel vastgelegd");
      await fetchProject();
    } catch {
      setProposalError("Voorstel kon niet worden opgeslagen");
    } finally {
      setProposalSaving(false);
    }
  }

  async function handleCreateProposalLink() {
    if (!project) return;
    setProposalLinkSaving(true);
    setProposalLinkError("");
    setProposalLink("");
    try {
      const res = await fetch(`/api/projecten/${project.id}/otd/proposal-link`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setProposalLinkError(data.error || "Voorstellink kon niet worden gemaakt");
        return;
      }
      setProposalLink(data.proposalUrl);
      setProposalLinkCopied(false);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(data.proposalUrl)
          .then(() => setProposalLinkCopied(true))
          .catch(() => undefined);
      }
      await fetchProject();
    } catch {
      setProposalLinkError("Voorstellink kon niet worden gemaakt");
    } finally {
      setProposalLinkSaving(false);
    }
  }

  async function handleCopyProposalLink() {
    if (!proposalLink || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(proposalLink).then(() => {
      setProposalLinkCopied(true);
      setTimeout(() => setProposalLinkCopied(false), 2500);
    }).catch(() => undefined);
  }

  async function handleDocumensoConcept() {
    if (!project) return;
    setDocumensoSaving(true);
    setDocumensoError("");
    setDocumensoConcept(null);
    try {
      const res = await fetch(`/api/projecten/${project.id}/otd/documenso`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDocumensoError(data.error || "Documenso concept kon niet worden gemaakt");
        return;
      }
      setDocumensoConcept(data.concept);
      if (data.concept?.editUrl) {
        window.open(data.concept.editUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      setDocumensoError("Kan Documenso niet bereiken");
    } finally {
      setDocumensoSaving(false);
    }
  }

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    setEditSaving(true);
    setEditError("");
    setExistingProject(null);
    try {
      const intOrNull = (v: string) => v ? parseInt(v) : null;
      const response = await fetch("/api/projecten", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: projectId,
          ...editData,
          status: editData.status === project?.status ? undefined : editData.status,
          projectStatus: editData.projectStatus === project?.projectStatus ? undefined : editData.projectStatus,
          realworksId: editData.realworksId || null,
          verkoopstart: editData.verkoopstart || null,
          startdatum: editData.startdatum || null,
          startReden: editData.startReden || null,
          vraagprijs: intOrNull(editData.vraagprijs),
          aanvaarding: editData.aanvaarding || null,
          kostenPubliciteit: intOrNull(editData.kostenPubliciteit),
          kostenEnergielabel: intOrNull(editData.kostenEnergielabel),
          kostenJuridisch: intOrNull(editData.kostenJuridisch),
          kostenBouwkundig: intOrNull(editData.kostenBouwkundig),
          kostenIntrekking: intOrNull(editData.kostenIntrekking),
          kostenBedenktijd: intOrNull(editData.kostenBedenktijd),
          aankoopTariefVast: intOrNull(editData.aankoopTariefVast),
          aankoopToeslagExtraWoning: intOrNull(editData.aankoopToeslagExtraWoning),
          aankoopMaxWoningen: intOrNull(editData.aankoopMaxWoningen),
          aankoopKostenNietDoorzetten: intOrNull(editData.aankoopKostenNietDoorzetten),
          aankoopWerkgebied: editData.aankoopWerkgebied || null,
          verkoopmethode: editData.verkoopmethode || null,
        }),
      });
      if (response.ok) {
        setShowEdit(false);
        setWoning(null);
        setWoningError(null);
        fetchProject();
      } else {
        const data = await response.json();
        setExistingProject(data.check?.matches?.[0]?.id || null);
        setEditError(data.error || "Project bijwerken is niet gelukt.");
      }
    } catch {
      setEditError("Opslaan kon niet worden bevestigd. Controleer het dossier.");
    }
    setEditSaving(false);
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setTaskSaving(true);
    try {
      const response = await fetch("/api/taken", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...newTask, projectId }),
      });
      if (response.ok) {
        setShowNewTask(false);
        setNewTask({ title: "", description: "", priority: "normaal", category: "", dueDate: "", assigneeId: "" });
        fetchProject();
      }
    } catch { console.error("Fout bij aanmaken taak"); }
    setTaskSaving(false);
  }

  async function updateTaskStatus(taskId: string, newStatus: string) {
    try {
      await fetch("/api/taken", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: taskId, status: newStatus }),
      });
      fetchProject();
    } catch { console.error("Fout bij bijwerken taak"); }
  }

  // --- Ontkoppel gesprek van project ---
  async function handleUnlinkCall(callId: string) {
    try {
      await fetch(`/api/calls/${callId}/project`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: null }),
      });
      fetchProject();
    } catch { console.error("Fout bij ontkoppelen gesprek"); }
  }

  // --- Notities ---
  async function openNoteModal(call: Call) {
    setNoteCallId(call.id);
    setNoteCallName(call.contactName || call.callerNumber || call.destinationNumber);
    setShowNoteModal(true);
    setNotes([]);
    setNewNote("");
    setNotesLoading(true);
    try {
      const res = await fetch(`/api/calls/${call.id}/notes`);
      const data = await res.json();
      setNotes(data.notes || []);
    } catch { console.error("Fout bij ophalen notities"); }
    setNotesLoading(false);
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!newNote.trim()) return;
    setNoteSaving(true);
    try {
      const res = await fetch(`/api/calls/${noteCallId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: newNote.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setNotes((prev) => [data.note, ...prev]);
        setNewNote("");
        setProject((prev) =>
          prev ? {
            ...prev,
            calls: prev.calls.map((c) =>
              c.id === noteCallId ? { ...c, _count: { notes: (c._count?.notes || 0) + 1 } } : c
            ),
          } : prev
        );
      }
    } catch { console.error("Fout bij opslaan notitie"); }
    setNoteSaving(false);
  }

  async function handleDeleteNote(noteId: string) {
    try {
      await fetch(`/api/calls/${noteCallId}/notes`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteId }),
      });
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      setProject((prev) =>
        prev ? {
          ...prev,
          calls: prev.calls.map((c) =>
            c.id === noteCallId ? { ...c, _count: { notes: Math.max(0, (c._count?.notes || 0) - 1) } } : c
          ),
        } : prev
      );
    } catch { console.error("Fout bij verwijderen notitie"); }
  }

  // --- Contact detail ---
  async function openContactPanel(mauticId: number) {
    setShowContactPanel(true);
    setContactDetail(null);
    setContactDetailLoading(true);
    setEditingContact(false);
    setContactEditMessage("");
    try {
      const res = await fetch(`/api/mautic/contact?id=${mauticId}&full=1`);
      const data = await res.json();
      if (data.contact) {
        setContactDetail(data.contact);
        setContactEditData({
          firstname: data.contact.firstname || "",
          lastname: data.contact.lastname || "",
          email: data.contact.email || "",
          phone: data.contact.phone || "",
          mobile: data.contact.mobile || "",
          company: data.contact.company || "",
          address1: data.contact.address1 || "",
          city: data.contact.city || "",
          zipcode: data.contact.zipcode || "",
          country: data.contact.country || "",
          website: data.contact.website || "",
        });
      }
    } catch { console.error("Fout bij ophalen contact"); }
    setContactDetailLoading(false);
  }

  async function handleSaveContactFields() {
    if (!contactDetail) return;
    setContactEditSaving(true);
    setContactEditMessage("");
    try {
      const res = await fetch("/api/mautic/contact", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: contactDetail.id, fields: contactEditData }),
      });
      const data = await res.json();
      if (data.success) {
        setContactEditMessage("Opgeslagen");
        setEditingContact(false);
        setContactDetail((prev) => prev ? {
          ...prev,
          firstname: contactEditData.firstname,
          lastname: contactEditData.lastname,
          email: contactEditData.email || null,
          phone: contactEditData.phone || null,
          mobile: contactEditData.mobile || null,
          company: contactEditData.company || null,
          address1: contactEditData.address1 || null,
          city: contactEditData.city || null,
          zipcode: contactEditData.zipcode || null,
          country: contactEditData.country || null,
          website: contactEditData.website || null,
        } : prev);
        setTimeout(() => setContactEditMessage(""), 3000);
      } else {
        setContactEditMessage("Fout bij opslaan");
      }
    } catch { setContactEditMessage("Netwerkfout"); }
    setContactEditSaving(false);
  }

  // --- Contact zoeken voor koppelen ---
  async function handleContactSearch(query: string) {
    setContactSearch(query);
    if (query.trim().length < 2) { setContactSearchResults([]); return; }
    setContactSearchLoading(true);
    try {
      const res = await fetch(`/api/mautic/contacts?search=${encodeURIComponent(query)}&limit=8`);
      const data = await res.json();
      setContactSearchResults(data.contacts || []);
    } catch { setContactSearchResults([]); }
    setContactSearchLoading(false);
  }

  async function handleLinkContact(mauticContactId: number, role: string = "opdrachtgever") {
    setContactLinkSaving(true);
    try {
      const res = await fetch(`/api/projecten/${projectId}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mauticContactId, role }),
      });
      if (res.ok) {
        setShowAddContact(false);
        setContactSearch("");
        setContactSearchResults([]);
        fetchProject();
      }
    } catch { console.error("Fout bij koppelen contact"); }
    setContactLinkSaving(false);
  }

  async function handleInlineCreateAndLink(e: React.FormEvent) {
    e.preventDefault();
    setInlineNewContactSaving(true);
    setInlineNewContactError("");
    try {
      // Stap 1: maak contact aan in Mautic
      const createRes = await fetch("/api/mautic/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inlineNewContact),
      });
      const createData = await createRes.json();
      const newId = createData.id || createData.contact?.id;
      if (!newId) {
        setInlineNewContactError(createData.error || "Fout bij aanmaken contact");
        setInlineNewContactSaving(false);
        return;
      }
      // Stap 2: koppel contact aan project
      await handleLinkContact(newId);
      setShowInlineNewContact(false);
      setShowAddContact(false);
      setInlineNewContact({ firstname: "", lastname: "", email: "", phone: "", mobile: "", company: "" });
    } catch {
      setInlineNewContactError("Netwerkfout");
    }
    setInlineNewContactSaving(false);
  }

  async function handleUnlinkContact(mauticContactId: number) {
    try {
      await fetch(`/api/projecten/${projectId}/contacts`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mauticContactId }),
      });
      fetchProject();
    } catch { console.error("Fout bij ontkoppelen contact"); }
  }

  async function handleDebiteurenSearch(query: string) {
    setDebiteurenSearch(query);
    if (query.trim().length < 2) {
      setDebiteurenSearchResults([]);
      return;
    }
    setDebiteurenSearchLoading(true);
    try {
      const res = await fetch(`/api/projecten/${projectId}/debiteuren/search?q=${encodeURIComponent(query)}&limit=8`);
      const data = await res.json();
      setDebiteurenSearchResults(data.klanten || []);
      if (!res.ok) setDebiteurenError(data.error || "Zoeken in debiteuren mislukt");
    } catch {
      setDebiteurenSearchResults([]);
      setDebiteurenError("Kan debiteuren niet bereiken");
    }
    setDebiteurenSearchLoading(false);
  }

  async function handleLinkDebiteurenKlant(klantId: number) {
    setDebiteurenLinkSaving(true);
    setDebiteurenError("");
    try {
      const res = await fetch(`/api/projecten/${projectId}/debiteuren`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ debiteurenKlantId: klantId }),
      });
      const data = await res.json();
      if (res.ok) {
        setDebiteurenData(data);
        setDebiteurenMauticWarnings(Array.isArray(data.contactWarnings) ? data.contactWarnings : []);
        setShowDebiteurenSearch(false);
        setDebiteurenSearch("");
        setDebiteurenSearchResults([]);
      } else {
        setDebiteurenError(data.error || "Koppelen mislukt");
      }
    } catch {
      setDebiteurenError("Kan debiteuren niet bereiken");
    }
    setDebiteurenLinkSaving(false);
  }

  async function handleUpsertDebiteurenFromMautic() {
    setDebiteurenMauticSaving(true);
    setDebiteurenError("");
    try {
      const res = await fetch(`/api/projecten/${projectId}/debiteuren`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "upsert-from-mautic" }),
      });
      const data = await res.json();
      if (res.ok) {
        setDebiteurenData(data);
        setDebiteurenMauticWarnings(Array.isArray(data.contactWarnings) ? data.contactWarnings : []);
        setShowDebiteurenSearch(false);
        setDebiteurenSearch("");
        setDebiteurenSearchResults([]);
      } else {
        setDebiteurenError(data.error || "Aanmaken of koppelen vanuit Mautic mislukt");
      }
    } catch {
      setDebiteurenError("Kan debiteuren niet bereiken");
    }
    setDebiteurenMauticSaving(false);
  }

  async function handleUnlinkDebiteurenKlant() {
    setDebiteurenLinkSaving(true);
    setDebiteurenError("");
    try {
      const res = await fetch(`/api/projecten/${projectId}/debiteuren`, { method: "DELETE" });
      if (res.ok) {
        setDebiteurenData({ link: null, summary: null, invoices: debiteurenData?.invoices || [] });
        setDebiteurenMauticWarnings([]);
      } else {
        const data = await res.json();
        setDebiteurenError(data.error || "Ontkoppelen mislukt");
      }
    } catch {
      setDebiteurenError("Kan debiteuren niet bereiken");
    }
    setDebiteurenLinkSaving(false);
  }

  async function handleProjectInvoicePreview() {
    setProjectInvoiceLoading(true);
    setProjectInvoiceError("");
    setProjectInvoicePreview(null);
    setProjectInvoiceCreated(null);
    try {
      const res = await fetch(`/api/projecten/${projectId}/debiteuren/invoice-preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [projectInvoiceAmountType === "incl" ? "amountIncl" : "amountExcl"]: projectInvoiceAmount,
          subject: projectInvoiceSubject,
          description: projectInvoiceDescription,
          bank: projectInvoiceBank,
          invoiceDate: projectInvoiceDate,
          dueDate: projectInvoiceDueDate,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setProjectInvoicePreview(data);
      } else {
        setProjectInvoiceError(data.error || "Factuur-preview mislukt");
      }
    } catch {
      setProjectInvoiceError("Kan factuur-preview niet ophalen");
    }
    setProjectInvoiceLoading(false);
  }

  async function handleCreateProjectInvoice() {
    if (!projectInvoicePreview?.preview.invoice) {
      setProjectInvoiceError("Maak eerst een preview voordat je de factuur aanmaakt");
      return;
    }
    if (existingProjectPlatformInvoice) {
      setProjectInvoiceError("Deze factuur is al via het platform aangemaakt.");
      return;
    }

    const confirmation = window.prompt(
      "Deze actie maakt definitief een factuur aan in debiteuren. Typ FACTUUR om door te gaan."
    );
    if (confirmation !== "FACTUUR") {
      setProjectInvoiceError("Factuuraanmaak geannuleerd: bevestiging was niet exact FACTUUR.");
      return;
    }

    setProjectInvoiceCreating(true);
    setProjectInvoiceError("");
    try {
      const res = await fetch(`/api/projecten/${projectId}/debiteuren/invoice-create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [projectInvoiceAmountType === "incl" ? "amountIncl" : "amountExcl"]: projectInvoiceAmount,
          subject: projectInvoiceSubject,
          description: projectInvoiceDescription,
          bank: projectInvoiceBank,
          invoiceDate: projectInvoiceDate,
          dueDate: projectInvoiceDueDate,
          confirmation: "FACTUUR",
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setProjectInvoiceCreated(data);
        await fetchDebiteuren();
      } else {
        setProjectInvoiceError(data.error || "Factuur aanmaken mislukt");
      }
    } catch {
      setProjectInvoiceError("Kan factuur niet aanmaken");
    }
    setProjectInvoiceCreating(false);
  }

  // --- Samenvoegen ---
  async function handleMergeSearch(query: string) {
    setMergeSearch(query);
    if (query.trim().length < 2) {
      setMergeSearchResults([]);
      return;
    }
    setMergeSearchLoading(true);
    try {
      const res = await fetch(
        `/api/projecten?search=${encodeURIComponent(query)}&limit=8`
      );
      const data = await res.json();
      setMergeSearchResults(
        (data.projects || []).filter(
          (p: { id: string }) => p.id !== projectId
        )
      );
    } catch {
      setMergeSearchResults([]);
    }
    setMergeSearchLoading(false);
  }

  async function handleMergeSelect(targetId: string) {
    setMergeTargetId(targetId);
    setMergePreview(null);
    setMergePreviewLoading(true);
    setMergeError("");
    try {
      const res = await fetch(
        `/api/projecten/merge?sourceId=${projectId}&targetId=${targetId}`
      );
      const data = await res.json();
      if (data.preview) {
        setMergePreview(data.preview);
      } else {
        setMergeError(data.error || "Kan preview niet laden");
      }
    } catch {
      setMergeError("Netwerkfout");
    }
    setMergePreviewLoading(false);
  }

  async function handleMergeConfirm() {
    if (!mergeTargetId) return;
    setMerging(true);
    setMergeError("");
    try {
      const res = await fetch("/api/projecten/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: projectId, targetId: mergeTargetId }),
      });
      const data = await res.json();
      if (data.success) {
        router.push(`/projecten/${mergeTargetId}`);
      } else {
        setMergeError(data.error || "Fout bij samenvoegen");
      }
    } catch {
      setMergeError("Netwerkfout");
    }
    setMerging(false);
  }

  // Verrijk contact namen na project laden
  useEffect(() => {
    if (!project?.contacts?.length) return;
    const toFetch = project.contacts.filter((c) => !enrichedContacts[c.mauticContactId]);
    if (!toFetch.length) return;
    toFetch.forEach(async (c) => {
      try {
        const res = await fetch(`/api/mautic/contact?id=${c.mauticContactId}`);
        const data = await res.json();
        if (data.contact) {
          setEnrichedContacts((prev) => ({
            ...prev,
            [c.mauticContactId]: {
              name: `${data.contact.firstname} ${data.contact.lastname}`.trim() || `Contact #${c.mauticContactId}`,
              points: data.contact.points || 0,
              lastActive: data.contact.lastActive || null,
            },
          }));
        }
      } catch { /* stil falen */ }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.contacts]);

  function formatDate(dateStr: string | null) {
    if (!dateStr) return null;
    return new Date(dateStr).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
  }

  function formatDateTime(dateStr: string) {
    return new Date(dateStr).toLocaleString("nl-NL", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    });
  }

  function formatDateFull(dateStr: string | null) {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleDateString("nl-NL", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function formatDuration(seconds: number) {
    if (!seconds) return "0s";
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    if (!minutes) return `${rest}s`;
    if (!rest) return `${minutes}m`;
    return `${minutes}m ${rest}s`;
  }

  function proposalEventLabel(type: string) {
    if (type === "page_open") return "Geopend";
    if (type === "heartbeat") return "Actief";
    if (type === "visibility_hidden") return "Tab verlaten";
    if (type === "pagehide") return "Pagina verlaten";
    return type;
  }

  function deviceLabel(userAgent: string | null) {
    const ua = userAgent || "";
    const device = /iPhone|iPad|Android|Mobile/i.test(ua) ? "mobiel" : "desktop";
    const browser =
      /CriOS|Chrome/i.test(ua) ? "Chrome" :
      /Safari/i.test(ua) ? "Safari" :
      /Firefox/i.test(ua) ? "Firefox" :
      /Edg/i.test(ua) ? "Edge" :
      "browser";
    return `${device} · ${browser}`;
  }

  function formatCurrency(amount: number) {
    return new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(amount);
  }

  function invoiceStatusBadge(invoice: Pick<ProjectDebiteurenInvoice, "status" | "overdue">) {
    const status = invoice.status || (invoice.overdue ? "overdue" : "open");
    if (status === "paid") {
      return <span className="rounded-full bg-green-100 px-1.5 py-0.5 font-medium text-green-700">Betaald</span>;
    }
    if (status === "overdue") {
      return <span className="rounded-full bg-red-100 px-1.5 py-0.5 font-medium text-red-700">Verlopen</span>;
    }
    return <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-medium text-amber-700">Open</span>;
  }

  function isOverdue(dateStr: string | null) {
    if (!dateStr) return false;
    return new Date(dateStr) < new Date();
  }

  function getReasonBadge(reason: string | null) {
    if (reason === "completed" || reason === "answered") {
      return <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">Beantwoord</span>;
    }
    if (reason === "no-answer") {
      return <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Geen antwoord</span>;
    }
    if (reason === "busy") {
      return <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">In gesprek</span>;
    }
    if (reason === "cancelled") {
      return <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">Geannuleerd</span>;
    }
    return <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{reason || "Onbekend"}</span>;
  }

  function WebsiteInput({
    field,
    label,
    type = "text",
    placeholder,
  }: {
    field: keyof WoningWebsiteEdit;
    label: string;
    type?: string;
    placeholder?: string;
  }) {
    return (
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
        <input
          type={type}
          value={websiteEdit[field]}
          onChange={(e) => updateWebsiteEditField(field, e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
        />
      </label>
    );
  }

  function WebsiteTextarea({
    field,
    label,
    rows = 3,
    placeholder,
  }: {
    field: keyof WoningWebsiteEdit;
    label: string;
    rows?: number;
    placeholder?: string;
  }) {
    return (
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
        <textarea
          value={websiteEdit[field]}
          onChange={(e) => updateWebsiteEditField(field, e.target.value)}
          rows={rows}
          placeholder={placeholder}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
        />
      </label>
    );
  }

  function renderWebsiteWoningEditor() {
    if (!project?.realworksId) return null;
    const canSaveToWordPress = Boolean(woning?.id);

    return (
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-gray-400">Website aanmelding</p>
            <h3 className="mt-1 text-base font-semibold text-gray-900">Woningvelden bewerken</h3>
            <p className="mt-1 text-sm text-gray-500">
              {canSaveToWordPress
                ? "Wijzigingen gaan direct naar de WordPress-woning. De JSON blijft beschikbaar voor workflow of controle."
                : "Plak de Realworks JSON uit de e-mail, controleer de velden en kopieer daarna de workflow-JSON."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyWebsiteWorkflowPayload}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <ClipboardDocumentListIcon className="h-4 w-4" />
              {websiteJsonCopied ? "Gekopieerd" : "JSON kopieren"}
            </button>
            <button
              type="button"
              onClick={() => handleStartWebsiteWorkflow("aanmelding")}
              disabled={websiteWorkflowAction !== null || !websitePasteText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary px-3 py-2 text-xs font-medium text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <PlayCircleIcon className="h-4 w-4" />
              {websiteWorkflowAction === "aanmelding" ? "Starten..." : "Woning-workflow starten"}
            </button>
            <button
              type="button"
              onClick={() => handleStartWebsiteWorkflow("ai")}
              disabled={websiteWorkflowAction !== null || !canSaveToWordPress}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 px-3 py-2 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <SparklesIcon className="h-4 w-4" />
              {websiteWorkflowAction === "ai" ? "Starten..." : "AI aanvullen"}
            </button>
            <button
              type="button"
              onClick={handleSaveWebsiteWoning}
              disabled={!canSaveToWordPress || websiteEditSaving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckIcon className="h-4 w-4" />
              {websiteEditSaving ? "Opslaan..." : "Opslaan op website"}
            </button>
          </div>
        </div>

        {websiteEditMessage && (
          <p className={`mb-4 rounded-lg px-3 py-2 text-xs ${
            websiteEditMessage.toLowerCase().includes("mislukt") || websiteEditMessage.toLowerCase().includes("niet")
              ? "bg-amber-50 text-amber-700"
              : "bg-green-50 text-green-700"
          }`}>
            {websiteEditMessage}
          </p>
        )}

        <div className="mb-4 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-600">Realworks JSON uit e-mail plakken</span>
            <textarea
              value={websitePasteText}
              onChange={(e) => setWebsitePasteText(e.target.value)}
              rows={5}
              placeholder="Plak hier de volledige woning-JSON inclusief media."
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs focus:border-primary focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={handleImportWebsitePaste}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            Inlezen in velden
          </button>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Basis</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <WebsiteInput field="title" label="Titel op website" />
                </div>
                <WebsiteInput field="slug" label="Slug" placeholder="optioneel" />
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-600">Publicatiestatus</span>
                  <select
                    value={websiteEdit.postStatus}
                    onChange={(e) => updateWebsiteEditField("postStatus", e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  >
                    {WEBSITE_POST_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <WebsiteInput field="realworks_id" label="Realworks ID" />
                <WebsiteInput field="status" label="Website status" placeholder="Beschikbaar" />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Adres</p>
              <div className="grid grid-cols-2 gap-3">
                <WebsiteInput field="straat" label="Straat" />
                <WebsiteInput field="huisnummer" label="Huisnummer" />
                <WebsiteInput field="postcode" label="Postcode" />
                <WebsiteInput field="plaats" label="Plaats" />
                <WebsiteInput field="gemeente" label="Gemeente" />
                <WebsiteInput field="provincie" label="Provincie" />
                <WebsiteInput field="wijk" label="Wijk" />
                <WebsiteInput field="ligging" label="Ligging" />
                <WebsiteInput field="coordinaten_x" label="Coordinaten X" />
                <WebsiteInput field="coordinaten_y" label="Coordinaten Y" />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Prijs en kenmerken</p>
              <div className="grid grid-cols-2 gap-3">
                <WebsiteInput field="koopsom" label="Koopsom" type="number" />
                <WebsiteInput field="koopprijs_label" label="Prijslabel" placeholder="k.k. / v.o.n. / op aanvraag" />
                <WebsiteInput field="huurprijs" label="Huurprijs" type="number" />
                <WebsiteInput field="koopconditie" label="Koopconditie" />
                <WebsiteInput field="aanvaarding" label="Aanvaarding" />
                <WebsiteInput field="woonoppervlakte" label="Woonoppervlakte" type="number" />
                <WebsiteInput field="kadastrale_oppervlakte" label="Perceeloppervlakte" type="number" />
                <WebsiteInput field="inhoud" label="Inhoud" type="number" />
                <WebsiteInput field="aantal_kamers" label="Aantal kamers" type="number" />
                <WebsiteInput field="bouwjaar" label="Bouwjaar" />
                <WebsiteInput field="bouwvorm" label="Bouwvorm" />
                <WebsiteInput field="woonhuissoort" label="Woonhuissoort" />
                <WebsiteInput field="woonhuistype" label="Woonhuistype" />
                <WebsiteInput field="energieklasse" label="Energielabel" />
                <WebsiteInput field="energielabel_datum" label="Datum energielabel" />
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Voorzieningen</p>
              <div className="space-y-3">
                <WebsiteTextarea field="voorzieningen" label="Voorzieningen" rows={3} />
                <WebsiteTextarea field="verwarming" label="Verwarming" rows={2} />
                <WebsiteTextarea field="isolatievormen" label="Isolatievormen" rows={2} />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Teksten en AI</p>
              <div className="space-y-3">
                {WEBSITE_TEXT_FIELDS.map((field) => (
                  <WebsiteTextarea key={field.key} field={field.key} label={field.label} rows={field.rows} />
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Media</p>
              <div className="space-y-3">
                <WebsiteInput field="floorplanner_fml" label="Floorplanner URL" />
                <WebsiteInput field="tour_360_url" label="360 tour URL" />
                <WebsiteInput field="woning_video_url" label="Video URL" />
                <WebsiteTextarea field="foto_urls" label="Foto-URL's voor workflow" rows={4} placeholder="Een URL per regel" />
                <WebsiteTextarea field="interne_notitie" label="Interne notitie voor aanmelding" rows={3} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loading) return <div className="py-12 text-center text-gray-500">Project laden...</div>;
  if (!project) return <div className="py-12 text-center text-gray-500">Project niet gevonden</div>;

  const openTasks = project.tasks.filter((t) => t.status !== "afgerond").length;
  const completedTasks = project.tasks.filter((t) => t.status === "afgerond").length;
  const aankoopTariefIngevuld = Boolean(
    project.aankoopTariefVast || project.kostenIntrekking || project.kostenBedenktijd
    || project.aankoopToeslagExtraWoning || project.aankoopMaxWoningen || project.aankoopKostenNietDoorzetten,
  );
  const otdChecks = project.type === "AANKOOP"
    ? [
        { label: "Opdrachtgever", ok: Boolean(project.contactName || project.contactEmail || project.contacts.some((c) => c.role === "opdrachtgever")) },
        { label: "Opdrachtgever e-mail (voor ondertekening)", ok: Boolean(project.contactEmail || project.contacts.length > 0) },
        { label: aankoopTariefIngevuld ? "Tarieven" : "Tarieven (standaard actief)", ok: true },
        { label: "Aanvullende afspraken", ok: true },
      ]
    : [
        { label: "Opdrachtgever", ok: Boolean(project.contactName || project.contactEmail || project.contacts.some((c) => c.role === "opdrachtgever")) },
        { label: "Objectadres", ok: Boolean(project.woningAdres && project.woningPostcode && project.woningPlaats) },
        { label: "Kadastraal", ok: Boolean(project.kadGemeente && project.kadSectie && project.kadNummer) },
        { label: "Vraagprijs", ok: project.vraagprijs != null },
        { label: "Courtage", ok: Boolean(project.courtagePercentage) },
        { label: "Aanvaarding", ok: Boolean(project.aanvaarding) },
        { label: "Aanvullende afspraken", ok: true },
      ];
  const otdMissing = otdChecks.filter((check) => !check.ok);
  const cancelled = project.projectStatus === "GEANNULEERD";
  const latestProposal = project.proposals?.[0] || null;
  const latestProposalExpired = latestProposal?.expiresAt ? new Date(latestProposal.expiresAt) < new Date() : false;
  const latestProposalStatusLabel =
    !latestProposal ? "Nog niet gemaakt" :
    latestProposal.status === "OPEN" && latestProposalExpired ? "Verlopen" :
    latestProposal.status === "OPEN" ? "Open" :
    latestProposal.status === "ACCEPTING" ? "Akkoord wordt verwerkt" :
    latestProposal.status === "ACCEPTED" ? "Akkoord" :
    latestProposal.status === "ERROR" ? "Fout" :
    latestProposal.status === "REVOKED" ? "Ingetrokken" :
    latestProposal.status;
  const latestProposalTone =
    latestProposal?.status === "ACCEPTED" ? "border-emerald-100 bg-emerald-50 text-emerald-800" :
    latestProposal?.status === "ERROR" ? "border-red-100 bg-red-50 text-red-700" :
    latestProposalExpired ? "border-amber-100 bg-amber-50 text-amber-800" :
    latestProposal?.status === "OPEN" ? "border-blue-100 bg-blue-50 text-blue-800" :
    "border-gray-200 bg-gray-50 text-gray-600";
  const latestProposalEvents = latestProposal?.events || [];
  const latestProposalOpenEvents = latestProposalEvents.filter((event) => event.eventType === "page_open");
  const latestProposalOpenCount = latestProposalOpenEvents.length || latestProposal?.viewCount || 0;
  const latestProposalSessions = new Set(latestProposalEvents.map((event) => event.sessionId).filter(Boolean)).size;
  const latestProposalActiveSeconds = latestProposalEvents.reduce((sum, event) => sum + (event.activeSeconds || 0), 0);
  const latestProposalLastEvent = latestProposalEvents[0] || null;

  return (
    <div>
      {/* Terug knop */}
      <button
        onClick={() => router.push("/projecten")}
        className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 transition-colors hover:text-gray-700"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        Terug naar projecten
      </button>

      {/* Project header */}
      <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between">
          <div className="flex items-start gap-4">
            <div className={`flex h-12 w-12 items-center justify-center rounded-lg ${
              project.type === "AANKOOP" ? "bg-green-50" :
              project.type === "TAXATIE" ? "bg-purple-50" :
              "bg-blue-50"
            }`}>
              <FolderIcon className={`h-6 w-6 ${
                project.type === "AANKOOP" ? "text-green-600" :
                project.type === "TAXATIE" ? "text-purple-600" :
                "text-blue-600"
              }`} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-gray-900">{project.name}</h1>
                {project.type==="VERKOOP"&&<div className="flex gap-3 text-sm text-primary underline"><Link href={"/opvolging/herkomst?project="+project.id}>Herkomst</Link><Link href={"/opvolging?project="+project.id}>Opvolging en verkopersupdates</Link></div>}
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${PROJECT_TYPE_COLORS[project.type || "VERKOOP"] || "bg-gray-100 text-gray-600 border-gray-200"}`}>
                  {PROJECT_TYPE_LABELS[project.type || "VERKOOP"] || project.type}
                </span>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${getProjectStatusColor(project)}`}>
                  {getProjectStatusLabel(project)}
                </span>
              </div>
              {project.projectStatus === "MONDELING_AKKOORD" && (
                <p className="mt-1 text-sm text-amber-900">
                  Verwachte verkoopopdracht. De opdracht is nog niet getekend.
                  {project.verbalAgreementAt && ` Mondeling akkoord geregistreerd op ${formatDateFull(project.verbalAgreementAt)}.`}
                </p>
              )}
              {(project.woningAdres || project.address) && (
                <p className="mt-1 flex items-center gap-1 text-sm text-gray-500">
                  <MapPinIcon className="h-4 w-4" />
                  {project.woningAdres || project.address}
                  {project.woningPostcode && ` · ${project.woningPostcode}`}
                  {project.woningPlaats && ` ${project.woningPlaats}`}
                </p>
              )}
              {project.description && (
                <p className="mt-2 text-sm text-gray-600">{project.description}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setShowMerge(true);
                setMergeSearch("");
                setMergeSearchResults([]);
                setMergeTargetId(null);
                setMergePreview(null);
                setMergeError("");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
            >
              <ArrowPathIcon className="h-4 w-4" />
              Samenvoegen
            </button>
            <button
              onClick={openEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
            >
              <PencilIcon className="h-4 w-4" />
              Bewerken
            </button>
          </div>
        </div>

        {cancelled ? (
          <p className="mt-3 text-sm text-red-800">
            Geannuleerd{project.cancelledAt && ` op ${formatDateFull(project.cancelledAt)}`}
            {project.cancellationReason && `: ${project.cancellationReason}`}
          </p>
        ) : project.projectStatus !== "AFGEROND" && (
          <CancelProject key={project.id} id={project.id} updatedAt={project.updatedAt} onCancelled={async () => {
            setProposalLink("");
            await fetchProject();
          }} />
        )}

        {/* Contacten sectie */}
        <div className="mt-4 border-t border-gray-100 pt-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-gray-400">Contacten</p>
            <button
              onClick={() => setShowAddContact(true)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/5"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Toevoegen
            </button>
          </div>

          {/* Gekoppelde Mautic contacten */}
          {project.contacts && project.contacts.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {project.contacts.map((c) => {
                const info = enrichedContacts[c.mauticContactId];
                const name = info?.name || `Contact #${c.mauticContactId}`;
                const points = info?.points ?? 0;
                const initials = name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);
                const pointsColor = points >= 50 ? "bg-green-100 text-green-700" : points >= 20 ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600";
                return (
                  <div key={c.id} className="group flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-sm transition-shadow hover:shadow">
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                      {initials}
                    </div>
                    <div>
                      <button
                        onClick={() => openContactPanel(c.mauticContactId)}
                        className="text-sm font-medium text-gray-900 hover:text-primary hover:underline"
                      >
                        {info ? name : <span className="animate-pulse text-gray-400">Laden...</span>}
                      </button>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs capitalize text-gray-400">{c.role}</span>
                        {info && (
                          <span className={`inline-flex rounded-full px-1.5 py-0.5 text-xs font-medium ${pointsColor}`}>
                            {points} pts
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="ml-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <a
                        href={`${MAUTIC_URL}/s/contacts/view/${c.mauticContactId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        title="Open in Mautic"
                      >
                        <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                      </a>
                      <button
                        onClick={() => handleUnlinkContact(c.mauticContactId)}
                        className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                        title="Ontkoppelen"
                      >
                        <LinkSlashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Fallback: toon legacy contactvelden als er geen gekoppelde contacten zijn */
            <div className="flex flex-wrap items-center gap-6">
              {project.contactName && (
                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                  <UserIcon className="h-4 w-4 text-gray-400" />
                  {project.contactName}
                </span>
              )}
              {project.contactPhone && (
                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                  <PhoneIcon className="h-4 w-4 text-gray-400" />
                  {project.contactPhone}
                </span>
              )}
              {project.contactEmail && (
                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                  <EnvelopeIcon className="h-4 w-4 text-gray-400" />
                  {project.contactEmail}
                </span>
              )}
              {!project.contactName && !project.contactPhone && !project.contactEmail && (
                <p className="text-sm text-gray-400">Nog geen contacten gekoppeld</p>
              )}
            </div>
          )}

          {/* Facturatie */}
          <div
            id="facturatie"
            ref={facturatieRef}
            className={`mt-4 rounded-lg border p-4 transition-colors ${
              focusDebiteuren
                ? "border-emerald-300 bg-emerald-50/60 ring-2 ring-emerald-100"
                : "border-gray-200 bg-gray-50"
            }`}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <BanknotesIcon className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-900">Facturatie</p>
                  <p className="text-xs text-gray-500">
                    {debiteurenData?.summary?.klant.naam || debiteurenData?.link?.klantNaam || "Geen debiteurenklant gekoppeld"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {debiteurenData?.debiteurenUrl && (
                  <a
                    href={debiteurenData.debiteurenUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                    Open
                  </a>
                )}
                <button
                  onClick={fetchDebiteuren}
                  disabled={debiteurenLoading}
                  className="rounded-md border border-gray-300 bg-white p-1.5 text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                  title="Ververs facturatie"
                >
                  <ArrowPathIcon className={`h-4 w-4 ${debiteurenLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {debiteurenLoading && !debiteurenData && (
              <p className="text-sm text-gray-400">Facturatie laden...</p>
            )}

            {(debiteurenError || debiteurenData?.error) && (
              <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                {debiteurenError || debiteurenData?.error}
              </div>
            )}

            {debiteurenMauticWarnings.length > 0 && (
              <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <p className="font-semibold">Controleer Mautic-adresnormalisatie</p>
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {debiteurenMauticWarnings.map((warning, index) => (
                    <li key={`${warning.code}-${warning.field || "contact"}-${index}`}>
                      {warning.message}
                      {warning.field ? ` (${warning.field})` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {debiteurenData?.link && debiteurenData.summary ? (
              <div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-md bg-white px-3 py-2">
                    <p className="text-[11px] font-medium uppercase text-gray-400">Openstaand</p>
                    <p className="text-sm font-semibold text-gray-900">
                      {formatCurrency(debiteurenData.summary.samenvatting.openstaandBedrag)}
                    </p>
                  </div>
                  <div className="rounded-md bg-white px-3 py-2">
                    <p className="text-[11px] font-medium uppercase text-gray-400">Verlopen</p>
                    <p className={`text-sm font-semibold ${debiteurenData.summary.samenvatting.verlopenBedrag > 0 ? "text-red-600" : "text-gray-900"}`}>
                      {formatCurrency(debiteurenData.summary.samenvatting.verlopenBedrag)}
                    </p>
                  </div>
                  <div className="rounded-md bg-white px-3 py-2">
                    <p className="text-[11px] font-medium uppercase text-gray-400">Facturen</p>
                    <p className="text-sm font-semibold text-gray-900">
                      {debiteurenData.summary.samenvatting.openFacturen} open
                    </p>
                  </div>
                </div>

                {debiteurenData.summary.samenvatting.laatsteFacturen.length > 0 && (
                  <div className="mt-3 divide-y divide-gray-100 rounded-md border border-gray-200 bg-white">
                    {debiteurenData.summary.samenvatting.laatsteFacturen.slice(0, 4).map((factuur) => (
                      <div key={factuur.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-gray-900">#{factuur.factuurnummer}</span>
                            <span className={`rounded-full px-1.5 py-0.5 font-medium ${
                              factuur.betaald ? "bg-green-100 text-green-700" :
                              factuur.verlopen ? "bg-red-100 text-red-700" :
                              "bg-amber-100 text-amber-700"
                            }`}>
                              {factuur.betaald ? "Betaald" : factuur.verlopen ? "Verlopen" : "Open"}
                            </span>
                          </div>
                          <p className="truncate text-gray-500">{factuur.betreft || "Factuur"} · {formatDateFull(factuur.datum)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-medium text-gray-900">{formatCurrency(factuur.bedragIncl)}</span>
                          {factuur.hash && (
                            <a
                              href={`${DEBITEUREN_URL}/?page=factuur-print&hash=${factuur.hash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                              title="Open factuur"
                            >
                              <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {currentProjectInvoiceType && (
                  <div className="mt-3 rounded-md border border-emerald-100 bg-emerald-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{projectInvoiceTitle(currentProjectInvoiceType)}</p>
                    <p className="mt-1 text-xs text-emerald-700/80">
                      Controleer eerst de preview. Aanmaken vraagt daarna om expliciete bevestiging.
                    </p>
                    {existingProjectPlatformInvoice && (
                      <div className="mt-3 rounded border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
                        Deze factuur is al via het platform aangemaakt als
                        {" "}#{existingProjectPlatformInvoice.factuurnummer || existingProjectPlatformInvoice.debiteurenFactuurId}.
                        {" "}
                        <a
                          href={existingProjectPlatformInvoice.invoiceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-green-900 hover:underline"
                        >
                          Open factuur
                        </a>
                      </div>
                    )}
                    <fieldset
                      disabled={projectInvoiceLoading || projectInvoiceCreating}
                      onChange={() => {
                        setProjectInvoicePreview(null);
                        setProjectInvoiceCreated(null);
                        setProjectInvoiceError("");
                      }}
                    >
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <div className="min-w-[240px] flex-1">
                          <label htmlFor="project-invoice-amount" className="mb-1 block text-xs font-medium text-emerald-900">
                            Bedrag {projectInvoiceAmountType === "incl" ? "incl." : "excl."} btw
                          </label>
                          <div className="flex gap-2">
                            <input
                              id="project-invoice-amount"
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={projectInvoiceAmount}
                              onChange={(e) => setProjectInvoiceAmount(e.target.value)}
                              placeholder="650,00"
                              className="min-w-0 w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                            />
                            <select
                              aria-label="Btw-invoer"
                              value={projectInvoiceAmountType}
                              onChange={(e) => setProjectInvoiceAmountType(e.target.value === "incl" ? "incl" : "excl")}
                              className="rounded-md border border-emerald-200 bg-white px-2 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                            >
                              <option value="excl">Excl. btw</option>
                              <option value="incl">Incl. btw</option>
                            </select>
                          </div>
                        </div>
                        <div className="min-w-[180px] flex-1">
                          <label className="mb-1 block text-xs font-medium text-emerald-900">Omschrijving regel</label>
                          <input
                            type="text"
                            value={projectInvoiceDescription}
                            onChange={(e) => setProjectInvoiceDescription(e.target.value)}
                            placeholder={projectInvoiceDefaultDescription(currentProjectInvoiceType)}
                            className="w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                        <div className="min-w-[120px]">
                          <label className="mb-1 block text-xs font-medium text-emerald-900">Bank</label>
                          <select
                            value={projectInvoiceBank}
                            onChange={(e) => setProjectInvoiceBank(e.target.value === "abn" ? "abn" : "rabo")}
                            className="w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                          >
                            <option value="rabo">Rabo</option>
                            <option value="abn">ABN</option>
                          </select>
                        </div>
                        <button
                          onClick={handleProjectInvoicePreview}
                          disabled={projectInvoiceLoading || !projectInvoiceAmount}
                          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ArrowPathIcon className={`h-3.5 w-3.5 ${projectInvoiceLoading ? "animate-spin" : ""}`} />
                          Preview
                        </button>
                      </div>
                      <div className="mt-2 grid gap-2 md:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-emerald-900">Onderwerp</label>
                          <input
                            type="text"
                            value={projectInvoiceSubject}
                            onChange={(e) => setProjectInvoiceSubject(e.target.value)}
                            placeholder="Automatisch op basis van projectadres"
                            className="w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-emerald-900">Factuurdatum</label>
                          <input
                            type="date"
                            value={projectInvoiceDate}
                            onChange={(e) => setProjectInvoiceDate(e.target.value)}
                            className="w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-emerald-900">Vervaldatum</label>
                          <input
                            type="date"
                            value={projectInvoiceDueDate}
                            onChange={(e) => setProjectInvoiceDueDate(e.target.value)}
                            className="w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    </fieldset>
                    {projectInvoiceError && (
                      <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-700">
                        {projectInvoiceError}
                      </div>
                    )}
                    {projectInvoicePreview?.preview.invoice && (
                      <div className="mt-3 rounded border border-emerald-100 bg-white p-3 text-xs">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900">{projectInvoicePreview.preview.invoice.subject}</p>
                            <p className="mt-1 text-gray-500">
                              Vervaldatum {formatDateFull(projectInvoicePreview.preview.invoice.dueDate)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-semibold text-gray-900">{formatCurrency(projectInvoicePreview.preview.invoice.amountIncl)}</p>
                            <p className="text-gray-500">incl. btw</p>
                          </div>
                        </div>
                        <div className="mt-2 divide-y divide-gray-100">
                          {projectInvoicePreview.preview.invoice.lines.map((line) => (
                            <div key={line.description} className="flex justify-between gap-3 py-1.5">
                              <span className="text-gray-600">{line.description}</span>
                              <span className="font-medium text-gray-900">{formatCurrency(line.amountExcl)} excl.</span>
                            </div>
                          ))}
                        </div>
                        <p className="mt-2 text-gray-600">
                          {formatCurrency(projectInvoicePreview.preview.invoice.amountExcl)} excl. btw
                          {" + "}{formatCurrency(projectInvoicePreview.preview.invoice.amountIncl - projectInvoicePreview.preview.invoice.amountExcl)} btw (21%)
                          {" = "}{formatCurrency(projectInvoicePreview.preview.invoice.amountIncl)} incl. btw
                        </p>
                        {projectInvoiceAmountType === "incl" &&
                          Math.round(Number(projectInvoiceAmount) * 100) !== Math.round(projectInvoicePreview.preview.invoice.amountIncl * 100) && (
                          <p className="mt-2 text-amber-700" role="status">
                            Door afronding van het bedrag exclusief btw wijkt het factuurtotaal iets af van je invoer.
                            Controleer het totaal hierboven voordat je de factuur aanmaakt.
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100 pt-3">
                          <p className="text-[11px] text-gray-500">
                            Definitief aanmaken gebruikt een idempotency-key; opnieuw klikken maakt geen dubbele factuur.
                          </p>
                          {!existingProjectPlatformInvoice && (
                            <button
                              onClick={handleCreateProjectInvoice}
                              disabled={projectInvoiceCreating}
                              className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <BanknotesIcon className="h-3.5 w-3.5" />
                              {projectInvoiceCreating ? "Aanmaken..." : "Factuur aanmaken"}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {projectInvoiceCreated?.invoice && (
                      <div className="mt-3 rounded border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Factuur #{projectInvoiceCreated.invoice.invoiceNumber} is aangemaakt:
                            {" "}{formatCurrency(projectInvoiceCreated.invoice.amountIncl)} incl. btw.
                          </span>
                          {projectInvoiceCreated.invoiceUrl && (
                            <a
                              href={projectInvoiceCreated.invoiceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-green-900 hover:underline"
                            >
                              Open factuur
                              <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                    {projectInvoiceCreated?.platformInvoice && !projectInvoiceCreated.invoice && (
                      <div className="mt-3 rounded border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {projectInvoiceCreated.message || "Deze factuur was al aangemaakt"}:
                            {" "}#{projectInvoiceCreated.platformInvoice.factuurnummer || projectInvoiceCreated.platformInvoice.debiteurenFactuurId}.
                          </span>
                          <a
                            href={projectInvoiceCreated.invoiceUrl || projectInvoiceCreated.platformInvoice.invoiceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-green-900 hover:underline"
                          >
                            Open factuur
                            <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    )}
                    {(debiteurenData.invoices || []).length > 0 && (
                      <div className="mt-3 rounded border border-emerald-100 bg-white p-3 text-xs">
                        <p className="font-semibold text-gray-900">Via platform aangemaakte facturen</p>
                        <div className="mt-2 divide-y divide-gray-100">
                          {(debiteurenData.invoices || []).slice(0, 4).map((invoice) => (
                            <div key={invoice.id} className="flex items-center justify-between gap-3 py-2">
                              <div className="min-w-0">
                                <p className="truncate font-medium text-gray-900">
                                  #{invoice.factuurnummer || invoice.debiteurenFactuurId} · {invoice.subject || "Factuur"}
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-gray-500">
                                  {invoiceStatusBadge(invoice)}
                                  <span>
                                    Aangemaakt {formatDateFull(invoice.createdAt)}
                                    {invoice.createdBy ? ` door ${invoice.createdBy}` : ""}
                                  </span>
                                </p>
                                {invoice.paidAt && <p className="mt-0.5 text-green-700">Betaald op {formatDateFull(invoice.paidAt)}</p>}
                                {invoice.lastSyncedAt && <p className="mt-0.5 text-gray-400">Status bijgewerkt {formatDateFull(invoice.lastSyncedAt)}</p>}
                                {invoice.syncError && <p className="mt-0.5 text-amber-700">{invoice.syncError}</p>}
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="font-semibold text-gray-900">{formatCurrency(invoice.amountIncl)}</p>
                                <a
                                  href={invoice.invoiceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
                                >
                                  Open
                                  <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between text-xs text-gray-400">
                  <span>Laatst gecontroleerd: {formatDateFull(debiteurenData.link.lastCheckedAt)}</span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={fetchDebiteuren}
                      disabled={debiteurenLoading}
                      className="font-medium text-gray-500 hover:text-primary disabled:opacity-50"
                    >
                      Ververs
                    </button>
                    <button
                      onClick={handleUnlinkDebiteurenKlant}
                      disabled={debiteurenLinkSaving}
                      className="font-medium text-gray-500 hover:text-red-600 disabled:opacity-50"
                    >
                      Ontkoppelen
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                {!showDebiteurenSearch ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={handleUpsertDebiteurenFromMautic}
                      disabled={debiteurenMauticSaving || (!project.mauticContactId && project.contacts.length === 0)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      title="Maak of koppel een debiteurenklant via de genormaliseerde Mautic-contactgegevens"
                    >
                      <ArrowPathIcon className={`h-3.5 w-3.5 ${debiteurenMauticSaving ? "animate-spin" : ""}`} />
                      Maak/koppel vanuit Mautic
                    </button>
                    <button
                      onClick={() => {
                        const defaultSearch = project.contactName || project.contactEmail || project.woningAdres || project.name;
                        setShowDebiteurenSearch(true);
                        handleDebiteurenSearch(defaultSearch);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-dark"
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                      Handmatig zoeken
                    </button>
                    {!project.mauticContactId && project.contacts.length === 0 && (
                      <p className="basis-full text-xs text-gray-400">Koppel eerst een Mautic-contact aan dit project.</p>
                    )}
                  </div>
                ) : (
                  <div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={debiteurenSearch}
                        onChange={(e) => handleDebiteurenSearch(e.target.value)}
                        placeholder="Zoek in debiteuren op naam, e-mail of adres..."
                        className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none"
                        autoFocus
                      />
                      <button
                        onClick={() => {
                          setShowDebiteurenSearch(false);
                          setDebiteurenSearch("");
                          setDebiteurenSearchResults([]);
                        }}
                        className="rounded-md border border-gray-300 bg-white p-2 text-gray-500 hover:bg-gray-50"
                      >
                        <XMarkIcon className="h-4 w-4" />
                      </button>
                    </div>
                    {debiteurenSearchLoading && <p className="mt-2 text-xs text-gray-400">Zoeken...</p>}
                    {debiteurenSearchResults.length > 0 && (
                      <ul className="mt-2 divide-y divide-gray-100 rounded-md border border-gray-200 bg-white">
                        {debiteurenSearchResults.map((klant) => (
                          <li key={klant.id} className="flex items-center justify-between gap-3 px-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-gray-900">{klant.naam}</p>
                              <p className="truncate text-xs text-gray-400">
                                {[klant.email, klant.adres, klant.plaats].filter(Boolean).join(" · ")}
                              </p>
                            </div>
                            <button
                              onClick={() => handleLinkDebiteurenKlant(klant.id)}
                              disabled={debiteurenLinkSaving}
                              className="shrink-0 rounded-md bg-primary px-3 py-1 text-xs font-medium text-white hover:bg-primary-dark disabled:opacity-50"
                            >
                              Koppelen
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {debiteurenSearch.length >= 2 && !debiteurenSearchLoading && debiteurenSearchResults.length === 0 && (
                      <p className="mt-2 text-xs text-gray-400">Geen debiteurenklanten gevonden</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Stats */}
          <div className="mt-3 text-xs text-gray-400">
            {openTasks} open, {completedTasks} afgerond · {project.calls.length} gesprekken
          </div>
        </div>

        {/* Statusvoortgangsbalk */}
        <StatusProgressBar project={project} />

        {/* Contact toevoegen dropdown */}
        {showAddContact && (
          <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-gray-700">Contact zoeken & koppelen</p>
              <button onClick={() => { setShowAddContact(false); setContactSearch(""); setContactSearchResults([]); }}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-200">
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => handleContactSearch(e.target.value)}
              placeholder="Zoek op naam, email of telefoon..."
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none"
              autoFocus
            />
            {contactSearchLoading && <p className="mt-2 text-xs text-gray-400">Zoeken...</p>}
            {contactSearchResults.length > 0 && (
              <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white shadow-sm">
                {contactSearchResults.map((c) => (
                  <li key={c.id} className="flex items-center justify-between px-3 py-2 hover:bg-gray-50">
                    <div>
                      <p className="text-sm font-medium text-gray-900">{c.firstname} {c.lastname}</p>
                      <p className="text-xs text-gray-400">{c.email || c.phone || ""}</p>
                    </div>
                    <button
                      onClick={() => handleLinkContact(c.id)}
                      disabled={contactLinkSaving || project.contacts.some((pc) => pc.mauticContactId === c.id)}
                      className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-primary-dark disabled:opacity-50"
                    >
                      {project.contacts.some((pc) => pc.mauticContactId === c.id) ? "Gekoppeld" : "Koppelen"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {contactSearch.length >= 2 && !contactSearchLoading && contactSearchResults.length === 0 && !showInlineNewContact && (
              <div className="mt-2 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                <p className="text-xs text-gray-400">Geen contacten gevonden</p>
                <button
                  type="button"
                  onClick={() => setShowInlineNewContact(true)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  + Nieuw contact aanmaken
                </button>
              </div>
            )}
            {showInlineNewContact && (
              <form onSubmit={handleInlineCreateAndLink} className="mt-3 rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-medium text-primary">Nieuw contact aanmaken & koppelen</p>
                  <button type="button" onClick={() => setShowInlineNewContact(false)} className="text-gray-400 hover:text-gray-600">
                    <XMarkIcon className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input required type="text" placeholder="Voornaam *" value={inlineNewContact.firstname}
                    onChange={(e) => setInlineNewContact((d) => ({ ...d, firstname: e.target.value }))}
                    className="rounded border border-gray-300 px-2 py-1.5 text-xs focus:border-primary focus:outline-none" />
                  <input required type="text" placeholder="Achternaam *" value={inlineNewContact.lastname}
                    onChange={(e) => setInlineNewContact((d) => ({ ...d, lastname: e.target.value }))}
                    className="rounded border border-gray-300 px-2 py-1.5 text-xs focus:border-primary focus:outline-none" />
                  <input type="email" placeholder="E-mail" value={inlineNewContact.email}
                    onChange={(e) => setInlineNewContact((d) => ({ ...d, email: e.target.value }))}
                    className="rounded border border-gray-300 px-2 py-1.5 text-xs focus:border-primary focus:outline-none" />
                  <input type="tel" placeholder="Telefoon" value={inlineNewContact.phone}
                    onChange={(e) => setInlineNewContact((d) => ({ ...d, phone: e.target.value }))}
                    className="rounded border border-gray-300 px-2 py-1.5 text-xs focus:border-primary focus:outline-none" />
                </div>
                {inlineNewContactError && <p className="text-xs text-red-600">{inlineNewContactError}</p>}
                <button type="submit" disabled={inlineNewContactSaving}
                  className="w-full rounded-md bg-primary py-1.5 text-xs font-medium text-white hover:bg-primary-dark disabled:opacity-50">
                  {inlineNewContactSaving ? "Aanmaken..." : "Aanmaken & koppelen"}
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="mb-4 flex items-center gap-4 border-b border-gray-200">
        <button onClick={() => setActiveTab("social")} className={`px-4 py-3 text-sm font-medium border-b-2 ${activeTab === "social" ? "border-primary text-primary" : "border-transparent text-gray-500"}`}>Social media</button>
        <button
          onClick={() => setActiveTab("taken")}
          className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
            activeTab === "taken" ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <ClipboardDocumentListIcon className="h-4 w-4" />
          Taken ({project.tasks.length})
        </button>
        <button
          onClick={() => setActiveTab("telefonie")}
          className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
            activeTab === "telefonie" ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <PhoneIcon className="h-4 w-4" />
          Telefonie ({project.calls.length})
        </button>
        <button
          onClick={() => setActiveTab("woning")}
          className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
            activeTab === "woning" ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <HomeModernIcon className="h-4 w-4" />
          Woning
          {project.realworksId && (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
              {project.realworksId}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("kijkers")}
          className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
            activeTab === "kijkers" ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <UserGroupIcon className="h-4 w-4" />
          Kijkers
          {kijkersData && kijkersData.kijkers.length > 0 && (
            <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
              {kijkersData.kijkers.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("dossier")}
          className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
            activeTab === "dossier" ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <DocumentTextIcon className="h-4 w-4" />
          Dossier
        </button>
        {project.type === "TAXATIE" && (
          <button
            onClick={() => setActiveTab("taxatieControle")}
            className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
              activeTab === "taxatieControle" ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <ClipboardDocumentListIcon className="h-4 w-4" />
            Taxatiecontrole
          </button>
        )}
      </div>

      {/* ===== TAKEN TAB ===== */}
      {activeTab === "social" && <ProjectSocial projectId={project.id} />}
      {activeTab === "taken" && (
        <div>
          <div className="mb-4 flex justify-end">
            <button
              onClick={() => {
                setNewTask((t) => ({ ...t, assigneeId: session?.user?.id || "" }));
                setShowNewTask(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-dark"
            >
              <PlusIcon className="h-4 w-4" />
              Nieuwe taak
            </button>
          </div>

          <div className="grid grid-cols-3 gap-4">
            {statusGroups.map((group) => {
              const groupTasks = project.tasks.filter((t) => t.status === group.key);
              return (
                <div key={group.key} className="rounded-xl bg-gray-100 p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <group.icon className={`h-5 w-5 ${group.color}`} />
                    <h3 className="text-sm font-semibold text-gray-700">{group.label}</h3>
                    <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-600">
                      {groupTasks.length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {groupTasks.length === 0 ? (
                      <div className="py-4 text-center text-sm text-gray-400">Geen taken</div>
                    ) : (
                      groupTasks.map((task) => (
                        <div key={task.id} className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md">
                          <div className="mb-2 flex items-start justify-between">
                            <h4 className="text-sm font-medium text-gray-900">{task.title}</h4>
                            <span className={`ml-2 inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${priorityColors[task.priority] || priorityColors.normaal}`}>
                              {task.priority}
                            </span>
                          </div>

                          {task.description && (
                            <p className="mb-2 text-xs text-gray-500 line-clamp-2">{task.description}</p>
                          )}

                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-gray-400">{task.assignee.name.split(" ")[0]}</span>
                              {task.category && (
                                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">{task.category}</span>
                              )}
                            </div>
                            {task.dueDate && (
                              <span className={`inline-flex items-center gap-1 text-[10px] ${isOverdue(task.dueDate) && task.status !== "afgerond" ? "font-medium text-red-600" : "text-gray-400"}`}>
                                <CalendarIcon className="h-3 w-3" />
                                {formatDate(task.dueDate)}
                              </span>
                            )}
                          </div>

                          <div className="mt-2 flex gap-1 border-t border-gray-100 pt-2">
                            {group.key !== "open" && (
                              <button onClick={() => updateTaskStatus(task.id, "open")} className="rounded px-2 py-0.5 text-[10px] text-gray-500 hover:bg-gray-100">Open</button>
                            )}
                            {group.key !== "bezig" && (
                              <button onClick={() => updateTaskStatus(task.id, "bezig")} className="rounded px-2 py-0.5 text-[10px] text-blue-600 hover:bg-blue-50">Bezig</button>
                            )}
                            {group.key !== "afgerond" && (
                              <button onClick={() => updateTaskStatus(task.id, "afgerond")} className="rounded px-2 py-0.5 text-[10px] text-green-600 hover:bg-green-50">Afgerond</button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===== TELEFONIE TAB ===== */}
      {activeTab === "telefonie" && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Tijd</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Richting</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Nummer</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Contact</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Status</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Acties</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {project.calls.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">Geen gekoppelde gesprekken</td>
                </tr>
              ) : (
                project.calls.map((call) => (
                  <tr key={call.id} className="transition-colors hover:bg-gray-50">
                    <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-600">
                      {formatDateTime(call.timestamp)}
                    </td>
                    <td className="px-4 py-3">
                      {call.direction === "inbound" ? (
                        <span className="inline-flex items-center gap-1 text-sm text-primary">
                          <PhoneArrowDownLeftIcon className="h-4 w-4" />
                          Inkomend
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-sm text-gray-600">
                          <PhoneArrowUpRightIcon className="h-4 w-4" />
                          Uitgaand
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <span className="font-mono text-gray-900">
                        {call.direction === "inbound" ? call.callerNumber : call.destinationNumber}
                      </span>
                      {call.callerName && (
                        <span className="ml-2 text-gray-500">({call.callerName})</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {call.contactName ? (
                        <button
                          onClick={() => call.mauticContactId && openContactPanel(call.mauticContactId)}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          <UserCircleIcon className="h-4 w-4" />
                          {call.contactName}
                        </button>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{getReasonBadge(call.reason)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {/* Notitie knop */}
                        <button
                          onClick={() => openNoteModal(call)}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                            call._count?.notes > 0
                              ? "bg-green-50 text-green-700 ring-1 ring-green-300 hover:bg-green-100"
                              : "text-gray-500 hover:bg-gray-100 hover:text-gray-700"
                          }`}
                          title={call._count?.notes > 0 ? `${call._count.notes} notitie(s)` : "Notitie toevoegen"}
                        >
                          <ChatBubbleLeftEllipsisIcon className="h-3.5 w-3.5" />
                          Notitie
                          {call._count?.notes > 0 && (
                            <span className="ml-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-green-600 text-[9px] font-bold text-white">
                              {call._count.notes}
                            </span>
                          )}
                        </button>

                        {/* Contact detail */}
                        {call.mauticContactId && (
                          <>
                            <button
                              onClick={() => openContactPanel(call.mauticContactId!)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                              title="Contact details"
                            >
                              <UserCircleIcon className="h-3.5 w-3.5" />
                              Contact
                            </button>
                            <a
                              href={`${MAUTIC_URL}/s/contacts/view/${call.mauticContactId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-400 transition-colors hover:bg-gray-100"
                              title="Openen in Mautic"
                            >
                              <ArrowTopRightOnSquareIcon className="h-3 w-3" />
                            </a>
                          </>
                        )}

                        {/* Ontkoppelen van project */}
                        <button
                          onClick={() => handleUnlinkCall(call.id)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          title="Ontkoppelen van project"
                        >
                          <LinkSlashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ===== WONING TAB ===== */}
      {activeTab === "woning" && (
        <div>
          {project.type === "VERKOOP" && (
            <div className="mb-4">
              <Link href={`/projecten/${project.id}/etalage`} className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">
                Etalageblad maken
              </Link>
            </div>
          )}
          {project.type === "VERKOOP" && <ProjectBids projectId={project.id} />}
          <LijstVanZaken projectId={project.id} />
          {/* Geen Realworks ID ingesteld */}
          {!project.realworksId ? (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
              <HomeModernIcon className="mx-auto mb-3 h-10 w-10 text-gray-300" />
              <p className="text-sm font-medium text-gray-600">Geen woning gekoppeld</p>
              <p className="mt-1 text-sm text-gray-400">
                Voeg een Realworks ID toe via{" "}
                <button onClick={openEdit} className="text-primary underline hover:no-underline">
                  Project bewerken
                </button>{" "}
                om de woning van de website te koppelen.
              </p>
            </div>
          ) : woningLoading ? (
            <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-16">
              <p className="text-gray-400">Woning laden...</p>
            </div>
          ) : woningError ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
                <p className="text-sm font-medium text-red-700">{woningError}</p>
                <p className="mt-1 text-xs text-red-500">Realworks ID: {project.realworksId}</p>
                <button
                  onClick={() => fetchWoning(project.realworksId!)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  <ArrowPathIcon className="h-3.5 w-3.5" />
                  Opnieuw proberen
                </button>
              </div>
              {renderWebsiteWoningEditor()}
            </div>
          ) : woning ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-4">
                {/* Foto + basis info */}
                <div className="col-span-2 space-y-4">
                {/* Foto */}
                {woning.featuredImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={woning.featuredImage}
                    alt={woning.title}
                    className="w-full rounded-xl object-cover shadow-sm"
                    style={{ maxHeight: 280 }}
                  />
                )}

                {/* Titel + link */}
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-gray-900">{woning.title}</h3>
                      {(woning.acf.straat || woning.acf.plaats) && (
                        <p className="mt-0.5 flex items-center gap-1 text-sm text-gray-500">
                          <MapPinIcon className="h-4 w-4 shrink-0" />
                          {[woning.acf.straat, woning.acf.huisnummer].filter(Boolean).join(" ")}
                          {woning.acf.postcode ? `, ${woning.acf.postcode}` : ""}
                          {woning.acf.plaats ? ` ${woning.acf.plaats}` : ""}
                        </p>
                      )}
                    </div>
                    <a
                      href={woning.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                      Bekijk op website
                    </a>
                  </div>

                  {/* Kenmerken grid */}
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    {!!woning.acf.woonoppervlakte && (
                      <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
                        <p className="text-xs text-gray-500">Woonoppervlakte</p>
                        <p className="mt-0.5 text-sm font-semibold text-gray-900">{woning.acf.woonoppervlakte} m²</p>
                      </div>
                    )}
                    {!!woning.acf.kadastrale_oppervlakte && (
                      <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
                        <p className="text-xs text-gray-500">Perceel</p>
                        <p className="mt-0.5 text-sm font-semibold text-gray-900">{woning.acf.kadastrale_oppervlakte} m²</p>
                      </div>
                    )}
                    {!!woning.acf.inhoud && (
                      <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
                        <p className="text-xs text-gray-500">Inhoud</p>
                        <p className="mt-0.5 text-sm font-semibold text-gray-900">{woning.acf.inhoud} m³</p>
                      </div>
                    )}
                    {!!woning.acf.aantal_kamers && (
                      <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
                        <p className="text-xs text-gray-500">Kamers</p>
                        <p className="mt-0.5 text-sm font-semibold text-gray-900">{woning.acf.aantal_kamers}</p>
                      </div>
                    )}
                    {woning.acf.bouwjaar && (
                      <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
                        <p className="text-xs text-gray-500">Bouwjaar</p>
                        <p className="mt-0.5 text-sm font-semibold text-gray-900">{woning.acf.bouwjaar}</p>
                      </div>
                    )}
                    {woning.acf.energieklasse && (
                      <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
                        <p className="text-xs text-gray-500">Energielabel</p>
                        <p className="mt-0.5 text-sm font-semibold text-gray-900">{woning.acf.energieklasse}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Extra details */}
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Details</p>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                    {woning.acf.bouwvorm && (
                      <><dt className="text-gray-500">Bouwvorm</dt><dd className="font-medium text-gray-900">{woning.acf.bouwvorm}</dd></>
                    )}
                    {woning.acf.koopconditie && (
                      <><dt className="text-gray-500">Conditie</dt><dd className="font-medium text-gray-900">{woning.acf.koopconditie}</dd></>
                    )}
                    {woning.acf.aanvaarding && (
                      <><dt className="text-gray-500">Aanvaarding</dt><dd className="font-medium text-gray-900">{woning.acf.aanvaarding}</dd></>
                    )}
                    {woning.acf.verwarming && (
                      <><dt className="text-gray-500">Verwarming</dt><dd className="font-medium text-gray-900">{woning.acf.verwarming}</dd></>
                    )}
                    {woning.acf.ligging && (
                      <><dt className="text-gray-500">Ligging</dt><dd className="font-medium text-gray-900">{woning.acf.ligging}</dd></>
                    )}
                    {woning.acf.isolatievormen && (
                      <><dt className="text-gray-500">Isolatie</dt><dd className="font-medium text-gray-900">{woning.acf.isolatievormen}</dd></>
                    )}
                    {woning.acf.voorzieningen && (
                      <><dt className="text-gray-500">Voorzieningen</dt><dd className="font-medium text-gray-900">{woning.acf.voorzieningen}</dd></>
                    )}
                    {woning.acf.wijk && (
                      <><dt className="text-gray-500">Wijk</dt><dd className="font-medium text-gray-900">{woning.acf.wijk}</dd></>
                    )}
                  </dl>
                </div>

                {/* Extra links */}
                {(woning.acf.floorplanner_fml || woning.acf.tour_360_url || woning.acf.woning_video_url) && (
                  <div className="flex flex-wrap gap-2">
                    {woning.acf.floorplanner_fml && (
                      <a href={woning.acf.floorplanner_fml} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                        <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                        Plattegrond
                      </a>
                    )}
                    {woning.acf.tour_360_url && (
                      <a href={woning.acf.tour_360_url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                        <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                        360° tour
                      </a>
                    )}
                    {woning.acf.woning_video_url && (
                      <a href={woning.acf.woning_video_url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                        <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                        Video
                      </a>
                    )}
                  </div>
                )}
                </div>

                {/* Rechter kolom: status + prijs */}
                <div className="space-y-4">
                {/* Status wijzigen */}
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Status op website</p>
                  <div className="space-y-1.5">
                    {["Beschikbaar", "Onder bod", "Verkocht onder voorbehoud", "Verkocht"].map((status) => {
                      const isActive = woning.acf.status === status;
                      return (
                        <button
                          key={status}
                          onClick={() => !isActive && handleWoningStatusChange(status)}
                          disabled={woningStatusSaving}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                            isActive
                              ? "bg-primary text-white"
                              : "border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                          }`}
                        >
                          {status}
                          {isActive && <CheckIcon className="h-4 w-4" />}
                        </button>
                      );
                    })}
                  </div>
                  {woningStatusMessage && (
                    <p className={`mt-2 text-xs ${woningStatusMessage.includes("Fout") || woningStatusMessage.includes("fout") ? "text-red-600" : "text-green-600"}`}>
                      {woningStatusMessage}
                    </p>
                  )}
                  <button
                    onClick={() => fetchWoning(project.realworksId!)}
                    disabled={woningLoading}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-50"
                  >
                    <ArrowPathIcon className="h-3.5 w-3.5" />
                    Vernieuwen
                  </button>
                </div>

                {/* Prijs */}
                {(woning.acf.koopsom || woning.acf.huurprijs) && (
                  <div className="rounded-xl border border-gray-200 bg-white p-4">
                    <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Prijs</p>
                    {woning.acf.koopprijs_label ? (
                      <p className="text-base font-bold text-gray-900">{woning.acf.koopprijs_label}</p>
                    ) : woning.acf.koopsom ? (
                      <p className="text-lg font-bold text-gray-900">
                        € {woning.acf.koopsom.toLocaleString("nl-NL")}
                      </p>
                    ) : null}
                    {woning.acf.huurprijs && (
                      <p className="text-sm text-gray-600">
                        Huur: € {woning.acf.huurprijs.toLocaleString("nl-NL")} /mnd
                      </p>
                    )}
                  </div>
                )}

                {/* Meta */}
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">Informatie</p>
                  <dl className="space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-gray-500">Realworks ID</dt>
                      <dd className="font-mono text-xs text-gray-700">{woning.acf.realworks_id || project.realworksId}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500">WordPress ID</dt>
                      <dd className="font-mono text-xs text-gray-700">{woning.id}</dd>
                    </div>
                    {woning.acf.coordinaten_x && woning.acf.coordinaten_y && (
                      <div className="flex justify-between">
                        <dt className="text-gray-500">Coördinaten</dt>
                        <dd className="font-mono text-xs text-gray-700">
                          <a
                            href={`https://maps.google.com/?q=${woning.acf.coordinaten_y},${woning.acf.coordinaten_x}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            Bekijk op kaart
                          </a>
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
                </div>
              </div>
              {renderWebsiteWoningEditor()}
            </div>
          ) : null}
        </div>
      )}

      {/* ===== KIJKERS TAB ===== */}
      {activeTab === "kijkers" && (
        <div className="space-y-6">
          {kijkersLoading ? (
            <div className="flex justify-center py-16">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            </div>
          ) : !kijkersData ? (
            <div className="py-16 text-center text-gray-400">Kon kijkers niet laden.</div>
          ) : (
            <>
              {/* Gekoppelde kijkers */}
              <div>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900">
                  <UserGroupIcon className="h-4 w-4 text-primary" />
                  Gekoppelde kijkers ({kijkersData.kijkers.length})
                </h3>
                {kijkersData.kijkers.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-sm text-gray-400">
                    Nog geen kijkers gekoppeld. Verrijk bezichtigingen in de agenda om kijkers automatisch te koppelen.
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-gray-200">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 text-left text-xs text-gray-500">
                        <tr>
                          <th className="px-4 py-2 font-medium">Naam</th>
                          <th className="px-4 py-2 font-medium">Contact</th>
                          <th className="px-4 py-2 font-medium">Status</th>
                          <th className="px-4 py-2 font-medium">Gekoppeld</th>
                          <th className="px-4 py-2"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {kijkersData.kijkers.map((kijker) => (
                          <tr key={kijker.id} className="hover:bg-gray-50">
                            <td className="px-4 py-2 font-medium text-gray-800">{kijker.naam}</td>
                            <td className="px-4 py-2 text-gray-500">
                              {kijker.email || kijker.telefoon || "—"}
                            </td>
                            <td className="px-4 py-2">
                              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                kijker.status === "CONVERTED" ? "bg-green-100 text-green-700" :
                                kijker.status === "ZOEKER" ? "bg-amber-100 text-amber-700" :
                                kijker.status === "INACTIEF" ? "bg-gray-100 text-gray-500" :
                                "bg-blue-100 text-blue-700"
                              }`}>
                                {kijker.status}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-gray-400">{formatDateFull(kijker.gekoppeldOp)}</td>
                            <td className="px-4 py-2 text-right">
                              <a href={`/leads?leadId=${kijker.id}`} className="text-xs text-primary hover:underline">
                                Profiel
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Bezichtigingen */}
              <div>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900">
                  <EyeIcon className="h-4 w-4 text-primary" />
                  Bezichtigingen ({kijkersData.bezichtigingen.length})
                </h3>
                {kijkersData.bezichtigingen.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-sm text-gray-400">
                    Nog geen bezichtigingen voor deze woning.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {kijkersData.bezichtigingen.map((b) => (
                      <div key={b.id} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
                        <div className="min-w-[110px] text-sm text-gray-600">{formatDateFull(b.agbegin)}</div>
                        <div className="flex-1">
                          <p className="font-medium text-gray-800">{b.contactNaam || "Onbekende kijker"}</p>
                          <p className="text-xs text-gray-400">{b.medewerkerFullname ?? b.agowner}</p>
                        </div>
                        {b.lead ? (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                            {b.lead.status}
                          </span>
                        ) : (
                          <span className="rounded-full bg-gray-50 px-2 py-0.5 text-xs text-gray-400">geen kijker</span>
                        )}
                        {b.cheatsheetStatus && (
                          b.cheatsheetUrl ? (
                            <a href={b.cheatsheetUrl} target="_blank" rel="noopener noreferrer" className="rounded bg-purple-50 px-2 py-0.5 text-xs text-purple-600 hover:bg-purple-100">
                              PDF: {b.cheatsheetStatus}
                            </a>
                          ) : (
                            <span className="rounded bg-purple-50 px-2 py-0.5 text-xs text-purple-600">PDF: {b.cheatsheetStatus}</span>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ===== DOSSIER TAB ===== */}
      {activeTab === "dossier" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-gray-400">Opdracht tot dienstverlening</p>
                <h3 className="mt-1 text-lg font-semibold text-gray-900">Controle en PDF</h3>
                <p className="mt-1 text-sm text-gray-500">
                  Vul ontbrekende dossierdata aan en maak daarna de opdracht-PDF vanuit dit project.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={openOtdEdit}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                >
                  <PencilIcon className="h-4 w-4" />
                  Gegevens aanpassen
                </button>
                <a
                  href={`/api/projecten/${project.id}/otd/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-dark"
                >
                  <ArrowDownTrayIcon className="h-4 w-4" />
                  Opdracht maken
                </a>
              </div>
            </div>
            <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-gray-400">Voorstel</p>
                    <h4 className="mt-1 text-sm font-semibold text-gray-900">{project.type === "AANKOOP" ? "Voorstel aankoopopdracht" : "Offerte en startkeuze"}</h4>
                  </div>
                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[11px] font-medium ${getProjectStatusColor(project)}`}>
                    {getProjectStatusLabel(project)}
                  </span>
                </div>
                <div className={`mt-3 rounded-lg border px-3 py-2 text-sm ${latestProposalTone}`}>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <span className="font-semibold">{latestProposalStatusLabel}</span>
                      {latestProposal?.revokedAt && <span className="ml-2">{formatDateTime(latestProposal.revokedAt)}</span>}
                      {latestProposal?.status==="OPEN" && !latestProposal.acceptedAt && !latestProposal.documensoDocumentId && !latestProposal.documensoEnvelopeId && !latestProposal.documensoSigningUrl &&
                        <span className="ml-3"><VoorstelIntrekken projectId={project.id} proposalId={latestProposal.id} naam={project.name} onDone={()=>{setProposalLink(""); void fetchProject();}} /></span>}
                      {latestProposal?.createdAt && (
                        <span className="ml-2 text-xs opacity-75">aangemaakt {formatDateFull(latestProposal.createdAt)}</span>
                      )}
                      {latestProposal?.viewedAt ? (
                        <span className="ml-2 text-xs opacity-75">
                          bekeken {formatDateFull(latestProposal.lastViewedAt || latestProposal.viewedAt)}
                          {latestProposalOpenCount > 1 ? ` (${latestProposalOpenCount}x)` : ""}
                        </span>
                      ) : latestProposal?.publicUrl ? (
                        <span className="ml-2 text-xs opacity-75">nog niet bekeken</span>
                      ) : null}
                      {latestProposal?.acceptedAt && (
                        <span className="ml-2 text-xs opacity-75">akkoord {formatDateFull(latestProposal.acceptedAt)}</span>
                      )}
                      {latestProposal?.expiresAt && latestProposal.status === "OPEN" && !latestProposalExpired && (
                        <span className="ml-2 text-xs opacity-75">geldig tot {formatDateFull(latestProposal.expiresAt)}</span>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {latestProposal?.publicUrl && latestProposal.status==="OPEN" && !latestProposalExpired && (
                        <a
                          href={`${latestProposal.publicUrl}${latestProposal.publicUrl.includes("?") ? "&" : "?"}preview=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold underline"
                        >
                          Preview
                          <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                        </a>
                      )}
                      {latestProposal?.documensoDocumentId && (
                        <a
                          href={`https://ondertekenen.devreemakelaardij.nl/documents/${latestProposal.documensoDocumentId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold underline"
                        >
                          Documenso
                          <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                  {latestProposal?.errorMessage && (
                    <p className="mt-1 text-xs leading-5">{latestProposal.errorMessage}</p>
                  )}
                  {(latestProposal?.selectedSilentSale || latestProposal?.selectedRemarks) && (
                    <div className="mt-2 space-y-1 text-xs leading-5">
                      {latestProposal.selectedSilentSale && <p>Stille verkoop gewenst.</p>}
                      {latestProposal.selectedRemarks && <p>Opmerking: {latestProposal.selectedRemarks}</p>}
                    </div>
                  )}
                  {latestProposal?.publicUrl && (
                    <div className="mt-3 rounded-md border border-white/60 bg-white/50 p-3 text-xs">
                      <div className="grid gap-2 sm:grid-cols-4">
                        <div>
                          <p className="font-semibold">Openingen</p>
                          <p>{latestProposalOpenCount}</p>
                        </div>
                        <div>
                          <p className="font-semibold">Sessies</p>
                          <p>{latestProposalSessions || (latestProposalOpenCount ? 1 : 0)}</p>
                        </div>
                        <div>
                          <p className="font-semibold">Actieve tijd</p>
                          <p>{formatDuration(latestProposalActiveSeconds)}</p>
                        </div>
                        <div>
                          <p className="font-semibold">Laatste activiteit</p>
                          <p>{latestProposalLastEvent ? formatDateTime(latestProposalLastEvent.createdAt) : "Nog geen detail"}</p>
                        </div>
                      </div>
                      {latestProposalEvents.length > 0 && (
                        <div className="mt-3 space-y-1 border-t border-white/70 pt-2">
                          {latestProposalEvents.slice(0, 5).map((event) => (
                            <div key={event.id} className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                              <span>
                                {proposalEventLabel(event.eventType)} · {formatDateTime(event.createdAt)}
                                {event.activeSeconds ? ` · +${formatDuration(event.activeSeconds)}` : ""}
                              </span>
                              <span className="text-[11px] opacity-75">
                                {deviceLabel(event.userAgent)}{event.viewport ? ` · ${event.viewport}` : ""}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {!cancelled && project.type !== "AANKOOP" && (
                  <>
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      {OTD_PROPOSAL_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setProposalData((data) => ({ ...data, verkoopstart: option.value }))}
                          className={`min-h-[92px] rounded-lg border p-3 text-left transition-colors ${
                            proposalData.verkoopstart === option.value
                              ? "border-primary bg-white text-primary shadow-sm"
                              : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                          }`}
                        >
                          <span className="flex items-center gap-2 text-sm font-semibold">
                            {proposalData.verkoopstart === option.value ? <CheckCircleIcon className="h-4 w-4" /> : <ClockIcon className="h-4 w-4 text-gray-400" />}
                            {option.label}
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-gray-500">{option.description}</span>
                        </button>
                      ))}
                    </div>
                    {proposalData.verkoopstart !== "DIRECT" && (
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="text-xs font-medium text-gray-600">Beoogde startdatum</span>
                          <input
                            type="date"
                            value={proposalData.startdatum}
                            onChange={(e) => setProposalData((data) => ({ ...data, startdatum: e.target.value }))}
                            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:ring-primary"
                          />
                        </label>
                        <label className="block">
                          <span className="text-xs font-medium text-gray-600">Reden of afspraak</span>
                          <input
                            type="text"
                            value={proposalData.startReden}
                            onChange={(e) => setProposalData((data) => ({ ...data, startReden: e.target.value }))}
                            placeholder={proposalData.verkoopstart === "SLAPEND" ? "Stille verkoop / eerst voorbereiden" : "Wachten op datum of akkoord"}
                            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:ring-primary"
                          />
                        </label>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleSaveOtdProposal}
                        disabled={proposalSaving}
                        className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {proposalSaving ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />}
                        Voorstel vastleggen
                      </button>
                      {proposalMessage && <span className="text-sm text-emerald-700">{proposalMessage}</span>}
                      {proposalError && <span className="text-sm text-red-700">{proposalError}</span>}
                    </div>
                  </>
                )}
                <div className="mt-4 border-t border-gray-200 pt-4">
                  <button
                    type="button"
                    onClick={handleCreateProposalLink}
                    disabled={cancelled || proposalLinkSaving}
                    className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {proposalLinkSaving ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <LinkSlashIcon className="h-4 w-4 rotate-45" />}
                    Nieuwe voorstellink maken
                  </button>
                  {proposalLink && (
                    <div className="mt-3 rounded-lg border border-emerald-100 bg-white px-3 py-2 text-sm text-emerald-800">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="font-medium">{proposalLinkCopied ? "Link gekopieerd" : "Voorstellink klaar"}</p>
                          <a href={proposalLink} target="_blank" rel="noopener noreferrer" className="block truncate underline">
                            {proposalLink}
                          </a>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            onClick={handleCopyProposalLink}
                            className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                          >
                            Kopieer
                          </button>
                          <a
                            href={proposalLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                          >
                            Open
                          </a>
                          <a
                            href={`${proposalLink}${proposalLink.includes("?") ? "&" : "?"}preview=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                          >
                            Preview
                          </a>
                        </div>
                      </div>
                    </div>
                  )}
                  {proposalLinkError && (
                    <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                      {proposalLinkError}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-emerald-700">Akkoord</p>
                <h4 className="mt-1 text-sm font-semibold text-gray-900">Documenso klaarzetten</h4>
                <p className="mt-2 text-xs leading-5 text-gray-600">
                  Concept met OTD, tekenvelden, redirect en vaste bijlagen.
                </p>
                <button
                  type="button"
                  onClick={handleDocumensoConcept}
                  disabled={cancelled || documensoSaving}
                  className="mt-3 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {documensoSaving ? (
                    <ArrowPathIcon className="h-4 w-4 animate-spin" />
                  ) : (
                    <DocumentTextIcon className="h-4 w-4" />
                  )}
                  Tekenconcept maken
                </button>
              </div>
            </div>
            {documensoError && (
              <div className="mt-4 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                {documensoError}
              </div>
            )}
            {documensoConcept && (
              <div className="mt-4 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                Concept staat klaar in Documenso:{" "}
                <a
                  href={documensoConcept.editUrl || documensoConcept.documentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline"
                >
                  openen
                </a>
                {documensoConcept.warnings?.length > 0 && (
                  <span className="ml-2 text-amber-700">
                    Let op: {documensoConcept.warnings.join(" ")}
                  </span>
                )}
              </div>
            )}
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {otdChecks.map((check) => (
                <div
                  key={check.label}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                    check.ok ? "border-green-100 bg-green-50 text-green-700" : "border-amber-100 bg-amber-50 text-amber-700"
                  }`}
                >
                  {check.ok ? <CheckCircleIcon className="h-4 w-4 shrink-0" /> : <ExclamationCircleIcon className="h-4 w-4 shrink-0" />}
                  <span>{check.label}</span>
                </div>
              ))}
            </div>
            {otdMissing.length > 0 && (
              <p className="mt-3 text-sm text-amber-700">
                Nog aanvullen: {otdMissing.map((check) => check.label).join(", ")}.
              </p>
            )}
          </div>

          {/* Opdracht */}
          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Opdracht</p>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-gray-500">Type</dt>
                <dd className="mt-0.5 font-medium text-gray-900">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${PROJECT_TYPE_COLORS[project.type || "VERKOOP"] || "bg-gray-100 text-gray-600 border-gray-200"}`}>
                    {PROJECT_TYPE_LABELS[project.type || "VERKOOP"] || project.type}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Status</dt>
                <dd className="mt-0.5 font-medium text-gray-900">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${getProjectStatusColor(project)}`}>
                    {getProjectStatusLabel(project)}
                  </span>
                </dd>
              </div>
              {project.verkoopstart && (
                <div>
                  <dt className="text-xs text-gray-500">Verkoopstart</dt>
                  <dd className="mt-0.5 font-medium text-gray-900">{VERKOOPSTART_LABELS[project.verkoopstart] || project.verkoopstart}</dd>
                </div>
              )}
              {project.startdatum && (
                <div>
                  <dt className="text-xs text-gray-500">Startdatum</dt>
                  <dd className="mt-0.5 font-medium text-gray-900">{formatDateFull(project.startdatum)}</dd>
                </div>
              )}
              {project.startReden && (
                <div className="col-span-2">
                  <dt className="text-xs text-gray-500">Reden uitgesteld / slapend</dt>
                  <dd className="mt-0.5 text-gray-900">{project.startReden}</dd>
                </div>
              )}
            </dl>
          </div>

          {/* Woning */}
          {(project.woningAdres || project.kadGemeente || project.kadGrootte || project.woningOppervlakte) && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Woning</p>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                {project.woningAdres && (
                  <div>
                    <dt className="text-xs text-gray-500">Adres</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.woningAdres}</dd>
                  </div>
                )}
                {project.woningPostcode && (
                  <div>
                    <dt className="text-xs text-gray-500">Postcode</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.woningPostcode}</dd>
                  </div>
                )}
                {project.woningPlaats && (
                  <div>
                    <dt className="text-xs text-gray-500">Plaats</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.woningPlaats}</dd>
                  </div>
                )}
                {project.kadGemeente && (
                  <div>
                    <dt className="text-xs text-gray-500">Kadastrale gemeente</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.kadGemeente}</dd>
                  </div>
                )}
                {project.kadSectie && (
                  <div>
                    <dt className="text-xs text-gray-500">Sectie</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.kadSectie}</dd>
                  </div>
                )}
                {project.kadNummer && (
                  <div>
                    <dt className="text-xs text-gray-500">Perceelnummer</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.kadNummer}</dd>
                  </div>
                )}
                {project.kadGrootte && (
                  <div>
                    <dt className="text-xs text-gray-500">Perceelgrootte</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.kadGrootte} m²</dd>
                  </div>
                )}
                {project.woningOppervlakte && (
                  <div>
                    <dt className="text-xs text-gray-500">Oppervlakte</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.woningOppervlakte}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {/* Commercieel */}
          {(project.vraagprijs || project.courtagePercentage || project.aanvaarding || project.verkoopmethode || project.bijzondereAfspraken) && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Commercieel</p>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                {project.vraagprijs != null && (
                  <div>
                    <dt className="text-xs text-gray-500">
                      {project.type === "AANKOOP" ? "Aankoopbudget" : project.type === "TAXATIE" ? "Taxatiewaarde" : "Vraagprijs"}
                    </dt>
                    <dd className="mt-0.5 font-medium text-gray-900">€ {project.vraagprijs.toLocaleString("nl-NL")}</dd>
                  </div>
                )}
                {project.courtagePercentage && (
                  <div>
                    <dt className="text-xs text-gray-500">Courtage</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.courtagePercentage}%</dd>
                  </div>
                )}
                {project.aanvaarding && (
                  <div>
                    <dt className="text-xs text-gray-500">Aanvaarding</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{project.aanvaarding}</dd>
                  </div>
                )}
                {project.verkoopmethode && (
                  <div>
                    <dt className="text-xs text-gray-500">Verkoopmethode</dt>
                    <dd className="mt-0.5 font-medium text-gray-900">{VERKOOPMETHODE_LABELS[project.verkoopmethode] || project.verkoopmethode}</dd>
                  </div>
                )}
                {project.bijzondereAfspraken && (
                  <div className="col-span-2 sm:col-span-3">
                    <dt className="text-xs text-gray-500">Aanvullende afspraken</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-gray-900">{project.bijzondereAfspraken}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {/* Aankooptarieven — resolved met platformdefaults */}
          {project.type === "AANKOOP" && (() => {
            const tarieven = aankoopTarievenFromProject(project);
            const rows = [
              { label: "Vast tarief (incl. btw)", value: tarieven.vastTarief, custom: project.aankoopTariefVast },
              { label: "Toeslag per extra woning", value: tarieven.toeslagExtraWoning, custom: project.aankoopToeslagExtraWoning },
              { label: "Maximaal aantal woningen", value: tarieven.maxWoningen, custom: project.aankoopMaxWoningen, aantal: true },
              { label: "Bij intrekking", value: tarieven.intrekking, custom: project.kostenIntrekking },
              { label: "Bij ontbinding binnen bedenktijd", value: tarieven.bedenktijd, custom: project.kostenBedenktijd },
              { label: "Niet doorzetten na geaccepteerd bod", value: tarieven.nietDoorzetten, custom: project.aankoopKostenNietDoorzetten },
            ];
            return (
              <div className="rounded-xl border border-gray-200 bg-white p-5">
                <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Aankooptarieven</p>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((row) => (
                      <tr key={row.label}>
                        <td className="py-2 text-gray-500">{row.label}</td>
                        <td className="py-2 text-right font-medium text-gray-900">
                          {row.aantal ? row.value : `€ ${row.value.toLocaleString("nl-NL")}`}
                          {row.custom == null && <span className="ml-1 text-xs font-normal text-gray-400">(standaard)</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-xs leading-5 text-gray-500">
                  Werkgebied: {tarieven.werkgebied}{project.aankoopWerkgebied ? "" : " (standaard)"}
                </p>
              </div>
            );
          })()}

          {project.type === "VERKOOP" && <ProjectPromotion projectId={project.id} value={project.promotion} onSaved={(promotion) => setProject((current) => current ? { ...current, promotion } : current)} />}
          {/* Kosten */}
          {project.type !== "AANKOOP" && (project.promotion || project.kostenPubliciteit || project.kostenEnergielabel || project.kostenJuridisch || project.kostenBouwkundig || project.kostenIntrekking || project.kostenBedenktijd) && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Kosten</p>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-gray-100">
                  {[
                    { label: project.promotion ? "Promotiekosten*" : "Publiciteit", value: readPromotion(project.promotion)?.totalCents != null ? readPromotion(project.promotion)!.totalCents / 100 : project.kostenPubliciteit },
                    { label: "Energielabel", value: project.kostenEnergielabel },
                    { label: "Juridisch", value: project.kostenJuridisch },
                    { label: "Bouwkundig", value: project.kostenBouwkundig },
                  ].filter((r) => r.value != null).map((row) => (
                    <tr key={row.label}>
                      <td className="py-2 text-gray-500">{row.label}</td>
                      <td className="py-2 text-right font-medium text-gray-900">
                        {row.value === 0 ? "Niet nodig" : `€ ${row.value!.toLocaleString("nl-NL")}`}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-gray-200">
                    <td className="py-2 font-semibold text-gray-700">Totaal directe kosten</td>
                    <td className="py-2 text-right font-semibold text-gray-900">
                      € {[project.promotion ? readPromotion(project.promotion)!.totalCents / 100 : project.kostenPubliciteit, project.kostenEnergielabel, project.kostenJuridisch, project.kostenBouwkundig]
                          .filter((v): v is number => v != null)
                          .reduce((a, b) => a + b, 0)
                          .toLocaleString("nl-NL")}
                    </td>
                  </tr>
                </tbody>
              </table>
              {(project.kostenIntrekking || project.kostenBedenktijd) && (
                <table className="mt-4 w-full border-t border-gray-100 pt-2 text-sm">
                  <tbody className="divide-y divide-gray-100">
                    <tr>
                      <td colSpan={2} className="pb-1 pt-3 text-xs font-medium uppercase tracking-wider text-gray-400">
                        Voorwaardelijke bedragen
                      </td>
                    </tr>
                    {[
                      { label: "Bij intrekking", value: project.kostenIntrekking },
                      { label: "Bij ontbinding binnen bedenktijd", value: project.kostenBedenktijd },
                    ].filter((r) => r.value != null).map((row) => (
                      <tr key={row.label}>
                        <td className="py-2 text-gray-500">{row.label}</td>
                        <td className="py-2 text-right font-medium text-gray-900">€ {row.value!.toLocaleString("nl-NL")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          <div className="rounded-xl border border-gray-200 bg-white p-5"><ReferralButton contact={project.contactName?{naam:project.contactName,email:project.contactEmail,telefoon:project.contactPhone}:undefined}/></div>
          {/* Hypotheekadviseur — bij TAXATIE of als er al een adviseur gekoppeld is */}
          {(project.type === "TAXATIE" || project.hypotheekAdviseur) && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-gray-900">Hypotheekadviseur</h3>
              {project.hypotheekAdviseur ? (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-900">{project.hypotheekAdviseur.naam}</p>
                    {project.hypotheekAdviseur.bedrijf && (
                      <p className="text-xs text-gray-500">{project.hypotheekAdviseur.bedrijf}</p>
                    )}
                  </div>
                  <button
                    onClick={() => handleAdviseurChange("")}
                    disabled={adviseurSaving}
                    className="text-xs text-red-500 hover:underline disabled:opacity-50"
                  >
                    Ontkoppelen
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <select
                      onChange={(e) => { if (e.target.value) handleAdviseurChange(e.target.value); }}
                      disabled={adviseurSaving}
                      defaultValue=""
                      className="w-full appearance-none rounded-lg border border-gray-300 px-3 py-2 pr-8 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
                    >
                      <option value="" disabled>— Selecteer hypotheekadviseur —</option>
                      {adviseurs.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.naam}{a.bedrijf ? ` (${a.bedrijf})` : ""}
                        </option>
                      ))}
                    </select>
                    <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  </div>
                  {adviseurs.length === 0 && (
                    <p className="text-xs text-gray-400">
                      Voeg eerst adviseurs toe via{" "}
                      <a href="/samenwerkingen" className="text-primary hover:underline">Samenwerkingen</a>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Geen dossierdata */}
          {!project.woningAdres && !project.kadGemeente && !project.vraagprijs && !project.courtagePercentage && !project.aanvaarding && !project.kostenPubliciteit && (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
              <DocumentTextIcon className="mx-auto mb-3 h-10 w-10 text-gray-300" />
              <p className="text-sm font-medium text-gray-600">Nog geen dossiergegevens</p>
              <p className="mt-1 text-sm text-gray-400">
                Voeg woning- en commerciële gegevens toe via{" "}
                <button onClick={openEdit} className="text-primary underline hover:no-underline">
                  Project bewerken
                </button>
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === "taxatieControle" && project.type === "TAXATIE" && (
        <TaxatieControlePanel projectId={project.id} />
      )}

      {/* ===== NOTITIE MODAL ===== */}
      {showNoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <ChatBubbleLeftEllipsisIcon className="h-5 w-5 text-primary" />
                <h2 className="text-lg font-semibold text-gray-900">Notities — {noteCallName}</h2>
              </div>
              <button onClick={() => setShowNoteModal(false)} className="rounded-full p-1 text-gray-400 hover:bg-gray-100">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="px-6 py-4">
              <form onSubmit={handleSaveNote} className="flex gap-2">
                <textarea
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Schrijf een notitie over dit gesprek..."
                  rows={3}
                  className="flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <button
                  type="submit"
                  disabled={noteSaving || !newNote.trim()}
                  className="self-end rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-dark disabled:opacity-50"
                >
                  {noteSaving ? "..." : "Opslaan"}
                </button>
              </form>
            </div>

            <div className="max-h-72 overflow-y-auto border-t border-gray-100 px-6 py-4">
              {notesLoading ? (
                <p className="text-center text-sm text-gray-400">Laden...</p>
              ) : notes.length === 0 ? (
                <p className="text-center text-sm text-gray-400">Nog geen notities voor dit gesprek</p>
              ) : (
                <ul className="space-y-3">
                  {notes.map((n) => (
                    <li key={n.id} className="rounded-lg bg-gray-50 px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <p className="flex-1 whitespace-pre-wrap text-gray-800">{n.note}</p>
                        <button
                          onClick={() => handleDeleteNote(n.id)}
                          className="mt-0.5 shrink-0 text-gray-300 transition-colors hover:text-red-500"
                          title="Verwijderen"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-gray-400">
                        {n.createdBy} · {new Date(n.createdAt).toLocaleString("nl-NL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end border-t border-gray-100 px-6 py-3">
              <button onClick={() => setShowNoteModal(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50">
                Sluiten
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== CONTACT DETAIL PANEL ===== */}
      {showContactPanel && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex-1 bg-black/40" onClick={() => setShowContactPanel(false)} />
          <div className="w-full max-w-md overflow-y-auto bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4">
              <div className="flex items-center gap-2">
                <UserCircleIcon className="h-5 w-5 text-primary" />
                <h2 className="text-lg font-semibold text-gray-900">Contact details</h2>
              </div>
              <button onClick={() => setShowContactPanel(false)} className="rounded-full p-1 text-gray-400 hover:bg-gray-100">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            {contactDetailLoading ? (
              <div className="flex items-center justify-center py-16">
                <p className="text-gray-400">Laden...</p>
              </div>
            ) : !contactDetail ? (
              <div className="flex items-center justify-center py-16">
                <p className="text-gray-400">Contact niet gevonden</p>
              </div>
            ) : (
              <div className="space-y-6 px-6 py-4">
                {/* Naam & punten */}
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900">
                      {[contactDetail.firstname, contactDetail.lastname].filter(Boolean).join(" ") || "Onbekend"}
                    </h3>
                    {contactDetail.company && (
                      <p className="text-sm text-gray-500">{contactDetail.company}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
                      {contactDetail.points} pts
                    </span>
                    <a
                      href={`${MAUTIC_URL}/s/contacts/view/${contactDetail.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
                      title="Openen in Mautic"
                    >
                      <ArrowTopRightOnSquareIcon className="h-4 w-4" />
                    </a>
                  </div>
                </div>

                {/* Tags */}
                {contactDetail.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {contactDetail.tags.map((tag) => (
                      <span key={tag} className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{tag}</span>
                    ))}
                  </div>
                )}

                {/* Contactgegevens */}
                <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <p className="text-xs font-medium uppercase tracking-wider text-gray-400">Contactgegevens</p>
                    {!editingContact ? (
                      <button
                        onClick={() => setEditingContact(true)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-100"
                      >
                        <PencilIcon className="h-3 w-3" />
                        Bewerken
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        {contactEditMessage && (
                          <span className={`text-xs ${contactEditMessage.includes("Fout") ? "text-red-500" : "text-green-600"}`}>
                            {contactEditMessage}
                          </span>
                        )}
                        <button onClick={() => { setEditingContact(false); setContactEditMessage(""); }} className="rounded-md px-2 py-1 text-xs text-gray-500 hover:bg-gray-100">
                          Annuleren
                        </button>
                        <button
                          onClick={handleSaveContactFields}
                          disabled={contactEditSaving}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-medium text-white hover:bg-primary-dark disabled:opacity-50"
                        >
                          <CheckIcon className="h-3 w-3" />
                          {contactEditSaving ? "..." : "Opslaan"}
                        </button>
                      </div>
                    )}
                  </div>

                  {(
                    [
                      { label: "Voornaam", field: "firstname" as const, type: "text" },
                      { label: "Achternaam", field: "lastname" as const, type: "text" },
                      { label: "Bedrijf", field: "company" as const, type: "text" },
                      { label: "E-mail", field: "email" as const, type: "email" },
                      { label: "Telefoon", field: "phone" as const, type: "tel" },
                      { label: "Mobiel", field: "mobile" as const, type: "tel" },
                      { label: "Website", field: "website" as const, type: "url" },
                      { label: "Adres", field: "address1" as const, type: "text" },
                      { label: "Postcode", field: "zipcode" as const, type: "text" },
                      { label: "Stad", field: "city" as const, type: "text" },
                      { label: "Land", field: "country" as const, type: "text" },
                    ] as { label: string; field: keyof typeof contactEditData; type: string }[]
                  ).map(({ label, field, type }) => {
                    const displayValue = (contactDetail as unknown as Record<string, string | null>)[field];
                    if (!editingContact && !displayValue) return null;
                    return (
                      <div key={field} className="grid grid-cols-3 items-center px-4 py-2 text-sm">
                        <span className="text-xs text-gray-500">{label}</span>
                        {editingContact ? (
                          <input
                            type={type}
                            value={contactEditData[field]}
                            onChange={(e) => setContactEditData((prev) => ({ ...prev, [field]: e.target.value }))}
                            className="col-span-2 rounded border border-gray-300 px-2 py-1 text-xs focus:border-primary focus:outline-none"
                            placeholder={label}
                          />
                        ) : (
                          <span className="col-span-2 break-all text-gray-900">
                            {field === "email" ? (
                              <a href={`mailto:${displayValue}`} className="text-primary hover:underline">{displayValue}</a>
                            ) : field === "website" ? (
                              <a href={displayValue!} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{displayValue}</a>
                            ) : displayValue}
                          </span>
                        )}
                      </div>
                    );
                  })}

                  <div className="grid grid-cols-3 px-4 py-2 text-sm">
                    <span className="text-xs text-gray-500">Toegevoegd</span>
                    <span className="col-span-2 text-gray-900">{formatDateFull(contactDetail.dateAdded)}</span>
                  </div>
                  {contactDetail.lastActive && (
                    <div className="grid grid-cols-3 px-4 py-2 text-sm">
                      <span className="text-xs text-gray-500">Laatste actie</span>
                      <span className="col-span-2 text-gray-900">{formatDateFull(contactDetail.lastActive)}</span>
                    </div>
                  )}
                </div>

                {/* Email activiteit */}
                <EmailActivitySection contactId={contactDetail.id} />

                <a
                  href={`${MAUTIC_URL}/s/contacts/view/${contactDetail.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                >
                  Volledig profiel in Mautic
                  <ArrowTopRightOnSquareIcon className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== EDIT PROJECT MODAL ===== */}
      {showEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4">
              <h2 className="text-lg font-semibold text-gray-900">Project bewerken</h2>
              <button onClick={() => setShowEdit(false)} className="rounded-full p-1 text-gray-400 hover:bg-gray-100">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEditSave} className="px-6 py-5 space-y-5">
              {/* Basis */}
              <div>
                <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Basis</p>
                <div className="mb-3">
                  <label className="mb-1 block text-sm font-medium text-gray-700">Projectnaam *</label>
                  <input type="text" required value={editData.name} onChange={(e) => setEditData((d) => ({ ...d, name: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                </div>
                <div className="mb-3">
                  <label className="mb-1 block text-sm font-medium text-gray-700">Omschrijving</label>
                  <textarea value={editData.description} onChange={(e) => setEditData((d) => ({ ...d, description: e.target.value }))} rows={2}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                </div>
                <div className="mb-3 grid gap-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Type</label>
                    <div className="flex gap-2">
                      {(["VERKOOP", "AANKOOP", "TAXATIE"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          disabled={project.projectStatus === "MONDELING_AKKOORD" && t !== project.type}
                          onClick={() => setEditData((d) => ({
                            ...d, type: t,
                            projectStatus: t !== "VERKOOP" && d.projectStatus === "MONDELING_AKKOORD" ? "" : d.projectStatus,
                          }))}
                          className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                            editData.type === t
                              ? PROJECT_TYPE_COLORS[t] + " ring-2 ring-offset-1 ring-primary/30"
                              : "border-gray-200 text-gray-600 hover:bg-gray-50"
                          }`}
                        >
                          {PROJECT_TYPE_LABELS[t]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Status</label>
                    <select required disabled={cancelled} value={editData.projectStatus} onChange={(e) => setEditData((d) => ({ ...d, projectStatus: e.target.value }))}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none">
                      {cancelled && <option value="GEANNULEERD">Geannuleerd</option>}
                      {!editData.projectStatus && <option value="">Kies een status</option>}
                      {(STATUS_FLOW[editData.type] || STATUS_FLOW.VERKOOP).map((s) => (
                        <option key={s} value={s} disabled={s === "MONDELING_AKKOORD" &&
                          project.projectStatus !== s && !canRecordVerbalAgreement(project.type, project.projectStatus)}>
                          {STATUS_LABELS[s] || s}
                        </option>
                      ))}
                    </select>
                    {editData.projectStatus === "MONDELING_AKKOORD" && (
                      <p className="mt-1 text-xs text-amber-900">Telt als verwachte verkoopopdracht. De opdracht is nog niet getekend.</p>
                    )}
                  </div>
                </div>
                {editData.type === "VERKOOP" && (
                  <div className="mb-3">
                    <label className="mb-1 block text-sm font-medium text-gray-700">Verkoopstart</label>
                    <div className="flex gap-2">
                      {(["DIRECT", "UITGESTELD", "SLAPEND"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setEditData((d) => ({ ...d, verkoopstart: v }))}
                          className={`flex-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            editData.verkoopstart === v
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-gray-200 text-gray-600 hover:bg-gray-50"
                          }`}
                        >
                          {VERKOOPSTART_LABELS[v]}
                        </button>
                      ))}
                    </div>
                    {(editData.verkoopstart === "UITGESTELD" || editData.verkoopstart === "SLAPEND") && (
                      <div className="mt-2 grid grid-cols-2 gap-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-gray-600">Beoogde startdatum</label>
                          <input type="date" value={editData.startdatum} onChange={(e) => setEditData((d) => ({ ...d, startdatum: e.target.value }))}
                            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-gray-600">Reden</label>
                          <input type="text" value={editData.startReden} onChange={(e) => setEditData((d) => ({ ...d, startReden: e.target.value }))}
                            placeholder="Bijv. verbouwing lopend"
                            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="mb-3">
                  <label className="mb-1 block text-sm font-medium text-gray-700">Realworks ID</label>
                  <input type="text" value={editData.realworksId} onChange={(e) => setEditData((d) => ({ ...d, realworksId: e.target.value }))}
                    placeholder="bijv. 123456"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono focus:border-primary focus:outline-none" />
                  <p className="mt-1 text-xs text-gray-400">Koppelt dit project aan de woning op de website via het Realworks ID</p>
                </div>
              </div>

              {/* Woning */}
              <div className="border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowEditWoning((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium uppercase tracking-wider text-gray-400 hover:text-gray-600"
                >
                  <span>Woninggegevens</span>
                  <ChevronDownIcon className={`h-4 w-4 transition-transform ${showEditWoning ? "rotate-180" : ""}`} />
                </button>
                {showEditWoning && (
                  <div className="mt-3 space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2">
                        <label className="mb-1 block text-sm font-medium text-gray-700">Adres</label>
                        <input type="text" value={editData.woningAdres} onChange={(e) => setEditData((d) => ({ ...d, woningAdres: e.target.value }))}
                          placeholder="Straat + huisnummer"
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Postcode</label>
                        <input type="text" value={editData.woningPostcode} onChange={(e) => setEditData((d) => ({ ...d, woningPostcode: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Plaats</label>
                        <input type="text" value={editData.woningPlaats} onChange={(e) => setEditData((d) => ({ ...d, woningPlaats: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Oppervlakte</label>
                        <input type="text" value={editData.woningOppervlakte} onChange={(e) => setEditData((d) => ({ ...d, woningOppervlakte: e.target.value }))}
                          placeholder="bijv. 120 m²"
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-3">
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Kad. gemeente</label>
                        <input type="text" value={editData.kadGemeente} onChange={(e) => setEditData((d) => ({ ...d, kadGemeente: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Sectie</label>
                        <input type="text" value={editData.kadSectie} onChange={(e) => setEditData((d) => ({ ...d, kadSectie: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Perceelnr.</label>
                        <input type="text" value={editData.kadNummer} onChange={(e) => setEditData((d) => ({ ...d, kadNummer: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Perceelgrootte</label>
                        <input type="text" value={editData.kadGrootte} onChange={(e) => setEditData((d) => ({ ...d, kadGrootte: e.target.value }))}
                          placeholder="bijv. 124"
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Commercieel & Kosten */}
              <div className="border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowEditCommercieel((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium uppercase tracking-wider text-gray-400 hover:text-gray-600"
                >
                  <span>Commercieel & Kosten</span>
                  <ChevronDownIcon className={`h-4 w-4 transition-transform ${showEditCommercieel ? "rotate-180" : ""}`} />
                </button>
                {showEditCommercieel && (
                  <div className="mt-3 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">
                          {editData.type === "AANKOOP" ? "Aankoopbudget (€)" : editData.type === "TAXATIE" ? "Taxatiewaarde (€)" : "Vraagprijs (€)"}
                        </label>
                        <input type="number" value={editData.vraagprijs} onChange={(e) => setEditData((d) => ({ ...d, vraagprijs: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Courtage (%)</label>
                        <input type="text" value={editData.courtagePercentage} onChange={(e) => setEditData((d) => ({ ...d, courtagePercentage: e.target.value }))}
                          placeholder="bijv. 1.2"
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                      </div>
                    </div>
                    {editData.type === "VERKOOP" && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Verkoopmethode</label>
                        <select value={editData.verkoopmethode} onChange={(e) => setEditData((d) => ({ ...d, verkoopmethode: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none">
                          <option value="">Geen keuze</option>
                          {Object.entries(VERKOOPMETHODE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-sm font-medium text-gray-700">Aanvaarding</label>
                      <input type="text" value={editData.aanvaarding} onChange={(e) => setEditData((d) => ({ ...d, aanvaarding: e.target.value }))}
                        placeholder="bijv. in overleg"
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-gray-700">Aanvullende afspraken</label>
                      <textarea value={editData.bijzondereAfspraken} onChange={(e) => setEditData((d) => ({ ...d, bijzondereAfspraken: e.target.value }))} rows={2}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                    </div>
                    {editData.type !== "AANKOOP" && (
                      <div>
                        <p className="mb-2 text-xs font-medium text-gray-500">Kosten (€)</p>
                        <div className="grid grid-cols-3 gap-3">
                          {[
                            ...(!project.promotion ? [{ label: "Publiciteit", key: "kostenPubliciteit" as const }] : []),
                            { label: "Energielabel", key: "kostenEnergielabel" as const },
                            { label: "Juridisch", key: "kostenJuridisch" as const },
                            { label: "Bouwkundig", key: "kostenBouwkundig" as const },
                            { label: "Intrekking", key: "kostenIntrekking" as const },
                            { label: "Bedenktijd", key: "kostenBedenktijd" as const },
                          ].map(({ label, key }) => (
                            <div key={key}>
                              <label className="mb-1 block text-xs font-medium text-gray-600">{label}</label>
                              <input type="number" value={editData[key]} onChange={(e) => setEditData((d) => ({ ...d, [key]: e.target.value }))}
                                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {editData.type === "AANKOOP" && (
                      <div>
                        <p className="mb-2 text-xs font-medium text-gray-500">Aankooptarieven (€) — leeg = standaardtarief</p>
                        <div className="grid grid-cols-3 gap-3">
                          {[
                            { label: "Vast tarief", key: "aankoopTariefVast" as const, placeholder: "3000" },
                            { label: "Toeslag extra woning", key: "aankoopToeslagExtraWoning" as const, placeholder: "100" },
                            { label: "Max. woningen", key: "aankoopMaxWoningen" as const, placeholder: "5" },
                            { label: "Intrekking", key: "kostenIntrekking" as const, placeholder: "750" },
                            { label: "Bedenktijd", key: "kostenBedenktijd" as const, placeholder: "500" },
                            { label: "Niet doorzetten", key: "aankoopKostenNietDoorzetten" as const, placeholder: "500" },
                          ].map(({ label, key, placeholder }) => (
                            <div key={key}>
                              <label className="mb-1 block text-xs font-medium text-gray-600">{label}</label>
                              <input type="number" value={editData[key]} placeholder={placeholder} onChange={(e) => setEditData((d) => ({ ...d, [key]: e.target.value }))}
                                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                            </div>
                          ))}
                        </div>
                        <div className="mt-3">
                          <label className="mb-1 block text-xs font-medium text-gray-600">Werkgebied (leeg = standaardtekst)</label>
                          <textarea value={editData.aankoopWerkgebied} rows={2}
                            placeholder={AANKOOP_WERKGEBIED_DEFAULT}
                            onChange={(e) => setEditData((d) => ({ ...d, aankoopWerkgebied: e.target.value }))}
                            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Contactgegevens */}
              <div className="border-t border-gray-100 pt-4">
                <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Contactgegevens (legacy)</p>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Naam</label>
                    <input type="text" value={editData.contactName} onChange={(e) => setEditData((d) => ({ ...d, contactName: e.target.value }))}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Telefoon</label>
                    <input type="tel" value={editData.contactPhone} onChange={(e) => setEditData((d) => ({ ...d, contactPhone: e.target.value }))}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">E-mail</label>
                    <input type="email" value={editData.contactEmail} onChange={(e) => setEditData((d) => ({ ...d, contactEmail: e.target.value }))}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                  </div>
                </div>
              </div>

              <div className="sticky bottom-0 flex justify-end gap-3 border-t border-gray-100 bg-white pt-4">
                {editError && <p role="alert" className="mr-auto text-sm text-red-700">{editError} {existingProject && <Link className="underline" target="_blank" rel="noopener" href={"/projecten/"+encodeURIComponent(existingProject)}>Dossier openen ↗</Link>}</p>}
                <button type="button" onClick={() => setShowEdit(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50">
                  Annuleren
                </button>
                <button type="submit" disabled={editSaving} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-dark disabled:opacity-50">
                  {editSaving ? "Opslaan..." : "Opslaan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===== NIEUWE TAAK MODAL ===== */}
      {showNewTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Nieuwe taak voor {project.name}</h2>
              <button onClick={() => setShowNewTask(false)} className="rounded-full p-1 text-gray-400 hover:bg-gray-100">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTask}>
              <div className="mb-3">
                <label className="mb-1 block text-sm font-medium text-gray-700">Titel *</label>
                <input type="text" required value={newTask.title} onChange={(e) => setNewTask((t) => ({ ...t, title: e.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder="Wat moet er gedaan worden?" />
              </div>
              <div className="mb-3">
                <label className="mb-1 block text-sm font-medium text-gray-700">Omschrijving</label>
                <textarea value={newTask.description} onChange={(e) => setNewTask((t) => ({ ...t, description: e.target.value }))} rows={2}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
              </div>
              <div className="mb-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Toewijzen aan *</label>
                  <select required value={newTask.assigneeId} onChange={(e) => setNewTask((t) => ({ ...t, assigneeId: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none">
                    <option value="">Selecteer...</option>
                    {users.map((user) => (
                      <option key={user.id} value={user.id}>{user.name} ({user.role})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Prioriteit</label>
                  <select value={newTask.priority} onChange={(e) => setNewTask((t) => ({ ...t, priority: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none">
                    <option value="laag">Laag</option>
                    <option value="normaal">Normaal</option>
                    <option value="hoog">Hoog</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>
              <div className="mb-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Categorie</label>
                  <select value={newTask.category} onChange={(e) => setNewTask((t) => ({ ...t, category: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none">
                    <option value="">Geen</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Deadline</label>
                  <input type="date" value={newTask.dueDate} onChange={(e) => setNewTask((t) => ({ ...t, dueDate: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none" />
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3">
                <button type="button" onClick={() => setShowNewTask(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50">
                  Annuleren
                </button>
                <button type="submit" disabled={taskSaving} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-dark disabled:opacity-50">
                  {taskSaving ? "Opslaan..." : "Taak aanmaken"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Samenvoegen modal */}
      {showMerge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">
                Project samenvoegen
              </h2>
              <button
                onClick={() => setShowMerge(false)}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
              <p className="font-medium">
                Dit project ({project.name}) wordt samengevoegd met een ander
                project.
              </p>
              <p className="mt-1">
                Alle taken, gesprekken en contacten worden verplaatst naar het
                doelproject. Dit project wordt daarna verwijderd.
              </p>
            </div>

            {/* Stap 1: Zoek doelproject */}
            {!mergePreview && !mergePreviewLoading && (
              <>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Zoek het doelproject
                </label>
                <input
                  type="text"
                  value={mergeSearch}
                  onChange={(e) => handleMergeSearch(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder="Zoek op naam of adres..."
                  autoFocus
                />

                {mergeSearchLoading && (
                  <p className="mt-2 text-xs text-gray-400">Zoeken...</p>
                )}

                {mergeSearchResults.length > 0 && (
                  <div className="mt-2 max-h-60 space-y-1 overflow-y-auto">
                    {mergeSearchResults.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => handleMergeSelect(p.id)}
                        className="w-full rounded-lg border border-gray-200 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-gray-900">
                            {p.name}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              STATUS_COLORS[p.status] || "bg-gray-100 text-gray-600 border-gray-200"
                            }`}
                          >
                            {STATUS_LABELS[p.status] || p.status}
                          </span>
                        </div>
                        {p.address && (
                          <p className="mt-0.5 text-xs text-gray-500">
                            {p.address}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-gray-400">
                          {p._count.tasks} taken, {p._count.calls} gesprekken
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Loading preview */}
            {mergePreviewLoading && (
              <p className="mt-4 text-center text-sm text-gray-400">
                Preview laden...
              </p>
            )}

            {/* Stap 2: Preview */}
            {mergePreview && (
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sm">
                  <div className="flex-1 rounded-lg bg-red-50 p-3 text-center">
                    <p className="text-xs text-gray-500">Wordt verwijderd</p>
                    <p className="font-semibold text-red-700">
                      {mergePreview.source.name}
                    </p>
                  </div>
                  <span className="text-gray-400">&rarr;</span>
                  <div className="flex-1 rounded-lg bg-green-50 p-3 text-center">
                    <p className="text-xs text-gray-500">Blijft behouden</p>
                    <p className="font-semibold text-green-700">
                      {mergePreview.target.name}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-gray-200 p-3 text-sm">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">
                    Wat wordt overgeheveld
                  </p>
                  <ul className="space-y-1 text-gray-700">
                    <li className="flex justify-between">
                      <span>Taken</span>
                      <span className="font-medium">
                        {mergePreview.tasksToTransfer}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Gesprekken</span>
                      <span className="font-medium">
                        {mergePreview.callsToTransfer}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span>Contacten</span>
                      <span className="font-medium">
                        {mergePreview.contactsToTransfer}
                        {mergePreview.contactsAlreadyLinked > 0 && (
                          <span className="ml-1 text-xs text-gray-400">
                            ({mergePreview.contactsAlreadyLinked} al gekoppeld)
                          </span>
                        )}
                      </span>
                    </li>
                    {mergePreview.metadataFieldsToFill.length > 0 && (
                      <li className="flex justify-between">
                        <span>Metadata velden</span>
                        <span className="text-xs font-medium">
                          {mergePreview.metadataFieldsToFill.join(", ")}
                        </span>
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            )}

            {mergeError && (
              <p className="mt-2 text-sm text-red-600">{mergeError}</p>
            )}

            <div className="mt-6 flex justify-end gap-3">
              {mergePreview ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMergePreview(null);
                      setMergeTargetId(null);
                    }}
                    className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    Terug
                  </button>
                  <button
                    onClick={handleMergeConfirm}
                    disabled={merging}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                  >
                    {merging ? "Samenvoegen..." : "Definitief samenvoegen"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowMerge(false)}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                >
                  Annuleren
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
