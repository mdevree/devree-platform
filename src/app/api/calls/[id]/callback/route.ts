import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { visibleCallHistory } from "@/lib/callHistoryFilter";
import { logChange } from "@/lib/office/audit";
import { callbackDue } from "@/lib/pbx/core";
import { getPbxConfig } from "@/lib/pbx/store";
import { callbackForm, callbackSource } from "@/lib/pbx/manualCallback";

type Context = { params: Promise<{id:string}> };
const summary = {id:true, status:true, dueDate:true, assignee:{select:{name:true}}} as const;
const problem = (error:string,status:number) => NextResponse.json({error},{status});
const unavailable = () => problem("Deze inkomende oproep is niet beschikbaar voor een terugbelverzoek.",404);

async function actor() {
  const id=(await auth())?.user?.id;
  return id && await prisma.user.findFirst({where:{id,active:true},select:{id:true}}) ? id : null;
}

async function source(id:string, db:Prisma.TransactionClient) {
  const call = await db.call.findFirst({
    where:{...visibleCallHistory(),id,direction:"inbound",NOT:{id:{startsWith:"pbxspraak-"}}},
    select:{id:true,reason:true,callerNumber:true,direction:true,timestamp:true,projectId:true,mauticContactId:true,contactName:true},
  });
  const result=call && callbackSource(call);
  return call && result ? {...result,call} : null;
}

export async function GET(_req:Request,{params}:Context) {
  if(!await actor()) return problem("Log opnieuw in.",401);
  const from=await source((await params).id,prisma);
  if(!from) return unavailable();
  const [existing,users,config,related]=await Promise.all([
    prisma.pbxRequest.findUnique({where:{callId:from.key},select:{task:{select:summary}}}),
    prisma.user.findMany({where:{active:true},select:{id:true,name:true},orderBy:{name:"asc"}}),
    getPbxConfig(),
    prisma.pbxRequest.findFirst({where:{phone:from.phone,callId:{not:from.key},
      task:{status:{in:["open","bezig","wacht_op_klant"]}}},select:{id:true}}),
  ]);
  return NextResponse.json({phone:from.phone,users,related:Boolean(related),task:existing?.task??null,dueDate:callbackDue(new Date(),config.closedDates)},
    {headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(req:Request,{params}:Context) {
  const creatorId=await actor();
  if(!creatorId) return problem("Log opnieuw in.",401);
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json") return problem("Ongeldig verzoek.",415);
  const body=await req.json().catch(()=>null);
  const input=callbackForm(body);
  if(!input) return problem("Kies een medewerker en een geldig toekomstig tijdstip.",400);
  const {id}=await params;
  const dueDate=input.dueDate??callbackDue(new Date(),(await getPbxConfig()).closedDates);
  for(let attempt=0;;attempt++) {
    try {
      return await prisma.$transaction(async tx=>{
        const from=await source(id,tx);
        if(!from) return unavailable();
        if(from.phone!==body.phone) return problem("Het nummer is gewijzigd. Open het gesprek opnieuw.",409);
        const existing=await tx.pbxRequest.findUnique({where:{callId:from.key},select:{task:{select:summary}}});
        if(existing) return NextResponse.json({task:existing.task,existing:true});
        const employee=await tx.user.findFirst({where:{id:input.assigneeId,active:true},select:{id:true}});
        if(!employee) return problem("Deze medewerker is niet meer beschikbaar.",400);
        const {call,phone,key}=from;
        const task=await tx.task.create({
          data:{title:"Terugbelverzoek: "+phone,description:input.note||"Handmatig aangemaakt vanuit Telefonie.",
            category:"telefonie",taskKind:"callback",manualAt:new Date(),assigneeId:employee.id,creatorId,
            dueDate,projectId:call.projectId,contactId:call.mauticContactId},
          include:{assignee:{select:{name:true}}}
        });
        // The call: namespace is outside the PBX event format. Never attach consent, media or an outbox event.
        await tx.pbxRequest.create({data:{callId:key,kind:"manual",phone,taskId:task.id,
          receivedAt:call.timestamp,contactCheckedAt:new Date(),contactId:call.mauticContactId,
          contactName:call.mauticContactId?call.contactName:null,notes:input.note||null}});
        await logChange(tx,"taak",task.id,creatorId,"aangemaakt",null,task,key);
        return NextResponse.json({task:{id:task.id,status:task.status,dueDate,assignee:task.assignee},existing:false},{status:201});
      });
    } catch(e) {
      // The unique callId rolls the whole transaction back on concurrent submissions.
      if(attempt<2 && e instanceof Prisma.PrismaClientKnownRequestError && ["P2002","P2034"].includes(e.code)) continue;
      return problem("Opslaan kon niet worden bevestigd. Open het verzoek opnieuw om te controleren.",503);
    }
  }
}
