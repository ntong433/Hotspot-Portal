"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { JobType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireAnyTenantPermission, requireTenantPermission, hashPassword } from "@/lib/auth";
import {
  planSchema,
  customerAdminCreateSchema,
  customerAdminUpdateSchema,
  voucherGenerateSchema,
  calculatePlanSeconds,
  slugifyName,
} from "@/lib/validation";
import { audit } from "@/lib/audit";
import { RouterOsClient, type RouterOsRecord } from "@/lib/routeros";
import { routerWithCredential } from "@/lib/router-credentials";
import { encryptSecret, generateVoucherPassword } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";
import { defersUntilFirstLogin } from "@/lib/subscription-activation";
import { assertHotspotPlanProvisionable } from "@/lib/plan-readiness";
import { provisionAdminOrder } from "@/lib/fulfillment";
import { completeJob } from "@/lib/jobs";
import {
  filterVouchersForCustomerReactivation,
  filterVouchersForCustomerSuspension,
  validateAdminCreationAuthorization,
} from "@/lib/admin-guards";

/** Obtain an authenticated RouterOS client using only the tenant's dedicated provisioning credential. */
async function getRouterClient(routerId: string, tenantId: string) {
  return new RouterOsClient(await routerWithCredential(routerId, tenantId, "PROVISIONING"));
}

/**
 * Get or create a dedicated tenant system customer for walk-in / over-the-counter
 * printed vouchers and anonymous voucher batches.
 */
async function getOrCreateDefaultWalkInCustomer(tenantId: string) {
  const email = `walkin-${tenantId}@jaytech.internal`;
  return db.customer.upsert({
    where: { tenantId_email: { tenantId, email } },
    update: {},
    create: {
      tenantId,
      firstName: "WaterWell",
      lastName: "Walk-In Voucher",
      email,
      phone: "+2348000000000",
      residentialAddress: "Water Well 8, Bonny Island (Over-the-Counter)",
      passwordHash: await hashPassword(randomBytes(16).toString("hex")),
      status: "ACTIVE",
      notes: "System account representing walk-in / prepaid printed voucher customers",
    },
  });
}

async function getVoucherRouter(tenantId: string, routerId?: string) {
  const router = await db.router.findFirst({
    where: { tenantId, ...(routerId ? { id: routerId } : {}) },
    orderBy: { lastSeenAt: "desc" },
  });
  if (!router) {
    redirect(`/admin/modules/vouchers?error=${encodeURIComponent("No configured router is available. Add or restore a router before creating vouchers.")}`);
  }
  return router;
}

// ==========================================
// 1. PLAN MANAGEMENT (HOURLY, DAILY, CRUD)
// ==========================================

export async function createPlan(formData: FormData) {
  const admin = await requireAnyTenantPermission(["billing.manage", "network.manage"]);
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/admin/plans?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid plan details")}`);
  }

  const routerProfileName = slugifyName(parsed.data.name);
  if (await db.plan.findFirst({ where: { tenantId: admin.tenantId, routerProfileName } })) {
    redirect(`/admin/plans?error=${encodeURIComponent("A plan already uses this RouterOS profile name. Choose a distinct package name.")}`);
  }

  const { validitySeconds, validityDays } = calculatePlanSeconds(parsed.data.durationValue, parsed.data.durationUnit);
  const router = await db.router.findFirst({
    where: { tenantId: admin.tenantId, status: { in: ["ONLINE", "DEGRADED"] } },
    orderBy: { lastSeenAt: "desc" },
  });

  const downloadKbps = Math.round(parsed.data.downloadMbps * 1000);
  const uploadKbps = Math.round(parsed.data.uploadMbps * 1000);
  const rateStr = (kbps: number) => (kbps % 1000 === 0 ? `${kbps / 1000}M` : `${kbps}k`);

  const plan = await db.plan.create({
    data: {
      tenantId: admin.tenantId,
      slug: `${routerProfileName}-${Date.now().toString(36)}`,
      name: parsed.data.name,
      description: parsed.data.description,
      priceKobo: parsed.data.priceNaira * 100,
      durationValue: parsed.data.durationValue,
      durationUnit: parsed.data.durationUnit,
      validitySeconds,
      validityDays,
      timeLimitType: parsed.data.timeLimitType,
      activationPolicy: parsed.data.activationPolicy,
      category: parsed.data.category,
      dataBytes: BigInt(Math.round(parsed.data.dataGb * 1024 ** 3)),
      downloadKbps,
      uploadKbps,
      simultaneousDevices: parsed.data.simultaneousDevices,
      trialMinutes: parsed.data.trialMinutes,
      routerProfileName,
      isPublished: parsed.data.isPublished,
      isFeatured: parsed.data.isFeatured,
      siteId: parsed.data.siteId || null,
      notes: parsed.data.notes || null,
    },
  });

  // Attempt direct RouterOS profile deployment if router is available
  let profileDeployed = false;
  let changePlanId: string | null = null;

  if (router) {
    try {
      const client = await getRouterClient(router.id, admin.tenantId);
      await client.upsertHotspotUserProfile({
        name: plan.routerProfileName,
        rateLimit: `${rateStr(plan.uploadKbps)}/${rateStr(plan.downloadKbps)}`,
        sharedUsers: plan.simultaneousDevices,
      });
      profileDeployed = true;
    } catch {
      // If direct REST call failed, generate a tracked RouterChangePlan
      const changePlan = await db.routerChangePlan.create({
        data: {
          tenantId: admin.tenantId,
          routerId: router.id,
          title: `${plan.name} RouterOS service profile`,
          summary: `Deploy the service profile required before customers can pay for ${plan.name}.`,
          riskLevel: "MEDIUM",
          requiresBackup: true,
          items: {
            create: {
              tenantId: admin.tenantId,
              position: 0,
              resource: "ip/hotspot/user/profile",
              action: "create",
              desiredData: {
                name: plan.routerProfileName,
                "rate-limit": `${rateStr(plan.uploadKbps)}/${rateStr(plan.downloadKbps)}`,
                "shared-users": String(plan.simultaneousDevices),
              },
              command: { method: "PUT", path: "ip/hotspot/user/profile" },
              rollback: { method: "DELETE", lookup: { name: plan.routerProfileName } },
              destructive: false,
            },
          },
        },
      });
      changePlanId = changePlan.id;
    }
  }

  // Never expose a package that the selected RouterOS service profile cannot
  // actually provision. It remains an editable draft until the profile is
  // deployed and verified.
  if (!profileDeployed && parsed.data.isPublished) {
    await db.plan.update({ where: { id: plan.id }, data: { isPublished: false } });
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_CREATED",
    resourceType: "Plan",
    resourceId: plan.id,
    metadata: { routerProfileName, profileDeployed, changePlanId, durationUnit: parsed.data.durationUnit, durationValue: parsed.data.durationValue, validitySeconds },
  });

  revalidatePath("/admin/plans");
  revalidatePath("/");
  revalidatePath("/packages");

  if (profileDeployed) {
    redirect(`/admin/plans?success=${encodeURIComponent(`Plan '${plan.name}' created and RouterOS profile synchronized.`)}`);
  } else if (changePlanId) {
    redirect(`/admin/change-plans/${changePlanId}`);
  } else {
    redirect(`/admin/plans?success=${encodeURIComponent(`Plan '${plan.name}' created as draft.`)}`);
  }
}

