import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, resolveLegacyIconName } from "./icons";
import { Breadcrumbs, type BreadcrumbItem } from "./primitives";

export type PanelTheme = "primary" | "secondary" | "success" | "info" | "warning" | "danger";

export function AppContent({
  title,
  breadcrumbs = [],
  actions,
  children,
}: {
  title: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <header className="admin-page-header">
        <div>
          <Breadcrumbs items={breadcrumbs} />
          <h1 className="admin-page-title">{title}</h1>
        </div>
        {actions && <div className="d-flex flex-wrap align-items-center gap-2">{actions}</div>}
      </header>
      <div>{children}</div>
    </div>
  );
}

export function Card({
  title,
  theme = "primary",
  tools,
  footer,
  className = "",
  children,
}: {
  title?: string;
  theme?: PanelTheme;
  tools?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`jt-card jt-card--${theme} ${className}`.trim()}>
      {(title || tools) && (
        <div className="jt-card-header">
          {title && <h2 className="jt-card-title">{title}</h2>}
          {tools && <div className="d-flex align-items-center gap-2">{tools}</div>}
        </div>
      )}
      <div className="jt-card-body">{children}</div>
      {footer && <div className="card-footer">{footer}</div>}
    </section>
  );
}

export function InfoBox({
  icon,
  text,
  title,
  theme = "primary",
  url,
}: {
  icon?: string | ReactNode;
  text: string;
  title: string;
  theme?: PanelTheme;
  url?: string;
}) {
  const iconNode =
    typeof icon === "string" ? (
      <Icon name={resolveLegacyIconName(icon)} size={17} />
    ) : (
      icon ?? <Icon name="activity" size={17} />
    );

  const inner = (
    <>
      <div className="jt-kpi-header">
        <span className="jt-kpi-label">{text}</span>
        <span className={`jt-kpi-icon jt-kpi-icon--${theme}`}>{iconNode}</span>
      </div>
      <div className="jt-kpi-value">{title}</div>
      {url && (
        <span className="jt-kpi-footer">
          View details
          <Icon name="chevron-right" size={13} />
        </span>
      )}
    </>
  );

  if (url) {
    return (
      <Link href={url} className="jt-kpi-card">
        {inner}
      </Link>
    );
  }
  return <div className="jt-kpi-card">{inner}</div>;
}

export function SmallBox({
  title,
  text,
  theme = "primary",
  icon,
  url,
}: {
  title: string;
  text: string;
  theme?: PanelTheme;
  icon?: string | ReactNode;
  url?: string;
}) {
  return <InfoBox title={title} text={text} theme={theme} icon={icon} url={url} />;
}
