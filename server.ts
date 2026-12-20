import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { config } from './server/config.ts';
import { getDb, pruneExpiredRecords } from './server/db.ts';
import { logger } from './server/logger.ts';
import {
  corsMiddleware,
  errorHandler,
  requestLoggingMiddleware,
  securityHeadersMiddleware,
} from './server/middleware/security.ts';
import { healthRouter } from './server/routes/health.ts';
import { authRouter } from './server/routes/auth.ts';
import { linksRouter } from './server/routes/links.ts';
import { chainRouter } from './server/routes/chain.ts';
import { workspaceRouter } from './server/routes/workspace.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeadersMiddleware);
app.use(corsMiddleware);
app.use(express.json({ limit: '512kb' }));
app.use(requestLoggingMiddleware);

// Initialize SQLite schema & migrations on boot
getDb();
if (config.isProduction && config.usingEphemeralJwtSecret) {
  logger.warn('JWT_SECRET is not set; using ephemeral in-memory secret. Configure JWT_SECRET in production.');
}

// Periodically prune expired refresh tokens and shared reports (hourly)
const pruneInterval = setInterval(() => {
  try {
    pruneExpiredRecords();
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : 'prune error' }, 'retention_prune_failed');
  }
}, 60 * 60 * 1000);
pruneInterval.unref();

// API Routers
app.use('/api', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api', linksRouter);
app.use('/api/blockchain', chainRouter);
app.use('/api/workspace', workspaceRouter);

// API 404 handler
app.use('/api/*', (_req, res) => {
  res.status(404).json({ success: false, message: 'API route not found.' });
});

app.use(errorHandler);

async function startServer(): Promise<void> {
  if (!config.isProduction) {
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

  app.listen(config.PORT, config.HOST, () => {
    logger.info({ port: config.PORT, host: config.HOST, env: config.NODE_ENV }, 'server_started');
  });
}

startServer();
