import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import type { LinkInspectionResult, RedirectHop, RiskFinding, SecurityHeaderCheck } from '../../shared/types.ts';
import { detectTyposquatting, inspectTlsCertificate, runThreatIntelChecks } from './threatIntel.ts';

const SUSPICIOUS_TLDS = new Set(['zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'xyz', 'top', 'click', 'work', 'support', 'buzz']);
const SHORTENER_HOSTS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'rb.gy', 'cutt.ly', 'shorturl.at']);
const MAX_REDIRECT_HOPS = 4;
const MAX_RESPONSE_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 5000;

export function isPrivateOrDisallowedIp(rawIp: string): boolean {
  if (!rawIp) return true;
  const ip = rawIp.trim().toLowerCase();

  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrDisallowedIp(mapped);
    return true;
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b, c] = parts;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && c === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(ip)) return true;
    if (ip.startsWith('ff')) return true;
    if (ip.startsWith('64:ff9b:')) return true; // NAT64 prefix
    return false;
  }

  return true;
}

export function analyzeUrlHeuristics(parsed: URL): RiskFinding[] {
  const findings: RiskFinding[] = [];
  const host = parsed.hostname.toLowerCase();

  if (parsed.protocol === 'https:') {
    findings.push({
      level: 'pass',
      label: 'Encrypted HTTPS connection',
      detail: 'Traffic between your browser and the site is encrypted in transit.',
      technical: `Scheme: ${parsed.protocol}`,
    });
  } else {
    findings.push({
      level: 'warn',
      label: 'Unencrypted HTTP link',
      detail: 'Anyone on the same Wi-Fi or network path could read or tamper with data sent to this site.',
      technical: `Scheme: ${parsed.protocol}`,
    });
  }

  if (parsed.username || parsed.password) {
    findings.push({
      level: 'block',
      label: 'Embedded credentials in URL',
      detail: 'Links with an "@" before the domain are frequently used to disguise the real website.',
    });
  }

  const bareHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bareHost)) {
    findings.push({
      level: 'warn',
      label: 'Raw IP address instead of domain name',
      detail: 'Legitimate services almost always use a recognizable domain name.',
      technical: `Host: ${bareHost}`,
    });
  }

  if (host.includes('xn--')) {
    findings.push({
      level: 'warn',
      label: 'Internationalized (Punycode) domain',
      detail: 'This domain uses non-Latin characters that can visually mimic trusted brands.',
      technical: `ASCII host: ${host}`,
    });
  }

  if (SHORTENER_HOSTS.has(host)) {
    findings.push({
      level: 'warn',
      label: 'Link shortener detected',
      detail: 'Review the final expanded destination below before entering credentials or downloading files.',
      technical: `Shortener host: ${host}`,
    });
  }

  const tld = host.split('.').pop() || '';
  if (SUSPICIOUS_TLDS.has(tld)) {
    findings.push({
      level: 'warn',
      label: `Higher-risk domain ending (.${tld})`,
      detail: 'This extension is commonly seen in phishing campaigns. Verify you recognize the sender.',
      technical: `TLD: .${tld}`,
    });
  }

  const typo = detectTyposquatting(host);
  if (typo) findings.push(typo);

  const trackingKeys = Array.from(parsed.searchParams.keys()).filter((k) =>
    /^(utm_|hsa_|fbclid|gclid|msclkid|mc_eid|ref|igshid|si$)/i.test(k)
  );
  if (trackingKeys.length > 0) {
    findings.push({
      level: 'warn',
      label: `Contains ${trackingKeys.length} tracking parameter${trackingKeys.length > 1 ? 's' : ''}`,
      detail: 'Tracking IDs can reveal where you clicked from. You can remove them in Quick Tools.',
      technical: `Keys: ${trackingKeys.slice(0, 8).join(', ')}`,
    });
  }

  return findings;
}

