# Implementation status and acceptance matrix

## Completed and live in the repository

### Core Multi-Tenant Platform, Security & Billing
- Tenant/site/device hierarchy, separate platform and tenant roles, tenant-bound sessions, strict RBAC (`requireTenantPermission`), and tenant-scoped operational records.
- Data-preserving Bonny pilot migration plus PostgreSQL RLS policies.
- Separate ISP-customer and JayTech SaaS billing ledgers with **Paystack** as the sole payment gateway (encrypted keys, API health checks, HMAC-SHA512 signed webhook verification, exact amount/currency checks, idempotent order fulfillment & renewals).
- Durable PostgreSQL job queue with stale `RUNNING` recovery, `maxAttempts -> DEAD` protection, retention pruning, and outbound site-connector protocol.
- Pluggable voucher notification registry (`SMTP`, `Resend`, `n8n WhatsApp`, `Meta Cloud API WhatsApp`, `Termii SMS`) with automatic legacy fallback and per-channel delivery ledgers.

### Stage 2 & Stage 3 — Multi-Vendor Network Model, Discovery, SNMP & Controllers
- **Capability-based device model**: `Site → NetworkDevice → Capabilities` supporting standalone MikroTik gateways (`GATEWAY_STANDALONE` e.g. RB5009/hEX/CCR without wireless polling or radio tabs), composite gateway+sector devices (`GATEWAY_COMPOSITE` e.g. mANTBox ax 15s), L2/PoE switches (`SWITCH`), outdoor APs (`ACCESS_POINT`), bridged wireless CPEs (`CPE_BRIDGE` e.g. TP-Link CPE210), and PPPoE CPEs (`CPE_PPPOE`).
- **MikroTik RouterOS v7 REST client & adapter**: HTTPS keep-alive connection pooling, `.proplist` lightweight queries, HotSpot voucher lifecycle + on-router calendar expiry, PPPoE secret/active management (with uppercase `caller-id` MAC enforcement), and 5-source auto-discovery (`PPPOE_ACTIVE`, `WIRELESS_REG`, `BRIDGE_HOST`, `LLDP_NEIGHBOR`, `ARP`) with self-contained OUI vendor lookup.
- **Vendor-neutral captive portal adapter**: Normalizes `mikrotik`, `omada`, `grandstream`, and `unifi` redirects with strict tenant gateway allowlist validation.
- **SNMPv2c/v3 telemetry adapter (`net-snmp`)**: Read-only `SNMPv2-MIB`, `IF-MIB`, and `GRANDSTREAM-GWN-MIB` (`1.3.6.1.4.1.42397.1.1`) polling with bounded concurrency, strict per-device timeouts, truthful `N/A` fallbacks, and retained `DeviceTelemetrySample` history.
- **Vendor Controller sync adapters**: TP-Link Omada Open API (API Key + OAuth2 client-credentials auto-refresh) and Grandstream GWN.Cloud / GWN Manager (App ID + Secret Key, AP inventory sync & remote reboot) wired to `SYNC_CONTROLLER` worker scheduling and `/admin/network/controllers`.
- **Live Stage 4 Command Center screens**:
  - Multi-role onboarding (`/admin/network-devices/add/mikrotik`, `/admin/network-devices/add/device`)
  - Live Auto-Discovery & Adoption Queue (`/admin/modules/cpe-adoption-queue`)
  - Live PPPoE Broadband Management (`/admin/modules/pppoe`)
  - Live CPE Fleet Management with billing-preserving hardware swap (`/admin/modules/cpe-management`)
  - Live Vendor Controllers (`/admin/network/controllers`)
  - Live Site Topology hierarchy (`/admin/modules/network-topology`)
  - Capability-gated Device Overview panels (SNMP port telemetry, AP health/clients, downstream child devices)

## Planned / Foundation modules (truthfully gated)

- **FreeRADIUS / CoA AAA enforcement (`/admin/modules/radius-aaa` & `RadiusNetworkAdapter`)**: Schema and adapter foundation exist; enforcement methods truthfully report `NOT_CONFIGURED` until a tenant FreeRADIUS NAS service is deployed and verified.
- **Ubiquiti UniFi Controller API sync**: Captive portal redirect normalization and SNMP polling are live; native UniFi Controller API fleet sync remains planned.
- **Twilio SMS provider**: Termii SMS is live; Twilio SMS truthfully reports `NOT_CONFIGURED`.

## Infrastructure-dependent validation still required

These require physical hardware, live ISP uplinks, and external vendor credentials:

1. Authenticate to the actual mANTBox / RB5009 gateway using its trusted HTTPS REST certificate and confirm live discovery, PPPoE sync, and Layer-2 candidate detection (including a bridged Client-mode TP-Link CPE210).
2. Verify SNMPv2c/v3 polling against physical L2/PoE switches and Grandstream GWN APs on the management VLAN.
3. Verify Omada Open API and Grandstream GWN.Cloud / GWN Manager sync against live controller accounts.
4. Test external captive portal walled garden and Paystack test payment end-to-end (`PAID_PENDING_PROVISIONING → FULFILLED`).
5. Verify `/admin` isolation from customer Wi-Fi and operator access over Tailscale / Cloudflare Tunnel.
