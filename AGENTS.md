# AGENTS.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
- User-facing errors must say what failed, quote the invalid value when useful, show the accepted form with a concrete example, and tell the user how to fix it. Do not expose parser positions, diagnostic codes, or implementation terms unless the message is for a developer log.
- Focus on requested code changes. Do not build, install, package, sign, publish, deploy, or simulate release workflows unless the user explicitly requests that exact action. Treat the user's confirmation that these workflows work as sufficient. Run or fix tests only when explicitly requested or when directly required to verify a specific code change.
- write in ASD-STE100 Simplified Technical English
- speak in simplified english or another language user speaks to you, so even a foreigner without tech background can understand what you mean, without fancy metaphors but using simple practical examples when needed
- no newlines between params in methods and conditions if line <250 symbols
- Never use one-letter variable names. Use `idx` for index variables.
- Use `this` when accessing class members from class methods.
- never ever use Em dash `—` but use `-` instead
- in C++ never create nameless namespace { ... } in the middle of code, use coresponding helper files
- Before changing code or documentation, ask for approval only when the requested change is ambiguous or requires behavior that the user did not explicitly request. Briefly describe the unclear choices, assumptions, and proposed changes, then wait for approval. If the user has already described the required change clearly, proceed without asking again.
- do not build anything and run tests until asked, and do not notify that you not going to build or run tests but if needed just ask to allow build or run
- no need for backward compatibility, app is not yet released
- when writing md plans, mark incomplete items/stages/phases with `[ ]` so user can easily find them using global search
- when implementing tasks from md todo/fixme/plan document, mark completed sections or steps with ✅ emoji, and when the entire doc is completed, make its main header start with "# ✅ COMPLETED: "
- Before editing, fetch the project and initialized karatala/* submodules. Inspect branches, upstreams, incoming/outgoing commits and local changes. Fast-forward only clean task branches. Preserve application pins unless dependency adoption is in scope. Do not automatically stash, rebase, reset or switch branches. Before handoff, report local changes and unpublished dependency commits. Never push unless explicitly requested.
- Commit completed requested changes without another confirmation. Keep unrelated changes out of commits. Never push changes.
- Before removing or reverting temporary, test, experimental or other uncommitted changes, save the affected changes in a named Git stash so they can be restored and tested again. Do not discard them with restore, checkout, reset or reverse patches. Keep unrelated user changes in place and report the stash name. For test edits inside the running editor, save a separate project copy before undoing them because Git stash does not contain editor data.
- never hard-wrap text at a fixed line width
- never delete in code todo/fixme comments until they were implemented/fixed
- if summarizing a completed work iteration, also say very briefly what will be the next step/stage to complete and if something is required from user (like review unclear decisions in doc) then say what is expected to be done by user now and add short commit message in simple english without grammar
- never delete files/folders but rather move them to ./.deleted/ folder in workspace root
- Keep generated output, temporary files, local environment values, and personal editor settings out of Git. Keep runtime assets, licenses, source contracts, and the dependency lockfile versioned.
- Reuse approved shared UI components and their standard size, spacing, icon scale and states. Do not create a separate feature design when an approved control exists. If a required function is missing, propose a small extension to the standard component or a focused component built from it. Keep separate controls focused; do not grow one universal component with many flags and slots.
- Do not add visible CSS borders or inset box shadows unless the user explicitly requests them. Border reset declarations such as `border: none` are allowed. Prefer spacing, background color, text or icon color, and ordinary outer shadows for separation and state.
- Never let buttons, toolbar items, or popover triggers capture configured editor shortcuts such as Space or arrow keys after pointer use. Handle editor shortcuts during the window capture phase outside text inputs, selects, sliders, application menus, and open dialogs, and release pointer focus from controls after their action.
- `bunfig.toml` limits test discovery to `tests/`. Give archived test files in `.deleted/` a `.bak` suffix so editor test discovery does not treat them as active tests.

Read `DOX.md` before editing. This file is the repository-wide contract.

## Application Base

- Shravanam is a lightweight audiobook listener. Use the sibling Rachana project in `../Komprohit` as the source for platform patterns, not its notation engine or music assets.
- Use Bun for builds and local serving. Do not add Vite. Keep Svelte 5, Bun with WebviewJS for desktop, and Capacitor for iOS and Android.
- Keep portable behavior, validation, and defaults in shared TypeScript. Write platform-specific code for OS APIs, media engines, and work that must run without the interface. Keep those adapters small. If a native service needs shared constants while the interface is closed, derive them from the TypeScript source during preparation.
- Use only the prepared Rachana and KoMandir controls from the pinned karatala/karatala-ts packages. Shravanam has no approved control implementations; all local controls are drafts to replace, not candidates for transfer to shared. Local adapters may map application values, labels, icons and callbacks, but must not own control styling or interaction logic. The Svelte shell uses the prepared Rachana package for buttons, fields, lists, segments and windows, with application-owned palette, icon data and narrow adapters. Hidden file inputs remain picker plumbing. Preserve src/theme.css tokens, full available width, an OLED-black canvas/main surfaces (#000000), warm control surfaces and lilac accents. Keep playback/speed controls above the timeline, reserve changing status space and omit the loaded page logo header. Keep labels short and use the approved focused controls for new features.
- Show application errors in shared floating Rachana notices, including accessible notices inside active dialogs. Recording-specific audio processing belongs to Editor Effects and portable recording data. Keep Sleep and Voice/time as peer Settings sections, with one clear timer-state button and numeric signal gain. Event sounds may use bounded editable tone/noise sequences; two reset bursts are a default, not a fixed pattern.
- Fresh native Android/iOS interfaces start at 150 percent scale; desktop/web starts at 100 percent. Keep explicit device choices, with mobile scale stored separately from desktop. Check portrait layouts at the selected scale. Browser navigation stays transparent. Download is one filled primary split action with a saved audio/video and quality choice; the website owns audible playback.
- Temporary errors and warnings must not add page rows, expand a status area, replace controls or create scrolling feedback boxes. Use ErrorNotice/AppNotice in the shared interface and the common native notice adapter on Android-only screens. Keep retry actions in existing stable buttons or menus. Only short progress/status text belongs in reserved inline space; explicit help, confirmation and diagnostic windows remain separate user actions. Run the notice-boundary check for changes to messages or their presentation, and verify a failed and recovered operation at phone width before closeout.
- Channel/playlist acquisition and subscriptions use shared TypeScript policy, portable logical source/media/playlist records and private durable extraction state. Initial import never starts playback or downloads the old catalogue. Future audio/video auto-download is a separate per-source opt-in. Platform adapters supply bounded extraction and OS scheduling through existing transfer owners.
- Subtitles overlay Android video from saved edited tracks against the source clock. Local chapter import is bounded and cancellable. Recording-bound spectral noise profiles travel with library effects; PCM does not. Desktop system-control helpers observe OS events and register explicit shortcuts without changing other applications' preferences. Unknown lock or display state holds the sleep countdown.
- Use `org.karatala.shravanam` as the initial native application ID. Keep native profiles, ports, cache names, and future hosting separate from Rachana.
- The current source includes the application shell and local-file playback: browser media playback, desktop mpv through private IPC, and an Android Media3 service behind a local Capacitor plugin. `FEATURE_PLAN.md` records requested behavior and separates implemented source from pending native checks and future features.
- Speak Russian with the user. Keep repository guidance in simple English.
- Desktop and Android are the first delivery targets. Use the desktop browser for interface development and debugging. Keep native playback and background checks separate from browser checks.
- Android notification, lock-screen, and headset/media-key actions use the service's Media3 session. Keep Back, Play/Pause and Forward in the notification, with Bookmark as a secondary/overflow action. Headset double presses and Previous/Next rewind by the configured backward interval; explicit Fast-forward retains the forward interval. Keep Stop, pending autoplay, interruptions, and end-of-file Play consistent across native controls. Observe system media-volume changes while retaining normal volume-button behavior.
- Android headset Play can restart a terminated service at the last saved position. Use only the exact saved source and an actual persistent local read grant, or resolve a fresh canonical YouTube link. Bound the foreground loading phase, respect Pause/Stop and newer selections, and keep normal app startup paused. Do not bypass Android force-stop or background-start restrictions.
- Desktop development uses Bun as the file and playback owner, with the browser only sending commands and showing state. `bun run dev` uses the shared mpv engine; `bun run dev:web` explicitly selects standalone browser/PWA behavior. Do not silently fall back to browser playback when the local host fails.
- Android LAN development uses `bun run dev:android` on port 3001. Debug APKs, including GitHub artifacts, have a native Server setting to change the local server address or return to bundled files without rebuilding. Keep the button usable when the WebView fails. Android keeps playback in its native service while the interface switches or reloads. Device-local server selection overrides the optional build-time URL from `prepare:android:dev`; normal `prepare:android` removes only that build-time URL. Serve only interface files and source maps over LAN; keep desktop playback endpoints and bridge tokens on loopback.
- On macOS, the desktop engine can use a separate process of installed IINA when standalone mpv is absent or fails during startup. Default desktop playback to audio-only with an explicit Listen/Watch control. Keep the Bun host; Tauri migration and a second audio engine are not selected.
- `.vscode/tasks.json` and `.vscode/launch.json` are shared project configuration. Keep personal editor settings ignored.
- Follow Rachana's `node-terminal` development launches. `Debug app` uses `bun run dev`; let the user open their browser. `Debug Desktop` uses `bun run dev:desktop` for the native WebView, DevTools, and tray. Do not add browser-specific launch configurations without a request.
- Media intake must include external OS file drag-and-drop and OS Open with/default-file associations into Shravanam. Internal extension-to-player rules are not requested. Optional persistent website routing must have an explicit enable and disable/restore flow; respect system user choices and preserve unrelated or newer handler settings. `FEATURE_PLAN.md` owns the implementation details and checks.
- Library data must support cross-device synchronization, portable export/import, and recoverable backups, including history, texts, subtitles, and notes. `DATA_PLAN.md` owns the data design and open destination choices (self-hosting, WebDAV, and cloud storage). Do not select a provider or treat current playback stores as a sync-ready database without this design.
- The primary library location can be a user-selected folder, chosen at first startup or in Settings Data. Let the user synchronize it with their own folder-sync application; do not require a Google or other provider account inside Shravanam. Keep transactional working data and recovery, native grants, credentials and playback caches private. Exchange checked per-device publications instead of sharing one mutable database file. Preserve concurrent edits, portable deletion markers and intentional rewinds; never resolve data conflicts by wall-clock time. Folder changes must not autoplay a recording or interrupt playing media.
- `src/data` owns the shared record/archive format and browser IndexedDB adapter. Desktop and Android collect native playback into that format and share WebDAV preview/apply and local backup retention. WebDAV sessions and backup schedules remain interface-owned. Shared causal revisions, deletion markers and a device-local outgoing queue govern synchronization. Preserve concurrent and legacy-unknown heads, guarded review/recovery, references and deliberate rewinds. The selected-folder protocol publishes immutable checked per-device snapshots and protects the latest three valid own-device copies during confirmed cleanup. Bun can publish with its interface closed. Android runs the shared TypeScript collection/archive/merge rules in packaged Rhino for selected-folder background publication; no WebView is required. Desktop/PWA media Auto still runs with the interface open and its copy Retry restarts. Keep real-provider/device verification tracked in `DATA_PLAN.md`.
- Android's durable transfer queue uses shared TypeScript ordering, constraints and retry rules, with JobScheduler for deferred work and an explicit foreground service for user-started work. Selected-folder background exchange is opt-in, off by default, at 15 to 1440 minute intervals; automatic media copies are a separate opt-in, also off. Queued downloads default to automatic recovery with at most three transient retries after 5/10/20 seconds, subject to OS delays. Manual pause/cancel never restarts automatically. Resume only verified owned partials for the same source/provider with supported seeking; otherwise restart only the app's pending output. Keep the 20 GiB per-file bound. Zero storage/metered caps mean unlimited; retain 64 MiB of private free space by default. Meter only new app-transferred bytes, without double-counting cached parts or another sync application's traffic. Limits and queue cleanup must never delete media, favorites or the current recording; clear-completed removes only ready/cancelled queue records. A new packaged-runtime fingerprint requires a new APK. Device, SAF and OS scheduling acceptance remains pending.
- Native chapters, bookmarks, history, playlists, notes and texts use shared logical media/source IDs across online and downloaded copies. Opening YouTube automatically retrieves available description, chapters, preferred-language/English subtitles and a bounded offline cover without blocking playback. Persist successful attempts by recording/language, allow manual retry, preserve original/local edited copies, and save only comments selected by the user. Subtitle-fragment notes retain their text record, source times and quotation. Group history by recording and keep approximate listening totals visually secondary. File paths, website sessions, scripts, download indexes and passwords stay outside library archives.
- Keep compact prepared icon-only top segments ordered Library (Materials, Recent and supported Downloads), Editor, Player, Browser when available, and Settings. Keep pages mounted and native playback independent of navigation. Editor Back sits at the left of the navigation row, returns to its entry page and retains drafts. Reserve the same balanced navigation space on every page so Back never shifts the centered tabs. Keep the main Back/Play/Forward block centered, with interval values below larger icons and a circular primary Play button. Keep common toolbar actions and icon widths stable. Put view-specific search/create/import controls at the top, show one subtitle language picker, and autosave existing recording materials with bounded session Undo/Redo. Keep explicit creation/selected-comment actions and preserve invalid or failed drafts. Saved materials group by recording with search and type filters; reading a saved item must not start audio. Settings owns device-local interface scale, event alerts, sleep, player options, subtitle-language preferences, site scripts and data. Keep sleep controls off Player and script editing off Downloads. Event alerts use a shared TypeScript table of sound/TTS choices and text templates; platform adapters only render effects. Device-local alert preferences stay outside portable library archives.
- Bun and the Android playback service run the same TypeScript sleep timer independently of the interface. Count only while Shravanam is actually playing and the adapter explicitly reports a continuously locked device with its screen off. Unknown lock state, an awake/unlocked screen, pause and buffering must not advance the countdown. Wake, unlock, explicit pause/play, observed volume changes and other observed user actions restart the full first delay without resuming a manual pause; reset feedback defaults to two short brown-noise bursts. This is mandatory behavior, not an option. Enabled-by-default countdown speech reports total time to automatic playback pause, including all remaining checks and signals. Retain per-recording pause/pre-rewind/signal/sleep/bookmark history. Show editable cards only for true bookmarks, plus read-only confirmed sleep rows. Sleep starts at the first countdown noise if no user action occurs before automatic pause. A pending candidate is cancelled by user activity; a completed sleep remains history. Play within the configured initial countdown after automatic pause continues at the actual pause; later Play returns to the first noise. Explicit seek cancels this automatic resume choice. Present other activity as a bounded density strip below the timeline, with names in tooltips; never delete history to simplify its display. An enabled sleep schedule is a hard boundary: the wake window stops an active countdown or signal, restores base volume and prevents restart until the next eligible sleep window. Preserve confirmed sleep history and never resume paused media at this boundary. Group nearby entries with a device-local 1 to 60 second window, default 5. Keep sleep-resume choices explicit and protect named bookmarks during removal. Android observes system volume and screen/display state in its service; arbitrary other-app touches or AOD taps without a state change remain unavailable. Keep actual headset, speech and lock-screen checks separate from automated verification. Preserve the one-time `defaultsVersion: 1` migration and device-language/English voice fallback.
- YouTube Listen/Watch changes must preserve uninterrupted audio; resolve and attach video independently to the current audio clock. Windows SMTC and explicit global shortcuts are owned by Bun through a bundled helper, independent of the app WebView. Keep actual headset hardware checks separate from software command checks.
- Desktop background mode is an explicit action. It keeps playback, timers, and tray commands alive while disposing the app WebView and its context. Reopen through the tray or incoming OS files. The close button and tray Quit still exit the host.
- Desktop supports pasted recorded YouTube links through installed yt-dlp. Android resolves recorded links with a pinned packaged extractor; its Media3 service owns audio, and a private video-only screen follows that audio clock. Listen/Watch must not reload or interrupt audio. Resolve streams in native code, keep media buffering in RAM, and keep signed stream addresses out of saved data and interface snapshots. Android accepts explicit YouTube link sharing with timestamps. PWA links and other sites remain pending.
- Desktop uses an isolated website WebView for browser playback, with native Listen/Watch handoff, manual yt-dlp downloads, and user-script import/editing. Debug Desktop hosts the website and its trusted toolbar inside the main native window. Localhost browser debugging opens the source toolbar in a browser tab for interface inspection. Use user JS for banners, redirects, and page spam; built-in YouTube video-ad blocking is not required. `SOURCE_BROWSER.md` owns usage and current script compatibility. Keep the Bun host and system WebView.
- Desktop uses installed yt-dlp; Android bundles youtubedl-android 0.18.1, QuickJS and FFmpeg. Android source browsing uses an audible HTTPS WebView without an app bridge; website playback follows normal audio focus. Its transfer queue supports manual audio/video and enabled-by-default audio caching for explicit interface opens in Listen mode. Reuse existing copies and queue identity; never trigger new downloads from headset restoration. Authorized queued work follows the bounded retry policy above. A completed copy joins playback on the next seek at the requested position. Confirm deletion of owned offline files, protect favorites/current sources/active transfers, and retain library data. Native changes require a new APK even with a LAN interface. Desktop and Android userscripts share validated metadata/preload policy, explicit manual import and private code storage; never fetch code automatically, include it in archives or execute user code in Bun/Rhino. Android script timing and native browsing require device checks; PWA acquisition remains pending.
- Full archive search and selected JSON/Markdown/SRT/VTT exports retain recording links and source times, without local paths/grants. Desktop transcription invokes only an explicitly configured local whisper.cpp executable/model; do not download binaries/models or send media remotely. Fixture process tests do not establish actual inference, which remains untested without a binary/model; Android transcription remains pending.
- Interface updates use the pinned shared updater, immutable builtin build/runtime metadata and a complete asset map. Native compatibility handshake precedes application data initialization; successful startup confirms readiness and failed startup rolls back. Explicit Settings check/download/apply must flush retained drafts, settings and progress, recheck paused native playback, and preserve the service/session. Development/LAN interfaces skip remote updates. CI produces ZIP/JSON artifacts only, requiring manual placement in the matching Shravanam GitHub release; no publication is implied. Real SAF/Capgo phone acceptance remains pending.
- Android pins its official yt-dlp/EJS archive separately from the library runtime, verifies it, and refreshes the cached extractor from the APK on upgrade. Keep provenance, hashes, licenses, and client/probe policy under `native/android/EXTRACTOR.md`; no automatic code download during playback or offline transfers.
- Keep the last 20 local files separate from YouTube recents, and remember the accepted last selection across both. Startup restores that exact recording paused at its saved position, including the end of a completed recording; explicit Play can restart from zero. Desktop and Android also restore the saved playlist or manual playback queue around that recording instead of a one-item session. Do not substitute another source when the last one is missing. Explicit incoming files take priority. A saved YouTube source can appear as metadata without stream extraction until Play. Keep paths, URI grants and browser handles local; automatic browser restoration may query an existing grant but must not prompt or autoplay.

## Startup and Offline Hosting

- `index.html` owns the first-paint startup screen outside the app root: a dark animated radial gradient, a fixed-size transparent application icon, and translated loading text. Use a soft pulsing gold (#fec965) drop shadow that follows the icon silhouette. Honor reduced motion and retain the black document theme.
- The pre-mount and emergency UI uses @karatala/ui-bootstrap, derived from Rachana. scripts/build-web.js inlines its static markup, CSS and a separate classic src/startup.ts connection before the Svelte application graph. It must still work when the application import, parsing or mount fails.
- Show desktop movement and window controls before application initialization and after failure. main.ts calls completeStartup only after mount/tick. An uncaught JavaScript error or unhandled rejection can restore the emergency screen after successful startup. Exact browser ResizeObserver deferred-layout notices remain console warnings instead of application failures; actual exception objects and rejected promises still open recovery. Failure is sticky until reload; background application content is inert while the emergency dialog is open.
- On application failure, show a readonly error textarea with copy and reload icon actions. Keep actionable English/Russian text in src/startup-config.ts; raw exceptions belong to the developer console. Clipboard rejection selects the text for manual copying. Language, failure policy, clipboard and native window callbacks belong to Shravanam. Do not add introductory or developer-contact text.
- `scripts/build-web.js` owns production offline-cache generation from the current Bun output through @karatala/offline-shell. src/browser-files.ts supplies media filters to @karatala/browser-files; common picker/drop behavior stays in that package. Include worker code and published contents in cache revisions. Keep generated output ignored.
- Browser offline use requires a complete online cache preparation on HTTPS or same-device loopback. Development output does not install a worker. `LOCAL_OFFLINE.md` owns preparation and manual checks.
- Cache only the shell. Book storage must have its own owner. Native hosts use bundled files and skip service-worker registration.
- Keep manifest and worker URLs relative for root and subpath hosting. No publication destination is configured.

- Normal multiline editors use the approved KoMandir Monaco-backed TextEditor through a narrow adapter. Keep plain strings, validation, autosave and Undo/Redo, lazy initialization for visible panels, local workers/assets and no HTML execution. Document editors fill their work area without a resize handle. Category captions are uppercase and use available width; truncate only when space is limited. The emergency bootstrap copy field stays independent of the application editor.
- The source browser keeps one 48px row: Back/Forward/Reload/Search, a separate History popup, one compact primary split action, and Close. Wide screens show an address/search field; on narrow screens Search replaces the row with address/Search/Close and keeps its draft. The chevron opens compact download settings with audio/video, video quality and bounded optional size/format preview before its explicit Download action. The main action queues the last selected format or imports a playlist-only page. The download popup offers Import playlist for playlist addresses, including videos in a list. Remove Folder, playback handoff, Settings and Help from this toolbar. File intake stays in Library. Website controls play audible media; opening Browser alone does not pause the application. Trusted overlays do not move website bounds.
- Keep controls and document origins stable across toggles. Reserve timeline pin and selection slots even when empty or inactive. Bound the main content on wide screens while retaining the existing phone inset and full-width phone artwork.
- Notices show a short problem and an adjacent action that retries the captured operation or opens its owning controls. Keep operation ownership, failures and drafts when an action fails. New error flows must provide a specific recovery action; do not ask users to follow navigation instructions in notice text.
- Desktop global shortcuts start empty and are configured by the user. System media buttons start enabled and can be disabled without losing screen-lock or volume observation. Store these choices privately, outside library archives.

## Repository synchronization

- `Shravanam.code-workspace` owns portable Git auto-fetch/submodule settings and Action Buttons. `.vscode/tasks.json` runs the common synchronization tool from `vendor/shared/tools/repo-sync.ts`. Local project paths and credentials stay outside Git; see `vendor/shared/docs/REPOSITORY_SYNC.md`.

## Child DOX Index

- `.github/AGENTS.md`: GitHub CI checks and web, desktop, and Android build artifacts.
- `.vscode/AGENTS.md`: shared Bun tasks and the Rachana-style development-terminal launch.
- `src/AGENTS.md`: shared interface, player contract, browser offline state, and library data hierarchy.
- `desktop/AGENTS.md`: Bun host, native window, mpv playback, file intake, and persistent profile.
- `native/AGENTS.md`: desktop OS integration and the Android native playback source hierarchy.
- `scripts/AGENTS.md`: Bun builds, local server, desktop packaging, and mobile preparation.
- `public/AGENTS.md`: PWA manifest and runtime assets; generated worker ownership stays in scripts/build-web.js and the shared offline package.

## Shared DOM input

- M01 uses @karatala/dom-input from vendor/shared, pinned by the vendor/shared Git entry. The application manifest and lockfile own its local package dependency.
- Application pointer-focus callers and main.ts import the package; shared controls own their internal pointer handling. The application still owns event timing, hover installation and disposal. Playback and keyboard commands are unchanged.
- The old src/pointer-input.ts is archived in .deleted/m01-local-input/pointer-input.ts.bak. Shared implementation, provenance and portable tests belong to karatala-ts.
- Consumer type validation passed with zero errors and warnings. Actual touch/pen, native WebView and device focus checks remain pending.

## Library cards, Trash and operation recovery

- Error notices include an explicit Copy icon for the original problem and the full available bounded, redacted diagnostic report. Preserve nested causes and error codes in the private log before replacing them with short UI text. Do not copy paths, signed links, credentials or personal addresses. Native debug reports are an optional explicit read; unsupported builds still copy available interface history.
- Keep Library search beside its sub-tabs. Offer cards, large covers and compact rows with full titles. The Library Add button opens file or link actions for the active tab from the lower right. Keep Library controls visible while scrolling, load further stored rows automatically, and keep compact thumbnails at their aspect ratio. Put Play/Pause and the single recording actions menu at the right, saved resource icons beside the cover, and listening status below those icons. Count descriptions only after manual save or edit; automatic originals stay searchable. Show matching excerpts below titles with escaped highlighting.
- Recording cards use the shared two-sided swipe control. By default a full left swipe moves the recording to recoverable Trash and a full right swipe appends to the queue. A partial gesture reveals the configured actions for that direction. Apply the same device-level swipe preferences in every recording list. Show Undo through the common bottom notice presenter. Keep all linked records, media files and playback positions; Trash has no automatic purge. Serialize trash/restore writes and keep Retry bound to the failed recording.
- Ordinary recording Play buttons pause the same playing recording and resume the same paused recording without reopening. Exact logical/private bindings or canonical source aliases establish identity, never title text. Explicit timestamp actions still seek.
- Within the current recording, update the displayed playback position immediately. Coalesce successive step, timeline and timestamp jumps after 160 ms of inactivity. Keep one command in flight and retain only the latest target. Buffering must not disable navigation. Discard delayed seeks when the recording changes.
- Pressing either timeline opens the shared precision overlay over the main seek bar. Show the fine ruler above the full-recording ruler, with ticks, values and one Cancel action at the top. A tap on the main bar leaves the two rulers open. Dragging from the main bar or releasing on either overlay ruler commits the chosen position once. Cancel restores the prior display without sending a seek.

## Consistent interface layouts

- All recording lists use the application RecordingCard data-layout adapter with prepared shared controls. A view choice applies across Materials, Recent, Downloads, playlist entries and Trash. Collection headers and transfer-only jobs keep their own meaning. Do not copy card headers into another panel.
- Visible captions must never implicitly press a composite control. Use UiField or noninteractive caption markup with explicit accessible control labels. Do not wrap steppers, zoom/select triggers, segments or action buttons in an HTML label.
- Notification rows contain only the enabled checkbox, event name and one settings icon. Put sound, speech, phrase and pattern choices in the prepared mini popup; keep Help at the right. Use the existing shared shortcut hints/keycaps for assigned keyboard combinations. Do not show blinking connection labels during normal polling.
- Check the actual rendered composition before completion, including text wrapping, control spacing, popover rows and equal card types. Passing width checks alone does not establish a usable layout. Recheck phone width at 100 and 150 percent with real labels, both view choices, open popups and long assigned shortcuts.
