import { describe, expect, it } from "vitest";
import { prepareRouterOsSnapshotForStorage, routerOsFirstRecord, routerOsHealthRecord, routerOsRecords, sanitizeRouterOsJson } from "./routeros-normalize";

describe("RouterOS REST response normalization", () => {
  it("accepts singleton resource and identity objects", () => {
    expect(routerOsFirstRecord({ uptime: "2h56m13s", "cpu-load": "65" })).toEqual({ uptime: "2h56m13s", "cpu-load": "65" });
  });

  it("accepts collection responses without changing their rows", () => {
    const interfaces = [{ ".id": "*1", name: "ether1" }, { ".id": "*2", name: "wifi1" }];
    expect(routerOsRecords(interfaces)).toEqual(interfaces);
    expect(routerOsFirstRecord(interfaces)).toEqual(interfaces[0]);
  });

  it("flattens RouterOS health name/value rows", () => {
    expect(routerOsHealthRecord([
      { name: "voltage", value: "12.3", type: "V" },
      { name: "temperature", value: "31", type: "C" },
    ])).toEqual({ voltage: "12.3", temperature: "31" });
  });

  it("does not treat an unavailable marker as device data", () => {
    expect(routerOsFirstRecord({ unavailable: true, error: "RouterOS returned HTTP 400" })).toEqual({});
  });

  it("removes PostgreSQL-incompatible null characters recursively", () => {
    expect(sanitizeRouterOsJson({ "bad\u0000key": ["before\u0000after", { nested: "\u0000value" }] })).toEqual({ badkey: ["beforeafter", { nested: "value" }] });
  });

  it("never persists RouterOS file contents in a discovery snapshot", () => {
    expect(prepareRouterOsSnapshotForStorage({
      files: [{ name: "config.backup", size: "865", contents: `binary\u0000data` }],
      identity: [{ name: "L22UGS" }],
    })).toEqual({ files: [{ name: "config.backup", size: "865" }], identity: [{ name: "L22UGS" }] });
  });
});
