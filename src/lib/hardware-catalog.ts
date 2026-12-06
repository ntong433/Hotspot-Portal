export type HardwareRadioSpecification = {
  label: string;
  band: string;
  generation: string;
  standards: string;
  chains: number;
  antennaGainDbi: number;
  maxDataRateMbps: number;
};

export type HardwareSpecification = {
  productCode: string;
  displayName: string;
  architecture: string;
  cpu: string;
  cpuCores: number;
  cpuFrequencyMhz: number;
  memoryMb: number;
  storageMb: number;
  routerOsLicense: string;
  radios: HardwareRadioSpecification[];
  healthSensors: string[];
  sourceUrl: string;
};

const MANTBOX_AX_15S: HardwareSpecification = {
  productCode: "L22UGS-5HaxD2HaxD-15S",
  displayName: "MikroTik mANTBox ax 15s",
  architecture: "ARM 32-bit",
  cpu: "IPQ-5010",
  cpuCores: 2,
  cpuFrequencyMhz: 800,
  memoryMb: 256,
  storageMb: 128,
  routerOsLicense: "Level 4",
  radios: [
    { label: "2.4 GHz radio", band: "2.4 GHz", generation: "Wi-Fi 6", standards: "802.11b/g/n/ax", chains: 2, antennaGainDbi: 12, maxDataRateMbps: 574 },
    { label: "5 GHz radio", band: "5 GHz", generation: "Wi-Fi 6", standards: "802.11a/n/ac/ax", chains: 2, antennaGainDbi: 15, maxDataRateMbps: 2400 },
  ],
  healthSensors: ["PCB temperature", "Supply voltage"],
  sourceUrl: "https://mikrotik.com/product/mantbox_ax_15s",
};

export function hardwareSpecification(model?: string | null) {
  const normalized = model?.toLowerCase() ?? "";
  // RouterOS reports this integrated mANTBox by its board identifier without
  // the product's antenna suffix. Both identifiers describe the same unit.
  if (normalized.includes("l22ugs-5haxd2haxd") || normalized.includes("mantbox ax 15s")) return MANTBOX_AX_15S;
  return null;
}
