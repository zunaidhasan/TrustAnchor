# TrustAnchor API Reference

All endpoints are served under `/api` with structured JSON responses.

## Operations
- `GET /api/health` — Liveness probe (`status`, `uptimeSec`).
- `GET /api/ready` — Readiness probe (SQLite connectivity & RPC cache stats).

## Authentication
- `POST /api/auth/register` — Create account (`name`, `email`, `password`). Returns 15m `accessToken` and sets `HttpOnly` rotating refresh cookie.
- `POST /api/auth/login` — Sign in with email/password.
- `POST /api/auth/refresh` — Rotate refresh cookie and issue a fresh short-lived `accessToken`.
- `POST /api/auth/logout` — Revoke refresh token family and clear cookie.
- `GET /api/auth/me` — Retrieve authenticated user profile (`Authorization: Bearer <jwt>`).

## Link Inspection & Shareable Reports
- `GET /api/pow/challenge` — Issue a lightweight single-use SHA-256 Proof-of-Work challenge.
- `POST /api/fetch-safe` — Inspect a URL safely. Requires `X-PoW-Challenge` and `X-PoW-Nonce` headers when `POW_DIFFICULTY > 0`.
- `POST /api/reports/share` — Store an expiring (24h default) redacted inspection report.
- `GET /api/reports/:id` — Retrieve a non-expired shared inspection report.

## Multi-Chain Blockchain & Wallet
- `GET /api/blockchain/info?chainId={ethereum|base|arbitrum|polygon|solana}&address={addr}` — Contract/mint details + GoPlus/RugCheck risk signals.
- `GET /api/blockchain/wallet?chainId={id}&address={wallet}&token={optional}` — Native and optional token balance.

## Workspace Sync (Authenticated)
- `GET /api/workspace` — Load synced watchlist, link history, and checklist.
- `PUT /api/workspace` — Save synced workspace data (validated via Zod).
