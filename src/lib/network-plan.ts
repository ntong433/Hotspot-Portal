import { analyzeHotspotCoverage, discoverHotspotTopology } from "@/lib/hotspot-topology";

type RecordValue = Record<string, unknown>;

export type ProposedChange = {
  resource: string;
  action: "create" | "update" | "review";
  currentData?: RecordValue;
  desiredData: RecordValue;
  command: RecordValue;
  rollback?: RecordValue;
  destructive: boolean;
};

function records(value: unknown): RecordValue[] {
  return Array.isArray(value) ? value.filter((item): item is RecordValue => Boolean(item) && typeof item === "object") : [];
}

export function buildNetworkChangePlan(snapshot: Record<string, unknown>, portalHost = "portal.example.com", trialPolicy = { enabled: true, durationMinutes: 20, repeatAfterDays: 30 }, coverageSelection?: { interfaceNames: string[] }) {
  const changes: ProposedChange[] = [];
  const addresses = records(snapshot.addresses);
  const dhcpServers = records(snapshot.dhcpServers);
  const hotspotServers = records(snapshot.hotspotServers);
  const hotspotProfiles = records(snapshot.hotspotProfiles);
  const hotspotUserProfiles = records(snapshot.hotspotUserProfiles);
  const natRules = records(snapshot.nat);
  const firewallRules = records(snapshot.firewall);
  const walledGarden = records(snapshot.walledGarden);
  const certificates = records(snapshot.certificates);
  const userGroups = records(snapshot.userGroups);
  const topology = discoverHotspotTopology(snapshot);
  const selectedNames = coverageSelection?.interfaceNames?.length ? coverageSelection.interfaceNames : topology.customerWifi.map((item) => item.name);
  const coverage = analyzeHotspotCoverage(topology, selectedNames);
  const managementRadio = topology.managementWifi[0];
  const customerRadioName = coverage.selected.map((item) => item.name).join(", ");
  const customerBridge = coverage.targetBridge;
  const managementBridge = managementRadio?.bridge ?? "";
  if (!coverage.valid) {
    changes.push({ resource: "hotspot-wifi-selection", action: "review", desiredData: { selectedInterfaces: selectedNames, errors: coverage.errors }, command: { method: "MANUAL_BLOCKER", reason: coverage.errors.join(" ") }, destructive: false });
  }
  if (coverage.requiresSeparation) {
    changes.push({ resource: "hotspot-ssid-separation", action: "review", desiredData: { selectedInterfaces: selectedNames, currentBridge: customerBridge, requiredDesign: "Dedicated bridge or VLAN with separate IP, DHCP and firewall policy" }, command: { method: "MANUAL_BLOCKER", reason: coverage.warnings.join(" ") }, destructive: true });
  }
  if (coverage.hotspotDeviceModeAllowed !== true) {
    const reason = coverage.hotspotDeviceModeAllowed === false ? "RouterOS system/device-mode currently reports hotspot=false. Enable HotSpot in RouterOS device-mode using the required physical confirmation, then rediscover before approval." : "RouterOS device-mode permission could not be verified. Refresh discovery and resolve the /system/device-mode error before approval.";
    changes.push({ resource: "system/device-mode", action: "review", desiredData: { hotspot: true, current: topology.deviceMode?.hotspot ?? "unavailable", physicalConfirmationRequired: true }, command: { method: "MANUAL_BLOCKER", reason }, destructive: false });
  }
  const proxyAllowed = [true, "true", "yes"].includes(topology.deviceMode?.proxy as boolean | string);
  if (!proxyAllowed) {
    changes.push({ resource: "system/device-mode", action: "review", currentData: { proxy: topology.deviceMode?.proxy ?? "unavailable" }, desiredData: { proxy: true, physicalConfirmationRequired: true }, command: { method: "MANUAL_BLOCKER", reason: "RouterOS device-mode proxy permission is required for HotSpot walled-garden rules. Enable proxy=yes with physical confirmation, then rediscover before accepting captive-portal payments." }, destructive: false });
  }
  const provisioningGroup = userGroups.find((item) => String(item.name ?? "").startsWith("jaytech-provision-"));
  if (provisioningGroup) {
    const policies = new Set(String(provisioningGroup.policy ?? "").split(",").map((item) => item.trim()).filter((item) => item && !item.startsWith("!")));
    const missingPolicies = ["read", "write", "policy", "test", "sensitive", "api", "rest-api"].filter((policy) => !policies.has(policy));
    if (missingPolicies.length) {
      changes.push({ resource: "routeros-provisioning-permissions", action: "review", currentData: { group: provisioningGroup.name, policy: provisioningGroup.policy }, desiredData: { group: provisioningGroup.name, requiredPolicies: ["read", "write", "policy", "test", "sensitive", "api", "rest-api"], missingPolicies }, command: { method: "MANUAL_BLOCKER", reason: `The dedicated RouterOS provisioning group is missing ${missingPolicies.join(", ")}. Portal files are transferred through authenticated HTTPS REST; FTP login is not required and its service should remain disabled.` }, destructive: false });
    }
  }

  const existingCustomerAddress = customerBridge ? addresses.find((item) => item.interface === customerBridge && item.dynamic !== "true") : undefined;
  if (customerBridge && !addresses.some((item) => item.address === "10.50.0.1/24" && item.interface === customerBridge)) {
    changes.push(existingCustomerAddress?.[".id"]
      ? { resource: "ip/address", action: "update", currentData: existingCustomerAddress, desiredData: { address: "10.50.0.1/24", interface: customerBridge, comment: "JayTech customer gateway" }, command: { method: "PATCH", path: "ip/address", id: existingCustomerAddress[".id"] }, rollback: { method: "PATCH", path: "ip/address", id: existingCustomerAddress[".id"], data: existingCustomerAddress }, destructive: true }
      : { resource: "ip/address", action: "create", desiredData: { address: "10.50.0.1/24", interface: customerBridge }, command: { method: "PUT", path: "ip/address" }, rollback: { method: "DELETE", lookup: { address: "10.50.0.1/24" } }, destructive: false });
  }
  if (customerBridge && !dhcpServers.some((item) => item.interface === customerBridge)) {
    changes.push({ resource: "ip/pool", action: "create", desiredData: { name: "pool-hotspot", ranges: "10.50.0.10-10.50.0.250" }, command: { method: "PUT", path: "ip/pool" }, destructive: false });
    changes.push({ resource: "ip/dhcp-server", action: "create", desiredData: { name: "dhcp-hotspot", interface: customerBridge, "address-pool": "pool-hotspot", disabled: "no" }, command: { method: "PUT", path: "ip/dhcp-server" }, destructive: false });
    changes.push({ resource: "ip/dhcp-server/network", action: "create", desiredData: { address: "10.50.0.0/24", gateway: "10.50.0.1", "dns-server": "10.50.0.1" }, command: { method: "PUT", path: "ip/dhcp-server/network" }, destructive: false });
  }
  if (!hotspotUserProfiles.some((item) => item.name === "trial-20m")) {
    changes.push({ resource: "ip/hotspot/user/profile", action: "create", desiredData: { name: "trial-20m", "rate-limit": "1M/3M", "shared-users": "1" }, command: { method: "PUT", path: "ip/hotspot/user/profile" }, rollback: { method: "DELETE", lookup: { name: "trial-20m" } }, destructive: false });
  }
  if (!hotspotUserProfiles.some((item) => item.name === "home-connect-100gb")) {
    changes.push({
      resource: "ip/hotspot/user/profile",
      action: "create",
      desiredData: { name: "home-connect-100gb", "rate-limit": "3M/10M", "shared-users": "3" },
      command: { method: "PUT", path: "ip/hotspot/user/profile" },
      rollback: { method: "DELETE", lookup: { name: "home-connect-100gb" } },
      destructive: false,
    });
  }
  const certificate = certificates.find((item) => item.name && String(item["key-usage"] ?? "").includes("tls-server") && [true, "true", "yes"].includes(item["private-key"] as boolean | string) && ![true, "true", "yes"].includes(item.invalid as boolean | string));
  if (!certificate) {
    changes.push({ resource: "hotspot-certificate", action: "review", desiredData: { requirement: "Trusted certificate with private key for native HTTPS HotSpot login" }, command: { method: "MANUAL_BLOCKER", reason: "Install/select a trusted RouterOS certificate in WinBox, run discovery again, then generate a new plan." }, destructive: false });
  }
  const desiredHotspotProfile = { name: "jaytech-hotspot", "hotspot-address": "10.50.0.1", "login-by": trialPolicy.enabled ? "https,cookie,trial" : "https,cookie", "trial-uptime-limit": `${trialPolicy.durationMinutes}m`, "trial-uptime-reset": `${trialPolicy.repeatAfterDays}d`, "trial-user-profile": "trial-20m", "use-radius": "no", ...(certificate ? { "ssl-certificate": String(certificate.name) } : {}) };
  const existingHotspotProfile = hotspotProfiles.find((item) => item.name === "jaytech-hotspot");
  const existingCustomerHotspot = customerBridge ? hotspotServers.find((item) => item.interface === customerBridge) : undefined;
  const topologyAllowsSharedHotspot = Boolean(customerBridge && coverage.valid && !coverage.requiresSeparation && coverage.hotspotDeviceModeAllowed === true);
  if (!existingHotspotProfile && certificate && topologyAllowsSharedHotspot) {
    changes.push({ resource: "ip/hotspot/profile", action: "create", desiredData: desiredHotspotProfile, command: { method: "PUT", path: "ip/hotspot/profile" }, destructive: false });
  } else if (existingHotspotProfile && (String(existingHotspotProfile["login-by"] ?? "") !== desiredHotspotProfile["login-by"] || String(existingHotspotProfile["trial-uptime-limit"] ?? "") !== desiredHotspotProfile["trial-uptime-limit"] || String(existingHotspotProfile["trial-uptime-reset"] ?? "") !== desiredHotspotProfile["trial-uptime-reset"] || (certificate && String(existingHotspotProfile["ssl-certificate"] ?? "") !== certificate.name))) {
    changes.push({ resource: "ip/hotspot/profile", action: "update", currentData: existingHotspotProfile, desiredData: desiredHotspotProfile, command: { method: "PATCH", path: "ip/hotspot/profile", id: existingHotspotProfile[".id"] }, destructive: false });
  }
  if (topologyAllowsSharedHotspot && !existingCustomerHotspot && (existingHotspotProfile || certificate)) {
    const existingDhcp = dhcpServers.find((item) => item.interface === customerBridge);
    changes.push({ resource: "ip/hotspot", action: "create", desiredData: { name: "hotspot-main", interface: customerBridge, "address-pool": String(existingDhcp?.["address-pool"] ?? "pool-hotspot"), profile: "jaytech-hotspot", disabled: "no" }, command: { method: "PUT", path: "ip/hotspot" }, destructive: false });
  }
  if (topologyAllowsSharedHotspot && certificate && existingCustomerHotspot && existingCustomerHotspot.profile !== "jaytech-hotspot") {
    if (existingCustomerHotspot[".id"]) {
      changes.push({ resource: "ip/hotspot", action: "update", currentData: existingCustomerHotspot, desiredData: { profile: "jaytech-hotspot" }, command: { method: "PATCH", path: "ip/hotspot", id: existingCustomerHotspot[".id"] }, rollback: { method: "PATCH", path: "ip/hotspot", id: existingCustomerHotspot[".id"], data: { profile: existingCustomerHotspot.profile } }, destructive: true });
    } else {
      changes.push({ resource: "ip/hotspot-profile-attachment", action: "review", currentData: existingCustomerHotspot, desiredData: { profile: "jaytech-hotspot" }, command: { method: "MANUAL_BLOCKER", reason: "The existing customer HotSpot server has no RouterOS record id, so its profile cannot be updated safely. Rediscover before approval." }, destructive: false });
    }
  }
  if (!natRules.some((item) => item.chain === "srcnat" && item.action === "masquerade" && (item["src-address"] === "10.50.0.0/24" || !item["src-address"]))) {
    changes.push({ resource: "ip/firewall/nat", action: "create", desiredData: { chain: "srcnat", "src-address": "10.50.0.0/24", "out-interface": "ether1", action: "masquerade", comment: "JayTech customer NAT" }, command: { method: "PUT", path: "ip/firewall/nat" }, destructive: false });
  }
  if (!firewallRules.some((item) => item.chain === "forward" && /drop|reject/.test(String(item.action)) && (item["src-address"] === "10.50.0.0/24" || item["in-interface"] === customerBridge) && item["dst-address"] === "192.168.99.0/24")) {
    changes.push({ resource: "ip/firewall/filter", action: "create", desiredData: { chain: "forward", "src-address": "10.50.0.0/24", "dst-address": "192.168.99.0/24", action: "drop", comment: "JayTech isolate customers from management" }, command: { method: "PUT", path: "ip/firewall/filter" }, rollback: { method: "DELETE", lookup: { comment: "JayTech isolate customers from management" } }, destructive: false });
  }
  // Keep captive access host-specific. Paystack's current InlineJS names all
  // three Paystack origins below; avoid provider-wide wildcards.
  for (const host of [portalHost, "checkout.paystack.com", "js.paystack.co", "api.paystack.co", "paystack.com"]) {
    if (!walledGarden.some((item) => item["dst-host"] === host && item.action !== "deny")) {
      changes.push({ resource: "ip/hotspot/walled-garden", action: "create", desiredData: { "dst-host": host, action: "allow", comment: "JayTech captive portal checkout" }, command: { method: "PUT", path: "ip/hotspot/walled-garden" }, rollback: { method: "DELETE", lookup: { "dst-host": host } }, destructive: false });
    }
  }

  changes.push({
    resource: "management-access",
    action: "review",
    desiredData: { isolatedPathRequired: true, preservedManagementRadio: managementRadio?.name ?? "unknown", preservedManagementSsid: managementRadio?.ssid ?? "unknown", preservedManagementBridge: managementBridge || "unknown", selectedCustomerRadios: customerRadioName || "none", customerBridge: customerBridge ?? "unresolved" },
    command: { method: "MANUAL_APPROVAL", reason: "Confirm the active management radio/bridge remains unchanged and verify alternate access before applying customer-network changes." },
    destructive: true,
  });
  return changes;
}
