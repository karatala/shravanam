# macOS desktop adapters

## Purpose

- Own macOS document intake and the independent system-control helper.

## Ownership

- `Launcher.swift` starts/contacts Bun and forwards OS document events.
- `SystemControls.swift` registers MediaPlayer remote commands and Now Playing metadata, Carbon modifier shortcuts, NSWorkspace display/session events and read-only CoreAudio output-volume listeners. Media stays in the Bun-owned mpv/IINA engine.
- `scripts/build-desktop.js` compiles the helper beside `ShravanamHost` in the app's MacOS directory. Development can use the checked-in Swift source through Xcode Command Line Tools. Missing tools/package files produce an actionable unavailable state.

## Local Contracts

- Use bounded JSON lines with the shared `src/system-controls.ts` policy. Native code supplies OS events and primitive unit/key conversions; do not duplicate time-jump rules, access media paths, play silence or install keyboard taps.
- Register explicit modifier shortcuts only. Report registration failures; do not change another application's bindings or IINA's global preferences. Helper shutdown unregisters only its keys, clears its Now Playing metadata and releases listeners.
- Shared configuration defaults to enabled OS media control and no global shortcuts. `mediaEnabled: false` disables remote commands and clears Now Playing while CoreAudio/workspace observation and explicitly configured shortcuts stay active. The owned IINA process receives process-only `useMediaKeys`/`useAppleRemote` overrides; installed IINA preferences and other processes remain unchanged.
- Screen sleep comes from CoreGraphics/NSWorkspace. Session switching or idle time is not proof of lock. Report `sessionLocked: null` and `screenLock: false` until a supported lock source exists; the common timer stays held. Wake, session changes and observed output-volume changes can reset activity. Do not use private lock keys or Accessibility bypasses.
- The helper does not play audio. Actual Now Playing eligibility, headset routing and coexistence with installed IINA require macOS checks. Never equate source/protocol tests with native acceptance.

## Verification

- `tests/system-controls-platforms.test.ts` checks launch selection, shared protocol, ownership restoration and required source boundaries. No Swift helper was built or executed on Windows.
- Primary references: [MediaPlayer events](https://developer.apple.com/documentation/mediaplayer/handling-external-player-events-notifications), [display sleep](https://developer.apple.com/documentation/coregraphics/cgdisplayisasleep(_:)), [session switching](https://developer.apple.com/documentation/appkit/nsworkspace/sessiondidresignactivenotification).
