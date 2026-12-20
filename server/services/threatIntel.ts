import https from 'node:https';
import tls from 'node:tls';
import { config } from '../config.ts';
import type { RiskFinding, ThreatIntelCheck, TlsCertificateInfo } from '../../shared/types.ts';

const PROTECTED_BRANDS = [
  'google.com', 'apple.com', 'microsoft.com', 'amazon.com', 'paypal.com',
  'github.com', 'stripe.com', 'coinbase.com', 'binance.com', 'kraken.com',
  'metamask.io', 'phantom.app', 'uniswap.org', 'ethereum.org', 'solana.com',
  'ledger.com', 'trezor.io', 'opensea.io', 'cloudflare.com', 'dropbox.com',
  'netflix.com', 'chase.com', 'wellsfargo.com', 'bankofamerica.com',
];

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function registrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

function normalizeHomoglyphs(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/rn/g, 'm');
}

export function detectTyposquatting(hostname: string): RiskFinding | null {
  const cleanHost = hostname.toLowerCase();
  const base = registrableDomain(cleanHost);
  if (PROTECTED_BRANDS.includes(base)) return null;

  const normalizedHost = normalizeHomoglyphs(cleanHost);
  const label = base.split('.')[0] || '';
  const normalizedLabel = normalizeHomoglyphs(label);
  const hostTokens = normalizedHost.split(/[.-]+/).filter(Boolean);

  for (const brand of PROTECTED_BRANDS) {
    const brandLabel = brand.split('.')[0] || '';
    if (brandLabel.length < 4 || label.length < 4) continue;

    // Exact or homoglyph-normalized brand name stuffed inside a subdomain or unrelated domain
    if (
      (cleanHost.includes(brandLabel) ||
        normalizedHost.includes(brandLabel) ||
        hostTokens.includes(brandLabel)) &&
      base !== brand
    ) {
      const disguised = !cleanHost.includes(brandLabel);
      return {
        level: 'warn',
        label: disguised
          ? `Lookalike brand impersonation (${brand})`
          : `Possible brand impersonation (${brand})`,
        detail: disguised
          ? `This address uses lookalike characters resembling "${brandLabel}" and is not hosted on ${brand}.`
          : `This address contains "${brandLabel}" but is not hosted on ${brand}. Verify the sender carefully.`,
        technical: `Hostname "${cleanHost}" vs official "${brand}"${disguised ? ` (normalized: "${normalizedHost}")` : ''}`,
      };
    }

    // Close edit distance (1–2 character typosquat like paypa1 / g00gle / metmask)
    const dist = Math.min(levenshtein(label, brandLabel), levenshtein(normalizedLabel, brandLabel));
    if (dist > 0 && dist <= (brandLabel.length >= 7 ? 2 : 1)) {
      return {
        level: 'warn',
        label: `Looks similar to ${brand}`,
        detail: `The domain spelling is very close to "${brand}". Double-check every letter before signing in.`,
        technical: `Edit distance ${dist} from "${brandLabel}"`,
      };
    }
  }
  return null;
}

export function inspectTlsCertificate(
  hostname: string,
  pinnedIp: string,
  port = 443,
  timeoutMs = 3500
): Promise<TlsCertificateInfo> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result: TlsCertificateInfo) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = tls.connect(
      {
        host: pinnedIp,
        port,
        servername: hostname,
        rejectUnauthorized: true,
        timeout: timeoutMs,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol() || undefined;
          const validTo = cert?.valid_to;
          const validFrom = cert?.valid_from;
          const daysRemaining = validTo
            ? Math.floor((new Date(validTo).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : undefined;
          socket.end();
          done({
            valid: socket.authorized,
            issuer:
              typeof cert?.issuer?.O === 'string'
                ? cert.issuer.O
                : typeof cert?.issuer?.CN === 'string'
                ? cert.issuer.CN
                : Array.isArray(cert?.issuer?.CN)
                ? cert.issuer.CN[0]
                : undefined,
            subject: typeof cert?.subject?.CN === 'string' ? cert.subject.CN : undefined,
            validFrom,
            validTo,
            daysRemaining,
            protocol,
          });
        } catch (err) {
          socket.destroy();
          done({ valid: false, error: err instanceof Error ? err.message : 'TLS read error' });
        }
      }
    );

    socket.on('timeout', () => {
      socket.destroy();
      done({ valid: false, error: 'TLS handshake timed out' });
    });
    socket.on('error', (err) => {
      socket.destroy();
      done({ valid: false, error: err.message });
    });
  });
}

