import {compareContent} from "./data/content-identity";
import { stampLocalChanges, newSyncState, acknowledgeChanges, resolveConflict, conflictChoices } from "./data/causal";
import { recordingAudioEffects, defaultAudioEffects } from "./audio-effects";
import { androidPlayer } from "./android-player";
import { coverCacheLimitBytes } from "./cover-cache";
import { androidData, readAndroidData, writeAndroidData, type PlaybackFacts } from "./android-data";
import { canonical, DataError, validImageDataUrl, validateLibrary, type Library, type LibraryRecord, type Values } from "./data/model";
import { decodeArchive, encodeArchive, hashText } from "./data/archive";
import { collectPlayback, newAndroidRecords, playerChanges, putPrimary, reconcilePending, rememberOmitted, type AndroidRecords } from "./data/android-records";
import { libraryChange } from "./data/android-change";
import { currentAndroidRecords } from "./data/android-records-read";
import { importYouTubeRecords, youtubeLibraryUrl, youtubeCommentPreview, normalizeYouTubeMaterials } from "./youtube-library";
import { importSiteTexts, siteItemUrl } from "./sites/materials";
import { recordLog } from "./app-log";
import { timed } from "./timing-log";
import { libraryFailure, validLibraryRequest, type LibraryRequest, type NativeLibraryState } from "./library-client";
import { transcriptionAudioFirst, transcriptionNeedsFile, transcriptionText, transcriptionWaitStep, type TranscriptionCommand, type TranscriptionJob, type TranscriptionState } from "./transcription";
import { backgroundWork } from "./background-client";
import { editPlaybackQueue, enqueuePlayback, noPlayableQueueEntries, queuedRecording } from "./playback-queue";
import { removeBookmarksById, validLibrarySave, type LibraryCommand } from "./library";
import { androidMediaTools, type AndroidTranscriptionState } from "./android-media-tools";
import { clipErrors, prepareClip, type ClipCommand, type ClipJob, type ClipRequest, type ClipState, type ClipWaveform } from "./clip";
import { speechModel } from "./model-catalog";
import { folderModelFiles, modelUrlErrors, modelUrlLimits, parseModelLink } from "./model-url";
import { importLocalChapterRecords } from "./local-chapters";
import { readSourceIdRules } from "./source-file-id";
import { browserDownloadUrl } from "./download-choice";
import { purgeRecordingData, tombstonedRecordings, trashedRecordingIds, verifyTrashTargets } from "./recording-trash";
import { feedDigest } from "./source-feeds";
import { boundPlaybackMediaId } from "./playback-target";

/** The tables compare addresses and files, because another device has other IDs for the same recordings. */
async function addArchive(library: Library, preferIncoming: boolean, check: boolean) {
  const { failed, added, conflicts, duplicates } = await androidData.importLibrary({ library: JSON.stringify(library), prefer: preferIncoming ? "incoming" : "saved", check, ...(facts.revision ? { revision: facts.revision } : {}) });
  if (failed) throw new DataError(failed as DataError["code"]);
  return { added, conflicts, duplicates };
}

let store: AndroidRecords;
let facts: PlaybackFacts;
let version = 0;
let persisted = "";
/** The version of `persisted`: the phone then answers a read of the same version without the complete text. */
let persistedVersion = 0;
export function androidMediaLibraryId(nativeId: string) { return boundPlaybackMediaId(nativeId,store?.bindings,store?.library); }
export function androidPurgedNativeIds(library: Library) {
  const purged = tombstonedRecordings(library);
  return new Set(Object.keys(store?.bindings ?? {}).filter(key => purged.has(store.bindings[key].mediaId)));
}
let relinkCandidate: {token:string;key:string;kind:"audio"|"video";file:import("./data/model").FileIdentity;mediaId:string;expected:string} | null = null;
const appliedEffects = new Map<string, string>();
async function projectEffects() {
  const player = await androidPlayer.getPlaybackState();
  if (!player.audioEffectsSupported) return;
  for (const file of facts.files) {
    const mediaId = store.bindings[file.id]?.mediaId;
    const settings = recordingAudioEffects(store.library.records, mediaId);
    if (!settings && !appliedEffects.has(file.id) && !(file.id === player.currentId && player.audioEffects)) continue;
    const value = settings ?? structuredClone(defaultAudioEffects), signature = JSON.stringify(value);
    if (appliedEffects.get(file.id) === signature) continue;
    await androidPlayer.playbackCommand({ command: { type: "audio-effects", id: file.id, value } });
    appliedEffects.set(file.id, signature);
  }
}
let serial: Promise<unknown> = Promise.resolve();
let chapterTask: { requestId: string; cancelled: boolean } | null = null;
function serialized<Value>(work: () => Promise<Value>) { const result = serial.then(work); serial = result.catch(() => {}); return result; }
/** YouTube answers in 5 to 15 seconds. These requests have their own order, so a bookmark or a note does not wait for them. The phone reads one YouTube page at a time. */
let youtubeSerial: Promise<unknown> = Promise.resolve();
function youtubeSerialized<Value>(work: () => Promise<Value>) { const result = youtubeSerial.then(work); youtubeSerial = result.catch(() => {}); return result; }
/** The YouTube address of a recording from the records in memory, or after a read when they do not have it. */
async function youtubeAddress(mediaId: string) {
  if (store) try { return youtubeLibraryUrl(store.library, mediaId); } catch { /* Another device or the player can have added this recording after the last read. */ }
  return serialized(async () => { await load(); return youtubeLibraryUrl(store.library, mediaId); });
}

