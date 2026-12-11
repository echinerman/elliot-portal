import { fileURLToPath } from 'node:url';
import { makeWorkflow } from '../infrastructure/n8n/communications.workflow.mjs';

const root = 'projects/elliotvip/databases/(default)/documents';

export function advanceSnapshot(state, body, status) {
    if (status !== 200 || !body || typeof body !== 'object') throw new Error('Snapshot read failed; do not use an incomplete snapshot.');
    const task = state.queue.shift();
    if (task.kind === 'collections') {
        if (!Array.isArray(body.collectionIds || [])) throw new Error('Invalid collection listing.');
        for (const id of body.collectionIds || []) state.queue.push({ kind: 'documents', parent: task.parent, collection: id });
    } else {
        if (!Array.isArray(body.documents || [])) throw new Error('Invalid document listing.');
        for (const document of body.documents || []) {
            if (!document.name?.startsWith(state.root + '/')) throw new Error('Unexpected snapshot document.');
            if (state.seen.includes(document.name)) throw new Error('Duplicate snapshot document.');
            state.seen.push(document.name);
            // Missing parents can still contain subcollections; traverse them without creating them on restore.
            if (document.updateTime) state.documents.push({ name: document.name, fields: document.fields || {} });
            state.queue.push({ kind: 'collections', parent: document.name });
        }
    }
    if (body.nextPageToken) state.queue.push({ ...task, token: body.nextPageToken });
    state.requests++;
    if (state.requests > 10000 || state.documents.length > 10000) throw new Error('Snapshot exceeds the bounded small-site backup limit.');
    return state;
}

export function buildSnapshotWorkflow(date = new Date().toISOString().slice(0, 10).replaceAll('-', '')) {
    if (!/^\d{8}$/.test(date)) throw new Error('Use an explicit YYYYMMDD snapshot date.');
    const filename = `firestore-release-${date}.json`;
    const w = makeWorkflow('goelliotSnapshot20261113', 'Release - Private read-only Firestore snapshot');
    const trigger = w.node('Manual snapshot', 'manualTrigger', {});
    const init = w.code('Initialize snapshot', `return [{json:{root:${JSON.stringify(root)},readTime:new Date(Date.now()-1000).toISOString(),queue:[{kind:'collections',parent:${JSON.stringify(root)}}],documents:[],seen:[],requests:0}}];`);
    const prepare = w.code('Next snapshot read', `const state=$json;
if(!state.queue.length) return [{json:{...state,done:true}}];
const task=state.queue[0];
const url='https://firestore.googleapis.com/v1/'+task.parent;
const request=task.kind==='collections'?{method:'POST',url:url+':listCollectionIds',body:{pageSize:300,readTime:state.readTime,...(task.token?{pageToken:task.token}:{})}}:{method:'GET',url:url+'/'+encodeURIComponent(task.collection)+'?pageSize=300&showMissing=true&readTime='+encodeURIComponent(state.readTime)+(task.token?'&pageToken='+encodeURIComponent(task.token):'')};
return [{json:{...state,done:false,request}}];`);
    const more = w.condition('Snapshot needs read', '={{ $json.done === false }}');
    const read = w.condition('List documents', '={{ $json.request.method === "GET" }}');
    const credential = { googleApi: { id: 'wuOeUnl3NuRU8gYA', name: 'Firebase - Strong8K Renewals' } };
    const get = w.http('Read document page', '={{ $json.request.url }}', 'GET', null, credential);
    const post = w.http('Read collection names', '={{ $json.request.url }}', 'POST', '={{ $json.request.body }}', credential);
    const merge = w.node('Snapshot state and response', 'merge', { mode: 'combine', combineBy: 'combineByPosition', options: {} });
    const advance = w.code('Record snapshot page', advanceSnapshot.toString() + `\nconst {body,statusCode,headers,error,...state}=$json;delete state.request;delete state.done;return [{json:advanceSnapshot(state,body,statusCode)}];`);
    const finish = w.code('Complete private snapshot', `return [{json:{format:'goelliot.firestore.snapshot.v1',projectId:'elliotvip',readTime:$json.readTime,complete:true,requests:$json.requests,documents:$json.documents}}];`);
    const file = w.node('Encode private snapshot', 'convertToFile', { operation: 'toJson', mode: 'each', binaryPropertyName: 'data', options: { fileName: filename } }, { typeVersion: 1.1 });
    const save = w.node('Save private snapshot', 'readWriteFile', { operation: 'write', fileName: '/home/node/.n8n-files/release-backup/' + filename, dataPropertyName: 'data', options: { append: false } }, { typeVersion: 1 });
    w.edge(trigger, init); w.edge(init, prepare); w.edge(prepare, more);
    w.edge(more, read); w.edge(more, merge, 0, 0); w.edge(more, finish, 1);
    w.edge(read, get); w.edge(read, post, 1); w.edge(get, merge, 0, 1); w.edge(post, merge, 0, 1);
    w.edge(merge, advance); w.edge(advance, prepare);
    w.edge(finish, file); w.edge(file, save);
    return { ...w.finish(), settings: { ...w.finish().settings, executionTimeout: 1200 } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify([buildSnapshotWorkflow(process.argv[2])]));
