import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "./prisma";
import { ingestMutation } from "./marketMutationIngest";
import { cleanupExpiredMarketObjects } from "./marketObjects";
import { proposalWatch } from "./proposalWatch";

test("Gelijktijdige aanmelding, afmelding, nieuw aanbod en bewaartermijn met echte transacties", {
  skip: !process.env.MARKET_PROJECTION_DB_TEST,
}, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/woningmeldingen_test_[a-f0-9]+$/);
  t.after(() => prisma.$disconnect());
  const code = Date.now().toString();
  const address = "Proefstraat 3A";
  const utc = (n: number) => new Date(Date.UTC(2025, 5, n));
  const now = utc(20);
  async function add(type: string, n: number, tag: string) {
    return ingestMutation(prisma, {
      mutationType:type, mutationLabel:type==="new"?"Aangemeld per 03-06-2025":"Verkocht / Verhuurd per 05-06-2025",
      mutationDate:utc(n).toISOString(),exchangeObjectId:code,street:"Proefstraat",houseNumber:"3-A",
      postcode:"1456 ZZ",city:"Teststad",objectKind:"Woonhuis",objectSubType:null,
      addressRaw:address,askingPrice:250000,transactionPrice:type==="removed"?260000:null,
      brokerName:"Extern Makelaars",brokerEmail:null,moveUrl:"",features:{},rawText:"",rawHtml:"",
      imageUrl:null,rooms:null,bedrooms:null,livingArea:null,plotArea:null,buildYear:null,
    },{sourceMessageId:code+tag,sourceSubject:null,sourceDate:utc(n),receivedAt:now});
  }
  const get = () => prisma.marketObjectSource.findUniqueOrThrow({
    where:{source_sourceObjectId:{source:"realworks",sourceObjectId:code}},
    include:{marketObject:true},
  });
  const project = await prisma.project.create({data:{
    name:"Proef",woningAdres:address,woningPostcode:"1456ZZ",woningPlaats:"Teststad",
    type:"VERKOOP",projectStatus:"OFFERTE_VERSTUURD",
    proposals:{create:{tokenHash:code,createdAt:utc(1),status:"OPEN"}},
  }});
  await Promise.all([add("new",3,"a"),add("removed",5,"b")]);
  assert.equal((await get()).marketObject.status,"removed");
  assert.equal(await add("new",3,"a"),"replay");
  assert.equal(await add("new",3,"c"),"older");
  const check=(await proposalWatch(now)).items.find(x=>x.projectId===project.id);
  assert.equal(check?.evidence.length,2);
  assert.equal((await get()).marketObject.status,"removed");
  await cleanupExpiredMarketObjects();
  assert.equal(await add("new",3,"a"),"retained_closure");
  assert.equal(await add("new",9,"d"),"apply");
  assert.equal(await add("removed",5,"b"),"retained_closure");
  assert.equal((await get()).marketObject.status,"active");
  assert.equal(await prisma.realworksObjectMutation.count({where:{exchangeObjectId:code}}),1);
});
