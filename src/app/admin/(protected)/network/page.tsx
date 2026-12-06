import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { db } from "@/lib/db";
import { ActivePageRefresh } from "@/components/active-page-refresh";
import { ConfirmButton } from "@/components/confirm-button";
import { StatusPill } from "@/components/status-pill";
import { disconnectHotspotSession } from "@/actions/operations";
import { formatBytes, formatDuration } from "@/lib/format";
import { requireAdmin } from "@/lib/auth";
import { syncUsage } from "@/worker/processors";
import type { RouterOsRecord } from "@/lib/routeros";

type LiveSession = {
  routerId: string;
  routerName: string;
  record: RouterOsRecord;
};

export default async function NetworkPage({
  searchParams,
}: {
  searchParams: Promise<{ routerId?: string; success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const query = await searchParams;
  const allRouters = await db.router.findMany({
    where: { tenantId: admin.tenantId },
    orderBy: { name: "asc" },
  });
  const routers = query.routerId ? allRouters.filter((router) => router.id === query.routerId) : allRouters;

  const syncResults = await Promise.allSettled(
    routers.map(async (router) => ({
      router,
      records: await syncUsage(router.id, admin.tenantId, { recordSnapshot: false }),
    })),
  );
  const routerErrors = syncResults.flatMap((result) =>
    result.status === "rejected"
      ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
      : [],
  );
  const liveSessions: LiveSession[] = syncResults.flatMap((result) =>
    result.status === "fulfilled"
      ? result.value.records.map((record) => ({
          routerId: result.value.router.id,
          routerName: result.value.router.name,
          record,
        }))
      : [],
  );
  const usernames = [...new Set(liveSessions.map((session) => textValue(session.record.user)).filter(Boolean) as string[])];
  const vouchers = usernames.length
    ? await db.voucher.findMany({
        where: { tenantId: admin.tenantId, username: { in: usernames } },
        include: { subscription: { include: { customer: true, plan: true } } },
      })
    : [];
  const voucherByRouterAndUsername = new Map(vouchers.map((voucher) => [`${voucher.routerId}:${voucher.username}`, voucher]));
  const totalDownload = liveSessions.reduce((total, session) => total + byteValue(session.record["bytes-out"]), 0n);
  const totalUpload = liveSessions.reduce((total, session) => total + byteValue(session.record["bytes-in"]), 0n);

  return (
    <AppContent title="Active HotSpot Users" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Active HotSpot Users" }]}>
      {query.success && <Alert variant="success" dismissible>{query.success}</Alert>}
      {query.error && <Alert variant="danger" dismissible>{query.error}</Alert>}
      <ActivePageRefresh label="Active HotSpot sessions and consumption" />
      {routerErrors.length > 0 && (
        <Alert variant="warning">
          Live data could not be read from {routerErrors.length} router{routerErrors.length === 1 ? "" : "s"}: {routerErrors.join("; ")}
        </Alert>
      )}

      <div className="row g-3 mb-4">
        <div className="col-md-4"><InfoBox icon={<Icon name="users" size={17} />} text="Users online now" title={String(liveSessions.length)} theme="primary" /></div>
        <div className="col-md-4"><InfoBox icon={<Icon name="download" size={17} />} text="Current-session download" title={formatBytes(totalDownload)} theme="info" /></div>
        <div className="col-md-4"><InfoBox icon={<Icon name="upload" size={17} />} text="Current-session upload" title={formatBytes(totalUpload)} theme="success" /></div>
      </div>

      <Card title="RouterOS Active HotSpot Sessions" theme="primary">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <p className="text-secondary small mb-0">Live RouterOS counters. Download is traffic sent to the user; upload is traffic received from the user.</p>
          <form className="d-flex gap-2">
            <select className="form-select form-select-sm" name="routerId" defaultValue={query.routerId ?? ""} aria-label="Filter by router">
              <option value="">All routers</option>
              {allRouters.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}
            </select>
            <button className="btn btn-sm btn-outline-primary" type="submit">Filter</button>
          </form>
        </div>
        <div className="table-responsive">
          <table className="table align-middle table-hover">
            <thead>
              <tr>
                <th>User / Customer</th>
                <th>IP / MAC</th>
                <th>Session Time</th>
                <th>Download</th>
                <th>Upload</th>
                <th>Package Consumption</th>
                <th>Router</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {liveSessions.map(({ routerId, routerName, record }, index) => {
                const username = textValue(record.user) ?? "Unknown";
                const voucher = voucherByRouterAndUsername.get(`${routerId}:${username}`);
                const subscription = voucher?.subscription;
                const sessionDownload = byteValue(record["bytes-out"]);
                const sessionUpload = byteValue(record["bytes-in"]);
                const uptimeSeconds = durationSeconds(textValue(record.uptime));
                const timeLeftSeconds = durationSeconds(textValue(record["session-time-left"]));
                const quotaBytes = subscription?.quotaBytes ?? 0n;
                const usedBytes = subscription?.usedBytes ?? sessionDownload + sessionUpload;
                const percentage = quotaBytes > 0n ? Math.min(100, Number((usedBytes * 10_000n) / quotaBytes) / 100) : null;
                const routerSessionId = textValue(record[".id"]);
                return (
                  <tr key={`${routerId}:${routerSessionId ?? username}:${index}`}>
                    <td>
                      <strong className="font-monospace">{username}</strong>
                      {subscription ? (
                        <div className="small text-secondary">{subscription.customer.firstName} {subscription.customer.lastName} · {subscription.plan.name}</div>
                      ) : (
                        <div className="small text-secondary">{username.startsWith("T-") || record["login-by"] === "trial" ? "Free trial" : "RouterOS user not linked to a portal voucher"}</div>
                      )}
                    </td>
                    <td>{textValue(record.address) ?? "N/A"}<div className="small text-secondary font-monospace">{textValue(record["mac-address"]) ?? "N/A"}</div></td>
                    <td>
                      <strong>{formatDuration(uptimeSeconds)}</strong>
                      <div className="small text-secondary">{timeLeftSeconds > 0 ? `${formatDuration(timeLeftSeconds)} remaining` : subscription ? `Expires ${subscription.expiresAt.toLocaleString("en-NG")}` : "No remaining time reported"}</div>
                    </td>
                    <td><strong>{formatBytes(sessionDownload)}</strong><div className="small text-secondary">Current session</div></td>
                    <td><strong>{formatBytes(sessionUpload)}</strong><div className="small text-secondary">Current session</div></td>
                    <td style={{ minWidth: 190 }}>
                      <div>{formatBytes(usedBytes)}{quotaBytes > 0n ? ` / ${formatBytes(quotaBytes)}` : ""}</div>
                      {percentage !== null && <div className="progress mt-1" role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><div className={`progress-bar ${percentage >= 90 ? "bg-danger" : percentage >= 70 ? "bg-warning" : "bg-success"}`} style={{ width: `${percentage}%` }}>{percentage >= 10 ? `${percentage.toFixed(1)}%` : ""}</div></div>}
                    </td>
                    <td>{routerName}<div className="small text-secondary"><StatusPill value={textValue(record["login-by"]) ?? "ACTIVE"} /></div></td>
                    <td>
                      {routerSessionId && (
                        <form action={disconnectHotspotSession}>
                          <input type="hidden" name="routerId" value={routerId} />
                          <input type="hidden" name="routerSessionId" value={routerSessionId} />
                          <input type="hidden" name="username" value={username} />
                          <ConfirmButton className="btn btn-sm btn-outline-danger" message={`Disconnect active HotSpot user '${username}'?`}>Disconnect</ConfirmButton>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!liveSessions.length && (
                <tr><td colSpan={8} className="text-center text-secondary py-5">No authenticated HotSpot users are currently active on the selected router{routers.length === 1 ? "" : "s"}.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AppContent>
  );
}

function textValue(value: unknown) {
  if (value === undefined || value === null || value === "") return undefined;
  return String(value);
}

function byteValue(value: unknown) {
  try { return BigInt(String(value ?? 0)); } catch { return 0n; }
}

function durationSeconds(value?: string) {
  if (!value) return 0;
  const units: Record<string, number> = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  let total = 0;
  for (const match of value.matchAll(/(\d+)(w|d|h|m|s)/g)) total += Number(match[1]) * units[match[2]];
  return total;
}
