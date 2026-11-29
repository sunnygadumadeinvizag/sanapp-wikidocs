import { headers } from "next/headers";
import type { NextRequest } from "next/server";

const PRIVATE_IPV4_CIDRS = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "169.254.0.0/16",
];

/** Normalize an IP string (strip brackets, IPv4-mapped ::ffff: prefix, or IPv4 :port). */
export function normalizeIp(raw: string): string {
  let ip = raw.trim();
  if (!ip) return "";
  if (ip.startsWith("[") && ip.includes("]")) {
    ip = ip.slice(1, ip.indexOf("]"));
  }
  const zoneIdx = ip.indexOf("%");
  if (zoneIdx >= 0) {
    ip = ip.slice(0, zoneIdx);
  }
  if (ip.toLowerCase().startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  // Strip port on IPv4 like "192.168.1.10:54321"
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(":"));
  }
  return ip;
}

export function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = ((num << 8) | octet) >>> 0;
  }
  return num;
}

export function isInIpv4Cidr(ipNum: number, cidr: string): boolean {
  const slash = cidr.indexOf("/");
  if (slash < 0) return false;
  const net = parseIpv4ToUint32(cidr.slice(0, slash).trim());
  const prefix = Number(cidr.slice(slash + 1).trim());
  if (net === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipNum & mask) === (net & mask);
}

/**
 * Returns true if the given client IP belongs to an IIPE local/private network
 * (RFC 1918 10.0.0.0/8, 172.16.0.0/12 including 172.17.x.x, 192.168.0.0/16,
 * loopback 127.0.0.0/8 / ::1, link-local, or configured INSTITUTE_NETWORK_CIDRS).
 * Fails closed on empty or unparseable inputs.
 */
export function isInstituteIp(rawIp: string | null | undefined): boolean {
  if (!rawIp) return false;
  const ip = normalizeIp(rawIp);
  if (!ip) return false;

  const extraCidrs = (process.env.INSTITUTE_NETWORK_CIDRS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const ipv4 = parseIpv4ToUint32(ip);
  if (ipv4 !== null) {
    for (const cidr of PRIVATE_IPV4_CIDRS) {
      if (isInIpv4Cidr(ipv4, cidr)) return true;
    }
    for (const cidr of extraCidrs) {
      if (isInIpv4Cidr(ipv4, cidr)) return true;
    }
    return false;
  }

  const lower = ip.toLowerCase();
  if (lower === "::1") return true;
  // Unique Local IPv6 (fc00::/7 => fc.. or fd..) and Link-Local (fe80::/10)
  if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
  return false;
}

/**
 * Extracts the real client IP behind a reverse proxy without trusting spoofed
 * client-supplied X-Forwarded-For prefixes: Apache mod_proxy appends the true
 * TCP peer at the rightmost position, so we take `parts[parts.length - hops]`.
 */
export function extractClientIp(h: { get(name: string): string | null }): string | null {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const hopsRaw = Number(process.env.TRUSTED_PROXY_HOPS ?? "1");
      const hops = Number.isFinite(hopsRaw) && hopsRaw >= 1 ? Math.floor(hopsRaw) : 1;
      const idx = Math.max(0, parts.length - hops);
      return parts[idx] ?? null;
    }
  }

  const realIp = h.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  if (process.env.NODE_ENV !== "production") {
    return "127.0.0.1";
  }
  return null;
}

export async function isRequestOnInstituteNetwork(): Promise<boolean> {
  const h = await headers();
  return isInstituteIp(extractClientIp(h));
}

export function isNextRequestOnInstituteNetwork(request: NextRequest): boolean {
  return isInstituteIp(extractClientIp(request.headers));
}
