import Link from "next/link";
import {
  deleteNetworkControllerAction,
  saveNetworkControllerAction,
  syncNetworkControllerNowAction,
  testNetworkControllerAction,
} from "@/actions/controllers";
import { ConfirmButton } from "@/components/confirm-button";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { DataTable, FormField } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function VendorControllersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const admin = await requireTenantPermission("network.read");
  const [{ error, notice }, controllers, sites] = await Promise.all([
    searchParams,
    db.networkController.findMany({
      where: { tenantId: admin.tenantId },
      include: {
        site: true,
        _count: { select: { devices: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.site.findMany({ where: { tenantId: admin.tenantId, active: true }, orderBy: { name: "asc" } }),
  ]);

  const onlineCount = controllers.filter((c) => c.status === "ONLINE").length;
  const syncedDeviceCount = controllers.reduce((sum, c) => sum + c._count.devices, 0);

  return (
    <AppContent
      title="Vendor Controllers"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Network devices", href: "/admin/routers" },
        { label: "Vendor Controllers" },
      ]}
      actions={
        <Link className="btn btn-outline-primary btn-sm" href="/admin/modules/network-topology">
          <Icon name="topology" size={14} />
          <span>View Site Topology</span>
        </Link>
      }
    >
      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert variant="success" dismissible>
          {notice}
        </Alert>
      )}

      <div className="row g-3 mb-4">
        <div className="col-md-4">
          <InfoBox
            icon={<Icon name="cloud-check" size={17} />}
            text="Configured controllers"
            title={String(controllers.length)}
            theme="primary"
          />
        </div>
        <div className="col-md-4">
          <InfoBox
            icon={<Icon name="check-circle" size={17} />}
            text="Controllers online"
            title={String(onlineCount)}
            theme="success"
          />
        </div>
        <div className="col-md-4">
          <InfoBox
            icon={<Icon name="sector" size={17} />}
            text="Synced outdoor APs & devices"
            title={String(syncedDeviceCount)}
            theme="info"
          />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-xl-8">
          <Card title="Connected Omada & Grandstream GWN Controllers" theme="primary">
            <DataTable
              headers={["Controller", "Type & Auth", "Default Site", "Synced Fleet", "Status & Last Sync", "Actions"]}
              empty={controllers.length === 0}
              emptyTitle="No vendor controllers configured"
              emptyDescription="Connect a TP-Link Omada Open API controller (OC200/OC300/Software) or Grandstream GWN.Cloud / GWN Manager to sync outdoor AP fleets automatically."
            >
              {controllers.map((ctrl) => (
                <tr key={ctrl.id}>
                  <td>
                    <div className="fw-semibold">{ctrl.name}</div>
                    <div className="small text-secondary font-monospace">{ctrl.baseUrl}</div>
                    {ctrl.externalOrgId && (
                      <div className="small text-secondary">
                        Org / Controller ID: <span className="font-monospace">{ctrl.externalOrgId}</span>
                      </div>
                    )}
                    {ctrl.lastError && (
                      <div className="small text-danger mt-1">{ctrl.lastError}</div>
                    )}
                  </td>
                  <td className="small">
                    <div className="fw-medium">{ctrl.controllerType.replaceAll("_", " ")}</div>
                    <div className="text-secondary">{ctrl.authMode.replaceAll("_", " ")}</div>
                  </td>
                  <td className="small">{ctrl.site?.name ?? "First tenant site"}</td>
                  <td className="tabular-nums fw-semibold">{ctrl._count.devices}</td>
                  <td>
                    <StatusBadge value={ctrl.status} />
                    <div className="small text-secondary tabular-nums mt-1">
                      {ctrl.lastSyncAt ? ctrl.lastSyncAt.toLocaleString("en-NG") : "Never synced"}
                    </div>
                  </td>
                  <td>
                    <div className="d-flex flex-wrap gap-2">
                      <form action={testNetworkControllerAction}>
                        <input type="hidden" name="controllerId" value={ctrl.id} />
                        <SubmitButton variant="outline-secondary" size="sm" pendingLabel="Testing…">
                          <Icon name="activity" size={13} />
                          <span>Test</span>
                        </SubmitButton>
                      </form>
                      <form action={syncNetworkControllerNowAction}>
                        <input type="hidden" name="controllerId" value={ctrl.id} />
                        <SubmitButton variant="primary" size="sm" pendingLabel="Syncing…">
                          <Icon name="refresh" size={13} />
                          <span>Sync Fleet Now</span>
                        </SubmitButton>
                      </form>
                      <form action={deleteNetworkControllerAction}>
                        <input type="hidden" name="controllerId" value={ctrl.id} />
                        <ConfirmButton
                          title="Remove vendor controller"
                          message={`Remove '${ctrl.name}'? Existing synced NetworkDevice records are preserved, but automatic controller polling will stop.`}
                          confirmLabel="Remove controller"
                          destructive
                          className="btn btn-outline-danger btn-sm"
                        >
                          <Icon name="x-circle" size={13} />
                          <span>Remove</span>
                        </ConfirmButton>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          </Card>
        </div>

        <div className="col-xl-4">
          <Card title="Add Vendor Controller" theme="secondary">
            <p className="small text-secondary">
              API secrets are encrypted at rest with AES-256-GCM and never returned to the browser.
            </p>
            <form action={saveNetworkControllerAction} className="d-grid gap-3">
              <FormField id="ctrl-name" label="Controller display name" required>
                <input
                  id="ctrl-name"
                  className="form-control"
                  name="name"
                  placeholder="e.g. Bonny Omada OC200 or GWN.Cloud"
                  required
                />
              </FormField>
              <FormField id="ctrl-type" label="Controller platform" required>
                <select id="ctrl-type" className="form-select" name="controllerType" defaultValue="OMADA_OPENAPI">
                  <option value="OMADA_OPENAPI">TP-Link Omada Open API (OC200 / OC300 / Software)</option>
                  <option value="GWN_CLOUD">Grandstream GWN.Cloud (API Developer Mode)</option>
                  <option value="GWN_MANAGER">Grandstream GWN Manager (Self-Hosted)</option>
                </select>
              </FormField>
              <FormField id="ctrl-baseUrl" label="Controller Base URL" required helper="Include protocol and port if custom.">
                <input
                  id="ctrl-baseUrl"
                  className="form-control font-monospace"
                  type="url"
                  name="baseUrl"
                  placeholder="https://eu1-omada-cloud.tplinkcloud.com"
                  required
                />
              </FormField>
              <FormField id="ctrl-siteId" label="Default site for synced APs">
                <select id="ctrl-siteId" className="form-select" name="siteId" defaultValue={sites[0]?.id ?? ""}>
                  <option value="">Default to first active site</option>
                  {sites.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name} ({site.code})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField
                id="ctrl-externalOrgId"
                label="Omada Controller ID / GWN Network ID"
                helper="Required for Omada Open API (omadacId); optional networkId filter for Grandstream GWN."
              >
                <input
                  id="ctrl-externalOrgId"
                  className="form-control font-monospace"
                  name="externalOrgId"
                  placeholder="e.g. omadac_xxxxxxxx"
                />
              </FormField>
              <FormField id="ctrl-authMode" label="Authentication mode" required>
                <select id="ctrl-authMode" className="form-select" name="authMode" defaultValue="API_KEY">
                  <option value="API_KEY">Omada API Key (Bearer AK-...)</option>
                  <option value="OAUTH_CLIENT_CREDENTIALS">Omada OAuth2 Client Credentials (auto-refresh)</option>
                  <option value="APP_ID_SECRET">Grandstream GWN App ID + Secret Key</option>
                </select>
              </FormField>

              <div className="border rounded p-3 bg-body-tertiary d-grid gap-2">
                <strong className="small">Credentials (fill fields matching selected auth mode)</strong>
                <FormField id="ctrl-apiKey" label="Omada API Key">
                  <PasswordInput id="ctrl-apiKey" name="apiKey" placeholder="AK-..." autoComplete="new-password" />
                </FormField>
                <FormField id="ctrl-clientId" label="Omada OAuth Client ID">
                  <input id="ctrl-clientId" className="form-control font-monospace" name="clientId" autoComplete="off" />
                </FormField>
                <FormField id="ctrl-clientSecret" label="Omada OAuth Client Secret">
                  <PasswordInput id="ctrl-clientSecret" name="clientSecret" autoComplete="new-password" />
                </FormField>
                <FormField id="ctrl-appId" label="Grandstream GWN App ID">
                  <input id="ctrl-appId" className="form-control font-monospace" name="appId" autoComplete="off" />
                </FormField>
                <FormField id="ctrl-secretKey" label="Grandstream GWN Secret Key">
                  <PasswordInput id="ctrl-secretKey" name="secretKey" autoComplete="new-password" />
                </FormField>
              </div>

              <SubmitButton variant="primary" pendingLabel="Saving controller…">
                <Icon name="save" size={14} />
                <span>Save Vendor Controller</span>
              </SubmitButton>
            </form>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
