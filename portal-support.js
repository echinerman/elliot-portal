import { validateSupportInput, validateSetupRequest } from './communications-model.mjs?v=20261113-setup';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';

export function bindPortalSupport({ auth, state, config }) {
    const form = document.getElementById('portal-support-form');
    const link = document.getElementById('contact-link');
    const status = document.getElementById('portal-support-status');
    const button = document.getElementById('portal-support-send');
    let requestId = '', previousPayload = '', pending = false;
    link.setAttribute('aria-controls', 'portal-support-form');
    link.setAttribute('aria-expanded', 'false');
    link.addEventListener('click', event => {
        if (!config.COMMUNICATIONS_ENABLED) return;
        if (pending) { event.preventDefault(); return; }
        event.preventDefault(); form.hidden = !form.hidden;
        link.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) {
            const select = document.getElementById('portal-support-license'); select.replaceChildren(new Option('Not about a particular license', ''));
            for (const license of state.strong8k.profile?.licenses || []) if (license.id) select.add(new Option(license.label || license.username_8k || 'License', license.id));
            document.getElementById('portal-support-subject').focus();
        }
    });
    document.getElementById('portal-support-cancel').addEventListener('click', () => {
        if (pending) return;
        form.hidden = true; link.setAttribute('aria-expanded', 'false'); link.focus();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault(); if (pending || !config.COMMUNICATIONS_ENABLED || !auth.currentUser) return;
        const values = { category: form.elements.category.value, licenseId: form.elements.licenseId.value,
            subject: form.elements.subject.value, body: form.elements.body.value };
        const fingerprint = JSON.stringify(values);
        if (fingerprint !== previousPayload) { requestId = crypto.randomUUID(); previousPayload = fingerprint; }
        try {
            const payload = validateSupportInput({ ...values, clientRequestId: requestId });
            pending = true; button.disabled = true; status.textContent = 'Sending your message...';
            [...form.elements].forEach(element => { element.disabled = true; });
            const response = await fetch(config.PORTAL_SUPPORT_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, idToken: await auth.currentUser.getIdToken() }), signal: AbortSignal.timeout(45000) });
            const result = await response.json();
            if (!response.ok || !result.ok) throw new Error(result.message || 'Your message could not be saved. Please retry.');
            status.textContent = 'Message received. Elliot will reply by email from info@goelliot.vip.';
            form.reset(); requestId = ''; previousPayload = '';
        } catch (error) {
            status.textContent = error.name === 'TimeoutError' ? 'We could not confirm receipt. Retry with the same message; it will not create a duplicate.' : error.message || 'Could not send. Retry or email info@goelliot.vip.';
        } finally { pending = false; [...form.elements].forEach(element => { element.disabled = false; }); }
    });
    onAuthStateChanged(auth, () => { form.reset(); form.hidden = true; requestId = ''; previousPayload = ''; status.textContent = ''; link.setAttribute('aria-expanded', 'false'); });
}

