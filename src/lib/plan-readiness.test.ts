import { describe, expect, it } from "vitest";
import { assertProfileMatchesPlan } from "./plan-readiness";

const plan = {
  routerProfileName: "quick-connect-1h",
  uploadKbps: 1000,
  downloadKbps: 7000,
  simultaneousDevices: 1,
};

describe("HotSpot plan readiness", () => {
  it("accepts the exact verified RouterOS profile policy", () => {
    expect(() => assertProfileMatchesPlan([
      { name: "quick-connect-1h", "rate-limit": "1M/7M", "shared-users": "1" },
    ], plan)).not.toThrow();
  });

  it("rejects a profile whose speed or device limit does not match", () => {
    expect(() => assertProfileMatchesPlan([
      { name: "quick-connect-1h", "rate-limit": "1M/5M", "shared-users": "1" },
    ], plan)).toThrow("does not match the plan speed");
    expect(() => assertProfileMatchesPlan([
      { name: "quick-connect-1h", "rate-limit": "1M/7M", "shared-users": "2" },
    ], plan)).toThrow("wrong device limit");
  });
});
