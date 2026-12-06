# SaaS and multi-tenant repository audit

Audit date: 2026-10-21

## Baseline findings

The original pilot was structurally single-tenant even though it already had sound payment verification, durable jobs and RouterOS safety controls.

| Boundary | Previous assumption | Resolution in this milestone |
| --- | --- | --- |
| Identity | One global administrator role | Global `PlatformRole` is separate from per-tenant `TenantMembership.role`; the session records its authorized active tenant. |
| Data | Customer emails, plan slugs, voucher names and settings were globally scoped | Tenant-owned tables now contain `tenantId`; natural uniqueness is tenant-scoped where appropriate. Existing rows are backfilled into `bonny-pilot`. |
| Network | Router was the hierarchy root | `Tenant → Site → NetworkDevice → Router/service` is explicit. Connector and CPE/RADIUS foundations reference the same site boundary. |
| API/actions | Admin queries used raw record IDs | Protected pages and server actions derive `tenantId` from the authenticated session and include it in lookup predicates. Browser-supplied tenant IDs are not authorization evidence. |
| Worker | Jobs could operate without a tenant | Every job has a tenant. Connector jobs also carry a connector identity; the central worker does not claim connector-owned work. |
| Webhooks | One global Paystack secret and event stream | A payment reference resolves the tenant before signature verification. Cloud tenants require encrypted tenant credentials; private self-hosted mode may use its deployment environment. |
| Revenue | ISP subscriber payments were the only ledger | ISP `Payment` records and platform `SaasPayment` records are separate models linked to different invoices and business purposes. |
| Router integrations | RouterOS client was the implied universal router contract | Capability manifests and `RouterAdapter`, `HotspotAdapter`, `PPPoEAdapter`, `CPEProvisioningAdapter`, `MonitoringAdapter` and access-point contracts isolate vendor differences. |
| TLS/bootstrap | Existing API credentials were required | The MikroTik wizard creates a tenant/site-bound onboarding record and a reviewable, unique, idempotent `.rsc` script. Generated secrets are encrypted and omitted from preview/log metadata. |

## Tenant isolation rules

1. The active tenant comes from the authenticated admin/customer session, never from a form field.
2. A selected site, connector, router, subscription or job must match that session tenant in the same database predicate.
3. Workers derive scope from `Job.tenantId` and re-check payload targets against it.
4. Connector bearer credentials resolve exactly one connector, site and tenant; heartbeat/job bodies contain no trusted tenant selector.
5. Paystack webhooks resolve the tenant from a globally unique internal payment reference before validating with that tenant's secret.
6. Files/scripts must be retrieved through a tenant-authorized record. Onboarding scripts are stored encrypted and are returned with `no-store`.
7. Reports and dashboard aggregates always include the tenant predicate.

The migration enables PostgreSQL RLS policies on tenant tables for least-privileged reporting/runtime roles. The current Compose database owner bypasses RLS by PostgreSQL design, so RLS is defense-in-depth—not a replacement for server authorization. A production SaaS deployment should use a non-owner runtime role, set `app.tenant_id` in scoped transactions, validate the complete workload, and then consider `FORCE ROW LEVEL SECURITY`.

## Router onboarding security review

- RouterOS REST remains HTTPS-only.
- RouterOS versions below `7.24.3` are blocked by the advisory baseline reviewed on 2026-10-21. The previously observed `7.20.8` must be upgraded before REST bootstrap.
- The generated script uses unique discovery and provisioning accounts. Discovery receives `read,api,rest-api`; provisioning additionally receives the limited write/test access required by approved operations.
- Source address restrictions exist on both service accounts and `www-ssl`.
- A dedicated private CA/server certificate is generated only when absent. The public CA is exported for import into the connector trust store.
- Plain HTTP is disabled. Existing WinBox identities and service configuration are preserved.
- Initial bootstrap does not alter Ethernet, SFP, bridges, Wi-Fi, DHCP, WAN, NAT, firewall rules, HotSpot or PPPoE.
- A router is not marked connected until authenticated HTTPS REST returns identity/resource data.

## Known incomplete integrations

These are represented by contracts/data models but deliberately remain marked **PLANNED**:

- FreeRADIUS deployment, accounting reconciliation, Disconnect and CoA.
- GenieACS TR-069, TR-369/USP and vendor controller integrations.
- Captive portal template upload/versioning/rollback.
- Automatic SaaS collection, tenant suspension automation and self-service onboarding.
- Multi-vendor device provisioning beyond the implemented MikroTik HTTPS REST adapter.

No compatibility claim is made until the relevant vendor controller, firmware, network isolation and real device acceptance tests pass.
