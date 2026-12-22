import { canReadBids,ingestBids,getBids } from "@/lib/biedingenStore";
import { BidInputError } from "@/lib/biedingen";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(req:Request){
  if(!await canReadBids())return reply({},403);
  const id=new URL(req.url).searchParams.get("project");
  if(!id||!/^[-a-zA-Z0-9_]{1,100}$/.test(id))return reply({},400);
  return reply(await getBids(id));
}
export async function POST(req:Request){
  const origin=req.headers.get("origin")||"";
  // Explicit Mac installation. An unknown extension or a changed path fails closed.
  const ext=origin==="chrome-extension://pnpnelbbibjjfpahgpcmckgalghokhel"&&req.headers.get("x-devree-source")==="realworks-grid";
  if((!ext&&origin!=="https://kantoor.devreemakelaardij.nl")||!await canReadBids())return reply({},403);
  const size=Number(req.headers.get("content-length"));
  if(!Number.isInteger(size)||size<=0||size>80000||req.headers.get("content-type")!=="application/json")return reply({},400);
  try{
    const preview=new URL(req.url).searchParams.get("mode")!=="save";
    const result=await ingestBids(await req.json(),ext?"extension":"platform",preview);
    return reply(ext?{ok:true,total:result.total,saved:result.saved,duplicate:result.duplicate}:result);
  }catch(e){
    if(e instanceof BidInputError||e instanceof SyntaxError)return reply({error:e instanceof BidInputError?e.message:"Ongeldige invoer."},400);
    return reply({error:"Opslag niet bevestigd. Controleer het overzicht."},503);
  }
}
