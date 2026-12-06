import { describe, expect, it } from "vitest";
import { buildVoucherWhatsAppMessage } from "./whatsapp";

describe("buildVoucherWhatsAppMessage", () => {
  it("includes the generated username and password needed for hotspot login", () => {
    const message = buildVoucherWhatsAppMessage({
      tenantName: "JayTech",
      supportPhone: "+2348012345678",
      customerFirstName: "Rita",
      phone: "+2348011111111",
      planName: "Weekly Connect",
      amountKobo: 250000,
      orderReference: "ORDER-123",
      username: "rita-ogbodu-4",
      password: "Secret42",
      dataBytes: 100n * 1024n ** 3n,
      downloadKbps: 15000,
      uploadKbps: 2000,
      durationValue: 1,
      durationUnit: "WEEKS",
      expiresAt: new Date("2026-11-07T12:00:00.000Z"),
    });

    expect(message).toContain("Username: rita-ogbodu-4");
    expect(message).toContain("Password: Secret42");
    expect(message).toContain("Validity: 1 week");
    expect(message).toContain("Amount: ₦2,500");
  });

  it("formats hourly FIRST_LOGIN vouchers accurately before first login (M-4)", () => {
    const message = buildVoucherWhatsAppMessage({
      tenantName: "WaterWell Wifi",
      customerFirstName: "Boma",
      phone: "+2348022222222",
      planName: "Quick Connect",
      amountKobo: 25000,
      orderReference: "ORDER-HOURLY",
      username: "boma-pepple",
      password: "Pass8Chr",
      dataBytes: 2n * 1024n ** 3n,
      downloadKbps: 5000,
      uploadKbps: 2000,
      durationValue: 1,
      durationUnit: "HOURS",
      activationPolicy: "FIRST_LOGIN",
      activatedAt: null,
      expiresAt: new Date("2026-12-06T10:00:00.000Z"),
    });

    expect(message).toContain("Validity: 1 hour");
    expect(message).not.toContain("1 days");
    expect(message).toContain("Expected expiry: Starts on first login");
  });
});
