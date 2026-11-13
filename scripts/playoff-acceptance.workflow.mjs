import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validatePickSave } from '../playoff-logic.js';
import { makeWorkflow } from '../infrastructure/n8n/communications.workflow.mjs';

export function buildPickAcceptance(id = 'release_test_' + Date.now().toString(36)) {
    if (!/^release_test_[a-z0-9_]{8,60}$/.test(id)) throw new Error('Use a unique release_test_ fixture namespace.');
    const root = 'projects/elliotvip/databases/(default)/documents';
    const base = 'https://firestore.googleapis.com/v1/' + root;
    const pool = 'playoff_pools/' + id, round = pool + '/rounds/test_round';
    const paths = [`users/${id}`, `users/${id}/memberships/playoff-pool`, pool, `${pool}/members/${id}`, round, `${round}/series/test_series`];
    const credential = { googleApi: { id: 'wuOeUnl3NuRU8gYA', name: 'Firebase - Strong8K Renewals' } };
    const w = makeWorkflow('goelliotPickAcceptance20261113', 'Release - Disposable pick storage acceptance');
    const trigger = w.node('Manual fixture test', 'manualTrigger', {});
    const encode = value => typeof value === 'string' ? { stringValue: value } : typeof value === 'boolean' ? { booleanValue: value } : { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)])) } };
    const future = new Date(Date.now() + 3600000).toISOString();
    const records = [{ email: 'release-test@example.invalid', deleted: false }, { status: 'active' }, { status: 'active' }, { team_name: 'Disposable release test' }, { status: 'open', lock_at: future }, { home_team_id: 'A', away_team_id: 'B', lock_at: future }];
    const writes = paths.map((path, index) => ({ update: { name: root + '/' + path, fields: encode({ ...records[index], release_fixture: id }).mapValue.fields }, currentDocument: { exists: false } }));
    const seed = w.http('Create exact disposable fixtures', base + ':commit', 'POST', JSON.stringify({ writes }), credential);
    const seeded = w.code('Check fixture seed', `if($json.statusCode!==200||$json.body?.writeResults?.length!==6) throw Error('Fixture seed not confirmed; inspect only the generated release_test_ namespace.');return [{json:{ok:true}}];`);
    w.edge(trigger, seed); w.edge(seed, seeded);
    const engine = readFileSync(new URL('../infrastructure/n8n/playoff-picks-db.mjs', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
    const args = `{identity:{users:[{localId:${JSON.stringify(id)},email:'release-test@example.invalid',emailVerified:true}]},input:{poolId:${JSON.stringify(id)},roundId:'test_round',entries:[{series_id:'test_series',winner_team_id:'A',games:5}]}}`;
    const pick = prefix => {
        const op = w.db(prefix, 'playoff_picks', args);
        const workflow = w.finish();
        const node = workflow.nodes.find(node => node.name === prefix + ' step');
        const replay = node.parameters.jsCode.slice(node.parameters.jsCode.indexOf('const state=$json;')).replace('runCommunicationOperation(state.op,state.args,', 'runPlayoffPickOperation(state.args,');
        node.parameters.jsCode = validatePickSave.toString() + '\n' + engine + '\n' + replay;
        return op;
    };
    const save = pick('Valid save'); w.edge(seeded, save.start);
    const lock = w.http('Lock only test round', base + ':commit', 'POST', JSON.stringify({ writes: [{ update: { name: root + '/' + round, fields: { status: { stringValue: 'locked' } } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { exists: true } }] }), credential);
    w.edge(save.end, lock);
    const late = pick('Locked save'); w.edge(lock, late.start);
    const revoke = w.http('Revoke only test membership', base + ':commit', 'POST', JSON.stringify({ writes: [{ update: { name: root + '/' + paths[1], fields: { status: { stringValue: 'disabled' } } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { exists: true } }] }), credential);
    w.edge(late.end, revoke);
    const revoked = pick('Revoked save'); w.edge(revoke, revoked.start);
    const read = w.http('Read exact test result', base + ':batchGet', 'POST', JSON.stringify({ documents: [root + '/' + pool, root + '/' + round + '/picks/' + id] }), credential);
    w.edge(revoked.end, read);
    const inspect = w.code('Verify fixture owner before cleanup', `const body=$json.body||[];const owner=body.find(x=>x.found?.name===${JSON.stringify(root + '/' + pool)})?.found;if($json.statusCode!==200||owner?.fields?.release_fixture?.stringValue!==${JSON.stringify(id)})throw Error('Refusing fixture cleanup without exact owner marker');const saved=body.find(x=>x.found?.name===${JSON.stringify(root + '/' + round + '/picks/' + id)})?.found;return [{json:{ok: Boolean(saved)&&$('Valid save result').first().json.ok===true&&$('Locked save result').first().json.httpStatus===422&&$('Revoked save result').first().json.httpStatus===403,fixture:${JSON.stringify(id)}}}];`);
    w.edge(read, inspect);
    const cleanup = w.http('Delete only exact fixture documents', base + ':commit', 'POST', JSON.stringify({ writes: [...paths, round + '/picks/' + id].map(path => ({ delete: root + '/' + path })) }), credential);
    w.edge(inspect, cleanup);
    const finish = w.code('Acceptance summary', `if($json.statusCode!==200||$json.body?.writeResults?.length!==7)throw Error('Fixture cleanup was not confirmed');const result=$('Verify fixture owner before cleanup').first().json;return [{json:{ok:result.ok,fixture:result.fixture,cleaned:true,scope:'Native engine and live Firestore storage; not a signed-in public webhook test'}}];`);
    w.edge(cleanup, finish);
    return w.finish();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify([buildPickAcceptance()]));
