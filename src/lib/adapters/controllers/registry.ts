import type { ControllerType, DeviceType, Prisma } from "@/generated/prisma/client";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { sanitizeRouterOsJson } from "@/lib/routeros-normalize";
import { grandstreamGwnCloudAdapter, grandstreamGwnManagerAdapter } from "./grandstream";
import { omadaControllerAdapter } from "./omada";
import {
  ControllerAdapterError,
  type ControllerConfigInput,
  type ControllerTestResult,
  type SyncedControllerDevice,
  type VendorControllerAdapter,
} from "./types";

export {
  ControllerAdapterError,
  type ControllerAdapterErrorCode,
  type ControllerConfigInput,
  type ControllerTestResult,
  type SyncedControllerDevice,
  type VendorControllerAdapter,
} from "./types";
export { clearOmadaTokenCache, OmadaControllerAdapter, omadaControllerAdapter } from "./omada";
export {
  clearGrandstreamTokenCache,
  grandstreamGwnCloudAdapter,
  grandstreamGwnControllerAdapter,
  grandstreamGwnManagerAdapter,
  GrandstreamGwnControllerAdapter,
} from "./grandstream";

export function getControllerAdapter(controllerType: ControllerType | string): VendorControllerAdapter {
  switch (controllerType) {
    case "OMADA_OPENAPI":
      return omadaControllerAdapter;
    case "GWN_CLOUD":
      return grandstreamGwnCloudAdapter;
    case "GWN_MANAGER":
      return grandstreamGwnManagerAdapter;
    default:
      throw new ControllerAdapterError(
        "UNSUPPORTED_CONTROLLER",
        `Unsupported vendor controller type '${String(controllerType)}'.`,
      );
  }
}

