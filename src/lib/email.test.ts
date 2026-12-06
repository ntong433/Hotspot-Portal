import { beforeAll, describe, expect, it } from "vitest";
import { createVoucherAccessToken, verifyVoucherAccessToken } from "./voucher-access-token";

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.SESSION_SECRET = "unit-test-session-secret-that-is-at-least-32-characters";
  process.env.CREDENTIAL_ENCRYPTION_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";
  Object.assign(process.env, { NODE_ENV: "test" });
});

describe("expiring voucher access token", () => {
  it("round-trips tenant, customer and voucher ownership claims", async () => {
    const token = await createVoucherAccessToken({ tenantId: "tenant-a", customerId: "customer-a", voucherId: "voucher-a" });
    await expect(verifyVoucherAccessToken(token)).resolves.toEqual({ tenantId: "tenant-a", customerId: "customer-a", voucherId: "voucher-a" });
  });

  it("rejects a tampered token", async () => {
    const token = await createVoucherAccessToken({ tenantId: "tenant-a", customerId: "customer-a", voucherId: "voucher-a" });
    const parts = token.split(".");
    parts[2] = `${parts[2][0] === "a" ? "b" : "a"}${parts[2].slice(1)}`;
    const tampered = parts.join(".");
    await expect(verifyVoucherAccessToken(tampered)).rejects.toThrow();
  });
});
