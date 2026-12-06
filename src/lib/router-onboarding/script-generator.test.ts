import { describe, expect, it } from "vitest";
import { firmwarePreflight, generateRouterOnboardingScript, ROUTEROS_SECURITY_BASELINE } from "./script-generator";

const input = {
  onboardingId: "onboard_01HSAFE123",
  tenantSlug: "bonny-pilot",
  routerName: "Water Well 8 — Main Sector",
  model: "L22UGS-5HaxD2HaxD-15S",
  routerOsVersion: ROUTEROS_SECURITY_BASELINE,
  managementAddress: "192.168.88.1",
  authorizedSourceCidr: "192.168.88.2/32",
  discoveryUsername: "jt-discovery-01",
  discoveryPassword: "DiscoveryPassword_0123456789",
  provisioningUsername: "jt-provision-01",
  provisioningPassword: "ProvisionPassword_0123456789",
};

describe("RouterOS onboarding generator", () => {
  it("generates idempotent, source-restricted bootstrap commands without network reconfiguration", () => {
    const result = generateRouterOnboardingScript(input);
    expect(result.blocked).toBe(false);
    expect(result.script).toContain("/user group find where name=");
    expect(result.script).toContain("name=www-ssl");
    expect(result.script).toContain("name=www-ssl] disabled=no");
    expect(result.script).toContain("available-from=$allowedSource");
    expect(result.script).not.toMatch(/name=www-ssl\][^\n]*\saddress=/);
    expect(result.script).toContain(":delay 3s");
    expect(result.script).toContain("name=www] disabled=yes");
    expect(result.script).not.toMatch(/\/interface\/bridge\s+(add|set)|\/ip\/dhcp-server\s+(add|set)|\/ip\/firewall\/nat\s+(add|set)/);
  });

  it("never exposes generated credentials in the readable preview", () => {
    const result = generateRouterOnboardingScript(input);
    const preview = JSON.stringify(result.preview);
    expect(preview).not.toContain(input.discoveryPassword);
    expect(preview).not.toContain(input.provisioningPassword);
  });

  it("blocks the previously observed 7.20.8 firmware on the current security baseline", () => {
    expect(firmwarePreflight("7.20.8")).toContainEqual(expect.objectContaining({ severity: "BLOCKER", code: "SECURITY_UPDATE_REQUIRED" }));
  });

  it("rejects command-injection values", () => {
    expect(() => generateRouterOnboardingScript({ ...input, authorizedSourceCidr: "0.0.0.0/0; /system reset-configuration" })).toThrow("Invalid authorized source CIDR");
  });
});
