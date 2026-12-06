import type { IconName } from "@/components/ui/icons";

export type AdminMenuItem = {
  type: "item";
  text: string;
  href: string;
  icon: IconName;
  keywords?: string[];
};

export type AdminMenuGroup = {
  type: "group";
  text: string;
  icon: IconName;
  children: AdminMenuItem[];
};

export type AdminMenuHeader = {
  type: "header";
  text: string;
};

export type AdminMenuNode = AdminMenuHeader | AdminMenuItem | AdminMenuGroup;

export const adminMenu: AdminMenuNode[] = [
  {
    type: "item",
    text: "Overview",
    href: "/admin",
    icon: "speedometer",
    keywords: ["dashboard", "kpi", "home", "operations"],
  },
  { type: "header", text: "SaaS Platform" },
  {
    type: "item",
    text: "SaaS Administration",
    href: "/admin/modules/saas-administration",
    icon: "cloud-check",
    keywords: ["platform", "tenants", "multi-tenant"],
  },
  {
    type: "item",
    text: "ISP Organizations",
    href: "/admin/organizations",
    icon: "building",
    keywords: ["tenants", "isp", "organizations"],
  },
  { type: "header", text: "Network & Hardware" },
  {
    type: "item",
    text: "Sites / POPs",
    href: "/admin/sites",
    icon: "map-pin",
    keywords: ["pop", "tower", "location", "site"],
  },
  {
    type: "group",
    text: "Routers & Devices",
    icon: "router",
    children: [
      {
        type: "item",
        text: "Network devices",
        href: "/admin/routers",
        icon: "dot",
        keywords: ["mikrotik", "gateway", "router", "devices"],
      },
      {
        type: "item",
        text: "Add MikroTik",
        href: "/admin/network-devices/add/mikrotik",
        icon: "dot",
        keywords: ["onboard", "bootstrap", "add router", "mikrotik", "rb5009", "mantbox"],
      },
      {
        type: "item",
        text: "Add Switch / AP / CPE",
        href: "/admin/network-devices/add/device",
        icon: "dot",
        keywords: ["switch", "access point", "cpe", "snmp", "grandstream", "omada", "cpe210"],
      },
      {
        type: "item",
        text: "Vendor Controllers",
        href: "/admin/network/controllers",
        icon: "dot",
        keywords: ["omada", "grandstream", "gwn", "controller", "sync", "cloud"],
      },
      {
        type: "item",
        text: "Change plans",
        href: "/admin/change-plans",
        icon: "dot",
        keywords: ["approve", "config", "diff", "apply"],
      },
    ],
  },
  {
    type: "item",
    text: "Access Points",
    href: "/admin/access-points",
    icon: "sector",
    keywords: ["ap", "wireless", "sector", "radio", "wifi"],
  },
  {
    type: "item",
    text: "Network Topology",
    href: "/admin/modules/network-topology",
    icon: "topology",
    keywords: ["graph", "uplink", "links", "topology"],
  },
  {
    type: "item",
    text: "RF Coverage Planner",
    href: "/admin/network/rf-coverage",
    icon: "map",
    keywords: ["rf", "survey", "map", "coverage", "signal"],
  },
  {
    type: "item",
    text: "Monitoring",
    href: "/admin/modules/monitoring",
    icon: "activity",
    keywords: ["health", "telemetry", "uptime", "cpu"],
  },
  { type: "header", text: "Services & AAA" },
  {
    type: "item",
    text: "HotSpot",
    href: "/admin/hotspot",
    icon: "wifi",
    keywords: ["hotspot", "captive", "profiles"],
  },
  {
    type: "item",
    text: "Active HotSpot Users",
    href: "/admin/network",
    icon: "users",
    keywords: ["active", "sessions", "online", "disconnect"],
  },
  {
    type: "item",
    text: "PPPoE",
    href: "/admin/modules/pppoe",
    icon: "ethernet",
    keywords: ["pppoe", "broadband", "subscribers"],
  },
  {
    type: "item",
    text: "RADIUS / AAA",
    href: "/admin/modules/radius-aaa",
    icon: "shield-lock",
    keywords: ["radius", "nas", "coa", "aaa"],
  },
  {
    type: "item",
    text: "Captive Portal Designer",
    href: "/admin/modules/captive-portal-designer",
    icon: "window",
    keywords: ["captive", "portal", "template", "branding"],
  },
  { type: "header", text: "CPE Fleet" },
  {
    type: "item",
    text: "CPE Management",
    href: "/admin/modules/cpe-management",
    icon: "cpe",
    keywords: ["cpe", "customer premises", "bridge"],
  },
  {
    type: "item",
    text: "CPE Adoption Queue",
    href: "/admin/modules/cpe-adoption-queue",
    icon: "inbox",
    keywords: ["adopt", "pending cpe", "queue"],
  },
  { type: "header", text: "Customers & Billing" },
  {
    type: "item",
    text: "Customer Management",
    href: "/admin/customers",
    icon: "users",
    keywords: ["subscribers", "clients", "accounts"],
  },
  {
    type: "item",
    text: "Service Plans",
    href: "/admin/plans",
    icon: "tag",
    keywords: ["packages", "pricing", "tariffs", "plans"],
  },
  {
    type: "item",
    text: "Vouchers",
    href: "/admin/modules/vouchers",
    icon: "ticket",
    keywords: ["voucher", "scratchcard", "batch", "print"],
  },
  {
    type: "item",
    text: "Subscriptions",
    href: "/admin/subscriptions",
    icon: "calendar",
    keywords: ["expiry", "quota", "active plans"],
  },
  {
    type: "item",
    text: "Payments",
    href: "/admin/orders",
    icon: "credit-card",
    keywords: ["orders", "paystack", "revenue", "ledger"],
  },
  {
    type: "item",
    text: "Reports",
    href: "/admin/modules/reports",
    icon: "trending-up",
    keywords: ["analytics", "revenue", "export"],
  },
  {
    type: "item",
    text: "SaaS Billing",
    href: "/admin/modules/saas-billing",
    icon: "receipt",
    keywords: ["invoices", "tenant billing"],
  },
  { type: "header", text: "Operations & Settings" },
  {
    type: "item",
    text: "Outages & Compensation",
    href: "/admin/operations/outages",
    icon: "bolt",
    keywords: ["incident", "outage", "sla", "compensation"],
  },
  {
    type: "item",
    text: "Provisioning Jobs",
    href: "/admin/jobs",
    icon: "refresh",
    keywords: ["worker", "queue", "jobs", "dead", "retry"],
  },
  {
    type: "item",
    text: "Audit Logs",
    href: "/admin/audit",
    icon: "file-text",
    keywords: ["audit", "compliance", "security", "history"],
  },
  {
    type: "item",
    text: "Administrators",
    href: "/admin/administrators",
    icon: "user-cog",
    keywords: ["staff", "rbac", "roles", "operators"],
  },
  {
    type: "group",
    text: "Settings",
    icon: "settings",
    children: [
      {
        type: "item",
        text: "System settings",
        href: "/admin/settings",
        icon: "dot",
        keywords: ["trial", "policy", "config"],
      },
      {
        type: "item",
        text: "Paystack gateway",
        href: "/admin/settings/integrations/payment-gateways/paystack",
        icon: "dot",
        keywords: ["paystack", "webhook", "payment"],
      },
      {
        type: "item",
        text: "Email delivery",
        href: "/admin/settings/integrations/email-delivery",
        icon: "dot",
        keywords: ["smtp", "email", "mail"],
      },
    ],
  },
];
