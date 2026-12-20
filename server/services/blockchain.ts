import https from 'node:https';
import { config } from '../config.ts';
import {
  getChainMeta,
  type BlockchainInfo,
  type ChainId,
  type TokenSecurityReport,
  type TokenSecuritySignal,
  type WalletLookupResult,
} from '../../shared/types.ts';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const rpcHealth = new Map<string, { ok: boolean; lastChecked: number; latencyMs: number }>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (cache.size > 1000) {
    const now = Date.now();
    for (const [k, v] of cache.entries()) {
      if (v.expiresAt <= now) cache.delete(k);
    }
  }
}

function getRpcUrls(chainId: ChainId): string[] {
  switch (chainId) {
    case 'ethereum':
      return [
        config.ALCHEMY_ETH_RPC_URL,
        'https://ethereum-rpc.publicnode.com',
        'https://eth.llamarpc.com',
        'https://cloudflare-eth.com/v1/mainnet',
      ].filter(Boolean);
    case 'base':
      return [
        config.ALCHEMY_BASE_RPC_URL,
        'https://mainnet.base.org',
        'https://base-rpc.publicnode.com',
      ].filter(Boolean);
    case 'arbitrum':
      return [
        config.ALCHEMY_ARB_RPC_URL,
        'https://arb1.arbitrum.io/rpc',
        'https://arbitrum-one-rpc.publicnode.com',
      ].filter(Boolean);
    case 'polygon':
      return [
        config.ALCHEMY_POLYGON_RPC_URL,
        'https://polygon-bor-rpc.publicnode.com',
        'https://polygon-rpc.com',
      ].filter(Boolean);
    case 'solana':
      return [
        config.HELIUS_SOLANA_RPC_URL,
        'https://api.mainnet-beta.solana.com',
        'https://solana-rpc.publicnode.com',
      ].filter(Boolean);
  }
}

const KNOWN_CONTRACTS: Record<string, { name: string; symbol: string; decimals: number; note: string }> = {
  '0xdac17f958d2ee523a2206206994597c13d831ec7': { name: 'Tether USD', symbol: 'USDT', decimals: 6, note: 'ERC-20 Stablecoin · Tether' },
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': { name: 'USD Coin', symbol: 'USDC', decimals: 6, note: 'ERC-20 Stablecoin · Circle' },
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': { name: 'USD Coin', symbol: 'USDC', decimals: 6, note: 'Native USDC on Base' },
  '0xaf88d065e77c8cc2239327c5edb3a432268e5831': { name: 'USD Coin', symbol: 'USDC', decimals: 6, note: 'Native USDC on Arbitrum' },
  '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': { name: 'USD Coin', symbol: 'USDC', decimals: 6, note: 'Native USDC on Polygon' },
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': { name: 'Wrapped Ether', symbol: 'WETH', decimals: 18, note: 'Wrapped native ETH' },
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': { name: 'USD Coin', symbol: 'USDC', decimals: 6, note: 'SPL Stablecoin · Circle' },
  'So11111111111111111111111111111111111111112': { name: 'Wrapped SOL', symbol: 'WSOL', decimals: 9, note: 'Wrapped native Solana' },
};