async function localChapters(mediaId: string, requestId: string) {
  const previous = chapterTask, task = { requestId, cancelled: false }; chapterTask = task;
  try {
    if (previous) { previous.cancelled = true; await androidMediaTools.cancelChapterMetadata({ requestId: previous.requestId }); }
    if (task.cancelled) return { cancelled: true };
    const target = await serialized(async () => {
      await load();
      const media = store.library.records.find(record => record.id === mediaId && record.kind === "media");
      if (media?.kind !== "media" || media.value.sourceId) throw new DataError("reference");
      const preferred = store.preferred?.[mediaId], file = facts.files.find(file => file.id === preferred && store.bindings[file.id]?.mediaId === mediaId) ?? facts.files.find(file => store.bindings[file.id]?.mediaId === mediaId);
      if (!file) throw new Error("Open the local file on this device first. / Сначала откройте локальный файл на этом устройстве.");
      return { expected: canonical(media), key: file.id, file: canonical(file.file ?? null), duration: file.duration };
    });
    if (task.cancelled) return { cancelled: true };
    const payload = await androidMediaTools.chapterMetadata({ key: target.key, requestId });
    if (task.cancelled) return { cancelled: true };
    return await serialized(async () => {
      await load(); if (task.cancelled) return { cancelled: true };
      const media = store.library.records.find(record => record.id === mediaId && record.kind === "media"), file = facts.files.find(file => file.id === target.key);
      if (payload.key !== target.key || !media || canonical(media) !== target.expected || store.bindings[target.key]?.mediaId !== mediaId || !file || canonical(file.file ?? null) !== target.file) throw new DataError("changed");
      const records = importLocalChapterRecords(store.library, mediaId, payload.chapters, target.duration);
      if (records.length) { store.library = validateLibrary({ ...store.library, records: [...store.library.records, ...records] }); await persist(); }
      return { ...state(), importedChapters: records.length };
    });
  } catch (error) { if (task.cancelled) return { cancelled: true }; throw error; }
  finally { if (chapterTask === task) chapterTask = null; }
}
let importPreview: { token: string; library: Library } | null = null;

const persist = (local = true, unchangedSinceRead = false) => timed("step.library-save", () => persistOnce(local, unchangedSinceRead));
async function persistOnce(local: boolean, unchangedSinceRead: boolean) {
  // Reads compare one serialization with the stored text before the full change stamp and validation.
  if (unchangedSinceRead && store.sync && persisted && JSON.stringify(store) === persisted) return;
  const before = persisted ? JSON.parse(persisted) as AndroidRecords : null, previous = before?.library ?? {schemaVersion:1 as const,records:[]}, known = !!store.sync;
  if (!store.sync) { store.sync = newSyncState(); store.library = stampLocalChanges({schemaVersion:1,records:[]}, store.library, store.deviceId, store.sync); }
  else if (local) store.library = stampLocalChanges(previous, store.library, store.deviceId, store.sync);
  // The stamp already checked the complete library.
  if (known && !local) validateLibrary(store.library);
  const text = JSON.stringify(store);
  if (text === persisted) return;
  // The tables get only the changed records. The first save of a library and a change of recordings use the complete text.
  const change = before && known ? libraryChange(before, store) : null, recovery = JSON.stringify(store.previous);
  version = await writeAndroidData("library", version, text, change ? { change: JSON.stringify(change), ...(recovery === JSON.stringify(before!.previous) ? {} : { previous: recovery }) } : {});
  persisted = text; persistedVersion = version;
}

async function projectPlayback() {
  if (!store.pending) return;
  const player = await androidPlayer.getPlaybackState();
  if (!player.paused || player.loading) return;
  const result = await androidPlayer.libraryValues({ ...store.pending, onlyPaused: true });
  if (result?.applied === false) return;
  store.pending = null;
  await persist();
}

