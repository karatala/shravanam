# [ ] Data, synchronization, and recovery

This plan separates implemented source from remaining design and verification. Browser, desktop, and Android use archive v1 with checked import, export, and a local recovery copy. Desktop and Android share interface-owned backup schedules and can keep the library folder on a WebDAV server. Android also runs selected-folder publication and queued media work without the interface through packaged shared TypeScript/Rhino. See `src/data/FORMAT.md` for archive v1 and adapter details.

Default `dev` and the native application use one `Shravanam` profile, one at a time. `shravanam.db` owns logical records and progress. It exchanges snapshots with other desktop, Android and browser devices through the chosen folder (`STORAGE_PLAN.md` section 5, where the later change wins); speed, seek steps and optional media copies use the same folder. Encryption of the snapshot is a choice, off by default. On desktop and Android this folder can be on a WebDAV server. Android has the same tables in its private storage. The browser has the same tables through SQLite WASM. The rules below for JSON archives in the folder describe the older exchange; its code is removed. The Bun host owns writes while the interface is absent. `playback.json` is retained for legacy data, device-local recent files, paths, source aliases, and playback mode. The browser library and its archive tools remain available through `dev:web` and standalone PWA output. These stores and profiles stay separate; switching modes does not migrate or erase them.

Desktop migration maps canonical YouTube sources and their downloaded copies to one logical media record. Stable source/media IDs use the canonical source URL; local files use generated IDs and local bindings. Native archives include logical records, notes, subtitles, playlists, chapters, and progress. They exclude media files, paths, URI grants, download indexes, userscripts, website sessions, credentials, and device-local timer/voice settings. Signed stream URLs and headers stay transient.

Android offline copies retain the existing canonical YouTube media ID and service-owned `position.<id>` preference. Audio, video, online playback, paused restoration, and headset resumption share this position. An atomic device-local download index and app-private media directory live under `noBackupFilesDir`; only checked relative output names reach the index. Android collects progress and listening sessions from the playback service into the portable library. Media and URI grants remain device-local.

## Confirmed scope

- ✅ Keep the user's library data portable: watched/listened history, positions, completion, media/source metadata, descriptions, imported comments, subtitles, transcripts, chapters, bookmarks, personal notes, playlists, and relevant settings.
- ✅ Support synchronization across devices, export, import, backup, and restore. Keep local use available without an account or network connection.
- ✅ Evaluate a self-hosted service, WebDAV, and cloud storage. Keep the data format independent of any one provider.
- ✅ Library snapshots include bounded covers and texts but exclude media bytes. The chosen external folder can hold separate media copies: manual by default, optional automatic mode on each device, at most 20 GiB per file. Recorded personal sleep signals remain separate future work.

## [ ] Local storage and identity

- ✅ Define versioned records for media, sources, progress, history, notes, bookmarks, text/captions, chapters, playlists, and playback settings. The browser, desktop and Android now keep them in `shravanam.db`. Schema support does not imply history recording or every editing tool.
- ✅ Allocate opaque browser record IDs with a local random prefix and a transaction-owned counter. Archives retain IDs and references; local bindings and permissions are excluded.
- ✅ Persist a desktop device ID and native record counter. Never use a local path or access token as a shared identity. Device-local bindings stay outside archives.
- ✅ Link desktop online and downloaded copies by canonical source identity. Reuse one imported local media record only when filename, size, and modification time match uniquely; never merge by title alone.
- ✅ Add streaming SHA-256 verification and explicit reselection of renamed/changed local files, preserving logical identity, notes and positions. Metadata matching is not a content hash. Real document-provider acceptance remains a device check.
- ✅ Model original and edited text separately, with target, role, language, and timed cues. Preserve conflicting record variants on archive merge. Source refresh and text editing remain separate features.
- ✅ Migrate valid browser positions/settings from localStorage in one transaction and retain the originals. Report invalid legacy entries excluded from migration/export.
- ✅ Keep a 20-file device-local recent list with native paths/content URIs or optional browser handles. Restore the last accessible local file paused. Access references and device-local order stay outside portable archives.
- ✅ Migrate desktop `playback.json` once without clearing it. Retain local bindings and map online/downloaded aliases to the shared library.
- ✅ Collect the service's known recent/open files, canonical YouTube descriptors, progress, settings, and queued listening spans into Android's portable store. Keep existing preferences and URI grants. Reapply pending restored positions/settings after an interrupted write.
- ✅ Let the Bun playback owner persist progress without the WebView. Cache the last stable player position and save it after engine disconnect. Flush before export, import/restore, and synchronization; a failed flush must keep active progress ownership and block the data action.
- ✅ Keep logical records separate from downloaded media, website profiles, logs, and caches.
- ✅ Keep optional audio/video blobs and strict hash/size sidecars separate from library records and derived indexes. Paths, grants and local queue state are excluded.

