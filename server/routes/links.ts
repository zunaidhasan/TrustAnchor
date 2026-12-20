import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { getDb, pruneExpiredRecords } from '../db.ts';
import { logger, redactHostForLog } from '../logger.ts';
import { createRateLimiter } from '../middleware/security.ts';
import { inspectLink } from '../services/linkInspector.ts';
import { issuePowChallenge, verifyPowSolution } from '../services/pow.ts';
import type { SharedInspectionReport } from '../../shared/types.ts';

export const linksRouter = Router();

const scanLimiter = createRateLimiter({ name: 'scan', maxPerIp: 30, maxPerUser: 60, windowMs: 60_000 });
const shareLimiter = createRateLimiter({ name: 'share', maxPerIp: 20, windowMs: 60_000 });

const ScanSchema = z.object({
  url: z.string().trim().min(1, 'Enter a URL to inspect.').max(2048),
});

const ShareSchema = z.object({
  report: z.object({
    url: z.string().max(2048),
    finalUrl: z.string().max(2048),
    riskLevel: z.enum(['low', 'caution', 'blocked']),
    status: z.number().int().min(0).max(999),
    explanation: z.string().max(600),
    findings: z.array(
      z.object({
        level: z.enum(['pass', 'warn', 'block']),
        label: z.string().max(180),
        detail: z.string().max(400),
        technical: z.string().max(260).optional(),
      })
    ).max(20),
    threatIntel: z.array(
      z.object({
        provider: z.string().max(80),
        status: z.enum(['clean', 'flagged', 'unavailable', 'not-configured']),
        detail: z.string().max(260),
      })
    ).max(10).default([]),
    tls: z.object({
      valid: z.boolean(),
      issuer: z.string().max(140).optional(),
      subject: z.string().max(140).optional(),
      validFrom: z.string().max(80).optional(),
      validTo: z.string().max(80).optional(),
      daysRemaining: z.number().optional(),
      protocol: z.string().max(40).optional(),
      error: z.string().max(200).optional(),
    }).optional(),
  }),
  redactPathAndQuery: z.boolean().default(true),
});

linksRouter.get('/pow/challenge', shareLimiter, (_req, res) => {
  res.json(issuePowChallenge());
});

linksRouter.post('/fetch-safe', scanLimiter, async (req, res) => {
  const parsed = ScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      id: crypto.randomUUID(),
      url: '',
      finalUrl: '',
      checkedAt: new Date().toISOString(),
      safe: false,
      riskLevel: 'blocked',
      status: 400,
      redirects: [],
      securityHeaders: [],
      threatIntel: [],
      findings: [{ level: 'block', label: 'Invalid URL', detail: parsed.error.issues[0]?.message || 'Provide a valid link.' }],
      explanation: 'A valid HTTP or HTTPS URL is required.',
    });
    return;
  }

  // Enforce Proof-of-Work challenge when header is configured/enabled
  if (config.POW_DIFFICULTY > 0) {
    const challengeId = String(req.headers['x-pow-challenge'] || '');
    const solution = String(req.headers['x-pow-nonce'] || '');
    if (!verifyPowSolution(challengeId, solution)) {
      res.status(428).json({
        success: false,
        message: 'Verification challenge missing or expired. Please retry the scan.',
      });
      return;
    }
  }

  const result = await inspectLink(parsed.data.url);
  // Log only redacted host hash, risk level, and status — never full user URLs
  logger.info(
    {
      target: redactHostForLog(parsed.data.url),
      riskLevel: result.riskLevel,
      status: result.status,
    },
    'link_inspected'
  );
  res.json(result);
});

linksRouter.post('/reports/share', shareLimiter, (req, res) => {
  const parsed = ShareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid report payload.' });
    return;
  }

  const { report, redactPathAndQuery } = parsed.data;
  let host = 'unknown';
  let displayUrl = report.finalUrl;
  try {
    const u = new URL(report.finalUrl.startsWith('http') ? report.finalUrl : `https://${report.finalUrl}`);
    host = u.hostname;
    displayUrl = redactPathAndQuery ? `${u.protocol}//${u.hostname}/[redacted]` : u.href;
  } catch {
    displayUrl = redactPathAndQuery ? '[redacted]' : report.finalUrl;
  }

  const id = crypto.randomBytes(8).toString('hex');
  const now = Date.now();
  const expiresAtMs = now + config.SHARE_REPORT_TTL_HOURS * 60 * 60 * 1000;

  const stored: SharedInspectionReport = {
    id,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    redacted: redactPathAndQuery,
    host,
    targetUrl: displayUrl,
    riskLevel: report.riskLevel,
    status: report.status,
    explanation: report.explanation,
    findings: report.findings.map((f) => ({
      ...f,
      detail: redactPathAndQuery ? f.detail.replace(/https?:\/\/\S+/g, '[redacted-url]') : f.detail,
    })),
    threatIntel: report.threatIntel,
    tls: report.tls,
  };

  pruneExpiredRecords();
  getDb()
    .prepare('INSERT INTO shared_reports (id, report_json, redacted, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, JSON.stringify(stored), redactPathAndQuery ? 1 : 0, now, expiresAtMs);

  res.status(201).json({ success: true, report: stored });
});

linksRouter.get('/reports/:id', (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[0-9a-f]{16}$/.test(id)) {
    res.status(400).json({ success: false, message: 'Invalid share link ID.' });
    return;
  }
  const row = getDb()
    .prepare('SELECT report_json, expires_at FROM shared_reports WHERE id = ?')
    .get(id);
  if (!row || Number(row.expires_at) <= Date.now()) {
    res.status(404).json({ success: false, message: 'Report not found or expired.' });
    return;
  }
  res.json({ success: true, report: JSON.parse(String(row.report_json)) as SharedInspectionReport });
});
