import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(`NEXT_REDIRECT:${url}`);
  }
}

const hoisted = vi.hoisted(() => {
  const requireTenantPermissionMock = vi.fn();
  const revalidatePathMock = vi.fn();
  const redirectMock = vi.fn((url: string) => {
    throw new RedirectSignal(url);
  });

  const txMock = {
    networkDevice: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    cpeDevice: {
      upsert: vi.fn(),
    },
    cpeAdoptionCandidate: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    pppoeAccount: {
      updateMany: vi.fn(),
    },
  };

  const dbMock = {
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") return (arg as (tx: typeof txMock) => Promise<unknown>)(txMock);
      if (Array.isArray(arg)) return Promise.all(arg);
      return null;
    }),
    cpeAdoptionCandidate: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    site: {
      findFirst: vi.fn(),
    },
    networkDevice: {
      findFirst: vi.fn(),
    },
    customer: {
      findFirst: vi.fn(),
    },
    router: {
      findFirst: vi.fn(),
      findFirstOrThrow: vi.fn(),
    },
    routerCredential: {
      findUnique: vi.fn(),
    },
    pppoeAccount: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    cpeDevice: {
      findFirst: vi.fn(),
    },
    networkController: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  };

  const listPppSecretsMock = vi.fn();
  const setPppSecretCallerIdMock = vi.fn();
  const disconnectPppActiveMock = vi.fn();

  return {
    requireTenantPermissionMock,
    revalidatePathMock,
    redirectMock,
    txMock,
    dbMock,
    listPppSecretsMock,
    setPppSecretCallerIdMock,
    disconnectPppActiveMock,
  };
});

vi.mock("next/navigation", () => ({ redirect: hoisted.redirectMock }));
vi.mock("next/cache", () => ({ revalidatePath: hoisted.revalidatePathMock }));
vi.mock("@/lib/auth", () => ({
  requireTenantPermission: hoisted.requireTenantPermissionMock,
}));
vi.mock("@/lib/db", () => ({ db: hoisted.dbMock }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/adapters/network/mikrotik", () => ({
  mikrotikNetworkAdapter: {
    listPppSecrets: hoisted.listPppSecretsMock,
    setPppSecretCallerId: hoisted.setPppSecretCallerIdMock,
    disconnectPppActive: hoisted.disconnectPppActiveMock,
    createPppSecret: vi.fn(),
  },
}));

import { adoptCandidateDevice, ignoreCandidateDevice } from "@/actions/adoption";
import { createPppoeAccountAction, swapCpeHardwareAction } from "@/actions/pppoe-cpe";
import { saveNetworkControllerAction } from "@/actions/controllers";
import { decryptSecret, encryptSecret } from "./crypto";

const TEST_ENC_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.APP_URL = "https://portal.example.com";
  process.env.SESSION_SECRET = "unit-test-session-secret-that-is-at-least-32-characters";
  process.env.CREDENTIAL_ENCRYPTION_KEY = TEST_ENC_KEY;
  Object.assign(process.env, { NODE_ENV: "test" });
});

beforeEach(() => {
  vi.clearAllMocks();
});

async function expectRedirectUrl(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    throw new Error("Expected action to redirect");
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
}

