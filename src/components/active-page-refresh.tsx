"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";

export function ActivePageRefresh({
  intervalMs = 5_000,
  label = "Live router data",
}: {
  intervalMs?: number;
  label?: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [lastRefreshAt, setLastRefreshAt] = useState<Date | null>(null);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      startTransition(() => router.refresh());
      setLastRefreshAt(new Date());
    };
    const timer = window.setInterval(refresh, intervalMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [intervalMs, router]);

  return (
    <div className="jt-alert jt-alert--info py-2 mb-4" role="status">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <StatusBadge value="ACTIVE" />
        <span className="small text-body tabular-nums">
          {label} refreshes every {Math.round(intervalMs / 1000)} seconds while this page is visible
          {lastRefreshAt ? ` · Last refresh ${lastRefreshAt.toLocaleTimeString("en-NG")}` : ""}.
        </span>
      </div>
    </div>
  );
}
