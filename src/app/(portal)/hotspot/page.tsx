import Link from "next/link";
import { db } from "@/lib/db";
import { getPublicTenant } from "@/lib/tenancy";
import { parseCaptivePortalParams } from "@/lib/adapters/captive-portal";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { StatusBadge } from "@/components/ui/status-badge";

export const dynamic = "force-dynamic";

export default async function HotspotLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const tenant = await getPublicTenant();
  const [trialSetting, routers] = await Promise.all([
    db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: tenant.id, key: "trial.policy" } } }),
    db.router.findMany({
      where: { tenantId: tenant.id },
      select: { baseUrl: true, hotspotPortalHostname: true, managementIp: true },
    }),
  ]);

  const allowedGatewayHosts = new Set<string>();
  for (const router of routers) {
    if (router.hotspotPortalHostname) allowedGatewayHosts.add(router.hotspotPortalHostname.toLowerCase());
    if (router.managementIp) allowedGatewayHosts.add(router.managementIp.toLowerCase());
    try {
      allowedGatewayHosts.add(new URL(router.baseUrl).hostname.toLowerCase());
    } catch {
      /* invalid legacy base URL is ignored */
    }
  }

  const portalContext = parseCaptivePortalParams(query, { allowedGatewayHosts });
  const loginUrl = portalContext.gatewayLoginUrl;
  const trialValue =
    trialSetting?.value && typeof trialSetting.value === "object" && !Array.isArray(trialSetting.value)
      ? (trialSetting.value as Record<string, unknown>)
      : {};
  const trialEnabled = trialValue.enabled !== false;

  return (
    <main id="main-content" className="auth-shell">
      <div className="container">
        <div className="row justify-content-center">
          <div className="col-md-7 col-lg-5">
            <div className="card auth-card">
              <div className="card-body p-4 p-md-5">
                <div className="d-flex align-items-center justify-content-between mb-3">
                  <span className="brand-mark" aria-hidden="true">
                    <Icon name="wifi" size={18} />
                  </span>
                  <StatusBadge value={loginUrl ? "CONNECTED" : "PENDING"} />
                </div>

                <div className="eyebrow mb-1">
                  {tenant.name} · Captive Portal
                  {portalContext.ssid ? ` · ${portalContext.ssid}` : ""}
                </div>
                <h1 className="h4 fw-bold mb-1">Connect with your voucher</h1>
                <p className="small text-secondary mb-4">
                  Enter the voucher credentials shown in your customer account to sign in to the gateway.
                </p>

                {portalContext.error && (
                  <Alert variant="danger" dismissible>
                    {portalContext.error}
                  </Alert>
                )}

                {loginUrl ? (
                  <form action={loginUrl} method="post" className="d-grid gap-3">
                    <input type="hidden" name="dst" value={portalContext.origUrl ?? ""} />
                    <div>
                      <label className="form-label" htmlFor="username">
                        Voucher username
                      </label>
                      <input
                        className="form-control font-monospace"
                        id="username"
                        name="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        autoComplete="username"
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="voucher-password">
                        Voucher password
                      </label>
                      <PasswordInput
                        id="voucher-password"
                        name="password"
                        className="form-control font-monospace"
                        autoComplete="current-password"
                        required
                      />
                    </div>
                    <button className="btn btn-primary btn-lg mt-1" type="submit">
                      <Icon name="wifi" size={16} />
                      <span>Connect now</span>
                    </button>
                  </form>
                ) : (
                  <Alert variant="warning">
                    Open this page after joining the {tenant.name} Wi-Fi network. Secure native gateway login details were not supplied in this request.
                  </Alert>
                )}

                <hr className="my-4" />

                <div className="d-grid gap-2">
                  {trialEnabled && loginUrl && portalContext.clientMac && (
                    <form action={loginUrl} method="post">
                      <input type="hidden" name="dst" value={portalContext.origUrl ?? ""} />
                      <input type="hidden" name="username" value={`T-${portalContext.clientMac}`} />
                      <button className="btn btn-outline-success w-100" type="submit">
                        <Icon name="clock" size={15} />
                        <span>Start eligible {Number(trialValue.durationMinutes ?? 20)}-minute trial</span>
                      </button>
                    </form>
                  )}
                  <Link href="/account" className="btn btn-outline-primary">
                    <Icon name="ticket" size={15} />
                    <span>Retrieve my voucher</span>
                  </Link>
                  <Link href="/packages" className="btn btn-outline-secondary">
                    <Icon name="tag" size={15} />
                    <span>Browse &amp; buy a package</span>
                  </Link>
                </div>

                {trialEnabled && (
                  <p className="privacy-note mt-4 mb-0">
                    Trials remain inside the captive portal until the gateway confirms eligibility. Device identifiers alone cannot reliably prevent repeats because modern phones randomize MAC addresses.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
