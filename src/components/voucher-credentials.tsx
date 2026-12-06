"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icons";

export function VoucherCredentials({
  username,
  password,
  initiallyRevealed = false,
}: {
  username: string;
  password: string;
  initiallyRevealed?: boolean;
}) {
  const [revealed, setRevealed] = useState(initiallyRevealed);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  async function copy(label: string, value: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = value;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        try {
          if (!document.execCommand("copy")) throw new Error("Copy was not permitted");
        } finally {
          textarea.remove();
        }
      }
      setCopyError(null);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopyError("Copy was blocked by the browser. Select the value and copy it manually.");
    }
  }

  return (
    <div className="credential-box my-4">
      <div className="mb-3">
        <label htmlFor="voucher-cred-username" className="small text-uppercase fw-semibold d-block mb-1" style={{ color: "#93c5fd", letterSpacing: "0.08em" }}>
          Username
        </label>
        <div className="d-flex align-items-center gap-2">
          <input
            id="voucher-cred-username"
            className="form-control fs-5 text-break"
            value={username}
            readOnly
            aria-label="Voucher username"
          />
          <button
            className="btn btn-sm btn-outline-light"
            type="button"
            onClick={() => void copy("username", username)}
          >
            <Icon name={copied === "username" ? "check" : "copy"} size={14} />
            <span>{copied === "username" ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      <div>
        <label htmlFor="voucher-cred-password" className="small text-uppercase fw-semibold d-block mb-1" style={{ color: "#93c5fd", letterSpacing: "0.08em" }}>
          Password
        </label>
        <div className="d-flex align-items-center gap-2">
          <input
            id="voucher-cred-password"
            className="form-control fs-5 font-monospace"
            type={revealed ? "text" : "password"}
            value={password}
            readOnly
            aria-label="Voucher password"
          />
          <button
            className="btn btn-sm btn-outline-light"
            type="button"
            onClick={() => setRevealed((value) => !value)}
          >
            <Icon name={revealed ? "eye-off" : "eye"} size={14} />
            <span>{revealed ? "Hide" : "Reveal"}</span>
          </button>
          <button
            className="btn btn-sm btn-outline-light"
            type="button"
            onClick={() => void copy("password", password)}
          >
            <Icon name={copied === "password" ? "check" : "copy"} size={14} />
            <span>{copied === "password" ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {copyError && (
        <div className="small mt-2" style={{ color: "#fde68a" }} role="status">
          {copyError}
        </div>
      )}
    </div>
  );
}
