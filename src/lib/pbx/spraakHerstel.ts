import type { Call, Prisma } from "@prisma/client";
import { createHmac, timingSafeEqual } from "node:crypto";
import { digest } from "./spraak";
import { findPair, endPrefix, pairPrefix } from "./spraakPair";
import { officeCallKey } from "../officeCall";
import { calculateCallPoints } from "../phone";

export const signedPrefix = "spraak/bron201/v1/";
const horizon = 12 * 3600000;
type Evidence = { ref:string; parties:string; first:number; end:number; reason:string };
type Row = Pick<Call,"id"|"callId"|"timestamp"|"direction"|"callerNumber"|"destinationNumber"|
  "status"|"reason"|"points"|"updatedAt"|"destinationUser"|"contactName">;

// Separate domain and derived key. A recovery request is never a call webhook.
export function validRequest(raw:string, sig:string, secret:string|undefined, now:number) {
  if (!secret || secret.length<20 || !/^[0-9a-f]{64}$/.test(sig)) return null;
  const key=createHmac("sha256",secret).update("devree/spraak-herstel/v1").digest();
  if (!timingSafeEqual(createHmac("sha256",key).update(raw).digest(),Buffer.from(sig,"hex"))) return null;
  let d;
  try { d=JSON.parse(raw); } catch { return null; }
  if (!Number.isSafeInteger(d?.sent) || Math.abs(d.sent-now)>30000 ||
      !Array.isArray(d.rows) || d.rows.length>32) return null;
  for (const r of d.rows) {
    if (typeof r?.ref!=="string" || typeof r.parties!=="string" ||
        ![r.ref,r.parties].every(k=>/^[a-f0-9]{64}$/.test(k)) ||
        ![r.first,r.end].every(Number.isSafeInteger) || r.first>=r.end || r.end-r.first>horizon ||
        r.end>now+5000 || now-r.end>=horizon || !["completed","answered"].includes(r.reason)) return null;
  }
  return d.rows as Evidence[];
}

export function plan(p:Row, owner:string, end:number, rows:Row[], evidence:Evidence[], knownEnds:{callId:string;createdAt:Date}[]=[]) {
  if (p.destinationUser!==owner || p.contactName!=="PBX 201 · eigen centrale" ||
      !/^pbxspraak-[a-f0-9]{32}$/.test(p.id) || rows.length>100) return null;
  const options=[];
  for(const v of rows) {
    if(v.id.startsWith("pbxspraak-") || v.direction!==p.direction)continue;
    const matches=evidence.filter(e=>e.ref===digest(v.callId));
    if(matches.length!==1)continue;
    const e=matches[0];
    if(e.parties!==digest([v.direction,v.callerNumber,v.destinationNumber].join("|")) ||
       Math.abs(end-e.end)>4000 || v.timestamp.getTime()<e.first-2000 || v.timestamp.getTime()>e.end+1000)continue;
    if(v.status==="ended" ? v.reason!==e.reason :
      !["created","ringing","in-progress"].includes(v.status) || v.reason!==null) continue;
    // Keep an existing compatible start. Only correct a late first receipt if
    // n8n independently proves the original start of this same call.
    const delta=+p.timestamp-+v.timestamp;
    const timestamp=delta>=-2000 && delta<=45000 ? v.timestamp : new Date(e.first);
    const proposed={...v,timestamp,status:"ended",reason:e.reason};
    const finished={id:endPrefix+v.id,callId:v.id,createdAt:new Date(e.end)};
    const ends = [...knownEnds.filter(item=>item.callId!==v.id),finished];
    if(findPair(p,end,rows.map(r=>r.id===v.id?proposed:r),ends)===v.id)
      options.push({v,proposed,finished});
  }
  return options.length===1 ? options[0] : null;
}

