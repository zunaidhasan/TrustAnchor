# Contributing to TrustAnchor

Thank you for helping make everyday web and crypto safety more transparent and accessible.

## Development Workflow

1. Fork and clone the repository.
2. Copy `.env.example` to `.env` if you want to configure optional RPC or threat-intel keys.
3. Install dependencies: `npm install`.
4. Start development server: `npm run dev`.
5. Before opening a PR, run:
   - `npm run typecheck`
   - `npm test`
   - `npm run build`

## Code Principles

- Keep client-side privacy tools (Password Lab, JWT Inspector, URL Cleaner, SHA-256) strictly zero-network.
- Never add logging of raw URLs, credentials, cookies, or tokens.
- Validate every new API route input with Zod.
- Accompany security or parsing changes with unit tests in `tests/`.
