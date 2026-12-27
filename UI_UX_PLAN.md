# ✅ COMPLETED: UI/UX rework: player, navigation, cards

Source: user request of 2026-12-16 (Shravanam project thread "Переработать UI/UX плеера и навигации").

Decisions taken without a question (change them here if they are wrong):

- "Library" is the renamed "Materials" view. History (Recent), Downloads and Trash become top-level pages too. All of them can be shown as tabs or kept in the menu.
- Default tabs: Library, Player, Authors, Playlists. The menu (right top corner) holds every other page: History, Downloads, Trash, Browser, Settings, and "Customize tabs".
- The Editor has no tab. It opens for one recording: from a Player button (current recording) or from the Edit action of any card. Back returns to the page that opened it.
- The Browser has no tab. It opens from the Player (current recording address) and from the card menu of any recording with a web address. The menu keeps one plain "Browser" entry.
- Marker delete: unnamed markers are removed at once (button or swipe left). A named marker asks in a small popup next to the marker. Undo is not added.
- Author is a new optional portable field of a media record (like album). It is not taken from the title automatically: the editor offers quick choices (channel name, parts of the title split at " - ", " | ", ":" and similar) and the user picks one. Bulk edit uses the existing selection mode.

## ✅ Stage 1: navigation

- ✅ Top row: Back, configured tabs (icons), menu button at the right.
- ✅ Device-local tab preferences (order and visibility), with a "Customize tabs" dialog in the menu.
- ✅ Library sub-tabs move to the top row; the Library header keeps only search, sort and layout.
- ✅ Rename "Materials" to "Library".
- ✅ Remove the Server button from Settings (with its call).
- ✅ Remove the Editor tab; open Editor from Player and from card Edit actions.
- ✅ Remove the Browser tab; open Browser from Player and from card menus.

## ✅ Stage 2: player markers

- ✅ Every marker kind can be removed: pause, rewind, signal, sleep, bookmark.
- ✅ Unnamed: remove at once (button or swipe left). Named: small confirmation popup.
- ✅ One mixed list of all markers in time order (sleep rows, return points and bookmarks together), filter still applies.

## ✅ Stage 3: recording cards everywhere

- ✅ Show duration on every card (from saved progress, when known).
- ✅ Show file size in MB when a local copy exists.
- ✅ "Delete" action with confirmation on every card (moves to Trash; Trash itself deletes permanently).
- ✅ Long hold on a card enters selection mode (bulk actions: queue, trash, set author).
- ✅ Swipes: Trash left = delete permanently (with confirmation), right = restore. Check swipes in History, Downloads, Playlists.

## ✅ Stage 4: Browser history and not downloaded items

- ✅ Browser history rows get the same actions as library recordings: download, edit, queue, delete, share. Every visit has Play, Edit, Download, Open in Browser and Remove from History (with confirmation). A visit of a recording that is already in the library also has Play next, Add to queue (also by swipe right), Share and Select (bulk queue, author, Trash). A visit that is not in the library yet becomes a recording when it is played or edited; then it gets these actions too.

## ✅ Stage 5: Authors

- ✅ Optional `author` on media records (format, validation, FORMAT.md).
- ✅ Authors page: list authors with recording count and total duration; open an author to see their recordings.
- ✅ Editor: author field with quick choices from channel and title parts.
- ✅ Bulk "Set author" for selected recordings.

## ✅ Stage 6: Effects look

- ✅ Review the Effects panel layout at phone width and make it compact and consistent with other panels.

## ✅ Stage 7: later notes from the user (2026-12-16)

- ✅ Card looks chosen from the `/?demo=cards` page: raised cards, inner selection outline, hidden swipe shelves at rest, no dark corners while swiping.
- ✅ Collection cards: one Stack look (two sheets, middle lighter); count badge at the bottom right. The Fan style and its setting were removed on 2026-12-26.
- ✅ The count badge opens and closes the group (Library, History, author groups); members follow the playlist order.
- ✅ Author page: recordings of one playlist collapse into one group with "Set author for all".
- ✅ Open playlist and open group sit on one darker panel.
- ✅ Queue sheet rows and Clear with confirmation; mini player time and duration beside the progress bar.
- ✅ History: day headings, browser visits as a globe icon with time only, playlist visits grouped, compact listening-history button at the right.
- ✅ All settings pages use one row layout (label left, controls in one right column, same width and headings).
- ✅ Error notices float above the mini player and do not cover the navigation or section tabs.

## ✅ Stage 8: Settings redesign (2026-12-26)

- ✅ Settings opens on a list of sections with a search, in four blocks: App (Appearance, Playback, Controls), Listening (Sleep, Voice and time, Alerts, Subtitles), Data (Library and sync, Backups, Storage) and More. Each row shows the current state in one line. The row of section icon tabs is removed.
- ✅ A section has Back in its sticky header; the Android system Back also returns to the list. A wide panel shows the list and the section side by side.
- ✅ Rows sit in groups: a muted heading and one card without borders. Small settings stay in place; only large content (log, script and parser editor, theme editor, sound pattern, media copy list, WebDAV sign-in) has its own page or window.
- ✅ The search finds single settings and marks the row in its section.
- ✅ One place for duplicates: diagnostics in More, the Time of day on/off in Voice and time, one return to the pre-change copy in Backups.
- ✅ Confirmation before: clear cache, disconnect folder, clear log, delete parser, delete through a conflicting version, default sound pattern.
- ✅ Library and sync shows "Exchange on pause" with Resume after a restore only on this device; Backups has Restore… beside Save and Open.
- [ ] Check the new Settings on the phone (APK) at 150 percent, including the system Back button.
- ✅ A YouTube stream that closes while paused is not an error; the next Play loads a fresh stream address at the same position.

