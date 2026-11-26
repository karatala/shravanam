# Application Tooling

## Purpose

- Owns Bun web builds, local serving, desktop packaging source, and Capacitor preparation source.

## Ownership

- `build-web.js` compiles Svelte through Bun and separately bundles src/startup.ts as a classic IIFE without Svelte. It inlines that connection, @karatala/ui-bootstrap CSS and escaped static markup in index.html before the application module. Startup resources are part of the HTML asset and its offline revision, with no separate bootstrap request. The same function generates the production offline revision from the current output.
- Production shell worker source comes from @karatala/offline-shell listedShellWorkerSource. Hash the generated worker policy and current shell files for the revision; supply the Shravanam namespace and file list explicitly. public/ has no local worker implementation. Keep development workers disabled and user media outside the shell cache.
- `dev-desktop.js` builds development assets in `tmp/web`, reads their current asset list, and starts `desktop/main.js` with DevTools enabled. It uses the normal desktop port/profile and does not watch files; restart after source changes.
- `serve.js` serves development output on port 3000 and production preview on port 4173, both on loopback. Default development connects to the Bun-owned player in `desktop/browser-host.js`; `--web` and production preview use standalone web playback.
- `serve.js --android` serves only interface files on LAN port 3001, builds to `tmp/android-web`, and injects the development reload client. It must not create the desktop browser host or expose its player/source endpoints. Validate request hosts against local addresses; LAN serving is explicit and separate from desktop development.
- `android-dev.js` owns port 3001, private IPv4 discovery, and validation of the optional Android development URL. When several interfaces exist, require an explicit URL instead of choosing a VPN or virtual adapter.
- `android-reload.js` polls the development revision while visible. Reload only after a successful build, including after a server restart. Keep the current interface when the server is unavailable. Full reload discards unsaved interface edits; the Android playback service remains the audio owner.
- The development startup message names mpv on Windows/Linux and the mpv/IINA alternatives only on macOS. The selected backend comes from playback state, not this startup message.
- `build-desktop.js` embeds the current asset list and the platform WebviewJS addon. On macOS it compiles the document launcher and packages the Bun host as `ShravanamHost`.
- `desktop-associations.js` generates macOS media document declarations and optional Windows/Linux Open With registration output. Packaging does not execute registration or change defaults.
- `prepare-mobile.js` creates and syncs the requested Capacitor target.
- `android-deploy.js` builds current local sources through `prepare:android` and the Gradle wrapper, then updates one authorized ADB device over USB or Wi-Fi. Use `ANDROID_SERIAL` to select a device when several are connected. Install with `adb install -r` to preserve app data. On a signing mismatch, report it and keep the installed app. `--alongside` changes only the local debug app ID and label to `org.karatala.shravanam.dev` and `Shravanam Dev`. That copy uses separate Android app storage. Use Gradle's normal local debug signing.
- `android-java.ts` probes Java version and real `java.home` before preparation. Prefer JDK 21 from explicit homes, Android Studio, user `.jdks`, system JDK folders and PATH; accept 22-24 with Gradle 8.14.3. Reject other versions before preparation with the detected versions, paths and JDK 21 setup instructions. Set child JAVA_HOME and preserve the PATH key's casing. Pin the Gradle daemon to the selected home. On Windows, pass the quoted property in GRADLE_OPTS so special characters in a home path remain literal. Keep the user's system environment and Gradle caches outside this script's configuration changes.
- `android-gradle.js` is the Linux Android CI entry point after preparation. Stream wrapper output, retain bounded tails for classification, use two workers, and retry only Maven Central HTTP 429 during configuration before tasks start. Three attempts with 60/120-second pauses preserve cached downloads and the real failure exit code. Code/test errors and other failures stop immediately.
- `prepare-mobile.js android --dev` accepts `--url http://192.168.1.10:3001` or `SHRAVANAM_ANDROID_DEV_URL`. Pass the selected URL only to Capacitor child commands. Normal Android/iOS preparation removes this environment value before sync. Debug APKs can select a server or bundled files at runtime through their native Server control; that device-local selection takes priority over the build-time URL. Standard preparation does not clear device preferences. `capacitor.config.ts` contains no saved development address.
- `prepare-android.js` applies the versioned Android player library and MainActivity after sync, including debug server recovery and private video/browser Activities. Generate media types/correction limits from `src/playback.ts`, download defaults in `shravanam_download_policy.json` from `src/offline-downloads.ts`, and bounded description/caption/comment extraction options from `src/youtube-library.ts`. Add Gradle links once. `prepare-sleep.js` bundles shared timer/history rules for Rhino and generates brown/white/tone PCM resources from shared TypeScript for checks and configurable event alerts. Debug APKs retain the native Server fallback while the working interface exposes Server in Settings.
- Android preparation also sets app-level `jniLibs.useLegacyPackaging = true` for the packaged YouTube extractor runtime and offline FFmpeg dependency. Keep that separate marker idempotent. The library manifest sets `extractNativeLibs`. Streaming needs no FFmpeg; explicit offline audio extraction/video merging uses the packaged library. No external-storage permission or installed executable is needed.

## Local Contracts

- Use Bun without Vite. Keep desktop/web development output in `tmp/web`, Android LAN development output in `tmp/android-web`, production output in `dist`, and native output in `release`.
- Development builds include linked Bun source maps and the Svelte compiler's input source maps for browser debugging. Production builds do not generate source maps.
- Store all asset-list names and HTML asset URLs with forward slashes on every OS. Keep source maps in the development asset list so the native host can serve them.
- Inject the per-run Bun bridge configuration only in development HTML responses. Do not write it into build output or service-worker caches. Validate the request host, prevent framing of the control page, and never allow cross-origin control requests. Restart the terminal after host/script changes; frontend source changes still use the existing rebuild watcher.
- Route `/__sources` and player/library/sleep methods through the authenticated desktop browser host. Allow bounded request bodies up to 34 MiB for a normalized library archive of at most 16 MiB plus JSON escaping. Validate each command separately; userscripts remain limited to 128 KiB. `?tool=sources` selects the native website window's local toolbar and receives its own native source/window bridge, never a bridge in the website view.
- The production asset list excludes stale output, documentation, source maps, and the worker itself. Never cache audio through the shell worker.
- Keep distribution signing and publication outside these scripts. Android preparation includes the background-player source. Preparation alone does not build an APK or establish device support.
- Generated iOS and Android projects remain ignored. Durable native changes belong in versioned source overlays. Edit `native/android` instead of generated copies. Run `prepare:android` after native source edits; bare `cap sync` does not apply those edits.
- Run install, build, packaging, and native preparation commands only when requested.

## Work Guidance

## Verification

- `bun test tests/android-gradle.test.js` checks retry/backoff and immediate failure with injected process results, plus workflow cache/order and paused targets. It does not run a native build or access Maven.
- `bun test tests/android-deploy.test.js` checks local build and ADB command order, explicit device selection, incompatible Java rejection, JDK discovery, real-home resolution through PATH shims, and child Java/Gradle configuration. It uses simulated process results and installs nothing.
- `bun test tests/android-dev.test.js tests/android-prepare.test.js` checks LAN serving, desktop API isolation, successful/failed rebuild revisions, URL validation, remote/bundled preparation environments, private video/browser Activity/layout copying, localized notification resources, the headset-resumption receiver, and native system-control/resumption test copying. These checks use temporary fixtures and do not build the app or prepare native targets. Phone checks remain in `FEATURE_PLAN.md`.

## Child DOX Index
