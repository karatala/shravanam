# Native Integration

## Purpose

- Own durable native source used by desktop packaging and mobile preparation.

## Ownership

- `macos/Launcher.swift` receives macOS open-document events and starts or contacts the Bun host.
- `linux/register-file-types.py` installs the current user's Open With entry from packaged metadata.
- `scripts/desktop-associations.js` owns Windows registration output and shared packaging metadata.
- `android/` owns the Media3 service, local Capacitor plugin, and Android app overlay. Its child contract owns Android lifecycle and permission rules.
- `windows/` owns the bundled Windows media-session, global-shortcut and lock/display-state helper. Playback and timer policy stay in Bun/TypeScript; the helper supplies OS events through its hidden message window.
- `macos/` owns the document launcher and MediaPlayer/Carbon/CoreAudio system-control helper. `linux/` owns desktop registration and Python/Gio MPRIS, shortcut portal and lock/display observation. Shared TypeScript owns commands and countdown eligibility.

## Local Contracts

- Pass file paths as argument arrays, never shell commands. Keep cold-launch file requests until the host starts.
- Register Shravanam as an available viewer. Do not change existing default applications.
- Desktop registration is an explicit user action. Keep the application at the registered location. Android declares incoming media files, text sharing, and supported YouTube HTTPS links. Keep default link handling under user control.
- Native sources do not establish verified behavior on a platform. Keep device checks in `FEATURE_PLAN.md`.

## Work Guidance

## Verification

## Child DOX Index

- `windows/AGENTS.md`: SMTC state/actions, global shortcut registration, helper lifetime, and bundling contract.
- `android/AGENTS.md`: Android playback owner, media session, content-URI intake, and generated-project integration.
- `macos/AGENTS.md`: Now Playing, remote commands, explicit shortcuts and supported display/activity signals.
- `linux/AGENTS.md`: MPRIS, X11/portal shortcuts, logind lock state and independent display-power observations.
