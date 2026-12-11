# elliot-portal

Private Firebase-backed customer portal and operator console. Static pages are hosted by GitHub Pages; credential-bearing endpoints and email workers run in n8n behind an exact-path Cloudflare Tunnel allowlist. No package install is required to serve the pages.

## Security release: rollout gate

### Combined Release: December 11, 2026

The combined onboarding and security release is deployed. GitHub Pages successfully published commit `9ee2799`; the dependent portal/admin JavaScript matches the live assets. Firestore rules were published through the signed-in console at 1:17 PM Toronto time and reloaded/copied back to verify the complete source matches the emulator-tested rules. The November preparation notes below are historical, not outstanding deployment blockers.

- Approved, version-guarded migrations normalized 33 missing `users.deleted` flags, preserved all seven archived profiles, and resolved the five reviewed completed-series deadlines as Toronto daylight time (`-04:00`). Read-back found zero missing/nonboolean archive flags.
- The fresh private inventory covers 41 profiles and all 31 visible Firebase Auth UID/email records, with no ownership mismatches, no account links, and the existing operator UID role confirmed. The console does not expose email-verification flags: those remain explicitly unknown. No temporary Auth credential scope was needed or added.
- Fresh private n8n/database/config/key and 327-document Firestore logical backups have off-VM copies. Isolated Postgres recovery verified 27 workflows and five encrypted credentials; isolated Firestore recovery compared all 327 document field payloads. The logical snapshot excludes Auth, indexes, rules and create/update metadata.
- Eight backend workflows are published and active. The exact `/webhook/playoff-picks` tunnel route was added without widening the allowlist. Outbound email and phone alerts were paused only for the controlled restart, after confirming zero in-flight claims; both original delivery flags were restored and read back as enabled.
- All 86 unit tests, synthetic onboarding/security browser tests, and today's actual Firestore-rules emulator checks pass. A disposable native live-Firestore test saved valid picks, rejected locked-round and revoked-membership writes, and confirmed cleanup. Public support/pick endpoints returned CORS preflight 204 and invalid-session 401. The private rollout checker returned `ready: true` with no blockers.
- Read-only live browser checks confirmed signed-in admin access and the new-license setup form, including Help me choose and no prerequisite license. No customer message, provider purchase or renewal was used as a test. A signed-in public pick-save round trip and a full live new-customer registration/claim remain untested; fixtures and emulator tests cover their storage/security behavior.

The audit-fix source requires coordinated backend, Firestore rules, and frontend deployment. Do not push the dependent pages to the live hosting branch before the backend is ready.

1. Verify the signed-in operator's **Firebase UID** has `roles/{uid}.platform_admin: true`. Email is no longer an admin fallback. Do not guess a UID or auto-promote matching email records.
2. Privately inventory Firebase Auth identities, `users`, `account_links`, and playoff round/series deadlines. Review links against verified email and any pinned `auth_uid`; resolve mismatches manually. Active profiles need explicit `deleted: false` for claiming queries. Do not reactivate archived profiles or bulk-relink accounts. Resolve timezone-less legacy deadlines with the operator; do not append `Z` to a local clock value.
3. Verify recent Firestore, n8n database, and n8n encryption-key backups and a controlled recovery test. Keep the exports and key outside this repository.
4. Run local unit, browser, and Firestore-emulator tests. Generate inactive backend bundles with `node infrastructure/n8n/playoff-picks.workflow.mjs`, `node infrastructure/n8n/strong8k-renewal-request.workflow.mjs`, and `node infrastructure/n8n/communications.workflow.mjs`. Install only the intended workflows, preserving native encrypted credentials and the existing runtime switches. Do not run the disabled initializer or acceptance reset against a live system.
5. Add only the `^/webhook/playoff-picks$` tunnel route, then test the new endpoint with a disposable profile/pool. Prove revoked/unverified users, late picks, changed locked series, and forged fields are rejected. No purchases or customer mail are needed. Use the existing allowlisted Strong8K endpoint for its read-only UID-role check.
6. Record evidence in a **private** JSON file and run `node scripts/preflight-security-rollout.mjs --snapshot <private-file>`. It must return `ready: true`. This is a read-only evidence checker, not an automatic live-state collector or migration. If evidence is unavailable, stop without changing production.
7. Only after that gate: publish the tested Firestore rules and dependent frontend in a short controlled release window. Direct customer pick writes are denied; the portal uses the trusted endpoint. Verify an operator, a verified customer, an archived account, and customer claiming. A rule deployment alone does not install the backend.

