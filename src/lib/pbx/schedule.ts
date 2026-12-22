import { prisma } from "@/lib/prisma";
import { amsterdamTime, currentConfig, localParts, type PbxConfig } from "./core";
import { MELVIN_EMPLOYEE, receptionPlan } from "./availability";

export async function schedule(input: PbxConfig, now = new Date()) {
  const config = currentConfig(input, now);
  const day = localParts(now).day;
  const from = config.soloDate ? +amsterdamTime(day,0) : +now - 5000;
  const until = config.soloDate ? +amsterdamTime(day,1440) : +now + 120000;
  try {
    const rows = await prisma.agendaAfspraak.findMany({
      where: {
        employeeEmployeeid: MELVIN_EMPLOYEE,
        agbegin: {lt: new Date(until)},
        OR: [{agend: {gt: new Date(from)}}, {agend:null, agbegin:{gte:amsterdamTime(day,0)}}],
      },
      select:{employeeEmployeeid:true, agbegin:true, agend:true, agtype:true, agstatus:true, aginactive:true, updatedAt:true},
    });
    const latestUpdate = rows.reduce((last,r) => Math.max(last, +r.updatedAt),0) || null;
    return { ...receptionPlan(config,rows,now), latestUpdate: config.soloDate ? latestUpdate : null };
  } catch {
    return { ...receptionPlan(config,null,now), latestUpdate:null };
  }
}
