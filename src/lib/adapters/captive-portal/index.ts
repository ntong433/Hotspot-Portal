import { safeGatewayUrl } from "@/lib/hotspot-context";

export type CaptivePortalVendor = "mikrotik" | "omada" | "grandstream" | "unifi" | "unknown";

export type CaptivePortalContext = {
  vendor: CaptivePortalVendor;
  gatewayLoginUrl: string | null;
  clientMac: string | null;
  clientIp: string | null;
  apMac: string | null;
  ssid: string | null;
  origUrl: string | null;
  routerId: string | null;
  error: string | null;
};

export type RawPortalQueryParams =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function readParam(params: RawPortalQueryParams, key: string): string | null {
  if (params instanceof URLSearchParams) {
    const val = params.get(key);
    return val !== null && val.trim() !== "" ? val.trim() : null;
  }
  const raw = params[key];
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === "string" && val.trim() !== "" ? val.trim() : null;
}

export function normalizeMacAddress(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^a-fA-F0-9]/g, "").toUpperCase();
  if (cleaned.length !== 12) return null;
  return cleaned.match(/.{2}/g)?.join(":") ?? null;
}

export function normalizeIpv4Address(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const parts = trimmed.split(".").map(Number);
  if (parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
    return trimmed;
  }
  return null;
}

function safeOrigUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function detectVendor(params: RawPortalQueryParams): CaptivePortalVendor {
  const explicit = readParam(params, "vendor")?.toLowerCase();
  if (explicit === "mikrotik" || explicit === "omada" || explicit === "grandstream" || explicit === "unifi") {
    return explicit;
  }

  // MikroTik native redirect parameters
  if (
    readParam(params, "link-login-only") ||
    readParam(params, "link-orig") ||
    (readParam(params, "mac") && (readParam(params, "routerId") || readParam(params, "dst") || readParam(params, "ip")))
  ) {
    return "mikrotik";
  }

  // TP-Link Omada external portal redirect parameters
  if (
    readParam(params, "clientMac") ||
    readParam(params, "gatewayMac") ||
    readParam(params, "ssidName") ||
    readParam(params, "redirectUrl")
  ) {
    return "omada";
  }

  // Grandstream GWN captive portal redirect parameters (distinctive keys first)
  if (
    readParam(params, "client_mac") ||
    readParam(params, "ap_mac") ||
    readParam(params, "orig_url")
  ) {
    return "grandstream";
  }

  // Ubiquiti UniFi external portal redirect parameters
  if (readParam(params, "id") && (readParam(params, "ap") || readParam(params, "ssid") || readParam(params, "url"))) {
    return "unifi";
  }

  if (readParam(params, "login_url")) {
    return "grandstream";
  }

  return "unknown";
}

/**
 * Normalize vendor-specific captive portal query parameters (MikroTik, Omada,
 * Grandstream GWN, Ubiquiti UniFi) into a canonical CaptivePortalContext while
 * strictly enforcing the tenant gateway host allowlist on gatewayLoginUrl.
 */
export function parseCaptivePortalParams(
  params: RawPortalQueryParams,
  options: { allowedGatewayHosts?: ReadonlySet<string> } = {},
): CaptivePortalContext {
  const vendor = detectVendor(params);
  const routerId = readParam(params, "routerId");
  const error = readParam(params, "error");

  let rawLoginUrl: string | null = null;
  let rawClientMac: string | null = null;
  let rawClientIp: string | null = null;
  let rawApMac: string | null = null;
  let ssid: string | null = null;
  let rawOrigUrl: string | null = null;

  switch (vendor) {
    case "mikrotik":
      rawLoginUrl = readParam(params, "link-login-only");
      rawClientMac = readParam(params, "mac");
      rawClientIp = readParam(params, "ip");
      rawApMac = readParam(params, "ap-mac") ?? readParam(params, "apMac");
      ssid = readParam(params, "ssid");
      rawOrigUrl = readParam(params, "link-orig") ?? readParam(params, "dst");
      break;
    case "omada":
      rawLoginUrl = readParam(params, "loginUrl") ?? readParam(params, "link-login-only");
      rawClientMac = readParam(params, "clientMac");
      rawClientIp = readParam(params, "clientIp") ?? readParam(params, "ip");
      rawApMac = readParam(params, "apMac") ?? readParam(params, "gatewayMac");
      ssid = readParam(params, "ssidName") ?? readParam(params, "ssid");
      rawOrigUrl = readParam(params, "redirectUrl");
      break;
    case "grandstream":
      rawLoginUrl = readParam(params, "login_url");
      rawClientMac = readParam(params, "client_mac");
      rawClientIp = readParam(params, "client_ip") ?? readParam(params, "ip");
      rawApMac = readParam(params, "ap_mac");
      ssid = readParam(params, "ssid");
      rawOrigUrl = readParam(params, "orig_url");
      break;
    case "unifi":
      rawLoginUrl = readParam(params, "login_url") ?? readParam(params, "link-login-only");
      rawClientMac = readParam(params, "id");
      rawClientIp = readParam(params, "ip");
      rawApMac = readParam(params, "ap");
      ssid = readParam(params, "ssid");
      rawOrigUrl = readParam(params, "url");
      break;
    default:
      rawLoginUrl =
        readParam(params, "link-login-only") ??
        readParam(params, "login_url") ??
        readParam(params, "loginUrl");
      rawClientMac =
        readParam(params, "mac") ??
        readParam(params, "clientMac") ??
        readParam(params, "client_mac") ??
        readParam(params, "id");
      rawClientIp = readParam(params, "ip") ?? readParam(params, "clientIp") ?? readParam(params, "client_ip");
      rawApMac = readParam(params, "apMac") ?? readParam(params, "ap_mac") ?? readParam(params, "ap");
      ssid = readParam(params, "ssid") ?? readParam(params, "ssidName");
      rawOrigUrl =
        readParam(params, "link-orig") ??
        readParam(params, "dst") ??
        readParam(params, "redirectUrl") ??
        readParam(params, "orig_url") ??
        readParam(params, "url");
      break;
  }

  return {
    vendor,
    gatewayLoginUrl: safeGatewayUrl(rawLoginUrl, options.allowedGatewayHosts),
    clientMac: normalizeMacAddress(rawClientMac),
    clientIp: normalizeIpv4Address(rawClientIp),
    apMac: normalizeMacAddress(rawApMac),
    ssid,
    origUrl: safeOrigUrl(rawOrigUrl),
    routerId,
    error,
  };
}
