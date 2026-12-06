import { createHmac } from "node:crypto";
import { paystackEnv } from "@/lib/env";
import { safeHexEqual } from "@/lib/crypto";
import { decryptSecret } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";
import { db } from "@/lib/db";

const API_URL = "https://api.paystack.co";

type PaystackResponse<T> = { status: boolean; message: string; data: T };

async function tenantPaystackMerchant(tenantId: string, credentialId?: string | null) {
  const credential = credentialId
    ? await db.tenantPaymentCredential.findFirst({ where: { id: credentialId, tenantId, provider: "PAYSTACK" } })
    : await db.tenantPaymentCredential.findFirst({ where: { tenantId, provider: "PAYSTACK", active: true }, orderBy: { updatedAt: "desc" } });
  if (credential) return { id: credential.id, mode: credential.mode, secretKey: decryptSecret(credential.encryptedSecretKey, coreEnv().CREDENTIAL_ENCRYPTION_KEY) };
  const tenant = await db.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  if (tenant.deploymentMode !== "PRIVATE_SELF_HOSTED") throw new Error("Tenant Paystack credentials are not configured");
  const env = paystackEnv();
  return { id: null, mode: env.PAYSTACK_MODE, secretKey: env.PAYSTACK_SECRET_KEY };
}

async function paystackRequest<T>(tenantId: string, path: string, init?: RequestInit, credentialId?: string | null) {
  const merchant = await tenantPaystackMerchant(tenantId, credentialId);
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${merchant.secretKey}`, "Content-Type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  const result = await response.json() as PaystackResponse<T>;
  if (!response.ok || !result.status) throw new Error(result.message || `Paystack HTTP ${response.status}`);
  return result.data;
}

export async function activePaystackMerchant(tenantId: string) {
  const merchant = await tenantPaystackMerchant(tenantId);
  return { credentialId: merchant.id, mode: merchant.mode };
}

export function initializePaystackTransaction(input: { tenantId: string; merchantCredentialId?: string | null; email: string; amountKobo: number; reference: string; callbackUrl: string; customerId: string; orderId: string }) {
  return paystackRequest<{ authorization_url: string; access_code: string; reference: string }>(input.tenantId, "/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({ email: input.email, amount: String(input.amountKobo), currency: "NGN", reference: input.reference, callback_url: input.callbackUrl, metadata: { customer_id: input.customerId, order_id: input.orderId, tenant_id: input.tenantId, merchant_credential_id: input.merchantCredentialId ?? "self-hosted-env" } }),
  }, input.merchantCredentialId);
}

export function verifyPaystackTransaction(tenantId: string, reference: string, merchantCredentialId?: string | null) {
  return paystackRequest<{
    id: number;
    status: string;
    reference: string;
    amount: number;
    currency: string;
    channel?: string;
    paid_at?: string;
  }>(tenantId, `/transaction/verify/${encodeURIComponent(reference)}`, undefined, merchantCredentialId);
}

export async function verifyPaystackSignature(tenantId: string, merchantCredentialId: string | null, rawBody: string, signature: string | null) {
  if (!signature || !/^[a-f0-9]{128}$/i.test(signature)) return false;
  const merchant = await tenantPaystackMerchant(tenantId, merchantCredentialId);
  const expected = createHmac("sha512", merchant.secretKey).update(rawBody).digest("hex");
  return safeHexEqual(signature.toLowerCase(), expected);
}

export function verifyPaystackCredentials(tenantId: string, merchantCredentialId?: string | null) {
  return paystackRequest<Array<{ currency: string; balance: number }>>(tenantId, "/balance", undefined, merchantCredentialId);
}