describe("Stage 3 — RBAC & multi-tenant isolation on Server Actions", () => {
  it("blocks unauthorized/read-only callers before querying DB across Adoption, PPPoE, and Controller actions", async () => {
    hoisted.requireTenantPermissionMock.mockImplementation(async () => {
      throw new RedirectSignal("/admin/login?error=Insufficient+permissions");
    });

    const fd = new FormData();
    fd.set("candidateId", "cand-1");

    expect(await expectRedirectUrl(ignoreCandidateDevice(fd))).toContain("Insufficient+permissions");
    expect(await expectRedirectUrl(createPppoeAccountAction(fd))).toContain("Insufficient+permissions");
    expect(await expectRedirectUrl(saveNetworkControllerAction(fd))).toContain("Insufficient+permissions");

    expect(hoisted.requireTenantPermissionMock).toHaveBeenCalledWith("network.manage");
    expect(hoisted.dbMock.cpeAdoptionCandidate.updateMany).not.toHaveBeenCalled();
    expect(hoisted.dbMock.router.findFirst).not.toHaveBeenCalled();
    expect(hoisted.dbMock.networkController.create).not.toHaveBeenCalled();
  });

  it("enforces strict tenantId scoping when adopting a cross-tenant candidate or provisioning on a cross-tenant router", async () => {
    hoisted.requireTenantPermissionMock.mockResolvedValue({
      id: "admin-1",
      tenantId: "tenant-A",
      tenantRole: "NETWORK_ENGINEER",
    });

    // Candidate belongs to tenant-B -> tenant-A lookup returns null
    hoisted.dbMock.cpeAdoptionCandidate.findFirst.mockResolvedValue(null);
    hoisted.dbMock.site.findFirst.mockResolvedValue({ id: "site-A", tenantId: "tenant-A" });

    const adoptForm = new FormData();
    adoptForm.set("candidateId", "cand-from-tenant-B");
    adoptForm.set("name", "Rogue CPE");
    adoptForm.set("deviceRole", "CPE_BRIDGE");
    adoptForm.set("vendorType", "TPLINK_PHAROS");
    adoptForm.set("siteId", "site-A");

    const adoptUrl = await expectRedirectUrl(adoptCandidateDevice(adoptForm));
    expect(adoptUrl).toContain("Candidate+not+found+in+this+tenant");
    expect(hoisted.dbMock.cpeAdoptionCandidate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "cand-from-tenant-B", tenantId: "tenant-A" },
      }),
    );

    // Cross-tenant router on PPPoE creation -> rejected
    hoisted.dbMock.router.findFirst.mockResolvedValue(null);
    const pppoeForm = new FormData();
    pppoeForm.set("routerId", "router-from-tenant-B");
    pppoeForm.set("username", "sub-1");
    pppoeForm.set("password", "secret123");

    const pppoeUrl = await expectRedirectUrl(createPppoeAccountAction(pppoeForm));
    expect(pppoeUrl).toContain("Selected+router+is+not+authorized");
    expect(hoisted.dbMock.router.findFirst).toHaveBeenCalledWith({
      where: { id: "router-from-tenant-B", tenantId: "tenant-A" },
    });
  });

  it("encrypts Vendor Controller API secrets with AES-256-GCM before persisting", async () => {
    hoisted.requireTenantPermissionMock.mockResolvedValue({
      id: "admin-1",
      tenantId: "tenant-A",
      tenantRole: "OWNER",
    });
    hoisted.dbMock.site.findFirst.mockResolvedValue({ id: "site-A" });
    hoisted.dbMock.networkController.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "ctrl-new-1",
      ...data,
    }));

    const fd = new FormData();
    fd.set("name", "Bonny Omada OC200");
    fd.set("controllerType", "OMADA_OPENAPI");
    fd.set("baseUrl", "https://omada.bonny.internal:8043/");
    fd.set("siteId", "site-A");
    fd.set("externalOrgId", "omadac-bonny-01");
    fd.set("authMode", "API_KEY");
    fd.set("apiKey", "AK-super-secret-plaintext-token");

    const redirectUrl = await expectRedirectUrl(saveNetworkControllerAction(fd));
    expect(decodeURIComponent(redirectUrl)).toContain("Saved controller");

    const createArg = hoisted.dbMock.networkController.create.mock.calls[0]?.[0] as {
      data: { tenantId: string; encryptedCredentials: string; baseUrl: string };
    };
    expect(createArg.data.tenantId).toBe("tenant-A");
    expect(createArg.data.baseUrl).toBe("https://omada.bonny.internal:8043");
    // Ciphertext must NEVER contain plaintext secret
    expect(createArg.data.encryptedCredentials).not.toContain("AK-super-secret-plaintext-token");
    const decrypted = JSON.parse(decryptSecret(createArg.data.encryptedCredentials, TEST_ENC_KEY));
    expect(decrypted).toEqual({
      apiKey: "AK-super-secret-plaintext-token",
      omadacId: "omadac-bonny-01",
    });
  });

  it("swaps CPE hardware MAC while preserving billing and updating MikroTik PPPoE caller-id in UPPERCASE", async () => {
    hoisted.requireTenantPermissionMock.mockResolvedValue({
      id: "admin-1",
      tenantId: "tenant-A",
      tenantRole: "NETWORK_ENGINEER",
    });

    hoisted.dbMock.cpeDevice.findFirst.mockResolvedValue({
      id: "cpe-1",
      tenantId: "tenant-A",
      networkDeviceId: "dev-cpe-1",
      networkDevice: {
        id: "dev-cpe-1",
        name: "Customer CPE210",
        macAddress: "50:C7:BF:00:00:01",
        pppoeAccounts: [{ id: "pppoe-1", username: "home-01", routerId: "router-1" }],
      },
    });
    hoisted.dbMock.router.findFirstOrThrow.mockResolvedValue({
      id: "router-1",
      tenantId: "tenant-A",
      baseUrl: "https://10.90.0.1/rest",
      apiUsername: "prov",
      encryptedPassword: encryptSecret("routerpass1234", TEST_ENC_KEY),
      encryptedCaPem: null,
      tlsFingerprint: null,
      allowSelfSigned: false,
    });
    hoisted.dbMock.routerCredential.findUnique.mockResolvedValue({
      id: "cred-prov-1",
      tenantId: "tenant-A",
      routerId: "router-1",
      purpose: "PROVISIONING",
      active: true,
      username: "prov",
      encryptedPassword: encryptSecret("routerpass1234", TEST_ENC_KEY),
      encryptedCaPem: null,
      certificatePin: null,
    });
    hoisted.listPppSecretsMock.mockResolvedValue([{ id: "*55", name: "home-01" }]);
    hoisted.setPppSecretCallerIdMock.mockResolvedValue({});
    hoisted.disconnectPppActiveMock.mockResolvedValue(1);

    const fd = new FormData();
    fd.set("cpeDeviceId", "cpe-1");
    fd.set("newMacAddress", "e8-94-f6-aa-bb-cc"); // lowercase dashes -> must become UPPERCASE colons
    fd.set("newModel", "TP-Link CPE210 v3");

    const url = await expectRedirectUrl(swapCpeHardwareAction(fd));
    expect(decodeURIComponent(url)).toContain("E8:94:F6:AA:BB:CC");
    expect(decodeURIComponent(url)).toContain("billing preserved");
    expect(decodeURIComponent(url)).not.toContain("warning");

    expect(hoisted.txMock.networkDevice.update).toHaveBeenCalledWith({
      where: { id: "dev-cpe-1" },
      data: { macAddress: "E8:94:F6:AA:BB:CC", model: "TP-Link CPE210 v3" },
    });
    expect(hoisted.txMock.pppoeAccount.updateMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-A", cpeDeviceId: "dev-cpe-1" },
      data: { callerIdMac: "E8:94:F6:AA:BB:CC" },
    });
    expect(hoisted.setPppSecretCallerIdMock).toHaveBeenCalledWith(
      expect.anything(),
      "*55",
      "E8:94:F6:AA:BB:CC",
    );
    expect(hoisted.disconnectPppActiveMock).toHaveBeenCalledWith(expect.anything(), { username: "home-01" });
  });
});
