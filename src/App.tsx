import React, { Suspense, useEffect, useRef, useState } from 'react';
import SidebarLayout from './components/SidebarLayout';
import AuthModal from './components/AuthModal';
import OverviewView from './components/OverviewView';
import {
  AuthResponse,
  LinkInspectionResult,
  NavSection,
  SharedInspectionReport,
  User,
  WatchlistItem,
  WorkspaceData,
} from './types';
import {
  loadLocalWorkspace,
  loadThemePreference,
  mergeWorkspaces,
  saveLocalWorkspace,
  saveThemePreference,
} from './utils/storage';
import { X, ShieldCheck, AlertTriangle, ShieldAlert } from 'lucide-react';

// Lazy-load secondary tool views for faster initial load
const LinkInspectorView = React.lazy(() => import('./components/LinkInspectorView'));
const ChainWalletView = React.lazy(() => import('./components/ChainWalletView'));
const PasswordLabView = React.lazy(() => import('./components/PasswordLabView'));
const QuickToolsView = React.lazy(() => import('./components/QuickToolsView'));
const PrivacyView = React.lazy(() => import('./components/PrivacyView'));

function ViewFallback() {
  return (
    <div className="py-12 space-y-4 animate-pulse">
      <div className="h-7 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
      <div className="h-32 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
    </div>
  );
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceData>(() => loadLocalWorkspace());
  const [syncState, setSyncState] = useState<'local' | 'syncing' | 'synced'>('local');
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const [pendingWatchItem, setPendingWatchItem] = useState<WatchlistItem | null>(null);
  const [sharedReport, setSharedReport] = useState<SharedInspectionReport | null>(null);
  const refreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveThemePreference(theme);
  }, [theme]);

  useEffect(() => {
    saveLocalWorkspace(workspace);
  }, [workspace]);

  // Open shared report if URL contains ?report=<id>
  useEffect(() => {
    const reportId = new URLSearchParams(window.location.search).get('report');
    if (!reportId || !/^[0-9a-f]{16}$/.test(reportId)) return;
    fetch(`/api/reports/${reportId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data.report) {
          setSharedReport(data.report as SharedInspectionReport);
        }
      })
      .catch(() => {});
  }, []);

  const buildAuthHeaders = (token?: string | null): HeadersInit => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'TrustAnchor',
    };
    const active = token !== undefined ? token : accessToken;
    if (active) headers.Authorization = `Bearer ${active}`;
    return headers;
  };

  const pullAndMergeRemoteWorkspace = async (token?: string | null) => {
    setSyncState('syncing');
    try {
      const res = await fetch('/api/workspace', { headers: buildAuthHeaders(token) });
      if (!res.ok) {
        setSyncState('local');
        return;
      }
      const data = await res.json();
      if (data.success && data.workspace) {
        setWorkspace((currentLocal) => {
          const merged = mergeWorkspaces(currentLocal, data.workspace as WorkspaceData);
          fetch('/api/workspace', {
            method: 'PUT',
            headers: buildAuthHeaders(token),
            body: JSON.stringify(merged),
          }).catch(() => {});
          return merged;
        });
        setSyncState('synced');
      }
    } catch {
      setSyncState('local');
    }
  };

  const scheduleTokenRefresh = (expiresInSec: number) => {
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    // Refresh 60 seconds before expiry
    const delayMs = Math.max(30_000, (expiresInSec - 60) * 1000);
    refreshTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'X-Requested-With': 'TrustAnchor' },
        });
        if (!res.ok) {
          setAccessToken(null);
          return;
        }
        const data: AuthResponse = await res.json();
        if (data.success && data.accessToken) {
          setAccessToken(data.accessToken);
          if (data.user) setUser(data.user);
          scheduleTokenRefresh(data.expiresIn || 900);
        }
      } catch {
        // Stay usable offline
      }
    }, delayMs);
  };

  // Attempt silent session restore via rotating HttpOnly refresh cookie
  useEffect(() => {
    let active = true;
    fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'X-Requested-With': 'TrustAnchor' },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(async (data: AuthResponse | null) => {
        if (!active || !data?.success || !data.user || !data.accessToken) return;
        setUser(data.user);
        setAccessToken(data.accessToken);
        scheduleTokenRefresh(data.expiresIn || 900);
        await pullAndMergeRemoteWorkspace(data.accessToken);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pushWorkspace = (next: WorkspaceData) => {
    setWorkspace(next);
    if (!user || !accessToken) return;
    setSyncState('syncing');
    fetch('/api/workspace', {
      method: 'PUT',
      headers: buildAuthHeaders(),
      body: JSON.stringify(next),
    })
      .then((res) => setSyncState(res.ok ? 'synced' : 'local'))
      .catch(() => setSyncState('local'));
  };

  const handleAuthSuccess = async (signedInUser: User, token?: string, expiresIn?: number) => {
    setUser(signedInUser);
    setAccessToken(token || null);
    if (token) scheduleTokenRefresh(expiresIn || 900);
    await pullAndMergeRemoteWorkspace(token || null);
  };

  const handleLogout = async () => {
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: buildAuthHeaders(),
      });
    } catch {
      // Ignore
    }
    setUser(null);
    setAccessToken(null);
    setSyncState('local');
  };

  const handleAddLinkResult = (result: LinkInspectionResult) => {
    const nextHistory = [result, ...workspace.linkHistory.filter((item) => item.id !== result.id)].slice(0, 60);
    pushWorkspace({ ...workspace, linkHistory: nextHistory });
  };

  const handleDeleteLinkResult = (id: string) => {
    pushWorkspace({ ...workspace, linkHistory: workspace.linkHistory.filter((item) => item.id !== id) });
  };

  const handleClearLinkHistory = () => {
    pushWorkspace({ ...workspace, linkHistory: [] });
  };

  const handleAddWatchItem = (item: WatchlistItem) => {
    const filtered = workspace.watchlist.filter(
      (existing) => !(existing.chainId === item.chainId && existing.address.toLowerCase() === item.address.toLowerCase())
    );
    pushWorkspace({ ...workspace, watchlist: [item, ...filtered].slice(0, 100) });
  };

  const handleUpdateWatchItem = (updated: WatchlistItem) => {
    pushWorkspace({
      ...workspace,
      watchlist: workspace.watchlist.map((w) => (w.id === updated.id ? updated : w)),
    });
  };

  const handleDeleteWatchItem = (id: string) => {
    pushWorkspace({ ...workspace, watchlist: workspace.watchlist.filter((item) => item.id !== id) });
  };

  const handleToggleChecklistItem = (id: string) => {
    const now = new Date().toISOString();
    const existing = workspace.checklist.find((c) => c.id === id);
    const nextChecklist = existing
      ? workspace.checklist.map((c) => (c.id === id ? { ...c, done: !c.done, updatedAt: now } : c))
      : [...workspace.checklist, { id, done: true, updatedAt: now }];
    pushWorkspace({ ...workspace, checklist: nextChecklist });
  };

  const handleResetChecklist = () => {
    pushWorkspace({ ...workspace, checklist: [] });
  };

  return (
    <>
      <SidebarLayout
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        user={user}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        syncState={syncState}
      >
        <Suspense fallback={<ViewFallback />}>
          {activeSection === 'overview' && (
            <OverviewView
              watchlist={workspace.watchlist}
              linkHistory={workspace.linkHistory}
              checklist={workspace.checklist}
              onNavigate={setActiveSection}
              onQuickScan={(url) => {
                setPendingUrl(url);
                setActiveSection('links');
              }}
              onInspectWatchItem={(item) => {
                setPendingWatchItem(item);
                setActiveSection('chain');
              }}
            />
          )}

          {activeSection === 'links' && (
            <LinkInspectorView
              history={workspace.linkHistory}
              pendingUrl={pendingUrl}
              onClearPendingUrl={() => setPendingUrl(null)}
              onAddResult={handleAddLinkResult}
              onDeleteResult={handleDeleteLinkResult}
              onClearHistory={handleClearLinkHistory}
            />
          )}

          {activeSection === 'chain' && (
            <ChainWalletView
              watchlist={workspace.watchlist}
              pendingItem={pendingWatchItem}
              onClearPendingItem={() => setPendingWatchItem(null)}
              onAddWatchItem={handleAddWatchItem}
              onUpdateWatchItem={handleUpdateWatchItem}
              onDeleteWatchItem={handleDeleteWatchItem}
            />
          )}

          {activeSection === 'passwords' && <PasswordLabView />}

          {activeSection === 'tools' && (
            <QuickToolsView
              checklist={workspace.checklist}
              onToggleChecklistItem={handleToggleChecklistItem}
              onResetChecklist={handleResetChecklist}
              onInspectUrl={(url) => {
                setPendingUrl(url);
                setActiveSection('links');
              }}
            />
          )}

          {activeSection === 'privacy' && <PrivacyView />}
        </Suspense>
      </SidebarLayout>

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      {/* Shared Redacted Report Viewer Modal */}
      {sharedReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSharedReport(null);
          }}
        >
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Shared report · {sharedReport.redacted ? 'Path redacted' : 'Full URL'} · Expires {new Date(sharedReport.expiresAt).toLocaleString()}
                </p>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1 break-all">
                  {sharedReport.host}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSharedReport(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close shared report"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 text-sm font-semibold">
              {sharedReport.riskLevel === 'low' && <ShieldCheck className="h-4 w-4 text-emerald-500" />}
              {sharedReport.riskLevel === 'caution' && <AlertTriangle className="h-4 w-4 text-amber-500" />}
              {sharedReport.riskLevel === 'blocked' && <ShieldAlert className="h-4 w-4 text-red-500" />}
              <span className="capitalize">{sharedReport.riskLevel} risk · HTTP {sharedReport.status}</span>
            </div>
            <p className="text-xs font-mono text-slate-500 break-all">{sharedReport.targetUrl}</p>
            <p className="text-sm text-slate-600 dark:text-slate-300">{sharedReport.explanation}</p>
            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-3">
              {sharedReport.findings.map((f, i) => (
                <li key={i}>
                  <strong className="text-slate-900 dark:text-slate-100">{f.label}:</strong> {f.detail}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
