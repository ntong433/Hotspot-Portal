# Post-onboarding repair report

Date: 2026-10-22

## Root causes

1. Router onboarding persisted the Router and NetworkDevice connection, but did not persist service-specific device roles or capability states. Module queries therefore inferred roles inconsistently from the legacy `type` and JSON capability array.
2. The dynamic `/admin/modules/[module]` route rendered one generic capability registry for unrelated products. Captive Portal Designer, PPPoE, RADIUS, CPE, reports and other routes therefore displayed permanent FOUNDATION/PLANNED copy even when application data or MikroTik discovery was available.
3. Access-point and sector views used legacy type/capability checks instead of one canonical device identity with reusable roles. Connector draft state was also displayed beside directly managed devices in a way that looked like a device-health dependency.
4. Successful connection verification refreshed basic Router fields but did not reconcile every dependent module or persist an actionable operational-readiness checklist.
5. Captive portal template persistence, RouterOS-compatible file generation, versioning, upload verification, activation and rollback were absent.

## Repairs

- Added tenant-scoped `DeviceRoleAssignment`, `DeviceCapabilityState`, `DeviceActivationCheck`, `CaptivePortalTemplate` and `CaptivePortalTemplateVersion` records.
- Added idempotent RouterOS capability reconciliation. Rediscovery upserts roles on the existing NetworkDevice and never creates duplicate hardware.
- Added the central device overview and common device navigation.
- Added real HotSpot discovery/setup, bandwidth, connected-client, operational-activation and captive-portal pages.
- Replaced the generic module route with specific topology, monitoring, voucher, PPPoE, RADIUS, CPE, reporting and SaaS-ledger pages.
- Added safe HotSpot change planning that recognizes JaySoln/wifi1/brMgmt as the protected management path and JayyTech/wifi2/bridgeLocal as the customer target. Applying remains approval-, backup- and alternate-access-gated.
- Added versioned RouterOS portal assets, validation, export, backup-before-deploy, byte-for-byte read-back verification and rollback. Deployment remains gated until a HotSpot exists and the least-privilege provisioning group has the required RouterOS file policy.
- Added a 16-step readiness checklist based on observable RouterOS, Paystack, SMTP, voucher and session evidence.

## Live Water Well 8 result

Canonical NetworkDevice: `cmviqvlfd00049497cg5qs0qx`

Router: `cmviqvlfl00059497pp3w5umn`

Read-only synchronization on 2026-10-22 confirmed RouterOS 7.24.5, trusted HTTPS REST, internet-gateway routing, two Wi-Fi radios and monitoring. The device is represented once with Router, Internet Gateway, Access Point, Sector Access Point, HotSpot Gateway, Captive Portal Host, PPPoE Gateway, Bandwidth Enforcer and Monitoring Target roles. Role status distinguishes operational services from services requiring setup.

## Genuine remaining dependencies

- No RouterOS HotSpot server or non-default package profiles currently exist.
- JayyTech still needs the reviewed customer addressing/DHCP/NAT/isolation change plan applied by an administrator after alternate-access verification.
- Portal file deployment needs the dedicated provisioning group updated through a reviewed credential-rotation/onboarding script to include RouterOS `ftp` policy.
- A valid signed Paystack webhook has not yet been observed.
- Tenant SMTP is not configured and verified.
- The controlled Paystack test-mode purchase, RouterOS voucher creation, email delivery, actual customer HotSpot login and package-enforcement tests have not run.

These dependencies are shown as Configuration Required or Verification Pending. They are not reported as operational.
