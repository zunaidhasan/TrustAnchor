import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { getAuthenticatedUserFromRequest } from '../services/auth.ts';
import { createRateLimiter } from '../middleware/security.ts';

export const workspaceRouter = Router();

const workspaceLimiter = createRateLimiter({ name: 'workspace', maxPerIp: 60, maxPerUser: 120, windowMs: 60_000 });

const WorkspacePayloadSchema = z.object({
  watchlist: z.array(z.record(z.string(), z.unknown())).max(100).optional(),
  linkHistory: z.array(z.record(z.string(), z.unknown())).max(100).optional(),
  checklist: z.array(z.record(z.string(), z.unknown())).max(50).optional(),
});

workspaceRouter.get('/', workspaceLimiter, (req, res) => {
  const user = getAuthenticatedUserFromRequest(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Sign in required to load synced workspace.' });
    return;
  }

  const row = getDb()
    .prepare('SELECT watchlist_json, link_history_json, checklist_json FROM workspaces WHERE user_id = ?')
    .get(user.id);

  if (!row) {
    res.json({ success: true, workspace: { watchlist: [], linkHistory: [], checklist: [] } });
    return;
  }

  res.json({
    success: true,
    workspace: {
      watchlist: JSON.parse(String(row.watchlist_json || '[]')),
      linkHistory: JSON.parse(String(row.link_history_json || '[]')),
      checklist: JSON.parse(String(row.checklist_json || '[]')),
    },
  });
});

workspaceRouter.put('/', workspaceLimiter, (req, res) => {
  const user = getAuthenticatedUserFromRequest(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Sign in required to save synced workspace.' });
    return;
  }

  const parsed = WorkspacePayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid workspace data.' });
    return;
  }

  const db = getDb();
  const current = db
    .prepare('SELECT watchlist_json, link_history_json, checklist_json FROM workspaces WHERE user_id = ?')
    .get(user.id);

  const nextWatchlist = parsed.data.watchlist ?? JSON.parse(String(current?.watchlist_json || '[]'));
  const nextHistory = parsed.data.linkHistory ?? JSON.parse(String(current?.link_history_json || '[]'));
  const nextChecklist = parsed.data.checklist ?? JSON.parse(String(current?.checklist_json || '[]'));
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO workspaces (user_id, watchlist_json, link_history_json, checklist_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       watchlist_json = excluded.watchlist_json,
       link_history_json = excluded.link_history_json,
       checklist_json = excluded.checklist_json,
       updated_at = excluded.updated_at`
  ).run(user.id, JSON.stringify(nextWatchlist), JSON.stringify(nextHistory), JSON.stringify(nextChecklist), now);

  res.json({
    success: true,
    workspace: {
      watchlist: nextWatchlist,
      linkHistory: nextHistory,
      checklist: nextChecklist,
    },
  });
});
