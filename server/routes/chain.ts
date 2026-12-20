import { Router } from 'express';
import { z } from 'zod';
import { createRateLimiter } from '../middleware/security.ts';
import { lookupBlockchainInfo, lookupWalletBalance } from '../services/blockchain.ts';
import type { ChainId } from '../../shared/types.ts';

export const chainRouter = Router();

const chainLimiter = createRateLimiter({ name: 'chain', maxPerIp: 60, maxPerUser: 120, windowMs: 60_000 });

const ChainIdEnum = z.enum(['ethereum', 'base', 'arbitrum', 'polygon', 'solana']);

function resolveChainId(inputChainId?: string, legacyChain?: string): ChainId | null {
  if (inputChainId) {
    const parsed = ChainIdEnum.safeParse(inputChainId.toLowerCase());
    if (parsed.success) return parsed.data;
  }
  if (legacyChain === 'Solana') return 'solana';
  if (legacyChain === 'EVM') return 'ethereum';
  return null;
}

chainRouter.get('/info', chainLimiter, async (req, res) => {
  const chainId = resolveChainId(
    typeof req.query.chainId === 'string' ? req.query.chainId : undefined,
    typeof req.query.chain === 'string' ? req.query.chain : undefined
  );
  const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';

  if (!chainId || !address) {
    res.status(400).json({ success: false, message: 'Valid chainId and address are required.' });
    return;
  }

  try {
    const data = await lookupBlockchainInfo(chainId, address);
    res.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('INVALID_ADDRESS:')) {
      res.status(400).json({ success: false, message: msg.slice('INVALID_ADDRESS:'.length) });
      return;
    }
    res.status(502).json({
      success: false,
      message: 'Could not reach public RPC gateways right now. Please retry shortly.',
    });
  }
});

chainRouter.get('/wallet', chainLimiter, async (req, res) => {
  const chainId = resolveChainId(
    typeof req.query.chainId === 'string' ? req.query.chainId : undefined,
    typeof req.query.chain === 'string' ? req.query.chain : undefined
  );
  const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';

  if (!chainId || !address) {
    res.status(400).json({ success: false, message: 'Valid chainId and wallet address are required.' });
    return;
  }

  try {
    const data = await lookupWalletBalance(chainId, address, token || undefined);
    res.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('INVALID_ADDRESS:')) {
      res.status(400).json({ success: false, message: msg.slice('INVALID_ADDRESS:'.length) });
      return;
    }
    res.status(502).json({
      success: false,
      message: 'Unable to fetch wallet balance right now. Please retry shortly.',
    });
  }
});
