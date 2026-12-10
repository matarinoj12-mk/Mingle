import net from 'node:net';

export interface PublicDirectoryEntry {
  id: string;
  name: string;
  host: string;
  category: 'DNS' | 'NTP' | 'Mirrors' | 'Registry';
  protocol: string;
  region: string;
  description: string;
}

export interface DnsRecordEntry {
  type: string;
  name: string;
  ttl: number;
  data: string;
}

export interface RdapSummary {
  handle: string | null;
  name: string | null;
  country: string | null;
  status: string[];
  registrarOrOrg: string | null;
  cidr: string | null;
  events: Array<{ action: string; date: string }>;
}

export interface BgpAsnSummary {
  asns: string[];
  prefix: string | null;
  holder: string | null;
}

export interface CertTransparencyEntry {
  commonName: string;
  issuer: string;
  notBefore: string;
  notAfter: string;
}

export interface PublicInspectResult {
  target: string;
  kind: 'domain' | 'ip';
  checkedAt: string;
  dns: {
    records: DnsRecordEntry[];
    error: string | null;
  };
  rdap: {
    summary: RdapSummary | null;
    error: string | null;
  };
  bgp: {
    summary: BgpAsnSummary | null;
    error: string | null;
  };
  certificates: {
    entries: CertTransparencyEntry[];
    error: string | null;
  };
}

export const PUBLIC_DIRECTORY: PublicDirectoryEntry[] = [
  {
    id: 'cf-dns',
    name: 'Cloudflare Public DNS',
    host: '1.1.1.1',
    category: 'DNS',
    protocol: 'DNS / DoH / DoT',
    region: 'Global Anycast',
    description: 'Privacy-first anycast DNS resolver operated by Cloudflare and APNIC.',
  },
  {
    id: 'google-dns',
    name: 'Google Public DNS',
    host: '8.8.8.8',
    category: 'DNS',
    protocol: 'DNS / DoH / DoT',
    region: 'Global Anycast',
    description: 'High-availability recursive DNS resolver with JSON DoH API.',
  },
  {
    id: 'quad9-dns',
    name: 'Quad9 Security DNS',
    host: '9.9.9.9',
    category: 'DNS',
    protocol: 'DNS / DoH / DoT',
    region: 'Global Anycast',
    description: 'Non-profit recursive DNS resolver with threat-intelligence blocking.',
  },
  {
    id: 'ntp-pool',
    name: 'NTP Pool Project',
    host: 'pool.ntp.org',
    category: 'NTP',
    protocol: 'NTP (UDP 123)',
    region: 'Global Cluster',
    description: 'Worldwide cluster of thousands of volunteer Network Time Protocol servers.',
  },
  {
    id: 'cf-time',
    name: 'Cloudflare Time Service',
    host: 'time.cloudflare.com',
    category: 'NTP',
    protocol: 'NTP / NTS',
    region: 'Global Anycast',
    description: 'Public anycast Network Time Protocol server supporting Network Time Security.',
  },
  {
    id: 'debian-mirror',
    name: 'Debian Global Mirror',
    host: 'deb.debian.org',
    category: 'Mirrors',
    protocol: 'HTTPS / APT',
    region: 'Global CDN',
    description: 'Official GeoDNS-routed Debian package mirror network.',
  },
  {
    id: 'ubuntu-mirror',
    name: 'Ubuntu Package Archive',
    host: 'archive.ubuntu.com',
    category: 'Mirrors',
    protocol: 'HTTPS / APT',
    region: 'Global Mirrors',
    description: 'Primary Ubuntu Linux distribution package archive.',
  },
  {
    id: 'alpine-mirror',
    name: 'Alpine Linux CDN',
    host: 'dl-cdn.alpinelinux.org',
    category: 'Mirrors',
    protocol: 'HTTPS / APK',
    region: 'Global CDN',
    description: 'Public package mirror for Alpine Linux container base images.',
  },
  {
    id: 'crt-sh',
    name: 'Sectigo crt.sh CT Log',
    host: 'crt.sh',
    category: 'Registry',
    protocol: 'HTTPS / JSON',
    region: 'Public Ledger',
    description: 'Public Certificate Transparency log search engine for issued TLS certificates.',
  },
  {
    id: 'ripe-stat',
    name: 'RIPEstat Routing Data',
    host: 'stat.ripe.net',
    category: 'Registry',
    protocol: 'HTTPS / REST',
    region: 'RIPE NCC',
    description: 'Public BGP routing, ASN, and IP prefix overview open-data platform.',
  },
];