export async function updatePlan(formData: FormData) {
  const admin = await requireAnyTenantPermission(["billing.manage", "network.manage"]);
  const planId = String(formData.get("planId") ?? "");
  const plan = await db.plan.findFirstOrThrow({ where: { id: planId, tenantId: admin.tenantId } });

  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/admin/plans?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid update details")}`);
  }

  const { validitySeconds, validityDays } = calculatePlanSeconds(parsed.data.durationValue, parsed.data.durationUnit);
  const downloadKbps = Math.round(parsed.data.downloadMbps * 1000);
  const uploadKbps = Math.round(parsed.data.uploadMbps * 1000);

  const profileChanged = downloadKbps !== plan.downloadKbps
    || uploadKbps !== plan.uploadKbps
    || parsed.data.simultaneousDevices !== plan.simultaneousDevices;
  let profileSynchronized = !profileChanged;
  let profileSyncWarning = "";

  // Price, duration, data allowance and display edits do not change the
  // RouterOS profile. Do not silently unpublish those edits merely because the
  // private router management path happens to be unavailable.
  if (profileChanged) {
    const router = await db.router.findFirst({
      where: { tenantId: admin.tenantId },
      orderBy: { lastSeenAt: "desc" },
    });
    if (router) {
      try {
        const client = await getRouterClient(router.id, admin.tenantId);
        const rateStr = (kbps: number) => (kbps % 1000 === 0 ? `${kbps / 1000}M` : `${kbps}k`);
        await client.upsertHotspotUserProfile({
          name: plan.routerProfileName,
          rateLimit: `${rateStr(uploadKbps)}/${rateStr(downloadKbps)}`,
          sharedUsers: parsed.data.simultaneousDevices,
        });
        profileSynchronized = true;
      } catch (error) {
        profileSyncWarning = error instanceof Error ? error.message : "RouterOS profile synchronization failed";
      }
    } else {
      profileSyncWarning = "No HotSpot router is registered";
    }
  }

  if (parsed.data.isPublished && profileChanged && !profileSynchronized) {
    redirect(`/admin/plans?edit=${planId}&error=${encodeURIComponent(`Plan changes were not saved because RouterOS profile '${plan.routerProfileName}' could not be synchronized: ${profileSyncWarning}`)}`);
  }

  // A draft may only be promoted when the exact RouterOS profile is known to
  // exist. This check can use recent verified discovery data during a short
  // management-path outage.
  if (parsed.data.isPublished && !plan.isPublished && !profileChanged) {
    try {
      await assertHotspotPlanProvisionable(admin.tenantId, {
        routerProfileName: plan.routerProfileName,
        uploadKbps,
        downloadKbps,
        simultaneousDevices: parsed.data.simultaneousDevices,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "RouterOS profile verification failed";
      redirect(`/admin/plans?edit=${planId}&error=${encodeURIComponent(`Plan was not published: ${message}`)}`);
    }
  }

  await db.plan.update({
    where: { id: planId },
    data: {
      name: parsed.data.name,
      description: parsed.data.description,
      priceKobo: parsed.data.priceNaira * 100,
      durationValue: parsed.data.durationValue,
      durationUnit: parsed.data.durationUnit,
      validitySeconds,
      validityDays,
      timeLimitType: parsed.data.timeLimitType,
      activationPolicy: parsed.data.activationPolicy,
      category: parsed.data.category,
      dataBytes: BigInt(Math.round(parsed.data.dataGb * 1024 ** 3)),
      downloadKbps,
      uploadKbps,
      simultaneousDevices: parsed.data.simultaneousDevices,
      trialMinutes: parsed.data.trialMinutes,
      isPublished: parsed.data.isPublished,
      isFeatured: parsed.data.isFeatured,
      siteId: parsed.data.siteId || null,
      notes: parsed.data.notes || null,
    },
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_UPDATED",
    resourceType: "Plan",
    resourceId: planId,
    metadata: { name: parsed.data.name, validitySeconds, profileChanged, profileSynchronized, profileSyncWarning: profileSyncWarning || null },
  });

  revalidatePath("/admin/plans");
  revalidatePath("/");
  revalidatePath("/packages");
  const notice = profileSyncWarning
    ? `Plan '${parsed.data.name}' saved as a draft; RouterOS profile synchronization is still required.`
    : `Plan '${parsed.data.name}' updated successfully.`;
  redirect(`/admin/plans?success=${encodeURIComponent(notice)}`);
}

export async function duplicatePlan(formData: FormData) {
  const admin = await requireTenantPermission("billing.manage");
  const planId = String(formData.get("planId") ?? "");
  const original = await db.plan.findFirstOrThrow({ where: { id: planId, tenantId: admin.tenantId } });

  const newName = `${original.name} (Copy)`;
  const routerProfileName = slugifyName(`${newName}-${Date.now().toString(36).slice(-4)}`);

  const copy = await db.plan.create({
    data: {
      tenantId: admin.tenantId,
      slug: `${routerProfileName}-${Date.now().toString(36)}`,
      name: newName,
      description: original.description,
      priceKobo: original.priceKobo,
      durationValue: original.durationValue,
      durationUnit: original.durationUnit,
      validitySeconds: original.validitySeconds,
      validityDays: original.validityDays,
      timeLimitType: original.timeLimitType,
      activationPolicy: original.activationPolicy,
      category: original.category,
      dataBytes: original.dataBytes,
      downloadKbps: original.downloadKbps,
      uploadKbps: original.uploadKbps,
      simultaneousDevices: original.simultaneousDevices,
      trialMinutes: original.trialMinutes,
      routerProfileName,
      isPublished: false,
      isFeatured: false,
      siteId: original.siteId,
      notes: `Duplicated from ${original.name}`,
    },
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_DUPLICATED",
    resourceType: "Plan",
    resourceId: copy.id,
    metadata: { originalPlanId: original.id, newPlanName: newName },
  });

  revalidatePath("/admin/plans");
  redirect(`/admin/plans?success=${encodeURIComponent(`Plan duplicated as draft '${newName}'.`)}`);
}

export async function togglePlanPublish(formData: FormData) {
  const admin = await requireTenantPermission("billing.manage");
  const planId = String(formData.get("planId") ?? "");
  const plan = await db.plan.findFirstOrThrow({ where: { id: planId, tenantId: admin.tenantId } });

  const newPublished = !plan.isPublished;
  if (newPublished) {
    try {
      await assertHotspotPlanProvisionable(admin.tenantId, plan);
    } catch (error) {
      const message = error instanceof Error ? error.message : "RouterOS profile verification failed";
      redirect(`/admin/plans?error=${encodeURIComponent(`Plan '${plan.name}' was not published: ${message}`)}`);
    }
  }
  await db.plan.update({ where: { id: planId }, data: { isPublished: newPublished } });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_PUBLISH_TOGGLED",
    resourceType: "Plan",
    resourceId: planId,
    metadata: { isPublished: newPublished },
  });

  revalidatePath("/admin/plans");
  revalidatePath("/");
  revalidatePath("/packages");
  redirect(`/admin/plans?success=${encodeURIComponent(`Plan '${plan.name}' is now ${newPublished ? "published to customer portal" : "unpublished (draft)"}.`)}`);
}

export async function archivePlan(formData: FormData) {
  const admin = await requireTenantPermission("billing.manage");
  const planId = String(formData.get("planId") ?? "");
  const plan = await db.plan.findFirstOrThrow({ where: { id: planId, tenantId: admin.tenantId } });

  await db.plan.update({ where: { id: planId }, data: { active: false, isPublished: false } });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_ARCHIVED",
    resourceType: "Plan",
    resourceId: planId,
    metadata: { name: plan.name },
  });

  revalidatePath("/admin/plans");
  revalidatePath("/");
  revalidatePath("/packages");
  redirect(`/admin/plans?success=${encodeURIComponent(`Plan '${plan.name}' archived. Historical purchases remain preserved.`)}`);
}

