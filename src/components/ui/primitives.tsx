import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function FormField({
  id,
  label,
  helper,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  helper?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="form-label" htmlFor={id}>
        {label}
        {required && <span className="text-danger ms-1" aria-hidden="true">*</span>}
      </label>
      {children}
      {helper && !error && <div className="form-text">{helper}</div>}
      {error && (
        <div className="small text-danger mt-1" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  icon = "inbox",
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="jt-empty-state">
      <span className="jt-kpi-icon jt-kpi-icon--secondary">
        <Icon name={icon} size={18} />
      </span>
      <div className="fw-semibold text-body">{title}</div>
      {description && <p className="small text-secondary mb-0" style={{ maxWidth: 420 }}>{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Skeleton({ height = 16, width = "100%" }: { height?: number; width?: string | number }) {
  return (
    <span
      className="jt-skeleton"
      style={{ height, width }}
      aria-hidden="true"
    />
  );
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  if (!items.length) return null;
  return (
    <nav aria-label="Breadcrumb">
      <ol className="admin-breadcrumbs">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="d-inline-flex align-items-center gap-1">
              {idx > 0 && <span className="admin-breadcrumbs-sep" aria-hidden="true">/</span>}
              {item.href && !isLast ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span aria-current={isLast ? "page" : undefined} className={isLast ? "text-body fw-medium" : "text-secondary"}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function DataTable({
  headers,
  children,
  empty,
  emptyColSpan,
  emptyTitle = "No records found",
  emptyDescription,
}: {
  headers: ReactNode[];
  children: ReactNode;
  empty?: boolean;
  emptyColSpan?: number;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  return (
    <div className="table-responsive">
      <table className="table align-middle table-hover">
        <thead>
          <tr>
            {headers.map((header, idx) => (
              <th key={idx}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr>
              <td colSpan={emptyColSpan ?? headers.length}>
                <EmptyState title={emptyTitle} description={emptyDescription} />
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs({
  items,
}: {
  items: Array<{ label: string; href: string; active: boolean; icon?: IconName }>;
}) {
  return (
    <nav className="device-nav-tabs" aria-label="Section navigation">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={`device-nav-tab ${item.active ? "device-nav-tab--active" : ""}`}
        >
          {item.icon && <Icon name={item.icon} size={15} />}
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
