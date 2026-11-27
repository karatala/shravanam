# Library Data

## Purpose

- Own the shared record model, archive codec, WebDAV protocol, backup retention, Android playback projection and browser storage.

## Ownership

- `model.ts` defines and validates versioned records and references. Shared validLibrarySave permits library title/cover edits while keeping file identity, source ID and media type unchanged. Android descriptor checkpoints and desktop source refresh retain an edited title rather than replacing it with the source title. Imported variants with the same logical ID are preserved; array order selects the current version.
- Notes can retain a subtitle `fragment` with a referenced text ID, source start/end and the selected quote. Keep the original text record when a note refers to it. Description, saved YouTube comments and subtitles use existing text roles with separate original/edited copies.
- `image` records keep bounded offline cover data linked to a media/source ID. `youtube-materials` records keep a successful metadata-attempt marker per media ID and requested subtitle language, including when no subtitles were available.
- `archive.ts` owns bounded JSON archives, canonical SHA-256 integrity checks, and non-destructive merge previews.
- `browser-store.ts` owns IndexedDB transactions, legacy browser migration, local file bindings, recent-file handles, and one recoverable pre-import snapshot.
- `../../desktop/library-store.js` owns desktop `library.json`, stable device identity, local bindings, legacy playback migration, atomic writes, and recovery under `desktop/AGENTS.md`. `webdav.ts` owns the shared snapshot protocol. Desktop and Android supply transport and storage.
- `android-records.ts` maps native descriptors, progress and history to portable records. Map notification bookmarks to deterministic portable bookmark IDs so repeated service snapshots cannot duplicate them. Keep pause/rewind/sleep-event history in the timer owner's local timelineMarkers. Commit before acknowledging service history. Persist pending progress/settings until the native service accepts the update.
- `library-maintenance.ts` verifies and rotates device-local backup archives by count, age and byte limit, independent of WebDAV.
- `FORMAT.md` documents archive v1, record fields, merge priority, limits, and remaining platform work.

## Local Contracts

- Archives contain library data and bounded cover images, without audio/video bytes, file-system paths, permission grants, credentials, website sessions, download indexes, userscripts, device-local timer/voice settings, or search caches. SHA-256 detects damage; it does not authenticate or encrypt an archive.
- Reject unsupported versions, unknown fields, invalid references, and oversized input before changing storage. Do not silently discard unfamiliar data.
- A repeated import must not duplicate identical records. Keep conflicting variants; using an archive version changes priority, not retention.
- YouTube comment previews are bounded to 50/100/200 top-level comments, deduplicated and kept in memory. Save only explicitly selected comments, with stable IDs, author and public comment/source URL. Repeated selection must not duplicate an existing saved comment or replace its edits.
- Cover `dataUrl` values accept only base64 JPEG, PNG or WebP with the matching file signature and at most 256 KiB decoded bytes. They count toward the normal 16 MiB archive limit. External image URLs and SVG are not cover records.
- Automatic YouTube material imports use the canonical source and one successful marker per requested language. Keep the real subtitle language when English is used as a fallback. Retry remains explicit; acquisition failures do not create a successful marker. Repeated imports add missing records without replacing existing original/edited text or chapters.
- Local removal of unnamed bookmarks protects every named variant and keeps the previous library in the recovery slot. It does not create cross-device deletion tombstones; synchronization can restore older remote bookmarks until that separate protocol is implemented.
- Save the previous library in the same transaction as import/restore. A failed transaction must keep the current library and recovery snapshot intact.
- Keep import previews as plain data, outside deep reactive proxies, so IndexedDB can clone their records.
- Browser playback writes update one record, not a whole library snapshot. Use transaction-owned identity counters and local bindings. Preserve legacy localStorage after migration.
- Increment the storage generation on import/restore. Reject writes from players opened against an older generation so another tab cannot overwrite restored progress.
- Keep the bounded recent list and file handles in local metadata, outside portable archives and recovery snapshots. Filter recent entries against active media records after import/restore. Never persist browser File objects or media blobs for this feature.
- `audio-effects` records link validated cassette correction, three-band equalizer, compressor, limiter and learned noise-gate settings to a logical media ID. They travel in archives and share online/offline identity. Existing device-local cassette values remain a fallback until an effects record is saved. Browser writes check the binding generation; native adapters retain validated per-source caches for playback without the interface. Noise sample ranges use source seconds at 0.1-second precision; sample PCM and temporary looping state stay outside archives.
- Desktop migrates `playback.json` without clearing the original. Its library is authoritative for logical records and progress; recent paths and playback mode stay local. Do not merge browser and desktop profiles automatically or describe browser exports as backups of another adapter's store.
- Desktop online and downloaded copies share a canonical source identity. Local file relinking requires one matching filename/size/modification-time tuple; this is metadata matching, not content verification. Android uses the same unique match when the provider reports complete metadata. Renamed/changed-file relinking remains pending.
- Desktop progress IDs identify device and media. Preserve other device positions and intentional rewinds; a new device must not select a resume position by maximum time or wall-clock order.
- The Bun host caches stable player progress and saves it after engine disconnect. Export/import/restore and synchronization must flush progress first. A failed flush blocks the data action and keeps active progress ownership.
- Desktop and Android WebDAV publish separate device archives with conditional ETag writes and preserve record variants. A visible-interface schedule can apply a conflict-free preview while playback is paused. Causal revisions, deletion markers, and a durable outgoing queue remain pending. Session passwords stay outside the library and exports.

## Work Guidance

## Verification

- `bun test tests/library-store.test.js tests/webdav.test.js tests/media-library.test.js tests/media-library-review.test.js` checks desktop data migration, archive privacy, conflicts, recovery, per-device progress, manual synchronization, and playback snapshot boundaries.
- `bun test tests/audio-effects.test.ts` checks effect validation/references, real PCM equalizer/compression/limiting/noise-gate behavior, learned RMS and the packaged Android coefficient function. Native PCM and MPV filter execution still need device checks.
- `bun test tests/youtube-library.test.ts` checks cover bounds/signatures, offline archive round trips, language-attempt markers, English fallback identity, duplicate prevention and retained local text edits.

## Child DOX Index
