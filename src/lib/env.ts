import { z } from "zod";

const coreSchema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().url().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32),
  CREDENTIAL_ENCRYPTION_KEY: z.string().min(32),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

const paystackSchema = z.object({
  PAYSTACK_SECRET_KEY: z.string().regex(/^sk_(test|live)_/),
  PAYSTACK_PUBLIC_KEY: z.string().regex(/^pk_(test|live)_/),
  PAYSTACK_MODE: z.enum(["test", "live"]).default("test"),
});

const n8nVoucherWebhookSchema = z.object({
  N8N_VOUCHER_WEBHOOK_URL: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
  }, "The n8n voucher webhook must use local HTTP on 127.0.0.1 or localhost"),
  N8N_VOUCHER_WEBHOOK_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),
});

export function coreEnv() {
  return coreSchema.parse(process.env);
}

export function paystackEnv() {
  const env = paystackSchema.parse(process.env);
  const isLive = env.PAYSTACK_SECRET_KEY.startsWith("sk_live_");
  if ((env.PAYSTACK_MODE === "live") !== isLive) throw new Error("PAYSTACK_MODE does not match PAYSTACK_SECRET_KEY");
  return env;
}

export function n8nVoucherWebhookConfigured() {
  return Boolean(process.env.N8N_VOUCHER_WEBHOOK_URL?.trim());
}

export function n8nVoucherWebhookEnv() {
  return n8nVoucherWebhookSchema.parse(process.env);
}
