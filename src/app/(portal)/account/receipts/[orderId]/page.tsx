import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatNaira } from "@/lib/format";
import { Brand } from "@/components/brand";
import { Icon } from "@/components/ui/icons";
import { PrintButton } from "@/components/ui/print-button";
import { StatusBadge } from "@/components/ui/status-badge";

export const dynamic = "force-dynamic";

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const customer = await requireCustomer();
  const { orderId } = await params;
  const [order, tenant] = await Promise.all([
    db.order.findFirst({
      where: {
        id: orderId,
        tenantId: customer.tenantId,
        customerId: customer.id,
        payments: { some: { status: "SUCCESS" } },
      },
      include: { plan: true, payments: { where: { status: "SUCCESS" }, take: 1 } },
    }),
    db.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true, supportEmail: true, supportPhone: true } }),
  ]);

  if (!order) notFound();
  const payment = order.payments[0];
  const brandName = tenant?.name ?? "JayTech Internet";

  return (
    <main id="main-content" className="section-pad">
      <div className="container" style={{ maxWidth: 720 }}>
        <div className="d-flex justify-content-between align-items-center mb-3 d-print-none">
          <Link href="/account" className="small text-decoration-none d-inline-flex align-items-center gap-1">
            <Icon name="arrow-left" size={14} />
            <span>Back to account</span>
          </Link>
          <PrintButton label="Print receipt" />
        </div>

        <div className="card">
          <div className="card-body p-4 p-md-5">
            <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-start gap-3 pb-4 mb-4 border-bottom">
              <div>
                <Brand name={brandName} />
                {tenant?.supportEmail && (
                  <div className="small text-secondary mt-2">{tenant.supportEmail}</div>
                )}
              </div>
              <div className="text-sm-end">
                <div className="eyebrow">Payment Receipt</div>
                <div className="font-monospace small fw-semibold mt-1">{order.reference}</div>
                <div className="mt-2">
                  <StatusBadge value="VERIFIED" />
                </div>
              </div>
            </div>

            <dl className="row mb-0 tabular-nums">
              <dt className="col-sm-5 text-secondary fw-medium py-2 border-bottom">Subscriber</dt>
              <dd className="col-sm-7 fw-semibold py-2 mb-0 border-bottom">
                {customer.firstName} {customer.lastName}
              </dd>

              <dt className="col-sm-5 text-secondary fw-medium py-2 border-bottom">Package</dt>
              <dd className="col-sm-7 fw-semibold py-2 mb-0 border-bottom">{order.plan.name}</dd>

              <dt className="col-sm-5 text-secondary fw-medium py-2 border-bottom">Amount paid</dt>
              <dd className="col-sm-7 fw-bold py-2 mb-0 border-bottom">{formatNaira(order.amountKobo)}</dd>

              <dt className="col-sm-5 text-secondary fw-medium py-2 border-bottom">Payment status</dt>
              <dd className="col-sm-7 py-2 mb-0 border-bottom">Verified successful</dd>

              <dt className="col-sm-5 text-secondary fw-medium py-2 border-bottom">Channel</dt>
              <dd className="col-sm-7 py-2 mb-0 border-bottom">{payment?.channel ?? payment?.provider ?? "Paystack"}</dd>

              <dt className="col-sm-5 text-secondary fw-medium py-2">Paid at</dt>
              <dd className="col-sm-7 py-2 mb-0">
                {payment?.paidAt?.toLocaleString("en-NG") ?? "—"}
              </dd>
            </dl>

            <p className="privacy-note mt-4 pt-3 border-top mb-0">
              This receipt confirms a verified gateway payment. Internet access credentials are issued separately only after router provisioning succeeds.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
