import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createFixtureServer } from './communications-browser-server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = createFixtureServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const root = `http://127.0.0.1:${server.address().port}`;
try {
    const page = await browser.newPage();
    page.on('dialog', dialog => dialog.accept());
    await page.route('**/__fixture/firebase.js', async route => {
        const response = await route.fetch();
        let body = await response.text();
        body = body.replace('export const getDocs = async ref => snapshot(ref);', 'export const getDocs = async ref => { (window.auditReads ||= []).push(ref.path); return snapshot(ref); };');
        body += '\ndata.set("users/audit-person",{id:\'x"><img src="audit-missing" onerror="window.auditXss=1"><span data-tail="\',full_name:"Synthetic person",email:"audit@example.com"});';
        await route.fulfill({ response, body });
    });
    await page.goto(root + '/admin.html');
    await page.locator('[data-edit-user="audit-person"]').waitFor();
    assert.equal(await page.evaluate(() => window.auditXss), undefined);
    assert.equal(await page.locator('#users-table-body img').count(), 0);
    const reads = await page.evaluate(() => window.auditReads.length);
    await page.locator('#users-table-body [data-start-prospect="fixture-admin"]').click();
    await page.locator('#prospect-body').waitFor();
    assert.equal(await page.evaluate(() => window.auditReads.length), reads, 'starting a conversation must not reload the full directory');
    await page.goto(root + '/admin.html?reset=1');
    await page.locator('#users-table-body tr').first().waitFor();
    await page.evaluate(() => {
        window.fixtureData.set('strong8k_renewal_request_locks/fixture-admin--fixture-license', { request_id: 'fixture-renewal' });
    });
    await page.locator('[data-ops-filter="payment"]').click();
    await page.locator('[data-ops-expand]').click();
    await page.locator('[data-close-renewal][data-status="cancelled"]').click();
    await page.waitForFunction(() => window.fixtureData.get('strong8k_renewal_requests/fixture-renewal').status === 'cancelled');
    assert.equal(await page.evaluate(() => window.fixtureData.has('strong8k_renewal_request_locks/fixture-admin--fixture-license')), false);
    assert.equal(await page.evaluate(() => [...window.fixtureData.keys()].filter(key => key.startsWith('communication_outbox/')).length), 0);
    const denied = await browser.newPage();
    await denied.route('**/__fixture/firebase.js', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()) + '\ndata.delete("roles/fixture-admin");' });
    });
    await denied.goto(root + '/admin.html');
    await denied.waitForFunction(() => document.getElementById('admin-access-title').textContent === 'Admin Access Not Granted');
    assert.equal(await denied.locator('#users-table-body tr:visible').count(), 0);
    console.log('PASS: stored-ID injection blocked, UID role required, single-profile compose refresh, atomic request cancellation and lock release. Synthetic only.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
