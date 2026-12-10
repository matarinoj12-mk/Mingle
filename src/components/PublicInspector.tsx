import React, { useState, useEffect, useCallback } from 'react';
import { Globe, Search, Share2, Server } from 'lucide-react';
import type {
  PublicDirectoryEntry,
  PublicInspectResult,
} from '../server/publicInspector';

interface PublicInspectorProps {
  initialTarget?: string | null;
  onShareReport: (title: string, content: string) => void;
}

type DirectoryCategory = 'All' | 'DNS' | 'NTP' | 'Mirrors' | 'Registry';

export function PublicInspector({
  initialTarget,
  onShareReport,
}: PublicInspectorProps) {
  const [directory, setDirectory] = useState<PublicDirectoryEntry[]>([]);
  const [category, setCategory] = useState<DirectoryCategory>('All');
  const [targetInput, setTargetInput] = useState(initialTarget || '1.1.1.1');
  const [inspecting, setInspecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicInspectResult | null>(null);

  const runInspect = useCallback(async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    setInspecting(true);
    setError(null);
    try {
      const res = await fetch(`/api/inspect?target=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to query public registries.');
        setResult(null);
      } else {
        setResult(data as PublicInspectResult);
      }
    } catch {
      setError('Network error while querying public registries.');
      setResult(null);
    } finally {
      setInspecting(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/directory')
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => {
        if (Array.isArray(d.entries)) setDirectory(d.entries as PublicDirectoryEntry[]);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const initial = initialTarget || '1.1.1.1';
    setTargetInput(initial);
    void runInspect(initial);
  }, [initialTarget, runInspect]);

  const filteredDirectory = directory.filter(
    (entry) => category === 'All' || entry.category === category,
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runInspect(targetInput);
  };

  const handleShare = () => {
    if (!result) return;
    const filename = `inspect-${result.target.replace(/[^a-z0-9.-]/gi, '_')}.json`;
    onShareReport(filename, JSON.stringify(result, null, 2));
  };

  return (
    <div className="flex-1 overflow-auto bg-[#0A0D12] p-5 sm:p-6 space-y-6">
      {/* Header & Passive Lookup Form */}
      <div className="bg-[#10151E] border border-[#1E2738] rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-slate-100">
              Public Registry & Infrastructure Inspector
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
              Look up any public domain or public IP across RDAP ownership records, BGP/ASN routing, public DNS, and Certificate Transparency logs—or inspect verified open-access infrastructure directories.
            </p>
          </div>

          {result && (
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-emerald-400 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Share Report</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="Enter public domain or IP (e.g. cloudflare.com, 1.1.1.1, deb.debian.org)"
              aria-label="Public domain or IP target"
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#0A0D12] border border-[#1E2738] focus:border-emerald-500/60 focus:outline-none rounded text-slate-100 placeholder:text-slate-600 font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={inspecting || !targetInput.trim()}
            className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {inspecting ? 'Querying...' : 'Inspect Target'}
          </button>
        </form>

        {error && (
          <div className="px-3.5 py-2.5 bg-rose-950/40 border border-rose-500/40 rounded text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Inspection Results */}
      {inspecting && !result ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 bg-[#10151E] border border-[#1E2738] rounded-md animate-pulse" />
          ))}
        </div>
      ) : result ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums px-1">
            <span>
              Target: <strong className="text-slate-100 font-medium">{result.target}</strong> · {result.kind.toUpperCase()}
            </span>
            <span>Checked {new Date(result.checkedAt).toLocaleTimeString()}</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* RDAP Ownership */}
            <section className="bg-[#10151E] border border-[#1E2738] rounded-md p-4 space-y-3">
              <h2 className="text-xs font-semibold text-slate-200">RDAP Ownership & Registration</h2>
              {result.rdap.error ? (
                <p className="text-xs text-slate-400">{result.rdap.error}</p>
              ) : result.rdap.summary ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Name / Handle</dt>
                    <dd className="text-slate-200 truncate">
                      {result.rdap.summary.name || result.rdap.summary.handle || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Organization / Registrar</dt>
                    <dd className="text-slate-200 truncate">
                      {result.rdap.summary.registrarOrOrg || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">CIDR / Country</dt>
                    <dd className="text-slate-200 tabular-nums truncate">
                      {[result.rdap.summary.cidr, result.rdap.summary.country]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Status</dt>
                    <dd className="text-slate-200 truncate">
                      {result.rdap.summary.status.slice(0, 2).join(', ') || '—'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-slate-500">No RDAP record returned.</p>
              )}
            </section>

            {/* BGP / ASN Routing */}
            <section className="bg-[#10151E] border border-[#1E2738] rounded-md p-4 space-y-3">
              <h2 className="text-xs font-semibold text-slate-200">BGP Routing & Autonomous System</h2>
              {result.bgp.error ? (
                <p className="text-xs text-slate-400">{result.bgp.error}</p>
              ) : result.bgp.summary ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500">ASN</dt>
                    <dd className="text-emerald-400 font-medium tabular-nums">
                      {result.bgp.summary.asns.join(', ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Announced Prefix</dt>
                    <dd className="text-slate-200 tabular-nums">
                      {result.bgp.summary.prefix || '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">AS Holder</dt>
                    <dd className="text-slate-200 truncate">
                      {result.bgp.summary.holder || '—'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-slate-500">No BGP prefix data available for this target.</p>
              )}
            </section>
          </div>

          {/* Public DNS Records */}
          {result.kind === 'domain' && (
            <section className="bg-[#10151E] border border-[#1E2738] rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1E2738] flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">Public DNS Records</h2>
                <span className="text-xs text-slate-400 tabular-nums">
                  {result.dns.records.length} records
                </span>
              </div>

              {result.dns.records.length === 0 ? (
                <p className="p-4 text-xs text-slate-400">
                  {result.dns.error || 'No public DNS records returned.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2738]">
                      <tr>
                        <th className="px-4 py-2 font-medium">Type</th>
                        <th className="px-4 py-2 font-medium">Name</th>
                        <th className="px-4 py-2 font-medium text-right">TTL</th>
                        <th className="px-4 py-2 font-medium">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2738]/70">
                      {result.dns.records.map((rec, i) => (
                        <tr key={i} className="hover:bg-[#161D2B]/60">
                          <td className="px-4 py-2 text-emerald-400 font-medium whitespace-nowrap">
                            {rec.type}
                          </td>
                          <td className="px-4 py-2 text-slate-300 whitespace-nowrap">{rec.name}</td>
                          <td className="px-4 py-2 text-slate-400 text-right tabular-nums whitespace-nowrap">
                            {rec.ttl}s
                          </td>
                          <td className="px-4 py-2 text-slate-200 break-all">{rec.data}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Certificate Transparency Logs */}
          {result.kind === 'domain' && (
            <section className="bg-[#10151E] border border-[#1E2738] rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1E2738] flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">
                  Certificate Transparency Log Entries
                </h2>
                <span className="text-xs text-slate-400 tabular-nums">
                  {result.certificates.entries.length} unique
                </span>
              </div>

              {result.certificates.entries.length === 0 ? (
                <p className="p-4 text-xs text-slate-400">
                  {result.certificates.error || 'No recent Certificate Transparency entries found.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2738]">
                      <tr>
                        <th className="px-4 py-2 font-medium">Common Name</th>
                        <th className="px-4 py-2 font-medium">Issuer</th>
                        <th className="px-4 py-2 font-medium">Issued</th>
                        <th className="px-4 py-2 font-medium">Expires</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2738]/70">
                      {result.certificates.entries.map((cert, i) => (
                        <tr key={i} className="hover:bg-[#161D2B]/60">
                          <td className="px-4 py-2 text-slate-200 whitespace-nowrap">
                            {cert.commonName}
                          </td>
                          <td className="px-4 py-2 text-slate-300 whitespace-nowrap">
                            {cert.issuer || '—'}
                          </td>
                          <td className="px-4 py-2 text-slate-400 tabular-nums whitespace-nowrap">
                            {cert.notBefore || '—'}
                          </td>
                          <td className="px-4 py-2 text-slate-400 tabular-nums whitespace-nowrap">
                            {cert.notAfter || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      ) : null}

      {/* Known Public Open-Access Infrastructure Directory */}
      <section className="bg-[#10151E] border border-[#1E2738] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1E2738] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-slate-100">
              Verified Public Open-Access Services Directory
            </h2>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-[#0A0D12] border border-[#1E2738] rounded text-[11px]">
            {(['All', 'DNS', 'NTP', 'Mirrors', 'Registry'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-[#161D2B] text-emerald-400 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[#1E2738]/70">
          {filteredDirectory.map((entry) => (
            <div
              key={entry.id}
              className="px-4 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3 hover:bg-[#161D2B]/40 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  <span className="font-medium text-slate-100">{entry.name}</span>
                  <span className="text-emerald-400 font-mono">{entry.host}</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{entry.description}</p>
                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                  <span>{entry.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{entry.protocol}</span>
                  <span aria-hidden="true">·</span>
                  <span>{entry.region}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setTargetInput(entry.host);
                  void runInspect(entry.host);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-center"
              >
                Inspect Registry
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