## Stage 9: Player on tablets and wide windows (2026-12-26)

- ✅ The layout depends on the logical window size after scaling (player-stage.ts): phone below 700 px; portrait from 700 px with the Markers/Queue panel below; two columns for a low landscape window from 640 px and for every window from 900 px; three columns (queue, player, markers) from 1600 px when there is a queue.
- ✅ PlayerStage.svelte fills the window height, keeps the player centered and still, and lets the panels scroll. Only the Player lifts the 1080 px page limit.
- ✅ One control row (Bookmark, A-B / Back, Play, Forward / speed, Repeat, Shuffle) without the queue button; Shuffle moves to the queue panel when the row is narrow. The current chapter stands between the times.
- ✅ The queue is the same PlaybackQueueSheet, docked in the panel. The markers list stays one PlaybackTimeline instance. An empty marker panel shows a short hint.
- ✅ The owner chose variant E for the player block: title at the left with album and state, tools and a "More" menu (Open, Editor) at the top right, three capsules under the timeline with Play exactly in the middle.
- [ ] Check on a real tablet and on a desktop window (APK and Debug Desktop), including native video in the mpv window and the Android video screen.

## Stage 10: Marker list and its filter (2026-12-26)

- ✅ The filter is the shared UiFilterSegments: one calm row with the colored icon of each kind, without numbers (the count is in the tooltip). A press keeps one kind, a stroke chooses or removes several, Ctrl and a press switch one kind, the arrows move between segments; an empty choice shows all.
- ✅ Rows: name at the left, icon and time in one even right column, no colored strip and no time badge. Chapters are bold and the other rows are indented under shown chapters.
- ✅ Pauses and rewinds show no text unless named; two or more of them in a row collapse into one row with their icons ("+N" after 7), which opens and closes with a press.
- [ ] Check the stroke on the filter with a finger on the phone (APK) and the list in a recording longer than one hour.

## Stage 11: Desktop mini player (2026-12-26)

- ✅ The desktop mini player (from 720 px) follows variant Zh: transport at the left, the title with the state icon and the current time over the progress bar, the tools at the right; the phone mini player is unchanged.
- [ ] Check the desktop mini player in Debug Desktop with a recording longer than one hour and with a downloading YouTube recording.

## Stage 12: A-B segments as markers (2026-12-26)

- ✅ A complete A-B loop is saved as a segment marker of the library; the marker list has the filter "A-B segments" with its own icon and color; a press repeats the segment; rename, selection, copy and removal work as for bookmarks.
- [ ] Check segments on the phone after the new APK: the notification A-B button, the exchange with the desktop and an archive with segments.

## Stage 13: Wide player as in mockups E and Zh (2026-12-26)

- ✅ Collection stack: the front card has the full width, the lower sheets show only below it, centered and narrower.
- ✅ Wide mini player, capsules, timeline bar with pins, activity cells and time row, title 26 px and the markers panel sizes follow the mockups with explicit sizes.
- ✅ The More menu of the wide Player is one popup: Listen/Watch first, then a flat list without submenus.
- ✅ Development gallery of all card states at /?demo=gallery, not in the production build.
- [ ] Compare side by side with the mockups at 840, 1024x768, 683x512, 1920x1000 and 150 percent; fix the measured differences.

## ✅ Stage 14. Card states, variant 2 (2026-12-26)

- ✅ One shared file icon for every state of a web recording: cloud, teal cache ring, clock, download ring with an arrow, yellow paused ring, red triangle that downloads again, green arrow into a tray. A paused download is its own state.
- ✅ Listening ring around Play with "Left N min"; a full green ring, a check on the cover and a quieter title when listened.
- ✅ The current recording has the accent card surface, bars on the cover while it plays and a pause sign while it is paused.
- ✅ A check means only "listened": the mini player and the queue use other icons.
- ✅ Playlist cards use the data that they have; a compact row and a card without Play are described in src/AGENTS.md.
- ✅ The development gallery shows all states with ?view=, ?theme=light and ?lang= for snapshots.
- [ ] The owner checks the result on the phone and in the desktop app.

## ✅ Stage 15. Player on a phone (2026-12-27)

- ✅ The speed is kept, saved and shown in 0.01 steps: an Android float 0.8 is the 0.8 entry, also in config.ini and the library; saved values are fixed on read.
- ✅ Portrait phone: block E with one markup for every layout, a 16:9 cover, one file icon, the More popup, capsules in rows.
- ✅ Phone on its side: two columns from 600 px, one column below; no cover and one control row in a window lower than 420 px.
- ✅ Mini player: the same panel on a phone, tools when there is room, two rows below 400 px, no pin row on its side.
- [ ] The owner checks it on the phone after the next APK (the speed fix of the service needs it; the interface fix works without it).
