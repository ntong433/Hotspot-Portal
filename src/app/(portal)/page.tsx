import Link from "next/link";
import { db } from "@/lib/db";
import { getPublicTenant } from "@/lib/tenancy";
import { PackagePicker } from "@/components/package-picker";
import { Icon } from "@/components/ui/icons";

export const dynamic = "force-dynamic";

const CATEGORIES = [
  { key: "", label: "All Packages" },
  { key: "HOURLY", label: "Hourly" },
  { key: "DAILY", label: "Daily" },
  { key: "WEEKLY", label: "Weekly" },
  { key: "MONTHLY", label: "Monthly" },
] as const;

export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<{ category?: string }>;
}) {
  const tenant = await getPublicTenant();
  const query = searchParams ? await searchParams : {};
  const selectedCategory = query.category ?? "";

  const plans = await db.plan.findMany({
    where: {
      tenantId: tenant.id,
      active: true,
      isPublished: true,
      ...(selectedCategory && ["HOURLY", "DAILY", "WEEKLY", "MONTHLY", "DATA_ONLY"].includes(selectedCategory)
        ? { category: selectedCategory as "HOURLY" }
        : {}),
    },
    orderBy: [{ isFeatured: "desc" }, { priceKobo: "asc" }],
  });

  const supportPhone = tenant.supportPhone ?? process.env.SUPPORT_PHONE;
  const supportEmail = tenant.supportEmail ?? process.env.SUPPORT_EMAIL ?? "support@example.com";

  return (
    <main id="main-content">
      <section className="portal-hero">
        <div className="container">
          <div className="row align-items-center g-4 g-lg-5">
            <div className="col-lg-7">
              <div className="eyebrow mb-3">{tenant.name} · Community Broadband</div>
              <h1 className="mb-3">
                Reliable internet, fairly shared across every device.
              </h1>
              <p className="portal-hero-lede mb-4">
                Connect your home or mobile device with transparent hourly, daily, and monthly passes. Payments are verified server-side and vouchers activate directly on the gateway.
              </p>
              <div className="d-flex flex-wrap gap-2">
                <Link href="#plans" className="btn btn-primary btn-lg">
                  <span>Browse packages</span>
                  <Icon name="chevron-right" size={16} />
                </Link>
                <Link href="/hotspot" className="btn btn-outline-light btn-lg">
                  <Icon name="wifi" size={16} />
                  <span>Use a voucher</span>
                </Link>
              </div>
            </div>

            <div className="col-lg-5">
              <div className="network-summary-card">
                <div className="d-flex justify-content-between align-items-center">
                  <div className="d-flex align-items-center gap-2 small fw-semibold">
                    <span className="status-indicator-dot" aria-hidden="true" />
                    <span>Self-service portal active</span>
                  </div>
                  <Icon name="sector" size={20} style={{ color: "#7dd3fc" }} />
                </div>

                <div className="network-summary-metric tabular-nums">
                  <div>
                    <div className="fs-4 fw-bold text-white">2.4 + 5 GHz</div>
                    <div className="small" style={{ color: "var(--text-inverse-muted)" }}>
                      Dual-band coverage
                    </div>
                  </div>
                  <div>
                    <div className="fs-4 fw-bold text-white">24/7</div>
                    <div className="small" style={{ color: "var(--text-inverse-muted)" }}>
                      Automated provisioning
                    </div>
                  </div>
                </div>

                <div
                  className="d-flex align-items-start gap-2 small mt-4 pt-3"
                  style={{ borderTop: "1px solid #263f5e", color: "var(--text-inverse-muted)" }}
                >
                  <Icon name="shield-check" size={16} className="mt-1" style={{ color: "#7dd3fc" }} />
                  <span>
                    Verified gateway quotas, fair aggregate speeds, and automatic expiry enforced directly on the router.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section-pad" id="plans">
        <div className="container">
          <div className="row mb-4 align-items-end g-3">
            <div className="col-lg-7">
              <div className="eyebrow mb-1">Internet Packages</div>
              <h2 className="h2 fw-bold mb-1">Choose the right connection for you</h2>
              <p className="text-secondary mb-0">
                Transparent pricing in Nigerian Naira with instant voucher provisioning after payment verification.
              </p>
            </div>
            <div className="col-lg-5">
              <div className="d-flex flex-wrap gap-2 justify-content-lg-end" role="navigation" aria-label="Package category filter">
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat.key;
                  const href = cat.key ? `/?category=${cat.key}#plans` : "/#plans";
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
            </div>
          </div>

          <PackagePicker
            ctaLabel="Choose this package"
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
        </div>
      </section>

      <section className="section-pad bg-white section-divider">
        <div className="container">
          <div className="mb-4">
            <div className="eyebrow mb-1">How it works</div>
            <h2 className="h4 fw-bold mb-0">Online in three straightforward steps</h2>
          </div>
          <div className="row g-4">
            <div className="col-md-4">
              <div className="card h-100">
                <div className="card-body">
                  <span className="jt-kpi-icon jt-kpi-icon--primary mb-3">
                    <Icon name="user-check" size={18} />
                  </span>
                  <h3 className="h6 fw-bold mb-1">1. Select a plan &amp; sign in</h3>
                  <p className="small text-secondary mb-0">
                    Pick an hourly, daily, weekly, or monthly package and sign in or create your subscriber account.
                  </p>
                </div>
              </div>
            </div>
            <div className="col-md-4">
              <div className="card h-100">
                <div className="card-body">
                  <span className="jt-kpi-icon jt-kpi-icon--primary mb-3">
                    <Icon name="credit-card" size={18} />
                  </span>
                  <h3 className="h6 fw-bold mb-1">2. Complete verified payment</h3>
                  <p className="small text-secondary mb-0">
                    Pay securely in Nigerian Naira. Every transaction is independently verified before voucher creation.
                  </p>
                </div>
              </div>
            </div>
            <div className="col-md-4">
              <div className="card h-100">
                <div className="card-body">
                  <span className="jt-kpi-icon jt-kpi-icon--primary mb-3">
                    <Icon name="wifi" size={18} />
                  </span>
                  <h3 className="h6 fw-bold mb-1">3. Connect immediately</h3>
                  <p className="small text-secondary mb-0">
                    Your credentials are provisioned directly to the gateway and delivered to your account.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section-pad section-divider" id="support">
        <div className="container">
          <div className="card">
            <div className="card-body p-4 p-lg-5 d-flex flex-column flex-lg-row justify-content-between align-items-lg-center gap-4">
              <div>
                <div className="eyebrow mb-1">Subscriber Support</div>
                <h2 className="h4 fw-bold mb-1">Need assistance with your connection?</h2>
                <p className="text-secondary mb-0">
                  Contact {tenant.name} support if you need help connecting, checking a payment, or retrieving your voucher.
                </p>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {supportPhone && (
                  <a className="btn btn-primary" href={`tel:${supportPhone}`}>
                    <Icon name="phone" size={16} />
                    <span>Call support</span>
                  </a>
                )}
                <a className="btn btn-outline-secondary" href={`mailto:${supportEmail}`}>
                  <Icon name="mail" size={16} />
                  <span>Email support</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
