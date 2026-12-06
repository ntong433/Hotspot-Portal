"use client";

import { useState } from "react";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Icon } from "@/components/ui/icons";

export function VoucherSessionActions({
  useNowUrl,
  loginUrl,
  continueTrialUrl,
  trialRemainingSeconds,
  brandName = "HotSpot Wi-Fi",
}: {
  useNowUrl: string | null;
  loginUrl: string | null;
  continueTrialUrl: string | null;
  trialRemainingSeconds: number;
  brandName?: string;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const trialActive = Boolean(continueTrialUrl && trialRemainingSeconds > 0);

  const handleUseNow = () => {
    if (!useNowUrl) return;
    if (trialActive) {
      setConfirmOpen(true);
      return;
    }
    window.location.assign(useNowUrl);
  };

  return (
    <div className="d-grid gap-3 mt-4">
      <button
        className="btn btn-primary btn-lg"
        type="button"
        disabled={!useNowUrl}
        onClick={handleUseNow}
      >
        <Icon name="wifi" size={18} />
        <span>Use My Voucher Now</span>
      </button>

      {trialActive ? (
        <a className="btn btn-outline-success btn-lg" href={continueTrialUrl!}>
          <Icon name="clock" size={17} />
          <span className="tabular-nums">
            Continue Free Trial · {formatDuration(trialRemainingSeconds)} remaining
          </span>
        </a>
      ) : (
        <div className="jt-alert jt-alert--info mb-0" role="status">
          <div className="d-flex align-items-center gap-2">
            <Icon name="info" size={16} />
            <span>
              Your free trial has ended or no active trial was detected. Your purchased voucher is ready to use.
            </span>
          </div>
        </div>
      )}

      {loginUrl && (
        <a className="btn btn-link" href={loginUrl}>
          <Icon name="external-link" size={15} />
          <span>Reopen {brandName} login</span>
        </a>
      )}

      <ConfirmModal
        open={confirmOpen}
        title="Switch to your paid voucher?"
        message="This ends only the free-trial session on this device so you can sign in with your paid voucher. Your paid password is never placed in the URL."
        confirmLabel="Switch to paid voucher"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          if (useNowUrl) window.location.assign(useNowUrl);
        }}
      />
    </div>
  );
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}
