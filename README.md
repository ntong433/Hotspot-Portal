# JayTech ISP Manager

JayTech ISP Manager is a self-hosted, multi-tenant Next.js control plane for operating community Wi-Fi HotSpot and broadband ISP networks. Each ISP tenant owns strictly isolated sites, devices, customers, plans, Paystack billing ledgers, and background worker jobs. The pilot Bonny Island deployment is seeded as the `bonny-pilot` private/self-hosted tenant.

The control plane never sits in the customer packet path. MikroTik RouterOS remains the enforcement point, so active access limits, quotas, and on-router expiry continue even if the management host goes offline.

---

## Quick Start (Ubuntu & Windows)

> **Full Step-by-Step Guide:** Follow **[`docs/INSTALLATION.md`](docs/INSTALLATION.md)** for complete **Ubuntu** and **Windows (WSL2 / Docker Desktop & Native)** installation, secret generation, Cloudflare Tunnel / Caddy HTTPS setup, encrypted PostgreSQL backups, upgrades, and troubleshooting.

Fastest Docker Compose deployment (Linux / Windows with Docker Desktop):

```bash
cp .env.example .env          # Replace all placeholders, including POSTGRES_PASSWORD & secrets
docker compose up -d --build  # Starts PostgreSQL 17, runs Prisma migrations, starts web (:8081) & worker
docker compose exec worker npm run db:seed
curl -fsS http://127.0.0.1:8081/api/health/ready
```

Then place **Cloudflare Tunnel (`cloudflared`)** or **Caddy** (`deploy/Caddyfile.example`) in front of `127.0.0.1:8081` and sign in at `/admin/login`.

---

## What is implemented

- **Next.js 16 (App Router) + React 19 + TypeScript** with a custom enterprise design system (`tokens.css`, branded SVG iconography, self-hosted fonts, WCAG 2.1 AA accessible controls, zero external CDN dependencies).
- **PostgreSQL 17 + Prisma 7** multi-tenant schema with strict RBAC (`requireTenantPermission`), separate customer and administrator sessions, AES-256-GCM encryption for all router/payment/SNMP/controller/notification secrets, rate limiting, audit trails, and `/admin` CIDR enforcement (`ADMIN_ALLOWED_CIDRS`).
- **Capability-based multi-vendor device model**: supports standalone MikroTik gateways (RB5009 / hEX / CCR without wireless radio polling), composite gateway + sector devices (mANTBox ax 15s), L2/PoE switches, outdoor APs (Grandstream GWN, TP-Link Omada, Ubiquiti), and bridged/PPPoE wireless CPEs (TP-Link CPE210, LiteBeam, SXT).
- **MikroTik RouterOS v7 HTTPS REST adapter**: safe `.rsc` onboarding with firmware security baseline gate, HTTPS keep-alive pooling, approval-controlled configuration plans (`APPROVE` gate + pre-change backup), HotSpot voucher provisioning/renewals/calendar expiry, PPPoE secret/session management with uppercase `caller-id` MAC locking, and 5-source auto-discovery (`PPPOE_ACTIVE`, `WIRELESS_REG`, `BRIDGE_HOST`, `LLDP_NEIGHBOR`, `ARP`) with OUI vendor lookup.
- **SNMPv2c/v3 & Vendor Controller Sync**: bounded-concurrency `net-snmp` polling (`SNMPv2-MIB`, `IF-MIB`, `GRANDSTREAM-GWN-MIB`) plus TP-Link Omada Open API (API Key + OAuth2 client-credentials auto-refresh) and Grandstream GWN.Cloud / GWN Manager AP fleet sync and remote reboot.
- **Live Command Center modules**: Multi-Role Onboarding, Auto-Discovery & Adoption Queue, PPPoE Management, CPE Fleet Management (with billing-preserving hardware swap), Vendor Controllers, Site Network Topology, mANTBox Sector Monitor, RF Coverage Planner, and Outages & Compensation.
- **Paystack payments**: raw-body HMAC-SHA512 signed webhook validation, independent server verification, exact amount/currency checks, idempotent order fulfillment & username-preserving renewals, and separate customer vs. SaaS billing ledgers.
- **Pluggable voucher delivery**: tenant-scoped SMTP, Resend, local n8n WhatsApp, Meta WhatsApp Cloud API, and Termii SMS adapters with automatic legacy fallback and per-channel delivery logs.
- **Durable PostgreSQL worker**: stale `RUNNING` job recovery, `maxAttempts → DEAD` protection, scheduled monitoring/usage/discovery/SNMP/controller/expiry sync, and daily historical retention pruning.

See [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) for module status and hardware-dependent acceptance tests.

---

## Development checks

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Use `npm run dev` (port `8081`) for the web service and `npm run worker:watch` for background jobs. A PostgreSQL 17 instance is required for runtime pages and seeding.

---

## Security & Production Boundaries

- The Docker `web` service binds strictly to `127.0.0.1:8081` (`APP_PORT`), and PostgreSQL (`db`) exposes no host port.
- Always restrict `/admin` using both your reverse proxy / Cloudflare Access and `ADMIN_ALLOWED_CIDRS`; keep RouterOS REST and WinBox reachable only via Tailscale or an isolated management VLAN.
- Follow [`docs/ROUTEROS-WINBOX.md`](docs/ROUTEROS-WINBOX.md) before applying any bridge or radio change plan, and verify aggregate multi-device rate limits on physical MikroTik hardware prior to commercial launch.
