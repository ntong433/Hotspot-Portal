import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, generateVoucherPassword } from "./crypto";

describe("voucher credentials", () => {
  it("generates exactly eight non-predictable alphanumeric characters", () => {
    const passwords = new Set(Array.from({ length: 100 }, () => generateVoucherPassword()));
    expect(passwords.size).toBe(100);
    for (const password of passwords) expect(password).toMatch(/^[A-Za-z0-9]{8}$/);
  });

  it("encrypts recoverable credentials with authenticated encryption", () => {
    const secret = Buffer.alloc(32, 7).toString("base64");
    const encrypted = encryptSecret("A7safeQ2", secret);
    expect(encrypted).not.toContain("A7safeQ2");
    expect(decryptSecret(encrypted, secret)).toBe("A7safeQ2");
    const [version, iv, tag, ciphertext] = encrypted.split(".");
    const tamperedTag = `${tag[0] === "A" ? "B" : "A"}${tag.slice(1)}`;
    expect(() => decryptSecret([version, iv, tamperedTag, ciphertext].join("."), secret)).toThrow();
  });
});
