import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export function validateSnapshot(snapshot) {
    const root = 'projects/elliotvip/databases/(default)/documents/';
    if (snapshot?.format !== 'goelliot.firestore.snapshot.v1' || snapshot.projectId !== 'elliotvip' || snapshot.complete !== true || !Number.isFinite(Date.parse(snapshot.readTime)) || !Array.isArray(snapshot.documents)) throw new Error('Not a complete elliotvip document snapshot.');
    const names = new Set();
    for (const doc of snapshot.documents) {
        const path = doc.name?.startsWith(root) ? doc.name.slice(root.length) : '';
        if (!path || path.split('/').length % 2 || path.split('/').some(part => !part || part === '.' || part === '..') || !doc.fields || typeof doc.fields !== 'object' || Array.isArray(doc.fields) || names.has(doc.name)) throw new Error('Invalid or duplicate snapshot document.');
        names.add(doc.name);
    }
    if (!names.size) throw new Error('An empty snapshot cannot protect this production site.');
    return snapshot;
}

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

export async function verifySnapshotRestore(snapshot, endpoint) {
    validateSnapshot(snapshot);
    const target = new URL(endpoint);
    if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port || target.pathname !== '/' || target.username || target.password || target.search || target.hash) throw new Error('Restore tests require an explicit loopback emulator, never production.');
    const root = 'projects/demo-goelliot-recovery/databases/(default)/documents';
    const base = target.origin + '/v1/' + root;
    const post = async (suffix, body) => {
        const response = await fetch(base + suffix, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error('Emulator restore request failed: ' + response.status);
        return response.json();
    };
    const existing = await post(':listCollectionIds', { pageSize: 1 });
    if (existing.collectionIds?.length) throw new Error('The disposable restore database must be empty. Nothing was overwritten.');
    for (let offset = 0; offset < snapshot.documents.length; offset += 100) {
        const documents = snapshot.documents.slice(offset, offset + 100).map(doc => ({ name: root + '/' + doc.name.split('/documents/')[1], fields: doc.fields }));
        const result = await post(':commit', { writes: documents.map(update => ({ update, currentDocument: { exists: false } })) });
        if (result.writeResults?.length !== documents.length) throw new Error('Incomplete restore acknowledgement.');
        const readBack = await post(':batchGet', { documents: documents.map(doc => doc.name) });
        for (const doc of documents) {
            const found = readBack.find(item => item.found?.name === doc.name)?.found;
            if (!found || JSON.stringify(canonical(found.fields || {})) !== JSON.stringify(canonical(doc.fields))) throw new Error('Restored document fields did not match.');
        }
    }
    return { ok: true, restoredDocuments: snapshot.documents.length, readTime: snapshot.readTime, sha256: createHash('sha256').update(JSON.stringify(canonical(snapshot))).digest('hex'), scope: 'Firestore document fields only; excludes Auth, indexes, rules and metadata timestamps' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        const snapshot = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
        console.log(JSON.stringify(await verifySnapshotRestore(snapshot, process.argv[3])));
    } catch (error) { console.error(error.message); process.exitCode = 1; }
}
