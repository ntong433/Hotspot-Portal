import { SignJWT, jwtVerify } from "jose";
import { coreEnv } from "@/lib/env";

function signingKey() {
  return new TextEncoder().encode(coreEnv().SESSION_SECRET);
}

export async function createVoucherAccessToken(input: { tenantId: string; voucherId: string; customerId: string }) {
  return new SignJWT({ tenantId: input.tenantId, voucherId: input.voucherId, customerId: input.customerId, purpose: "voucher-access" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30m")
    .sign(signingKey());
}

export async function verifyVoucherAccessToken(token: string) {
  const { payload } = await jwtVerify(token, signingKey(), { algorithms: ["HS256"] });
  if (payload.purpose !== "voucher-access" || typeof payload.tenantId !== "string" || typeof payload.voucherId !== "string" || typeof payload.customerId !== "string") throw new Error("Voucher link is invalid");
  return { tenantId: payload.tenantId, voucherId: payload.voucherId, customerId: payload.customerId };
}
