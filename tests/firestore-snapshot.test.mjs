import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceSnapshot, buildSnapshotWorkflow } from '../scripts/firestore-snapshot.workflow.mjs';
import { validateSnapshot, verifySnapshotRestore } from '../scripts/verify-firestore-snapshot.mjs';

test('snapshot walks every page and missing parents without creating phantom documents', () => {
    const state = { root: 'projects/elliotvip/databases/(default)/documents', queue: [{ kind: 'collections', parent: 'root' }], documents: [], seen: [], requests: 0 };
    advanceSnapshot(state, { collectionIds: ['users'], nextPageToken: 'page2' }, 200);
    assert.equal(state.queue.length, 2);
    assert.equal(state.queue[1].token, 'page2');
    const name = state.root + '/users/absent';
    advanceSnapshot(state, { documents: [{ name }, { name: state.root + '/users/present', fields: {}, updateTime: 'now' }] }, 200);
    assert.equal(state.documents.length, 1);
    assert.ok(state.queue.some(task => task.parent === name && task.kind === 'collections'));
    assert.throws(() => advanceSnapshot(state, {}, 403), /read failed/);
});

test('snapshot workflow is manual, inactive, read-only and retains no execution payloads', () => {
    assert.throws(() => buildSnapshotWorkflow('../not-a-date'));
    const workflow = buildSnapshotWorkflow('20261211');
    assert.equal(workflow.active, false);
    assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
    assert.equal(workflow.settings.saveDataErrorExecution, 'none');
    assert.equal(workflow.settings.saveManualExecutions, false);
    assert.ok(!workflow.nodes.some(node => /webhook|scheduleTrigger/.test(node.type)));
    for (const node of workflow.nodes.filter(node => node.type.endsWith('.code'))) assert.doesNotThrow(() => new Function(node.parameters.jsCode));
    assert.ok(!JSON.stringify(workflow).includes(':commit'));
    assert.equal(workflow.nodes.find(node => node.name === 'Save private snapshot').parameters.fileName, '/home/node/.n8n-files/release-backup/firestore-release-20261211.json');
});

test('restore rejects incomplete or cross-project snapshots and non-loopback targets', async () => {
    const snapshot = { format: 'goelliot.firestore.snapshot.v1', projectId: 'elliotvip', complete: true, readTime: '2026-11-13T15:00:00Z', documents: [{ name: 'projects/elliotvip/databases/(default)/documents/users/test', fields: {} }] };
    assert.equal(validateSnapshot(snapshot), snapshot);
    assert.throws(() => validateSnapshot({ ...snapshot, complete: false }));
    assert.throws(() => validateSnapshot({ ...snapshot, documents: [...snapshot.documents, ...snapshot.documents] }));
    assert.throws(() => validateSnapshot({ ...snapshot, documents: [{ name: 'projects/other/databases/(default)/documents/users/test', fields: {} }] }));
    await assert.rejects(verifySnapshotRestore(snapshot, 'https://firestore.googleapis.com/'), /loopback/);
});
