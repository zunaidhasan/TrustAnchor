import { Router } from 'express';
import { checkDatabaseReady } from '../db.ts';
import { getRpcHealthSummary } from '../services/blockchain.ts';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get('/ready', (_req, res) => {
  const dbReady = checkDatabaseReady();
  const rpcSummary = getRpcHealthSummary();
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'ready' : 'degraded',
    checks: {
      database: dbReady ? 'up' : 'down',
      rpcCacheEntries: rpcSummary.cacheEntries,
    },
    timestamp: new Date().toISOString(),
  });
});
