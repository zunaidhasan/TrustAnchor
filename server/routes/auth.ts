import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import {
  clearRefreshCookie,
  createRefreshToken,
  getAuthenticatedUserFromRequest,
  hashPassword,
  parseCookies,
  REFRESH_COOKIE_NAME,
  revokeRefreshToken,
  rotateRefreshToken,
  setRefreshCookie,
  signAccessJwt,
  verifyPassword,
} from '../services/auth.ts';
import { createRateLimiter, verifyCsrfOrigin } from '../middleware/security.ts';
import type { User } from '../../shared/types.ts';

export const authRouter = Router();

const authLimiter = createRateLimiter({ name: 'auth', maxPerIp: 25, windowMs: 60_000 });

const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

authRouter.get('/me', (req, res) => {
  const user = getAuthenticatedUserFromRequest(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Not signed in.' });
    return;
  }
  const row = getDb().prepare('SELECT id, email, name, created_at FROM users WHERE id = ?').get(user.id);
  if (!row) {
    res.status(401).json({ success: false, message: 'Account not found.' });
    return;
  }
  res.json({
    success: true,
    user: {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      createdAt: String(row.created_at),
    } satisfies User,
  });
});

authRouter.post('/register', authLimiter, (req, res) => {
  if (!verifyCsrfOrigin(req)) {
    res.status(403).json({ success: false, message: 'Request origin check failed.' });
    return;
  }
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid input.' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(parsed.data.email);
  if (existing) {
    res.status(409).json({ success: false, message: 'An account with this email already exists.' });
    return;
  }

  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(parsed.data.password, salt);
  const createdAt = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, email, name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, parsed.data.email, parsed.data.name, passwordHash, salt, createdAt);

  db.prepare(
    'INSERT INTO workspaces (user_id, watchlist_json, link_history_json, checklist_json, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, '[]', '[]', '[]', createdAt);

  const user: User = { id, email: parsed.data.email, name: parsed.data.name, createdAt };
  const { token: accessToken, expiresIn } = signAccessJwt(user);
  const refreshToken = createRefreshToken(user.id);
  setRefreshCookie(res, refreshToken);

  res.status(201).json({
    success: true,
    message: 'Account created and signed in.',
    user,
    accessToken,
    expiresIn,
  });
});

authRouter.post('/login', authLimiter, (req, res) => {
  if (!verifyCsrfOrigin(req)) {
    res.status(403).json({ success: false, message: 'Request origin check failed.' });
    return;
  }
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid input.' });
    return;
  }

  const row = getDb()
    .prepare('SELECT id, email, name, password_hash, password_salt, created_at FROM users WHERE email = ?')
    .get(parsed.data.email);

  if (!row || !verifyPassword(parsed.data.password, String(row.password_salt), String(row.password_hash))) {
    res.status(401).json({ success: false, message: 'Invalid email or password.' });
    return;
  }

  const user: User = {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    createdAt: String(row.created_at),
  };
  const { token: accessToken, expiresIn } = signAccessJwt(user);
  const refreshToken = createRefreshToken(user.id);
  setRefreshCookie(res, refreshToken);

  res.json({
    success: true,
    message: 'Signed in successfully.',
    user,
    accessToken,
    expiresIn,
  });
});

authRouter.post('/refresh', authLimiter, (req, res) => {
  if (!verifyCsrfOrigin(req)) {
    res.status(403).json({ success: false, message: 'Request origin check failed.' });
    return;
  }
  const cookies = parseCookies(req.headers.cookie);
  const rawRefresh = cookies[REFRESH_COOKIE_NAME];
  if (!rawRefresh) {
    res.status(401).json({ success: false, message: 'No active session to refresh.' });
    return;
  }

  const rotated = rotateRefreshToken(rawRefresh);
  if (!rotated) {
    clearRefreshCookie(res);
    res.status(401).json({ success: false, message: 'Session expired or revoked. Please sign in again.' });
    return;
  }

  const { token: accessToken, expiresIn } = signAccessJwt(rotated.user);
  setRefreshCookie(res, rotated.newRefreshToken);
  res.json({
    success: true,
    message: 'Session refreshed.',
    user: rotated.user,
    accessToken,
    expiresIn,
  });
});

authRouter.post('/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[REFRESH_COOKIE_NAME]) {
    revokeRefreshToken(cookies[REFRESH_COOKIE_NAME]);
  }
  clearRefreshCookie(res);
  res.json({ success: true, message: 'Signed out.' });
});
