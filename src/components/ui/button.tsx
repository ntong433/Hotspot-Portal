"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useFormStatus } from "react-dom";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "success"
  | "warning"
  | "ghost"
  | "danger"
  | "outline-primary"
  | "outline-secondary"
  | "outline-success"
  | "outline-warning"
  | "outline-danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  success: "btn btn-success",
  warning: "btn btn-warning",
  ghost: "btn btn-link text-decoration-none",
  danger: "btn btn-danger",
  "outline-primary": "btn btn-outline-primary",
  "outline-secondary": "btn btn-outline-secondary",
  "outline-success": "btn btn-outline-success",
  "outline-warning": "btn btn-outline-warning",
  "outline-danger": "btn btn-outline-danger",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "btn-sm",
  md: "",
  lg: "btn-lg",
};

const HAS_EXPLICIT_BTN_STYLE = /\bbtn-(primary|secondary|success|danger|warning|info|light|dark|link|outline-)/;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingLabel?: string;
  children: ReactNode;
}

export function Button({
  variant,
  size = "md",
  loading = false,
  loadingLabel,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const baseClass = variant
    ? VARIANT_CLASSES[variant]
    : HAS_EXPLICIT_BTN_STYLE.test(className)
      ? "btn"
      : VARIANT_CLASSES.primary;

  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${baseClass} ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      {loading && <span className="jt-spinner" aria-hidden="true" />}
      <span className="d-inline-flex align-items-center gap-2">
        {loading && loadingLabel ? loadingLabel : children}
      </span>
    </button>
  );
}

export function SubmitButton({
  loadingLabel,
  pendingLabel,
  ...props
}: Omit<ButtonProps, "type" | "loading"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      loading={pending}
      loadingLabel={pendingLabel ?? loadingLabel ?? "Processing…"}
      {...props}
    />
  );
}