/** The native exchange with other devices can save the library between a read and a write. */
async function load() {
  try { await loadOnce(); }
  catch (error) { if ((error as { code?: string }).code !== "changed") throw error; await loadOnce(); }
}
/** `collected`: the playback facts stay in memory for the save of the caller, which then acknowledges them, so one action makes one save. */
const loadOnce = (collected = false) => timed("step.library-load", () => loadFacts(collected));
async function loadFacts(collected: boolean): Promise<Record<string, number>> {
  const doc = await readAndroidData("library", persisted ? persistedVersion : undefined), data = doc.same ? persisted : doc.data;
  version = doc.version;
  // The text of the previous read or save passed validation; persisted changes only after a successful read or save.
  store = data === null ? newAndroidRecords() : currentAndroidRecords(data, persisted);
  persisted = data ?? ""; persistedVersion = version;
  await projectPlayback();
  facts = await androidPlayer.libraryFacts();
  reconcilePending(store, facts);
  const ack = store.pending ? {} : await collectPlayback(store, facts, Date.now(), readSourceIdRules(localStorage));
  if (collected) return ack;
  await persist(true, true);
  await acknowledge(ack);
  await projectEffects();
  return {};
}
async function acknowledge(ack: Record<string, number>) { if (Object.keys(ack).length) await androidPlayer.acknowledgeHistory({ records: ack }); }
/** A change with one read and one save. Another writer can change the library between them; then the change is made again in the new state. */
async function changeLibrary(change: () => void) {
  const once = async () => { const ack = await loadOnce(true); change(); await persist(); await acknowledge(ack); };
  try { await once(); }
  catch (error) { if ((error as { code?: string }).code !== "changed") throw error; await once(); }
}
/** A saved or removed record: the person waits for it, so it has one save and no other work before the answer. */
async function recordCommand(command: LibraryCommand & { type: "save" | "save-marks" | "remove-bookmarks" }) {
  let added: Values["bookmark"] | null = null;
  await changeLibrary(() => {
    if (command.type === "remove-bookmarks") {
      const next = removeBookmarksById(store.library, command.ids);
      if (next.records.length === store.library.records.length) return;
      store.previous = { createdAt: Date.now(), library: store.library };
      store.library = next;
      return;
    }
    if (command.type === "save-marks") {
      for (const mark of command.marks) putPrimary(store.library, { id: newRecordId(), ...mark, updatedAt: Date.now() } as LibraryRecord);
      return;
    }
    if (!validLibrarySave(store.library, command)) throw new DataError("changed");
    added = command.kind === "bookmark" && !store.library.records.some(record => record.kind === "bookmark" && record.id === command.id) ? command.value : null;
    putPrimary(store.library, { id: command.id ?? newRecordId(), kind: command.kind, updatedAt: Date.now(), value: command.value } as LibraryRecord);
  });
  const bookmark = added as Values["bookmark"] | null;
  if (bookmark && facts.currentId && store.bindings[facts.currentId]?.mediaId === bookmark.mediaId) void bookmarkSignal(facts.currentId, bookmark.time);
  if (command.type === "save" && command.kind === "audio-effects") await projectEffects();
  return state();
}
/** Reads the texts and the cover from YouTube first, and only then holds the library for one save. */
async function importYouTube(mediaId: string, language: string) {
  const url = await youtubeAddress(mediaId), payload = normalizeYouTubeMaterials(await androidPlayer.youtubeLibraryMetadata({ url, language }));
  if (!validImageDataUrl(payload.thumbnail)) payload.thumbnail = null;
  return serialized(async () => {
    await changeLibrary(() => { store.library.records.push(...importYouTubeRecords(store.library, mediaId, payload, language)); });
    recordLog(payload.acquisition.subtitles === "failed" ? "warning" : "info", "materials.acquire", `Metadata imported; subtitles=${payload.acquisition.subtitles}; cover=${payload.acquisition.cover}`);
    return { ...state(), materials: payload.acquisition };
  });
}
/** Desktop saves these texts when it opens the recording; on Android the page was read by native code. */
async function importSite(mediaId: string) {
  await load();
  const texts = await androidPlayer.siteTexts({ url: siteItemUrl(store.library, mediaId) });
  if (importSiteTexts(store.library, mediaId, texts).length) await changeLibrary(() => { store.library.records.push(...importSiteTexts(store.library, mediaId, texts)); });
  return state();
}
async function youtubeComments(mediaId: string, limit: number) {
  const url = await youtubeAddress(mediaId), payload = await androidPlayer.youtubeLibraryMetadata({ url, language: "en", comments: true, limit });
  if (youtubeLibraryUrl(store.library, mediaId) !== url) throw new DataError("changed");
  return youtubeCommentPreview(payload, limit);
}
/** The sound or speech of a new bookmark. The bookmark is saved already, so nobody waits for it. */
async function bookmarkSignal(mediaId: string, time: number) {
  try {
    const player = await androidPlayer.getPlaybackState();
    if (player.sleep?.notificationSettingsSupported) await androidPlayer.sleepCommand({ command: { type: "activity", kind: "bookmark", mediaId, time, recordMarker: false } });
  } catch (failure) { console.warn("Bookmark saved, but its notification could not play", failure); }
}
const newRecordId = () => "r-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");

async function replaceLibrary(next: Library, local = false) {
  if (canonical(store.library) === canonical(next)) return;
  store.previous = { createdAt: Date.now(), library: store.library };
  rememberOmitted(store, next, facts);
  store.pending = playerChanges(store, store.library, next, facts.revision);
  store.library = validateLibrary(next);
  await persist(local);
  await projectPlayback();
}

function state(): NativeLibraryState {
  const mediaId = facts.currentId && store.bindings[facts.currentId]?.mediaId;
  return { sync: {deviceId:store.deviceId,pending:store.sync?.pending.length ?? 0}, library: store.library, mediaId: mediaId && store.library.records.some(record => record.id === mediaId) ? mediaId : null, recovery: store.previous, playlistId: null };
}

