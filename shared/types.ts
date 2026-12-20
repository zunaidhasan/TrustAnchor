export type NavSection =
  | 'overview'
  | 'links'
  | 'chain'
  | 'passwords'
  | 'tools'
  | 'privacy';

export type ChainId = 'ethereum' | 'base' | 'arbitrum' | 'polygon' | 'solana';
export type ChainFamily = 'EVM' | 'Solana';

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
  accessToken?: string;
  expiresIn?: number;
}

export interface PowChallenge {
  challengeId: string;
  nonce: string;
  difficulty: number;
  expiresAt: number;
}

export interface TokenSecuritySignal {
  key: string;
  label: string;
  status: 'pass' | 'warn' | 'risk' | 'info';
  value: string;
  detail: string;
  source: string;
}

export interface TokenSecurityReport {
  available: boolean;
  provider: string;
  summary: 'low-risk' | 'caution' | 'high-risk' | 'unknown';
  headline: string;
  signals: TokenSecuritySignal[];
  checkedAt: string;
}

export interface BlockchainInfo {
  chainId: ChainId;
  chain: ChainFamily;
  contractAddress: string;
  network: string;
  entityType: 'Smart Contract' | 'Wallet / EOA' | 'SPL Token Mint' | 'Account';
  name: string;
  symbol?: string;
  totalSupply?: string;
  decimals?: number;
  nativeBalance?: string;
  bytecodeSize?: number;
  isVerifiedSource?: boolean;
  deployerAddress?: string;
  source: 'live-rpc' | 'cache' | 'fallback';
  gateway?: string;
  security?: TokenSecurityReport;
  additionalInfo?: Record<string, string | number | boolean>;
  lastUpdated: string;
}

export interface WalletLookupResult {
  chainId: ChainId;
  chain: ChainFamily;
  address: string;
  network: string;
  nativeSymbol: string;
  nativeBalance: string;
  tokenAddress?: string;
  tokenSymbol?: string;
  tokenBalance?: string;
  source: 'live-rpc' | 'cache' | 'fallback';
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
  technical?: string;
}

export interface ThreatIntelCheck {
  provider: string;
  status: 'clean' | 'flagged' | 'unavailable' | 'not-configured';
  detail: string;
}

export interface TlsCertificateInfo {
  valid: boolean;
  issuer?: string;
  subject?: string;
  validFrom?: string;
  validTo?: string;
  daysRemaining?: number;
  protocol?: string;
  error?: string;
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
  tls?: TlsCertificateInfo;
  threatIntel: ThreatIntelCheck[];
  redirects: RedirectHop[];
  securityHeaders: SecurityHeaderCheck[];
  findings: RiskFinding[];
  data?: unknown;
  error?: string;
  explanation: string;
}

export interface WatchlistAlertRule {
  enabled: boolean;
  condition: 'any-change' | 'below' | 'above';
  threshold?: string;
  lastCheckedBalance?: string;
  lastCheckedAt?: string;
  triggered?: boolean;
}

export interface WatchlistItem {
  id: string;
  label: string;
  chainId: ChainId;
  chain: ChainFamily;
  address: string;
  kind: 'contract' | 'wallet';
  symbol?: string;
  note?: string;
  tags?: string[];
  alert?: WatchlistAlertRule;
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

export interface SharedInspectionReport {
  id: string;
  createdAt: string;
  expiresAt: string;
  redacted: boolean;
  host: string;
  targetUrl: string;
  riskLevel: 'low' | 'caution' | 'blocked';
  status: number;
  explanation: string;
  findings: RiskFinding[];
  threatIntel: ThreatIntelCheck[];
  tls?: TlsCertificateInfo;
}

export interface ChainMeta {
  id: ChainId;
  family: ChainFamily;
  label: string;
  nativeSymbol: string;
  explorerUrl: string;
  goPlusChainId?: string;
}

export const SUPPORTED_CHAINS: ChainMeta[] = [
  { id: 'ethereum', family: 'EVM', label: 'Ethereum', nativeSymbol: 'ETH', explorerUrl: 'https://etherscan.io/address/', goPlusChainId: '1' },
  { id: 'base', family: 'EVM', label: 'Base', nativeSymbol: 'ETH', explorerUrl: 'https://basescan.org/address/', goPlusChainId: '8453' },
  { id: 'arbitrum', family: 'EVM', label: 'Arbitrum', nativeSymbol: 'ETH', explorerUrl: 'https://arbiscan.io/address/', goPlusChainId: '42161' },
  { id: 'polygon', family: 'EVM', label: 'Polygon', nativeSymbol: 'POL', explorerUrl: 'https://polygonscan.com/address/', goPlusChainId: '137' },
  { id: 'solana', family: 'Solana', label: 'Solana', nativeSymbol: 'SOL', explorerUrl: 'https://solscan.io/account/' },
];

export function getChainMeta(id: ChainId): ChainMeta {
  return SUPPORTED_CHAINS.find((c) => c.id === id) || SUPPORTED_CHAINS[0];
}
