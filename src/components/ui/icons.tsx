import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "activity"
  | "alert-octagon"
  | "alert-triangle"
  | "archive"
  | "arrow-down-circle"
  | "arrow-left"
  | "bar-chart"
  | "bolt"
  | "boxes"
  | "building"
  | "calendar"
  | "calendar-x"
  | "cart-check"
  | "check"
  | "check-circle"
  | "chevron-down"
  | "chevron-right"
  | "clock"
  | "close"
  | "cloud-check"
  | "compass"
  | "copy"
  | "cpe"
  | "cpu"
  | "credit-card"
  | "crosshair"
  | "dot"
  | "download"
  | "edit"
  | "ethernet"
  | "external-link"
  | "eye"
  | "eye-off"
  | "file-diff"
  | "file-text"
  | "gift"
  | "globe"
  | "hourglass"
  | "inbox"
  | "info"
  | "layers"
  | "list-check"
  | "lock"
  | "logout"
  | "mail"
  | "map"
  | "map-pin"
  | "memory"
  | "menu"
  | "monitor"
  | "pause"
  | "phone"
  | "play"
  | "plug"
  | "plus"
  | "print"
  | "receipt"
  | "refresh"
  | "router"
  | "ruler"
  | "save"
  | "search"
  | "sector"
  | "send"
  | "server"
  | "settings"
  | "shield-alert"
  | "shield-check"
  | "shield-lock"
  | "signal"
  | "slash"
  | "sparkles"
  | "speedometer"
  | "tag"
  | "terminal"
  | "thermometer"
  | "ticket"
  | "topology"
  | "trending-up"
  | "upload"
  | "user"
  | "user-check"
  | "user-cog"
  | "user-plus"
  | "user-x"
  | "users"
  | "wallet"
  | "wifi"
  | "window"
  | "x-circle";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  name: IconName;
  size?: number;
  label?: string;
}

