"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type {
  DeviceCapability,
  DeviceCapabilityStatus,
  DeviceRole,
  DeviceRoleKind,
} from "@/generated/prisma/client";
import { Icon, type IconName } from "@/components/ui/icons";
import { getAllowedDeviceTabs, type DeviceTabKey } from "@/lib/network/capabilities";

type Role = { role: DeviceRoleKind; status: DeviceCapabilityStatus };

type NavItem = {
  key: DeviceTabKey;
  label: string;
  href: string;
  matchPath: string;
  icon: IconName;
  external?: boolean;
};

export function DeviceNavigation({
  deviceId,
  routerId,
  roles,
  deviceRole,
  capabilities,
}: {
  deviceId: string;
  routerId?: string | null;
  roles: Role[];
  deviceRole?: DeviceRole | null;
  capabilities?: readonly DeviceCapability[] | null;
}) {
  const pathname = usePathname() || "";
  const allowedTabs = new Set(
    getAllowedDeviceTabs({
      deviceRole,
      capabilities,
      roleAssignments: roles,
      routerId,
    }),
  );

  const items: NavItem[] = [
    {
      key: "overview",
      label: "Overview",
      href: `/admin/network/devices/${deviceId}/overview`,
      matchPath: `/admin/network/devices/${deviceId}/overview`,
      icon: "speedometer",
    },
    {
      key: "router_wan",
      label: "Router & WAN",
      href: routerId ? `/admin/routers/${routerId}` : "#",
      matchPath: routerId ? `/admin/routers/${routerId}` : "__none__",
      icon: "router",
    },
    {
      key: "interfaces",
      label: "Interfaces",
      href: `/admin/network/devices/${deviceId}/overview#interfaces`,
      matchPath: "__hash__",
      icon: "ethernet",
    },
    {
      key: "wireless_ap",
      label: "Wireless AP",
      href: `/admin/access-points?deviceId=${deviceId}`,
      matchPath: "/admin/access-points",
      icon: "wifi",
    },
    {
      key: "sector_monitor",
      label: "Sector Monitor",
      href: `/admin/network/devices/${deviceId}/sector-monitor`,
      matchPath: `/admin/network/devices/${deviceId}/sector-monitor`,
      icon: "sector",
    },
    {
      key: "rf_coverage",
      label: "RF Coverage",
      href: `/admin/network/rf-coverage?deviceId=${deviceId}`,
      matchPath: "/admin/network/rf-coverage",
      icon: "map",
    },
    {
      key: "hotspot",
      label: "HotSpot",
      href: `/admin/network/devices/${deviceId}/hotspot`,
      matchPath: `/admin/network/devices/${deviceId}/hotspot`,
      icon: "user",
    },
    {
      key: "active_sessions",
      label: "Active Sessions",
      href: routerId ? `/admin/network?routerId=${routerId}` : "/admin/network",
      matchPath: "/admin/network",
      icon: "users",
    },
    {
      key: "captive_portal",
      label: "Captive Portal",
      href: `/admin/network/devices/${deviceId}/captive-portal`,
      matchPath: `/admin/network/devices/${deviceId}/captive-portal`,
      icon: "window",
    },
    {
      key: "pppoe",
      label: "PPPoE",
      href: `/admin/modules/pppoe?deviceId=${deviceId}`,
      matchPath: "/admin/modules/pppoe",
      icon: "topology",
    },
    {
      key: "bandwidth",
      label: "Bandwidth",
      href: `/admin/network/devices/${deviceId}/bandwidth`,
      matchPath: `/admin/network/devices/${deviceId}/bandwidth`,
      icon: "speedometer",
    },
    {
      key: "connected_clients",
      label: "Connected Clients",
      href: `/admin/network/devices/${deviceId}/connected-clients`,
      matchPath: `/admin/network/devices/${deviceId}/connected-clients`,
      icon: "users",
    },
    {
      key: "network_config",
      label: "Network Config",
      href: routerId ? `/admin/routers/${routerId}#network-configuration` : "#",
      matchPath: "__hash__",
      icon: "topology",
    },
    {
      key: "logs_events",
      label: "Logs & Events",
      href: routerId ? `/admin/routers/${routerId}#logs-events` : "#",
      matchPath: "__hash__",
      icon: "file-text",
    },
    {
      key: "backups",
      label: "Backups",
      href: routerId ? `/admin/routers/${routerId}#backups-restore` : "#",
      matchPath: "__hash__",
      icon: "download",
    },
    {
      key: "diagnostics",
      label: "Diagnostics JSON",
      href: `/api/network-devices/${deviceId}/diagnostics`,
      matchPath: "__api__",
      icon: "activity",
      external: true,
    },
    {
      key: "activation",
      label: "Activation",
      href: `/admin/network/devices/${deviceId}/operational-activation`,
      matchPath: `/admin/network/devices/${deviceId}/operational-activation`,
      icon: "list-check",
    },
  ];

  const isActive = (item: NavItem) => {
    if (item.matchPath.startsWith("__")) return false;
    return pathname === item.matchPath || pathname.startsWith(`${item.matchPath}/`);
  };

  return (
    <nav className="device-nav-bar" aria-label="Device capability workspace">
      <div className="device-nav-tabs">
        {items
          .filter((item) => allowedTabs.has(item.key))
          .map((item) => {
            const active = isActive(item);
            if (item.external) {
              return (
                <a key={item.key} className="device-nav-tab" href={item.href}>
                  <Icon name={item.icon} size={14} />
                  <span>{item.label}</span>
                </a>
              );
            }
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`device-nav-tab ${active ? "device-nav-tab--active" : ""}`.trim()}
              >
                <Icon name={item.icon} size={14} />
                <span>{item.label}</span>
              </Link>
            );
          })}
      </div>
    </nav>
  );
}
