"use client";

import { useEffect, useId, useRef } from "react";
import { Icon } from "./icons";

export function ConfirmModal({
  open,
  title = "Confirm action",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="jt-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        className="jt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="d-flex align-items-start gap-3 mb-3">
          <span
            className={`jt-kpi-icon ${destructive ? "jt-kpi-icon--danger" : "jt-kpi-icon--warning"}`}
          >
            <Icon name={destructive ? "alert-octagon" : "alert-triangle"} size={18} />
          </span>
          <div className="flex-grow-1">
            <h2 id={titleId} className="h6 fw-bold mb-1">
              {title}
            </h2>
            <p id={descId} className="small text-secondary mb-0">
              {message}
            </p>
          </div>
        </div>
        <div className="d-flex justify-content-end gap-2 mt-4">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${destructive ? "btn-danger" : "btn-primary"}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
