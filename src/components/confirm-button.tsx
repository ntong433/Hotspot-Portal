"use client";

import { useRef, useState, type ReactNode } from "react";
import { ConfirmModal } from "@/components/ui/confirm-modal";

export function ConfirmButton({
  message,
  className,
  title,
  confirmLabel = "Confirm",
  destructive,
  children,
  type = "submit",
}: {
  message: string;
  className?: string;
  title?: string;
  confirmLabel?: string;
  destructive?: boolean;
  children: ReactNode;
  type?: "submit" | "button";
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const bypassRef = useRef(false);

  const isDestructive =
    destructive ??
    Boolean(className && /\bbtn-(?:outline-)?danger\b/.test(className));

  return (
    <>
      <button
        ref={buttonRef}
        type={type}
        className={className}
        title={title}
        onClick={(event) => {
          if (bypassRef.current) {
            bypassRef.current = false;
            return;
          }
          event.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </button>
      <ConfirmModal
        open={open}
        title={title || "Confirm action"}
        message={message}
        confirmLabel={confirmLabel}
        destructive={isDestructive}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          const btn = buttonRef.current;
          if (!btn) return;
          bypassRef.current = true;
          if (btn.form) {
            btn.form.requestSubmit(btn);
          } else {
            btn.click();
          }
        }}
      />
    </>
  );
}