The evidence file needs `projectId`, `captured_at`, `accounts_complete`, `operator: {uid, role}`, `users: [{id,email,auth_uid,deleted}]`, `identities: [{uid,email,emailVerified}]`, `links: [{id,account_id,email}]`, `backups: {firestore,n8n_database,n8n_encryption_key}` with each `verified_at`, `restore_tested`, `pick_endpoint_tested`, `picks_inventory_complete`, and `deadlines` (ISO strings). Inventory must be fresh; backup verification must be within 48 hours. This evidence is operator-verified, not proof inferred from a filename.

## Live Preflight: November 9, 2026

- A fresh private n8n database/config/encryption-key backup is on the VM at `/opt/n8n/backups/security-release-20261109T142109Z`. The custom-format database dump restored successfully into an isolated test database: 19 workflows and 5 encrypted credentials. The temporary databases were removed. Archive integrity and encryption-key presence were checked without printing secrets. This is not a Firestore backup or a full application recovery test; an off-VM recovery copy remains outstanding.
- A manual, inactive `Security release - Read-only identity inventory` workflow reads projected fields through the existing native Firebase credential. Its private result stays on the VM, outside this repository. It found 41 profiles, no role documents, no account links, and 33 profiles missing `deleted`. Seven profiles are explicitly archived. No identities, roles, ownership links, or archive flags were changed.
- Operator bootstrap is now complete: Elliot clicked Save in the Firebase console, and read-back confirmed the verified operator UID's role document has boolean `platform_admin: true`. The existing profile matches the Auth-listed UID/email and has no conflicting `auth_uid`; its missing `deleted` flag remains part of the pending archive review. No other account was promoted.
- Firebase's Disaster Recovery page reports that editing point-in-time recovery and scheduled backups requires a plan upgrade. Billing was not enabled. The private n8n backup does not cover Firestore; choose an authorized Firestore snapshot/recovery method before release rather than treating the n8n restore test as database protection for the portal.
- All eight round deadline fields include timezone information. Of 15 series deadline fields, five contain timezone-less values and ten are empty. Resolve those five values with the operator before enabling strict saves; do not assume UTC.
- Auth inventory returned HTTP 403, `insufficient authentication scopes`. Complete verified identity review through the signed-in Firebase console or a separately authorized read-only Auth path. Do not silently widen the existing credential's scope.
- `Playoff - Verified pick save` (`goelliotPicks20261108`) was imported and read back as inactive. No public tunnel route was added, and no pick-save acceptance test has passed yet.
- Other than Elliot's explicitly saved admin-role document, production pages, published rules, existing active workflows, customer profiles, mail, and subscriptions are unchanged. The gate remains closed pending archive-flag review, deadline review, complete Auth inventory, Firestore backup/recovery, and endpoint acceptance.

## Behavior changes

- New customers verify their email before the portal creates or claims a profile. The no-access screen can resend verification. Existing unverified customers need the same verification step.
- Customers cannot edit IDs, email/ownership, archive state, pool money, points, or payout flags. Pool self-enrollment still creates unpaid records; only team-name fields can be self-edited later.
- The trusted pick endpoint keeps the existing pick-document shape and preserves stored admin eligibility/scoring fields. Open series remain editable; locked series must be unchanged. Deadlines use server receipt time and explicit timezones.
- Merges reject two licensed profiles, conflicting Strong8K fields, conflicting membership permissions, and ambiguous prior-history links. Allowed merges are transactional and retain a source-history link. Firebase Auth identities are not merged or relinked.
- Closing a manually completed or cancelled renewal request releases only its own duplicate lock in the same transaction. This does not process a renewal, issue a refund, or send mail. Audit historical orphan locks manually before releasing them.
- Renewal intake verifies the stored account and license, not client-provided credentials. Notification scanning persists a bounded page offset so old processed requests cannot permanently hide newer ones or exhaust n8n's replay limit.

## New-License Setup

### Deployment Preparation: November 13, 2026

Elliot selected the **combined onboarding and full security release**, superseding the standalone candidate. Do not publish `release/onboarding-only`. The combined branch remains gated on explicit archive/date decisions, fresh Auth ownership inventory, and public endpoint checks.

