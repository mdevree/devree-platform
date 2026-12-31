// Local work categories never become customer projects or CRM relations.
export const internal = [
  ["kantoor", "Algemeen kantoorwerk", "Administratie"],
  ["leiding", "Ondernemerschap en personeel", "Overleg"],
  ["marketing", "Marketing en sociale media", "Marketing"],
  ["youtube", "YouTube en video", "Marketing"],
  ["website", "Website en SEO", "Marketing"],
  ["platform", "Kantoor en automatisering", "Ontwikkeling"],
  ["administratie", "Financiële administratie", "Administratie"],
].map(([key, name, work]) => ({
  id: "dv-intern-" + key,
  name,
  work,
  internal: true,
}));
export function internalProject(id: string) {
  return internal.find((p) => p.id === id);
}
