# Shravanam

Lightweight audiobook application base, adapted from the sibling Rachana project in `../Komprohit`.

Shravanam has a shared Svelte interface, Bun development server, desktop mpv playback and Android Media3 playback through Capacitor. Desktop and Android provide background playback, a sleep timer, YouTube downloads and shared library tools. Standalone PWA mode uses browser media playback and an IndexedDB library with export/import. iOS playback and remaining platform checks are tracked in `FEATURE_PLAN.md`.

## Requirements

- Bun, with the same runtime used for Rachana.
- Native desktop prerequisites from `@webviewjs/webview` on the target system.
- mpv installed on PATH for desktop playback and default `bun run dev`. On macOS, standard Homebrew paths and mpv.app in system/user Applications are also checked. If mpv is absent or fails during startup, Shravanam tries IINA.app from system/user Applications and keeps using IINA for that host session. An incompatible mpv build can still produce a macOS crash report before fallback. Desktop packaging does not yet bundle a player or its libraries.
- The development system file dialog uses macOS `osascript`, Windows PowerShell/Windows Forms, or Linux `zenity` with `kdialog` as a fallback. Native desktop keeps its WebviewJS file dialog.
- Xcode Command Line Tools for the macOS document-opening launcher.
- Android Studio and its SDK for Android; macOS and Xcode for iOS.

Dependencies and integrity values are pinned in the lockfile. The shared interface uses filled MDI icons, compact segmented choices and a lilac accent and OLED-black background. Playback and the shared speed wheel stay above the timeline; changing status text has reserved space. The cover sits above the full wrapping recording title and fills the available phone width. Browser/mobile pages omit the loaded logo header. Fixed-width icon tabs are ordered Library, Editor, Player, the source Browser and Settings. Errors use dismissible floating notices. Editor uses thin balanced scroll gutters; Sleep and Voice/time are peer Settings tabs, and the timer has one right-aligned state button. General settings combines interface scale from 80% to 175% with playback options; portrait playback controls and the full title are centered. Library combines materials, recent items, downloads and file/link intake. Subnavigation stays above each form, and Recent omits recordings already listed as open files. Spacers separate the central playback/speed group from the opening and mode actions on phones. Marker rows have immediate autosaving name fields and no repeated group headings. Selection has its own mode; checkboxes stay hidden until selection, filters stay centered and the actions menu offers Copy, Paste bookmarks and confirmed removal of selected unnamed entries; named markers can also be selected for copying. The transport row offers a folder-icon opening menu, a bookmark plus before Back, speed and icon-only Listen/Watch segments. Editor has separate Read/Edit modes, automatic saving of existing materials, session Undo/Redo with keyboard shortcuts, a thin colored timeline fixed above the measured mini-player without a permanent mixed-material list, compact contextual controls and a Back action beside the main tabs that retains drafts; sleep controls and site scripts belong to Settings. Saved materials have recording groups, search and type filters. Recording lists reuse stored artwork or local placeholders, keep full wrapping titles and fit portrait screens; Downloads has one link field. Phone library search and filters share a row when space allows, with short material previews and full titles. The mini-player places white transport icons with shadow over its cover to give long titles more width. Saved cards offer Play, Edit and Share; sharing includes full saved texts and source/time links. Settings includes a full-width unstriped event table with phrase help under **?** and independent sound/TTS switches, brown/white/tone choices and editable phrases. Each enabled sound has an optional step pattern with durations, pauses, pitch and repeats, plus Preview/Stop; mobile sound, voice and phrase fields share a wrapping row under each event. Opening a native YouTube recording automatically fetches available subtitles and an offline cover; manual retry and local text edits remain available. A separate `karatala-ui` library remains planned.

## Commands

Run these commands when you want to install, check, or build the base:

| Command | Purpose |
| --- | --- |
| `bun install --frozen-lockfile` | Install the locked dependencies |
| `bun run setup` | Download the submodules at the commits that the project records, then install the locked dependencies again. It keeps a submodule that has local commits or changed files and reports it. VS Code task: `Shravanam: Setup` |
| `bun run dev` | Build UI in `tmp/web`; serve browser controls on `http://127.0.0.1:3000` with Bun-owned files and mpv playback |
| `bun run dev:web` | Use the same development URL with standalone browser/PWA playback and browser data tools |
| `bun run dev:desktop` | Build development UI with source maps, then open the native desktop window with DevTools and tray |
| `bun run dev:android` | Serve development UI over the LAN on port 3001 with automatic reload for the Android debug app |
| `bun run check` | Check Svelte, frontend TypeScript and the desktop host JavaScript |
| `bun run build` | Write the production web app and offline worker to `dist` |
| `bun run preview` | Serve `dist` on `http://127.0.0.1:4173` for PWA checks |
| `bun run desktop` | Open the existing `dist` app in the system WebView |
| `bun run build:desktop` | Build web files and an unsigned native executable for the current system in `release` |
| `bun run prepare:android` | Build bundled web files, remove the build-time server URL, sync Capacitor, and apply the Android player module |
| `bun run prepare:android:dev` | Prepare Android to load UI from the LAN server; accepts `--url http://192.168.1.10:3001` |
| `bun run android:deploy [--alongside]` | Build the local debug APK and install or update it on an ADB device |
| `bun run prepare:ios` | Build web files, create the iOS project if needed, and sync Capacitor |
| `bun run open:android` / `bun run open:ios` | Open the generated native project in its IDE |

