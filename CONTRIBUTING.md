# Contributing to Kymera Browser

Thanks for your interest in contributing! This guide explains how to set up your environment, propose changes, and follow project conventions.

## Quick Start
```powershell
npm install
npm start
```
The above builds main + preload + renderer then launches Electron.
For iterative development:
```powershell
npm run dev
```
This runs concurrent watchers for main, preload, and renderer plus Electron reload.

## Repository Structure
```
src/
  main/      Main process logic (permissions, downloads, updates, menus)
  preload/   Preload scripts (secure IPC surface)
  renderer/  React UI (tabs, settings, overlays, i18n)
```

## Coding Standards
- TypeScript everywhere (no implicit any).
- Prefer small pure helpers over inline complex logic.
- Keep main process side-effect ordering predictable (permission handlers before window load where applicable).
- Avoid spreading unrelated responsibilities into a single file—add modules when a concern grows.

## IPC Guidelines
- Channel names: `namespace:action` (e.g., `print:toPdfDataUrl`).
- Validate / coerce inputs; never execute arbitrary code passed from renderer.
- Avoid exposing full `webContents` objects to renderer contexts.

## Internationalization (i18n)
- Add translation key only after English source string is stable.
- Update all existing locale JSONs or leave untranslated key (they fall back to English).
- Register new locale loader in `renderer/i18n.ts` dynamicLoaders map.

## Adding a New Permission Type
1. Extend permission maps in settings (e.g., `getActiveSettings`).
2. Update `setPermissionRequestHandler` logic in `main.ts`.
3. Add overlay component / state in `App.tsx` (pattern after geolocation or notifications).
4. Persist decisions in a `*Origins` map keyed by origin.

## Downloads Enhancements
- All metadata updates should emit progress event with formatted and raw fields.
- Keep history bounded (currently 100 items) to prevent userData bloat.

## Logging
- Use `logger.debug/info/warn/error(namespace, message, meta?)` (extend logger if needed).
- Avoid logging PII or secrets (URLs sanitized where required).

## Commit Messages
Format suggestions:
```
feat(downloads): add pause/resume button
fix(geo): prompt even when global toggle disabled
refactor(i18n): isolate language normalization
chore(build): bump electron version
```

## Branching Model
- `main` (or `master`): stable branch.
- Feature branches: `feat/<short-name>`.
- Bugfix branches: `fix/<short-name>`.

## Pull Requests
- Describe problem, solution approach, and any trade-offs.
- Link issues when applicable.
- Include screenshots / GIFs for UI changes.
- Run lint/typecheck locally (CI will also run `npm run typecheck`).

## Tests
Currently limited; contributions adding unit or integration tests (e.g., permission decision reducers) are welcome. Suggest using Jest + ts-jest (future addition).

## Security Considerations
- Never enable `nodeIntegration` in untrusted webviews.
- Maintain `contextIsolation: true`.
- Validate user-supplied paths (downloads, Save As) and sanitize filenames.

## Release Process
1. Bump version in `package.json` (semver).
2. Update `CHANGELOG.md`.
3. Build artifacts: `npm run dist:win`.
4. Verify signing / installer behavior (if codesigning added later).
5. Push tag: `git tag vX.Y.Z && git push --tags`.

## Adding a Locale
1. Copy `renderer/locales/en/translation.json` to new folder (e.g., `it`).
2. Translate values (keep JSON keys consistent).
3. Add dynamic loader entry in `i18n.ts`.
4. (Optional) Add menu labels for main process (see `L()` dictionary in `main.ts`).

## Roadmap Contributions
See `ROADMAP.md`. Open an issue to discuss before large-scale refactors.

## Code Review Checklist
- [ ] New IPC channels validated
- [ ] No blocking sync file I/O on hot paths (except small settings reads)
- [ ] i18n keys consistent and present
- [ ] Permissions decisions persisted if needed
- [ ] Logging adequate for debugging failures
- [ ] No regression in build size (avoid large vendor additions without discussion)

## Getting Help
Open an issue with reproduction steps, environment details, and logs (if relevant).

Welcome aboard! 🚀
