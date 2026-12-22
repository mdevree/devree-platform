import { prisma } from "./prisma";
import { auth } from "./auth";
import { attachBid,latestBids,parseBids,BidInputError } from "./biedingen";

export async function canReadBids(){
  const id=(await auth())?.user?.id;
  return !!id && id===process.env.BID_REVIEW_USER_ID && !!(await prisma.user.findUnique({where:{id},select:{active:true}}))?.active;
}
const fields={id:true,realworksId:true,woningAdres:true,woningPostcode:true,woningPlaats:true,projectStatus:true,status:true,cancelledAt:true,createdAt:true} as const;
export async function ingestBids(data:unknown,source:"extension"|"platform",preview:boolean){
  const bids=parseBids(data);
  return prisma.$transaction(async tx=>{
    const projects=await tx.project.findMany({where:{type:"VERKOOP"},select:fields});
    const old=await tx.realworksBidObservation.findMany({where:{bidId:{in:bids.map(b=>b.bidId)}},
      select:{id:true,bidId:true,observedAt:true,projectId:true,objectCode:true,linkState:true}});
    const fresh=[];
    let duplicate=0;
    for(const bid of bids){
      const prior=old.filter(x=>x.bidId===bid.bidId);
      if(prior.some(x=>x.id===bid.id)){duplicate++;continue;}
      if(prior.some(x=>x.observedAt>=bid.observedAt))throw new BidInputError("Er is al een even recente of nieuwere waarneming. Lees het overzicht opnieuw.");
      fresh.push({...attachBid(bid,projects,prior),source});
    }
    if(!preview&&fresh.length){
      const {count}=await tx.realworksBidObservation.createMany({data:fresh});
      if(count!==fresh.length||await tx.realworksBidObservation.count({where:{id:{in:fresh.map(b=>b.id)}}})!==count)throw new Error("Onvolledige ontvangst");
    }
    return {total:bids.length,linked:fresh.filter(b=>b.projectId).length,review:fresh.filter(b=>!b.projectId).length,
      duplicate,saved:preview?0:fresh.length};
  },{isolationLevel:"Serializable",timeout:8000});
}

// Only expose a bid to a project after validating the current address and code again.
export async function getBids(projectId?:string,asOf?:Date){
  const projects=await prisma.project.findMany({where:{type:"VERKOOP"},select:fields});
  const relevant=projectId?await prisma.realworksBidObservation.findMany({where:{projectId},select:{bidId:true},distinct:["bidId"]}):null;
  const rows=await prisma.realworksBidObservation.findMany({where:{
    ...(relevant?{bidId:{in:relevant.map(r=>r.bidId)}}:{}),
    ...(asOf?{observedAt:{lte:asOf},receivedAt:{lte:asOf}}:{})},orderBy:{observedAt:"desc"}});
  return latestBids(rows,asOf).map(b=>{
    const linked=!!b.projectId && attachBid(b,projects,[b]).projectId===b.projectId;
    return {bidId:b.bidId,priceCents:b.priceCents,status:b.status,bidLocal:b.bidLocal,extraLocal:b.extraLocal,
      address:b.address,finance:b.finance,inspection:b.inspection,observedAt:b.observedAt.toISOString(),
      projectId:linked?b.projectId:null,objectCode:linked?b.objectCode:null,
      linkState:linked?b.linkState:b.projectId?"project_controleren":b.linkState};
  }).filter(b=>!projectId||b.projectId===projectId).sort((a,b)=>b.bidLocal.localeCompare(a.bidLocal));
}
