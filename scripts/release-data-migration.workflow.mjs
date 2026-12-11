import { fileURLToPath } from 'node:url';
import { makeWorkflow } from '../infrastructure/n8n/communications.workflow.mjs';

export function migrationPlan(users, series) {
    const root = 'projects/elliotvip/databases/(default)/documents/';
    const writes = [];
    let flags = 0, deadlines = 0, archived = 0;
    const expected = {
        'round-2/series/avalanche-vs-wild': '2026-05-03T21:00',
        'round-2/series/habs-vs-sabres': '2026-05-05T19:00',
        'round-2/series/metro-division-final': '2026-05-02T20:05',
        'round-3/series/eastern-conference-final': '2026-05-21T20:00',
        'round-3/series/western-conference-final': '2026-05-21T20:00'
    };
    const patch = (doc, key, value) => {
        if (!doc.updateTime) throw new Error('Migration requires a current document version.');
        writes.push({ update: { name: doc.name, fields: { [key]: value } }, updateMask: { fieldPaths: [key] }, currentDocument: { updateTime: doc.updateTime } });
    };
    for (const doc of users) {
        if (!doc.name?.startsWith(root + 'users/') || doc.name.slice(root.length).split('/').length !== 2) throw new Error('Unexpected user document.');
        const fields = doc.fields || {};
        if (fields.deleted) { if (fields.deleted.booleanValue === true) archived++; continue; }
        if (Object.entries(fields).some(([key, value]) => /archiv|delet/i.test(key) && (value.timestampValue || value.stringValue || value.booleanValue === true)) || ['archived', 'deleted', 'disabled'].includes(fields.status?.stringValue)) throw new Error('Missing flag has archive metadata; manual review required.');
        patch(doc, 'deleted', { booleanValue: false }); flags++;
    }
    for (const doc of series) {
        const value = doc.fields?.lock_at?.stringValue;
        if (!value || /(Z|[+-]\d{2}:\d{2})$/i.test(value)) continue;
        const prefix = root + 'playoff_pools/nhl-playoff-pool-2026/rounds/';
        if (!doc.name?.startsWith(prefix) || expected[doc.name.slice(prefix.length)] !== value || doc.fields.status?.stringValue !== 'complete') throw new Error('Unreviewed timezone-less deadline; nothing was migrated.');
        // The five operator-confirmed May 2026 Toronto dates are all in daylight time.
        patch(doc, 'lock_at', { stringValue: value + '-04:00' }); deadlines++;
    }
    if (writes.length > 400) throw new Error('Migration exceeds this controlled release scope.');
    return { writes, flags, deadlines, archived };
}

export function buildDataMigration() {
    const w = makeWorkflow('goelliotDataMigration20261211', 'Release - Approved archive and Toronto deadline migration');
    const base = 'https://firestore.googleapis.com/v1/projects/elliotvip/databases/(default)/documents';
    const credential = { googleApi: { id: 'wuOeUnl3NuRU8gYA', name: 'Firebase - Strong8K Renewals' } };
    const trigger = w.node('Manual approved migration', 'manualTrigger', {});
    const users = w.http('Read current user versions', base + ':runQuery', 'POST', JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], limit: 1000 } }), credential);
    const series = w.http('Read current series versions', base + ':runQuery', 'POST', JSON.stringify({ structuredQuery: { from: [{ collectionId: 'series', allDescendants: true }], limit: 1000 } }), credential);
    const plan = w.code('Validate exact migration plan', migrationPlan.toString() + `\nconst u=$('Read current user versions').first().json;const s=$json;if(u.statusCode!==200||s.statusCode!==200||!Array.isArray(u.body)||!Array.isArray(s.body)||u.body.length>=1000||s.body.length>=1000)throw Error('Inventory is incomplete');return [{json:migrationPlan(u.body.filter(x=>x.document).map(x=>x.document),s.body.filter(x=>x.document).map(x=>x.document))}];`);
    const needed = w.condition('Changes needed', '={{ $json.writes.length > 0 }}');
    const commit = w.http('Commit only reviewed fields', base + ':commit', 'POST', '={{ {writes:$json.writes} }}', credential);
    const summary = w.code('Migration summary', `const plan=$('Validate exact migration plan').first().json;if(plan.writes.length&&($json.statusCode!==200||!$json.body?.commitTime||$json.body.writeResults?.length!==plan.writes.length))throw Error('Migration was not acknowledged; do not proceed');return [{json:{ok:true,flags:plan.flags,deadlines:plan.deadlines,preservedArchived:plan.archived,idempotent:plan.writes.length===0}}];`);
    w.edge(trigger, users); w.edge(users, series); w.edge(series, plan); w.edge(plan, needed);
    w.edge(needed, commit); w.edge(needed, summary, 1); w.edge(commit, summary);
    return w.finish();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify([buildDataMigration()]));
