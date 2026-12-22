import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizePbxPhone } from "@/lib/pbx/core";
import { webPhoneAllowed, deskAllowed } from "@/lib/pbx/phone";
import { searchContactByPhone } from "@/lib/mautic";

const headers={"Cache-Control":"private, no-store"};
async function accessFor(desk:boolean) {
  const id=(await auth())?.user?.id;
  if (!id) return new Response(null,{status:401,headers});
  const allowed=desk ? deskAllowed(id,process.env.WEBPHONE_DESK_USER_IDS) : webPhoneAllowed(id,process.env.WEBPHONE_USER_ID);
  if (!allowed) return new Response(null,{status:403,headers});
  const user=await prisma.user.findUnique({where:{id},select:{active:true}});
  return new Response(null,{status:user?.active ? 204 : 403,headers});
}

export async function GET(request:Request) {
  return accessFor(new URL(request.url).searchParams.get("desk")==="1");
}

export async function POST(request:Request) {
  const access=await accessFor(false);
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
