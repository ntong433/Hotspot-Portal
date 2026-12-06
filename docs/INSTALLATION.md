# JayTech ISP Manager — Self-Hosting Installation Manual (Ubuntu & Windows)

This manual walks you from a clean **Ubuntu Linux** or **Windows 10/11** host to a production-ready, self-hosted **JayTech ISP Manager** instance. Every port, environment variable, container name, and command in this guide is verified directly against the current repository (`Next.js 16.5.0`, `React 19`, `Prisma 7.10.1`, `PostgreSQL 17`, `Node.js 24 LTS`, default port `8081`).

---

## 1. System Overview & Prerequisites

### Runtime Architecture

JayTech ISP Manager is a **control-plane-only** multi-tenant ISP management platform. Customer internet traffic never passes through this server—MikroTik RouterOS enforces HotSpot/PPPoE access, quotas, and on-router expiry independently so active subscribers stay online even if the host reboots.

The self-hosted stack runs four coordinated processes (defined in `docker-compose.yml`):

| Service | Container / Command | Purpose | Network Exposure |
| --- | --- | --- | --- |
| `db` | `postgres:17-alpine` | Primary PostgreSQL 17 database (`jaytech`) | Private Docker network only (no host port) |
| `migrate` | `Dockerfile.worker` (`npx prisma migrate deploy`) | Runs idempotent Prisma SQL migrations before startup and exits | Private Docker network |
| `web` | `Dockerfile` (`node server.js`, standalone Next.js) | Public customer portal, Paystack webhook, and Admin Command Center | Bound to `127.0.0.1:8081` only (`APP_PORT`) |
| `worker` | `Dockerfile.worker` (`npm run worker`) | Durable job runner: router sync, usage/monitoring, PPPoE & L2 discovery, SNMP polling, Omada/GWN controller sync, voucher delivery, retention pruning | Private Docker network + outbound HTTPS/SNMP to routers/APs |

### Hardware Requirements

| Tier | CPU | RAM | Storage | Suitable For |
| --- | --- | --- | --- | --- |
| **Minimum (Single-Site Pilot)** | 2 vCPU (x86_64 or ARM64) | 4 GB | 20 GB SSD | 1–3 gateways (e.g., mANTBox ax 15s / RB5009), up to ~250 concurrent clients |
| **Recommended (Multi-Vendor ISP)** | 4 vCPU | 8 GB | 50 GB+ NVMe SSD | Multiple sites, SNMP switch/AP polling, Omada/Grandstream controller sync, PPPoE + HotSpot fleets, encrypted off-box backups |

### Required Software