The desktop host uses `127.0.0.1:47870` and its own `Shravanam/webview` directory below the OS application-data directory. Launching again forwards files to the running instance through a local authenticated endpoint. The page has a limited window/media bridge. WebView storage must not be treated as disposable while it holds application data.

If mpv is not found, open **Player settings**, use **Browse…** to select its executable or enter its full path without quotes or arguments, and choose **Apply**. Cancel leaves the path unchanged. For example, use `C:\Players\mpv\mpv.exe` on Windows or `/usr/local/bin/mpv` on macOS/Linux. Then press **Play** or reopen the file. An invalid path shows correction instructions. Clear the field and apply to restore automatic search. A running engine keeps its current executable until it restarts; restart Shravanam to use a changed path immediately. The setting stays in `config.ini` in the local profile (section `[Player]`, key `MpvPath`), outside portable archives and synchronization. Player search does not depend on a package manager.

Default development uses the same `Shravanam` profile below that OS application-data directory as the packaged program. Only one of them can run at a time. The first start makes `shravanam.db` from the old files of `Shravanam` and `Shravanam-dev`; the old files stay unchanged. Bun owns recent paths, progress, settings, and mpv; the browser receives state and sends commands through an authenticated loopback endpoint. The profile is separate from browser IndexedDB. Existing browser data is retained and remains available through `dev:web`; select a file once through the native dialog to start its native history. Reloading or closing the browser leaves audio running. Ctrl+C in the server terminal saves progress and stops mpv. Backend edits require a terminal restart; frontend edits still require only a page reload after the rebuild message.

## Local playback

Use **Open files** for the system dialog in default development. Native desktop also accepts OS drops, and standalone PWA mode accepts browser File drops. A browser cannot pass a dropped file's absolute path to Bun; its control mode explains how to select the file with Open files instead. A batch adds all supported files in order and starts its first item. Select another item from the list. Play/pause, speed from 0.25× to 3×, and configurable time jumps are available. Space toggles playback; Left/Right use the configured intervals, initially 15/30 seconds. Shortcuts leave text fields, selects, sliders, and dialogs alone.

Accepted extensions: `mp3`, `m4a`, `m4b`, `aac`, `flac`, `ogg`, `opus`, `wav`, `mp4`, `m4v`, `webm`, `mkv`, `mov`. Browser codecs vary; start with an MP3. Files are not uploaded. The list is session-only and does not automatically advance at the end.

Positions save every five seconds and on pause, seeking, file changes, and graceful exit. Reopen the same unchanged file to resume; completed files start at zero. Browser library IDs are stable; local file matching uses name, size, and modification time, not a content hash. Desktop identity uses canonical path, size, and modification time. Moving or changing a desktop file creates a new identity. Abrupt termination can lose the last few seconds; browser page-exit writes are also subject to its lifecycle limits.

**Recent files** remembers up to 20 files separately from the current session list. Startup reopens the last file at its saved position, paused. Explicit Open With or launch files take priority. Missing, changed, or inaccessible files show an error with a way to reopen them. The browser stores file handles when its picker/drop API supports them; automatic reopening requires an existing read grant. Click the recent entry to renew permission, or use **Open files** when a handle is unavailable. Ordinary file-input selection retains metadata only. This feature does not copy media into browser storage. Recent paths, URIs, handles, and their local order are not part of portable data archives.

Desktop progress lives in `Shravanam/shravanam.db` and settings in `Shravanam/config.ini`, outside the WebView. The first mpv launch creates `Shravanam/mpv/mpv.conf` and `input.conf` if absent. Edit them while the app is closed. Defaults are `cache=yes`, `cache-on-disk=no`, `demuxer-max-bytes=128MiB`, and `demuxer-max-back-bytes=32MiB`. These settings control media buffering, not OS swap or progress writes. mpv video appears in its own native window; its `input.conf` shortcuts are not global. Closing Shravanam currently stops playback.

Desktop starts in **Listen** mode: video tracks are disabled, including for local video files. Choose **Watch** to enable video in the separate player window. The mode is saved with playback settings. The interface shows whether mpv or IINA is active.

On YouTube, Watch now attaches video without reopening or pausing the audio. The picture can appear later and joins the current playback position. Audio controls and the sleep timer keep working while video is prepared. Switching back to Listen removes the external video tracks and keeps the audio running. If only a combined stream is available, disabling video still leaves its combined media transfer.

On Windows, system media controls and headset media buttons use Shravanam's media session. Play/Pause/Stop retain the current source; Previous/Next use the configured time jumps. Global shortcuts are **Ctrl+Alt+Space** for play/pause, **Ctrl+Alt+Left/Right** for backward/forward, and **Ctrl+Alt+Home** to open the interface. They remain active in background mode. Player settings show connection status and shortcut conflicts. If a combination is occupied, close the conflicting application and restart Shravanam. Physical headset behavior still needs a device check. Windows can label this session as `powershell.exe`; the track title and artist show Shravanam.

