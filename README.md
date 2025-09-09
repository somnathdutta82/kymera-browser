# Kymera Browser

Minimalist, security-aware, Web3‑ready desktop browser built with **Electron + TypeScript + React**.

> Status: Core browsing + permissions + i18n complete. Web3 provider & WalletConnect integration planned (see [ROADMAP](ROADMAP.md)).

---

## ✨ Key Highlights
- Multi‑tab webview architecture with isolation
- Save Page As, Print (custom PDF preview), View Source
- Robust DevTools toggle (fallback strategies)
- Geolocation / Notifications / Pop‑up permission overlays
- TLS certificate interstitial & per‑host bypass (session only)
- Download manager (speed, ETA, history, notifications)
- Auto‑updates via generic feed (`electron-updater`)
- 20+ languages, lazy‑loaded, instant switching
- Logging + security utilities (TLS info inspector)
- Web3 scaffold (EIP‑1193 injection hook + WalletConnect placeholders)

---

## 📦 Installation / Run
```powershell
npm install
npm start
```
Starts a development build (compiles main + preload + renderer then launches Electron).

### Watch Mode
```powershell
npm run dev
```
Concurrent watchers (main / preload / renderer) + live reload.

### Windows Installers (x64 & ARM64)
```powershell
npm run dist:win
```
Artifacts appear under `dist/` (NSIS installers + unpacked directories).

---

## 🧱 Architecture Snapshot
See full details in [ARCHITECTURE](ARCHITECTURE.md).

```
Main (permissions, downloads, updates, menus)
 └─ Preload (secure IPC surface)
   └─ Renderer (React UI + overlays + i18n)
     └─ Webviews (sandboxed site contexts)
```

---

## 🗂 Documentation
| Topic | Doc |
|-------|-----|
| Features Overview | [FEATURES](FEATURES.md) |
| Internal Design | [ARCHITECTURE](ARCHITECTURE.md) |
| Contributing Guide | [CONTRIBUTING](CONTRIBUTING.md) |
| Security Policy | [SECURITY](SECURITY.md) |
| Planned Work | [ROADMAP](ROADMAP.md) |
| Change History | [CHANGELOG](CHANGELOG.md) |

---

## 🌐 Internationalization
Lazy loaded locale bundles (20+). Adding a locale requires a translation file + loader entry. See `renderer/i18n.ts` and [CONTRIBUTING](CONTRIBUTING.md).

---

## 🔐 Security Posture
- Context isolation + sandboxed webviews
- Explicit permission prompts (no silent grants)
- Filename & origin sanitization
- TLS inspection + controlled bypass
More in [SECURITY](SECURITY.md).

---

## 🧪 Development Notes
- Renderer bundled with Webpack (code-splitting locale chunks)
- Main & preload compiled by separate TypeScript configs
- Assets copied via `scripts/copyAssets.cjs`
- Auto-update feed URL provided by `KYMERA_UPDATES_URL` env var (generic provider)

---

## 🛣 Roadmap Summary
Upcoming: Permission Center, WalletConnect v2, EIP‑1193 provider, Vault, extended platform packaging. Full list in [ROADMAP](ROADMAP.md).

---

## 🤝 Contributing
Please read [CONTRIBUTING](CONTRIBUTING.md) for guidelines, coding standards, and PR checklist.

---

## 📄 License
MIT License – see `LICENSE` (to be added if not present).

---

Enjoy building with Kymera. Feedback & contributions welcome!