export function isValidEvmAddress(addr: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

export function isValidSolanaAddress(addr: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
}

function httpJson(urlStr: string, payload?: unknown, timeoutMs = 4500): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyStr = payload !== undefined ? JSON.stringify(payload) : undefined;
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: bodyStr ? 'POST' : 'GET',
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'TrustAnchor-ChainCheck/1.0',
          ...(bodyStr
            ? {
                'Content-Type': 'application/json',
                'Content-Length': String(Buffer.byteLength(bodyStr)),
              }
            : {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
          if (data.length > 512_000) req.destroy();
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data) as Record<string, unknown>);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

async function callRpc(chainId: ChainId, method: string, params: unknown[]): Promise<{ result: unknown; gateway: string }> {
  const endpoints = getRpcUrls(chainId);
  let lastErr: unknown;
  for (const endpoint of endpoints) {
    const host = new URL(endpoint).hostname;
    const start = Date.now();
    try {
      const resp = await httpJson(endpoint, { jsonrpc: '2.0', id: 1, method, params });
      if (resp && !resp.error && resp.result !== undefined) {
        rpcHealth.set(`${chainId}:${host}`, { ok: true, lastChecked: Date.now(), latencyMs: Date.now() - start });
        return { result: resp.result, gateway: host };
      }
      lastErr = resp?.error || 'empty';
      rpcHealth.set(`${chainId}:${host}`, { ok: false, lastChecked: Date.now(), latencyMs: Date.now() - start });
    } catch (err) {
      lastErr = err;
      rpcHealth.set(`${chainId}:${host}`, { ok: false, lastChecked: Date.now(), latencyMs: Date.now() - start });
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All RPC gateways unavailable');
}

export function getRpcHealthSummary() {
  return {
    cacheEntries: cache.size,
    gateways: Array.from(rpcHealth.entries()).map(([key, stats]) => ({ gateway: key, ...stats })),
  };
}

function decodeAbiString(hex: string): string {
  if (!hex || hex === '0x') return '';
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length === 64) {
    return Buffer.from(clean, 'hex').toString('utf8').replace(/\0/g, '').trim();
  }
  if (clean.length >= 128) {
    const len = parseInt(clean.slice(64, 128), 16);
    if (!Number.isFinite(len) || len <= 0 || len > 256) return '';
    return Buffer.from(clean.slice(128, 128 + len * 2), 'hex').toString('utf8').replace(/\0/g, '').trim();
  }
  return '';
}

function formatBigIntUnits(raw: bigint, decimals: number, maxFraction = 6): string {
  if (decimals <= 0) return raw.toString();
  const base = BigInt(10) ** BigInt(decimals);
  const whole = raw / base;
  const fraction = raw % base;
  if (fraction === 0n) return whole.toString();
  const fracStr = fraction.toString().padStart(decimals, '0').slice(0, maxFraction).replace(/0+$/, '');
  return fracStr ? `${whole.toString()}.${fracStr}` : whole.toString();
}

async function fetchGoPlusTokenSecurity(chainId: ChainId, address: string): Promise<TokenSecurityReport> {
  const meta = getChainMeta(chainId);
  const checkedAt = new Date().toISOString();
  if (!meta.goPlusChainId) {
    return {
      available: false,
      provider: 'GoPlus Token Security',
      summary: 'unknown',
      headline: 'Chain not supported by GoPlus EVM scanner.',
      signals: [],
      checkedAt,
    };
  }

  try {
    const url = `https://api.gopluslabs.io/api/v1/token_security/${meta.goPlusChainId}?contract_addresses=${encodeURIComponent(address)}`;
    const resp = await httpJson(url, undefined, 4500);
    const resultMap = (resp.result || {}) as Record<string, Record<string, unknown>>;
    const tokenData = resultMap[address.toLowerCase()];
    if (!tokenData) {
      return {
        available: false,
        provider: 'GoPlus Token Security',
        summary: 'unknown',
        headline: 'No indexed token security report found for this contract.',
        signals: [],
        checkedAt,
      };
    }

    const signals: TokenSecuritySignal[] = [];
    const pushFlag = (key: string, label: string, rawVal: unknown, badWhen: string, passText: string, badText: string, severity: 'warn' | 'risk' = 'risk') => {
      if (rawVal === undefined || rawVal === '') return;
      const isBad = String(rawVal) === badWhen;
      signals.push({
        key,
        label,
        status: isBad ? severity : 'pass',
        value: isBad ? badText : passText,
        detail: isBad ? `${label} flag is active on this contract.` : `No ${label.toLowerCase()} risk detected.`,
        source: 'GoPlus',
      });
    };

    pushFlag('is_honeypot', 'Honeypot', tokenData.is_honeypot, '1', 'No', 'Detected', 'risk');
    pushFlag('is_open_source', 'Verified source code', tokenData.is_open_source, '0', 'Verified', 'Unverified', 'warn');
    pushFlag('is_mintable', 'Mintable supply', tokenData.is_mintable, '1', 'No', 'Yes', 'warn');
    pushFlag('is_proxy', 'Upgradeable proxy', tokenData.is_proxy, '1', 'No', 'Yes', 'warn');
    pushFlag('hidden_owner', 'Hidden owner', tokenData.hidden_owner, '1', 'None', 'Detected', 'risk');
    pushFlag('owner_change_balance', 'Owner can edit balances', tokenData.owner_change_balance, '1', 'No', 'Yes', 'risk');

    if (tokenData.buy_tax !== undefined && tokenData.buy_tax !== '') {
      const pct = Number(tokenData.buy_tax) * 100;
      signals.push({
        key: 'buy_tax',
        label: 'Buy tax',
        status: pct > 10 ? 'risk' : pct > 3 ? 'warn' : 'pass',
        value: `${pct.toFixed(1)}%`,
        detail: pct > 10 ? 'Very high buy fee reduces received amount.' : 'Standard transfer fee level.',
        source: 'GoPlus',
      });
    }
    if (tokenData.sell_tax !== undefined && tokenData.sell_tax !== '') {
      const pct = Number(tokenData.sell_tax) * 100;
      signals.push({
        key: 'sell_tax',
        label: 'Sell tax',
        status: pct > 10 ? 'risk' : pct > 3 ? 'warn' : 'pass',
        value: `${pct.toFixed(1)}%`,
        detail: pct > 10 ? 'Very high sell fee may trap funds.' : 'Standard transfer fee level.',
        source: 'GoPlus',
      });
    }

    const holders = Array.isArray(tokenData.holders) ? (tokenData.holders as Array<{ percent?: string }>) : [];
    if (holders.length > 0) {
      const top10Pct = holders.slice(0, 10).reduce((sum, h) => sum + Number(h.percent || 0) * 100, 0);
      signals.push({
        key: 'holder_concentration',
        label: 'Top 10 holder share',
        status: top10Pct > 80 ? 'warn' : 'info',
        value: `${top10Pct.toFixed(1)}%`,
        detail: top10Pct > 80 ? 'Supply is heavily concentrated in a few addresses.' : 'Distribution across leading holders.',
        source: 'GoPlus',
      });
    }

    const hasRisk = signals.some((s) => s.status === 'risk');
    const hasWarn = signals.some((s) => s.status === 'warn');
    const summary: TokenSecurityReport['summary'] = hasRisk ? 'high-risk' : hasWarn ? 'caution' : 'low-risk';

    return {
      available: true,
      provider: 'GoPlus Token Security',
      summary,
      headline: hasRisk
        ? 'High-risk contract privileges or honeypot signals detected.'
        : hasWarn
        ? 'Some caution flags were reported — review each signal carefully.'
        : 'No major automated contract risks reported by GoPlus.',
      signals,
      checkedAt,
    };
  } catch {
    return {
      available: false,
      provider: 'GoPlus Token Security',
      summary: 'unknown',
      headline: 'Token security scanner timed out or is temporarily unavailable.',
      signals: [],
      checkedAt,
    };
  }
}

async function fetchRugCheckSolana(mintAddress: string): Promise<TokenSecurityReport> {
  const checkedAt = new Date().toISOString();
  try {
    const resp = await httpJson(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mintAddress)}/report/summary`, undefined, 4500);
    const score = typeof resp.score === 'number' ? resp.score : undefined;
    const risks = Array.isArray(resp.risks) ? (resp.risks as Array<{ name?: string; description?: string; level?: string }>) : [];
    const signals: TokenSecuritySignal[] = risks.slice(0, 8).map((r, idx) => ({
      key: `rug-${idx}`,
      label: String(r.name || 'Risk signal'),
      status: r.level === 'danger' ? 'risk' : r.level === 'warn' ? 'warn' : 'info',
      value: String(r.level || 'info').toUpperCase(),
      detail: String(r.description || 'Reported by RugCheck.'),
      source: 'RugCheck',
    }));

    if (signals.length === 0) {
      signals.push({
        key: 'rug-clean',
        label: 'Automated risk checks',
        status: 'pass',
        value: 'Clear',
        detail: 'RugCheck did not list active danger flags on this mint.',
        source: 'RugCheck',
      });
    }

    const hasRisk = signals.some((s) => s.status === 'risk') || (score !== undefined && score >= 5000);
    const hasWarn = signals.some((s) => s.status === 'warn') || (score !== undefined && score >= 1000);
    const summary: TokenSecurityReport['summary'] = hasRisk ? 'high-risk' : hasWarn ? 'caution' : 'low-risk';

    return {
      available: true,
      provider: 'RugCheck (Solana)',
      summary,
      headline: hasRisk
        ? 'RugCheck flagged major Solana token risks.'
        : hasWarn
        ? 'RugCheck reported moderate caution signals.'
        : 'RugCheck shows low automated risk on this SPL mint.',
      signals,
      checkedAt,
    };
  } catch {
    return {
      available: false,
      provider: 'RugCheck (Solana)',
      summary: 'unknown',
      headline: 'RugCheck summary is temporarily unavailable.',
      signals: [],
      checkedAt,
    };
  }
}

export async function lookupBlockchainInfo(chainId: ChainId, address: string): Promise<BlockchainInfo> {
  const addrStr = address.trim();
  const cacheKey = `info:${chainId}:${addrStr.toLowerCase()}`;
  const cached = getCached<BlockchainInfo>(cacheKey);
  if (cached) {
    return { ...cached, source: 'cache' };
  }

  const meta = getChainMeta(chainId);

  if (meta.family === 'EVM') {
    if (!isValidEvmAddress(addrStr)) {
      throw new Error('INVALID_ADDRESS:Expected 0x followed by 40 hex characters.');
    }
    const known = KNOWN_CONTRACTS[addrStr.toLowerCase()];

    try {
      const [codeResp, balResp] = await Promise.all([
        callRpc(chainId, 'eth_getCode', [addrStr, 'latest']),
        callRpc(chainId, 'eth_getBalance', [addrStr, 'latest']),
      ]);

      const bytecode = typeof codeResp.result === 'string' ? codeResp.result : '0x';
      const isContract = bytecode.length > 2;
      const bytecodeSize = isContract ? Math.floor((bytecode.length - 2) / 2) : 0;
      const nativeBal = formatBigIntUnits(BigInt(String(balResp.result || '0x0')), 18, 6);

      if (!isContract) {
        const result: BlockchainInfo = {
          chainId,
          chain: 'EVM',
          contractAddress: addrStr,
          network: meta.label,
          entityType: 'Wallet / EOA',
          name: 'Externally Owned Wallet',
          symbol: meta.nativeSymbol,
          nativeBalance: `${nativeBal} ${meta.nativeSymbol}`,
          decimals: 18,
          bytecodeSize: 0,
          source: 'live-rpc',
          gateway: codeResp.gateway,
          lastUpdated: new Date().toISOString(),
          additionalInfo: { contractCheck: 'Standard wallet address (no bytecode)' },
        };
        setCached(cacheKey, result, 30_000);
        return result;
      }

      const [supplyRes, decRes, symRes, nameRes, security] = await Promise.all([
        callRpc(chainId, 'eth_call', [{ to: addrStr, data: '0x18160ddd' }, 'latest']).catch(() => null),
        callRpc(chainId, 'eth_call', [{ to: addrStr, data: '0x313ce567' }, 'latest']).catch(() => null),
        callRpc(chainId, 'eth_call', [{ to: addrStr, data: '0x95d89b41' }, 'latest']).catch(() => null),
        callRpc(chainId, 'eth_call', [{ to: addrStr, data: '0x06fdde03' }, 'latest']).catch(() => null),
        fetchGoPlusTokenSecurity(chainId, addrStr),
      ]);

      const rawDec = decRes && decRes.result !== '0x' ? parseInt(String(decRes.result), 16) : known?.decimals ?? 18;
      const decimals = Number.isFinite(rawDec) && rawDec >= 0 && rawDec <= 36 ? rawDec : 18;
      const parsedName = nameRes ? decodeAbiString(String(nameRes.result || '')) : '';
      const parsedSymbol = symRes ? decodeAbiString(String(symRes.result || '')) : '';
      const rawSupplyHex = supplyRes && supplyRes.result !== '0x' ? String(supplyRes.result) : '';
      const totalSupply = rawSupplyHex ? formatBigIntUnits(BigInt(rawSupplyHex), decimals, 2) : undefined;
      const isVerifiedSource = security.signals.find((s) => s.key === 'is_open_source')?.status === 'pass';

      const result: BlockchainInfo = {
        chainId,
        chain: 'EVM',
        contractAddress: addrStr,
        network: meta.label,
        entityType: 'Smart Contract',
        name: parsedName || known?.name || 'Smart Contract',
        symbol: parsedSymbol || known?.symbol || undefined,
        totalSupply,
        decimals: rawSupplyHex ? decimals : undefined,
        nativeBalance: `${nativeBal} ${meta.nativeSymbol}`,
        bytecodeSize,
        isVerifiedSource,
        source: 'live-rpc',
        gateway: codeResp.gateway,
        security,
        lastUpdated: new Date().toISOString(),
        additionalInfo: {
          bytecodeBytes: bytecodeSize,
          standard: rawSupplyHex ? 'ERC-20 compatible' : 'Custom contract',
          ...(known?.note ? { reference: known.note } : {}),
        },
      };
      setCached(cacheKey, result, 45_000);
      return result;
    } catch {
      if (known) {
        return {
          chainId,
          chain: 'EVM',
          contractAddress: addrStr,
          network: meta.label,
          entityType: 'Smart Contract',
          name: known.name,
          symbol: known.symbol,
          decimals: known.decimals,
          source: 'fallback',
          lastUpdated: new Date().toISOString(),
          additionalInfo: { note: 'Public RPC gateways unreachable; showing verified reference metadata.' },
        };
      }
      throw new Error('RPC_UNAVAILABLE');
    }
  }

  // Solana
  if (!isValidSolanaAddress(addrStr)) {
    throw new Error('INVALID_ADDRESS:Expected a 32–44 character Base58 Solana address.');
  }
  const known = KNOWN_CONTRACTS[addrStr];

  try {
    const accountResp = await callRpc('solana', 'getAccountInfo', [addrStr, { encoding: 'jsonParsed' }]);
    const accountVal = (accountResp.result as { value?: Record<string, unknown>; context?: { slot?: number } })?.value;
    const dataObj = accountVal?.data as { parsed?: { type?: string; info?: Record<string, unknown> } } | undefined;
    const isMint = dataObj?.parsed?.type === 'mint';

    if (isMint) {
      const mintInfo = dataObj.parsed?.info || {};
      const decimals = Number(mintInfo.decimals ?? known?.decimals ?? 0);
      const supplyRaw = mintInfo.supply ? BigInt(String(mintInfo.supply)) : 0n;
      const rugCheck = await fetchRugCheckSolana(addrStr);
      const mintActive = Boolean(mintInfo.mintAuthority);
      const freezeActive = Boolean(mintInfo.freezeAuthority);

      // Merge direct on-chain mint/freeze signals cleanly at top
      const combinedSignals: TokenSecuritySignal[] = [
        {
          key: 'sol-mint-auth',
          label: 'Mint authority',
          status: mintActive ? 'warn' : 'pass',
          value: mintActive ? 'Active' : 'Revoked',
          detail: mintActive ? 'Authority can still create additional tokens.' : 'Supply is permanently capped on-chain.',
          source: 'On-chain RPC',
        },
        {
          key: 'sol-freeze-auth',
          label: 'Freeze authority',
          status: freezeActive ? 'warn' : 'pass',
          value: freezeActive ? 'Active' : 'Revoked',
          detail: freezeActive ? 'Authority can freeze token holder accounts.' : 'Accounts cannot be frozen by issuer.',
          source: 'On-chain RPC',
        },
        ...rugCheck.signals,
      ];

      const hasRisk = combinedSignals.some((s) => s.status === 'risk');
      const hasWarn = combinedSignals.some((s) => s.status === 'warn');

      const result: BlockchainInfo = {
        chainId: 'solana',
        chain: 'Solana',
        contractAddress: addrStr,
        network: meta.label,
        entityType: 'SPL Token Mint',
        name: known?.name || 'SPL Token Mint',
        symbol: known?.symbol || 'SPL',
        totalSupply: formatBigIntUnits(supplyRaw, decimals, 2),
        decimals,
        source: 'live-rpc',
        gateway: accountResp.gateway,
        security: {
          available: true,
          provider: 'Solana RPC + RugCheck',
          summary: hasRisk ? 'high-risk' : hasWarn ? 'caution' : 'low-risk',
          headline: hasRisk ? 'High-risk token flags detected.' : hasWarn ? 'Active authority or caution flags present.' : 'Mint and freeze authorities are revoked.',
          signals: combinedSignals,
          checkedAt: new Date().toISOString(),
        },
        lastUpdated: new Date().toISOString(),
        additionalInfo: {
          mintAuthority: mintActive ? 'Active' : 'Revoked',
          freezeAuthority: freezeActive ? 'Active' : 'Revoked',
          ownerProgram: String(accountVal?.owner || 'SPL Token Program'),
        },
      };
      setCached(cacheKey, result, 45_000);
      return result;
    }

    const lamports = BigInt(Number(accountVal?.lamports ?? 0));
    const result: BlockchainInfo = {
      chainId: 'solana',
      chain: 'Solana',
      contractAddress: addrStr,
      network: meta.label,
      entityType: 'Account',
      name: known?.name || 'Solana Wallet / Account',
      symbol: 'SOL',
      nativeBalance: `${formatBigIntUnits(lamports, 9, 6)} SOL`,
      decimals: 9,
      source: 'live-rpc',
      gateway: accountResp.gateway,
      lastUpdated: new Date().toISOString(),
      additionalInfo: {
        ownerProgram: String(accountVal?.owner || 'System Program'),
        executable: Boolean(accountVal?.executable),
      },
    };
    setCached(cacheKey, result, 30_000);
    return result;
  } catch {
    if (known) {
      return {
        chainId: 'solana',
        chain: 'Solana',
        contractAddress: addrStr,
        network: meta.label,
        entityType: 'SPL Token Mint',
        name: known.name,
        symbol: known.symbol,
        decimals: known.decimals,
        source: 'fallback',
        lastUpdated: new Date().toISOString(),
        additionalInfo: { note: 'Solana RPC unreachable; showing verified reference metadata.' },
      };
    }
    throw new Error('RPC_UNAVAILABLE');
  }
}

export async function lookupWalletBalance(
  chainId: ChainId,
  walletAddress: string,
  tokenAddress?: string
): Promise<WalletLookupResult> {
  const meta = getChainMeta(chainId);
  const addr = walletAddress.trim();
  const tok = (tokenAddress || '').trim();

  if (meta.family === 'EVM') {
    if (!isValidEvmAddress(addr)) throw new Error('INVALID_ADDRESS:Invalid EVM wallet address.');
    const balResp = await callRpc(chainId, 'eth_getBalance', [addr, 'latest']);
    const nativeBalance = formatBigIntUnits(BigInt(String(balResp.result || '0x0')), 18, 6);

    let tokenBalance: string | undefined;
    let tokenSymbol: string | undefined;
    if (tok && isValidEvmAddress(tok)) {
      const padded = addr.toLowerCase().slice(2).padStart(64, '0');
      const [tBal, tDec, tSym] = await Promise.allSettled([
        callRpc(chainId, 'eth_call', [{ to: tok, data: `0x70a08231${padded}` }, 'latest']),
        callRpc(chainId, 'eth_call', [{ to: tok, data: '0x313ce567' }, 'latest']),
        callRpc(chainId, 'eth_call', [{ to: tok, data: '0x95d89b41' }, 'latest']),
      ]);
      const dec =
        tDec.status === 'fulfilled' && tDec.value.result !== '0x'
          ? parseInt(String(tDec.value.result), 16)
          : KNOWN_CONTRACTS[tok.toLowerCase()]?.decimals ?? 18;
      const safeDec = Number.isFinite(dec) && dec >= 0 && dec <= 36 ? dec : 18;
      if (tBal.status === 'fulfilled' && tBal.value.result !== '0x') {
        tokenBalance = formatBigIntUnits(BigInt(String(tBal.value.result)), safeDec, 6);
      }
      tokenSymbol =
        (tSym.status === 'fulfilled' ? decodeAbiString(String(tSym.value.result || '')) : '') ||
        KNOWN_CONTRACTS[tok.toLowerCase()]?.symbol ||
        'TOKEN';
    }

    return {
      chainId,
      chain: 'EVM',
      address: addr,
      network: meta.label,
      nativeSymbol: meta.nativeSymbol,
      nativeBalance,
      tokenAddress: tok || undefined,
      tokenSymbol,
      tokenBalance,
      source: 'live-rpc',
      lastUpdated: new Date().toISOString(),
    };
  }

  if (!isValidSolanaAddress(addr)) throw new Error('INVALID_ADDRESS:Invalid Solana wallet address.');
  const balResp = await callRpc('solana', 'getBalance', [addr]);
  const lamports = BigInt(Number((balResp.result as { value?: number })?.value ?? 0));
  let tokenBalance: string | undefined;
  let tokenSymbol: string | undefined;

  if (tok && isValidSolanaAddress(tok)) {
    try {
      const tokenResp = await callRpc('solana', 'getTokenAccountsByOwner', [
        addr,
        { mint: tok },
        { encoding: 'jsonParsed' },
      ]);
      const values = ((tokenResp.result as { value?: Array<{ account?: { data?: { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } } }> })?.value) || [];
      const sum = values.reduce((acc, v) => acc + Number(v?.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0), 0);
      tokenBalance = sum.toLocaleString('en-US', { maximumFractionDigits: 6 });
      tokenSymbol = KNOWN_CONTRACTS[tok]?.symbol || 'SPL';
    } catch {
      // Optional SPL token balance check
    }
  }

  return {
    chainId: 'solana',
    chain: 'Solana',
    address: addr,
    network: meta.label,
    nativeSymbol: 'SOL',
    nativeBalance: formatBigIntUnits(lamports, 9, 6),
    tokenAddress: tok || undefined,
    tokenSymbol,
    tokenBalance,
    source: 'live-rpc',
    lastUpdated: new Date().toISOString(),
  };
}
