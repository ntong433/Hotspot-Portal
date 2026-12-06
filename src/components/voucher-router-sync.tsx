"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";

const POLL_INTERVAL_MS = 5_000;

export function VoucherRouterSync() {
  const router = useRouter();
  const inFlight = useRef(false);
  const [, startTransition] = useTransition();
  const [lastSuccessAt, setLastSuccessAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let stopped = false;

    async function sync() {
      if (stopped || document.visibilityState !== "visible" || inFlight.current) return;
      inFlight.current = true;
      try {
        const response = await fetch("/api/admin/vouchers/sync", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        const result = await response.json().catch(() => null) as { error?: string } | null;
        if (response.status === 403) {
          stopped = true;
          return;
        }
        if (!response.ok) throw new Error(result?.error ?? `Router sync failed (${response.status})`);
        if (stopped) return;
        setLastSuccessAt(new Date());
        setError(null);
        startTransition(() => router.refresh());
      } catch (syncError) {
        if (stopped || controller.signal.aborted) return;
        setError(syncError instanceof Error ? syncError.message : "Router sync failed");
      } finally {
        inFlight.current = false;
      }
    }

    void sync();
    const timer = window.setInterval(() => void sync(), POLL_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      stopped = true;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [router]);

  return (
    <div
      className={`jt-alert ${error ? "jt-alert--warning" : "jt-alert--info"} py-2 mb-4`}
      role={error ? "alert" : "status"}
    >
      <div className="d-flex flex-wrap align-items-center gap-2">
        <StatusBadge value={error ? "DEGRADED" : "ACTIVE"} />
        <span className="small text-body tabular-nums">
          {error
            ? `${error}. Retrying while this page remains open.`
            : `Router voucher status refreshes every 5 seconds while this page is visible${lastSuccessAt ? ` · Last update ${lastSuccessAt.toLocaleTimeString("en-NG")}` : ""}.`}
        </span>
      </div>
    </div>
  );
}
