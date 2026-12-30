import { defaultAudioEffects, type AudioEffectsSettings } from "./audio-effects";
import { browserEffectsSupported, browserAudioEffects, hasBrowserAudioEffects } from "./browser-audio-effects";
import { exactAbLoop, nextAbLoop, reachedAbEnd, validRepeatMode } from "./playback-modes";
import { initialPlaybackState, mediaKind, playbackAudioRate, tapeCorrection, validPlaybackCommand, type PlaybackState, type PlaybackCommand } from "./playback";
import { browserLibrary, type Binding, type BrowserRecent } from "./data/browser-store";
import type { BrowserMediaFile } from "./browser-files";
import { canonical, DataError } from "./data/model";
import { primaryRecords } from "./library";
import { browserScreenLock, browserSleepSounds, browserSleepVoice, createBrowserSleep, type ScreenLock, type SleepSounds, type SleepVoice } from "./browser-sleep";
import type { SleepActivity, SleepCommand } from "./sleep";
import { directMediaType, directMediaUrl } from "./sites/generic";

const lastLinkKey = "shravanam.playback.last-link";
/** The file name of a link without its extension, for example "Chapter 1" from ".../Chapter%201.mp3?key=1". */
function linkTitle(url: string) {
  const name = new URL(url).pathname.split("/").at(-1)!;
  try { return decodeURIComponent(name).replace(/\.[a-z0-9]+$/i, "") || name; } catch { return name; }
}
const repeatKey = "shravanam.playback.settings.repeat";
function savedRepeat() {
  try { const value = localStorage.getItem(repeatKey); return validRepeatMode(value) ? value : "off"; }
  catch { return "off"; }
}

function defaultSleepParts() { const lock = browserScreenLock(); return lock && { lock, sounds: browserSleepSounds(), voice: browserSleepVoice() }; }