## [ ] Synchronization protocol

On desktop and Android the library folder can be on a WebDAV server (HTTPS only). The address is the folder itself, with the same `sync/`, `covers/`, `subs/` and `media/` as on a disk, the same optional encryption of the snapshot and the same merge rules. Each device writes only its own snapshot, so no conditional writes are necessary. The app checks the size of each written file on the server. Covers, subtitles, audio and video go first to a `.pending` name and get the final name after this check. Android sends automatic media copies only through a network without a data limit.

- ✅ Keep stable device identity, independent device files, conditional writes, and canonical duplicate removal for manual retries. The native store's local revision counter is not a causal synchronization revision.
- ✅ Add bounded vector revisions, immutable change IDs, atomic coalesced outgoing changes and deletion tombstones. Wall clocks do not choose a winner. Publication acknowledges its captured snapshot; later writes remain queued.
- ✅ Retain offline library edits and merge manual reconnects without duplicating exact records. Failed reads or invalid archives do not import a partial result.
- ✅ Stream optional media with progress, cancellation and verified manifest-last publication. Android resumes verified owned partials only for the same source/provider with supported seeking; otherwise it restarts only its pending output. Desktop/PWA copy Retry still restarts.
- ✅ Preserve different note/text variants with the same ID. Causal descendants replace known predecessors; concurrent heads remain available for explicit review. Legacy variants with unknown ancestry remain reviewable. Local active versions remain selected until a guarded review applies another head.
- ✅ Detect causal predecessors and concurrent heads; provide guarded per-record version/deletion selection with recovery. Referenced parents remain available until links are removed or their saved version is selected.
- ✅ Keep native progress records separate by device and media. Existing device progress stays active after synchronization, including deliberate rewinds. A newly bound device starts at zero until the user chooses an imported saved position; do not select by maximum position or wall-clock order.
- ✅ Keep causal deletion markers for existing unnamed-bookmark removal; stale versioned peers cannot resurrect removed bookmarks. Recovery writes a new descendant that covers the deletion. Keep unknown legacy ancestry reviewable and retain markers without age-based collection. Sync deletion remains separate from backup.
- ✅ Show connection state, last successful sync, errors, device counts, and added/conflicting/duplicate record counts. Provide manual preview/apply, disconnect, and retry through a new preview.
- ✅ Persist coalesced pending changes and expose counts/offline state to synchronization adapters.
- ✅ WebDAV uses the same exchange schedule as a folder on the disk (`EveryMin`), also without the interface.
- ✅ Keep one library folder: on the disk or on a WebDAV server. A new choice disconnects the earlier one and leaves its files unchanged.

### ✅ User-selected library folder

