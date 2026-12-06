import Link from "next/link";
import { AppContent, Card, SmallBox } from "@/components/ui/admin-primitives";
import { Icon } from "@/components/ui/icons";
import { StatusPill } from "@/components/status-pill";
import { db } from "@/lib/db";
import { formatBytes, formatNaira } from "@/lib/format";
import { requireAdmin } from "@/lib/auth";

export default async function AdminDashboard() {
  const admin = await requireAdmin();
  const tenantId = admin.tenantId;
  const [
    routers,
    customers,
    activeSubscriptions,
    activeSessions,
    failedVouchers,
    pendingOrders,
    revenue,
    recentOrders,
    usage,
  ] = await Promise.all([
    db.router.count({ where: { tenantId, status: "ONLINE" } }),
    db.customer.count({ where: { tenantId } }),
    db.subscription.count({ where: { tenantId, status: "ACTIVE" } }),
    db.hotspotSession.count({ where: { tenantId, active: true } }),
    db.voucher.count({ where: { tenantId, status: "FAILED" } }),
    db.order.count({
      where: {
        tenantId,
        status: { in: ["PENDING_PAYMENT", "PAID_PENDING_PROVISIONING", "PROVISIONING"] },
      },
    }),
    db.payment.aggregate({ where: { tenantId, status: "SUCCESS" }, _sum: { amountKobo: true } }),
    db.order.findMany({
      where: { tenantId },
      include: { customer: true, plan: true },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    db.subscription.aggregate({ where: { tenantId }, _sum: { usedBytes: true } }),
  ]);

  return (
    <AppContent
      title="Operations overview"
      breadcrumbs={[{ label: "Home", href: "/admin" }, { label: "Overview" }]}
      actions={
        <>
          <Link href="/admin/network" className="btn btn-outline-secondary btn-sm">
            <Icon name="users" size={14} />
            <span>Active sessions</span>
          </Link>
          <Link href="/admin/network-devices/add/mikrotik" className="btn btn-primary btn-sm">
            <Icon name="plus" size={14} />
            <span>Add MikroTik</span>
          </Link>
        </>
      }
    >
      <div className="row g-3 mb-3">
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={String(routers)}
            text="Routers online"
            theme="success"
            icon={<Icon name="router" size={17} />}
            url="/admin/routers"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={String(activeSessions)}
            text="Active sessions"
            theme="info"
            icon={<Icon name="wifi" size={17} />}
            url="/admin/network"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={String(customers)}
            text="Registered customers"
            theme="primary"
            icon={<Icon name="users" size={17} />}
            url="/admin/customers"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={String(activeSubscriptions)}
            text="Active subscriptions"
            theme="warning"
            icon={<Icon name="calendar" size={17} />}
            url="/admin/subscriptions?status=ACTIVE"
          />
        </div>
      </div>

      <div className="row g-3 mb-4">
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={formatNaira(revenue._sum.amountKobo ?? 0)}
            text="Verified revenue"
            theme="success"
            icon={<Icon name="wallet" size={17} />}
            url="/admin/orders?payment=SUCCESS"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={String(pendingOrders)}
            text="Pending orders"
            theme="warning"
            icon={<Icon name="hourglass" size={17} />}
            url="/admin/orders?pending=1"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={String(failedVouchers)}
            text="Failed provisioning"
            theme="danger"
            icon={<Icon name="alert-triangle" size={17} />}
            url="/admin/jobs?status=FAILED"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <SmallBox
            title={formatBytes(usage._sum.usedBytes ?? 0n)}
            text="Accounted data"
            theme="secondary"
            icon={<Icon name="bar-chart" size={17} />}
            url="/admin/subscriptions"
          />
        </div>
      </div>

      <Card
        title="Recent orders"
        theme="primary"
        tools={
          <Link href="/admin/orders" className="btn btn-sm btn-outline-secondary">
            View all orders
          </Link>
        }
      >
        <div className="table-responsive">
          <table className="table align-middle table-hover mb-0">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Customer</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.map((order) => (
                <tr key={order.id}>
                  <td className="font-monospace small">{order.reference}</td>
                  <td className="fw-medium">
                    <Link href={`/admin/customers/${order.customerId}`} className="text-decoration-none">
                      {order.customer.firstName} {order.customer.lastName}
                    </Link>
                  </td>
                  <td>{order.plan.name}</td>
                  <td>
                    <StatusPill value={order.status} />
                  </td>
                  <td className="tabular-nums small text-secondary">
                    {order.createdAt.toLocaleString("en-NG")}
                  </td>
                </tr>
              ))}
              {!recentOrders.length && (
                <tr>
                  <td colSpan={5} className="text-center text-secondary py-4">
                    No orders recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AppContent>
  );
}
