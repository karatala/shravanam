# Linux desktop adapters

## Purpose

- Own explicit desktop registration and session-bus media/control I/O.

## Ownership

- `register-file-types.py` installs the user's Shravanam desktop entry without selecting default applications. The entry has the icon `org.karatala.shravanam.png` beside the program and the window class `shravanam`. Do not use writeLinuxDesktopEntry of the shared icon tool: it writes the same file without MimeType and changes the user's menu during a build.
- `system-controls.py` uses system Python 3 and PyGObject/Gio. Bun embeds this source and starts it in isolated Python mode, with no downloaded modules. It exports a separate MPRIS instance, observes logind `LockedHint`, and returns bounded JSON events to shared TypeScript.

## Local Contracts

- MPRIS Raise/transport/position/rate/volume return validated primitive actions to Bun; never load a URI supplied by another process. Metadata contains only the current title, track ID, duration and rate, without source URLs or private paths.
- X11 registers explicit modifier keys through XGrabKey, reports BadAccess conflicts and reads DPMS. Wayland uses GlobalShortcuts CreateSession/BindShortcuts with normal portal consent and the actual installed `org.karatala.shravanam.desktop` identity. No xinput/xdotool, compositor configuration writes or fallback keyboard capture. Portal rejection leaves MPRIS available.
- Shared defaults enable OS media control with no global shortcuts. Empty shortcut configuration releases registrations and never requests portal consent. Disabling media control releases only the MPRIS name and rejects its stale methods; logind/display observation, the session bus and explicitly configured shortcuts remain active. Re-enabling restores the owned MPRIS name. Tag shortcut actions separately from media actions for the shared guard.
- Lock state and display power are independent. logind supplies `LockedHint`; X11 DPMS or GNOME Mutter's documented `PowerSaveMode` supplies display power. Other Wayland compositors can remain unknown. Never substitute idle time for lock, change power state or set LockedHint. Missing/stale sources clear eligibility and keep the sleep timer held.
- Session bus, Python/Gio, portal backend and optional X11/Xext libraries are OS dependencies. Report unavailable capabilities with setup guidance. Do not install them automatically or bundle another interpreter.
- Quit/stdin closure releases this helper's bus name, keys and portal session. No helper action changes playback ownership or library data directly.

## Verification

- Shared protocol/launch tests use memory processes. Python syntax and MPRIS/portal method tests use fake Gio objects without an OS session. Real GNOME/KDE/X11/Wayland, headset and desktop-permission checks remain pending.
- Primary references: [MPRIS](https://specifications.freedesktop.org/mpris/latest/Player_Interface.html), [GlobalShortcuts](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html), [host identity](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.host.portal.Registry.html), [logind](https://freedesktop.org/software/systemd/man/latest/org.freedesktop.login1.html), [Mutter display state](https://github.com/GNOME/mutter/blob/main/data/dbus-interfaces/org.gnome.Mutter.DisplayConfig.xml).