With IINA, Shravanam starts and owns a separate application process. It does not send commands to an existing IINA window. It starts with a generated silent WAV while connecting, then loads the selected file with sound muted until the saved position and pause state are applied. IINA preferences are overridden for this process through launch arguments, not edited on disk. IINA does not use Shravanam's standalone mpv configuration files. Its media cache stays in RAM: Listen uses 32 MiB forward and 8 MiB backward; Watch uses 128 MiB forward and 32 MiB backward. Video requests safe hardware decoding. These are cache limits, not total memory limits. IINA may show its own window while controlled by Shravanam.

For the first IINA check, restart `bun run dev`, open a local MP3 or M4B, and check play/pause, speed, seeking, browser reload, and paused restoration after a terminal restart. Open a local video and switch Listen/Watch. Keep a separate IINA window open to check that closing Shravanam affects only its own player process. The user confirmed basic playback after updating IINA. Stop/close recovery and the remaining checks above still need verification. After closing the player, Play reopens the file at its latest received position; bootstrap and stopped-player properties must not replace that position. Pasted YouTube links are supported as described below; other sites and OS link associations remain pending.

### Recording effects

Open a recording and go to **Editor → Effects → Cassette correction**. If the recording sounds too fast and high, try **95%**. This slows playback and lowers pitch together. Use **100%** to reset. The app stores the value with this recording in the library and its archives. Times and bookmarks still refer to the original recording.

Editor Effects also provides a three-band equalizer, compressor, limiter and a learned noise gate. Add the needed effects for each recording. Set a noise-only fragment in source seconds with 0.1-second steps, loop it or measure its level. The gate reduces background during quiet passages; it is not spectral hiss removal under speech. Effects settings travel with library archives; temporary preview loops and sample audio do not. Updated Android native code is needed to apply them.

On Android and mpv builds with independent pitch control, you can also change listening speed without changing the corrected pitch. In standalone browser playback and older mpv/IINA builds, cassette correction sets the playback speed while it is active.

## YouTube playback on desktop

In default `bun run dev` or native desktop, paste an HTTPS link to one recorded YouTube video and press **Open link**. Watch URLs, youtu.be links, Shorts, and embed links are accepted. A video link with a playlist parameter opens only that video. Playlist-only links, active/upcoming live streams, sign-in, PWA links, and other sites are not supported in this step. Android playback is described below.

Shravanam uses installed yt-dlp. On macOS it first checks the copy named `youtube-dl` inside IINA.app in system/user Applications. Otherwise it checks beside the host executable, PATH, and standard macOS package-manager paths. A current version with its YouTube JavaScript support is needed. Installed Node/Bun are enabled, and yt-dlp can also use its default Deno runtime. No downloader, runtime, plugin, or remote helper is installed automatically. If extraction fails, update the selected yt-dlp or IINA copy and check the runtime requirement.

**Listen** requests audio. **Watch** attaches video, preferring 1080p/H.264, while audio continues at its current position. The picture can appear later. Online resolution returns metadata and stream addresses without downloading media files; playback buffering stays in RAM. Separate manual downloads are available under Sources.

Progress uses the stable YouTube video ID. An explicit `t` or `start` timestamp takes priority when opening a pasted link; otherwise playback resumes from saved progress. The separate **Recent YouTube links** list keeps up to 20 links and titles. Signed stream addresses and request headers are not saved. Reopening resolves a fresh stream address. Links are reopened manually after a host restart; startup still restores the last local file. These device-local records are not yet part of shared-library export or synchronization.

An IINA source-level check loaded a public recorded video in Listen mode, confirmed its stream path and duration, and confirmed that playback advanced. IINA startup now waits for the silent launch file to load before replacing it; a file-loaded event for another path cannot complete the requested load. Manual verification remains pending for the restarted browser host, seeking, speed changes, Listen/Watch changes while playing and paused, player close/Play recovery, recent links after host restart, and switching back to a local file. Also check invalid links, unavailable videos, missing/outdated yt-dlp, missing JavaScript support, network failure, and host shutdown during extraction.

## Desktop file associations

Packaging source includes OS integration for the supported extensions. It registers an available viewer; choose Shravanam as the default through your OS when you want double-click opening.

- macOS: the `.app` contains document declarations and a small Swift launcher, following Rachana. Use Finder's **Open With**. To set a default, use **Get Info → Open with → Change All** for the chosen type.
- Windows: after moving the packaged folder to its permanent location, run its `Register file types.ps1` with PowerShell. Then use **Open with** or Windows default-app settings.
- Linux: after moving the packaged folder, run `python3 register-file-types.py` from that folder. Then select Shravanam in the file manager. Python 3 is required for this optional registration step.

Cold launches and existing instances use the same native media intake. Registration and these platform flows still need native verification. Browser development does not register associations. Website routing remains separate future work.

## Android native playback

The versioned source under `native/android` adds Media3 1.11.1, an ExoPlayer inside a `MediaSessionService`, and a local `ShravanamPlayer` Capacitor plugin. The service owns playback and progress. The interface uses the same controls and reads native snapshots; it stops polling while hidden. Destroying the interface releases its controller connection, not the active player.

