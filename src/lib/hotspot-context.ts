import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { safeHexEqual } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";

export const HOTSPOT_CONTEXT_COOKIE = "jaytech_hotspot_context";

export type HotspotContext = {
  tenantId: string;
  routerId: string;
  macAddress: string;
  ipAddress: string;
  username?: string;
  loginBy?: string;
  serverName?: string;
  routerOsSessionId?: string;
  trialTimeLeftSeconds?: number;
  observedAt: string;
};

function signingKey() {
  return new TextEncoder().encode(coreEnv().SESSION_SECRET);
}

function hmacSecret(explicitSecret?: string) {
  if (explicitSecret) return explicitSecret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === "test") return "unit-test-session-secret-that-is-at-least-32-characters";
  return coreEnv().SESSION_SECRET;
}

export function createHotspotPortalContextSignature(routerId: string, secret?: string) {
  return createHmac("sha256", hmacSecret(secret))
    .update(`hotspot-portal-context:${routerId}`)
    .digest("hex");
}

export function verifyHotspotPortalContextSignature(routerId: string, signature: string | null | undefined, secret?: string) {
  if (!routerId || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret ?? coreEnv().SESSION_SECRET)
    .update(`hotspot-portal-context:${routerId}`)
    .digest("hex");
  return safeHexEqual(signature.toLowerCase(), expected);
}

export async function createHotspotContextToken(input: HotspotContext) {
  return new SignJWT({ ...input, purpose: "hotspot-context" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(signingKey());
}

export async function verifyHotspotContextToken(token: string): Promise<HotspotContext> {
  const { payload } = await jwtVerify(token, signingKey(), { algorithms: ["HS256"] });
  if (payload.purpose !== "hotspot-context" || typeof payload.tenantId !== "string" || typeof payload.routerId !== "string" || typeof payload.macAddress !== "string" || typeof payload.ipAddress !== "string" || typeof payload.observedAt !== "string") throw new Error("HotSpot context is invalid");
  return {
    tenantId: payload.tenantId,
    routerId: payload.routerId,
    macAddress: payload.macAddress,
    ipAddress: payload.ipAddress,
    username: typeof payload.username === "string" ? payload.username : undefined,
    loginBy: typeof payload.loginBy === "string" ? payload.loginBy : undefined,
    serverName: typeof payload.serverName === "string" ? payload.serverName : undefined,
    routerOsSessionId: typeof payload.routerOsSessionId === "string" ? payload.routerOsSessionId : undefined,
    trialTimeLeftSeconds: typeof payload.trialTimeLeftSeconds === "number" ? payload.trialTimeLeftSeconds : undefined,
    observedAt: payload.observedAt,
  };
}

export function remainingTrialSeconds(context: HotspotContext, now = new Date()) {
  if (context.loginBy !== "trial" || context.trialTimeLeftSeconds === undefined) return 0;
  const elapsed = Math.max(0, Math.floor((now.getTime() - new Date(context.observedAt).getTime()) / 1000));
  return Math.max(0, context.trialTimeLeftSeconds - elapsed);
}

export function safeCustomerReturnPath(value: string | null | undefined, fallback = "/packages") {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  return ["/packages", "/checkout/", "/account", "/payment/"].some((prefix) => value === prefix || value.startsWith(prefix)) ? value : fallback;
}

export function safeGatewayUrl(value?: string | null, allowedHosts?: ReadonlySet<string>) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (allowedHosts && !allowedHosts.has(host)) return null;
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "http:") {
      if (
        host === "localhost" ||
        host.endsWith(".lan") ||
        host.endsWith(".local") ||
        host.endsWith(".hotspot") ||
        host.includes("waterwell") ||
        host.includes("sn.mynetname.net") ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
      ) return url.toString();
    }
    return null;
  } catch {
    return null;
  }
}
