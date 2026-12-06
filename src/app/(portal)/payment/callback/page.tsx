import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCustomer } from "@/lib/auth";
import { enqueueJob, JobType } from "@/lib/jobs";
import { verifyPaymentReference } from "@/lib/fulfillment";
import { Icon } from "@/components/ui/icons";

export const dynamic = "force-dynamic";

export default async function PaymentCallbackPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string; trxref?: string }>;
}) {
  const query = await searchParams;
  const reference = query.reference ?? query.trxref;
  const customer = await getCustomer();
  if (!customer) {
    const callbackPath = `/payment/callback${reference ? `?reference=${encodeURIComponent(reference)}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(callbackPath)}`);
  }

  const order = reference
    ? await db.order.findFirst({ where: { reference, tenantId: customer.tenantId, customerId: customer.id } })
    : null;
  if (order) {
    try {
      await verifyPaymentReference(customer.tenantId, order.reference);
    } catch {
      await enqueueJob({
        tenantId: customer.tenantId,
        type: JobType.VERIFY_PAYMENT,
        payload: { reference: order.reference },
        uniqueKey: `verify:${order.reference}`,
        orderId: order.id,
      });
    }
    redirect(`/payment/success/${order.id}`);
  }

  return (
    <main id="main-content" className="section-pad">
      <div className="container" style={{ maxWidth: 560 }}>
        <div className="card">
          <div className="card-body p-4 p-md-5 text-center">
            <span className="jt-kpi-icon jt-kpi-icon--warning mx-auto mb-3" style={{ width: 44, height: 44 }}>
              <Icon name="alert-triangle" size={22} />
            </span>
            <h1 className="h4 fw-bold mb-2">Payment reference not found</h1>
            <p className="small text-secondary mb-4">
              We could not match that gateway reference to one of your pending orders. No voucher has been issued.
            </p>
            <Link href="/account" className="btn btn-primary">
              View order status
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
