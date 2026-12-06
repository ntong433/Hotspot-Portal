import { describe, expect, it } from "vitest";
import { hardwareSpecification } from "./hardware-catalog";

describe("mANTBox hardware capability catalog", () => {
  it("keeps fixed antenna specifications separate from live radio telemetry", () => {
    const specification = hardwareSpecification("L22UGS-5HaxD2HaxD-15S");
    expect(specification?.displayName).toBe("MikroTik mANTBox ax 15s");
    expect(specification?.radios.map((radio) => [radio.band, radio.antennaGainDbi])).toEqual([["2.4 GHz", 12], ["5 GHz", 15]]);
    expect(specification?.radios.every((radio) => radio.chains === 2)).toBe(true);
  });

  it("does not invent specifications for unknown hardware", () => {
    expect(hardwareSpecification("unknown-router")).toBeNull();
  });
});
