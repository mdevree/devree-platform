import type { Task } from "@prisma/client";
import type { TaxatieMailPayload } from "./taxatieMail";

export const outcomes = {
  accept: "nwwi.accepted",
  submit: "nwwi.submitted",
  validate: "nwwi.validated",
  document: "archive.document_verified",
  schedule: "agenda.scheduled",
  confirm: "agenda.confirmed",
  callback: "pbx.resolved",
  reply: "mail.answered",
  proposal: "proposal.sent",
  signature: "documenso.fully_signed",
  invoice: "invoice.sent",
  payment: "invoice.paid",
  publication: "listing.published",
  archive: "archive.reviewed",
} as const;
export type Kind = keyof typeof outcomes;
export type Finding = {
  key: string;
  text: string;
  at: Date;
  group: "controle" | "mail" | "urgent" | "automatisch";
  next?: string;
};
export function classifyTask(title: string): Kind | null {
  if (/^Controleer taxatiemail:/i.test(title)) return "archive";
  if (/^Taxatie acceptatie:/i.test(title)) return "accept";
  if (/bezicht.*(plannen|inplannen)|^plan .*bezicht/i.test(title))
    return "schedule";
  if (/bevestig.*bezicht|bezicht.*bevestig/i.test(title)) return "confirm";
  if (/terugbel|bel .*terug/i.test(title)) return "callback";
  if (/mail.*(beantwoord|reageer)|beantwoord.*mail/i.test(title))
    return "reply";
  if (/betaling.*control|controleer.*betaling/i.test(title)) return "payment";
  if (/factuur.*(verstuur|verzend)|verstuur.*factuur/i.test(title))
    return "invoice";
  if (/voorstel.*(verstuur|verzend)|verstuur.*voorstel/i.test(title))
    return "proposal";
  if (/onderteken/i.test(title)) return "signature";
  if (/validatie/i.test(title)) return "validate";
  if (/rapport.*indien/i.test(title)) return "submit";
  if (/publiceer|publicatie|publiceren/i.test(title)) return "publication";
  if (/opvragen|vraag .* op/i.test(title)) return "document";
  return null;
}
export function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/&nbsp;|&#160;|<[^>]*>/gi, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}
export function acceptedAddress(
  mail: TaxatieMailPayload,
  address: string | null,
  postcode: string | null,
) {
  const street = normalize((address || "").split(",")[0]);
  const zip = normalize(postcode || "");
  if (!street || !/\d/.test(street) || !/^\d{4}[a-z]{2}$/.test(zip))
    return false;
  if (
    !/(?:^|<)[^<>@\s]+@(?:mailing\.)?nwwi\.nl>?$/i.test(
      mail.from?.trim() || "",
    ) ||
    !/^Opdrachtbevestiging\b/i.test(mail.subject || "")
  )
    return false;
  const content = normalize(
    [mail.bodyText, mail.textPlain, mail.textHtml].join(" "),
  );
  return (
    normalize(mail.subject || "").includes(street) &&
    content.includes(
      "uheeftdeopdrachtvoorhetvolgendeobjectgeaccepteerd" + street + zip,
    )
  );
}
export function mailGroup(subject: string) {
  return /termijn|correctie|aanvull|verbeter|afgewezen|spoed|verzoek tot acceptatie|herinnering|validatie|klacht|uiterlijk/i.test(
    subject,
  )
    ? "urgent"
    : "mail";
}
export function canApply(
  task: Pick<
    Task,
    "manualAt" | "createdAt" | "timerStartedAt" | "status" | "evidenceKey"
  >,
  f: Finding,
  now: Date,
) {
  return (
    !!f.next &&
    f.group === "automatisch" &&
    !task.timerStartedAt &&
    ["open", "bezig", "wacht_op_klant"].includes(task.status) &&
    f.next !== task.status &&
    f.at >= task.createdAt &&
    f.at <= now &&
    (!task.manualAt || (f.at > task.manualAt && f.key !== task.evidenceKey))
  );
}
export function externalProof(
  task: Pick<Task, "taskKind" | "subjectId" | "projectId" | "contactId">,
  event: {
    type: string;
    subjectId: string;
    projectId?: string;
    contactId?: number;
    sourceId: string;
    occurredAt: string;
  },
): Finding | null {
  const kind = task.taskKind as Kind;
  if (
    !kind ||
    !Object.hasOwn(outcomes, kind) ||
    !task.subjectId ||
    task.subjectId !== event.subjectId ||
    (!task.contactId && !task.projectId) ||
    (task.projectId && task.projectId !== event.projectId) ||
    (task.contactId && task.contactId !== event.contactId) ||
    typeof event.occurredAt !== "string" ||
    typeof event.sourceId !== "string" ||
    !event.sourceId ||
    event.sourceId.length > 130
  )
    return null;
  const at = new Date(event.occurredAt);
  if (!Number.isFinite(+at)) return null;
  const next =
    outcomes[kind] === event.type
      ? "afgerond"
      : event.type === kind + ".waiting_customer"
        ? "wacht_op_klant"
        : event.type === kind + ".started"
          ? "bezig"
          : null;
  if (!next) return null;
  return {
    key: event.type + ":" + event.sourceId,
    at,
    group: "automatisch",
    next,
    text: "Bevestigd door de gekoppelde bron (" + event.type + ").",
  };
}

// Alleen herkenbare systeemberichten zonder dossier. Geen algemene regels op trefwoord.
export function isRoutineNotice(a: {
  matchStatus: string;
  archiveStatus: string;
  projectId: string | null;
  error: string | null;
  subject: string | null;
  fromEmail: string | null;
}) {
  if (
    a.matchStatus !== "unmatched" ||
    a.archiveStatus !== "review_needed" ||
    a.projectId ||
    a.error
  )
    return false;
  const from = a.fromEmail
    ?.trim()
    .toLowerCase()
    .replace(/^[^<>]*<([^<>]+)>$/, "$1");
  const subject = a.subject?.trim();
  switch (from) {
    case "support@brainbay.nl":
      return subject === "Je verificatiecode voor NVM";
    case "noreply@mailing.nwwi.nl":
      return subject === "Inlogverificatiecode";
    case "noreply@nwwi.nl":
      return (
        subject === "Validatie Update" ||
        subject === "Validatie Update Special Edition"
      );
    case "position-tracking@semrush.com":
      return /^Position Tracking Update( - Your rankings (increased|declined))? [(]devreemakelaardij[.]nl[)]$/.test(
        subject || "",
      );
    default:
      return false;
  }
}
