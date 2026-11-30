import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

// Patch just the contact nodes of an existing n8n export, preserving the deployed workflow and its other integrations.
const [input, output] = process.argv.slice(2);
if (!input || !output || input === output) throw Error('Geef aparte invoer- en uitvoerbestanden op');
const parsed = JSON.parse(fs.readFileSync(input,'utf8'));
const workflow = Array.isArray(parsed) ? parsed[0] : parsed;
if (Array.isArray(parsed) && parsed.length !== 1) throw Error('Verwacht één workflow');
function one(regex) {
  const matches = workflow.nodes.filter(node => regex.test(node.name));
  if (matches.length !== 1) throw Error('Onverwachte workflowstructuur: '+regex);
  return matches[0];
}
const source = one(/^ContactEmail en incoming bepalen\d*$/);
const lookup = one(/^Get many contacts\d*$/);
const create = one(/^Create a contact\d*$/);
const transform = one(/^Transform nieuwe contact\d*$/);
const url = 'https://kantoor.devreemakelaardij.nl/api/mautic/mail-contact';
for (const [node, createIfMissing] of [[lookup,false],[create,true]]) {
  if (node.type !== 'n8n-nodes-base.mautic' && !(node.type === 'n8n-nodes-base.httpRequest' && node.parameters.url === url)) throw Error('Contactnode gewijzigd');
  node.type = 'n8n-nodes-base.httpRequest';
  node.typeVersion = 4.2;
  node.credentials = { httpHeaderAuth: {id:'PlatformWebhookSecret01',name:'Platform Webhook Secret'} };
  node.parameters = {
    method:'POST',url,authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',
    sendBody:true,specifyBody:'json',
    jsonBody:"={{ { email: $('"+source.name+"').item.json.contactEmail, createIfMissing: "+createIfMissing+" } }}",
    options:{timeout:50000},
  };
  node.retryOnFail = true; node.maxTries = 3; node.waitBetweenTries = 1500;
}
transform.parameters.jsCode = [
  'const card = $input.first().json;',
  'if (!Number.isSafeInteger(Number(card.id)) || !card.fields?.all) throw Error("Onbevestigde mailkaart");',
  'const f = card.fields.all;',
  'return [{ json: { contactId: Number(card.id), mautic_email: f.email,',
  '  mautic_firstname: f.firstname || null, mautic_lastname: f.lastname || null,',
  '  mautic_mobile: f.mobile || null, mautic_realworks_code: f.realworks_code || null,',
  '  ai_profiel_data: f.ai_profiel_data || null, points: card.points || 0, contactExists: !card.wasCreated,',
  '  kijker_eigen_woning: f.kijker_eigen_woning || null, kijker_hypotheek_status: f.kijker_hypotheek_status || null,',
  '  kijker_aanvrager_type: f.kijker_aanvrager_type || null, kijker_lead_herkomst: f.kijker_lead_herkomst || null,',
  '  dateAdded: card.dateAdded || null, dateModified: card.dateModified || null, lastActive: card.lastActive || null,',
  '} }];'
].join('\n');
if (workflow.versionId) workflow.versionId = randomUUID();
fs.writeFileSync(output, JSON.stringify(parsed,null,2)+'\n',{mode:0o600,flag:'wx'});
