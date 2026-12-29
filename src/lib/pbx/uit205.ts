import type {Prisma} from "@prisma/client";

import {normalizePbxPhone} from "./core";
import {endPrefix} from "./spraakPair";
import {digest} from "./spraak";

export type Evidence205={source:"205";key:string;at:number;end:number;fingerprint:string};
export function valid205(e:Evidence205,now:number) {
  return e?.source==="205" && typeof e.key==="string" && /^[a-f0-9]{40}$/.test(e.key) &&
    typeof e.fingerprint==="string" && /^[a-f0-9]{64}$/.test(e.fingerprint) &&
    Number.isSafeInteger(e.at)&& Number.isSafeInteger(e.end) && e.at<=e.end &&
    e.end<=now && e.at>now-48*3600000 && e.end-e.at<=7250000;
}
export async function match205(tx:Prisma.TransactionClient,e:Evidence205) {
  const calls=await tx.call.findMany({where:{direction:"outbound",timestamp:{gte:new Date(e.at-3000),
    lte:new Date(e.at+43000)},NOT:{id:{startsWith:"pbxspraak-"}}},take:51});
  if(calls.length>50)return false;
  const matches=calls.filter(c=>{
    const n=normalizePbxPhone(c.destinationNumber);
    return n && +c.timestamp<=e.end+1500 && digest(e.key+n)===e.fingerprint;
  });
  if(matches.length!==1)return false;
  const c=matches[0];
  const end=await tx.pbxEvent.findUnique({where:{id:endPrefix+c.id}});
  if(!end || end.callId!==c.id || Math.abs(+end.createdAt-e.end)>2500)return false;
  if((await tx.pbxEvent.findUnique({where:{id:"trunk404/"+c.id}}))?.callId!==c.id)return false;
  return c;
}