/** Permanently remove an unused plan. Plans with historical records are retained and must be archived. */
export async function deletePlan(formData: FormData) {
  const admin = await requireTenantPermission("billing.manage");
  const planId = String(formData.get("planId") ?? "");
  const plan = await db.plan.findFirst({
    where: { id: planId, tenantId: admin.tenantId },
    include: { _count: { select: { orders: true, vouchers: true, subscriptions: true, voucherBatches: true } } },
  });
  if (!plan) redirect("/admin/plans?error=Plan+not+found");

  const references = plan._count.orders + plan._count.vouchers + plan._count.subscriptions + plan._count.voucherBatches;
  if (references > 0) {
    redirect(`/admin/plans?error=${encodeURIComponent(`'${plan.name}' cannot be permanently deleted because it has ${references} historical record(s). Archive it instead.`)}`);
  }

  await db.plan.delete({ where: { id: plan.id } });
  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_DELETED",
    resourceType: "Plan",
    resourceId: plan.id,
    metadata: { name: plan.name, routerProfileName: plan.routerProfileName },
  });
  revalidatePath("/admin/plans");
  revalidatePath("/");
  revalidatePath("/packages");
  redirect(`/admin/plans?success=${encodeURIComponent(`Plan '${plan.name}' was permanently deleted.`)}`);
}

/**
 * Seed editable draft WaterWell Wifi pilot plan templates as specified in Requirement #8.
 */
export async function seedPilotPlanTemplates() {
  const admin = await requireTenantPermission("billing.manage");

  const templates = [
    {
      name: "Quick Connect",
      description: "Fast 1-hour internet access for short tasks and communication.",
      priceNaira: 250,
      durationValue: 1,
      durationUnit: "HOURS" as const,
      validitySeconds: 3600,
      validityDays: 1,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "HOURLY" as const,
      dataGb: 2,
      downloadMbps: 5,
      uploadMbps: 2,
      simultaneousDevices: 1,
      isPublished: true,
      isFeatured: false,
    },
    {
      name: "Extended Connect",
      description: "2-hour internet pass with generous 4 GB allowance for streaming and work.",
      priceNaira: 400,
      durationValue: 2,
      durationUnit: "HOURS" as const,
      validitySeconds: 7200,
      validityDays: 1,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "HOURLY" as const,
      dataGb: 4,
      downloadMbps: 5,
      uploadMbps: 2,
      simultaneousDevices: 1,
      isPublished: true,
      isFeatured: true,
    },
    {
      name: "Day Pass",
      description: "Full 24-hour internet access with 8 GB high-speed quota.",
      priceNaira: 650,
      durationValue: 1,
      durationUnit: "DAYS" as const,
      validitySeconds: 86400,
      validityDays: 1,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "DAILY" as const,
      dataGb: 8,
      downloadMbps: 7,
      uploadMbps: 3,
      simultaneousDevices: 1,
      isPublished: true,
      isFeatured: true,
    },
    {
      name: "Weekly Connect",
      description: "7-day package with 25 GB quota, shared across up to 2 devices.",
      priceNaira: 2500,
      durationValue: 7,
      durationUnit: "DAYS" as const,
      validitySeconds: 7 * 86400,
      validityDays: 7,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "WEEKLY" as const,
      dataGb: 25,
      downloadMbps: 10,
      uploadMbps: 4,
      simultaneousDevices: 2,
      isPublished: true,
      isFeatured: false,
    },
    {
      name: "Monthly Connect",
      description: "30-day package with 50 GB quota, shared across up to 2 devices.",
      priceNaira: 7500,
      durationValue: 30,
      durationUnit: "DAYS" as const,
      validitySeconds: 30 * 86400,
      validityDays: 30,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "MONTHLY" as const,
      dataGb: 50,
      downloadMbps: 10,
      uploadMbps: 5,
      simultaneousDevices: 2,
      isPublished: true,
      isFeatured: false,
    },
    {
      name: "Home Connect",
      description: "High-capacity 30-day household broadband with 100 GB allowance and 3 simultaneous devices.",
      priceNaira: 15000,
      durationValue: 30,
      durationUnit: "DAYS" as const,
      validitySeconds: 30 * 86400,
      validityDays: 30,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "MONTHLY" as const,
      dataGb: 100,
      downloadMbps: 10,
      uploadMbps: 3,
      simultaneousDevices: 3,
      isPublished: true,
      isFeatured: true,
    },
  ];

  const router = await db.router.findFirst({
    where: { tenantId: admin.tenantId, status: { in: ["ONLINE", "DEGRADED"] } },
    orderBy: { lastSeenAt: "desc" },
  });

  let createdCount = 0;
  for (const t of templates) {
    const routerProfileName = slugifyName(t.name);
    const existing = await db.plan.findFirst({
      where: { tenantId: admin.tenantId, OR: [{ name: t.name }, { routerProfileName }] },
    });
    if (!existing) {
      const plan = await db.plan.create({
        data: {
          tenantId: admin.tenantId,
          slug: `${routerProfileName}-${Date.now().toString(36)}`,
          name: t.name,
          description: t.description,
          priceKobo: t.priceNaira * 100,
          durationValue: t.durationValue,
          durationUnit: t.durationUnit,
          validitySeconds: t.validitySeconds,
          validityDays: t.validityDays,
          timeLimitType: t.timeLimitType,
          activationPolicy: "FIRST_LOGIN",
          category: t.category,
          dataBytes: BigInt(Math.round(t.dataGb * 1024 ** 3)),
          downloadKbps: Math.round(t.downloadMbps * 1000),
          uploadKbps: Math.round(t.uploadMbps * 1000),
          simultaneousDevices: t.simultaneousDevices,
          trialMinutes: 0,
          routerProfileName,
          // A package is public only after its RouterOS profile is verified.
          isPublished: false,
          isFeatured: t.isFeatured,
          notes: "WaterWell Wifi pilot template",
        },
      });

      // Synchronize RouterOS profile if router is connected
      if (router) {
        try {
          const client = await getRouterClient(router.id, admin.tenantId);
          const rateStr = (kbps: number) => (kbps % 1000 === 0 ? `${kbps / 1000}M` : `${kbps}k`);
          await client.upsertHotspotUserProfile({
            name: plan.routerProfileName,
            rateLimit: `${rateStr(plan.uploadKbps)}/${rateStr(plan.downloadKbps)}`,
            sharedUsers: plan.simultaneousDevices,
          });
          await db.plan.update({ where: { id: plan.id }, data: { isPublished: t.isPublished } });
        } catch {
          // Leave it as a draft until an operator deploys the profile.
        }
      }
      createdCount++;
    }
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "PLAN_TEMPLATES_SEEDED",
    resourceType: "Plan",
    resourceId: "batch",
    metadata: { createdCount },
  });

  revalidatePath("/admin/plans");
  revalidatePath("/");
  revalidatePath("/packages");
  redirect(`/admin/plans?success=${encodeURIComponent(`Initialized ${createdCount} WaterWell Wifi pilot plan templates.`)}`);
}

// ==========================================
// 2. CUSTOMER MANAGEMENT (FULL CRUD & ACTIONS)
// ==========================================

export async function createCustomer(formData: FormData) {
  const admin = await requireTenantPermission("customers.manage");
  const parsed = customerAdminCreateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/admin/customers?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid customer details")}`);
  }

  const existingEmail = await db.customer.findUnique({
    where: { tenantId_email: { tenantId: admin.tenantId, email: parsed.data.email } },
  });
  if (existingEmail) {
    redirect(`/admin/customers?error=${encodeURIComponent("A customer with this email address already exists.")}`);
  }

  const existingPhone = await db.customer.findUnique({
    where: { tenantId_phone: { tenantId: admin.tenantId, phone: parsed.data.phone } },
  });
  if (existingPhone) {
    redirect(`/admin/customers?error=${encodeURIComponent("A customer with this phone number already exists.")}`);
  }

  const initialPassword = parsed.data.password || randomBytes(8).toString("hex");
  const passwordHash = await hashPassword(initialPassword);

  const customer = await db.customer.create({
    data: {
      tenantId: admin.tenantId,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      residentialAddress: parsed.data.residentialAddress,
      passwordHash,
      status: parsed.data.status,
      siteId: parsed.data.siteId || null,
      notes: parsed.data.notes || null,
    },
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CUSTOMER_CREATED",
    resourceType: "Customer",
    resourceId: customer.id,
    metadata: { email: customer.email, phone: customer.phone },
  });

  revalidatePath("/admin/customers");
  redirect(`/admin/customers/${customer.id}?success=${encodeURIComponent(`Customer ${customer.firstName} ${customer.lastName} created.`)}`);
}

