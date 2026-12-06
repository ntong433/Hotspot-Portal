export type ServiceOutageWindow = {
  startedAt: Date;
  restoredAt: Date;
  classification?: string;
  category?: string;
};

export type EntitlementForCompensation = {
  startsAt: Date;
  expiresAt: Date;
  timeLimitType: "ELAPSED_VALIDITY" | "ACCUMULATED_ONLINE_TIME";
  category?: string;
  activated: boolean;
  uptimeLimitSeconds?: number | null;
  uptimeUsedSeconds?: number | null;
};

export type CompensationPolicy = {
  activatedBeforeOutageOnly: boolean;
  includeNeverActivated: boolean;
  includePlannedMaintenance: boolean;
  compensateExpiredDuringOutage: boolean;
  minimumOutageMinutes: number;
  goodwillMinutes: number;
};

export const DEFAULT_COMPENSATION_POLICY: CompensationPolicy = {
  activatedBeforeOutageOnly: true,
  includeNeverActivated: false,
  includePlannedMaintenance: false,
  compensateExpiredDuringOutage: true,
  minimumOutageMinutes: 30,
  goodwillMinutes: 0,
};

export function mergeOutageWindows(windows: ServiceOutageWindow[]) {
  const ordered = windows
    .filter((item) => item.restoredAt.getTime() > item.startedAt.getTime())
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const merged: ServiceOutageWindow[] = [];
  for (const window of ordered) {
    const current = merged.at(-1);
    if (!current || window.startedAt.getTime() > current.restoredAt.getTime()) {
      merged.push({ ...window });
      continue;
    }
    if (window.restoredAt > current.restoredAt) current.restoredAt = window.restoredAt;
  }
  return merged;
}

/**
 * Moves an elapsed-validity expiry by every service-unavailable interval that
 * consumes usable time. If the original expiry falls inside an outage, the
 * unused remainder resumes at restoration instead of expiring mid-outage.
 */
export function calculateCalendarCompensation(entitlement: Pick<EntitlementForCompensation, "startsAt" | "expiresAt">, windows: ServiceOutageWindow[]) {
  let proposedExpiresAt = new Date(entitlement.expiresAt);
  let creditSeconds = 0;
  for (const window of mergeOutageWindows(windows)) {
    const unavailableStartMs = Math.max(window.startedAt.getTime(), entitlement.startsAt.getTime());
    const restoredMs = window.restoredAt.getTime();
    if (restoredMs <= unavailableStartMs || unavailableStartMs >= proposedExpiresAt.getTime()) continue;
    const seconds = Math.ceil((restoredMs - unavailableStartMs) / 1000);
    creditSeconds += seconds;
    proposedExpiresAt = new Date(proposedExpiresAt.getTime() + seconds * 1000);
  }
  return { creditSeconds, proposedExpiresAt };
}

export function calculateRecommendedCompensation(input: {
  entitlement: EntitlementForCompensation;
  windows: ServiceOutageWindow[];
  policy?: Partial<CompensationPolicy>;
}) {
  const policy = { ...DEFAULT_COMPENSATION_POLICY, ...(input.policy ?? {}) };
  const windows = mergeOutageWindows(input.windows).filter((window) => {
    const durationMinutes = (window.restoredAt.getTime() - window.startedAt.getTime()) / 60_000;
    // The configured value is the non-refundable boundary: a 30-minute
    // threshold means the outage must be longer than 30 minutes.
    if (durationMinutes <= policy.minimumOutageMinutes) return false;
    if (!policy.includePlannedMaintenance && window.category === "PLANNED_MAINTENANCE") return false;
    return true;
  });
  const first = windows[0];
  if (!first) return ineligible(input.entitlement, "No outage satisfies the compensation policy");
  if (!input.entitlement.activated && !policy.includeNeverActivated) return ineligible(input.entitlement, "Voucher validity has not started");
  if (policy.activatedBeforeOutageOnly && input.entitlement.startsAt > first.startedAt) return ineligible(input.entitlement, "Voucher was activated after the outage began");
  if (input.entitlement.expiresAt <= first.startedAt) return ineligible(input.entitlement, "Voucher expired before the outage");
  if (!policy.compensateExpiredDuringOutage && input.entitlement.expiresAt <= first.restoredAt) return ineligible(input.entitlement, "Policy excludes vouchers whose original expiry occurred during the outage");

  if (input.entitlement.category === "DATA_ONLY") {
    return ineligible(input.entitlement, "Data-only entitlement did not consume service time; quota is preserved");
  }

  let creditSeconds = 0;
  let proposedExpiresAt = new Date(input.entitlement.expiresAt);
  let proposedUptimeLimitSeconds = input.entitlement.uptimeLimitSeconds ?? null;
  if (input.entitlement.timeLimitType === "ACCUMULATED_ONLINE_TIME") {
    creditSeconds = windows.reduce((total, window) => {
      const routerOffline = window.classification === "ROUTER_UNAVAILABLE" || window.category === "POWER_FAILURE" || window.category === "ROUTER_OFFLINE";
      return total + (routerOffline ? 0 : Math.ceil((window.restoredAt.getTime() - window.startedAt.getTime()) / 1000));
    }, 0);
    proposedUptimeLimitSeconds = (input.entitlement.uptimeLimitSeconds ?? 0) + creditSeconds;
  } else {
    const calendar = calculateCalendarCompensation(input.entitlement, windows);
    creditSeconds = calendar.creditSeconds;
    proposedExpiresAt = calendar.proposedExpiresAt;
  }

  if (creditSeconds > 0 && policy.goodwillMinutes > 0) {
    const goodwillSeconds = Math.round(policy.goodwillMinutes * 60);
    creditSeconds += goodwillSeconds;
    if (input.entitlement.timeLimitType === "ACCUMULATED_ONLINE_TIME") proposedUptimeLimitSeconds = (proposedUptimeLimitSeconds ?? 0) + goodwillSeconds;
    else proposedExpiresAt = new Date(proposedExpiresAt.getTime() + goodwillSeconds * 1000);
  }

  if (creditSeconds <= 0) return ineligible(input.entitlement, "No service time was consumed while this entitlement was unavailable");
  return { eligible: true as const, reason: null, creditSeconds, proposedExpiresAt, proposedUptimeLimitSeconds };
}

function ineligible(entitlement: EntitlementForCompensation, reason: string) {
  return {
    eligible: false as const,
    reason,
    creditSeconds: 0,
    proposedExpiresAt: new Date(entitlement.expiresAt),
    proposedUptimeLimitSeconds: entitlement.uptimeLimitSeconds ?? null,
  };
}

export function secondsBetween(start: Date, end: Date) {
  return Math.max(0, Math.ceil((end.getTime() - start.getTime()) / 1000));
}

export function parsePolicy(value: unknown): CompensationPolicy {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    activatedBeforeOutageOnly: source.activatedBeforeOutageOnly !== false,
    includeNeverActivated: source.includeNeverActivated === true,
    includePlannedMaintenance: source.includePlannedMaintenance === true,
    compensateExpiredDuringOutage: source.compensateExpiredDuringOutage !== false,
    minimumOutageMinutes: boundedNumber(source.minimumOutageMinutes, 0, 1440, DEFAULT_COMPENSATION_POLICY.minimumOutageMinutes),
    goodwillMinutes: boundedNumber(source.goodwillMinutes, 0, 10080, DEFAULT_COMPENSATION_POLICY.goodwillMinutes),
  };
}

function boundedNumber(value: unknown, minimum: number, maximum: number, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}
