import { z } from "zod";
import type { DeviceCapability, DeviceRole } from "@/generated/prisma/client";
import { normalizeMacUppercase } from "@/lib/network/oui";
import {
  ControllerAdapterError,
  type ControllerConfigInput,
  type ControllerTestResult,
  type SyncedControllerDevice,
  type VendorControllerAdapter,
} from "./types";

const omadaApiKeyCredsSchema = z.object({
  apiKey: z.string().min(8),
  omadacId: z.string().min(1).optional(),
  mspId: z.string().min(1).optional(),
});

const omadaOAuthCredsSchema = z.object({
  clientId: z.string().min(4),
  clientSecret: z.string().min(4),
  omadacId: z.string().min(1).optional(),
  mspId: z.string().min(1).optional(),
});

type CachedOAuthToken = {
  accessToken: string;
  expiresAt: number;
};

const tokenCache = new Map<string, CachedOAuthToken>();

export function clearOmadaTokenCache() {
  tokenCache.clear();
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ControllerAdapterError("INVALID_CONFIG", "Omada controller URL must use HTTP or HTTPS");
  }
  return trimmed;
}

function resolveOmadacId(config: ControllerConfigInput, creds: { omadacId?: string }): string {
  const omadacId = (creds.omadacId ?? config.externalOrgId ?? "").trim();
  if (!omadacId) {
    throw new ControllerAdapterError("INVALID_CONFIG", "Omada Open API requires an Omada Controller ID (omadacId)");
  }
  return omadacId;
}

async function acquireOmadaBearerToken(
  config: ControllerConfigInput,
  baseUrl: string,
  forceRefresh = false,
): Promise<{ token: string; omadacId: string }> {
  if (config.authMode === "API_KEY") {
    const parsed = omadaApiKeyCredsSchema.safeParse(config.credentials);
    if (!parsed.success) {
      throw new ControllerAdapterError("INVALID_CONFIG", "Omada API Key credentials are invalid");
    }
    return {
      token: parsed.data.apiKey,
      omadacId: resolveOmadacId(config, parsed.data),
    };
  }

  if (config.authMode === "OAUTH_CLIENT_CREDENTIALS") {
    const parsed = omadaOAuthCredsSchema.safeParse(config.credentials);
    if (!parsed.success) {
      throw new ControllerAdapterError("INVALID_CONFIG", "Omada OAuth client credentials are invalid");
    }
    const omadacId = resolveOmadacId(config, parsed.data);
    const cacheKey = `${config.id}:${baseUrl}:${omadacId}:${parsed.data.clientId}`;
    const cached = tokenCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now() + 60_000) {
      return { token: cached.accessToken, omadacId };
    }

    const tokenUrl = `${baseUrl}/openapi/authorize/token?grant_type=client_credentials`;
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        omadacId,
        client_id: parsed.data.clientId,
        client_secret: parsed.data.clientSecret,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    const body = (await response.json().catch(() => null)) as {
      errorCode?: number;
      msg?: string;
      result?: { accessToken?: string; expiresIn?: number };
    } | null;

    if (!response.ok || (body?.errorCode !== undefined && body.errorCode !== 0) || !body?.result?.accessToken) {
      throw new ControllerAdapterError(
        "AUTH_FAILED",
        `Omada OAuth token exchange failed (HTTP ${response.status})${body?.msg ? `: ${body.msg}` : ""}`,
      );
    }

    // Omada Open API access tokens typically live 2 hours (7200s)
    const expiresInSec = Math.max(120, Number(body.result.expiresIn ?? 7200));
    tokenCache.set(cacheKey, {
      accessToken: body.result.accessToken,
      expiresAt: Date.now() + expiresInSec * 1000,
    });
    return { token: body.result.accessToken, omadacId };
  }

  throw new ControllerAdapterError(
    "INVALID_CONFIG",
    `Unsupported Omada auth mode '${config.authMode}'. Use API_KEY or OAUTH_CLIENT_CREDENTIALS.`,
  );
}

