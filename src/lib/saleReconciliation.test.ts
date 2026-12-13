import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "./prisma";
import { mayAdvance, saleTarget } from "./saleStages";
import { compareSale, reconcileSales } from "./saleReconciliation";
import { saveProjectFields } from "./verbalAgreement";

const now = new Date("2026-12-13T10:00:00Z");
const project = { woningAdres:"Voorbeeldlaan 20A", woningPostcode:"1234 AB", woningPlaats:"Teststad",
  realworksId:"SE12345", createdAt:new Date("2026-09-11"), projectStatus:"OTD_ONDERTEKEND" as const };
const ad = { code:"SE12345", id:17, street:"Voorbeeldlaan", number:"20-A", city:"Teststad", postcode:"1234AB",
  status:"Verkocht", condition:"kosten koper", published:"2026-10-12T10:00:00Z", modified:"2026-12-09T08:30:00Z", ambiguous:false };
const start = { exchangeObjectId:"12345", street:"Voorbeeldlaan", houseNumber:"20 A", postcode:"1234AB", city:"Teststad",
  brokerName:"De Vree Makelaardij B.V. \n Spijkenisse", mutationDate:new Date("2026-10-12"),
  mutationType:"new", mutationLabel:"Aangemeld per 12-10-2026", rawText:"Vraagprijs kosten koper", askingPrice:200000,
  transactionPrice:null, objectKind:"Woonhuis", objectSubType:null, sourceDate:new Date("2026-10-13"),receivedAt:new Date("2026-10-13T10:00:00Z") };
const sold = { ...start, mutationType:"removed", mutationLabel:"Verkocht / Verhuurd per 19-11-2026",
  mutationDate:new Date("2026-11-19"), sourceDate:new Date("2026-12-05"), receivedAt:new Date("2026-12-05T06:00:00Z"), transactionPrice:205000 };

test("afmelding van eigen koopwoning bevestigt verkoop, op transactiedag en niet op ontvangstdag", () => {
  const match=compareSale(project,[ad],[sold,start],now);
  assert.ok(typeof match !== "string");
  assert.equal(match.target,"VERKOCHT");
  assert.match(match.source,/2026-11-19/);
  assert.equal(saleTarget("Verkocht / Verhuurd"), null);
  for (const stage of ["LEAD","OFFERTE_VERSTUURD","MONDELING_AKKOORD","OTD_VERSTUURD",
    "GEANNULEERD","AFGEROND","VERKOCHT","GEPASSEERD",null]) {
    assert.equal(mayAdvance(stage,"VERKOCHT"),false);
  }
  assert.equal(mayAdvance("VERKOCHT_OV","VERKOCHT"),true);
  assert.equal(mayAdvance("KOOPAKTE","ACTIEF"),false);
  assert.equal(mayAdvance("VERKOCHT","AFGEROND"),false);
});

test("advertentie, dubbele publicatie, huur, ander kantoor of onzekere verkoop zijn onvoldoende", () => {
  for (const patch of [{status:"Verhuurd"}, {ambiguous:true}, {number:"20"}, {condition:"per maand"},
      {city:"Andere stad"}, {code:"SE00000"}, {modified:"2026-10-20T00:00:00Z"}]) {
    assert.equal(typeof compareSale(project,[{...ad,...patch}],[start,sold],now),"string");
  }
  assert.equal(typeof compareSale(project,[ad,{...ad,id:18}],[start,sold],now),"string");
  for (const rows of [[start],[sold],[start,sold,start],[start,sold,{...start,exchangeObjectId:"56789"}],
    [start,sold,{...start,mutationType:"withdrawn"}]]) {
    assert.equal(typeof compareSale(project,[ad],rows,now),"string");
  }
  for(const patch of [{transactionPrice:null},{rawText:"huurprijs per maand"},{mutationDate:null},
    {postcode:"3344BB"},{brokerName:"De Vree Makelaardij B.V. en partners"},{sourceDate:new Date("2026-10-18")},
    {mutationLabel:"Verkocht / Verhuurd per 17-11-2026"},{receivedAt:new Date("2027-01-01")}]) {
    assert.equal(typeof compareSale(project,[ad],[start,{...sold,...patch}],now),"string");
  }
});

test("beschikbaar, onder bod en voorbehoud blijven onderscheiden en vallen weg bij een afmelding",()=>{
  for (const [status,expected] of [["Beschikbaar","ACTIEF"],["Onder bod","ONDER_BOD"],
    ["Verkocht o.v.","VERKOCHT_OV"],["Verkocht onder voorbehoud","VERKOCHT_OV"]]) {
    const row={...ad,status};
    const result=compareSale(project,[row],[start],now);
    assert.ok(typeof result!=="string");
    assert.equal(result.target,expected);
    assert.equal(typeof compareSale(project,[row],[start,sold],now),"string");
    assert.equal(typeof compareSale(project,[{...row,modified:"2026-10-22T11:00:00Z"}],[start],now),"string");
  }
});

test("MySQL met versiecontrole, audit, dubbele sleutel, handmatige correctie en herhaling",
  {skip: process.env.SALE_DB_TEST !== "1"}, async()=>{
    const url=new URL(process.env.DATABASE_URL!);
    assert.equal(url.hostname,"127.0.0.1");
    assert.equal(url.pathname,"/salecheck_test_c0de12");
    const undo=new Error("rollback");
    try {
      await prisma.$transaction(async tx=>{
        const p=await tx.project.create({data:{...project,name:"Test",type:"VERKOOP",realworksSystemId:"9991"}});
        for (const event of [start,sold]) await tx.realworksObjectMutation.create({data:{...event,sourceMessageId:event.mutationType}});
        const scan=(preview=false)=>reconcileSales(tx,[ad],now,preview);
        await assert.rejects(scan(), /Mutatiebron/);
        await tx.realworksMutationIngestRun.create({data:{sourceMessageId:"test",parsed:1,sourceDate:now}});
        const dupe=await tx.project.create({data:{name:"Test2",realworksId:project.realworksId}});
        assert.equal((await scan()).changes.length,0);
        await tx.project.delete({where:{id:dupe.id}});
        const link=await tx.projectProposal.create({data:{projectId:p.id,tokenHash:"test",status:"ACCEPTING"}});
        assert.equal((await scan()).changes.length,0);
        await tx.projectProposal.update({where:{id:link.id},data:{status:"OPEN"}});
        assert.equal((await scan()).changes.length,0);
        await tx.projectProposal.update({where:{id:link.id},data:{expiresAt:new Date("2026-10-15")}});
        assert.equal((await scan(true)).changes.length,1);
        assert.equal(await tx.officeChange.count({where:{recordId:p.id}}),0);
        assert.equal((await scan()).changes.length,1);
        assert.equal((await scan()).changes.length,0);
        assert.equal(await tx.officeChange.count({where:{recordId:p.id}}),1);
        const ready=await tx.project.findUniqueOrThrow({where:{id:p.id}});
        assert.equal(ready.projectStatus,"VERKOCHT");
        assert.equal(ready.status,"actief");
        await saveProjectFields(tx,p.id,{projectStatus:"ACTIEF"},ready.updatedAt.toISOString(),"medewerker");
        await tx.officeChange.updateMany({where:{recordId:p.id},data:{createdAt:new Date("2026-12-07")}});
        assert.equal((await scan()).changes.length,0);
        throw undo;
      });
    } catch (e) { if(e!==undo) throw e; }
    finally {await prisma.$disconnect();}
  });