export async function waiting(tx:Prisma.TransactionClient, now:number) {
  const sources=await tx.pbxEvent.findMany({
    where:{id:{startsWith:signedPrefix},createdAt:{gte:new Date(now-horizon),lte:new Date(now-30000)}},
    orderBy:{createdAt:"desc"},take:256,
  });
  if(!sources.length)return [];
  const paired=await tx.pbxEvent.findMany({where:{callId:{in:sources.map(s=>s.callId)},id:{startsWith:pairPrefix}}});
  return sources.filter(s=>s.id===signedPrefix+s.callId && !paired.some(l=>l.callId===s.callId));
}

// Serialize the normal delivery and the retry on the same unique source row.
export async function lockSource(tx:Prisma.TransactionClient, id:string, end:number) {
  const rows=await tx.$queryRaw<{callId:string;createdAt:Date}[]>`SELECT callId, createdAt FROM pbx_events WHERE id = ${signedPrefix+id} FOR UPDATE`;
  return rows.length===1 && rows[0].callId===id && +rows[0].createdAt===end;
}

export async function reconcile(tx:Prisma.TransactionClient, source:{callId:string;createdAt:Date}, owner:string, evidence:Evidence[]) {
  if(!await lockSource(tx,source.callId,+source.createdAt))return false;
  const p=await tx.call.findUnique({where:{id:source.callId},include:{notes:{select:{id:true},where:{
    id:source.callId+"-note",createdBy:"Umbrel · 201",
    NOT:[{note:{startsWith:"Deelgesprek"}},{note:{startsWith:"Systeemproef"}}],
  }}}});
  if(!p?.notes.length)return false;
  const end=+source.createdAt;
  const refs=evidence.filter(e=>Math.abs(e.end-end)<=4000);
  if(!refs.length)return false;
  const rows=await tx.call.findMany({where:{direction:p.direction,OR:[
    {timestamp:{gte:new Date(+p.timestamp-90000),lte:new Date(+p.timestamp+90000)}},
    {timestamp:{gte:new Date(end-6000),lte:new Date(end+6000)}},
  ]},take:101});
  const priorIds = rows.filter(r=>+r.timestamp < +p.timestamp-45000 && !r.id.startsWith("pbxspraak-"))
    .map(r=>endPrefix+r.id);
  const knownEnds = priorIds.length ? (await tx.pbxEvent.findMany({
    where:{id:{in:priorIds}},select:{id:true,callId:true,createdAt:true}
  })).filter(e=>e.id===endPrefix+e.callId) : [];
  const result=plan(p,owner,end,rows,evidence,knownEnds);
  if(!result)return false;
  const {v,proposed,finished}=result;
  const link={id:pairPrefix+v.id,callId:p.id};
  if(await tx.pbxEvent.findFirst({where:{OR:[{id:link.id},{callId:p.id,id:{startsWith:pairPrefix}}]}}))return false;
  const old=await tx.pbxEvent.findUnique({where:{id:finished.id}});
  if(old && (old.callId!==v.id || Math.abs(+old.createdAt-end)>4000))return false;
  if(v.status!=="ended" || +proposed.timestamp!==+v.timestamp) {
    const key=officeCallKey(v.direction,v.callerNumber,v.destinationNumber);
    if(!key)return false;
    const office=(await tx.appSetting.findUnique({where:{key}}))?.value===true;
    const saved=await tx.call.updateMany({where:{id:v.id,status:v.status,updatedAt:v.updatedAt,reason:v.reason},
      data:{timestamp:proposed.timestamp,status:"ended",reason:proposed.reason,
        ...(!office && v.status!=="ended" ? {points:calculateCallPoints(v.direction,proposed.reason)} : {})}});
    if(saved.count!==1)throw Error("Concurrent update");
  }
  if(!old)await tx.pbxEvent.create({data:finished});
  // Minimal rollback record without caller data or note content.
  await tx.pbxEvent.create({data:{callId:v.id,
    id:["spraak/hersteld/v1",v.id,v.status,+v.timestamp,v.points,old?1:0].join("/")}});
  await tx.pbxEvent.create({data:link});
  return true;
}
