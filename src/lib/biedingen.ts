import {createHash} from "node:crypto";

type Project = {id:string; realworksId:string|null; woningAdres:string|null; woningPostcode:string|null;
  woningPlaats:string|null; projectStatus:string|null; status:string; cancelledAt:Date|null; createdAt:Date};
export class BidInputError extends Error {}
function requireValid(value:unknown): asserts value {
  if(!value)throw new BidInputError("Controleer de bronkolommen, biedings-ID’s, bedragen en datums.");
}
function dateNL(v:string){
  const m=/^(\d\d)-(\d\d)-(20\d\d) ([01]\d|2[0-3]):([0-5]\d)$/.exec(v);
  requireValid(m);
  const iso=m[3]+"-"+m[2]+"-"+m[1];
  const d=new Date(iso+"T00:00:00Z");
  requireValid(Number.isFinite(d.getTime())&&d.toISOString().startsWith(iso));
  return iso+"T"+m[4]+":"+m[5];
}
const flags=[null,"geen","bedenktijd","voorbehoud"];
export function parseBids(data:unknown,now=Date.now()){
  requireValid(data && typeof data==="object"&&!Array.isArray(data));
  const {seen,rows}=data as Record<string,unknown>;
  requireValid(typeof seen==="string"&&Array.isArray(rows)&&rows.length>0&&rows.length<=100);
  const observedAt=new Date(seen);
  requireValid(Number.isFinite(+observedAt)&&observedAt.toISOString()===seen&&+observedAt<=now+60000&&now-+observedAt<7200000);
  const ids=new Set<string>();
  return rows.map((row:unknown)=>{
    requireValid(Array.isArray(row)&&row.length===8&&row.slice(0,6).every(x=>typeof x==="string"));
    const [bidId,status,kind,amount,dates,rawAddress,finance,inspection]=row as [string,string,string,string,string,string,string|null,string|null];
    requireValid(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(bidId)&&!ids.has(bidId));
    ids.add(bidId);
    requireValid(["Lopend","Overeenstemming","Ingetrokken","Afgewezen"].includes(status)&&kind==="Bod");
    requireValid(flags.includes(finance)&&flags.includes(inspection));
    requireValid(/^[1-9]\d{0,2}(?:\.\d{3}){0,2},\d{2}$/.test(amount));
    const priceCents=Number(amount.replace(/[.,]/g,""));
    requireValid(priceCents>0&&priceCents<=2147483647);
    const times=dates.split("\n").map(dateNL);
    requireValid(times.length<=2);
    const bidLocal=times[0],extraLocal=times.length===2?times[1]:null;
    requireValid(rawAddress.length<=191&&!/[\p{Cc}<>@]/u.test(rawAddress));
    const address=/^[\p{L}\d .'’()/&-]+\d[\p{L}\d .'’()/&-]*,\s*\d{4}\s*[A-Za-z]{2}\s+[\p{L} .'’()/-]+$/u.test(rawAddress.trim()) ? rawAddress.trim() : null;
    const id=createHash("sha256").update(JSON.stringify([seen,row])).digest("hex");
    return {id,bidId,status,kind,priceCents,bidLocal,extraLocal,address,finance,inspection,observedAt};
  });
}
type Bid=ReturnType<typeof parseBids>[number];
const norm=(s:string)=>s.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase();
function matches(address:string,p:Project){
  if(!p.woningAdres||!p.woningPostcode||!p.woningPlaats)return false;
  const a=/^(.+),\s*(\d{4})\s*([a-z]{2})\s+(.+)$/i.exec(address);
  return !!a && /\d/.test(a[1]) && norm(a[1])===norm(p.woningAdres)
    && norm(a[2]+a[3])===norm(p.woningPostcode).replace(/\s/g,"") && norm(a[4])===norm(p.woningPlaats);
}
export function attachBid(b:Bid,projects:Project[],previous: {projectId:string|null;objectCode:string|null;linkState:string}[]=[]){
  const unlinked=(linkState:string)=>({...b,linkState,projectId:null,objectCode:null});
  const address=b.address;
  if(!address)return unlinked("geen_adres");
  const candidates=projects.filter(p=>matches(address,p));
  if(candidates.length!==1)return unlinked(candidates.length?"meerdere_projecten":"geen_match");
  const p=candidates[0];
  const localStart=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(p.createdAt).replace(" ","T");
  if(!p.realworksId||!/^SE\d+$/i.test(p.realworksId)||projects.filter(x=>x.realworksId===p.realworksId).length!==1
    ||p.projectStatus==="GEANNULEERD"||p.cancelledAt||p.status.toLowerCase()==="geannuleerd"||localStart>b.bidLocal)
    return unlinked("project_controleren");
  if(previous.some(x=>x.linkState==="conflict"||(x.projectId&&(x.projectId!==p.id||x.objectCode!==p.realworksId))))return unlinked("conflict");
  return {...b,projectId:p.id,objectCode:p.realworksId,linkState:"uniek_adres"};
}

// Select the most recent observation per ID before filtering on project or status.
// Never project a newly observed state back onto an older telephone call.
type Observation={bidId:string;observedAt:Date;receivedAt:Date};
export function latestBids<T extends Observation>(rows:T[],asOf?:Date){
  const byId=new Map<string,T>();
  for(const row of rows){
    if(asOf&&(row.observedAt>asOf||row.receivedAt>asOf))continue;
    const old=byId.get(row.bidId);
    if(!old||old.observedAt<row.observedAt)byId.set(row.bidId,row);
  }
  return [...byId.values()];
}
