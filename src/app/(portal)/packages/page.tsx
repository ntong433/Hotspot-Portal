import Link from "next/link";
import { db } from "@/lib/db";
import { getPublicTenant } from "@/lib/tenancy";
import { PackagePicker } from "@/components/package-picker";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";

export const dynamic = "force-dynamic";

const CATEGORIES = [
  { key: "", label: "All Packages" },
  { key: "HOURLY", label: "Hourly Passes" },
  { key: "DAILY", label: "Daily Passes" },
  { key: "WEEKLY", label: "Weekly" },
  { key: "MONTHLY", label: "Monthly" },
] as const;

export default async function PackagesPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; error?: string; category?: string }>;
}) {
  const [tenant, query] = await Promise.all([getPublicTenant(), searchParams]);
  const selectedCategory = query.category ?? "";

  const plans = await db.plan.findMany({
    where: {
      tenantId: tenant.id,
      serviceType: "HOTSPOT",
      active: true,
      isPublished: true,
      ...(selectedCategory && ["HOURLY", "DAILY", "WEEKLY", "MONTHLY", "DATA_ONLY"].includes(selectedCategory)
        ? { category: selectedCategory as "HOURLY" }
        : {}),
    },
    orderBy: [{ isFeatured: "desc" }, { priceKobo: "asc" }],
  });

  return (
    <main id="main-content" className="section-pad" data-portal-ready="true">
      <div className="container" style={{ maxWidth: 1080 }}>
        <div className="mb-4">
          <div className="eyebrow mb-1">
            {query.source === "trial" ? "Free trial connected" : `${tenant.name} Packages`}
          </div>
          <h1 className="h2 fw-bold mb-2">Choose your internet package</h1>
          <p className="text-secondary mb-0">
            Select a pass to proceed to verified payment. Your HotSpot voucher is provisioned automatically once payment clears.
          </p>
        </div>

        {query.error && (
          <Alert variant="warning" dismissible>
            {query.error}
          </Alert>
        )}

        <div className="d-flex flex-wrap gap-2 mb-4" role="navigation" aria-label="Filter packages by category">
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.key;
            const href = cat.key ? `/packages?category=${cat.key}` : "/packages";
            return (
              <Link
                key={cat.key || "all"}
                href={href}
                className={`btn btn-sm ${active ? "btn-primary" : "btn-outline-secondary"}`}
                aria-current={active ? "page" : undefined}
              >
                {cat.label}
              </Link>
            );
          })}
        </div>

        <PackagePicker
          ctaLabel="Buy now"
          plans={plans.map((plan) => ({
            id: plan.id,
            name: plan.name,
            description: plan.description,
            priceKobo: plan.priceKobo,
            dataBytes: Number(plan.dataBytes),
            downloadKbps: plan.downloadKbps,
            uploadKbps: plan.uploadKbps,
            simultaneousDevices: plan.simultaneousDevices,
            durationLabel:
              plan.durationValue && plan.durationUnit
                ? `${plan.durationValue} ${plan.durationValue === 1 ? plan.durationUnit.toLowerCase().replace(/s$/, "") : plan.durationUnit.toLowerCase()}`
                : `${plan.validityDays} ${plan.validityDays === 1 ? "day" : "days"}`,
            category: plan.category,
            isFeatured: plan.isFeatured,
            timeLimitLabel:
              plan.timeLimitType === "ACCUMULATED_ONLINE_TIME"
                ? "Accumulated online time"
                : "Continuous validity",
            trialMinutes: plan.trialMinutes,
          }))}
        />

        <div className="mt-4 pt-3 border-top d-flex flex-wrap justify-content-between align-items-center gap-2">
          <span className="small text-secondary">Already purchased a pass?</span>
          <Link href="/account" className="btn btn-outline-secondary btn-sm">
            <Icon name="user" size={14} />
            <span>Open my account</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
