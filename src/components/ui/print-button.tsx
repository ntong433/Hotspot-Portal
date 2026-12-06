"use client";

import { Icon } from "./icons";

export function PrintButton({ label = "Print", className = "btn btn-outline-secondary btn-sm" }: { label?: string; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.print()}>
      <Icon name="print" size={15} />
      <span>{label}</span>
    </button>
  );
}
