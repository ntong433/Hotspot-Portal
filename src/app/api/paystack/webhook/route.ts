import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { verifyPaystackSignature } from "@/lib/paystack";
import { enqueueJob, JobType } from "@/lib/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PaystackEvent = { event?: string; data?: { id?: number | string; reference?: string; transaction_reference?: string; status?: string } };

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");

  let event: PaystackEvent;
  try { event = JSON.parse(rawBody) as PaystackEvent; }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const eventType = String(event.event ?? "unknown");
  const reference = String(event.data?.reference ?? event.data?.transaction_reference ?? "") || null;
  if (!reference) return NextResponse.json({ error: "Payment reference is required" }, { status: 400 });
  const payment = await db.payment.findUnique({ where: { providerReference: reference } });
  if (!payment || !(await verifyPaystackSignature(payment.tenantId, payment.merchantCredentialId, rawBody, signature))) {
    return NextResponse.json({ error: "Invalid signature or tenant reference" }, { status: 401 });
  }

  const eventKey = sha256(`${payment.tenantId}:${rawBody}`);
  let existingEvent = await db.paystackEvent.findUnique({ where: { eventKey } });
  if (existingEvent?.processedAt) {
    return NextResponse.json({ received: true, duplicate: true });
  }
  if (!existingEvent) {
    try {
      existingEvent = await db.paystackEvent.create({
        data: { tenantId: payment.tenantId, eventKey, eventType, reference, signature: signature!, payload: event as Prisma.InputJsonValue },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        existingEvent = await db.paystackEvent.findUnique({ where: { eventKey } });
        if (existingEvent?.processedAt) return NextResponse.json({ received: true, duplicate: true });
      } else {
        throw error;
      }
    }
  }

  try {
    if (eventType === "charge.success" && reference) {
      await enqueueJob({ tenantId: payment.tenantId, type: JobType.VERIFY_PAYMENT, payload: { reference }, uniqueKey: `verify:${reference}`, orderId: payment.orderId });
    } else if (reference && ["refund.processed", "refund.pending", "charge.dispute.create", "charge.dispute.resolve"].includes(eventType)) {
      if (eventType === "refund.processed") {
        await db.$transaction([
          db.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } }),
          db.order.update({ where: { id: payment.orderId }, data: { status: "REFUNDED" } }),
        ]);
        await enqueueJob({
          tenantId: payment.tenantId,
          type: JobType.REVOKE_ORDER_ACCESS,
          orderId: payment.orderId,
          uniqueKey: `revoke-order:${payment.orderId}:refund`,
          payload: { orderId: payment.orderId, mode: "REVOKED", reason: "Paystack refund processed" },
        });
      }
      if (eventType === "charge.dispute.create") {
        await db.payment.update({ where: { id: payment.id }, data: { status: "REVERSED" } });
        await enqueueJob({
          tenantId: payment.tenantId,
          type: JobType.REVOKE_ORDER_ACCESS,
          orderId: payment.orderId,
          uniqueKey: `revoke-order:${payment.orderId}:dispute`,
          payload: { orderId: payment.orderId, mode: "SUSPENDED", reason: "Paystack dispute created" },
        });
      }
    }
    await db.paystackEvent.update({ where: { eventKey }, data: { processedAt: new Date(), error: null } });
    if (payment.merchantCredentialId) {
      await db.tenantPaymentCredential.update({
        where: { id: payment.merchantCredentialId },
        data: { lastWebhookAt: new Date(), healthStatus: "HEALTHY", lastError: null },
      });
    }
  } catch (error) {
    await db.paystackEvent.update({
      where: { eventKey },
      data: { error: error instanceof Error ? error.message.slice(0, 2000) : String(error) },
    });
    return NextResponse.json(
      { error: "Webhook processing failed; retry required", received: true, queued: false },
      { status: 500 },
    );
  }
  return NextResponse.json({ received: true });
}
