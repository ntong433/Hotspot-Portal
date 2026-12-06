import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCustomer } from "@/lib/auth";
import { formatBytes, formatNaira, formatVoucherValiditySummary } from "@/lib/format";
import { startCheckout } from "@/actions/orders";
import { getPublicTenant } from "@/lib/tenancy";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";

export const dynamic = "force-dynamic";

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ planId: string }>;
}) {
  const { planId } = await params;
  const tenant = await getPublicTenant();
  const [plan, customer, gateway] = await Promise.all([
    db.plan.findFirst({ where: { id: planId, tenantId: tenant.id, active: true } }),
    getCustomer(),
    db.tenantPaymentCredential.findFirst({
      where: { tenantId: tenant.id, active: true },
      orderBy: { updatedAt: "desc" },
      select: { provider: true, mode: true },
    }),
  ]);

  if (!plan) notFound();
  if (customer && customer.tenantId !== tenant.id) notFound();

  const validity = formatVoucherValiditySummary({
    durationValue: plan.durationValue,
    durationUnit: plan.durationUnit,
    activationPolicy: plan.activationPolicy,
  });

  const gatewayLabel = gateway
    ? `${gateway.provider} (${gateway.mode})`
    : "Paystack";

  return (
    <main id="main-content" className="section-pad">
      <div className="container" style={{ maxWidth: 740 }}>
        <Link href="/packages" className="small text-decoration-none d-inline-flex align-items-center gap-1 mb-3">
          <Icon name="arrow-left" size={14} />
          <span>Back to packages</span>
        </Link>

        <div className="card">
          <div className="card-body p-4 p-lg-5">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
              <div>
                <div className="eyebrow mb-1">Order Summary</div>
                <h1 className="h3 fw-bold mb-1">{plan.name}</h1>
              </div>
              <StatusBadge value={gatewayLabel} />
            </div>

            <p className="text-secondary mb-4">{plan.description}</p>

            <div className="row g-3 mb-4 tabular-nums">
              <div className="col-6">
                <div className="p-3 rounded border bg-light h-100">
                  <div className="small text-secondary">Data allowance</div>
                  <div className="fw-bold">{formatBytes(plan.dataBytes)}</div>
                </div>
              </div>
              <div className="col-6">
                <div className="p-3 rounded border bg-light h-100">
                  <div className="small text-secondary">Validity</div>
                  <div className="fw-bold">{validity.durationLabel}</div>
                  {plan.activationPolicy === "FIRST_LOGIN" && (
                    <div className="small text-secondary">Starts on first login</div>
                  )}
                </div>
              </div>
              <div className="col-6">
                <div className="p-3 rounded border bg-light h-100">
                  <div className="small text-secondary">Shared speed</div>
                  <div className="fw-bold">
                    {plan.downloadKbps / 1000} / {plan.uploadKbps / 1000} Mbps
                  </div>
                </div>
              </div>
              <div className="col-6">
                <div className="p-3 rounded border bg-light h-100">
                  <div className="small text-secondary">Simultaneous devices</div>
                  <div className="fw-bold">
                    {plan.simultaneousDevices} {plan.simultaneousDevices === 1 ? "device" : "devices"}
                  </div>
                </div>
              </div>
            </div>

            <div className="d-flex justify-content-between align-items-baseline py-3 border-top border-bottom mb-4">
              <span className="fw-semibold text-secondary">Total due</span>
              <span className="plan-price tabular-nums">{formatNaira(plan.priceKobo)}</span>
            </div>

            {customer ? (
              <form action={startCheckout}>
                <input type="hidden" name="planId" value={plan.id} />
                <SubmitButton
                  variant="primary"
                  size="lg"
                  className="w-100"
                  loadingLabel="Redirecting to payment gateway…"
                >
                  <Icon name="shield-lock" size={16} />
                  <span>Continue to secure payment</span>
                </SubmitButton>
                <p className="small text-secondary text-center mt-3 mb-0">
                  Signed in as <strong>{customer.email}</strong>. Voucher provisioning starts only after independent server-side payment verification.
                </p>
              </form>
            ) : (
              <div>
                <Alert variant="info">
                  Sign in or create an account before checkout so your voucher and receipt are securely bound to your profile.
                </Alert>
                <div className="d-grid gap-2">
                  <Link className="btn btn-primary btn-lg" href={`/login?next=/checkout/${plan.id}`}>
                    Sign in to continue
                  </Link>
                  <Link
                    className="btn btn-outline-secondary"
                    href={`/register?next=${encodeURIComponent(`/checkout/${plan.id}`)}`}
                  >
                    Create a new account
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
