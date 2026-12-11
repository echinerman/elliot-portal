import { fileURLToPath } from 'node:url';
import { makeWorkflow } from '../infrastructure/n8n/communications.workflow.mjs';

export function buildReleaseInventory() {
    const w = makeWorkflow('goelliotInventory20261211', 'Release - Read-only account and deadline inventory');
    const trigger = w.node('Manual inventory', 'manualTrigger', {});
    const credential = { googleApi: { id: 'wuOeUnl3NuRU8gYA', name: 'Firebase - Strong8K Renewals' } };
    const groups = { users: ['email', 'auth_uid', 'deleted'], roles: ['platform_admin'], account_links: ['account_id', 'email'], rounds: ['status', 'lock_at', 'pick_deadline'], series: ['status', 'lock_at', 'pick_deadline'] };
    let previous = trigger;
    for (const [group, fields] of Object.entries(groups)) {
        const node = w.http('Read ' + group, 'https://firestore.googleapis.com/v1/projects/elliotvip/databases/(default)/documents:runQuery', 'POST', JSON.stringify({ structuredQuery: { from: [{ collectionId: group, ...(['rounds', 'series'].includes(group) ? { allDescendants: true } : {}) }], select: { fields: fields.map(fieldPath => ({ fieldPath })) }, limit: 1000 } }), credential);
        w.edge(previous, node); previous = node;
    }
    const finish = w.code('Private inventory', `const decode=v=>v.stringValue??v.timestampValue??v.booleanValue??null;
const groups=${JSON.stringify(Object.keys(groups))};const result={projectId:'elliotvip',captured_at:new Date().toISOString(),firestore_inventory_complete:true};
for(const group of groups){const value=$('Read '+group).first().json;if(value.statusCode!==200||!Array.isArray(value.body)||value.body.length>=1000)throw Error('Incomplete release inventory');result[group]=value.body.filter(row=>row.document).map(({document})=>({...Object.fromEntries(Object.entries(document.fields||{}).map(([key,value])=>[key,decode(value)])),id:document.name.split('/').at(-1)}));}
return [{json:result}];`);
    w.edge(previous, finish);
    return w.finish();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify([buildReleaseInventory()]));
