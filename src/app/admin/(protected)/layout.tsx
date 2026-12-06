import { requireAdmin } from "@/lib/auth";
import { adminMenu } from "@/lib/admin-menu";
import { logoutAdmin } from "@/actions/auth";
import { AdminShell } from "@/components/admin-shell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <AdminShell
      admin={{
        name: admin.name,
        email: admin.email,
        role: admin.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : admin.tenantRole,
      }}
      tenant={{
        name: admin.tenant.name,
        slug: admin.tenant.slug,
        status: admin.tenant.status,
      }}
      menuItems={adminMenu}
      logoutAction={logoutAdmin}
    >
      {children}
    </AdminShell>
  );
}
