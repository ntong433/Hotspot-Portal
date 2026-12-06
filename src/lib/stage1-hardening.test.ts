import { afterEach, describe, expect, it } from "vitest";
import {
  filterVouchersForCustomerReactivation,
  filterVouchersForCustomerSuspension,
  validateAdminCreationAuthorization,
} from "./admin-guards";
import { clientRateLimitIdentity, resolveClientIp } from "./client-ip";
import { formatVoucherValiditySummary } from "./format";
import { computeRenewalTargets } from "./fulfillment";
import { extractRouterClockTimezone, routerOsTimestamp } from "./routeros";

describe("Stage 1 domain hardening guards", () => {
  afterEach(() => {
    delete process.env.TRUST_CLOUDFLARE_HEADERS;
    delete process.env.TRUST_X_FORWARDED_FOR;
  });

  describe("H-1: customer suspension/reactivation preserves REVOKED and EXPIRED states", () => {
    const future = new Date("2027-01-01T00:00:00.000Z");
    const past = new Date("2026-01-01T00:00:00.000Z");
    const now = new Date("2026-12-06T07:00:00.000Z");

    it("suspends only ACTIVE and PENDING non-revoked vouchers", () => {
      const sample = [
        { id: "v-active", status: "ACTIVE", revokedAt: null },
        { id: "v-pending", status: "PENDING", revokedAt: null },
        { id: "v-revoked", status: "REVOKED", revokedAt: new Date("2026-11-01T00:00:00Z") },
        { id: "v-expired", status: "EXPIRED", revokedAt: null },
        { id: "v-failed", status: "FAILED", revokedAt: null },
      ];
      expect(filterVouchersForCustomerSuspension(sample).map((v) => v.id)).toEqual(["v-active", "v-pending"]);
    });

    it("never reactivates a voucher that has a revocation timestamp or expired subscription", () => {
      const sample = [
        { id: "v-valid-suspended", status: "SUSPENDED", revokedAt: null, subscription: { expiresAt: future } },
        { id: "v-revoked-marked-suspended", status: "SUSPENDED", revokedAt: new Date("2026-11-01T00:00:00Z"), subscription: { expiresAt: future } },
        { id: "v-expired-suspended", status: "SUSPENDED", revokedAt: null, subscription: { expiresAt: past } },
        { id: "v-revoked", status: "REVOKED", revokedAt: new Date("2026-11-01T00:00:00Z"), subscription: { expiresAt: future } },
      ];
      expect(filterVouchersForCustomerReactivation(sample, now).map((v) => v.id)).toEqual(["v-valid-suspended"]);
    });
  });

  describe("H-5: proxy client IP resolution and non-collapsing rate-limit buckets", () => {
    it("ignores spoofed X-Forwarded-For unless explicitly trusted and prefers X-Real-IP", () => {
      const spoofed = new Headers({ "x-forwarded-for": "127.0.0.1, 203.0.113.9" });
      expect(resolveClientIp(spoofed)).toBeNull();

      const caddyHeaders = new Headers({
        "x-forwarded-for": "127.0.0.1",
        "x-real-ip": "100.88.10.5",
      });
      expect(resolveClientIp(caddyHeaders)).toBe("100.88.10.5");

      process.env.TRUST_CLOUDFLARE_HEADERS = "true";
      const cfHeaders = new Headers({
        "cf-connecting-ip": "198.51.100.42",
        "x-real-ip": "127.0.0.1",
      });
      expect(resolveClientIp(cfHeaders)).toBe("198.51.100.42");
    });

    it("separates rate-limit buckets when IP headers are absent so callers do not share one global lockout", () => {
      const browserA = new Headers({ host: "portal.example.com", "user-agent": "Mozilla/5.0 Android 14", "accept-language": "en-NG" });
      const browserB = new Headers({ host: "portal.example.com", "user-agent": "Mozilla/5.0 iPhone OS 18", "accept-language": "en-GB" });
      expect(clientRateLimitIdentity(browserA)).not.toBe(clientRateLimitIdentity(browserB));
    });
  });

  describe("H-7: RouterOS system/clock single-object timezone parsing", () => {
    it("extracts time-zone-name whether RouterOS returns a single JSON object or an array", () => {
      expect(extractRouterClockTimezone({ "time-zone-name": "Europe/London" })).toBe("Europe/London");
      expect(extractRouterClockTimezone([{ "time-zone-name": "UTC" }])).toBe("UTC");
      expect(extractRouterClockTimezone({})).toBe("Africa/Lagos");
      expect(extractRouterClockTimezone(null)).toBe("Africa/Lagos");

      const utcStamp = routerOsTimestamp(new Date("2026-12-06T12:30:00.000Z"), extractRouterClockTimezone({ "time-zone-name": "UTC" }));
      expect(utcStamp).toEqual({ date: "dec/06/2026", time: "12:30:00" });
    });
  });

  describe("H-9: createAdministrator RBAC and cross-tenant isolation", () => {
    it("blocks tenant ADMINISTRATOR from escalating a user to OWNER", () => {
      const check = validateAdminCreationAuthorization({
        actorPlatformRole: null,
        actorTenantRole: "ADMINISTRATOR",
        actorTenantId: "tenant-a",
        requestedRole: "OWNER",
        existingAdmin: null,
      });
      expect(check.ok).toBe(false);
    });

    it("allows tenant OWNER to create an OWNER for their own tenant when email is unused", () => {
      const check = validateAdminCreationAuthorization({
        actorPlatformRole: null,
        actorTenantRole: "OWNER",
        actorTenantId: "tenant-a",
        requestedRole: "OWNER",
        existingAdmin: null,
      });
      expect(check.ok).toBe(true);
    });

    it("blocks attaching an existing admin from another tenant or a platform super-admin", () => {
      const crossTenant = validateAdminCreationAuthorization({
        actorPlatformRole: null,
        actorTenantRole: "OWNER",
        actorTenantId: "tenant-a",
        requestedRole: "CUSTOMER_SUPPORT",
        existingAdmin: { id: "adm-2", platformRole: null, memberships: [{ tenantId: "tenant-b" }] },
      });
      expect(crossTenant.ok).toBe(false);

      const platformAdmin = validateAdminCreationAuthorization({
        actorPlatformRole: null,
        actorTenantRole: "OWNER",
        actorTenantId: "tenant-a",
        requestedRole: "ADMINISTRATOR",
        existingAdmin: { id: "adm-root", platformRole: "SUPER_ADMIN", memberships: [] },
      });
      expect(platformAdmin.ok).toBe(false);
    });
  });

  describe("M-4 & C-3/M-3: shared voucher validity formatting and accumulated-time renewal targets", () => {
    it("formats hourly and FIRST_LOGIN plans accurately", () => {
      const unactivated = formatVoucherValiditySummary({
        durationValue: 2,
        durationUnit: "HOURS",
        activationPolicy: "FIRST_LOGIN",
        activatedAt: null,
        expiresAt: new Date("2026-12-06T10:00:00.000Z"),
      });
      expect(unactivated.durationLabel).toBe("2 hours");
      expect(unactivated.expiryLabel).toBe("Starts on first login");
      expect(unactivated.combinedLabel).toBe("2 hours (Starts on first login)");

      const singleHourActive = formatVoucherValiditySummary({
        durationValue: 1,
        durationUnit: "HOURS",
        activationPolicy: "UPON_PURCHASE",
        activatedAt: new Date("2026-12-06T09:00:00.000Z"),
        expiresAt: new Date("2026-12-06T10:00:00.000Z"),
      });
      expect(singleHourActive.durationLabel).toBe("1 hour");
      expect(singleHourActive.combinedLabel).toContain("1 hour (expected through");
    });

    it("accumulates uptimeLimitSeconds on ACCUMULATED_ONLINE_TIME renewals without losing remaining time", () => {
      const now = new Date("2026-12-06T07:00:00.000Z");
      const previousExpiresAt = new Date("2026-12-07T07:00:00.000Z");
      const targets = computeRenewalTargets({
        now,
        previousExpiresAt,
        previousQuotaBytes: 4n * 1024n ** 3n,
        existingUptimeLimitSeconds: 5_400,
        planDataBytes: 4n * 1024n ** 3n,
        planValiditySeconds: 7_200,
        planValidityDays: 1,
        timeLimitType: "ACCUMULATED_ONLINE_TIME",
      });
      expect(targets.limitUptimeSeconds).toBe(12_600);
      expect(targets.newQuotaBytes).toBe(8n * 1024n ** 3n);
      expect(targets.newExpiresAt.toISOString()).toBe("2026-12-07T09:00:00.000Z");
    });
  });
});
