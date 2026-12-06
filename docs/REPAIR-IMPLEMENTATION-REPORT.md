# Application repair and integration handoff

Date: 2026-10-22

## 1. Problems discovered and repaired

- Paystack processing existed, but no discoverable tenant configuration page existed. Keys could only come from environment variables.
- Payments were tenant-scoped but did not retain the exact merchant-key version used to initialize them. Paystack credentials are now versioned, and each new payment stores its merchant credential ID so key rotation does not break in-flight webhook verification.
- SMTP/email settings, delivery records, post-provisioning delivery and manual resend were absent.
- The router detail page had health/interface data, but the requested sector route, radio/client history, hardware catalog, signal diagnostics and diagnostic export were absent.
- The dashboard linked to filtered payment/job pages, but those pages ignored the filter parameters.
- The standalone worker relied on environment injection that Next.js performs for the web process; a direct `npm run worker` did not load the local `.env`. A bootstrap now loads `.env` only when the deployment has not already injected `DATABASE_URL`.
- Router onboarding lacked a complete WinBox-oriented visual guide and troubleshooting matrix.
- Integration secrets were described as environment-only even after the tenant credential model existed. Settings copy now reflects encrypted tenant storage.
- Incomplete PPPoE, RADIUS, CPE, topology, reports and captive-template modules remain visibly Planned/Foundation rather than presenting placeholder data as operational.

The complete page matrix is in [PAGE-AUDIT.md](PAGE-AUDIT.md).

## 2. Main files and modules changed

- Database: `prisma/schema.prisma`; migrations `20261021000500_payment_email_monitoring`, `20261021000600_version_payment_credentials`, and `20261021000700_stable_payment_credential_index`.
- Gateway/email actions: `src/actions/integrations.ts`.
- Paystack merchant binding: `src/lib/paystack.ts`, `src/actions/orders.ts`, and `src/app/api/paystack/webhook/route.ts`.
- SMTP and voucher messages: `src/lib/email.ts`, `src/lib/voucher-access-token.ts`, and the worker processors.
- Integration pages: `src/app/admin/(protected)/settings/integrations/...`.
- Sector monitoring: `src/app/admin/(protected)/network/devices/[deviceId]/sector-monitor/...`, `src/lib/hardware-catalog.ts`, and `src/app/api/network-devices/[deviceId]/diagnostics/route.ts`.
- Sampling/queue: `src/worker/index.ts`, `src/worker/processors.ts`, `src/worker/cli.ts`, and `src/lib/fulfillment.ts`.
- Navigation and ledgers: `src/lib/admin-menu.ts`, router pages, orders, jobs and settings.
- Onboarding guide: `src/app/admin/(protected)/router-onboarding/[onboardingId]/page.tsx`.

## 3. Paystack configuration

Open **Settings → Paystack gateway** or **Payments → Paystack settings**:

`/admin/settings/integrations/payment-gateways/paystack`

1. Select Test mode.
2. Paste the tenant's `pk_test_…` and `sk_test_…` keys.
3. Enable Paystack and save.
4. Select **Verify API credentials**. The secret is encrypted and will not be displayed again.
5. Copy the webhook and callback URLs only after `APP_URL` is the final public HTTPS origin.
6. Configure the webhook in the matching Paystack test integration.

The application continues to independently verify reference, status, amount, NGN currency, tenant and merchant key before fulfillment. ISP customer payments remain separate from the JayTech SaaS ledger.

## 4. Email delivery setup

Open **Settings → Email delivery**:

`/admin/settings/integrations/email-delivery`

1. Enter the SMTP hostname, port, sender identity and optional authentication username/password.
2. Use STARTTLS on port 587 or implicit TLS on the provider's documented TLS port. Certificate validation and TLS 1.2+ are enforced.
3. Enable delivery and save.
4. Send a test email to an administrator-controlled address.
5. Leave **Include the reusable password in email** enabled for the initial requested workflow, or disable it to use a signed voucher-access link that expires after 30 minutes.

Only an Active voucher that RouterOS has confirmed can be emailed. Failed email jobs retry without creating another voucher, and authorized staff can use **Resend** on the payment ledger.

## 5. Router onboarding

1. Open **Routers → Add MikroTik** at `/admin/network-devices/add/mikrotik`.
2. Select JayTech and Water Well 8, enter the exact RouterOS version (reported target: 7.24.5), management address `192.168.99.1`, and the Ubuntu connector/source CIDR.
3. Generate the unique script, review every preflight item and readable change, then download it.
4. Keep the working JaySoln/WinBox management session open and create a RouterOS backup.
5. Upload the `.rsc` through WinBox Files and import it in WinBox Terminal.
6. Export the public CA/certificate and store the trust material in the router record; TLS verification is never disabled.
7. Select **Verify authenticated HTTPS** and compare identity/model/version with WinBox.
8. Run read-only discovery before generating any configuration plan.