Use **Open files** for the system document picker, or **Open with / Share** for an audio or video file in another app. Incoming files go through a serial import flow, including requests received during connection startup. In YouTube, choose **Share → Shravanam** to open a recorded video. The app keeps a time included in the link. A link without a time uses the saved position. The app requests persistent read access when the provider grants it. If access is temporary, the interface tells you to reselect through **Open files**. It does not request broad storage access, copy media, or upload files. A cloud document provider may still require a network connection for its selected files.

Paste a recorded YouTube link beside **Open files** and tap **Open**. Android packages youtubedl-android 0.18.1, QuickJS and FFmpeg; no executable path is needed. Media3 owns playback and system controls. Its stream buffer stays in RAM; a separate transfer can save opened audio for fast seeking. Native changes require a new APK even with a LAN interface. See the [extractor library](https://github.com/yausername/youtubedl-android/tree/0.18.1).

The APK pins yt-dlp 2026.10.26 and EJS 0.8.0 separately from the Android library's old default. An APK update verifies and refreshes that cached code from bundled resources while retaining saved positions and downloads. Diagnostics show these versions. Recorded videos prefer the visionOS YouTube client, with one embedded-client fallback when extraction/probes fail. See [extractor provenance and updates](native/android/EXTRACTOR.md). A saved time with `--:--` duration means playback metadata is not ready; the disabled slider stays empty until the player reports duration.

Under **Downloads**, **Save opened audio** starts enabled. Explicit interface opens in Listen mode queue an audio copy. Existing copies/jobs are reused, and a new request does not cancel the current transfer. Headset restoration and automatic startup do not create new downloads. Turn the option off to use streaming only. **Current audio** saves the opened source explicitly. Manual Audio/480p/720p/1080p downloads remain available here and in the native browser.

One transfer runs at a time, with manual requests before automatic work. The persistent queue supports pause/resume, cancel, retry, reorder and global pause. Clearing completed entries removes only ready/cancelled queue records, not files. Manual work uses a foreground service; Android can defer queued work through JobScheduler. Manual pause/cancel never restarts automatically. Authorized interruptions and transient failures default to three retries after 5, 10 and 20 seconds; Android can delay these times. Permission, invalid-source and permanent failures need explicit action. Only complete checked files become ready. Manual transfers ask for Android 13+ notification permission; denial does not override Android's foreground restrictions.

Android resumes only verified owned partials for the same source/provider when seeking is supported; otherwise it restarts its own pending output. The per-file limit is 20 GiB. Optional Wi-Fi, private-download storage and daily metered-byte limits keep existing files. Zero storage/metered caps mean unlimited; the default private free-space reserve is 64 MiB. Metered usage counts only new app-transferred bytes, not cached parts or the traffic of an external sync application. Favorites and the current recording remain protected from file deletion. Real network, SAF and background-lifecycle checks still need a phone.

Ready copies work without the network and share their source's position, notes and bookmarks. Opening, restoration and headset Play prefer a checked local copy. Download completion leaves current playback alone; the next seek can use that copy at the requested position for faster jumps. Watch follows the primary audio clock with local video when available.

Variants of a recording share one heading. Mark a copy with the star to protect it. Delete one or a group with confirmation; favorites, active transfers and every copy of the opened recording stay protected. Open another recording before deleting its current copy. Deletion frees device storage and keeps positions/library texts. The private files/index stay outside Android backup and library archives. Real extraction, merging, background transfer and airplane-mode checks remain pending.

The separate saved-links list keeps 20 canonical YouTube URLs and titles. Progress uses the stable video ID, and an explicit link timestamp overrides it. Signed stream URLs and HTTP headers stay in memory. Reopening and Play after a stream error resolve a fresh address; restart restores the last source paused. Extraction is cancelled when another item is selected or playback stops, and interface reload leaves it with the service. Android userscript source is implemented as described below; live streams remain pending. Real YouTube playback and background continuity still need device verification.

Use **Listen / Watch** for a local video or recorded YouTube video. The service continues audio while a private native screen prepares video and synchronizes it to the current position. Video uses a second Media3 player with audio disabled; closing or backgrounding this screen releases its decoder and keeps service audio running. Returning rebuilds the picture at the current position. YouTube video is limited to 1080p and prefers H.264. Accepted local file extensions come from the shared playback contract; provider-declared audio/video MIME types also work when names do not identify the format. Codec support depends on the device.

Tap **Browser** beside **Open files** to search YouTube or open an HTTPS page. On a recorded video page, tap **Listen** or **Watch** to close the browser and transfer the source to the native player. This website WebView has no app bridge and is muted; it requires Android System WebView with audio-muting support. Backgrounding releases the page, and returning reloads its last address. See [source browsing](SOURCE_BROWSER.md). These native additions require a new APK, including when the interface comes from LAN; older APKs show an update hint. AV sync, silent browsing, and background return still need device checks.

Open **Sleep** to configure the timer and spoken time. Valid edits save automatically and apply to Start/activity resets. The countdown runs only while Shravanam is playing and the screen stays off and locked. With 3 min / 1 min / 2 repeats and five-second checks, the first check starts at 3:00 and playback pauses at 5:15 of eligible playback. Manual pause/play, seek, media actions and detected volume changes restart the full first delay with two short brown-noise bursts. A manual pause stays paused; **I am awake** can resume during the response window.

Android samples music, ring, alarm, notification, call and system volume plus lock/display state, including while another app is foreground. Waking the screen to view the clock resets the delay even without unlocking; the full delay starts again after the screen goes off and locks. Pause, buffering, an awake/unlocked screen or unknown lock state cannot advance the countdown. This is the normal rule, with no lock-only option. Android does not expose arbitrary other-app touches or an AOD tap that leaves all observed state unchanged. The timer shows why it is waiting. Real device/background routing still needs a phone check.

Each recording retains pause, pre-rewind, check, sleep-pause and bookmark positions. Compact grouped marker cards and multi-select icon filters appear only when markers exist. Type a name directly in its field; it saves automatically. Use the selection button to show checkboxes, then select unnamed entries for confirmed batch removal. An unnamed card can be removed with a left swipe; group removal asks for confirmation and keeps named entries. Sleep-resume choices retain the first/latest unanswered check and actual pause. These are estimates, not sleep detection. Automatic markers stay device-local; library bookmarks also travel with archives/sync.

Countdown speech starts enabled and reports total minutes until playback pauses, including remaining repeat delays and check signals. It does not count down each individual step. Speech uses an installed device-language voice or English, and stays silent during checks and after the timer pause. Choose/test another voice under **Sleep → Time**. Existing preferences migrate once; later choices are retained.

Private SharedPreferences store speed, intervals, positions, and recent file descriptors. Progress saves every five seconds and on playback changes. Android file identity uses the content URI and reported size. Different providers may give the same file a different identity. The active list lives as long as the service; recents survive service restart. Opening the app revalidates the last source and prepares it paused at its saved position. If a file's grant expired, select it again through **Open files**. Completed items restart at zero.

The service declares foreground media-playback and wake-lock permissions. Media3 owns audio focus, the playback notification, and lock-screen/headset/media-key routing independently of the interface. Notification preferences retain Back, Play/Pause and Forward, with Bookmark in the secondary/overflow actions of a localized Playback channel. Bookmark saves the current source position while keeping playback state. Tapping the notification returns to the main interface. Android chooses the actual button layout on each device.

A headset double press seeks backward by the configured interval. Raw hook/Play-Pause singles wait 300 ms to distinguish a second press. A headset that sends Next for a double press uses the same backward action. Previous and controller Next also seek backward; explicit Fast-forward keeps the forward interval. Stop cancels pending opening, saves position, and leaves the item available for Play. One Play/Pause action after EOF replays the item; Play after a failed YouTube stream resolves a fresh address. Pause during provider/YouTube loading prevents late autoplay. Disconnecting headphones also pauses and cancels pending autoplay before the first source starts; focus loss cancels pending autoplay as well. Volume buttons retain normal system behavior.

Check the new APK with both a local file and YouTube: use notification Back and Bookmark, a headset single and double press with a nondefault backward interval, manual pause/seek markers, system volume in both directions and screen lock/unlock. Confirm that activity resets the delay once and a manual pause keeps audio paused. Repeat in the background, with the interface reloaded, in Watch mode, after service restart and with an offline copy. Check the minute-count voice and filtered timeline resume choices. Native unit cases use a fake Media3 player; actual notification layout, Bluetooth gestures, task removal and interruption behavior still need device checks.

After the service has ended, headset Play or Play/Pause can restart it at the last saved position without opening the interface. A local file needs its persisted document permission; select it again through **Open files** if access was temporary, revoked, or the file changed. YouTube obtains a fresh stream address from its saved canonical link. The foreground loading notification provides Play/Pause and Stop while restoration runs, with a 60-second limit. Pause, headphone removal, Stop, and newer explicit selections prevent stale autoplay. Headset resumption starts in Listen mode. Ordinary app startup still restores paused.

Pause, Stop, EOF, and orderly shutdown flush the saved position. Abrupt process death can lose progress since the latest five-second checkpoint. Test cold-service resumption on a phone with both local and YouTube sources, including a slow/unavailable provider, offline extraction, and cancellation. Android force-stop requires opening the app again; system restrictions can also refuse a background start, in which case the app asks you to open Shravanam and press Play. Reboot does not start audio automatically, and a System UI resumption carousel after reboot is a separate feature. See [Media3 playback resumption](https://developer.android.com/media/media3/session/background-playback#resumption).

For an Android device check, use `bun run prepare:android`, then `bun run open:android`, and build/run from Android Studio. Preparation copies the native module and MainActivity into the ignored Android project and adds its Gradle links without duplication. Keep durable edits in `native/android`; rerun preparation after those edits. A bare `cap sync` does not update the native overlay. Media3 dependencies resolve through Gradle, separately from Bun's lockfile.

The mobile application ID is `org.karatala.shravanam`. Mobile preparation does not sign or publish. Capacitor's default mobile launch assets remain until the app design is chosen. Android build and device verification are still pending. References: [Media3 background playback](https://developer.android.com/media/media3/session/background-playback), [media controls](https://developer.android.com/media/media3/session/control-playback).

PWA URLs are relative, so the output can be hosted at a root or a subpath. No publication destination is configured. See [LOCAL_OFFLINE.md](LOCAL_OFFLINE.md).

## Install Android updates from the computer

Install the Bun dependencies and set up Android Studio, JDK 21, Android SDK Platform 36, Build Tools 36.0.0, and Platform-Tools. The deploy command checks actual Java versions and prefers JDK 21 from `JAVA_HOME`, Android Studio, the user `.jdks` folder, system JDK folders, or PATH. It also accepts JDK 22-24 with the current Gradle wrapper. Android Studio can include Java 25, which requires a newer Gradle. In that case install JDK 21, for example Eclipse Temurin, in your `.jdks` folder or set `JAVA_HOME` to its folder. Each run prints the selected Java version and location and uses that JDK for the wrapper and Gradle daemon. [Gradle Java compatibility](https://docs.gradle.org/current/userguide/compatibility.html)

For a custom Android SDK location set `ANDROID_HOME` to the SDK folder. Restart the terminal after changing environment variables.

Connect the phone with USB debugging, or pair it once through **Wireless debugging** in Android Studio. Keep the phone and computer on the same network for Wi-Fi. Check that the phone is listed as `device` by `adb devices`. If several devices are ready, set `ANDROID_SERIAL` to the phone's listed serial. [Android device setup](https://developer.android.com/studio/run/device)

- `bun run android:deploy` bundles the current interface, applies the native source overlay, builds the debug APK and installs it on the phone. Gradle reuses its local build cache. Repeat the command after native changes. Local edits are included directly.
- `bun run android:deploy --alongside`, or **Shravanam: Deploy (Android, alongside)** in VS Code, installs **Shravanam Dev** beside a GitHub APK. The first run creates a separate app with its own positions, downloads and server setting. Later runs update that copy in place.

Android preserves app data on updates with the same app ID and signing key. GitHub artifacts use the runner's debug key, which normally differs from the key on your computer. If the keys differ, the deploy command reports the failure and keeps the installed APK. Use the alongside option to retain the old app and data. Keep the local debug keystore between builds. [Android app signing](https://developer.android.com/studio/publish/app-signing)

## Android LAN development

Android debug APKs include **Playback diagnostics** in Settings and a **Diagnostics** button beside playback errors. If the web interface does not work, use the native **Server → Playback diagnostics** button. Reproduce the error, open the report, and tap **Copy**. The report includes APK/device versions, extraction stages and stderr, HTTP probe status, and Media3 error codes with exception causes. Refresh updates the displayed report. Logs stay in process memory and reset when the process exits; URLs, paths, and credentials are removed before storage and Logcat (`ShravanamDebug`). A new APK is required for this native feature; reloading the LAN interface alone does not add it. Release APKs keep diagnostics disabled.

Install a debug APK locally or from GitHub once. The working interface exposes **Settings → Server**. A native recovery button appears during navigation or when the page fails; it disappears after a successful mount. The phone and computer need reachable Wi-Fi and Bun access on private-network port 3001. Use LAN mode only for development on a trusted network.

1. Run `bun run dev:android` and keep its terminal open. It prints the available LAN URLs and preparation commands. In VS Code, `Debug Android LAN` or `Shravanam: Dev (Android LAN)` starts the same server.
2. In the debug app, open **Settings → Server**, enter the printed Wi-Fi address, for example `http://192.168.1.10:3001`, and tap **Connect**. The address stays on this device across restarts. Use the computer's LAN address; `127.0.0.1` refers to the phone.
3. To change computers or IP addresses, open **Server** and enter the new address. Tap **Built-in interface** to return to the files included in the APK. Both actions work without rebuilding or reinstalling. The native button stays available if the server is down or its JavaScript fails.
4. Edit the interface source. After a successful rebuild, connected interfaces reload automatically. Development source maps are included. Failed builds keep the current interface open and report the error in the server terminal.

The Android service still owns playback. Changing the interface source recreates its Activity and reconnects its controller; playback continuity needs a device check. LAN mode does not add native features to an older APK. Java code, Capacitor plugins, or permissions still require a new APK. A full page reload clears unsaved form text. Server controls and the HTTP policy overlay are enabled only in debug variants.

If the interface cannot load, use the native **Server** button to fix the address or return to the built-in interface. Check the server, Wi-Fi address, port, and firewall. Stopping the LAN server does not send Stop to the Android player.

For local native development, `bun run prepare:android:dev --url http://192.168.1.10:3001` can still set an initial address before opening Android Studio with `bun run open:android`. Without `--url`, it selects one private IPv4 address or asks for an explicit choice; `SHRAVANAM_ANDROID_DEV_URL` is an optional local override. A source selected in the installed debug app takes priority. Standard `prepare:android` removes only the build-time URL; use **Built-in interface** to clear a device's saved server selection. See [Capacitor Live Reload](https://capacitorjs.com/docs/guides/live-reload).

## VS Code debugging

Desktop and Android are the first native targets. Develop and debug the shared interface in a desktop browser.

For the native desktop, select `Debug Desktop` in Run and Debug and press F5, or run the `Shravanam: Dev (desktop)` task. This runs `bun run dev:desktop`, builds development output in `tmp/web`, and opens the system WebView with DevTools and source maps. Use those DevTools for frontend breakpoints. The same Bun host creates the tray and supports **Continue in background**. Browser launches (`Debug app` and `Debug Web (PWA)`) do not create a tray. On Windows, also check the tray's hidden-icons menu.

Close any existing desktop instance before native debugging; otherwise the new process forwards to that instance and exits. Native development uses port 47870 and the normal `Shravanam` profile, including saved positions and window state. Restart the native development terminal after source changes. This terminal launch does not attach a VS Code debugger to Bun or the frontend. Close the player or choose tray **Quit** to stop it; the player window's close button still exits instead of entering background mode.

After installing dependencies, select `Debug app` in Run and Debug, then press F5. Like Rachana, this uses `node-terminal` to run `bun run dev` from the workspace root. Wait for the server address, then open `http://127.0.0.1:3000` in your browser. F5 does not open a browser or attach VS Code to frontend code. Use browser developer tools; development output retains TypeScript and Svelte source maps. Reload the page after the terminal reports an updated build.

Use either F5 or the `Dev` task to start the server, not both. Stop the server with Ctrl+C in its terminal. For a server started through `Dev`, you can also use `Tasks: Terminate Task`. Stop any other server on port 3000 before starting a new one. The Bun server does not accept Rachana's Vite `--host` argument.

Shared tasks: `Shravanam: Dev (desktop)`, `Shravanam: Dev`, `Shravanam: Dev (web PWA)`, `Shravanam: Dev (Android LAN)`, `Shravanam: Check`, `Shravanam: Build`, `Shravanam: Preview`, `Shravanam: Run (desktop)`, `Shravanam: Build (desktop)`, `Shravanam: Prepare (Android)`, `Shravanam: Deploy (Android, alongside)`, and `Shravanam: Open (Android)`. `Debug Web (PWA)` is the matching terminal launch for `dev:web`. `Shravanam: Preview` and `Shravanam: Run (desktop)` first run `Shravanam: Build`. `Shravanam: Prepare (Android)` builds web output and syncs the native project; use `Shravanam: Open (Android)` afterward. Personal VS Code settings remain ignored.

Default browser debugging controls actual mpv playback through Bun. Native window behavior, tray controls, global shortcuts, and Android background behavior need their own platform checks.

## GitHub CI

`.github/workflows/build.yml` follows Rachana's build pattern for the current delivery targets. It runs on pull requests, tag pushes, and manual dispatch. Ordinary branch pushes do not trigger it. Once the workflow is on the default branch, use **Actions → Cross-platform build → Run workflow** for a manual run.

Only Android CI is active for now. Web and desktop jobs remain defined but are temporarily skipped with job-level conditions, so no PWA or desktop artifacts are built. The Android job runs `bun run check`, prepares the native player overlay, and builds a debug APK. Download the Android APK from the run's **Artifacts** section; retention is 14 days. It uses the runner's generated debug key, not a stable distribution key.

Gradle dependencies and wrapper distributions use the GitHub Actions cache. Pull requests read it; trusted manual/tag jobs can update it. A Maven Central HTTP 429 during Gradle configuration gets at most three attempts, with 60- and 120-second pauses. Compilation and test failures stop immediately. Persistent repository throttling can still fail the job; wait before a later run rather than clearing the cache or changing dependency versions.

CI uses read-only repository access and no custom secrets. After this updated workflow reaches GitHub, start a run at the updated commit; rerunning an older run uses its older workflow definition. A successful remote Android run is still pending. There are no release-publication jobs: this workflow does not publish a GitHub Release, deploy a PWA, or build iOS. Rachana's release destination and Pages settings are not inherited.

## Data portability and synchronization

Synchronization, export/import, and backups cover history, progress, source texts, subtitles, transcripts, notes, and the rest of the library. [DATA_PLAN.md](DATA_PLAN.md) records scope, conflict handling, restore behavior, and open decisions. Desktop and Android exchange encrypted snapshots through the chosen folder: set the folder password in Settings, Data on the first device and type the same password on the others. Speed, seek steps and optional encrypted audio/video copies travel through the same folder. WebDAV is off on desktop and Android in this version. Archives contain unencrypted library data without media bytes; separate optional audio/video copies can travel through the chosen folder.

Browser archive tools are available in standalone PWA mode (`dev:web` or production preview) under **Data and backups**. It stores library records in IndexedDB, migrates valid old browser progress/settings while retaining the originals, and exports an unencrypted JSON archive without media files. Import validates version, checksum, record links, and size before showing a preview. Conflicting variants are both retained; current versions stay active by default. A changed import saves the previous library atomically. **Previous local copy** restores that snapshot and retains the replaced data in the recovery slot. Export the JSON file to keep a copy outside browser storage. Each profile exports its own data.

Browser import/restore stops the initiating player. Reselect the file afterward. Stale players in other tabs cannot overwrite restored data and ask for a reload. Matching one imported media record by filename, size, and modification time can restore its progress. Details offers explicit file relinking with streaming SHA-256 checking; unknown or different content needs confirmation before retaining notes and positions. Relinking does not start playback. Invalid legacy entries are reported and remain in the old storage, but are excluded from the new archive. The archive supports 16 MiB and 20,000 record variants. See [archive v1](src/data/FORMAT.md) for the record model and merge rules.

On desktop and Android, Saved opens the recording in Editor with **Read / Edit** modes. Read the description/subtitles and edit local copies, bookmark descriptions and notes. History groups intervals under one recording title; rounded listening totals use muted text. YouTube materials load automatically in the preferred primary language with English fallback and preserve local edits. Settings → Subtitles stores the preferred order; Editor shows needed tracks first. The secondary Refresh materials action retries metadata acquisition. Details allows a library-title change and replacement of the bounded offline cover without changing the source file.

Under Comments, load a bounded preview, copy text or save selected comments. Unselected preview comments are not stored. Saved comments retain their source links and can be edited locally. Select subtitle cues to create a note with the fragment's text, source times and text-record link. The shared library keeps these associations for online and offline copies; edits are not sent back to YouTube.

In **Settings → Backups**, export a data archive, review an import, or restore a saved version. Android uses the system document picker for export. Keep media files separately. Open a local recording again on the receiving device to grant access. Saved positions from different devices remain separate choices.

In **Settings → WebDAV**, connect both devices to the same HTTPS folder. Review and apply synchronization on the first device, then on the second. Session passwords must be re-entered after a desktop restart or Android interface reload. Automatic sync and local backups are optional. Scheduled work runs while the interface is visible. Automatic sync requires paused playback, a current WebDAV connection and a conflict-free preview. Local backups can run offline. Choose how many copies to keep and their maximum age, within a 48 MiB limit. Export a copy to keep it outside the app. A real Android-to-desktop exchange on your server still needs a device check.

## Next work

[FEATURE_PLAN.md](FEATURE_PLAN.md) contains requested behavior, the structured backlog, sleep-timer sequence, proposed stages, and open decisions.

- [ ] Verify local playback, saved positions, OS drops, and file associations on target desktops.
- [ ] Build and check Android native playback, system opening, notification controls, screen lock, and headset actions on a device. See `FEATURE_PLAN.md` for the check list.
- [ ] Replace the temporary Rachana icons with Shravanam assets and configure native launch icons.
- [ ] Verify dependency installation, source checks, PWA offline use, and each requested native target.
- [ ] Verify browser data recovery and exchange library data between a desktop and an Android phone on a real WebDAV server.

## Source and license

This repository retains its existing GPL license in `LICENSE`. The startup layout, offline-cache approach, and native-host approach are adapted from Rachana. The three PNG assets in `public/icons` are temporary copies of Rachana's application icon. The local pointer helpers retain the behavior previously supplied by the shared UI package.

## Library folder

At first startup, choose a library folder or keep using device storage. Change the choice in Settings → Data. Choose the same synchronized folder on each device through Google Drive, Syncthing or your preferred folder-sync application. Shravanam does not ask for that service's password. Keep the folder available offline. Android requires a document provider that exposes a writable directory; browser folder access requires a compatible browser and renewed permission when requested.

On desktop and Android the folder has the encrypted library of each device, covers, subtitles and a plain text copy of the settings without passwords. The later change wins, and changes of other devices wait until playback stops. After a new installation on Android choose the same folder: the settings return at once, the application starts again, and the library returns after you type the folder password. Changes made after the last exchange are not in the folder.

The rest of this section is about the browser version. Each device writes its own checked snapshots. Incomplete cloud copies do not replace local data, and conflicting edits remain available for review. New conflict-free data is merged while playback is paused. Paths, grants, credentials and playback caches remain private. Changing or disconnecting the folder keeps its existing files and your local library. Old-copy cleanup is explicit and retains the latest three complete publications for this device. Data snapshots contain text, positions, covers and effect settings; audio/video transfer is a separate optional action.

Causal revisions distinguish earlier edits from concurrent versions. Review conflicting text or deletion versions explicitly; recovery retains the replaced data. Positions remain separate per device, including deliberate rewinds. Bun can publish pending data with its interface closed and flushes on a normal exit. WebDAV sessions and scheduled backups still need the interface.

Use **Media copies** for a manual copy to the selected folder or restoration on another device. Auto runs with the interface open and its copy Retry restarts. Transfers show progress, verify size/hash and publish manifests only after media is complete. Restored media keeps its recording's notes and position without autoplay. Private playback caches remain separate. On Android the exchange runs after a pause, after you leave the app and by schedule; Android decides when scheduled work can run.

## Archive tools and local transcription

Library search covers saved text bodies and subtitle/transcript lines, groups matches by recording and opens timed results at their source position. Select materials to export a checked JSON archive with required linked records, or use Markdown and SRT/VTT convenience exports. These text exports do not replace a full library backup.

On desktop, Editor's transcription view can run an explicitly configured local whisper.cpp executable and model. Choose their paths and the spoken language, then start or cancel transcription. Valid timed output becomes a linked subtitle/transcript record. No model or executable is bundled or downloaded, and no media is sent to a remote service. The process integration has fixture tests; actual whisper inference has not been checked because no binary/model is installed. Android transcription remains pending.

## Website scripts

Settings → Site scripts supports explicit local import, editing and enabling on desktop and supported new Android APKs. Scripts use a limited userscript metadata subset with HTTPS match/exclude rules and document timing. Code stays private and outside library archives. It runs only in the separate muted website view, which has no app bridge. There is no automatic code download. Android requires a compatible System WebView; script timing/navigation still needs phone verification. Standalone PWA script acquisition remains pending.

Web (interface) updates were removed on 2026-12-18. The code is on branch `shelved/web-updates` of karatala-ts. They return only with a signature whose key is kept outside GitHub. To update the application, install a new complete package.
