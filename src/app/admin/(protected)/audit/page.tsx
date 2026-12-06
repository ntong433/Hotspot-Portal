import { AppContent, Card } from "@/components/ui/admin-primitives";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export default async function AuditPage() {
  const admin = await requireAdmin();
  const logs = await db.auditLog.findMany({ where: { tenantId: admin.tenantId }, include: { admin: true }, orderBy: { createdAt: "desc" }, take: 250 });
  return <AppContent title="Audit log" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Audit log" }]}><Card title="Security and change history" theme="secondary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Resource</th><th>Details</th></tr></thead><tbody>{logs.map((log) => <tr key={log.id}><td>{log.createdAt.toLocaleString("en-NG")}</td><td>{log.admin?.name ?? log.actorType}</td><td>{log.action.replaceAll("_", " ")}</td><td>{log.resourceType}<div className="small font-monospace text-secondary">{log.resourceId}</div></td><td><pre className="small text-wrap mb-0">{log.metadata ? JSON.stringify(log.metadata) : "—"}</pre></td></tr>)}{!logs.length && <tr><td colSpan={5} className="text-center text-secondary">No audit entries.</td></tr>}</tbody></table></div></Card></AppContent>;
}
