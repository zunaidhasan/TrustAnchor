import { describe, expect, it } from 'vitest';
import { isPrivateOrDisallowedIp, analyzeUrlHeuristics } from '../server/services/linkInspector.ts';
import { detectTyposquatting } from '../server/services/threatIntel.ts';
import { issuePowChallenge, solvePowHash, verifyPowSolution } from '../server/services/pow.ts';
import { hashPassword, verifyPassword, signAccessJwt, verifyAccessJwt } from '../server/services/auth.ts';
import {
  auditPassword,
  cleanTrackingUrl,
  decodeJwtLocal,
  generatePassphrase,
  generateRandomPassword,
} from '../src/utils/securityTools.ts';

describe('SSRF protection (isPrivateOrDisallowedIp)', () => {
  it('blocks loopback, private RFC1918, CGNAT, and cloud metadata IPv4 addresses', () => {
    expect(isPrivateOrDisallowedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrDisallowedIp('127.255.0.1')).toBe(true);
    expect(isPrivateOrDisallowedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrDisallowedIp('172.16.0.1')).toBe(true);
    expect(isPrivateOrDisallowedIp('172.31.255.254')).toBe(true);
    expect(isPrivateOrDisallowedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrDisallowedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrDisallowedIp('100.64.0.1')).toBe(true);
    expect(isPrivateOrDisallowedIp('0.0.0.0')).toBe(true);
    expect(isPrivateOrDisallowedIp('224.0.0.1')).toBe(true);
  });

  it('blocks IPv6 loopback, link-local, unique-local, and IPv4-mapped private addresses', () => {
    expect(isPrivateOrDisallowedIp('::1')).toBe(true);
    expect(isPrivateOrDisallowedIp('::')).toBe(true);
    expect(isPrivateOrDisallowedIp('fc00::1')).toBe(true);
    expect(isPrivateOrDisallowedIp('fd12:3456::1')).toBe(true);
    expect(isPrivateOrDisallowedIp('fe80::1')).toBe(true);
    expect(isPrivateOrDisallowedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrDisallowedIp('::ffff:169.254.169.254')).toBe(true);
  });

  it('allows legitimate public IPv4 and IPv6 addresses', () => {
    expect(isPrivateOrDisallowedIp('1.1.1.1')).toBe(false);
    expect(isPrivateOrDisallowedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrDisallowedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrDisallowedIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('URL heuristics & typosquatting detection', () => {
  it('flags embedded credentials and unencrypted HTTP links', () => {
    const findings = analyzeUrlHeuristics(new URL('http://user:pass@example.com/login'));
    expect(findings.some((f) => f.level === 'block')).toBe(true);
    expect(findings.some((f) => f.label.toLowerCase().includes('http'))).toBe(true);
  });

  it('detects typosquatted and brand-stuffed lookalike domains', () => {
    expect(detectTyposquatting('paypa1-login.xyz')).not.toBeNull();
    expect(detectTyposquatting('coinbase-support.example.com')).not.toBeNull();
    expect(detectTyposquatting('paypal.com')).toBeNull();
    expect(detectTyposquatting('ethereum.org')).toBeNull();
  });
});

describe('Proof-of-Work challenge verification', () => {
  it('accepts a valid single-use solution and rejects replay', () => {
    const chal = issuePowChallenge();
    const sol = solvePowHash(chal.nonce, chal.difficulty);
    expect(verifyPowSolution(chal.challengeId, sol)).toBe(true);
    expect(verifyPowSolution(chal.challengeId, sol)).toBe(false);
  });
});

describe('Password hashing & HS256 JWT verification', () => {
  it('hashes and verifies salted scrypt passwords', () => {
    const salt = '0123456789abcdef0123456789abcdef';
    const hash = hashPassword('CorrectHorseBattery9!', salt);
    expect(verifyPassword('CorrectHorseBattery9!', salt, hash)).toBe(true);
    expect(verifyPassword('WrongPassword!', salt, hash)).toBe(false);
  });

  it('signs and verifies short-lived HS256 access tokens and rejects tampering', () => {
    const { token } = signAccessJwt({
      id: 'user-1',
      email: 'a@b.com',
      name: 'Alice',
      createdAt: new Date().toISOString(),
    });
    const decoded = verifyAccessJwt(token);
    expect(decoded?.sub).toBe('user-1');
    const tampered = `${token.slice(0, -2)}xx`;
    expect(verifyAccessJwt(tampered)).toBeNull();
  });
});

describe('Client-side Password Lab & URL cleaner', () => {
  it('generates strong passwords and passphrases with expected entropy', () => {
    const pw = generateRandomPassword({
      length: 20,
      upper: true,
      lower: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    });
    expect(pw.length).toBe(20);
    expect(auditPassword(pw).score).toBeGreaterThanOrEqual(3);
    expect(auditPassword('password123').score).toBeLessThanOrEqual(1);
    const phrase = generatePassphrase(5, '-', true);
    expect(phrase.split('-').length).toBe(6);
  });

  it('recursively unwraps nested redirects and strips tracking params', () => {
    const wrapped = 'https://l.example.net/go?u=' + encodeURIComponent('https://www.example.com/post?utm_source=x&fbclid=abc&id=99');
    const res = cleanTrackingUrl(wrapped);
    expect(res.valid).toBe(true);
    expect(res.unwrapped).toBe(true);
    expect(res.cleaned).toBe('https://www.example.com/post?id=99');
  });

  it('decodes JWT claims locally without uploading', () => {
    const { token } = signAccessJwt({
      id: 'local-1',
      email: 'test@example.org',
      name: 'Tester',
      createdAt: new Date().toISOString(),
    });
    const decoded = decodeJwtLocal(token);
    expect(decoded.valid).toBe(true);
    expect(decoded.expired).toBe(false);
    expect(decoded.payload?.sub).toBe('local-1');
  });
});
