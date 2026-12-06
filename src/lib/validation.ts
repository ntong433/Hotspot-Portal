import { z } from "zod";

export const customerRegistrationSchema = z.object({
  firstName: z.string().trim().min(2).max(60).regex(/^[\p{L} .'-]+$/u),
  lastName: z.string().trim().min(2).max(60).regex(/^[\p{L} .'-]+$/u),
  residentialAddress: z.string().trim().min(10).max(300),
  email: z.email().transform((value) => value.trim().toLowerCase()),
  phone: z.string().refine(isValidNigerianPhone, "Enter a valid Nigerian mobile number").transform(normalizeNigerianPhone),
  password: z.string().min(10).max(128),
  privacyConsent: z.literal(true),
  marketingConsent: z.boolean().default(false),
});

export const customerLoginSchema = z.object({
  email: z.email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1).max(128),
});

export const routerInputSchema = z.object({
  name: z.string().trim().min(2).max(120).default("Water Well 8 — Main Sector"),
  deviceRole: z.enum(["GATEWAY_STANDALONE", "GATEWAY_COMPOSITE"]).default("GATEWAY_COMPOSITE"),
  baseUrl: z.url().refine((value) => value.startsWith("https://"), "RouterOS must use HTTPS"),
  apiUsername: z.string().trim().min(1).max(64).default("billing-service"),
  apiPassword: z.string().min(8).max(256),
  tlsFingerprint: z.string().trim().optional().or(z.literal("")),
  caPem: z.string().max(32_000).optional().or(z.literal("")),
  authorizeProvisioning: z.union([z.boolean(), z.literal("on").transform(() => true)]).default(false),
  provisioningUsername: z.string().trim().max(64).optional().or(z.literal("")),
  provisioningPassword: z.string().max(256).optional().or(z.literal("")),
}).superRefine((value, context) => {
  if (value.provisioningUsername && (!value.provisioningPassword || value.provisioningPassword.length < 12)) {
    context.addIssue({ code: "custom", path: ["provisioningPassword"], message: "Provisioning password must be at least 12 characters" });
  }
});

export const mikrotikOnboardingSchema = z.object({
  siteId: z.string().min(1),
  routerName: z.string().trim().min(2).max(120),
  deviceRole: z.enum(["GATEWAY_STANDALONE", "GATEWAY_COMPOSITE"]).default("GATEWAY_COMPOSITE"),
  model: z.string().trim().min(2).max(120),
  routerOsVersion: z.string().trim().regex(/^\d+\.\d+(?:\.\d+)?(?:[a-z0-9.-]+)?$/i, "Enter an exact RouterOS version"),
  managementAddress: z.string().trim().min(2).max(255).regex(/^[a-zA-Z0-9.:-]+$/, "Use an IP address or DNS hostname"),
  connectorId: z.string().optional().or(z.literal("")),
  intendedService: z.enum(["HOTSPOT", "PPPOE", "COMBINED"]),
  managementMethod: z.literal("HTTPS_REST"),
  onboardingMethod: z.enum(["ROUTEROS_SCRIPT", "EXISTING_API_CREDENTIALS"]),
  authorizedSourceCidr: z.string().trim().regex(/^[0-9a-fA-F.:]+\/\d{1,3}$/, "Enter the connector address as CIDR"),
  apiUsername: z.string().trim().max(64).optional().or(z.literal("")),
  apiPassword: z.string().max(256).optional().or(z.literal("")),
  authorizeProvisioning: z.union([z.boolean(), z.literal("on").transform(() => true)]).default(false),
  provisioningUsername: z.string().trim().max(64).optional().or(z.literal("")),
  provisioningPassword: z.string().max(256).optional().or(z.literal("")),
  tlsFingerprint: z.string().trim().max(128).optional().or(z.literal("")),
  caPem: z.string().max(32_000).optional().or(z.literal("")),
}).superRefine((value, context) => {
  if (value.onboardingMethod === "EXISTING_API_CREDENTIALS") {
    if (!value.apiUsername) context.addIssue({ code: "custom", path: ["apiUsername"], message: "API username is required" });
    if (!value.apiPassword || value.apiPassword.length < 12) context.addIssue({ code: "custom", path: ["apiPassword"], message: "API password must be at least 12 characters" });
    if (!value.caPem && !value.tlsFingerprint) context.addIssue({ code: "custom", path: ["caPem"], message: "Provide a trusted CA PEM or an explicitly reviewed certificate pin" });
    if (value.provisioningUsername && (!value.provisioningPassword || value.provisioningPassword.length < 12)) {
      context.addIssue({ code: "custom", path: ["provisioningPassword"], message: "Provisioning password must be at least 12 characters" });
    }
  }
});

export const customerAdminCreateSchema = z.object({
  firstName: z.string().trim().min(2).max(60).regex(/^[\p{L} .'-]+$/u, "First name must contain only letters and standard name characters"),
  lastName: z.string().trim().min(2).max(60).regex(/^[\p{L} .'-]+$/u, "Last name must contain only letters and standard name characters"),
  residentialAddress: z.string().trim().min(5).max(300),
  email: z.email().transform((value) => value.trim().toLowerCase()),
  phone: z.string().refine(isValidNigerianPhone, "Enter a valid Nigerian mobile number").transform(normalizeNigerianPhone),
  password: z.string().min(8).max(128).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "SUSPENDED", "CLOSED"]).default("ACTIVE"),
  siteId: z.string().optional().or(z.literal("")),
  notes: z.string().max(2000).optional().or(z.literal("")),
});

export const customerAdminUpdateSchema = z.object({
  customerId: z.string().min(1),
  firstName: z.string().trim().min(2).max(60).regex(/^[\p{L} .'-]+$/u, "First name must contain only letters and standard name characters"),
  lastName: z.string().trim().min(2).max(60).regex(/^[\p{L} .'-]+$/u, "Last name must contain only letters and standard name characters"),
  residentialAddress: z.string().trim().min(5).max(300),
  email: z.email().transform((value) => value.trim().toLowerCase()),
  phone: z.string().refine(isValidNigerianPhone, "Enter a valid Nigerian mobile number").transform(normalizeNigerianPhone),
  status: z.enum(["ACTIVE", "SUSPENDED", "CLOSED"]).default("ACTIVE"),
  siteId: z.string().optional().or(z.literal("")),
  notes: z.string().max(2000).optional().or(z.literal("")),
});

export const planSchema = z.object({
  name: z.string().trim().min(3).max(100),
  description: z.string().trim().min(5).max(500),
  priceNaira: z.coerce.number().int().positive(),
  durationValue: z.coerce.number().int().min(1).max(10_000).default(1),
  durationUnit: z.enum(["MINUTES", "HOURS", "DAYS", "WEEKS", "MONTHS"]).default("DAYS"),
  validityDays: z.coerce.number().int().min(1).max(365).optional(),
  timeLimitType: z.enum(["ELAPSED_VALIDITY", "ACCUMULATED_ONLINE_TIME"]).default("ELAPSED_VALIDITY"),
  activationPolicy: z.enum(["FIRST_LOGIN", "UPON_PURCHASE"]).default("FIRST_LOGIN"),
  category: z.enum(["HOURLY", "DAILY", "WEEKLY", "MONTHLY", "DATA_ONLY", "CUSTOM"]).default("DAILY"),
  dataGb: z.coerce.number().positive().max(10_000),
  downloadMbps: z.coerce.number().positive().max(10_000),
  uploadMbps: z.coerce.number().positive().max(10_000),
  simultaneousDevices: z.coerce.number().int().min(1).max(100),
  trialMinutes: z.coerce.number().int().min(0).max(1440).default(0),
  isPublished: z.union([z.boolean(), z.literal("on").transform(() => true)]).default(true),
  isFeatured: z.union([z.boolean(), z.literal("on").transform(() => true)]).default(false),
  siteId: z.string().optional().or(z.literal("")),
  notes: z.string().max(2000).optional().or(z.literal("")),
});

export const voucherGenerateSchema = z.object({
  planId: z.string().min(1, "Select an internet plan"),
  routerId: z.string().optional().or(z.literal("")),
  customerId: z.string().optional().or(z.literal("")),
  quantity: z.coerce.number().int().min(1).max(100).default(1),
  batchName: z.string().trim().max(120).optional().or(z.literal("")),
  notes: z.string().max(1000).optional().or(z.literal("")),
});

export function calculatePlanSeconds(value: number, unit: "MINUTES" | "HOURS" | "DAYS" | "WEEKS" | "MONTHS"): { validitySeconds: number; validityDays: number } {
  let seconds: number;
  switch (unit) {
    case "MINUTES": seconds = value * 60; break;
    case "HOURS": seconds = value * 3600; break;
    case "DAYS": seconds = value * 86400; break;
    case "WEEKS": seconds = value * 7 * 86400; break;
    case "MONTHS": seconds = value * 30 * 86400; break;
    default: seconds = value * 86400;
  }
  const validityDays = Math.max(1, Math.ceil(seconds / 86400));
  return { validitySeconds: seconds, validityDays };
}

export function isValidNigerianPhone(input: string): boolean {
  const digits = input.replace(/\D/g, "");
  return /^0[789][01]\d{8}$/.test(digits) || /^234[789][01]\d{8}$/.test(digits) || /^[789][01]\d{8}$/.test(digits);
}

export function normalizeNigerianPhone(input: string) {
  const digits = input.replace(/\D/g, "");
  let normalized: string;
  if (/^0[789][01]\d{8}$/.test(digits)) normalized = `+234${digits.slice(1)}`;
  else if (/^234[789][01]\d{8}$/.test(digits)) normalized = `+${digits}`;
  else if (/^[789][01]\d{8}$/.test(digits)) normalized = `+234${digits}`;
  else throw new Error("Enter a valid Nigerian mobile number");
  return normalized;
}

export function slugifyName(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}