export async function updateCustomer(formData: FormData) {
  const admin = await requireTenantPermission("customers.manage");
  const parsed = customerAdminUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const customerId = String(formData.get("customerId") ?? "");
    redirect(`/admin/customers/${customerId || ""}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid update details")}`);
  }

  const customer = await db.customer.findFirstOrThrow({
    where: { id: parsed.data.customerId, tenantId: admin.tenantId },
  });

  // Verify unique email/phone if changed
  if (parsed.data.email !== customer.email) {
    const existing = await db.customer.findUnique({
      where: { tenantId_email: { tenantId: admin.tenantId, email: parsed.data.email } },
    });
    if (existing && existing.id !== customer.id) {
      redirect(`/admin/customers/${customer.id}?error=${encodeURIComponent("Email address is already in use by another customer.")}`);
    }
  }

  if (parsed.data.phone !== customer.phone) {
    const existing = await db.customer.findUnique({
      where: { tenantId_phone: { tenantId: admin.tenantId, phone: parsed.data.phone } },
    });
    if (existing && existing.id !== customer.id) {
      redirect(`/admin/customers/${customer.id}?error=${encodeURIComponent("Phone number is already in use by another customer.")}`);
    }
  }

  const statusChangedToSuspended = customer.status !== "SUSPENDED" && parsed.data.status === "SUSPENDED";
  const statusChangedToActive = customer.status === "SUSPENDED" && parsed.data.status === "ACTIVE";

  await db.customer.update({
    where: { id: customer.id },
    data: {
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      residentialAddress: parsed.data.residentialAddress,
      status: parsed.data.status,
      siteId: parsed.data.siteId || null,
      notes: parsed.data.notes || null,
    },
  });

  // If status changed to SUSPENDED, suspend network access on RouterOS
  if (statusChangedToSuspended) {
    await enforceCustomerNetworkSuspension(customer.id, admin.tenantId, "Customer account marked suspended by administrator");
  } else if (statusChangedToActive) {
    await enforceCustomerNetworkReactivation(customer.id, admin.tenantId);
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CUSTOMER_UPDATED",
    resourceType: "Customer",
    resourceId: customer.id,
    metadata: { status: parsed.data.status, email: parsed.data.email },
  });

  revalidatePath("/admin/customers");
  revalidatePath(`/admin/customers/${customer.id}`);
  redirect(`/admin/customers/${customer.id}?success=${encodeURIComponent("Customer profile updated successfully.")}`);
}

export async function suspendCustomer(formData: FormData) {
  const admin = await requireTenantPermission("customers.manage");
  const customerId = String(formData.get("customerId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) {
    redirect(`/admin/customers/${customerId}?error=${encodeURIComponent("A suspension reason of at least 5 characters is required.")}`);
  }

  const customer = await db.customer.findFirstOrThrow({ where: { id: customerId, tenantId: admin.tenantId } });

  await db.customer.update({
    where: { id: customerId },
    data: {
      status: "SUSPENDED",
      notes: customer.notes ? `${customer.notes}\n[Suspended: ${reason} on ${new Date().toISOString()}]` : `[Suspended: ${reason}]`,
    },
  });

  await enforceCustomerNetworkSuspension(customerId, admin.tenantId, reason);

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CUSTOMER_SUSPENDED",
    resourceType: "Customer",
    resourceId: customerId,
    metadata: { reason },
  });

  revalidatePath("/admin/customers");
  revalidatePath(`/admin/customers/${customerId}`);
  redirect(`/admin/customers/${customerId}?success=${encodeURIComponent("Customer and network access suspended.")}`);
}

export async function reactivateCustomer(formData: FormData) {
  const admin = await requireTenantPermission("customers.manage");
  const customerId = String(formData.get("customerId") ?? "");

  await db.customer.update({
    where: { id: customerId, tenantId: admin.tenantId },
    data: { status: "ACTIVE" },
  });

  await enforceCustomerNetworkReactivation(customerId, admin.tenantId);

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CUSTOMER_REACTIVATED",
    resourceType: "Customer",
    resourceId: customerId,
  });

  revalidatePath("/admin/customers");
  revalidatePath(`/admin/customers/${customerId}`);
  redirect(`/admin/customers/${customerId}?success=${encodeURIComponent("Customer reactivated successfully.")}`);
}

export async function resetCustomerHotspotPassword(formData: FormData) {
  const admin = await requireTenantPermission("customers.manage");
  const customerId = String(formData.get("customerId") ?? "");
  const newPassword = String(formData.get("password") ?? "").trim() || generateVoucherPassword();

  const vouchers = await db.voucher.findMany({
    where: { customerId, tenantId: admin.tenantId, status: { in: ["ACTIVE", "PENDING"] }, revokedAt: null },
    include: { router: true },
  });

  if (!vouchers.length) {
    redirect(`/admin/customers/${customerId}?error=${encodeURIComponent("No active or pending vouchers exist for this customer.")}`);
  }

  const encryptedPassword = encryptSecret(newPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const failures: string[] = [];

  for (const voucher of vouchers) {
    try {
      if (voucher.routerUserId) {
        const client = await getRouterClient(voucher.routerId, admin.tenantId);
        await client.request(`ip/hotspot/user/${encodeURIComponent(voucher.routerUserId)}`, {
          method: "PATCH",
          body: { password: newPassword },
        });
        await client.disconnectUserActiveSessions(voucher.username);
      }
      await db.voucher.update({ where: { id: voucher.id }, data: { encryptedPassword, lastError: null } });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      failures.push(`${voucher.username}: ${msg}`);
      await db.voucher.update({ where: { id: voucher.id }, data: { lastError: `Password rotation failed: ${msg}`.slice(0, 2000) } });
    }
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CUSTOMER_HOTSPOT_PASSWORD_RESET",
    resourceType: "Customer",
    resourceId: customerId,
    metadata: { voucherCount: vouchers.length, failedCount: failures.length, credentialsLogged: false },
  });

  revalidatePath(`/admin/customers/${customerId}`);
  if (failures.length) {
    redirect(`/admin/customers/${customerId}?error=${encodeURIComponent(`RouterOS password update failed for ${failures.length} voucher(s): ${failures.join("; ")}`)}`);
  }
  redirect(`/admin/customers/${customerId}?success=${encodeURIComponent("HotSpot password rotated and active sessions disconnected. Open the voucher record to reveal or copy the new password.")}`);
}

async function enforceCustomerNetworkSuspension(customerId: string, tenantId: string, reason: string) {
  const allVouchers = await db.voucher.findMany({
    where: { customerId, tenantId },
    include: { router: true, subscription: true },
  });
  const vouchers = filterVouchersForCustomerSuspension(allVouchers);

  for (const voucher of vouchers) {
    try {
      const client = await getRouterClient(voucher.routerId, tenantId);
      if (voucher.routerUserId) {
        await client.updateHotspotUserDisabled(voucher.routerUserId, true, `Customer suspended: ${reason}`);
      }
      await client.disconnectUserActiveSessions(voucher.username);
    } catch {
      // Router might be offline; continue to persist DB status
    }
    await db.voucher.update({ where: { id: voucher.id }, data: { status: "SUSPENDED" } });
    if (voucher.subscription && ["ACTIVE", "PENDING"].includes(voucher.subscription.status)) {
      await db.subscription.update({ where: { id: voucher.subscription.id }, data: { status: "SUSPENDED" } });
    }
  }
}

