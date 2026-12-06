import { NextRequest, NextResponse } from "next/server";
import { resolveClientIp } from "@/lib/client-ip";

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self)");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.tile.openstreetmap.org https://api.maptiler.com; font-src 'self' data:; connect-src 'self' https://api.paystack.co; frame-src https://checkout.paystack.com; form-action 'self' https:; frame-ancestors 'none'; base-uri 'self'");

  if (request.nextUrl.pathname.startsWith("/admin")) {
    const cidrs = process.env.ADMIN_ALLOWED_CIDRS?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
    const ip = resolveClientIp(request.headers) ?? "";
    if (cidrs.length && !cidrs.some((cidr) => ipAllowedInCidr(ip, cidr))) {
      return new NextResponse("Admin access is restricted to the private management network.", { status: 403, headers: response.headers });
    }
  }
  return response;
}

function ipAllowedInCidr(ip: string, cidr: string) {
  if ((ip === "::1" || ip === "0:0:0:0:0:0:0:1") && (cidr === "::1/128" || cidr === "127.0.0.1/32")) {
    return true;
  }
  return ipv4InCidr(ip, cidr);
}

function ipv4InCidr(ip: string, cidr: string) {
  const [network, prefixText] = cidr.split("/");
  const prefix = Number(prefixText);
  const ipValue = ipv4Number(ip);
  const networkValue = ipv4Number(network);
  if (ipValue === null || networkValue === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipValue & mask) === (networkValue & mask);
}

function ipv4Number(value: string) {
  const parts = value.replace(/^::ffff:/i, "").split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
