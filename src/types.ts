export type NavSection =
  | 'overview'
  | 'links'
  | 'chain'
  | 'passwords'
  | 'tools';

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  user?: User;
  token?: string;
}

export type ChainType = 'EVM' | 'Solana';

export interface BlockchainInfo {
  chain: ChainType;
  contractAddress: string;
  network: string;
  entityType: 'Smart Contract' | 'Wallet / EOA' | 'SPL Token Mint' | 'Account';
  name: string;
  symbol?: string;
  totalSupply?: string;
  decimals?: number;
  nativeBalance?: string;
  bytecodeSize?: number;
  source: 'live-rpc' | 'fallback';
  gateway?: string;
  additionalInfo?: Record<string, string | number | boolean>;
  lastUpdated: string;
}

export interface WalletLookupResult {
  chain: ChainType;
  address: string;
  network: string;
  nativeSymbol: string;
  nativeBalance: string;
  tokenAddress?: string;
  tokenSymbol?: string;
  tokenBalance?: string;
  source: 'live-rpc' | 'fallback';
  lastUpdated: string;
}

export interface RedirectHop {
  url: string;
  status: number;
  resolvedIp?: string;
}

export interface SecurityHeaderCheck {
  name: string;
  headerKey: string;
  present: boolean;
  value?: string;
  advice: string;
}

export interface RiskFinding {
  level: 'pass' | 'warn' | 'block';
  label: string;
  detail: string;
}

export interface LinkInspectionResult {
  id: string;
  url: string;
  finalUrl: string;
  checkedAt: string;
  safe: boolean;
  riskLevel: 'low' | 'caution' | 'blocked';
  resolvedIp?: string;
  status: number;
  contentType?: string;
  responseTimeMs?: number;
  contentLength?: number;
  pageTitle?: string;
  pageDescription?: string;
  redirects: RedirectHop[];
  securityHeaders: SecurityHeaderCheck[];
  findings: RiskFinding[];
  data?: unknown;
  error?: string;
  explanation: string;
}

export interface WatchlistItem {
  id: string;
  label: string;
  chain: ChainType;
  address: string;
  kind: 'contract' | 'wallet';
  symbol?: string;
  note?: string;
  addedAt: string;
}

export interface ChecklistItemState {
  id: string;
  done: boolean;
  updatedAt: string;
}

export interface WorkspaceData {
  watchlist: WatchlistItem[];
  linkHistory: LinkInspectionResult[];
  checklist: ChecklistItemState[];
}
