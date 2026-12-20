import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from '../config.ts';
import { getDb } from '../db.ts';
import type { User } from '../../shared/types.ts';

export const REFRESH_COOKIE_NAME = 'ta_refresh';

interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  iat: number;
  exp: number;
  typ: 'access';
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function verifyPassword(password: string, salt: string, storedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signAccessJwt(user: User): { token: string; expiresIn: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresIn = config.ACCESS_TOKEN_TTL_MINUTES * 60;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      iat: nowSec,
      exp: nowSec + expiresIn,
      typ: 'access',
    } satisfies JwtPayload)
  );
  const signingInput = `${header}.${payload}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', config.jwtSecret).update(signingInput).digest()
  );
  return { token: `${signingInput}.${sig}`, expiresIn };
}

export function verifyAccessJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const signingInput = `${parts[0]}.${parts[1]}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', config.jwtSecret).update(signingInput).digest()
    );
    const sigBuf = Buffer.from(parts[2]);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const header = JSON.parse(base64UrlDecode(parts[0])) as { alg?: string };
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(base64UrlDecode(parts[1])) as JwtPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.typ !== 'access' || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function createRefreshToken(userId: string, familyId?: string): string {
  const raw = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
  const family = familyId || crypto.randomUUID();
  getDb()
    .prepare(
      'INSERT INTO refresh_tokens (token_hash, family_id, user_id, expires_at, revoked, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    )
    .run(hashToken(raw), family, userId, expiresAt, now);
  return raw;
}

export function rotateRefreshToken(rawToken: string): { user: User; newRefreshToken: string } | null {
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare('SELECT token_hash, family_id, user_id, expires_at, revoked FROM refresh_tokens WHERE token_hash = ?')
    .get(tokenHash);

  if (!row) return null;

  const familyId = String(row.family_id);
  const userId = String(row.user_id);
  const revoked = Number(row.revoked) === 1;
  const expiresAt = Number(row.expires_at);

  // Reuse detection: if a previously rotated/revoked token is replayed, revoke entire session family
  if (revoked || expiresAt <= Date.now()) {
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE family_id = ?').run(familyId);
    return null;
  }

  db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?').run(tokenHash);

  const userRow = db
    .prepare('SELECT id, email, name, created_at FROM users WHERE id = ?')
    .get(userId);
  if (!userRow) return null;

  const user: User = {
    id: String(userRow.id),
    email: String(userRow.email),
    name: String(userRow.name),
    createdAt: String(userRow.created_at),
  };
  const newRefreshToken = createRefreshToken(user.id, familyId);
  return { user, newRefreshToken };
}

export function revokeRefreshToken(rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  const db = getDb();
  const row = db.prepare('SELECT family_id FROM refresh_tokens WHERE token_hash = ?').get(tokenHash);
  if (row) {
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE family_id = ?').run(String(row.family_id));
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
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

export function setRefreshCookie(res: Response, token: string): void {
  const maxAge = config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/api/auth; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`
  );
}

export function clearRefreshCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=; Path=/api/auth; HttpOnly; Secure; SameSite=None; Partitioned; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  );
}

export function getAuthenticatedUserFromRequest(req: Request): User | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const payload = verifyAccessJwt(token);
  if (!payload) return null;
  return {
    id: payload.sub,
    email: payload.email,
    name: payload.name,
    createdAt: '',
  };
}
