import { z } from "zod";
import { normalizeMacUppercase } from "@/lib/network/oui";
import {
  ControllerAdapterError,
  type ControllerConfigInput,
  type ControllerTestResult,
  type SyncedControllerDevice,
  type VendorControllerAdapter,
} from "./types";

const grandstreamCredsSchema = z.object({
  appId: z.string().min(4),
  secretKey: z.string().min(4),
  networkId: z.union([z.string(), z.number()]).optional(),
});

type CachedGwnToken = {
  accessToken: string;
  expiresAt: number;
};

const gwnTokenCache = new Map<string, CachedGwnToken>();

export function clearGrandstreamTokenCache() {
  gwnTokenCache.clear();
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ControllerAdapterError("INVALID_CONFIG", "Grandstream GWN controller URL must use HTTP or HTTPS");
  }
  return trimmed;
}

async function acquireGwnAccessToken(
  config: ControllerConfigInput,
  baseUrl: string,
  forceRefresh = false,
): Promise<{ accessToken: string; networkId?: string }> {
  const parsed = grandstreamCredsSchema.safeParse(config.credentials);
  if (!parsed.success) {
    throw new ControllerAdapterError("INVALID_CONFIG", "Grandstream GWN credentials require valid appId and secretKey");
  }

  const networkId =
    parsed.data.networkId !== undefined
      ? String(parsed.data.networkId)
      : config.externalOrgId
        ? String(config.externalOrgId)
        : undefined;

  const cacheKey = `${config.id}:${baseUrl}:${parsed.data.appId}`;
  const cached = gwnTokenCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now() + 60_000) {
    return { accessToken: cached.accessToken, networkId };
  }

  const tokenUrl = `${baseUrl}/oauth/token`;
  const formBody = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: parsed.data.appId,
    client_secret: parsed.data.secretKey,
  });

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: formBody.toString(),
    signal: AbortSignal.timeout(12_000),
  });

  const body = (await response.json().catch(() => null)) as {
    access_token?: string;
    accessToken?: string;
    expires_in?: number;
    error_description?: string;
    msg?: string;
  } | null;

  const accessToken = body?.access_token ?? body?.accessToken;
  if (!response.ok || !accessToken) {
    throw new ControllerAdapterError(
      "AUTH_FAILED",
      `Grandstream GWN OAuth authentication failed (HTTP ${response.status})${body?.error_description || body?.msg ? `: ${body?.error_description ?? body?.msg}` : ""}`,
    );
  }

  const expiresInSec = Math.max(120, Number(body?.expires_in ?? 3600));
  gwnTokenCache.set(cacheKey, {
    accessToken,
    expiresAt: Date.now() + expiresInSec * 1000,
  });

  return { accessToken, networkId };
}

async function gwnApiRequest<T>(
  config: ControllerConfigInput,
  path: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const execute = async (forceRefresh: boolean) => {
    const { accessToken, networkId } = await acquireGwnAccessToken(config, baseUrl, forceRefresh);
    const bodyPayload = {
      ...(networkId && payload.networkId === undefined ? { networkId } : {}),
      ...payload,
    };
    return fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15_000),
    });
  };

  let response = await execute(false);
  if (response.status === 401) {
    response = await execute(true);
  }

  const json = (await response.json().catch(() => null)) as {
    retCode?: number;
    msg?: string;
    data?: T;
  } | null;

  if (!response.ok || (json?.retCode !== undefined && json.retCode !== 0)) {
    throw new ControllerAdapterError(
      response.status === 401 || response.status === 403 ? "AUTH_FAILED" : "REQUEST_FAILED",
      `Grandstream GWN API request failed (HTTP ${response.status})${json?.msg ? `: ${json.msg}` : ""}`,
      json,
    );
  }

  return (json?.data ?? ({} as T)) as T;
}

type GwnApRecord = {
  mac?: string;
  name?: string;
  apName?: string;
  model?: string;
  deviceType?: string;
  ip?: string;
  ipAddress?: string;
  version?: string;
  firmwareVersion?: string;
  status?: number | string;
  online?: boolean;
  clients?: number;
  clientCount?: number;
  uptime?: number;
  channel2g?: string | number;
  channel5g?: string | number;
  channel?: string | number;
  ssids?: Array<string | { ssid?: string; name?: string }>;
  networkName?: string;
  networkId?: string | number;
  [key: string]: unknown;
};

function isGwnApOnline(record: GwnApRecord): boolean {
  if (typeof record.online === "boolean") return record.online;
  if (typeof record.status === "number") return record.status === 1;
  if (typeof record.status === "string") {
    const lower = record.status.toLowerCase();
    return lower === "online" || lower === "up" || lower === "1";
  }
  return false;
}

