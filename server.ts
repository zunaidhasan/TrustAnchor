import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import http from 'http';
import https from 'https';
import { createServer as createViteServer } from 'vite';

const app = express();
const PORT = 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Baseline security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// ==========================================
// 1. PERSISTENT LOCAL STORE (SAFE, HASHED)
// ==========================================

interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

interface WorkspaceRecord {
  watchlist: unknown[];
  linkHistory: unknown[];
  checklist: unknown[];
}

interface StoreData {
  users: StoredUser[];
  sessions: StoredSession[];
  workspaces: Record<string, WorkspaceRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

function loadStore(): StoreData {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        workspaces: parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : {},
      };
    }
  } catch {
    // Fall back to empty store if unreadable
  }
  return { users: [], sessions: [], workspaces: {} };
}

let store: StoreData = loadStore();

function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const now = Date.now();
    store.sessions = store.sessions.filter((s) => s.expiresAt > now);
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpFile, STORE_FILE);
  } catch {
    // Ignore disk write error in read-only environments; keep running in memory
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const list: Record<string, string> = {};
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach((cookie) => {
    const idx = cookie.indexOf('=');
    if (idx === -1) return;
    const key = cookie.slice(0, idx).trim();
    const val = cookie.slice(idx + 1).trim();
    try {
      list[key] = decodeURIComponent(val);
    } catch {
      list[key] = val;
    }
  });
  return list;
}

const SESSION_COOKIE_NAME = 'ta_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isValidOriginForCookie(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return req.headers['x-requested-with'] === 'TrustAnchor';
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    return originHost === host || (forwardedHost.length > 0 && originHost === forwardedHost);
  } catch {
    return false;
  }
}

function getAuthenticatedUser(req: Request): { user: StoredUser | null; usedCookie: boolean } {
  const authHeader = req.headers.authorization;
  let token = '';
  let usedCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      usedCookie = true;
    }
  }

  if (!token || token.length < 32) {
    return { user: null, usedCookie: false };
  }

  const tokenHash = hashToken(token);
  const now = Date.now();
  const session = store.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (!session) {
    return { user: null, usedCookie };
  }

  const user = store.users.find((u) => u.id === session.userId) || null;
  return { user, usedCookie };
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  );
}

function toPublicUser(user: StoredUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
  };
}

// Lightweight per-IP sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please wait a moment and try again.',
      });
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    if (rateBuckets.size > 2000) {
      for (const [k, times] of rateBuckets.entries()) {
        if (times.every((t) => now - t >= windowMs)) rateBuckets.delete(k);
      }
    }
    next();
  };
}

const authLimiter = createRateLimiter(20, 60_000);
const scanLimiter = createRateLimiter(30, 60_000);
const chainLimiter = createRateLimiter(60, 60_000);

// ==========================================
// 2. AUTHENTICATION & WORKSPACE SYNC ROUTES
// ==========================================

app.get('/api/auth/me', (req, res) => {
  const { user } = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Not signed in.' });
  }
  return res.json({ success: true, user: toPublicUser(user) });
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(rawEmail) || rawEmail.length > 160) {
    return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
  }
  if (rawName.length < 2 || rawName.length > 80) {
    return res.status(400).json({ success: false, message: 'Name must be between 2 and 80 characters.' });
  }
  if (rawPassword.length < 8 || rawPassword.length > 128) {
    return res.status(400).json({ success: false, message: 'Password must be at least 8 characters.' });
  }

  if (store.users.some((u) => u.email === rawEmail)) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const newUser: StoredUser = {
    id: crypto.randomUUID(),
    email: rawEmail,
    name: rawName,
    salt,
    passwordHash: hashPassword(rawPassword, salt),
    createdAt: new Date().toISOString(),
  };

  const sessionToken = crypto.randomBytes(32).toString('hex');
  store.users.push(newUser);
  store.sessions.push({
    tokenHash: hashToken(sessionToken),
    userId: newUser.id,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  store.workspaces[newUser.id] = { watchlist: [], linkHistory: [], checklist: [] };
  saveStore();

  setSessionCookie(res, sessionToken);
  return res.status(201).json({
    success: true,
    message: 'Account created and signed in.',
    user: toPublicUser(newUser),
    token: sessionToken,
  });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!rawEmail || !rawPassword) {
    return res.status(400).json({ success: false, message: 'Email and password are required.' });
  }

  const user = store.users.find((u) => u.email === rawEmail);
  if (!user || !verifyPassword(rawPassword, user.salt, user.passwordHash)) {
    return res.status(401).json({ success: false, message: 'Invalid email or password.' });
  }

  const sessionToken = crypto.randomBytes(32).toString('hex');
  store.sessions.push({
    tokenHash: hashToken(sessionToken),
    userId: user.id,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  saveStore();

  setSessionCookie(res, sessionToken);
  return res.json({
    success: true,
    message: 'Signed in successfully.',
    user: toPublicUser(user),
    token: sessionToken,
  });
});

app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies[SESSION_COOKIE_NAME] || '';
  }

  if (token) {
    const tokenHash = hashToken(token);
    store.sessions = store.sessions.filter((s) => s.tokenHash !== tokenHash);
    saveStore();
  }

  clearSessionCookie(res);
  return res.json({ success: true, message: 'Signed out.' });
});

