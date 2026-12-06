export type NetworkDeviceRole = "ROUTER" | "ACCESS_POINT" | "SWITCH" | "CPE" | "ONU_ONT" | "CONTROLLER";

export function networkDeviceRoles(device: { type: string; capabilities: unknown }): NetworkDeviceRole[] {
  const roles = new Set<NetworkDeviceRole>();
  if (isDeviceRole(device.type)) roles.add(device.type);

  const capabilities = Array.isArray(device.capabilities)
    ? device.capabilities.filter((value): value is string => typeof value === "string")
    : [];
  if (capabilities.includes("WIFI_CONFIGURATION")) roles.add("ACCESS_POINT");

  return [...roles];
}

export function hasNetworkDeviceRole(device: { type: string; capabilities: unknown }, role: NetworkDeviceRole) {
  return networkDeviceRoles(device).includes(role);
}

function isDeviceRole(value: string): value is NetworkDeviceRole {
  return ["ROUTER", "ACCESS_POINT", "SWITCH", "CPE", "ONU_ONT", "CONTROLLER"].includes(value);
}
