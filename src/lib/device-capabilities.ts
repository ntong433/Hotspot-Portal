import { Prisma, type DeviceCapabilityStatus, type DeviceRoleKind } from "@/generated/prisma/client";
import { adapterCatalog, type DeviceCapability } from "@/lib/adapters/contracts";
import { hardwareSpecification } from "@/lib/hardware-catalog";
import { discoverHotspotTopology } from "@/lib/hotspot-topology";

type JsonRecord = Record<string, unknown>;

export type ReconciledRole = {
  role: DeviceRoleKind;
  status: DeviceCapabilityStatus;
  evidence: JsonRecord;
};

export type ReconciledCapability = {
  capability: DeviceCapability;
  status: DeviceCapabilityStatus;
  supported: boolean;
  configured: boolean;
  operational: boolean;
  evidence: JsonRecord;
  lastError?: string;
};

export type DeviceReconciliation = {
  roles: ReconciledRole[];
  capabilities: ReconciledCapability[];
  context: {
    managementRadio?: string;
    managementSsid?: string;
    managementBridge?: string;
    customerRadio?: string;
    customerRadios?: string[];
    customerSsid?: string;
    customerSsids?: string[];
    customerBridge?: string;
    hotspotServers: number;
    pppoeServers: number;
  };
};

export function reconcileRouterOsCapabilities(input: {
  snapshot: Record<string, unknown>;
  model?: string | null;
  routerOnline: boolean;
  monitoringAvailable: boolean;
  lastError?: string | null;
}): DeviceReconciliation {
  const wifi = records(input.snapshot.wifi);
  const hotspotTopology = discoverHotspotTopology(input.snapshot);
  const routes = records(input.snapshot.routes);
  const dhcpClients = records(input.snapshot.dhcpClients);
  const hotspotServers = records(input.snapshot.hotspotServers).filter(enabled);
  const hotspotProfiles = records(input.snapshot.hotspotProfiles);
  const hotspotUserProfiles = records(input.snapshot.hotspotUserProfiles);
  const hotspotActive = records(input.snapshot.hotspotActive);
  const pppoeServers = records(input.snapshot.pppoeServers).filter(enabled);
  const queues = [...records(input.snapshot.queues), ...records(input.snapshot.queueTrees)];
  const radios = wifi.filter((item) => stringValue(item["configuration.mode"] ?? item.mode) === "ap");
  const managementWifi = hotspotTopology.managementWifi[0];
  const customerWifi = hotspotTopology.customerWifi;
  const managementRadio = radios.find((item) => stringValue(item.name) === managementWifi?.name);
  const customerRadio = radios.find((item) => stringValue(item.name) === customerWifi[0]?.name);
  const managementBridge = managementWifi?.bridge;
  const customerBridge = customerWifi[0]?.bridge;
  const gatewayConfigured = routes.some((item) => stringValue(item["dst-address"]) === "0.0.0.0/0" && truthy(item.active)) || dhcpClients.some((item) => stringValue(item.status) === "bound");
  const hardware = hardwareSpecification(input.model);
  const hotspotConfigured = hotspotServers.length > 0;
  const hotspotOperational = hotspotServers.some((item) => enabled(item) && !truthy(item.invalid));
  const pppoeConfigured = pppoeServers.length > 0;
  const bandwidthConfigured = queues.length > 0 || hotspotUserProfiles.some((item) => stringValue(item.name) !== "default");
  const portalConfigured = hotspotProfiles.some((item) => hotspotServers.some((server) => stringValue(server.profile) === stringValue(item.name)) && Boolean(stringValue(item["html-directory"])));
  const radioEvidence = hotspotTopology.wifi.map((item) => ({ name: item.name, ssid: item.ssid, bridge: item.bridge, kind: item.kind, parentRadio: item.parentRadio ?? null, band: item.band, associatedClients: item.associatedClients, running: item.operational, disabled: item.disabled, protectedManagement: item.protectedManagement }));

  const roles: ReconciledRole[] = [
    { role: "ROUTER", status: input.routerOnline ? "OPERATIONAL" : "TEMPORARILY_UNREACHABLE", evidence: { source: "RouterOS HTTPS REST" } },
    { role: "MONITORING_TARGET", status: input.monitoringAvailable ? "OPERATIONAL" : input.routerOnline ? "VERIFICATION_PENDING" : "TEMPORARILY_UNREACHABLE", evidence: { metricsPersisted: input.monitoringAvailable } },
    { role: "INTERNET_GATEWAY", status: gatewayConfigured && input.routerOnline ? "OPERATIONAL" : gatewayConfigured ? "CONFIGURED" : "REQUIRES_SETUP", evidence: { defaultRouteOrBoundDhcpClient: gatewayConfigured } },
  ];
  if (radios.length) {
    roles.push({ role: "ACCESS_POINT", status: radios.some((item) => truthy(item.running)) ? "OPERATIONAL" : "CONFIGURED", evidence: { radios: radioEvidence } });
    roles.push({ role: "SECTOR_ACCESS_POINT", status: hardware ? "DETECTED" : "VERIFICATION_PENDING", evidence: { hardwareMatch: hardware?.productCode ?? null, radios: radioEvidence } });
  }
  roles.push({ role: "HOTSPOT_GATEWAY", status: hotspotOperational ? "OPERATIONAL" : hotspotConfigured ? "CONFIGURED" : "REQUIRES_SETUP", evidence: { servers: hotspotServers.length, activeSessions: hotspotActive.length, customerRadios: customerWifi.map((item) => item.name), customerBridge } });
  roles.push({ role: "CAPTIVE_PORTAL_HOST", status: portalConfigured ? "CONFIGURED" : "REQUIRES_SETUP", evidence: { hotspotConfigured, profileWithHtmlDirectory: portalConfigured } });
  roles.push({ role: "BANDWIDTH_ENFORCER", status: bandwidthConfigured ? "CONFIGURED" : "REQUIRES_SETUP", evidence: { queues: queues.length, nonDefaultHotspotProfiles: hotspotUserProfiles.filter((item) => stringValue(item.name) !== "default").length } });
  roles.push({ role: "PPPOE_GATEWAY", status: pppoeConfigured ? "CONFIGURED" : "REQUIRES_SETUP", evidence: { servers: pppoeServers.length } });

  const capabilityStatus = (capability: DeviceCapability): ReconciledCapability => {
    const base = { capability, supported: true, configured: false, operational: false, evidence: {} as JsonRecord };
    if (capability === "DEVICE_DISCOVERY") return { ...base, status: input.routerOnline ? "OPERATIONAL" : "TEMPORARILY_UNREACHABLE", configured: true, operational: input.routerOnline, evidence: { lastError: input.lastError ?? null } };
    if (capability === "MONITORING") return { ...base, status: input.monitoringAvailable ? "OPERATIONAL" : "VERIFICATION_PENDING", configured: input.routerOnline, operational: input.monitoringAvailable, evidence: { metricsPersisted: input.monitoringAvailable } };
    if (capability === "WIFI_CONFIGURATION") return { ...base, status: radios.length ? (radios.some((item) => truthy(item.running)) ? "OPERATIONAL" : "CONFIGURED") : "UNSUPPORTED", supported: radios.length > 0, configured: radios.length > 0, operational: radios.some((item) => truthy(item.running)), evidence: { radios: radioEvidence } };
    if (capability === "HOTSPOT_USERS") return { ...base, status: hotspotOperational ? "OPERATIONAL" : "REQUIRES_SETUP", configured: hotspotConfigured, operational: hotspotOperational, evidence: { servers: hotspotServers.length, activeSessions: hotspotActive.length } };
    if (capability === "HOTSPOT_PORTAL") return { ...base, status: portalConfigured ? "CONFIGURED" : "REQUIRES_SETUP", configured: portalConfigured, evidence: { hotspotConfigured, profileWithHtmlDirectory: portalConfigured } };
    if (capability === "PPPOE_SERVER") return { ...base, status: pppoeConfigured ? "CONFIGURED" : "REQUIRES_SETUP", configured: pppoeConfigured, evidence: { servers: pppoeServers.length } };
    if (capability === "RADIUS_AAA") return { ...base, status: records(input.snapshot.radius).some(enabled) ? "CONFIGURED" : "REQUIRES_SETUP", configured: records(input.snapshot.radius).some(enabled), evidence: { entries: records(input.snapshot.radius).length } };
    return { ...base, status: input.routerOnline ? "SUPPORTED" : "TEMPORARILY_UNREACHABLE", evidence: { adapter: "mikrotik-routeros-rest" } };
  };
  const adapter = adapterCatalog.find((item) => item.id === "mikrotik-routeros-rest")!;
  return {
    roles,
    capabilities: adapter.capabilities.map(capabilityStatus),
    context: {
      managementRadio: stringValue(managementRadio?.name),
      managementSsid: ssid(managementRadio),
      managementBridge,
      customerRadio: stringValue(customerRadio?.name),
      customerRadios: customerWifi.map((item) => item.name),
      customerSsid: customerWifi[0]?.ssid ?? ssid(customerRadio),
      customerSsids: customerWifi.map((item) => item.ssid),
      customerBridge,
      hotspotServers: hotspotServers.length,
      pppoeServers: pppoeServers.length,
    },
  };
}

