# Kymera Browser Features

A consolidated feature list with practical notes.

## Core Browsing
- Multi-tab interface (Electron webviews) with isolated sessions.
- Omnibox: URL or search (DuckDuckGo default).
- Start page with centered search bar.
- Basic navigation: back, forward, reload.
- Page title & favicon tracking per tab.
- View Source shortcut (Ctrl/Cmd+U) opens `view-source:` tab.

## Page Utilities
- Save Page As… (context menu) – prompts for destination path with sanitized filename.
- Print… – Custom PDF preview pipeline using offscreen window + `printToPDF`.
- View Source – triggers renderer request to open source read-only view.
- Developer Tools toggle (context + menu) with fallback chain to ensure reliability.

## Permissions & Prompts
- Geolocation prompt (per-origin decisions remembered) – overlay UI.
- Notifications prompt with request coalescing and per-origin allow/deny.
- Pop-up blocker prompt (remember decision) + allowlist for Google auth flows.
- Insecure TLS certificate interstitial + per-host bypass (session only, gated by setting).

## Downloads
- Download manager: progress %, speed, received/total bytes, ETA estimation.
- Persisted history (latest 100) in user data.
- System notifications localized when download completes.

## Internationalization
- 20+ languages supported via lazy-loaded translation bundles.
- Dynamic in-app language switching without restart.
- Fallback chain with robust normalization (e.g., zh-CN / zh-TW handling).

## Security / UX Enhancements
- Sandboxed webviews with context isolation.
- Controlled IPC surface (whitelist of handlers).
- Explicit permission dialogues (never silent grants for sensitive APIs).
- TLS info inspection (cipher, protocol, certificate chain) via IPC.

## Printing & PDF
- Offscreen print-to-PDF generation returning data URL.
- Embedded PDF viewer tab with internal routing (`kymera://pdf?src=...`).

## Updates
- Auto-update support through `electron-updater` generic feed (env-configured URL).
- Background download, install on quit.
- Renderer receives lifecycle events (available, progress, downloaded, error).

## Logging
- Adjustable log level (debug/info/warn/error).
- In-memory recent log retrieval for diagnostics.

## Planned / Roadmap
- WalletConnect v2 integration.
- EVM provider injection (MetaMask style) with permission modal.
- Unified permission management UI.
- Vault (credentials manager) autofill & save prompts expansion.
- Extended PDF viewer controls (zoom, save, print dialog integration).

---
See `ARCHITECTURE.md` for subsystem details and `ROADMAP.md` for future direction.
