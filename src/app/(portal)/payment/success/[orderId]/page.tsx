import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/lib/auth";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { decryptSecret } from "@/lib/crypto";
import { formatBytes, formatNaira } from "@/lib/format";
import { customerHotspotState, trialSwitchUrl, voucherLifecycle } from "@/lib/customer-hotspot";
import { VoucherCredentials } from "@/components/voucher-credentials";
import { VoucherSessionActions } from "@/components/voucher-session-actions";
import { ProvisioningRefresh } from "@/components/provisioning-refresh";
import { StatusBadge } from "@/components/ui/status-badge";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";

export const dynamic = "force-dynamic";

export default async function PurchaseSuccessPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const customer = await requireCustomer();
  const { orderId } = await params;
  const [order, network, tenant] = await Promise.all([
    db.order.findFirst({
      where: { id: orderId, tenantId: customer.tenantId, customerId: customer.id },
      include: {
        plan: true,
        payments: { orderBy: { createdAt: "desc" } },
        voucher: {
          include: {
            subscription: true,
            router: true,
            emailDeliveries: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        },
      },
    }),
    customerHotspotState(customer),
    db.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true } }),
  ]);

  if (!order) notFound();
  const brandName = tenant?.name ?? "JayTech Internet";
  const payment = order.payments.find((item) => item.status === "SUCCESS");
  const voucherReady = Boolean(
    payment &&
      order.status === "FULFILLED" &&
      order.voucher?.status === "ACTIVE" &&
      order.voucher.routerUserId &&
      order.voucher.provisionedAt,
  );
  const password =
    voucherReady && order.voucher
      ? decryptSecret(order.voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY)
      : null;
  const subscription = order.voucher?.subscription;
  const paidSession = subscription
    ? await db.hotspotSession.findFirst({
        where: { subscriptionId: subscription.id, active: true },
        orderBy: { observedAt: "desc" },
      })
    : null;
  const lifecycle = voucherLifecycle({
    voucherStatus: order.voucher?.status,
    provisionedAt: order.voucher?.provisionedAt,
    activatedAt: order.voucher?.activatedAt,
    subscriptionStatus: subscription?.status,
    usedBytes: subscription?.usedBytes,
    quotaBytes: subscription?.quotaBytes,
    paidSessionActive: Boolean(paidSession),
  });
  const delivery = order.voucher?.emailDeliveries[0];
  const refreshing =
    !payment || !voucherReady || (delivery && !["SENT", "FAILED"].includes(delivery.status));
  const useNowUrl = voucherReady
    ? trialSwitchUrl(network.logoutUrl, network.loginUrl, network.trialActive)
    : null;

  return (
    <main id="main-content" className="section-pad">
      <ProvisioningRefresh active={Boolean(refreshing)} />
      <div className="container" style={{ maxWidth: 820 }}>
        <div className="card">
          <div className="card-body p-4 p-lg-5">
            <div className="d-flex flex-column align-items-center text-center mb-4">
              <span
                className={`jt-kpi-icon mb-3 ${voucherReady ? "jt-kpi-icon--success" : "jt-kpi-icon--warning"}`}
                style={{ width: 48, height: 48 }}
              >
                <Icon name={voucherReady ? "check-circle" : "hourglass"} size={24} />
              </span>
              <h1 className="h3 fw-bold mb-1">
                {voucherReady
                  ? "Payment Verified & Voucher Ready"
                  : payment
                    ? "Payment Confirmed — Provisioning Your Access"
                    : "Verifying Payment"}
              </h1>
              <p className="text-secondary mb-0" style={{ maxWidth: 560 }}>
                {voucherReady
                  ? `Your ${brandName} package has been confirmed on the gateway and is ready to use.`
                  : payment
                    ? "Your payment is verified and safe. Gateway provisioning retries automatically—please do not pay again."
                    : "We are independently confirming your transaction with the payment gateway."}
              </p>
            </div>

            <div className="d-flex flex-wrap justify-content-center gap-2 mb-4">
              <StatusBadge value={payment ? "PAYMENT VERIFIED" : "PAYMENT PENDING"} />
              <StatusBadge value={voucherReady ? "ROUTER PROVISIONED" : "PROVISIONING PENDING"} />
              <StatusBadge
                value={
                  delivery?.status === "SENT"
                    ? "EMAIL SENT"
                    : delivery?.status ?? (voucherReady ? "EMAIL QUEUED" : "EMAIL WAITING")
                }
              />
            </div>

            <div className="row g-3 tabular-nums">
              <Detail label="Customer" value={`${customer.firstName} ${customer.lastName}`} />
              <Detail label="Package" value={order.plan.name} />
              <Detail label="Payment reference" value={order.reference} mono />
              <Detail label="Amount paid" value={formatNaira(order.amountKobo)} />
              <Detail label="Data allowance" value={formatBytes(order.plan.dataBytes)} />
              <Detail
                label="Validity"
                value={`${formatPlanDuration(order.plan.durationValue, order.plan.durationUnit)} ${order.plan.activationPolicy === "FIRST_LOGIN" ? "from first paid login" : "from purchase"}`}
              />
              <Detail
                label="Shared bandwidth"
                value={`${order.plan.downloadKbps / 1000} Mbps down / ${order.plan.uploadKbps / 1000} Mbps up`}
              />
              <Detail label="Voucher status" value={lifecycle} />
            </div>

            {voucherReady && order.voucher && password ? (
              <>
                <VoucherCredentials username={order.voucher.username} password={password} />
                <Alert variant="warning">
                  Credentials stay on this authenticated page and are never placed in redirect URLs. All allowed devices share one data allowance and aggregate speed limit.
                </Alert>
                <VoucherSessionActions
                  useNowUrl={useNowUrl}
                  loginUrl={network.loginUrl}
                  continueTrialUrl={network.trialActive ? network.statusUrl : null}
                  trialRemainingSeconds={network.trialRemainingSeconds}
                  brandName={brandName}
                />
              </>
            ) : (
              <div className="mt-4">
                <Alert variant="info">
                  Provisioning status refreshes automatically. Your verified entitlement remains preserved even if the gateway temporarily disconnects.
                </Alert>
              </div>
            )}

            <div className="d-flex flex-wrap justify-content-center gap-2 mt-4 pt-3 border-top">
              <Link href="/account" className="btn btn-outline-secondary">
                Customer dashboard
              </Link>
              {payment && (
                <Link href={`/account/receipts/${order.id}`} className="btn btn-outline-secondary">
                  <Icon name="receipt" size={15} />
                  <span>Payment receipt</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function Detail({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="col-sm-6">
      <div className="p-3 rounded border bg-light h-100">
        <div className="small text-secondary">{label}</div>
        <div className={mono ? "font-monospace small fw-semibold text-break" : "fw-semibold"}>
          {value}
        </div>
      </div>
    </div>
  );
}

function formatPlanDuration(value: number, unit: string) {
  const normalized = unit.toLowerCase().replace(/s$/, "");
  return `${value} ${normalized}${value === 1 ? "" : "s"}`;
}
