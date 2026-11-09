import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validatePickSave } from '../../playoff-logic.js';
import { makeWorkflow } from './communications.workflow.mjs';

export function buildPlayoffPicksWorkflow() {
    const w = makeWorkflow('goelliotPicks20261108', 'Playoff - Verified pick save');
    const webhook = w.node('Pick save POST', 'webhook', { httpMethod: 'POST', path: 'playoff-picks', responseMode: 'responseNode', options: { allowedOrigins: 'https://goelliot.vip' } }, { webhookId: 'goelliot-pick-save-20261108' });
    const parse = w.code('Validate pick input', `try {
const raw=typeof $json.body==='string'?JSON.parse($json.body):$json.body;
if(!raw || typeof raw.idToken!=='string' || raw.idToken.length>10000 || !Array.isArray(raw.entries) || raw.entries.length>16 || Object.keys(raw).some(k=>!['idToken','poolId','roundId','entries'].includes(k))) throw Error('Invalid request.');
return [{json:{ok:true,idToken:raw.idToken,input:{poolId:raw.poolId,roundId:raw.roundId,entries:raw.entries}}}];
}catch(error){return [{json:{ok:false,httpStatus:400,message:error.message}}]}`);
    const valid = w.condition('Valid picks', '={{ $json.ok === true }}');
    const identity = w.http('Verify pick session', 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyAH5CRCJoktmY6baXshDnOVgylHldcPa3E', 'POST', '={{ { idToken: $json.idToken } }}');
    const operation = w.db('Picks', 'playoff_picks', `{input:$('Validate pick input').first().json.input,identity:$json.body||{}}`);
    const response = w.node('Return pick result', 'respondToWebhook', { respondWith: 'json', responseBody: '={{ $json }}', options: { responseCode: '={{ $json.httpStatus || ($json.ok ? 200 : 503) }}', responseHeaders: { entries: [
        { name: 'Access-Control-Allow-Origin', value: 'https://goelliot.vip' }, { name: 'Access-Control-Allow-Headers', value: 'Content-Type' }, { name: 'Cache-Control', value: 'no-store' }
    ] } } });
    w.edge(webhook, parse); w.edge(parse, valid); w.edge(valid, identity); w.edge(valid, response, 1); w.edge(identity, operation.start); w.edge(operation.end, response);
    const workflow = w.finish();
    const engine = readFileSync(new URL('./playoff-picks-db.mjs', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
    const step = workflow.nodes.find(node => node.name === 'Picks step');
    const replay = step.parameters.jsCode.slice(step.parameters.jsCode.indexOf('const state=$json;')).replace('runCommunicationOperation(state.op,state.args,', 'runPlayoffPickOperation(state.args,');
    step.parameters.jsCode = validatePickSave.toString() + '\n' + engine + '\n' + replay;
    return workflow;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify([buildPlayoffPicksWorkflow()], null, 2));
