# VS Code Development

## Purpose

- Owns shared tasks and browser/native development-terminal launch configurations.

## Ownership

- `tasks.json` calls existing Bun package scripts and the common Git synchronization tool from vendor/shared/tools/repo-sync.ts. Shravanam.code-workspace owns portable Git settings and the Start/Handoff buttons. Local registration paths and credentials stay outside Git; see vendor/shared/docs/REPOSITORY_SYNC.md.
- `launch.json` follows Rachana's `node-terminal` pattern and runs the selected Bun script from the workspace root.
- `Debug Desktop` / `Shravanam: Dev (desktop)` run `bun run dev:desktop`: build development assets with source maps, open the system WebView with DevTools, and create the native tray. Use port 47870 and the normal `Shravanam` profile. Close an existing desktop instance first; otherwise single-instance delivery uses that existing host. Restart after source changes.
- `Debug app` / `Shravanam: Dev` use Bun-owned mpv playback. `Debug Web (PWA)` / `Shravanam: Dev (web PWA)` run `bun run dev:web` for the standalone browser adapter. Both use port 3000; run only one at a time.
- `Debug Android LAN` / `Shravanam: Dev (Android LAN)` run `bun run dev:android` on port 3001. This serves only development web assets over the LAN and reloads connected interfaces after successful builds. Install a debug APK and select the printed address with its native Server button. It uses Android native playback and never connects to desktop mpv. The terminal launch does not build, install, or open an APK.
- `Shravanam: Deploy (Android, alongside)` runs `bun run android:deploy --alongside`. It builds and installs the local `Shravanam Dev` debug copy on all connected ADB devices, and uses the last APK when the sources did not change. Set `ANDROID_SERIAL` before starting VS Code to select one device.

## Local Contracts

- Open `http://127.0.0.1:3000` manually in the user's browser. Do not add browser-specific launch configurations or attach a browser debugger without a request.
- Keep development source maps for browser developer tools. Terminal launch does not attach VS Code to frontend code.
- Android LAN requires the phone and computer on the same reachable network and Bun allowed through the private-network firewall on port 3001. Enter the server's printed Wi-Fi URL in the debug app. Keep the URL local, not in versioned configuration. Use the native Built-in interface action to clear a saved server selection; `bun run prepare:android` removes only the build-time URL.
- The browser launches do not create a tray. Use `Debug Desktop` to check native tray and background controls. Use the WebView's DevTools for native frontend breakpoints.
- Use either F5 or the matching development task, not both. Stop the terminal process with Ctrl+C; a development task can also be stopped through Tasks: Terminate Task.
- Do not pass Vite's `--host` argument to the Bun server; it does not parse this option.
- Keep personal `settings.json`, browser profiles, and other editor state ignored. Version only these shared tasks, launch configurations, and this contract.
- Desktop and Android are the first native targets. Default browser debugging controls the shared native desktop player and requires mpv. Native window drops/associations, tray controls, and Android background behavior still need their own checks. Browser reload does not stop Bun playback; stopping the terminal does.

## Work Guidance

## Verification

- Check task names, script names, URLs, and JSON structure when changing these files.
- Verify terminal launch and browser developer tools when requested.

## Child DOX Index
