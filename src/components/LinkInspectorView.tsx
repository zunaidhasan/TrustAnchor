import React, { useEffect, useState } from 'react';
import {
  Search,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  ArrowRight,
  Copy,
  Check,
  Trash2,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { LinkInspectionResult } from '../types';
import { downloadCsv, safeExternalHref } from '../utils/securityTools';

interface LinkInspectorViewProps {
  history: LinkInspectionResult[];
  pendingUrl: string | null;
  onClearPendingUrl: () => void;
  onAddResult: (result: LinkInspectionResult) => void;
  onDeleteResult: (id: string) => void;
  onClearHistory: () => void;
}

export default function LinkInspectorView({
  history,
  pendingUrl,
  onClearPendingUrl,
  onAddResult,
  onDeleteResult,
  onClearHistory,
}: LinkInspectorViewProps) {
  const [urlInput, setUrlInput] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [activeResult, setActiveResult] = useState<LinkInspectionResult | null>(history[0] || null);
  const [filterQuery, setFilterQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'low' | 'caution' | 'blocked'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const runInspection = async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    setIsScanning(true);
    setUrlInput(clean);
    try {
      const res = await fetch('/api/fetch-safe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const data: LinkInspectionResult = await res.json();
      setActiveResult(data);
      onAddResult(data);
    } catch {
      const fallback: LinkInspectionResult = {
        id: crypto.randomUUID(),
        url: clean,
        finalUrl: clean,
        checkedAt: new Date().toISOString(),
        safe: false,
        riskLevel: 'caution',
        status: 500,
        redirects: [],
        securityHeaders: [],
        findings: [{ level: 'warn', label: 'Network error', detail: 'Could not reach the inspection service.' }],
        explanation: 'The inspection request failed due to a network issue.',
      };
      setActiveResult(fallback);
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    if (pendingUrl) {
      runInspection(pendingUrl);
      onClearPendingUrl();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingUrl]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runInspection(urlInput);
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const filteredHistory = history.filter((item) => {
    const matchesRisk = riskFilter === 'all' || item.riskLevel === riskFilter;
    const q = filterQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      item.url.toLowerCase().includes(q) ||
      item.finalUrl.toLowerCase().includes(q) ||
      (item.pageTitle || '').toLowerCase().includes(q);
    return matchesRisk && matchesQuery;
  });

  const handleExportCsv = () => {
    downloadCsv(
      'trustanchor-link-history.csv',
      ['Checked At', 'Input URL', 'Final URL', 'Status', 'Risk Level', 'Resolved IP', 'Response (ms)', 'Explanation'],
      filteredHistory.map((item) => [
        item.checkedAt,
        item.url,
        item.finalUrl,
        item.status,
        item.riskLevel,
        item.resolvedIp || '',
        item.responseTimeMs ?? '',
        item.explanation,
      ])
    );
  };

  const safeHref = activeResult?.safe ? safeExternalHref(activeResult.finalUrl) : null;

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Link Inspector
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Safely preview any web link through the server before visiting it. Traces redirects, checks browser security headers, and blocks private or internal network addresses.
        </p>
      </div>

      {/* Scanner Input */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste a link to inspect (e.g. https://example.com or a shortened URL)"
              className="w-full pl-9 pr-3 py-2.5 rounded-lg text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:focus:border-teal-400"
            />
          </div>
          <button
            type="submit"
            disabled={isScanning}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? 'Inspecting...' : 'Scan URL'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Quick tests:</span>
          {[
            { label: 'ethereum.org', value: 'https://ethereum.org' },
            { label: 'JSON API', value: 'https://api.github.com' },
            { label: 'Blocked local address', value: 'http://127.0.0.1:3000/api/auth/me' },
            { label: 'Blocked cloud metadata', value: 'http://169.254.169.254/latest/meta-data/' },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => runInspection(preset.value)}
              className="text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Result Report */}
      {isScanning ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 animate-pulse">
          <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-4 w-3/4 bg-slate-100 dark:bg-slate-800/70 rounded" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
            <div className="h-12 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
            <div className="h-12 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
            <div className="h-12 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
            <div className="h-12 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
          </div>
        </div>
      ) : activeResult ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {/* Verdict Header */}
          <div className="p-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {activeResult.riskLevel === 'low' && (
                  <>
                    <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-emerald-700 dark:text-emerald-400">Low risk · Safe public destination</span>
                  </>
                )}
                {activeResult.riskLevel === 'caution' && (
                  <>
                    <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="text-amber-700 dark:text-amber-400">Caution · Review findings below</span>
                  </>
                )}
                {activeResult.riskLevel === 'blocked' && (
                  <>
                    <ShieldAlert className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0" />
                    <span className="text-red-700 dark:text-red-400">Blocked · Unsafe or unreachable target</span>
                  </>
                )}
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {activeResult.explanation}
              </p>
              {activeResult.pageTitle && (
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 pt-1">
                  Page title: {activeResult.pageTitle}
                </p>
              )}
              {activeResult.pageDescription && (
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-3xl">
                  {activeResult.pageDescription}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCopy(activeResult.finalUrl, 'final-url')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {copiedId === 'final-url' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedId === 'final-url' ? 'Copied' : 'Copy URL'}</span>
              </button>
              {safeHref && (
                <a
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <span>Open</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Key Metadata Grid */}
          <div className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">HTTP Status</p>
              <p className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {activeResult.status || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Resolved IP</p>
              <p className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100 break-all">
                {activeResult.resolvedIp || 'Unresolved / Blocked'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Response time</p>
              <p className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {activeResult.responseTimeMs !== undefined ? `${activeResult.responseTimeMs} ms` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Content type</p>
              <p className="mt-1 font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                {activeResult.contentType ? activeResult.contentType.split(';')[0] : '—'}
              </p>
            </div>
          </div>

          {/* Risk Findings & Security Headers */}
          <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Safety checks</h3>
              <ul className="space-y-2.5">
                {activeResult.findings.map((finding, idx) => (
                  <li key={`${finding.label}-${idx}`} className="flex items-start gap-2.5 text-sm">
                    {finding.level === 'pass' && <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />}
                    {finding.level === 'warn' && <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />}
                    {finding.level === 'block' && <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />}
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{finding.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">{finding.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Security headers</h3>
              {activeResult.securityHeaders.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No HTTP response headers available because the request was blocked or timed out.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {activeResult.securityHeaders.map((hdr) => (
                    <li key={hdr.headerKey} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{hdr.name}</p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">{hdr.advice}</p>
                      </div>
                      <span
                        className={`shrink-0 font-medium whitespace-nowrap ${
                          hdr.present
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {hdr.present ? 'Present' : 'Missing'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Redirect Trace */}
          {activeResult.redirects.length > 0 && (
            <div className="p-6 space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Redirect path</h3>
              <div className="space-y-1.5 text-xs font-mono">
                {activeResult.redirects.map((hop, idx) => (
                  <div key={`${hop.url}-${idx}`} className="flex items-center gap-2 text-slate-600 dark:text-slate-400 break-all">
                    <span className="tabular-nums text-slate-400">{hop.status}</span>
                    <ArrowRight className="h-3 w-3 shrink-0" />
                    <span>{hop.url}</span>
                  </div>
                ))}
                <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-medium break-all">
                  <span className="tabular-nums text-teal-700 dark:text-teal-400">{activeResult.status}</span>
                  <ArrowRight className="h-3 w-3 shrink-0" />
                  <span>{activeResult.finalUrl}</span>
                </div>
              </div>
            </div>
          )}

          {/* Safe Payload Preview */}
          {activeResult.safe && activeResult.data !== undefined && (
            <div className="p-6 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sanitized response preview</h3>
              <pre className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto max-h-56">
                {JSON.stringify(activeResult.data, null, 2)}
              </pre>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Ready to inspect a link</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Enter a website URL, API endpoint, or shortened link above to check where it leads safely.
          </p>
        </div>
      )}

      {/* Searchable Scan History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Inspection history ({filteredHistory.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter history..."
              className="px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['all', 'low', 'caution', 'blocked'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setRiskFilter(level)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    riskFilter === level
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
            {filteredHistory.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            )}
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {history.length === 0 ? 'Your link inspection history will appear here.' : 'No checks match your current filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 text-left">
                  <th className="py-3 px-5 font-medium">Destination</th>
                  <th className="py-3 px-4 font-medium">Verdict</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Checked</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredHistory.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-5 max-w-xs">
                      <button
                        type="button"
                        onClick={() => setActiveResult(item)}
                        className="text-left block w-full"
                      >
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.pageTitle || item.url}
                        </p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                          {item.finalUrl}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                      {item.riskLevel === 'low' && <span className="text-emerald-700 dark:text-emerald-400">Low risk</span>}
                      {item.riskLevel === 'caution' && <span className="text-amber-700 dark:text-amber-400">Caution</span>}
                      {item.riskLevel === 'blocked' && <span className="text-red-700 dark:text-red-400">Blocked</span>}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {item.status || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(item.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onDeleteResult(item.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label="Delete inspection entry"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
