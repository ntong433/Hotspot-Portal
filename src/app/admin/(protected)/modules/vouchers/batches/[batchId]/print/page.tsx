import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/ui/print-button";
import { requireTenantPermission } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { formatBytes, formatNaira } from "@/lib/format";

export default async function PrintVoucherBatchPage({
  params,
}: {
  params: Promise<{ batchId: string }>;
}) {
  const admin = await requireTenantPermission("billing.read");
  const { batchId } = await params;

  const batch = await db.voucherBatch.findFirst({
    where: { id: batchId, tenantId: admin.tenantId },
    include: {
      plan: true,
      tenant: true,
      vouchers: {
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!batch) notFound();

  const encryptionKey = coreEnv().CREDENTIAL_ENCRYPTION_KEY;
  const decryptedCards = batch.vouchers.map((v) => {
    let plainPassword = "******";
    try {
      plainPassword = decryptSecret(v.encryptedPassword, encryptionKey);
    } catch {
      plainPassword = "(encrypted)";
    }
    return {
      id: v.id,
      username: v.username,
      password: plainPassword,
      status: v.status,
    };
  });

  const brandName = batch.tenant.name || "JayTech Internet";

  return (
    <div className="p-2 p-md-3">
      {/* NO-PRINT HEADER */}
      <div className="d-print-none mb-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 bg-white p-3 rounded border">
          <div>
            <h1 className="h5 fw-bold mb-1">Voucher Cards: {batch.name}</h1>
            <div className="text-secondary small">
              Batch Code: <code className="fw-bold">{batch.batchCode}</code> ·{" "}
              <span className="tabular-nums">{decryptedCards.length}</span> Cards · Plan: {batch.plan.name}
            </div>
          </div>
          <div className="d-flex gap-2">
            <PrintButton label="Print Cards" className="btn-primary btn-sm" />
            <Link href="/admin/modules/vouchers" className="btn btn-outline-secondary btn-sm">
              Back to Ledger
            </Link>
          </div>
        </div>
      </div>

      {/* PRINT CARDS GRID */}
      <div className="row g-3">
        {decryptedCards.map((card, idx) => (
          <div key={card.id} className="col-md-6 col-lg-4 col-print-6">
            <div
              className="card h-100 p-3 bg-white shadow-none"
              style={{
                border: "1.5px dashed var(--brand-primary)",
                borderRadius: "8px",
                pageBreakInside: "avoid",
              }}
            >
              <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
                <div>
                  <div className="fw-bold text-primary small">{brandName}</div>
                  <div className="text-secondary" style={{ fontSize: "0.72rem" }}>
                    Prepaid Wi-Fi Voucher
                  </div>
                </div>
                <span className="status-badge status-badge--info">{batch.plan.name}</span>
              </div>

              <div className="my-2 p-2 bg-light rounded text-center border">
                <div
                  className="text-secondary text-uppercase fw-semibold"
                  style={{ fontSize: "0.66rem", letterSpacing: "0.08em" }}
                >
                  Voucher Login Code
                </div>
                <div className="fw-bold font-monospace fs-5 text-dark mt-1">{card.username}</div>
                <div className="small text-secondary mt-1">
                  Password: <code className="fw-bold text-dark">{card.password}</code>
                </div>
              </div>

              <div className="row g-1 text-center small my-2 tabular-nums" style={{ fontSize: "0.76rem" }}>
                <div className="col-4">
                  <div className="text-secondary">Validity</div>
                  <div className="fw-semibold">
                    {batch.plan.durationValue} {batch.plan.durationUnit.toLowerCase()}
                  </div>
                </div>
                <div className="col-4">
                  <div className="text-secondary">Quota</div>
                  <div className="fw-semibold">{formatBytes(batch.plan.dataBytes)}</div>
                </div>
                <div className="col-4">
                  <div className="text-secondary">Price</div>
                  <div className="fw-semibold">{formatNaira(batch.plan.priceKobo)}</div>
                </div>
              </div>

              <div className="mt-2 pt-2 border-top text-center text-secondary" style={{ fontSize: "0.7rem" }}>
                Connect to <strong>{brandName}</strong> · Portal opens automatically
                <div className="mt-1 tabular-nums">
                  #{idx + 1} of {decryptedCards.length}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <style>{`
        @media print {
          body { background: white !important; }
          .d-print-none { display: none !important; }
          .col-print-6 { width: 50% !important; float: left !important; }
          .card { page-break-inside: avoid !important; margin-bottom: 1rem !important; }
        }
      `}</style>
    </div>
  );
}
