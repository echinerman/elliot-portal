import { validatePickSave } from '../../playoff-logic.js';

export async function runPlayoffPickOperation(args, io) {
    const user = args.identity?.users?.[0];
    const input = args.input;
    const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
    const fail = (message, status = 403) => { const error = new Error(message); error.status = status; throw error; };
    if (!user?.emailVerified || user.disabled || !safeId(user.localId) || !user.email) fail('Verify your email and sign in again.', 401);
    if (!input || !safeId(input.poolId) || !safeId(input.roundId) || Object.keys(input).some(key => !['poolId', 'roundId', 'entries'].includes(key))) fail('Invalid pick request.', 400);
    const root = 'projects/elliotvip/databases/(default)/documents';
    const base = 'https://firestore.googleapis.com/v1/' + root;
    const decode = value => value.stringValue ?? value.timestampValue ?? value.booleanValue ??
        (value.integerValue !== undefined ? Number(value.integerValue) : value.doubleValue !== undefined ? value.doubleValue :
            value.arrayValue ? (value.arrayValue.values || []).map(decode) : value.mapValue ? decodeFields(value.mapValue.fields || {}) : null);
    const decodeFields = fields => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decode(value)]));
    const encode = value => typeof value === 'string' ? { stringValue: value } : typeof value === 'boolean' ? { booleanValue: value } :
        typeof value === 'number' ? { doubleValue: value } : Array.isArray(value) ? { arrayValue: { values: value.map(encode) } } :
            value === null ? { nullValue: null } : { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } };
    const call = async (path, body) => {
        const response = await io.request({ url: base + path, method: 'POST', body });
        if (response.status !== 200) fail('Pick storage unavailable. Refresh and retry.', response.status === 409 ? 409 : 503);
        return response.body;
    };
    for (let attempt = 0; attempt < 3; attempt++) {
        const { transaction } = await call(':beginTransaction', {});
        if (!transaction) fail('Pick transaction could not be started.', 503);
        const read = async paths => {
            const result = await call(':batchGet', { documents: paths.map(path => root + '/' + path), transaction });
            return paths.map(path => {
                const raw = result.find(item => item.found?.name === root + '/' + path)?.found;
                return raw ? { ...decodeFields(raw.fields || {}), id: path.split('/').at(-1) } : null;
            });
        };
        try {
            const uid = user.localId, poolPath = `playoff_pools/${input.poolId}`, roundPath = `${poolPath}/rounds/${input.roundId}`;
            const [link] = await read([`account_links/${uid}`]);
            const accountId = link?.account_id || uid;
            if (!safeId(accountId) || (link && link.email !== user.email.toLowerCase())) fail('Account link needs administrator review.');
            const [account, membership, pool, member, round, previous] = await read([
                `users/${accountId}`, `users/${uid}/memberships/playoff-pool`, poolPath, `${poolPath}/members/${uid}`, roundPath, `${roundPath}/picks/${uid}`
            ]);
            if (!account || account.deleted || account.email?.toLowerCase() !== user.email.toLowerCase() || (account.auth_uid && account.auth_uid !== uid) || membership?.status !== 'active' || pool?.status !== 'active' || !member || !round) fail('This account or pool is not available.');
            if (!String(member.team_name || '').trim()) fail('Save your team name first.', 400);
            const rawSeries = await call('/' + roundPath + ':runQuery', { transaction, structuredQuery: { from: [{ collectionId: 'series' }], limit: 17 } });
            const series = rawSeries.filter(item => item.document).map(item => ({ ...decodeFields(item.document.fields), id: item.document.name.split('/').at(-1) }));
            let entries;
            try { entries = validatePickSave({ round, series, entries: input.entries, previous: previous || {}, now: io.now }); }
            catch (error) { fail(error.message, 422); }
            const stamp = new Date(io.now).toISOString();
            const pick = { pool_id: input.poolId, round_id: input.roundId, entries, team_name: member.team_name,
                submitted_at: previous?.submitted_at || stamp, updated_at: stamp, round_total: previous?.round_total || 0 };
            const result = await call(':commit', { transaction, writes: [{ update: { name: `${root}/${roundPath}/picks/${uid}`, fields: encode(pick).mapValue.fields } }] });
            if (!result.commitTime || result.writeResults?.length !== 1) fail('Save outcome is unknown. Refresh your picks before retrying.', 503);
            return { ok: true };
        } catch (error) {
            // A pending native HTTP request is a replay pause, not a transaction failure.
            if (error.request) throw error;
            try { await call(':rollback', { transaction }); }
            catch (rollbackError) { if (rollbackError.request) throw rollbackError; }
            if (error.status === 409 && attempt < 2) continue;
            throw error;
        }
    }
}