The generator is implemented in `src/lib/router-onboarding/script-generator.ts`; encrypted script download is served by `/api/router-onboarding/[onboardingId]/script`.

## 6. Sector monitoring

After a router has a NetworkDevice record, open:

`/admin/network/devices/[deviceId]/sector-monitor`

It presents persisted RouterOS data for hardware health, interfaces, live WiFi radios, associated clients, HotSpot/customer matching, signal groups, CPU/client/throughput history, current alerts and installation notes. The mANTBox's 12 dBi (2.4 GHz) and 15 dBi (5 GHz) antenna gains come from the maintained fixed hardware catalog and are not represented as live measurements.

The worker schedules lightweight monitoring every 30 seconds. Full configuration discovery remains less frequent. Unsupported RouterOS metrics display N/A.

## 7. API endpoints

- `POST /api/paystack/webhook` — raw-body signed Paystack events, exact merchant-key verification and idempotent queueing.
- `GET /api/network-devices/[deviceId]/diagnostics` — authenticated, tenant-scoped JSON diagnostic export without management secrets.
- `GET /api/router-onboarding/[onboardingId]/script` — authorized encrypted-script delivery.
- `GET /api/health/live` and `GET /api/health/ready` — process/database health.
- Existing outbound connector endpoints remain at `/api/connectors/v1/heartbeat` and `/api/connectors/v1/jobs...`.

Settings use authenticated Next.js Server Actions instead of public configuration APIs.

## 8. Verification completed

- Prisma: seven migrations applied; schema drift is zero.
- TypeScript: passed.
- ESLint: passed.
- Unit tests: 17/17 passed across six files.
- Production build: passed; all expected routes were generated.
- Production dependency audit: zero production vulnerabilities.
- Runtime: `/api/health/live` 200 and `/api/health/ready` 200.
- Authenticated navigation: admin login 303 followed by 29/29 sidebar destinations returning 200.
- Security smoke checks: forged Paystack webhook 401, unauthenticated diagnostics 401, invalid voucher token 404.
- Worker: running and processing durable expiry jobs successfully.

## 9. Remaining external dependencies

The database currently contains no onboarded Router/NetworkDevice records, no tenant Paystack credential and no tenant SMTP credential. Therefore no claim is made that the following live tests passed:

- Trusted HTTPS REST access from Ubuntu to `192.168.99.1`.
- Real identity/radio/client telemetry from the mANTBox.
- Script import and safe test HotSpot-user create/remove.
- Paystack test checkout/webhook using the tenant's real test account.
- SMTP delivery through the chosen provider.
- Actual JayyTech phone captive-portal login and aggregate 10/3 Mbps, 100 GB, three-device enforcement.

The public portal/webhook also needs a publicly reachable HTTPS origin. For the pilot, use an operator-approved outbound HTTPS tunnel or a public reverse proxy that exposes only customer/payment routes. Keep `/admin`, RouterOS REST, WinBox and private connector management off the public internet. `deploy/Caddyfile.example` is the starting reverse-proxy policy.

## 10. Real end-to-end Paystack and RouterOS test

1. Set `APP_URL` to the public HTTPS customer/payment origin and restart web/worker.
2. Restrict the public proxy to portal, registration, login, checkout, callback, voucher-link and Paystack-webhook routes. Confirm `/admin` and RouterOS remain private.
3. Configure and verify Paystack test credentials in the tenant settings page; add the displayed webhook URL in Paystack.
4. Configure and successfully test SMTP.
5. Onboard the mANTBox through `192.168.99.1` with trusted TLS and verify it shows Online.
6. Run discovery and confirm a reviewed RouterOS HotSpot profile named `home-connect-100gb` exists with aggregate `3M/10M`, `shared-users=3`, and compatible quota behavior.
7. Register a new customer through the public portal and select **Home Connect 100 GB**.
8. Complete a Paystack test payment. Observe `Payment Verified → Paid Pending Provisioning → Provisioning → Fulfilled`, then `Voucher Active`, then `Email Sent`.
9. In WinBox, confirm the generated username, `jaytech:<voucherId>` marker, profile, shared-user limit, quota and expiry scheduler.
10. From an unauthenticated phone on JayyTech, log in with the delivered eight-character password.
11. Test three simultaneous devices, reject a fourth, measure combined 10/3 Mbps and confirm one shared 100 GB counter.
12. Interrupt RouterOS and SMTP separately and confirm job retries do not create a second voucher or HotSpot account.

Record test date, RouterOS version, Paystack reference, device MACs, RouterOS counters and evidence before declaring the Bonny pilot operational.