app.get('/api/workspace', (req, res) => {
  const { user } = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Sign in required to load synced workspace.' });
  }
  const workspace = store.workspaces[user.id] || { watchlist: [], linkHistory: [], checklist: [] };
  return res.json({ success: true, workspace });
});

app.put('/api/workspace', (req, res) => {
  const { user, usedCookie } = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Sign in required to save synced workspace.' });
  }
  if (usedCookie && !isValidOriginForCookie(req)) {
    return res.status(403).json({ success: false, message: 'Request origin could not be verified.' });
  }

  const body = req.body || {};
  const existing = store.workspaces[user.id] || { watchlist: [], linkHistory: [], checklist: [] };

  const nextWorkspace: WorkspaceRecord = {
    watchlist: Array.isArray(body.watchlist) ? body.watchlist.slice(0, 100) : existing.watchlist,
    linkHistory: Array.isArray(body.linkHistory) ? body.linkHistory.slice(0, 100) : existing.linkHistory,
    checklist: Array.isArray(body.checklist) ? body.checklist.slice(0, 50) : existing.checklist,
  };

  store.workspaces[user.id] = nextWorkspace;
  saveStore();
  return res.json({ success: true, workspace: nextWorkspace });
});

// ==========================================
// 3. BLOCKCHAIN CONTRACT & WALLET RPC ROUTES
// ==========================================

const EVM_RPCS = [
  'https://ethereum-rpc.publicnode.com',
  'https://eth.llamarpc.com',
  'https://cloudflare-eth.com/v1/mainnet',
];

const SOLANA_RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
];

const KNOWN_CONTRACTS: Record<string, { name: string; symbol: string; decimals: number; chain: 'EVM' | 'Solana'; totalSupply?: string; note?: string }> = {
  '0xdac17f958d2ee523a2206206994597c13d831ec7': { name: 'Tether USD', symbol: 'USDT', decimals: 6, chain: 'EVM', note: 'ERC-20 Stablecoin · Tether' },
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': { name: 'USD Coin', symbol: 'USDC', decimals: 6, chain: 'EVM', note: 'ERC-20 Stablecoin · Circle' },
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': { name: 'Wrapped Ether', symbol: 'WETH', decimals: 18, chain: 'EVM', note: 'Wrapped native ETH' },
  '0x6b175474e89094c44da98b954eedeac495271d0f': { name: 'Dai Stablecoin', symbol: 'DAI', decimals: 18, chain: 'EVM', note: 'Decentralized stablecoin · MakerDAO' },
  '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': { name: 'Wrapped BTC', symbol: 'WBTC', decimals: 8, chain: 'EVM', note: 'ERC-20 Wrapped Bitcoin' },
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': { name: 'USD Coin', symbol: 'USDC', decimals: 6, chain: 'Solana', note: 'SPL Stablecoin · Circle' },
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': { name: 'Tether USD', symbol: 'USDT', decimals: 6, chain: 'Solana', note: 'SPL Stablecoin · Tether' },
  'So11111111111111111111111111111111111111112': { name: 'Wrapped SOL', symbol: 'WSOL', decimals: 9, chain: 'Solana', note: 'Wrapped native Solana' },
};

function isValidEvmAddress(addr: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

function isValidSolanaAddress(addr: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
}

function postJson(urlStr: string, payload: unknown, timeoutMs = 4500): Promise<any> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyStr = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
          if (data.length > 512_000) {
            req.destroy();
            reject(new Error('RPC response too large'));
          }
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('RPC timeout'));
    });
    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

async function callEvmRpc(method: string, params: unknown[]): Promise<{ result: any; gateway: string }> {
  let lastErr: unknown;
  for (const endpoint of EVM_RPCS) {
    try {
      const resp = await postJson(endpoint, { jsonrpc: '2.0', id: 1, method, params });
      if (resp && !resp.error && resp.result !== undefined) {
        return { result: resp.result, gateway: new URL(endpoint).hostname };
      }
      lastErr = resp?.error?.message || 'Empty RPC response';
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'EVM RPC unavailable'));
}

