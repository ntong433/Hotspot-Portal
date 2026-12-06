import { db } from "@/lib/db";
import { routerWithCredential } from "@/lib/router-credentials";
import { RouterOsClient, type RouterOsRecord } from "@/lib/routeros";
import { routerOsRecords } from "@/lib/routeros-normalize";

type HotspotPlanPolicy = {
  routerProfileName: string;
  uploadKbps: number;
  downloadKbps: number;
  simultaneousDevices: number;
};

export async function assertHotspotPlanProvisionable(tenantId: string, plan: HotspotPlanPolicy) {
  const router = await db.router.findFirst({
    where: { tenantId },
    orderBy: { lastSeenAt: "desc" },
  });
  if (!router) throw new Error("No HotSpot router is registered");

  if (["ONLINE", "DEGRADED"].includes(router.status)) {
    try {
      const client = new RouterOsClient(await routerWithCredential(router.id, tenantId, "PROVISIONING"));
      const profiles = await client.request<RouterOsRecord[]>("ip/hotspot/user/profile");
      assertProfileMatchesPlan(profiles, plan);
      return router.id;
    } catch (error) {
      if (!isTransientRouterConnectivityError(error)) throw error;
    }
  }

  // Public checkout must survive a temporary loss of the private management
  // path. Only a recent successful discovery containing the exact approved
  // profile can be used; fulfilment verifies the live profile again before it
  // creates the RouterOS account.
  const snapshots = await db.routerSnapshot.findMany({
    where: {
      tenantId,
      routerId: router.id,
      kind: "FULL_DISCOVERY",
      collectedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60_000) },
    },
    orderBy: { collectedAt: "desc" },
    take: 100,
    select: { data: true },
  });
  for (const snapshot of snapshots) {
    const data = snapshot.data && typeof snapshot.data === "object" && !Array.isArray(snapshot.data)
      ? snapshot.data as Record<string, unknown>
      : {};
    const profiles = routerOsRecords(data.hotspotUserProfiles);
    if (!profiles.some((item) => item.name === plan.routerProfileName)) continue;
    assertProfileMatchesPlan(profiles, plan);
    return router.id;
  }

  throw new Error(`No recent verified RouterOS profile '${plan.routerProfileName}' is available`);
}

export function assertProfileMatchesPlan(profiles: RouterOsRecord[], plan: HotspotPlanPolicy) {
  const profile = profiles.find((item) => item.name === plan.routerProfileName);
  if (!profile) throw new Error(`RouterOS profile '${plan.routerProfileName}' has not been deployed`);
  if (Number(profile["shared-users"] ?? 1) !== plan.simultaneousDevices) throw new Error(`RouterOS profile '${plan.routerProfileName}' has the wrong device limit`);

  const ratePair = String(profile["rate-limit"] ?? "").trim().split(/\s+/)[0];
  const [upload, download = upload] = ratePair.split("/");
  if (routerRateKbps(upload) !== plan.uploadKbps || routerRateKbps(download) !== plan.downloadKbps) {
    throw new Error(`RouterOS profile '${plan.routerProfileName}' does not match the plan speed`);
  }
}

function isTransientRouterConnectivityError(error: unknown) {
  if (!(error instanceof Error)) return false;
  return /timed out|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|socket hang up|socket disconnected|network is unreachable|secure TLS connection|connect E/i.test(error.message);
}

function routerRateKbps(value: string | undefined) {
  const match = value?.match(/^(\d+(?:\.\d+)?)([kKmMgG]?)$/);
  if (!match) return Number.NaN;
  const unit = match[2].toLowerCase();
  return Number(match[1]) * (unit === "g" ? 1_000_000 : unit === "m" ? 1_000 : unit === "k" ? 1 : 0.001);
}
