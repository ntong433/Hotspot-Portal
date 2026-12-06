import { Agent as HttpsAgent, request as httpsRequest, type RequestOptions } from "node:https";
import { URL } from "node:url";
import type { TLSSocket } from "node:tls";
import type { Router } from "@/generated/prisma/client";
import { decryptSecret } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";
import { normalizeMacUppercase } from "@/lib/network/oui";
import { buildHotspotExpirySchedule } from "@/lib/routeros-expiry";

export type RouterOsRecord = Record<string, string | number | boolean | null> & { ".id"?: string };

export type RouterOsPppSecret = {
  id: string;
  name: string;
  service: string;
  profile: string | null;
  callerId: string | null;
  remoteAddress: string | null;
  localAddress: string | null;
  disabled: boolean;
  comment: string | null;
  lastLoggedOut: string | null;
  raw: RouterOsRecord;
};

export type RouterOsPppActive = {
  id: string;
  name: string;
  service: string;
  callerId: string | null;
  address: string | null;
  uptimeSeconds: number;
  uptimeRaw: string | null;
  sessionId: string | null;
  rxBytes: bigint;
  txBytes: bigint;
  raw: RouterOsRecord;
};

export type RouterOsIpNeighbor = {
  id: string;
  interface: string | null;
  address: string | null;
  macAddress: string | null;
  identity: string | null;
  platform: string | null;
  version: string | null;
  board: string | null;
  systemDescription: string | null;
  discoveredBy: string | null;
  raw: RouterOsRecord;
};

export type RouterOsWirelessRegistration = {
  id: string;
  interface: string | null;
  macAddress: string | null;
  ssid: string | null;
  signalDbm: number | null;
  uptimeSeconds: number;
  rxBytes: bigint;
  txBytes: bigint;
  comment: string | null;
  raw: RouterOsRecord;
};

export type RouterOsBridgeHost = {
  id: string;
  macAddress: string | null;
  onInterface: string | null;
  bridge: string | null;
  vid: number | null;
  dynamic: boolean;
  local: boolean;
  invalid: boolean;
  age: string | null;
  raw: RouterOsRecord;
};

export type RouterOsArpEntry = {
  id: string;
  address: string | null;
  macAddress: string | null;
  interface: string | null;
  dynamic: boolean;
  complete: boolean;
  disabled: boolean;
  invalid: boolean;
  comment: string | null;
  raw: RouterOsRecord;
};

export class RouterOsError extends Error {
  constructor(message: string, public status?: number, public details?: unknown) {
    super(message);
    this.name = "RouterOsError";
  }
}

export class RouterOsClient {
  private baseUrl: URL;
  private password: string;
  private caPem?: string;
  private agent: HttpsAgent;