function renderPaths(name: IconName): ReactNode {
  switch (name) {
    case "activity":
      return <path d="M22 12h-4l-3 9L9 3l-3 9H2" />;
    case "alert-octagon":
      return (
        <>
          <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </>
      );
    case "alert-triangle":
      return (
        <>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </>
      );
    case "archive":
      return (
        <>
          <rect x="2" y="4" width="20" height="5" rx="1" />
          <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
          <path d="M10 13h4" />
        </>
      );
    case "arrow-down-circle":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M8 12l4 4 4-4" />
          <line x1="12" y1="8" x2="12" y2="16" />
        </>
      );
    case "arrow-left":
      return (
        <>
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </>
      );
    case "bar-chart":
      return (
        <>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </>
      );
    case "bolt":
      return <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />;
    case "boxes":
      return (
        <>
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </>
      );
    case "building":
      return (
        <>
          <rect x="4" y="2" width="16" height="20" rx="1" />
          <path d="M9 22v-4h6v4" />
          <path d="M8 6h.01M16 6h.01M12 6h.01M8 10h.01M16 10h.01M12 10h.01M8 14h.01M16 14h.01M12 14h.01" />
        </>
      );
    case "calendar":
      return (
        <>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <path d="m9 16 2 2 4-4" />
        </>
      );
    case "calendar-x":
      return (
        <>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <path d="m10 14 4 4m0-4-4 4" />
        </>
      );
    case "cart-check":
      return (
        <>
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </>
      );
    case "check":
      return <polyline points="20 6 9 17 4 12" />;
    case "check-circle":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </>
      );
    case "chevron-down":
      return <polyline points="6 9 12 15 18 9" />;
    case "chevron-right":
      return <polyline points="9 18 15 12 9 6" />;
    case "clock":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </>
      );
    case "close":
      return (
        <>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </>
      );
    case "cloud-check":
      return (
        <>
          <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
          <path d="m9 15 2 2 4-4" />
        </>
      );
    case "compass":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
        </>
      );
    case "copy":
      return (
        <>
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </>
      );
    case "cpe":
      return (
        <>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
          <circle cx="12" cy="14.5" r="2" />
        </>
      );
    case "cpu":
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <rect x="9" y="9" width="6" height="6" />
          <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
        </>
      );
    case "credit-card":
      return (
        <>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </>
      );
    case "crosshair":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="22" y1="12" x2="18" y2="12" />
          <line x1="6" y1="12" x2="2" y2="12" />
          <line x1="12" y1="6" x2="12" y2="2" />
          <line x1="12" y1="22" x2="12" y2="18" />
        </>
      );
    case "dot":
      return <circle cx="12" cy="12" r="3" />;
    case "download":
      return (
        <>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </>
      );
    case "edit":
      return (
        <>
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
        </>
      );
    case "ethernet":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 8v3M10 8v3M14 8v3M17 8v3" />
          <path d="M8 20v-4h8v4" />
        </>
      );
    case "external-link":
      return (
        <>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <polyline points="15 3 21 3 21 9" />
          <line x1="10" y1="14" x2="21" y2="3" />
        </>
      );
    case "eye":
      return (
        <>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      );
    case "eye-off":
      return (
        <>
          <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A10.94 10.94 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </>
      );
    case "file-diff":
      return (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <path d="M12 11v4M10 13h4M10 17h4" />
        </>
      );
    case "file-text":
      return (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </>
      );
    case "gift":
      return (
        <>
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <path d="M12 8v13" />
          <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
          <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
        </>
      );
    case "globe":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="2" y1="12" x2="22" y2="12" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </>
      );
    case "hourglass":
      return (
        <>
          <path d="M5 22h14M5 2h14" />
          <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
          <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
        </>
      );
    case "inbox":
      return (
        <>
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </>
      );
    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </>
      );
    case "layers":
      return (
        <>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </>
      );
    case "list-check":
      return (
        <>
          <path d="M11 6h10M11 12h10M11 18h10" />
          <path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17" />
        </>
      );
    case "lock":
      return (
        <>
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </>
      );
    case "logout":
      return (
        <>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </>
      );
    case "mail":
      return (
        <>
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </>
      );
    case "map":
      return (
        <>
          <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
          <line x1="8" y1="2" x2="8" y2="18" />
          <line x1="16" y1="6" x2="16" y2="22" />
        </>
      );
    case "map-pin":
      return (
        <>
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
          <circle cx="12" cy="10" r="3" />
        </>
      );
    case "memory":
      return (
        <>
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <path d="M6 12h.01M10 12h.01M14 12h.01M18 12h.01M6 18v2M10 18v2M14 18v2M18 18v2" />
        </>
      );
    case "menu":
      return (
        <>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </>
      );
    case "monitor":
      return (
        <>
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </>
      );
    case "pause":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="10" y1="15" x2="10" y2="9" />
          <line x1="14" y1="15" x2="14" y2="9" />
        </>
      );
    case "phone":
      return (
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      );
    case "play":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <polygon points="10 8 16 12 10 16 10 8" />
        </>
      );
    case "plug":
      return (
        <>
          <path d="M12 22v-5" />
          <path d="M9 8V2M15 8V2" />
          <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
        </>
      );
    case "plus":
      return (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </>
      );
    case "print":
      return (
        <>
          <polyline points="6 9 6 2 18 2 18 9" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" />
        </>
      );
    case "receipt":
      return (
        <>
          <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
          <path d="M8 7h8M8 11h8M8 15h5" />
        </>
      );
    case "refresh":
      return (
        <>
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </>
      );
    case "router":
      return (
        <>
          <rect x="2" y="14" width="20" height="6" rx="2" />
          <path d="M6 17h.01M10 17h.01" />
          <path d="M15 14v-3" />
          <path d="M12.01 8.5a4 4 0 0 1 5.98 0" />
          <path d="M9.5 6a7.5 7.5 0 0 1 11 0" />
        </>
      );
    case "ruler":
      return (
        <>
          <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" />
          <path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2" />
        </>
      );
    case "save":
      return (
        <>
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
          <polyline points="17 21 17 13 7 13 7 21" />
          <polyline points="7 3 7 8 15 8" />
        </>
      );
    case "search":
      return (
        <>
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </>
      );
    case "sector":
      return (
        <>
          <circle cx="12" cy="10" r="2" />
          <path d="M12 12v9" />
          <path d="M8.5 13.5a5 5 0 0 1 0-7" />
          <path d="M15.5 6.5a5 5 0 0 1 0 7" />
          <path d="M5.5 16.5a9 9 0 0 1 0-13" />
          <path d="M18.5 3.5a9 9 0 0 1 0 13" />
        </>
      );
    case "send":
      return (
        <>
          <line x1="22" y1="2" x2="11" y2="13" />
          <polygon points="22 2 15 22 11 13 2 9 22 2" />
        </>
      );
    case "server":
      return (
        <>
          <rect x="2" y="3" width="20" height="7" rx="2" />
          <rect x="2" y="14" width="20" height="7" rx="2" />
          <line x1="6" y1="6.5" x2="6.01" y2="6.5" />
          <line x1="6" y1="17.5" x2="6.01" y2="17.5" />
        </>
      );
    case "settings":
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </>
      );
    case "shield-alert":
      return (
        <>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </>
      );
    case "shield-check":
      return (
        <>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </>
      );
    case "shield-lock":
      return (
        <>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <rect x="9" y="11" width="6" height="5" rx="1" />
          <path d="M10.5 11V9.5a1.5 1.5 0 0 1 3 0V11" />
        </>
      );
    case "signal":
      return (
        <>
          <path d="M2 20h.01" />
          <path d="M7 20v-4" />
          <path d="M12 20v-8" />
          <path d="M17 20V8" />
          <path d="M22 20V4" />
        </>
      );
    case "slash":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
        </>
      );
    case "sparkles":
      return (
        <>
          <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />
        </>
      );
    case "speedometer":
      return (
        <>
          <path d="M12 14l4-4" />
          <path d="M3.34 19a10 10 0 1 1 17.32 0" />
        </>
      );
    case "tag":
      return (
        <>
          <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </>
      );
    case "terminal":
      return (
        <>
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </>
      );
    case "thermometer":
      return (
        <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z" />
      );
    case "ticket":
      return (
        <>
          <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
          <path d="M13 5v2M13 17v2M13 11v2" />
        </>
      );
    case "topology":
      return (
        <>
          <rect x="9" y="2" width="6" height="5" rx="1" />
          <rect x="2" y="17" width="6" height="5" rx="1" />
          <rect x="16" y="17" width="6" height="5" rx="1" />
          <path d="M12 7v5M5 17v-5h14v5" />
        </>
      );
    case "trending-up":
      return (
        <>
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" />
        </>
      );
    case "upload":
      return (
        <>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </>
      );
    case "user":
      return (
        <>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </>
      );
    case "user-check":
      return (
        <>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <polyline points="17 11 19 13 23 9" />
        </>
      );
    case "user-cog":
      return (
        <>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <circle cx="19" cy="15" r="2.5" />
        </>
      );
    case "user-plus":
      return (
        <>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <line x1="20" y1="8" x2="20" y2="14" />
          <line x1="23" y1="11" x2="17" y2="11" />
        </>
      );
    case "user-x":
      return (
        <>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <line x1="18" y1="8" x2="23" y2="13" />
          <line x1="23" y1="8" x2="18" y2="13" />
        </>
      );
    case "users":
      return (
        <>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </>
      );
    case "wallet":
      return (
        <>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <path d="M16 12h.01" />
          <path d="M2 10h20" />
        </>
      );
    case "wifi":
      return (
        <>
          <path d="M5 12.55a11 11 0 0 1 14.08 0" />
          <path d="M1.42 9a16 16 0 0 1 21.16 0" />
          <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
          <line x1="12" y1="20" x2="12.01" y2="20" />
        </>
      );
    case "window":
      return (
        <>
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <line x1="2" y1="9" x2="22" y2="9" />
          <line x1="6" y1="6.5" x2="6.01" y2="6.5" />
          <line x1="9" y1="6.5" x2="9.01" y2="6.5" />
        </>
      );
    case "x-circle":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="15" y1="9" x2="9" y2="15" />
          <line x1="9" y1="9" x2="15" y2="15" />
        </>
      );
  }
}

