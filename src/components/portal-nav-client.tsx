"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { Icon } from "@/components/ui/icons";

const NAV_LINKS = [
  { href: "/packages", label: "Packages" },
  { href: "/hotspot", label: "HotSpot Login" },
  { href: "/#support", label: "Support" },
] as const;

export function PortalNavClient({
  brandName,
  authenticated,
  customerFirstName,
}: {
  brandName: string;
  authenticated: boolean;
  customerFirstName?: string;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const isActive = (href: string) => {
    if (href.startsWith("/#")) return false;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <header className="portal-header">
      <div className="container portal-header-inner">
        <Brand name={brandName} sublabel="Community Broadband" />

        <nav className="portal-desktop-nav" aria-label="Primary navigation">
          <ul className="portal-nav-links">
            {NAV_LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="portal-nav-link"
                  aria-current={isActive(item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="portal-nav-actions portal-desktop-actions">
          {authenticated ? (
            <Link href="/account" className="btn btn-primary btn-sm">
              <Icon name="user" size={15} />
              <span>{customerFirstName ? `${customerFirstName}'s Account` : "My Account"}</span>
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="portal-nav-link"
                aria-current={isActive("/login") ? "page" : undefined}
              >
                Sign in
              </Link>
              <Link href="/register" className="btn btn-primary btn-sm">
                Get connected
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="portal-menu-toggle"
          aria-expanded={open}
          aria-controls="portal-mobile-nav"
          aria-label={open ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setOpen((prev) => !prev)}
        >
          <Icon name={open ? "close" : "menu"} size={18} />
        </button>
      </div>

      {open && (
        <div id="portal-mobile-nav" className="portal-mobile-drawer">
          <div className="container">
            <nav aria-label="Mobile navigation">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="portal-nav-link"
                  aria-current={isActive(item.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
              ))}
              <hr className="my-2" />
              {authenticated ? (
                <Link
                  href="/account"
                  className="btn btn-primary w-100"
                  onClick={() => setOpen(false)}
                >
                  <Icon name="user" size={15} />
                  <span>My Account</span>
                </Link>
              ) : (
                <div className="d-grid gap-2">
                  <Link
                    href="/login"
                    className="btn btn-outline-secondary"
                    onClick={() => setOpen(false)}
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="btn btn-primary"
                    onClick={() => setOpen(false)}
                  >
                    Get connected
                  </Link>
                </div>
              )}
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