- ✅ Offer a folder at first startup and in Settings, Library and sync, with an explicit choice to remain in private device storage. Let an existing Google Drive, Syncthing or other folder-sync application transport its files; do not add a provider account or OAuth flow inside Shravanam.
- ✅ Publish immutable numbered archives per device through bounded browser directory handles, Bun filesystem I/O or Android SAF. Close and verify a temporary file before a verified rename; ignore pending/incomplete files and use the latest complete valid publication. A provider without compatible directory or rename support requires another folder.
- ✅ Exchange snapshots while the interface is open, applying conflict-free changes only while paused. Bun also publishes pending data with its interface closed and flushes on graceful shutdown. Android can collect service progress and publish/merge selected-folder archives through packaged shared TypeScript/Rhino without the interface; preserve guarded paused-only projection and conflict review. Backup schedules remain interface-owned.
- ✅ Confirm cleanup of this device's old publications while retaining its latest three complete valid copies. Keep other devices' and unrelated files. Changing/disconnecting a folder retains local data and existing files; native permissions and media bindings stay private.
- ✅ Copy or restore optional media manually, with a separate opt-in Auto mode. Android persists one shared TypeScript queue for downloads, selected-folder exchange and media work, using JobScheduler and explicit foreground execution. Scheduled folder exchange starts disabled at a 15-minute interval, configurable to 1440 minutes; Auto media starts disabled. Desktop/PWA Auto still needs the open interface. Stream at most 20 GiB per file, verify size/hash and publish manifests last; restored bindings retain reviewed identity and never autoplay.
- ✅ Keep manual-before-auto priority, per-job/global pause, cancel/retry/reorder and metadata-only completed-queue cleanup. Preserve queued/waiting work; authorized interruptions and transient failures use at most three automatic retries after 5/10/20 seconds, subject to OS delays. Permission, validation and permanent failures need explicit action. Manual pause/cancel never restarts automatically.
- ✅ Apply optional Wi-Fi, private-download storage and daily metered-byte limits without deleting media. Zero storage/metered caps mean unlimited; keep a default 64 MiB private free-space reserve. Count only newly transferred app bytes, excluding cached partial bytes and traffic from the user's external sync application. Resume uses verified private checkpoints and source/provider identity, not saved UI progress.
- [ ] Verify real Android document-provider grants, cloud propagation, interrupted rename/copy, restored media and cross-device exchange on a phone. Source and automated adapter checks do not establish provider acceptance.

## [ ] Destination evaluation

| Candidate | Intended use | Questions before selection |
| --- | --- | --- |
| Self-hosted API | User-operated service with revision-aware writes | Authentication, deployment, storage, concurrency, migrations, and server backup |
| WebDAV | The library folder on a server, for desktop and Android | Verify a real server: login with an application password, folder permissions, large files and two devices; a browser page cannot use it |
| Object storage, including S3-compatible services | Hosted or self-hosted buckets | Scoped credentials, conditional writes, revision retention, transfer costs, and browser access |
| Cloud-drive APIs | Existing cloud accounts | Provider choice, OAuth on desktop/Android/PWA, app-scoped access, quotas, and conflict handling |
| Local folder | Implemented checked publications and optional media copies through an existing file-sync tool | Verify real providers, permission renewal, interrupted copies and cross-device propagation |

- ✅ Choose WebDAV as the first server adapter. Desktop and Android use the same rules.
- ✅ Use HTTPS and session-only Basic authentication on desktop and Android. The password stays in memory for the host or Android interface session. Outside the protected storage below, store only the address, username, and last-sync time. Do not follow redirects or put credentials in archives or state snapshots.
- ✅ Select protected credential storage for persistent login: Windows DPAPI, Linux `secret-tool` and Android Keystore, only when the person allows it. macOS has no such storage yet. The standalone PWA has no WebDAV login, because servers refuse requests from other sites.
- ✅ Desktop, Android and browser: the library file `sync/<device>.db` in the shared folder can be encrypted with a folder password. This is off by default. A recovery key is shown one time; without the password and this key an encrypted library file cannot be read, and the local library is not affected. Covers, subtitles, media copies and settings are never encrypted.
- ✅ Local backups and exported archives are not encrypted for now (owner decision of 2026-12-30). The Android system backup is off (`scripts/android-manifest.js`): the selected folder carries the library and the settings. Without a folder, Android shows once a week "Your data is only on this phone" with Choose folder (`src/local-only-reminder.ts`).

