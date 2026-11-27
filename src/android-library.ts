import { recordingAudioEffects, defaultAudioEffects } from "./audio-effects";
import { androidPlayer } from "./android-player";
import { androidDav, readAndroidData, writeAndroidData, type PlaybackFacts } from "./android-data";
import { canonical, DataError, validImageDataUrl, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { decodeArchive, encodeArchive, hashText, mergeLibraries } from "./data/archive";
import { collectPlayback, newAndroidRecords, playerChanges, putPrimary, readAndroidRecords, rememberOmitted, type AndroidRecords } from "./data/android-records";
import { webDavSession, type DavSettings } from "./data/webdav";
import { importYouTubeRecords, youtubeLibraryUrl, youtubeCommentPreview } from "./youtube-library";
import { validLibraryRequest, type LibraryRequest, type NativeLibraryState } from "./library-client";
import { removeUnnamedBookmarks, validLibrarySave } from "./library";

let store: AndroidRecords;
let facts: PlaybackFacts;
let version = 0;
let persisted = "";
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
let dav: ReturnType<typeof webDavSession> | undefined;
let idleSignature: string | null = null;
let importPreview: { token: string; library: Library } | null = null;

async function persist() {
  validateLibrary(store.library);
  const text = JSON.stringify(store);
  if (text === persisted) return;
  version = await writeAndroidData("library", version, text);
  persisted = text;
}

async function projectPlayback() {
  if (!store.pending) return;
  await androidPlayer.libraryValues(store.pending);
  store.pending = null;
  await persist();
}

async function load() {
  const doc = await readAndroidData("library");
  version = doc.version;
  persisted = doc.data ?? "";
  store = doc.data === null ? newAndroidRecords() : readAndroidRecords(doc.data);
  await projectPlayback();
  facts = await androidPlayer.libraryFacts();
  const ack = await collectPlayback(store, facts, Date.now());
  await persist();
  if (Object.keys(ack).length) await androidPlayer.acknowledgeHistory({ records: ack });
  await projectEffects();
}

async function replaceLibrary(next: Library) {
  if (canonical(store.library) === canonical(next)) return;
  store.previous = { createdAt: Date.now(), library: store.library };
  rememberOmitted(store, next, facts);
  store.pending = playerChanges(store, store.library, next);
  store.library = validateLibrary(next);
  await persist();
  await projectPlayback();
}

async function session() {
  if (dav) return dav;
  const doc = await readAndroidData("webdav");
  let savedVersion = doc.version;
  const settings: DavSettings = doc.data ? JSON.parse(doc.data) : { url: "", username: "", lastSync: null };
  dav = webDavSession(settings, async value => {
    savedVersion = await writeAndroidData("webdav", savedVersion, JSON.stringify(value));
  }, {
    snapshot: () => store.library,
    deviceId: () => store.deviceId,
    importLibrary: async (incoming, preferIncoming, exact) => {
      // Playback and other interfaces can advance while WebDAV is responding.
      await load();
      if (idleSignature !== null) {
        const player = await androidPlayer.getPlaybackState();
        if (!player.paused || player.loading || idleSignature !== canonical(store.library)) throw new DataError("changed");
      }
      await replaceLibrary(exact ? incoming : mergeLibraries(store.library, incoming, preferIncoming).library);
    }
  }, androidDav);
  return dav;
}

function state(): NativeLibraryState {
  const mediaId = facts.currentId && store.bindings[facts.currentId]?.mediaId;
  return { library: store.library, mediaId: mediaId && store.library.records.some(record => record.id === mediaId) ? mediaId : null, recovery: store.previous, playlistId: null, webdav: dav!.state() };
}

async function dispatch(request: LibraryRequest) {
  if (!validLibraryRequest(request)) throw new DataError("format");
  await load();
  const sync = await session();
  switch (request.type) {
    case "state": break;
    case "export": return { archive: await encodeArchive(store.library) };
    case "youtube-comments": {
      const url = youtubeLibraryUrl(store.library, request.mediaId);
      const payload = await androidPlayer.youtubeLibraryMetadata({ url, language: "en", comments: true, limit: request.limit });
      if (youtubeLibraryUrl(store.library, request.mediaId) !== url) throw new DataError("changed");
      return youtubeCommentPreview(payload, request.limit);
    }
    case "preview-import": {
      const archive = await decodeArchive(request.archive);
      const { added, conflicts, duplicates } = mergeLibraries(store.library, archive.payload);
      const token = await hashText(request.archive);
      importPreview = { token, library: archive.payload };
      return { added, conflicts, duplicates, token, createdAt: archive.createdAt };
    }
    case "import":
    case "restore-archive": {
      if (!importPreview || request.token !== importPreview.token) throw new DataError("changed");
      const next = request.type === "restore-archive" ? importPreview.library : mergeLibraries(store.library, importPreview.library, "preferIncoming" in request && request.preferIncoming).library;
      await replaceLibrary(next);
      importPreview = null;
      break;
    }
    case "restore":
      if (!store.previous || canonical(store.previous) !== request.expected) throw new DataError("changed");
      await replaceLibrary(store.previous.library);
      break;
    case "sync-configure": await sync.configure(request); break;
    case "sync-disconnect": sync.disconnect(); break;
    case "sync-preview": await sync.inspect(); break;
    case "sync-apply-idle": {
      const player = await androidPlayer.getPlaybackState();
      const preview = sync.state().preview;
      if (!player.paused || player.loading || !preview || preview.autoConflicts || preview.token !== request.token) return { applied: false };
      idleSignature = canonical(store.library);
      try { await sync.apply(false, true); }
      finally { idleSignature = null; }
      return { applied: true };
    }
    case "sync-apply":
      if (sync.state().preview?.token !== request.token) throw new DataError("changed");
      await sync.apply(request.preferIncoming);
      break;
    case "command": {
      const command = request.command;
      if (command.type === "save") {
        if (!validLibrarySave(store.library, command)) throw new DataError("changed");
        const existingBookmark = command.kind === "bookmark" && command.id && store.library.records.some(record => record.kind === "bookmark" && record.id === command.id);
        const id = command.id ?? "r-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
        putPrimary(store.library, { id, kind: command.kind, updatedAt: Date.now(), value: command.value } as LibraryRecord);
        await persist();
        if (command.kind === "audio-effects") await projectEffects();
        if (command.kind === "bookmark" && !existingBookmark && facts.currentId && store.bindings[facts.currentId]?.mediaId === command.value.mediaId) {
          try {
            const player = await androidPlayer.getPlaybackState();
            if (player.sleep?.notificationSettingsSupported) await androidPlayer.sleepCommand({ command: { type: "activity", kind: "bookmark", mediaId: facts.currentId, time: command.value.time, recordMarker: false } });
          } catch (failure) { console.warn("Bookmark saved, but its notification could not play", failure); }
        }
      } else if (command.type === "remove-bookmarks") {
        const next = removeUnnamedBookmarks(store.library, command.ids);
        if (next.records.length !== store.library.records.length) {
          store.previous = { createdAt: Date.now(), library: structuredClone(store.library) };
          store.library = next;
          await persist();
        }
      } else if (command.type === "import-youtube") {
        const url = youtubeLibraryUrl(store.library, command.mediaId);
        const payload = await androidPlayer.youtubeLibraryMetadata({ url, language: command.language });
        if (!validImageDataUrl(payload.thumbnail)) payload.thumbnail = null;
        await load();
        store.library.records.push(...importYouTubeRecords(store.library, command.mediaId, payload, command.language));
        await persist();
      } else {
        const media = store.library.records.find(record => record.kind === "media" && record.id === command.mediaId);
        if (media?.kind !== "media") throw new DataError("reference");
        if (command.playlistId && !store.library.records.some(record => record.kind === "playlist" && record.id === command.playlistId && record.value.mediaIds.includes(command.mediaId))) throw new DataError("reference");
        const time = command.time === undefined ? {} : { time: command.time };
        if (media.value.sourceId) await androidPlayer.playLibrary({ url: youtubeLibraryUrl(store.library, command.mediaId), ...time });
        else {
          const key = facts.files.find(file => store.bindings[file.id]?.mediaId === media.id)?.id;
          if (!key) throw new Error("Open this local file again on this device, then select its saved position. / Откройте этот файл на устройстве и выберите сохранённую позицию.");
          await androidPlayer.playLibrary({ key, ...time });
        }
      }
      break;
    }
    default: throw new DataError("format");
  }
  return state();
}

export function androidLibraryRequest(request: LibraryRequest) {
  const result = serial.then(() => dispatch(request));
  serial = result.catch(() => {});
  return result;
}
