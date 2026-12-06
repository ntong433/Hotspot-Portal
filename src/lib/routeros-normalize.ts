import type { RouterOsRecord } from "@/lib/routeros";

export function routerOsRecords(value: unknown): RouterOsRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is RouterOsRecord => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

export function routerOsFirstRecord(value: unknown): RouterOsRecord {
  const first = routerOsRecords(value)[0];
  if (first) return first;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as RouterOsRecord;
    if (record.unavailable !== true) return record;
  }
  return {};
}

export function routerOsHealthRecord(value: unknown): RouterOsRecord {
  const rows = routerOsRecords(value);
  if (!rows.length) return routerOsFirstRecord(value);

  const namedValues: RouterOsRecord = {};
  for (const row of rows) {
    const name = row.name == null ? "" : String(row.name);
    if (name && row.value !== undefined && row.value !== null) namedValues[name] = row.value;
  }
  return Object.keys(namedValues).length ? namedValues : rows[0];
}

/**
 * PostgreSQL jsonb rejects the Unicode null character even when it is escaped
 * as \u0000 in valid JSON. RouterOS can expose null bytes in binary /file
 * records, interface comments, or vendor-specific values, so clean both keys
 * and string values before any RouterOS payload reaches Prisma.
 */
export function sanitizeRouterOsJson(value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll("\u0000", "");
  if (Array.isArray(value)) return value.map(sanitizeRouterOsJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replaceAll("\u0000", ""), sanitizeRouterOsJson(item)]));
  }
  return value;
}

export function prepareRouterOsSnapshotForStorage(snapshot: Record<string, unknown>): Record<string, unknown> {
  const sanitized = sanitizeRouterOsJson(snapshot) as Record<string, unknown>;
  if (!Array.isArray(sanitized.files)) return sanitized;
  return {
    ...sanitized,
    // Discovery needs file metadata only. Persisting contents can capture
    // binary nulls as well as scripts, portal assets, or credential material.
    files: sanitized.files.map((file) => file && typeof file === "object" && !Array.isArray(file)
      ? Object.fromEntries(Object.entries(file).filter(([key]) => key !== "contents"))
      : file),
  };
}
