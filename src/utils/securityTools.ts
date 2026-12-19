// Pure browser-side security & daily utility helpers (zero server upload)

export interface PasswordAuditResult {
  score: number; // 0-4
  label: 'Very Weak' | 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
  entropyBits: number;
  crackTimeLabel: string;
  suggestions: string[];
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    digit: boolean;
    symbol: boolean;
    noCommonPattern: boolean;
  };
}

const COMMON_WEAK_SUBSTRINGS = [
  'password', '123456', 'qwerty', 'admin', 'welcome', 'letmein', 'iloveyou', 'dragon', 'monkey', 'abc123', 'pass123', '111111',
];

function formatCrackTime(seconds: number): string {
  if (seconds < 1) return 'Instant';
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
  if (seconds < 31_536_000) return `${Math.round(seconds / 86400)} days`;
  const years = seconds / 31_536_000;
  if (years < 1000) return `${Math.round(years)} years`;
  if (years < 1_000_000) return `${Math.round(years / 1000)}K years`;
  if (years < 1_000_000_000) return `${Math.round(years / 1_000_000)}M years`;
  return 'Billions of years';
}

export function auditPassword(password: string): PasswordAuditResult {
  const lower = password.toLowerCase();
  const checks = {
    length: password.length >= 12,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    digit: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
    noCommonPattern: !COMMON_WEAK_SUBSTRINGS.some((sub) => lower.includes(sub)) && !/(.)\1{2,}/.test(password),
  };

  if (!password) {
    return {
      score: 0,
      label: 'Very Weak',
      entropyBits: 0,
      crackTimeLabel: 'Instant',
      suggestions: ['Enter a password to evaluate it locally in your browser.'],
      checks,
    };
  }

  let pool = 0;
  if (checks.lower) pool += 26;
  if (checks.upper) pool += 26;
  if (checks.digit) pool += 10;
  if (checks.symbol) pool += 32;
  if (pool === 0) pool = 10;

  let entropy = password.length * Math.log2(pool);
  if (!checks.noCommonPattern) entropy = Math.max(8, entropy - 18);
  if (password.length < 8) entropy = Math.min(entropy, 28);
  const entropyBits = Math.round(entropy);

  // Offline fast GPU hash estimate (~10 billion guesses/sec)
  const guesses = Math.pow(2, Math.min(entropyBits, 100));
  const crackTimeLabel = formatCrackTime(guesses / 10_000_000_000);

  let score = 0;
  if (entropyBits >= 35) score = 1;
  if (entropyBits >= 50) score = 2;
  if (entropyBits >= 70) score = 3;
  if (entropyBits >= 90 && checks.noCommonPattern) score = 4;

  const labels: PasswordAuditResult['label'][] = ['Very Weak', 'Weak', 'Fair', 'Strong', 'Very Strong'];
  const suggestions: string[] = [];
  if (password.length < 12) suggestions.push('Aim for at least 12–16 characters (length matters most).');
  if (!checks.upper || !checks.lower) suggestions.push('Mix uppercase and lowercase letters.');
  if (!checks.digit) suggestions.push('Add numbers to expand the character pool.');
  if (!checks.symbol) suggestions.push('Include symbols or switch to a 4–5 word passphrase.');
  if (!checks.noCommonPattern) suggestions.push('Avoid common words, keyboard patterns, or repeated characters.');
  if (suggestions.length === 0) suggestions.push('Great strength. Store it in a trusted password manager and avoid reusing it.');

  return { score, label: labels[score], entropyBits, crackTimeLabel, suggestions, checks };
}

