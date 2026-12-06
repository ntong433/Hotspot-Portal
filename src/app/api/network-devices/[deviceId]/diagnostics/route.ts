import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(_request: Request, { params }: { params: Promise<{ deviceId: string }> }) {
  const admin = await getAdmin();
  if (!admin?.tenantId) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { deviceId } = await params;
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { site: true, router: { include: { interfaces: { orderBy: { name: "asc" } }, metricSamples: { orderBy: { capturedAt: "desc" }, take: 1 } } } } });
  if (!device?.router) return NextResponse.json({ error: "Device not found" }, { status: 404 });
  const report = {
    generatedAt: new Date().toISOString(),
    tenant: { id: admin.tenantId, name: admin.tenant?.name },
    site: { id: device.site.id, name: device.site.name },
    device: { id: device.id, name: device.name, vendor: device.vendor, model: device.model, serialNumber: device.serialNumber, firmwareVersion: device.firmwareVersion, operatingState: device.operatingState, lastSeenAt: device.lastSeenAt },
    router: { identity: device.router.identity, status: device.router.status, version: device.router.firmwareVersion, model: device.router.model, uptimeSeconds: device.router.uptimeSeconds?.toString(), cpuLoadPercent: device.router.cpuLoadPercent, freeMemoryBytes: device.router.freeMemoryBytes?.toString(), temperatureC: device.router.temperatureC, lastError: device.router.lastError },
    interfaces: device.router.interfaces.map((item) => ({ name: item.name, type: item.type, macAddress: item.macAddress, running: item.running, disabled: item.disabled, rxBytes: item.rxBytes.toString(), txBytes: item.txBytes.toString(), ssid: item.ssid, band: item.band, channel: item.channel, observedAt: item.observedAt })),
    latestMonitoringSample: device.router.metricSamples[0] ? serializeBigInts(device.router.metricSamples[0]) : null,
  };
  return new NextResponse(JSON.stringify(report, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="jaytech-${safeFilename(device.name)}-diagnostics.json"`, "Cache-Control": "no-store" } });
}

function serializeBigInts<T>(value: T): unknown { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)); }
function safeFilename(value: string) { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "router"; }