function fetchJsonWithTimeout(
  urlStr: string,
  options: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; timeoutMs?: number } = {}
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: 443,
        path: parsed.pathname + parsed.search,
        method: options.method || 'GET',
        timeout: options.timeoutMs ?? 3500,
        headers: {
          'User-Agent': 'TrustAnchor-SafetyCheck/1.0',
          ...(options.body ? { 'Content-Length': String(Buffer.byteLength(options.body)) } : {}),
          ...(options.headers || {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
          if (data.length > 256_000) req.destroy();
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, json: JSON.parse(data) as Record<string, unknown> });
          } catch {
            resolve({ status: res.statusCode || 0, json: null });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function checkGoPlusPhishing(targetUrl: string): Promise<ThreatIntelCheck> {
  try {
    const endpoint = `https://api.gopluslabs.io/api/v1/phishing_site?url=${encodeURIComponent(targetUrl)}`;
    const { json } = await fetchJsonWithTimeout(endpoint, { timeoutMs: 3500 });
    const result = json?.result as { phishing_site?: number } | undefined;
    if (result && typeof result.phishing_site === 'number') {
      if (result.phishing_site === 1) {
        return {
          provider: 'GoPlus Phishing',
          status: 'flagged',
          detail: 'Reported as a phishing or wallet-drainer site.',
        };
      }
      return {
        provider: 'GoPlus Phishing',
        status: 'clean',
        detail: 'Not flagged in GoPlus phishing feed.',
      };
    }
    return { provider: 'GoPlus Phishing', status: 'unavailable', detail: 'No verdict returned.' };
  } catch {
    return { provider: 'GoPlus Phishing', status: 'unavailable', detail: 'Service timed out or unreachable.' };
  }
}

async function checkUrlHaus(targetUrl: string): Promise<ThreatIntelCheck> {
  try {
    const body = `url=${encodeURIComponent(targetUrl)}`;
    const { json } = await fetchJsonWithTimeout('https://urlhaus-api.abuse.ch/v1/url/', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeoutMs: 3500,
    });
    const status = String(json?.query_status || '');
    if (status === 'ok') {
      const threat = String(json?.threat || 'malware distribution');
      return {
        provider: 'URLHaus (abuse.ch)',
        status: 'flagged',
        detail: `Known malicious URL (${threat}).`,
      };
    }
    if (status === 'no_results') {
      return {
        provider: 'URLHaus (abuse.ch)',
        status: 'clean',
        detail: 'Not listed in URLHaus malware feed.',
      };
    }
    return { provider: 'URLHaus (abuse.ch)', status: 'unavailable', detail: 'Unexpected feed response.' };
  } catch {
    return { provider: 'URLHaus (abuse.ch)', status: 'unavailable', detail: 'Service timed out or unreachable.' };
  }
}

async function checkGoogleSafeBrowsing(targetUrl: string): Promise<ThreatIntelCheck> {
  if (!config.GOOGLE_SAFE_BROWSING_API_KEY) {
    return {
      provider: 'Google Safe Browsing',
      status: 'not-configured',
      detail: 'Optional key not configured on this server.',
    };
  }
  try {
    const endpoint = `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(config.GOOGLE_SAFE_BROWSING_API_KEY)}`;
    const payload = JSON.stringify({
      client: { clientId: 'trustanchor', clientVersion: '1.0.0' },
      threatInfo: {
        threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE'],
        platformTypes: ['ANY_PLATFORM'],
        threatEntryTypes: ['URL'],
        threatEntries: [{ url: targetUrl }],
      },
    });
    const { json } = await fetchJsonWithTimeout(endpoint, {
      method: 'POST',
      body: payload,
      headers: { 'Content-Type': 'application/json' },
      timeoutMs: 3500,
    });
    const matches = Array.isArray(json?.matches) ? json.matches : [];
    if (matches.length > 0) {
      return {
        provider: 'Google Safe Browsing',
        status: 'flagged',
        detail: 'Flagged for malware or phishing.',
      };
    }
    return {
      provider: 'Google Safe Browsing',
      status: 'clean',
      detail: 'No matches found.',
    };
  } catch {
    return { provider: 'Google Safe Browsing', status: 'unavailable', detail: 'API request failed.' };
  }
}

export async function runThreatIntelChecks(targetUrl: string): Promise<ThreatIntelCheck[]> {
  return Promise.all([
    checkGoPlusPhishing(targetUrl),
    checkUrlHaus(targetUrl),
    checkGoogleSafeBrowsing(targetUrl),
  ]);
}
