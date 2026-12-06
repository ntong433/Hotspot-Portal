import Link from "next/link";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { db } from "@/lib/db";
import { formatBytes, formatNaira } from "@/lib/format";
import {
  createPlan,
  updatePlan,
  duplicatePlan,
  togglePlanPublish,
  archivePlan,
  seedPilotPlanTemplates,
} from "@/actions/operations";
import { requireAdmin } from "@/lib/auth";
import { ConfirmButton } from "@/components/confirm-button";

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const { edit, success, error } = await searchParams;

  const [plans, sites, editingPlan] = await Promise.all([
    db.plan.findMany({
      where: { tenantId: admin.tenantId },
      include: { site: true, _count: { select: { orders: true, vouchers: true } } },
      orderBy: [{ active: "desc" }, { isPublished: "desc" }, { priceKobo: "asc" }],
    }),
    db.site.findMany({ where: { tenantId: admin.tenantId } }),
    edit ? db.plan.findFirst({ where: { id: edit, tenantId: admin.tenantId } }) : null,
  ]);

  const activePlans = plans.filter((p) => p.active);
  const hourlyPlans = plans.filter((p) => p.active && (p.durationUnit === "HOURS" || p.durationUnit === "MINUTES" || p.category === "HOURLY"));
  const publishedPlans = plans.filter((p) => p.active && p.isPublished);

  return (
    <AppContent
      title="Service Plans & Hourly Internet Packages"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Plans" }]}
    >
      {success && <Alert variant="success" dismissible>{success}</Alert>}
      {error && <Alert variant="danger" dismissible>{error}</Alert>}

      <div className="row g-3 mb-4">
        <div className="col-md-3">
          <InfoBox icon="bi bi-collection" text="Active Packages" title={String(activePlans.length)} theme="primary" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-clock-history" text="Hourly Packages" title={String(hourlyPlans.length)} theme="info" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-globe" text="Published in Portal" title={String(publishedPlans.length)} theme="success" />
        </div>
        <div className="col-md-3">
          <div className="h-100 p-3 bg-light rounded border d-flex flex-column justify-content-center">
            <form action={seedPilotPlanTemplates}>
              <button type="submit" className="btn btn-outline-primary btn-sm w-100">
                <Icon name="sparkles" size={14} />
                <span>Seed WaterWell Pilot Plans</span>
              </button>
            </form>
            <div className="small text-secondary text-center mt-1">1h, 2h, Day Pass, Weekly, Monthly</div>
          </div>
        </div>
      </div>

      <div className="row g-4">
        {/* PLANS TABLE */}
        <div className="col-xl-8">
          <Card title="Internet Service Plans" theme="primary">
            <div className="table-responsive">
              <table className="table align-middle table-hover">
                <thead>
                  <tr>
                    <th>Plan & Category</th>
                    <th>Price</th>
                    <th>Duration & Time Model</th>
                    <th>Data & Speeds</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((plan) => {
                    const durationDisplay =
                      plan.durationValue && plan.durationUnit
                        ? `${plan.durationValue} ${plan.durationUnit.toLowerCase()}`
                        : `${plan.validityDays} days`;

                    return (
                      <tr key={plan.id} className={!plan.active ? "table-secondary text-muted" : ""}>
                        <td>
                          <div className="fw-bold">{plan.name}</div>
                          <div className="d-flex gap-1 mt-1">
                            <span className="badge bg-secondary">{plan.category}</span>
                            {plan.isFeatured && <span className="badge bg-warning text-dark">Featured</span>}
                            {!plan.active && <span className="badge bg-dark">Archived</span>}
                          </div>
                          <div className="small font-monospace text-secondary mt-1">{plan.routerProfileName}</div>
                        </td>
                        <td>
                          <div className="fw-bold">{formatNaira(plan.priceKobo)}</div>
                          <div className="small text-secondary">{plan._count.orders} sales</div>
                        </td>
                        <td>
                          <span className="badge bg-info">{durationDisplay}</span>
                          <div className="small text-secondary mt-1">
                            {plan.timeLimitType === "ACCUMULATED_ONLINE_TIME" ? (
                              <span className="d-inline-flex align-items-center gap-1" title="RouterOS limit-uptime enforced across reconnects">
                                <Icon name="clock" size={13} />
                                <span>Accumulated Time</span>
                              </span>
                            ) : (
                              <span className="d-inline-flex align-items-center gap-1" title="Continuous elapsed window after first login">
                                <Icon name="calendar" size={13} />
                                <span>Elapsed Validity</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div>{formatBytes(plan.dataBytes)}</div>
                          <div className="small text-secondary">
                            {plan.downloadKbps / 1000}M ↓ / {plan.uploadKbps / 1000}M ↑ · {plan.simultaneousDevices} dev
                          </div>
                        </td>
                        <td>
                          <div className="d-flex flex-column gap-1">
                            {plan.isPublished ? (
                              <span className="badge bg-success">Published</span>
                            ) : (
                              <span className="badge bg-secondary">Draft</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="d-flex flex-wrap gap-1">
                            <Link href={`/admin/plans?edit=${plan.id}`} className="btn btn-sm btn-outline-primary" title="Edit Plan" aria-label={`Edit ${plan.name}`}>
                              <Icon name="edit" size={14} />
                            </Link>

                            <form action={togglePlanPublish}>
                              <input type="hidden" name="planId" value={plan.id} />
                              <button
                                type="submit"
                                className={`btn btn-sm ${plan.isPublished ? "btn-outline-secondary" : "btn-outline-success"}`}
                                title={plan.isPublished ? "Unpublish to draft" : "Publish to customer portal"}
                                aria-label={plan.isPublished ? `Unpublish ${plan.name}` : `Publish ${plan.name}`}
                              >
                                <Icon name={plan.isPublished ? "eye-off" : "eye"} size={14} />
                              </button>
                            </form>

                            <form action={duplicatePlan}>
                              <input type="hidden" name="planId" value={plan.id} />
                              <button type="submit" className="btn btn-sm btn-outline-secondary" title="Duplicate Plan" aria-label={`Duplicate ${plan.name}`}>
                                <Icon name="copy" size={14} />
                              </button>
                            </form>

                            {plan.active && (
                              <form action={archivePlan}>
                                <input type="hidden" name="planId" value={plan.id} />
                                <ConfirmButton
                                  className="btn btn-sm btn-outline-danger"
                                  title="Archive Plan"
                                  message={`Archive plan '${plan.name}'? Historical purchases will be preserved.`}
                                >
                                  <Icon name="archive" size={14} label={`Archive ${plan.name}`} />
                                </ConfirmButton>
                              </form>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!plans.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-4">
                        No service plans defined. Click &ldquo;Seed WaterWell Pilot Plans&rdquo; to load initial packages.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* CREATE OR EDIT PLAN FORM */}
        <div className="col-xl-4">
          <Card
            title={editingPlan ? `Edit Package: ${editingPlan.name}` : "Create Internet Plan"}
            theme={editingPlan ? "warning" : "info"}
          >
            <form action={editingPlan ? updatePlan : createPlan} className="d-grid gap-3">
              {editingPlan && <input type="hidden" name="planId" value={editingPlan.id} />}

              <div>
                <label className="form-label small fw-semibold">Plan Name *</label>
                <input
                  className="form-control"
                  name="name"
                  defaultValue={editingPlan?.name ?? ""}
                  required
                  placeholder="e.g. Quick Connect (1 Hour)"
                />
              </div>

              <div>
                <label className="form-label small fw-semibold">Description *</label>
                <textarea
                  className="form-control"
                  name="description"
                  rows={2}
                  defaultValue={editingPlan?.description ?? ""}
                  required
                  placeholder="Customer-facing description of speeds and allowances..."
                />
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Price ₦ *</label>
                  <input
                    className="form-control"
                    type="number"
                    name="priceNaira"
                    min="1"
                    defaultValue={editingPlan ? Math.round(editingPlan.priceKobo / 100) : 250}
                    required
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Category *</label>
                  <select className="form-select" name="category" defaultValue={editingPlan?.category ?? "HOURLY"}>
                    <option value="HOURLY">Hourly Pass</option>
                    <option value="DAILY">Daily Pass</option>
                    <option value="WEEKLY">Weekly Pass</option>
                    <option value="MONTHLY">Monthly Broadband</option>
                    <option value="DATA_ONLY">Data Only</option>
                    <option value="CUSTOM">Custom</option>
                  </select>
                </div>
              </div>

              {/* DURATION & TIME MODEL */}
              <div className="p-3 bg-light rounded border">
                <div className="fw-semibold small text-primary mb-2">Duration & Time Enforcement Model</div>
                <div className="row g-2 mb-2">
                  <div className="col-6">
                    <label className="form-label small">Duration Value *</label>
                    <input
                      className="form-control"
                      type="number"
                      name="durationValue"
                      min="1"
                      defaultValue={editingPlan?.durationValue ?? 1}
                      required
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small">Duration Unit *</label>
                    <select
                      className="form-select"
                      name="durationUnit"
                      defaultValue={editingPlan?.durationUnit ?? "HOURS"}
                    >
                      <option value="MINUTES">Minutes (e.g. 30)</option>
                      <option value="HOURS">Hours (e.g. 1, 2, 6, 12)</option>
                      <option value="DAYS">Days (e.g. 1, 7, 30)</option>
                      <option value="WEEKS">Weeks</option>
                      <option value="MONTHS">Months</option>
                    </select>
                  </div>
                </div>

                <div className="mt-2">
                  <label className="form-label small fw-semibold">Time Enforcement Type</label>
                  <select
                    className="form-select"
                    name="timeLimitType"
                    defaultValue={editingPlan?.timeLimitType ?? "ELAPSED_VALIDITY"}
                  >
                    <option value="ELAPSED_VALIDITY">Elapsed Validity (Continuous time window from login)</option>
                    <option value="ACCUMULATED_ONLINE_TIME">Accumulated Online Time (RouterOS limit-uptime across reconnects)</option>
                  </select>
                  <div className="form-text small">
                    Use Elapsed Validity for calendar passes (1h expires 1h later). Use Accumulated for actual connected time.
                  </div>
                </div>
              </div>

              {/* DATA & SPEEDS */}
              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Data Allowance (GB) *</label>
                  <input
                    className="form-control"
                    type="number"
                    step="0.1"
                    name="dataGb"
                    min="0.1"
                    defaultValue={editingPlan ? Number(editingPlan.dataBytes) / 1024 ** 3 : 2}
                    required
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Max Simultaneous Devices *</label>
                  <input
                    className="form-control"
                    type="number"
                    name="simultaneousDevices"
                    min="1"
                    max="50"
                    defaultValue={editingPlan?.simultaneousDevices ?? 1}
                    required
                  />
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Download Speed (Mbps) *</label>
                  <input
                    className="form-control"
                    type="number"
                    step="0.5"
                    name="downloadMbps"
                    min="0.5"
                    defaultValue={editingPlan ? editingPlan.downloadKbps / 1000 : 5}
                    required
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Upload Speed (Mbps) *</label>
                  <input
                    className="form-control"
                    type="number"
                    step="0.5"
                    name="uploadMbps"
                    min="0.5"
                    defaultValue={editingPlan ? editingPlan.uploadKbps / 1000 : 2}
                    required
                  />
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <div className="form-check mt-2">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      name="isPublished"
                      id="isPublishedCheck"
                      defaultChecked={editingPlan ? editingPlan.isPublished : true}
                    />
                    <label className="form-check-label small" htmlFor="isPublishedCheck">
                      Publish to Portal
                    </label>
                  </div>
                </div>
                <div className="col-6">
                  <div className="form-check mt-2">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      name="isFeatured"
                      id="isFeaturedCheck"
                      defaultChecked={editingPlan?.isFeatured ?? false}
                    />
                    <label className="form-check-label small" htmlFor="isFeaturedCheck">
                      Featured / Popular
                    </label>
                  </div>
                </div>
              </div>

              {sites.length > 0 && (
                <div>
                  <label className="form-label small fw-semibold">Applicable Site (Optional)</label>
                  <select className="form-select" name="siteId" defaultValue={editingPlan?.siteId ?? ""}>
                    <option value="">All Tenant Sites</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="d-flex gap-2 mt-2">
                {editingPlan && (
                  <Link href="/admin/plans" className="btn btn-outline-secondary flex-grow-1">
                    Cancel
                  </Link>
                )}
                <button className="btn btn-primary flex-grow-1" type="submit">
                  {editingPlan ? "Save Plan Changes" : "Create Internet Plan"}
                </button>
              </div>

              <div className="form-text small">
                Creating or updating a plan automatically configures or reconciles the matching RouterOS HotSpot user profile.
              </div>
            </form>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