  constructor(private router: Pick<Router, "baseUrl" | "apiUsername" | "encryptedPassword" | "encryptedCaPem" | "tlsFingerprint" | "allowSelfSigned">) {
    this.baseUrl = new URL(router.baseUrl);
    if (this.baseUrl.protocol !== "https:") throw new RouterOsError("RouterOS REST URL must use HTTPS");
    if (!router.encryptedPassword) throw new RouterOsError("Router provisioning credentials have not been confirmed");
    if (router.allowSelfSigned && !router.tlsFingerprint) throw new RouterOsError("Self-signed RouterOS TLS requires an explicit SHA-256 certificate pin");
    this.password = decryptSecret(router.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
    this.caPem = router.encryptedCaPem ? decryptSecret(router.encryptedCaPem, coreEnv().CREDENTIAL_ENCRYPTION_KEY) : undefined;
    this.agent = new HttpsAgent({
      keepAlive: true,
      keepAliveMsecs: 15_000,
      maxSockets: 4,
      maxFreeSockets: 2,
      rejectUnauthorized: !router.allowSelfSigned,
      ...(this.caPem ? { ca: this.caPem } : {}),
    });
  }

  close() {
    this.agent.destroy();
  }

  async request<T = RouterOsRecord[]>(
    path: string,
    options: { method?: "GET" | "PUT" | "POST" | "PATCH" | "DELETE"; body?: unknown; proplist?: readonly string[] } = {},
  ) {
    const target = new URL(`/rest/${path.replace(/^\/+/, "")}`, this.baseUrl);
    if ((options.method ?? "GET") === "GET" && options.proplist?.length) {
      target.searchParams.set(".proplist", options.proplist.join(","));
    }
    const body = options.body === undefined ? undefined : JSON.stringify(options.body);
    const requestOptions: RequestOptions = {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || 443,
      path: `${target.pathname}${target.search}`,
      method: options.method ?? "GET",
      auth: `${this.router.apiUsername}:${this.password}`,
      agent: this.agent,
      rejectUnauthorized: !this.router.allowSelfSigned,
      ...(this.caPem ? { ca: this.caPem } : {}),
      timeout: 10_000,
      headers: {
        Accept: "application/json",
        Connection: "keep-alive",
        ...(body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}),
      },
    };

    return new Promise<T>((resolve, reject) => {
      const request = httpsRequest(requestOptions, (response) => {
        if (this.router.tlsFingerprint && response.socket) {
          const certificate = (response.socket as TLSSocket).getPeerCertificate?.();
          const actual = certificate?.fingerprint256?.replaceAll(":", "").toLowerCase();
          const expected = this.router.tlsFingerprint.replaceAll(":", "").toLowerCase();
          if (!actual || actual !== expected) {
            response.resume();
            reject(new RouterOsError("Router certificate fingerprint mismatch"));
            return;
          }
        }
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data: unknown = null;
          if (text) {
            try { data = JSON.parse(text); } catch { data = text; }
          }
          if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
            const detail = data && typeof data === "object" && !Array.isArray(data) && typeof (data as Record<string, unknown>).detail === "string" ? String((data as Record<string, unknown>).detail).slice(0, 500) : "";
            reject(new RouterOsError(`RouterOS returned HTTP ${response.statusCode ?? "unknown"}${detail ? `: ${detail}` : ""}`, response.statusCode, data));
            return;
          }
          resolve(data as T);
        });
      });
      request.on("timeout", () => request.destroy(new RouterOsError("RouterOS request timed out")));
      request.on("error", reject);
      if (body) request.write(body);
      request.end();
    });
  }

  async testConnection() {
    const [identity, resource, routerboard] = await Promise.all([
      this.request<RouterOsRecord | RouterOsRecord[]>("system/identity"),
      this.request<RouterOsRecord | RouterOsRecord[]>("system/resource"),
      this.request<RouterOsRecord | RouterOsRecord[]>("system/routerboard").catch(() => []),
    ]);
    return { identity: firstResponseRecord(identity), resource: firstResponseRecord(resource), routerboard: firstResponseRecord(routerboard) };
  }

  async discover(options: { includeWireless?: boolean } = {}) {
    const includeWireless = options.includeWireless !== false;
    const baseResources: Record<string, string> = {
      identity: "system/identity",
      resource: "system/resource",
      routerboard: "system/routerboard",
      license: "system/license",
      health: "system/health",
      clock: "system/clock",
      certificates: "certificate",
      logs: "log",
      interfaces: "interface",
      addresses: "ip/address",
      bridges: "interface/bridge",
      bridgePorts: "interface/bridge/port",
      dhcpServers: "ip/dhcp-server",
      dhcpNetworks: "ip/dhcp-server/network",
      dhcpLeases: "ip/dhcp-server/lease",
      dns: "ip/dns",
      nat: "ip/firewall/nat",
      firewall: "ip/firewall/filter",
      hotspotServers: "ip/hotspot",
      hotspotProfiles: "ip/hotspot/profile",
      hotspotUserProfiles: "ip/hotspot/user/profile",
      hotspotUsers: "ip/hotspot/user",
      hotspotActive: "ip/hotspot/active",
      walledGarden: "ip/hotspot/walled-garden",
      queues: "queue/simple",
      queueTrees: "queue/tree",
      pppProfiles: "ppp/profile",
      pppoeServers: "interface/pppoe-server/server",
      pppActive: "ppp/active",
      radius: "radius",
      files: "file",
      ipServices: "ip/service",
      userGroups: "user/group",
      dhcpClients: "ip/dhcp-client",
      routes: "ip/route",
      deviceMode: "system/device-mode",
    };
    const wirelessResources: Record<string, string> = includeWireless
      ? {
          wifiDatapaths: "interface/wifi/datapath",
          wifi: "interface/wifi",
          wifiRegistrations: "interface/wifi/registration-table",
          capsman: "caps-man/manager",
        }
      : {};
    const resources = { ...baseResources, ...wirelessResources };
    const entries = await Promise.all(Object.entries(resources).map(async ([key, path]) => {
      try { return [key, await this.request(path)] as const; }
      catch (error) { return [key, { unavailable: true, error: error instanceof Error ? error.message : String(error) }] as const; }
    }));
    const result = Object.fromEntries(entries);
    if (!includeWireless) {
      result.wifiDatapaths = [];
      result.wifi = [];
      result.wifiRegistrations = [];
      result.capsman = [];
    }
    return result;
  }

  async createBackup(name: string) {
    return this.request("system/backup/save", { method: "POST", body: { name, "dont-encrypt": "no" } });
  }

  async listFiles() {
    return this.request<RouterOsRecord[]>("file");
  }

  async readTextFile(name: string) {
    const chunks: string[] = [];
    for (let offset = 0; offset < 2_000_000; offset += 32_768) {
      const result = await this.request<RouterOsRecord[] | RouterOsRecord>("file/read", { method: "POST", body: { file: name, offset: String(offset), "chunk-size": "32768" } });
      const record = Array.isArray(result) ? result[0] : result;
      const data = String(record?.data ?? "");
      chunks.push(data);
      if (Buffer.byteLength(data) < 32_768) break;
    }
    return chunks.join("");
  }

  async ensureDirectory(name: string) {
    const files = await this.listFiles();
    if (files.some((item) => item.name === name && item.type === "directory")) return;
    await this.request("file", { method: "PUT", body: { name, type: "directory" } });
  }

  async writeTextFile(name: string, contents: string) {
    if (Buffer.byteLength(contents) >= 60 * 1024) throw new RouterOsError(`RouterOS text file '${name}' exceeds the safe 60 KiB contents limit`);
    const files = await this.listFiles();
    const existing = files.find((item) => item.name === name);
    if (existing?.[".id"]) return this.request(`file/${encodeURIComponent(String(existing[".id"]))}`, { method: "PATCH", body: { contents } });
    return this.request("file", { method: "PUT", body: { name, type: "file", contents } });
  }

  async provisionHotspotUser(input: {
    username: string;
    password: string;
    profile: string;
    sharedUsers: number;
    downloadKbps: number;
    uploadKbps: number;
    quotaBytes: bigint;
    expiresAt: Date;
    voucherId: string;
    limitUptimeSeconds?: number;
    enforceCalendarExpiry?: boolean;
    pendingFirstLogin?: boolean;
  }) {
    if (!/^[a-z0-9-]{3,64}$/.test(input.username)) throw new RouterOsError("Unsafe HotSpot username");
    const profiles = await this.request<RouterOsRecord[]>("ip/hotspot/user/profile");
    const profile = profiles.find((item) => item.name === input.profile);
    if (!profile) throw new RouterOsError(`Required approved RouterOS profile '${input.profile}' does not exist`);
    if (Number(profile["shared-users"] ?? 1) !== input.sharedUsers) throw new RouterOsError(`RouterOS profile '${input.profile}' allows ${profile["shared-users"] ?? 1} sessions; the purchased plan requires ${input.sharedUsers}`);
    if (!profileRateMatches(profile, input.uploadKbps, input.downloadKbps)) throw new RouterOsError(`RouterOS profile '${input.profile}' does not match the purchased ${input.downloadKbps}/${input.uploadKbps} Kbps download/upload aggregate rate`);

    const users = await this.request<RouterOsRecord[]>("ip/hotspot/user");
    const existing = users.find((user) => user.name === input.username);
    const marker = `jaytech:${input.voucherId}`;
    if (existing && !String(existing.comment ?? "").includes(marker)) throw new RouterOsError(`HotSpot username '${input.username}' already exists outside this order`);
    if (!existing) {
      await this.request("ip/hotspot/user", {
        method: "PUT",
        body: {
          name: input.username,
          password: input.password,
          profile: input.profile,
          "limit-bytes-total": input.quotaBytes.toString(),
          ...(input.limitUptimeSeconds ? { "limit-uptime": formatRouterOsDuration(input.limitUptimeSeconds) } : {}),
          comment: input.pendingFirstLogin ? `${marker} activation:first-login` : `${marker} expires:${input.expiresAt.toISOString()}`,
          disabled: "no",
        },
      });
    } else if (input.pendingFirstLogin && existing[".id"]) {
      await this.request(`ip/hotspot/user/${encodeURIComponent(String(existing[".id"]))}`, {
        method: "PATCH",
        body: { disabled: "no", comment: `${marker} activation:first-login` },
      });
    }

    const { schedulerName, onEvent } = buildHotspotExpirySchedule(input.username);
    const existingSchedulers = await this.request<RouterOsRecord[]>("system/scheduler");
    const existingScheduler = existingSchedulers.find((item) => item.name === schedulerName);
    if (input.pendingFirstLogin) {
      const prematureScheduler = existingScheduler && String(existingScheduler.comment ?? "").includes(marker) ? existingScheduler : undefined;
      if (prematureScheduler?.[".id"]) {
        await this.request(`system/scheduler/${encodeURIComponent(String(prematureScheduler[".id"]))}`, { method: "DELETE" });
      }
    }
    if (input.enforceCalendarExpiry !== false && !input.pendingFirstLogin) {
      if (existingScheduler && !String(existingScheduler.comment ?? "").includes(marker)) {
        throw new RouterOsError(`Expiry scheduler '${schedulerName}' already exists outside this voucher`);
      }
      const clock = await this.request<RouterOsRecord | RouterOsRecord[]>("system/clock");
      const timestamp = routerOsTimestamp(input.expiresAt, extractRouterClockTimezone(clock));
      const schedulerBody = {
        "start-date": timestamp.date,
        "start-time": timestamp.time,
        policy: "read,write,policy,test",
        "on-event": onEvent,
        comment: marker,
        disabled: "no",
      };
      if (existingScheduler?.[".id"]) {
        await this.request(`system/scheduler/${encodeURIComponent(String(existingScheduler[".id"]))}`, { method: "PATCH", body: schedulerBody });
      } else {
        await this.request("system/scheduler", { method: "PUT", body: { name: schedulerName, ...schedulerBody } });
      }
    }

    const verified = (await this.request<RouterOsRecord[]>("ip/hotspot/user")).find((user) => user.name === input.username);
    if (!verified || !String(verified.comment ?? "").includes(marker)) throw new RouterOsError("RouterOS user verification failed after creation");
    return verified;
  }

  async renewHotspotUser(input: { username: string; profile: string; sharedUsers: number; downloadKbps: number; uploadKbps: number; totalQuotaBytes: bigint; expiresAt: Date; voucherId: string; limitUptimeSeconds?: number; enforceCalendarExpiry?: boolean; renewalKey?: string }) {
    if (!/^[a-z0-9-]{3,64}$/.test(input.username)) throw new RouterOsError("Unsafe HotSpot username");
    const profiles = await this.request<RouterOsRecord[]>("ip/hotspot/user/profile");
    const profile = profiles.find((item) => item.name === input.profile);
    if (!profile) throw new RouterOsError(`Required approved RouterOS profile '${input.profile}' does not exist`);
    if (Number(profile["shared-users"] ?? 1) !== input.sharedUsers) throw new RouterOsError(`RouterOS profile '${input.profile}' does not match the ${input.sharedUsers}-device plan`);
    if (!profileRateMatches(profile, input.uploadKbps, input.downloadKbps)) throw new RouterOsError(`RouterOS profile '${input.profile}' does not match the purchased aggregate speed`);

    const marker = `jaytech:${input.voucherId}`;
    const renewalMarker = input.renewalKey ? ` ${input.renewalKey}` : "";
    const user = (await this.request<RouterOsRecord[]>("ip/hotspot/user")).find((item) => item.name === input.username);
    if (!user?.[".id"] || !String(user.comment ?? "").includes(marker)) throw new RouterOsError("The existing RouterOS account cannot be safely matched to this subscription");
    await this.request(`ip/hotspot/user/${encodeURIComponent(String(user[".id"]))}`, {
      method: "PATCH",
      body: {
        profile: input.profile,
        "limit-bytes-total": input.totalQuotaBytes.toString(),
        ...(input.limitUptimeSeconds ? { "limit-uptime": formatRouterOsDuration(input.limitUptimeSeconds) } : {}),
        disabled: "no",
        comment: `${marker}${renewalMarker} expires:${input.expiresAt.toISOString()}`.slice(0, 240),
      },
    });

    const { schedulerName, onEvent } = buildHotspotExpirySchedule(input.username);
    const schedulers = await this.request<RouterOsRecord[]>("system/scheduler");
    const scheduler = schedulers.find((item) => item.name === schedulerName);
    if (input.enforceCalendarExpiry !== false) {
      const clock = await this.request<RouterOsRecord | RouterOsRecord[]>("system/clock");
      const timestamp = routerOsTimestamp(input.expiresAt, extractRouterClockTimezone(clock));
      const schedulerBody = { "start-date": timestamp.date, "start-time": timestamp.time, policy: "read,write,policy,test", "on-event": onEvent, comment: marker, disabled: "no" };
      if (scheduler?.[".id"]) await this.request(`system/scheduler/${encodeURIComponent(String(scheduler[".id"]))}`, { method: "PATCH", body: schedulerBody });
      else await this.request("system/scheduler", { method: "PUT", body: { name: schedulerName, ...schedulerBody } });
    } else if (scheduler?.[".id"] && String(scheduler.comment ?? "").includes(marker)) {
      await this.request(`system/scheduler/${encodeURIComponent(String(scheduler[".id"]))}`, { method: "DELETE" });
    }

    const verified = (await this.request<RouterOsRecord[]>("ip/hotspot/user")).find((item) => item.name === input.username);
    const disabled = String(verified?.disabled ?? "false");
    if (!verified || disabled === "true" || disabled === "yes" || BigInt(String(verified["limit-bytes-total"] ?? 0)) !== input.totalQuotaBytes) throw new RouterOsError("RouterOS renewal verification failed");
    return verified;
  }

  async disconnectUserActiveSessions(username: string) {
    const active = await this.request<RouterOsRecord[]>("ip/hotspot/active").catch(() => []);
    const matching = active.filter((item) => item.user === username && item[".id"]);
    let disconnected = 0;
    for (const session of matching) {
      try {
        await this.request(`ip/hotspot/active/${encodeURIComponent(String(session[".id"]))}`, { method: "DELETE" });
        disconnected += 1;
      } catch {
        // continue
      }
    }
    return disconnected;
  }

  async updateHotspotUserDisabled(routerUserId: string, disabled: boolean, reason?: string) {
    const users = await this.request<RouterOsRecord[]>("ip/hotspot/user");
    const user = users.find((item) => String(item[".id"]) === routerUserId);
    if (!user) throw new RouterOsError("RouterOS user not found");
    const currentComment = String(user.comment ?? "");
    const cleanComment = currentComment.replace(/\s+suspended:[^;]+/g, "");
    const comment = disabled && reason ? `${cleanComment} suspended:${reason}`.slice(0, 240) : cleanComment;
    await this.request(`ip/hotspot/user/${encodeURIComponent(routerUserId)}`, {
      method: "PATCH",
      body: { disabled: disabled ? "yes" : "no", comment },
    });
  }

  async updateHotspotUserQuota(routerUserId: string, totalQuotaBytes: bigint) {
    await this.request(`ip/hotspot/user/${encodeURIComponent(routerUserId)}`, {
      method: "PATCH",
      body: { "limit-bytes-total": totalQuotaBytes.toString() },
    });
  }

  async updateHotspotUserScheduler(username: string, expiresAt: Date, voucherId: string) {
    const marker = `jaytech:${voucherId}`;
    const { schedulerName, onEvent } = buildHotspotExpirySchedule(username);
    const schedulers = await this.request<RouterOsRecord[]>("system/scheduler");
    const scheduler = schedulers.find((item) => item.name === schedulerName);
    if (scheduler && !String(scheduler.comment ?? "").includes(marker)) {
      throw new RouterOsError(`Expiry scheduler '${schedulerName}' already exists outside this voucher`);
    }
    const clock = await this.request<RouterOsRecord | RouterOsRecord[]>("system/clock");
    const timestamp = routerOsTimestamp(expiresAt, extractRouterClockTimezone(clock));
    const schedulerBody = {
      "start-date": timestamp.date,
      "start-time": timestamp.time,
      policy: "read,write,policy,test",
      "on-event": onEvent,
      comment: marker,
      disabled: "no",
    };
    if (scheduler?.[".id"]) {
      await this.request(`system/scheduler/${encodeURIComponent(String(scheduler[".id"]))}`, { method: "PATCH", body: schedulerBody });
    } else {
      await this.request("system/scheduler", { method: "PUT", body: { name: schedulerName, ...schedulerBody } });
    }
  }

  async activateHotspotUserCalendar(username: string, expiresAt: Date, voucherId: string) {
    const marker = `jaytech:${voucherId}`;
    const user = await this.getManagedHotspotUser(username, voucherId);
    await this.request(`ip/hotspot/user/${encodeURIComponent(String(user[".id"]))}`, {
      method: "PATCH",
      body: { disabled: "no", comment: `${marker} expires:${expiresAt.toISOString()}` },
    });
    await this.updateHotspotUserScheduler(username, expiresAt, voucherId);
    const verified = await this.getManagedHotspotUser(username, voucherId);
    if (!String(verified.comment ?? "").includes(`expires:${expiresAt.toISOString()}`)) {
      throw new RouterOsError("RouterOS did not retain the first-login expiry marker");
    }
    return verified;
  }

  async getManagedHotspotUser(username: string, voucherId: string) {
    if (!/^[a-z0-9-]{3,64}$/.test(username)) throw new RouterOsError("Unsafe HotSpot username");
    const marker = `jaytech:${voucherId}`;
    const user = (await this.request<RouterOsRecord[]>("ip/hotspot/user")).find((item) => item.name === username);
    if (!user?.[".id"] || !String(user.comment ?? "").includes(marker)) throw new RouterOsError("The RouterOS account cannot be safely matched to this voucher");
    return user;
  }

  async expireManagedHotspotUser(username: string, voucherId: string) {
    const user = await this.getManagedHotspotUser(username, voucherId);
    // Disable the user FIRST so captive-portal clients cannot auto-reconnect
    // while active sessions are being terminated.
    await this.request(`ip/hotspot/user/${encodeURIComponent(String(user[".id"]))}`, {
      method: "PATCH",
      body: { disabled: "yes" },
    });
    await this.disconnectUserActiveSessions(username);

    const [verifiedUser, active] = await Promise.all([
      this.getManagedHotspotUser(username, voucherId),
      this.request<RouterOsRecord[]>("ip/hotspot/active"),
    ]);
    const disabled = String(verifiedUser.disabled ?? "false");
    if (disabled !== "true" && disabled !== "yes") throw new RouterOsError("RouterOS did not disable the expired HotSpot user");
    if (active.some((session) => session.user === username)) throw new RouterOsError("RouterOS retained an active session for the expired HotSpot user");
    return verifiedUser;
  }

  async revokeManagedHotspotUser(input: { username: string; voucherId: string; routerUserId?: string | null; removeScheduler?: boolean; reason: string }) {
    if (!/^[a-z0-9-]{3,64}$/.test(input.username)) throw new RouterOsError("Unsafe HotSpot username");
    const marker = `jaytech:${input.voucherId}`;
    const users = await this.request<RouterOsRecord[]>("ip/hotspot/user");
    const user = users.find((item) => (input.routerUserId && String(item[".id"]) === input.routerUserId) || (item.name === input.username && String(item.comment ?? "").includes(marker)));
    if (user?.[".id"]) {
      const cleanComment = String(user.comment ?? marker).replace(/\s+suspended:[^;]+/g, "");
      await this.request(`ip/hotspot/user/${encodeURIComponent(String(user[".id"]))}`, {
        method: "PATCH",
        body: { disabled: "yes", comment: `${cleanComment} suspended:${input.reason}`.slice(0, 240) },
      });
    }
    await this.disconnectUserActiveSessions(input.username);
    if (input.removeScheduler) {
      const schedulerName = `expire-${input.username}`;
      const schedulers = await this.request<RouterOsRecord[]>("system/scheduler");
      const scheduler = schedulers.find((item) => item.name === schedulerName && String(item.comment ?? "").includes(marker));
      if (scheduler?.[".id"]) {
        await this.request(`system/scheduler/${encodeURIComponent(String(scheduler[".id"]))}`, { method: "DELETE" });
      }
    }
  }

  async extendHotspotUserUptime(input: { username: string; voucherId: string; limitUptimeSeconds: number; compensationKey?: string }) {
    if (!/^[a-z0-9-]{3,64}$/.test(input.username)) throw new RouterOsError("Unsafe HotSpot username");
    const marker = `jaytech:${input.voucherId}`;
    const user = await this.getManagedHotspotUser(input.username, input.voucherId);
    const compensationMarker = input.compensationKey ? ` comp:${input.compensationKey}` : "";
    const existingComment = String(user.comment ?? marker);
    await this.request(`ip/hotspot/user/${encodeURIComponent(String(user[".id"]))}`, {
      method: "PATCH",
      body: { "limit-uptime": formatRouterOsDuration(input.limitUptimeSeconds), disabled: "no", comment: `${existingComment}${existingComment.includes(compensationMarker) ? "" : compensationMarker}`.slice(0, 240) },
    });
    const schedulerName = `expire-${input.username}`;
    const scheduler = (await this.request<RouterOsRecord[]>("system/scheduler")).find((item) => item.name === schedulerName && String(item.comment ?? "").includes(marker));
    if (scheduler?.[".id"]) await this.request(`system/scheduler/${encodeURIComponent(String(scheduler[".id"]))}`, { method: "DELETE" });
    const verified = (await this.request<RouterOsRecord[]>("ip/hotspot/user")).find((item) => item.name === input.username);
    if (!verified || parseRouterOsDurationSeconds(String(verified["limit-uptime"] ?? "")) !== input.limitUptimeSeconds) {
      throw new RouterOsError("RouterOS uptime compensation verification failed");
    }
    return verified;
  }

  async upsertHotspotUserProfile(input: {
    name: string;
    rateLimit: string;
    sharedUsers: number;
    sessionTimeout?: string;
    idleTimeout?: string;
    keepaliveTimeout?: string;
    addressPool?: string;
  }) {
    const profiles = await this.request<RouterOsRecord[]>("ip/hotspot/user/profile");
    const existing = profiles.find((item) => item.name === input.name);
    const body: Record<string, string> = {
      name: input.name,
      "rate-limit": input.rateLimit,
      "shared-users": String(input.sharedUsers),
      ...(input.sessionTimeout ? { "session-timeout": input.sessionTimeout } : {}),
      ...(input.idleTimeout ? { "idle-timeout": input.idleTimeout } : {}),
      ...(input.keepaliveTimeout ? { "keepalive-timeout": input.keepaliveTimeout } : {}),
      ...(input.addressPool ? { "address-pool": input.addressPool } : {}),
    };
    if (existing?.[".id"]) {
      return this.request(`ip/hotspot/user/profile/${encodeURIComponent(String(existing[".id"]))}`, {
        method: "PATCH",
        body,
      });
    }
    return this.request("ip/hotspot/user/profile", {
      method: "PUT",
      body,
    });
  }

  async deleteHotspotUserProfile(profileName: string) {
    const profiles = await this.request<RouterOsRecord[]>("ip/hotspot/user/profile");
    const existing = profiles.find((item) => item.name === profileName);
    if (!existing?.[".id"]) throw new RouterOsError(`HotSpot user profile '${profileName}' not found`);
    return this.request(`ip/hotspot/user/profile/${encodeURIComponent(String(existing[".id"]))}`, {
      method: "DELETE",
    });
  }

  // ---- PPPoE Management (RouterOS v7 REST) ----

  async listPppSecrets(): Promise<RouterOsPppSecret[]> {
    try {
      const records = await this.request<RouterOsRecord[]>("ppp/secret", {
        proplist: [
          ".id",
          "name",
          "service",
          "profile",
          "caller-id",
          "remote-address",
          "local-address",
          "disabled",
          "comment",
          "last-logged-out",
        ],
      });
      return toRecordArray(records).map(parsePppSecretRecord);
    } catch {
      return [];
    }
  }

  async listPppActive(): Promise<RouterOsPppActive[]> {
    try {
      const records = await this.request<RouterOsRecord[]>("ppp/active", {
        proplist: [
          ".id",
          "name",
          "service",
          "caller-id",
          "address",
          "uptime",
          "session-id",
          "rx-byte",
          "tx-byte",
          "bytes-in",
          "bytes-out",
        ],
      });
      return toRecordArray(records).map(parsePppActiveRecord);
    } catch {
      return [];
    }
  }

  async createPppSecret(input: {
    name: string;
    password: string;
    profile?: string;
    service?: string;
    callerId?: string | null;
    remoteAddress?: string | null;
    localAddress?: string | null;
    comment?: string | null;
    disabled?: boolean;
  }): Promise<RouterOsPppSecret> {
    if (!/^[a-zA-Z0-9._@-]{2,64}$/.test(input.name)) {
      throw new RouterOsError("Unsafe PPPoE username");
    }
    const callerIdUpper = input.callerId ? formatPppCallerIdMac(input.callerId) : undefined;
    const body: Record<string, string> = {
      name: input.name,
      password: input.password,
      service: input.service || "pppoe",
      disabled: input.disabled ? "yes" : "no",
      ...(input.profile ? { profile: input.profile } : {}),
      ...(callerIdUpper ? { "caller-id": callerIdUpper } : {}),
      ...(input.remoteAddress ? { "remote-address": input.remoteAddress } : {}),
      ...(input.localAddress ? { "local-address": input.localAddress } : {}),
      ...(input.comment ? { comment: input.comment.slice(0, 240) } : {}),
    };
    const created = await this.request<RouterOsRecord | RouterOsRecord[]>("ppp/secret", {
      method: "PUT",
      body,
    });
    return parsePppSecretRecord(firstResponseRecord(created));
  }

  async updatePppSecret(
    secretId: string,
    input: {
      password?: string;
      profile?: string;
      service?: string;
      callerId?: string | null;
      remoteAddress?: string | null;
      localAddress?: string | null;
      comment?: string | null;
      disabled?: boolean;
    },
  ): Promise<RouterOsPppSecret> {
    const body: Record<string, string> = {};
    if (input.password !== undefined) body.password = input.password;
    if (input.profile !== undefined) body.profile = input.profile;
    if (input.service !== undefined) body.service = input.service;
    if (input.callerId !== undefined) {
      body["caller-id"] = input.callerId ? formatPppCallerIdMac(input.callerId) : "";
    }
    if (input.remoteAddress !== undefined) body["remote-address"] = input.remoteAddress ?? "";
    if (input.localAddress !== undefined) body["local-address"] = input.localAddress ?? "";
    if (input.comment !== undefined) body.comment = (input.comment ?? "").slice(0, 240);
    if (input.disabled !== undefined) body.disabled = input.disabled ? "yes" : "no";

    const updated = await this.request<RouterOsRecord | RouterOsRecord[]>(
      `ppp/secret/${encodeURIComponent(secretId)}`,
      { method: "PATCH", body },
    );
    return parsePppSecretRecord(firstResponseRecord(updated));
  }

  async setPppSecretCallerId(secretId: string, macAddress: string | null): Promise<RouterOsPppSecret> {
    const callerId = macAddress ? formatPppCallerIdMac(macAddress) : "";
    const updated = await this.request<RouterOsRecord | RouterOsRecord[]>(
      `ppp/secret/${encodeURIComponent(secretId)}`,
      { method: "PATCH", body: { "caller-id": callerId } },
    );
    return parsePppSecretRecord(firstResponseRecord(updated));
  }

  async setPppSecretDisabled(secretId: string, disabled: boolean): Promise<RouterOsPppSecret> {
    const updated = await this.request<RouterOsRecord | RouterOsRecord[]>(
      `ppp/secret/${encodeURIComponent(secretId)}`,
      { method: "PATCH", body: { disabled: disabled ? "yes" : "no" } },
    );
    return parsePppSecretRecord(firstResponseRecord(updated));
  }

  async disconnectPppActive(target: { activeId?: string; username?: string }): Promise<number> {
    if (target.activeId) {
      await this.request(`ppp/active/${encodeURIComponent(target.activeId)}`, { method: "DELETE" });
      return 1;
    }
    if (!target.username) return 0;
    const active = await this.listPppActive();
    const matching = active.filter((session) => session.name === target.username && session.id);
    let disconnected = 0;
    for (const session of matching) {
      try {
        await this.request(`ppp/active/${encodeURIComponent(session.id)}`, { method: "DELETE" });
        disconnected += 1;
      } catch {
        // continue disconnecting remaining sessions
      }
    }
    return disconnected;
  }

  // ---- Layer-2 & Neighbor Auto-Discovery ----

  async listIpNeighbors(): Promise<RouterOsIpNeighbor[]> {
    try {
      const records = await this.request<RouterOsRecord[]>("ip/neighbor", {
        proplist: [
          ".id",
          "interface",
          "address",
          "address4",
          "mac-address",
          "identity",
          "platform",
          "version",
          "board",
          "system-description",
          "discovered-by",
        ],
      });
      return toRecordArray(records).map(parseIpNeighborRecord);
    } catch {
      return [];
    }
  }

  async listWirelessRegistrations(options: { includeWireless?: boolean } = {}): Promise<RouterOsWirelessRegistration[]> {
    if (options.includeWireless === false) return [];
    const proplist = [
      ".id",
      "interface",
      "mac-address",
      "ssid",
      "signal",
      "signal-strength",
      "uptime",
      "rx-bytes",
      "tx-bytes",
      "bytes",
      "comment",
    ];
    let records: RouterOsRecord[] = [];
    try {
      records = toRecordArray(
        await this.request<RouterOsRecord[]>("interface/wireless/registration-table", { proplist }),
      );
    } catch {
      records = [];
    }
    if (records.length === 0) {
      try {
        records = toRecordArray(
          await this.request<RouterOsRecord[]>("interface/wifi/registration-table", { proplist }),
        );
      } catch {
        records = [];
      }
    }
    return records.map(parseWirelessRegistrationRecord);
  }

  async listBridgeHosts(): Promise<RouterOsBridgeHost[]> {
    try {
      const records = await this.request<RouterOsRecord[]>("interface/bridge/host", {
        proplist: [".id", "mac-address", "on-interface", "bridge", "vid", "dynamic", "local", "invalid", "age"],
      });
      return toRecordArray(records).map(parseBridgeHostRecord);
    } catch {
      return [];
    }
  }

  async listArpEntries(): Promise<RouterOsArpEntry[]> {
    try {
      const records = await this.request<RouterOsRecord[]>("ip/arp", {
        proplist: [".id", "address", "mac-address", "interface", "dynamic", "complete", "disabled", "invalid", "comment"],
      });
      return toRecordArray(records).map(parseArpEntryRecord);
    } catch {
      return [];
    }
  }
}

