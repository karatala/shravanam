import { sourceFileId, filenameSourceId } from "../src/source-file-id.ts";
import { defaultAudioEffects } from "../src/audio-effects.ts";
import { access, realpath, rm, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import { initialPlaybackState, mediaKind, tapeCorrection, validPlaybackCommand, validTapeRate } from "../src/playback.ts";
import { MpvPlayer } from "./mpv.js";
import { youtubeSource, resolveYouTube, resolveYouTubeVideo, extractLibraryMetadata, resolveSiteFallback } from "./youtube.js";
import { youtubeLibraryUrl, youtubeCommentPreview, normalizeYouTubeMaterials } from "../src/youtube-library.ts";
import { createSessionLog, diagnosticErrorLines } from "../src/local-log.ts";
import { createListeningHistory } from "../src/listening-history.ts";
import { createLibraryStore } from "./library-store.js";
import { stateFolder } from "./library-tables.js";
import { bindRestoredMedia } from "./media-folder.js";
import { createWebDav } from "./webdav.js";
import { trashedRecordingIds } from "../src/recording-trash.ts";
import { primaryRecords, validLibraryCommand, validLibrarySave } from "../src/library.ts";
import { editPlaybackQueue, enqueuePlayback, manualPlaybackQueueId, noPlayableQueueEntries, pickQueued, queuedRecording, removeQueued, savedPlaybackQueue, withQueueOrder } from "../src/playback-queue.ts";
import { defaultPreloadNext, nextAbLoop, queueSequence, shouldPreloadNext, validRepeatMode } from "../src/playback-modes.ts";
import { decodeArchive, mergeLibraries } from "../src/data/archive.ts";
import { createSleepController, sleepSignalFilter } from "./sleep.js";
import { createNotificationAudio } from "./notification-audio.js";
import { createSpeechService } from "./speech.js";
import { validSleepCommand } from "../src/sleep.ts";
import { canonical, DataError } from "../src/data/model.ts";
import { maintainLibrary } from "../src/data/library-maintenance.ts";
import { maintenanceStorage } from "./maintenance-storage.js";
import { createLibraryFiles } from "./library-files.js";
import { createTranscription } from "./transcription.js";
import { createRelinker } from "./relink.js";
import { createConfigFile } from "./config-file.js";
import { createSourceFeeds } from "./source-feeds.js";
import { siteSource, isSiteSource, resolveSite } from "./site-media.js";
import { importSiteMaterials } from "../src/sites/materials.ts";
import { typedRecordingUrl } from "../src/source-feeds.ts";
import { siteConfigStore } from "./site-configs.js";
import { siteSessionStore } from "./site-sessions.js";
import { createMediaCache } from "./media-cache.js";
import { mediaCachePolicy } from "../src/offline-downloads.ts";

const noExchange = () => new Error("WebDAV is off in this version. Use the library folder in Settings, Data to exchange the library with other devices. / WebDAV в этой версии отключён. Для обмена библиотекой с другими устройствами используйте папку библиотеки в Настройках, раздел «Данные».");

/** With `dependencies.tables` the library, the queue, the recent list and the downloads are in shravanam.db and the settings in config.ini. */
export async function createMediaPlayer(profile, dependencies = {}) {
  const diagnostics = createSessionLog("host");
  const state = initialPlaybackState();
  const paths = new Map();
  const links = new Map();
  const resolverAbort = new AbortController();
  const resolveSource = dependencies.resolveYouTube ?? resolveYouTube;
  const resolveVideo = dependencies.resolveYouTubeVideo ?? resolveYouTubeVideo;
  const resolveSiteStream = dependencies.resolveSite ?? resolveSite;
  // A recording link is a YouTube video or a page or media file of another site.
  /** @typedef {import("../src/data/model.ts").LibraryRecord} LibraryRecord */
/**
 * Gives the records of one kind. The result has the value type of that kind.
 * @template {LibraryRecord["kind"]} Kind
 * @param {LibraryRecord[]} records
 * @param {Kind} kind
 * @returns {Extract<LibraryRecord, { kind: Kind }>[]}
 */
function recordsOf(records, kind) {
  /** @param {LibraryRecord} record @returns {record is Extract<LibraryRecord, { kind: Kind }>} */
  const wanted = record => record.kind === kind;
  return records.filter(wanted);
}
/**
 * Finds the record of one kind that has this id.
 * @template {LibraryRecord["kind"]} Kind
 * @param {LibraryRecord[]} records
 * @param {Kind} kind
 * @param {string | null | undefined} id
 */
const recordOf = (records, kind, id) => recordsOf(records, kind).find(record => record.id === id);
const linkSource = url => { try { return youtubeSource(url); } catch (error) { if (isSiteSource(url)) return siteSource(url); throw error; } };
  let videoGeneration = 0;
  let videoAbort = null;
  let videoLoading = false;
  let videoError = null;
  /** The link that is being opened: its address is read outside the queue, so commands for the current recording do not wait for it. */
  let opening = null;
  // The library files (library.json, progress.json, backup.json, playback.json, sleep.json) have one reader and writer, which keeps them encrypted when the person turned encryption on.
  const tables = dependencies.tables ?? null;
  const files = tables ? createLibraryFiles(join(profile, stateFolder)) : dependencies.files ?? createLibraryFiles(profile);
  const settingsFile = createConfigFile(profile);
  let currentId = null;
  let lastId = null;
  /** @type {Promise<unknown>} */
  let serial = Promise.resolve();
  let closing = false;
  let positions = {};
  let tapeRates = {};
  let sourceBindings = {};
  let recent = [];
  let openedExplicitly = false;
  let audioOnly = true;
  let mpvPath = "";
  let activePlaylist = null;
  let savedQueue = null;
  let repeat = /** @type {import("../src/playback-modes.ts").RepeatMode} */ ("off"), shuffle = false, preloadNext = defaultPreloadNext;
  /** The next recording of the queue with its stream address, prepared before the current one ends. */
  let prepared = null;
  const preparedLifetime = 30 * 60 * 1000;
  /** Loop between two points of the current recording; it is not saved. */
  let abLoop = null;
  let sourceIdRules = [];
  let endedHandled = false;
  let importPreview = null;
  let rememberedProgress = null;
  // User site configs must be in place before the library and the subscription checks read addresses.
  await siteConfigStore(profile);
  const library = await createLibraryStore(profile, files, tables);
  try {
    const settings = tables ? tables.playback.read() : JSON.parse(await files.read("playback.json"));
    if (!validPlaybackCommand({ type: "speed", value: settings.speed }) || !validPlaybackCommand({ type: "intervals", backward: settings.backward, forward: settings.forward })) throw new Error("Invalid playback settings");
    state.speed = settings.speed;
    state.backward = settings.backward;
    state.forward = settings.forward;
    if (typeof settings.audioOnly === "boolean") audioOnly = settings.audioOnly;
    if (typeof settings.lastId === "string" && /^[a-f0-9]{64}$/.test(settings.lastId)) lastId = settings.lastId;
    if (validRepeatMode(settings.repeat)) repeat = settings.repeat;
    shuffle = settings.shuffle === true;
    if (typeof settings.preloadNext === "boolean") preloadNext = settings.preloadNext;
    if (lastId) savedQueue = withQueueOrder(savedPlaybackQueue(settings.queue), shuffle);
    if (settings.positions && typeof settings.positions === "object" && !Array.isArray(settings.positions)) positions = Object.fromEntries(Object.entries(settings.positions).filter(([id, time]) => /^[a-f0-9]{64}$/.test(id) && Number.isFinite(time) && time >= 0));
    if (settings.tapeRates && typeof settings.tapeRates === "object" && !Array.isArray(settings.tapeRates)) tapeRates = Object.fromEntries(Object.entries(settings.tapeRates).filter(([id, value]) => /^[a-f0-9]{64}$/.test(id) && validTapeRate(value)));
    if (settings.sourceBindings && typeof settings.sourceBindings === "object" && !Array.isArray(settings.sourceBindings)) sourceBindings = Object.fromEntries(Object.entries(settings.sourceBindings).filter(([id, sourceId]) => /^[a-f0-9]{64}$/.test(id) && typeof sourceId === "string" && /^[a-f0-9]{64}$/.test(sourceId)));
    if (Array.isArray(settings.recent)) recent = settings.recent.filter(entry => entry && /^[a-f0-9]{64}$/.test(entry.id) && typeof entry.path === "string" && isAbsolute(entry.path) && !entry.path.includes("\0") && typeof entry.name === "string" && mediaKind(entry.name) === entry.kind).slice(0, 20);
    for (const saved of Array.isArray(settings.links) ? settings.links.slice(0, 20) : []) {
      try {
        const source = linkSource(saved.url);
        links.set(source.id, { ...source, name: typeof saved.name === "string" ? saved.name.slice(0, 300) : ("videoId" in source ? source.videoId : undefined) ?? source.url, kind: "site" in source ? source.mediaType : "video" });
      } catch { /* Ignore invalid saved links without removing local files. */ }
    }
  } catch (error) { if (error.code !== "ENOENT") { console.error(error); state.error = { code: "storage" }; } }
  try {
    const saved = settingsFile.read().Player.MpvPath;
    if (!validPlaybackCommand({ type: "mpv-path", value: saved })) throw new Error("Invalid player settings");
    mpvPath = saved;
  } catch (error) { console.error(error); state.error = { code: "player-settings" }; }
  // While a recording plays, the position and the listening span go to the small file progress.json; the library gets them on pause, stop, change or once a minute.
  const autosave = { interval: 5000, libraryInterval: 60000, ...dependencies.autosave };
  let savedPlayback = "", savedJournal = "", librarySavedAt = 0;
  /** The end of the listening span that the library already has. */
  let savedSpan = { id: "", to: 0 };
  await restoreProgressJournal();
  // Saved site sign-in must be in place before subscription checks read pages.
  await siteSessionStore(profile);
  const feeds = await createSourceFeeds({ library, ...dependencies.sourceFeeds }).catch(error => {
    console.warn("Cannot start subscription tasks", error);
    return {
      async command() { throw Object.assign(new Error("Cannot read saved subscription tasks. Playback remains available. Keep your profile for recovery; if you have a valid profile backup, restore it while Shravanam is closed. / Не удалось прочитать сохранённые задачи подписок. Воспроизведение доступно. Сохраните профиль для восстановления; если у вас есть исправная резервная копия профиля, восстановите её при закрытом Shravanam."), { code: "feeds-unavailable" }); },
      attachDownloads() {}, async close() {}, terminate() {},
    };
  });
  // One private byte store serves YouTube audio playback and audio downloads. Test hosts with a fake player pass their own store or none.
  const cacheInUse = videoId => { const { id } = youtubeSource(`https://www.youtube.com/watch?v=${videoId}`); return [currentId, opening?.source.id, prepared?.sourceId].includes(id); };
  const streamCache = dependencies.mediaCache !== undefined ? dependencies.mediaCache : dependencies.Player ? null : await createMediaCache(profile, tables ? { inUse: cacheInUse, keepDays: tables.config.read().Cache.KeepDays, limitBytes: tables.config.read().Cache.MaxMb * 1024 ** 2, saveLimit: bytes => tables.config.save({ Cache: { MaxMb: Math.round(bytes / 1024 ** 2) } }) } : { limitBytes: mediaCachePolicy.cacheBytes }).catch(error => { console.warn("Cannot start the stream cache; streams play directly", error.code ?? ""); return null; });
  const relinker = createRelinker(library, dependencies.chooseRelink);
  const transcription = await createTranscription(profile, { resolveMedia: mediaId => {const source=library.resolve(mediaId),media=library.snapshot().records.find(record=>record.id===mediaId&&record.kind==="media");return source?{...source,file:media?.value.file??null}:source;}, generation: () => library.generation(), saveResult: (mediaId, value, generation, source) => { if (closing) throw new DataError("changed"); return library.put("text", value, undefined, generation, source); } }, dependencies.transcription);
  const history = createListeningHistory(library.deviceId());
  let pendingHistory = null;
  let trashDays = tables?.config.read().Trash.KeepDays;
  /** Files of the application that belong to recordings which were just deleted for ever. @type {{ urls: string[], copies: string[] } | null} */
  let ownedFiles = null;
  /** The owner of downloads deletes the files of these addresses. @type {((urls: string[]) => Promise<unknown>) | null} */
  let removeDownloads = null;
  await library.migrateLegacy({ recent, links: [...links.values()], positions, sourceBindings, speed: state.speed, backward: state.backward, forward: state.forward });
  const portableSettings = primaryRecords(library.snapshot()).find(record => record.kind === "settings")?.value;
  if (portableSettings) { state.speed = portableSettings.speed; state.backward = portableSettings.backward; state.forward = portableSettings.forward; }
  const webdav = await createWebDav(profile, library, dependencies.fetch);
  const sleep = await createSleepController(profile, files, tables);
  const speech = createSpeechService(dependencies.speech);
  const notificationAudio = createNotificationAudio(profile, dependencies.notificationAudio);
  let voices = [];
  let sleepError = "";
  let sleepSample = null;
  const player = new (dependencies.Player ?? MpvPlayer)(profile, code => {
    rememberPosition();
    if (code && code !== "player-stopped" && code !== "stream-closed") state.error = { code, name: state.items.find(item => item.id === currentId)?.name };
    if (code === "player-closed" || code === "player-stopped" || code === "stream-closed") {
      cancelVideo();
      void queue(saveSettings);
    }
  });
  player.state.speed = state.speed;
  player.audioOnly = audioOnly;
  player.executablePath = mpvPath;
  let audioLoop = null, noiseLearning = false, noiseLearnedDb, noiseLearnedProfile, noiseMeasurement = 0;
  let audioEffectsError = "";
  // The saved effects of the current recording stay ready until the library or the recording changes: the state is built several times a second.
  let readyEffects = null;
  function recordingEffects() {
    const revision = library.revision();
    if (readyEffects?.revision !== revision || readyEffects.id !== currentId) readyEffects = { revision, id: currentId, settings: library.audioEffects(library.binding(currentId)?.mediaId ?? null) };
    return readyEffects.settings ? structuredClone(readyEffects.settings) : undefined;
  }
  const effects = () => recordingEffects() ?? { ...structuredClone(defaultAudioEffects), tapeRate: tapeRates[currentId] ?? tapeCorrection.neutral };
  const tapeRate = () => effects().tapeRate;
  const snapshot = () => {
    const audioEffects = effects(), correction = audioEffects.tapeRate;
    const purged = library.purgedBindingKeys();
    return {
      ...state, ...(currentId ? player.state : {}),
      speed: currentId && correction === tapeCorrection.neutral ? player.state.speed : state.speed,
      effectiveSpeed: player.state.speed, tapeRate: correction, tapeIndependent: player.independentPitch !== false,
      audioEffectsSupported: true, audioAuditionReady: player.loaded, audioEffects, audioLoop, repeat, shuffle, abLoop, noiseLearning, noiseLearnedDb, noiseLearnedProfile, audioEffectsError,
      openingMediaId: opening ? opening.mediaId ?? library.binding(opening.source.id)?.mediaId ?? null : null, preloadNext,
      loading: Boolean(opening) || player.state.loading, opening: Boolean(opening && player.loaded && !player.state.loading && !player.ended), videoLoading, videoError, videoWindowOpen: player.loaded && !player.audioOnly && player.videoWindowOpen === true,
      currentId, libraryMediaId: library.binding(currentId)?.mediaId ?? null, offline: Boolean(currentId && sourceBindings[currentId]),
      sleep: { ...sleep.snapshot(), voices, error: sleepError || sleep.snapshot().error },
      audioOnly: player.audioOnly, backend: player.backend, mpvPath, ...(streamCache ? { streamCache: streamCache.state(), cachedStreams: streamCache.streams() } : {}), ...(trashDays === undefined ? {} : { trashDays }), items: state.items.filter(item => item.id === currentId || !purged.has(item.id)).map(item => ({...item,libraryMediaId:library.binding(item.id)?.mediaId})),
      volume: player.state.volume ?? 100, playlistQueue: activePlaylist, playlistQueueSupported: true, manualQueueSupported: true, playlistQueueEditingSupported: true,
      recent: recent.filter(entry => !purged.has(entry.id)).map(({ id, name, kind, title }) => ({ id, name: typeof title === "string" ? title : name, kind, libraryMediaId:library.binding(id)?.mediaId })),
      recentLinks: [...links.values()].reverse().filter(entry => !purged.has(entry.id)).map(({ id, name, kind }) => ({ id, name, kind, libraryMediaId:library.binding(id)?.mediaId })),
    };
  };
  function cancelVideo() {
    videoGeneration++;
    videoAbort?.abort();
    videoAbort = null;
    videoLoading = false;
    videoError = null;
  }
  function startVideo(source) {
    cancelVideo();
    const generation = videoGeneration;
    const mediaId = currentId;
    const controller = new AbortController();
    videoAbort = controller;
    videoLoading = true;
    void resolveVideo(source, controller.signal).then(async stream => {
      if (closing || generation !== videoGeneration || currentId !== mediaId || !player.loaded || player.audioOnly) return;
      await player.addVideo(stream);
    }).catch(error => {
      if (!closing && generation === videoGeneration && currentId === mediaId && !player.audioOnly) { console.error("Could not enable video", error.code ?? error.name); videoError = { code: "video" }; }
    }).finally(() => { if (generation === videoGeneration) { videoLoading = false; videoAbort = null; } });
  }
  const sleepContext = () => ({ mediaId: library.binding(currentId)?.mediaId ?? null, time: player.state.time, available: Boolean(currentId && player.loaded && !player.state.loading), playing: Boolean(currentId && player.loaded && !player.state.paused && !player.state.loading), volume: player.state.volume ?? 100, playlistQueue: activePlaylist, playlistQueueSupported: true, screenLocked: dependencies.screenLocked?.() });
  function rememberSleepSample() {
    const context = sleepContext();
    sleepSample = context.available && !player.ended ? { ...context, now: performance.now(), speed: player.state.speed } : null;
  }
  async function sleepActivity(kind, time, from) {
    await applySleepEffects(await sleep.command({ type: "activity", kind, ...(time === undefined ? {} : { time }), ...(from === undefined ? {} : { from }) }, sleepContext()));
  }
  async function observeSleepActivity() {
    const previous = sleepSample;
    const context = sleepContext();
    rememberSleepSample();
    if (audioLoop || noiseLearning) return;
    if (!previous || !context.available || player.ended || previous.mediaId !== context.mediaId) return;
    const elapsed = Math.max(0, (performance.now() - previous.now) / 1000);
    // The automatic jump from B to A is not a rewind by the person.
    const played = elapsed * Math.max(1, previous.speed) + 1;
    const looped = abLoop?.end !== undefined && previous.time < abLoop.end + 0.25 && previous.time + played >= abLoop.end && context.time >= abLoop.start - 0.5 && context.time <= abLoop.start + played;
    if (looped) { /* Only other activity counts. */ }
    else if (context.time < previous.time - 0.25) await sleepActivity("rewind", context.time, previous.time);
    else if (context.time - previous.time > elapsed * Math.max(1, previous.speed) + 1) await sleepActivity("seek", context.time, previous.time);
    if (previous.playing && !context.playing) await sleepActivity("pause", context.time);
    else if (!previous.playing && context.playing) {
      const position = await sleep.resumePosition({ ...context, time: Math.abs(context.time - previous.time) <= elapsed * Math.max(1, previous.speed) + 1 ? previous.time : context.time });
      if (position !== null) { history.reset(); await player.request(["seek", position, "absolute+exact"]); player.state.time = position; rememberSleepSample(); }
      await sleepActivity("button", player.state.time);
    }
    if (Math.abs(context.volume - previous.volume) > 0.5) await sleepActivity("volume", context.time);
  }
  async function applySleepEffects(effects) {
    for (const effect of effects) {
      if (effect.type === "speech-stop") speech.stop();
      else if (effect.type === "notification-stop") notificationAudio.stop();
      else if (effect.type === "speech") void speech.speak(effect).catch(error => { sleepError = error.message; });
      else if (["notification-sound", "reset-signal", "signal-start"].includes(effect.type) && effect.pattern) void notificationAudio.play({ ...effect, gain: effect.type === "signal-start" ? effect.gain * (player.state.volume ?? 100) / 100 : effect.gain }).catch(error => { sleepError = error.message; });
      else if (effect.type === "notification-sound") void notificationAudio.play(effect).catch(error => { sleepError = error.message; });
      else if (effect.type === "reset-signal" && (effect.independent || player.state.paused || !player.loaded)) void notificationAudio.play(effect).catch(error => { sleepError = error.message; });
      else if ((effect.type === "signal-start" || (effect.type === "reset-signal" && !player.state.paused)) && player.loaded) {
        try {
          try { await player.request(["af", "remove", "@shravanam-sleep"]); } catch { /* A previous short signal may already be absent. */ }
          await player.request(["af", "add", sleepSignalFilter(effect.seconds, effect.gain, player.state.speed, effect.type === "reset-signal" ? effect.gapSeconds : 0, effect.sound)]);
        }
        catch { sleepError = "Cannot play the sleep signal. Update mpv or IINA, or disable the timer. / Не удалось воспроизвести сигнал сна. Обновите mpv или IINA либо выключите таймер."; await applySleepEffects(await sleep.command({ type: "stop" }, sleepContext())); }
      } else if (effect.type === "signal-stop") { notificationAudio.stop(); if (player.loaded) { try { await player.request(["af", "remove", "@shravanam-sleep"]); } catch { /* The labelled filter may already be absent. */ } } }
      else if (effect.type === "volume" && player.loaded) { await player.request(["set_property", "volume", effect.value]); player.state.volume = effect.value; }
      else if (effect.type === "seek" && player.loaded) { history.reset(); await player.request(["seek", effect.time, "absolute+exact"]); player.state.time = effect.time; }
      else if ((effect.type === "pause" || effect.type === "resume") && player.loaded) { if (opening) opening.autoplay = effect.type === "resume"; await player.request(["set_property", "pause", effect.type === "pause"]); player.state.paused = effect.type === "pause"; await saveSettings(); }
    }
    if (sleepSample) for (const effect of effects) {
      if (effect.type === "seek") sleepSample.time = effect.time;
      if (effect.type === "volume") sleepSample.volume = effect.value;
      if (effect.type === "pause" || effect.type === "resume") sleepSample.playing = effect.type === "resume";
    }
  }
  function reportFailure(error, code) {
    console.error("Desktop media action failed", error);
    state.error = { code: code ?? (["player-settings", "missing-player", "player-path", "iina-player", "open", "changed-file", "youtube-link", "missing-downloader", "youtube", "youtube-live", "site-auth", "site-missing", "site-network", "site-format", "site-local"].includes(error.code) ? error.code : "player"), name: error.mediaName ?? state.items.find(item => item.id === currentId)?.name };
  }
  /** Runs actions one after another. The returned state also waits for a link that the action started to open; the queue itself does not. */
  function queue(action, report = true) {
    let started = null;
    const next = serial.then(async () => {
      if (closing) return;
      const before = opening;
      await action();
      if (opening && opening !== before) { started = opening; started.fail = error => reportFailure(error, started.automatic ? "play" : undefined); }
    }).catch(error => reportFailure(error));
    serial = next;
    return report ? next.then(() => started ? started.done.then(snapshot) : snapshot()) : next;
  }
  function cancelOpening() {
    opening?.abort.abort();
    opening = null;
  }
  async function inspectPath(candidate) {
    const path = await realpath(candidate);
    const metadata = await stat(path);
    if (!metadata.isFile()) throw new Error("Not a file");
    const name = basename(path);
    const kind = mediaKind(name);
    if (!kind) throw new Error("Unsupported file");
    const id = createHash("sha256").update(path).update(`\0${metadata.size}\0${metadata.mtimeMs}`).digest("hex");
    return { id, path, name, kind, file: { name, size: metadata.size, lastModified: Math.trunc(metadata.mtimeMs) } };
  }
  function register(entry) {
    if (!paths.has(entry.id)) { paths.set(entry.id, entry.path); state.items.push({ id: entry.id, name: entry.title ?? entry.name, kind: entry.kind }); }
    else if (entry.title) { const item = state.items.find(item => item.id === entry.id); if (item) item.name = entry.title; }
  }
  function remember(entries) {
    const ordered = [];
    for (const entry of [...entries, ...recent]) {
      if (!ordered.some(saved => saved.path === entry.path)) ordered.push(entry);
      if (ordered.length === 20) break;
    }
    recent = ordered;
  }
  async function select(id, autoplay = true, position, explicit = false) {
    speech.stop();
    state.insecureSource = false;
    if (links.has(id)) return selectLink(links.get(id), autoplay, position, undefined, explicit);
    const path = paths.get(id);
    if (!path) return;
    cancelOpening();
    let entry;
    try { entry = await inspectPath(path); }
    catch (error) { throw Object.assign(error, { code: "open", mediaName: basename(path) }); }
    if (entry.id !== id) throw Object.assign(new Error("File changed"), { code: "changed-file", mediaName: entry.name });
    const title = recent.find(item => item.id === id)?.title;
    if (typeof title === "string" && title.length <= 300) { entry.title = title; register(entry); }
    state.error = null;
    await saveSettings();
    const binding = await library.bindLocal({ key: id, name: entry.title ?? entry.name, kind: entry.kind, file: entry.file, path });
    currentId = id;
    cancelVideo();
    endedHandled = false;
    abLoop = null;
    audioLoop = null; noiseLearnedDb = undefined; noiseLearnedProfile = undefined; noiseLearning = false; noiseMeasurement++;
    await player.load(path, state.speed, position ?? library.position(binding), autoplay, null, tapeRate(), effects());
    lastId = id;
    await readChapters(binding.mediaId);
    remember([entry]);
    await saveSettings();
    rememberSleepSample();
  }
  /**
   * Starts to open a link and returns at once; call it only from the queue. Reading the stream address can take a minute, so it runs
   * outside the queue. The result goes back through the queue and is dropped when a newer selection replaced this one. Until then
   * commands change the current recording, and Pause, Play, Seek and Listen/Watch also change how the new recording starts.
   */
  function selectLink(source, autoplay = true, position, audioOnly, explicit = false, mediaId = null) {
    speech.stop();
    cancelOpening();
    cancelVideo();
    state.error = null;
    state.insecureSource = false;
    const request = { source, mediaId, autoplay, position, audioOnly, explicit, automatic: false, abort: new AbortController(), fail: /** @type {((error: unknown) => void) | null} */ (null), restoreQueue: /** @type {(() => void) | null} */ (null), done: /** @type {Promise<void> | null} */ (null) };
    opening = request;
    const signal = AbortSignal.any([resolverAbort.signal, request.abort.signal]);
    const stopped = new Promise(resolve => signal.addEventListener("abort", () => resolve(null), { once: true }));
    const finish = (stream, problem) => {
      const next = serial.then(async () => {
        if (closing || opening !== request) return;
        try { if (problem) throw problem; if (stream) await loadLink(request, stream); }
        catch (error) { if (!request.automatic) request.restoreQueue?.(); request.fail?.(error); }
        finally { if (opening === request) opening = null; rememberSleepSample(); }
      });
      serial = next;
      return next;
    };
    request.done = Promise.race([preparedLink(source) ?? resolveLink(request, signal), stopped]).then(stream => finish(stream), problem => finish(null, problem));
  }
  /** Resolves the next recording of the queue shortly before the current one ends, so it starts without a wait. The address stays in memory. */
  function preloadQueued() {
    if (!preloadNext || opening || !activePlaylist || !player.loaded || player.state.paused || player.state.loading || repeat === "one" || !player.state.duration) return;
    if (!shouldPreloadNext((player.state.duration - player.state.time) / Math.max(.1, player.state.speed))) return;
    // One check for each queue state: the timer calls this four times a second and the library can be large.
    if (prepared?.queue === activePlaylist && Date.now() - prepared.at < preparedLifetime) return;
    const candidates = queueCandidates();
    const idx = queueSequence(activePlaylist.mediaIds.length, activePlaylist.idx, activePlaylist.order, repeat).find(index => candidates.has(activePlaylist.mediaIds[index]));
    const mediaId = idx === undefined || idx === activePlaylist.idx ? null : activePlaylist.mediaIds[idx];
    if (mediaId && prepared?.mediaId === mediaId && prepared.stream && Date.now() - prepared.at < preparedLifetime) { prepared.queue = activePlaylist; return; }
    prepared?.abort.abort();
    const records = primaryRecords(library.snapshot()), record = recordOf(records, "media", mediaId);
    const saved = record?.value.sourceId ? recordOf(records, "source", record.value.sourceId) : undefined;
    const next = prepared = { queue: activePlaylist, mediaId, sourceId: /** @type {string | null} */ (null), at: Date.now(), abort: new AbortController(), stream: /** @type {Promise<unknown> | null} */ (null) };
    if (!mediaId || !saved || library.resolve(mediaId)?.path) return;
    const source = linkSource(saved.value.url);
    next.sourceId = source.id;
    next.stream = resolveLink({ source, explicit: false }, AbortSignal.any([resolverAbort.signal, next.abort.signal]));
    // A failure is not shown: opening the recording asks again and reports its own error.
    next.stream.catch(error => { next.stream = null; if (!next.abort.signal.aborted) console.warn("Cannot prepare the next recording", error.code ?? error.name); });
  }
  /** The prepared stream of this source, once. A different source makes the prepared one useless. */
  function preparedLink(source) {
    const next = prepared;
    prepared = null;
    if (next?.stream && next.sourceId === source.id && Date.now() - next.at < preparedLifetime) return next.stream;
    next?.abort.abort();
    return null;
  }
  async function resolveLink({ source, explicit }, signal) {
    // Only a link that the person opens or plays may ask yt-dlp as a last attempt; queue advance never does.
    const stream = source.site ? await resolveSiteStream(source, signal, { typed: typedRecordingUrl(library.snapshot(), source.url), fallback: explicit ? dependencies.resolveSiteFallback ?? resolveSiteFallback : undefined }) : await resolveSource(source, true, signal);
    // mpv reads YouTube audio through the shared stream cache; a cache failure keeps the direct address.
    return streamCache && !source.site && !signal.aborted ? streamCache.playable(source.videoId, stream, renewSignal => resolveSource(source, true, renewSignal ?? resolverAbort.signal)).catch(() => stream) : stream;
  }
  async function loadLink(request, stream) {
    const { source } = request;
    cancelVideo();
    await saveSettings();
    const binding = await bindLibrarySource(source, stream.title, source.site ? stream.mediaType : "video");
    const start = request.position ?? library.position(binding), audioOnly = request.audioOnly ?? player.audioOnly;
    if (player.loaded) { await player.request(["set_property", "pause", true]); player.state.paused = true; }
    await player.setAudioOnly(audioOnly);
    const kind = source.site ? stream.mediaType : "video";
    const entry = { ...source, start: undefined, name: stream.title, kind };
    links.delete(source.id);
    links.set(source.id, entry);
    if (links.size > 20) {
      const oldestId = links.keys().next().value;
      links.delete(oldestId);
      state.items = state.items.filter(item => item.id !== oldestId);
    }
    state.items = [...state.items.filter(item => item.id !== source.id), { id: source.id, name: stream.title, kind }];
    await saveSettings();
    currentId = source.id;
    endedHandled = false;
    abLoop = null;
    audioLoop = null; noiseLearnedDb = undefined; noiseLearnedProfile = undefined; noiseLearning = false; noiseMeasurement++;
    await player.load(stream.url, state.speed, start, request.autoplay, stream, tapeRate(), effects());
    lastId = source.id;
    // A site that answers only over plain HTTP plays, and the interface shows a short warning.
    state.insecureSource = Boolean(stream.insecure);
    if (!audioOnly && !source.site && player.audioMaster !== false) startVideo(source);
    if (stream.site) await saveSiteMaterials(binding.mediaId, stream.site);
    await readChapters(binding.mediaId, stream.chapters);
    if (stream.description && !primaryRecords(library.snapshot()).some(record => record.kind === "text" && record.value.targetId === binding.mediaId && record.value.role === "description")) await library.put("text", { targetId: binding.mediaId, role: "description", language: "", original: stream.description, edited: null, cues: [] });
    await saveSettings();
  }
  async function openRecent(id, autoplay) {
    const entry = recent.find(item => item.id === id);
    if (!entry) return;
    register(entry);
    await select(id, autoplay);
  }
  function rememberPosition() {
    if (currentId && player.loaded && !player.state.loading) {
      const completed = player.state.duration > 0 && player.state.time >= player.state.duration;
      positions[sourceBindings[currentId] ?? currentId] = completed ? 0 : player.state.time;
      const binding = library.binding(currentId);
      if (binding) rememberedProgress = { binding, position: player.state.time, duration: player.state.duration, completed };
    }
  }
  async function readChapters(mediaId, supplied) {
    if (primaryRecords(library.snapshot()).some(record => record.kind === "chapter" && record.value.mediaId === mediaId)) return;
    let chapters = supplied;
    if (!chapters) { try { chapters = await player.request(["get_property", "chapter-list"]); } catch { return; } }
    if (!Array.isArray(chapters)) return;
    const valid = chapters.slice(0, 2000).filter(chapter => chapter && typeof chapter === "object").map(chapter => ({ start: chapter.start_time ?? chapter.time, end: chapter.end_time, title: typeof chapter.title === "string" ? chapter.title.slice(0, 4096) : "" })).filter(chapter => Number.isFinite(chapter.start) && chapter.start >= 0).sort((left, right) => left.start - right.start);
    for (let idx = 0; idx < valid.length; idx++) {
      const chapter = valid[idx];
      await library.put("chapter", { mediaId, start: chapter.start, end: Math.max(chapter.start, Number.isFinite(chapter.end) ? chapter.end : valid[idx + 1]?.start ?? player.state.duration ?? chapter.start), title: chapter.title || `Chapter ${idx + 1}` });
    }
  }
  async function bindLibrarySource(source, title, kind = source.mediaType ?? "video") {
    const existing = library.binding(source.id);
    const purged = library.purgedBindingKeys().has(source.id);
    const binding = await library.bindSource({ key: source.id, title, url: source.url, kind, sourceType: source.site ? "site" : "video" });
    if (!existing && !purged && Number.isFinite(positions[source.id])) await library.saveProgress(binding, positions[source.id], 0, false);
    return binding;
  }
  /** Site page facts become library materials once per recording; edited records stay unchanged. */
  async function saveSiteMaterials(mediaId, found) {
    if (!found?.item) return;
    try { for (const record of importSiteMaterials(library.snapshot(), mediaId, found.item, null)) await library.put(record.kind, record.value, record.id); }
    catch (error) { diagnostics.add("error", "site.materials", diagnosticErrorLines(error)[0] ?? "failed"); }
  }
  async function pauseForDataChange() {
    cancelOpening();
    await applySleepEffects(await sleep.command({ type: "stop" }, sleepContext()));
    if (player.loaded) { await player.request(["set_property", "pause", true]); player.state.paused = true; }
    activePlaylist = null;
    if (!await saveSettings()) throw new DataError("storage");
    currentId = null;
    abLoop = null;
    rememberedProgress = null;
    state.paused = true;
    state.time = 0;
    state.duration = 0;
    rememberSleepSample();
  }
  async function applyLibrarySettings() {
    const settings = primaryRecords(library.snapshot()).find(record => record.kind === "settings")?.value;
    if (settings) { state.speed = settings.speed; state.backward = settings.backward; state.forward = settings.forward; player.state.speed = settings.speed; }
  }
  function queueCandidates() {
    const snapshot = library.snapshot(), records = primaryRecords(snapshot), trashed = trashedRecordingIds(snapshot), local = library.localMediaIds();
    const sources = new Set(records.filter(record => {
      if (record.kind !== "source") return false;
      try { return Boolean(linkSource(record.value.url)); } catch { return false; }
    }).map(record => record.id));
    return new Set(records.filter(record => record.kind === "media" && !trashed.has(record.id) && (local.has(record.id) || sources.has(record.value.sourceId ?? ""))).map(record => record.id));
  }
  async function playLibraryMedia(mediaId, position, explicit = false) {
    const record = recordOf(primaryRecords(library.snapshot()), "media", mediaId);
    if (!record) throw new Error("Cannot find this library item. Refresh the library. / Элемент библиотеки не найден. Обновите библиотеку.");
    const access = library.resolve(mediaId);
    const source = record.value.sourceId ? recordOf(primaryRecords(library.snapshot()), "source", record.value.sourceId) : undefined;
    if (access?.path) {
      try {
        const entry = await inspectPath(access.path);
        if (entry.id !== access.key) throw new Error("This file changed. Open it again with Open files. / Файл изменился. Выберите его снова через «Открыть файлы».");
        register(entry);
        return select(entry.id, true, position);
      } catch (error) { if (!source) throw error; }
    }
    if (source) return selectLink(linkSource(source.value.url), true, position, undefined, explicit, mediaId);
    throw new Error("This device cannot access the file. Select the same file with Open files to link it again. / На устройстве нет доступа к файлу. Выберите тот же файл через «Открыть файлы», чтобы связать его с библиотекой.");
  }
  const libraryState = () => ({ sync: { deviceId: library.deviceId(), pending: library.pendingChanges(), ...(library.database ? { disabled: true } : {}) }, library: library.snapshot(), recovery: library.recovery(), mediaId: library.binding(currentId)?.mediaId ?? null, webdav: webdav.state(), playlistId: activePlaylist?.id === manualPlaybackQueueId ? null : activePlaylist?.id ?? null });
  /** Applies a position that a crash left in progress.json, unless the library already has a later one. */
  async function restoreProgressJournal() {
    let journal;
    try { journal = JSON.parse(await files.read("progress.json")); }
    catch (error) { if (error.code !== "ENOENT") console.warn("Cannot read the saved playback position", error.code ?? error.name); return; }
    try {
      const records = library.snapshot().records, savedAt = journal?.savedAt;
      if (!Number.isSafeInteger(savedAt)) return;
      const { progress, history: span } = journal;
      const record = progress && records.find(saved => saved.id === progress.binding?.progressId && saved.kind === "progress");
      if (record && record.updatedAt <= savedAt && (library.database || progress.binding.generation === library.generation())) await library.saveProgress({ mediaId: progress.binding.mediaId, progressId: progress.binding.progressId, generation: library.generation() }, progress.position, progress.duration, progress.completed);
      const previous = span && records.find(saved => saved.id === span.id);
      if (span && typeof span.id === "string" && /^h-/.test(span.id) && records.some(saved => saved.id === span.value?.mediaId && saved.kind === "media") && (!previous || previous.kind === "history" && previous.value.endedAt < span.value.endedAt)) {
        // The tables keep only counts, so the part that they already have must not be added again.
        const from = library.database && Number.isFinite(journal.savedTo) ? Math.max(span.value.from, journal.savedTo) : span.value.from;
        if (from < span.value.to || !library.database) await library.put("history", { ...span.value, from }, span.id);
      }
    } catch (error) { console.warn("Cannot restore the saved playback position", error.code ?? error.name); }
    finally { await files.remove("progress.json").catch(() => {}); }
  }
  /** Saves playback settings and progress. A deferred save, used by the timer, keeps the library file untouched while the recording plays. */
  async function saveSettings(deferred = false) {
    rememberPosition();
    const binding = library.binding(currentId);
    const heard = history.sample(binding && player.loaded && !player.state.loading ? { mediaId: binding.mediaId, position: player.state.time, playing: !player.state.paused, now: Date.now() } : null);
    // An earlier listening span that is not in the library yet must get there before a new one replaces it.
    const earlier = heard && pendingHistory && pendingHistory.id !== heard.id ? pendingHistory : null;
    if (heard) pendingHistory = heard;
    try {
      const value = { speed: state.speed, backward: state.backward, forward: state.forward, audioOnly: player.audioOnly, lastId, repeat, shuffle, preloadNext, queue: activePlaylist ?? (currentId ? null : savedQueue), positions: tables ? {} : positions, tapeRates, sourceBindings, recent, links: [...links.values()] };
      const playback = JSON.stringify(value);
      if (playback !== savedPlayback) {
        if (tables) await tables.playback.write(value, key => library.binding(key)?.mediaId);
        else await files.write("playback.json", playback);
        savedPlayback = playback;
      }
      if (earlier) await library.put("history", earlier.value, earlier.id);
      if (deferred && player.loaded && !player.state.paused && !player.state.loading && Date.now() - librarySavedAt < autosave.libraryInterval) {
        const journal = JSON.stringify({ progress: rememberedProgress, history: pendingHistory });
        if ((rememberedProgress || pendingHistory) && journal !== savedJournal) {
          await files.write("progress.json", JSON.stringify({ version: 1, savedAt: Date.now(), progress: rememberedProgress, history: pendingHistory, ...(tables && pendingHistory?.id === savedSpan.id ? { savedTo: savedSpan.to } : {}) }));
          savedJournal = journal;
        }
      } else {
        if (rememberedProgress) await library.saveProgress(rememberedProgress.binding, rememberedProgress.position, rememberedProgress.duration, rememberedProgress.completed);
        if (pendingHistory) {
          await library.put("history", pendingHistory.value, pendingHistory.id);
          savedSpan = { id: pendingHistory.id, to: pendingHistory.value.to };
          pendingHistory = null;
        }
        librarySavedAt = Date.now();
        if (savedJournal) { await files.remove("progress.json"); savedJournal = ""; }
      }
      await library.put("settings", { speed: state.speed, backward: state.backward, forward: state.forward });
      if (state.error?.code === "storage") state.error = null;
      return true;
    } catch (error) { console.error(error); state.error = { code: "storage" }; return false; }
  }
  let saving = false;
  const interval = setInterval(() => {
    if (saving || closing || !player.loaded) return;
    saving = true;
    void queue(async () => {
      await saveSettings(true);
    }, false).finally(() => { saving = false; });
  }, autosave.interval);
  let advancing = false;
  /** Repeat starts the finished recording again. It is not an action of the person, so the sleep timer keeps its countdown. */
  async function replayCurrent() {
    await saveSettings();
    history.reset();
    await player.request(["seek", 0, "absolute+exact"]);
    player.state.time = 0;
    player.ended = false;
    endedHandled = false;
    await player.request(["set_property", "pause", false]);
    player.state.paused = false;
    rememberSleepSample();
  }
  async function advancePlayback() {
    // Nothing plays while the next recording opens, so the sleep timer waits like it does during a load.
    if (opening && (!player.loaded || player.ended)) return;
    await observeSleepActivity();
    await applySleepEffects(await sleep.tick(sleepContext()));
    try { preloadQueued(); } catch (error) { console.warn("Cannot prepare the next recording", error.code ?? error.name); }
    if (opening || !player.ended || endedHandled || !activePlaylist && repeat === "off") return;
    endedHandled = true;
    if (repeat === "one" || !activePlaylist) { await replayCurrent(); return; }
    const candidates = queueCandidates();
    const idx = queueSequence(activePlaylist.mediaIds.length, activePlaylist.idx, activePlaylist.order, repeat).find(index => candidates.has(activePlaylist.mediaIds[index]));
    if (idx === undefined) { activePlaylist = null; return; }
    if (idx === activePlaylist.idx) { await replayCurrent(); return; }
    await saveSettings();
    const previous = activePlaylist, next = { ...activePlaylist, idx };
    activePlaylist = next;
    try {
      await playLibraryMedia(next.mediaIds[idx], 0);
      if (opening) Object.assign(opening, { automatic: true, restoreQueue() { if (activePlaylist === next) activePlaylist = previous; } });
    } catch (error) { console.error(error); state.error = { code: "play" }; }
  }
  const queueInterval = setInterval(() => {
    if (closing || advancing) return;
    advancing = true;
    // The next tick does not wait for a link to open, only for this action.
    void queue(() => advancePlayback().finally(() => { advancing = false; }), false).catch(console.error);
  }, 250);
  /** Removes deleted recordings from the lists of this session. @param {Set<string>} keys @param {Set<string>} mediaIds */
  function forgetRecordings(keys, mediaIds) {
    for (const key of keys) {
      paths.delete(key); links.delete(key);
      delete positions[key]; delete tapeRates[key]; delete sourceBindings[key];
    }
    recent = recent.filter(entry => !keys.has(entry.id));
    state.items = state.items.filter(item => !keys.has(item.id));
    if (activePlaylist) activePlaylist = removeQueued(activePlaylist, mediaIds);
  }
  /** Deletes the cache, the downloads and the files taken from the library folder. Files of the person are not touched. @param {{ urls: string[], copies: string[] }} files */
  async function removeOwnedFiles({ urls, copies }) {
    await streamCache?.remove(urls.flatMap(url => { const source = linkSource(url); return "videoId" in source ? [source.videoId] : []; }));
    const root = join(await realpath(profile), "media");
    for (const path of copies) if (dirname(dirname(path)) === root) await rm(dirname(path), { recursive: true, force: true });
    await removeDownloads?.(urls);
  }
  /**
   * Joins changes of other devices. Null means that a recording plays or opens now, so the changes must wait.
   * @template {{ changed: boolean }} Result
   * @param {(tables: import("./library-tables.js").OpenTables, openId?: string) => Result | Promise<Result>} action
   * @returns {Promise<Result | null>}
   */
  async function joinDevices(action) {
    if (closing || opening || player.state.loading || currentId && !player.state.paused) return null;
    if (!await saveSettings()) throw new DataError("storage");
    const openId = library.binding(currentId)?.mediaId, mediaIds = () => new Set(library.snapshot().records.flatMap(record => record.kind === "media" ? [record.id] : [])), before = mediaIds();
    const known = [...recent.map(entry => entry.id), ...links.keys()].filter(key => library.binding(key)), savedEffects = canonical(effects());
    const result = await library.exchangeTables(saved => action(saved, openId));
    if (!result.changed) return result;
    const present = mediaIds();
    forgetRecordings(new Set(known.filter(key => !library.binding(key))), new Set([...before].filter(id => !present.has(id))));
    rememberedProgress = null;
    // The open recording moves to the later position of another device. Without this step the old position would replace it at the next save.
    const binding = library.binding(currentId), progress = binding && library.snapshot().records.find(record => record.id === binding.progressId && record.kind === "progress")?.value;
    const time = progress && (progress.completed && progress.duration > 0 ? progress.duration : progress.position);
    if (time !== undefined && Math.abs(time - player.state.time) > 1) {
      history.reset();
      if (player.loaded) { await player.request(["seek", time, "absolute+exact"]); if (!player.state.duration || time < player.state.duration) { player.ended = false; endedHandled = false; } }
      player.state.time = time;
      positions[sourceBindings[currentId] ?? currentId] = progress.position;
    }
    const settings = () => canonical([state.speed, state.backward, state.forward]), { Speed, SeekBack, SeekForward } = settingsFile.read().Shared, changedSettings = settings() !== canonical([Speed, SeekBack, SeekForward]), changedEffects = canonical(effects()) !== savedEffects;
    if (changedSettings) await applyLibrarySettings();
    if (player.loaded && changedEffects) await player.setAudioEffects(effects());
    if (player.loaded && (changedEffects || changedSettings)) await player.setAudioRate(state.speed, tapeRate());
    rememberSleepSample();
    return result;
  }
  /** One library request inside the queue. */
  async function runLibraryRequest(request) {
    if (closing) throw new Error("The player is closing. Reopen Shravanam. / Плеер закрывается. Откройте Shravanam снова.");
    if (request.type === "state") return libraryState();
    if (library.database && ["folder-merge", "sync-configure", "sync-preview", "sync-apply"].includes(request.type)) throw noExchange();
    if (library.database && request.type === "sync-apply-idle") return { applied: false };
    if (request.type === "media-bind") { await bindRestoredMedia(library, request); return libraryState(); }
    if (request.type === "acknowledge") { await library.acknowledge(request.changes); return libraryState(); }
    if (request.type === "resolve-conflict") { await library.resolveConflict(request.id, request.index, request.expected); return libraryState(); }
    if (request.type === "folder-merge") {
      if (opening || player.state.loading || currentId && !player.state.paused) throw new DataError("changed");
      if (!await saveSettings()) throw new DataError("storage");
      const local = library.snapshot();
      if (request.expected !== createHash("sha256").update(canonical(local)).digest("hex")) throw new DataError("changed");
      const incoming = (await decodeArchive(request.archive)).payload;
      if (mergeLibraries(local, incoming).conflicts) throw new DataError("changed");
      await library.importLibrary(incoming, false);
      rememberedProgress = null; rememberPosition();
      await applyLibrarySettings();
      return libraryState();
    }
    if (request.type === "maintenance") return maintainLibrary(maintenanceStorage(profile, files, tables?.config ?? null), request.command, async () => {
      if (!await saveSettings()) throw new DataError("storage");
      return library.exportArchive();
    });
    if (request.type === "sync-apply-idle") {
      const preview = webdav.state().preview;
      if (!preview || request.token !== preview.token || preview.autoConflicts || opening || player.state.loading || currentId && !player.state.paused) return { applied: false };
      await webdav.apply(false, true);
      await applyLibrarySettings();
      return { applied: true };
    }
    if (request.type === "export") { if (!await saveSettings()) throw new DataError("storage"); return { archive: await library.exportArchive() }; }
    if (request.type === "preview-import") {
      const archive = await decodeArchive(request.archive);
      importPreview = { ...archive, token: createHash("sha256").update(request.archive).digest("hex") };
      const counts = await library.previewImport(archive.payload);
      return { ...counts, createdAt: archive.createdAt, token: importPreview.token };
    }
    if (request.type === "import" || request.type === "restore-archive") {
      if (!importPreview || request.token !== importPreview.token) throw new DataError("changed");
      await pauseForDataChange();
      if (request.type === "restore-archive") await library.replaceLibrary(importPreview.payload);
      else await library.importLibrary(importPreview.payload, request.preferIncoming === true);
      await applyLibrarySettings();
      importPreview = null;
    } else if (request.type === "restore") {
      await pauseForDataChange();
      await library.restorePrevious(request.expected);
      await applyLibrarySettings();
    } else if (request.type === "sync-configure") await webdav.configure(request);
    else if (request.type === "sync-preview") { if (!await saveSettings()) throw new DataError("storage"); await webdav.inspect(); }
    else if (request.type === "sync-apply") { if (!webdav.state().preview || request.token !== webdav.state().preview?.token) throw new DataError("changed"); await pauseForDataChange(); await webdav.apply(request.preferIncoming === true); await applyLibrarySettings(); }
    else if (request.type === "sync-disconnect") webdav.disconnect();
    else if (request.type === "command" && validLibraryCommand(request.command)) {
      const command = request.command;
      if (command.type === "save") {
        if (!validLibrarySave(library.snapshot(), command)) throw new DataError("changed");
        const existingBookmark = command.kind === "bookmark" && command.id && library.snapshot().records.some(record => record.id === command.id && record.kind === "bookmark");
        await library.put(command.kind, command.value, command.id);
        if (command.kind === "audio-effects" && command.value.mediaId === library.binding(currentId)?.mediaId && player.loaded) { await player.setAudioEffects(effects()); await player.setAudioRate(state.speed, tapeRate()); }
        if (command.kind === "bookmark" && !existingBookmark && command.value.mediaId === library.binding(currentId)?.mediaId) await sleepActivity("bookmark", command.value.time);
        else await sleepActivity("button");
      }
      else if (command.type === "purge-recordings") {
        const ids = new Set(command.targets.map(target => target.mediaId)), copies = library.paths(ids), before = library.snapshot().records;
        const purgedKeys = new Set(await library.purgeRecordings(command.targets, library.binding(currentId)?.mediaId));
        const sources = new Set(before.flatMap(record => record.kind === "media" && ids.has(record.id) && record.value.sourceId ? [record.value.sourceId] : [])), kept = new Set(library.snapshot().records.flatMap(record => record.kind === "media" ? [record.value.sourceId] : []));
        ownedFiles = { copies, urls: before.flatMap(record => record.kind === "source" && sources.has(record.id) && !kept.has(record.id) ? [record.value.url] : []) };
        if (opening && purgedKeys.has(opening.source.id)) cancelOpening();
        if (rememberedProgress && ids.has(rememberedProgress.binding.mediaId)) rememberedProgress = null;
        if (pendingHistory && ids.has(pendingHistory.value.mediaId)) pendingHistory = null;
        if (purgedKeys.has(lastId)) lastId = null;
        forgetRecordings(purgedKeys, ids);
      }
      else if (command.type === "remove-bookmarks") await library.removeBookmarks(command.ids);
      else if (command.type === "queue") {
        const candidates = queueCandidates();
        const mediaIds = command.mediaIds.filter(id => candidates.has(id));
        if (!mediaIds.length) throw new Error(noPlayableQueueEntries);
        if (!activePlaylist && player.ended) endedHandled = true;
        activePlaylist = withQueueOrder(enqueuePlayback(activePlaylist, mediaIds, command.afterCurrent).queue, shuffle);
        await saveSettings();
      } else if (command.type === "queue-edit") {
        activePlaylist = editPlaybackQueue(activePlaylist, command);
        await saveSettings();
      } else if (command.type === "queue-play") {
        const mediaId = queuedRecording(activePlaylist, command.index, command.mediaId);
        if (!queueCandidates().has(mediaId)) throw new Error(noPlayableQueueEntries);
        await playLibraryMedia(mediaId, 0, true);
        const previous = activePlaylist, next = pickQueued(activePlaylist, command.index);
        activePlaylist = next;
        if (opening) opening.restoreQueue = () => { if (activePlaylist === next) activePlaylist = previous; };
      } else {
        const playlist = command.playlistId ? recordOf(primaryRecords(library.snapshot()), "playlist", command.playlistId) : null;
        if (command.playlistId && (!playlist || !playlist.value.mediaIds.includes(command.mediaId))) throw new Error("Choose an item from this playlist. / Выберите элемент этого плейлиста.");
        const trashed = trashedRecordingIds(library.snapshot());
        const mediaIds = playlist?.value.mediaIds.filter(id => !trashed.has(id)) ?? [];
        if (playlist && !mediaIds.includes(command.mediaId)) throw new Error("Restore this recording to play it. / Восстановите запись, чтобы воспроизвести её.");
        activePlaylist = withQueueOrder(playlist ? { id: playlist.id, mediaIds, idx: mediaIds.indexOf(command.mediaId) } : null, shuffle);
        await playLibraryMedia(command.mediaId, command.time, true);
      }
    } else throw new Error("Cannot use this library action. Reload and retry. / Не удалось выполнить действие с библиотекой. Обновите страницу и повторите попытку.");
    return libraryState();
  }
  return {
    snapshot,
    downloadIndex: tables?.downloadIndex,
    setSourceIdRules(rules) { sourceIdRules = rules; },
    typedRecordingUrl: url => typedRecordingUrl(library.snapshot(), url),
    registerDownloaded(path, url, title) {
      return queue(async () => {
        const source = linkSource(url);
        const entry = await inspectPath(path);
        const current = library.binding(source.id);
        const binding = current ?? await bindLibrarySource(source, title || entry.name);
        if (library.binding(entry.id)?.mediaId !== binding.mediaId) await library.bindAlias(entry.id, binding.mediaId, entry.path);
        sourceBindings[entry.id] = source.id;
      });
    },
    /** A downloaded file goes to Trash, so playback does not use it. The open recording keeps its files. @param {string} path @param {string} url */
    releaseDownloaded(path, url) {
      const result = serial.then(async () => {
        const opened = library.binding(currentId)?.mediaId;
        if (opened && library.binding(linkSource(url).id)?.mediaId === opened) throw new Error("Open another recording before moving the file of the current one to Trash. / Чтобы убрать в корзину файл текущей записи, откройте другую.");
        const keys = new Set(await library.unbindPath(path));
        forgetRecordings(keys, new Set());
        if (keys.has(lastId)) lastId = null;
      });
      serial = result.catch(() => {});
      return result;
    },
    trashDays: () => trashDays ?? 0,
    /** Saves the position and settings now, also while a recording plays. */
    saveLibrary() { return queue(async () => { await saveSettings(); }, false); },
    /** @type {typeof joinDevices} */
    joinDevices(action) { const result = serial.then(() => joinDevices(action)); serial = result.catch(() => {}); return result; },
    /** Links a file that came from the library folder with its recording. @param {string} mediaId @param {string} path @returns {Promise<void>} */
    attachCopy(mediaId, path) {
      const result = serial.then(async () => {
        const entry = await inspectPath(path), records = library.snapshot().records, media = records.find(record => record.id === mediaId && record.kind === "media"), source = media && records.find(record => record.id === media.value.sourceId && record.kind === "source");
        await library.bindCopy(entry.id, mediaId, entry.path);
        if (source) sourceBindings[entry.id] = linkSource(source.value.url).id;
      });
      serial = result.catch(() => {});
      return result;
    },
    recordLibraryFailure(request, error) { if (request.type !== "log") for (const detail of diagnosticErrorLines(error)) diagnostics.add("error", `library.${request.type}${request.command?.type ? "." + request.command.type : ""}`, detail); },
    systemMediaOwner(active) { return queue(async () => { await player.setSystemMediaOwner?.(active); }); },
    systemVolume(value) {
      if (!Number.isFinite(value) || value < 0 || value > 100) return Promise.reject(new Error("Use an audio level from 0 to 100. / Укажите громкость от 0 до 100."));
      return queue(async () => { if (!currentId || !player.loaded) return; await player.request(["set_property", "volume", value]); player.state.volume = value; await sleepActivity("volume"); rememberSleepSample(); });
    },
    sleepCommand(command) {
      if (!validSleepCommand(command)) return Promise.reject(new Error("Use valid timer and voice settings, then save again. / Проверьте настройки таймера и голоса, затем сохраните снова."));
      return queue(async () => {
        sleepError = "";
        if (command.type === "voices") { try { voices = await speech.voices(true); } catch (error) { sleepError = error.message; } }
        else { try { await applySleepEffects(await sleep.command(command, sleepContext())); } catch (error) { sleepError = error.message.includes(" / ") ? error.message : "Cannot save timer settings. Check free space and folder access, then retry. / Не удалось сохранить настройки таймера. Проверьте свободное место и доступ к папке, затем повторите попытку."; } }
      });
    },
    libraryRequest(request) {
      if (request.type === "log") { if (request.command === "clear") diagnostics.clear(); return Promise.resolve({entries: diagnostics.read()}); }
      if (request.type === "feeds") return feeds.command(request.command);
      if (request.type === "relink") return relinker(request.command);
      if (request.type === "transcription") return transcription.command(request.command);
      if (request.type === "youtube-comments") {
        const url = youtubeLibraryUrl(library.snapshot(), request.mediaId);
        const extract = dependencies.extractLibraryMetadata ?? extractLibraryMetadata;
        return extract(url, "en", resolverAbort.signal, { comments: true, limit: request.limit }).then(payload => {
          if (closing || youtubeLibraryUrl(library.snapshot(), request.mediaId) !== url) throw new DataError("changed");
          return youtubeCommentPreview(payload, request.limit);
        });
      }
      if (request.type === "command" && request.command?.type === "import-youtube" && validLibraryCommand(request.command)) {
        const { mediaId, language } = request.command;
        const generation = library.generation();
        const url = youtubeLibraryUrl(library.snapshot(), mediaId);
        const extract = dependencies.extractLibraryMetadata ?? extractLibraryMetadata;
        return extract(url, language, resolverAbort.signal).then(normalizeYouTubeMaterials).then(async payload => {
          if (closing) throw new DataError("changed");
          await library.importYouTube(mediaId, payload, language, generation);
          diagnostics.add(payload.acquisition.subtitles === "failed" ? "warning" : "info", "materials.acquire", `Metadata imported; subtitles=${payload.acquisition.subtitles}; cover=${payload.acquisition.cover}`);
          for (const detail of (payload.diagnostics ?? []).slice(0, 4)) diagnostics.add("warning", "materials.subtitles", detail);
          return {...libraryState(), materials: payload.acquisition};
        }).catch(problem => { diagnostics.add("error", "materials.acquire", `${problem.message ?? "Metadata acquisition failed"}${problem.diagnostic ? ": " + problem.diagnostic : ""}`); throw problem; });
      }
      if (request.type === "sync-preview" && !library.database) {
        const prepared = serial.then(async () => { if (!await saveSettings()) throw new DataError("storage"); });
        serial = prepared.catch(() => {});
        return prepared.then(() => webdav.inspect()).then(libraryState);
      }
      let started = null, failure = null;
      const result = serial.then(async () => {
        const before = opening;
        const value = await runLibraryRequest(request);
        if (opening && opening !== before) { started = opening; started.fail = error => { failure = error; }; }
        return value;
      });
      serial = result.catch(() => {});
      return result.then(async value => {
        if (ownedFiles) { const files = ownedFiles; ownedFiles = null; await removeOwnedFiles(files); }
        if (!started) return value;
        await started.done;
        if (failure) throw failure;
        return libraryState();
      });
    },
    openDownloaded(path, url, audioOnly, title) {
      openedExplicitly = true;
      return queue(async () => {
        activePlaylist = null;
        const source = linkSource(url);
        const entry = await inspectPath(path);
        if (typeof title === "string") entry.title = title.slice(0, 300);
        await saveSettings();
        register(entry);
        remember([entry]);
        sourceBindings[entry.id] = source.id;
        const binding = await bindLibrarySource(source, title ?? entry.name);
        await library.bindAlias(entry.id, binding.mediaId, entry.path);
        positions[source.id] ??= positions[entry.id] ?? 0;
        await player.setAudioOnly(audioOnly);
        await select(entry.id);
      });
    },
    restoreLast() { return queue(async () => {
      if (openedExplicitly || currentId) return;
      const purged = library.purgedBindingKeys();
      const id = lastId && !purged.has(lastId) ? lastId : recent.find(entry => !purged.has(entry.id))?.id ?? [...links.keys()].filter(key => !purged.has(key)).at(-1);
      if (!id) return;
      const source = links.get(id), binding = library.binding(id);
      const progress = binding ? library.snapshot().records.find(record => record.id === binding.progressId && record.kind === "progress")?.value : null;
      const position = progress ? progress.completed && progress.duration > 0 ? progress.duration : progress.position : 0;
      // The saved queue belongs to the last recording: restore it whole instead of a one-item session.
      const restoredQueue = id === lastId && savedQueue && (savedQueue.idx < 0 || savedQueue.mediaIds[savedQueue.idx] === binding?.mediaId) ? savedQueue : null;
      savedQueue = null;
      if (restoredQueue) activePlaylist = restoredQueue;
      if (source && binding) {
        const record = library.snapshot().records.find(record => record.id === binding.mediaId && record.kind === "media");
        state.items = [{ id, name: record?.value.title ?? source.name, kind: source.kind }];
        currentId = id;
        Object.assign(player.state, { time: position, duration: progress?.duration ?? 0, paused: true, loading: false });
        lastId = id;
        return;
      }
      const entry = recent.find(entry => entry.id === id);
      if (entry) {
        Object.assign(player.state, { time: position, duration: progress?.duration ?? 0, paused: true, loading: false });
        register(entry);
        await select(id, false, position);
        // A completed recording is restored at its end: do not let the restored queue advance without an explicit Play.
        if (progress?.completed) endedHandled = true;
      }
    }); },
    openPaths(incoming) {
      if (incoming.length) openedExplicitly = true;
      return queue(async () => {
        let firstId;
        /** @type {import("../src/playback.ts").PlaybackError | undefined} */
        let failure;
        const entries = [];
        for (const candidate of incoming) {
          if (typeof candidate !== "string" || candidate.includes("\0")) continue;
          const name = basename(candidate);
          const kind = mediaKind(name);
          if (!kind) { failure ??= { code: "format", name }; continue; }
          try {
            const entry = await inspectPath(candidate);
            const identity = filenameSourceId(entry.name);
            const matches = identity ? recordsOf(primaryRecords(library.snapshot()), "source").filter(record => sourceFileId(record.value.url, sourceIdRules) === identity) : [];
            const source = matches.length === 1 ? matches[0] : null;
            const media = source && primaryRecords(library.snapshot()).filter(record => record.kind === "media" && record.value.sourceId === source.id);
            if (media && media.length === 1) {
              await library.bindAlias(entry.id, media[0].id, entry.path);
              if (identity?.startsWith("yt_")) sourceBindings[entry.id] = youtubeSource(source.value.url).id;
            }
            else if (!matches.length && identity && /^yt_[\w-]{11}$/.test(identity)) {
              const address = youtubeSource("https://www.youtube.com/watch?v=" + identity.slice(3));
              const binding = library.binding(address.id) ?? await bindLibrarySource(address, entry.name);
              await library.bindAlias(entry.id, binding.mediaId, entry.path);
              sourceBindings[entry.id] = address.id;
            } else await library.bindLocal({ key: entry.id, name: entry.name, kind: entry.kind, file: entry.file, path: entry.path });
            register(entry);
            entries.push(entry);
            firstId ??= entry.id;
          } catch (error) { console.error(error); failure ??= { code: "open", name }; }
        }
        if (entries.length) { remember(entries); await saveSettings(); }
        if (firstId) { activePlaylist = null; await select(firstId); }
        if (failure) state.error = failure;
      });
    },
    command(command) {
      if (!validPlaybackCommand(command)) return Promise.resolve(snapshot());
      if (["select", "recent", "open-youtube"].includes(command.type)) openedExplicitly = true;
      return queue(async () => {
        if (!["toggle", "pause", "seek"].includes(command.type)) await sleepActivity("button");
        if (["select", "recent", "open-youtube"].includes(command.type)) activePlaylist = null;
        if (noiseLearning && ["select", "recent", "open-youtube", "seek", "toggle", "pause", "audio-loop", "speed", "tape-rate", "audio-effects"].includes(command.type)) { noiseMeasurement++; noiseLearning = false; audioLoop = null; await player.cancelNoiseMeasurement(); }
        if (command.type === "stream-cache") {
          if (!streamCache) throw new Error("The stream cache is not available. Restart Shravanam. / Кэш потоков недоступен. Перезапустите Shravanam.");
          await streamCache.setLimit(command.value);
        }
        if (command.type === "cache-days") { await tables?.config.save({ Cache: { KeepDays: command.value } }); await streamCache?.setKeepDays(command.value); }
        if (command.type === "clear-cache") await streamCache?.clear();
        if (command.type === "trash-days" && tables) { await tables.config.save({ Trash: { KeepDays: command.value } }); trashDays = command.value; }
        if (command.type === "mpv-path") {
          const selected = command.value.trim();
          if (selected) {
            try {
              if (!isAbsolute(selected) || (process.platform === "win32" && extname(selected).toLowerCase() !== ".exe")) throw new Error("Choose an executable file");
              if (!(await stat(selected)).isFile()) throw new Error("Choose a file, not a folder");
              await access(selected, constants.X_OK);
            } catch (error) { throw Object.assign(error, { code: "player-path", mediaName: selected }); }
          }
          try {
            await settingsFile.save({ Player: { MpvPath: selected } });
          } catch (error) { throw Object.assign(error, { code: "player-settings" }); }
          mpvPath = selected;
          player.executablePath = selected;
          if (["missing-player", "player-path", "player-settings", "player"].includes(state.error?.code ?? "")) state.error = null;
        }
        if (command.type === "open-youtube") {
          const source = linkSource(command.url);
          await selectLink(source, true, "start" in source ? source.start : undefined, command.audioOnly, true);
        }
        if (command.type === "recent") await openRecent(command.id, true);
        if (command.type === "select") await select(command.id, true, undefined, true);
        if ((command.type === "toggle" || command.type === "pause") && (currentId || opening)) {
          const paused = command.type === "pause" ? command.value : !player.state.paused;
          if (opening) {
            opening.autoplay = !paused;
            if (!player.loaded || player.ended) return;
          }
          const resumePosition = !paused && player.state.paused ? await sleep.resumePosition(sleepContext()) : null;
          if (!player.loaded && !paused) await select(currentId, true, resumePosition ?? undefined, true);
          else if (player.loaded) {
            state.error = null;
            if (resumePosition !== null) { history.reset(); await player.request(["seek", resumePosition, "absolute+exact"]); player.state.time = resumePosition; }
            await sleepActivity(paused ? "pause" : "button", player.state.time);
            if (!paused && player.state.duration && player.state.time >= player.state.duration) {
              await player.request(["seek", 0, "absolute+exact"]);
              player.state.time = 0;
              player.ended = false;
              endedHandled = false;
            }
            await player.request(["set_property", "pause", paused]);
            player.state.paused = paused;
            await saveSettings();
          }
        }
        if (command.type === "seek" && opening) {
          if (opening.source.id === currentId) opening.position = command.time;
          // A step back in the finished recording means that the person wants to hear it again, not the next one.
          else if (opening.automatic && player.loaded && command.time < player.state.duration) { opening.restoreQueue(); cancelOpening(); }
        }
        if (command.type === "seek" && player.loaded) {
          await saveSettings();
          history.reset();
          const time = Math.min(command.time, player.state.duration || command.time);
          await sleepActivity(time < player.state.time ? "rewind" : "seek", time, player.state.time);
          await player.request(["seek", time, "absolute+exact"]);
          player.state.time = time;
          if (!player.state.duration || time < player.state.duration) { player.ended = false; endedHandled = false; }
          await saveSettings();
        }
        if (command.type === "seek" && !player.loaded && currentId) {
          const binding = library.binding(currentId), duration = player.state.duration || 0;
          if (binding) {
            const time = duration > 0 ? Math.min(command.time, duration) : command.time;
            await sleepActivity(time < player.state.time ? "rewind" : "seek", time, player.state.time);
            await library.saveProgress(binding, time, duration, false);
            player.state.time = time;
            positions[sourceBindings[currentId] ?? currentId] = time;
            await saveSettings();
          }
        }
        if (command.type === "audio-loop" && command.id === currentId && player.loaded) {
          if (command.end > player.state.duration && player.state.duration) throw new Error("Choose a loop inside the recording. / Выберите фрагмент внутри записи.");
          audioLoop = command.enabled ? { start: command.start, end: command.end } : null;
          abLoop = null;
          await player.setAudioLoop(audioLoop);
          if (audioLoop) { await player.request(["seek", command.start, "absolute+exact"]); await player.request(["set_property", "pause", false]); player.state.paused = false; }
        }
        if (command.type === "audio-noise-learn" && command.id === currentId && player.loaded && !noiseLearning) {
          if (abLoop) { abLoop = null; await player.setAudioLoop(audioLoop); }
          const mediaId = currentId, measurement = ++noiseMeasurement, previousLoop = audioLoop;
          noiseLearning = true; noiseLearnedDb = undefined; noiseLearnedProfile = undefined; audioEffectsError = "";
          void player.measureNoise(command.start, command.end).then(result => { if (currentId !== mediaId || noiseMeasurement !== measurement) return; const level = typeof result === "number" ? result : result?.level; if (Number.isFinite(level)) { noiseLearnedDb = level; noiseLearnedProfile = typeof result === "object" ? result.profile : undefined; } }).catch(error => { if (currentId === mediaId && noiseMeasurement === measurement) audioEffectsError = error.message; }).finally(() => { if (noiseMeasurement === measurement) { noiseLearning = false; audioLoop = previousLoop; rememberSleepSample(); } });
        }
        if (command.type === "audio-effects" && command.id === currentId && player.loaded) { await player.setAudioEffects(command.value); await player.setAudioRate(state.speed, command.value.tapeRate); }
        if (command.type === "speed") {
          state.speed = command.value;
          if (player.loaded && tapeRate() !== tapeCorrection.neutral) await player.setAudioRate(command.value, tapeRate());
          else {
            if (player.loaded) await player.request(["set_property", "speed", command.value]);
            player.state.speed = command.value;
          }
        }
        if (command.type === "tape-rate") {
          if (command.id !== currentId) return;
          if (player.loaded) await player.setAudioRate(state.speed, command.value);
          const mediaId = tables && library.binding(currentId)?.mediaId;
          if (mediaId) await library.put("audio-effects", { mediaId, settings: { ...effects(), tapeRate: command.value } }, library.snapshot().records.find(record => record.kind === "audio-effects" && record.value.mediaId === mediaId)?.id);
          else if (command.value === tapeCorrection.neutral) delete tapeRates[currentId]; else tapeRates[currentId] = command.value;
        }
        if (command.type === "speed" || command.type === "tape-rate") {
          const sleepState = sleep.snapshot();
          if (player.loaded && sleepState.phase === "signal" && !sleepState.settings.notifications?.signal.pattern && (sleepState.settings.notifications?.signal.sound ?? true)) { await player.request(["af", "remove", "@shravanam-sleep"]); await player.request(["af", "add", sleepSignalFilter(sleepState.remainingSeconds, sleepState.settings.signalGain, player.state.speed, 0, sleepState.settings.notifications?.signal.soundId)]); }
          await saveSettings();
        }
        if (command.type === "repeat") { repeat = command.value; await saveSettings(); }
        if (command.type === "shuffle") { shuffle = command.value; activePlaylist = withQueueOrder(activePlaylist, shuffle); await saveSettings(); }
        if (command.type === "preload-next") { preloadNext = command.value; if (!preloadNext) { prepared?.abort.abort(); prepared = null; } await saveSettings(); }
        if (command.type === "ab-loop" && command.id === currentId && player.loaded) {
          if (noiseLearning) { noiseMeasurement++; noiseLearning = false; await player.cancelNoiseMeasurement(); }
          audioLoop = null;
          abLoop = nextAbLoop(abLoop, player.state.time, player.state.duration);
          await player.setAudioLoop(abLoop?.end === undefined ? null : abLoop);
          if (abLoop?.end !== undefined) { history.reset(); await player.request(["seek", abLoop.start, "absolute+exact"]); player.state.time = abLoop.start; }
        }
        if (command.type === "intervals") { state.backward = command.backward; state.forward = command.forward; await saveSettings(); }
        if (command.type === "audio-only") {
          if (opening) opening.audioOnly = command.value;
          if (command.value) {
            cancelVideo();
            await player.setAudioOnly(true);
          } else if (!videoLoading) {
            await player.setAudioOnly(false);
            if (!player.loaded && !opening && state.items.some(item => item.id === currentId && item.kind === "video")) await select(currentId, false, player.state.time);
            else if (player.loaded && links.has(currentId) && player.audioMaster !== false && player.videoTrackId == null && !links.get(currentId).site) startVideo(links.get(currentId));
          }
          await saveSettings();
        }
        rememberSleepSample();
      });
    },
    async close() {
      closing = true;
      await feeds.close();
      await transcription.close();
      resolverAbort.abort();
      cancelVideo();
      clearInterval(interval);
      clearInterval(queueInterval);
      speech.close();
      notificationAudio.close();
      sleep.close();
      await serial;
      await saveSettings();
      await player.close();
      await streamCache?.close();
      tables?.close();
    },
    /** Audio download of a YouTube video through the shared stream cache: bytes that already played are reused. Returns the saved path, or null when the stream has no stable cache key. */
    async cacheAudio(url, destinationFor, signal, onProgress) {
      if (!streamCache) return null;
      const source = youtubeSource(url);
      const stream = await resolveSource(source, true, signal);
      const destination = destinationFor(stream.extension ?? "m4a", stream.title);
      return await streamCache.fill(source.videoId, stream, renewSignal => resolveSource(source, true, renewSignal ?? signal), destination, signal, onProgress) ? destination : null;
    },
    attachFeedDownloads: callback => feeds.attachDownloads(callback),
    /** @param {(urls: string[]) => Promise<unknown>} callback */
    attachOwnedDownloads(callback) { removeDownloads = callback; },
    terminate() { feeds.terminate(); transcription.terminate(); resolverAbort.abort(); cancelVideo(); speech.close(); notificationAudio.close(); player.process?.kill(); },
  };
}
