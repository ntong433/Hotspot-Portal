# Phased SaaS implementation plan

## Milestone 1 — Multi-tenant SaaS foundation

Status: **implemented foundation; infrastructure hardening remains**

- Tenant, site, device hierarchy and Bonny data migration.
- Platform and tenant roles with session-bound tenant context.
- Tenant predicates in admin/customer flows, jobs, reports and webhooks.
- Separate ISP customer-payment and JayTech SaaS ledgers.
- PostgreSQL RLS policies prepared for a least-privileged production runtime role.
- AdminLTE SaaS navigation, organization/site views and capability registry.
- Outbound connector heartbeat, job polling and result protocol.

Exit work: provision non-owner database roles, add tenant-switch UX for multi-membership staff, automate connector token issuance/rotation, penetration-test cross-tenant access, and add object-storage prefixes/policies when uploads are introduced.

## Milestone 2 — Bonny mANTBox onboarding and real status

Status: **software workflow implemented; hardware validation pending**

- MikroTik wizard, firmware gate, readable preview, encrypted script and audited download.
- Unique discovery/provisioning credentials and trusted CA workflow.
- Authenticated REST verification and capability/status synchronization.

Exit work: upgrade the observed RouterOS 7.20.8 to a reviewed fixed release, preserve the wired WinBox path, import the script, import the exported CA, and capture real identity/interfaces/health evidence.

## Milestone 3 — Safe RouterOS configuration and local portal

Status: **existing change-plan controls retained; portal designer planned**

- Continue backup-before-change, explicit approval, allow-listed resources and recovery-path requirements.
- Add versioned RouterOS HotSpot template rendering, preview, upload, backup and rollback.
- Validate mobile captive-network assistants and minimum offline login behavior.

## Milestone 4 — Paystack and Bonny commercial pilot

Status: **core flow retained; tenant credential onboarding and live tests pending**

- Keep exact amount/currency verification, signed webhooks, durable provisioning and collision-safe vouchers.
- Add tenant Paystack credential setup/validation and walled-garden test evidence.
- Complete physical speed/quota/device-count and outage acceptance tests.

## Milestone 5 — FreeRADIUS PPPoE

Status: **schema/contracts only**

- Deploy redundant FreeRADIUS nodes and per-site NAS secrets.
- Add tenant naming policies, pools/static IP/IPv6, profiles, accounting, reconciliation and outage policy.
- Enable Disconnect/CoA only per validated NAS capability.

## Milestone 6 — CPE adoption

Status: **inventory/adoption state model and adapter contracts only**

- Integrate GenieACS first for explicitly compatible TR-069 devices.
- Add vendor controllers independently; do not imply universal adoption.
- Require ownership proof, reviewed templates and confirmation for reboot/firmware/disruptive changes.

## Milestone 7 — Commercial readiness

Status: **billing data foundation only**

- SaaS checkout, invoices, renewals, entitlements, usage metering, trials and suspension automation.
- Self-service ISP onboarding, branding/domains, support tooling, exportable reports and compliance operations.
- High availability, disaster recovery, connector fleet management, audit retention and security review.