function toRecordArray(value: unknown): RouterOsRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is RouterOsRecord => Boolean(item) && typeof item === "object")
    : [];
}

function optionalStr(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).replaceAll("\u0000", "").trim();
  return text === "" ? null : text;
}

export function parseRouterOsBool(value: unknown): boolean {
  return value === true || value === "true" || value === "yes";
}

export function parseRouterOsInt(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  // RouterOS signal-strength strings can arrive like "-62@54Mbps" or "-62dBm"
  const match = String(value).trim().match(/^-?\d+/);
  if (!match) return null;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseRouterOsBigInt(value: unknown): bigint {
  if (value === undefined || value === null || value === "") return 0n;
  try {
    const cleaned = String(value).trim().split(",")[0];
    return BigInt(cleaned || "0");
  } catch {
    return 0n;
  }
}

export function formatPppCallerIdMac(macAddress: string): string {
  const normalized = normalizeMacUppercase(macAddress);
  if (!normalized) {
    throw new RouterOsError(`Invalid MAC address for PPPoE caller-id: '${macAddress}'`);
  }
  return normalized;
}

export function parsePppSecretRecord(record: RouterOsRecord): RouterOsPppSecret {
  const rawCallerId = optionalStr(record["caller-id"]);
  return {
    id: optionalStr(record[".id"]) ?? "",
    name: optionalStr(record.name) ?? "",
    service: optionalStr(record.service) ?? "any",
    profile: optionalStr(record.profile),
    callerId: rawCallerId ? (normalizeMacUppercase(rawCallerId) ?? rawCallerId.toUpperCase()) : null,
    remoteAddress: optionalStr(record["remote-address"]),
    localAddress: optionalStr(record["local-address"]),
    disabled: parseRouterOsBool(record.disabled),
    comment: optionalStr(record.comment),
    lastLoggedOut: optionalStr(record["last-logged-out"]),
    raw: record,
  };
}

export function parsePppActiveRecord(record: RouterOsRecord): RouterOsPppActive {
  const rawCallerId = optionalStr(record["caller-id"]);
  const uptimeRaw = optionalStr(record.uptime);
  return {
    id: optionalStr(record[".id"]) ?? "",
    name: optionalStr(record.name) ?? "",
    service: optionalStr(record.service) ?? "pppoe",
    callerId: rawCallerId ? (normalizeMacUppercase(rawCallerId) ?? rawCallerId.toUpperCase()) : null,
    address: optionalStr(record.address),
    uptimeSeconds: uptimeRaw ? parseRouterOsDurationSeconds(uptimeRaw) : 0,
    uptimeRaw,
    sessionId: optionalStr(record["session-id"]),
    rxBytes: parseRouterOsBigInt(record["rx-byte"] ?? record["bytes-in"]),
    txBytes: parseRouterOsBigInt(record["tx-byte"] ?? record["bytes-out"]),
    raw: record,
  };
}

export function parseIpNeighborRecord(record: RouterOsRecord): RouterOsIpNeighbor {
  return {
    id: optionalStr(record[".id"]) ?? "",
    interface: optionalStr(record.interface),
    address: optionalStr(record.address4 ?? record.address),
    macAddress: normalizeMacUppercase(optionalStr(record["mac-address"])),
    identity: optionalStr(record.identity),
    platform: optionalStr(record.platform),
    version: optionalStr(record.version),
    board: optionalStr(record.board),
    systemDescription: optionalStr(record["system-description"]),
    discoveredBy: optionalStr(record["discovered-by"]),
    raw: record,
  };
}

export function parseWirelessRegistrationRecord(record: RouterOsRecord): RouterOsWirelessRegistration {
  const bytesPair = optionalStr(record.bytes)?.split(",");
  const txBytes = record["tx-bytes"] !== undefined ? parseRouterOsBigInt(record["tx-bytes"]) : parseRouterOsBigInt(bytesPair?.[0]);
  const rxBytes = record["rx-bytes"] !== undefined ? parseRouterOsBigInt(record["rx-bytes"]) : parseRouterOsBigInt(bytesPair?.[1]);
  const uptimeRaw = optionalStr(record.uptime);
  return {
    id: optionalStr(record[".id"]) ?? "",
    interface: optionalStr(record.interface),
    macAddress: normalizeMacUppercase(optionalStr(record["mac-address"])),
    ssid: optionalStr(record.ssid),
    signalDbm: parseRouterOsInt(record.signal ?? record["signal-strength"]),
    uptimeSeconds: uptimeRaw ? parseRouterOsDurationSeconds(uptimeRaw) : 0,
    rxBytes,
    txBytes,
    comment: optionalStr(record.comment),
    raw: record,
  };
}

export function parseBridgeHostRecord(record: RouterOsRecord): RouterOsBridgeHost {
  return {
    id: optionalStr(record[".id"]) ?? "",
    macAddress: normalizeMacUppercase(optionalStr(record["mac-address"])),
    onInterface: optionalStr(record["on-interface"]),
    bridge: optionalStr(record.bridge),
    vid: parseRouterOsInt(record.vid),
    dynamic: parseRouterOsBool(record.dynamic),
    local: parseRouterOsBool(record.local),
    invalid: parseRouterOsBool(record.invalid),
    age: optionalStr(record.age),
    raw: record,
  };
}

export function parseArpEntryRecord(record: RouterOsRecord): RouterOsArpEntry {
  return {
    id: optionalStr(record[".id"]) ?? "",
    address: optionalStr(record.address),
    macAddress: normalizeMacUppercase(optionalStr(record["mac-address"])),
    interface: optionalStr(record.interface),
    dynamic: parseRouterOsBool(record.dynamic),
    complete: record.complete === undefined ? true : parseRouterOsBool(record.complete),
    disabled: parseRouterOsBool(record.disabled),
    invalid: parseRouterOsBool(record.invalid),
    comment: optionalStr(record.comment),
    raw: record,
  };
}

function firstResponseRecord(value: RouterOsRecord | RouterOsRecord[]) {
  return Array.isArray(value) ? value[0] ?? {} : value;
}

export function extractRouterClockTimezone(clock: RouterOsRecord | RouterOsRecord[] | null | undefined, fallback = "Africa/Lagos") {
  if (!clock) return fallback;
  const record = firstResponseRecord(clock);
  const tz = record["time-zone-name"];
  return typeof tz === "string" && tz.trim() ? tz.trim() : fallback;
}

export function formatRouterOsDuration(seconds: number) {
  let remaining = Math.max(0, Math.floor(seconds));
  const days = Math.floor(remaining / 86400); remaining %= 86400;
  const hours = Math.floor(remaining / 3600); remaining %= 3600;
  const minutes = Math.floor(remaining / 60); remaining %= 60;
  return `${days ? `${days}d` : ""}${hours ? `${hours}h` : ""}${minutes ? `${minutes}m` : ""}${remaining || (!days && !hours && !minutes) ? `${remaining}s` : ""}`;
}

export function parseRouterOsDurationSeconds(value: string) {
  if (!value || value === "0s" || value === "0") return 0;
  const units: Record<string, number> = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  let total = 0;
  for (const match of value.matchAll(/(\d+)(w|d|h|m|s)/g)) total += Number(match[1]) * units[match[2]];
  return total;
}

export function routerOsTimestamp(date: Date, requestedTimeZone: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: requestedTimeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  }
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "00";
  const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"][Number(value("month")) - 1];
  return { date: `${month}/${value("day")}/${value("year")}`, time: `${value("hour")}:${value("minute")}:${value("second")}` };
}

function profileRateMatches(profile: RouterOsRecord, expectedUploadKbps: number, expectedDownloadKbps: number) {
  const ratePair = String(profile["rate-limit"] ?? "").trim().split(/\s+/)[0];
  const [upload, download = upload] = ratePair.split("/");
  return routerRateKbps(upload) === expectedUploadKbps && routerRateKbps(download) === expectedDownloadKbps;
}

function routerRateKbps(value: string | undefined) {
  const match = value?.match(/^(\d+(?:\.\d+)?)([kKmMgG]?)$/);
  if (!match) return Number.NaN;
  const multiplier = match[2].toLowerCase() === "g" ? 1_000_000 : match[2].toLowerCase() === "m" ? 1_000 : match[2].toLowerCase() === "k" ? 1 : 0.001;
  return Number(match[1]) * multiplier;
}