The native pick-storage acceptance exposed a replay bug: rejected operations could swallow a pending rollback request, leaving Firestore locks until transaction expiry. The pick and communications engines now distinguish replay pauses from errors and complete rollback before returning business-rule failures. Regression tests reproduce both missing-rollbacks. After the fix, a native n8n test against disposable live Firestore records passed a valid pick save, locked-round rejection (422), revoked-membership rejection (403), and acknowledged fixture cleanup. The earlier stalled fixture was separately owner-verified and cleaned. These checks exercise native engine/storage integration, not a signed-in public webhook round trip.

All 83 unit tests and the actual Firestore security-rules emulator pass. The current pick workflow and combined support candidate (`goelliotSupportSec20261113`) are imported inactive; the existing production support worker is unchanged. The reviewed 33 missing archive flags and five completed-series timezone-less dates have not been migrated, and the Firebase credential scope has not been expanded while decisions are pending.

- A standalone candidate was prepared in `artifacts/onboarding-release` on `release/onboarding-only`, based on deployed commit `04eab70`. It is retained as an unpublished reference only; Elliot selected the combined release instead.
- A fresh n8n/config/key backup at `/opt/n8n/backups/onboarding-release-20261113T145049Z` passed isolated Postgres restore (21 workflows, 5 encrypted credentials). An off-VM recovery copy is in the operator-only local backup directory outside this repository.
- The read-only native snapshot helper captured 327 Firestore documents at `2026-11-13T14:57:41.770Z`. The off-VM file's SHA-256 matched the VM copy. All 327 document-field payloads then restored and compared successfully in a fresh loopback emulator, which was shut down afterward. This logical snapshot excludes Auth, indexes, rules, and create/update metadata; it is not a managed Firestore export. No billing upgrade was made.
- n8n's CLI could not serialize the large snapshot execution history; the completed native file output, not CLI stdout, supplied the validated snapshot. No execution payloads were enabled. The inactive helper and private recovery files remain on the VM.
- The standalone support candidate is imported as `goelliotSetupCandidate20261113`, inactive. A separate native n8n synthetic acceptance run passed setup intake, linked credits and duplicate protection with zero external writes. The existing production support worker remains active and unchanged. No customer mail or subscription changes were used as tests.

No-license profiles now offer Get set up instead of the renewal license picker. Existing customers retain renewal and can explicitly Request another license. Neither path classifies a profile as a prospect or changes licenses automatically. Help me choose requires neither a package nor a preferred username.

The inline form submits a `setupRequest` through the existing authenticated support endpoint. The backend verifies the account and canonical Strong8K membership, checks any chosen canonical package, and derives price, duration and credits from the stored product. The existing conversation stores `request_type: new_license` and `setup_request`; its body and admin context explain manual fulfillment and `payment_status: not_requested`. Existing inbox notification/reply/status tools are reused. No provider add-device call, payment approval, customer-readable order tracker, or new Firestore access rule is introduced.

Same-details retries reuse a per-account request ID, including after reload in the same browser tab. Session storage contains only an ID and SHA-256 payload digest, never the entered notes/username. Form contents survive errors and closing/reopening, but are not restored after reload. The success receipt requires the backend's `requestType: new_license`, so an older support worker cannot silently claim structured intake succeeded. Inactive or deleted products are rejected unless the request was already durably received.

Deploy the generated **Portal support message** worker before the dependent pages. It embeds the updated model and database code at generation time. Do not replace/activate unrelated workers, run setup initializers, or merge the pending security branch into live hosting incidentally. The existing audit release gate still applies. Validate with synthetic profiles first; no real mail or purchases are required for regression tests.

```powershell
node --test tests/communications.test.mjs
node tests/new-client-browser.mjs
```

## Regression Commands

```powershell
node --test tests/*.test.mjs
node tests/security-browser.mjs
node tests/prospect-browser.mjs
node tests/prospect-tracking-browser.mjs
node tests/communications-browser.mjs
node tests/auth-browser.mjs
```

Browser checks use synthetic loopback Firebase fixtures and require Playwright plus Edge. The real-rules regression requires a local Firestore emulator at `FIRESTORE_EMULATOR_HOST=127.0.0.1:8087`, `@firebase/rules-unit-testing`, and `firebase`; run `node tests/communications-rules-emulator.mjs`. These tests never fall back to production. `NODE_PATH` may point at an existing test/runtime installation; there are no new production dependencies.