export async function persistDeviceReconciliation(
  transaction: Prisma.TransactionClient,
  input: { tenantId: string; deviceId: string; reconciliation: DeviceReconciliation; checkedAt?: Date },
) {
  const checkedAt = input.checkedAt ?? new Date();
  const roleNames = input.reconciliation.roles.map((item) => item.role);
  await transaction.deviceRoleAssignment.updateMany({
    where: { tenantId: input.tenantId, deviceId: input.deviceId, source: "ROUTEROS_DISCOVERY", role: { notIn: roleNames } },
    data: { status: "UNSUPPORTED", evidence: { reason: "No longer detected during RouterOS discovery" } },
  });
  for (const role of input.reconciliation.roles) {
    await transaction.deviceRoleAssignment.upsert({
      where: { deviceId_role: { deviceId: input.deviceId, role: role.role } },
      update: { tenantId: input.tenantId, status: role.status, source: "ROUTEROS_DISCOVERY", evidence: role.evidence as Prisma.InputJsonValue, detectedAt: checkedAt, verifiedAt: role.status === "OPERATIONAL" ? checkedAt : null },
      create: { tenantId: input.tenantId, deviceId: input.deviceId, role: role.role, status: role.status, source: "ROUTEROS_DISCOVERY", evidence: role.evidence as Prisma.InputJsonValue, detectedAt: checkedAt, verifiedAt: role.status === "OPERATIONAL" ? checkedAt : null },
    });
  }
  for (const capability of input.reconciliation.capabilities) {
    await transaction.deviceCapabilityState.upsert({
      where: { deviceId_capability: { deviceId: input.deviceId, capability: capability.capability } },
      update: { tenantId: input.tenantId, status: capability.status, supported: capability.supported, configured: capability.configured, operational: capability.operational, source: "ROUTEROS_DISCOVERY", evidence: capability.evidence as Prisma.InputJsonValue, checkedAt, lastError: capability.lastError ?? null },
      create: { tenantId: input.tenantId, deviceId: input.deviceId, capability: capability.capability, status: capability.status, supported: capability.supported, configured: capability.configured, operational: capability.operational, source: "ROUTEROS_DISCOVERY", evidence: capability.evidence as Prisma.InputJsonValue, checkedAt, lastError: capability.lastError ?? null },
    });
  }
}

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function stringValue(value: unknown) { return value == null ? "" : String(value); }
function truthy(value: unknown) { return value === true || ["true", "yes", "enabled", "bound", "running"].includes(stringValue(value).toLowerCase()); }
function enabled(item: JsonRecord) { return !truthy(item.disabled); }
function ssid(item?: JsonRecord) { return item ? stringValue(item.ssid ?? item["configuration.ssid"]) || undefined : undefined; }
