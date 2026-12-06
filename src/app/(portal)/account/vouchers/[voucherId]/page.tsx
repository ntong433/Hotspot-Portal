import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/lib/auth";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { decryptSecret } from "@/lib/crypto";
import { StatusBadge } from "@/components/ui/status-badge";
import { VoucherCredentials } from "@/components/voucher-credentials";
import { VoucherSessionActions } from "@/components/voucher-session-actions";
import { customerHotspotState, trialSwitchUrl, voucherLifecycle } from "@/lib/customer-hotspot";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";

export const dynamic = "force-dynamic";

export default async function VoucherPage({
  params,
}: {
  params: Promise<{ voucherId: string }>;
}) {
  const customer = await requireCustomer();
  const { voucherId } = await params;
  const [voucher, network, tenant] = await Promise.all([
    db.voucher.findFirst({
      where: { id: voucherId, tenantId: customer.tenantId, customerId: customer.id },
      include: {
        plan: true,
        subscription: { include: { hotspotSessions: { where: { active: true } } } },
      },
    }),
    customerHotspotState(customer),
    db.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true } }),
  ]);

  if (!voucher) notFound();
  const brandName = tenant?.name ?? "JayTech Internet";
  const ready = voucher.status === "ACTIVE" && voucher.provisionedAt;
  const password = ready
    ? decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY)
    : null;
  const lifecycle = voucherLifecycle({
    voucherStatus: voucher.status,
    provisionedAt: voucher.provisionedAt,
    activatedAt: voucher.activatedAt,
    subscriptionStatus: voucher.subscription?.status,
    usedBytes: voucher.subscription?.usedBytes,
    quotaBytes: voucher.subscription?.quotaBytes,
    paidSessionActive: Boolean(voucher.subscription?.hotspotSessions.length),
  });

  return (
    <main id="main-content" className="section-pad">
      <div className="container" style={{ maxWidth: 740 }}>
        <Link href="/account" className="small text-decoration-none d-inline-flex align-items-center gap-1 mb-3">
          <Icon name="arrow-left" size={14} />
          <span>Back to account</span>
        </Link>

        <div className="card">
          <div className="card-body p-4 p-lg-5">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
              <div>
                <div className="eyebrow mb-1">HotSpot Voucher</div>
                <h1 className="h3 fw-bold mb-0">{voucher.plan.name}</h1>
              </div>
              <StatusBadge value={lifecycle} />
            </div>

            {ready && password ? (
              <>
                <p className="text-secondary">
                  The gateway has confirmed this account. Copy your credentials below, then open the {brandName} login page to connect.
                </p>
                <VoucherCredentials username={voucher.username} password={password} />
                <Alert variant="warning">
                  Keep these credentials private. All authorized devices share one data allowance and aggregate speed limit.
                </Alert>
                <VoucherSessionActions
                  useNowUrl={trialSwitchUrl(network.logoutUrl, network.loginUrl, network.trialActive)}
                  loginUrl={network.loginUrl}
                  continueTrialUrl={network.trialActive ? network.statusUrl : null}
                  trialRemainingSeconds={network.trialRemainingSeconds}
                  brandName={brandName}
                />
              </>
            ) : (
              <div className="my-4">
                <Alert variant="info">
                  Your order is pending gateway provisioning. Credentials appear here automatically once the router confirms account creation—you do not need to pay again.
                </Alert>
              </div>
            )}

            {voucher.lastError && (
              <details className="small text-secondary mt-3">
                <summary>Provisioning detail</summary>
                <p className="mt-2 mb-0 font-monospace">{voucher.lastError}</p>
              </details>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
