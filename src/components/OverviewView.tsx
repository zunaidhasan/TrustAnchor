import React, { useState } from 'react';
import {
  ArrowRight,
  Link2,
  Coins,
  KeyRound,
  Wrench,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Search,
  X,
} from 'lucide-react';
import { NavSection, WatchlistItem, LinkInspectionResult, ChecklistItemState } from '../types';
import { DEFAULT_CHECKLIST_ITEMS } from '../utils/securityTools';
import { dismissOnboarding, isOnboardingDismissed } from '../utils/storage';

interface OverviewViewProps {
  watchlist: WatchlistItem[];
  linkHistory: LinkInspectionResult[];
  checklist: ChecklistItemState[];
  onNavigate: (section: NavSection) => void;
  onQuickScan: (url: string) => void;
  onInspectWatchItem: (item: WatchlistItem) => void;
}

export default function OverviewView({
  watchlist,
  linkHistory,
  checklist,
  onNavigate,
  onQuickScan,
  onInspectWatchItem,
}: OverviewViewProps) {
  const [quickUrl, setQuickUrl] = useState('');
  const [showOnboarding, setShowOnboarding] = useState(() => !isOnboardingDismissed());

  const completedChecklist = DEFAULT_CHECKLIST_ITEMS.filter(
    (item) => checklist.find((c) => c.id === item.id)?.done
  ).length;
  const blockedCount = linkHistory.filter((item) => item.riskLevel === 'blocked').length;

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickUrl.trim()) return;
    onQuickScan(quickUrl.trim());
    setQuickUrl('');
  };

  return (
    <div className="space-y-8">
      {/* Hero utility bar */}
      <section className="space-y-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Everyday safety &amp; crypto workspace
          </h1>
          <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            Check suspicious links with live threat feeds, verify contracts across 5 blockchains, generate passwords strictly in your browser, and strip tracking links.
          </p>
        </div>

        <form
          onSubmit={handleQuickSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 flex flex-col sm:flex-row gap-2 max-w-3xl"
        >
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="Paste any URL to check safety (e.g. https://ethereum.org)"
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Inspect link</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </section>

      {/* Dismissible Onboarding Guide */}
      {showOnboarding && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-start justify-between gap-4">
          <div className="space-y-1.5 text-sm">
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">
              Why this is safer than pasting into a random site
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
              Passwords, JWTs, address checks, and URL cleaning run 100% locally in your browser (even offline once installed). Server link checks redact full URLs from logs, block internal/metadata addresses across redirects, pin DNS, and never execute remote scripts.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('privacy')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline pt-1"
            >
              Read what leaves your browser
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              dismissOnboarding();
              setShowOnboarding(false);
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="Dismiss privacy guide"
          >
            <X className="h-4 w-4" />
          </button>
        </section>
      )}

      {/* Summary Metrics Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Saved watchlist</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {watchlist.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">5 chains supported</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Links inspected</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {linkHistory.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{blockedCount} blocked</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Security checklist</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {completedChecklist}/{DEFAULT_CHECKLIST_ITEMS.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Habits completed</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Local processing</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
            100%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Offline-ready local tools</p>
        </div>
      </section>

      {/* Primary Daily Tools Grid */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Daily tools</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              id: 'links' as NavSection,
              icon: Link2,
              title: 'Link Inspector',
              desc: 'Threat feeds, TLS checks, typosquat detection, and safe redirect tracing.',
            },
            {
              id: 'chain' as NavSection,
              icon: Coins,
              title: 'Chain & Wallet',
              desc: 'Ethereum, Base, Arbitrum, Polygon, and Solana contracts with risk signals.',
            },
            {
              id: 'passwords' as NavSection,
              icon: KeyRound,
              title: 'Password Lab',
              desc: 'Client-only CSPRNG passwords, passphrases, auditor, and SHA-256 diff tool.',
            },
            {
              id: 'tools' as NavSection,
              icon: Wrench,
              title: 'Quick Tools',
              desc: 'Recursive tracking cleaner, local JWT decoder, and security checklist.',
            },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onNavigate(tool.id)}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-600/50 dark:hover:border-teal-400/50 rounded-xl p-5 transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <Icon className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {tool.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {tool.desc}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 group-hover:translate-x-0.5 transition-transform">
                  <span>Open</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Activity & Watchlist */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent link checks</h2>
            <button
              type="button"
              onClick={() => onNavigate('links')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              View all
            </button>
          </div>
          {linkHistory.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 flex-1 flex flex-col items-center justify-center">
              <p>No links checked yet.</p>
              <p className="mt-1 text-xs">Paste a link above to inspect its redirects, TLS cert, and threat feeds.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {linkHistory.slice(0, 5).map((entry) => (
                <div key={entry.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {entry.pageTitle || entry.url}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                      {entry.finalUrl}
                    </p>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5 text-xs font-medium">
                    {entry.riskLevel === 'low' && (
                      <>
                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400">Low risk</span>
                      </>
                    )}
                    {entry.riskLevel === 'caution' && (
                      <>
                        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        <span className="text-amber-700 dark:text-amber-400">Caution</span>
                      </>
                    )}
                    {entry.riskLevel === 'blocked' && (
                      <>
                        <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" />
                        <span className="text-red-700 dark:text-red-400">Blocked</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Saved watchlist</h2>
            <button
              type="button"
              onClick={() => onNavigate('chain')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              Manage
            </button>
          </div>
          {watchlist.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 flex-1 flex flex-col items-center justify-center">
              <p>No saved contracts or wallets.</p>
              <button
                type="button"
                onClick={() => onNavigate('chain')}
                className="mt-3 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
              >
                Inspect your first address
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {watchlist.slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onInspectWatchItem(item)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate mt-0.5">
                      {item.address.slice(0, 10)}…{item.address.slice(-6)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400 capitalize whitespace-nowrap">
                    {item.chainId} · {item.kind}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
