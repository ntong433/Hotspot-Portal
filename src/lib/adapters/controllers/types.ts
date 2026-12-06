import type { ControllerAuthMode, ControllerType, DeviceCapability, DeviceRole, DeviceVendor } from "@/generated/prisma/client";

export type ControllerAdapterErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_CONFIG"
  | "AUTH_FAILED"
  | "REQUEST_FAILED"
  | "UNSUPPORTED_CONTROLLER";

export class ControllerAdapterError extends Error {
  constructor(
    public readonly code: ControllerAdapterErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ControllerAdapterError";
  }
}

export type ControllerConfigInput = {
  id: string;
  baseUrl: string;
  externalOrgId?: string | null;
  authMode: ControllerAuthMode;
  credentials: Record<string, unknown>;
};

export type ControllerTestResult = {
  reachable: boolean;
  siteCount: number;
  deviceCount?: number;
  controllerVersion?: string | null;
  message: string;
};

export type SyncedControllerDevice = {
  externalId: string;
  name: string;
  macAddress: string;
  model: string | null;
  ipAddress: string | null;
  firmwareVersion: string | null;
  online: boolean;
  deviceRole: DeviceRole;
  vendorType: DeviceVendor;
  capabilities: DeviceCapability[];
  ssids: string[];
  channel: string | null;
  connectedClients: number | null;
  uptimeSeconds: number | null;
  siteIdExternal?: string | null;
  siteName?: string | null;
  raw: Record<string, unknown>;
};

export interface VendorControllerAdapter {
  readonly controllerType: ControllerType;
  readonly displayName: string;
  testConnection(config: ControllerConfigInput): Promise<ControllerTestResult>;
  syncDevices(config: ControllerConfigInput): Promise<SyncedControllerDevice[]>;
  rebootDevice?(
    config: ControllerConfigInput,
    externalDeviceId: string,
    context?: { siteIdExternal?: string | null; macAddress?: string | null },
  ): Promise<{ ok: boolean; message: string }>;
}
