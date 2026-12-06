import {
  NetworkAdapterError,
  type ActiveHotspotSessionRecord,
  type DiscoveredCapabilitiesResult,
  type HotspotUsageSyncResult,
  type NetworkConnectionResult,
  type NetworkEnforcementAdapter,
  type ProvisionedHotspotUser,
  type ProvisionHotspotUserInput,
  type RenewHotspotUserInput,
  type RevokeHotspotUserInput,
  type RouterConnectionTarget,
  type SuspendHotspotUserInput,
  type UnsuspendHotspotUserInput,
} from "./types";

function notConfigured(operation: string): never {
  throw new NetworkAdapterError(
    "NOT_CONFIGURED",
    `FreeRADIUS / CoA enforcement adapter is not configured for '${operation}'. Deploy and verify a tenant FreeRADIUS NAS service before enabling Tier 3 RADIUS enforcement.`,
  );
}

export class RadiusNetworkAdapter implements NetworkEnforcementAdapter {
  readonly vendor = "GENERIC_RADIUS" as const;
  readonly displayName = "Generic RADIUS / CoA (Tier 3 Foundation)";

  async testConnection(_router: RouterConnectionTarget): Promise<NetworkConnectionResult> {
    void _router;
    notConfigured("testConnection");
  }

  async provisionHotspotUser(
    _router: RouterConnectionTarget,
    _input: ProvisionHotspotUserInput,
  ): Promise<ProvisionedHotspotUser> {
    void _router;
    void _input;
    notConfigured("provisionHotspotUser");
  }

  async renewHotspotUser(
    _router: RouterConnectionTarget,
    _input: RenewHotspotUserInput,
  ): Promise<ProvisionedHotspotUser> {
    void _router;
    void _input;
    notConfigured("renewHotspotUser");
  }

  async suspendHotspotUser(_router: RouterConnectionTarget, _input: SuspendHotspotUserInput): Promise<void> {
    void _router;
    void _input;
    notConfigured("suspendHotspotUser");
  }

  async unsuspendHotspotUser(_router: RouterConnectionTarget, _input: UnsuspendHotspotUserInput): Promise<void> {
    void _router;
    void _input;
    notConfigured("unsuspendHotspotUser");
  }

  async revokeHotspotUser(_router: RouterConnectionTarget, _input: RevokeHotspotUserInput): Promise<void> {
    void _router;
    void _input;
    notConfigured("revokeHotspotUser");
  }

  async listActiveSessions(_router: RouterConnectionTarget): Promise<ActiveHotspotSessionRecord[]> {
    void _router;
    notConfigured("listActiveSessions");
  }

  async syncUsage(_router: RouterConnectionTarget): Promise<HotspotUsageSyncResult> {
    void _router;
    notConfigured("syncUsage");
  }

  async discoverCapabilities(_router: RouterConnectionTarget): Promise<DiscoveredCapabilitiesResult> {
    void _router;
    notConfigured("discoverCapabilities");
  }
}

export const radiusNetworkAdapter = new RadiusNetworkAdapter();