async function dispatch(request: LibraryRequest) {
  if (!validLibraryRequest(request)) throw new DataError("format");
  if (request.type === "command" && (request.command.type === "remove-bookmarks" || request.command.type === "save-marks" || request.command.type === "save")) return recordCommand(request.command);
  await load();
  switch (request.type) {
    case "state": break;
    case "register-offline-recordings": {
      const downloads = await androidPlayer.getDownloads();
      const sources = new Map(store.library.records.filter(record => record.kind === "source").map(record => [record.value.url, record.id]));
      const recordedSources = new Map(store.library.records.filter(record => record.kind === "media").map(record => [record.value.sourceId, record.id]));
      const tombstones = new Set(store.library.tombstones?.map(record => record.id));
      for (const item of downloads.items) {
        const youtube = browserDownloadUrl(item.url), site = !youtube && item.audioOnly && /^https:\/\/[A-Za-z0-9.-]+\/[^\s#]*$/.test(item.url);
        const url = item.status === "ready" && (youtube ?? (site ? item.url : null));
        if (!url || !/^[a-f0-9]{64}$/.test(item.sourceId)) continue;
        const hash = feedDigest(url), existingSource = sources.get(url), sourceId = existingSource ?? "s-" + hash;
        const existingMedia = recordedSources.get(sourceId), mediaId = existingMedia ?? "m-" + hash;
        if (tombstones.has(sourceId) || tombstones.has(mediaId)) continue;
        const updatedAt = Date.now(), title = item.title.trim().slice(0, 4096) || url;
        if (!existingSource) putPrimary(store.library, {id: sourceId, kind:"source", updatedAt, value:{url, title, sourceType: site ? "site" : "video"}});
        if (!existingMedia) putPrimary(store.library, {id: mediaId, kind:"media", updatedAt, value:{title, sourceId, file:null, mediaType: site ? "audio" : "video"}});
        store.bindings[item.sourceId] ??= {mediaId,progressId:"p-" + feedDigest(store.deviceId + ":" + mediaId)};
        sources.set(url, sourceId); recordedSources.set(sourceId, mediaId);
      }
      await persist();
      break;
    }
    case "resolve-conflict": if (canonical(conflictChoices(store.library, request.id)) !== request.expected) throw new DataError("changed"); await replaceLibrary(resolveConflict(store.library, request.id, request.index), true); break;
    case "relink": {
      if(request.command.type === "choose") {
        relinkCandidate = null;
        const selectedId = request.command.mediaId;
        const media = store.library.records.find(record => record.id === selectedId && record.kind === "media");
        if(!media || media.kind !== "media" || media.value.sourceId) throw new DataError("changed");
        const expected = canonical(media), selected = await androidData.pickRelink();
        if(selected.cancelled) return null;
        if(selected.kind !== media.value.mediaType) throw new Error("Choose the same media type. / Выберите тот же тип медиа.");
        const comparison = compareContent(media.value.file,selected.file);
        relinkCandidate = {...selected,mediaId:media.id,expected};
        return {token:selected.token,file:selected.file,kind:selected.kind,comparison};
      }
      const selected = relinkCandidate;
      if(!selected || selected.token !== request.command.token) throw new DataError("changed");
      const media = store.library.records.find(record => record.id === selected.mediaId && record.kind === "media");
      if(!media || media.kind !== "media" || canonical(media) !== selected.expected) throw new DataError("changed");
      await androidData.acceptRelink({token:selected.token});
      const binding = Object.values(store.bindings).find(binding => binding.mediaId === media.id);
      store.bindings[selected.key] = {mediaId:media.id,progressId:binding?.progressId ?? "p-" + await hashText(store.deviceId + ":" + media.id)};
      store.preferred = {...store.preferred,[media.id]:selected.key};
      const progress = binding && store.library.records.find(record => record.id === binding.progressId && record.kind === "progress");
      if(progress?.kind === "progress") store.pending = {...store.pending,positions:{...(store.pending?.positions ?? {}),[selected.key]:{position:progress.value.position,duration:progress.value.duration,completed:progress.value.completed}},...(facts.revision ? {expectedRevision:facts.revision} : {})};
      putPrimary(store.library,{...media,value:{...media.value,file:selected.file},updatedAt:Date.now()});
      await persist(); await projectPlayback(); relinkCandidate = null; return {saved:true};
    }
    case "acknowledge": if (store.sync) acknowledgeChanges(store.sync, request.changes); await persist(false); break;
    case "export": return { archive: await encodeArchive(store.library) };
    case "copy": return androidData.copyLibrary();
    case "join-file": {
      const { failed, changed, counts } = await androidData.joinLibraryFile({ file: request.file, revive: request.revive, check: request.check, ...(request.replace ? { replace: true, everywhere: request.replace.everywhere } : {}), ...(facts.revision ? { revision: facts.revision } : {}) });
      if (failed) throw new DataError(failed as DataError["code"]);
      if (changed && !request.check) await load();
      // The playback settings of the file go to the service the same way as a restored library gives them.
      const settings = changed && !request.check ? request.replace?.settings : null;
      if (settings) { store.pending = { ...(store.pending ?? { positions: {} }), settings, ...(facts.revision ? { expectedRevision: facts.revision } : {}) }; putPrimary(store.library, { id: "playback-settings", kind: "settings", updatedAt: Date.now(), value: settings }); await persist(); await projectPlayback(); }
      return { changed, counts };
    }
    case "preview-import": {
      const archive = await decodeArchive(request.archive);
      const { added, conflicts, duplicates } = await addArchive(archive.payload, true, true);
      const token = await hashText(request.archive);
      importPreview = { token, library: archive.payload };
      return { added, conflicts, duplicates, token, createdAt: archive.createdAt };
    }
    case "import":
    case "restore-archive": {
      if (!importPreview || request.token !== importPreview.token) throw new DataError("changed");
      if (request.type === "restore-archive") await replaceLibrary(importPreview.library, true);
      else { await addArchive(importPreview.library, "preferIncoming" in request && request.preferIncoming === true, false); await load(); }
      importPreview = null;
      break;
    }
    case "restore":
      if (!store.previous || canonical(store.previous) !== request.expected) throw new DataError("changed");
      await replaceLibrary(store.previous.library, true);
      break;
    case "command": {
      const command = request.command;
      if (command.type === "purge-recordings") {
        const ids = verifyTrashTargets(store.library, command.targets, facts.currentId ? store.bindings[facts.currentId]?.mediaId : null);
        const sources = new Map(store.library.records.flatMap(record => record.kind === "source" && record.value.url ? [[record.id, record.value.url] as const] : []));
        const urls = store.library.records.flatMap(record => { const url = record.kind === "media" && ids.has(record.id) && record.value.sourceId ? sources.get(record.value.sourceId) : undefined; return url ? [url] : []; });
        const keys = Object.keys(store.bindings).filter(key => ids.has(store.bindings[key].mediaId));
        store.library = purgeRecordingData(store.library, ids);
        if (store.previous) store.previous.library = purgeRecordingData(store.previous.library, ids);
        if (store.preferred) for (const id of ids) delete store.preferred[id];
        for (const [key, binding] of Object.entries(store.bindings)) {
          if (!ids.has(binding.mediaId)) continue;
          delete store.omitted[key];
          if (store.pending?.positions) delete store.pending.positions[key];
        }
        await persist();
        // The records are gone already. A file that could not be deleted stays in Downloads, where the person can delete it.
        await androidPlayer.removeRecordingFiles({ urls, keys }).catch(failure => recordLog("warning", "storage.purge", failure instanceof Error ? failure.message : "Cannot delete the files of deleted recordings"));
      } else {
        const records = new Map(store.library.records.map(record => [record.id, record]));
        const currentFiles = new Map(facts.files.map(file => [file.id, file]));
        const boundKeys = new Map(facts.files.flatMap(file => store.bindings[file.id] ? [[store.bindings[file.id].mediaId, file.id] as const] : []));
        const trashed = trashedRecordingIds(store.library);
        function target(mediaId: string) {
          const media = records.get(mediaId);
          if (media?.kind !== "media" || trashed.has(mediaId)) return;
          const source = media.value.sourceId ? records.get(media.value.sourceId) : undefined;
          const preferred = store.preferred?.[media.id], key = preferred && currentFiles.has(preferred) ? preferred : boundKeys.get(media.id);
          if (key && !currentFiles.get(key)?.url) return { mediaId, key };
          const url = source?.kind === "source" && (source.value.sourceType === "site" ? source.value.url : browserDownloadUrl(source.value.url));
          if (url) return { mediaId, url };
          if (key) return { mediaId, key };
        }
        if (command.type === "queue" || command.type === "queue-play" || command.type === "queue-edit") {
          for (let attempt = 0; attempt < 2; attempt++) {
            const player = await androidPlayer.getPlaybackState();
            const revision = player.playlistQueueRevision;
            if (revision === undefined || !player.manualQueueSupported) throw new Error("Update Shravanam to edit the playback queue. / Обновите Shravanam, чтобы менять очередь воспроизведения.");
            if (command.type === "queue") {
              const items = command.mediaIds.flatMap(id => target(id) ?? []);
              if (!items.length) throw new Error(noPlayableQueueEntries);
              const { queue, insertion: index } = enqueuePlayback(player.playlistQueue, items.map(item => item.mediaId), command.afterCurrent);
              if ((await androidPlayer.updatePlaylistQueue({ revision, index, id: queue.id, items })).applied) return state();
            } else if (command.type === "queue-edit") {
              if (!player.playlistQueueEditingSupported) throw new Error("Update Shravanam to edit the playback queue. / Обновите Shravanam, чтобы менять очередь воспроизведения.");
              const { type, ...edit } = command;
              editPlaybackQueue(player.playlistQueue, edit);
              if ((await androidPlayer.updatePlaylistQueue({ revision, edit })).applied) return state();
            } else {
              const mediaId = queuedRecording(player.playlistQueue, command.index, command.mediaId);
              if (!target(mediaId)) throw new Error(noPlayableQueueEntries);
              if ((await androidPlayer.updatePlaylistQueue({ revision, index: command.index, mediaId })).applied) return state();
            }
          }
          throw new Error("The playback queue changed. Try again. / Очередь изменилась. Повторите действие.");
        }
        if (command.type !== "play") throw new DataError("format");
        const selected = target(command.mediaId);
        if (!selected) throw new Error("Open this local file again on this device. / Откройте этот файл на устройстве.");
        const playlist = command.playlistId ? records.get(command.playlistId) : undefined;
        if (command.playlistId && (playlist?.kind !== "playlist" || !playlist.value.mediaIds.includes(command.mediaId))) throw new DataError("reference");
        const items = playlist?.kind === "playlist" ? [...new Set(playlist.value.mediaIds)].flatMap(id => target(id) ?? []) : [];
        const { mediaId, ...address } = selected;
        const time = command.time === undefined ? {} : { time: command.time };
        await androidPlayer.playLibrary({ ...address, ...time, ...(playlist ? { playlist: {id:playlist.id, idx:items.findIndex(item => item.mediaId === mediaId), items} } : {}) });
      }
      break;
    }
    default: throw new DataError("format");
  }
  return state();
}

export function androidLibraryRequest(request: LibraryRequest) {
  if (!validLibraryRequest(request)) return Promise.reject(new DataError("format"));
  if (request.type === "feeds") return import("./source-feed-client").then(client => client.androidFeedCommand(request.command));
  if (request.type === "local-chapters") return localChapters(request.mediaId, request.requestId);
  if (request.type === "cancel-local-chapters") { if (chapterTask?.requestId === request.requestId) chapterTask.cancelled = true; return androidMediaTools.cancelChapterMetadata({ requestId: request.requestId }); }
  if (request.type === "transcription") return transcription(request.command);
  if (request.type === "clip") return clip(request.command);
  if (request.type === "storage-usage") return androidMediaTools.storageUsage();
  if (request.type === "youtube-comments") return youtubeSerialized(() => youtubeComments(request.mediaId, request.limit));
  if (request.type === "youtube-cover") return youtubeAddress(request.mediaId).then(url => androidPlayer.youtubeCover({ videoId: new URL(url).searchParams.get("v") ?? "", limitBytes: coverCacheLimitBytes }));
  if (request.type === "command" && request.command.type === "import-youtube") { const { mediaId, language } = request.command; return youtubeSerialized(() => importYouTube(mediaId, language)); }
  if (request.type === "command" && request.command.type === "import-site") { const { mediaId } = request.command; return serialized(() => importSite(mediaId)); }
  return serialized(() => dispatch(request));
}

let savingTranscript: number | null = null;
/** A transcription that waits for the audio download of its recording (download-and-start): each state request checks the queue and starts it when the copy is ready. */
let waitingTranscription: { mediaId: string; url: string } | null = null;
/** The local file (key) or web address (url) by which native code finds a local copy of a recording. */
function transcriptionAddress(mediaId: string) {
  return serialized(async () => {
    await load();
    const media = store.library.records.find(record => record.id === mediaId && record.kind === "media");
    if (media?.kind !== "media") throw new DataError("reference");
    const source = media.value.sourceId ? store.library.records.find(record => record.id === media.value.sourceId) : undefined;
    const preferred = store.preferred?.[mediaId], file = facts.files.find(file => file.id === preferred && store.bindings[file.id]?.mediaId === mediaId) ?? facts.files.find(file => store.bindings[file.id]?.mediaId === mediaId && !file.url);
    const url = source?.kind === "source" ? (source.value.sourceType === "site" ? source.value.url : browserDownloadUrl(source.value.url)) : null;
    return { ...(file ? { key: file.id } : {}), ...(url ? { url } : {}) };
  });
}
/** The audio of a recording goes to the download queue (with its usual Wi-Fi and mobile data limits), and the transcription starts when the copy is ready. */
async function queueTranscriptionAudio(mediaId: string) { waitingTranscription = { mediaId, url: await queueRecordingAudio(mediaId) }; }
async function queueRecordingAudio(mediaId: string) {
  const { url } = await transcriptionAddress(mediaId);
  if (!url) throw new Error("This recording has no web address to download. Open its file on this device in Library, then retry. / У этой записи нет адреса для загрузки. Откройте её файл на этом устройстве в библиотеке, затем повторите.");
  const queued = await backgroundWork.command({ type: "queue", command: { type: "enqueue", request: { type: "download", url, audioOnly: true, quality: 720 }, origin: "manual" } });
  // The person waits for the text (owner request of 2026-12-28): this audio goes before all other downloads, and a stopped download of it starts again.
  const jobs = queued.queue.jobs, own = jobs.find(job => job.request.type === "download" && job.request.url === url && job.request.audioOnly);
  // It also downloads while the queue is paused (owner answer of 2026-12-28): the urgent mark lets only this job run then.
  const commands = own && own.status !== "ready" ? [...transcriptionAudioFirst(jobs, own.id), { type: "urgent" as const, id: own.id }] : [];
  if (commands.length) await backgroundWork.command({ type: "queue", command: { type: "batch", commands } });
  return url;
}
/** The clip that waits for the audio of its recording or for the system save window; native code owns the rest. Each state request checks the wait. */
let pendingClip: { job: ClipJob; clip: ClipRequest; url: string | null } | null = null;
let clipSequence = 0;
/** Native ids start again with the process of the service, so the interface counts the clips itself. */
let clipIds: { native: number; own: number } | null = null;
function clipFailure(pending: NonNullable<typeof pendingClip>, message: string) { pending.job = { ...pending.job, phase: "failed", percent: null, error: message }; }
async function saveClip(pending: NonNullable<typeof pendingClip>) {
  const { clip } = pending;
  pending.url = null; pending.job = { ...pending.job, phase: "choosing", percent: null };
  try {
    const address = await transcriptionAddress(clip.mediaId), { cover, start, seconds, filter, metadata, filename, mime, encoder } = await serialized(async () => { await load(); return prepareClip(store.library, clip); });
    const next = await androidMediaTools.clipStart({ ...address, mediaId: clip.mediaId, start, seconds, filter, metadata, filename, mime, encoder, cover: cover?.base64 ?? "", coverMime: cover?.mime ?? "" });
    if (next.cancelled || !next.job) { pending.job = { ...pending.job, phase: "cancelled" }; return; }
    clipIds = { native: next.job.id, own: pending.job.id };
    if (pendingClip === pending) pendingClip = null;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "UNIMPLEMENTED") clipFailure(pending, "This installed version cannot save clips. Install the new version of the application. / Установленная версия не умеет сохранять клипы. Установите новую версию приложения.");
    else if (code !== "local-file") clipFailure(pending, error instanceof Error && error.message.includes(" / ") ? error.message : clipErrors.encode);
    // The press on Save is the consent to download the audio, as for transcription.
    else try { pending.url = await queueRecordingAudio(clip.mediaId); pending.job = { ...pending.job, phase: "downloading" }; }
    catch (problem) { clipFailure(pending, problem instanceof Error && problem.message.includes(" / ") ? problem.message : clipErrors.download); }
  }
}
async function clip(command: ClipCommand): Promise<ClipState | ClipWaveform> {
  if (command.type === "waveform") return androidMediaTools.clipWaveform({ ...await transcriptionAddress(command.mediaId), start: command.start, end: command.end });
  const waiting = pendingClip && ["choosing", "downloading"].includes(pendingClip.job.phase);
  if (command.type === "start") {
    if (waiting) throw new Error(clipErrors.busy);
    pendingClip = { job: { id: ++clipSequence, mediaId: command.clip.mediaId, phase: "choosing", percent: null, error: "", name: "" }, clip: command.clip, url: null };
    void saveClip(pendingClip);
  } else if (pendingClip?.url) {
    const queue = (await backgroundWork.state()).queue, pending = pendingClip, step = pending?.url ? transcriptionWaitStep(queue.jobs, pending.url) : null;
    if (command.type === "cancel") pending.job = { ...pending.job, phase: "cancelled" };
    else if (step?.step === "wait") pending.job = { ...pending.job, percent: step.percent };
    else if (step?.step === "start") void saveClip(pending);
    else if (step) clipFailure(pending, clipErrors.download);
    if (pending.job.phase !== "downloading") pending.url = null;
  }
  if (pendingClip) return { job: { ...pendingClip.job } };
  const next = command.type === "cancel" ? await androidMediaTools.clipCancel() : await androidMediaTools.clipState();
  return { job: next.job ? { ...next.job, id: clipIds?.native === next.job.id ? clipIds.own : next.job.id } : null };
}
/** The person continues the paused audio download that a transcription waits for: only this download runs again, and a paused queue stays paused for the other jobs. */
export async function resumeTranscriptionAudio() {
  const wait = waitingTranscription;
  if (!wait) return;
  const queue = (await backgroundWork.state()).queue;
  for (const job of queue.jobs) if (!["ready", "cancelled", "failed"].includes(job.status) && job.request.type === "download" && job.request.url === wait.url) await backgroundWork.command({ type: "queue", command: { type: "batch", commands: [...(["paused", "interrupted"].includes(job.status) ? [{ type: "resume" as const, id: job.id }] : []), { type: "urgent" as const, id: job.id }] } });
}
/** The person pauses the audio download that a transcription waits for; the transcription keeps its place and waits for Continue. */
export async function pauseTranscriptionAudio() {
  const wait = waitingTranscription;
  if (!wait) return;
  for (const job of (await backgroundWork.state()).queue.jobs) if (["queued", "running", "waiting"].includes(job.status) && job.request.type === "download" && job.request.url === wait.url) await backgroundWork.command({ type: "queue", command: { type: "pause", id: job.id } });
}
/** Starts native transcription; a recording without a local copy gives needsFile instead of an error, and the start then downloads its audio. */
async function startTranscription(mediaId: string): Promise<{ next: AndroidTranscriptionState; needsFile: boolean }> {
  const address = await transcriptionAddress(mediaId);
  try { return { next: await androidMediaTools.transcriptionStart({ mediaId, ...address }), needsFile: false }; }
  catch (error) { if ((error as { code?: unknown } | null)?.code === transcriptionNeedsFile) return { next: await androidMediaTools.transcriptionState(), needsFile: true }; throw error; }
}
// The native service decodes and recognizes; this side saves the finished WebVTT text as a transcript record, as the desktop host does.
async function transcription(command: TranscriptionCommand): Promise<TranscriptionState> {
  let next: AndroidTranscriptionState, needsFile = false, audioFailed: TranscriptionState["audioFailed"] = null;
  if (command.type === "state") next = await androidMediaTools.transcriptionState();
  else if (command.type === "cancel") { waitingTranscription = null; next = await androidMediaTools.transcriptionCancel(); }
  else if (command.type === "download-and-start") { await queueTranscriptionAudio(command.mediaId); next = await androidMediaTools.transcriptionState(); }
  else if (command.type === "choose-model") next = await androidMediaTools.transcriptionChooseModel();
  else if (command.type === "download-model") { const model = speechModel(command.file); if (!model) throw new DataError("format"); next = await androidMediaTools.transcriptionDownloadModel(model); }
  else if (command.type === "probe-model-url") {
    // The shared rules turn the pasted link into a direct file address or a Hugging Face file list; native code reads it with the same network rules as the desktop.
    const link = parseModelLink(command.url);
    if (link.kind === "folder") {
      let listing: unknown;
      try { listing = JSON.parse((await androidMediaTools.transcriptionProbeModelUrl({ url: link.api, list: true })).text ?? ""); } catch (error) { if (error instanceof Error && error.message.includes(" / ")) throw error; throw new Error(modelUrlErrors.none); }
      const files = folderModelFiles(listing, link.base).filter(item => !item.bytes || item.bytes <= modelUrlLimits.maxBytes);
      if (!files.length) throw new Error(modelUrlErrors.none);
      return { ...(await androidMediaTools.transcriptionState()), probe: { files } };
    }
    const facts = await androidMediaTools.transcriptionProbeModelUrl({ url: link.url });
    return { ...(await androidMediaTools.transcriptionState()), probe: { files: [{ file: link.file, url: link.url, bytes: typeof facts.bytes === "number" && facts.bytes > 0 ? facts.bytes : null, sha256: facts.sha256 && /^[a-f0-9]{64}$/.test(facts.sha256) ? facts.sha256 : null }] } };
  }
  else if (command.type === "download-model-url") { const link = parseModelLink(command.url); if (link.kind !== "file") throw new Error(modelUrlErrors.address); next = await androidMediaTools.transcriptionDownloadModelUrl({ url: link.url, file: link.file }); }
  else if (command.type === "cancel-model-download") next = await androidMediaTools.transcriptionCancelModelDownload();
  else if (command.type === "delete-model") next = await androidMediaTools.transcriptionDeleteModel({ file: command.file });
  else if (command.type === "configure") next = await androidMediaTools.transcriptionConfigure({ language: command.config.language });
  else if (command.type !== "start") throw new DataError("format");
  else {
    waitingTranscription = null; ({ next, needsFile } = await startTranscription(command.mediaId));
    // The press on Transcribe is the consent to download the audio of this recording (owner decision of 2026-12-28): no copy on the device, so its audio goes to the queue at once.
    if (needsFile) { await queueTranscriptionAudio(command.mediaId); needsFile = false; next = await androidMediaTools.transcriptionState(); }
  }
  let waiting: TranscriptionState["waiting"] = null;
  if (waitingTranscription) {
    const wait = waitingTranscription, queue = (await backgroundWork.state()).queue, step = transcriptionWaitStep(queue.jobs, wait.url, queue.paused && !queue.jobs.some(job => job.urgent && job.request.type === "download" && job.request.url === wait.url));
    if (step.step === "wait") waiting = { mediaId: wait.mediaId, percent: step.percent, ...(step.held ? { held: true } : {}) };
    else {
      waitingTranscription = null;
      // A finished job may already be cleared from the queue: the start finds the ready copy, or the panel offers the download again.
      if (step.step === "start" || step.reason === "missing") ({ next, needsFile } = await startTranscription(wait.mediaId));
      else audioFailed = step.reason;
    }
  }
  const job = next.job;
  if (job?.phase === "saving" && typeof job.transcript === "string" && savingTranscript !== job.id) {
    savingTranscript = job.id;
    try {
      const transcript = job.transcript, language = job.language ?? "auto";
      const recordId = await serialized(async () => {
        await load();
        if (!store.library.records.some(record => record.id === job.mediaId && record.kind === "media")) throw new DataError("reference");
        const id = newRecordId();
        const record = { id, kind: "text", updatedAt: Date.now(), value: transcriptionText(transcript, job.mediaId, language) } as LibraryRecord;
        store.library = validateLibrary({ ...store.library, records: [...store.library.records, record] });
        await persist();
        return id;
      });
      next = await androidMediaTools.transcriptionFinish({ id: job.id, recordId });
    } catch (error) {
      next = await androidMediaTools.transcriptionFinish({ id: job.id, error: error instanceof DataError && error.code === "reference" ? "The recording was removed during transcription. / Запись была удалена во время расшифровки." : libraryFailure(error) });
    } finally { savingTranscript = null; }
  }
  const { transcript, language, ...visible } = next.job ?? {};
  // Android keeps one model: it counts as downloaded when its name and size are those of a catalog model.
  const model = next.model ?? null, known = model ? speechModel(model.name) : null;
  return { config: next.config, model, job: next.job ? visible as TranscriptionJob : null, download: next.download ?? null, downloaded: known && model && known.bytes === model.bytes ? [known.file] : [], waiting, needsFile, audioFailed };
}
