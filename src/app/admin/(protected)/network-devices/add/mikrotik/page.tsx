import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { FormField } from "@/components/ui/primitives";
import { createMikrotikOnboarding } from "@/actions/routers";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ROUTEROS_SECURITY_BASELINE } from "@/lib/router-onboarding/script-generator";

export default async function MikroTikOnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const [{ error }, sites, connectors] = await Promise.all([
    searchParams,
    db.site.findMany({ where: { tenantId: admin.tenantId, active: true }, orderBy: { name: "asc" } }),
    db.siteConnector.findMany({
      where: { tenantId: admin.tenantId, revokedAt: null },
      include: { site: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <AppContent
      title="Add MikroTik gateway"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Network devices", href: "/admin/routers" },
        { label: "Add MikroTik" },
      ]}
      actions={
        <Link className="btn btn-outline-primary btn-sm" href="/admin/network-devices/add/device">
          <Icon name="layers" size={14} />
          <span>Add Switch / AP / CPE instead</span>
        </Link>
      }
    >
      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}
      <Alert variant="info" title="Safe bootstrap only">
        The first script creates scoped service identities and trusted HTTPS access. It does not modify Ethernet,
        bridges, radios, DHCP, WAN, NAT, firewall policy, HotSpot, PPPoE, or existing WinBox access.
      </Alert>

      <form action={createMikrotikOnboarding}>
        <div className="row g-4">
          <div className="col-xl-8">
            <Card title="1. ISP and site" theme="primary">
              <div className="row g-3">
                <div className="col-md-6">
                  <FormField id="mt-tenant" label="ISP tenant">
                    <input id="mt-tenant" className="form-control" value={admin.tenant?.name ?? ""} disabled />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField
                    id="mt-siteId"
                    label="Network site / POP"
                    required
                    error={!sites.length ? "Create an active site before onboarding a router." : undefined}
                  >
                    <select id="mt-siteId" className="form-select" name="siteId" required defaultValue={sites[0]?.id}>
                      {sites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name} ({site.code})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <div className="col-12">
                  <FormField
                    id="mt-connectorId"
                    label="Local site connector"
                    helper="Cloud tenants should select an outbound connector assigned to this site. The Bonny pilot may communicate directly over its wired management LAN."
                  >
                    <select id="mt-connectorId" className="form-select" name="connectorId" defaultValue="">
                      <option value="">Direct from this private/self-hosted server</option>
                      {connectors.map((connector) => (
                        <option key={connector.id} value={connector.id}>
                          {connector.name} — {connector.site.name} ({connector.status})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
              </div>
            </Card>

            <Card title="2. Router identity & hardware role" theme="info">
              <div className="row g-3">
                <div className="col-md-6">
                  <FormField id="mt-routerName" label="Router name" required>
                    <input
                      id="mt-routerName"
                      className="form-control"
                      name="routerName"
                      defaultValue="Water Well 8 — Main Sector"
                      required
                    />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField
                    id="mt-deviceRole"
                    label="Gateway hardware role"
                    required
                    helper="Standalone gateways (RB5009, hEX, CCR) hide wireless radio/sector tabs and skip Wi-Fi polling."
                  >
                    <select
                      id="mt-deviceRole"
                      className="form-select"
                      name="deviceRole"
                      defaultValue="GATEWAY_COMPOSITE"
                    >
                      <option value="GATEWAY_STANDALONE">
                        Standalone MikroTik Gateway (RB5009 / hEX / CCR — Wired only)
                      </option>
                      <option value="GATEWAY_COMPOSITE">
                        Composite Gateway + Sector AP (mANTBox ax 15s / Integrated Radio)
                      </option>
                    </select>
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="mt-model" label="Model" required>
                    <input
                      id="mt-model"
                      className="form-control"
                      name="model"
                      defaultValue="L22UGS-5HaxD2HaxD-15S"
                      required
                    />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField
                    id="mt-routerOsVersion"
                    label="RouterOS version"
                    required
                    helper={`Security baseline currently reviewed: ${ROUTEROS_SECURITY_BASELINE}. Older versions are blocked.`}
                  >
                    <input
                      id="mt-routerOsVersion"
                      className="form-control"
                      name="routerOsVersion"
                      defaultValue="7.20.8"
                      required
                    />
                  </FormField>
                </div>
              </div>
            </Card>

            <Card title="3. Management and service intent" theme="secondary">
              <div className="row g-3">
                <div className="col-md-6">
                  <FormField id="mt-managementAddress" label="Management IP or DNS name" required>
                    <input
                      id="mt-managementAddress"
                      className="form-control font-monospace"
                      name="managementAddress"
                      placeholder="192.168.88.1"
                      required
                    />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField
                    id="mt-authorizedSourceCidr"
                    label="Authorized connector CIDR"
                    required
                    helper="Use the exact Ubuntu/connector address when practical; never use 0.0.0.0/0."
                  >
                    <input
                      id="mt-authorizedSourceCidr"
                      className="form-control font-monospace"
                      name="authorizedSourceCidr"
                      placeholder="192.168.88.2/32"
                      required
                    />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="mt-intendedService" label="Intended service">
                    <select id="mt-intendedService" className="form-select" name="intendedService" defaultValue="HOTSPOT">
                      <option value="HOTSPOT">HotSpot</option>
                      <option value="PPPOE">PPPoE</option>
                      <option value="COMBINED">Combined (HotSpot + PPPoE)</option>
                    </select>
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="mt-managementMethod" label="Management method">
                    <select
                      id="mt-managementMethod"
                      className="form-select"
                      name="managementMethod"
                      defaultValue="HTTPS_REST"
                    >
                      <option value="HTTPS_REST">HTTPS RouterOS REST API</option>
                    </select>
                  </FormField>
                </div>
              </div>
            </Card>

            <Card title="4. Onboarding method" theme="warning">
              <div className="row g-3">
                <div className="col-12">
                  <FormField id="mt-onboardingMethod" label="Method">
                    <select
                      id="mt-onboardingMethod"
                      className="form-select"
                      name="onboardingMethod"
                      defaultValue="ROUTEROS_SCRIPT"
                    >
                      <option value="ROUTEROS_SCRIPT">A — Generate reviewed RouterOS .rsc script</option>
                      <option value="EXISTING_API_CREDENTIALS">B — Use existing secure API credentials</option>
                    </select>
                  </FormField>
                </div>
                <div className="col-12">
                  <div className="border rounded p-3 bg-body-tertiary">
                    <strong className="d-block mb-2">Method B only (Existing API Credentials)</strong>
                    <div className="row g-3">
                      <div className="col-md-6">
                        <FormField id="mt-apiUsername" label="Existing API username">
                          <input id="mt-apiUsername" className="form-control" name="apiUsername" autoComplete="off" />
                        </FormField>
                      </div>
                      <div className="col-md-6">
                        <FormField id="mt-apiPassword" label="Existing API password">
                          <input
                            id="mt-apiPassword"
                            className="form-control"
                            name="apiPassword"
                            type="password"
                            autoComplete="new-password"
                          />
                        </FormField>
                      </div>
                      <div className="col-md-6">
                        <FormField id="mt-provisioningUsername" label="Provisioning username (optional separate account)">
                          <input
                            id="mt-provisioningUsername"
                            className="form-control"
                            name="provisioningUsername"
                            autoComplete="off"
                          />
                        </FormField>
                      </div>
                      <div className="col-md-6">
                        <FormField id="mt-provisioningPassword" label="Provisioning password (optional, 12+ chars)">
                          <input
                            id="mt-provisioningPassword"
                            className="form-control"
                            name="provisioningPassword"
                            type="password"
                            autoComplete="new-password"
                          />
                        </FormField>
                      </div>
                      <div className="col-12">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id="authorizeProvisioningOnboarding"
                            name="authorizeProvisioning"
                            defaultChecked
                          />
                          <label className="form-check-label small" htmlFor="authorizeProvisioningOnboarding">
                            Authorize the supplied existing API account for provisioning if no separate provisioning account is entered
                          </label>
                        </div>
                      </div>
                      <div className="col-md-6">
                        <FormField id="mt-tlsFingerprint" label="Certificate SHA-256 pin (legacy private certificate)">
                          <input id="mt-tlsFingerprint" className="form-control font-monospace" name="tlsFingerprint" />
                        </FormField>
                      </div>
                      <div className="col-12">
                        <FormField id="mt-caPem" label="Trusted CA certificate (PEM preferred)">
                          <textarea
                            id="mt-caPem"
                            className="form-control font-monospace"
                            name="caPem"
                            rows={4}
                            placeholder="-----BEGIN CERTIFICATE-----"
                          />
                        </FormField>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          <div className="col-xl-4">
            <Card title="Preflight contract" theme="success">
              <ol className="ps-3 mb-3 small">
                <li className="mb-2">Firmware and security advisory gate</li>
                <li className="mb-2">Tenant, site and connector authorization</li>
                <li className="mb-2">Readable change preview</li>
                <li className="mb-2">Unique discovery and provisioning credentials</li>
                <li className="mb-2">Trusted HTTPS restricted to the connector</li>
                <li>Recovery instructions and audit trail</li>
              </ol>
              <Alert variant="warning">
                Keep the current wired WinBox session open until HTTPS verification succeeds. Do not repurpose the single
                Ethernet port for Starlink during bootstrap.
              </Alert>
              <SubmitButton className="btn-primary w-100" pendingLabel="Running preflight…" disabled={!sites.length}>
                <Icon name="shield-check" size={15} />
                <span>Run preflight and create draft</span>
              </SubmitButton>
              <Link className="btn btn-outline-secondary w-100 mt-2" href="/admin/routers">
                Cancel
              </Link>
            </Card>
          </div>
        </div>
      </form>
    </AppContent>
  );
}
