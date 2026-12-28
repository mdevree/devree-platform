export const fases = [
  "Nieuw",
  "Video-idee",
  "Gecontroleerd",
  "Gefilmd",
  "Terzijde",
] as const;
export type Fase = (typeof fases)[number];
export const klassen = ["Verhaal", "Verkennen", "Achtergrond"] as const;
export type Verhaal = {
  klasse: string;
  toelichting: boolean;
  methode: string;
  beoordeeld: string;
  soort: string;
  vraag: string;
  aanleiding: string;
  controle: string;
  bron: string;
  eerdereBron?: string;
};
export function volgorde(a: Tip, b: Tip) {
  const rang = (t: Tip) => {
    const index = klassen.findIndex((k) => k === t.verhaal?.klasse);
    return index < 0 ? klassen.length : index;
  };
  return (
    rang(a) - rang(b) ||
    (b.verhaal?.beoordeeld ?? "").localeCompare(a.verhaal?.beoordeeld ?? "")
  );
}
export type Tip = {
  verhaal?: Verhaal | null;
  id: string;
  titel: string;
  plaats: string;
  wijk: string;
  buurt: string;
  thema: string;
  details: string;
  lat: number;
  lon: number;
  gezien: string;
  eerste: string;
  fase: Fase;
  notitie: string;
};
export type Stand = {
  status: string;
  start: string;
  uniek: number;
  buiten: number;
  onleesbaar?: number;
  plaatsen: Record<
    string,
    { totaal: number; gelezen: number; fout: number; metTips: number }
  >;
};
export type Overzicht = {
  tips: Tip[];
  stand: Stand | null;
  bijgewerkt: string | null;
};
export function normaliseer(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}
export function past(
  t: Tip,
  zoek: string,
  plaats: string,
  wijk: string,
  thema: string,
  fase: string,
) {
  if (
    (plaats && t.plaats !== plaats) ||
    (wijk && t.wijk !== wijk) ||
    (thema && t.thema !== thema) ||
    (fase ? t.fase !== fase : t.fase === "Terzijde")
  )
    return false;
  const tekst = normaliseer(
    [
      t.titel,
      t.plaats,
      t.wijk,
      t.buurt,
      t.thema,
      t.details,
      t.notitie,
      t.verhaal?.soort,
      t.verhaal?.vraag,
      t.verhaal?.aanleiding,
      t.verhaal?.controle,
    ].join(" "),
  );
  return normaliseer(zoek)
    .split(/\s+/)
    .every((w) => tekst.includes(w));
}
export function invoer(x: unknown) {
  if (!x || typeof x !== "object") return null;
  const { id, fase, notitie } = x as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{64}$/.test(id) ||
    !fases.some((f) => f === fase) ||
    typeof notitie !== "string" ||
    notitie.length > 800 ||
    /bezichtigings-dossier|verkoop-dossier/i.test(notitie) ||
    notitie.includes(String.fromCharCode(0))
  )
    return null;
  return { id, fase: fase as Fase, notitie: notitie.trim() };
}

export function bijzonder(t: Tip) {
  return /\bbevers?\b|ijsvogel|zeehond|vossen|ree genoemd|vleermuis|ooievaar|uil genoemd|vogelkijk|sterrenwacht|bunker|vesting|overtocht|pluktuin|zonsondergang|zonsopkomst|molen|historie|rommelmarkt|kabelbaan|barbecue|schaatsen|buurtfeest|uitkijktoren|festival/i.test(
    t.titel + " " + t.details,
  );
}
