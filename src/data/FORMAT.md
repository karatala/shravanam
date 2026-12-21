# Library archive v1

The implemented archive is a UTF-8 JSON file. It contains library data and bounded cover images. Audio/video bytes, local file paths, Android URI grants, credentials, website sessions, download indexes, userscripts, device-local timer/voice settings, and derived indexes are not part of this format. User text and public source links remain user data; this is not a text-redaction format. Archives are unencrypted. Browser, desktop and Android export this format from their own stores.

## Envelope

| Field | Value |
| --- | --- |
| `format` | `shravanam-library` |
| `version` | `1` |
| `createdAt` | Nonnegative integer Unix milliseconds |
| `mediaIncluded` | `false` |
| `payload` | `{ "schemaVersion": 1, "records": [...] }` |
| `sha256` | Lowercase SHA-256 of the canonical envelope with `sha256` omitted |

Canonical encoding recursively sorts object keys with JavaScript string ordering, preserves array order, uses JSON string/number encoding, and adds no whitespace. SHA-256 uses its UTF-8 bytes. The checksum detects altered content; it is not a signature. Object-field order and formatting outside strings do not affect validation.

The archive limit is 16 MiB; the payload allows at most 20,000 record variants. String and collection limits are enforced by `model.ts`. Unknown fields and versions are rejected rather than discarded. References must resolve within the archive. A record ID cannot be shared by different kinds.

## Records

Each record has `id`, `kind`, `updatedAt`, `value` and optional `revision`. A revision has `changeId` (`<deviceId>-<counter>`) and a `clock` map of at most 128 device counters. Counters are positive safe integers. A change ID is immutable; reusing it for a different payload is rejected. Missing revision metadata identifies legacy unknown ancestry. IDs match `[a-z][a-z0-9_-]{0,95}`. `updatedAt` is nonnegative integer Unix milliseconds; it is not used to pick a winner during import. Browser and desktop local records use installation-local random prefixes and transaction-owned counters. Imports keep IDs and advance the local counter when needed to avoid reuse. Playback settings use the reserved ID `playback-settings`.

Desktop source and media IDs are `s-` and `m-` followed by the SHA-256 of the canonical source URL. This links known online and downloaded copies without comparing titles. Desktop progress IDs are `p-` followed by the SHA-256 of device ID, `:`, and media ID. A different device therefore has a separate progress record. A new device starts at zero until the user selects an imported saved position. A local rewind is not replaced by another device's larger position.

| Kind | Value fields | References |
| --- | --- | --- |
| `media` | `title`, optional `album` (nonempty, single line, at most 4096 characters), optional `author` (nonempty, single line, trimmed, at most 512 characters), optional `duration` (seconds that the source reported before the recording was first opened, above 0 and at most 100 days; a feed import fills it once and never replaces it; saved `progress` duration wins when both exist), `mediaType` (audio/video), `file` (name/size/lastModified, optional lowercase SHA-256, or null), `sourceId` (ID or null) | Source |
| `recording-state` | `mediaId`, `trashed` (boolean), optional `listened` (boolean, the listened mark set by hand; without it the interface counts a recording as listened when a device played it to the end or the listening history covers 90 percent of its duration) | Media; portable soft-trash state and listened mark |
| `source` | `title`, `url`, `sourceType` (video/channel/playlist/site) | None; HTTP(S) URLs without embedded username/password |
| `progress` | `mediaId`, `position`, `duration`, `completed` | Media |
| `history` | `mediaId`, `startedAt`, `endedAt`, `from`, `to` | Media |
| `note` | `targetId`, `text`, `time` (seconds or null), optional `fragment` | Media, source or playlist (a note about a whole playlist or channel list); a fragment references a text record |
| `bookmark` | `mediaId`, `time`, `label` | Media |
| `text` | `targetId`, `role` (description/comment/subtitle/transcript), `language`, `original`, `edited` (text or null), `cues` | Media or source; each cue has start/end/text |
| `image` | `targetId`, `role` (`cover`), `dataUrl` | Media or source; bounded inline JPEG/PNG/WebP |
| `youtube-materials` | `mediaId`, `language` | Media; successful metadata attempt for the requested language |
| `chapter` | `mediaId`, `start`, `end`, `title` | Media |
| `playlist` | `title`, ordered `mediaIds` | Media |
| `audio-effects` | `mediaId`, `settings` (cassette correction, three EQ bands, compressor, limiter, noise gate and sample range) | Media; validated by `audio-effects.ts` |
| `settings` | `speed`, `backward`, `forward` | None |

