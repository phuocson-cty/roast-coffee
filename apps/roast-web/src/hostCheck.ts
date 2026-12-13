import { hostname } from 'node:os';

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_BRACKETED = /^\[[0-9a-f:.]+\]$/;

/** The host name of a `Host` header without its port, lower-cased; `[::1]:8080` keeps its brackets. */
function bareHost(header: string): string {
  const h = header.trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end === -1 ? h : h.slice(0, end + 1);
  }
  const colon = h.indexOf(':');
  return colon === -1 ? h : h.slice(0, colon);
}

function ipv4Literal(host: string): boolean {
  return IPV4.test(host) && host.split('.').every((part) => Number(part) <= 255);
}

/**
 * DNS rebinding guard: a page on `evil.example` that resolves to the Pi sends `Origin` and `Host` both as `evil.example`,
 * so the origin check alone passes. A `Host` that is an IP literal, `localhost`, a `*.local` name, this machine's own host
 * name or a name in `extraAllowed` (lower-case, from ROAST_WEB_ALLOWED_HOSTS) is one an operator types; any other name,
 * or no `Host`, is refused. The port part is ignored.
 */
export function hostAllowed(hostHeader: string | undefined, extraAllowed: readonly string[], ownName: string = hostname()): boolean {
  if (hostHeader === undefined) return false;
  const host = bareHost(hostHeader);
  if (host === '') return false;
  if (ipv4Literal(host) || IPV6_BRACKETED.test(host)) return true;
  if (host === 'localhost' || (host.endsWith('.local') && host.length > '.local'.length)) return true;
  if (host === ownName.toLowerCase()) return true;
  return extraAllowed.some((name) => name.toLowerCase() === host);
}

/** ROAST_WEB_ALLOWED_HOSTS: comma-separated names, trimmed and lower-cased; empty items are dropped. */
export function parseAllowedHosts(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '');
}
