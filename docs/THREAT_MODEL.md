# Threat Model — TrustAnchor

## Assets Protected
- User account credentials (salted `scrypt` hashes in SQLite)
- Short-lived access JWTs (memory only) and refresh tokens (hashed in SQLite, rotated `HttpOnly` cookie)
- User-submitted URLs and parameters (never logged in full; redacted by default in shared reports)
- Host/cloud internal network from SSRF via the Link Inspector fetcher
- Client-side secrets (passwords, JWTs, SHA-256 inputs) which never leave the browser

## Trust Boundaries
1. **Browser ↔ Express API**: Untrusted input validated by Zod; rate-limited per IP and per user; CSRF origin checked on auth/cookie routes; PoW required on public link scans.
2. **Express API ↔ External URLs (Link Inspector)**: Strict scheme allow-list (`http:`, `https:`), credential-in-URL rejection, DNS validation of all records against IPv4/IPv6 private/loopback/CGNAT/link-local/metadata ranges, pinned socket IP to prevent DNS rebinding, max 4 redirects, 5s timeout, 512 KB cap, content-type sanitized preview only.
3. **Express API ↔ Third-Party Feeds & RPCs**: Bounded timeouts, graceful fallback when unavailable, optional keys kept exclusively in server `process.env`.
4. **Client-Side Local Tools**: Zero network calls in Password Lab, URL Cleaner, JWT Inspector, and Address Comparator.

## Residual Risks & Mitigations
- Automated third-party threat feeds can produce false negatives; UI presents explainable signals rather than absolute "100% safe" guarantees.
- Public RPC endpoints may rate-limit under heavy traffic; dedicated Alchemy/Helius URLs can be configured via `.env`.
- In production deployments, configure a persistent `JWT_SECRET` (32+ bytes) and serve behind TLS.
