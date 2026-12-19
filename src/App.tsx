import React, { useEffect, useRef, useState } from 'react';
import SidebarLayout from './components/SidebarLayout';
import AuthModal from './components/AuthModal';
import OverviewView from './components/OverviewView';
import LinkInspectorView from './components/LinkInspectorView';
import ChainWalletView from './components/ChainWalletView';
import PasswordLabView from './components/PasswordLabView';
import QuickToolsView from './components/QuickToolsView';
import {
  AuthResponse,
  LinkInspectionResult,
  NavSection,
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

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [user, setUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceData>(() => loadLocalWorkspace());
  const [syncState, setSyncState] = useState<'local' | 'syncing' | 'synced'>('local');
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const [pendingWatchItem, setPendingWatchItem] = useState<WatchlistItem | null>(null);
  const hasHydratedRemoteRef = useRef(false);

  // Sync theme class with document root for Tailwind v4 @custom-variant dark
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  // Always keep local copy updated for instant reload & guest continuity
  useEffect(() => {
    saveLocalWorkspace(workspace);
  }, [workspace]);

  const buildAuthHeaders = (token?: string | null): HeadersInit => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'TrustAnchor',
    };
    const activeToken = token !== undefined ? token : authToken;
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }
    return headers;
  };

  const pullAndMergeRemoteWorkspace = async (token?: string | null) => {
    setSyncState('syncing');
    try {
      const res = await fetch('/api/workspace', {
        headers: buildAuthHeaders(token),
      });
      if (!res.ok) {
        setSyncState('local');
        return;
      }
      const data = await res.json();
      if (data.success && data.workspace) {
        setWorkspace((currentLocal) => {
          const merged = mergeWorkspaces(currentLocal, data.workspace as WorkspaceData);
          // Push merged state back so server has latest combined records
          fetch('/api/workspace', {
            method: 'PUT',
            headers: buildAuthHeaders(token),
            body: JSON.stringify(merged),
          }).catch(() => {});
          return merged;
        });
        hasHydratedRemoteRef.current = true;
        setSyncState('synced');
      }
    } catch {
      setSyncState('local');
    }
  };

  // Check active session silently on mount without blocking first paint
  useEffect(() => {
    const checkSession = async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (!res.ok) return;
        const data: AuthResponse = await res.json();
        if (data.success && data.user) {
          setUser(data.user);
          await pullAndMergeRemoteWorkspace(null);
        }
      } catch {
        // Stay in guest local workspace smoothly
      }
    };
    checkSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push workspace updates when signed in
  const pushWorkspace = (next: WorkspaceData) => {
    setWorkspace(next);
    if (!user) return;
    setSyncState('syncing');
    fetch('/api/workspace', {
      method: 'PUT',
      headers: buildAuthHeaders(),
      body: JSON.stringify(next),
    })
      .then((res) => {
        setSyncState(res.ok ? 'synced' : 'local');
      })
      .catch(() => {
        setSyncState('local');
      });
  };

  const handleAuthSuccess = async (signedInUser: User, token?: string) => {
    setUser(signedInUser);
    setAuthToken(token || null);
    await pullAndMergeRemoteWorkspace(token || null);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: buildAuthHeaders(),
      });
    } catch {
      // Ignore logout network errors
    }
    setUser(null);
    setAuthToken(null);
    hasHydratedRemoteRef.current = false;
    setSyncState('local');
  };

  const handleAddLinkResult = (result: LinkInspectionResult) => {
    const nextHistory = [result, ...workspace.linkHistory.filter((item) => item.id !== result.id)].slice(0, 60);
    pushWorkspace({ ...workspace, linkHistory: nextHistory });
  };

  const handleDeleteLinkResult = (id: string) => {
    pushWorkspace({
      ...workspace,
      linkHistory: workspace.linkHistory.filter((item) => item.id !== id),
    });
  };

  const handleClearLinkHistory = () => {
    pushWorkspace({ ...workspace, linkHistory: [] });
  };

  const handleAddWatchItem = (item: WatchlistItem) => {
    const filtered = workspace.watchlist.filter(
      (existing) => !(existing.chain === item.chain && existing.address.toLowerCase() === item.address.toLowerCase())
    );
    pushWorkspace({ ...workspace, watchlist: [item, ...filtered].slice(0, 100) });
  };

  const handleDeleteWatchItem = (id: string) => {
    pushWorkspace({
      ...workspace,
      watchlist: workspace.watchlist.filter((item) => item.id !== id),
    });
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
            onDeleteWatchItem={handleDeleteWatchItem}
          />
        )}

        {activeSection === 'passwords' && <PasswordLabView />}

        {activeSection === 'tools' && (
          <QuickToolsView
            checklist={workspace.checklist}
            onToggleChecklistItem={handleToggleChecklistItem}
            onResetChecklist={handleResetChecklist}
          />
        )}
      </SidebarLayout>

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </>
  );
}