Playback and cue positions are nonnegative seconds, including fractional values. History dates use integer Unix milliseconds. Settings keep the player's speed bounds of 0.25 to 3 and seek intervals of 1 to 600 seconds. Original retrieved text and its local edited copy remain separate. Desktop and Android record listening spans, create bookmarks and import available chapters and selected-language captions from YouTube. Imported text and local edits use the same records as manual SRT/VTT import.

An explicit media album and author travel with the record. The author is never derived automatically; the interface only offers choices (channel name, title parts) that the user picks. When omitted, the interface may derive an album from exact playlist membership and shorten the displayed track title. The original `title` stays in the archive and remains searchable.

A note's optional `fragment` has exactly `textId`, `start`, `end` and `quote`. It retains the selected subtitle span and up to 50,000 quote characters, even after the current subtitle text is edited. The referenced text record must remain in the library. YouTube descriptions and manually selected comments use existing text records. A saved comment retains its author and public comment/source URL in its original text. Unsaved comment previews are not exported or synchronized.

A cover image uses a `data:image/jpeg;base64,...`, `data:image/png;base64,...` or `data:image/webp;base64,...` value with a matching file signature and at most 256 KiB decoded bytes. Remote image URLs, SVG and other formats are rejected. Cover images stay available offline and count toward the total 16 MiB archive limit; they do not change the envelope's `mediaIncluded: false`, which excludes audio/video files.

A recording's soft-trash state requires the ID `rs-` followed by the lowercase SHA-256 of its ASCII media ID; import and recovery reject an arbitrary ID. `trashed: true` hides the recording from Library and Recent browsing without deleting or changing media, source, progress, history, texts, notes, images, playlists, file bindings or audio/video bytes. Restore saves `trashed: false` as a new causal descendant. Keep the state in complete archives and synchronization; it is not a deletion tombstone and has no automatic expiry or permanent purge. Active playback remains independent of browse visibility. Concurrent states retain the normal review policy.

Automatic YouTube material retrieval stores one `youtube-materials` marker per canonical recording and requested language after a successful import, even when that language had no available subtitles. The marker prevents repeated automatic requests; manual retry can still add missing material. Failure does not create a successful marker. Captions can fall back to English and retain `language: "en"` on their text record while the marker retains the requested language. Stable source-derived IDs prevent repeated imports from duplicating covers, captions, descriptions or markers. Existing original text, local edits and chapters remain intact. Comments are retrieved and saved only through the user's separate actions.

Audio effects are recording data, not global player defaults. The first `audio-effects` variant for a media ID is active. Noise suppression is a learned RMS noise gate for quiet sections; it does not remove overlapping hiss under speech. `sampleStart` and `sampleEnd` are source seconds for a 0.1 to 30 second sample. Noise sample bytes and active A/B playback state are not stored in archives.

## Merge and recovery

Different variants may have the same ID and kind. The first variant is active. Exact canonical duplicates are rejected inside an archive and skipped when merging two valid libraries. Causally newer variants supersede their known predecessors during merge. Concurrent variants and legacy unknown ancestry stay reviewable. The user may explicitly put archive variants first; the default keeps local variants first. Timestamp order does not resolve conflicts and maximum playback position does not override an intentional rewind.

Browser records are separate IndexedDB rows. Playback updates the active progress row, retaining other imported variants. Import re-reads the current library and merges in one transaction, storing a pre-import snapshot in that transaction. No-change imports do not replace the recovery copy. Restoring the local copy swaps it with the current library in one transaction, allowing the replaced data to be recovered. This is one local recovery slot, not an external or scheduled backup; export a file to keep a durable independent copy.