function extractGwnChannel(record: GwnApRecord): string | null {
  const parts: string[] = [];
  if (record.channel2g) parts.push(`2.4G:ch${record.channel2g}`);
  if (record.channel5g) parts.push(`5G:ch${record.channel5g}`);
  if (parts.length > 0) return parts.join(" / ");
  return record.channel ? String(record.channel) : null;
}

function extractGwnSsids(record: GwnApRecord): string[] {
  if (!Array.isArray(record.ssids)) return [];
  return record.ssids
    .map((item) => (typeof item === "string" ? item : String(item.ssid ?? item.name ?? "")))
    .filter(Boolean);
}

export class GrandstreamGwnControllerAdapter implements VendorControllerAdapter {
  readonly controllerType: "GWN_CLOUD" | "GWN_MANAGER";
  readonly displayName: string;

  constructor(controllerType: "GWN_CLOUD" | "GWN_MANAGER" = "GWN_CLOUD") {
    this.controllerType = controllerType;
    this.displayName =
      controllerType === "GWN_CLOUD"
        ? "Grandstream GWN.Cloud API"
        : "Grandstream GWN Manager API";
  }

  async testConnection(config: ControllerConfigInput): Promise<ControllerTestResult> {
    const data = await gwnApiRequest<{ result?: GwnApRecord[]; total?: number }>(config, "/oapi/v1.0.0/ap/list", {
      pageNum: 1,
      pageSize: 10,
    });
    const list = Array.isArray(data?.result) ? data.result : [];
    const total = typeof data?.total === "number" ? data.total : list.length;
    return {
      reachable: true,
      siteCount: 1,
      deviceCount: total,
      message: `Connected to Grandstream GWN API (${total} access point${total === 1 ? "" : "s"} visible).`,
    };
  }

  async syncDevices(config: ControllerConfigInput): Promise<SyncedControllerDevice[]> {
    const data = await gwnApiRequest<{ result?: GwnApRecord[] }>(config, "/oapi/v1.0.0/ap/list", {
      pageNum: 1,
      pageSize: 100,
    });
    const rawList = Array.isArray(data?.result) ? data.result : [];
    const devices: SyncedControllerDevice[] = [];

    for (const item of rawList) {
      const mac = normalizeMacUppercase(item.mac);
      if (!mac) continue;
      const clients = item.clients ?? item.clientCount;

      devices.push({
        externalId: mac,
        name: String(item.name || item.apName || item.model || mac),
        macAddress: mac,
        model: item.model ? String(item.model) : item.deviceType ? String(item.deviceType) : null,
        ipAddress: item.ip ? String(item.ip) : item.ipAddress ? String(item.ipAddress) : null,
        firmwareVersion: item.firmwareVersion ? String(item.firmwareVersion) : item.version ? String(item.version) : null,
        online: isGwnApOnline(item),
        deviceRole: "ACCESS_POINT",
        vendorType: "GRANDSTREAM_GWN",
        capabilities: ["WIRELESS_AP", "WIRELESS_RADIO", "CONTROLLER_SYNC"],
        ssids: extractGwnSsids(item),
        channel: extractGwnChannel(item),
        connectedClients: typeof clients === "number" && Number.isFinite(clients) ? clients : null,
        uptimeSeconds: typeof item.uptime === "number" && Number.isFinite(item.uptime) ? item.uptime : null,
        siteIdExternal: item.networkId !== undefined ? String(item.networkId) : null,
        siteName: item.networkName ? String(item.networkName) : null,
        raw: item,
      });
    }

    return devices;
  }

  async rebootDevice(
    config: ControllerConfigInput,
    externalDeviceId: string,
    context?: { macAddress?: string | null },
  ): Promise<{ ok: boolean; message: string }> {
    const mac = normalizeMacUppercase(context?.macAddress || externalDeviceId);
    if (!mac) {
      throw new ControllerAdapterError("INVALID_CONFIG", "Grandstream GWN AP reboot requires a valid AP MAC address");
    }
    await gwnApiRequest(config, "/oapi/v1.0.0/ap/reboot", { mac });
    return { ok: true, message: `Reboot command sent to Grandstream GWN AP ${mac}.` };
  }
}

export const grandstreamGwnCloudAdapter = new GrandstreamGwnControllerAdapter("GWN_CLOUD");
export const grandstreamGwnManagerAdapter = new GrandstreamGwnControllerAdapter("GWN_MANAGER");
export const grandstreamGwnControllerAdapter = grandstreamGwnCloudAdapter;
