type ActivationPlan = {
  activationPolicy: string;
  timeLimitType: string;
};

export function defersUntilFirstLogin(plan: ActivationPlan) {
  return plan.activationPolicy === "FIRST_LOGIN";
}

export function requiresCalendarActivation(plan: ActivationPlan) {
  return plan.activationPolicy === "FIRST_LOGIN" && plan.timeLimitType === "ELAPSED_VALIDITY";
}

export function hasObservedFirstLoginUsage(input: {
  activeSessionCount: number;
  bytesIn: bigint;
  bytesOut: bigint;
  uptimeSeconds: bigint;
}) {
  return (
    input.activeSessionCount > 0 ||
    input.bytesIn > 0n ||
    input.bytesOut > 0n ||
    input.uptimeSeconds > 0n
  );
}

export function firstLoginActivationWindow(input: {
  observedAt: Date;
  sessionUptimeSeconds: number[];
  validitySeconds: number;
}) {
  const longestObservedSession = Math.max(0, ...input.sessionUptimeSeconds.map((seconds) => Math.max(0, Math.floor(seconds))));
  const startsAt = new Date(input.observedAt.getTime() - longestObservedSession * 1000);
  const expiresAt = new Date(startsAt.getTime() + Math.max(1, Math.floor(input.validitySeconds)) * 1000);
  return { startsAt, expiresAt, longestObservedSession };
}
