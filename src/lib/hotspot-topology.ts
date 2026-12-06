type RouterRecord = Record<string, unknown>;

export type HotspotWifiInterface = {
  id: string;
  name: string;
  ssid: string;
  kind: "PHYSICAL" | "VIRTUAL";
  parentRadio?: string;
  band: string;
  bridge?: string;
  datapath?: string;
  associatedClients: number;
  operational: boolean;
  disabled: boolean;
  apMode: boolean;
  protectedManagement: boolean;
  customerSelectable: boolean;
  hotspotConfigured: boolean;
};

export type HotspotTopology = {
  wifi: HotspotWifiInterface[];
  customerWifi: HotspotWifiInterface[];
  managementWifi: HotspotWifiInterface[];
  bridges: RouterRecord[];
  addresses: RouterRecord[];
  dhcpServers: RouterRecord[];
  dhcpNetworks: RouterRecord[];
  dhcpLeases: RouterRecord[];
  natRules: RouterRecord[];
  firewallRules: RouterRecord[];
  hotspotServers: RouterRecord[];
  dns?: RouterRecord;
  deviceMode?: RouterRecord;
  errors: Array<{ resource: string; error: string }>;
};

export type HotspotCoverageAnalysis = {
  selected: HotspotWifiInterface[];
  targetBridge?: string;
  valid: boolean;
  requiresSeparation: boolean;
  errors: string[];
  warnings: string[];
  customerAddress?: RouterRecord;
  dhcpServer?: RouterRecord;
  dhcpNetwork?: RouterRecord;
  boundLeases: RouterRecord[];
  natConfigured: boolean;
  managementIsolationConfigured: boolean;
  hotspotConfigured: boolean;
  hotspotDeviceModeAllowed: boolean | null;
};

const REQUIRED_DISCOVERY: Array<[keyof SnapshotKeys, string]> = [
  ["wifi", "/interface/wifi"],
  ["bridges", "/interface/bridge"],
  ["bridgePorts", "/interface/bridge/port"],
  ["wifiDatapaths", "/interface/wifi/datapath"],
  ["addresses", "/ip/address"],
  ["dhcpServers", "/ip/dhcp-server"],
  ["hotspotServers", "/ip/hotspot"],
];

type SnapshotKeys = {
  wifi: unknown; bridges: unknown; bridgePorts: unknown; wifiDatapaths: unknown;
  addresses: unknown; dhcpServers: unknown; hotspotServers: unknown;
};

