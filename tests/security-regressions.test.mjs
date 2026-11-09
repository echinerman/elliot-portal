import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { checkSecurityRollout } from '../scripts/preflight-security-rollout.mjs';

test('profile loading pins document ID after untrusted fields and every Edit attribute is escaped', () => {
    const source = readFileSync('admin-app.js', 'utf8');
    assert.match(source, /users\.push\(\{ \.\.\.defaultSharedUser[^\n]+\.\.\.data, id: item.id \}\)/);
    assert.match(source, /data-edit-user="\$\{escapeAttribute\(user.id\)\}"/);
    assert.doesNotMatch(source, /data-edit-user="\$\{user.id\}"/);
});
test('merge rejects two licensed profiles before any writes and safe merge is transactional', async () => {
    const source = readFileSync('admin-app.js', 'utf8').match(/async function executeMerge\(\) \{[\s\S]*?(?=function bindStrong8kForms)/)[0];
    const run = async licenses => {
        const writes = [], notices = [];
        const records = { 'users/source': { full_name: 'Source' }, 'users/target': { full_name: 'Target' },
            'strong8k_profiles/source': { licenses: [{ id: 'source-license' }] }, 'strong8k_profiles/target': { licenses } };
        const transaction = { get: async path => ({ exists: () => path in records, data: () => records[path] }),
            set: (...args) => writes.push(args), update: (...args) => writes.push(args) };
        const context = { db: {}, mergeState: { sourceId: 'source', targetId: 'target', conflicts: [] }, state: { users: [] },
            doc: (_, ...parts) => parts.join('/'), runTransaction: async (_, work) => work(transaction), APP_IDS: { STRONG8K: 'strong8k' },
            showToast: message => notices.push(message), loadAdminData: async () => {}, closeMergeModal: () => {} };
        await vm.runInNewContext(source + '\nexecuteMerge()', context);
        return { writes, notices };
    };
    const blocked = await run([{ id: 'target-license' }]); assert.equal(blocked.writes.length, 0); assert.match(blocked.notices[0], /Both profiles have licenses/);
    const allowed = await run([]); assert.equal(allowed.writes.length, 3); assert.equal(allowed.writes[0][1].licenses[0].id, 'source-license');
});
test('dead legacy rules renderer is removed and conversation opening only refreshes the selected person', () => {
    assert.doesNotMatch(readFileSync('portal-app.js', 'utf8'), /getPoolRulesSourceTextLegacy|buildPoolRulesMarkupLegacy|renderPoolRulesSectionLegacy/);
    const body = readFileSync('user-editor.js', 'utf8').match(/async function startConversation\(userId\)[\s\S]*?\/\/ Read private history/)[0];
    assert.doesNotMatch(body, /reloadAdminData/); assert.match(body, /getDoc\(doc\(db, 'users', userId\)\)/);
});

test('rollout fails closed without an operator role, verified links, backups and a tested endpoint', () => {
    const now = Date.parse('2026-11-08T12:00:00Z');
    const evidence = { projectId: 'elliotvip', accounts_complete: true, operator: { uid: 'operator', role: { platform_admin: true } },
        captured_at: new Date(now).toISOString(),
        users: [{ id: 'u', email: 'u@example.com', deleted: false, auth_uid: 'u' }, { id: 'operator', deleted: false }], identities: [{ uid: 'u', email: 'u@example.com', emailVerified: true }, { uid: 'operator' }],
        links: [{ id: 'u', account_id: 'u', email: 'u@example.com' }], restore_tested: true, pick_endpoint_tested: true, picks_inventory_complete: true, deadlines: ['2026-11-10T00:00:00Z'],
        backups: Object.fromEntries(['firestore', 'n8n_database', 'n8n_encryption_key'].map(key => [key, { verified_at: new Date(now).toISOString() }])) };
    assert.equal(checkSecurityRollout(evidence, now).ready, true);
    for (const patch of [{ operator: {} }, { accounts_complete: false }, { identities: [] }, { backups: {} }, { restore_tested: false }, { pick_endpoint_tested: false }]) {
        assert.equal(checkSecurityRollout({ ...evidence, ...patch }, now).ready, false);
    }
    assert.equal(checkSecurityRollout(evidence, now + 49 * 3600000).ready, false);
});
