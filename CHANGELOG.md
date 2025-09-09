# Changelog
All notable changes to this project will be documented here.

The format is inspired by Keep a Changelog and adheres to Semantic Versioning (as of 1.0.0 – currently pre-1.0).

## [0.1.0] - 2025-09-09
### Added
- Core browser shell: tabs, omnibox, start page.
- Save Page As (context menu) with filename sanitization.
- Print to PDF preview pipeline (offscreen window + data URL rendering).
- Developer Tools robust toggle (context menu & fallback logic).
- Geolocation permission flow with per-origin persistent decisions.
- Notifications permission prompt and batching.
- Popup blocker with prompt + remember decision; Google auth allowlist.
- TLS certificate error interstitial + per-host session bypass.
- Download manager (progress, speed, ETA, history persistence, i18n notifications).
- Auto-update integration (`electron-updater`) with generic feed configuration.
- Lazy-loaded internationalization (20+ languages) with real-time switching.
- Logging subsystem with adjustable level & retrieval IPC.
- Security utilities: TLS info inspection IPC, allowed insecure hosts list management.

### Changed
- Geolocation handler now always prompts even if global toggle was previously false (improves UX for first-time users).
- i18n dynamic loader refactored for instant language updates.

### Fixed
- Gmail sign-in ERR_ABORTED via modern UA + client hints + popup allowance.
- DevTools occasional failure to open inside webviews by adding multi-strategy fallback.
- Language switch not reflecting until restart (now immediate via `setupI18n`).

### Security
- Ensured sandbox + context isolation for webviews and offscreen print window.

### Notes
Pre-1.0: APIs and internal IPC channels may change without deprecation period.

---
