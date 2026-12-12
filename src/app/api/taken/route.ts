import {logChange} from "@/lib/office/audit";
import {syncManualTask,Stale} from "@/lib/office/work";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { isAuthorized } from "@/lib/apiAuth";

/**
 * GET /api/taken
 * Haal taken op met filters
 *
 * Query parameters:
 *   assigneeId   - filter op toegewezen gebruiker
 *   status       - komma-gescheiden statussen: open,bezig,afgerond
 *   priority     - filter op prioriteit: laag,normaal,hoog,urgent
 *   category     - filter op categorie
 *   projectId    - filter op project-ID, of "none" voor taken zonder project
 *   search       - zoekterm op titel of beschrijving
 *   dueDateFrom  - filter taken met deadline >= datum (ISO 8601)
 *   dueDateTo    - filter taken met deadline <= datum (ISO 8601)
 *   page         - paginanummer (standaard: 1)
 *   limit        - aantal per pagina (standaard: 50, max: 200)
 *   sortBy       - sorteerveld: status|priority|dueDate|createdAt (standaard: status)
 *   sortOrder    - asc|desc (standaard: asc)
 */
export async function GET(request: NextRequest) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const searchParams = request.nextUrl.searchParams;
  const assigneeId = searchParams.get("assigneeId");
  const statusParam = searchParams.get("status");
  const priorityParam = searchParams.get("priority");
  const category = searchParams.get("category");
  const projectId = searchParams.get("projectId");
  const search = searchParams.get("search");
  const dueDateFrom = searchParams.get("dueDateFrom");
  const dueDateTo = searchParams.get("dueDateTo");
  const group=searchParams.get("group");
  const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "50")));
  const sortBy = searchParams.get("sortBy") || "status";
  const sortOrder = (searchParams.get("sortOrder") || "asc") as "asc" | "desc";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = {};

  if(searchParams.get("id")) where.id=searchParams.get("id");
  if(group==="werk") where.AND=[{OR:[{reviewGroup:null},{reviewGroup:{not:"mail"}}]}];
  if(group==="mail") where.reviewGroup="mail";
  // De bestaande n8n-oproep vraagt alleen de actieve lijst, zonder paginanummer.
  const automation=request.headers.has("x-webhook-secret") && statusParam==="open,bezig" && !searchParams.has("limit") && !searchParams.has("page");
  if(automation) where.AND=[{NOT:{title:{startsWith:"Controleer taxatiemail:"}}},{NOT:{title:{startsWith:"Taxatie acceptatie:"}}}];
  if (assigneeId) where.assigneeId = assigneeId;

  // Meerdere statussen: ?status=open,bezig
  if (statusParam) {
    const statussen = statusParam.split(",").map((s) => s.trim()).filter(Boolean);
    where.status = statussen.length === 1 ? statussen[0] : { in: statussen };
  }

  // Meerdere prioriteiten: ?priority=hoog,urgent
  if (priorityParam) {
    const prioriteiten = priorityParam.split(",").map((p) => p.trim()).filter(Boolean);
    where.priority = prioriteiten.length === 1 ? prioriteiten[0] : { in: prioriteiten };
  }

  if (category) where.category = category;

  // projectId=none voor taken zonder project
  if (projectId === "none") {
    where.projectId = null;
  } else if (projectId) {
    where.projectId = projectId;
  }

  // Zoeken op titel of beschrijving
  if (search) {
    where.OR = [
      { title: { contains: search } },
      { description: { contains: search } },
    ];
  }

  // Datum range filter op deadline
  if (dueDateFrom || dueDateTo) {
    where.dueDate = {};
    if (dueDateFrom) where.dueDate.gte = new Date(dueDateFrom);
    if (dueDateTo) where.dueDate.lte = new Date(dueDateTo + "T23:59:59.999Z");
  }

  // Sortering
  const allowedSortFields = ["status", "priority", "dueDate", "createdAt", "completedAt", "title"];
  const orderField = allowedSortFields.includes(sortBy) ? sortBy : "status";
  const orderBy = [
    { [orderField]: sortOrder },
    // Altijd secondary sortering op createdAt desc
    ...(orderField !== "createdAt" ? [{ createdAt: "desc" as const }] : []),
  ];

  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where,
      include: {
        assignee: { select: { id: true, name: true, role: true } },
        creator: { select: { id: true, name: true } },
        project: { select: { id: true, name: true, status: true } },
      },
      orderBy: [...orderBy,{id:"asc"}],
      skip: (page - 1) * limit,
      take: automation?undefined:limit,
    }),
    prisma.task.count({ where }),
  ]);

  return NextResponse.json({
    tasks,
    pagination: {
      page,
      limit:automation?total:limit,
      total,
      pages: automation?1:Math.ceil(total / limit),
    },
  });
}

