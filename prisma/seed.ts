import { PrismaPg } from "@prisma/adapter-pg";
import { PlatformRole, PrismaClient, TenantRole } from "../src/generated/prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  const tenant = await prisma.tenant.upsert({
    where: { slug: "bonny-pilot" },
    update: {},
    create: {
      id: "tenant_bonny_pilot",
      slug: "bonny-pilot",
      name: "JayTech Bonny ISP",
      legalName: "JayTech",
      status: "ACTIVE",
      deploymentMode: "PRIVATE_SELF_HOSTED",
      supportEmail: process.env.SUPPORT_EMAIL ?? "support@jaytech.local",
      supportPhone: process.env.SUPPORT_PHONE ?? "+2348012345678",
      featureEntitlements: { hotspot: true, routerOnboarding: true, pppoe: false, cpeManagement: false },
      usageLimits: { sites: 5, routers: 25, customers: 10_000 },
    },
  });

  const site = await prisma.site.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: "WW8-MAIN" } },
    update: {},
    create: {
      id: "site_water_well_8",
      tenantId: tenant.id,
      name: "Water Well 8 — Main Sector",
      code: "WW8-MAIN",
      description: "First Starlink-powered mANTBox pilot site",
      address: "Bonny Island, Nigeria",
      managementCidrs: ["127.0.0.1/32", "100.64.0.0/10"],
    },
  });

  const pilotSaasPlan = await prisma.saasPlan.upsert({
    where: { code: "PILOT" },
    update: {},
    create: { code: "PILOT", name: "JayTech Pilot", priceKobo: 0, featureEntitlements: { hotspot: true, routerOnboarding: true }, usageLimits: { sites: 5, routers: 25 } },
  });
  const existingSaasSubscription = await prisma.saasSubscription.findFirst({ where: { tenantId: tenant.id, status: { in: ["TRIAL", "ACTIVE"] } } });
  if (!existingSaasSubscription) {
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1);
    await prisma.saasSubscription.create({ data: { tenantId: tenant.id, saasPlanId: pilotSaasPlan.id, status: "ACTIVE", currentPeriodStart: now, currentPeriodEnd: periodEnd } });
  }

  await prisma.siteConnector.upsert({
    where: { tenantId_siteId_name: { tenantId: tenant.id, siteId: site.id, name: "Bonny Ubuntu connector" } },
    update: {},
    create: { tenantId: tenant.id, siteId: site.id, name: "Bonny Ubuntu connector", capabilities: ["routeros-rest", "monitoring", "provisioning", "offline-jobs"] },
  });

  const pilotPlans = [
    {
      slug: "quick-connect-1h",
      name: "Quick Connect",
      description: "Fast 1-hour internet access for short tasks and communication.",
      priceKobo: 25_000,
      durationValue: 1,
      durationUnit: "HOURS" as const,
      validitySeconds: 3600,
      validityDays: 1,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "HOURLY" as const,
      dataBytes: 2n * 1024n * 1024n * 1024n,
      downloadKbps: 5_000,
      uploadKbps: 2_000,
      simultaneousDevices: 1,
      routerProfileName: "quick-connect",
      isPublished: false,
      isFeatured: false,
    },
    {
      slug: "extended-connect-2h",
      name: "Extended Connect",
      description: "2-hour internet pass with generous 4 GB allowance for streaming and work.",
      priceKobo: 40_000,
      durationValue: 2,
      durationUnit: "HOURS" as const,
      validitySeconds: 7200,
      validityDays: 1,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "HOURLY" as const,
      dataBytes: 4n * 1024n * 1024n * 1024n,
      downloadKbps: 5_000,
      uploadKbps: 2_000,
      simultaneousDevices: 1,
      routerProfileName: "extended-connect",
      isPublished: false,
      isFeatured: true,
    },
    {
      slug: "day-pass-24h",
      name: "Day Pass",
      description: "Full 24-hour internet access with 8 GB high-speed quota.",
      priceKobo: 65_000,
      durationValue: 1,
      durationUnit: "DAYS" as const,
      validitySeconds: 86400,
      validityDays: 1,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "DAILY" as const,
      dataBytes: 8n * 1024n * 1024n * 1024n,
      downloadKbps: 7_000,
      uploadKbps: 3_000,
      simultaneousDevices: 1,
      routerProfileName: "day-pass",
      isPublished: false,
      isFeatured: true,
    },
    {
      slug: "weekly-connect-7d",
      name: "Weekly Connect",
      description: "7-day package with 25 GB quota, shared across up to 2 devices.",
      priceKobo: 250_000,
      durationValue: 7,
      durationUnit: "DAYS" as const,
      validitySeconds: 7 * 86400,
      validityDays: 7,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "WEEKLY" as const,
      dataBytes: 25n * 1024n * 1024n * 1024n,
      downloadKbps: 10_000,
      uploadKbps: 4_000,
      simultaneousDevices: 2,
      routerProfileName: "weekly-connect",
      isPublished: false,
      isFeatured: false,
    },
    {
      slug: "monthly-connect-30d",
      name: "Monthly Connect",
      description: "30-day package with 50 GB quota, shared across up to 2 devices.",
      priceKobo: 750_000,
      durationValue: 30,
      durationUnit: "DAYS" as const,
      validitySeconds: 30 * 86400,
      validityDays: 30,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "MONTHLY" as const,
      dataBytes: 50n * 1024n * 1024n * 1024n,
      downloadKbps: 10_000,
      uploadKbps: 5_000,
      simultaneousDevices: 2,
      routerProfileName: "monthly-connect",
      isPublished: false,
      isFeatured: false,
    },
    {
      slug: "home-connect-100gb",
      name: "Home Connect",
      description: "High-capacity 30-day household broadband with 100 GB allowance and 3 simultaneous devices.",
      priceKobo: 1_500_000,
      durationValue: 30,
      durationUnit: "DAYS" as const,
      validitySeconds: 30 * 86400,
      validityDays: 30,
      timeLimitType: "ELAPSED_VALIDITY" as const,
      category: "MONTHLY" as const,
      dataBytes: 100n * 1024n * 1024n * 1024n,
      downloadKbps: 10_000,
      uploadKbps: 3_000,
      simultaneousDevices: 3,
      routerProfileName: "home-connect",
      isPublished: false,
      isFeatured: true,
    },
  ];

  for (const p of pilotPlans) {
    await prisma.plan.upsert({
      where: { tenantId_slug: { tenantId: tenant.id, slug: p.slug } },
      update: {
        name: p.name,
        description: p.description,
        priceKobo: p.priceKobo,
        durationValue: p.durationValue,
        durationUnit: p.durationUnit,
        validitySeconds: p.validitySeconds,
        validityDays: p.validityDays,
        timeLimitType: p.timeLimitType,
        category: p.category,
        dataBytes: p.dataBytes,
        downloadKbps: p.downloadKbps,
        uploadKbps: p.uploadKbps,
        simultaneousDevices: p.simultaneousDevices,
        routerProfileName: p.routerProfileName,
        isFeatured: p.isFeatured,
      },
      create: {
        tenantId: tenant.id,
        ...p,
      },
    });
  }

  await prisma.systemSetting.upsert({
    where: { tenantId_key: { tenantId: tenant.id, key: "network.desiredArchitecture" } },
    update: {},
    create: {
      tenantId: tenant.id,
      key: "network.desiredArchitecture",
      value: {
        wanInterface: "ether1",
        customerBridge: "bridge-hotspot",
        customerInterfaces: ["wifi1", "wifi2"],
        gatewayCidr: "10.50.0.1/24",
        dhcpRange: "10.50.0.10-10.50.0.250",
        managementIsolationRequired: true,
      },
    },
  });

  await prisma.systemSetting.upsert({
    where: { tenantId_key: { tenantId: tenant.id, key: "outage.compensationPolicy" } },
    update: {},
    create: {
      tenantId: tenant.id,
      key: "outage.compensationPolicy",
      value: { activatedBeforeOutageOnly: true, includeNeverActivated: false, includePlannedMaintenance: false, compensateExpiredDuringOutage: true, requireSeparateApprover: false, ownerApprovalThresholdMinutes: 0, minimumOutageMinutes: 30, goodwillMinutes: 0, selectedPlanIds: [] },
    },
  });

  await prisma.systemSetting.upsert({
    where: { tenantId_key: { tenantId: tenant.id, key: "outage.monitoring" } },
    update: {},
    create: {
      tenantId: tenant.id,
      key: "outage.monitoring",
      value: { enabled: true, failureThreshold: 3, recoveryThreshold: 1, externalHeartbeatEnabled: false, approvalRequired: true },
    },
  });

  await prisma.systemSetting.upsert({
    where: { tenantId_key: { tenantId: tenant.id, key: "trial.policy" } },
    update: {},
    create: {
      tenantId: tenant.id,
      key: "trial.policy",
      value: { enabled: true, durationMinutes: 20, repeatAfterDays: 30, eligibility: "ROUTEROS_MAC_WINDOW", warnMacRandomization: true },
    },
  });

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  if (email && password && password.length >= 12) {
    const admin = await prisma.admin.upsert({
      where: { email },
      update: { platformRole: PlatformRole.SUPER_ADMIN },
      create: {
        name: "JayTech Administrator",
        email,
        passwordHash: await hash(password, 12),
        platformRole: PlatformRole.SUPER_ADMIN,
      },
    });
    await prisma.tenantMembership.upsert({
      where: { tenantId_adminId: { tenantId: tenant.id, adminId: admin.id } },
      update: { active: true, role: TenantRole.OWNER },
      create: { tenantId: tenant.id, adminId: admin.id, role: TenantRole.OWNER },
    });
  } else {
    console.warn("Admin not seeded: set ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD (12+ characters).");
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
