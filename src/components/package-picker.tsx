import Link from "next/link";
import { formatBytes, formatNaira } from "@/lib/format";
import { Icon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status-badge";

export type PackagePickerPlan = {
  id: string;
  name: string;
  description: string;
  priceKobo: number;
  dataBytes: number;
  downloadKbps: number;
  uploadKbps: number;
  simultaneousDevices: number;
  durationLabel: string;
  category: string;
  isFeatured: boolean;
  timeLimitLabel: string;
  trialMinutes: number;
};

export function PackagePicker({
  plans,
  ctaLabel = "Select package",
}: {
  plans: PackagePickerPlan[];
  ctaLabel?: string;
}) {
  if (!plans.length) {
    return (
      <div className="card">
        <div className="card-body">
          <EmptyState
            icon="tag"
            title="No packages available in this category"
            description="Select another duration filter or check back shortly once network packages are published."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="row g-4">
      {plans.map((plan) => (
        <div className="col-md-6 col-lg-4" key={plan.id}>
          <article className={`plan-card ${plan.isFeatured ? "plan-card--featured" : ""}`}>
            <div className="p-4 d-flex flex-column h-100">
              <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
                <span className="small text-uppercase fw-semibold text-secondary" style={{ letterSpacing: "0.06em" }}>
                  {plan.category.replaceAll("_", " ")} · {plan.durationLabel}
                </span>
                {plan.isFeatured && <StatusBadge value="ACTIVE" />}
              </div>

              <h3 className="h5 fw-bold mb-1">{plan.name}</h3>
              <p className="small text-secondary mb-3">{plan.description}</p>

              <div className="plan-price tabular-nums">{formatNaira(plan.priceKobo)}</div>
              <div className="small text-secondary mt-1">
                {plan.durationLabel} · {plan.timeLimitLabel}
              </div>

              <ul className="plan-spec-list">
                <li className="tabular-nums">
                  <Icon name="check-circle" size={15} className="text-success" />
                  <span>
                    <strong className="text-body">{formatBytes(plan.dataBytes)}</strong> data allowance
                  </span>
                </li>
                <li className="tabular-nums">
                  <Icon name="speedometer" size={15} className="text-primary" />
                  <span>
                    Up to <strong className="text-body">{plan.downloadKbps / 1000} / {plan.uploadKbps / 1000} Mbps</strong> shared
                  </span>
                </li>
                <li className="tabular-nums">
                  <Icon name="users" size={15} className="text-primary" />
                  <span>
                    <strong className="text-body">{plan.simultaneousDevices}</strong>{" "}
                    {plan.simultaneousDevices === 1 ? "device" : "simultaneous devices"}
                  </span>
                </li>
                {plan.trialMinutes > 0 && (
                  <li className="tabular-nums">
                    <Icon name="gift" size={15} className="text-info" />
                    <span>{plan.trialMinutes}-minute free trial eligible</span>
                  </li>
                )}
              </ul>

              <Link
                href={`/checkout/${plan.id}`}
                className={`btn w-100 mt-auto ${plan.isFeatured ? "btn-primary" : "btn-outline-primary"}`}
              >
                <span>{ctaLabel}</span>
                <Icon name="chevron-right" size={15} />
              </Link>
            </div>
          </article>
        </div>
      ))}
    </div>
  );
}
