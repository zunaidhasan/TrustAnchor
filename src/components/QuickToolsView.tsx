import React, { useMemo, useState } from 'react';
import { Copy, Check, CheckCircle2, Circle, RotateCcw, ArrowRight } from 'lucide-react';
import { ChecklistItemState } from '../types';
import {
  cleanTrackingUrl,
  decodeJwtLocal,
  DEFAULT_CHECKLIST_ITEMS,
} from '../utils/securityTools';

interface QuickToolsViewProps {
  checklist: ChecklistItemState[];
  onToggleChecklistItem: (id: string) => void;
  onResetChecklist: () => void;
  onInspectUrl: (url: string) => void;
}

export default function QuickToolsView({
  checklist,
  onToggleChecklistItem,
  onResetChecklist,
  onInspectUrl,
}: QuickToolsViewProps) {
  const [rawUrl, setRawUrl] = useState(
    'https://l.example.net/redirect?u=https%3A%2F%2Fwww.example.com%2Farticle%3Futm_source%3Dnewsletter%26fbclid%3DIwAR123456%26id%3D42'
  );
  const [copiedClean, setCopiedClean] = useState(false);
  const [jwtInput, setJwtInput] = useState('');

  const cleaned = useMemo(() => cleanTrackingUrl(rawUrl), [rawUrl]);
  const decodedJwt = useMemo(() => decodeJwtLocal(jwtInput), [jwtInput]);

  const completedCount = DEFAULT_CHECKLIST_ITEMS.filter(
    (item) => checklist.find((c) => c.id === item.id)?.done
  ).length;
  const pct = Math.round((completedCount / DEFAULT_CHECKLIST_ITEMS.length) * 100);

  const handleCopyClean = async () => {
    if (!cleaned.valid) return;
    try {
      await navigator.clipboard.writeText(cleaned.cleaned);
      setCopiedClean(true);
      setTimeout(() => setCopiedClean(false), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Quick Tools
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Recursively unwrap and clean tracking links, inspect JWT tokens offline in your browser, and track personal security habits.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Recursive Link Tracking Cleaner */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recursive tracking link cleaner
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Unwraps nested redirect wrappers (e.g. <code className="font-mono">?u=</code>, <code className="font-mono">?redirect=</code>) and removes <code className="font-mono">utm_*</code>, <code className="font-mono">fbclid</code>, <code className="font-mono">gclid</code>, <code className="font-mono">igsh</code>, and <code className="font-mono">si</code>.
            </p>
          </div>

          <textarea
            rows={3}
            value={rawUrl}
            onChange={(e) => setRawUrl(e.target.value)}
            placeholder="Paste a messy or wrapped URL..."
            className="w-full px-3 py-2.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
          />

          {cleaned.valid ? (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  {cleaned.unwrapped ? 'Unwrapped nested link · ' : ''}
                  {cleaned.removed.length > 0
                    ? `Removed ${cleaned.removed.length} item${cleaned.removed.length > 1 ? 's' : ''}`
                    : 'Already clean'}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCopyClean}
                    className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold whitespace-nowrap"
                  >
                    {copiedClean ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedClean ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectUrl(cleaned.cleaned)}
                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 font-medium whitespace-nowrap"
                  >
                    <span>Inspect</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <p className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all select-all">
                {cleaned.cleaned}
              </p>
              {cleaned.removed.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 break-all">
                  Stripped: {cleaned.removed.join(', ')}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-red-600 dark:text-red-400">{cleaned.error}</p>
          )}
        </section>

        {/* Local JWT Inspector */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              JWT inspector (local only)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Decode token claims and check expiration dates offline without pasting secrets into third-party sites.
            </p>
          </div>

          <textarea
            rows={3}
            value={jwtInput}
            onChange={(e) => setJwtInput(e.target.value)}
            placeholder="Paste eyJhbGciOi... token here"
            className="w-full px-3 py-2.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
          />

          {jwtInput.trim() && !decodedJwt.valid && (
            <p className="text-xs text-red-600 dark:text-red-400">{decodedJwt.error}</p>
          )}

          {decodedJwt.valid && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Status:{' '}
                  <strong
                    className={
                      decodedJwt.expired === true
                        ? 'text-red-700 dark:text-red-400'
                        : decodedJwt.expired === false
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }
                  >
                    {decodedJwt.expired === true
                      ? 'Expired'
                      : decodedJwt.expired === false
                      ? 'Active (unexpired)'
                      : 'No exp claim'}
                  </strong>
                </span>
                {decodedJwt.expiresAt && <span>Expires {decodedJwt.expiresAt}</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Header</p>
                  <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-40">
                    {JSON.stringify(decodedJwt.header, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Payload</p>
                  <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-40">
                    {JSON.stringify(decodedJwt.payload, null, 2)}
                  </pre>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Note: Decoding inspects claims only and does not verify the cryptographic signature.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Daily Security Hygiene Checklist */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Personal security hygiene checklist
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {completedCount} of {DEFAULT_CHECKLIST_ITEMS.length} completed ({pct}%)
            </p>
          </div>
          <button
            type="button"
            onClick={onResetChecklist}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 self-start sm:self-auto whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset progress</span>
          </button>
        </div>

        <div className="h-1.5 bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-teal-700 dark:bg-teal-400 transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>

        <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {DEFAULT_CHECKLIST_ITEMS.map((item) => {
            const done = Boolean(checklist.find((c) => c.id === item.id)?.done);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onToggleChecklistItem(item.id)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {done ? (
                      <CheckCircle2 className="h-4.5 w-4.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    ) : (
                      <Circle className="h-4.5 w-4.5 text-slate-300 dark:text-slate-700 shrink-0" />
                    )}
                    <span
                      className={`text-sm ${
                        done
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                    {item.category}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
