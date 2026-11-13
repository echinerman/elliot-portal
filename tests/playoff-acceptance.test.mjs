import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPickAcceptance } from '../scripts/playoff-acceptance.workflow.mjs';

test('storage acceptance is manual, inactive and confines cleanup to an owned disposable namespace', () => {
    assert.throws(() => buildPickAcceptance('real-customer'));
    const workflow = buildPickAcceptance('release_test_20261113_fixture');
    assert.equal(workflow.active, false);
    assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
    assert.equal(workflow.settings.saveDataErrorExecution, 'none');
    assert.ok(!workflow.nodes.some(node => /scheduleTrigger|webhook/.test(node.type)));
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    for (const node of workflow.nodes.filter(node => node.type.endsWith('.code'))) assert.doesNotThrow(() => new AsyncFunction('$json', '$', node.parameters.jsCode));
    const cleanup = JSON.parse(workflow.nodes.find(node => node.name.startsWith('Delete only')).parameters.jsonBody);
    assert.equal(cleanup.writes.length, 7);
    assert.ok(cleanup.writes.every(write => write.delete.includes('release_test_20261113_fixture')));
    assert.match(workflow.nodes.find(node => node.name.startsWith('Verify fixture owner')).parameters.jsCode, /release_fixture/);
});