async function omadaApiRequest<T>(
  config: ControllerConfigInput,
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<{ data: T; omadacId: string }> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const execute = async (forceRefresh: boolean) => {
    const { token, omadacId } = await acquireOmadaBearerToken(config, baseUrl, forceRefresh);
    const fullPath = path.replace("{omadacId}", encodeURIComponent(omadacId));
    const url = `${baseUrl}${fullPath}`;
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    return { response, omadacId };
  };

  let { response, omadacId } = await execute(false);
  if (response.status === 401 && config.authMode === "OAUTH_CLIENT_CREDENTIALS") {
    ({ response, omadacId } = await execute(true));
  }

  const json = (await response.json().catch(() => null)) as {
    errorCode?: number;
    msg?: string;
    result?: T;
  } | null;

  if (!response.ok || (json?.errorCode !== undefined && json.errorCode !== 0)) {
    throw new ControllerAdapterError(
      response.status === 401 || response.status === 403 ? "AUTH_FAILED" : "REQUEST_FAILED",
      `Omada Open API request failed (HTTP ${response.status})${json?.msg ? `: ${json.msg}` : ""}`,
      json,
    );
  }

  return { data: (json?.result ?? ({} as T)) as T, omadacId };
}

type OmadaSiteRecord = {
  siteId?: string;
  id?: string;
  name?: string;
};

type OmadaDeviceRecord = {
  mac?: string;
  name?: string;
  type?: string;
  model?: string;
  ip?: string;
  firmwareVersion?: string;
  version?: string;
  status?: number | string;
  statusCategory?: number;
  clientNum?: number;
  userCount?: number;
  uptimeLong?: number;
  uptime?: string | number;
  channel?: string | number;
  wp2g?: { channel?: string | number };
  wp5g?: { channel?: string | number };
  ssidList?: Array<{ ssidName?: string; name?: string } | string>;
  ssids?: string[];
  [key: string]: unknown;
};

function mapOmadaDeviceRole(rawType?: string): { role: DeviceRole; capabilities: DeviceCapability[] } {
  const t = (rawType ?? "").toLowerCase();
  if (t.includes("switch")) {
    return { role: "SWITCH", capabilities: ["L2_SWITCH", "POE_PORTS", "CONTROLLER_SYNC"] };
  }
  if (t.includes("gateway") || t.includes("router")) {
    return { role: "GATEWAY_STANDALONE", capabilities: ["DHCP_ARP", "CONTROLLER_SYNC"] };
  }
  return { role: "ACCESS_POINT", capabilities: ["WIRELESS_AP", "WIRELESS_RADIO", "CONTROLLER_SYNC"] };
}

function isOmadaDeviceOnline(record: OmadaDeviceRecord): boolean {
  if (typeof record.status === "number") return record.status === 1 || record.status === 14;
  if (typeof record.status === "string") {
    const lower = record.status.toLowerCase();
    return lower === "connected" || lower === "online" || lower === "1";
  }
  if (typeof record.statusCategory === "number") return record.statusCategory === 1;
  return false;
}

function extractOmadaSsids(record: OmadaDeviceRecord): string[] {
  if (Array.isArray(record.ssids)) {
    return record.ssids.map(String).filter(Boolean);
  }
  if (Array.isArray(record.ssidList)) {
    return record.ssidList
      .map((item) => (typeof item === "string" ? item : String(item.ssidName ?? item.name ?? "")))
      .filter(Boolean);
  }
  return [];
}

function extractOmadaChannel(record: OmadaDeviceRecord): string | null {
  const parts: string[] = [];
  if (record.wp2g?.channel) parts.push(`2.4G:ch${record.wp2g.channel}`);
  if (record.wp5g?.channel) parts.push(`5G:ch${record.wp5g.channel}`);
  if (parts.length > 0) return parts.join(" / ");
  if (record.channel !== undefined && record.channel !== null && record.channel !== "") {
    return String(record.channel);
  }
  return null;
}

export class OmadaControllerAdapter implements VendorControllerAdapter {
  readonly controllerType = "OMADA_OPENAPI" as const;
  readonly displayName = "TP-Link Omada Open API";