async function enforceCustomerNetworkReactivation(customerId: string, tenantId: string) {
  const candidates = await db.voucher.findMany({
    where: { customerId, tenantId, status: "SUSPENDED", revokedAt: null },
    include: { router: true, subscription: true, plan: true },
  });
  const vouchers = filterVouchersForCustomerReactivation(candidates, new Date());

  for (const voucher of vouchers) {
    try {
      const client = await getRouterClient(voucher.routerId, tenantId);
      if (voucher.routerUserId) {
        await client.updateHotspotUserDisabled(voucher.routerUserId, false, "Reactivated");
      }
    } catch {
      // Router might be offline
    }
    const nextVoucherStatus = voucher.provisionedAt ? "ACTIVE" : "PENDING";
    const deferred = defersUntilFirstLogin(voucher.plan) && !voucher.activatedAt;
    await db.voucher.update({ where: { id: voucher.id }, data: { status: nextVoucherStatus } });
    if (voucher.subscription) {
      await db.subscription.update({
        where: { id: voucher.subscription.id },
        data: { status: nextVoucherStatus === "ACTIVE" && !deferred ? "ACTIVE" : "PENDING" },
      });
    }
  }
}

// ==========================================
// 3. VOUCHER MANAGEMENT (GENERATE, BULK, REVOKE)
// ==========================================

