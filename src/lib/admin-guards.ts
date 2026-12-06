const ALLOWED_TENANT_ROLES = new Set([
  "OWNER",
  "ADMINISTRATOR",
  "NETWORK_ENGINEER",
  "BILLING_FINANCE",
  "CUSTOMER_SUPPORT",
  "READ_ONLY",
]);

export function filterVouchersForCustomerSuspension<
  T extends { status: string; revokedAt: Date | null },
>(vouchers: T[]): T[] {
  return vouchers.filter(
    (voucher) =>
      voucher.revokedAt === null &&
      (voucher.status === "ACTIVE" || voucher.status === "PENDING"),
  );
}

export function filterVouchersForCustomerReactivation<
  T extends {
    status: string;
    revokedAt: Date | null;
    subscription?: { expiresAt: Date } | null;
  },
>(vouchers: T[], now = new Date()): T[] {
  return vouchers.filter(
    (voucher) =>
      voucher.status === "SUSPENDED" &&
      voucher.revokedAt === null &&
      (!voucher.subscription || voucher.subscription.expiresAt > now),
  );
}

export function validateAdminCreationAuthorization(input: {
  actorPlatformRole: string | null;
  actorTenantRole: string;
  actorTenantId: string;
  requestedRole: string;
  existingAdmin: {
    id: string;
    platformRole: string | null;
    memberships: Array<{ tenantId: string }>;
  } | null;
}): { ok: true } | { ok: false; error: string } {
  if (!ALLOWED_TENANT_ROLES.has(input.requestedRole)) {
    return { ok: false, error: "Select a valid administrator role." };
  }

  if (
    input.requestedRole === "OWNER" &&
    input.actorPlatformRole !== "SUPER_ADMIN" &&
    input.actorTenantRole !== "OWNER"
  ) {
    return {
      ok: false,
      error: "Only an ISP owner or platform super-administrator may assign the OWNER role.",
    };
  }

  if (input.existingAdmin) {
    const belongsToOtherTenantOrPlatform =
      input.existingAdmin.platformRole !== null ||
      input.existingAdmin.memberships.some((m) => m.tenantId !== input.actorTenantId);

    if (belongsToOtherTenantOrPlatform) {
      return {
        ok: false,
        error: "An administrator account with this email already exists outside your organization and cannot be attached directly.",
      };
    }

    if (input.existingAdmin.memberships.some((m) => m.tenantId === input.actorTenantId)) {
      return {
        ok: false,
        error: "An administrator with this email already belongs to your organization.",
      };
    }
  }

  return { ok: true };
}
