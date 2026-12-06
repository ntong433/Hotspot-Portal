const NAIRA = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });

export function formatNaira(kobo: number) {
  return NAIRA.format(kobo / 100);
}

export function formatBytes(value: bigint | number) {
  const bytes = typeof value === "bigint" ? Number(value) : value;
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exponent).toFixed(exponent > 2 ? 2 : 1)} ${units[exponent]}`;
}

export function formatDuration(seconds: bigint | number | null | undefined) {
  const total = Number(seconds ?? 0);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function formatVoucherValiditySummary(input: {
  durationValue: number;
  durationUnit: string;
  activationPolicy?: string | null;
  activatedAt?: Date | null;
  expiresAt?: Date | null;
  timeZone?: string;
}) {
  const unit = input.durationValue === 1
    ? input.durationUnit.toLowerCase().replace(/s$/, "")
    : input.durationUnit.toLowerCase();
  const durationLabel = `${input.durationValue} ${unit}`;

  if (input.activationPolicy === "FIRST_LOGIN" && !input.activatedAt) {
    return {
      durationLabel,
      expiryLabel: "Starts on first login",
      combinedLabel: `${durationLabel} (Starts on first login)`,
    };
  }

  const expiryLabel = input.expiresAt
    ? input.expiresAt.toLocaleString("en-NG", { timeZone: input.timeZone ?? "Africa/Lagos" })
    : null;

  return {
    durationLabel,
    expiryLabel,
    combinedLabel: expiryLabel ? `${durationLabel} (expected through ${expiryLabel})` : durationLabel,
  };
}
