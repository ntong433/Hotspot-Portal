import { getCustomer } from "@/lib/auth";
import { getPublicTenant } from "@/lib/tenancy";
import { PortalNavClient } from "./portal-nav-client";

export async function PortalNav() {
  const [customer, tenant] = await Promise.all([
    getCustomer().catch(() => null),
    getPublicTenant().catch(() => null),
  ]);

  return (
    <PortalNavClient
      brandName={tenant?.name ?? "JayTech Internet"}
      authenticated={Boolean(customer)}
      customerFirstName={customer?.firstName}
    />
  );
}