export function Icon({ name, size = 16, label, className, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      style={{ flexShrink: 0, ...props.style }}
      {...props}
    >
      {renderPaths(name)}
    </svg>
  );
}

const LEGACY_BI_MAP: Record<string, IconName> = {
  "bi-activity": "activity",
  "bi-archive": "archive",
  "bi-arrow-clockwise": "refresh",
  "bi-arrow-down-circle": "arrow-down-circle",
  "bi-arrow-left": "arrow-left",
  "bi-arrow-repeat": "refresh",
  "bi-bar-chart": "bar-chart",
  "bi-box-arrow-right": "logout",
  "bi-box-arrow-up-right": "external-link",
  "bi-boxes": "boxes",
  "bi-broadcast": "sector",
  "bi-broadcast-pin": "sector",
  "bi-buildings": "building",
  "bi-bullseye": "crosshair",
  "bi-calendar-check": "calendar",
  "bi-calendar-event": "calendar",
  "bi-calendar-x": "calendar-x",
  "bi-cart-check": "cart-check",
  "bi-cash-stack": "wallet",
  "bi-check2": "check",
  "bi-check2-circle": "check-circle",
  "bi-check-circle": "check-circle",
  "bi-check-circle-fill": "check-circle",
  "bi-circle": "dot",
  "bi-clock-fill": "clock",
  "bi-clock-history": "clock",
  "bi-cloud-arrow-down": "download",
  "bi-cloud-check": "cloud-check",
  "bi-collection": "layers",
  "bi-compass": "compass",
  "bi-copy": "copy",
  "bi-cpu": "cpu",
  "bi-credit-card": "credit-card",
  "bi-crosshair": "crosshair",
  "bi-device-hdd": "server",
  "bi-diagram-2": "topology",
  "bi-diagram-3": "topology",
  "bi-display": "monitor",
  "bi-download": "download",
  "bi-envelope": "mail",
  "bi-envelope-check": "mail",
  "bi-envelope-gear": "mail",
  "bi-ethernet": "ethernet",
  "bi-exclamation-octagon": "alert-octagon",
  "bi-exclamation-triangle": "alert-triangle",
  "bi-eye": "eye",
  "bi-eye-slash": "eye-off",
  "bi-file-diff": "file-diff",
  "bi-file-earmark-arrow-up": "upload",
  "bi-gear": "settings",
  "bi-geo-alt": "map-pin",
  "bi-gift-fill": "gift",
  "bi-globe": "globe",
  "bi-graph-up-arrow": "trending-up",
  "bi-hdd-network": "server",
  "bi-heart-pulse": "activity",
  "bi-hourglass": "hourglass",
  "bi-hourglass-split": "hourglass",
  "bi-house-gear": "cpe",
  "bi-inboxes": "inbox",
  "bi-journal-check": "file-text",
  "bi-journal-text": "file-text",
  "bi-lightning-charge": "bolt",
  "bi-list-check": "list-check",
  "bi-magic": "sparkles",
  "bi-map": "map",
  "bi-memory": "memory",
  "bi-patch-check": "check-circle",
  "bi-pause-circle": "pause",
  "bi-pencil": "edit",
  "bi-pencil-square": "edit",
  "bi-people": "users",
  "bi-people-fill": "users",
  "bi-person-badge": "user",
  "bi-person-check": "user-check",
  "bi-person-gear": "user-cog",
  "bi-person-lines-fill": "users",
  "bi-person-plus": "user-plus",
  "bi-person-x": "user-x",
  "bi-phone": "phone",
  "bi-pin-map": "map-pin",
  "bi-play-circle": "play",
  "bi-plug": "plug",
  "bi-plus-lg": "plus",
  "bi-printer": "print",
  "bi-receipt": "receipt",
  "bi-rocket-takeoff": "bolt",
  "bi-router": "router",
  "bi-rulers": "ruler",
  "bi-save": "save",
  "bi-search": "search",
  "bi-send-check": "send",
  "bi-shield-check": "shield-check",
  "bi-shield-exclamation": "shield-alert",
  "bi-shield-lock": "shield-lock",
  "bi-slash-circle": "slash",
  "bi-speedometer": "speedometer",
  "bi-speedometer2": "speedometer",
  "bi-stack": "layers",
  "bi-stars": "sparkles",
  "bi-stopwatch": "clock",
  "bi-tag": "tag",
  "bi-tags": "tag",
  "bi-telephone": "phone",
  "bi-terminal": "terminal",
  "bi-thermometer-half": "thermometer",
  "bi-ticket": "ticket",
  "bi-ticket-perforated": "ticket",
  "bi-wifi": "wifi",
  "bi-window": "window",
  "bi-x-circle": "x-circle",
  "bi-x-octagon": "alert-octagon",
};

export function resolveLegacyIconName(icon?: string): IconName {
  if (!icon) return "dot";
  const tokens = icon.trim().split(/\s+/);
  for (const token of tokens) {
    if (token in LEGACY_BI_MAP) return LEGACY_BI_MAP[token];
  }
  return "dot";
}
