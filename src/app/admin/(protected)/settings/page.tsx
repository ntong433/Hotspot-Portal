import Link from "next/link";
import { updateTrialPolicy } from "@/actions/operations";
import { StatusPill } from "@/components/status-pill";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const admin = await requireAdmin();
  const [{ error }, settings] = await Promise.all([
    searchParams,
    db.systemSetting.findMany({ where: { tenantId: admin.tenantId }, orderBy: { key: "asc" } }),
  ]);
  const trial = settings.find((item) => item.key === "trial.policy")?.value;
  const policy = trial && typeof trial === "object" && !Array.isArray(trial) ? (trial as Record<string, unknown>) : {};

  return (
    <AppContent
      title="System settings"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Settings" }]}
      actions={
        <>
          <Link className="btn btn-outline-success btn-sm" href="/admin/settings/integrations/payment-gateways/paystack">
            <Icon name="credit-card" size={14} />
            <span>Paystack gateway</span>
          </Link>
          <Link className="btn btn-outline-primary btn-sm" href="/admin/settings/integrations/email-delivery">
            <Icon name="mail" size={14} />
            <span>Email delivery</span>
          </Link>
        </>
      }
    >
      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}
      <Alert variant="info">
        Tenant secrets are encrypted server-side with AES-256-GCM and never returned after saving. All configuration
        changes are recorded in the audit trail.
      </Alert>

      <div className="row g-4">
        <div className="col-lg-5">
          <Card title="Free trial policy" theme="info">
            <form action={updateTrialPolicy} className="d-grid gap-3">
              <div className="form-check form-switch">
                <input
                  className="form-check-input"
                  type="checkbox"
                  role="switch"
                  name="enabled"
                  id="trial-enabled"
                  defaultChecked={policy.enabled !== false}
                />
                <label className="form-check-label" htmlFor="trial-enabled">
                  Enable native HotSpot trial
                </label>
              </div>
              <div>
                <label className="form-label" htmlFor="trial-duration">
                  Duration (minutes)
                </label>
                <input
                  id="trial-duration"
                  className="form-control"
                  type="number"
                  name="durationMinutes"
                  min="1"
                  max="1440"
                  defaultValue={Number(policy.durationMinutes ?? 20)}
                  required
                />
              </div>
              <div>
                <label className="form-label" htmlFor="trial-repeat">
                  Repeat eligibility window (days)
                </label>
                <input
                  id="trial-repeat"
                  className="form-control"
                  type="number"
                  name="repeatAfterDays"
                  min="1"
                  max="365"
                  defaultValue={Number(policy.repeatAfterDays ?? 30)}
                  required
                />
              </div>
              <Alert variant="warning">
                RouterOS identifies native trial eligibility by device MAC. Private/randomized MAC addresses can permit
                a repeat trial and must not be treated as verified customer identity.
              </Alert>
              <SubmitButton className="btn-primary" pendingLabel="Saving…">
                Save trial policy
              </SubmitButton>
              <div className="form-text">
                Generate and approve a new router change plan to apply this policy on RouterOS.
              </div>
            </form>
          </Card>

          <Card title="Integration adapters" theme="primary">
            <ul className="list-group list-group-flush small">
              <li className="list-group-item px-0 d-flex justify-content-between align-items-center">
                <div>
                  <div className="fw-semibold">Paystack Checkout &amp; Webhooks</div>
                  <div className="text-secondary">NGN payments &amp; HMAC-verified callbacks</div>
                </div>
                <Link href="/admin/settings/integrations/payment-gateways/paystack" className="btn btn-sm btn-outline-primary">
                  Configure
                </Link>
              </li>
              <li className="list-group-item px-0 d-flex justify-content-between align-items-center">
                <div>
                  <div className="fw-semibold">SMTP Email Delivery</div>
                  <div className="text-secondary">Transactional receipts &amp; voucher notices</div>
                </div>
                <Link href="/admin/settings/integrations/email-delivery" className="btn btn-sm btn-outline-primary">
                  Configure
                </Link>
              </li>
              <li className="list-group-item px-0 d-flex justify-content-between align-items-center">
                <div>
                  <div className="fw-semibold">WhatsApp Cloud API / SMS</div>
                  <div className="text-secondary">Additional customer alert channels</div>
                </div>
                <StatusPill value="PLANNED" />
              </li>
              <li className="list-group-item px-0 d-flex justify-content-between align-items-center">
                <div>
                  <div className="fw-semibold">FreeRADIUS / CoA Adapter</div>
                  <div className="text-secondary">External AAA &amp; multi-vendor NAS accounting</div>
                </div>
                <StatusPill value="FOUNDATION" />
              </li>
            </ul>
          </Card>
        </div>

        <div className="col-lg-7">
          <Card title="Effective application settings" theme="secondary">
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Value</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {settings.map((setting) => (
                    <tr key={setting.key}>
                      <td className="font-monospace small">{setting.key}</td>
                      <td>
                        <pre className="small text-wrap mb-0">
                          {setting.secret ? "••••••••" : JSON.stringify(setting.value, null, 2)}
                        </pre>
                      </td>
                      <td className="tabular-nums small text-secondary">
                        {setting.updatedAt.toLocaleString("en-NG")}
                      </td>
                    </tr>
                  ))}
                  {!settings.length && (
                    <tr>
                      <td colSpan={3} className="text-center text-secondary py-4">
                        No tenant settings stored yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
