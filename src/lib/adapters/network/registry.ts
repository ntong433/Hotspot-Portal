import type { DeviceVendor } from "@/generated/prisma/client";
import { mikrotikNetworkAdapter } from "./mikrotik";
import { radiusNetworkAdapter } from "./radius";
import { NetworkAdapterError, type NetworkEnforcementAdapter } from "./types";

export type {
  ActiveHotspotSessionRecord,
  DiscoveredCapabilitiesResult,
  HotspotUsageSyncResult,
  NetworkAdapterErrorCode,
  NetworkConnectionResult,
  NetworkEnforcementAdapter,
  ProvisionedHotspotUser,
  ProvisionHotspotUserInput,
  RenewHotspotUserInput,
  RevokeHotspotUserInput,
  RouterConnectionTarget,
  SuspendHotspotUserInput,
  UnsuspendHotspotUserInput,
} from "./types";
export { NetworkAdapterError } from "./types";
export { MikroTikNetworkAdapter, mikrotikNetworkAdapter } from "./mikrotik";
export { RadiusNetworkAdapter, radiusNetworkAdapter } from "./radius";

export function getNetworkAdapter(vendorType: DeviceVendor | string | null | undefined): NetworkEnforcementAdapter {
  switch (vendorType) {
    case "MIKROTIK":
      return mikrotikNetworkAdapter;
    case "GENERIC_RADIUS":
      return radiusNetworkAdapter;
    default:
      throw new NetworkAdapterError(
        "UNSUPPORTED_VENDOR",
        `No active network enforcement adapter is configured for vendor '${String(vendorType ?? "UNKNOWN")}'.`,
      );
  }
}