Import/restore increments a generation counter. Browser players opened with an older generation cannot save progress, settings, or new bindings. They pause on the next failed progress checkpoint and ask for a page reload. The initiating browser player is stopped before applying an import; reselect the media file afterward. Desktop pauses playback, flushes progress, and releases the active binding before data replacement. A failed flush blocks replacement without discarding the active binding or its cached progress.

## Desktop persistence and snapshot boundary

`desktop/library-store.js` stores records, device identity/counters, local bindings, generation, and one previous library in `library.json`. Writes replace one private file atomically. Memory changes only after the replacement succeeds. Import and recovery swaps commit their records and previous copy together. The local storage revision counter records file changes; `sync.counter` allocates causal change IDs and `sync.pending` retains coalesced unpublished local changes. All are committed with the data. Verified publication acknowledges its captured changes, keeping later writes pending.

Migration reads valid `playback.json` recent files, canonical sources, positions, source aliases, and speed/seek settings once. It keeps the original file. Missing local files remain logical records with local paths for later access checks. Canonical source bindings map downloaded copies to the same media record and device progress. Native path hashes are private binding keys, not portable record IDs. Reopening an imported local file can reuse one unique filename/size/modification-time match; explicit relinking can select a renamed/changed local file after streaming SHA-256 verification without changing logical identity.

The Bun playback owner saves stable progress while the WebView is absent. It caches the last valid position before a player stop or disconnect; loading and bootstrap events cannot replace it. Export and synchronization use a serialized host snapshot after progress is saved. A failed save must block export or data replacement instead of producing a successful backup with stale progress.

Desktop archives do not copy the native profile. `playback.json`, downloaded files and indexes, userscripts, website profiles, WebDAV login settings, and timer/voice preferences stay outside the archive. Development and native application profiles remain separate. Android SharedPreferences and URI grants are not migrated by either desktop or browser exports.

## Android storage

Android uses a private versioned document for the library, bindings, one previous copy and pending playback updates. The service keeps URI grants and owns progress while the interface is closed. The adapter collects known service progress and listening history, commits records and then acknowledges collected spans. Imported positions from other devices remain available for explicit selection.

## WebDAV synchronization

WebDAV is the first selected synchronization adapter, implemented on desktop and Android. The adapter creates `shravanam-v1/` under an HTTPS folder and uses `<deviceId>.json` for each device's archive. Preview reads at most 128 owned device filenames from a listing no larger than 1 MiB. Archive and record limits still apply. Only same-origin files in that folder are read; redirects are rejected.

Apply uploads the merged library to this device's file before importing incoming records locally. Existing files require a strong ETag and `If-Match`; a new file uses `If-None-Match: *`. A conditional-write conflict leaves local records unchanged and requires a new preview. Reads and checksum/schema validation must complete before any incoming records are imported. Repeating the same merge does not duplicate exact records. Both text variants and separate device progress remain available; the shared merge uses causal revisions and deletion markers, while preserving separate device progress.

The password stays in the desktop host or Android interface session. Private device settings store only folder address, username, and last successful sync time. Disconnect clears the session password and preview without clearing library records. HTTPS protects transport; the app does not encrypt archive contents on the server. Real server permissions, strong ETags, and multi-device behavior still require a device check.

## Browser migration and file matching

The adapter migrates valid `shravanam.position.*` and `shravanam.playback.settings` localStorage entries once. It retains the original entries. Invalid legacy entries are counted and reported; they remain in the old storage but are absent from the new archive. A failed migration transaction does not mark migration complete.

File bindings are local and are not exported. On reopening a file without a valid binding, the browser can reuse exactly one media record with matching filename, size, and modification time. This is a metadata match, not content verification. If several distinct records match, a new record is created rather than silently merging them. Explicit relinking verifies a newly selected file with streaming SHA-256, keeps the logical media ID and requires confirmation for changed or previously unhashed content. Paths and handles stay device-local. Reopening an already bound file uses its existing logical media ID.

The local metadata store also keeps up to 20 recent files and optional read-only File System Access handles. Neither handles nor this device-local order are exported or included in recovery snapshots. Recent entries whose media records no longer match the active library are hidden. Startup restores the last file paused only when its handle remains readable and its metadata matches. A click can request read permission again; unsupported browsers and ordinary file-input selections require reselection. Media bytes are never copied into IndexedDB by this feature.

