"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCustomer } from "@/lib/auth";
import { activePaystackMerchant, initializePaystackTransaction } from "@/lib/paystack";
import { coreEnv } from "@/lib/env";
import { audit } from "@/lib/audit";
import { assertHotspotPlanProvisionable } from "@/lib/plan-readiness";

export async function startCheckout(formData: FormData) {
  const customer = await requireCustomer();
  const planId = String(formData.get("planId") ?? "");
  const plan = await db.plan.findFirst({ where: { id: planId, tenantId: customer.tenantId, active: true } });
  if (!plan) redirect("/?error=Package+is+not+available");
  try {
    await assertHotspotPlanProvisionable(customer.tenantId, plan);
  } catch (error) {
    await audit({ tenantId: customer.tenantId, customerId: customer.id, actorType: "CUSTOMER", action: "CHECKOUT_BLOCKED_PLAN_NOT_PROVISIONABLE", resourceType: "Plan", resourceId: plan.id, metadata: { reason: error instanceof Error ? error.message : String(error) } });
    redirect(`/packages?error=${encodeURIComponent("This package is temporarily unavailable while its network profile is being activated. No payment was taken.")}`);
  }
  const merchant = await activePaystackMerchant(customer.tenantId);
  const reference = `JT-${Date.now().toString(36).toUpperCase()}-${randomBytes(5).toString("hex").toUpperCase()}`;
  const order = await db.order.create({
    data: { tenantId: customer.tenantId, reference, customerId: customer.id, planId: plan.id, amountKobo: plan.priceKobo, payments: { create: { tenantId: customer.tenantId, merchantCredentialId: merchant.credentialId, providerReference: reference, amountKobo: plan.priceKobo } } },
  });
  let authorizationUrl: string;
  try {
    const payment = await initializePaystackTransaction({ tenantId: customer.tenantId, merchantCredentialId: merchant.credentialId, email: customer.email, amountKobo: plan.priceKobo, reference, callbackUrl: `${coreEnv().APP_URL}/payment/callback`, customerId: customer.id, orderId: order.id });
    authorizationUrl = payment.authorization_url;
    await audit({ tenantId: customer.tenantId, customerId: customer.id, actorType: "CUSTOMER", action: "PAYMENT_INITIALIZED", resourceType: "Order", resourceId: order.id, metadata: { reference, amountKobo: plan.priceKobo } });
  } catch (error) {
    const failureReason = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
    await db.$transaction([
      db.order.update({ where: { id: order.id }, data: { status: "FAILED", failureReason } }),
      db.payment.updateMany({ where: { orderId: order.id }, data: { status: "FAILED" } }),
    ]);
    redirect(`/account?error=${encodeURIComponent("Payment checkout could not be started. Please try again.")}`);
  }
  redirect(authorizationUrl);
}

export async function startRenewal(formData: FormData) {
  const customer = await requireCustomer();
  const subscriptionId = String(formData.get("subscriptionId") ?? "");
  const subscription = await db.subscription.findFirst({ where: { id: subscriptionId, tenantId: customer.tenantId, customerId: customer.id, status: { in: ["ACTIVE", "EXPIRED"] }, plan: { active: true } }, include: { plan: true } });
  if (!subscription) redirect("/account?error=This+subscription+is+not+eligible+for+renewal.");
  try {
    await assertHotspotPlanProvisionable(customer.tenantId, subscription.plan);
  } catch (error) {
    await audit({ tenantId: customer.tenantId, customerId: customer.id, actorType: "CUSTOMER", action: "RENEWAL_BLOCKED_PLAN_NOT_PROVISIONABLE", resourceType: "Plan", resourceId: subscription.plan.id, metadata: { reason: error instanceof Error ? error.message : String(error) } });
    redirect(`/account?error=${encodeURIComponent("Renewal is temporarily unavailable while the network profile is being activated. No payment was taken.")}`);
  }
  const merchant = await activePaystackMerchant(customer.tenantId);
  const reference = `JTR-${Date.now().toString(36).toUpperCase()}-${randomBytes(5).toString("hex").toUpperCase()}`;
  const order = await db.order.create({ data: { tenantId: customer.tenantId, reference, customerId: customer.id, planId: subscription.planId, renewalOfId: subscription.id, amountKobo: subscription.plan.priceKobo, payments: { create: { tenantId: customer.tenantId, merchantCredentialId: merchant.credentialId, providerReference: reference, amountKobo: subscription.plan.priceKobo } } } });
  let authorizationUrl: string;
  try {
    const payment = await initializePaystackTransaction({ tenantId: customer.tenantId, merchantCredentialId: merchant.credentialId, email: customer.email, amountKobo: subscription.plan.priceKobo, reference, callbackUrl: `${coreEnv().APP_URL}/payment/callback`, customerId: customer.id, orderId: order.id });
    authorizationUrl = payment.authorization_url;
    await audit({ tenantId: customer.tenantId, customerId: customer.id, actorType: "CUSTOMER", action: "RENEWAL_PAYMENT_INITIALIZED", resourceType: "Order", resourceId: order.id, metadata: { subscriptionId, policy: "PRESERVE_UNUSED_AND_ADD_QUOTA" } });
  } catch (error) {
    const failureReason = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
    await db.$transaction([
      db.order.update({ where: { id: order.id }, data: { status: "FAILED", failureReason } }),
      db.payment.updateMany({ where: { orderId: order.id }, data: { status: "FAILED" } }),
    ]);
    redirect(`/account?error=${encodeURIComponent("Renewal payment could not be started. Please try again.")}`);
  }
  redirect(authorizationUrl);
}
