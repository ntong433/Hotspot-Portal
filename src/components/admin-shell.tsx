"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AdminMenuItem, AdminMenuNode } from "@/lib/admin-menu";
import { Icon } from "@/components/ui/icons";

type FlatMenuEntry = AdminMenuItem & { section: string };

export function AdminShell({
  admin,
  tenant,
  menuItems,
  logoutAction,
  children,
}: {
  admin: { name: string; email: string; role: string };
  tenant: { name: string; slug: string; status: string };
  menuItems: AdminMenuNode[];
  logoutAction: () => Promise<void>;
  children: ReactNode;
}) {
  const pathname = usePathname() || "/admin";
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);
  const [userMenuOpenPath, setUserMenuOpenPath] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpenPath, setSearchOpenPath] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const mobileOpen = mobileOpenPath === pathname;
  const userMenuOpen = userMenuOpenPath === pathname;
  const searchOpen = searchOpenPath === pathname;

  const setMobileOpen = (open: boolean | ((prev: boolean) => boolean)) => {
    setMobileOpenPath((prev) => {
      const next = typeof open === "function" ? open(prev === pathname) : open;
      return next ? pathname : null;
    });
  };
  const setUserMenuOpen = (open: boolean | ((prev: boolean) => boolean)) => {
    setUserMenuOpenPath((prev) => {
      const next = typeof open === "function" ? open(prev === pathname) : open;
      return next ? pathname : null;
    });
  };
  const setSearchOpen = (open: boolean) => {
    setSearchOpenPath(open ? pathname : null);
  };

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const flatEntries = useMemo<FlatMenuEntry[]>(() => {
    const entries: FlatMenuEntry[] = [];
    let currentSection = "Overview";
    for (const node of menuItems) {
      if (node.type === "header") {
        currentSection = node.text;
      } else if (node.type === "item") {
        entries.push({ ...node, section: currentSection });
      } else if (node.type === "group") {
        for (const child of node.children) {
          entries.push({ ...child, section: node.text });
        }
      }
    }
    return entries;
  }, [menuItems]);

  const activeHref = useMemo(() => {
    if (pathname.startsWith("/admin/network/devices/") || pathname.startsWith("/admin/router-onboarding/")) {
      return "/admin/routers";
    }
    let best: string | null = null;
    for (const entry of flatEntries) {
      const matches =
        entry.href === "/admin"
          ? pathname === "/admin"
          : entry.href === "/admin/network"
            ? pathname === "/admin/network"
            : pathname === entry.href || pathname.startsWith(`${entry.href}/`);
      if (matches && (!best || entry.href.length > best.length)) {
        best = entry.href;
      }
    }
    return best;
  }, [flatEntries, pathname]);

  const searchResults = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return flatEntries.slice(0, 8);
    return flatEntries
      .filter((entry) => {
        const haystack = [entry.text, entry.section, entry.href, ...(entry.keywords ?? [])]
          .join(" ")
          .toLowerCase();
        return haystack.includes(needle);
      })
      .slice(0, 10);
  }, [flatEntries, searchQuery]);

  // Global keyboard shortcuts (Cmd/Ctrl+K for jump search, Escape to close)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpenPath(pathname);
        searchInputRef.current?.focus();
      } else if (event.key === "Escape") {
        setMobileOpenPath(null);
        setUserMenuOpenPath(null);
        setSearchOpenPath(null);
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setSearchOpenPath(null);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpenPath(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [pathname]);

  const initials = useMemo(() => {
    const parts = admin.name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0]?.slice(0, 2) ?? "AD").toUpperCase();
  }, [admin.name]);

  const roleLabel = admin.role.replaceAll("_", " ");

  const isGroupExpanded = (groupText: string, childrenItems: AdminMenuItem[]) => {
    if (groupText in openGroups) return openGroups[groupText];
    return childrenItems.some((child) => child.href === activeHref);
  };

  const toggleGroup = (groupText: string, currentlyOpen: boolean) => {
    setOpenGroups((prev) => ({ ...prev, [groupText]: !currentlyOpen }));
  };

  return (
    <div className="admin-shell">
      {mobileOpen && (
        <div
          className="admin-sidebar-backdrop d-lg-none"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="admin-sidebar"
        aria-label="Operations navigation"
        className={`admin-sidebar ${sidebarCollapsed ? "admin-sidebar--collapsed" : ""} ${
          mobileOpen ? "admin-sidebar--mobile-open" : ""
        }`.trim()}
      >
        <div className="admin-sidebar-header">
          <Link href="/admin" className="brand-link-root text-white text-truncate">
            <span className="brand-mark" aria-hidden="true">
              <Icon name="sector" size={16} />
            </span>
            <span className="admin-brand-text text-truncate">
              <span className="brand-wordmark d-block text-truncate" style={{ fontSize: "0.9rem" }}>
                {tenant.name}
              </span>
              <span className="brand-sublabel" style={{ color: "#93adc9" }}>
                Command Center
              </span>
            </span>
          </Link>
          <button
            type="button"
            className="btn btn-sm d-lg-none text-white border-0 p-1"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <nav className="admin-sidebar-scroll" aria-label="Main modules">
          <ul className="admin-nav-list">
            {menuItems.map((node, index) => {
              if (node.type === "header") {
                return (
                  <li key={`header-${index}`} className="admin-nav-section-label">
                    {node.text}
                  </li>
                );
              }
              if (node.type === "item") {
                const active = activeHref === node.href;
                return (
                  <li key={node.href}>
                    <Link
                      href={node.href}
                      title={sidebarCollapsed ? node.text : undefined}
                      aria-current={active ? "page" : undefined}
                      className={`admin-nav-link ${active ? "admin-nav-link--active" : ""}`.trim()}
                    >
                      <Icon name={node.icon} size={16} />
                      <span className="admin-nav-text text-truncate">{node.text}</span>
                    </Link>
                  </li>
                );
              }
              const expanded = isGroupExpanded(node.text, node.children);
              const hasActiveChild = node.children.some((c) => c.href === activeHref);
              return (
                <li key={`group-${node.text}`}>
                  <button
                    type="button"
                    className={`admin-nav-group-btn ${hasActiveChild && sidebarCollapsed ? "admin-nav-link--active" : ""}`.trim()}
                    aria-expanded={expanded}
                    title={sidebarCollapsed ? node.text : undefined}
                    onClick={() => {
                      if (sidebarCollapsed) {
                        setSidebarCollapsed(false);
                        setOpenGroups((prev) => ({ ...prev, [node.text]: true }));
                      } else {
                        toggleGroup(node.text, expanded);
                      }
                    }}
                  >
                    <Icon name={node.icon} size={16} />
                    <span className="admin-nav-text flex-grow-1 text-truncate">{node.text}</span>
                    <Icon
                      name={expanded ? "chevron-down" : "chevron-right"}
                      size={14}
                      className="admin-nav-chevron"
                    />
                  </button>
                  {expanded && (
                    <ul className="admin-nav-sublist">
                      {node.children.map((child) => {
                        const active = activeHref === child.href;
                        return (
                          <li key={child.href}>
                            <Link
                              href={child.href}
                              aria-current={active ? "page" : undefined}
                              className={`admin-nav-link ${active ? "admin-nav-link--active" : ""}`.trim()}
                            >
                              <Icon name={child.icon} size={10} />
                              <span className="admin-nav-text text-truncate">{child.text}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="admin-sidebar-tenant">
          <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
            <span>Active ISP tenant</span>
            <span className="font-monospace" style={{ color: "#7dd3fc", fontSize: "0.68rem" }}>
              {tenant.status}
            </span>
          </div>
          <strong title={tenant.name}>{tenant.name}</strong>
          <div className="font-monospace" style={{ fontSize: "0.7rem", color: "#7c95b5" }}>
            {tenant.slug}
          </div>
        </div>
      </aside>

      <div className="admin-workspace">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              type="button"
              className="admin-icon-btn d-lg-none"
              aria-label="Open navigation menu"
              aria-controls="admin-sidebar"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((open) => !open)}
            >
              <Icon name="menu" size={17} />
            </button>

            <button
              type="button"
              className="admin-icon-btn d-none d-lg-inline-flex"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed}
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <Icon name="menu" size={17} />
            </button>

            <div className="admin-quick-search" ref={searchBoxRef}>
              <Icon name="search" size={14} className="admin-quick-search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                className="admin-quick-search-input"
                placeholder="Jump to module… (⌘K)"
                aria-label="Jump to module"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
              />
              {searchOpen && (
                <ul className="admin-quick-search-results" role="listbox" aria-label="Module results">
                  {searchResults.length > 0 ? (
                    searchResults.map((entry) => (
                      <li key={entry.href}>
                        <Link
                          href={entry.href}
                          className="admin-quick-search-item"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery("");
                          }}
                        >
                          <span className="d-inline-flex align-items-center gap-2 text-truncate">
                            <Icon name={entry.icon === "dot" ? "chevron-right" : entry.icon} size={14} />
                            <span>{entry.text}</span>
                          </span>
                          <span className="small text-secondary text-nowrap">{entry.section}</span>
                        </Link>
                      </li>
                    ))
                  ) : (
                    <li className="px-2 py-2 small text-secondary text-center">No matching module</li>
                  )}
                </ul>
              )}
            </div>
          </div>

          <div className="admin-topbar-right">
            <Link
              href="/packages"
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm btn-outline-secondary d-none d-md-inline-flex align-items-center gap-1"
              title="Open customer storefront in a new tab"
            >
              <Icon name="external-link" size={13} />
              <span>Customer portal</span>
            </Link>

            <div className="admin-user-menu" ref={userMenuRef}>
              <button
                type="button"
                className="admin-user-trigger"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen((open) => !open)}
              >
                <span className="admin-user-avatar" aria-hidden="true">
                  {initials}
                </span>
                <span className="d-none d-sm-inline text-truncate" style={{ maxWidth: 140 }}>
                  {admin.name}
                </span>
                <Icon name="chevron-down" size={14} />
              </button>

              {userMenuOpen && (
                <div className="admin-user-dropdown" role="menu">
                  <div className="px-2 py-2 border-bottom mb-2">
                    <div className="fw-semibold small text-truncate">{admin.name}</div>
                    <div className="text-secondary text-truncate" style={{ fontSize: "0.75rem" }}>
                      {admin.email}
                    </div>
                    <div className="mt-1 d-flex align-items-center gap-2">
                      <span className="status-badge status-badge--info">{roleLabel}</span>
                    </div>
                  </div>
                  <div className="d-grid gap-1">
                    <Link
                      href="/admin/settings"
                      role="menuitem"
                      className="admin-quick-search-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <span className="d-inline-flex align-items-center gap-2">
                        <Icon name="settings" size={14} />
                        <span>System settings</span>
                      </span>
                    </Link>
                    <Link
                      href="/admin/audit"
                      role="menuitem"
                      className="admin-quick-search-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <span className="d-inline-flex align-items-center gap-2">
                        <Icon name="file-text" size={14} />
                        <span>Audit trail</span>
                      </span>
                    </Link>
                    <form action={logoutAction} className="mt-1 pt-1 border-top">
                      <button
                        type="submit"
                        role="menuitem"
                        className="btn btn-sm btn-outline-danger w-100 d-inline-flex align-items-center justify-content-center gap-2"
                      >
                        <Icon name="logout" size={14} />
                        <span>Sign out</span>
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" className="admin-main">
          {children}
        </main>

        <footer className="admin-footer">
          <span>
            <strong>{tenant.name}</strong> · ISP Operations Control Plane
          </span>
          <span>Private management network · Audited sessions</span>
        </footer>
      </div>
    </div>
  );
}