export function generateRandomPassword(options: {
  length: number;
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}): string {
  let upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let lower = 'abcdefghijkmnopqrstuvwxyz';
  let digits = '23456789';
  if (!options.excludeAmbiguous) {
    upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    lower = 'abcdefghijklmnopqrstuvwxyz';
    digits = '0123456789';
  }
  const symbols = '!@#$%^&*-_=+?';

  const sets: string[] = [];
  if (options.upper) sets.push(upper);
  if (options.lower) sets.push(lower);
  if (options.digits) sets.push(digits);
  if (options.symbols) sets.push(symbols);
  if (sets.length === 0) sets.push(lower);

  const allChars = sets.join('');
  const length = Math.max(8, Math.min(64, options.length));
  const randomValues = new Uint32Array(length);
  crypto.getRandomValues(randomValues);

  const result: string[] = [];
  // Ensure at least one char from each selected set
  sets.forEach((set, idx) => {
    if (idx < length) {
      result.push(set[randomValues[idx] % set.length]);
    }
  });
  for (let i = result.length; i < length; i++) {
    result.push(allChars[randomValues[i] % allChars.length]);
  }
  // Fisher-Yates shuffle using CSPRNG
  const shuffleBytes = new Uint32Array(result.length);
  crypto.getRandomValues(shuffleBytes);
  for (let i = result.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.join('');
}

const PASSPHRASE_WORDS = [
  'anchor', 'atlas', 'beacon', 'breeze', 'bridge', 'canyon', 'cedar', 'cinder',
  'circle', 'clover', 'cobalt', 'compass', 'copper', 'coral', 'crisp', 'crystal',
  'dawn', 'delta', 'ember', 'falcon', 'fern', 'fjord', 'flint', 'forest',
  'frost', 'garden', 'glacier', 'granite', 'harbor', 'hazel', 'horizon', 'island',
  'ivory', 'jasper', 'juniper', 'lantern', 'larch', 'linden', 'lotus', 'maple',
  'marble', 'meadow', 'meridian', 'mineral', 'mirror', 'moss', 'nebula', 'north',
  'oak', 'oasis', 'ocean', 'olive', 'onyx', 'orbit', 'orchard', 'osprey',
  'pebble', 'pine', 'planet', 'plaza', 'prism', 'quartz', 'quiet', 'rapids',
  'raven', 'reef', 'ridge', 'ripple', 'river', 'saffron', 'sand', 'sierra',
  'silver', 'skyline', 'slate', 'solace', 'sparrow', 'spruce', 'starlight', 'stone',
  'summit', 'sunrise', 'thistle', 'thunder', 'timber', 'topaz', 'trail', 'tulip',
  'tundra', 'valley', 'velvet', 'verbena', 'vista', 'voyage', 'walnut', 'willow',
];

export function generatePassphrase(wordCount: number, separator: string, includeNumber: boolean): string {
  const count = Math.max(3, Math.min(8, wordCount));
  const randomValues = new Uint32Array(count + 1);
  crypto.getRandomValues(randomValues);
  const words = Array.from({ length: count }, (_, idx) => {
    const w = PASSPHRASE_WORDS[randomValues[idx] % PASSPHRASE_WORDS.length];
    return w.charAt(0).toUpperCase() + w.slice(1);
  });
  if (includeNumber) {
    words.push(String((randomValues[count] % 90) + 10));
  }
  return words.join(separator);
}

// URL Tracking Parameter Cleaner
const TRACKING_EXACT = new Set([
  'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'yclid', 'ttclid', 'twclid',
  'mc_cid', 'mc_eid', 'igshid', 'si', 'spm', 'ref', 'ref_', 'feature', 'mkt_tok',
  'hsenc', 'hsmi', '_hsenc', '_hsmi', '_ga', '_gl', 's', 't', 'ck_subscriber_id',
]);

export function cleanTrackingUrl(rawInput: string): {
  valid: boolean;
  original: string;
  cleaned: string;
  removed: string[];
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, original: '', cleaned: '', removed: [], error: 'Paste a URL to clean.' };
  }
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(normalized);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { valid: false, original: trimmed, cleaned: '', removed: [], error: 'Only http:// and https:// URLs are supported.' };
    }
    const removed: string[] = [];
    for (const key of Array.from(url.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || lower.startsWith('hsa_') || TRACKING_EXACT.has(lower)) {
        removed.push(key);
        url.searchParams.delete(key);
      }
    }
    // Amazon clean path shorthand (/dp/ASIN)
    if (/(^|\.)amazon\./i.test(url.hostname)) {
      const asinMatch = url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (asinMatch) {
        url.pathname = `/dp/${asinMatch[1]}`;
      }
    }
    return {
      valid: true,
      original: trimmed,
      cleaned: url.toString(),
      removed,
    };
  } catch {
    return { valid: false, original: trimmed, cleaned: '', removed: [], error: 'Could not parse that link.' };
  }
}

// Local JWT Decoder (strictly client-side, never uploaded)
export interface DecodedJwt {
  valid: boolean;
  error?: string;
  header?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  signaturePresent?: boolean;
  expired?: boolean;
  expiresAt?: string;
  issuedAt?: string;
}

function base64UrlDecode(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function decodeJwtLocal(token: string): DecodedJwt {
  const trimmed = token.trim();
  if (!trimmed) return { valid: false };
  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'A JWT must have three dot-separated segments (header.payload.signature).' };
  }
  try {
    const header = JSON.parse(base64UrlDecode(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(base64UrlDecode(parts[1])) as Record<string, unknown>;
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = typeof payload.exp === 'number' ? payload.exp : undefined;
    const iat = typeof payload.iat === 'number' ? payload.iat : undefined;
    return {
      valid: true,
      header,
      payload,
      signaturePresent: parts[2].length > 0,
      expired: exp !== undefined ? exp < nowSec : undefined,
      expiresAt: exp !== undefined ? new Date(exp * 1000).toLocaleString() : undefined,
      issuedAt: iat !== undefined ? new Date(iat * 1000).toLocaleString() : undefined,
    };
  } catch {
    return { valid: false, error: 'Could not decode token header or payload as valid Base64URL JSON.' };
  }
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Spreadsheet-safe CSV export helper (mitigates formula injection)
function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function safeExternalHref(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

export const DEFAULT_CHECKLIST_ITEMS = [
  { id: 'mfa-email', category: 'Accounts', label: 'Enable two-factor authentication on your primary email' },
  { id: 'unique-passwords', category: 'Accounts', label: 'Use unique passwords for banking, email, and exchanges' },
  { id: 'recovery-codes', category: 'Backups', label: 'Store 2FA recovery codes offline in a safe place' },
  { id: 'wallet-verify', category: 'Crypto', label: 'Compare the first and last 6 characters before signing transfers' },
  { id: 'revoke-approvals', category: 'Crypto', label: 'Review and revoke unused token spending approvals monthly' },
  { id: 'software-updates', category: 'Devices', label: 'Install latest OS, browser, and password manager updates' },
  { id: 'link-check', category: 'Browsing', label: 'Inspect shortened or unexpected links before clicking' },
  { id: 'backup-321', category: 'Backups', label: 'Confirm important personal files have an encrypted backup' },
];