  private async listSites(config: ControllerConfigInput): Promise<Array<{ id: string; name: string }>> {
    const { data } = await omadaApiRequest<{ data?: OmadaSiteRecord[]; sites?: OmadaSiteRecord[] }>(
      config,
      "/openapi/v1/{omadacId}/sites?page=1&pageSize=100",
    );
    const rawSites = Array.isArray(data?.data) ? data.data : Array.isArray(data?.sites) ? data.sites : [];
    return rawSites
      .map((site) => ({
        id: String(site.siteId ?? site.id ?? "").trim(),
        name: String(site.name ?? "Default Site").trim(),
      }))
      .filter((site) => site.id !== "");
  }

  async testConnection(config: ControllerConfigInput): Promise<ControllerTestResult> {
    const sites = await this.listSites(config);
    return {
      reachable: true,
      siteCount: sites.length,
      message: `Connected to Omada Open API (${sites.length} site${sites.length === 1 ? "" : "s"} visible).`,
    };
  }

  async syncDevices(config: ControllerConfigInput): Promise<SyncedControllerDevice[]> {
    const sites = await this.listSites(config);
    const devices: SyncedControllerDevice[] = [];

    for (const site of sites) {
      const { data } = await omadaApiRequest<{ data?: OmadaDeviceRecord[] }>(
        config,
        `/openapi/v1/{omadacId}/sites/${encodeURIComponent(site.id)}/devices?page=1&pageSize=100`,
      );
      const rawDevices = Array.isArray(data?.data) ? data.data : [];
      for (const item of rawDevices) {
        const mac = normalizeMacUppercase(item.mac);
        if (!mac) continue;
        const { role, capabilities } = mapOmadaDeviceRole(item.type);
        const clients = item.clientNum ?? item.userCount;
        const uptime = typeof item.uptimeLong === "number" ? item.uptimeLong : typeof item.uptime === "number" ? item.uptime : null;

        devices.push({
          externalId: `${site.id}:${mac}`,
          name: String(item.name || item.model || mac),
          macAddress: mac,
          model: item.model ? String(item.model) : null,
          ipAddress: item.ip ? String(item.ip) : null,
          firmwareVersion: item.firmwareVersion ? String(item.firmwareVersion) : item.version ? String(item.version) : null,
          online: isOmadaDeviceOnline(item),
          deviceRole: role,
          vendorType: "TPLINK_OMADA",
          capabilities,
          ssids: extractOmadaSsids(item),
          channel: extractOmadaChannel(item),
          connectedClients: typeof clients === "number" && Number.isFinite(clients) ? clients : null,
          uptimeSeconds: uptime !== null && Number.isFinite(uptime) ? uptime : null,
          siteIdExternal: site.id,
          siteName: site.name,
          raw: item,
        });
      }
    }

    return devices;
  }

  async rebootDevice(
    config: ControllerConfigInput,
    externalDeviceId: string,
    context?: { siteIdExternal?: string | null; macAddress?: string | null },
  ): Promise<{ ok: boolean; message: string }> {
    const [parsedSiteId, parsedMac] = externalDeviceId.includes(":")
      ? [externalDeviceId.slice(0, externalDeviceId.indexOf(":")), externalDeviceId.slice(externalDeviceId.indexOf(":") + 1)]
      : [context?.siteIdExternal ?? "", context?.macAddress ?? externalDeviceId];

    const siteId = (context?.siteIdExternal || parsedSiteId).trim();
    const mac = normalizeMacUppercase(context?.macAddress || parsedMac);
    if (!siteId || !mac) {
      throw new ControllerAdapterError("INVALID_CONFIG", "Omada device reboot requires both siteId and device MAC address");
    }

    await omadaApiRequest(
      config,
      `/openapi/v1/{omadacId}/sites/${encodeURIComponent(siteId)}/devices/${encodeURIComponent(mac)}/reboot`,
      { method: "POST" },
    );
    return { ok: true, message: `Reboot command sent to Omada device ${mac}.` };
  }
}

export const omadaControllerAdapter = new OmadaControllerAdapter();