const BLOCKED_SUFFIXES = ['.local', '.internal', '.localhost', '.lan', '.home', '.corp', '.intranet'];
const DOMAIN_REGEX = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('::ffff:')) {
    const v4Part = lower.slice(7);
    if (net.isIPv4(v4Part)) return isPrivateOrReservedIPv4(v4Part);
  }
  return false;
}

export function validatePublicTarget(
  rawInput: string,
): { ok: true; target: string; kind: 'domain' | 'ip' } | { ok: false; error: string } {
  const cleaned = rawInput.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!cleaned || cleaned.length > 253) {
    return { ok: false, error: 'Enter a valid public domain name or public IP address.' };
  }

  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    if (isPrivateOrReservedIPv4(cleaned)) {
      return { ok: false, error: 'Private, loopback, and reserved IPv4 addresses are blocked.' };
    }
    return { ok: true, target: cleaned, kind: 'ip' };
  }
  if (ipVersion === 6) {
    if (isPrivateOrReservedIPv6(cleaned)) {
      return { ok: false, error: 'Private, loopback, and link-local IPv6 addresses are blocked.' };
    }
    return { ok: true, target: cleaned, kind: 'ip' };
  }

  if (cleaned === 'localhost' || BLOCKED_SUFFIXES.some((s) => cleaned.endsWith(s))) {
    return { ok: false, error: 'Internal and localhost hostnames are not permitted.' };
  }
  if (!DOMAIN_REGEX.test(cleaned)) {
    return { ok: false, error: 'Target must be a valid public domain (e.g. cloudflare.com) or public IP.' };
  }

  return { ok: true, target: cleaned, kind: 'domain' };
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const hostCheck = validatePublicTarget(parsed.hostname);
    return hostCheck.ok;
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5500): Promise<unknown> {
  if (!isSafeHttpsUrl(url)) {
    throw new Error('Blocked unsafe upstream URL');
  }
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.url && !isSafeHttpsUrl(res.url)) {
    throw new Error('Blocked unsafe redirect destination');
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

const DNS_TYPES: Array<{ code: number; label: string }> = [
  { code: 1, label: 'A' },
  { code: 28, label: 'AAAA' },
  { code: 15, label: 'MX' },
  { code: 2, label: 'NS' },
  { code: 16, label: 'TXT' },
];

async function queryPublicDns(domain: string): Promise<{ records: DnsRecordEntry[]; error: string | null }> {
  try {
    const results = await Promise.allSettled(
      DNS_TYPES.map(async (t) => {
        const url = `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(t.label)}`;
        const json = (await fetchJsonWithTimeout(url, 4500)) as {
          Answer?: Array<{ name?: string; type?: number; TTL?: number; data?: string }>;
        };
        const answers = Array.isArray(json.Answer) ? json.Answer : [];
        return answers
          .filter((a) => typeof a.data === 'string')
          .map((a) => ({
            type: DNS_TYPES.find((d) => d.code === a.type)?.label || t.label,
            name: String(a.name || domain).replace(/\.$/, ''),
            ttl: Number(a.TTL || 0),
            data: String(a.data || ''),
          }));
      }),
    );

    const records: DnsRecordEntry[] = [];
    for (const r of results) {
      if (r.status === 'fulfilled') {
        records.push(...r.value);
      }
    }
    return { records: records.slice(0, 40), error: null };
  } catch (err) {
    return { records: [], error: err instanceof Error ? err.message : 'DNS lookup failed' };
  }
}

function extractOrgFromRdapEntities(entities: unknown): string | null {
  if (!Array.isArray(entities)) return null;
  for (const ent of entities) {
    if (!ent || typeof ent !== 'object') continue;
    const rec = ent as { vcardArray?: unknown; handle?: unknown; roles?: unknown };
    if (Array.isArray(rec.vcardArray) && Array.isArray(rec.vcardArray[1])) {
      for (const prop of rec.vcardArray[1]) {
        if (Array.isArray(prop) && prop[0] === 'fn' && typeof prop[3] === 'string') {
          return prop[3];
        }
      }
    }
    if (typeof rec.handle === 'string') return rec.handle;
  }
  return null;
}

let cachedTldRdapMap: Map<string, string> | null = null;
let cachedTldRdapAt = 0;

async function getRdapBaseForDomain(domain: string): Promise<string | null> {
  const parts = domain.toLowerCase().split('.');
  const tld = parts[parts.length - 1];
  if (!tld) return null;

  const now = Date.now();
  if (!cachedTldRdapMap || now - cachedTldRdapAt > 12 * 3600_000) {
    try {
      const json = (await fetchJsonWithTimeout('https://data.iana.org/rdap/dns.json', 5000)) as {
        services?: Array<[string[], string[]]>;
      };
      const nextMap = new Map<string, string>();
      if (Array.isArray(json.services)) {
        for (const [tlds, urls] of json.services) {
          const httpsUrl = Array.isArray(urls)
            ? urls.find((u) => typeof u === 'string' && isSafeHttpsUrl(u))
            : undefined;
          if (!httpsUrl || !Array.isArray(tlds)) continue;
          for (const t of tlds) {
            nextMap.set(String(t).toLowerCase(), httpsUrl.replace(/\/+$/, ''));
          }
        }
      }
      if (nextMap.size > 0) {
        cachedTldRdapMap = nextMap;
        cachedTldRdapAt = now;
      }
    } catch {
      // Ignore transient bootstrap error
    }
  }

  return cachedTldRdapMap?.get(tld) || null;
}

async function queryRdap(
  target: string,
  kind: 'domain' | 'ip',
): Promise<{ summary: RdapSummary | null; error: string | null }> {
  try {
    let endpoint: string;
    if (kind === 'ip') {
      endpoint = `https://rdap.arin.net/registry/ip/${encodeURIComponent(target)}`;
    } else {
      const base = await getRdapBaseForDomain(target);
      endpoint = base
        ? `${base}/domain/${encodeURIComponent(target)}`
        : `https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(target)}`;
    }
    const json = (await fetchJsonWithTimeout(endpoint, 5500)) as Record<string, unknown>;

    const eventsRaw = Array.isArray(json.events) ? json.events : [];
    const events = eventsRaw
      .filter((e): e is { eventAction: string; eventDate: string } =>
        Boolean(e && typeof e === 'object' && 'eventAction' in e && 'eventDate' in e),
      )
      .slice(0, 6)
      .map((e) => ({ action: String(e.eventAction), date: String(e.eventDate) }));

    let cidr: string | null = null;
    if (Array.isArray(json.cidr0_cidrs) && json.cidr0_cidrs.length > 0) {
      const first = json.cidr0_cidrs[0] as { v4prefix?: string; v6prefix?: string; length?: number };
      const prefix = first.v4prefix || first.v6prefix;
      if (prefix && typeof first.length === 'number') {
        cidr = `${prefix}/${first.length}`;
      }
    }

    return {
      summary: {
        handle: typeof json.handle === 'string' ? json.handle : null,
        name: typeof json.name === 'string' ? json.name : typeof json.ldhName === 'string' ? json.ldhName : null,
        country: typeof json.country === 'string' ? json.country : null,
        status: Array.isArray(json.status) ? json.status.map(String).slice(0, 6) : [],
        registrarOrOrg: extractOrgFromRdapEntities(json.entities),
        cidr,
        events,
      },
      error: null,
    };
  } catch (err) {
    return { summary: null, error: err instanceof Error ? err.message : 'RDAP lookup unavailable' };
  }
}

async function queryRipeBgp(ip: string): Promise<{ summary: BgpAsnSummary | null; error: string | null }> {
  try {
    const netUrl = `https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`;
    const netJson = (await fetchJsonWithTimeout(netUrl, 5000)) as {
      data?: { asns?: string[]; prefix?: string };
    };
    const asns = Array.isArray(netJson.data?.asns) ? netJson.data!.asns.map((a) => `AS${a}`) : [];
    const prefix = typeof netJson.data?.prefix === 'string' ? netJson.data.prefix : null;

    let holder: string | null = null;
    if (prefix) {
      const ovUrl = `https://stat.ripe.net/data/prefix-overview/data.json?resource=${encodeURIComponent(prefix)}`;
      const ovJson = (await fetchJsonWithTimeout(ovUrl, 4500)) as {
        data?: { asns?: Array<{ holder?: string }> };
      };
      holder = ovJson.data?.asns?.[0]?.holder || null;
    }

    return {
      summary: { asns, prefix, holder },
      error: null,
    };
  } catch (err) {
    return { summary: null, error: err instanceof Error ? err.message : 'BGP lookup unavailable' };
  }
}

async function queryCertificateTransparency(
  domain: string,
): Promise<{ entries: CertTransparencyEntry[]; error: string | null }> {
  try {
    const url = `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(
      domain,
    )}&expand=dns_names&expand=issuer`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) {
      return { entries: [], error: `CT log returned HTTP ${res.status}` };
    }
    const parsed = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) return { entries: [], error: null };
    return { entries: dedupeCerts(parsed), error: null };
  } catch (err) {
    return {
      entries: [],
      error: err instanceof Error ? err.message : 'CT log query timed out',
    };
  }
}

