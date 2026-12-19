import { WorkspaceData, WatchlistItem, LinkInspectionResult, ChecklistItemState } from '../types';

const STORAGE_KEY = 'trustanchor_workspace_v1';
const THEME_KEY = 'trustanchor_theme';

export const STARTER_WATCHLIST: WatchlistItem[] = [
  {
    id: 'starter-eth-usdc',
    label: 'USD Coin (Ethereum)',
    chain: 'EVM',
    address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    kind: 'contract',
    symbol: 'USDC',
    note: 'Verified Circle ERC-20 stablecoin',
    addedAt: new Date().toISOString(),
  },
  {
    id: 'starter-eth-usdt',
    label: 'Tether USD (Ethereum)',
    chain: 'EVM',
    address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
    kind: 'contract',
    symbol: 'USDT',
    note: 'Verified Tether ERC-20 contract',
    addedAt: new Date().toISOString(),
  },
  {
    id: 'starter-sol-usdc',
    label: 'USD Coin (Solana)',
    chain: 'Solana',
    address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    kind: 'contract',
    symbol: 'USDC',
    note: 'SPL stablecoin mint',
    addedAt: new Date().toISOString(),
  },
];

export function loadLocalWorkspace(): WorkspaceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceData>;
      return {
        watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : STARTER_WATCHLIST,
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
    // Ignore quota/storage errors
  }
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function mergeWorkspaces(local: WorkspaceData, remote: WorkspaceData): WorkspaceData {
  const watchMap = new Map<string, WatchlistItem>();
  [...remote.watchlist, ...local.watchlist].forEach((item) => {
    watchMap.set(`${item.chain}:${item.address.toLowerCase()}`, item);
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