## [ ] Portable export and import

- ✅ Implement documented JSON archive v1 with schema/version, creation time, structured records, and canonical SHA-256 integrity checks. The current archive excludes media and attachments and needs no provider.
- ✅ Add separate optional audio/video copies in the selected folder with a 20 GiB per-file limit, hash verification, manual/opt-in automatic copying and guarded restoration. JSON archives remain media-free.
- ✅ Offer browser, desktop, and Android library-data exports with references between media, sources, notes, subtitles, chapters, playlists, and progress. Preserve original text and local edits.
- ✅ Export selected records as a checked JSON archive with their required references, preserving portable identity and excluding local access bindings.
- ✅ Export selected texts as Markdown and timed subtitle/transcript tracks as SRT or VTT. These convenience exports do not replace a complete restore archive.
- ✅ Validate schema, checksum, exact fields, record identity and references, and the 16 MiB/20,000-variant limits before import on each supported platform. Reject unsupported or invalid input without changing storage.
- ✅ Show import counts and version conflicts. Keep both variants; local versions stay active unless the user chooses archive versions. Repeated imports skip identical records.
- ✅ Apply browser merges and pre-import snapshots in one IndexedDB transaction. Restore swaps the previous copy with the current library; stale players cannot overwrite restored records.
- ✅ Apply desktop merges and the pre-import copy in one atomic file replacement. Restore swaps the recovery copy with the current library and advances the storage generation. Pause and release the active playback binding before a successful data replacement can become active.
- ✅ Preview and merge data archives on Android or restore a previous local version. Export JSON through the Android document picker.
- ✅ Add explicit relinking for renamed/changed files with confirmation for different or previously unhashed content. [ ] Check local file identification, grants and hashing across providers on hardware.
- ✅ Exclude credentials, active sessions, device grants, and machine-specific paths. Export portable speed/seek settings; keep playback mode, timer/voice preferences, and other device settings local.

## [ ] Backup and restore

- ✅ Export a browser library snapshot after flushing the active player. Keep one local recovery snapshot before changed imports and swap it on restore. Downloaded JSON files are the independent manual backups.
- ✅ Export a consistent desktop snapshot through the Bun playback owner after flushing stable progress. Do not copy `library.json` or `playback.json` directly as a portable backup.
- ✅ Android archive export collects current progress and queued sessions from the background playback owner.
- ✅ Desktop and Android support local backups on demand and on a visible-interface schedule. Verify the archive before rotating copies by configured count, age, and the 48 MiB storage limit. Local backups work offline.
- ✅ Keep local dated versions independently of WebDAV. Review a selected version before restoring.
- ✅ Show the backup date and the number of records. ✅ Before a restore or import show the schema version, contents by type, media inclusion, encryption state and integrity (`src/CopyDetails.svelte`). ✅ A full disk, phone or browser storage gives its own message about free space, and the saved library stays unchanged (`src/data/free-space.ts`).
- ✅ Validate browser, desktop, and Android archives before applying them. Atomic storage commits keep current library data and the recovery copy intact after a failed write.

## [ ] Implementation order and acceptance

Desktop and Android share record, archive, listening-history, YouTube text import and backup policies. Browser retains its own archive adapter. Causal revisions, deletion markers, local outbox, optional media copies and Android selected-folder background execution are implemented in source. Encryption of the shared library snapshot is implemented as a choice on each device. Desktop/PWA copy resume, additional in-app providers and real SAF/OS lifecycle acceptance remain pending. No APK build, install or publication is implied by source, fixture or direct compiler checks.

