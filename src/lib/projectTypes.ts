// Centrale constanten voor projecttypen en statusflows
// Gebruik deze constanten in zowel API als UI voor consistentie

export const PROJECT_TYPE_LABELS: Record<string, string> = {
  VERKOOP: "Verkoop",
  AANKOOP: "Aankoop",
  TAXATIE: "Taxatie",
};

export const PROJECT_TYPE_COLORS: Record<string, string> = {
  VERKOOP: "bg-blue-100 text-blue-700 border-blue-200",
  AANKOOP: "bg-green-100 text-green-700 border-green-200",
  TAXATIE: "bg-purple-100 text-purple-700 border-purple-200",
};

export const PROJECT_TYPE_DOT_COLORS: Record<string, string> = {
  VERKOOP: "bg-blue-500",
  AANKOOP: "bg-green-500",
  TAXATIE: "bg-purple-500",
};

// De volgorde in de keuzelijst en pipeline bewijst geen doorlopen stappen.
const VERKOOPFASEN = ["ONDER_BOD", "KOOPAKTE", "VERKOCHT_OV", "VERKOCHT"];

// Statusflows per projecttype (in volgorde)
export const STATUS_FLOW: Record<string, string[]> = {
  VERKOOP: [
    "LEAD",
    "GESPREK_GEPLAND",
    "OFFERTE_VERSTUURD",
    "MONDELING_AKKOORD",
    "OTD_VERSTUURD",
    "OTD_ONDERTEKEND",
    "ACTIEF",
    ...VERKOOPFASEN,
    "GEPASSEERD",
    "AFGEROND",
  ],
  AANKOOP: [
    "LEAD",
    "GESPREK_GEPLAND",
    "OTD_VERSTUURD",
    "OTD_ONDERTEKEND",
    "ACTIEF",
    "KOOPAKTE",
    "GEPASSEERD",
    "AFGEROND",
  ],
  TAXATIE: [
    "LEAD",
    "OTD_VERSTUURD",
    "OTD_ONDERTEKEND",
    "ACTIEF",
    "RAPPORT_CONCEPT",
    "AFGEROND",
  ],
};

// Mondeling akkoord is een losse registratie. Het is geen verplichte stap
// en zegt niets over het daadwerkelijk doorlopen van eerdere stappen.
export function projectProgressStages(type: string, currentStatus: string) {
  if (currentStatus === "MONDELING_AKKOORD") return [];
  const flow = STATUS_FLOW[type] || STATUS_FLOW.VERKOOP;
  if (type !== "VERKOOP") return flow;
  // De detailpagina vinkt alles vóór de huidige fase af. Toon bij een
  // verkoopmutatie daarom geen eerdere fasen zonder eigen registratie.
  if (VERKOOPFASEN.includes(currentStatus)) return [currentStatus, "GEPASSEERD", "AFGEROND"];
  return flow.filter((s) =>
    s !== "MONDELING_AKKOORD" && !VERKOOPFASEN.includes(s) &&
    (s !== "OTD_VERSTUURD" || currentStatus === s)
  );
}

export function canRecordVerbalAgreement(type: string, status: string | null) {
  return type === "VERKOOP" && (status === null || ["LEAD", "GESPREK_GEPLAND", "OFFERTE_VERSTUURD"].includes(status));
}

export const STATUS_LABELS: Record<string, string> = {
  LEAD: "Lead",
  GESPREK_GEPLAND: "Gesprek gepland",
  OFFERTE_VERSTUURD: "Offerte verstuurd",
  MONDELING_AKKOORD: "Mondeling akkoord – wacht op klant",
  OTD_VERSTUURD: "OTD verstuurd",
  OTD_ONDERTEKEND: "Opdracht getekend",
  ACTIEF: "Actief",
  LIVE_FUNDA: "Live op Funda",
  ONDER_BOD: "Onder bod",
  KOOPAKTE: "Koopakte",
  VERKOCHT_OV: "Verkocht onder voorbehoud",
  VERKOCHT: "Verkocht",
  GEPASSEERD: "Gepasseerd",
  AFGEROND: "Afgerond",
  GEANNULEERD: "Geannuleerd",
  RAPPORT_CONCEPT: "Rapport concept",
};