function decryptControllerConfig(controller: {
  id: string;
  baseUrl: string;
  externalOrgId: string | null;
  authMode: ControllerConfigInput["authMode"];
  encryptedCredentials: string;
}): ControllerConfigInput {
  const plaintext = decryptSecret(controller.encryptedCredentials, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const parsed = JSON.parse(plaintext) as Record<string, unknown>;
  return {
    id: controller.id,
    baseUrl: controller.baseUrl,
    externalOrgId: controller.externalOrgId,
    authMode: controller.authMode,
    credentials: parsed,
  };
}

function mapRoleToDeviceType(role: SyncedControllerDevice["deviceRole"]): DeviceType {
  switch (role) {
    case "SWITCH":
      return "SWITCH";
    case "GATEWAY_STANDALONE":
    case "GATEWAY_COMPOSITE":
      return "ROUTER";
    case "CPE_BRIDGE":
    case "CPE_PPPOE":
      return "CPE";
    case "ACCESS_POINT":
    default:
      return "ACCESS_POINT";
  }
}

export async function testNetworkControllerConnection(
  controllerId: string,
  tenantId: string,
): Promise<ControllerTestResult> {
  const controller = await db.networkController.findFirstOrThrow({
    where: { id: controllerId, tenantId },
  });
  const adapter = getControllerAdapter(controller.controllerType);
  const config = decryptControllerConfig(controller);

  try {
    const result = await adapter.testConnection(config);
    await db.networkController.update({
      where: { id: controller.id },
      data: {
        status: result.reachable ? "ONLINE" : "DEGRADED",
        lastError: null,
      },
    });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : String(error);
    await db.networkController.update({
      where: { id: controller.id },
      data: { status: "OFFLINE", lastError: message },
    });
    throw error;
  }
}

export async function syncNetworkController(controllerId: string, tenantId: string) {
  const controller = await db.networkController.findFirstOrThrow({
    where: { id: controllerId, tenantId },
  });
  const adapter = getControllerAdapter(controller.controllerType);
  const config = decryptControllerConfig(controller);
  const observedAt = new Date();

  try {
    const syncedDevices = await adapter.syncDevices(config);

    let fallbackSiteId = controller.siteId;
    if (!fallbackSiteId) {
      const firstSite = await db.site.findFirst({
        where: { tenantId: controller.tenantId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (!firstSite) {
        throw new ControllerAdapterError("INVALID_CONFIG", "Create at least one Site before syncing controller devices");
      }
      fallbackSiteId = firstSite.id;
    }

    let created = 0;
    let updated = 0;

    for (const dev of syncedDevices) {
      const existing = await db.networkDevice.findFirst({
        where: { tenantId: controller.tenantId, macAddress: dev.macAddress },
      });

      let deviceId: string;
      if (existing) {
        await db.networkDevice.update({
          where: { id: existing.id },
          data: {
            controllerId: controller.id,
            name: existing.name || dev.name,
            vendor: dev.vendorType,
            vendorType: dev.vendorType,
            deviceRole: dev.deviceRole,
            deviceCapabilities: [...new Set([...existing.deviceCapabilities, ...dev.capabilities])],
            model: dev.model ?? existing.model,
            managementIp: dev.ipAddress ?? existing.managementIp,
            firmwareVersion: dev.firmwareVersion ?? existing.firmwareVersion,
            operatingState: dev.online ? "ONLINE" : "OFFLINE",
            adoptionStatus: "ADOPTED",
            ...(dev.online ? { lastSeenAt: observedAt } : {}),
          },
        });
        deviceId = existing.id;
        updated += 1;
      } else {
        const createdDevice = await db.networkDevice.create({
          data: {
            tenantId: controller.tenantId,
            siteId: fallbackSiteId,
            controllerId: controller.id,
            name: dev.name,
            type: mapRoleToDeviceType(dev.deviceRole),
            deviceRole: dev.deviceRole,
            vendor: dev.vendorType,
            vendorType: dev.vendorType,
            model: dev.model,
            macAddress: dev.macAddress,
            managementIp: dev.ipAddress,
            managementProtocol: controller.controllerType,
            firmwareVersion: dev.firmwareVersion,
            operatingState: dev.online ? "ONLINE" : "OFFLINE",
            adoptionStatus: "ADOPTED",
            deviceCapabilities: dev.capabilities,
            lastSeenAt: dev.online ? observedAt : null,
          },
        });
        deviceId = createdDevice.id;
        created += 1;
      }

      await db.deviceTelemetrySample.create({
        data: {
          tenantId: controller.tenantId,
          deviceId,
          source: "CONTROLLER",
          reachable: dev.online,
          uptimeSeconds: dev.uptimeSeconds !== null ? BigInt(dev.uptimeSeconds) : null,
          connectedClients: dev.connectedClients,
          wirelessMetrics: sanitizeRouterOsJson({
            ssids: dev.ssids,
            channel: dev.channel,
            connectedClients: dev.connectedClients,
            siteName: dev.siteName,
            siteIdExternal: dev.siteIdExternal,
            externalId: dev.externalId,
            controllerType: controller.controllerType,
          }) as Prisma.InputJsonValue,
          rawMetrics: sanitizeRouterOsJson({
            model: dev.model,
            firmwareVersion: dev.firmwareVersion,
            ipAddress: dev.ipAddress,
          }) as Prisma.InputJsonValue,
          capturedAt: observedAt,
        },
      });

      // Mark any matching adoption candidate as ADOPTED automatically
      await db.cpeAdoptionCandidate.updateMany({
        where: {
          tenantId: controller.tenantId,
          macAddress: dev.macAddress,
          status: { in: ["DISCOVERED", "PENDING_ADOPTION"] },
        },
        data: { status: "ADOPTED", adoptedDeviceId: deviceId },
      });
    }

    await db.networkController.update({
      where: { id: controller.id },
      data: {
        status: "ONLINE",
        lastSyncAt: observedAt,
        lastError: null,
      },
    });

    return {
      synced: syncedDevices.length,
      created,
      updated,
      observedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : String(error);
    await db.networkController.update({
      where: { id: controller.id },
      data: {
        status: "OFFLINE",
        lastError: message,
      },
    });
    throw error;
  }
}

export async function rebootControllerManagedDevice(
  controllerId: string,
  tenantId: string,
  device: { macAddress: string; externalId?: string | null; siteIdExternal?: string | null },
) {
  const controller = await db.networkController.findFirstOrThrow({
    where: { id: controllerId, tenantId },
  });
  const adapter = getControllerAdapter(controller.controllerType);
  if (!adapter.rebootDevice) {
    throw new ControllerAdapterError("NOT_CONFIGURED", `${adapter.displayName} does not support remote AP reboot`);
  }
  const config = decryptControllerConfig(controller);
  return adapter.rebootDevice(config, device.externalId || device.macAddress, {
    siteIdExternal: device.siteIdExternal,
    macAddress: device.macAddress,
  });
}
