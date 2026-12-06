import Link from "next/link";
import { PortalNav } from "@/components/portal-nav";
import { getPublicTenant } from "@/lib/tenancy";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const tenant = await getPublicTenant().catch(() => null);
  const brandName = tenant?.name ?? "JayTech Internet";

  return (
    <div className="d-flex flex-column min-vh-100">
      <PortalNav />
      <div className="flex-grow-1">{children}</div>
      <footer className="portal-footer d-print-none">
        <div className="container d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3">
          <div>
            <strong className="text-body">{brandName}</strong>
            <span className="ms-2">© {new Date().getFullYear()} · All rights reserved.</span>
          </div>
          <div className="d-flex flex-wrap align-items-center gap-3">
            <Link href="/packages" className="text-secondary text-decoration-none">Packages</Link>
            <Link href="/hotspot" className="text-secondary text-decoration-none">HotSpot Login</Link>
            <Link href="/account" className="text-secondary text-decoration-none">My Account</Link>
            <span className="text-muted">Privacy &amp; retention policy applies.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
