# CLAUDE.md

This file provides guidance to Claude Code when working in this repository.

## What This App Is

Single-tenant React Router v7 SSR TypeScript service. DOSBox-R boots the
public tree in `DOS_ROOT` inside a dedicated worker. A private browser overlay
captures writes. A shared admin password unlocks publishing changes.

## Project Structure & Module Organization

UI lives in `app/components/`, routes in `app/routes/` and shared logic in
`app/lib/`. Tests sit beside the code. The DOSBox-R SDK is vendored under
`app/vendor/dosbox-r/` and runtime assets under `public/dosbox-r/`. Update
both together with `npm run sync:engine` after building the sibling project.
See README.md for development and deployment requirements.

## Commands

```bash
npm install
npm run dev         # React Router dev server at http://localhost:5173
npm run build       # production build in build/
npm start           # react-router-serve ./build/server/index.js
npm run typecheck   # react-router typegen && tsc
npm run test        # vitest run
npm run test:watch
```

## Required Env

`.env` is gitignored.

- `PORT` defaults to 5301 in production.
- `DOS_ROOT` defaults to `~/dos`.
- `DOSBOX_ADMIN_PASSWORD` is the shared admin password.
- `SESSION_SECRET` must be at least 32 characters.

## Architecture

- `app/lib/dos-config.ts` supplies the configuration at `/dosbox.conf`.
- `app/lib/dos-emulator.ts` connects the browser SDK, input and AudioWorklet.
- The worker queries `/api/dos/fs` for one listing or file range at a time.
  Keep Range reads versioned. Avoid recursive disk discovery.
- `app/lib/dos-fs.server.ts` implements the drive endpoint.
  `app/lib/dos-paths.ts` validates paths and anchors Linux directory handles.
- `app/lib/dos-overlay.ts` serializes private file changes, deletions and
  directories. `app/lib/user-state.ts` stores them in IndexedDB and supports
  legacy localStorage saves. Retain backward compatibility.
- Authenticated `/api/save` validates and applies an overlay to DOS_ROOT.
  The public drive endpoint only reads.

## Coding Style & Naming Conventions

Use strict TypeScript and React function components. Match local style:
two-space indentation, semicolons, named exports for shared helpers, and
descriptive camelCase identifiers. Use the `~/*` alias for `app/*` imports.
Keep server-only code in `*.server.ts` modules and out of client components.
Route types come from generated `./+types/<route>` modules.

## Testing Guidelines

Vitest is the test runner. Add focused tests beside changed logic using the
existing `*.test.ts` pattern, for example `app/routes/api.dos.fs.test.ts`. Prefer small
unit tests for path safety, payload validation, key mapping, options, and
drive behavior. Run `npm run test`; run `npm run typecheck` after route or
import changes.

## Commit & Pull Request Guidelines

Recent commits use Conventional Commit style with scopes, such as
`fix(dosbox): ...`, `feat(vkb): ...`, and `chore(scripts): ...`. Keep messages
imperative and specific. Pull requests should describe the user-visible change,
note tests run, link related issues or docs, and include screenshots for UI
changes. If you manually bump `package.json`, the pre-commit hook should skip
its own patch bump.

## Input Notes

Map physical and virtual keyboard input to browser code strings in
`app/lib/dos-input.ts`. Use normalized canvas coordinates and release held
inputs on blur. Ctrl+F4 invalidates cached drive metadata.

## Deployment

Production runs with pm2 using `ecosystem.config.cjs`, app name `dosbox`, and
nginx proxy config in `nginx/dosbox.gcjjyy.dev.conf`. Standard deploy on
`pcnhost`:

```bash
cd ~/lab/dosbox
git fetch origin
git reset --hard origin/main
npm install
npm run build
pm2 restart dosbox
```

## Git Hooks

`core.hooksPath` is repo-local `.githooks`. The pre-commit hook can bump patch
versions automatically unless the commit already changes the `version` field.