export async function createBrowserPlayer(element: HTMLVideoElement, publish: (state: PlaybackState) => void, libraryOverride?: Awaited<ReturnType<typeof browserLibrary>>, sleepParts: { lock: ScreenLock; sounds: SleepSounds; voice: SleepVoice } | null = defaultSleepParts()) {
  const library = libraryOverride ?? await browserLibrary();
  const state = initialPlaybackState();
  state.audioEffectsSupported = browserEffectsSupported();
  state.audioAuditionReady = false;
  // The browser player has no queue, so it repeats the open recording and has no shuffle.
  state.repeat = savedRepeat();
  state.abLoop = null;
  /** The last position that playback reached; a seek past B must not count as reaching it. */
  let loopTime = 0;
  let noisePreview: { version: number; time: number; paused: boolean; loop: PlaybackState["audioLoop"] } | null = null;
  function finishNoisePreview(restore: boolean) {
    const previous = noisePreview; noisePreview = null; state.noiseLearning = false;
    if (!previous || previous.version !== loadVersion) return;
    state.audioLoop = restore ? previous.loop : null;
    applyAudioRate();
    if (restore) { element.currentTime = previous.time; if (previous.paused) element.pause(); else void play(); }
    else effectGraph?.cancelLearning();
  }
  let effectGraph: Awaited<ReturnType<typeof browserAudioEffects>> | undefined;
  const loopClock = setInterval(() => { if (state.audioLoop && element.currentTime >= state.audioLoop.end) element.currentTime = state.audioLoop.start; followAbLoop(); }, 30);
  function followAbLoop() {
    if (state.abLoop && !element.seeking && reachedAbEnd(state.abLoop, loopTime, element.currentTime)) element.currentTime = state.abLoop.start;
    loopTime = element.currentTime;
  }
  /** Repeats the A-B part or the whole recording at its end. */
  function repeatAtEnd() {
    if (state.audioLoop || noisePreview) return;
    // A page in the background can reach the end between two checks of the loop.
    if (state.abLoop?.end !== undefined && loopTime < state.abLoop.end) element.currentTime = state.abLoop.start;
    else if (state.repeat !== "off") element.currentTime = 0;
    else return;
    void play();
  }
  if ("preservesPitch" in element) { state.tapeRate = tapeCorrection.neutral; state.tapeIndependent = false; }
  const { settings, trashDays, generation: initialGeneration } = await library.playbackDefaults();
  let generation = initialGeneration;
  let merging = false;
  let mergeSources: Map<string,string> | null = null;
  Object.assign(state, settings);
  state.trashDays = trashDays;
  let recent = await library.recentFiles();
  state.recent = recent.map(entry => ({ id: entry.id, libraryMediaId: entry.id, name: entry.file.name, kind: entry.kind, temporary: !entry.handle }));
  const sources = new Map<string, string>();
  const bindings = new Map<string, Binding>();
  const opened = new Map<string, BrowserRecent>();
  /** Recordings of direct links. `noCors`: the site does not let the page process the sound, so the recording plays without effects. */
  const links = new Set<string>(), noCors = new Set<string>();
  let effectsWait = false;
  let lastSave = 0;
  let loadVersion = 0;
  let intakeVersion = 0;
  let resumeTime: number | null = null;
  let disposed = false;
  let autoplayOnLoad = false;
  const emit = () => { if (!disposed) publish({ ...state, items: [...state.items], ...(sleep ? { sleep: sleep.state() } : {}) }); };
  const sleep = sleepParts && createBrowserSleep({ element, mediaId: () => state.loading ? null : state.currentId, play, changed: () => emit(), storage: localStorage, ...sleepParts });
  const sleepFailed = (error: unknown) => console.error("Cannot run the sleep timer", error);
  const sleepActivity = (kind: SleepActivity, time?: number, from?: number) => void sleep?.activity(kind, time, from).catch(sleepFailed);
  const sleepClock = sleep && setInterval(() => {
    if (disposed || merging) return;
    const before = sleep.state();
    void sleep.tick().then(() => { const after = sleep.state(); if (after.phase !== "idle" || before.phase !== after.phase || before.mediaId !== after.mediaId) emit(); }).catch(sleepFailed);
  }, 500);
  const storageError = (error: unknown) => {
    console.error("Library write failed", error);
    const changed = error instanceof DataError && error.code === "changed";
    if (changed) element.pause();
    state.error = { code: changed ? "library-changed" : "storage" };
    emit();
  };

  function persistPosition(beforeMerge = false): Promise<void> {
    if (disposed || merging && !beforeMerge || !state.currentId || resumeTime !== null || state.loading || element.error || !element.readyState) return Promise.resolve();
    const binding = bindings.get(state.currentId);
    if (!binding) return Promise.resolve();
    lastSave = Date.now();
    return library.saveProgress(binding, element.currentTime, Number.isFinite(element.duration) ? element.duration : 0, element.ended);
  }
  function savePosition() { void persistPosition().catch(storageError); }
  function synchronize() {
    state.time = Number.isFinite(element.currentTime) ? element.currentTime : 0;
    state.duration = Number.isFinite(element.duration) ? element.duration : 0;
    state.paused = element.paused;
    if (Date.now() - lastSave >= 5000 && !element.paused) savePosition();
    emit();
  }
  async function play() {
    const version = loadVersion;
    try { await Promise.all([effectGraph?.resume(), element.play()]); }
    catch (error) {
      if (version !== loadVersion || disposed) return;
      console.error("Browser playback failed", error);
      state.loading = false;
      state.error = { code: "play", name: state.items.find(item => item.id === state.currentId)?.name };
      emit();
    }
  }
  async function setPaused(value: boolean) {
    if (value) { if (element.paused) return; element.pause(); sleepActivity("pause", element.currentTime); return; }
    if (!element.paused) return;
    // A broken connection leaves the element without its source, so the link is opened again at the saved place.
    if (element.error && links.has(state.currentId!)) { await select(state.currentId!); return; }
    const position = sleep?.resumePosition() ?? null;
    if (position !== null) element.currentTime = position;
    await play();
    sleepActivity("button", element.currentTime);
  }
  function applyAudioRate() {
    const rate = playbackAudioRate(state.speed, state.tapeRate ?? tapeCorrection.neutral, false);
    if (state.tapeRate !== undefined) element.preservesPitch = rate.preservePitch;
    element.defaultPlaybackRate = rate.speed;
    element.playbackRate = rate.speed;
  }
  async function applyEffects() {
    if (!state.audioEffectsSupported) return;
    effectGraph = await browserAudioEffects(element, state.audioEffects ?? structuredClone(defaultAudioEffects), (level, profile) => { if (!noisePreview || noisePreview.version !== loadVersion) return; finishNoisePreview(true); state.noiseLearnedDb = level; state.noiseLearnedProfile = profile; emit(); });
  }
  /** The last place for a jump. Chromium fails when it jumps exactly to the end of a file from the network. */
  const lastPlace = () => links.has(state.currentId!) ? Math.max(0, element.duration - 0.1) : element.duration;
  function loaded() {
    state.loading = false;
    state.audioAuditionReady = true;
    applyAudioRate();
    if (resumeTime !== null && Number.isFinite(element.duration)) element.currentTime = autoplayOnLoad ? resumeTime < lastPlace() - 0.1 || resumeTime < element.duration && !links.has(state.currentId!) ? resumeTime : 0 : Math.min(resumeTime, lastPlace());
    resumeTime = null;
    if (links.has(state.currentId!)) {
      state.audioEffectsSupported = browserEffectsSupported() && !noCors.has(state.currentId!);
      if (effectsWait && state.audioEffectsSupported) void applyEffects().catch(error => console.error("Cannot apply the effects", error));
    }
    synchronize();
    if (autoplayOnLoad) void play();
  }
  function failed() {
    const linked = state.currentId && links.has(state.currentId) ? state.currentId : null;
    // Many sites give the file but do not let a page process its sound. The second attempt plays it without effects.
    if (linked && state.loading && element.crossOrigin && !hasBrowserAudioEffects(element)) { noCors.add(linked); element.crossOrigin = null; element.src = sources.get(linked)!; element.load(); return; }
    resumeTime = null;
    state.loading = false;
    state.paused = true;
    state.audioAuditionReady = false;
    state.error = { code: linked ? hasBrowserAudioEffects(element) ? "browser-link-effects" : "browser-link-failed" : "play", name: state.items.find(item => item.id === state.currentId)?.name };
    emit();
  }
  function paused() { synchronize(); savePosition(); }
  async function remember(entries: BrowserRecent[]) {
    await library.rememberRecent(entries, generation);
    recent = await library.recentFiles();
    state.recent = recent.map(entry => ({ id: entry.id, libraryMediaId: entry.id, name: entry.file.name, kind: entry.kind, temporary: !entry.handle }));
  }
  async function select(id: string, autoplay = true) {
    const url = sources.get(id);
    const binding = bindings.get(id);
    if (!url || !binding || disposed) return;
    state.error = null;
    finishNoisePreview(false);
    const version = ++loadVersion;
    const intake = intakeVersion;
    await persistPosition();
    if (version !== loadVersion || intake !== intakeVersion || disposed) return;
    state.loading = true;
    state.audioAuditionReady = false;
    autoplayOnLoad = false;
    element.pause();
    element.removeAttribute("src");
    element.load();
    state.currentId = id;
    state.time = 0;
    state.duration = 0;
    state.paused = true;
    resumeTime = 0;
    const [savedPosition, tapeRate, effects] = await Promise.all([library.position(binding, !autoplay), state.tapeRate === undefined ? undefined : library.tapeRate(binding), library.audioEffects(binding)]);
    if (version !== loadVersion || intake !== intakeVersion || disposed) return;
    resumeTime = savedPosition;
    state.time = savedPosition;
    state.tapeRate = effects?.tapeRate ?? tapeRate;
    state.audioEffects = effects ?? { ...structuredClone(defaultAudioEffects), tapeRate: tapeRate ?? 100 };
    state.abLoop = null; state.audioLoop = null; state.noiseLearning = false; state.noiseLearnedDb = undefined; state.noiseLearnedProfile = undefined;
    const linked = links.has(id);
    effectsWait = linked && (!!effects || hasBrowserAudioEffects(element));
    if (!linked) { state.audioEffectsSupported = browserEffectsSupported(); if (effects || hasBrowserAudioEffects(element)) await applyEffects(); }
    try { if (linked) localStorage.setItem(lastLinkKey, id); else localStorage.removeItem(lastLinkKey); } catch (error) { console.warn("Cannot remember the last link", error); }
    const entry = opened.get(id);
    if (entry) await remember([entry]);
    if (version !== loadVersion || intake !== intakeVersion || disposed) return;
    autoplayOnLoad = autoplay;
    element.crossOrigin = linked && !noCors.has(id) ? "anonymous" : null;
    element.src = url;
    element.load();
    emit();
  }
  const events = { timeupdate: synchronize, durationchange: synchronize, play: synchronize, pause: paused, ended: () => { paused(); repeatAtEnd(); }, ratechange: synchronize, seeked: paused, seeking: () => { loopTime = element.currentTime; effectGraph?.reset(); }, loadedmetadata: loaded, error: failed };
  for (const [name, handler] of Object.entries(events)) element.addEventListener(name, handler);
  window.addEventListener("pagehide", savePosition);
  const visibilityChanged = () => { if (document.hidden) savePosition(); };
  document.addEventListener("visibilitychange", visibilityChanged);
  emit();

  async function addFiles(files: BrowserMediaFile[], autoplay = true, version = ++intakeVersion) {
    if (merging) throw new DataError("changed");
    let firstId: string | undefined;
    let invalidName: string | undefined;
    const entries: BrowserRecent[] = [];
    for (const { file, handle } of files) {
      const kind = mediaKind(file.name);
      if (!kind) { invalidName ??= file.name; continue; }
      const binding = await library.openMedia({ name: file.name, size: file.size, lastModified: file.lastModified }, kind, generation);
      if (disposed || version !== intakeVersion) return;
      if (binding.generation !== generation) throw new DataError("changed");
      const id = binding.mediaId;
      bindings.set(id, binding);
      const entry = { id, file: { name: file.name, size: file.size, lastModified: file.lastModified }, kind, ...(handle ? { handle } : {}) };
      opened.set(id, entry);
      entries.push(entry);
      if (!sources.has(id)) {
        sources.set(id, URL.createObjectURL(file));
        state.items.push({ id, libraryMediaId: binding.mediaId, name: file.name, kind });
      }
      firstId ??= id;
    }
    if (disposed || version !== intakeVersion) return;
    if (entries.length) await remember(entries);
    if (disposed || version !== intakeVersion) return;
    if (firstId) await select(firstId, autoplay);
    if (invalidName) state.error = { code: "format", name: invalidName };
    emit();
  }
  /** A page can play only an address that is the media file itself. Pages of sites and YouTube need the application. */
  async function openLink(input: string, autoplay = true) {
    if (merging) throw new DataError("changed");
    const url = directMediaUrl(input), version = ++intakeVersion;
    if (!url) { state.error = { code: "browser-link" }; emit(); return; }
    const title = linkTitle(url), kind = directMediaType(url), binding = await library.openLink(url, title, kind, generation), id = binding.mediaId;
    if (disposed || version !== intakeVersion) return;
    bindings.set(id, binding); links.add(id);
    if (!sources.has(id)) state.items.push({ id, libraryMediaId: id, name: title, kind });
    sources.set(id, url);
    await select(id, autoplay);
  }
  async function restoreLast() {
    if (state.currentId || intakeVersion) return;
    let last: string | null = null;
    try { last = localStorage.getItem(lastLinkKey); } catch { /* Without storage only the files are remembered. */ }
    if (last) {
      const records = (await library.snapshot()).records, media = records.find(record => record.kind === "media" && record.id === last), source = media?.kind === "media" && records.find(record => record.kind === "source" && record.id === media.value.sourceId);
      if (state.currentId || intakeVersion) return;
      if (source && source.kind === "source") { await openLink(source.value.url, false); return; }
    }
    if (recent.length) await openRecent(recent[0].id, true);
  }
  async function openRecent(id: string, automatic = false) {
    const entry = recent.find(item => item.id === id);
    if (!entry || disposed) return;
    const version = ++intakeVersion;
    if (sources.has(id)) { await select(id, !automatic); return; }
    try {
      const handle = entry.handle;
      // Request permission directly from the click, before any storage reads.
      const permission = handle ? await (automatic ? handle.queryPermission({ mode: "read" }) : handle.requestPermission({ mode: "read" })) : "denied";
      if (disposed || version !== intakeVersion) return;
      if (!handle || permission !== "granted") { state.error = { code: "recent-access", name: entry.file.name }; emit(); return; }
      const file = await handle.getFile();
      if (disposed || version !== intakeVersion) return;
      if (file.name !== entry.file.name || file.size !== entry.file.size || file.lastModified !== entry.file.lastModified) {
        state.error = { code: "changed-file", name: entry.file.name }; emit(); return;
      }
      await addFiles([{ file, handle }], !automatic, version);
    } catch (error) {
      if (disposed || version !== intakeVersion) return;
      if (error instanceof DataError) throw error;
      console.error("Cannot reopen browser file", error);
      state.error = { code: "recent-access", name: entry.file.name }; emit();
    }
  }
  async function refreshRecent() {
    recent = await library.recentFiles();
    state.recent = recent.map(entry => ({ id: entry.id, libraryMediaId: entry.id, name: entry.file.name, kind: entry.kind, temporary: !entry.handle }));
    emit();
  }
  /** Moves the paused open recording to the later position of another device, and takes its changed sound settings. */
  async function followLibrary() {
    const binding = state.currentId ? bindings.get(state.currentId) : undefined;
    if (!binding) return;
    const [position, tapeRate, effects] = await Promise.all([library.position(binding, true), state.tapeRate === undefined ? undefined : library.tapeRate(binding), library.audioEffects(binding)]);
    if (disposed || bindings.get(state.currentId!) !== binding) return;
    if (Math.abs(position - state.time) > 1) { element.currentTime = position; state.time = position; }
    const next = effects ?? { ...structuredClone(defaultAudioEffects), tapeRate: tapeRate ?? 100 };
    if (canonical(next) === canonical(state.audioEffects)) return;
    state.audioEffects = next; state.tapeRate = effects?.tapeRate ?? tapeRate;
    applyAudioRate();
    if (effects || hasBrowserAudioEffects(element)) await applyEffects();
  }
  return {
    addFiles,
    refreshRecent,
    /** Changes of other devices. They wait (null) while a recording plays or loads, and never start playback. */
    async joinDevices<Result extends { changed: boolean }>(action: (openId?: string) => Promise<Result>): Promise<Result | null> {
      if (disposed || merging || state.loading || !element.paused) return null;
      await this.beforeFolderMerge();
      try { return await action(state.currentId ?? undefined); }
      finally { await this.afterFolderMerge(); await followLibrary(); emit(); }
    },
    forgetRecordings(ids: ReadonlySet<string>) {
      recent = recent.filter(entry => !ids.has(entry.id));
      state.items = state.items.filter(item => !ids.has(item.id));
      state.recent = state.recent.filter(item => !ids.has(item.id));
      for (const id of ids) {
        const url = sources.get(id);
        if (url) URL.revokeObjectURL(url);
        sources.delete(id); bindings.delete(id); opened.delete(id); links.delete(id);
      }
      sleep?.forget(ids);
      emit();
    },
    async beforeFolderMerge() {
      if (disposed || merging || !element.paused || state.loading) throw new DataError("changed");
      merging = true; autoplayOnLoad = false;
      const version = ++loadVersion, intake = ++intakeVersion;
      try {
        await persistPosition(true);
        const records = primaryRecords(await library.snapshot());
        if (disposed || version !== loadVersion || intake !== intakeVersion || !element.paused || state.loading) throw new DataError("changed");
        mergeSources = new Map();
        for (const id of bindings.keys()) { const media = records.find(record=>record.id===id && record.kind==="media"); if (media?.kind==="media") mergeSources.set(id,canonical({file:media.value.file,mediaType:media.value.mediaType,sourceId:media.value.sourceId})); }
      } catch (error) { merging = false; mergeSources = null; throw error; }
    },
    async afterFolderMerge() {
      if (!merging || !mergeSources || disposed) return;
      try {
        const next = await library.playbackDefaults();
        const refreshed = new Map<string,Binding>();
        for (const [id,binding] of bindings) { const expected = mergeSources.get(id); if (!expected) continue; const current = await library.rebindPlayback(binding,expected); if (current && current.generation===next.generation) refreshed.set(id,current); }
        if ((await library.playbackDefaults()).generation !== next.generation || disposed) throw new DataError("changed");
        generation = next.generation;
        for (const [id,url] of sources) if (!refreshed.has(id)) { URL.revokeObjectURL(url); sources.delete(id); opened.delete(id); }
        bindings.clear(); for (const [id,binding] of refreshed) bindings.set(id,binding);
        state.items = state.items.filter(item=>refreshed.has(item.id));
        if (state.currentId && !refreshed.has(state.currentId)) { element.pause(); element.removeAttribute("src"); element.load(); state.currentId=null; state.time=0; state.duration=0; state.audioLoop=null; state.abLoop=null; state.loading=false; state.audioAuditionReady=false; resumeTime=null; }
        Object.assign(state,next.settings); applyAudioRate();
        recent = await library.recentFiles(); state.recent=recent.map(entry=>({id:entry.id,libraryMediaId:entry.id,name:entry.file.name,kind:entry.kind,temporary:!entry.handle}));
        state.paused=true; state.error=null;
        emit();
      } catch (error) { element.pause(); state.error={code:"library-changed"}; emit(); throw error; }
      finally { merging=false; mergeSources=null; }
    },
    restoreLast,
    async sleepCommand(command: SleepCommand) { await sleep?.command(command); },
    async command(command: PlaybackCommand) {
      if (merging) throw new DataError("changed");
      if (!validPlaybackCommand(command)) return;
      if (noisePreview && ["recent", "select", "toggle", "pause", "seek", "audio-loop", "audio-noise-learn", "ab-loop", "ab-loop-set", "speed", "tape-rate", "audio-effects"].includes(command.type)) finishNoisePreview(false);
      if (command.type === "open-youtube") { state.error = null; await openLink(command.url); }
      if (command.type === "recent") await openRecent(command.id);
      if (command.type === "select") { intakeVersion++; await select(command.id); }
      if (command.type === "toggle" && state.currentId) {
        state.error = null;
        await setPaused(!element.paused);
      }
      if (command.type === "pause" && state.currentId) await setPaused(command.value);
      if (command.type === "seek" && state.currentId) {
        if (state.loading && resumeTime !== null) resumeTime = command.time;
        else if (!state.loading) {
          const from = element.currentTime;
          element.currentTime = Math.min(command.time, lastPlace());
          state.time = element.currentTime;
          if (Math.abs(state.time - from) > 0.25) sleepActivity(state.time < from ? "rewind" : "seek", state.time, from);
        }
      }
      if (command.type === "audio-effects" && command.id === state.currentId && !state.loading) {
        const binding = bindings.get(command.id);
        if (!binding) return;
        await library.saveAudioEffects(binding, command.value);
        state.audioEffects = command.value; state.tapeRate = command.value.tapeRate; applyAudioRate(); await applyEffects();
      }
      if ((command.type === "audio-loop" || command.type === "audio-noise-learn") && command.id === state.currentId && state.audioEffectsSupported && !state.loading) {
        if (command.end > state.duration) return;
        if (command.type === "audio-noise-learn") noisePreview = { version: loadVersion, time: element.currentTime, paused: element.paused, loop: state.audioLoop };
        state.abLoop = null;
        state.audioLoop = command.type === "audio-loop" && !command.enabled ? null : { start: command.start, end: command.end };
        if (state.audioLoop) {
          const loop = state.audioLoop, preview = noisePreview, version = loadVersion;
          await applyEffects();
          if (disposed || loadVersion !== version || state.audioLoop !== loop || command.type === "audio-noise-learn" && noisePreview !== preview) return;
          element.currentTime = command.start;
          if (command.type === "audio-noise-learn") { element.playbackRate = 1; state.noiseLearning = true; state.noiseLearnedDb = undefined; state.noiseLearnedProfile = undefined; effectGraph?.learn(command.end - command.start); }
          await play();
        }
      }
      if (command.type === "speed") { state.speed = command.value; applyAudioRate(); if (state.audioEffects?.noise.profile) await applyEffects(); }
      if (command.type === "tape-rate" && state.tapeRate !== undefined && command.id === state.currentId && !state.loading) {
        const binding = bindings.get(command.id);
        const version = loadVersion;
        if (!binding) return;
        await library.saveTapeRate(binding, command.value);
        if (disposed || version !== loadVersion) return;
        state.tapeRate = command.value;
        applyAudioRate();
        if (state.audioEffects?.noise.profile) await applyEffects();
      }
      if (command.type === "repeat") {
        state.repeat = command.value;
        try { localStorage.setItem(repeatKey, command.value); } catch (error) { console.warn("Cannot save the repeat mode", error); }
      }
      if (command.type === "ab-loop" && command.id === state.currentId && !state.loading) {
        state.audioLoop = null;
        state.abLoop = nextAbLoop(state.abLoop ?? null, element.currentTime, state.duration);
        if (state.abLoop?.end !== undefined) element.currentTime = state.abLoop.start;
      }
      if (command.type === "ab-loop-set" && command.id === state.currentId && !state.loading) {
        const loop = exactAbLoop(command.start, command.end, state.duration);
        if (loop) { state.audioLoop = null; state.abLoop = loop; element.currentTime = loop.start; }
      }
      if (command.type === "trash-days") { await library.saveConfig({ Trash: { KeepDays: command.value } }); state.trashDays = command.value; }
      if (command.type === "intervals") { state.backward = command.backward; state.forward = command.forward; }
      if (command.type === "speed" || command.type === "intervals") {
        await library.saveSettings({ speed: state.speed, backward: state.backward, forward: state.forward }, generation);
      }
      emit();
    },
    flush: persistPosition,
    dispose() {
      if (disposed) return Promise.resolve();
      const saved = persistPosition();
      disposed = true;
      finishNoisePreview(false);
      clearInterval(loopClock);
      if (sleepClock) clearInterval(sleepClock);
      sleep?.dispose();
      void effectGraph?.suspend();
      loadVersion++;
      for (const [name, handler] of Object.entries(events)) element.removeEventListener(name, handler);
      window.removeEventListener("pagehide", savePosition);
      document.removeEventListener("visibilitychange", visibilityChanged);
      element.pause();
      element.removeAttribute("src");
      element.load();
      for (const url of sources.values()) URL.revokeObjectURL(url);
      return saved;
    },
  };
}
