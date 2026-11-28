# Windows System Controls

## Purpose

- Owns the native helper for Windows system media controls, explicit global shortcuts and lock/display-state observation.

## Ownership

- `system-controls.ps1` compiles its bundled C# helper through Windows PowerShell and .NET Framework. A hidden top-level WinForms window owns `RegisterHotKey` registrations. An unplayed Windows MediaPlayer supplies manual SMTC; it has no media source and does not decode or play audio.
- `desktop/system-controls.js` owns the helper process, its line-based JSON protocol, playback state publication, observed lock/display state and validated command routing to the Bun media owner.

## Local Contracts

- Keep all playback in mpv. Disable MediaPlayer's command manager and send SMTC actions to Bun. Play/Pause/Stop are idempotent pause commands; Previous/Next use the configured time jumps.
- Keep the helper alive independently of the app WebView. Unregister shortcuts and disable the media session on quit or stdin closure. Stop only the helper process owned by this host.
- Accept only state, shortcut configuration, and quit through stdin. Return JSON state/action messages on stdout; never accept paths, stream URLs, or executable code from the page.
- Register explicit modifier combinations through `RegisterHotKey`, with no keyboard hook. Report conflicts instead of taking another application's shortcut. Media/headset controls use SMTC, not globally registered media keys.
- Configuration accepts `mediaEnabled` independently of the explicit shortcut list. Disabled media control closes SMTC without stopping WTS/display observation or custom shortcuts. Hotkey actions carry `origin: shortcut`; other actions remain subject to the shared media switch. Shared TypeScript supplies enabled media keys and an empty shortcut list by default.
- Observe system lock/display state through the existing hidden helper, without keyboard/mouse hooks or another process. Use WTS session flags for lock state and `GUID_SESSION_DISPLAY_STATUS` power notifications for display state. Only known locked plus known display-off is eligible; on, dim and unknown states hold the countdown. Wake and unlock feed activity resets even if the session stays locked. Protocol checks do not establish actual lock-screen or monitor routing.
- Bundle this source as text. Do not require an installed Windows SDK, separate .NET SDK, downloaded assemblies, or repository-relative files at runtime.

## Verification

- `tests/system-controls.test.js` checks media-action mapping and shortcut validation. Native SMTC session discovery, command routing, registration, and shutdown are separate Windows checks. Real headset-button routing remains a device check.
