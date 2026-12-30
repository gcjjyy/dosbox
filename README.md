# DOSBOX-R web service

This React Router application runs [DOSBox-R](https://github.com/gcjjyy/dosbox-r)
in a dedicated browser worker. Set
`DOS_ROOT` to the server directory that should appear as C. The browser reads
one directory at a time and fetches file contents in blocks of up to 128 KiB.
The default DOS shell runs `C:\AUTOEXEC.BAT` when present.

## Run

Use Linux and Node.js 22.13 or later. Start with a dedicated directory containing
only material that can be visible to every visitor. Public reads include all
non-hidden regular files in this tree. Keep credentials, the web project and
backups outside the directory. Symlinks are excluded.

1. Copy `.env.example` to `.env` if setting up a new installation. Set an
   absolute `DOS_ROOT`, a strong `DOSBOX_ADMIN_PASSWORD` and a random
   `SESSION_SECRET` of at least 32 characters.
2. Run `npm ci` followed by `npm run dev` for development.
3. For production use `npm run build` and `pm2 start ecosystem.config.cjs`.
   The supplied PM2 configuration reads `.env`. When starting directly, pass
   the variables in the process environment and run `npm start`.

Keep HTTPS enabled in production for secure cookies and AudioWorklet.
Reverse proxies must forward the Range header and keep 206, 412 and 416
responses intact. Set `DOSBOX_PUBLIC_ORIGIN` behind a proxy that changes Host.

## Personal accounts

Use the toolbar’s **계정 및 동기화** dialog to register or sign in. The
personal cookie is independent of the administrator cookie. The service
keeps one private compressed C drive overlay per account. Use **계정에 저장**
or turn on **계정에 자동 저장**. A second device restores the latest committed
overlay on sign-in or reload. Accounts stay signed in for up to 30 days.
When a signed-in tab regains focus it compares the save revision and
alerts you to another device’s changes without downloading the save or
replacing your running DOS session. If another tab signs out or switches
accounts, the previous session closes in other signed-in tabs. Save changes
and export edited floppies in each tab before signing out. The service
also rejects stale tab requests to download saves, sign out or delete an
account. An empty account can import an existing browser save on explicit
request. Signing out leaves the browser save in place.

The private data directory defaults to `~/.local/share/dosbox/accounts`.
To choose another location set `DOSBOX_ACCOUNT_DIR` to an absolute path outside
the project and the DOS root. The service account must own the directory
with mode 0700. Use SQLite-aware backups. The database contains password
verifiers, session digests and private saves. Serve over HTTPS, configure
`DOSBOX_PUBLIC_ORIGIN` to the exact public origin and have the reverse proxy
replace the incoming `X-Real-IP` with the remote address. Set
`DOSBOX_TRUST_REAL_IP=1` only when direct access is blocked and the proxy
overwrites this header. Without this setting the IP rate limits are shared.

The service accepts up to 16 MiB compressed per account, 10,000 entries and
256 MiB declared expanded size. The global payload quota is 1 GiB by default.
Set `DOSBOX_ACCOUNT_QUOTA_BYTES` to change it. A stale ETag rejects a concurrent
save. Back up the current changes in the account dialog before reloading to
retrieve the other device’s copy. There is no automatic merge. A reset deletes
the saved overlay for all devices. Account deletion requires the password
and revokes all of its sessions. Guest browser data remains separate.

## Storage and refresh

* The shared directory is the base layer. New files and edits appear on the
  next DOS lookup after metadata expires (five seconds by default). Use
  Ctrl+F4 or **설정 → C 드라이브 → 목록 새로고침** to invalidate metadata,
  then refresh the listing in the DOS program.
  Reopen changed files. A local edit can hide a changed server file.
* The toolbar's browser save button persists changed files, empty folders and
  deletions in IndexedDB. Enable automatic saving in settings for periodic
  snapshots of changes. Wait for the write before closing a tab. Reload to
  restore. Deleting browser state explicitly resets the private layer.
* Older localStorage save ZIPs load automatically. A successful IndexedDB
  save replaces the old record. Keep copies of important data. Saves belong
  to a browser profile and origin. They stay local until you explicitly import them into a personal account.
* An authenticated administrator can import software, remove folders and
  publish the entire current overlay to the shared directory. Review the
  confirmation and maintain backups. Publication can overwrite newer files.
  Multiple writes are applied individually. Failed writes cancel pending
  deletions. Successful writes remain in place.
* The VM copies a whole file on its first modification. Large writes depend
  on available browser memory and quota. The restore budget is 256 MiB.
  Admin uploads additionally limit individual files to 64 MiB and the
  number of entries to 2,000.

## Local disks, Korean DOS and controls

* Choose **디스크 이미지 관리** to insert IMG or IMZ floppies in A or B and
  mount an ISO as read-only D. Download any changed floppy as IMG before
  ejecting or reloading. Images stay local. Files copied onto C may be saved.
  At the built-in DOS prompt, `BOOT -L A` starts a bootable disk inserted
  in A. Save first. An external OS cannot use the remote directory drive.
  The built-in DOS supports Korean CP949 short names on FAT floppies.
  The stem allows eight encoded bytes and the extension allows three.
* DOS starts with CP949. Set **설정 → DOS 문자셋** to CP437 for Western line art.
  Use **DOS 문자 입력** to send text composed by a Korean input method.
  Enter runs the command. Programs that draw their own graphics or read raw
  key scans may need their own language support. The interface font is
  independent of the emulated VGA font.
* Press the speaker button to enable sound. **설정 → 음량** controls the
  playback level from 0 to 100% on this device. The audio worklet receives
  samples directly from the emulator worker and reports how many frames it
  has played, even during a temporary pause in the browser UI.
  If audio cuts out under load, increase **설정 → 소리 버퍼** from the
  default 25 ms to 75 or 100 ms. This adds playback latency and takes
  effect on the next boot. Save your work before reloading.
* Under **설정 → 실행 속도, 테두리, 게임패드 및 키 매핑**, select a gamepad
  profile and optional autofire. These settings take effect at the next
  boot. Save your work and export any edited disk before reloading.
* Use the same settings panel for pause, acceleration and plain keyboard
  bindings from DOSBox-X .map files. This mapping lasts until reload.
  Standard gamepads are polled when the DOS canvas has focus.
  Press Ctrl+F10 to capture the mouse for relative motion. Escape releases it.
  The service detects connected CP437 borders in Korean text mode. Disable
  **CP437 테두리 자동 감지** for strict CP949 decoding.
* When the canvas has focus, hold F11 or F12 and press P to capture a PNG,
  C for settings, O or D for media, F for full screen, Delete to send
  Ctrl+Alt+Delete, or =, - and Left to raise, lower or reset CPU cycles.
  The browser or OS may reserve some keys. Ctrl+F12 or `DOSCONFIG` opens
  Rust-DOS settings in the canvas. F2 exports the configuration locally.
  In **Display**, changing the aspect ratio fits the picture inside the
  selected resolution. Selecting a different scaling filter changes the
  browser's image rendering. In **Drives**, use B on a bootable floppy
  from an idle DOS prompt. Removing a floppy opens the web disk manager
  so you can export edits first. Ctrl+Shift+F12 toggles performance
  statistics.

## Engine and tests

The application ships the browser SDK in `app/vendor/dosbox-r/` and its
matching worker, WASM, engine source archive and notices in
`public/dosbox-r/`. These are sufficient for a standalone web build.
The engine is a patched Rust-DOS build targeting a subset of DOSBox-X
behavior. For the supported settings see the DOSBox-R project's
`docs/config.md`. Full DOSBox-X hardware and Korean DOS compatibility
remain unverified.

After making changes in a sibling DOSBox-R checkout, run these commands.

```sh
(cd ../dosbox-r && ./build.sh)
npm run sync:engine
npm run typecheck
npm test
npm run build
```

Use `npm run sync:engine -- /path/to/dist` for another checkout. Distribute
the matching source archive and notices with the WASM. The combined WASM
is distributed under GPL-3.0-or-later as detailed in
[`SOURCE.txt`](public/dosbox-r/SOURCE.txt). The audio worklet,
touch, keyboard, settings, authentication and management APIs belong to
this service. No DOS applications are bundled with it.

The Korean web controls use a [Noto Sans KR](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanskr)
subset distributed with its [font license](public/fonts/OFL.txt). When adding
Korean UI text, regenerate the WOFF2 from the original variable font with
`python3 scripts/subset-korean.py 'NotoSansKR[wght].ttf'` using Python
and `fonttools[woff]`. The font applies to the web interface only.

To run a production browser smoke test after building, use Node 22 and
Chromium. The test creates an isolated server root and a temporary browser
profile. It covers legacy saves, IndexedDB, automatic saving and cancelling
or confirming administrator publication.

```sh
npm install --no-save --no-package-lock playwright-core@1.60.0
npx playwright-core install chromium
node --test --test-concurrency=1 scripts/smoke-dosbox-r.cjs scripts/smoke-accounts.cjs
```
