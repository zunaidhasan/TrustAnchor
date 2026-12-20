# Security Policy

## Reporting a Vulnerability

Please do **not** open public GitHub issues for security vulnerabilities.

Instead, report issues privately via GitHub Security Advisories or the maintainer contact listed in your deployment's `SECURITY` configuration. Include:
- Affected endpoint or component
- Steps to reproduce (or minimal PoC)
- Impact assessment

## Response Targets

- Initial acknowledgment: within 48 hours
- Triage & fix plan: within 5 business days
- Coordinated disclosure after a patched release is available

## Scope & Core Safeguards

TrustAnchor enforces:
- DNS-pinned SSRF protection across IPv4/IPv6 private, loopback, CGNAT, and cloud-metadata ranges
- Max 4 redirect hops, 5s request timeout, and 512 KB response size limit
- Zero server-side execution of fetched HTML/JS
- 100% client-side Password Lab, JWT decoding, SHA-256 hashing, and URL cleaning
- Salted `scrypt` password hashing, short-lived HS256 JWTs, and rotating refresh tokens with reuse revocation
- Redacted structured logging (never logs full submitted URLs, passwords, emails, or tokens)