function resolveAndValidateHost(hostname: string): Promise<{ address: string; family: number }> {
  return new Promise((resolve, reject) => {
    const bare = hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(bare)) {
      if (isPrivateOrDisallowedIp(bare)) return reject(new Error(`PRIVATE_IP:${bare}`));
      return resolve({ address: bare, family: net.isIPv6(bare) ? 6 : 4 });
    }
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err || !addresses || addresses.length === 0) return reject(new Error('DNS_FAILED'));
      for (const entry of addresses) {
        if (isPrivateOrDisallowedIp(entry.address)) return reject(new Error(`PRIVATE_IP:${entry.address}`));
      }
      resolve({ address: addresses[0].address, family: addresses[0].family });
    });
  });
}

function safeFetchPinned(
  parsed: URL,
  pinnedIp: string,
  pinnedFamily: number
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        timeout: FETCH_TIMEOUT_MS,
        headers: {
          'User-Agent': 'TrustAnchor-LinkInspector/1.0',
          Accept: 'application/json,text/html,text/plain;q=0.8,*/*;q=0.1',
          Host: parsed.host,
        },
        lookup: (_hostname, _opts, cb) => {
          cb(null, pinnedIp, pinnedFamily);
        },
      },
      (proxyRes) => {
        const chunks: Buffer[] = [];
        let total = 0;
        proxyRes.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total <= MAX_RESPONSE_BYTES) {
            chunks.push(chunk);
          } else {
            proxyRes.destroy();
          }
        });
        const finish = () => {
          resolve({
            status: proxyRes.statusCode || 0,
            headers: proxyRes.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        };
        proxyRes.on('end', finish);
        proxyRes.on('close', finish);
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('TIMEOUT'));
    });
    req.on('error', reject);
    req.end();
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSafePageMeta(html: string): { title?: string; description?: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).slice(0, 140) : undefined;
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1]).slice(0, 240) : undefined;
  return { title, description };
}

function auditSecurityHeaders(headers: http.IncomingHttpHeaders, isHttps: boolean): SecurityHeaderCheck[] {
  const defs = [
    { name: 'HTTPS Strict Transport (HSTS)', headerKey: 'strict-transport-security', advice: isHttps ? 'Prevents accidental downgrade to HTTP.' : 'Only applies over HTTPS.' },
    { name: 'Content Security Policy (CSP)', headerKey: 'content-security-policy', advice: 'Limits scripts and origins the page may run.' },
    { name: 'Clickjacking Protection', headerKey: 'x-frame-options', advice: 'Stops other sites from embedding this page in hidden frames.' },
    { name: 'MIME-Sniffing Protection', headerKey: 'x-content-type-options', advice: 'Forces browsers to obey the declared content type.' },
    { name: 'Referrer Privacy Policy', headerKey: 'referrer-policy', advice: 'Reduces URL details leaked to third-party links.' },
  ];
  return defs.map((d) => {
    const val = headers[d.headerKey];
    const str = Array.isArray(val) ? val.join(', ') : typeof val === 'string' ? val : undefined;
    return { ...d, present: Boolean(str), value: str ? str.slice(0, 180) : undefined };
  });
}

