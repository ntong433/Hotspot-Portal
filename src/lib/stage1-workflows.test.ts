import { createHmac } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const txMock = {
    $queryRaw: vi.fn(),
    job: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    order: {
      findFirst: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
    },
    payment: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    subscription: {
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    subscriptionRenewal: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    voucher: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  };

  const dbMock = {
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") return (arg as (tx: typeof txMock) => Promise<unknown>)(txMock);
      if (Array.isArray(arg)) return Promise.all(arg);
      return null;
    }),
    job: {
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    order: {
      findFirst: vi.fn(),
      findFirstOrThrow: vi.fn(),
      update: vi.fn(),
    },
    payment: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    paystackEvent: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    tenantPaymentCredential: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findUniqueOrThrow: vi.fn(),
    },
    router: {
      findFirst: vi.fn(),
      findFirstOrThrow: vi.fn(),
      findUnique: vi.fn(),
    },
    routerCredential: {
      findUnique: vi.fn(),
    },
    voucher: {
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
  };

  const renewHotspotUserMock = vi.fn();
  const provisionHotspotUserMock = vi.fn();

  return { txMock, dbMock, renewHotspotUserMock, provisionHotspotUserMock };
});

vi.mock("@/lib/db", () => ({ db: hoisted.dbMock }));

vi.mock("@/lib/routeros", async () => {
  const actual = await vi.importActual<typeof import("@/lib/routeros")>("@/lib/routeros");
  class MockRouterOsClient {
    renewHotspotUser = hoisted.renewHotspotUserMock;
    provisionHotspotUser = hoisted.provisionHotspotUserMock;
  }
  return { ...actual, RouterOsClient: MockRouterOsClient };
});

import { encryptSecret } from "./crypto";
import { provisionOrder } from "./fulfillment";
import { claimJob, failJob, JobType } from "./jobs";
import { POST as paystackWebhookPost } from "@/app/api/paystack/webhook/route";

const TEST_ENC_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";
const TEST_PAYSTACK_SECRET = "sk_test_stage1_webhook_secret_key_12345";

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

