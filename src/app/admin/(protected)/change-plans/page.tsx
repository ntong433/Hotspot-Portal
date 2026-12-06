import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";

export default async function ChangePlansPage() {
  const admin = await requireAdmin();
  const plans = await db.routerChangePlan.findMany({ where: { tenantId: admin.tenantId }, include: { router: true, _count: { select: { items: true } } }, orderBy: { createdAt: "desc" } });
  return <AppContent title="Router change plans" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Change plans" }]}><Alert variant="warning">Discovery and planning never change the router. Applying a plan requires an explicit approval, a backup and a documented alternate management path.</Alert><Card title="Configuration history" theme="warning"><div className="table-responsive"><table className="table align-middle mb-0"><thead><tr><th>Plan</th><th>Router</th><th>Risk</th><th>Items</th><th>Status</th><th>Created</th><th /></tr></thead><tbody>{plans.map((plan) => <tr key={plan.id}><td>{plan.title}</td><td>{plan.router.name}</td><td><span className="status-badge status-badge--warning">{plan.riskLevel}</span></td><td className="tabular-nums">{plan._count.items}</td><td><StatusPill value={plan.status} /></td><td className="tabular-nums small text-secondary">{plan.createdAt.toLocaleString("en-NG")}</td><td className="text-end"><Link href={`/admin/change-plans/${plan.id}`} className="btn btn-sm btn-outline-primary">Review</Link></td></tr>)}{!plans.length && <tr><td colSpan={7} className="text-center text-secondary py-4">No change plans. Generate one from a discovered router.</td></tr>}</tbody></table></div></Card></AppContent>;
}