export async function inspectLink(rawUrl: string): Promise<LinkInspectionResult> {
  const id = crypto.randomUUID();
  const checkedAt = new Date().toISOString();
  const trimmed = rawUrl.trim();

  let currentUrl = trimmed;
  if (!/^https?:\/\//i.test(currentUrl) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(currentUrl)) {
    currentUrl = `https://${currentUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(currentUrl);
  } catch {
    return {
      id,
      url: trimmed,
      finalUrl: trimmed,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 400,
      redirects: [],
      securityHeaders: [],
      threatIntel: [],
      findings: [{ level: 'block', label: 'Malformed URL', detail: 'This address could not be parsed as a valid link.' }],
      explanation: 'Enter a properly formatted http:// or https:// URL.',
    };
  }

  const findings = analyzeUrlHeuristics(parsed);
  const redirects: RedirectHop[] = [];

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      id,
      url: trimmed,
      finalUrl: parsed.href,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 400,
      redirects,
      securityHeaders: [],
      threatIntel: [],
      findings: [
        {
          level: 'block',
          label: `Blocked protocol (${parsed.protocol})`,
          detail: 'Only http:// and https:// web links are allowed.',
        },
      ],
      explanation: 'Non-web schemes are blocked to prevent local file or device access.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      id,
      url: trimmed,
      finalUrl: parsed.href,
      checkedAt,
      safe: false,
      riskLevel: 'blocked',
      status: 403,
      redirects,
      securityHeaders: [],
      threatIntel: [],
      findings,
      explanation: 'Blocked because the link embeds login credentials, a common phishing technique.',
    };
  }

  const start = Date.now();
  let lastIp = '';

  try {
    let response: { status: number; headers: http.IncomingHttpHeaders; body: string } | null = null;

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const resolved = await resolveAndValidateHost(parsed.hostname);
      lastIp = resolved.address;

      const resp = await safeFetchPinned(parsed, resolved.address, resolved.family);
      if (resp.status >= 300 && resp.status < 400 && resp.headers.location) {
        redirects.push({ url: parsed.href, status: resp.status, resolvedIp: resolved.address });
        if (hop === MAX_REDIRECT_HOPS) throw new Error('TOO_MANY_REDIRECTS');
        const nextUrl = new URL(resp.headers.location, parsed.href);
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          throw new Error('UNSAFE_REDIRECT_PROTOCOL');
        }
        parsed = nextUrl;
        continue;
      }

      response = resp;
      break;
    }

    if (!response) throw new Error('NO_RESPONSE');

    const responseTimeMs = Date.now() - start;
    const contentType = String(response.headers['content-type'] || 'unknown');
    const securityHeaders = auditSecurityHeaders(response.headers, parsed.protocol === 'https:');
    const missingHeaders = securityHeaders.filter((h) => !h.present).length;

    const [threatIntel, tlsInfo] = await Promise.all([
      runThreatIntelChecks(parsed.href),
      parsed.protocol === 'https:'
        ? inspectTlsCertificate(parsed.hostname, lastIp, Number(parsed.port) || 443)
        : Promise.resolve(undefined),
    ]);

    if (redirects.length > 0) {
      const originHost = new URL(currentUrl).hostname.toLowerCase();
      const finalHost = parsed.hostname.toLowerCase();
      findings.push({
        level: originHost !== finalHost ? 'warn' : 'pass',
        label:
          originHost !== finalHost
            ? `Redirects to another domain (${finalHost})`
            : `Same-domain redirect (${redirects.length} hop${redirects.length > 1 ? 's' : ''})`,
        detail:
          originHost !== finalHost
            ? `Followed ${redirects.length} redirect hop${redirects.length > 1 ? 's' : ''} before reaching ${finalHost}.`
            : `Stayed on ${finalHost}.`,
      });
    }

    const flaggedThreat = threatIntel.find((t) => t.status === 'flagged');
    if (flaggedThreat) {
      findings.unshift({
        level: 'block',
        label: `Flagged by ${flaggedThreat.provider}`,
        detail: flaggedThreat.detail,
      });
    }

    if (tlsInfo) {
      if (!tlsInfo.valid) {
        findings.push({
          level: 'warn',
          label: 'TLS certificate issue',
          detail: tlsInfo.error || 'Could not confirm a trusted certificate chain.',
        });
      } else if (tlsInfo.daysRemaining !== undefined && tlsInfo.daysRemaining < 14) {
        findings.push({
          level: 'warn',
          label: `Certificate expires in ${tlsInfo.daysRemaining} days`,
          detail: `Issued by ${tlsInfo.issuer || 'unknown issuer'}.`,
        });
      }
    }

    if (missingHeaders >= 4) {
      findings.push({
        level: 'warn',
        label: 'Limited browser security headers',
        detail: `${5 - missingHeaders} of 5 standard protection headers were returned.`,
      });
    } else {
      findings.push({
        level: 'pass',
        label: 'Standard security headers present',
        detail: `${5 - missingHeaders} of 5 recommended protection headers are enabled.`,
      });
    }

    // Content-type safe preview handling
    let safeData: unknown;
    let pageTitle: string | undefined;
    let pageDescription: string | undefined;
    const lowerCt = contentType.toLowerCase();
    if (lowerCt.includes('application/json')) {
      try {
        safeData = JSON.parse(response.body);
      } catch {
        safeData = { preview: response.body.slice(0, 600) };
      }
    } else if (lowerCt.includes('text/html')) {
      const meta = extractSafePageMeta(response.body);
      pageTitle = meta.title;
      pageDescription = meta.description;
      safeData = {
        contentType: 'text/html',
        title: pageTitle || 'Untitled page',
        description: pageDescription || 'No meta description provided.',
      };
    } else if (lowerCt.startsWith('text/plain')) {
      safeData = { preview: response.body.slice(0, 600) };
    } else {
      safeData = { notice: `Binary or non-text content (${contentType.split(';')[0]}) omitted for safety.` };
    }

    const hasBlock = findings.some((f) => f.level === 'block');
    const hasWarn = findings.some((f) => f.level === 'warn');
    const riskLevel: 'low' | 'caution' | 'blocked' = hasBlock ? 'blocked' : hasWarn ? 'caution' : 'low';

    return {
      id,
      url: trimmed,
      finalUrl: parsed.href,
      checkedAt,
      safe: !hasBlock,
      riskLevel,
      resolvedIp: lastIp,
      status: response.status,
      contentType,
      responseTimeMs,
      contentLength: Buffer.byteLength(response.body, 'utf8'),
      pageTitle,
      pageDescription,
      tls: tlsInfo,
      threatIntel,
      redirects,
      securityHeaders,
      findings,
      data: safeData,
      explanation: hasBlock
        ? 'Caution: this destination triggered a high-risk safety or threat-intelligence block.'
        : hasWarn
        ? 'Public destination fetched safely. Review the cautions noted below before interacting.'
        : 'Public destination verified cleanly across heuristic, TLS, and threat-intelligence checks.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('PRIVATE_IP:')) {
      const blockedIp = msg.slice('PRIVATE_IP:'.length);
      return {
        id,
        url: trimmed,
        finalUrl: parsed.href,
        checkedAt,
        safe: false,
        riskLevel: 'blocked',
        resolvedIp: blockedIp,
        status: 403,
        redirects,
        securityHeaders: [],
        threatIntel: [],
        findings: [
          ...findings,
          {
            level: 'block',
            label: 'Private or internal network blocked',
            detail: `Resolved to ${blockedIp}, which belongs to a local, private, or cloud-metadata address range.`,
          },
        ],
        explanation: 'Request stopped automatically because it resolves to a private or internal network address.',
      };
    }

    if (msg === 'UNSAFE_REDIRECT_PROTOCOL') {
      return {
        id,
        url: trimmed,
        finalUrl: parsed.href,
        checkedAt,
        safe: false,
        riskLevel: 'blocked',
        resolvedIp: lastIp || undefined,
        status: 403,
        redirects,
        securityHeaders: [],
        threatIntel: [],
        findings: [
          ...findings,
          { level: 'block', label: 'Unsafe redirect blocked', detail: 'Target attempted to redirect to a non-HTTP scheme.' },
        ],
        explanation: 'Blocked a redirect targeting a disallowed protocol.',
      };
    }

    if (msg === 'DNS_FAILED') {
      return {
        id,
        url: trimmed,
        finalUrl: parsed.href,
        checkedAt,
        safe: false,
        riskLevel: 'blocked',
        status: 404,
        redirects,
        securityHeaders: [],
        threatIntel: [],
        findings: [
          ...findings,
          { level: 'block', label: 'Domain could not be resolved', detail: `DNS lookup failed for ${parsed.hostname}.` },
        ],
        explanation: 'The domain name does not exist or could not be reached via DNS.',
        error: 'Host unreachable',
      };
    }

    return {
      id,
      url: trimmed,
      finalUrl: parsed.href,
      checkedAt,
      safe: false,
      riskLevel: 'caution',
      resolvedIp: lastIp || undefined,
      status: 504,
      redirects,
      securityHeaders: [],
      threatIntel: [],
      findings: [
        ...findings,
        {
          level: 'warn',
          label: msg === 'TIMEOUT' ? 'Connection timed out' : msg === 'TOO_MANY_REDIRECTS' ? 'Too many redirects' : 'Could not fetch destination',
          detail: msg === 'TOO_MANY_REDIRECTS' ? `Exceeded the ${MAX_REDIRECT_HOPS}-hop redirect limit.` : 'The destination server did not respond within 5 seconds.',
        },
      ],
      explanation: 'Unable to complete the live inspection for this link.',
      error: msg || 'Connection failed',
    };
  }
}
