import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { resolveMailContact } from "@/lib/mailContact";

export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) return NextResponse.json({error:"Niet geautoriseerd"}, {status:401});
  const input = await request.json().catch(() => null);
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || typeof input?.createIfMissing !== "boolean") {
    return NextResponse.json({error:"Ongeldig e-mailadres of bewerking"}, {status:400});
  }
  try {
    const result = await resolveMailContact(email, input.createIfMissing);
    return NextResponse.json(result.body, {status:result.status});
  } catch {
    return NextResponse.json({error:"Mautic-contactcontrole kon niet worden afgerond"}, {status:503});
  }
}
