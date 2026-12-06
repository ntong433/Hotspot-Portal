# JayTech ISP Manager page-by-page audit

Audit date: 2026-10-22. Scope: repository routes, AdminLTE navigation, server actions, PostgreSQL access, tenant authorization and truthful integration state. “Operational” means the repository path is implemented; it does not imply a live Paystack, SMTP or RouterOS hardware test.

| Page / module | Route | Expected functionality | Audit finding | Repair / disposition | Status | Test target |
|---|---|---|---|---|---|---|
| Operations dashboard | `/admin` | Tenant KPIs and drill-downs | Real tenant queries; links existed | Confirmed KPI URLs; repaired target filters in orders/jobs | Operational | Authenticated 200; filters return scoped rows |
| SaaS Administration | `/admin/modules/saas-administration` | Platform tenant controls | Foundation summary only | Retained truthful foundation state; super-admin guard | Foundation | Unauthorized tenant admin receives not-found |
| ISP Organizations | `/admin/organizations` | Tenant identity, branding, limits | Read-only real tenant data | Preserved; write workflow remains commercial milestone | Foundation | Tenant-scoped query |
| Sites / POPs | `/admin/sites` | Site/device/connector hierarchy | Real inventory, read-only | Preserved; no fabricated discovery | Foundation | Tenant-scoped query |
| Routers | `/admin/routers` | Inventory, add router, status | Functional; no sector-monitor link | Added direct Sector Monitor action | Operational | Authenticated 200 |
| Add MikroTik | `/admin/network-devices/add/mikrotik` | Tenant/site assignment and onboarding method | Functional script/existing-credential flow | Preserved tenant/site and firmware guards | Operational, hardware pending | Script tests; live router pending |
| Onboarding review | `/admin/router-onboarding/[onboardingId]` | Preflight, preview, script, WinBox guidance, verify | Script and preview worked; graphical instructions incomplete | Added step cards, TLS/WinBox recovery and troubleshooting | Operational, hardware pending | Tenant-scoped route; live import pending |
| Router detail | `/admin/routers/[routerId]` | Identity, discovery, configuration plan, backups | Real RouterOS data only | Added Sector Monitor entry point | Operational, hardware pending | Tenant-scoped route |
| Change plans | `/admin/change-plans` and `/admin/change-plans/[planId]` | Review, approval, backup and allow-listed apply | Functional approval boundary | Preserved explicit `APPROVE` and alternate-access controls | Operational, hardware pending | Unit tests + hardware apply pending |
| Sector Monitor | `/admin/network/devices/[deviceId]/sector-monitor` | Hardware, live radios/clients, history, alerts, coverage notes | Missing | Added persisted 30-second samples, fixed-vs-live radio values, clients, signal groups, charts, alerts, installation data and diagnostics export | Operational, live data pending | Authenticated 200; RouterOS poll pending |
| Wireless client detail | `/admin/network/devices/[deviceId]/sector-monitor/clients/[mac]` | Association details and confirmed disconnect | Missing | Added tenant-scoped detail/history and explicit disconnect confirmation | Operational, live data pending | Hardware client pending |
| Access Points | `/admin/modules/access-points` | Capability-aware AP inventory | Capability summary only | Retained truthful foundation state | Foundation | Authenticated 200 |
| Network Topology | `/admin/modules/network-topology` | Site/device topology | Hierarchy exists; renderer absent | Retained truthful foundation state | Foundation | Authenticated 200 |
| Monitoring index | `/admin/modules/monitoring` | Monitoring capability summary | Generic foundation copy | Updated to reference operational MikroTik sector sampling | Foundation | Authenticated 200 |
| HotSpot | `/admin/network` | Radios, active sessions, disconnect | Real synchronized records | Preserved; no mock sessions | Operational, hardware pending | Authenticated 200 |
| PPPoE | `/admin/modules/pppoe` | Subscriber/NAS management | Database foundation only | Retained explicit planned state; no false FreeRADIUS claim | Planned | Authenticated 200 |
| RADIUS / AAA | `/admin/modules/radius-aaa` | NAS, accounting, CoA | Database foundation only | Retained explicit planned state | Planned | Authenticated 200 |
| Captive Portal Designer | `/admin/modules/captive-portal-designer` | Versioned RouterOS template deployment | Not implemented | Retained explicit planned state; application does not claim to host RouterOS authentication | Planned | Authenticated 200 |
| CPE Management | `/admin/modules/cpe-management` | Inventory and supported adoption adapters | Database foundation only | Retained explicit planned/unsupported state | Planned | Authenticated 200 |
| CPE Adoption Queue | `/admin/modules/cpe-adoption-queue` | Reviewed adoption workflow | Database foundation only | Retained explicit planned state | Planned | Authenticated 200 |
| Customers | `/admin/customers` | Search real registered customers | Functional and tenant-scoped | Preserved | Operational | Authenticated 200 |
| Service Plans | `/admin/plans` | List/create editable plans | Functional; server-side price/limit validation | Preserved | Operational | Form/action test |
| Vouchers | `/admin/modules/vouchers` | Voucher status module | Generic module page | Operational data exists but dedicated table remains incomplete | Partial | Must not claim full voucher admin UI |
| Subscriptions | `/admin/subscriptions` | Status filter, usage, suspension | Functional and tenant-scoped | Confirmed dashboard status filter | Operational, hardware pending | Authenticated 200 |
| Payments | `/admin/orders` | Payment/provisioning/email ledger | Functional ledger; no integration link/email state | Added Paystack/SMTP links, discrete verified/provisioning/active/email states and resend action; repaired KPI filters | Operational, credentials pending | Authenticated 200; live Paystack pending |
| Paystack settings | `/admin/settings/integrations/payment-gateways/paystack` | Tenant keys, health, endpoints, webhook/transaction logs | Missing | Added encrypted secret storage, mode checks, API verification, copyable endpoints and credential-bound payments | Operational, credentials pending | Mock/unit/build; live test pending |
| Email Delivery | `/admin/settings/integrations/email-delivery` | Tenant SMTP, TLS, test and logs | Missing | Added encrypted SMTP auth, connection verification, test message, delivery logs and credential/link modes | Operational, credentials pending | Build; live SMTP pending |
| Reports | `/admin/modules/reports` | Financial/usage reports | Summary only | Retained foundation state | Foundation | Authenticated 200 |
| SaaS Billing | `/admin/modules/saas-billing` | Separate platform ledger | Separate models exist; collection absent | Retained truthful foundation state | Foundation | Ledger isolation query |
| Provisioning Jobs | `/admin/jobs` | Durable queue and failure visibility | Functional; dashboard filter ignored | Added status query filter | Operational | Authenticated 200 |
| Audit Logs | `/admin/audit` | Tenant security/change history | Functional | New Paystack, email and sector actions write audits | Operational | Authenticated 200 |
| Administrators | `/admin/administrators` | Tenant staff and roles | Functional owner-controlled creation | Preserved | Operational | Authorization test |
| System Settings | `/admin/settings` | Trial and integration discovery | Trial worked; integration pages undiscoverable | Added Paystack and Email links; corrected secret-storage wording | Operational | Authenticated 200 |
| Public landing/packages | `/` | Real active plans and purchase entry | Functional | Preserved | Operational | Public 200 |
| Customer registration | `/register` | Required identity, Nigerian phone normalization, consent | Functional | Preserved duplicate detection and tenant ownership | Operational | Validation tests |
| Customer login/account | `/login`, `/account` | Returning-customer access and own records | Functional and customer-scoped | Preserved | Operational | Session/ownership checks |
| Checkout/callback | `/checkout/[planId]`, `/payment/callback` | DB-priced order and independent verification | Functional; payment not bound to exact key | Bound new payments to the exact tenant merchant credential | Operational, Paystack pending | Forgery/idempotency tests; live test pending |
| Voucher access | `/account/vouchers/[voucherId]`, `/voucher-access/[token]` | Own credential access and safer email alternative | Account route existed; expiring link absent | Added signed 30-minute voucher-access token | Operational | Token expiry/ownership test target |
| Receipts | `/account/receipts/[orderId]` | Customer-owned verified receipt | Functional | Preserved | Operational | Ownership check |
| HotSpot landing | `/hotspot` | Router-hosted portal handoff | External application helper only | Preserved separation; RouterOS HTML deployment remains planned | Partial | Phone/captive-browser test pending |

## Cross-cutting findings

- Tenant filters are mandatory on every repaired query and action. Browser-supplied tenant IDs are not accepted.
- Payment keys, SMTP passwords, RouterOS credentials and voucher passwords use authenticated encryption and are not returned in admin responses.
- Payments now retain the merchant credential identity used for initialization, so later key rotation does not make webhook verification ambiguous.
- Email is enqueued only after RouterOS provisioning has produced an Active voucher; a failed delivery does not create a second voucher.
- Monitoring presents N/A when RouterOS does not expose a value. Manufacturer antenna gain comes from the maintained model catalog, never from a fabricated live reading.
- Pages backed by future FreeRADIUS, ACS/controller or captive-template work remain visibly Planned/Foundation rather than appearing operational.