export function discoverHotspotTopology(snapshot: Record<string, unknown>): HotspotTopology {
  const rawWifi = records(snapshot.wifi);
  const bridgePorts = records(snapshot.bridgePorts);
  const datapaths = records(snapshot.wifiDatapaths);
  const registrations = records(snapshot.wifiRegistrations);
  const hotspotServers = records(snapshot.hotspotServers).filter(enabled);
  const errors = REQUIRED_DISCOVERY.flatMap(([key, resource]) => discoveryError(snapshot[key], resource));
  const byName = new Map(rawWifi.map((item) => [text(item.name), item]));
  const bridgeFor = (item: RouterRecord) => {
    const direct = text(item["datapath.bridge"]);
    if (direct) return direct;
    const datapath = text(item.datapath);
    const fromDatapath = datapaths.find((candidate) => text(candidate.name) === datapath);
    if (fromDatapath && text(fromDatapath.bridge)) return text(fromDatapath.bridge);
    return text(bridgePorts.find((port) => text(port.interface) === text(item.name))?.bridge) || undefined;
  };
  const wifi: HotspotWifiInterface[] = rawWifi.map((item) => {
    const name = text(item.name);
    const ssid = text(item["configuration.ssid"] ?? item.ssid) || "SSID not reported";
    const parentRadio = text(item["master-interface"]) || undefined;
    const parent = parentRadio ? byName.get(parentRadio) : undefined;
    const bridge = bridgeFor(item);
    const disabled = truthy(item.disabled);
    const apMode = text(item["configuration.mode"] ?? item.mode).toLowerCase() === "ap";
    const protectedManagement = isManagementWifi({ name, ssid, bridge });
    const server = hotspotServers.find((candidate) => text(candidate.interface) === bridge);
    return {
      id: text(item[".id"]) || name,
      name,
      ssid,
      kind: parentRadio || item.master === false || item.master === "false" ? "VIRTUAL" : "PHYSICAL",
      parentRadio,
      band: wifiBand(item, parent),
      bridge,
      datapath: text(item.datapath) || undefined,
      associatedClients: registrations.filter((client) => text(client.interface) === name).length,
      operational: !disabled && (truthy(item.running) || truthy(item.bound) || !truthy(item.inactive)),
      disabled,
      apMode,
      protectedManagement,
      customerSelectable: apMode && !disabled && !protectedManagement && Boolean(bridge),
      hotspotConfigured: Boolean(server),
    };
  });
  return {
    wifi,
    customerWifi: wifi.filter((item) => item.customerSelectable),
    managementWifi: wifi.filter((item) => item.protectedManagement),
    bridges: records(snapshot.bridges),
    addresses: records(snapshot.addresses),
    dhcpServers: records(snapshot.dhcpServers),
    dhcpNetworks: records(snapshot.dhcpNetworks),
    dhcpLeases: records(snapshot.dhcpLeases),
    natRules: records(snapshot.nat),
    firewallRules: records(snapshot.firewall),
    hotspotServers,
    dns: singleRecord(snapshot.dns),
    deviceMode: singleRecord(snapshot.deviceMode),
    errors,
  };
}

