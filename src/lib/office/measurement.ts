import { prisma } from "../prisma";
import { localStamp } from "./time";
import { DAY } from "./moveRules";

type Result = {
  caseId: string;
  action: string;
  createdAt: Date;
  advice: string | null;
  outcome: string | null;
};
export function aggregate(rows: Result[], now: Date) {
  const active = new Map<string, Result>(),
    series: Result[] = [];
  for (const row of rows) {
    const prev = active.get(row.caseId);
    if (row.action === "resultaat") {
      if (
        prev &&
        +row.createdAt >= +prev.createdAt &&
        +row.createdAt - Number(prev.createdAt) <= 7 * DAY
      )
        prev.outcome = row.outcome;
      continue;
    }
    const current = { ...row };
    series.push(current);
    active.set(row.caseId, current);
  }
  const groups = new Map<
    string,
    {
      name: string;
      total: number;
      known: number;
      appointments: number;
      helped: number;
      adviceMatched: number;
    }
  >();
  let recent = 0;
  for (const r of series) {
    if (+now - Number(r.createdAt) < 7 * DAY) {
      recent++;
      continue;
    }
    const manual = r.action.startsWith("Handmatig ");
    const channel = manual
      ? r.action.slice(10)
      : r.action === "verzonden"
        ? "E-mail"
        : "WhatsApp";
    const h = Number(localStamp(r.createdAt).slice(11, 13));
    const part =
      h < 6 ? "nacht" : h < 12 ? "ochtend" : h < 18 ? "middag" : "avond";
    const name = channel + " · " + (manual ? "handmatig geregistreerd" : part);
    const g = groups.get(name) || {
      name,
      total: 0,
      known: 0,
      appointments: 0,
      helped: 0,
      adviceMatched: 0,
    };
    g.total++;
    if (r.outcome) g.known++;
    if (r.outcome === "Afspraak") g.appointments++;
    if (r.outcome === "Geholpen") g.helped++;
    if (channel === r.advice) g.adviceMatched++;
    groups.set(name, g);
  }
  return { recent, groups: [...groups.values()] };
}
export async function measurements() {
  const now = new Date();
  const rows = await prisma.$queryRaw<Result[]>`
 SELECT caseId,action,createdAt,JSON_VALUE(snapshot,'$.channelAdvice') AS advice,
 JSON_VALUE(snapshot,'$.outcome') AS outcome
 FROM move_changes WHERE action IN ('verzonden','WhatsApp verzonden','Handmatig Bellen','Handmatig E-mail','Handmatig WhatsApp','resultaat')
 AND createdAt>=${new Date(+now - 90 * DAY)} ORDER BY caseId,version`;
  return aggregate(rows, now);
}