describe("Stage 1 workflow reliability & webhook integration tests", () => {
  describe("C-1: stale RUNNING job claim and maxAttempts -> DEAD transition", () => {
    it("reaps exhausted stale RUNNING jobs to DEAD and claims recoverable stale RUNNING jobs", async () => {
      const exhaustedRunningJob = {
        id: "job-exhausted",
        tenantId: "tenant-1",
        type: JobType.PROVISION_VOUCHER,
        status: "RUNNING",
        attempts: 12,
        maxAttempts: 12,
        orderId: "order-dead",
        lastError: "Router timed out",
      };
      const recoverableStaleJob = {
        id: "job-stale-recoverable",
        tenantId: "tenant-1",
        type: JobType.PROVISION_VOUCHER,
        status: "RUNNING",
        attempts: 3,
        maxAttempts: 12,
        orderId: "order-live",
      };

      hoisted.txMock.$queryRaw
        .mockResolvedValueOnce([exhaustedRunningJob])
        .mockResolvedValueOnce([recoverableStaleJob]);
      hoisted.txMock.job.update
        .mockResolvedValueOnce({ ...exhaustedRunningJob, status: "DEAD" })
        .mockResolvedValueOnce({ ...recoverableStaleJob, status: "RUNNING", attempts: 4 });

      const claimed = await claimJob("worker-ubuntu-1");

      // Query 2 is the claim query; verify its SQL template contains RUNNING + 10 minutes + maxAttempts guard
      const claimSqlCall = hoisted.txMock.$queryRaw.mock.calls[1]?.[0] as TemplateStringsArray | string[];
      const sqlJoined = Array.isArray(claimSqlCall) ? claimSqlCall.join(" ") : String(claimSqlCall);
      expect(sqlJoined).toContain(`"attempts" < "maxAttempts"`);
      expect(sqlJoined).toContain(`"status" = 'RUNNING'::"JobStatus"`);
      expect(sqlJoined).toContain(`INTERVAL '10 minutes'`);

      // Verify exhausted stale RUNNING job was transitioned to DEAD and order/voucher marked FAILED
      expect(hoisted.txMock.job.update).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: { id: "job-exhausted" },
          data: expect.objectContaining({ status: "DEAD", lockedAt: null, lockedBy: null }),
        }),
      );
      expect(hoisted.txMock.order.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "order-dead" }, data: expect.objectContaining({ status: "FAILED" }) }),
      );
      expect(claimed).toMatchObject({ id: "job-stale-recoverable", attempts: 4 });
    });

    it("transitions a job to DEAD in failJob when attempts reach maxAttempts", async () => {
      hoisted.dbMock.job.update.mockResolvedValueOnce({ id: "job-final", status: "DEAD" });
      hoisted.dbMock.order.update.mockResolvedValueOnce({});
      hoisted.dbMock.voucher.updateMany.mockResolvedValueOnce({ count: 1 });

      await failJob(
        {
          id: "job-final",
          tenantId: "tenant-1",
          connectorId: null,
          orderId: "order-final",
          type: JobType.PROVISION_VOUCHER,
          status: "RUNNING",
          uniqueKey: "provision:order-final",
          payload: {},
          attempts: 12,
          maxAttempts: 12,
          runAt: new Date(),
          lockedAt: new Date(),
          lockedBy: "worker-1",
          lastError: null,
          completedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        new Error("Permanent RouterOS rejection"),
      );

      expect(hoisted.dbMock.job.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "job-final" },
          data: expect.objectContaining({ status: "DEAD" }),
        }),
      );
    });
  });

  describe("C-3 & M-3: renewal executes RouterOS I/O outside DB lock and prevents retry double-grant", () => {
    it("commits frozen renewal intent before calling RouterOS and reuses frozen targets on retry", async () => {
      const callSequence: string[] = [];
      const baseExpiry = new Date("2026-12-10T00:00:00.000Z");
      const frozenNewExpiry = new Date("2026-12-10T02:00:00.000Z");

      const baseOrder = {
        id: "order-renew-1",
        tenantId: "tenant-1",
        status: "PAID_PENDING_PROVISIONING",
        renewalOfId: "sub-1",
        renewalRecord: null,
        payments: [{ status: "SUCCESS" }],
        plan: {
          id: "plan-2h",
          routerProfileName: "extended-connect",
          simultaneousDevices: 1,
          downloadKbps: 5000,
          uploadKbps: 2000,
          dataBytes: 4n * 1024n ** 3n,
          validitySeconds: 7200,
          validityDays: 1,
          timeLimitType: "ACCUMULATED_ONLINE_TIME",
        },
        renewalOf: {
          id: "sub-1",
          voucher: { id: "vouch-1", username: "ada-1", routerId: "router-1", router: { id: "router-1" } },
        },
      };

      hoisted.dbMock.$transaction.mockImplementation(async (arg: unknown) => {
        callSequence.push("tx-start");
        const res = typeof arg === "function"
          ? await (arg as (tx: typeof hoisted.txMock) => Promise<unknown>)(hoisted.txMock)
          : arg;
        callSequence.push("tx-end");
        return res;
      });

      hoisted.dbMock.order.findFirst.mockResolvedValue(baseOrder);
      hoisted.dbMock.order.findFirstOrThrow.mockResolvedValue(baseOrder);
      hoisted.txMock.$queryRaw.mockResolvedValue([{ id: "sub-1" }]);
      hoisted.txMock.order.findFirst.mockResolvedValue(null);
      hoisted.txMock.order.findUniqueOrThrow.mockResolvedValue({ id: "order-renew-1", status: "PROVISIONING" });
      // Simulate retry after Phase 1 already froze SubscriptionRenewal on attempt 1:
      hoisted.txMock.subscriptionRenewal.findUnique.mockResolvedValue({
        id: "ren-1",
        orderId: "order-renew-1",
        previousExpiresAt: baseExpiry,
        newExpiresAt: frozenNewExpiry,
        previousQuotaBytes: 4n * 1024n ** 3n,
        addedQuotaBytes: 4n * 1024n ** 3n,
      });
      hoisted.txMock.subscription.findUniqueOrThrow.mockResolvedValue({
        id: "sub-1",
        voucherId: "vouch-1",
        expiresAt: baseExpiry,
        quotaBytes: 4n * 1024n ** 3n,
        voucher: { id: "vouch-1", username: "ada-1", routerId: "router-1", uptimeLimitSeconds: 3600 },
      });
      hoisted.dbMock.router.findFirstOrThrow.mockResolvedValue({ id: "router-1", tenantId: "tenant-1", baseUrl: "https://192.168.88.1" });
      hoisted.dbMock.routerCredential.findUnique.mockResolvedValue({
        id: "cred-prov",
        tenantId: "tenant-1",
        purpose: "PROVISIONING",
        active: true,
        username: "jt-prov",
        encryptedPassword: encryptSecret("prov-secret-1234", TEST_ENC_KEY),
      });
      hoisted.renewHotspotUserMock.mockImplementation(async () => {
        callSequence.push("routeros-renew");
        return { ".id": "*1" };
      });
      hoisted.txMock.voucher.update.mockResolvedValue({ id: "vouch-1", status: "ACTIVE", uptimeLimitSeconds: 10800 });

      await provisionOrder("order-renew-1", "tenant-1");

      // Phase 1 DB transaction MUST close before RouterOS I/O runs, followed by Phase 3 DB transaction
      expect(callSequence).toEqual(["tx-start", "tx-end", "routeros-renew", "tx-start", "tx-end"]);

      // RouterOS receives exact frozen 8 GB quota (not 12 GB double-grant), accumulated 10,800s uptime, and renewalKey
      expect(hoisted.renewHotspotUserMock).toHaveBeenCalledWith(
        expect.objectContaining({
          totalQuotaBytes: 8n * 1024n ** 3n,
          expiresAt: frozenNewExpiry,
          limitUptimeSeconds: 10_800,
          renewalKey: "renew:order-renew-1",
        }),
      );
      expect(hoisted.txMock.voucher.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "ACTIVE", uptimeLimitSeconds: 10_800 }),
        }),
      );
    });
  });

  describe("C-4: Paystack webhook refund/dispute access revocation & HTTP 500 retry behavior", () => {
    function signedWebhookRequest(payload: Record<string, unknown>) {
      const rawBody = JSON.stringify(payload);
      const signature = createHmac("sha512", TEST_PAYSTACK_SECRET).update(rawBody).digest("hex");
      return new Request("https://portal.example.com/api/paystack/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-paystack-signature": signature },
        body: rawBody,
      });
    }

    beforeEach(() => {
      hoisted.dbMock.payment.findUnique.mockResolvedValue({
        id: "pay-1",
        tenantId: "tenant-1",
        orderId: "order-1",
        providerReference: "JT-REF-1",
        merchantCredentialId: "cred-1",
      });
      hoisted.dbMock.tenantPaymentCredential.findFirst.mockResolvedValue({
        id: "cred-1",
        tenantId: "tenant-1",
        provider: "PAYSTACK",
        mode: "test",
        encryptedSecretKey: encryptSecret(TEST_PAYSTACK_SECRET, TEST_ENC_KEY),
      });
      hoisted.dbMock.tenantPaymentCredential.update.mockResolvedValue({});
      hoisted.dbMock.paystackEvent.update.mockResolvedValue({});
    });

    it("enqueues REVOKE_ORDER_ACCESS on refund.processed", async () => {
      hoisted.dbMock.paystackEvent.findUnique.mockResolvedValue(null);
      hoisted.dbMock.paystackEvent.create.mockResolvedValue({ id: "evt-1", processedAt: null });
      hoisted.dbMock.payment.update.mockResolvedValue({});
      hoisted.dbMock.order.update.mockResolvedValue({});
      hoisted.dbMock.job.upsert.mockResolvedValue({ id: "job-revoke-1" });

      const response = await paystackWebhookPost(
        signedWebhookRequest({ event: "refund.processed", data: { reference: "JT-REF-1" } }),
      );

      expect(response.status).toBe(200);
      expect(hoisted.dbMock.job.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            type: JobType.REVOKE_ORDER_ACCESS,
            orderId: "order-1",
            uniqueKey: "revoke-order:order-1:refund",
          }),
        }),
      );
    });

    it("returns HTTP 500 when enqueue fails and reprocesses idempotently on retry while processedAt is null", async () => {
      // First attempt: event created, but enqueueJob throws -> HTTP 500, processedAt NOT set
      hoisted.dbMock.paystackEvent.findUnique.mockResolvedValueOnce(null);
      hoisted.dbMock.paystackEvent.create.mockResolvedValueOnce({ id: "evt-2", processedAt: null });
      hoisted.dbMock.job.upsert.mockRejectedValueOnce(new Error("Transient DB saturation"));

      const firstResponse = await paystackWebhookPost(
        signedWebhookRequest({ event: "charge.success", data: { reference: "JT-REF-1" } }),
      );
      expect(firstResponse.status).toBe(500);

      // Second attempt (Paystack retry): existing event found with processedAt: null -> reprocessed -> HTTP 200
      hoisted.dbMock.paystackEvent.findUnique.mockResolvedValueOnce({ id: "evt-2", processedAt: null });
      hoisted.dbMock.job.upsert.mockResolvedValueOnce({ id: "job-verify-1" });

      const retryResponse = await paystackWebhookPost(
        signedWebhookRequest({ event: "charge.success", data: { reference: "JT-REF-1" } }),
      );
      expect(retryResponse.status).toBe(200);
      expect(await retryResponse.json()).toEqual({ received: true });
    });
  });
});