export function analyzeHotspotCoverage(topology: HotspotTopology, selectedNames: string[]): HotspotCoverageAnalysis {
  const requested = [...new Set(selectedNames.filter(Boolean))];
  const selected = requested.map((name) => topology.wifi.find((item) => item.name === name)).filter((item): item is HotspotWifiInterface => Boolean(item));
  const errors: string[] = [];
  const warnings: string[] = [];
  const unknown = requested.filter((name) => !topology.wifi.some((item) => item.name === name));
  if (unknown.length) errors.push(`RouterOS no longer reports selected interface(s): ${unknown.join(", ")}. Refresh discovery and select again.`);
  const protectedSelection = selected.filter((item) => item.protectedManagement);
  if (protectedSelection.length) errors.push(`Protected management WiFi cannot be selected: ${protectedSelection.map((item) => item.ssid).join(", ")}.`);
  const unavailable = selected.filter((item) => !item.customerSelectable);
  if (unavailable.length) errors.push(`Selected interface(s) are not enabled customer APs with a resolved bridge: ${unavailable.map((item) => item.name).join(", ")}.`);
  if (!selected.length) errors.push("Select at least one discovered customer SSID.");
  const bridges = [...new Set(selected.map((item) => item.bridge).filter((item): item is string => Boolean(item)))];
  if (bridges.length > 1) errors.push(`The selected SSIDs currently use different bridges (${bridges.join(", ")}); a reviewed VLAN/bridge design is required.`);
  const targetBridge = bridges.length === 1 ? bridges[0] : undefined;
  const unselectedOnBridge = targetBridge ? topology.customerWifi.filter((item) => item.bridge === targetBridge && !selected.some((candidate) => candidate.name === item.name)) : [];
  const requiresSeparation = Boolean(targetBridge && unselectedOnBridge.length);
  if (requiresSeparation) warnings.push(`RouterOS HotSpot attaches to ${targetBridge}, so it would cover ${[...selected, ...unselectedOnBridge].map((item) => item.ssid).join(" and ")}. Isolating only ${selected.map((item) => item.ssid).join(" and ")} requires a dedicated bridge or VLAN, separate IP/DHCP configuration and explicit approval.`);
  const customerAddress = targetBridge ? topology.addresses.find((item) => text(item.interface) === targetBridge && /^10\.50\.0\.1\//.test(text(item.address))) : undefined;
  const dhcpServer = targetBridge ? topology.dhcpServers.find((item) => text(item.interface) === targetBridge && enabled(item)) : undefined;
  const dhcpNetwork = topology.dhcpNetworks.find((item) => text(item.address) === "10.50.0.0/24" && text(item.gateway) === "10.50.0.1");
  const dhcpNames = new Set(topology.dhcpServers.filter((item) => text(item.interface) === targetBridge).map((item) => text(item.name)));
  const boundLeases = topology.dhcpLeases.filter((item) => dhcpNames.has(text(item["active-server"] ?? item.server)) && text(item.status) === "bound");
  const natConfigured = topology.natRules.some((item) => text(item.chain) === "srcnat" && text(item.action) === "masquerade" && text(item["src-address"]) === "10.50.0.0/24" && enabled(item));
  const managementIsolationConfigured = topology.firewallRules.some((item) => /drop|reject/i.test(text(item.action)) && text(item["dst-address"]) === "192.168.99.0/24" && (text(item["src-address"]) === "10.50.0.0/24" || text(item["in-interface"]) === targetBridge) && enabled(item));
  const hotspotConfigured = Boolean(targetBridge && topology.hotspotServers.some((item) => text(item.interface) === targetBridge));
  const deviceModeValue = topology.deviceMode?.hotspot;
  const hotspotDeviceModeAllowed = deviceModeValue == null ? null : truthy(deviceModeValue);
  return { selected, targetBridge, valid: !errors.length, requiresSeparation, errors, warnings, customerAddress, dhcpServer, dhcpNetwork, boundLeases, natConfigured, managementIsolationConfigured, hotspotConfigured, hotspotDeviceModeAllowed };
}

function isManagementWifi(input: { name: string; ssid: string; bridge?: string }) {
  return /(^|[-_])mgmt|management|jaysoln/i.test(`${input.name} ${input.ssid} ${input.bridge ?? ""}`) || input.bridge === "brMgmt";
}

function wifiBand(item: RouterRecord, parent?: RouterRecord) {
  const raw = text(item["channel.band"] ?? item.band ?? parent?.["channel.band"] ?? parent?.band);
  if (/2ghz|2\.4/i.test(raw)) return raw ? `2.4 GHz (${raw})` : "2.4 GHz";
  if (/5ghz|5\s*ghz/i.test(raw)) return raw ? `5 GHz (${raw})` : "5 GHz";
  const frequency = Number(item["channel.frequency"] ?? item.frequency ?? parent?.["channel.frequency"] ?? parent?.frequency);
  if (Number.isFinite(frequency) && frequency > 0) return frequency < 3000 ? `2.4 GHz (${frequency} MHz)` : `5 GHz (${frequency} MHz)`;
  const physicalName = text(item["default-name"] ?? parent?.["default-name"] ?? item["master-interface"]);
  if (physicalName === "wifi1") return "2.4 GHz";
  if (physicalName === "wifi2") return "5 GHz";
  return "Not reported by RouterOS";
}

function discoveryError(value: unknown, resource: string) {
  if (value === undefined) return [{ resource, error: "No result is present in the latest discovery snapshot; run Refresh preflight." }];
  if (!value || Array.isArray(value) || typeof value !== "object") return [];
  const object = value as RouterRecord;
  return object.unavailable ? [{ resource, error: text(object.error) || "RouterOS returned an unavailable response" }] : [];
}
function records(value: unknown): RouterRecord[] { return Array.isArray(value) ? value.filter((item): item is RouterRecord => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : []; }
function singleRecord(value: unknown): RouterRecord | undefined { if (Array.isArray(value)) return records(value)[0]; return value && typeof value === "object" && !(value as RouterRecord).unavailable ? value as RouterRecord : undefined; }
function text(value: unknown) { return value == null ? "" : String(value); }
function truthy(value: unknown) { return value === true || ["true", "yes", "enabled", "running", "bound"].includes(text(value).toLowerCase()); }
function enabled(item: RouterRecord) { return !truthy(item.disabled) && !truthy(item.invalid); }
