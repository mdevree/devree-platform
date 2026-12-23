import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {approved,details,languages,seal,unseal} from './taallink';
import {page} from './taalpagina';
test('Korte link is gebonden aan de oproep, vervalt en bevat geen leesbaar nummer',()=>{
 const old=process.env.PBX_SERVICE_SECRET;
 process.env.PBX_SERVICE_SECRET=randomBytes(32).toString('hex');
 try{
  const t={id:'e1000000000040008000000000000000',phone:'+31610000000',at:1700000000};
  const key=createHmac('sha256',process.env.PBX_SERVICE_SECRET).update('dv-taallink-v1-send').digest();
  const sig=createHmac('sha256',key).update([t.id,t.phone,t.at].join('|')).digest('hex');
  assert(approved(t,sig,t.at));
  assert(!approved(t,sig,t.at+100));
  assert(!approved({...t,phone:'+31610000001'},sig,t.at));
  const link=seal(t);
  assert(!link.includes(t.phone.slice(1)));
  assert.deepEqual(unseal(link,t.at+1799),t);
  assert.equal(unseal(link,t.at+1800),null);
  assert.equal(unseal(link.slice(0,20)+(link[20]==='z'?'a':'z')+link.slice(21),t.at),null);
  assert.equal(unseal(seal({...t,phone:'+31100000000'}),t.at),null);
 }finally{if(old===undefined)delete process.env.PBX_SERVICE_SECRET;else process.env.PBX_SERVICE_SECRET=old}
});
test('Taalkeuze zonder automatische aanvraag',()=>{
 assert.equal(new Set(languages).size,77);
 assert.throws(()=>details('xx'));
 assert.match(details('uk'),/Oekraïens/);
 assert.match(details('vi'),/Controleer/);
 assert.match(page(),/history.replaceState/);
 assert(!page().includes('VOORBEELD'));
});
