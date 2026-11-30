import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const [input, output] = process.argv.slice(2);
if (!input || !output || input === output) throw Error('Geef aparte invoer- en uitvoerbestanden op');
const workflows = JSON.parse(fs.readFileSync(input, 'utf8'));
if (workflows.length !== 1) throw Error('Verwacht één Voys-workflow');
const [workflow] = workflows;
const nodes = Object.fromEntries(workflow.nodes.map(node => [node.name, node]));
const hook = 'Voys Webhook';
const save = 'HTTP Request';
const parse = 'Parse Webhook Data';
const query = 'Bouw Mautic Query + Bereken Punten';
if (nodes[save]?.parameters.url !== 'https://kantoor.devreemakelaardij.nl/api/calls/webhook' ||
    nodes[hook]?.type !== 'n8n-nodes-base.webhook' ||
    !nodes[query]?.parameters.jsCode?.includes('mautic_search_url')) throw Error('Onverwachte telefoniekoppeling');
const targets = workflow.connections[hook].main[0];
if (targets.length !== 2 || ![parse, save].every(name => targets.some(edge => edge.node === name)) ||
    workflow.connections[save] || !nodes[parse].parameters.jsCode.includes('const payload = item.json.body || item.json;'))
  throw Error('De invoer of vertakking is gewijzigd');
workflow.connections[hook].main[0] = targets.filter(edge => edge.node === save);
workflow.connections[save] = { main: [[targets.find(edge => edge.node === parse)]] };
nodes[save].retryOnFail = true;
nodes[save].maxTries = 3;
nodes[save].waitBetweenTries = 1500;
nodes[parse].parameters.jsCode = nodes[parse].parameters.jsCode.replace(
  'const payload = item.json.body || item.json;',
  "const original = $('Voys Webhook').first().json;\n  const payload = original.body || original;",
);
// Office and unconfirmed responses retain ordinary platform logging and transcription.
nodes[query].parameters.jsCode =
  "if ($('HTTP Request').first().json.officeHistory !== false) return [];\n" + nodes[query].parameters.jsCode;
const matcher = nodes['Parse Zoekresultaten'];
if (!matcher?.parameters.jsCode.includes('if (contactIds.length === 0)')) throw Error('Onverwachte contactselectie');
matcher.parameters.jsCode = matcher.parameters.jsCode.replace(
  'if (contactIds.length === 0)',
  "if (contactIds.length !== 1 || Number(response.total) !== 1 || Number(contactIds[0]) !== $('HTTP Request').first().json.mauticContactId)",
);
workflow.versionId = randomUUID();
fs.writeFileSync(output, JSON.stringify(workflows, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
