import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config.ts';
import { logger } from '../logger.ts';

// Security headers + CSP (relaxed only in dev for Vite HMR/inline refresh script)
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  if (config.isProduction) {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob:",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        "manifest-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
      ].join('; ')
    );
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

// Strict CORS allow-list (same-origin by default, never wildcard on auth routes)
export function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) return next();

  try {
    const originUrl = new URL(origin);
    const originLower = originUrl.origin.toLowerCase();
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const sameHost = requestHost.length > 0 && originUrl.host.toLowerCase() === requestHost;
    const allowListed = config.allowedOrigins.includes(originLower);

    if (sameHost || allowListed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-PoW-Challenge, X-PoW-Nonce, X-Request-Timestamp, X-Request-Signature'
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      return next();
    }
  } catch {
    // Malformed Origin
  }

  if (req.path.startsWith('/api/')) {
    res.status(403).json({ success: false, message: 'Cross-origin request blocked by policy.' });
    return;
  }
  next();
}

// CSRF guard for cookie-authenticated mutations
export function verifyCsrfOrigin(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'TrustAnchor') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    return originHost === host || (forwardedHost.length > 0 && originHost === forwardedHost);
  } catch {
    return false;
  }
}

// Sliding-window rate limiter keyed by IP and optionally authenticated user ID
const buckets = new Map<string, number[]>();

export interface RateLimitOptions {
  name: string;
  maxPerIp: number;
  maxPerUser?: number;
  windowMs: number;
}

export function createRateLimiter(opts: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const userId = (req as Request & { userId?: string }).userId;

    const ipKey = `${opts.name}:ip:${ip}`;
    const ipRecent = (buckets.get(ipKey) || []).filter((t) => now - t < opts.windowMs);
    if (ipRecent.length >= opts.maxPerIp) {
      const retryAfter = Math.ceil((opts.windowMs - (now - ipRecent[0])) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
      res.setHeader('RateLimit-Limit', String(opts.maxPerIp));
      res.setHeader('RateLimit-Remaining', '0');
      res.status(429).json({
        success: false,
        message: 'Rate limit exceeded. Please wait briefly before retrying.',
      });
      return;
    }
    ipRecent.push(now);
    buckets.set(ipKey, ipRecent);

    if (userId && opts.maxPerUser) {
      const userKey = `${opts.name}:user:${userId}`;
      const userRecent = (buckets.get(userKey) || []).filter((t) => now - t < opts.windowMs);
      if (userRecent.length >= opts.maxPerUser) {
        const retryAfter = Math.ceil((opts.windowMs - (now - userRecent[0])) / 1000);
        res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
        res.status(429).json({
          success: false,
          message: 'Account rate limit exceeded. Please wait briefly before retrying.',
        });
        return;
      }
      userRecent.push(now);
      buckets.set(userKey, userRecent);
    }

    res.setHeader('RateLimit-Limit', String(opts.maxPerIp));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.maxPerIp - ipRecent.length)));

    if (buckets.size > 4000) {
      for (const [k, times] of buckets.entries()) {
        if (times.every((t) => now - t >= opts.windowMs)) buckets.delete(k);
      }
    }
    next();
  };
}

// Correlation ID & redacted structured request logger
export function requestLoggingMiddleware(req: Request, res: Response, next: NextFunction): void {
  const reqId = crypto.randomUUID().slice(0, 8);
  const start = Date.now();
  res.setHeader('X-Request-Id', reqId);
  res.on('finish', () => {
    if (req.path.startsWith('/api/') && req.path !== '/api/health') {
      logger.info({
        reqId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      }, 'api_request');
    }
  });
  next();
}

// Global Express error handler (never leaks stack traces in responses)
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  logger.error({ err: err instanceof Error ? err.message : 'Unknown error' }, 'unhandled_api_error');
  if (res.headersSent) return;
  res.status(500).json({
    success: false,
    message: 'An unexpected server error occurred. Please try again.',
  });
}