function dedupeCerts(rows: Array<Record<string, unknown>>): CertTransparencyEntry[] {
  const seen = new Set<string>();
  const out: CertTransparencyEntry[] = [];
  for (const row of rows) {
    const dnsNames = Array.isArray(row.dns_names) ? row.dns_names.map(String) : [];
    const commonName = dnsNames[0] || String(row.common_name || '');
    const issuerObj = row.issuer as { name?: string } | undefined;
    const issuerRaw = String(issuerObj?.name || row.issuer_name || '');
    const issuerMatch = issuerRaw.match(/O=([^,]+)/);
    const issuer = issuerMatch ? issuerMatch[1].trim() : issuerRaw.slice(0, 48);
    const notBefore = String(row.not_before || '').slice(0, 10);
    const notAfter = String(row.not_after || '').slice(0, 10);
    const key = `${commonName}|${issuer}|${notAfter}`;
    if (!commonName || seen.has(key)) continue;
    seen.add(key);
    out.push({ commonName, issuer, notBefore, notAfter });
    if (out.length >= 25) break;
  }
  return out;
}

const inspectCache = new Map<string, { result: PublicInspectResult; expiresAt: number }>();

export async function inspectPublicTarget(
  target: string,
  kind: 'domain' | 'ip',
): Promise<PublicInspectResult> {
  const cacheKey = `${kind}:${target}`;
  const now = Date.now();
  const cached = inspectCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  let result: PublicInspectResult;
  if (kind === 'ip') {
    const [rdapRes, bgpRes] = await Promise.all([queryRdap(target, 'ip'), queryRipeBgp(target)]);
    result = {
      target,
      kind,
      checkedAt: new Date().toISOString(),
      dns: { records: [], error: null },
      rdap: rdapRes,
      bgp: bgpRes,
      certificates: { entries: [], error: null },
    };
  } else {
    const [dnsRes, rdapRes, ctRes] = await Promise.all([
      queryPublicDns(target),
      queryRdap(target, 'domain'),
      queryCertificateTransparency(target),
    ]);

    const firstIp = dnsRes.records.find((r) => r.type === 'A' || r.type === 'AAAA')?.data;
    const bgpRes =
      firstIp && validatePublicTarget(firstIp).ok
        ? await queryRipeBgp(firstIp)
        : { summary: null, error: null };

    result = {
      target,
      kind,
      checkedAt: new Date().toISOString(),
      dns: dnsRes,
      rdap: rdapRes,
      bgp: bgpRes,
      certificates: ctRes,
    };
  }

  if (inspectCache.size >= 100) {
    const oldestKey = inspectCache.keys().next().value;
    if (oldestKey) inspectCache.delete(oldestKey);
  }
  inspectCache.set(cacheKey, { result, expiresAt: now + 60_000 });
  return result;
}
