import { describe, expect, it } from "vitest";
import { defaultPortalConfig, generateRouterOsPortalFiles, portalFilesChecksum, validateRouterOsPortalFiles } from "./templates";

describe("RouterOS captive portal templates", () => {
  it("preserves required RouterOS variables and external checkout links", () => {
    const files = generateRouterOsPortalFiles(defaultPortalConfig, "https://portal.example.com", [{ id: "plan_test", name: "Test Package", priceKobo: 100_00 }]);
    expect(validateRouterOsPortalFiles(files)).toMatchObject({ valid: true, missing: [] });
    expect(files["login.html"]).toContain("$(link-login-only)");
    expect(files["login.html"]).toContain("$(chap-id)");
    expect(files["login.html"]).toContain("$(chap-challenge)");
    expect(files["login.html"]).toContain("hexMD5");
    expect(files["login.html"]).toContain('src="md5.js"');
    expect(files["login.html"]).toContain("$(if trial == 'yes')");
    expect(files["login.html"]).toContain("dst=https%3A%2F%2Fportal.example.com%2Fpackages%3Fsource%3Dtrial&username=T-$(mac-esc)");
    expect(files["api.json"]).toContain('"captive": $(if logged-in == \'yes\')false$(else)true$(endif)');
    expect(files["api.json"]).toContain('"user-portal-url": "$(link-login-only)"');
    expect(files["login.html"]).toContain("https://portal.example.com/checkout/plan_test");
    expect(files["status.html"]).toContain("$(bytes-out-nice)");
    expect(portalFilesChecksum(files)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("escapes tenant-controlled branding without altering RouterOS variables", () => {
    const files = generateRouterOsPortalFiles({ ...defaultPortalConfig, ispName: "<script>alert(1)</script>" }, "https://portal.example.com");
    expect(files["login.html"]).not.toContain("<script>alert(1)</script>");
    expect(files["login.html"]).toContain("$(username)");
  });

  it("renders package validity, speed, data and device features beside the buy action", () => {
    const files = generateRouterOsPortalFiles(defaultPortalConfig, "https://portal.example.com", [
      { id: "plan_home", name: "Home Connect 100 GB", priceKobo: 25_000_00, durationValue: 30, durationUnit: "DAYS", validityDays: 30, downloadKbps: 10_000, uploadKbps: 3_000, dataBytes: 100 * 1024 ** 3, simultaneousDevices: 3 },
    ]);
    expect(files["login.html"]).toContain("Home Connect 100 GB");
    expect(files["login.html"]).toContain("₦25,000");
    expect(files["login.html"]).toContain('href="https://portal.example.com/checkout/plan_home"');
    expect(files["login.html"]).toContain("Buy now");
    expect(files["login.html"]).toContain("Validity: 30 days");
    expect(files["login.html"]).toContain("Speed: 10 Mbps download / 3 Mbps upload");
    expect(files["login.html"]).toContain("Data: 100 GB");
    expect(files["login.html"]).toContain("Devices: 3");
    expect(files["login.html"]).not.toContain("Register securely to view current packages");
  });

  it("preserves the originating RouterOS device context without putting credentials in URLs", () => {
    const files = generateRouterOsPortalFiles(defaultPortalConfig, "https://portal.example.com", [{ id: "plan_test", name: "Test", priceKobo: 100_00 }], { routerId: "router_1" });
    expect(files["login.html"]).toContain("/hotspot/context?routerId=router_1&amp;mac=$(mac-esc)&amp;ip=$(ip)&amp;next=%2Fcheckout%2Fplan_test");
    expect(files["login.html"]).toContain("%26mac%3D$(mac-esc)%26ip%3D$(ip)");
    expect(files["login.html"]).not.toContain("password=");
    expect(files["status.html"]).toContain("$(session-time-left)");
    expect(files["status.html"]).toContain("Use or view a purchased voucher");
  });

  it("refreshes published packages from the public feed while retaining static fallback cards", () => {
    const files = generateRouterOsPortalFiles(defaultPortalConfig, "https://portal.example.com", [{ id: "plan_fallback", name: "Fallback Plan", priceKobo: 500_00 }], { routerId: "router_1" });
    expect(files["login.html"]).toContain("Fallback Plan");
    expect(files["login.html"]).toContain("https://portal.example.com/api/public/hotspot-plans?routerId=router_1");
    expect(files["login.html"]).toContain('fetch(endpoint,{cache:"no-store",credentials:"omit"})');
    expect(files["login.html"]).toContain("grid.replaceChildren(fragment)");
    expect(files["login.html"]).toContain("window.setInterval(refresh,30000)");
  });
});
