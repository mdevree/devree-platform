import test from "node:test";
import assert from "node:assert/strict";
import { amsterdamTime, currentConfig, defaultPbxConfig as normal, validateConfig } from "./core";
import { receptionPlan, busyWindows, MELVIN_EMPLOYEE, type Slot } from "./availability";
const at = (time:string) => new Date("2026-12-22T"+time+"+01:00");
const solo = validateConfig({mode:"solo"}, normal, at("08:00"));
const slot: Slot = {employeeEmployeeid:MELVIN_EMPLOYEE,agbegin:at("10:00"),agend:at("11:00"),agtype:"Taxatie",agstatus:"Definitief",aginactive:false};
function rings(p:ReturnType<typeof receptionPlan>, date:Date) {
  return p.routing.ring.some(([a,b])=> a<=+date && +date<b);
}
test("Alleen Melvin start en eindigt exact op de afspraaktijden, ook tussen twee controles",()=>{
  for (const [t,expected] of [["09:59:59",true],["10:00",false],["10:59:59",false],["11:00",true]] as const) {
    const now=at(t);
    const plan=receptionPlan(solo,[slot],now);
    assert.equal(rings(plan,now),expected);
    assert.equal(plan.effectiveMode,expected?"available":"busy");
    assert.equal(rings(receptionPlan(solo,[slot],new Date(+now-9000)),now),expected);
  }
  assert.equal(rings(receptionPlan(normal,[slot],at("10:30")),at("10:30")),true);
});
test("Alleen eigen definitieve afspraken, annuleringen en informatie blijven vrij",()=>{
  for (const skip of [{agstatus:"Geannuleerd"},{aginactive:true},{agtype:" Ter info "},{agstatus:"Reservering"},{agstatus:"Wacht op bevestiging"},{employeeEmployeeid:0}])
    assert.deepEqual(busyWindows([{...slot,...skip}]),[]);
  assert.deepEqual(busyWindows([{...slot,agbegin:at("11:00"),agend:at("12:00")},slot,slot]),[[+at("10:00"),+at("12:00")]]);
});
test("Tijdelijke afwezigheid herstelt solo en verloopt automatisch, normaal beëindigt solo",()=>{
  const away=validateConfig({mode:"away",awayUntil:at("10:30").toISOString()},solo,at("09:00"));
  assert.equal(receptionPlan(away,[slot],at("09:20")).effectiveMode,"away");
  assert.equal(receptionPlan(away,[slot],at("10:30")).effectiveMode,"busy");
  assert.equal(currentConfig(away,at("11:40")).mode,"solo");
  assert.equal(currentConfig(away,new Date("2026-12-22T23:00Z")).mode,"available");
  assert.equal(currentConfig(validateConfig({mode:"available"},solo,at("10:00")),at("10:00")).mode,"available");
  assert.throws(()=>validateConfig({mode:"solo2"},solo));
});
test("Sluitingsdag, weekend, open- en sluitgrenzen en Nederlandse zomertijd",()=>{
  assert.equal(receptionPlan({...solo,closedDates:["2026-12-22"]},[slot],at("10:00")).effectiveMode,"closed");
  for (const [iso,ok] of [["2026-07-04T07:59:59Z",false],["2026-07-04T08:00Z",true],["2026-07-04T11:00Z",false],["2026-07-05T09:00Z",false],["2026-12-22T08:00Z",true],["2026-12-22T16:30Z",false]] as const) {
    const now=new Date(iso);
    assert.equal(rings(receptionPlan(normal,[],new Date(+now-6000)),now),ok);
  }
  for(const [day,hours] of [["2026-03-29",23],["2026-10-25",25]] as const)
    assert.equal((+amsterdamTime(day,1440)-+amsterdamTime(day,0))/3600000,hours);
});
test("Alleen tijdvensters naar de PBX, leesfout geeft opvang",()=>{
  for(const rows of [null,[{...slot,agend:null}]]){
    const p=receptionPlan(solo,rows,at("09:20"));
    assert.deepEqual(p.routing.ring,[]);
    assert.equal(p.effectiveMode,"unknown");
  }
  assert.deepEqual(Object.keys(receptionPlan(solo,[slot],at("09:20")).routing),["schema","issued","ring","return201"]);
});

test("Alleen expliciet ingeplande definitieve reistijd telt mee",()=>{
  const journey = {...slot,agtype:"Reistijd",agbegin:at("09:35"),agend:at("10:00")};
  assert.deepEqual(busyWindows([slot]),[[+at("10:00"),+at("11:00")]]);
  assert.deepEqual(busyWindows([slot,journey]),[[+at("09:35"),+at("11:00")]]);
  assert.equal(receptionPlan(solo,[slot,journey],at("09:34")).effectiveMode,"available");
  assert.equal(receptionPlan(solo,[slot,journey],at("09:35")).effectiveMode,"busy");
});

test("201 kan na sluiting teruggebeld worden, maar niet bij afwezigheid of afspraak",()=>{
  const now=at("19:30"), later=at("19:31");
  const appointment={...slot,agbegin:later,agend:at("20:00")};
  for (const config of [normal,solo]) {
    const plan=receptionPlan(config,[appointment],now);
    assert.deepEqual(plan.routing.ring,[]);
    assert.deepEqual(plan.routing.return201,[[+now,+later]]);
    assert.deepEqual(receptionPlan(config,[appointment],later).routing.return201,[]);
    assert.deepEqual(receptionPlan(config,null,now).routing.return201,[]);
    const closed={...config,closedDates:["2026-12-22"]};
    assert.deepEqual(receptionPlan(closed,[],now).routing.return201,[[+now,+now+120000]]);
    const daytime=at("10:30");
    const dayPlan=receptionPlan(closed,[],daytime);
    assert.equal(dayPlan.effectiveMode,"closed");
    assert.deepEqual(dayPlan.routing.ring,[]);
    assert.deepEqual(dayPlan.routing.return201,[[+daytime,+daytime+120000]]);
    for (const rows of [[slot],null,[{...slot,agend:null}]]) {
      assert.deepEqual(receptionPlan(closed,rows,daytime).routing.return201,[]);
    }
    const blocked=validateConfig({mode:"away",awayUntil:at("11:30").toISOString()},closed,daytime);
    assert.deepEqual(receptionPlan(blocked,[],daytime).routing.return201,[]);
    const away=validateConfig({mode:"away",awayUntil:at("20:00").toISOString()},config,now);
    assert.deepEqual(receptionPlan(away,[],now).routing.return201,[]);
  }
  assert.deepEqual(receptionPlan(normal,[],at("23:59")).routing.return201,[[+at("23:59"),+at("23:59")+60000]]);
});
test("Normale balie blijft beschikbaar bij afspraak of agendafout van 201",()=>{
  for (const rows of [[slot],null,[{...slot,agend:null}]]) {
    const p=receptionPlan(normal,rows,at("10:30"));
    assert.deepEqual(p.routing.return201,[]);
    assert.equal(rings(p,at("10:30")),true);
    assert.equal(p.effectiveMode,"available");
  }
});
