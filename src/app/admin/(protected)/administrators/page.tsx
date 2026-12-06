import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { PasswordInput } from "@/components/ui/password-input";
import { SubmitButton } from "@/components/ui/button";
import { db } from "@/lib/db";
import { createAdministrator } from "@/actions/operations";
import { requireAdmin } from "@/lib/auth";

export default async function AdministratorsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const actor = await requireAdmin();
  const [{ error }, memberships] = await Promise.all([
    searchParams,
    db.tenantMembership.findMany({ where: { tenantId: actor.tenantId }, include: { admin: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const canManage = actor.platformRole === "SUPER_ADMIN" || ["OWNER", "ADMINISTRATOR"].includes(actor.tenantRole);

  return <AppContent title="Administrators" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Administrators" }]}>
    {error && <Alert variant="danger" dismissible>{error}</Alert>}
    <div className="row g-4">
      <div className="col-lg-8"><Card title="Tenant role-based access" theme="primary"><div className="table-responsive"><table className="table align-middle mb-0"><thead><tr><th>Name</th><th>Email</th><th>Tenant role</th><th>Status</th><th>Last login</th></tr></thead><tbody>{memberships.map(({ admin, role, active }) => <tr key={admin.id}><td className="fw-medium">{admin.name}</td><td>{admin.email}</td><td><span className="status-badge status-badge--info">{role.replaceAll("_", " ")}</span></td><td><span className={`status-badge ${active && admin.active ? "status-badge--success" : "status-badge--neutral"}`}>{active && admin.active ? "Active" : "Disabled"}</span></td><td className="tabular-nums small text-secondary">{admin.lastLoginAt?.toLocaleString("en-NG") ?? "Never"}</td></tr>)}</tbody></table></div></Card></div>
      {canManage && <div className="col-lg-4"><Card title="Add ISP administrator" theme="info"><form action={createAdministrator} className="d-grid gap-3"><div><label className="form-label" htmlFor="adm-name">Name</label><input id="adm-name" className="form-control" name="name" required /></div><div><label className="form-label" htmlFor="adm-email">Email</label><input id="adm-email" className="form-control" type="email" name="email" required /></div><div><label className="form-label" htmlFor="adm-role">Tenant role</label><select id="adm-role" className="form-select" name="role"><option value="CUSTOMER_SUPPORT">Customer support</option><option value="BILLING_FINANCE">Billing / finance</option><option value="NETWORK_ENGINEER">Network engineer</option><option value="READ_ONLY">Read-only operator</option><option value="ADMINISTRATOR">ISP administrator</option><option value="OWNER">ISP owner</option></select></div><div><label className="form-label" htmlFor="adm-password">Initial password</label><PasswordInput id="adm-password" name="password" minLength={12} required autoComplete="new-password" /></div><SubmitButton className="btn-primary mt-1" pendingLabel="Creating…">Create administrator</SubmitButton></form></Card></div>}
    </div>
  </AppContent>;
}
