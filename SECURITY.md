# Security Policy

## Supported Versions
Pre-release (0.x) – security issues patched on main; users should update to latest available build.

## Reporting a Vulnerability
Report privately via issue marked with SECURITY or (preferably) email (to be added). Do not open public exploit details before a fix is available.
Provide:
- Affected version / commit
- Reproduction steps
- Impact assessment (data exfiltration, RCE possibility, etc.)
- Suggested mitigation (if any)

## Scope
- Electron main & preload code
- IPC surfaces / permission handling
- Download handling / file system writes
- Settings persistence & secrets (future vault)

Out of scope (for now):
- Third-party dependencies' internal logic (report upstream where applicable)
- User-installed external applications

## Security Design Principles
- Least privilege: No `nodeIntegration` in untrusted webviews.
- Context isolation across boundaries.
- Explicit permission prompts (never silent grants for geolocation, notifications, popups, TLS bypass).
- Sanitization: Filenames, user-supplied origins, printable text lengths.
- Sandboxed offscreen window for PDF generation.

## Known Hardening Gaps (Open Items)
- No code signing (Windows SmartScreen reputation may warn).
- No encryption yet for stored credentials (vault not finalized).
- Limited validation depth for some IPC payloads (expand schema checks).
- No CSP consolidation for injected interstitial pages.

## Recommended User Practices
- Keep application updated (auto-updater enabled by default).
- Avoid bypassing TLS warnings unless absolutely necessary.
- Review permission decisions periodically (future Permission Center feature).

## Dependency Management
- Regular `npm audit` + selective dependency updates.
- Electron version kept current for security patches.

## Disclosure Process
1. Triage within 48h.
2. Fix + prepare patched release.
3. Public advisory (CHANGELOG + release notes) after availability of fix.

## Future Enhancements
- Encrypted secure storage (OS keychain integration) for vault secrets.
- Optional transparency log for permission grants.
- Automated static analysis (ESLint security ruleset, dependency diff scanning).

---
Security contributions welcome—open a private report first.
