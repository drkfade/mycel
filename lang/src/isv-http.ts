import { lookup } from "node:dns/promises";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";
import type { RunPolicy } from "./environments";
import { permissionHint } from "./permissions";

export interface HttpRequest { url: string; method: string; body?: string; headers: Record<string, string> }
export type HttpReply = { status: number; headers: Record<string, string>; body: string } | { denied: string } | { error: string };
export type HttpTransport = (request: HttpRequest) => Promise<HttpReply>;

const blocked = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["192.0.2.0", 24], ["192.88.99.0", 24], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(ip, bits, "ipv4");
// Only global unicast IPv6. Exclude transition ranges that can tunnel to an IPv4 destination.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2001::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");

const hostname = (url: URL) => url.hostname.toLowerCase().replace(/^\[|\]$|\.$/g, "");
const explicit = (url: URL, policy: RunPolicy) => policy.allow.net?.some((name) => {
  const value = name.toLowerCase().replace(/\.$/, "");
  return value === hostname(url) || value === url.host.toLowerCase();
});
const localAddresses = () => {
  const list = new BlockList();
  for (const interfaces of Object.values(networkInterfaces())) for (const addr of interfaces ?? [])
    list.addAddress(addr.address, addr.family === "IPv6" ? "ipv6" : "ipv4");
  return list;
};
function publicAddress(address: string, local?: BlockList): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4") && !local?.check(address, "ipv4");
  return family === 6 && globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6") && !local?.check(address, "ipv6");
}

export function isvNetworkDenial(url: URL, policy: RunPolicy): string | undefined {
  const name = hostname(url);
  if (policy.disabled.network || (!explicit(url, policy) && (
    name === "localhost" || name.endsWith(".localhost") || name.endsWith(".local") || (isIP(name) && !publicAddress(name))
  ))) return permissionHint(policy, "network", "net", name);
}

/** The sandbox has no direct egress. This parent-side broker validates even requests from untrusted native code. */
export async function brokerHttp(raw: unknown, policy: RunPolicy, signal: AbortSignal,
  resolve: (host: string) => Promise<{ address: string; family: number }[]> = (host) => lookup(host, { all: true }),
): Promise<HttpReply> {
  try {
    const req = raw as HttpRequest;
    if (!req || typeof req.url !== "string" || typeof req.method !== "string" || !/^[A-Z]+$/.test(req.method) || req.method === "CONNECT" ||
        (req.body !== undefined && (typeof req.body !== "string" || Buffer.byteLength(req.body) > 5_000_000)) ||
        !req.headers || typeof req.headers !== "object" || Array.isArray(req.headers)) return { error: "invalid isv HTTP request" };
    const url = new URL(req.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return { error: "isv HTTP requires an http:// or https:// URL without embedded credentials" };
    const denied = isvNetworkDenial(url, policy);
    if (denied) return { denied };
    const name = hostname(url);
    const ip = isIP(name);
    const addresses = ip ? [{ address: name, family: ip }] : await resolve(name);
    const local = localAddresses();
    if (!explicit(url, policy) && addresses.some((a) => !publicAddress(a.address, local)))
      return { denied: permissionHint(policy, "network", "net", name) };
    const chosen = addresses.find((a) => a.family === 4) ?? addresses[0];
    if (!chosen) return { error: `no address found for ${name}` };
    const headers: Record<string, string> = Object.create(null);
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value !== "string") return { error: "invalid isv HTTP header" };
      if (!["host", "connection", "upgrade", "transfer-encoding", "content-length", "expect", "proxy-authorization"].includes(key.toLowerCase())) headers[key] = value;
    }
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : req.body;
    if (body !== undefined) headers["Content-Length"] = String(Buffer.byteLength(body));
    headers.Host = url.host;
    const request = url.protocol === "https:" ? https : http;
    return await new Promise<HttpReply>((resolve, reject) => {
      const out = request({
        hostname: chosen.address, port: url.port, path: url.pathname + url.search,
        method: req.method, headers, agent: false, signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        // Connect to the checked address, while using the original name for TLS.
        ...(url.protocol === "https:" && !ip ? { servername: name } : {}),
      }, (res) => {
        const responseHeaders: Record<string, string> = Object.create(null);
        for (const [k, value] of Object.entries(res.headers)) if (value !== undefined) responseHeaders[k] = Array.isArray(value) ? value.join(", ") : value;
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 5_000_000) { resolve({ error: "response body is larger than 5 MB" }); res.destroy(); }
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => resolve({ status: res.statusCode!, headers: responseHeaders, body: Buffer.concat(chunks).toString("utf8") }));
      });
      out.on("error", reject);
      out.end(body);
    });
  } catch (e: any) { return { error: `isv HTTP request failed: ${e.code ?? e.message}` }; }
}
