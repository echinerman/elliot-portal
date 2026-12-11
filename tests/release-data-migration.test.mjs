import assert from 'node:assert/strict';
import test from 'node:test';
import { migrationPlan, buildDataMigration } from '../scripts/release-data-migration.workflow.mjs';
import { buildReleaseInventory } from '../scripts/release-inventory.workflow.mjs';

const root = 'projects/elliotvip/databases/(default)/documents/';
const user = { name: root + 'users/u', fields: { email: { stringValue: 'fixture@example.invalid' } }, updateTime: 'version1' };
const series = { name: root + 'playoff_pools/nhl-playoff-pool-2026/rounds/round-2/series/habs-vs-sabres', fields: { status: { stringValue: 'complete' }, lock_at: { stringValue: '2026-05-05T19:00' } }, updateTime: 'version2' };

test('migration changes only missing flags and the approved Toronto dates, preserving archived users', () => {
    const result = migrationPlan([user, { ...user, name: root + 'users/archived', fields: { deleted: { booleanValue: true } } }], [series]);
    assert.equal(result.flags, 1); assert.equal(result.deadlines, 1); assert.equal(result.archived, 1);
    assert.equal(result.writes[0].currentDocument.updateTime, 'version1');
    assert.deepEqual(result.writes[0].updateMask.fieldPaths, ['deleted']);
    assert.equal(result.writes[1].update.fields.lock_at.stringValue, '2026-05-05T19:00-04:00');
    assert.equal(migrationPlan([{ ...user, fields: { deleted: { booleanValue: false } } }], [{ ...series, fields: { lock_at: { stringValue: '2026-05-05T19:00-04:00' } } }]).writes.length, 0);
});

test('migration refuses archive metadata, unreviewed dates and missing version preconditions', () => {
    assert.throws(() => migrationPlan([{ ...user, fields: { archived_at: { timestampValue: '2026-01-01T00:00:00Z' } } }], []), /manual review/);
    assert.throws(() => migrationPlan([{ ...user, updateTime: '' }], []), /version/);
    assert.throws(() => migrationPlan([], [{ ...series, fields: { ...series.fields, lock_at: { stringValue: '2026-05-06T19:00' } } }]), /Unreviewed/);
    const workflow = buildDataMigration(); assert.equal(workflow.active, false);
    for (const node of workflow.nodes.filter(node => node.type.endsWith('.code'))) assert.doesNotThrow(() => new Function(node.parameters.jsCode));
});

test('release inventory is manual and reads only bounded account and deadline projections', () => {
    const workflow = buildReleaseInventory();
    assert.equal(workflow.active, false);
    const requests = workflow.nodes.filter(node => node.type.endsWith('.httpRequest'));
    assert.equal(requests.length, 5);
    for (const node of requests) {
        assert.ok(node.parameters.url.endsWith(':runQuery'));
        assert.equal(JSON.parse(node.parameters.jsonBody).structuredQuery.limit, 1000);
    }
    assert.ok(!JSON.stringify(workflow).includes(':commit'));
    for (const node of workflow.nodes.filter(node => node.type.endsWith('.code'))) assert.doesNotThrow(() => new Function(node.parameters.jsCode));
});
