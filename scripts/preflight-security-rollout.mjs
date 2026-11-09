import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Read-only gate: evidence is supplied privately, never committed with customer exports.
export function checkSecurityRollout(evidence, now = Date.now()) {
    const blockers = [];
    const operator = evidence.operator;
    if (!operator?.uid || operator.role?.platform_admin !== true) blockers.push('Verify the signed-in operator UID has a platform_admin role document.');
    if (evidence.projectId !== 'elliotvip' || evidence.accounts_complete !== true) blockers.push('Provide a complete elliotvip account/link inventory.');
    const users = new Map((evidence.users || []).map(user => [user.id, user]));
    const identities = new Map((evidence.identities || []).map(user => [user.uid, user]));
    if (!users.has(operator?.uid) || !identities.has(operator?.uid)) blockers.push('Match the operator role to a current Auth identity and profile.');
    const captured = Date.parse(evidence.captured_at);
    if (!Number.isFinite(captured) || now - captured > 15 * 60000 || captured > now) blockers.push('Use an inventory captured in the last 15 minutes.');
    for (const user of users.values()) {
        if (typeof user.deleted !== 'boolean') blockers.push(`Profile ${user.id} needs an explicit deleted flag before verified-email claim queries can find it.`);
        if (user.auth_uid && !identities.has(user.auth_uid)) blockers.push(`Profile ${user.id} has an unknown auth_uid. Review it manually.`);
    }
    for (const link of evidence.links || []) {
        const identity = identities.get(link.id), user = users.get(link.account_id);
        if (!identity?.emailVerified || !user || user.deleted || link.email !== identity.email || user.email !== identity.email || (user.auth_uid && user.auth_uid !== identity.uid)) {
            blockers.push(`Account link ${link.id} needs manual ownership review; do not automatically relink it.`);
        }
    }
    for (const kind of ['firestore', 'n8n_database', 'n8n_encryption_key']) {
        const backup = evidence.backups?.[kind];
        if (!backup?.verified_at || !Number.isFinite(Date.parse(backup.verified_at)) || now - Date.parse(backup.verified_at) > 48 * 3600000 || Date.parse(backup.verified_at) > now) blockers.push(`Verify a recent ${kind} backup and recovery instructions.`);
    }
    if (evidence.restore_tested !== true) blockers.push('Record a successful controlled backup recovery test.');
    if (evidence.pick_endpoint_tested !== true) blockers.push('Install and test the trusted pick endpoint before deploying the dependent portal/rules.');
    if (evidence.picks_inventory_complete !== true || (evidence.deadlines || []).some(value => value && (!/(Z|[+-]\d{2}:\d{2})$/i.test(value) || !Number.isFinite(Date.parse(value))))) blockers.push('Audit playoff deadlines and explicitly resolve legacy dates without timezone information.');
    return { ready: blockers.length === 0, blockers };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const filename = process.argv[process.argv.indexOf('--snapshot') + 1];
    if (!process.argv.includes('--snapshot') || !filename) {
        console.error('STOP: supply --snapshot with a private, verified operator/account/link/backup inventory. This script makes no production writes.');
        process.exitCode = 2;
    } else {
        try {
            if (statSync(filename).size > 5000000) throw new Error('Evidence file exceeds 5 MB.');
            const result = checkSecurityRollout(JSON.parse(readFileSync(filename, 'utf8')));
            console.log(JSON.stringify(result, null, 2));
            process.exitCode = result.ready ? 0 : 2;
        } catch (error) { console.error('STOP: ' + error.message); process.exitCode = 2; }
    }
}
