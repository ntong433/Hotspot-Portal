import Link from "next/link";
import { createMultiRoleDeviceAction } from "@/actions/network-onboarding";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { FormField } from "@/components/ui/primitives";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function AddMultiRoleDevicePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; role?: string }>;
}) {
  const admin = await requireTenantPermission("network.manage");
  const [{ error, role }, sites, devices, controllers, customers] = await Promise.all([
    searchParams,
    db.site.findMany({ where: { tenantId: admin.tenantId, active: true }, orderBy: { name: "asc" } }),
    db.networkDevice.findMany({
      where: {
        tenantId: admin.tenantId,
        deviceRole: { in: ["GATEWAY_STANDALONE", "GATEWAY_COMPOSITE", "SWITCH", "ACCESS_POINT"] },
      },
      include: { site: true },
      orderBy: { name: "asc" },
    }),
    db.networkController.findMany({
      where: { tenantId: admin.tenantId },
      orderBy: { name: "asc" },
    }),
    db.customer.findMany({
      where: { tenantId: admin.tenantId, status: "ACTIVE" },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 200,
    }),
  ]);

  const initialRole =
    role === "SWITCH" || role === "ACCESS_POINT" || role === "CPE_BRIDGE" || role === "CPE_PPPOE"
      ? role
      : "ACCESS_POINT";

  return (
    <AppContent
      title="Add Switch, Outdoor AP, or Wireless CPE"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Network devices", href: "/admin/routers" },
        { label: "Add Switch / AP / CPE" },
      ]}
      actions={
        <Link className="btn btn-outline-primary btn-sm" href="/admin/network-devices/add/mikrotik">
          <Icon name="router" size={14} />
          <span>Add MikroTik Gateway</span>
        </Link>
      }
    >
      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}
      <Alert variant="info" title="Multi-vendor infrastructure & CPE inventory">
        Onboard L2/PoE switches, outdoor APs (Grandstream GWN, TP-Link Omada, Ubiquiti), and customer CPEs (TP-Link
        CPE210, LiteBeam, SXT) with parent topology links and optional AES-256-GCM encrypted SNMPv2c/v3 credentials.
      </Alert>

      <form action={createMultiRoleDeviceAction}>
        <div className="row g-4">
          <div className="col-xl-8">
            <Card title="1. Role, Vendor & Identity" theme="primary">
              <div className="row g-3">
                <div className="col-md-6">
                  <FormField id="dev-siteId" label="Site / POP" required>
                    <select id="dev-siteId" className="form-select" name="siteId" required defaultValue={sites[0]?.id}>
                      {sites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name} ({site.code})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="dev-deviceRole" label="Device role" required>
                    <select id="dev-deviceRole" className="form-select" name="deviceRole" defaultValue={initialRole}>
                      <option value="SWITCH">Network Switch (L2 / PoE Switch)</option>
                      <option value="ACCESS_POINT">Outdoor Access Point (Grandstream / Omada / UniFi / Generic)</option>
                      <option value="CPE_BRIDGE">Wireless CPE — Bridged Client (e.g. TP-Link CPE210 / LiteBeam)</option>
                      <option value="CPE_PPPOE">Wireless CPE — PPPoE Subscriber (e.g. SXT / CPE210 PPPoE)</option>
                    </select>
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="dev-name" label="Device name" required>
                    <input
                      id="dev-name"
                      className="form-control"
                      name="name"
                      placeholder="e.g. Tower North GWN7664LR or PoE Switch 1"
                      required
                    />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="dev-vendorType" label="Vendor" required>
                    <select id="dev-vendorType" className="form-select" name="vendorType" defaultValue="GRANDSTREAM_GWN">
                      <option value="GRANDSTREAM_GWN">Grandstream GWN</option>
                      <option value="TPLINK_OMADA">TP-Link Omada / JetStream</option>
                      <option value="TPLINK_PHAROS">TP-Link Pharos (CPE210 / CPE510)</option>
                      <option value="UBIQUITI">Ubiquiti (UniFi / airMAX / LiteBeam)</option>
                      <option value="MIKROTIK">MikroTik (CRS / CSS / SXT / LHG)</option>
                      <option value="GENERIC_SNMP">Generic SNMP / Other Vendor</option>
                    </select>
                  </FormField>
                </div>
                <div className="col-md-4">
                  <FormField id="dev-model" label="Hardware model">
                    <input id="dev-model" className="form-control" name="model" placeholder="e.g. GWN7664LR / CPE210" />
                  </FormField>
                </div>
                <div className="col-md-4">
                  <FormField id="dev-macAddress" label="MAC address" helper="Normalized to uppercase AA:BB:CC:DD:EE:FF">
                    <input
                      id="dev-macAddress"
                      className="form-control font-monospace"
                      name="macAddress"
                      placeholder="C0:74:AD:11:22:33"
                    />
                  </FormField>
                </div>
                <div className="col-md-4">
                  <FormField id="dev-managementIp" label="Management IP" helper="Optional for L2 bridged CPEs">
                    <input
                      id="dev-managementIp"
                      className="form-control font-monospace"
                      name="managementIp"
                      placeholder="10.90.0.21"
                    />
                  </FormField>
                </div>
              </div>
            </Card>

            <Card title="2. Site Topology, Controller & Customer Link" theme="info">
              <div className="row g-3">
                <div className="col-md-6">
                  <FormField
                    id="dev-parentDeviceId"
                    label="Parent gateway / switch / AP"
                    helper="Connects this device into the live Site Topology hierarchy."
                  >
                    <select id="dev-parentDeviceId" className="form-select" name="parentDeviceId" defaultValue="">
                      <option value="">Root / unparented at site</option>
                      {devices.map((parent) => (
                        <option key={parent.id} value={parent.id}>
                          {parent.name} ({parent.deviceRole.replaceAll("_", " ")} · {parent.site.code})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField id="dev-uplinkPort" label="Parent uplink port / interface">
                    <input id="dev-uplinkPort" className="form-control font-monospace" name="uplinkPort" placeholder="ether3 / sfp1 / wifi1" />
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField
                    id="dev-controllerId"
                    label="Vendor controller (APs / switches)"
                    helper="Optional Omada Open API or Grandstream GWN controller."
                  >
                    <select id="dev-controllerId" className="form-select" name="controllerId" defaultValue="">
                      <option value="">None (standalone or SNMP polled)</option>
                      {controllers.map((ctrl) => (
                        <option key={ctrl.id} value={ctrl.id}>
                          {ctrl.name} ({ctrl.controllerType.replaceAll("_", " ")})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <div className="col-md-6">
                  <FormField
                    id="dev-customerId"
                    label="Assigned customer (CPEs only)"
                    helper="Used when onboarding a CPE_BRIDGE or CPE_PPPOE."
                  >
                    <select id="dev-customerId" className="form-select" name="customerId" defaultValue="">
                      <option value="">Unassigned / infrastructure device</option>
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.firstName} {customer.lastName} ({customer.phone})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
              </div>
            </Card>

            <Card title="3. Optional Read-Only SNMP Telemetry (Encrypted at Rest)" theme="secondary">
              <div className="row g-3">
                <div className="col-md-4">
                  <FormField id="dev-snmpVersion" label="SNMP version">
                    <select id="dev-snmpVersion" className="form-select" name="snmpVersion" defaultValue="none">
                      <option value="none">Disabled</option>
                      <option value="2c">SNMPv2c (Community String)</option>
                      <option value="3">SNMPv3 (USM Auth/Priv)</option>
                    </select>
                  </FormField>
                </div>
                <div className="col-md-5">
                  <FormField id="dev-snmpCommunity" label="SNMPv2c community" helper="Required for SNMPv2c only">
                    <input
                      id="dev-snmpCommunity"
                      className="form-control font-monospace"
                      name="snmpCommunity"
                      type="password"
                      autoComplete="new-password"
                      placeholder="public-ro"
                    />
                  </FormField>
                </div>
                <div className="col-md-3">
                  <FormField id="dev-snmpPort" label="UDP port">
                    <input id="dev-snmpPort" className="form-control tabular-nums" name="snmpPort" type="number" defaultValue={161} min={1} max={65535} />
                  </FormField>
                </div>
                <div className="col-12">
                  <div className="border rounded p-3 bg-body-tertiary">
                    <strong className="small d-block mb-2">SNMPv3 credentials (only when SNMPv3 is selected)</strong>
                    <div className="row g-3">
                      <div className="col-md-4">
                        <FormField id="dev-snmpV3Username" label="USM username">
                          <input id="dev-snmpV3Username" className="form-control" name="snmpV3Username" autoComplete="off" />
                        </FormField>
                      </div>
                      <div className="col-md-4">
                        <FormField id="dev-snmpV3SecurityLevel" label="Security level">
                          <select id="dev-snmpV3SecurityLevel" className="form-select" name="snmpV3SecurityLevel" defaultValue="authPriv">
                            <option value="authPriv">authPriv (Auth + Encryption)</option>
                            <option value="authNoPriv">authNoPriv (Auth only)</option>
                            <option value="noAuthNoPriv">noAuthNoPriv</option>
                          </select>
                        </FormField>
                      </div>
                      <div className="col-md-4">
                        <FormField id="dev-snmpV3AuthProtocol" label="Auth protocol">
                          <select id="dev-snmpV3AuthProtocol" className="form-select" name="snmpV3AuthProtocol" defaultValue="sha">
                            <option value="sha">SHA-1</option>
                            <option value="sha256">SHA-256</option>
                            <option value="md5">MD5</option>
                          </select>
                        </FormField>
                      </div>
                      <div className="col-md-6">
                        <FormField id="dev-snmpV3AuthKey" label="Auth passphrase">
                          <input id="dev-snmpV3AuthKey" className="form-control" name="snmpV3AuthKey" type="password" autoComplete="new-password" />
                        </FormField>
                      </div>
                      <div className="col-md-2">
                        <FormField id="dev-snmpV3PrivProtocol" label="Priv">
                          <select id="dev-snmpV3PrivProtocol" className="form-select" name="snmpV3PrivProtocol" defaultValue="aes">
                            <option value="aes">AES</option>
                            <option value="des">DES</option>
                          </select>
                        </FormField>
                      </div>
                      <div className="col-md-4">
                        <FormField id="dev-snmpV3PrivKey" label="Privacy passphrase">
                          <input id="dev-snmpV3PrivKey" className="form-control" name="snmpV3PrivKey" type="password" autoComplete="new-password" />
                        </FormField>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          <div className="col-xl-4">
            <Card title="Role capability defaults" theme="success">
              <ul className="ps-3 small mb-3">
                <li className="mb-2">
                  <strong>Switch:</strong> <code>L2_SWITCH</code>, <code>POE_PORTS</code>, <code>SNMP_POLL</code> (IF-MIB port counters)
                </li>
                <li className="mb-2">
                  <strong>Outdoor AP:</strong> <code>WIRELESS_AP</code>, <code>WIRELESS_RADIO</code>, <code>CONTROLLER_SYNC</code>, <code>SNMP_POLL</code> (incl. Grandstream GWN MIB)
                </li>
                <li className="mb-2">
                  <strong>CPE Bridge:</strong> <code>BRIDGE_CPE</code>, <code>WIRELESS_RADIO</code>, <code>SNMP_POLL</code>
                </li>
                <li>
                  <strong>CPE PPPoE:</strong> <code>PPPOE_CPE</code>, <code>WIRELESS_RADIO</code>, <code>SNMP_POLL</code>
                </li>
              </ul>
              <SubmitButton className="btn-primary w-100" pendingLabel="Onboarding device…" disabled={!sites.length}>
                <Icon name="plus" size={15} />
                <span>Onboard network device</span>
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