Full saved-content search includes text bodies and subtitle/transcript cues with recording groups and timed results. Desktop local transcription uses an explicitly configured whisper.cpp executable and model, cancellation and validated timed-text import. The Windows package includes whisper.cpp; a model is downloaded only when the person asks for it. The local process contract is tested with fixtures; actual whisper inference has not been checked. Android transcription is implemented in source and needs a device check.

Automated desktop checks cover migration and archive privacy, stable identities, separate device progress, conflict retention, repeat imports, recovery generations, credential exclusion, playlist EOF, engine disconnect, and failed progress flushes. The suites are `tests/library-store.test.js`, `tests/media-library.test.js`, and `tests/media-library-review.test.js`. `tests/webdav-folder.test.ts` exchanges two devices through a local WebDAV server, with a wrong password, no connection and an interrupted large file; `DavFolderTest` and `LibraryExchangeTest` do the same for Android. On 2026-12-30 two desktop libraries also exchanged through a real rclone 1.76.1 WebDAV server over HTTPS on this computer: Cyrillic folder and file names, covers, changes at the same time, a 120 MB copy with a server stop, encryption and restart. A server on the internet and a phone are not checked.

Browser verification: reopen a file at its migrated position; export/import an archive; repeat import without duplicates; choose a different archive version and retain both variants; restore the previous copy; verify malformed/checksum-invalid input leaves current data intact; verify a second tab cannot overwrite restored progress. Also check cancelled import, quota failure, and file reselection after restore.

1. ✅ Define the shared model, stable identity and progress ownership across desktop, Android and browser.
2. ✅ Implement native and browser persistence with portable export/import and local recovery.
3. ✅ Implement causal conflict/change rules, retained deletion markers, guarded per-record review and an atomic durable publication queue. [ ] Verify cross-device providers and native relinking on hardware.
4. ✅ WebDAV exchange on a desktop with a real local server. [ ] Verify scheduled backups, and WebDAV exchange on a phone, then evaluate additional providers.

Acceptance: export on desktop and import on Android without losing notes, subtitle timing, playlists, history, or progress; repeat import without duplication; edit the same note on two offline devices and retain both changes; preserve intentional rewinds; retry interrupted transfers; restore after deletion; reject a corrupt archive without changing the current library; keep media and access credentials within the chosen export scope.

## ✅ Source collections and learned audio profiles

- ✅ Channel/playlist source records hold ordered logical media references, a managed playlist and subscription choices. Selected archives follow those references without exporting extraction state, paths or signed URLs. Preserve manual playlist edits, concurrent variants and tombstones. Metadata-only subscriptions are the default; new-media audio/video copies are an explicit choice.
- ✅ Media records keep an optional source-reported `duration`, filled by channel/playlist import, so cards show it before the first playback. Downloads keep the duration of the file in their device-local index.
- ✅ Keep the media `duration` in the new storage format: column `duration` of table `media` in `shravanam.db`, also in the exchange between devices.
- [ ] Check on a phone with a new APK: Android playlist import and downloads show the duration before the first playback.
- ✅ Store the bounded version-1 spectral noise profile in recording effects. It contains sample rate, level and 257 power bins for FFT size 512; it contains no audio PCM. Private adapters keep transient loops/measurement state outside archives.

## Android data that returns after a new installation

- ✅ Return the Android library, positions, history and settings from the chosen folder after a new installation. The working data is in private storage; the folder has the library and a plain copy of the settings.
- ✅ Write the copies after a pause, after the person leaves the app and by schedule.
- ✅ Move the data of an earlier folder one time and leave its files unchanged. When both the phone and a folder have a library, the person chooses in the application, with the number of recordings and the last change of both.
- ✅ Show and open the fixed data folder on desktop.
- [ ] Check on a phone: first start over an earlier version, folder choice and password, removal and new installation, exchange with a computer, a local folder and Google Drive, no network, lost folder access, headset start without the interface, battery.
- [ ] iOS preparation for Shravanam. The shared Swift sources are not compiled yet.
