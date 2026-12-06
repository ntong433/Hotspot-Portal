export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const STATUS_TONE_MAP: Record<string, StatusTone> = {
  // Positive / operational
  ACTIVE: "success",
  ONLINE: "success",
  CONNECTED: "success",
  VERIFIED: "success",
  FULFILLED: "success",
  SUCCEEDED: "success",
  SUCCESS: "success",
  PAID: "success",
  HEALTHY: "success",
  OPERATIONAL: "success",
  APPLIED: "success",
  SENT: "success",
  DEPLOYED: "success",
  AUTHORIZED: "success",
  ADOPTED: "success",
  CONVERTED: "success",
  PRODUCTION_READY: "success",
  OPERATIONAL_TEST_VERIFIED: "success",
  PAYMENT_VERIFIED: "success",
  ROUTER_PROVISIONED: "success",
  EMAIL_SENT: "success",

  // In-progress / attention
  PENDING: "warning",
  PENDING_PAYMENT: "warning",
  PAID_PENDING_PROVISIONING: "warning",
  PROVISIONING: "warning",
  PROVISIONING_PENDING: "warning",
  PAYMENT_PENDING: "warning",
  DEGRADED: "warning",
  AWAITING_IMPORT: "warning",
  AWAITING_APPROVAL: "warning",
  PENDING_ROUTER_SYNCHRONIZATION: "warning",
  RETRY_REQUIRED: "warning",
  RUNNING: "warning",
  APPLYING: "warning",
  VERIFYING: "warning",
  DISCOVERING: "warning",
  VALIDATING: "warning",
  SENDING: "warning",
  SUSPENDED: "warning",
  PAST_DUE: "warning",
  REQUIRES_SETUP: "warning",
  VERIFICATION_PENDING: "warning",
  CONFIGURATION_REQUIRED: "warning",
  TEMPORARILY_UNREACHABLE: "warning",
  EMAIL_QUEUED: "warning",
  EMAIL_WAITING: "warning",

  // Failures / terminated
  OFFLINE: "danger",
  FAILED: "danger",
  DEAD: "danger",
  REVOKED: "danger",
  EXPIRED: "danger",
  REFUNDED: "danger",
  REVERSED: "danger",
  ABANDONED: "danger",
  UNHEALTHY: "danger",
  PREFLIGHT_BLOCKED: "danger",
  VERIFICATION_FAILED: "danger",
  PROVISIONING_FAILED: "danger",
  DATA_EXHAUSTED: "danger",
  CANCELLED: "danger",
  OPEN: "danger",
  PERMISSION_RESTRICTED: "danger",
  BLOCKED: "danger",
  UNCOLLECTIBLE: "danger",

  // Informational / ready
  TRIAL: "info",
  TRIAL_ACTIVE: "info",
  ELIGIBLE: "info",
  INITIALIZED: "info",
  SCRIPT_READY: "info",
  VALIDATED: "info",
  READY_FOR_DEPLOYMENT: "info",
  READY_FOR_REVIEW: "info",
  DETECTED: "info",
  CONFIGURED: "info",
  SUPPORTED: "info",
  RESTORED: "info",
  APPROVED: "info",
  ASSOCIATED: "info",
  HTTPS: "info",
  VOUCHER_READY_NOT_ACTIVATED: "info",

  // Neutral / planned / archived
  DRAFT: "neutral",
  PLANNED: "neutral",
  FOUNDATION: "neutral",
  DISABLED: "neutral",
  CLOSED: "neutral",
  NOT_CONFIGURED: "neutral",
  NOT_TESTED: "neutral",
  UNSUPPORTED: "neutral",
  SUPERSEDED: "neutral",
  ROLLED_BACK: "neutral",
  IMPLEMENTATION_PENDING: "neutral",
  VOID: "neutral",
};

export function resolveStatusTone(value: string): StatusTone {
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return STATUS_TONE_MAP[normalized] ?? "neutral";
}

export function StatusBadge({ value }: { value: string }) {
  const tone = resolveStatusTone(value);
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return (
    <span className={`status-badge status-badge--${tone} status-${slug}`}>
      {value.replaceAll("_", " ")}
    </span>
  );
}
