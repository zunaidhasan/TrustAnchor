import pino from 'pino';
import crypto from 'node:crypto';
import { config } from './config.ts';

// Structured JSON logger configured to never emit passwords, tokens, cookies, or raw submitted URLs
export const logger = pino({
  level: config.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
  base: { service: 'trustanchor-server' },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      'token',
      'accessToken',
      'refreshToken',
      'url',
      'body.url',
      'body.password',
      'email',
      'body.email',
    ],
    censor: '[REDACTED]',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export function redactHostForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    const hash = crypto.createHash('sha256').update(parsed.hostname.toLowerCase()).digest('hex').slice(0, 8);
    return `host#${hash}`;
  } catch {
    return 'invalid-url';
  }
}
