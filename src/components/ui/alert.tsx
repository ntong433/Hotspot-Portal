"use client";

import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type AlertVariant = "success" | "danger" | "warning" | "info";

const VARIANT_ICONS: Record<AlertVariant, IconName> = {
  success: "check-circle",
  danger: "alert-octagon",
  warning: "alert-triangle",
  info: "info",
};

export function Alert({
  variant = "info",
  title,
  dismissible = false,
  className = "",
  children,
}: {
  variant?: AlertVariant;
  title?: string;
  dismissible?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  const isAssertive = variant === "danger" || variant === "warning";

  return (
    <div
      className={`jt-alert jt-alert--${variant} ${className}`.trim()}
      role={isAssertive ? "alert" : "status"}
    >
      <div className="d-flex align-items-start gap-2 flex-grow-1">
        <Icon name={VARIANT_ICONS[variant]} size={16} className="mt-1" />
        <div className="flex-grow-1">
          {title && <strong className="me-1">{title}:</strong>}
          {children}
        </div>
      </div>
      {dismissible && (
        <button
          type="button"
          className="jt-alert-close"
          aria-label="Dismiss message"
          onClick={() => setDismissed(true)}
        >
          <Icon name="close" size={15} />
        </button>
      )}
    </div>
  );
}
