# Lumi Music

A real, cross-platform music player for **YouTube Music** and **Spotify**, with a dark-first liquid-glass interface, a warm ember accent (`#FF5A1F` / `#FF4500`, no pink), a One UI 9-style wave progress bar, Windows 11 OOBE-style ambient lighting, and installers for Windows, Android and iOS.

> **No demo songs.** The app ships with no hardcoded tracks, no fake libraries and no simulated sync. Every screen shows real data from real sources. When a source is not configured or YouTube/Spotify refuses a request, the app shows the exact error and a setup hint.

---

## What is real and what is not

| Area | Status |
| --- | --- |
| YouTube Music search, home feed, public playlist import | **Real** — `server/` uses `youtubei.js` (InnerTube), no API key needed. |
| YouTube Music stream playback | **Real pipeline** — backend resolves audio formats per quality and proxies the stream with range support; the web app plays it through a Web Audio graph. YouTube may answer `LOGIN_REQUIRED` ("confirm you're not a bot") for datacenter IPs; the app shows that error with a hint to set `YT_MUSIC_COOKIE` or run the backend from a home network. |
| YouTube Music private library sync | **Needs `YT_MUSIC_COOKIE`** on the backend (there is no official YT Music library API). Without it the app shows "YouTube Music public access" and imports playlists by URL. |
| Spotify OAuth (PKCE) import of playlists + saved songs | **Real** — `src/lib/spotify.ts` uses the Spotify Web API with PKCE; no client secret is stored. Needs a Spotify client ID. |
| Spotify in-app playback | **Real when available** — Spotify Web Playback SDK; Spotify requires **Premium** and the redirect URI registered in your Spotify app. Free accounts get a clear message; import still works. |
| Google sign-in | **Real OAuth** via the backend (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`). Used for the Lumi profile and cross-device settings sync. |
| Settings across devices | **Real** when signed in with Google and "Live sync" is on: push on change, pull every 15 s. Otherwise local only. |
| Offline cache / downloads | **Real** — full audio blobs in IndexedDB, cache cap with oldest-first eviction, Wi-Fi auto-cache, offline-only mode, clear cache. YouTube Music tracks only (Spotify does not allow downloads). |
| Gapless, crossfade, loudness leveling, speed, pitch preservation | **Real** for YouTube Music streams (two audio decks + Web Audio compressor + `playbackRate` / `preservesPitch`). Spotify handles these in its own app. |
| OS media controls | **Media Session API** (Android, iOS, Chromium/WebView2 → SMTC on Windows). |
| Explicit filter / restricted mode | Explicit filter hides explicit-marked search titles. **Restricted mode is saved, but YouTube Music's InnerTube API has no official safe-search flag**, so the app does not pretend to enforce it (the setting says so). |
| Windows / Android / iOS installers | **Configured and built by GitHub Actions** (Tauri v2, Capacitor 9, Xcode). See [Builds](#builds). This repo's Linux dev sandbox could not compile native binaries — see [Verification](#verification). |

---

## Repository layout

```
src/                     React 19 + TypeScript web app (shared by web, Tauri, Capacitor)
  lib/
    store.tsx            App state: auth, library, queue, playback, sync, cache
    engine.ts            Two-deck Web Audio pipeline (gapless, crossfade, normalize, speed)
    spotify.ts           Spotify PKCE OAuth, Web API import, Web Playback SDK
    backend.ts           Typed client for the Lumi backend + stream probe
    cache.ts             IndexedDB offline cache with LRU-ish cap eviction
    settings.ts          Persisted settings store (one source of truth)
    ambient.ts           Album-art colour extraction, clamped to warm ember hues
    mediaSession.ts      OS media controls
  components/            Ambient, WaveProgress, PlayerDock, NowPlaying, SettingsSheet, Onboarding, Brand
  styles.css             Ember glass design system
server/                  Node/Express backend: YouTube Music layer, Google OAuth, settings sync
  src/index.js           /api/health, /api/yt/*, /api/auth/google/*, /api/settings
src-tauri/               Tauri v2 desktop shell (Windows .msi + .exe, Linux/macOS also possible)
capacitor.config.ts      Capacitor 9 config for Android and iOS
.github/workflows/release.yml   CI: builds Windows, Android and iOS artifacts, attaches them to Releases
.env.example             All environment variables
```

---

## Quick start (web + backend)

Requirements: Node 22+.

```bash
# 1. Backend (port 8787)
npm run server:install
cp .env.example server/.env      # optional: fill keys you have
npm run server

# 2. Web app (port 3000, proxies /api to :8787)
npm install
npm run dev
```

Open http://localhost:3000. On first launch you get the welcome dialog:

- **Google**: sign in (needs `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` on the backend).
- **YouTube Music**: works at once for search, home feed and public playlists. "Sync my library" needs `YT_MUSIC_COOKIE`.
- **Spotify**: connect with a client ID (see below).

Production single-origin mode: `npm run build && npm run server` serves `dist/` and the API from port 8787.

---

## Configuration

Copy `.env.example` to `server/.env` for backend values and `.env` (project root) for Vite build values.

| Variable | Where | Purpose |
| --- | --- | --- |
| `PORT` | backend | API port, default `8787`. |
| `PUBLIC_URL` | backend | Public URL of the backend, used to build the Google redirect URI. |
| `APP_URL` | backend | Where Google sign-in returns the user. |
| `ALLOWED_REDIRECT_ORIGINS` | backend | Extra allowed OAuth return origins (comma separated). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | backend | Google OAuth client (type: Web). Redirect URI: `<PUBLIC_URL>/api/auth/google/callback`. |
| `YT_MUSIC_COOKIE` | backend | Cookie header from a signed-in `music.youtube.com` browser session. Enables private library import and usually avoids the bot check. Keep secret. |
| `VITE_SPOTIFY_CLIENT_ID` | web build | Spotify app client ID (PKCE public client, no secret). Can also be entered in Settings → Connections. |
| `VITE_API_URL` | web build | Backend URL baked into the app. Empty = same origin. **Required for native builds unless users type it in Settings.** |
| `LUMI_API` | Vite dev | Dev proxy target, default `http://localhost:8787`. |

### Spotify setup

1. Create an app at <https://developer.spotify.com/dashboard>.
2. Add the redirect URI exactly as shown in **Settings → Connections → Spotify** (for the web dev server it is `http://localhost:3000/`; for Tauri it is `http://tauri.localhost/` or `https://tauri.localhost/`; for Capacitor `https://localhost/`).
3. Put the client ID in `VITE_SPOTIFY_CLIENT_ID` or in Settings. Never put a client secret in the web app.

### YouTube Music notes

- Without `YT_MUSIC_COOKIE`: search, home feed and public playlist import work. Private playlists can only be imported when the backend has the cookie.
- Playback resolves the real audio stream per quality (`low` ≈ 48–64 kbps, `normal` ≤ 150 kbps, `high` = best, `lossless` = best available because YouTube Music has no lossless tier — the UI says "Best*").
- Datacenter IPs often get `YT_BOT_CHECK` from YouTube. The app shows that message and suggests `YT_MUSIC_COOKIE` or a home network. This was observed in the dev sandbox used to build the project.

---

## Feature tour

**Playback**
- Play/pause, seek (drag with scrub preview bubble), next/prev, shuffle (shuffles upcoming queue), repeat off/all/one, queue add "play next", remove, clear.
- Gapless: the next track is resolved and preloaded into the second audio deck and promoted at the exact end.
- Crossfade: 1–12 s, fades the idle deck in while the active deck fades out.
- Loudness leveling: a compressor/limiter on the master bus.
- Speed 0.5×–2.0× and "Preserve pitch" toggle (off = tape-style pitch change).
- Live quality switching: changing Wi-Fi / mobile quality reloads the current track with the new rule.
- Offline: download button on every YouTube Music track, "Smart downloads on Wi-Fi", cache cap with oldest-first eviction, offline-only mode, clear cache, storage usage.
- Mini player → full-screen Now Playing shared-element (`layoutId`) transition.
- Now Playing tabs: Queue and Info (source, stream path, quality rule, processing state, cache).

**Settings (instant apply, persisted, synced)**
- Connections & live sync (Google, YouTube Music, Spotify, backend URL, reconnect status, live sync toggle).
- Audio quality per connection type (Wi-Fi / mobile: Low / Normal / High / Best*), data saver.
- Playback: normalization, gapless, crossfade, speed, preserve pitch.
- Downloads & cache: auto-cache, cap, offline-only, clear cache, per-track remove.
- Content & account: explicit filter, restricted mode (honest note), watch history, search history, data saver.
- Ambient lighting & UI: ambient glow toggle, intensity, reduce motion, wave progress bar toggle.

**Motion & visuals**
- Dark-first glass surfaces (`backdrop-filter`, specular border, inner highlight), circular liquid-glass buttons, pills and sheets.
- Accent `#FF5A1F` / `#FF4500`, ember highlights `#FFB067` / `#FF8A4C`. No pink, magenta or purple anywhere in CSS or derived palettes.
- Ambient layer: four drifting blurred blobs tinted from active album art. The palette is computed in HSL and the hue is forced into 15°–41° (red-orange → amber), saturation 55–90%, so even a blue or pink cover yields warm ember light. Falls back to a warm default when art is missing or CORS blocks sampling.
- Wave progress bar: rounded rail, orange gradient fill, two drifting SVG wave lines clipped inside the fill, haloed squircle thumb, spring drag scale, time bubble. Stops animating when paused or when Reduce motion is on.

**Keyboard:** `Space` play/pause · `←` `→` seek 5 s · `/` search · `Esc` close overlay.

---

## Builds

All three installers are produced by **GitHub Actions** (`.github/workflows/release.yml`). A local Linux machine can build the web app and the backend but not the Windows `.msi`, Android `.apk`, or iOS `.ipa`.

### Download from Releases

1. Push a tag: `git tag v1.0.0 && git push origin v1.0.0` (or run **Actions → Build installers → Run workflow**).
2. The workflow builds and attaches:
   - `Lumi Music_1.0.0_x64_en-US.msi` and `Lumi Music_1.0.0_x64-setup.exe` (Windows)
   - `app-debug.apk` (installable), `lumi-release-signed.apk` when signing secrets are set, `app-release.aab` (Google Play bundle)
   - `LumiMusic-unsigned.ipa` (iOS, for Sideloadly / AltStore; TestFlight needs Apple signing)
3. Without a tag, the same files are downloadable as workflow artifacts from the run page.

Optional repository settings for CI:

| Kind | Name | Effect |
| --- | --- | --- |
| Variable | `VITE_SPOTIFY_CLIENT_ID` | Bakes the Spotify client ID into native builds. |
| Variable | `VITE_API_URL` | Bakes the backend URL into native builds. |
| Secret | `ANDROID_KEYSTORE_BASE64` | Signs a release APK (`apksigner`). |
| Secret | `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Keystore credentials. |

### Windows (Tauri v2) — local

Requirements: Windows 10/11, Rust (stable MSVC toolchain), Visual Studio Build Tools with "Desktop development with C++", Node 22, WebView2 (installed by the installer if missing).

```powershell
npm install
npm run tauri:icon        # generates src-tauri/icons from public/icon.png
npm run tauri:build       # or: npx tauri build --bundles msi,nsis
```

Outputs: `src-tauri/target/release/bundle/msi/*.msi` and `src-tauri/target/release/bundle/nsis/*-setup.exe`. The installer is 64-bit, per-user NSIS or WiX MSI.
The desktop shell defaults its backend to `http://localhost:8787`; run the backend (`npm run server`) on the same PC, or set a remote backend URL in Settings or `VITE_API_URL` at build time.

### Android (Capacitor 9) — local

Requirements: Node 22, JDK 21, Android Studio / Android SDK (platform 35+).

```bash
npm install
npm run build
npx cap add android      # one time; creates android/ (git-ignored)
npm run cap:sync
cd android && ./gradlew assembleDebug        # installable APK
cd android && ./gradlew bundleRelease        # AAB for Google Play
```

Outputs: `android/app/build/outputs/apk/debug/app-debug.apk`, `android/app/build/outputs/bundle/release/app-release.aab`.
For a Play Store release, add your keystore as `signingConfigs.release` in `android/app/build.gradle` (or use the CI signing secrets above).
On a phone, the backend is not on `localhost`: enter your backend URL in Settings → Connections (or build with `VITE_API_URL=https://your-backend`).

### iOS (Capacitor 9 + Xcode) — local

Requirements: macOS with Xcode 16+, CocoaPods or Swift Package Manager (Capacitor 9 handles dependencies), an Apple Developer account for device installs/TestFlight.

```bash
npm install
npm run build
npx cap add ios         # one time; creates ios/ (git-ignored)
npm run cap:sync
npx cap open ios        # opens App.xcworkspace / App.xcodeproj in Xcode
```

In Xcode: select the App target → Signing & Capabilities → choose your Team and a unique bundle ID (or keep `app.lumi.music`). Then **Product → Archive → Distribute App → App Store Connect → TestFlight**.
CI produces an unsigned IPA (archive with code signing disabled, packaged as `Payload/App.app`). Sideload it with Sideloadly or AltStore, or sign it with your own certificate to upload to TestFlight.

---

## Backend API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Backend status: YouTube Music client state, library account flag, Google OAuth configured. |
| GET | `/api/yt/search?q=` | Real YouTube Music search (`song` filter). |
| GET | `/api/yt/home` | Real YouTube Music anonymous home feed shelves. |
| GET | `/api/yt/playlist?url=` or `?id=` | Playlist import (URL or ID), up to first 100 tracks. |
| GET | `/api/yt/library` | Library playlists from the linked account (`YT_MUSIC_COOKIE`), otherwise HTTP 503 `YT_LIBRARY_NOT_CONFIGURED`. |
| GET | `/api/yt/audio/:id?quality=low\|normal\|high\|lossless` | Resolves the audio stream and proxies it with `Range` support. Errors: `YT_BOT_CHECK`, `YT_UNPLAYABLE`, `YT_NO_AUDIO`, `YT_AUDIO_FETCH_FAILED`. |
| GET | `/api/auth/google/start?redirect=` | Starts Google OAuth (redirects to Google). |
| GET | `/api/auth/google/callback` | OAuth callback; redirects back with `?session=<token>`. |
| GET | `/api/auth/me` | Current Google profile (Bearer token). |
| POST | `/api/auth/logout` | Ends the session. |
| GET/PUT | `/api/settings` | Cross-device settings document (Bearer token, last-write-wins by `updatedAt`). |

Errors use `{ "error": { "code": "...", "message": "..." } }`. The UI shows the message and the code family.

---

## Verification

Checked in this Linux build sandbox:

- `npm run build` (TypeScript + Vite) passes; the workflow YAML parses.
- Backend on port 8787: `/api/health` OK; `/api/yt/search?q=midnight%20city` returned 17 real YouTube Music results; `/api/yt/home` returned real home shelves with artwork; `/api/yt/playlist?id=…` returned real tracks; `/api/yt/audio/:id` returned the honest `YT_BOT_CHECK` error from this datacenter IP; Google sign-in returns the `GOOGLE_NOT_CONFIGURED` setup state.
- Browser (Chromium, 1440×900 and 390×844): onboarding dialog and its real setup states; home feed; search; clicking a home card imported a real YouTube Music playlist (1 playlist, 50 tracks) into the library; playing a track showed the dock, Now Playing, queue (18 rows) and the explicit YouTube error with "Try again" / "Open settings"; settings sheet (6 sections, 14 switches, 2 quality pickers, 4 sliders); toggling the wave progress bar updated the wave live and persisted to localStorage; no pink/magenta values in any CSS or TS source colour (all 100 coloured values fall in the warm band).
- Not exercised in a browser: live playback to the end of a track (streams are bot-blocked here), downloads/offline cache, gapless/crossfade, Google sign-in, Spotify sign-in and SDK playback, settings sync between two devices.

Not verified here (no toolchains or accounts in this sandbox):

- Windows `.msi` / `.exe` build (no Rust or Windows host).
- Android `.apk` / `.aab` build (no JDK or Android SDK).
- iOS `.ipa` / TestFlight (no macOS or Xcode).
- The GitHub Actions workflow has not run yet.

Screenshots of the verified browser states are in [`screenshots/`](screenshots).

## License

Private project. Service names and logos belong to their owners; Lumi Music is not affiliated with YouTube or Spotify.
