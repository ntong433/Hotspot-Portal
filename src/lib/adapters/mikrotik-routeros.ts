import "server-only";
import type { Router } from "@/generated/prisma/client";
import { RouterOsClient, type RouterOsRecord } from "@/lib/routeros";
import { adapterCatalog, assertCapability, type AdapterHealth, type DeviceCapability, type DeviceIdentity, type RouterAdapter } from "./contracts";

export class MikroTikRouterOsAdapter implements RouterAdapter {
  readonly manifest = adapterCatalog[0];
  private readonly client: RouterOsClient;

  constructor(router: Router) {
    this.client = new RouterOsClient(router);
  }

  hasCapability(capability: DeviceCapability) {
    return this.manifest.capabilities.includes(capability);
  }

  async health(): Promise<AdapterHealth> {
    const started = Date.now();
    try {
      const { resource } = await this.client.testConnection();
      return { healthy: true, checkedAt: new Date(), latencyMs: Date.now() - started, firmwareVersion: String(resource.version ?? "") };
    } catch (error) {
      return { healthy: false, checkedAt: new Date(), latencyMs: Date.now() - started, errorCode: "ROUTEROS_CONNECTION_FAILED", message: error instanceof Error ? error.message : String(error) };
    }
  }

  async identify(): Promise<DeviceIdentity> {
    assertCapability(this.manifest, "DEVICE_DISCOVERY");
    const { identity, resource, routerboard } = await this.client.testConnection();
    return {
      identity: String(identity.name ?? "MikroTik"),
      vendor: "MIKROTIK",
      model: optionalString(resource["board-name"]),
      serialNumber: optionalString(routerboard["serial-number"] ?? resource["serial-number"]),
      firmwareVersion: optionalString(resource.version),
    };
  }

  async discover() {
    assertCapability(this.manifest, "DEVICE_DISCOVERY");
    return this.client.discover() as Promise<Record<string, unknown>>;
  }

  backup(name: string) {
    assertCapability(this.manifest, "CONFIG_BACKUP");
    return this.client.createBackup(name);
  }

  async listInterfaces(): Promise<RouterOsRecord[]> {
    return this.client.request<RouterOsRecord[]>("interface");
  }
}

function optionalString(value: unknown) {
  return value === undefined || value === null || value === "" ? undefined : String(value);
}