async function callSolanaRpc(method: string, params: unknown[]): Promise<{ result: any; gateway: string }> {
  let lastErr: unknown;
  for (const endpoint of SOLANA_RPCS) {
    try {
      const resp = await postJson(endpoint, { jsonrpc: '2.0', id: 1, method, params });
      if (resp && !resp.error && resp.result !== undefined) {
        return { result: resp.result, gateway: new URL(endpoint).hostname };
      }
      lastErr = resp?.error?.message || 'Empty RPC response';
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'Solana RPC unavailable'));
}

function decodeAbiString(hex: string): string {
  if (!hex || hex === '0x') return '';
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length === 64) {
    // bytes32 string (e.g., MKR/DAI old-style ERC20)
    const buf = Buffer.from(clean, 'hex');
    return buf.toString('utf8').replace(/\0/g, '').trim();
  }
  if (clean.length >= 128) {
    const lengthHex = clean.slice(64, 128);
    const len = parseInt(lengthHex, 16);
    if (!Number.isFinite(len) || len <= 0 || len > 256) return '';
    const strHex = clean.slice(128, 128 + len * 2);
    return Buffer.from(strHex, 'hex').toString('utf8').replace(/\0/g, '').trim();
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

app.get('/api/blockchain/info', chainLimiter, async (req, res) => {
  const chain = req.query.chain === 'Solana' ? 'Solana' : req.query.chain === 'EVM' ? 'EVM' : '';
  const addrStr = typeof req.query.address === 'string' ? req.query.address.trim() : '';

  if (!chain || !addrStr) {
    return res.status(400).json({ success: false, message: 'Chain type and address are required.' });
  }

  if (chain === 'EVM') {
    if (!isValidEvmAddress(addrStr)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Ethereum address. Expected 0x followed by 40 hex characters.',
      });
    }
    const lowerAddr = addrStr.toLowerCase();
    const known = KNOWN_CONTRACTS[lowerAddr];

    try {
      const [codeResp, balResp] = await Promise.all([
        callEvmRpc('eth_getCode', [addrStr, 'latest']),
        callEvmRpc('eth_getBalance', [addrStr, 'latest']),
      ]);

      const bytecode: string = typeof codeResp.result === 'string' ? codeResp.result : '0x';
      const isContract = bytecode.length > 2;
      const bytecodeSize = isContract ? Math.floor((bytecode.length - 2) / 2) : 0;
      const ethBalance = formatBigIntUnits(BigInt(balResp.result || '0x0'), 18, 6);

      if (!isContract) {
        return res.json({
          success: true,
          data: {
            chain: 'EVM',
            contractAddress: addrStr,
            network: 'Ethereum Mainnet',
            entityType: 'Wallet / EOA',
            name: 'Externally Owned Wallet',
            symbol: 'ETH',
            nativeBalance: `${ethBalance} ETH`,
            decimals: 18,
            bytecodeSize: 0,
            source: 'live-rpc',
            gateway: codeResp.gateway,
            lastUpdated: new Date().toISOString(),
            additionalInfo: {
              contractCheck: 'No deployed bytecode (standard wallet address)',
              ethBalance,
            },
          },
        });
      }

      // Query ERC-20 metadata safely in parallel
      const [supplyRes, decimalsRes, symbolRes, nameRes] = await Promise.allSettled([
        callEvmRpc('eth_call', [{ to: addrStr, data: '0x18160ddd' }, 'latest']),
        callEvmRpc('eth_call', [{ to: addrStr, data: '0x313ce567' }, 'latest']),
        callEvmRpc('eth_call', [{ to: addrStr, data: '0x95d89b41' }, 'latest']),
        callEvmRpc('eth_call', [{ to: addrStr, data: '0x06fdde03' }, 'latest']),
      ]);

      const rawDecimals =
        decimalsRes.status === 'fulfilled' && decimalsRes.value.result && decimalsRes.value.result !== '0x'
          ? parseInt(decimalsRes.value.result, 16)
          : known?.decimals ?? 18;
      const decimals = Number.isFinite(rawDecimals) && rawDecimals >= 0 && rawDecimals <= 36 ? rawDecimals : 18;

      const parsedName =
        nameRes.status === 'fulfilled' ? decodeAbiString(nameRes.value.result) : '';
      const parsedSymbol =
        symbolRes.status === 'fulfilled' ? decodeAbiString(symbolRes.value.result) : '';

      const rawSupplyHex =
        supplyRes.status === 'fulfilled' && typeof supplyRes.value.result === 'string' && supplyRes.value.result !== '0x'
          ? supplyRes.value.result
          : '';
      const totalSupply = rawSupplyHex ? formatBigIntUnits(BigInt(rawSupplyHex), decimals, 2) : undefined;

      return res.json({
        success: true,
        data: {
          chain: 'EVM',
          contractAddress: addrStr,
          network: 'Ethereum Mainnet',
          entityType: 'Smart Contract',
          name: parsedName || known?.name || 'Smart Contract',
          symbol: parsedSymbol || known?.symbol || undefined,
          totalSupply,
          decimals: rawSupplyHex ? decimals : undefined,
          nativeBalance: `${ethBalance} ETH`,
          bytecodeSize,
          source: 'live-rpc',
          gateway: codeResp.gateway,
          lastUpdated: new Date().toISOString(),
          additionalInfo: {
            contractCheck: 'Verified bytecode present on-chain',
            bytecodeBytes: bytecodeSize,
            standard: rawSupplyHex ? 'ERC-20 compatible' : 'Custom contract',
            ...(known?.note ? { reference: known.note } : {}),
          },
        },
      });
    } catch {
      if (known) {
        return res.json({
          success: true,
          data: {
            chain: 'EVM',
            contractAddress: addrStr,
            network: 'Ethereum Mainnet',
            entityType: 'Smart Contract',
            name: known.name,
            symbol: known.symbol,
            decimals: known.decimals,
            source: 'fallback',
            lastUpdated: new Date().toISOString(),
            additionalInfo: {
              note: 'Public RPC gateway unreachable; showing verified reference metadata.',
              reference: known.note || 'ERC-20 reference',
            },
          },
        });
      }
      return res.status(502).json({
        success: false,
        message: 'Could not reach public Ethereum RPC gateways right now. Please retry shortly.',
      });
    }
  }

  // Solana
  if (!isValidSolanaAddress(addrStr)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid Solana address. Expected a 32–44 character Base58 string.',
    });
  }

  const known = KNOWN_CONTRACTS[addrStr];
  try {
    const accountResp = await callSolanaRpc('getAccountInfo', [addrStr, { encoding: 'jsonParsed' }]);
    const accountVal = accountResp.result?.value;
    const isMint = accountVal?.data?.parsed?.type === 'mint';

    if (isMint) {
      const mintInfo = accountVal.data.parsed.info;
      const decimals = Number(mintInfo.decimals ?? known?.decimals ?? 0);
      const supplyRaw = mintInfo.supply ? BigInt(mintInfo.supply) : 0n;
      return res.json({
        success: true,
        data: {
          chain: 'Solana',
          contractAddress: addrStr,
          network: 'Solana Mainnet',
          entityType: 'SPL Token Mint',
          name: known?.name || 'SPL Token Mint',
          symbol: known?.symbol || 'SPL',
          totalSupply: formatBigIntUnits(supplyRaw, decimals, 2),
          decimals,
          source: 'live-rpc',
          gateway: accountResp.gateway,
          lastUpdated: new Date().toISOString(),
          additionalInfo: {
            mintAuthority: mintInfo.mintAuthority ? 'Active (can mint more)' : 'Revoked (fixed cap)',
            freezeAuthority: mintInfo.freezeAuthority ? 'Active (can freeze accounts)' : 'Revoked',
            program: accountVal.owner || 'SPL Token Program',
            slot: accountResp.result?.context?.slot ?? 'N/A',
          },
        },
      });
    }

    const lamports = BigInt(accountVal?.lamports ?? 0);
    return res.json({
      success: true,
      data: {
        chain: 'Solana',
        contractAddress: addrStr,
        network: 'Solana Mainnet',
        entityType: 'Account',
        name: known?.name || 'Solana Wallet / Account',
        symbol: 'SOL',
        nativeBalance: `${formatBigIntUnits(lamports, 9, 6)} SOL`,
        decimals: 9,
        source: 'live-rpc',
        gateway: accountResp.gateway,
        lastUpdated: new Date().toISOString(),
        additionalInfo: {
          ownerProgram: accountVal?.owner || 'System Program',
          executable: Boolean(accountVal?.executable),
        },
      },
    });
  } catch {
    if (known) {
      return res.json({
        success: true,
        data: {
          chain: 'Solana',
          contractAddress: addrStr,
          network: 'Solana Mainnet',
          entityType: 'SPL Token Mint',
          name: known.name,
          symbol: known.symbol,
          decimals: known.decimals,
          source: 'fallback',
          lastUpdated: new Date().toISOString(),
          additionalInfo: {
            note: 'Public Solana RPC unreachable; showing verified reference metadata.',
          },
        },
      });
    }
    return res.status(502).json({
      success: false,
      message: 'Could not reach public Solana RPC gateways right now. Please retry shortly.',
    });
  }
});

