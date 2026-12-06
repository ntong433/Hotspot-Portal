import { notFound } from "next/navigation";
import { Brand } from "@/components/brand";
import { StatusBadge } from "@/components/ui/status-badge";
import { VoucherCredentials } from "@/components/voucher-credentials";
import { Alert } from "@/components/ui/alert";
import { verifyVoucherAccessToken } from "@/lib/voucher-access-token";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";
import { formatBytes } from "@/lib/format";

export default async function VoucherAccessPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  let claims: Awaited<ReturnType<typeof verifyVoucherAccessToken>>;
  try {
    claims = await verifyVoucherAccessToken((await params).token);
  } catch {
    notFound();
  }

  const voucher = await db.voucher.findFirst({
    where: {
      id: claims.voucherId,
      tenantId: claims.tenantId,
      customerId: claims.customerId,
      status: "ACTIVE",
    },
    include: { plan: true, customer: true, tenant: { select: { name: true } } },
  });
  if (!voucher) notFound();

  const password = decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const brandName = voucher.tenant.name ?? "JayTech Internet";

  return (
    <main id="main-content" className="auth-shell">
      <div className="container">
        <div className="row justify-content-center">
          <div className="col-lg-6">
            <div className="card auth-card">
              <div className="card-body p-4 p-md-5">
                <Brand name={brandName} />
                <div className="d-flex align-items-center justify-content-between mt-4 mb-2">
                  <h1 className="h4 fw-bold mb-0">Voucher credentials</h1>
                  <StatusBadge value={voucher.status} />
                </div>
                <p className="small text-secondary mb-4">
                  This time-limited access link expires automatically. Do not forward or share it.
                </p>

                <dl className="row small mb-0 tabular-nums">
                  <dt className="col-5 text-secondary">Customer</dt>
                  <dd className="col-7 fw-semibold">
                    {voucher.customer.firstName} {voucher.customer.lastName}
                  </dd>
                  <dt className="col-5 text-secondary">Package</dt>
                  <dd className="col-7 fw-semibold">{voucher.plan.name}</dd>
                  <dt className="col-5 text-secondary">Data allowance</dt>
                  <dd className="col-7 fw-semibold">{formatBytes(voucher.plan.dataBytes)}</dd>
                </dl>

                <VoucherCredentials username={voucher.username} password={password} />

                <Alert variant="info" className="mb-0">
                  Connect to the {brandName} Wi-Fi network, open the HotSpot login page, and enter the username and password above.
                </Alert>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
