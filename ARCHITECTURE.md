# Kymera Browser Architecture

This document provides a deep-dive into the internal structure of Kymera Browser.

## High-Level Overview

Kymera is an Electron + TypeScript desktop browser focused on:
- Minimal core UI (tabs + omnibox + start page)
- Explicit permission mediation (geolocation, notifications, pop‑ups, TLS bypass)
- Progressive i18n (lazy loaded language packs)
- Extensible Web3 surface (EIP‑1193 injection scaffold + WalletConnect provider plumbing)
- User‑friendly utilities (Save Page As, Print preview via PDF, Downloads manager, Auto‑updates)

```
┌────────────────────────────────────────────────────────────┐
│                    Main Process (Electron)                 │
│  Window lifecycle • Menus • Permissions • Downloads • TLS  │
│  Auto updater • IPC bridge • Context menus • PDF printer   │
└───────────────▲────────────────────────────────────────────┘
                │ IPC (secure, channel + payload filtering)
┌───────────────┴────────────────────────────────────────────┐
│                    Renderer (React UI)                     │
│  Tabs • Omnibox • Overlays (prompts) • Settings • i18n      │
│  Downloads panel • Notifications history • PDF viewer      │
└───────────────▲────────────────────────────────────────────┘
                │ webview tag (isolated sessions per tab)
┌───────────────┴────────────────────────────────────────────┐
│                 Webview (Sandboxed Content)                │
│  Real site context + injected preloads (activity hooks)    │
│  Future: wallet/provider injection                         │
└────────────────────────────────────────────────────────────┘
```

## Directory Layout

```
src/
  main/        Electron main process logic
  preload/     Preload scripts (main window + webview)
  renderer/    React application (UI + state + overlays)
  renderer/ui  React components (App, Settings, Downloads, PDF, Notifications)
  renderer/locales  Lazy loaded translation JSON resources
```

## Main Process Responsibilities

| Concern | Implementation Highlights |
|---------|---------------------------|
| Window / State | `BrowserWindow` + `electron-window-state` restore size/position |
| Menus & Context Menu | Dynamic translations, context actions: View Source, Save Page, Print, DevTools |
| Permissions | Custom mediation for: geolocation, notifications, pop‑ups, insecure TLS bypass |
| Downloads | Rich metadata tracking, persisted history, progress events to renderer |
| Printing | Offscreen hidden window -> `printToPDF` -> base64 Data URL for preview |
| Auto Update | `electron-updater` generic provider feed (env URL) |
| Logging | Ring buffer / IPC retrieval / level control |
| Security Tweaks | Certificate error interstitial + per‑host bypass allowlist |
| Client Hints & UA | Unified override for better site compatibility (e.g., Google auth) |

### Geolocation Flow
1. Site calls `navigator.geolocation.getCurrentPosition` inside a webview.
2. `session.setPermissionCheckHandler` returns `false` to force async request path.
3. `setPermissionRequestHandler` intercepts `geolocation` → checks stored per‑origin decision map.
4. If undecided: sends `geo:prompt` to renderer; stores callback in `pendingGeoRequests` keyed by origin.
5. User sees overlay (Allow / Deny). Decision persists in `locationOrigins`.
6. Renderer posts `geo:decision` → main resolves pending callback.

### Notifications Flow
Similar pattern—pending notifications coalesced and user can allow or deny with remembered per‑origin status.

### Popup Handling
- Tracks blocked attempts per origin; shows prompt with option to remember decision.
- Auto‑allow list for critical login flows (e.g., Google auth) to fix sign‑in interruptions.

### TLS Certificate Bypass
- On certificate error inside webview, renderer injects an interstitial page.
- User can “Proceed (unsafe)” which posts a bypass event; main stores host in ephemeral allowlist for session.

## Renderer (React) Architecture

Core component: `App.tsx` – orchestrates:
- Tab model + webview creation / lifecycle
- Overlays (notifications, geolocation, popups, vault, PDF preview)
- History list, download panel, omnibox commands, i18n reactive updates

### State Buckets
- Tabs (array: id, title, url, partition/private, loading status)
- Permissions maps (notifications, location) loaded from settings
- Overlay states (geo prompt, popup prompt, notification prompt, PDF preview metadata)
- Settings (language, theme, security prefs, downloads directory)

### i18n Strategy
- Minimal initial bundle (English only loaded if needed)
- `setupI18n(lang)` dynamically imports JSON module into runtime resource store.
- Language change triggers immediate `i18n.changeLanguage` and re-renders.

### PDF Print Preview
- Renderer requests main to generate PDF (base64 Data URL) via `print:toPdfDataUrl`.
- Displays inside embedded viewer (e.g., `<embed>` or custom canvas) before user prints or saves.

## Preload Scripts

- `preload/index.ts`: Exposes whitelisted IPC methods (settings read/save, notifications, downloads control, printing, devtools toggle, security APIs).
- Forwards main-originated events (`geo:prompt`, `download:*`, `updates:*`, etc.) via `window.postMessage` to isolate renderer logic.
- `preload/webview.ts`: Injected into each webview for e.g., activity signals, theme propagation, placeholder for upcoming Web3 provider injection.

## Settings & Persistence

Settings stored in userData path (JSON). Key groups:
- `language`, `theme`
- Permissions maps: `locationOrigins`, `notificationsOrigins`, `popupOrigins`
- Security: `allowCertBypass`, `logLevel`
- UX: `downloadsDir`, future: vault preferences / web3 wallets

## Downloads Subsystem
- Persists history up to 100 most recent items.
- Emits granular progress (bytes, %, speed, ETA) to renderer.
- Allows pause/resume/cancel (if supported by underlying item).

## Auto-Updater
- Uses generic provider; URL is injected via `KYMERA_UPDATES_URL` environment variable.
- Renderer polls state via IPC for UI badges.
- Auto-download on availability; installs on quit.

## Logging
- Adjustable log level (debug → error) via IPC.
- Ring buffer retrievable in Settings for diagnostics.

## Web3 Roadmap Hooks
- Placeholder EIP-1193 provider stub in preload for dapps.
- Planned integration: WalletConnect v2, MetaMask / EVM provider injection, permissioned site connection modal.

## Security Considerations
- ContextIsolation + sandbox for webviews.
- No `nodeIntegration` in untrusted contexts.
- Controlled set of IPC channels; arguments validated where applicable.
- Intentional explicit permission UX for sensitive APIs.

## Build & Packaging
- `webpack` bundles renderer (code splitting locales & vendor chunk).
- `tsc` compiles main + preload via separate tsconfigs.
- `electron-builder` packages Windows (x64, arm64) NSIS.

## Extension / Contribution Points
- Add new permission types: extend handler maps & overlay UI.
- Add new locales: drop `translation.json` under `renderer/locales/<lang>/` and map in `i18n.ts`.
- Inject Web3 providers: extend `preload/webview.ts` with secure EIP‑1193 implementation.

## Future Enhancements (Shortlist)
- Unified permission center (list + revoke decisions)
- Download item context menu (open in folder, copy path)
- Session management (incognito windows)
- Vault (password manager) full CRUD + autofill heuristics
- Theming (custom accents, dark/light auto follow OS changes live)

---
This document evolves; update when core subsystems change.
