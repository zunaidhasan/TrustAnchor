# Changelog

All notable changes to TrustAnchor are documented here following Keep a Changelog and Semantic Versioning.

## [1.0.0] - 2026-12-20

### Added
- SQLite persistence (`node:sqlite`) with WAL mode, foreign keys, and versioned SQL migrations
- Zod-validated modular Express routers (`auth`, `links`, `chain`, `workspace`, `health`)
- Short-lived HS256 access JWTs with rotating refresh tokens and family reuse revocation
- Proof-of-Work challenge (`GET /api/pow/challenge`) protecting public link inspections
- Structured Pino JSON logger with strict URL, token, cookie, email, and password redaction
- Live threat-intelligence integrations: GoPlus Phishing, URLHaus, optional Google Safe Browsing
- Typosquatting/homograph detection and pinned TLS certificate inspection
- Multi-chain RPC failover + TTL cache supporting Ethereum, Base, Arbitrum, Polygon, and Solana
- GoPlus EVM token security signals and RugCheck Solana SPL risk summaries
- Recursive nested-redirect tracking URL cleaner with one-click Link Inspector handoff
- Watchlist tags, CSV export, and on-demand balance-change alerts
- Expiring privacy-redacted shareable inspection reports (24h TTL)
- Offline-capable PWA support (`vite-plugin-pwa`, manifest, PNG icons, install prompt, offline indicator)
- Trust & Privacy view documenting data handling, retention, Terms of Service, and "what we never do"
- Vitest security test suite, GitHub Actions CI + CodeQL, Dependabot, Dockerfile, and docker-compose.yml
