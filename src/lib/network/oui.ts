import type { DeviceVendor } from "@/generated/prisma/client";

export type OuiVendorMatch = {
  vendorName: string;
  deviceVendor: DeviceVendor;
  ouiPrefix: string;
};

const OUI_ENTRIES: ReadonlyArray<{ prefix: string; vendorName: string; deviceVendor: DeviceVendor }> = [
  // TP-Link (CPE210 / Pharos / Omada / JetStream)
  { prefix: "00:27:19", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "14:CC:20", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "14:EB:B6", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "18:A6:F7", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "1C:3B:F3", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "30:B5:C2", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "3C:52:A1", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "50:C7:BF", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "54:AF:97", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "60:E3:27", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "64:70:02", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "6C:5A:B0", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "74:DA:88", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "84:16:F9", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "90:F6:52", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "98:DA:C4", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "A0:F3:C1", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "AC:84:C6", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "B0:4E:26", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "B0:95:75", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "B4:B0:24", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "C0:06:C3", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "C0:25:E9", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "C4:E9:84", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "D8:07:B6", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "D8:47:32", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "E4:C3:2A", vendorName: "TP-Link", deviceVendor: "TPLINK_OMADA" },
  { prefix: "E8:94:F6", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "EC:08:6B", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "F4:F2:6D", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },
  { prefix: "F8:1A:67", vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" },

  // Grandstream (GWN APs & Switches)
  { prefix: "00:0B:82", vendorName: "Grandstream", deviceVendor: "GRANDSTREAM_GWN" },
  { prefix: "C0:74:AD", vendorName: "Grandstream", deviceVendor: "GRANDSTREAM_GWN" },
  { prefix: "EC:74:D7", vendorName: "Grandstream", deviceVendor: "GRANDSTREAM_GWN" },

  // MikroTik (RouterBOARD / CRS / SXT / mANTBox / RB5009 / CCR)
  { prefix: "00:0C:42", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "08:55:31", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "18:FD:74", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "2C:C8:1B", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "48:8F:5A", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "48:A9:8A", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "4C:5E:0C", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "64:D1:54", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "6C:3B:6B", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "74:4D:28", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "78:9A:18", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "B8:69:F4", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "C4:AD:34", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "CC:2D:E0", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "D4:01:C3", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "D4:CA:6D", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "DC:2C:6E", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "E4:8D:8C", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },
  { prefix: "F4:1E:57", vendorName: "MikroTik", deviceVendor: "MIKROTIK" },

  // Ubiquiti (UniFi / airMAX / LiteBeam / PowerBeam)
  { prefix: "00:15:6D", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "00:27:22", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "04:18:D6", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "18:E8:29", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "24:5A:4C", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "24:A4:3C", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "44:D9:E7", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "68:72:51", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "68:D7:9A", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "70:A7:41", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "74:83:C2", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "74:AC:B9", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "78:45:58", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "78:8A:20", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "80:2A:A8", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "9C:05:D6", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "AC:8B:A9", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "B4:FB:E4", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "D0:21:F9", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "DC:9F:DB", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "E0:63:DA", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "F0:9F:C2", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },
  { prefix: "FC:EC:DA", vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" },

  // Ruijie / Reyee
  { prefix: "00:1A:A9", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "00:74:9C", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "14:14:4B", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "30:0D:9E", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "58:69:6C", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "80:05:88", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "B4:43:26", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "C4:70:AB", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },
  { prefix: "EC:B9:70", vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" },

  // Cambium Networks
  { prefix: "00:04:56", vendorName: "Cambium", deviceVendor: "GENERIC_SNMP" },
  { prefix: "58:C1:7A", vendorName: "Cambium", deviceVendor: "GENERIC_SNMP" },
  { prefix: "BC:E6:7C", vendorName: "Cambium", deviceVendor: "GENERIC_SNMP" },

  // Mimosa Networks
  { prefix: "20:B5:C6", vendorName: "Mimosa", deviceVendor: "GENERIC_SNMP" },
];

const OUI_MAP = new Map<string, OuiVendorMatch>(
  OUI_ENTRIES.map((entry) => [
    entry.prefix,
    { vendorName: entry.vendorName, deviceVendor: entry.deviceVendor, ouiPrefix: entry.prefix },
  ]),
);

export function normalizeMacUppercase(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^a-fA-F0-9]/g, "").toUpperCase();
  if (cleaned.length !== 12) return null;
  return cleaned.match(/.{2}/g)?.join(":") ?? null;
}

export function lookupOuiVendor(mac?: string | null): OuiVendorMatch | null {
  const normalized = normalizeMacUppercase(mac);
  if (!normalized) return null;
  const prefix = normalized.slice(0, 8);
  return OUI_MAP.get(prefix) ?? null;
}

export function inferVendorFromDiscovery(input: {
  macAddress?: string | null;
  platform?: string | null;
  identity?: string | null;
  systemDescription?: string | null;
}): { vendorName: string; deviceVendor: DeviceVendor } | null {
  const haystack = `${input.platform ?? ""} ${input.identity ?? ""} ${input.systemDescription ?? ""}`.toLowerCase();

  if (haystack.includes("mikrotik") || haystack.includes("routeros")) {
    return { vendorName: "MikroTik", deviceVendor: "MIKROTIK" };
  }
  if (haystack.includes("grandstream") || /\bgwn\d{3,4}\b/i.test(haystack)) {
    return { vendorName: "Grandstream", deviceVendor: "GRANDSTREAM_GWN" };
  }
  if (haystack.includes("omada") || /\beap\d{3}/i.test(haystack) || haystack.includes("jetstream")) {
    return { vendorName: "TP-Link Omada", deviceVendor: "TPLINK_OMADA" };
  }
  if (haystack.includes("pharos") || /\bcpe\d{3}\b/i.test(haystack) || haystack.includes("tp-link")) {
    return { vendorName: "TP-Link", deviceVendor: "TPLINK_PHAROS" };
  }
  if (haystack.includes("ubiquiti") || haystack.includes("unifi") || haystack.includes("litebeam") || haystack.includes("airmax")) {
    return { vendorName: "Ubiquiti", deviceVendor: "UBIQUITI" };
  }
  if (haystack.includes("ruijie") || haystack.includes("reyee")) {
    return { vendorName: "Ruijie", deviceVendor: "GENERIC_SNMP" };
  }
  if (haystack.includes("cambium") || haystack.includes("epmp") || haystack.includes("cnpilot")) {
    return { vendorName: "Cambium", deviceVendor: "GENERIC_SNMP" };
  }
  if (haystack.includes("mimosa")) {
    return { vendorName: "Mimosa", deviceVendor: "GENERIC_SNMP" };
  }

  const oui = lookupOuiVendor(input.macAddress);
  if (oui) {
    return { vendorName: oui.vendorName, deviceVendor: oui.deviceVendor };
  }
  return null;
}
