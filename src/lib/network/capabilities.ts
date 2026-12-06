import type { DeviceCapability, DeviceCapabilityStatus, DeviceRole, DeviceRoleKind } from "@/generated/prisma/client";

export const DEFAULT_CAPABILITIES_BY_ROLE: Record<DeviceRole, readonly DeviceCapability[]> = {
  GATEWAY_STANDALONE: ["HOTSPOT_GATEWAY", "PPPOE_SERVER", "DHCP_ARP", "CHANGE_PLANS"],
  GATEWAY_COMPOSITE: ["HOTSPOT_GATEWAY", "WIRELESS_RADIO", "SECTOR_MONITOR", "DHCP_ARP", "CHANGE_PLANS"],
  SWITCH: ["L2_SWITCH", "POE_PORTS", "SNMP_POLL"],
  ACCESS_POINT: ["WIRELESS_AP", "WIRELESS_RADIO", "CONTROLLER_SYNC", "SNMP_POLL"],
  CPE_BRIDGE: ["BRIDGE_CPE", "WIRELESS_RADIO", "SNMP_POLL"],
  CPE_PPPOE: ["PPPOE_CPE", "WIRELESS_RADIO", "SNMP_POLL"],
};

export type DeviceTabKey =
  | "overview"
  | "router_wan"
  | "interfaces"
  | "wireless_ap"
  | "sector_monitor"
  | "rf_coverage"
  | "hotspot"
  | "active_sessions"
  | "captive_portal"
  | "pppoe"
  | "bandwidth"
  | "connected_clients"
  | "network_config"
  | "logs_events"
  | "backups"
  | "diagnostics"
  | "activation";

export type DeviceCapabilitySubject = {
  deviceRole?: DeviceRole | null;
  capabilities?: readonly DeviceCapability[] | null;
  deviceCapabilities?: readonly DeviceCapability[] | null;
  roleAssignments?: ReadonlyArray<{ role: DeviceRoleKind; status?: DeviceCapabilityStatus }>;
  routerId?: string | null;
  hasRouter?: boolean;
};

const VALID_CAPABILITIES = new Set<string>([
  "HOTSPOT_GATEWAY",
  "WIRELESS_RADIO",
  "SECTOR_MONITOR",
  "PPPOE_SERVER",
  "DHCP_ARP",
  "CHANGE_PLANS",
  "L2_SWITCH",
  "POE_PORTS",
  "WIRELESS_AP",
  "BRIDGE_CPE",
  "PPPOE_CPE",
  "SNMP_POLL",
  "CONTROLLER_SYNC",
]);

function isDeviceCapability(value: unknown): value is DeviceCapability {
  return typeof value === "string" && VALID_CAPABILITIES.has(value);
}

/**
 * Resolve effective strongly-typed capabilities for a Router or NetworkDevice.
 * Precedence:
 * 1. Explicit `capabilities` array (Router) or `deviceCapabilities` array (NetworkDevice) when non-empty.
 * 2. Default capabilities mapped from `deviceRole`.
 * 3. Legacy `roleAssignments` fallback for callers that have not loaded role/capability columns yet.
 */
export function resolveDeviceCapabilities(device: DeviceCapabilitySubject): DeviceCapability[] {
  const explicit = Array.isArray(device.capabilities)
    ? device.capabilities.filter(isDeviceCapability)
    : Array.isArray(device.deviceCapabilities)
      ? device.deviceCapabilities.filter(isDeviceCapability)
      : [];

  if (explicit.length > 0) {
    return [...new Set(explicit)];
  }

  if (device.deviceRole && device.deviceRole in DEFAULT_CAPABILITIES_BY_ROLE) {
    return [...DEFAULT_CAPABILITIES_BY_ROLE[device.deviceRole]];
  }

  if (device.roleAssignments?.length) {
    const derived = new Set<DeviceCapability>();
    for (const assignment of device.roleAssignments) {
      if (assignment.status === "UNSUPPORTED") continue;
      switch (assignment.role) {
        case "HOTSPOT_GATEWAY":
        case "CAPTIVE_PORTAL_HOST":
          derived.add("HOTSPOT_GATEWAY");
          break;
        case "ACCESS_POINT":
          derived.add("WIRELESS_RADIO");
          derived.add("WIRELESS_AP");
          break;
        case "SECTOR_ACCESS_POINT":
          derived.add("WIRELESS_RADIO");
          derived.add("SECTOR_MONITOR");
          break;
        case "PPPOE_GATEWAY":
          derived.add("PPPOE_SERVER");
          break;
        case "ROUTER":
        case "INTERNET_GATEWAY":
        case "BANDWIDTH_ENFORCER":
          derived.add("DHCP_ARP");
          derived.add("CHANGE_PLANS");
          break;
        case "SWITCH":
          derived.add("L2_SWITCH");
          break;
        case "CPE":
          derived.add("BRIDGE_CPE");
          break;
      }
    }
    return [...derived];
  }

  return [];
}

export function hasCapability(device: DeviceCapabilitySubject, cap: DeviceCapability): boolean {
  return resolveDeviceCapabilities(device).includes(cap);
}

export function shouldPollWirelessMetrics(device: DeviceCapabilitySubject): boolean {
  return hasCapability(device, "WIRELESS_RADIO") || hasCapability(device, "SECTOR_MONITOR");
}

export function getAllowedDeviceTabs(device: DeviceCapabilitySubject): DeviceTabKey[] {
  const caps = new Set(resolveDeviceCapabilities(device));
  const hasRouter = Boolean(device.hasRouter || device.routerId);
  const tabs: DeviceTabKey[] = ["overview"];

  if (hasRouter) {
    tabs.push("router_wan", "interfaces");
  }

  if (caps.has("WIRELESS_RADIO") || caps.has("WIRELESS_AP")) {
    tabs.push("wireless_ap");
  }

  if (caps.has("SECTOR_MONITOR")) {
    tabs.push("sector_monitor");
  }

  if (caps.has("WIRELESS_RADIO") || caps.has("SECTOR_MONITOR") || caps.has("WIRELESS_AP")) {
    tabs.push("rf_coverage");
  }

  if (caps.has("HOTSPOT_GATEWAY")) {
    tabs.push("hotspot", "active_sessions", "captive_portal");
  }

  if (caps.has("PPPOE_SERVER") || caps.has("PPPOE_CPE")) {
    tabs.push("pppoe");
  }

  if (hasRouter || caps.has("HOTSPOT_GATEWAY") || caps.has("PPPOE_SERVER")) {
    tabs.push("bandwidth");
  }

  if (caps.has("WIRELESS_RADIO") || caps.has("WIRELESS_AP")) {
    tabs.push("connected_clients");
  }

  if (hasRouter) {
    tabs.push("network_config", "logs_events", "backups");
  }

  tabs.push("diagnostics", "activation");
  return tabs;
}
