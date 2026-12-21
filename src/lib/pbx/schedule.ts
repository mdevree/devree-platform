import { prisma } from "@/lib/prisma";
import { amsterdamTime, currentConfig, localParts, type PbxConfig } from "./core";
import { MELVIN_EMPLOYEE, receptionPlan } from "./availability";

export async function schedule(input: PbxConfig, now = new Date()) {
  const config = currentConfig(input, now);
  if (!config.soloDate) return { ...receptionPlan(config, [], now), latestUpdate: null };
  const day = localParts(now).day;
  const from = +amsterdamTime(day,0);
  const until = +amsterdamTime(day,1440);
  try {
    const rows = await prisma.agendaAfspraak.findMany({
      where: {
        employeeEmployeeid: MELVIN_EMPLOYEE,
        agbegin: {lt: new Date(until)},
        OR: [{agend: {gt: new Date(from)}}, {agend:null, agbegin:{gte:new Date(from)}}],
      },
      select:{employeeEmployeeid:true, agbegin:true, agend:true, agtype:true, agstatus:true, aginactive:true, updatedAt:true},
    });
    const latestUpdate = rows.reduce((last,r) => Math.max(last, +r.updatedAt),0) || null;
    return { ...receptionPlan(config,rows,now), latestUpdate };
  } catch {
    return { ...receptionPlan(config,null,now), latestUpdate:null };
  }
}
