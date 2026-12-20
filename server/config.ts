import crypto from 'node:crypto';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_URL: z.string().optional().default(''),
  DATABASE_PATH: z.string().default('.data/trustanchor.db'),
  JWT_SECRET: z.string().optional().default(''),
  REQUEST_SIGNING_SECRET: z.string().optional().default(''),
  ALLOWED_ORIGINS: z.string().optional().default(''),
  POW_DIFFICULTY: z.coerce.number().int().min(0).max(5).default(2),
  GOOGLE_SAFE_BROWSING_API_KEY: z.string().optional().default(''),
  PHISHTANK_API_KEY: z.string().optional().default(''),
  ALCHEMY_ETH_RPC_URL: z.string().optional().default(''),
  ALCHEMY_BASE_RPC_URL: z.string().optional().default(''),
  ALCHEMY_ARB_RPC_URL: z.string().optional().default(''),
  ALCHEMY_POLYGON_RPC_URL: z.string().optional().default(''),
  HELIUS_SOLANA_RPC_URL: z.string().optional().default(''),
  ETHERSCAN_API_KEY: z.string().optional().default(''),
  SHARE_REPORT_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

const raw = parsed.data;

export const config = {
  ...raw,
  isProduction: raw.NODE_ENV === 'production',
  jwtSecret: raw.JWT_SECRET && raw.JWT_SECRET.length >= 16
    ? raw.JWT_SECRET
    : crypto.randomBytes(32).toString('hex'),
  requestSigningSecret: raw.REQUEST_SIGNING_SECRET && raw.REQUEST_SIGNING_SECRET.length >= 16
    ? raw.REQUEST_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex'),
  usingEphemeralJwtSecret: !(raw.JWT_SECRET && raw.JWT_SECRET.length >= 16),
  allowedOrigins: raw.ALLOWED_ORIGINS
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean),
};
