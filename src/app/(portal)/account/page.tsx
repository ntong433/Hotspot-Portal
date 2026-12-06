import Link from "next/link";
import { requireCustomer } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes, formatNaira } from "@/lib/format";
import { StatusBadge } from "@/components/ui/status-badge";
import { logoutCustomer } from "@/actions/auth";
import { startRenewal } from "@/actions/orders";
import { customerHotspotState, trialSwitchUrl, voucherLifecycle } from "@/lib/customer-hotspot";
import { VoucherSessionActions } from "@/components/voucher-session-actions";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const customer = await requireCustomer();
  const { error } = await searchParams;
  const [orders, subscriptions, network, compensations, recentOutages, tenant] = await Promise.all([
    db.order.findMany({
      where: { tenantId: customer.tenantId, customerId: customer.id },
      include: { plan: true, voucher: true, payments: { select: { status: true } } },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
    db.subscription.findMany({
      where: { tenantId: customer.tenantId, customerId: customer.id },
      include: {
        plan: true,
        voucher: true,
        hotspotSessions: { where: { active: true }, orderBy: { observedAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    }),
    customerHotspotState(customer),
    db.compensationItem.findMany({
      where: { tenantId: customer.tenantId, customerId: customer.id, status: "APPLIED" },
      include: {
        operation: { include: { outage: { include: { site: true } } } },
        subscription: { include: { plan: true } },
      },
      orderBy: { appliedAt: "desc" },
      take: 20,
    }),
    customer.siteId
      ? db.outageIncident.findMany({
          where: { tenantId: customer.tenantId, siteId: customer.siteId, status: { in: ["RESTORED", "VERIFIED"] } },
          include: { site: true },
          orderBy: { startedAt: "desc" },
          take: 5,
        })
      : Promise.resolve([]),
    db.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true } }),
  ]);

  const brandName = tenant?.name ?? "JayTech Internet";
  const newestReady = subscriptions.find(
    (item) => item.voucher.provisionedAt && item.voucher.status === "ACTIVE",
  );
  const currentSession = network.paidSession ?? null;
  const activeCount = subscriptions.filter((item) => item.status === "ACTIVE").length;

  return (
    <main id="main-content" className="section-pad">
      <div className="container">
        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-end gap-3 pb-3 mb-4 border-bottom">
          <div>
            <div className="eyebrow mb-1">Subscriber Account</div>
            <h1 className="h2 fw-bold mb-1">Welcome, {customer.firstName}</h1>
            <p className="small text-secondary mb-0">
              Manage active passes, check data consumption, and retrieve verified vouchers.
            </p>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <Link className="btn btn-primary btn-sm" href="/packages">
              <Icon name="tag" size={14} />
              <span>Browse packages</span>
            </Link>
            <form action={logoutCustomer}>
              <SubmitButton variant="outline-secondary" size="sm" loadingLabel="Signing out…">
                <Icon name="logout" size={14} />
                <span>Sign out</span>
              </SubmitButton>
            </form>
          </div>
        </div>

        {error && (
          <Alert variant="danger" dismissible>
            {error}
          </Alert>
        )}

        <div className="row g-3 mb-4 tabular-nums">
          <div className="col-md-4">
            <div className="card h-100">
              <div className="card-body">
                <div className="small text-uppercase fw-semibold text-secondary">Active subscriptions</div>
                <div className="fs-2 fw-bold mt-1">{activeCount}</div>
              </div>
            </div>
          </div>
          <div className="col-md-4">
            <div className="card h-100">
              <div className="card-body">
                <div className="small text-uppercase fw-semibold text-secondary">Total orders</div>
                <div className="fs-2 fw-bold mt-1">{orders.length}</div>
              </div>
            </div>
          </div>
          <div className="col-md-4">
            <div className="card h-100">
              <div className="card-body d-flex flex-column justify-content-between">
                <div>
                  <div className="small text-uppercase fw-semibold text-secondary">Session state</div>
                  <div className="mt-2">
                    <StatusBadge
                      value={currentSession ? "ACTIVE" : network.trialActive ? "TRIAL ACTIVE" : "OFFLINE"}
                    />
                  </div>
                </div>
                <div className="small text-secondary mt-2">
                  {currentSession
                    ? `Connected as ${currentSession.username}`
                    : network.trialActive
                      ? `${formatDuration(network.trialRemainingSeconds)} trial remaining`
                      : `Join ${brandName} Wi-Fi to detect active device context.`}
                </div>
              </div>
            </div>
          </div>
        </div>

        <section className="card mb-4">
          <div className="card-header d-flex justify-content-between align-items-center">
            <h2 className="h6 fw-bold mb-0">Active session</h2>
            {currentSession && <StatusBadge value="ACTIVE" />}
          </div>
          <div className="card-body">
            {currentSession ? (
              <div className="row g-3 tabular-nums">
                <div className="col-md-4">
                  <div className="small text-secondary">Username</div>
                  <div className="fw-semibold font-monospace">{currentSession.username}</div>
                </div>
                <div className="col-md-4">
                  <div className="small text-secondary">Network</div>
                  <div className="fw-semibold">{currentSession.serverName ?? brandName}</div>
                </div>
                <div className="col-md-4">
                  <div className="small text-secondary">Session time</div>
                  <div className="fw-semibold">{formatDuration(currentSession.sessionSeconds)}</div>
                </div>
                <div className="col-md-4">
                  <div className="small text-secondary">Package</div>
                  <div className="fw-semibold">{currentSession.subscription?.plan.name}</div>
                </div>
                <div className="col-md-4">
                  <div className="small text-secondary">Remaining data</div>
                  <div className="fw-semibold">
                    {currentSession.subscription
                      ? formatBytes(
                          remainingBytes(
                            currentSession.subscription.quotaBytes,
                            currentSession.subscription.usedBytes,
                          ),
                        )
                      : "—"}
                  </div>
                </div>
              </div>
            ) : network.trialActive ? (
              <div className="d-flex flex-wrap align-items-center gap-3">
                <StatusBadge value="TRIAL ACTIVE" />
                <span className="small tabular-nums">
                  Your free trial has approximately{" "}
                  <strong>{formatDuration(network.trialRemainingSeconds)}</strong> remaining on this device.
                </span>
              </div>
            ) : (
              <div className="small text-secondary">
                No active HotSpot session is currently associated with this browser. Connect to {brandName} Wi-Fi and reopen the portal to refresh device context.
              </div>
            )}
          </div>
        </section>

        {newestReady && (
          <section className="card mb-4">
            <div className="card-header">
              <h2 className="h6 fw-bold mb-0">Quick connection actions</h2>
            </div>
            <div className="card-body">
              <VoucherSessionActions
                useNowUrl={trialSwitchUrl(network.logoutUrl, network.loginUrl, network.trialActive)}
                loginUrl={network.loginUrl}
                continueTrialUrl={network.trialActive ? network.statusUrl : null}
                trialRemainingSeconds={network.trialRemainingSeconds}
                brandName={brandName}
              />
              <div className="d-flex flex-wrap gap-2 mt-3 pt-3 border-top">
                <Link
                  className="btn btn-outline-primary btn-sm"
                  href={`/account/vouchers/${newestReady.voucherId}`}
                >
                  <Icon name="ticket" size={14} />
                  <span>View voucher details</span>
                </Link>
                <Link className="btn btn-outline-secondary btn-sm" href="/packages">
                  <Icon name="tag" size={14} />
                  <span>Purchase more data</span>
                </Link>
              </div>
            </div>
          </section>
        )}

        <section className="card mb-4">
          <div className="card-header">
            <h2 className="h6 fw-bold mb-0">Purchased Internet Subscriptions</h2>
          </div>
          <div className="table-responsive">
            <table className="table align-middle table-hover">
              <thead>
                <tr>
                  <th>Package</th>
                  <th>Lifecycle</th>
                  <th>Usage</th>
                  <th>Expires</th>
                  <th>Voucher</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {subscriptions.length ? (
                  subscriptions.map((item) => {
                    const pct =
                      item.quotaBytes > 0n
                        ? Math.min(100, Number((item.usedBytes * 1000n) / item.quotaBytes) / 10)
                        : 0;
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.plan.name}</strong>
                          <div className="small text-secondary">
                            {item.simultaneousDevices} devices · {item.downloadKbps / 1000}/{item.uploadKbps / 1000} Mbps shared
                          </div>
                        </td>
                        <td>
                          <StatusBadge
                            value={voucherLifecycle({
                              voucherStatus: item.voucher.status,
                              provisionedAt: item.voucher.provisionedAt,
                              activatedAt: item.voucher.activatedAt,
                              subscriptionStatus: item.status,
                              usedBytes: item.usedBytes,
                              quotaBytes: item.quotaBytes,
                              paidSessionActive: item.hotspotSessions.length > 0,
                            })}
                          />
                        </td>
                        <td style={{ minWidth: 170 }}>
                          <div className="small tabular-nums">
                            {formatBytes(item.usedBytes)} / {formatBytes(item.quotaBytes)}
                          </div>
                          <div
                            className="progress mt-1"
                            style={{ height: 6 }}
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <div
                              className={`progress-bar ${pct >= 90 ? "bg-danger" : pct >= 70 ? "bg-warning" : "bg-primary"}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="small">
                          {item.plan.activationPolicy === "FIRST_LOGIN" && !item.voucher.activatedAt
                            ? "Starts on first paid login"
                            : item.expiresAt.toLocaleString("en-NG", {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                        </td>
                        <td>
                          <Link
                            className="btn btn-sm btn-outline-secondary"
                            href={`/account/vouchers/${item.voucherId}`}
                          >
                            Credentials
                          </Link>
                        </td>
                        <td>
                          {["ACTIVE", "EXPIRED"].includes(item.status) && (
                            <form action={startRenewal}>
                              <input type="hidden" name="subscriptionId" value={item.id} />
                              <SubmitButton
                                variant="outline-primary"
                                size="sm"
                                loadingLabel="Starting…"
                              >
                                Renew
                              </SubmitButton>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        icon="wifi"
                        title="No subscriptions yet"
                        description="Purchase a package to provision your HotSpot voucher automatically."
                        action={
                          <Link href="/packages" className="btn btn-primary btn-sm">
                            Browse packages
                          </Link>
                        }
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="card-footer small text-secondary">
            First-login packages begin when the gateway confirms your first paid session. Continuing a free trial does not activate or consume a purchased voucher.
          </div>
        </section>

        <section className="card mb-4">
          <div className="card-header">
            <h2 className="h6 fw-bold mb-0">Service Compensation</h2>
          </div>
          <div className="card-body">
            {compensations.length ? (
              <>
                <Alert variant="success">
                  {brandName} restored service time to your eligible subscription. Purchased data, speed, and credentials were preserved.
                </Alert>
                <div className="table-responsive">
                  <table className="table align-middle">
                    <thead>
                      <tr>
                        <th>Package</th>
                        <th>Interruption restored</th>
                        <th>Credit</th>
                        <th>Original expiry</th>
                        <th>Updated expiry</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compensations.map((item) => (
                        <tr key={item.id}>
                          <td>{item.subscription.plan.name}</td>
                          <td>
                            {item.operation.outage?.restoredAt
                              ? item.operation.outage.restoredAt.toLocaleString("en-NG", {
                                  timeZone: item.operation.outage.site.timezone,
                                })
                              : "Manual service credit"}
                          </td>
                          <td className="fw-semibold">{formatDuration(item.creditSeconds)}</td>
                          <td>
                            {item.originalExpiresAt?.toLocaleString("en-NG", {
                              timeZone: item.operation.outage?.site.timezone ?? "Africa/Lagos",
                            }) ?? "Online-time package"}
                          </td>
                          <td>
                            {item.proposedExpiresAt?.toLocaleString("en-NG", {
                              timeZone: item.operation.outage?.site.timezone ?? "Africa/Lagos",
                            }) ?? `${formatDuration(item.proposedUptimeLimitSeconds ?? 0)} online-time limit`}
                          </td>
                          <td>{item.operation.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="small text-secondary mb-0">
                No service compensation has been applied to your subscriptions.
              </p>
            )}

            {recentOutages.length > 0 && (
              <div className="mt-4 pt-3 border-top">
                <h3 className="h6 fw-bold">Recent resolved site outages</h3>
                <ul className="list-group list-group-flush">
                  {recentOutages.map((outage) => (
                    <li className="list-group-item px-0" key={outage.id}>
                      <div className="fw-semibold small">{outage.reason}</div>
                      <div className="small text-secondary">
                        {outage.restoredAt
                          ? `Service restored ${outage.restoredAt.toLocaleString("en-NG", { timeZone: outage.site.timezone })}`
                          : "Restoration under review"}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="h6 fw-bold mb-0">Payment History</h2>
          </div>
          <div className="table-responsive">
            <table className="table align-middle table-hover">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Package</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.length ? (
                  orders.map((order) => (
                    <tr key={order.id}>
                      <td className="font-monospace small">{order.reference}</td>
                      <td>{order.plan.name}</td>
                      <td className="fw-semibold">{formatNaira(order.amountKobo)}</td>
                      <td>
                        <StatusBadge value={order.status} />
                      </td>
                      <td className="small">{order.createdAt.toLocaleDateString("en-NG")}</td>
                      <td>
                        <div className="d-flex flex-wrap gap-1 justify-content-end">
                          {order.payments.some((payment) => payment.status === "SUCCESS") && (
                            <>
                              <Link
                                className="btn btn-sm btn-outline-secondary"
                                href={`/account/receipts/${order.id}`}
                              >
                                Receipt
                              </Link>
                              <Link
                                className="btn btn-sm btn-outline-primary"
                                href={`/payment/success/${order.id}`}
                              >
                                Status
                              </Link>
                            </>
                          )}
                          {order.voucher?.status === "ACTIVE" && (
                            <Link
                              className="btn btn-sm btn-primary"
                              href={`/account/vouchers/${order.voucher.id}`}
                            >
                              Voucher
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState icon="receipt" title="No payment orders yet" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

function formatDuration(seconds: number) {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
    : `${minutes}m ${Math.max(0, seconds % 60)}s`;
}

function remainingBytes(quota: bigint, used: bigint) {
  return used >= quota ? 0n : quota - used;
}