export async function generateVoucher(formData: FormData) {
  const admin = await requireAnyTenantPermission(["customers.manage", "billing.manage", "network.manage"]);
  const parsed = voucherGenerateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/admin/modules/vouchers?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid voucher parameters")}`);
  }

  const plan = await db.plan.findFirst({ where: { id: parsed.data.planId, tenantId: admin.tenantId } });
  if (!plan) redirect(`/admin/modules/vouchers?error=${encodeURIComponent("The selected plan no longer exists.")}`);

  const router = await getVoucherRouter(admin.tenantId, parsed.data.routerId || undefined);

  const customer = parsed.data.customerId
    ? await db.customer.findFirst({ where: { id: parsed.data.customerId, tenantId: admin.tenantId } })
    : await getOrCreateDefaultWalkInCustomer(admin.tenantId);
  if (!customer) redirect(`/admin/modules/vouchers?error=${encodeURIComponent("The selected customer no longer exists.")}`);

  const validitySecs = plan.validitySeconds && plan.validitySeconds > 0 ? plan.validitySeconds : Math.max(1, plan.validityDays) * 86400;
  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + validitySecs * 1000);
  const limitUptimeSeconds = plan.timeLimitType === "ACCUMULATED_ONLINE_TIME" ? validitySecs : undefined;

  const orderRef = `ADMIN-VOUCH-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const baseUsername = parsed.data.customerId
    ? slugifyName(`${customer.firstName}-${customer.lastName}`)
    : `ww-${plan.category.toLowerCase().slice(0, 3)}-${randomBytes(3).toString("hex")}`;
  const password = generateVoucherPassword();

  let finalUsername = baseUsername;
  let attempt = 1;
  while (await db.voucher.findUnique({ where: { tenantId_username: { tenantId: admin.tenantId, username: finalUsername } } })) {
    attempt++;
    finalUsername = `${baseUsername}-${attempt}`;
    if (attempt > 100) finalUsername = `ww-${randomBytes(5).toString("hex")}`;
  }

  // Persist pending order, voucher, subscription and durable worker job atomically.
  // Order status transitions to FULFILLED ONLY after RouterOS confirms user creation.
  const { order, voucher, job } = await db.$transaction(async (transaction) => {
    const createdOrder = await transaction.order.create({
      data: {
        tenantId: admin.tenantId,
        reference: orderRef,
        customerId: customer.id,
        planId: plan.id,
        amountKobo: plan.priceKobo,
        status: "PROVISIONING",
      },
    });
    const createdVoucher = await transaction.voucher.create({
      data: {
        tenantId: admin.tenantId,
        orderId: createdOrder.id,
        customerId: customer.id,
        planId: plan.id,
        routerId: router.id,
        username: finalUsername,
        encryptedPassword: encryptSecret(password, coreEnv().CREDENTIAL_ENCRYPTION_KEY),
        status: "PENDING",
        provisionIdempotencyKey: `admin-order:${createdOrder.id}`,
        uptimeLimitSeconds: limitUptimeSeconds,
        notes: parsed.data.notes || "Admin-issued voucher",
      },
    });
    await transaction.subscription.create({
      data: {
        tenantId: admin.tenantId,
        customerId: customer.id,
        planId: plan.id,
        voucherId: createdVoucher.id,
        status: "PENDING",
        startsAt,
        expiresAt,
        quotaBytes: plan.dataBytes,
        downloadKbps: plan.downloadKbps,
        uploadKbps: plan.uploadKbps,
        simultaneousDevices: plan.simultaneousDevices,
      },
    });
    const uniqueKey = `admin-provision:${createdOrder.id}`;
    const createdJob = await transaction.job.create({
      data: {
        tenantId: admin.tenantId,
        type: JobType.PROVISION_ADMIN_VOUCHER,
        orderId: createdOrder.id,
        uniqueKey,
        payload: { orderId: createdOrder.id },
        maxAttempts: Number(process.env.JOB_MAX_ATTEMPTS ?? 12),
      },
    });
    return { order: createdOrder, voucher: createdVoucher, job: createdJob };
  });

  let provisionedImmediately = false;
  let lastError: string | null = router.status === "OFFLINE" ? (router.lastError || "Router is offline") : null;
  if (router.status !== "OFFLINE") {
    try {
      await provisionAdminOrder(order.id, admin.tenantId);
      await completeJob(job.id);
      provisionedImmediately = true;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await db.voucher.update({ where: { id: voucher.id }, data: { status: "PENDING", lastError: lastError.slice(0, 2000) } });
      await db.order.update({ where: { id: order.id }, data: { status: "PROVISIONING", failureReason: lastError.slice(0, 2000) } });
    }
  } else if (lastError) {
    await db.voucher.update({ where: { id: voucher.id }, data: { lastError: lastError.slice(0, 2000) } });
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "VOUCHER_GENERATED",
    resourceType: "Voucher",
    resourceId: voucher.id,
    metadata: { username: finalUsername, routerId: router.id, planName: plan.name, provisionedImmediately, queuedJobId: job.id, error: lastError },
  });

  revalidatePath("/admin/modules/vouchers");
  revalidatePath(`/admin/customers/${customer.id}`);

  if (provisionedImmediately) {
    redirect(`/admin/modules/vouchers/${voucher.id}?success=${encodeURIComponent("Voucher created and provisioned to RouterOS.")}`);
  } else {
    redirect(`/admin/modules/vouchers/${voucher.id}?error=${encodeURIComponent(`Voucher queued for durable RouterOS provisioning (${lastError ?? "Router offline"}). Order will be marked Fulfilled once RouterOS confirms creation.`)}`);
  }
}

export async function bulkGenerateVouchers(formData: FormData) {
  const admin = await requireTenantPermission("billing.manage");
  const parsed = voucherGenerateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/admin/modules/vouchers?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid bulk parameters")}`);
  }

  const quantity = Math.min(100, Math.max(1, parsed.data.quantity));
  const plan = await db.plan.findFirst({ where: { id: parsed.data.planId, tenantId: admin.tenantId } });
  if (!plan) redirect(`/admin/modules/vouchers?error=${encodeURIComponent("The selected plan no longer exists.")}`);

  const router = await getVoucherRouter(admin.tenantId, parsed.data.routerId || undefined);
  const customer = await getOrCreateDefaultWalkInCustomer(admin.tenantId);

  const batchNumber = `BATCH-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
  const batchName = parsed.data.batchName || `${quantity}x ${plan.name} (${batchNumber})`;
  const validitySecs = plan.validitySeconds && plan.validitySeconds > 0 ? plan.validitySeconds : Math.max(1, plan.validityDays) * 86400;
  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + validitySecs * 1000);
  const limitUptimeSeconds = plan.timeLimitType === "ACCUMULATED_ONLINE_TIME" ? validitySecs : undefined;
  const maxAttempts = Number(process.env.JOB_MAX_ATTEMPTS ?? 12);
  const encryptionKey = coreEnv().CREDENTIAL_ENCRYPTION_KEY;

  const batch = await db.$transaction(async (transaction) => {
    const createdBatch = await transaction.voucherBatch.create({
      data: {
        tenantId: admin.tenantId,
        batchCode: batchNumber,
        name: batchName,
        planId: plan.id,
        quantity,
        createdById: admin.id,
        notes: `${parsed.data.notes ? `${parsed.data.notes} | ` : ""}Queued ${quantity} vouchers for durable background RouterOS provisioning.`,
      },
    });

    for (let i = 0; i < quantity; i++) {
      const orderRef = `BATCH-ORD-${batchNumber}-${i + 1}-${randomBytes(3).toString("hex").toUpperCase()}`;
      const order = await transaction.order.create({
        data: {
          tenantId: admin.tenantId,
          reference: orderRef,
          customerId: customer.id,
          planId: plan.id,
          amountKobo: plan.priceKobo,
          status: "PROVISIONING",
        },
      });

      const username = `ww-${plan.category.toLowerCase().slice(0, 3)}-${randomBytes(4).toString("hex")}`;
      const password = generateVoucherPassword();

      const voucher = await transaction.voucher.create({
        data: {
          tenantId: admin.tenantId,
          batchId: createdBatch.id,
          orderId: order.id,
          customerId: customer.id,
          planId: plan.id,
          routerId: router.id,
          username,
          encryptedPassword: encryptSecret(password, encryptionKey),
          status: "PENDING",
          provisionIdempotencyKey: `bulk-order:${order.id}`,
          uptimeLimitSeconds: limitUptimeSeconds,
          notes: `Bulk batch ${batchNumber}`,
        },
      });

      await transaction.subscription.create({
        data: {
          tenantId: admin.tenantId,
          customerId: customer.id,
          planId: plan.id,
          voucherId: voucher.id,
          status: "PENDING",
          startsAt,
          expiresAt,
          quotaBytes: plan.dataBytes,
          downloadKbps: plan.downloadKbps,
          uploadKbps: plan.uploadKbps,
          simultaneousDevices: plan.simultaneousDevices,
        },
      });

      await transaction.job.create({
        data: {
          tenantId: admin.tenantId,
          type: JobType.PROVISION_ADMIN_VOUCHER,
          orderId: order.id,
          uniqueKey: `admin-provision:${order.id}`,
          payload: { orderId: order.id },
          maxAttempts,
        },
      });
    }

    return createdBatch;
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "VOUCHER_BATCH_GENERATED",
    resourceType: "VoucherBatch",
    resourceId: batch.id,
    metadata: { batchNumber, requestedQuantity: quantity, queuedForWorker: true },
  });

  revalidatePath("/admin/modules/vouchers");
  redirect(`/admin/modules/vouchers?batch=${batch.id}&success=${encodeURIComponent(`Generated batch of ${quantity} vouchers and queued durable RouterOS provisioning.`)}`);
}

/**
 * Revoke Voucher (Requirement #10):
 * 1. Require reason and confirmation.
 * 2. Disable/remove RouterOS HotSpot user.
 * 3. Terminate related active HotSpot sessions.
 * 4. Invalidate HotSpot cookie state.
 * 5. Update DB status to REVOKED, record actor, reason and router result.
 */
export async function revokeVoucher(formData: FormData) {
  const admin = await requireAnyTenantPermission(["customers.manage", "billing.manage", "network.manage"]);
  const voucherId = String(formData.get("voucherId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) {
    redirect(`/admin/modules/vouchers?error=${encodeURIComponent("A revocation reason of at least 5 characters is required.")}`);
  }

  const voucher = await db.voucher.findFirstOrThrow({
    where: { id: voucherId, tenantId: admin.tenantId },
    include: { router: true, subscription: true },
  });

  let routerSuccess = false;
  let routerMessage = "";

  try {
    const client = await getRouterClient(voucher.routerId, admin.tenantId);
    if (voucher.routerUserId) {
      await client.updateHotspotUserDisabled(voucher.routerUserId, true, `Revoked: ${reason}`);
    }
    // Disconnect active sessions immediately
    await client.disconnectUserActiveSessions(voucher.username);
    routerSuccess = true;
    routerMessage = "Router user disabled and active sessions terminated.";
  } catch (err) {
    routerMessage = `Router communication error: ${err instanceof Error ? err.message : String(err)}`;
  }

  await db.voucher.update({
    where: { id: voucherId },
    data: {
      status: "REVOKED",
      revokedAt: new Date(),
      revocationReason: reason,
      notes: voucher.notes ? `${voucher.notes}\n[Revoked: ${reason} on ${new Date().toISOString()}]` : `[Revoked: ${reason}]`,
    },
  });

  if (voucher.subscription) {
    await db.subscription.update({
      where: { id: voucher.subscription.id },
      data: { status: "CANCELLED" },
    });
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "VOUCHER_REVOKED",
    resourceType: "Voucher",
    resourceId: voucherId,
    metadata: { username: voucher.username, reason, routerSuccess, routerMessage },
  });

  revalidatePath("/admin/modules/vouchers");
  revalidatePath("/admin/subscriptions");
  redirect(`/admin/modules/vouchers?success=${encodeURIComponent(`Voucher ${voucher.username} revoked. ${routerMessage}`)}`);
}

// ==========================================
// 4. SUBSCRIPTION OPERATIONS
// ==========================================

export async function suspendSubscription(formData: FormData) {
  const admin = await requireAnyTenantPermission(["customers.manage", "billing.manage", "network.manage"]);
  const subscriptionId = String(formData.get("subscriptionId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) {
    redirect(`/admin/subscriptions?error=${encodeURIComponent("A suspension reason is required.")}`);
  }

  const subscription = await db.subscription.findFirstOrThrow({
    where: { id: subscriptionId, tenantId: admin.tenantId },
    include: { voucher: { include: { router: true } } },
  });

  try {
    const client = await getRouterClient(subscription.voucher.routerId, admin.tenantId);
    const users = await client.request<RouterOsRecord[]>("ip/hotspot/user");
    const routerUser = users.find((item) => item.name === subscription.voucher.username);

    if (routerUser?.[".id"]) {
      await client.request(`ip/hotspot/user/${encodeURIComponent(String(routerUser[".id"]))}`, {
        method: "PATCH",
        body: { disabled: "yes", comment: `${String(routerUser.comment ?? "")} suspended:${reason}`.slice(0, 240) },
      });
    }
    await client.disconnectUserActiveSessions(subscription.voucher.username);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    redirect(`/admin/subscriptions?error=${encodeURIComponent(`RouterOS suspension failed; database state preserved: ${message}`)}`);
  }

  await db.$transaction([
    db.subscription.update({ where: { id: subscriptionId }, data: { status: "SUSPENDED" } }),
    db.voucher.update({ where: { id: subscription.voucherId }, data: { status: "SUSPENDED" } }),
  ]);

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "SUBSCRIPTION_SUSPENDED",
    resourceType: "Subscription",
    resourceId: subscriptionId,
    metadata: { reason, username: subscription.voucher.username },
  });

  revalidatePath("/admin/subscriptions");
  revalidatePath("/admin/modules/vouchers");
  redirect(`/admin/subscriptions?success=${encodeURIComponent("Subscription suspended and active sessions disconnected.")}`);
}

export async function unsuspendSubscription(formData: FormData) {
  const admin = await requireAnyTenantPermission(["customers.manage", "billing.manage", "network.manage"]);
  const subscriptionId = String(formData.get("subscriptionId") ?? "");

  const subscription = await db.subscription.findFirstOrThrow({
    where: { id: subscriptionId, tenantId: admin.tenantId },
    include: { voucher: { include: { router: true } } },
  });

  if (subscription.status !== "SUSPENDED" || subscription.voucher.revokedAt) {
    redirect(`/admin/subscriptions?error=${encodeURIComponent("Only suspended, non-revoked subscriptions can be unsuspended.")}`);
  }

  if (subscription.expiresAt <= new Date()) {
    redirect(`/admin/subscriptions?error=${encodeURIComponent("Cannot unsuspend an expired subscription. Please extend or renew instead.")}`);
  }

  try {
    const client = await getRouterClient(subscription.voucher.routerId, admin.tenantId);
    const users = await client.request<RouterOsRecord[]>("ip/hotspot/user");
    const routerUser = users.find((item) => item.name === subscription.voucher.username);

    if (routerUser?.[".id"]) {
      await client.request(`ip/hotspot/user/${encodeURIComponent(String(routerUser[".id"]))}`, {
        method: "PATCH",
        body: { disabled: "no", comment: `${String(routerUser.comment ?? "")} reactivated`.slice(0, 240) },
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    redirect(`/admin/subscriptions?error=${encodeURIComponent(`RouterOS reactivation failed: ${message}`)}`);
  }

  await db.$transaction([
    db.subscription.update({ where: { id: subscriptionId }, data: { status: "ACTIVE" } }),
    db.voucher.update({ where: { id: subscription.voucherId }, data: { status: "ACTIVE" } }),
  ]);

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "SUBSCRIPTION_UNSUSPENDED",
    resourceType: "Subscription",
    resourceId: subscriptionId,
    metadata: { username: subscription.voucher.username },
  });

  revalidatePath("/admin/subscriptions");
  revalidatePath("/admin/modules/vouchers");
  redirect(`/admin/subscriptions?success=${encodeURIComponent("Subscription unsuspended and reactivated on router.")}`);
}

export async function extendSubscription(formData: FormData) {
  const admin = await requireAnyTenantPermission(["billing.manage", "network.manage"]);
  const subscriptionId = String(formData.get("subscriptionId") ?? "");
  const additionalHours = Number(formData.get("additionalHours") ?? 0);
  const additionalDays = Number(formData.get("additionalDays") ?? 0);
  const additionalGb = Number(formData.get("additionalGb") ?? 0);

  const totalExtraSeconds = additionalHours * 3600 + additionalDays * 86400;
  if (totalExtraSeconds <= 0 && additionalGb <= 0) {
    redirect(`/admin/subscriptions?error=${encodeURIComponent("Specify additional time or data quota to extend.")}`);
  }

  const subscription = await db.subscription.findFirstOrThrow({
    where: { id: subscriptionId, tenantId: admin.tenantId },
    include: { voucher: { include: { router: true } }, plan: true },
  });

  if (subscription.voucher.revokedAt || subscription.voucher.status === "REVOKED") {
    redirect(`/admin/subscriptions?error=${encodeURIComponent("Cannot extend a revoked voucher subscription.")}`);
  }

  const baseDate = subscription.expiresAt > new Date() ? subscription.expiresAt : new Date();
  const newExpiresAt = new Date(baseDate.getTime() + totalExtraSeconds * 1000);
  const extraBytes = BigInt(Math.round(additionalGb * 1024 ** 3));
  const newQuotaBytes = subscription.quotaBytes + extraBytes;
  const newUptimeLimitSeconds = subscription.plan.timeLimitType === "ACCUMULATED_ONLINE_TIME"
    ? (subscription.voucher.uptimeLimitSeconds ?? subscription.plan.validitySeconds) + totalExtraSeconds
    : undefined;

  try {
    const client = await getRouterClient(subscription.voucher.routerId, admin.tenantId);
    await client.renewHotspotUser({
      username: subscription.voucher.username,
      profile: subscription.plan.routerProfileName,
      sharedUsers: subscription.simultaneousDevices,
      downloadKbps: subscription.downloadKbps,
      uploadKbps: subscription.uploadKbps,
      totalQuotaBytes: newQuotaBytes,
      expiresAt: newExpiresAt,
      voucherId: subscription.voucherId,
      limitUptimeSeconds: newUptimeLimitSeconds,
      enforceCalendarExpiry: subscription.plan.timeLimitType === "ELAPSED_VALIDITY",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    redirect(`/admin/subscriptions?error=${encodeURIComponent(`RouterOS extension failed; subscription was not modified: ${message}`)}`);
  }

  await db.$transaction([
    db.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: "ACTIVE",
        expiresAt: newExpiresAt,
        quotaBytes: newQuotaBytes,
      },
    }),
    db.voucher.update({
      where: { id: subscription.voucherId },
      data: { status: "ACTIVE", ...(newUptimeLimitSeconds == null ? {} : { uptimeLimitSeconds: newUptimeLimitSeconds }) },
    }),
  ]);

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "SUBSCRIPTION_EXTENDED",
    resourceType: "Subscription",
    resourceId: subscriptionId,
    metadata: { additionalHours, additionalDays, additionalGb, newExpiresAt: newExpiresAt.toISOString() },
  });

  revalidatePath("/admin/subscriptions");
  redirect(`/admin/subscriptions?success=${encodeURIComponent(`Subscription extended until ${newExpiresAt.toLocaleString("en-NG")}.`)}`);
}

// ==========================================
// 5. ROUTEROS HOTSPOT USER PROFILES (CRUD)
// ==========================================

export async function createHotspotUserProfile(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const routerId = String(formData.get("routerId") ?? "");
  const name = slugifyName(String(formData.get("name") ?? ""));
  const rateLimit = String(formData.get("rateLimit") ?? "").trim();
  const sharedUsers = Number(formData.get("sharedUsers") ?? 1);
  const sessionTimeout = String(formData.get("sessionTimeout") ?? "").trim() || undefined;
  const idleTimeout = String(formData.get("idleTimeout") ?? "").trim() || undefined;
  const keepaliveTimeout = String(formData.get("keepaliveTimeout") ?? "").trim() || undefined;

  if (!name || name.length < 2) {
    redirect(`/admin/network?error=${encodeURIComponent("A valid profile name is required.")}`);
  }

  const router = routerId
    ? await db.router.findFirstOrThrow({ where: { id: routerId, tenantId: admin.tenantId } })
    : await db.router.findFirstOrThrow({ where: { tenantId: admin.tenantId, status: { in: ["ONLINE", "DEGRADED"] } } });

  const client = await getRouterClient(router.id, admin.tenantId);
  await client.upsertHotspotUserProfile({
    name,
    rateLimit: rateLimit || "0/0",
    sharedUsers: sharedUsers > 0 ? sharedUsers : 1,
    sessionTimeout,
    idleTimeout,
    keepaliveTimeout,
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "ROUTEROS_PROFILE_CREATED",
    resourceType: "Router",
    resourceId: router.id,
    metadata: { profileName: name, rateLimit, sharedUsers },
  });

  revalidatePath("/admin/network");
  redirect(`/admin/network?success=${encodeURIComponent(`RouterOS profile '${name}' created on ${router.name}.`)}`);
}

export async function deleteHotspotUserProfile(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const routerId = String(formData.get("routerId") ?? "");
  const profileName = String(formData.get("profileName") ?? "").trim();

  const router = routerId
    ? await db.router.findFirstOrThrow({ where: { id: routerId, tenantId: admin.tenantId } })
    : await db.router.findFirstOrThrow({ where: { tenantId: admin.tenantId, status: { in: ["ONLINE", "DEGRADED"] } } });

  const client = await getRouterClient(router.id, admin.tenantId);
  await client.deleteHotspotUserProfile(profileName);

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "ROUTEROS_PROFILE_DELETED",
    resourceType: "Router",
    resourceId: router.id,
    metadata: { profileName },
  });

  revalidatePath("/admin/network");
  redirect(`/admin/network?success=${encodeURIComponent(`RouterOS profile '${profileName}' deleted from ${router.name}.`)}`);
}

// ==========================================
// 6. ROUTEROS HOTSPOT USERS & SESSIONS
// ==========================================

export async function toggleRouterHotspotUser(formData: FormData) {
  const admin = await requireAnyTenantPermission(["network.manage", "customers.manage"]);
  const routerId = String(formData.get("routerId") ?? "");
  const routerUserId = String(formData.get("routerUserId") ?? "");
  const username = String(formData.get("username") ?? "");
  const disabled = formData.get("disabled") === "true";

  const router = await db.router.findFirstOrThrow({ where: { id: routerId, tenantId: admin.tenantId } });
  const client = await getRouterClient(router.id, admin.tenantId);

  await client.updateHotspotUserDisabled(routerUserId, disabled, `Admin toggle`);
  if (disabled && username) {
    await client.disconnectUserActiveSessions(username);
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: disabled ? "ROUTER_USER_DISABLED" : "ROUTER_USER_ENABLED",
    resourceType: "Router",
    resourceId: routerId,
    metadata: { routerUserId, username, disabled },
  });

  revalidatePath("/admin/network");
  redirect(`/admin/network?success=${encodeURIComponent(`RouterOS user '${username}' ${disabled ? "disabled and sessions disconnected" : "enabled"}.`)}`);
}

export async function deleteRouterHotspotUser(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const routerId = String(formData.get("routerId") ?? "");
  const routerUserId = String(formData.get("routerUserId") ?? "");
  const username = String(formData.get("username") ?? "");

  const router = await db.router.findFirstOrThrow({ where: { id: routerId, tenantId: admin.tenantId } });
  const client = await getRouterClient(router.id, admin.tenantId);

  if (username) {
    await client.disconnectUserActiveSessions(username);
  }
  await client.request(`ip/hotspot/user/${encodeURIComponent(routerUserId)}`, { method: "DELETE" });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "ROUTER_USER_DELETED",
    resourceType: "Router",
    resourceId: routerId,
    metadata: { routerUserId, username },
  });

  revalidatePath("/admin/network");
  redirect(`/admin/network?success=${encodeURIComponent(`RouterOS user '${username}' removed from router.`)}`);
}

export async function disconnectHotspotSession(formData: FormData) {
  const admin = await requireAnyTenantPermission(["network.manage", "customers.manage"]);
  const sessionId = String(formData.get("sessionId") ?? "");
  const liveRouterId = String(formData.get("routerId") ?? "");
  const liveRouterSessionId = String(formData.get("routerSessionId") ?? "");
  const liveUsername = String(formData.get("username") ?? "");
  const session = sessionId
    ? await db.hotspotSession.findFirstOrThrow({ where: { id: sessionId, tenantId: admin.tenantId }, include: { router: true } })
    : null;
  const router = session?.router ?? await db.router.findFirstOrThrow({ where: { id: liveRouterId, tenantId: admin.tenantId } });
  const routerSessionId = session?.routerOsId ?? liveRouterSessionId;
  const username = session?.username ?? liveUsername;
  if (!routerSessionId) redirect(`/admin/network?error=${encodeURIComponent("The live RouterOS session could not be identified.")}`);

  const client = await getRouterClient(router.id, admin.tenantId);
  await client.request(`ip/hotspot/active/${encodeURIComponent(routerSessionId)}`, { method: "DELETE" });
  await db.hotspotSession.updateMany({ where: { routerId: router.id, routerOsId: routerSessionId }, data: { active: false, endedAt: new Date() } });

  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "HOTSPOT_SESSION_DISCONNECTED", resourceType: "HotspotSession", resourceId: sessionId || `${router.id}:${routerSessionId}`, metadata: { username, routerId: router.id, routerSessionId } });
  revalidatePath("/admin/network");
  redirect(`/admin/network?success=${encodeURIComponent(`HotSpot session for '${username || "unknown user"}' disconnected.`)}`);
}

// ==========================================
// 7. ADMINISTRATOR & SYSTEM POLICIES
// ==========================================

export async function createAdministrator(formData: FormData) {
  const actor = await requireTenantPermission("tenant.manage");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "CUSTOMER_SUPPORT") as "OWNER" | "ADMINISTRATOR" | "NETWORK_ENGINEER" | "BILLING_FINANCE" | "CUSTOMER_SUPPORT" | "READ_ONLY";
  if (name.length < 2 || !email.includes("@") || password.length < 12) {
    redirect(`/admin/administrators?error=${encodeURIComponent("Use a valid name, email, role and password of at least 12 characters.")}`);
  }

  const existingAdmin = await db.admin.findUnique({
    where: { email },
    select: { id: true, platformRole: true, memberships: { select: { tenantId: true } } },
  });

  const authCheck = validateAdminCreationAuthorization({
    actorPlatformRole: actor.platformRole,
    actorTenantRole: actor.tenantRole,
    actorTenantId: actor.tenantId,
    requestedRole: role,
    existingAdmin,
  });
  if (!authCheck.ok) {
    redirect(`/admin/administrators?error=${encodeURIComponent(authCheck.error)}`);
  }

  const passwordHash = await hashPassword(password);
  const admin = await db.$transaction(async (transaction) => {
    const created = existingAdmin
      ? await transaction.admin.update({ where: { id: existingAdmin.id }, data: { name, passwordHash, active: true } })
      : await transaction.admin.create({ data: { name, email, passwordHash } });
    await transaction.tenantMembership.create({
      data: { tenantId: actor.tenantId, adminId: created.id, role, active: true },
    });
    return created;
  });

  await audit({ tenantId: actor.tenantId, adminId: actor.id, actorType: "ADMIN", action: "TENANT_ADMIN_CREATED", resourceType: "Admin", resourceId: admin.id, metadata: { role } });
  revalidatePath("/admin/administrators");
  redirect(`/admin/administrators?success=${encodeURIComponent(`Administrator ${name} created with role ${role}.`)}`);
}

export async function updateTrialPolicy(formData: FormData) {
  const actor = await requireTenantPermission("network.manage");
  const enabled = formData.get("enabled") === "on";
  const durationMinutes = Number(formData.get("durationMinutes"));
  const repeatAfterDays = Number(formData.get("repeatAfterDays"));
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440 || !Number.isInteger(repeatAfterDays) || repeatAfterDays < 1 || repeatAfterDays > 365) {
    redirect(`/admin/settings?error=${encodeURIComponent("Trial duration or repeat interval is invalid.")}`);
  }
  const value = { enabled, durationMinutes, repeatAfterDays, eligibility: "ROUTEROS_MAC_WINDOW", warnMacRandomization: true };
  await db.systemSetting.upsert({ where: { tenantId_key: { tenantId: actor.tenantId, key: "trial.policy" } }, update: { value }, create: { tenantId: actor.tenantId, key: "trial.policy", value } });
  await audit({ tenantId: actor.tenantId, adminId: actor.id, actorType: "ADMIN", action: "TRIAL_POLICY_UPDATED", resourceType: "SystemSetting", resourceId: "trial.policy", metadata: value });
  revalidatePath("/admin/settings");
  redirect(`/admin/settings?success=${encodeURIComponent("Trial policy updated.")}`);
}