/**
 * POST /api/taken
 * Maak een nieuwe taak aan
 */
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const data = await request.json();

  if (!data.title) {
    return NextResponse.json(
      { error: "Titel is verplicht" },
      { status: 400 }
    );
  }

  if (!data.assigneeId) {
    return NextResponse.json(
      { error: "Toewijzing is verplicht" },
      { status: 400 }
    );
  }

  const task = await prisma.$transaction(async tx=>{const created=await tx.task.create({
    data: {
      title: data.title,
      description: data.description || null,
      priority: data.priority || "normaal",
      category: data.category || null,
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      assigneeId: data.assigneeId,
      creatorId: session.user.id,
      projectId: data.projectId || null,
      notionPageId: data.notionPageId || null,
    },
    include: {
      assignee: { select: { id: true, name: true, role: true } },
      creator: { select: { id: true, name: true } },
      project: { select: { id: true, name: true, status: true } },
    },
  });

  await logChange(tx,"taak",created.id,session.user.id,"aangemaakt",null,created);
  return created;});
  return NextResponse.json({ success: true, task }, { status: 201 });
}

/**
 * PATCH /api/taken
 * Werk een taak bij
 */
export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const data = await request.json();

  if (!data.id) {
    return NextResponse.json(
      { error: "Taak ID is verplicht" },
      { status: 400 }
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: any = {};

  if (data.title !== undefined) updateData.title = data.title;
  if (data.description !== undefined) updateData.description = data.description;
  if (data.priority !== undefined) updateData.priority = data.priority;
  if (data.category !== undefined) updateData.category = data.category;
  if (data.dueDate !== undefined)
    updateData.dueDate = data.dueDate ? new Date(data.dueDate) : null;
  if (data.assigneeId !== undefined) updateData.assigneeId = data.assigneeId;
  if (data.projectId !== undefined) updateData.projectId = data.projectId || null;
  if (data.notionPageId !== undefined) updateData.notionPageId = data.notionPageId;

  if (data.status !== undefined) {
    updateData.status = data.status;
    if (data.status === "afgerond") {
      updateData.completedAt = new Date();
    } else {
      updateData.completedAt = null;
    }
  }

  const task = await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM tasks WHERE id=${data.id} FOR UPDATE`;
    const current=await tx.task.findUniqueOrThrow({where:{id:data.id}});
    if(data.expected && data.expected!==current.updatedAt.toISOString())return null;
    if(data.status==="gearchiveerd" && (current.timerStartedAt || current.status==="afgerond" || await tx.pbxRequest.count({where:{taskId:current.id}}))) return null;
    const stored = current.status==="gearchiveerd" || current.status==="gebundeld";
    const preserve = stored && (!data.status || data.status===current.status);
    const returningMail = stored && current.title.startsWith("Controleer taxatiemail:") && data.status!=="afgerond";
    const archive = data.status==="gearchiveerd";
    const updated=await tx.task.update({
    where: { id: data.id,updatedAt:current.updatedAt },
    data: {...updateData,manualAt:new Date(),reviewGroup:preserve || archive ? current.reviewGroup : returningMail && current.reviewGroup==="urgent"?"urgent":current.reviewGroup==="mail"||returningMail?"mail":null,
      explanation:archive?"Handmatig gearchiveerd zonder afronding.":preserve?current.explanation:null},
    include: {
      assignee: { select: { id: true, name: true, role: true } },
      creator: { select: { id: true, name: true } },
      project: { select: { id: true, name: true, status: true } },
    },
  });

    await syncManualTask(tx,current,updated,session.user.id);
    if(current.status!==updated.status)await tx.taskHistory.create({data:{taskId:current.id,previousStatus:current.status,nextStatus:updated.status,actor:session.user.id,evidenceKey:current.evidenceKey,explanation:archive?"Handmatig gearchiveerd zonder afronding.":stored?"Handmatig bijgewerkt vanuit "+(current.status==="gebundeld"?current.reviewGroup:"het archief"):current.explanation||"Handmatig bijgewerkt"}});
    return updated;
  }).catch(e=>{if(e instanceof Stale||e.code==="P2025")return null;throw e;});
  if(!task)return NextResponse.json({error:"Taak gewijzigd. Ververs de pagina."},{status:409});
  return NextResponse.json({ success: true, task });
}

/**
 * DELETE /api/taken
 * Verwijder een taak
 */
export async function DELETE(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await request.json();

  if (!id) {
    return NextResponse.json(
      { error: "Taak ID is verplicht" },
      { status: 400 }
    );
  }

  const deleted=await prisma.$transaction(async tx=>{
    const row=await tx.task.findUniqueOrThrow({where:{id}});
    if(row.taskKind?.startsWith("office_"))return false;
    await tx.task.delete({where:{id,updatedAt:row.updatedAt}});
    await logChange(tx,"taak",id,session.user.id,"verwijderd",row,null);
    return true;
  });
  if(!deleted)return NextResponse.json({error:"Archiveer deze gekoppelde taak om de historie te behouden."},{status:409});

  return NextResponse.json({ success: true });
}