| Software | Version | Ubuntu (22.04 / 24.04 / 26.04 LTS) | Windows (10 / 11 64-bit) |
| --- | --- | --- | --- |
| **Git** | Latest | `sudo apt update && sudo apt install -y git` | Install [Git for Windows](https://git-scm.com/download/win) |
| **Docker + Compose v2** *(Path A — Recommended)* | Docker Engine 24+ & Compose v2 | Install Docker Engine + `docker-compose-plugin` (commands below) | Enable **WSL2** + install **Docker Desktop** with WSL2 backend |
| **Node.js** *(Path B — Native)* | **24 LTS** (`node:24-bookworm-slim` in Docker; `engines >= 20.19`) | Install via NodeSource 24.x or `nvm` | Install **Node.js 24 LTS** (`.msi` or `winget`) |
| **PostgreSQL** *(Path B — Native only)* | **17.x** | `postgresql-17` via PGDG repo | PostgreSQL 17 Windows installer |
| **Backup Tools** *(Optional, Ubuntu)* | `age` or `gpg`, `rclone` | `sudo apt install -y age rclone` | Use Docker `pg_dump` or WSL2 |

#### Install Prerequisites on Ubuntu (22.04 / 24.04 / 26.04 LTS)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git gnupg openssl

# Install Docker Engine + Docker Compose v2 plugin (official Docker repository)
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Allow your user to run docker without sudo (log out & back in afterwards)
sudo usermod -aG docker "$USER"
```

Verify installation on Ubuntu:

```bash
git --version && docker --version && docker compose version
```

#### Install Prerequisites on Windows (10 / 11 64-bit)

Run **PowerShell as Administrator**:

```powershell
# 1. Enable WSL2 (reboot if prompted)
wsl --install

# 2. Install Git for Windows and Docker Desktop
winget install --id Git.Git -e --source winget
winget install --id Docker.DockerDesktop -e --source winget

# 3. IMPORTANT: Configure Git to preserve LF line endings on Linux shell scripts (*.sh)
git config --global core.autocrlf input
```

After rebooting, launch **Docker Desktop**, open **Settings → General**, confirm **Use the WSL 2 based engine** is checked, and verify in a new PowerShell window:

```powershell
git --version; docker --version; docker compose version
```

---

## 2. Clone Repository & Configure Environment (`.env`)

### Step 2.1 — Clone the Repository

Choose a clean directory without special permissions issues. On Windows with Docker Desktop (WSL2), cloning inside the WSL2 filesystem (e.g., `~/jaytech-isp-manager`) provides significantly faster Docker builds and file I/O than `/mnt/c/...`, though a clean path like `C:\apps\jaytech-isp-manager` also works.

**Ubuntu (`bash`):**

```bash
sudo mkdir -p /opt/jaytech-isp-manager
sudo chown "$USER":"$USER" /opt/jaytech-isp-manager
git clone <YOUR_REPO_URL> /opt/jaytech-isp-manager
cd /opt/jaytech-isp-manager
cp .env.example .env
chmod 600 .env
```

**Windows (`PowerShell`):**

```powershell
# Ensure LF line endings for deploy/*.sh scripts before cloning
git config --global core.autocrlf input

New-Item -ItemType Directory -Force -Path C:\apps | Out-Null
git clone <YOUR_REPO_URL> C:\apps\jaytech-isp-manager
Set-Location C:\apps\jaytech-isp-manager
Copy-Item .env.example .env
```

### Step 2.2 — Generate Cryptographic Secrets

Generate unique, random values for `POSTGRES_PASSWORD`, `SESSION_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, and `ADMIN_INITIAL_PASSWORD`. Never reuse secrets across environments.

**Ubuntu (`bash`):**

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "SESSION_SECRET=$(openssl rand -hex 32)"
echo "CREDENTIAL_ENCRYPTION_KEY=$(openssl rand -base64 32)"
echo "ADMIN_INITIAL_PASSWORD=$(openssl rand -base64 18)"
```

**Windows (`PowerShell`):**

```powershell
# Pure PowerShell (.NET 6+ / PowerShell 7+) or using Node.js:
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
"SESSION_SECRET=" + (-join ($bytes | ForEach-Object { $_.ToString("x2") }))

[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
"CREDENTIAL_ENCRYPTION_KEY=" + [Convert]::ToBase64String($bytes)

# Or with Node.js installed:
node -e "const c=require('crypto'); console.log('POSTGRES_PASSWORD='+c.randomBytes(24).toString('hex')); console.log('SESSION_SECRET='+c.randomBytes(32).toString('hex')); console.log('CREDENTIAL_ENCRYPTION_KEY='+c.randomBytes(32).toString('base64')); console.log('ADMIN_INITIAL_PASSWORD='+c.randomBytes(18).toString('base64url'));"
```

> **Important:** `POSTGRES_PASSWORD` and the password inside `DATABASE_URL` **must match**. If you use `openssl rand -hex 24` for `POSTGRES_PASSWORD`, it contains only URL-safe characters (`0-9a-f`) so no URL-encoding is needed in `DATABASE_URL`.

### Step 2.3 — Complete Environment Variable Reference

Every variable below is verified directly against `.env.example`, `docker-compose.yml`, `prisma/seed.ts`, and `src/`:

| Variable | Required? | Default / Example | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | **Yes (Docker)** | `<random-hex>` | Password initialized on the `db` PostgreSQL 17 container (`docker-compose.yml`). Must match `DATABASE_URL`. |
| `DATABASE_URL` | **Yes** | `postgresql://jaytech:<pw>@db:5432/jaytech?schema=public` | PostgreSQL connection URI. Use host `db` for Docker Compose or `127.0.0.1` for native bare-metal installs. |
| `APP_URL` | **Yes** | `https://portal.example.com` | Canonical public origin for payment callbacks, voucher email links, and `Secure` cookie flags (`https://` enables `Secure` cookies). |
| `PORT` | No | `8081` | Listening port inside the Next.js server (`Dockerfile` & `package.json` default to `8081`). |
| `APP_PORT` | No | `8081` | Host loopback port mapped by Docker Compose (`127.0.0.1:${APP_PORT:-8081}:8081`). |
| `ENV_FILE` | No | `.env` | Optional Compose override pointing `migrate`, `web`, and `worker` to an alternate env file path. |
| `NODE_ENV` | No | `production` | Runtime mode (`development`, `test`, or `production`). |
| `DEFAULT_TENANT_SLUG` | No | `bonny-pilot` | Fallback tenant slug when requests do not match a `*.jaytech.local` subdomain or `x-jaytech-tenant` header. |
| `SUPPORT_PHONE` | No | `+2348012345678` | Seeded tenant support phone displayed on customer portal & vouchers. |
| `SUPPORT_EMAIL` | No | `support@example.com` | Seeded tenant support email displayed on customer portal & emails. |
| `SESSION_SECRET` | **Yes** | *(32+ random chars)* | Signs/verifies session tokens and HMAC-signed captive-portal context cookies. |
| `CREDENTIAL_ENCRYPTION_KEY` | **Yes** | *(32-byte base64 or 32+ chars)* | Master AES-256-GCM key encrypting RouterOS passwords, Paystack keys, SMTP/notification secrets, SNMP auth, vendor controller credentials, and voucher passwords at rest. **Back up this key securely—losing it makes stored credentials unrecoverable.** |
| `ADMIN_EMAIL` | **Seed only** | `admin@example.com` | Initial `SUPER_ADMIN` / `OWNER` login email created by `npm run db:seed`. |
| `ADMIN_INITIAL_PASSWORD` | **Seed only** | *(12+ chars)* | Initial admin password created by `npm run db:seed` (skipped if < 12 chars). Rotate immediately after first login. |
| `PAYSTACK_SECRET_KEY` | **For billing** | `sk_test_...` / `sk_live_...` | Fallback environment Paystack secret key (can also be configured per tenant in **Admin → Settings → Paystack gateway**). |
| `PAYSTACK_PUBLIC_KEY` | **For billing** | `pk_test_...` / `pk_live_...` | Matching Paystack public key. |
| `PAYSTACK_MODE` | **For billing** | `test` \| `live` | Must match the `sk_test_` / `sk_live_` prefix of `PAYSTACK_SECRET_KEY` or validation fails. |
| `ADMIN_ALLOWED_CIDRS` | Recommended | `100.64.0.0/10,127.0.0.1/32` | Comma-separated IPv4/loopback CIDRs allowed to access `/admin*` (enforced by `src/proxy.ts`). Leave empty (`""`) **only** for direct local-only testing without a reverse proxy. |
| `TRUST_CLOUDFLARE_HEADERS` | No | `false` | Set `"true"` **only** when running behind Cloudflare Tunnel / Proxy so `CF-Connecting-IP` is trusted. |
| `TRUST_X_FORWARDED_FOR` | No | `false` | Set `"true"` **only** behind a trusted reverse proxy that appends real client IPs to `X-Forwarded-For`. (Caddy sets `X-Real-IP`, which is checked automatically.) |
| `N8N_VOUCHER_WEBHOOK_URL` | No | `http://127.0.0.1:5678/webhook/<secret-path>` | Optional legacy local n8n WhatsApp webhook URL. Must use local HTTP (`127.0.0.1` or `localhost`); the long path acts as a bearer secret. *(Tenant-level Resend, Meta WhatsApp Cloud API, and Termii SMS adapters are stored encrypted in `NotificationProviderConfig`.)* |
| `N8N_VOUCHER_WEBHOOK_TIMEOUT_MS` | No | `15000` | Timeout in milliseconds (`1000`–`60000`) for local n8n voucher webhook delivery. |
| `WORKER_POLL_MS` | No | `2000` | Worker job queue polling interval in milliseconds (minimum `500`). |
| `JOB_MAX_ATTEMPTS` | No | `12` | Maximum attempts before a failing/stale job transitions permanently to `DEAD`. |
| `RETENTION_SUCCEEDED_JOBS_DAYS` | No | `14` | Daily pruning window for `SUCCEEDED` jobs. |
| `RETENTION_USAGE_SNAPSHOTS_DAYS` | No | `30` | Daily pruning window for `UsageSnapshot` rows. |
| `RETENTION_METRIC_SAMPLES_DAYS` | No | `14` | Daily pruning window for `RouterMetricSample` and `DeviceTelemetrySample` (SNMP/controller) rows. |
| `RETENTION_ROUTER_SNAPSHOTS_DAYS` | No | `30` | Daily pruning window for `RouterSnapshot` rows (minimum `7`; always preserves the 5 latest full snapshots per router). |
| `DB_MEM_LIMIT` | No | `1024M` | Docker Compose memory limit for PostgreSQL (`db`). |
| `WEB_MEM_LIMIT` | No | `768M` | Docker Compose memory limit for Next.js (`web`). |
| `WORKER_MEM_LIMIT` | No | `512M` | Docker Compose memory limit for the background worker (`worker`). |
| `RF_SATELLITE_TILE_URL` | No | `""` | Optional licensed MapTiler satellite tile URL (`https://api.maptiler.com/...` only) for the RF Coverage Planner. |
| `RF_SATELLITE_ATTRIBUTION` | No | `""` | Required attribution text when `RF_SATELLITE_TILE_URL` is configured. |

---

## 3. Deployment Path A: Docker Compose Self-Hosting (Recommended)

This path works identically on **Ubuntu** and **Windows (Docker Desktop with WSL2)** and isolates PostgreSQL on a private container network with automatic migrations and health checks.

### Step 3.1 — Validate `.env` and Compose Configuration

Ensure `.env` has `DATABASE_URL` pointing to host `db` (`postgresql://jaytech:<YOUR_POSTGRES_PASSWORD>@db:5432/jaytech?schema=public`) and `POSTGRES_PASSWORD` set to the exact same password.

```bash
# Ubuntu (bash) & Windows (PowerShell)
docker compose config --quiet && echo "Compose configuration valid"
```

### Step 3.2 — Build Images and Start the Stack

`migrate` runs automatically after `db` becomes healthy, applies all Prisma migrations, and `web` + `worker` start only after `migrate` exits `0`.

```bash
# Ubuntu (bash) & Windows (PowerShell)
docker compose up -d --build
```

### Step 3.3 — Run the Initial Database Seed

Seeds the default `bonny-pilot` tenant, initial `WW8-MAIN` site, 6 pilot HotSpot plans, default outage/trial policies, and the initial `SUPER_ADMIN` / `OWNER` account from `ADMIN_EMAIL` + `ADMIN_INITIAL_PASSWORD`:

```bash
# Ubuntu (bash) & Windows (PowerShell)
docker compose exec worker npm run db:seed
```

> **Verification:** If `ADMIN_INITIAL_PASSWORD` is shorter than 12 characters, the seed script will warn `Admin not seeded` and skip creating the admin user. Fix `.env`, restart `worker` (`docker compose up -d worker`), and re-run `docker compose exec worker npm run db:seed`.

### Step 3.4 — Verify Service Health & Endpoints

**Ubuntu (`bash`):**

```bash
docker compose ps
curl -fsS http://127.0.0.1:8081/api/health/live && echo ""
curl -fsS http://127.0.0.1:8081/api/health/ready && echo ""
docker compose logs --tail=50 web worker
```

**Windows (`PowerShell`):**

```powershell
docker compose ps
Invoke-RestMethod http://127.0.0.1:8081/api/health/live
Invoke-RestMethod http://127.0.0.1:8081/api/health/ready
docker compose logs --tail=50 web worker
```

Expected output:
- `db`, `web`, and `worker` show `Up` (`healthy` for `db` and `web`); `migrate` shows `Exited (0)`.
- `/api/health/live` returns `{"status":"ok","service":"jaytech-web",...}` (`HTTP 200`).
- `/api/health/ready` returns `{"status":"ready"}` (`HTTP 200`), confirming live PostgreSQL connectivity.

### Step 3.5 — Auto-Start on Reboot

- **Ubuntu:** `docker-compose.yml` already sets `restart: unless-stopped` on `db`, `web`, and `worker`. Ensure the Docker daemon is enabled at boot:
  ```bash
  sudo systemctl enable docker containerd
  ```
- **Windows:** Open **Docker Desktop → Settings → General** and enable **Start Docker Desktop when you sign in to your computer**. For headless Windows servers where no interactive user signs in, Ubuntu Server (bare-metal or Hyper-V/VMware VM) is strongly recommended over Docker Desktop.

---

## 4. Deployment Path B: Native / Bare-Metal Setup (Development or No-Docker Hosts)

Use this path for local development or hosts where Docker cannot be installed.

### Ubuntu Native (Node.js 24 LTS + PostgreSQL 17 + `systemd`)

#### 1. Install Node.js 24 LTS and PostgreSQL 17

```bash
# Node.js 24 LTS
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs

# PostgreSQL 17 (official PGDG repository)
sudo apt-get install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt-get install -y postgresql-17
sudo systemctl enable --now postgresql

node -v && npm -v && psql --version
```

#### 2. Create Database User & Database

Replace `REPLACE_WITH_STRONG_DB_PASSWORD` with the password generated in Section 2.2:

```bash
sudo -u postgres psql <<'SQL'
CREATE USER jaytech WITH PASSWORD 'REPLACE_WITH_STRONG_DB_PASSWORD';
CREATE DATABASE jaytech OWNER jaytech;
SQL
```

In `.env`, set `DATABASE_URL` to use localhost:

```dotenv
DATABASE_URL="postgresql://jaytech:REPLACE_WITH_STRONG_DB_PASSWORD@127.0.0.1:5432/jaytech?schema=public"
```

#### 3. Install Dependencies, Migrate, Seed & Build

```bash
cd /opt/jaytech-isp-manager
npm ci
npx prisma migrate deploy
npx prisma generate
npm run db:seed
npm run build
```

Verify locally:
- **Development mode:** `npm run dev` (web on `http://127.0.0.1:8081`) and `npm run worker:watch` (worker) in a second terminal.
- **Production standalone check:**
  ```bash
  HOSTNAME=127.0.0.1 PORT=8081 node --env-file=.env .next/standalone/server.js
  ```

#### 4. Run Reliably with `systemd` Services (Production Ubuntu Bare-Metal)

Create a dedicated service user (`jaytech`) or use your non-root app user, then create two unit files:

`/etc/systemd/system/jaytech-web.service`:

```ini
[Unit]
Description=JayTech ISP Manager Web Server (Next.js Standalone)
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=jaytech
WorkingDirectory=/opt/jaytech-isp-manager
EnvironmentFile=/opt/jaytech-isp-manager/.env
Environment=NODE_ENV=production
Environment=HOSTNAME=127.0.0.1
Environment=PORT=8081
ExecStart=/usr/bin/node /opt/jaytech-isp-manager/.next/standalone/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/jaytech-worker.service`:

```ini
[Unit]
Description=JayTech ISP Manager Background Worker
After=network-online.target postgresql.service jaytech-web.service
Wants=network-online.target

[Service]
Type=simple
User=jaytech
WorkingDirectory=/opt/jaytech-isp-manager
EnvironmentFile=/opt/jaytech-isp-manager/.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/npm run worker
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

Enable and verify:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now jaytech-web jaytech-worker
sudo systemctl status jaytech-web jaytech-worker --no-pager
curl -fsS http://127.0.0.1:8081/api/health/ready && echo ""
```

---

### Windows Native (Node.js 24 LTS + PostgreSQL 17)

#### 1. Install Node.js 24 LTS and PostgreSQL 17

```powershell
winget install --id OpenJS.NodeJS.LTS -e --source winget
winget install --id PostgreSQL.PostgreSQL.17 -e --source winget
```

Restart PowerShell and verify:

```powershell
node -v; npm -v
```

#### 2. Create the Database

Open **pgAdmin 4** (or PowerShell with PostgreSQL's `bin` directory on `PATH`):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE USER jaytech WITH PASSWORD 'REPLACE_WITH_STRONG_DB_PASSWORD';"
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE DATABASE jaytech OWNER jaytech;"
```

Update `.env`:

```dotenv
DATABASE_URL="postgresql://jaytech:REPLACE_WITH_STRONG_DB_PASSWORD@127.0.0.1:5432/jaytech?schema=public"
```

#### 3. Install, Migrate, Seed & Build

```powershell
Set-Location C:\apps\jaytech-isp-manager
npm ci
npx prisma migrate deploy
npx prisma generate
npm run db:seed
npm run build
```

#### 4. Start Web Server and Worker (Two Separate PowerShell Terminals)

**Terminal 1 — Web server (`http://127.0.0.1:8081`):**

```powershell
# Development:
npm run dev

# Or Production standalone:
$env:HOSTNAME = "127.0.0.1"
$env:PORT = "8081"
node --env-file=.env .next/standalone/server.js
```

**Terminal 2 — Background worker:**

```powershell
npm run worker
```

Verify readiness:

```powershell
Invoke-RestMethod http://127.0.0.1:8081/api/health/ready
```

> **Running as Background Services on Windows:** For unattended native Windows hosting, install [NSSM](https://nssm.cc/) (`winget install NSSM.NSSM`) or [PM2](https://pm2.keymetrics.io/) (`npm install -g pm2 pm2-windows-startup`) to run both `node --env-file=.env .next/standalone/server.js` and `npm run worker` as supervised background services.

---

## 5. Public HTTPS Access, Reverse Proxy & Firewall

The application listens **only on `127.0.0.1:8081`** by design. Place an HTTPS reverse proxy or tunnel in front of `127.0.0.1:8081` so customer HotSpot redirects and Paystack webhooks work over valid TLS.

### Option 1: Cloudflare Tunnel (`cloudflared`) — Recommended Behind CGNAT / Starlink

Cloudflare Tunnel exposes your portal over HTTPS without opening inbound firewall ports or needing a public static IP.

**Install `cloudflared` on Ubuntu:**

```bash
sudo install -m 0755 -d /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg > /dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt-get update && sudo apt-get install -y cloudflared

# Install using your Cloudflare Zero Trust tunnel token:
sudo cloudflared service install <YOUR_CLOUDFLARE_TUNNEL_TOKEN>
sudo systemctl status cloudflared --no-pager
```

**Install `cloudflared` on Windows (PowerShell as Administrator):**

```powershell
winget install --id Cloudflare.cloudflared -e --source winget
cloudflared.exe service install <YOUR_CLOUDFLARE_TUNNEL_TOKEN>
```

**Cloudflare Zero Trust Public Hostname Route:**
- **Public Hostname:** `portal.yourdomain.com`
- **Service Type:** `HTTP`
- **URL:** `127.0.0.1:8081`

**Required `.env` settings for Cloudflare Tunnel:**

```dotenv
APP_URL="https://portal.yourdomain.com"
TRUST_CLOUDFLARE_HEADERS="true"
TRUST_X_FORWARDED_FOR="false"
# Keep /admin locked down! Access /admin via Tailscale, Cloudflare Access, or your management IP:
ADMIN_ALLOWED_CIDRS="100.64.0.0/10,127.0.0.1/32"
```

> **Security Tip:** Add a **Cloudflare Access** policy or WAF rule blocking `/admin*` on the public hostname, and administer `/admin` exclusively over **Tailscale** or local management LAN.

### Option 2: Caddy Reverse Proxy (Static IP / VPS)

This repository includes a hardened Caddy configuration in [`deploy/Caddyfile.example`](../deploy/Caddyfile.example) that automatically provisions Let's Encrypt TLS, blocks `/admin*` from outside Tailscale/loopback, forwards `X-Real-IP`, and sets `flush_interval -1`:

```bash
# Ubuntu — Install Caddy
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy

# Copy example Caddyfile and edit your domain name
sudo cp /opt/jaytech-isp-manager/deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
```

In `.env` when using Caddy directly (not behind Cloudflare):

```dotenv
APP_URL="https://portal.yourdomain.com"
TRUST_CLOUDFLARE_HEADERS="false"
TRUST_X_FORWARDED_FOR="false"   # Caddy sets X-Real-IP automatically
ADMIN_ALLOWED_CIDRS="100.64.0.0/10,127.0.0.1/32"
```

### Firewall Hardening

Never expose PostgreSQL (`5432`) or Next.js (`8081`) publicly.

- **Ubuntu (`ufw`):**
  ```bash
  sudo ufw default deny incoming
  sudo ufw default allow outgoing
  sudo ufw allow in on tailscale0 to any port 22 proto tcp    # SSH over Tailscale (adjust if needed)
  # Only if using Caddy directly on a public IP (not needed for Cloudflare Tunnel):
  # sudo ufw allow 80/tcp
  # sudo ufw allow 443/tcp
  sudo ufw enable
  sudo ufw status verbose
  ```
- **Windows Defender Firewall:** Keep inbound rules closed for ports `5432` and `8081`. Because Docker Compose maps `127.0.0.1:8081:8081` and native installs bind `HOSTNAME=127.0.0.1`, neither port accepts external LAN/WAN connections unless explicitly proxied.

---

## 6. First-Run Setup & Initial Onboarding Checklist

### 1. Sign In to `/admin/login` and Rotate the Default Password

Navigate to `https://<your-domain>/admin/login` (or `http://127.0.0.1:8081/admin/login` during local testing—see Troubleshooting if `ADMIN_ALLOWED_CIDRS` returns `403`).

- **Seeded Email:** Value of `ADMIN_EMAIL` from `.env` (`.env.example` placeholder: `admin@example.com`).
- **Seeded Password:** Value of `ADMIN_INITIAL_PASSWORD` from `.env` (must be 12+ characters during `npm run db:seed`).
- **Seeded Tenant:** `JayTech Bonny ISP` (slug `bonny-pilot`), default site `Water Well 8 — Main Sector` (`WW8-MAIN`).

> **Security Warning:** Immediately navigate to **Admin → Administrators** and rotate the initial administrator password, then remove `ADMIN_INITIAL_PASSWORD` from `.env` so it does not linger on disk.

### 2. Configure Paystack Payments

1. In the admin sidebar, open **Settings → Paystack gateway** (`/admin/settings/integrations/payment-gateways/paystack`).
2. Enter your Paystack **Test** keys first (`sk_test_...` / `pk_test_...`), verify credential health, and test an end-to-end voucher order before switching to `live` mode.
3. In your [Paystack Dashboard](https://dashboard.paystack.com/) under **Settings → API Keys & Webhooks**:
   - **Webhook URL:** `https://<your-domain>/api/paystack/webhook`
   - **Callback URL:** `https://<your-domain>/payment/callback`

### 3. Configure Voucher Delivery (Email, WhatsApp, SMS)

- **SMTP Email:** Open **Settings → Email delivery** (`/admin/settings/integrations/email-delivery`), enter your SMTP host/port/TLS credentials, run **Test SMTP**, and enable delivery.
- **Local n8n WhatsApp (optional):** Import `n8n/workflows/jaytech-voucher-whatsapp.json` into a local n8n instance on `127.0.0.1:5678`, **replace the webhook path with your own newly generated 48+ char random token** and your Meta WhatsApp Business Phone Number ID, then set matching `N8N_VOUCHER_WEBHOOK_URL` in `.env`.
- **Pluggable Notification Providers (Stage 2):** Tenant-scoped `RESEND` (Email), `META_CLOUD_API` (WhatsApp), and `TERMII_SMS` (SMS) adapters are live in the worker (`NotificationProviderConfig`), with automatic backwards-compatible fallback to SMTP and n8n when unconfigured.

### 4. Onboard Your First Network Device & Multi-Vendor Fleet

1. **MikroTik Gateway** — Open **Network & Hardware → Routers & Devices → Add MikroTik** (`/admin/network-devices/add/mikrotik`):
   - Choose **Standalone MikroTik Gateway** (`GATEWAY_STANDALONE` — e.g., RB5009, hEX, CCR; disables wireless radio polling and hides Wi-Fi/sector tabs) **OR** **Composite Gateway + Sector AP** (`GATEWAY_COMPOSITE` — e.g., mANTBox ax 15s; retains full sector monitor & wireless tabs).
   - Select **Method A** to generate a reviewed, idempotent `.rsc` bootstrap script, or **Method B** to attach existing HTTPS REST credentials + CA PEM / SHA-256 certificate pin.
   - Run **Read configuration** and verify the router transitions to `ONLINE`. Keep WinBox open on a wired interface before applying any approved change plans.
2. **Switches, Outdoor APs & Wireless CPEs** — Open **Add Switch / AP / CPE** (`/admin/network-devices/add/device`) to onboard L2/PoE switches, outdoor APs (Grandstream GWN, TP-Link Omada, Ubiquiti), or CPEs (TP-Link CPE210, LiteBeam, SXT) with parent topology links and optional AES-256-GCM encrypted SNMPv2c/v3 polling (`SNMPv2-MIB`, `IF-MIB`, `GRANDSTREAM-GWN-MIB`).
3. **Vendor Controllers** — Open **Vendor Controllers** (`/admin/network/controllers`) to connect TP-Link Omada Open API (`API_KEY` or `OAUTH_CLIENT_CREDENTIALS`) or Grandstream GWN.Cloud / GWN Manager (`APP_ID_SECRET`), click **Test**, and **Sync Fleet Now**.
4. **Auto-Discovery & Adoption Queue** — Open **CPE Fleet → CPE Adoption Queue** (`/admin/modules/cpe-adoption-queue`) to adopt devices auto-discovered from MikroTik across all 5 sources (`PPPOE_ACTIVE`, `WIRELESS_REG`, `BRIDGE_HOST` for bridged Layer-2 CPE210s, `LLDP_NEIGHBOR`, and `ARP`), bind PPPoE `caller-id` MAC locks, and manage subscribers under **PPPoE** (`/admin/modules/pppoe`), **CPE Management** (`/admin/modules/cpe-management`), and **Network Topology** (`/admin/modules/network-topology`).

> **Note on Planned Modules:** FreeRADIUS / CoA AAA enforcement (`/admin/modules/radius-aaa`) and native UniFi Controller API sync remain planned foundations and truthfully report `NOT_CONFIGURED` until deployed. See [`docs/IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) for full module status.

---

## 7. Operations, Backups, Upgrades & Troubleshooting

### Encrypted PostgreSQL Backups & Restore

#### Automated Encrypted Backups on Ubuntu (`deploy/backup-postgres.sh`)

The repository includes [`deploy/backup-postgres.sh`](../deploy/backup-postgres.sh), which streams `pg_dump` directly from the `db` Docker container into `gzip` + `age` (or `gpg`) encryption, writes a SHA-256 checksum, rotates old archives, and optionally uploads off-box via `rclone` (Cloudflare R2 / Backblaze B2).

```bash
# 1. Install age and generate a backup keypair (store backup.key OFF the server!)
sudo apt-get install -y age rclone
age-keygen -o ~/jaytech-backup.key
# Copy the public key line (age1...) shown in stdout

# 2. Create /etc/jaytech-backup.env (mode 600)
sudo tee /etc/jaytech-backup.env > /dev/null <<'EOF'
COMPOSE_PROJECT_DIR="/opt/jaytech-isp-manager"
BACKUP_DIR="/var/backups/jaytech-postgres"
BACKUP_CIPHER="age"
BACKUP_AGE_RECIPIENT="age1replace_with_your_public_key"
BACKUP_RETENTION_DAYS="14"
# Optional off-box upload:
# BACKUP_RCLONE_DEST="r2:jaytech-backups/postgres"
EOF
sudo chmod 600 /etc/jaytech-backup.env

# 3. Test a manual backup
sudo bash -c 'set -a && . /etc/jaytech-backup.env && set +a && /opt/jaytech-isp-manager/deploy/backup-postgres.sh'

# 4. Schedule daily at 02:15 via root crontab
(sudo crontab -l 2>/dev/null; echo "15 2 * * * set -a && . /etc/jaytech-backup.env && set +a && /opt/jaytech-isp-manager/deploy/backup-postgres.sh >> /var/log/jaytech-backup.log 2>&1") | sudo crontab -
```

#### Manual Backup & Restore (Ubuntu & Windows Docker Compose)

**Backup (Ubuntu `bash`):**

```bash
docker compose exec -T db pg_dump -U jaytech -d jaytech --no-owner --no-acl --clean --if-exists | gzip -9 > backup-$(date -u +%Y%m%dT%H%M%SZ).sql.gz
```

**Backup (Windows `PowerShell`):**

```powershell
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
docker compose exec -T db pg_dump -U jaytech -d jaytech --no-owner --no-acl --clean --if-exists | Out-File -Encoding utf8 "backup-$stamp.sql"
```

**Restore (stop `web` and `worker` first so no jobs write mid-restore):**

```bash
# Ubuntu (from .sql.gz or decrypted .age file):
docker compose stop web worker
# If encrypted with age: age -d -i ~/jaytech-backup.key backup.sql.gz.age | gunzip | docker compose exec -T db psql -U jaytech -d jaytech
gunzip -c backup-YYYYMMDDTHHMMSSZ.sql.gz | docker compose exec -T db psql -U jaytech -d jaytech
docker compose up -d web worker
```

```powershell
# Windows PowerShell (from backup-*.sql):
docker compose stop web worker
Get-Content -Raw .\backup-YYYYMMDDTHHMMSSZ.sql | docker compose exec -T db psql -U jaytech -d jaytech
docker compose up -d web worker
```

> **Remember:** Always back up `.env` (especially `CREDENTIAL_ENCRYPTION_KEY`) in a separate encrypted password manager or vault. Database backups alone cannot decrypt RouterOS, Paystack, SNMP, or controller credentials without `CREDENTIAL_ENCRYPTION_KEY`.

### Upgrading to New Releases

```bash
# 1. Back up the database first (see above)
# 2. Pull latest code
git pull --ff-only

# 3. Rebuild containers and apply new migrations safely
docker compose build
docker compose run --rm migrate
docker compose up -d web worker

# 4. Verify health
docker compose ps
curl -fsS http://127.0.0.1:8081/api/health/ready && echo ""
```

For native bare-metal installs: `git pull --ff-only && npm ci && npx prisma migrate deploy && npx prisma generate && npm run build`, then restart `jaytech-web` and `jaytech-worker`.

### Troubleshooting Matrix

| Symptom | Platform | Cause & Exact Fix |
| --- | --- | --- |
| `permission denied while trying to connect to the Docker daemon socket` | Ubuntu | Your user is not yet in the `docker` group in the active shell. Run `sudo usermod -aG docker "$USER"`, then log out and back in (or run `newgrp docker`). |
| Docker Desktop fails to start (`WSL 2 installation is incomplete` / virtualization disabled) | Windows | Enable **Virtualization (Intel VT-x / AMD-V)** in BIOS/UEFI, run `wsl --update` and `wsl --set-default-version 2` in an Administrator PowerShell, and reboot. |
| `Bind for 127.0.0.1:8081 failed: port is already allocated` or `EADDRINUSE` | Ubuntu & Windows | Another process is already bound to `8081` (or `5432` for native Postgres). Check with `ss -tulpn \| grep 8081` (Ubuntu) or `Get-NetTCPConnection -LocalPort 8081` (PowerShell), or set `APP_PORT=8082` in `.env` and update your reverse proxy target. |
| `$'\r': command not found` when running `deploy/backup-postgres.sh` | Windows / WSL2 | The file was checked out with Windows `CRLF` line endings. Run `sed -i 's/\r$//' deploy/backup-postgres.sh` (or `dos2unix deploy/backup-postgres.sh`) and set `git config --global core.autocrlf input`. |
| `403 Admin access is restricted to the private management network.` on `/admin` | Ubuntu & Windows | `ADMIN_ALLOWED_CIDRS` is set, and either (a) you accessed `http://127.0.0.1:8081/admin` directly without a proxy setting `X-Real-IP`/`CF-Connecting-IP` (so `resolveClientIp()` returned `null`), or (b) your proxy IP header toggle is off. Behind Cloudflare Tunnel set `TRUST_CLOUDFLARE_HEADERS="true"` and allow your client CIDR; behind Caddy ensure `header_up X-Real-IP {remote_host}` is present; for isolated local-only dev without a proxy, temporarily set `ADMIN_ALLOWED_CIDRS=""`. |
| `Set POSTGRES_PASSWORD` error on `docker compose up` | Ubuntu & Windows | `POSTGRES_PASSWORD` is missing from `.env`. Set `POSTGRES_PASSWORD` and ensure `DATABASE_URL` uses the exact same password. |
| Prisma runtime error (`Cannot find module .../src/generated/prisma` or column missing) | Ubuntu & Windows | Prisma client is out of sync with `prisma/schema.prisma` or pending migrations were not applied. Run `npx prisma migrate deploy && npx prisma generate` (or `docker compose run --rm migrate`). |
| MikroTik RouterOS HTTPS REST fails (`certificate fingerprint mismatch` / `RouterOS request timed out`) | Ubuntu & Windows | Verify (1) `www-ssl` is enabled on RouterOS and restricted to the host/connector CIDR, (2) the router's management IP is reachable from the host/container (`curl -vk https://<router-ip>/rest/system/identity`), (3) the uploaded CA PEM or SHA-256 certificate pin matches the router's active TLS certificate (no stale pin after cert renewal), and (4) `allowSelfSigned` is only used with an explicit SHA-256 pin. |
