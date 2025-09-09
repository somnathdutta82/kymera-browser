# Kymera Browser Roadmap

This roadmap is a living plan. Order reflects near-term priority but may shift.

## Near Term (0.2.x)
- Permission Center (UI listing granted/denied origins with revoke buttons)
- Download item actions: Open in folder, Copy path, Clear completed
- Geolocation polish: timeout messaging + retry prompt
- PDF viewer enhancements (zoom controls, save button, page thumbnails placeholder)
- Logging panel in Settings (filter by level, export logs)

## Mid Term (0.3.x)
- WalletConnect v2 integration (QR modal, session persistence)
- EIP-1193 provider injection (request/response queue + permission handshake)
- Vault MVP: Secure credential storage (encryption, autofill prompts, master password)
- Extension hooks for custom protocols (kymera://)
- Theme customization (accent selector, live OS theme follow)

## Longer Term (0.4.x+)
- Cross-platform packaging (macOS dmg, Linux AppImage / deb / rpm)
- Multi-window session management + private window mode
- Persistent profiles (separate cookie/indexedDB partitions)
- Basic extension API sandbox (limited WebExtensions subset or custom plugin model)
- Performance metrics dashboard (navigation timing per tab)

## Security / Hardening
- CSP injection for internal HTML surfaces
- Enhanced download reputation checking (hash lookups / warnings)
- Optional safe-browsing style blocklist integration
- Memory footprint monitoring (tab process stats)

## Observability
- Structured event telemetry (local only) with opt-in export
- State snapshot export for bug reports (permissions, tabs meta, logs)

## Internationalization
- Continuous localization pipeline (crowdsourced contributions)
- Right-to-left language support verification (Arabic, Hebrew) – add locales

## Stretch Ideas
- WASI sandbox runner for executing user scripts safely
- Built-in IPFS gateway selection and pinning UI
- Multi-chain Web3 abstraction (EVM + others) with unified permission surfaces

---
Contributions / feedback welcome. Open an issue referencing roadmap item to discuss scope.
