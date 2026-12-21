import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizePbxPhone } from "@/lib/pbx/core";
import { webPhoneAllowed } from "@/lib/pbx/phone";
import { searchContactByPhone } from "@/lib/mautic";

const headers={"Cache-Control":"private, no-store"};
export async function GET() {
  const id=(await auth())?.user?.id;
  if (!id) return new Response(null,{status:401,headers});
  if (!webPhoneAllowed(id,process.env.WEBPHONE_USER_ID)) return new Response(null,{status:403,headers});
  const user=await prisma.user.findUnique({where:{id},select:{active:true}});
  return new Response(null,{status:user?.active ? 204 : 403,headers});
}

export async function POST(request:Request) {
  const access=await GET();
  if (!access.ok) return access;
  if (request.headers.get("origin")!=="https://kantoor.devreemakelaardij.nl")
    return new Response(null,{status:403,headers});
  const input=await request.json().catch(()=>null);
  const number=typeof input?.number==="string" ? normalizePbxPhone(input.number) : null;
  if (!number || !/^\+31[1-9]\d{8}$/.test(number)) return Response.json(null,{headers});
  const c=await searchContactByPhone(number,true).catch(()=>null);
  if (!c || ![c.phone,c.mobile].some(n=>n && normalizePbxPhone(n)===number))
    return Response.json(null,{headers});
  return Response.json({id:c.id,name:[c.firstname,c.lastname].filter(Boolean).join(" ").trim()},{headers});
}