Optional native backup and sync schedules run while the interface is visible. Local backup versions are checked before rotation by count, age, and the 48 MiB limit. Automatic synchronization requires idle playback and a connected session. Conflicts require manual review. Causal revisions, coalesced outgoing changes and synchronized deletion are implemented. Media attachment transport, encryption and native device acceptance remain separate work.

## Causal deletion and conflict review

The payload can contain a bounded `tombstones` array. Each entry has `id`, `kind`, `revision` and nonnegative integer `deletedAt`. Markers are portable; the device-local outbox is not. A dominating deletion suppresses a known older record; a concurrent edit and deletion remain a reviewable pair. A restored record gets a new causal revision that covers the observed deletion. No wall-clock or largest-position heuristic resolves a conflict. Missing referenced parents are conservatively retained until related delete/edit conflicts are resolved, so synchronization cannot orphan a local note or playlist. Choosing deletion is blocked while other records still reference that item. Existing unnamed bookmark removal is the current creation flow for deletion markers. Tombstones have no automatic age-based collection.

Per-record resolution checks the exact reviewed choices before changing data and retains the prior library in recovery. The selected record or deletion becomes a new local descendant; stale reviews must be repeated. Old unversioned archives can still be imported, but their unknown ancestry cannot override a versioned deletion silently.

## Android background publication

Android background collection and folder publication run the same record, causal and archive rules in a service interpreter. The host supplies SHA-256 and file I/O; it does not implement a second schema. A checked publication acknowledges only captured changes after read-back validation. Incoming changes merge only while paused with the interface absent and no causal conflicts. The previous library remains in private recovery. Private pending playback values include a native activity revision, so Play/Pause or another user action after a merge cannot apply an old rewind. Pending values, native activity revisions, local bindings and the outgoing queue stay outside archive payloads.

## Optional media in the external data folder

Media files are separate from archive v1. A strict, at most 16 KiB sidecar `asset-<mediaId>-<sha256>.json` has exactly `format: "shravanam-media"`, `version: 1`, `mediaId`, `title`, `kind`, `file` (name/size/lastModified/sha256) and `blob`. The blob is `media-<sha256>.<supported extension>` and at most 20 GiB. The original file's path and permission never appear in this sidecar. Writers stream to owned temporary storage, check actual size/hash, verify the completed blob and publish its manifest last. Readers do not advertise incomplete or unverified files. Cancellation removes only owned unfinished output; verified completed blobs are retained. Browser retries repair an interrupted owned hash name under a per-blob Web Lock; a valid completed blob is reused.

Copying defaults to manual. Optional automatic copying is device-local and runs from the visible interface; it does not automatically download media from a website. Copies can be restored only after the matching logical library record is present. Existing different/unverified local content requires confirmation; original media identity, source links, notes and positions remain. Transfer Retry restarts an owned copy; byte-range resume and automatic deletion of completed shared media are not implemented. External Google Drive, Syncthing or another folder provider owns network transport and remote storage.

## Android app data folder

The chosen folder has one subfolder for each device, for example `Shravanam-Pixel 8`. Its marker `shravanam-profile.json` names the profile and the device. The app reads and writes these files directly:

- `library.json`, `webdav.json`, `backup.json`, `schedule.json`: the Android library documents. No passwords.
- `player/playback.json`, `listening.json`, `queue.json`, `sleep.json`, `interface.json`, `video-captions.json`, `site-configs.json`: `{version: 1, values}`. Each value has its Android type and text: `{"position.abc": {"type": "long", "value": "1000"}}`. The list of local files with Android access is not there.
- `device.json`: `{version: 1, device}`. Data from another device gets a new library device ID.
- `state.json`: only from the first test version. It had all player files in one; the app reads it when the `player` files are missing.
- `settings.json`: `{version: 1, values}` with interface settings.

A replaced file stays as `name.shravanam-old-N`; the newest two are kept. Device exchange files `<deviceId>-N.json` stay in the root of the chosen folder.
