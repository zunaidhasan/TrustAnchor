# TrustAnchor

**A lightweight, privacy-first daily safety & crypto toolkit.**

TrustAnchor combines the everyday checks people normally scatter across five opaque sites into one calm, self-hostable workspace:

- **Link Inspector** — Safely expand redirects, check TLS certificate validity, detect typosquatting/Punycode lookalikes, inspect browser security headers, and query live GoPlus Phishing, URLHaus, and optional Google Safe Browsing feeds.
- **Chain & Wallet** — Verify contracts and automated risk signals (GoPlus EVM + RugCheck Solana) across **Ethereum, Base, Arbitrum, Polygon, and Solana**, check wallet balances, convert Wei/Gwei/ETH/Lamports, and track watchlist tags & balance-change alerts.
- **Password Lab (100% Client-Side)** — Generate passwords and passphrases using `crypto.getRandomValues()`, audit strength locally, compare addresses/checksums to catch clipboard swaps, and compute SHA-256 hashes offline.
- **Quick Tools (100% Client-Side)** — Recursively unwrap and clean tracking URLs (`utm_*`, `fbclid`, `gclid`, nested redirect links), decode JWTs privately, and track a personal security checklist.
- **Offline PWA Support** — Installable on desktop and mobile; all client-side tools work completely offline.

## Architecture

```
Browser (React 19 + Vite PWA + Tailwind v4)
 ├── Local-only (Zero Network): Password Lab, URL Cleaner, JWT Inspector, SHA-256
 └── Express API Server (TypeScript + Zod + Pino + Security Headers/CSP/CORS)
      ├── SQLite (node:sqlite WAL + versioned migrations)
      │    └── users, refresh_tokens (rotating), workspaces, shared_reports (TTL)
      ├── Hardened Link Inspector (DNS-pinned SSRF guard + TLS + Threat Intel)
      └── Multi-Chain RPC Manager (Failover + Health Tracking + TTL Cache)
           └── Ethereum · Base · Arbitrum · Polygon · Solana + GoPlus + RugCheck
```

## Quick Start (Self-Host)

```bash
cp .env.example .env
npm install
npm run dev
```

For production:

```bash
npm run build
npm start
```

Or with Docker:

```bash
cp .env.example .env
docker compose up --build -d
```

## Scripts

- `npm run dev` — Run Express + Vite dev server on port 3000
- `npm run typecheck` — Strict TypeScript verification
- `npm test` — Run Vitest security and utility test suite
- `npm run build` — Build frontend PWA + bundled server (`dist/server.cjs`)
- `npm start` — Run production server

## Documentation

- [Threat Model](docs/THREAT_MODEL.md)
- [API Reference](docs/API.md)
- [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)

## License

MIT — see [LICENSE](LICENSE).
