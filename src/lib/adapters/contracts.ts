export type DeviceCapability =
  | "DEVICE_DISCOVERY"
  | "MONITORING"
  | "CONFIG_BACKUP"
  | "CONFIG_APPLY"
  | "HOTSPOT_USERS"
  | "HOTSPOT_PORTAL"
  | "PPPOE_SERVER"
  | "RADIUS_AAA"
  | "RADIUS_COA"
  | "WIFI_CONFIGURATION"
  | "FIRMWARE_UPGRADE"
  | "CPE_ADOPTION"
  | "CPE_DIAGNOSTICS";

export type AdapterMaturity = "IMPLEMENTED" | "PLANNED" | "UNAVAILABLE";

export type AdapterManifest = {
  id: string;
  vendor: string;
  displayName: string;
  maturity: AdapterMaturity;
  minimumFirmware?: string;
  capabilities: readonly DeviceCapability[];
  limitations: readonly string[];
  lastValidatedAt?: string;
};

export type AdapterHealth = {
  healthy: boolean;
  checkedAt: Date;
  latencyMs?: number;
  firmwareVersion?: string;
  errorCode?: string;
  message?: string;
};

export type DeviceIdentity = {
  identity: string;
  vendor: string;
  model?: string;
  serialNumber?: string;
  firmwareVersion?: string;
};

export interface DeviceAdapter {
  readonly manifest: AdapterManifest;
  hasCapability(capability: DeviceCapability): boolean;
  health(): Promise<AdapterHealth>;
  identify(): Promise<DeviceIdentity>;
}

export interface RouterAdapter extends DeviceAdapter {
  discover(): Promise<Record<string, unknown>>;
  backup(name: string): Promise<unknown>;
}

export interface AccessPointAdapter extends DeviceAdapter {
  listRadios(): Promise<unknown[]>;
}

export interface HotspotAdapter extends DeviceAdapter {
  createSubscriber(input: Record<string, unknown>): Promise<unknown>;
  suspendSubscriber(externalId: string): Promise<void>;
}

export interface PPPoEAdapter extends DeviceAdapter {
  provisionAccount(input: Record<string, unknown>): Promise<unknown>;
  disconnectSession(externalSessionId: string): Promise<void>;
  changeAuthorization(externalSessionId: string, attributes: Record<string, string>): Promise<void>;
}

export interface CPEProvisioningAdapter extends DeviceAdapter {
  discoverCandidate(identity: Record<string, string>): Promise<unknown>;
  applyReviewedTemplate(deviceId: string, template: Record<string, unknown>): Promise<unknown>;
}

export interface MonitoringAdapter extends DeviceAdapter {
  collectMetrics(): Promise<Record<string, number | string | boolean | null>>;
}

export function assertCapability(manifest: AdapterManifest, capability: DeviceCapability) {
  if (manifest.maturity !== "IMPLEMENTED" || !manifest.capabilities.includes(capability)) {
    throw new Error(`${manifest.displayName} does not currently support ${capability}`);
  }
}

export const adapterCatalog: readonly AdapterManifest[] = [
  {
    id: "mikrotik-routeros-rest",
    vendor: "MIKROTIK",
    displayName: "MikroTik RouterOS HTTPS REST",
    maturity: "IMPLEMENTED",
    minimumFirmware: "7.24.3",
    capabilities: ["DEVICE_DISCOVERY", "MONITORING", "CONFIG_BACKUP", "CONFIG_APPLY", "HOTSPOT_USERS", "HOTSPOT_PORTAL", "PPPOE_SERVER", "RADIUS_AAA", "WIFI_CONFIGURATION"],
    limitations: ["RADIUS CoA requires a separately validated NAS/RADIUS deployment.", "TLS requires a trusted CA chain or an explicitly reviewed legacy certificate pin.", "Hardware-dependent operations remain unavailable until connection verification succeeds."],
    lastValidatedAt: "2026-10-21",
  },
  { id: "ubiquiti-uisp", vendor: "UBIQUITI", displayName: "Ubiquiti UISP", maturity: "PLANNED", capabilities: [], limitations: ["No production connector or device validation has been completed."] },
  { id: "unifi-network", vendor: "UNIFI", displayName: "UniFi Network", maturity: "PLANNED", capabilities: [], limitations: ["No production connector or device validation has been completed."] },
  { id: "tp-link-omada", vendor: "TP_LINK_OMADA", displayName: "TP-Link Omada", maturity: "PLANNED", capabilities: [], limitations: ["No production connector or device validation has been completed."] },
  { id: "genieacs-tr069", vendor: "GENERIC", displayName: "GenieACS TR-069/CWMP", maturity: "PLANNED", capabilities: [], limitations: ["ACS isolation and real CPE interoperability testing are pending."] },
  { id: "usp-tr369", vendor: "GENERIC", displayName: "TR-369/USP Controller", maturity: "PLANNED", capabilities: [], limitations: ["Controller selection and interoperability testing are pending."] },
] as const;
