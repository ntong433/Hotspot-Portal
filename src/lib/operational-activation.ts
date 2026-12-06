import { Prisma, type ActivationCheckStatus } from "@/generated/prisma/client";
import type { DeviceReconciliation } from "@/lib/device-capabilities";
import { analyzeHotspotCoverage, discoverHotspotTopology } from "@/lib/hotspot-topology";

type JsonRecord = Record<string, unknown>;

export type ActivationCheckResult = {
  checkKey: string;
  title: string;
  status: ActivationCheckStatus;
  details: string;
  actionPath?: string;
  evidence?: JsonRecord;
};

export async function persistAutomaticActivationChecks(
  transaction: Prisma.TransactionClient,
  input: {
    tenantId: string;
    deviceId: string;
    routerId: string;
    snapshot: Record<string, unknown>;
    reconciliation: DeviceReconciliation;
    checkedAt?: Date;
  },
) {
  const checkedAt = input.checkedAt ?? new Date();
  const [onboarding, paymentCredential, emailCredential, portalVersion, activePlans, activeVoucher, successfulPayment, testPayment, deliveredEmail, authenticatedSession] = await Promise.all([
    transaction.routerOnboarding.findFirst({ where: { tenantId: input.tenantId, routerId: input.routerId }, orderBy: { createdAt: "desc" } }),
    transaction.tenantPaymentCredential.findFirst({ where: { tenantId: input.tenantId, provider: "PAYSTACK", active: true }, orderBy: { updatedAt: "desc" } }),
    transaction.tenantEmailCredential.findUnique({ where: { tenantId: input.tenantId } }),
    transaction.captivePortalTemplateVersion.findFirst({ where: { tenantId: input.tenantId, template: { deviceId: input.deviceId }, status: "DEPLOYED" }, orderBy: { deployedAt: "desc" } }),
    transaction.plan.count({ where: { tenantId: input.tenantId, serviceType: "HOTSPOT", active: true } }),
    transaction.voucher.findFirst({ where: { tenantId: input.tenantId, routerId: input.routerId, status: "ACTIVE", provisionedAt: { not: null } }, orderBy: { provisionedAt: "desc" } }),
    transaction.payment.findFirst({ where: { tenantId: input.tenantId, status: "SUCCESS", verifiedAt: { not: null }, order: { voucher: { routerId: input.routerId } } }, orderBy: { verifiedAt: "desc" } }),
    transaction.payment.findFirst({ where: { tenantId: input.tenantId, status: "SUCCESS", verifiedAt: { not: null }, merchantCredential: { mode: "test" }, order: { voucher: { routerId: input.routerId } } }, orderBy: { verifiedAt: "desc" } }),
    transaction.emailDelivery.findFirst({ where: { tenantId: input.tenantId, status: "SENT", voucher: { routerId: input.routerId } }, orderBy: { sentAt: "desc" } }),
    transaction.hotspotSession.findFirst({ where: { tenantId: input.tenantId, routerId: input.routerId, subscriptionId: { not: null } }, orderBy: { observedAt: "desc" } }),
  ]);

  const addresses = records(input.snapshot.addresses);
  const dhcpServers = records(input.snapshot.dhcpServers);
  const nat = records(input.snapshot.nat);
  const filters = records(input.snapshot.firewall);
  const hotspotServers = records(input.snapshot.hotspotServers).filter(enabled);
  const hotspotUserProfiles = records(input.snapshot.hotspotUserProfiles).filter((item) => stringValue(item.name) !== "default");
  const topology = discoverHotspotTopology(input.snapshot);
  const coverage = analyzeHotspotCoverage(topology, topology.customerWifi.map((item) => item.name));
  const customerBridge = coverage.targetBridge ?? input.reconciliation.context.customerBridge;
  const customerAddress = addresses.find((item) => stringValue(item.address).startsWith("10.50.0.1/") && stringValue(item.interface) === customerBridge);
  const customerDhcp = dhcpServers.find((item) => stringValue(item.interface) === customerBridge && enabled(item));
  const customerNat = nat.find((item) => stringValue(item.chain) === "srcnat" && stringValue(item.action) === "masquerade" && (stringValue(item["src-address"]).startsWith("10.50.0.") || !stringValue(item["src-address"])));
  const managementProtection = filters.some((item) => /drop|reject/i.test(stringValue(item.action)) && /192\.168\.99\.|8291|443/.test(JSON.stringify(item)));
  const routerRole = input.reconciliation.roles.find((item) => item.role === "ROUTER");
  const wifiCapability = input.reconciliation.capabilities.find((item) => item.capability === "WIFI_CONFIGURATION");
  const hotspotCapability = input.reconciliation.capabilities.find((item) => item.capability === "HOTSPOT_USERS");
  const checks: ActivationCheckResult[] = [
    check("router-onboarding", "Router onboarding", onboarding?.status === "CONNECTED" ? "CONFIGURED" : "CONFIGURATION_REQUIRED", onboarding?.status === "CONNECTED" ? "The onboarding record is connected to this canonical device." : "Complete authenticated RouterOS onboarding.", `/admin/routers/${input.routerId}`, { onboardingStatus: onboarding?.status ?? null }),
    check("secure-api", "Secure RouterOS API connectivity", routerRole?.status === "OPERATIONAL" ? "OPERATIONAL_TEST_VERIFIED" : "FAILED", routerRole?.status === "OPERATIONAL" ? "Trusted HTTPS REST connectivity succeeded." : "RouterOS HTTPS REST is not currently reachable.", `/admin/network/devices/${input.deviceId}/overview`),
    check("hardware-discovery", "Hardware and role discovery", wifiCapability?.configured ? "CONFIGURED" : "VERIFICATION_PENDING", wifiCapability?.configured ? `Detected ${topology.managementWifi.map((item) => item.ssid).join(", ") || "management WiFi"} and customer SSIDs ${topology.customerWifi.map((item) => item.ssid).join(", ") || "none"}.` : "Run read-only capability rediscovery.", `/admin/network/devices/${input.deviceId}/overview`, input.reconciliation.context),
    check("customer-network", "Customer network configuration", customerAddress && customerDhcp ? "CONFIGURED" : "CONFIGURATION_REQUIRED", customerAddress && customerDhcp ? `Customer addressing and DHCP are configured on ${customerBridge} for ${topology.customerWifi.map((item) => item.ssid).join(" and ")}.` : `The customer WiFi is detected, but 10.50.0.0/24 DHCP is not configured on ${customerBridge ?? "its bridge"}.`, `/admin/network/devices/${input.deviceId}/hotspot`, { customerBridge, customerAddress: customerAddress?.address ?? null, dhcpServer: customerDhcp?.name ?? null, customerSsids: topology.customerWifi.map((item) => item.ssid), boundLeaseEvidence: coverage.boundLeases.map((item) => item.address) }),
    check("hotspot-server", "MikroTik HotSpot service", hotspotCapability?.operational ? "CONFIGURED" : "CONFIGURATION_REQUIRED", hotspotServers.length ? `${hotspotServers.length} enabled HotSpot server(s) discovered.` : coverage.hotspotDeviceModeAllowed === false ? "No RouterOS HotSpot server exists, and system/device-mode reports hotspot=false. Enable it with RouterOS physical confirmation, then rediscover before creating a plan." : "No RouterOS HotSpot server exists. Generate and approve a protected setup plan.", `/admin/network/devices/${input.deviceId}/hotspot`, { servers: hotspotServers.length, deviceModeHotspotAllowed: coverage.hotspotDeviceModeAllowed }),
    check("hotspot-profiles", "HotSpot package profiles", hotspotUserProfiles.length && activePlans ? "CONFIGURED" : "CONFIGURATION_REQUIRED", hotspotUserProfiles.length ? `${hotspotUserProfiles.length} non-default RouterOS profile(s) discovered for ${activePlans} active application plan(s).` : "Create reviewed RouterOS user profiles matching active service plans.", `/admin/network/devices/${input.deviceId}/bandwidth`, { routerProfiles: hotspotUserProfiles.length, activePlans }),
    check("captive-portal", "RouterOS-hosted captive portal", portalVersion ? "CONFIGURED" : "CONFIGURATION_REQUIRED", portalVersion ? `Template version ${portalVersion.version} is recorded as deployed.` : "Design and validate a tenant-branded template. Deployment remains blocked until HotSpot and file-transfer permission are ready.", `/admin/network/devices/${input.deviceId}/captive-portal`),
    check("customer-internet", "Customer DHCP, NAT, isolation and internet access", customerAddress && customerDhcp && customerNat && managementProtection ? "VERIFICATION_PENDING" : "CONFIGURATION_REQUIRED", customerAddress && customerDhcp && customerNat && managementProtection ? "Configuration is present; verify internet access from an actual customer device." : "Customer NAT and explicit protection of the management subnet are incomplete.", `/admin/network/devices/${input.deviceId}/hotspot`, { address: Boolean(customerAddress), dhcp: Boolean(customerDhcp), nat: Boolean(customerNat), managementProtection }),
    check("paystack-api", "Paystack API configuration", paymentCredential?.healthStatus === "HEALTHY" ? "CONFIGURED" : "CONFIGURATION_REQUIRED", paymentCredential?.healthStatus === "HEALTHY" ? `${paymentCredential.mode.toUpperCase()} credentials passed the last API check.` : "Enable and verify tenant Paystack credentials.", "/admin/settings/integrations/payment-gateways/paystack", { mode: paymentCredential?.mode ?? null, checkedAt: paymentCredential?.lastValidatedAt?.toISOString() ?? null }),
    check("paystack-webhook", "Paystack webhook delivery", paymentCredential?.lastWebhookAt ? "OPERATIONAL_TEST_VERIFIED" : "VERIFICATION_PENDING", paymentCredential?.lastWebhookAt ? `A signed webhook was accepted at ${paymentCredential.lastWebhookAt.toISOString()}.` : "The public endpoint is configured, but no valid signed webhook has been received yet.", "/admin/settings/integrations/payment-gateways/paystack"),
    check("email-delivery", "Credential email delivery", deliveredEmail ? "OPERATIONAL_TEST_VERIFIED" : emailCredential?.enabled && emailCredential.healthStatus === "HEALTHY" ? "VERIFICATION_PENDING" : "CONFIGURATION_REQUIRED", deliveredEmail ? `Voucher credentials were delivered at ${deliveredEmail.sentAt?.toISOString() ?? deliveredEmail.updatedAt.toISOString()}.` : emailCredential?.enabled ? "SMTP is configured; complete a real voucher delivery test." : "Configure and verify tenant SMTP before customer delivery.", "/admin/settings/integrations/email-delivery"),
    check("controlled-voucher", "Controlled test voucher", activeVoucher ? "OPERATIONAL_TEST_VERIFIED" : "VERIFICATION_PENDING", activeVoucher ? `Voucher ${activeVoucher.username} is active and linked to the router.` : "Create a controlled purchase only after HotSpot profiles are configured.", "/admin/modules/vouchers"),
    check("routeros-provisioning", "Voucher provisioning in RouterOS", activeVoucher?.routerUserId ? "OPERATIONAL_TEST_VERIFIED" : "VERIFICATION_PENDING", activeVoucher?.routerUserId ? "The application created and re-read the RouterOS HotSpot user." : "No application voucher has completed RouterOS post-create verification.", "/admin/modules/vouchers"),
    check("hotspot-authentication", "Actual customer HotSpot authentication", authenticatedSession ? "OPERATIONAL_TEST_VERIFIED" : "VERIFICATION_PENDING", authenticatedSession ? `An authenticated subscription session was observed at ${authenticatedSession.observedAt.toISOString()}.` : "Connect a customer device, sign in with the controlled voucher and wait for session synchronization.", `/admin/network/devices/${input.deviceId}/connected-clients`),
    check("paystack-test-payment", "Paystack test-mode end-to-end payment", testPayment ? "OPERATIONAL_TEST_VERIFIED" : "VERIFICATION_PENDING", testPayment ? `A test-mode payment was independently verified at ${testPayment.verifiedAt?.toISOString()}.` : paymentCredential?.mode === "live" ? "The active gateway is LIVE. Do not treat live readiness as a substitute for the required controlled test-mode flow." : "Complete a controlled Paystack test transaction.", "/admin/settings/integrations/payment-gateways/paystack"),
    check("production-readiness", "Production payment, delivery and package enforcement", successfulPayment && activeVoucher && deliveredEmail && authenticatedSession ? "PRODUCTION_READY" : "VERIFICATION_PENDING", successfulPayment && activeVoucher && deliveredEmail && authenticatedSession ? "Payment verification, provisioning, delivery and authentication all have observable evidence." : "Production readiness remains pending until payment, provisioning, email delivery and actual HotSpot authentication all succeed.", `/admin/network/devices/${input.deviceId}/operational-activation`),
  ];

  for (const item of checks) {
    await transaction.deviceActivationCheck.upsert({
      where: { deviceId_checkKey: { deviceId: input.deviceId, checkKey: item.checkKey } },
      update: { tenantId: input.tenantId, title: item.title, status: item.status, details: item.details, actionPath: item.actionPath, evidence: (item.evidence ?? {}) as Prisma.InputJsonValue, checkedAt },
      create: { tenantId: input.tenantId, deviceId: input.deviceId, checkKey: item.checkKey, title: item.title, status: item.status, details: item.details, actionPath: item.actionPath, evidence: (item.evidence ?? {}) as Prisma.InputJsonValue, checkedAt },
    });
  }
  return checks;
}

function check(checkKey: string, title: string, status: ActivationCheckStatus, details: string, actionPath?: string, evidence?: JsonRecord): ActivationCheckResult {
  return { checkKey, title, status, details, actionPath, evidence };
}
function records(value: unknown): JsonRecord[] { return Array.isArray(value) ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : []; }
function stringValue(value: unknown) { return value == null ? "" : String(value); }
function truthy(value: unknown) { return value === true || ["true", "yes", "enabled"].includes(stringValue(value).toLowerCase()); }
function enabled(item: JsonRecord) { return !truthy(item.disabled) && !truthy(item.invalid); }
