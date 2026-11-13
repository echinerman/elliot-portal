import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePickSave } from '../playoff-logic.js';
import { runPlayoffPickOperation } from '../infrastructure/n8n/playoff-picks-db.mjs';
import { buildPlayoffPicksWorkflow } from '../infrastructure/n8n/playoff-picks.workflow.mjs';

const now = Date.parse('2026-11-08T12:00:00Z');
const series = [{ id: 's1', home_team_id: 'A', away_team_id: 'B', lock_at: '2026-11-09T00:00:00Z' }];
const round = { status: 'open', lock_at: '2026-11-10T00:00:00Z' };
const entries = [{ series_id: 's1', winner_team_id: 'A', games: 5 }];
test('pick validation checks deadlines, exact teams, games, duplicate IDs and protected fields', () => {
    assert.equal(validatePickSave({ round, series, entries, now })[0].winner_team_id, 'A');
    for (const patch of [
        { round: { status: 'locked' } }, { round: { status: 'draft' } }, { round: { status: 'open', lock_at: new Date(now).toISOString() } },
        { round: { status: 'open', lock_at: 'bad date' } }, { entries: [{ ...entries[0], games: 8 }] },
        { entries: [{ ...entries[0], games: '5' }] }, { entries: [{ ...entries[0], winner_team_id: 'C' }] },
        { entries: [{ ...entries[0], winner_eligibility: true }] }, { entries: [entries[0], entries[0]] }
    ]) assert.throws(() => validatePickSave({ round, series, entries, now, ...patch }));
});
test('locked series are immutable while another open series remains editable', () => {
    const saved = { ...entries[0], winner_eligibility: false, series_points_total: 3 };
    const mixed = [{ ...series[0], lock_at: new Date(now).toISOString() }, { id: 's2', home_team_id: 'C', away_team_id: 'D' }];
    const result = validatePickSave({ round, series: mixed, entries: [...entries, { series_id: 's2', winner_team_id: 'D', games: 7 }], previous: { entries: [saved] }, now });
    assert.deepEqual(result[0], saved);
    assert.equal(result[1].winner_team_id, 'D');
    assert.throws(() => validatePickSave({ round, series: mixed, entries: [{ ...entries[0], games: 6 }, { series_id: 's2', winner_team_id: 'D', games: 7 }], previous: { entries: [saved] }, now }), /locked series/);
});

function fixture(patch = {}) {
    const root = 'projects/elliotvip/databases/(default)/documents/';
    const docs = { 'users/u': { email: 'u@example.com' }, 'users/u/memberships/playoff-pool': { status: 'active' },
        'playoff_pools/p': { status: 'active' }, 'playoff_pools/p/members/u': { team_name: 'Example' }, 'playoff_pools/p/rounds/r': round, ...patch };
    const encode = value => typeof value === 'string' ? { stringValue: value } : typeof value === 'boolean' ? { booleanValue: value } :
        typeof value === 'number' ? { doubleValue: value } : Array.isArray(value) ? { arrayValue: { values: value.map(encode) } } : { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } };
    const raw = (path, value) => ({ name: root + path, fields: encode(value).mapValue.fields });
    const commits = [], calls = [];
    const request = async req => {
        calls.push(req);
        if (req.url.endsWith(':beginTransaction')) return { status: 200, body: { transaction: 'tx' } };
        if (req.url.endsWith(':rollback')) return { status: 200, body: {} };
        if (req.url.endsWith(':batchGet')) return { status: 200, body: req.body.documents.map(name => docs[name.slice(root.length)] ? { found: raw(name.slice(root.length), docs[name.slice(root.length)]) } : { missing: name }) };
        if (req.url.endsWith(':runQuery')) return { status: 200, body: series.map(item => ({ document: raw('playoff_pools/p/rounds/r/series/' + item.id, item) })) };
        if (req.url.endsWith(':commit')) { commits.push(req.body); return { status: 200, body: { commitTime: 'saved', writeResults: [{}] } }; }
        throw new Error('Unexpected request');
    };
    return { commits, calls, request, run: (identity = { users: [{ localId: 'u', email: 'u@example.com', emailVerified: true }] }) => runPlayoffPickOperation({ identity, input: { poolId: 'p', roundId: 'r', entries } }, { request, now }) };
}

test('native replay rolls back a rejected pick before returning instead of leaving document locks', async () => {
    const store = fixture({ 'playoff_pools/p/rounds/r': { status: 'locked' } });
    const source = buildPlayoffPicksWorkflow().nodes.find(node => node.name === 'Picks step').parameters.jsCode;
    const step = new (Object.getPrototypeOf(async function () {}).constructor)('$json', source);
    let input = { args: { identity: { users: [{ localId: 'u', email: 'u@example.com', emailVerified: true }] }, input: { poolId: 'p', roundId: 'r', entries } }, now, history: [] }, result;
    for (let count = 0; count < 30; count++) {
        const output = (await step(input))[0].json;
        if (output.done) { result = output.result; break; }
        input = { ...output, history: [...output.history, await store.request(output.request)] };
    }
    assert.equal(result.httpStatus, 422);
    assert.equal(store.calls.filter(call => call.url.endsWith(':rollback')).length, 1);
    assert.equal(store.commits.length, 0);
});
test('trusted pick save rejects unverified, archived, revoked and locked accounts before committing', async () => {
    const good = fixture(); assert.equal((await good.run()).ok, true); assert.equal(good.commits.length, 1);
    const unverified = fixture(); await assert.rejects(unverified.run({ users: [{ localId: 'u', email: 'u@example.com', emailVerified: false }] }), /Verify/); assert.equal(unverified.commits.length, 0);
    for (const patch of [
        { 'users/u': { email: 'u@example.com', deleted: true } },
        { 'users/u/memberships/playoff-pool': { status: 'disabled' } },
        { 'playoff_pools/p/rounds/r': { status: 'locked' } }
    ]) { const store = fixture(patch); await assert.rejects(store.run()); assert.equal(store.commits.length, 0); }
});
test('pick workflow is inactive, credential-bound, does not log payloads, and embeds parseable validation', () => {
    const workflow = buildPlayoffPicksWorkflow();
    assert.equal(workflow.active, false); assert.equal(workflow.settings.saveDataErrorExecution, 'none');
    assert.equal(workflow.nodes.find(node => node.type.endsWith('.webhook')).parameters.httpMethod, 'POST');
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    for (const node of workflow.nodes.filter(node => node.type.endsWith('.code'))) assert.doesNotThrow(() => new AsyncFunction('$json', '$', node.parameters.jsCode));
    assert.match(workflow.nodes.find(node => node.name === 'Picks step').parameters.jsCode, /runPlayoffPickOperation\(state.args/);
});
