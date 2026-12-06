import type { DeviceCapability, DeviceRole, DeviceVendor, Router } from "@/generated/prisma/client";
import type { RouterOsRecord } from "@/lib/routeros";

export type NetworkAdapterErrorCode =
  | "NOT_CONFIGURED"
  | "UNSUPPORTED_VENDOR"
  | "CONNECTION_FAILED"
  | "PROVISIONING_FAILED";

export class NetworkAdapterError extends Error {
  constructor(
    public readonly code: NetworkAdapterErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "NetworkAdapterError";
  }
}

export type RouterConnectionTarget = Pick<
  Router,
  "baseUrl" | "apiUsername" | "encryptedPassword" | "encryptedCaPem" | "tlsFingerprint" | "allowSelfSigned"
> & {
  id?: string;
  capabilities?: readonly DeviceCapability[];
  deviceRole?: DeviceRole;
  vendorType?: DeviceVendor;
};

export type NetworkConnectionResult = {
  reachable: boolean;
  identity: string;
  model?: string;
  serialNumber?: string;
  firmwareVersion?: string;
  raw?: Record<string, unknown>;
};

export type ProvisionHotspotUserInput = {
  username: string;
  password: string;
  profile: string;
  sharedUsers: number;
  downloadKbps: number;
  uploadKbps: number;
  quotaBytes: bigint;
  expiresAt: Date;
  voucherId: string;
  limitUptimeSeconds?: number;
  enforceCalendarExpiry?: boolean;
  pendingFirstLogin?: boolean;
};

export type RenewHotspotUserInput = {
  username: string;
  profile: string;
  sharedUsers: number;
  downloadKbps: number;
  uploadKbps: number;
  totalQuotaBytes: bigint;
  expiresAt: Date;
  voucherId: string;
  limitUptimeSeconds?: number;
  enforceCalendarExpiry?: boolean;
  renewalKey?: string;
};

export type SuspendHotspotUserInput = {
  username: string;
  voucherId: string;
  routerUserId?: string | null;
  reason?: string;
};

export type UnsuspendHotspotUserInput = {
  username: string;
  voucherId: string;
  routerUserId?: string | null;
};

export type RevokeHotspotUserInput = {
  username: string;
  voucherId: string;
  routerUserId?: string | null;
  removeScheduler?: boolean;
  reason: string;
};

export type ProvisionedHotspotUser = {
  externalId: string;
  username: string;
  raw?: RouterOsRecord;
};

export type ActiveHotspotSessionRecord = {
  externalSessionId: string;
  username: string;
  macAddress?: string;
  ipAddress?: string;
  uptime?: string;
  sessionTimeLeft?: string;
  loginBy?: string;
  serverName?: string;
  bytesIn: bigint;
  bytesOut: bigint;
  raw: RouterOsRecord;
};

export type HotspotUsageSyncResult = {
  activeSessions: ActiveHotspotSessionRecord[];
  users: RouterOsRecord[];
};

export type DiscoveredCapabilitiesResult = {
  deviceRole: DeviceRole;
  capabilities: DeviceCapability[];
  hasWirelessRadios: boolean;
  hasHotspotServer: boolean;
  hasPppoeServer: boolean;
  snapshot: Record<string, unknown>;
};

export interface NetworkEnforcementAdapter {
  readonly vendor: DeviceVendor;
  readonly displayName: string;
  testConnection(router: RouterConnectionTarget): Promise<NetworkConnectionResult>;
  provisionHotspotUser(
    router: RouterConnectionTarget,
    input: ProvisionHotspotUserInput,
  ): Promise<ProvisionedHotspotUser>;
  renewHotspotUser(
    router: RouterConnectionTarget,
    input: RenewHotspotUserInput,
  ): Promise<ProvisionedHotspotUser>;
  suspendHotspotUser(router: RouterConnectionTarget, input: SuspendHotspotUserInput): Promise<void>;
  unsuspendHotspotUser(router: RouterConnectionTarget, input: UnsuspendHotspotUserInput): Promise<void>;
  revokeHotspotUser(router: RouterConnectionTarget, input: RevokeHotspotUserInput): Promise<void>;
  listActiveSessions(router: RouterConnectionTarget): Promise<ActiveHotspotSessionRecord[]>;
  syncUsage(router: RouterConnectionTarget): Promise<HotspotUsageSyncResult>;
  discoverCapabilities(router: RouterConnectionTarget): Promise<DiscoveredCapabilitiesResult>;
}
