import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsSearcherEmailIdentity } from './searcherIdentity';
test('accepts the confirmed legacy relation code despite a different technical system ID',()=>{
 assert.equal(acceptsSearcherEmailIdentity('58709722','890919','890919','890919'),true);
 assert.equal(acceptsSearcherEmailIdentity('27790723','884343','884343',''),true);
});
test('does not connect a different household member sharing the email address',()=>{
 assert.equal(acceptsSearcherEmailIdentity('17624414','881098','881353','881353'),false);
});
test('rejects conflicting identity and relation code',()=>{
 assert.equal(acceptsSearcherEmailIdentity('64324334','891591','62585782','891591'),false);
 assert.equal(acceptsSearcherEmailIdentity('58709722','890919','890919','other'),false);
 assert.equal(acceptsSearcherEmailIdentity('58709722','890919','','other'),false);
});
test('a technical ID match does not override a different short relation code',()=>{
 assert.equal(acceptsSearcherEmailIdentity('12345678','111111','12345678','222222'),false);
});

test('de zoekercontrole bekijkt beide vaste sleutels, oude codes en e-mail vóór de koppeling', async t=>{
 const {findUniqueRealworksContact} = await import('./mautic');
 type Card = {id:number;fields:{all:Record<string,string>}};
 const card:Card={id:1,fields:{all:{systemid:'10000001',realworks_code:'101010',email:'a@example.invalid'}}};
 const other:Card={id:2,fields:{all:{systemid:'20000002',realworks_code:'202020',email:'b@example.invalid'}}};
 const cards=[card,other];
 t.mock.method(globalThis,'fetch',async(input:string)=>{
  const u=new URL(input);
  if(u.pathname==='/oauth/v2/token')return Response.json({access_token:'fixture',expires_in:300});
  const field=u.searchParams.get('where[0][col]')!,value=u.searchParams.get('where[0][val]');
  const matches=cards.filter(c=>c.fields.all[field]===value);
  return Response.json({contacts:matches,total:matches.length});
 });
 assert.equal(await findUniqueRealworksContact('10000001','a@example.invalid','101010'),1);
 assert.equal(await findUniqueRealworksContact('10000001','a@example.invalid','202020'),null);
 assert.equal(await findUniqueRealworksContact('10000001','b@example.invalid','101010'),null);
 other.fields.all={systemid:'202020',realworks_code:'202020',firstname:'Anna',lastname:'Voorbeeld',mobile:'+31600001234'};
 assert.equal(await findUniqueRealworksContact('20000002','nieuw@example.invalid','202020','Anna Voorbeeld','06-00001234'),2);
 assert.equal(await findUniqueRealworksContact('20000002','nieuw@example.invalid','202020','Ander','06-00001234'),null);
 other.fields.all.systemid='101010';
 assert.equal(await findUniqueRealworksContact('10000001','a@example.invalid','101010'),null);
});
