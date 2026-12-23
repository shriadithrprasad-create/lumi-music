# Lumi Music

A real, cross-platform music player for **YouTube Music** and **Spotify**, with a dark-first liquid-glass interface, a monochrome ambient base, a subtle tint from the active artwork on player surfaces, a wave progress bar, and installers for **Windows (.exe)**, **macOS (.dmg / .app)** and **Android (.apk)** (plus an iOS project for TestFlight).

> **No demo songs.** The app ships with no hardcoded tracks, no fake libraries and no simulated sync. Every screen shows real data from real sources. When a source is not configured or YouTube/Spotify refuses a request, the app shows a compact message and a setup hint. Playback, search and the queue work as a guest; sign-in is never required to listen.

---

## What is real and what is not

| Area | Status |
| --- | --- |
| YouTube Music search, home feed, public playlist import | **Real** — `server/` uses `youtubei.js` (InnerTube), no API key needed. Works without sign-in. `/api/yt/playlist` accepts a playlist link, ID or **playlist name** (e.g. "Viva La Vida"). |
| YouTube Music stream playback | **Real pipeline** — backend resolves audio formats per quality and proxies the stream with range support; the web app plays it through a Web Audio graph. YouTube may answer `LOGIN_REQUIRED` ("confirm you're not a bot") for datacenter IPs. If a connected Spotify account is available and **Spotify playback fallback** is on, Lumi searches Spotify for the song and plays it through the Web Playback SDK (Premium) or a 30-second preview, with a clear status pill and an "Open in Spotify" link. Without Spotify it shows a compact, dismissible message with a hint to set `YT_MUSIC_COOKIE` or connect Spotify. |
| YouTube Music library sync | **Guest path needs no login** — imported playlists and tracks stay in the browser library and queue; "Sync library" refreshes those saved playlists as a guest. Private account playlists still need `YT_MUSIC_COOKIE` on the backend. |
| Spotify OAuth (PKCE) import of playlists + saved songs | **Real** — `src/lib/spotify.ts` uses the Spotify Web API with PKCE; no client secret is stored. Needs a Spotify client ID. |
| Spotify in-app playback | **Real when available** — Spotify Web Playback SDK; Spotify requires **Premium** and the redirect URI registered in your Spotify app. Free accounts get a clear message; import still works. When YouTube Music blocks a stream, a connected Spotify account also acts as the playback fallback (SDK, preview or external link). |
| Google sign-in | **Real OAuth** via the backend (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`). Used for the Lumi profile and cross-device settings sync. The button always stays visible; when the backend has no Google keys, a short notice explains the setup instead of disabling sign-in. |
| Settings across devices | **Real** when signed in with Google and "Live sync" is on: push on change, pull every 15 s. Otherwise local only. |
| Offline cache / downloads | **Real** — full audio blobs in IndexedDB, cache cap with oldest-first eviction, Wi-Fi auto-cache, offline-only mode, clear cache. YouTube Music tracks only (Spotify does not allow downloads). |
| Gapless, crossfade, loudness leveling, speed, pitch preservation | **Real** for YouTube Music streams (two audio decks + Web Audio compressor + `playbackRate` / `preservesPitch`). Spotify handles these in its own app. |
| OS media controls | **Media Session API** (Android, iOS, Chromium/WebView2 → SMTC on Windows). |
| Explicit filter / restricted mode | Explicit filter hides explicit-marked search titles. **Restricted mode is saved, but YouTube Music's InnerTube API has no official safe-search flag**, so the app does not pretend to enforce it (the setting says so). |
| Windows / macOS / Android / iOS installers | **Configured and built by GitHub Actions** (Tauri v2, Capacitor 9, Xcode). See [Builds](#builds). This repo's Linux dev sandbox could not compile native binaries — see [Verification](#verification). |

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
    ambient.ts           Artwork tint extraction (neutral fallback, capped saturation)
    mediaSession.ts      OS media controls
  components/            Ambient, WaveProgress, PlayerDock, NowPlaying, SettingsSheet, Onboarding, Brand
  styles.css             Liquid-glass design system
server/                  Node/Express backend: YouTube Music layer, Google OAuth, settings sync
  src/index.js           /api/health, /api/yt/*, /api/auth/google/*, /api/settings
src-tauri/               Tauri v2 desktop shell (Windows .exe/.msi, macOS .dmg/.app)
capacitor.config.ts      Capacitor 9 config for Android and iOS
.github/workflows/release.yml   CI: builds Windows, macOS, Android and iOS artifacts, attaches them to Releases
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
- **YouTube Music**: works at once for search, home feed and public playlists (link, ID or playlist name). "Sync my library" refreshes saved playlists as a guest; private account playlists need `YT_MUSIC_COOKIE`.
- **Spotify**: connect with a client ID (see below). Also used as the playback fallback when YouTube Music blocks a stream.

You can close the dialog and use search, the queue and playback as a guest.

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

- Without `YT_MUSIC_COOKIE`: search, home feed, public playlist import by link/ID/name and guest library refresh work. Private playlists can only be imported when the backend has the cookie.
- Playback resolves the real audio stream per quality (`low` ≈ 48–64 kbps, `normal` ≤ 150 kbps, `high` = best, `lossless` = best available because YouTube Music has no lossless tier — the UI says "Best*").
- Datacenter IPs often get `YT_BOT_CHECK` from YouTube. With a connected Spotify account, the matched track plays as a Spotify fallback with a status pill; otherwise the dock shows a compact, dismissible message. This was observed in the dev sandbox used to build the project.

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
- Now Playing tabs: Queue and Info (full title, source, stream path, quality rule, processing state, cache).
- Spotify fallback: when YouTube Music blocks a stream and Spotify is connected, Lumi matches the song on Spotify and plays the Web Playback SDK track (Premium), a 30-second preview, or shows an "Open in Spotify" status pill. No dead-end error. Turn it off in Settings → Playback.

**Search**
- The search bar is pinned in the top header on every page, with a translucent liquid-glass search icon.
- Results load automatically when the Search view opens (a default discovery feed) and refresh as you type (420 ms debounce). Enter searches at once.
- Results are real YouTube Music tracks; play or "Play all" without signing in.

**Settings (instant apply, persisted, synced)**
- Connections & live sync (Google, YouTube Music, Spotify, backend URL, reconnect status, live sync toggle).
- Audio quality per connection type (Wi-Fi / mobile: Low / Normal / High / Best*), data saver.
- Playback: Spotify playback fallback, normalization, gapless, crossfade, speed, preserve pitch.
- Downloads & cache: auto-cache, cap, offline-only, clear cache, per-track remove.
- Content & account: explicit filter, restricted mode (honest note), watch history, search history, data saver.
- Ambient lighting & UI: ambient glow toggle, intensity, reduce motion, wave progress bar toggle.

**Motion & visuals**
- Dark-first shiny liquid glass: cards, dock, pills, modals, sheets and the top search bar use layered gradients (radial + diagonal sheen), a strong specular top-edge highlight, inner rim highlights and layered backdrop blur with clean refraction. No pink or magenta hues. When no song is playing, surfaces switch to clear idle glass; when a track plays, the dock and Now Playing take a subtle tint from the artwork.
- Accent `#FF5A1F` / `#FF4500` for primary controls; no fixed orange backdrop behind the app.
- Ambient layer: four slowly drifting blurred blobs in a clean grayscale palette. The artwork tint is sampled from the active cover, with saturation capped at 58% and the pink/magenta hue band shifted to a cool blue, and applied only to the dock, Now Playing surface and glow. Missing art or CORS-blocked art falls back to neutral.
- Wave progress bar: rounded rail, ember fill, two drifting SVG wave lines clipped inside the fill, haloed thumb, time bubble. Position updates each animation frame without CSS width/left transitions; stops animating when paused or when Reduce motion is on.
- Motion is compositor-only: `transform` and `opacity`, short damped springs, no filter/blur morphs, no height/width animations, and `will-change` only while dragging the wave thumb.
- Player headers show the core song title. Video/credit clutter (`| feat. …`, `(Lyric Video)`, `(Official Music Video)`, cover tags, a repeated artist after ` - `) is removed from the dock and Now Playing heading only; the full title stays in the tooltip and the Info tab. Now Playing puts Settings on the left and the close/minimize control on the right; the bottom shortcut hint was removed.

**Keyboard:** `Space` play/pause · `←` `→` seek 5 s · `/` search · `Esc` close overlay.

---

## Builds

All installers are produced by **GitHub Actions** (`.github/workflows/release.yml`). A local Linux machine can build the web app and the backend but not the Windows, macOS, Android or iOS binaries.

| Target | Files | Toolchain | Notes |
| --- | --- | --- | --- |
| Windows | `Lumi Music_1.0.0_x64-setup.exe` (installer), `LumiMusic-portable.exe`, `Lumi Music_1.0.0_x64_en-US.msi` | Tauri v2 (Windows runner) | `.exe` is a Windows format only. |
| macOS | `Lumi Music_1.0.0_x64.dmg`, `LumiMusic-macos-app.zip` (contains `Lumi Music.app`) | Tauri v2 (macOS runner) | **macOS does not use `.exe`.** macOS uses `.dmg` disk images and `.app` bundles. |
| Android | `app-debug.apk` (installable), `lumi-release-signed.apk` (with signing secrets), `app-release.aab` (Play Store) | Capacitor 9 + Gradle | Install the `.apk` directly. |
| iOS | `LumiMusic-unsigned.ipa` | Capacitor 9 + Xcode | For Sideloadly / AltStore; TestFlight needs Apple signing. |

### Download from Releases

1. Push a tag: `git tag v1.0.0 && git push origin v1.0.0` (or run **Actions → Build installers → Run workflow**).
2. The workflow builds and attaches all files from the table above to the GitHub Release.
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
npm run tauri:icon               # generates src-tauri/icons from public/icon.png
npm run tauri:build:windows      # NSIS .exe installer + .msi installer
```

If you only need the `.exe` files: `tauri build --bundles nsis` builds the installer, and the compiled `src-tauri/target/release/lumi-music.exe` runs as a portable app. The desktop shell defaults its backend to `http://localhost:8787`; run the backend (`npm run server`) on the same PC, or set a remote backend URL in Settings or `VITE_API_URL` at build time.

### macOS (Tauri v2) — local

Requirements: macOS with Xcode Command Line Tools, Rust (stable), Node 22. **macOS does not use `.exe`:** Mac apps ship as `.app` bundles inside a `.dmg` disk image.

```bash
npm install
npm run tauri:icon
npm run tauri:build:mac          # builds the .app bundle and a .dmg disk image
```

Outputs: `src-tauri/target/release/bundle/macos/Lumi Music.app` and `src-tauri/target/release/bundle/dmg/*.dmg`. The build targets the Mac you build on (Apple silicon or Intel); CI runs on an Apple silicon runner. The app is unsigned unless you add your Apple Developer signing and notarisation.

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
| GET | `/api/yt/search?q=` | Real YouTube Music search (`song` filter). Works without sign-in. |
| GET | `/api/yt/home` | Real YouTube Music anonymous home feed shelves. |
| GET | `/api/yt/playlist?url=` or `?id=` | Playlist import (URL or ID), up to first 100 tracks. |
| GET | `/api/yt/library` | Library playlists from the linked account (`YT_MUSIC_COOKIE`), otherwise HTTP 503 `YT_LIBRARY_NOT_CONFIGURED`. |
| GET | `/api/yt/audio/:id?quality=low\|normal\|high\|lossless` | Resolves the audio stream and proxies it with `Range` support. Errors: `YT_BOT_CHECK`, `YT_UNPLAYABLE`, `YT_NO_AUDIO`, `YT_AUDIO_FETCH_FAILED`. |
| GET | `/api/auth/google/start?redirect=` | Starts Google OAuth (redirects to Google). Returns 503 `GOOGLE_NOT_CONFIGURED` without keys. |
| GET | `/api/auth/google/callback` | OAuth callback; redirects back with `?session=<token>`. |
| GET | `/api/auth/me` | Current Google profile (Bearer token). |
| POST | `/api/auth/logout` | Ends the session. |
| GET/PUT | `/api/settings` | Cross-device settings document (Bearer token, last-write-wins by `updatedAt`). |

Errors use `{ "error": { "code": "...", "message": "..." } }`. The UI shows the message and the code family.

---

## Verification

Checked in this Linux build sandbox:

- `npm run build` (TypeScript + Vite) passes; the workflow YAML parses; `package.json` and `src-tauri/tauri.conf.json` are valid JSON.
- Backend on port 8787: `/api/health` OK; `/api/yt/search` returns real YouTube Music results; `/api/yt/home` returns real home shelves with artwork; `/api/yt/playlist` returns real tracks and resolves a playlist name ("Viva La Vida" → Coldplay album playlist, 10 tracks); `/api/yt/audio/:id` returns the honest `YT_BOT_CHECK` error from this datacenter IP; Google sign-in returns the `GOOGLE_NOT_CONFIGURED` setup state.
- Browser (Chromium, 1280×800 and 390×844, signed out): the top search bar is pinned in the header on every page and searches as you type; importing "Viva La Vida" by name adds the real playlist to the library and plays it as a guest; selecting a track shows the dock with a compact, dismissible bot-check message whose text and controls stay inside the rounded dock on desktop and mobile; Now Playing has Settings left and close right, and the bottom shortcut hint is gone; glass surfaces show layered gradients and the stronger specular top edge; the settings sheet has no "Windows 11" or "One UI" labels and the Google sign-in button stays enabled when OAuth is not configured.
- Spotify fallback was checked in the browser with a **mocked** Spotify session, search response and preview audio (free account): the dock and Now Playing showed the "Spotify preview" status pill, playing state, "Open in Spotify" link and Info stream row, and the track advanced when the preview ended. It was also seen with no match: the "Spotify fallback: no match" pill replaced the dead-end error.
- Not verified here (no toolchains or accounts in this sandbox):
  - Windows `.exe` / `.msi`, macOS `.dmg` / `.app`, Android `.apk`, iOS `.ipa` builds.
  - The GitHub Actions workflow has not run yet.
  - Live playback to the end of a track (streams are bot-blocked here), downloads/offline cache, gapless/crossfade, Google sign-in, real Spotify sign-in, the real Spotify Web Playback SDK and real preview URLs, settings sync between two devices.
  - 240 Hz display motion (the smoothness changes were checked in CSS/code and in a headless browser only).

Screenshots from the first build are in [`screenshots/`](screenshots).

## License

Private project. Service names and logos belong to their owners; Lumi Music is not affiliated with YouTube or Spotify.
