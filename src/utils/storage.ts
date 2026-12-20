import { WorkspaceData, WatchlistItem, LinkInspectionResult, ChecklistItemState, ChainId } from '../types';

const STORAGE_KEY = 'trustanchor_workspace_v2';
const THEME_KEY = 'trustanchor_theme';
const ONBOARDING_KEY = 'trustanchor_onboarding_dismissed';

export const STARTER_WATCHLIST: WatchlistItem[] = [
  {
    id: 'starter-eth-usdc',
    label: 'USD Coin (Ethereum)',
    chainId: 'ethereum',
    chain: 'EVM',
    address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    kind: 'contract',
    symbol: 'USDC',
    tags: ['stablecoin', 'verified'],
    note: 'Circle ERC-20 stablecoin',
    addedAt: new Date().toISOString(),
  },
  {
    id: 'starter-base-usdc',
    label: 'USD Coin (Base)',
    chainId: 'base',
    chain: 'EVM',
    address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    kind: 'contract',
    symbol: 'USDC',
    tags: ['stablecoin', 'l2'],
    note: 'Native Circle USDC on Base',
    addedAt: new Date().toISOString(),
  },
  {
    id: 'starter-sol-usdc',
    label: 'USD Coin (Solana)',
    chainId: 'solana',
    chain: 'Solana',
    address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    kind: 'contract',
    symbol: 'USDC',
    tags: ['stablecoin', 'spl'],
    note: 'SPL stablecoin mint',
    addedAt: new Date().toISOString(),
  },
];

function normalizeWatchItem(raw: Partial<WatchlistItem>): WatchlistItem {
  const chainId: ChainId =
    raw.chainId || (raw.chain === 'Solana' ? 'solana' : 'ethereum');
  return {
    id: raw.id || crypto.randomUUID(),
    label: raw.label || 'Saved address',
    chainId,
    chain: chainId === 'solana' ? 'Solana' : 'EVM',
    address: raw.address || '',
    kind: raw.kind === 'wallet' ? 'wallet' : 'contract',
    symbol: raw.symbol,
    note: raw.note,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    alert: raw.alert,
    addedAt: raw.addedAt || new Date().toISOString(),
  };
}

export function loadLocalWorkspace(): WorkspaceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('trustanchor_workspace_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceData>;
      return {
        watchlist: Array.isArray(parsed.watchlist)
          ? parsed.watchlist.map(normalizeWatchItem)
          : STARTER_WATCHLIST,
        linkHistory: Array.isArray(parsed.linkHistory) ? parsed.linkHistory : [],
        checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    watchlist: STARTER_WATCHLIST,
    linkHistory: [],
    checklist: [],
  };
}

export function saveLocalWorkspace(data: WorkspaceData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  // Calm dark-first default for security & daily utility confidence
  return 'dark';
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function isOnboardingDismissed(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissOnboarding(): void {
  try {
    localStorage.setItem(ONBOARDING_KEY, '1');
  } catch {
    // Ignore
  }
}

export function mergeWorkspaces(local: WorkspaceData, remote: WorkspaceData): WorkspaceData {
  const watchMap = new Map<string, WatchlistItem>();
  [...remote.watchlist, ...local.watchlist].map(normalizeWatchItem).forEach((item) => {
    watchMap.set(`${item.chainId}:${item.address.toLowerCase()}`, item);
  });

  const histMap = new Map<string, LinkInspectionResult>();
  [...remote.linkHistory, ...local.linkHistory].forEach((item) => {
    histMap.set(item.id, item);
  });
  const linkHistory = Array.from(histMap.values())
    .sort((a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime())
    .slice(0, 60);

  const checkMap = new Map<string, ChecklistItemState>();
  [...remote.checklist, ...local.checklist].forEach((item) => {
    const prev = checkMap.get(item.id);
    if (!prev || new Date(item.updatedAt).getTime() > new Date(prev.updatedAt).getTime()) {
      checkMap.set(item.id, item);
    }
  });

  return {
    watchlist: Array.from(watchMap.values()).slice(0, 100),
    linkHistory,
    checklist: Array.from(checkMap.values()),
  };
}
