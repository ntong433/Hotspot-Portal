import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { VoucherCredentials } from "@/components/voucher-credentials";
import { VoucherRouterSync } from "@/components/voucher-router-sync";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { formatBytes, formatNaira } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminVoucherCredentialsPage({
  params,
  searchParams,
}: {
  params: Promise<{ voucherId: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const { voucherId } = await params;
  const { success, error } = await searchParams;
  const voucher = await db.voucher.findFirst({
    where: { id: voucherId, tenantId: admin.tenantId },
    include: { customer: true, plan: true, router: true },
  });

  if (!voucher) notFound();

  let password: string;
  try {
    password = decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  } catch {
    password = "Password unavailable: credential decryption failed";
  }

  return (
    <AppContent
      title="Voucher Credentials"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Vouchers", href: "/admin/modules/vouchers" },
        { label: voucher.username },
      ]}
    >
      <VoucherRouterSync />
      {success && <Alert variant="success" dismissible>{success}</Alert>}
      {error && <Alert variant="warning" dismissible>{error}</Alert>}

      <div className="row justify-content-center">
        <div className="col-xl-7">
          <Card title="HotSpot Login Credentials" theme="primary">
            <div className="d-flex justify-content-between align-items-start gap-3">
              <div>
                <div className="text-secondary small">Customer</div>
                <div className="fw-semibold">{voucher.customer.firstName} {voucher.customer.lastName}</div>
              </div>
              <StatusPill value={voucher.status} />
            </div>

            <VoucherCredentials username={voucher.username} password={password} initiallyRevealed />

            <dl className="row mb-4">
              <dt className="col-sm-4">Package</dt>
              <dd className="col-sm-8">{voucher.plan.name}</dd>
              <dt className="col-sm-4">Allowance</dt>
              <dd className="col-sm-8">{formatBytes(voucher.plan.dataBytes)}</dd>
              <dt className="col-sm-4">Price</dt>
              <dd className="col-sm-8">{formatNaira(voucher.plan.priceKobo)}</dd>
              <dt className="col-sm-4">Router</dt>
              <dd className="col-sm-8">{voucher.router.name}</dd>
            </dl>

            {voucher.status !== "ACTIVE" && (
              <div className="alert alert-warning">
                These credentials have been generated, but network access is not active until RouterOS provisioning succeeds.
              </div>
            )}
            <div className="alert alert-info">
              Keep these credentials private. Use the Reveal and Copy controls when handing them to the customer.
            </div>
            <Link href="/admin/modules/vouchers" className="btn btn-outline-secondary">
              Back to Voucher Ledger
            </Link>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