export const STATUS_COLORS: Record<string, string> = {
  LEAD: "bg-gray-100 text-gray-600",
  GESPREK_GEPLAND: "bg-yellow-100 text-yellow-700",
  OFFERTE_VERSTUURD: "bg-orange-100 text-orange-700",
  MONDELING_AKKOORD: "bg-amber-100 text-amber-900",
  OTD_VERSTUURD: "bg-blue-100 text-blue-700",
  OTD_ONDERTEKEND: "bg-blue-200 text-blue-800",
  ACTIEF: "bg-indigo-100 text-indigo-700",
  LIVE_FUNDA: "bg-violet-100 text-violet-700",
  ONDER_BOD: "bg-amber-100 text-amber-700",
  KOOPAKTE: "bg-lime-100 text-lime-700",
  VERKOCHT_OV: "bg-purple-100 text-purple-800",
  VERKOCHT: "bg-green-100 text-green-800",
  GEPASSEERD: "bg-green-200 text-green-800",
  AFGEROND: "bg-green-100 text-green-700",
  GEANNULEERD: "bg-red-100 text-red-600",
  RAPPORT_CONCEPT: "bg-teal-100 text-teal-700",
};

// OTD-gerelateerde statussen (voor badges in pipeline)
export const OTD_STATUSES = [
  "OTD_VERSTUURD",
  "OTD_ONDERTEKEND",
];

// Actieve statussen (filter "Actief")
export const ACTIVE_STATUSES = [
  "GESPREK_GEPLAND",
  "OFFERTE_VERSTUURD",
  "MONDELING_AKKOORD",
  "OTD_VERSTUURD",
  "OTD_ONDERTEKEND",
  "ACTIEF",
  ...VERKOOPFASEN,
  "GEPASSEERD",
  "RAPPORT_CONCEPT",
];

// Afgeronde statussen
export const TERMINAL_STATUSES = ["AFGEROND", "GEANNULEERD"];

export const VERKOOPMETHODE_LABELS: Record<string, string> = {
  INSCHRIJVING_MET_BIEDTERMIJN: "Inschrijving met biedtermijn",
  GESLOTEN_INSCHRIJVING_MET_BIEDTERMIJN: "Gesloten inschrijving met biedtermijn",
  OPEN_VEILING_MET_BIEDTERMIJN: "Open veiling met biedtermijn",
  BIEDEN_ZONDER_BIEDTERMIJN: "Bieden zonder biedtermijn",
};

export const VERKOOPSTART_LABELS: Record<string, string> = {
  DIRECT: "Direct na ondertekening",
  UITGESTELD: "Uitgesteld (startdatum)",
  SLAPEND: "Slapende opdracht",
};

// Pipeline kolommen per type — labels komen uit STATUS_LABELS
export const PIPELINE_STAGES_VERKOOP = STATUS_FLOW.VERKOOP.filter(
  (status) => !TERMINAL_STATUSES.includes(status)
);

// Per-type label overrides voor statussen die per type anders heten
export const STATUS_LABELS_BY_TYPE: Record<string, Record<string, string>> = {
  VERKOOP: {
    OTD_ONDERTEKEND: "Pre-verkoop",
  },
  AANKOOP: {
    OTD_ONDERTEKEND: "Opdracht getekend",
  },
  TAXATIE: {
    OTD_ONDERTEKEND: "Opdracht getekend",
  },
};

// Helper: geeft het juiste label terug voor een status binnen een projecttype
export function getStatusLabel(status: string, type?: string): string {
  if (type && STATUS_LABELS_BY_TYPE[type]?.[status]) {
    return STATUS_LABELS_BY_TYPE[type][status];
  }
  return STATUS_LABELS[status] || status;
}

export const PIPELINE_STAGES_AANKOOP: string[] = [
  "LEAD",
  "GESPREK_GEPLAND",
  "OTD_VERSTUURD",
  "OTD_ONDERTEKEND",
  "ACTIEF",
  "KOOPAKTE",
  "GEPASSEERD",
];

export const PIPELINE_STAGES_TAXATIE: string[] = [
  "LEAD",
  "OTD_VERSTUURD",
  "OTD_ONDERTEKEND",
  "ACTIEF",
  "RAPPORT_CONCEPT",
  "AFGEROND",
];
