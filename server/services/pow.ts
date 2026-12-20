import crypto from 'node:crypto';
import { config } from '../config.ts';
import type { PowChallenge } from '../../shared/types.ts';

interface StoredChallenge {
  nonce: string;
  difficulty: number;
  expiresAt: number;
  used: boolean;
}

const challenges = new Map<string, StoredChallenge>();
const CHALLENGE_TTL_MS = 2 * 60 * 1000;

export function issuePowChallenge(): PowChallenge {
  const now = Date.now();
  if (challenges.size > 2000) {
    for (const [id, entry] of challenges.entries()) {
      if (entry.expiresAt <= now || entry.used) challenges.delete(id);
    }
  }
  const challengeId = crypto.randomUUID();
  const nonce = crypto.randomBytes(12).toString('hex');
  const difficulty = config.POW_DIFFICULTY;
  const expiresAt = now + CHALLENGE_TTL_MS;
  challenges.set(challengeId, { nonce, difficulty, expiresAt, used: false });
  return { challengeId, nonce, difficulty, expiresAt };
}

export function verifyPowSolution(challengeId?: string, solution?: string): boolean {
  if (config.POW_DIFFICULTY <= 0) return true;
  if (!challengeId || !solution) return false;
  const entry = challenges.get(challengeId);
  if (!entry || entry.used || entry.expiresAt <= Date.now()) return false;

  const prefix = '0'.repeat(entry.difficulty);
  const digest = crypto
    .createHash('sha256')
    .update(`${entry.nonce}:${solution}`)
    .digest('hex');

  if (!digest.startsWith(prefix)) return false;
  entry.used = true;
  return true;
}

// Helper for unit testing & deterministic checks
export function solvePowHash(nonce: string, difficulty: number): string {
  const prefix = '0'.repeat(difficulty);
  for (let i = 0; i < 5_000_000; i++) {
    const candidate = i.toString(36);
    const digest = crypto.createHash('sha256').update(`${nonce}:${candidate}`).digest('hex');
    if (digest.startsWith(prefix)) return candidate;
  }
  throw new Error('PoW search limit reached');
}
