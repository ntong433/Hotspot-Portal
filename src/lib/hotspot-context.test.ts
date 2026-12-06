import { beforeAll, describe, expect, it } from "vitest";
import {
  createHotspotContextToken,
  createHotspotPortalContextSignature,
  remainingTrialSeconds,
  safeCustomerReturnPath,
  safeGatewayUrl,
  verifyHotspotContextToken,
  verifyHotspotPortalContextSignature,
} from "./hotspot-context";

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.APP_URL = "https://portal.example.com";
  process.env.SESSION_SECRET = "unit-test-session-secret-that-is-at-least-32-characters";
  process.env.CREDENTIAL_ENCRYPTION_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";
  Object.assign(process.env, { NODE_ENV: "test" });
});

describe("signed HotSpot context", () => {
  it("round-trips authoritative RouterOS session observations", async () => {
    const observedAt = new Date().toISOString();
    const token = await createHotspotContextToken({ tenantId: "tenant-a", routerId: "router-a", macAddress: "AA:BB:CC:DD:EE:FF", ipAddress: "10.50.0.20", username: "T-AA:BB:CC:DD:EE:FF", loginBy: "trial", trialTimeLeftSeconds: 900, observedAt });
    await expect(verifyHotspotContextToken(token)).resolves.toMatchObject({ tenantId: "tenant-a", routerId: "router-a", loginBy: "trial", trialTimeLeftSeconds: 900 });
  });

  it("counts down a trial without extending the router-reported allowance", () => {
    const observedAt = new Date("2026-10-23T00:00:00Z");
    expect(remainingTrialSeconds({ tenantId: "t", routerId: "r", macAddress: "AA:BB:CC:DD:EE:FF", ipAddress: "10.50.0.20", loginBy: "trial", trialTimeLeftSeconds: 120, observedAt: observedAt.toISOString() }, new Date("2026-10-23T00:01:30Z"))).toBe(30);
  });

  it("rejects external return targets", () => {
    expect(safeCustomerReturnPath("https://evil.example/path")).toBe("/packages");
    expect(safeCustomerReturnPath("//evil.example/path")).toBe("/packages");
    expect(safeCustomerReturnPath("/checkout/plan-a")).toBe("/checkout/plan-a");
  });

  it("only accepts a RouterOS gateway host when an allowlist is supplied", () => {
    const allowed = new Set(["hme0b5kawww.sn.mynetname.net"]);
    expect(safeGatewayUrl("https://hme0b5kawww.sn.mynetname.net/login", allowed)).toContain("/login");
    expect(safeGatewayUrl("https://attacker.example/login", allowed)).toBeNull();
  });

  it("verifies HMAC-signed portal context router signatures and rejects forgery (C-2)", () => {
    const sig = createHotspotPortalContextSignature("router-bonny-1");
    expect(verifyHotspotPortalContextSignature("router-bonny-1", sig)).toBe(true);
    expect(verifyHotspotPortalContextSignature("router-bonny-2", sig)).toBe(false);
    expect(verifyHotspotPortalContextSignature("router-bonny-1", null)).toBe(false);
    expect(verifyHotspotPortalContextSignature("router-bonny-1", "deadbeef")).toBe(false);
  });
});