app.get('/api/blockchain/wallet', chainLimiter, async (req, res) => {
  const chain = req.query.chain === 'Solana' ? 'Solana' : req.query.chain === 'EVM' ? 'EVM' : '';
  const walletAddr = typeof req.query.address === 'string' ? req.query.address.trim() : '';
  const tokenAddr = typeof req.query.token === 'string' ? req.query.token.trim() : '';

  if (!chain || !walletAddr) {
    return res.status(400).json({ success: false, message: 'Chain and wallet address are required.' });
  }

  try {
    if (chain === 'EVM') {
      if (!isValidEvmAddress(walletAddr)) {
        return res.status(400).json({ success: false, message: 'Invalid Ethereum wallet address.' });
      }
      const balResp = await callEvmRpc('eth_getBalance', [walletAddr, 'latest']);
      const nativeBalance = formatBigIntUnits(BigInt(balResp.result || '0x0'), 18, 6);

      let tokenBalance: string | undefined;
      let tokenSymbol: string | undefined;

      if (tokenAddr && isValidEvmAddress(tokenAddr)) {
        const paddedWallet = walletAddr.toLowerCase().slice(2).padStart(64, '0');
        const [tBalRes, tDecRes, tSymRes] = await Promise.allSettled([
          callEvmRpc('eth_call', [{ to: tokenAddr, data: `0x70a08231${paddedWallet}` }, 'latest']),
          callEvmRpc('eth_call', [{ to: tokenAddr, data: '0x313ce567' }, 'latest']),
          callEvmRpc('eth_call', [{ to: tokenAddr, data: '0x95d89b41' }, 'latest']),
        ]);
        const dec =
          tDecRes.status === 'fulfilled' && tDecRes.value.result && tDecRes.value.result !== '0x'
            ? parseInt(tDecRes.value.result, 16)
            : KNOWN_CONTRACTS[tokenAddr.toLowerCase()]?.decimals ?? 18;
        const safeDec = Number.isFinite(dec) && dec >= 0 && dec <= 36 ? dec : 18;
        if (tBalRes.status === 'fulfilled' && tBalRes.value.result && tBalRes.value.result !== '0x') {
          tokenBalance = formatBigIntUnits(BigInt(tBalRes.value.result), safeDec, 6);
        }
        tokenSymbol =
          (tSymRes.status === 'fulfilled' ? decodeAbiString(tSymRes.value.result) : '') ||
          KNOWN_CONTRACTS[tokenAddr.toLowerCase()]?.symbol ||
          'TOKEN';
      }

      return res.json({
        success: true,
        data: {
          chain: 'EVM',
          address: walletAddr,
          network: 'Ethereum Mainnet',
          nativeSymbol: 'ETH',
          nativeBalance,
          tokenAddress: tokenAddr || undefined,
          tokenSymbol,
          tokenBalance,
          source: 'live-rpc',
          lastUpdated: new Date().toISOString(),
        },
      });
    }

    if (!isValidSolanaAddress(walletAddr)) {
      return res.status(400).json({ success: false, message: 'Invalid Solana wallet address.' });
    }
    const balResp = await callSolanaRpc('getBalance', [walletAddr]);
    const lamports = BigInt(balResp.result?.value ?? 0);
    let tokenBalance: string | undefined;
    let tokenSymbol: string | undefined;

    if (tokenAddr && isValidSolanaAddress(tokenAddr)) {
      try {
        const tokenResp = await callSolanaRpc('getTokenAccountsByOwner', [
          walletAddr,
          { mint: tokenAddr },
          { encoding: 'jsonParsed' },
        ]);
        const accounts = tokenResp.result?.value || [];
        let total = 0;
        for (const acc of accounts) {
          total += Number(acc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0);
        }
        tokenBalance = total.toLocaleString('en-US', { maximumFractionDigits: 6 });
        tokenSymbol = KNOWN_CONTRACTS[tokenAddr]?.symbol || 'SPL';
      } catch {
        // Optional token lookup failure doesn't block native SOL result
      }
    }

    return res.json({
      success: true,
      data: {
        chain: 'Solana',
        address: walletAddr,
        network: 'Solana Mainnet',
        nativeSymbol: 'SOL',
        nativeBalance: formatBigIntUnits(lamports, 9, 6),
        tokenAddress: tokenAddr || undefined,
        tokenSymbol,
        tokenBalance,
        source: 'live-rpc',
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch {
    return res.status(502).json({
      success: false,
      message: 'Unable to fetch wallet balance right now. Please check the address and retry.',
    });
  }
});

// ==========================================
// 4. HARDENED LINK & DOMAIN SAFETY INSPECTOR
// ==========================================

function isPrivateOrDisallowedIp(rawIp: string): boolean {
  if (!rawIp) return true;
  const ip = rawIp.trim().toLowerCase();

  // IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrDisallowedIp(mapped);
    return true;
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // "This" network
    if (a === 10) return true; // Private RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 127) return true; // Loopback
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // Private RFC1918
    if (a === 192 && b === 0 && parts[2] === 0) return true; // IETF protocol assignments
    if (a === 192 && b === 168) return true; // Private RFC1918
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // Link-local
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

const SUSPICIOUS_TLDS = new Set(['zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'xyz', 'top', 'click', 'work', 'support']);
const SHORTENER_HOSTS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'rb.gy', 'cutt.ly']);

function analyzeUrlHeuristics(parsed: URL) {
  const findings: Array<{ level: 'pass' | 'warn' | 'block'; label: string; detail: string }> = [];
  const host = parsed.hostname.toLowerCase();

  if (parsed.protocol === 'https:') {
    findings.push({ level: 'pass', label: 'Encrypted connection (HTTPS)', detail: 'Traffic is protected in transit with TLS.' });
  } else {
    findings.push({ level: 'warn', label: 'Unencrypted HTTP link', detail: 'Data sent to this link can be read or altered on public networks.' });
  }

  if (parsed.username || parsed.password) {
    findings.push({ level: 'block', label: 'Embedded credentials in URL', detail: 'Links with @ symbols before a host are commonly used to disguise the real destination.' });
  }

  if (net.isIP(host.replace(/^\[|\]$/g, ''))) {
    findings.push({ level: 'warn', label: 'Uses raw IP address', detail: 'Legitimate services typically use a verifiable domain name rather than a bare IP.' });
  }

  if (host.includes('xn--')) {
    findings.push({ level: 'warn', label: 'Internationalized (Punycode) domain', detail: 'Check the exact spelling closely — lookalike characters can mimic trusted brands.' });
  }

  if (SHORTENER_HOSTS.has(host)) {
    findings.push({ level: 'warn', label: 'Link shortener detected', detail: 'Inspect the final destination below before entering credentials or downloading files.' });
  }

  const tld = host.split('.').pop() || '';
  if (SUSPICIOUS_TLDS.has(tld)) {
    findings.push({ level: 'warn', label: `High-risk domain extension (.${tld})`, detail: 'This domain extension is frequently abused in phishing campaigns. Verify the sender.' });
  }

  const trackingKeys = Array.from(parsed.searchParams.keys()).filter((k) =>
    /^(utm_|fbclid|gclid|msclkid|mc_eid|ref|igshid|si$)/i.test(k)
  );
  if (trackingKeys.length > 0) {
    findings.push({
      level: 'warn',
      label: `Contains ${trackingKeys.length} tracking parameter${trackingKeys.length > 1 ? 's' : ''}`,
      detail: `Parameters found: ${trackingKeys.slice(0, 6).join(', ')}. You can strip them in Quick Tools.`,
    });
  }

  return findings;
}

function resolveAndValidateHost(hostname: string): Promise<{ address: string; family: number }> {
  return new Promise((resolve, reject) => {
    const bare = hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(bare)) {
      if (isPrivateOrDisallowedIp(bare)) {
        return reject(new Error(`PRIVATE_IP:${bare}`));
      }
      return resolve({ address: bare, family: net.isIPv6(bare) ? 6 : 4 });
    }
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err || !addresses || addresses.length === 0) {
        return reject(new Error('DNS_FAILED'));
      }
      for (const entry of addresses) {
        if (isPrivateOrDisallowedIp(entry.address)) {
          return reject(new Error(`PRIVATE_IP:${entry.address}`));
        }
      }
      resolve({ address: addresses[0].address, family: addresses[0].family });
    });
  });
}

function safeFetchPinned(
  parsed: URL,
  pinnedIp: string,
  pinnedFamily: number,
  timeoutMs = 5000,
  maxBytes = 512 * 1024
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'TrustAnchor-LinkInspector/1.0',
          Accept: 'application/json,text/html,text/plain;q=0.8,*/*;q=0.1',
          Host: parsed.host,
        },
        // Pin DNS resolution to the pre-validated IP to prevent DNS rebinding
        lookup: (_hostname, _opts, cb) => {
          cb(null, pinnedIp, pinnedFamily);
        },
      },
      (proxyRes) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        proxyRes.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes <= maxBytes) {
            chunks.push(chunk);
          } else {
            proxyRes.destroy();
          }
        });
        proxyRes.on('end', () => {
          resolve({
            status: proxyRes.statusCode || 0,
            headers: proxyRes.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
        proxyRes.on('close', () => {
          resolve({
            status: proxyRes.statusCode || 0,
            headers: proxyRes.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('TIMEOUT'));
    });
    req.on('error', reject);
    req.end();
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSafePageMeta(html: string): { title?: string; description?: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).slice(0, 140) : undefined;
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1]).slice(0, 240) : undefined;
  return { title, description };
}

function auditSecurityHeaders(headers: http.IncomingHttpHeaders, isHttps: boolean) {
  const checks = [
    {
      name: 'HTTPS Strict Transport (HSTS)',
      headerKey: 'strict-transport-security',
      advice: isHttps
        ? 'Prevents browsers from accidentally downgrading to unencrypted HTTP.'
        : 'Only applies over HTTPS connections.',
    },
    {
      name: 'Content Security Policy (CSP)',
      headerKey: 'content-security-policy',
      advice: 'Restricts which scripts and resources the page is allowed to execute.',
    },
    {
      name: 'Clickjacking Protection',
      headerKey: 'x-frame-options',
      advice: 'Helps stop malicious sites from embedding this page inside hidden frames.',
    },
    {
      name: 'MIME-Sniffing Protection',
      headerKey: 'x-content-type-options',
      advice: 'Ensures browsers respect the declared content type.',
    },
    {
      name: 'Referrer Privacy Policy',
      headerKey: 'referrer-policy',
      advice: 'Limits how much of the originating URL is leaked when following outbound links.',
    },
  ];

  return checks.map((c) => {
    const val = headers[c.headerKey];
    const valueStr = Array.isArray(val) ? val.join(', ') : typeof val === 'string' ? val : undefined;
    return {
      ...c,
      present: Boolean(valueStr),
      value: valueStr ? valueStr.slice(0, 180) : undefined,
    };
  });
}

app.post('/api/fetch-safe', scanLimiter, async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const checkId = crypto.randomUUID();
  const checkedAt = new Date().toISOString();

  if (!rawUrl || rawUrl.length > 2048) {
    return res.status(400).json({
      id: checkId,
      url: rawUrl,
      finalUrl: rawUrl,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 400,
      redirects: [],
      securityHeaders: [],
      findings: [{ level: 'block', label: 'Invalid URL', detail: 'Enter a valid http:// or https:// web address.' }],
      explanation: 'A valid HTTP or HTTPS URL is required.',
    });
  }

  let currentUrl = rawUrl;
  if (!/^https?:\/\//i.test(currentUrl) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(currentUrl)) {
    currentUrl = `https://${currentUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(currentUrl);
  } catch {
    return res.status(200).json({
      id: checkId,
      url: rawUrl,
      finalUrl: rawUrl,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 400,
      redirects: [],
      securityHeaders: [],
      findings: [{ level: 'block', label: 'Malformed URL', detail: 'The address could not be parsed.' }],
      explanation: 'This address is not formatted as a valid URL.',
    });
  }

  const findings = analyzeUrlHeuristics(parsed);
  const redirects: Array<{ url: string; status: number; resolvedIp?: string }> = [];

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return res.status(200).json({
      id: checkId,
      url: rawUrl,
      finalUrl: parsed.href,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 400,
      redirects,
      securityHeaders: [],
      findings: [
        {
          level: 'block',
          label: `Blocked protocol (${parsed.protocol})`,
          detail: 'Only standard http:// and https:// links are allowed to be fetched safely.',
        },
      ],
      explanation: 'Non-web protocols are blocked to prevent local file or system access.',
    });
  }

  if (parsed.username || parsed.password) {
    return res.status(200).json({
      id: checkId,
      url: rawUrl,
      finalUrl: parsed.href,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 403,
      redirects,
      securityHeaders: [],
      findings,
      explanation: 'Blocked because the URL contains embedded login credentials, a common phishing pattern.',
    });
  }

  const startTime = Date.now();
  const maxHops = 5;
  let lastIp = '';

  try {
    let response: { status: number; headers: http.IncomingHttpHeaders; body: string } | null = null;

    for (let hop = 0; hop <= maxHops; hop++) {
      const resolved = await resolveAndValidateHost(parsed.hostname);
      lastIp = resolved.address;

      const resp = await safeFetchPinned(parsed, resolved.address, resolved.family);
      if (resp.status >= 300 && resp.status < 400 && resp.headers.location) {
        redirects.push({ url: parsed.href, status: resp.status, resolvedIp: resolved.address });
        if (hop === maxHops) {
          throw new Error('TOO_MANY_REDIRECTS');
        }
        const nextUrl = new URL(resp.headers.location, parsed.href);
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          throw new Error('UNSAFE_REDIRECT_PROTOCOL');
        }
        parsed = nextUrl;
        continue;
      }

      response = resp;
      break;
    }

    if (!response) {
      throw new Error('NO_RESPONSE');
    }

    const responseTimeMs = Date.now() - startTime;
    const contentType = String(response.headers['content-type'] || 'unknown');
    const securityHeaders = auditSecurityHeaders(response.headers, parsed.protocol === 'https:');
    const missingHeadersCount = securityHeaders.filter((h) => !h.present).length;

    if (redirects.length > 0) {
      const originHost = new URL(currentUrl).hostname.toLowerCase();
      const finalHost = parsed.hostname.toLowerCase();
      if (originHost !== finalHost) {
        findings.push({
          level: 'warn',
          label: `Redirects to another domain (${finalHost})`,
          detail: `Followed ${redirects.length} redirect hop${redirects.length > 1 ? 's' : ''} before reaching the final page.`,
        });
      } else {
        findings.push({
          level: 'pass',
          label: `Same-domain redirect (${redirects.length} hop${redirects.length > 1 ? 's' : ''})`,
          detail: `Final destination remains on ${finalHost}.`,
        });
      }
    }

    if (missingHeadersCount >= 4) {
      findings.push({
        level: 'warn',
        label: 'Limited browser security headers',
        detail: `${5 - missingHeadersCount} of 5 standard protection headers were returned.`,
      });
    } else {
      findings.push({
        level: 'pass',
        label: 'Standard security headers present',
        detail: `${5 - missingHeadersCount} of 5 recommended protection headers are enabled.`,
      });
    }

    let safeData: unknown;
    let pageTitle: string | undefined;
    let pageDescription: string | undefined;

    if (contentType.includes('application/json')) {
      try {
        safeData = JSON.parse(response.body);
      } catch {
        safeData = { preview: response.body.slice(0, 800) };
      }
    } else if (contentType.includes('text/html')) {
      const meta = extractSafePageMeta(response.body);
      pageTitle = meta.title;
      pageDescription = meta.description;
      safeData = {
        contentType: 'text/html',
        title: pageTitle || 'Untitled page',
        description: pageDescription || 'No meta description provided.',
      };
    } else {
      safeData = { preview: response.body.slice(0, 800) };
    }

    const hasWarning = findings.some((f) => f.level === 'warn');
    const riskLevel: 'low' | 'caution' = hasWarning ? 'caution' : 'low';

    return res.json({
      id: checkId,
      url: rawUrl,
      finalUrl: parsed.href,
      checkedAt,
      safe: true,
      riskLevel,
      resolvedIp: lastIp,
      status: response.status,
      contentType,
      responseTimeMs,
      contentLength: Buffer.byteLength(response.body, 'utf8'),
      pageTitle,
      pageDescription,
      redirects,
      securityHeaders,
      findings,
      data: safeData,
      explanation:
        riskLevel === 'low'
          ? 'Public destination verified and fetched safely with no private-network redirects or script execution.'
          : 'Public destination fetched safely. Review the flagged cautions below before interacting with this page.',
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('PRIVATE_IP:')) {
      const blockedIp = msg.slice('PRIVATE_IP:'.length);
      return res.status(200).json({
        id: checkId,
        url: rawUrl,
        finalUrl: parsed.href,
        checkedAt,
        safe: false,
        riskLevel: 'blocked',
        resolvedIp: blockedIp,
        status: 403,
        redirects,
        securityHeaders: [],
        findings: [
          ...findings,
          {
            level: 'block',
            label: 'Private or internal address blocked',
            detail: `Resolved to ${blockedIp}, which belongs to a local, private, or cloud-metadata network range.`,
          },
        ],
        explanation: 'Request stopped automatically because it resolves to a private or internal network address.',
      });
    }

    if (msg === 'UNSAFE_REDIRECT_PROTOCOL') {
      return res.status(200).json({
        id: checkId,
        url: rawUrl,
        finalUrl: parsed.href,
        checkedAt,
        safe: false,
        riskLevel: 'blocked',
        resolvedIp: lastIp || undefined,
        status: 403,
        redirects,
        securityHeaders: [],
        findings: [
          ...findings,
          { level: 'block', label: 'Unsafe redirect blocked', detail: 'Target tried to redirect to a non-HTTP protocol.' },
        ],
        explanation: 'Blocked a redirect pointing to a disallowed protocol.',
      });
    }

    if (msg === 'DNS_FAILED') {
      return res.status(200).json({
        id: checkId,
        url: rawUrl,
        finalUrl: parsed.href,
        checkedAt,
        safe: false,
        riskLevel: 'blocked',
        status: 404,
        redirects,
        securityHeaders: [],
        findings: [
          ...findings,
          { level: 'block', label: 'Domain could not be resolved', detail: `DNS lookup failed for ${parsed.hostname}.` },
        ],
        explanation: 'The domain name does not exist or could not be reached via DNS.',
        error: 'Host unreachable',
      });
    }

    return res.status(200).json({
      id: checkId,
      url: rawUrl,
      finalUrl: parsed.href,
      checkedAt,
      safe: false,
      riskLevel: 'caution',
      resolvedIp: lastIp || undefined,
      status: 504,
      redirects,
      securityHeaders: [],
      findings: [
        ...findings,
        {
          level: 'warn',
          label: msg === 'TIMEOUT' ? 'Connection timed out' : 'Could not fetch destination',
          detail: msg === 'TOO_MANY_REDIRECTS' ? 'Exceeded 5 redirects.' : 'The remote server did not respond within 5 seconds.',
        },
      ],
      explanation: 'Unable to complete the live inspection for this URL.',
      error: msg || 'Connection failed',
    });
  }
});

// ==========================================
// 5. VITE DEV & PRODUCTION SERVER
// ==========================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TrustAnchor server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
