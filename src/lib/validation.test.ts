import { describe, expect, it } from "vitest";
import { customerRegistrationSchema, normalizeNigerianPhone, slugifyName } from "./validation";

describe("customer normalization", () => {
  it.each([
    ["0801 234 5678", "+2348012345678"],
    ["+234 803 123 4567", "+2348031234567"],
    ["9071234567", "+2349071234567"],
  ])("normalizes %s", (input, expected) => expect(normalizeNigerianPhone(input)).toBe(expected));

  it("rejects invalid Nigerian numbers", () => expect(() => normalizeNigerianPhone("12345")).toThrow());
  it("creates RouterOS-safe username bases", () => expect(slugifyName("Mary Àná Johnson")).toBe("mary-ana-johnson"));

  it("returns a clean Zod validation failure instead of throwing on invalid phone in customerRegistrationSchema (H-4)", () => {
    const parsed = customerRegistrationSchema.safeParse({
      firstName: "Ada",
      lastName: "Okafor",
      residentialAddress: "14 Hospital Road, Bonny Island",
      email: "ada@example.com",
      phone: "12345",
      password: "strong-portal-password-123",
      privacyConsent: true,
      marketingConsent: false,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toContain("valid Nigerian mobile number");
    }
  });
});
