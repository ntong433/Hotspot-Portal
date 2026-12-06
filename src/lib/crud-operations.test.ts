import { describe, expect, it } from "vitest";
import {
  calculatePlanSeconds,
  planSchema,
  customerAdminCreateSchema,
  customerAdminUpdateSchema,
  voucherGenerateSchema,
} from "./validation";
import { formatRouterOsDuration } from "./routeros";
import { generateVoucherPassword, encryptSecret, decryptSecret } from "./crypto";

describe("Hourly Plans and Duration Calculations (Requirements 6 & 7)", () => {
  it("calculates exact seconds and days for a 30-minute plan", () => {
    const result = calculatePlanSeconds(30, "MINUTES");
    expect(result.validitySeconds).toBe(1800);
    expect(result.validityDays).toBe(1);
  });

  it("calculates exact seconds and days for a 1-hour plan (Quick Connect)", () => {
    const result = calculatePlanSeconds(1, "HOURS");
    expect(result.validitySeconds).toBe(3600);
    expect(result.validityDays).toBe(1);
  });

  it("calculates exact seconds and days for a 2-hour plan (Extended Connect)", () => {
    const result = calculatePlanSeconds(2, "HOURS");
    expect(result.validitySeconds).toBe(7200);
    expect(result.validityDays).toBe(1);
  });

  it("calculates exact seconds and days for a 24-hour / 1-day pass (Day Pass)", () => {
    const result = calculatePlanSeconds(1, "DAYS");
    expect(result.validitySeconds).toBe(86400);
    expect(result.validityDays).toBe(1);
  });

  it("calculates exact seconds and days for 7-day and 30-day passes", () => {
    const weekly = calculatePlanSeconds(7, "DAYS");
    expect(weekly.validitySeconds).toBe(604800);
    expect(weekly.validityDays).toBe(7);

    const monthly = calculatePlanSeconds(30, "DAYS");
    expect(monthly.validitySeconds).toBe(2592000);
    expect(monthly.validityDays).toBe(30);
  });
});

describe("RouterOS Duration Formatting for limit-uptime", () => {
  it("formats seconds into MikroTik limit-uptime syntax", () => {
    expect(formatRouterOsDuration(1800)).toBe("30m");
    expect(formatRouterOsDuration(3600)).toBe("1h");
    expect(formatRouterOsDuration(7200)).toBe("2h");
    expect(formatRouterOsDuration(86400)).toBe("1d");
    expect(formatRouterOsDuration(90000)).toBe("1d1h");
    expect(formatRouterOsDuration(3660)).toBe("1h1m");
    expect(formatRouterOsDuration(3690)).toBe("1h1m30s");
    expect(formatRouterOsDuration(0)).toBe("0s");
  });
});

describe("Plan Schema Validation with Hourly & Time Models", () => {
  it("validates a 1-hour plan with ELAPSED_VALIDITY", () => {
    const parsed = planSchema.safeParse({
      name: "Quick Connect 1h",
      description: "Fast 1 hour broadband access",
      priceNaira: "250",
      durationValue: "1",
      durationUnit: "HOURS",
      timeLimitType: "ELAPSED_VALIDITY",
      category: "HOURLY",
      dataGb: "2",
      downloadMbps: "5",
      uploadMbps: "2",
      simultaneousDevices: "1",
      isPublished: true,
      isFeatured: false,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.durationValue).toBe(1);
      expect(parsed.data.durationUnit).toBe("HOURS");
      expect(parsed.data.timeLimitType).toBe("ELAPSED_VALIDITY");
      expect(parsed.data.category).toBe("HOURLY");
    }
  });

  it("validates a 2-hour plan with ACCUMULATED_ONLINE_TIME", () => {
    const parsed = planSchema.safeParse({
      name: "Extended Connect 2h",
      description: "2 hours accumulated usage across sessions",
      priceNaira: "400",
      durationValue: "2",
      durationUnit: "HOURS",
      timeLimitType: "ACCUMULATED_ONLINE_TIME",
      category: "HOURLY",
      dataGb: "4",
      downloadMbps: "5",
      uploadMbps: "2",
      simultaneousDevices: "1",
      isPublished: "on",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.timeLimitType).toBe("ACCUMULATED_ONLINE_TIME");
      expect(parsed.data.isPublished).toBe(true);
    }
  });
});

describe("Customer Management Validation (Requirement 4)", () => {
  it("validates required customer creation fields with normalized phone", () => {
    const input = {
      firstName: "Chidi",
      lastName: "Okeke",
      email: "CHIDI@EXAMPLE.COM",
      phone: "0803 123 4567",
      residentialAddress: "Water Well 8, Bonny Island, Rivers State",
      status: "ACTIVE",
    };
    const parsed = customerAdminCreateSchema.safeParse(input);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("chidi@example.com");
      expect(parsed.data.phone).toBe("+2348031234567");
      expect(parsed.data.firstName).toBe("Chidi");
      expect(parsed.data.status).toBe("ACTIVE");
    }
  });

  it("validates customer updates and preserves status", () => {
    const input = {
      customerId: "cust-123",
      firstName: "Amara",
      lastName: "Briggs",
      email: "amara@example.com",
      phone: "+2348098765432",
      residentialAddress: "Finima Main Road, Bonny Island",
      status: "SUSPENDED",
      notes: "Account suspended due to policy breach",
    };
    const parsed = customerAdminUpdateSchema.safeParse(input);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe("SUSPENDED");
      expect(parsed.data.notes).toBe("Account suspended due to policy breach");
    }
  });

  it("rejects invalid Nigerian customer phones", () => {
    const input = {
      firstName: "Test",
      lastName: "User",
      email: "test@example.com",
      phone: "012345", // Invalid
      residentialAddress: "Bonny Island",
    };
    const parsed = customerAdminCreateSchema.safeParse(input);
    expect(parsed.success).toBe(false);
  });
});

describe("Voucher Generation and Bulk Limits (Requirement 9)", () => {
  it("validates bulk voucher batch request within limits (1 to 100)", () => {
    const valid = voucherGenerateSchema.safeParse({
      planId: "plan-quick-connect",
      quantity: "20",
      batchName: "Water Well Cafe Batch 1",
      notes: "Printed card batch",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.quantity).toBe(20);
    }

    const exceedLimit = voucherGenerateSchema.safeParse({
      planId: "plan-quick-connect",
      quantity: "500", // Exceeds safe limit of 100
    });
    expect(exceedLimit.success).toBe(false);
  });

  it("generates secure unique voucher passwords and encrypts/decrypts correctly", () => {
    const key = "0123456789abcdef0123456789abcdef";
    const password = generateVoucherPassword();
    expect(password.length).toBeGreaterThanOrEqual(8);

    const encrypted = encryptSecret(password, key);
    expect(encrypted).not.toBe(password);

    const decrypted = decryptSecret(encrypted, key);
    expect(decrypted).toBe(password);
  });
});