export function bindPortalSetup({ auth, state, config }) {
    const form = document.getElementById('new-license-form');
    const status = document.getElementById('new-license-status');
    const button = document.getElementById('new-license-send');
    const opener = document.getElementById('new-license-open');
    const packageSelect = form.elements.productId;
    let pending = false, generation = 0, openerTarget = opener, controller;
    let memory = {};
    const storageKey = uid => `goelliot-setup-${uid}`;
    const loadReceipt = uid => {
        try { return JSON.parse(sessionStorage.getItem(storageKey(uid)) || 'null') || memory; }
        catch { return memory; }
    };
    const saveReceipt = (uid, value) => {
        memory = value;
        try { sessionStorage.setItem(storageKey(uid), JSON.stringify(value)); } catch { /* In-memory retry protection still applies. */ }
    };
    const open = (productId = '', target = opener) => {
        if (pending) return;
        openerTarget = target;
        const previous = packageSelect.value;
        packageSelect.replaceChildren(new Option('Help me choose', ''));
        for (const product of state.strong8k.products) {
            if (product.source === 'canonical' && product.kind === 'renewal' && product.active) packageSelect.add(new Option(`${product.name} - ${config.CURRENCY_SYMBOL}${Number(product.price).toFixed(2)}`, product.id));
        }
        packageSelect.value = productId || previous;
        if (packageSelect.selectedIndex < 0) packageSelect.value = '';
        if (packageSelect.value !== previous) { delete button.dataset.received; button.textContent = 'Request setup'; }
        form.hidden = false; opener.setAttribute('aria-expanded', 'true');
        if (!button.dataset.received) status.textContent = config.COMMUNICATIONS_ENABLED ? '' : 'Setup requests are temporarily unavailable. Email info@goelliot.vip; no request has been sent.';
        button.disabled = !config.COMMUNICATIONS_ENABLED || button.dataset.received === 'true';
        document.getElementById('new-license-title').focus();
    };
    opener.addEventListener('click', () => open('', opener));
    document.getElementById('new-license-close').addEventListener('click', () => {
        if (pending) return;
        form.hidden = true; opener.setAttribute('aria-expanded', 'false'); openerTarget.focus();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (pending || !config.COMMUNICATIONS_ENABLED || !auth.currentUser || !form.reportValidity()) return;
        const uid = auth.currentUser.uid, currentGeneration = generation;
        pending = true; controller = new AbortController();
        let timer;
        try {
            const setupRequest = validateSetupRequest({ productId: packageSelect.value,
                preferredUsername: form.elements.preferredUsername.value.trim(), device: form.elements.device.value,
                notes: form.elements.notes.value, understandsSupport: form.elements.understandsSupport.checked });
            form.setAttribute('aria-busy', 'true');
            [...form.elements].forEach(element => { element.disabled = true; });
            button.textContent = 'Sending request...'; status.textContent = 'Saving your setup request...';
            // Only an ID and digest survive reload; no notes or username are stored in browser storage.
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(setupRequest)));
            const fingerprint = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
            const previous = loadReceipt(uid);
            const clientRequestId = previous.fingerprint === fingerprint ? previous.id : crypto.randomUUID();
            saveReceipt(uid, { id: clientRequestId, fingerprint });
            const payload = validateSupportInput({ subject: 'New license setup', body: 'Please help me get set up.', category: 'setup', licenseId: '', clientRequestId, setupRequest });
            const idToken = await auth.currentUser.getIdToken();
            if (generation !== currentGeneration) return;
            timer = setTimeout(() => controller.abort(), 45000);
            const response = await fetch(config.PORTAL_SUPPORT_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, idToken }), signal: controller.signal });
            const result = await response.json().catch(() => ({}));
            if (generation !== currentGeneration) return;
            if (!response.ok || !result.ok || !result.threadId || result.requestType !== 'new_license') throw new Error(result.message || 'We could not confirm the setup request. Keep your details and retry.');
            status.textContent = `Request received. Elliot will reply by email from info@goelliot.vip to ${auth.currentUser.email} to confirm setup and payment instructions. Nothing has been purchased or activated.`;
            button.textContent = 'Request received';
            button.dataset.received = 'true';
        } catch (error) {
            if (generation === currentGeneration) status.textContent = ['AbortError', 'TypeError'].includes(error.name) ? 'Receipt could not be confirmed. Keep your details and retry with the same information to avoid a duplicate.' : error.message || 'Could not confirm receipt. Keep your details and retry, or email info@goelliot.vip.';
        } finally {
            clearTimeout(timer);
            if (generation === currentGeneration) {
                pending = false; form.setAttribute('aria-busy', 'false');
                [...form.elements].forEach(element => { element.disabled = false; });
                button.disabled = button.dataset.received === 'true';
                if (!button.disabled) button.textContent = 'Request setup';
            }
        }
    });
    form.addEventListener('input', () => { if (!pending) { if (button.dataset.received) status.textContent = ''; delete button.dataset.received; button.disabled = !config.COMMUNICATIONS_ENABLED; button.textContent = 'Request setup'; } });
    onAuthStateChanged(auth, () => {
        generation++; controller?.abort(); pending = false; memory = {}; form.reset(); form.hidden = true;
        [...form.elements].forEach(element => { element.disabled = false; });
        form.removeAttribute('aria-busy'); status.textContent = ''; delete button.dataset.received;
        button.textContent = 'Request setup'; opener.setAttribute('aria-expanded', 'false');
    });
    return { open };
}
