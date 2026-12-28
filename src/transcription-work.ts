import { get, writable } from "svelte/store";
import { speechModelName } from "./model-catalog";
import { addSpeedRun, readSpeedTotals, speedModel, transcriptionSpeedKey, type SpeedRun, type SpeedTotals } from "./transcription-speed";
import { transcriptionDefaults, type TranscriptionCommand, type TranscriptionConfig, type TranscriptionState } from "./transcription";

/**
 * Local transcription is work of the application, not of its popup (owner request of 2026-12-28): one state for all Transcribe popups, one poller,
 * and the progress banner. A closed popup, another page or another recording do not stop it; after a reload the first state request shows the work again.
 * The host owns the work itself: Bun on the computer, the native service on Android. On Android, a state request also saves a finished transcript and
 * starts a transcription that waited for its audio, so the poller runs while any work is active, not only while a popup is open.
 */
export type TranscriptionRequest = (command: TranscriptionCommand) => Promise<TranscriptionState>;
/** A finished work that this page saw running: the banner shows it until the person opens it, retries or closes it. */
export type TranscriptionOutcome = { stage: "model" | "audio" | "job"; kind: "complete" | "failed"; mediaId: string | null; recordId?: string; error?: string; retry?: TranscriptionCommand };
/** The choices of the popup: they stay when the popup closes or another popup opens. dirty: the config differs from the host. */
/** What the interface knows about a recording: the queue list shows the title, the speed needs the duration in seconds. */
export type TranscriptionRecording = { title?: string; duration?: number };
export type TranscriptionDraft = { config: TranscriptionConfig; dirty: boolean; query: string };
export type TranscriptionBanner = { stage: "model" | "audio" | "preparing" | "transcribing" | "saving" | "complete" | "failed"; mediaId: string | null; title?: string; percent: number | null; more: number; error?: string; recordId?: string; retry?: TranscriptionCommand; cancel?: TranscriptionCommand; /** Recordings that wait for their turn after this work. */ queued?: number; /** The audio download is paused: the banner says so and offers Continue. */ held?: boolean };

const runningPhases = ["preparing", "transcribing", "saving"];
const modelPhases = ["downloading", "verifying", "retrying"];
/** Bilingual texts "English / Russian" of a failed audio download before transcription. */
export const audioFailureTexts = {
  failed: "The audio of this recording did not download. Check the connection and Downloads, then press Retry. / Аудио этой записи не скачалось. Проверьте соединение и «Загрузки», затем нажмите «Повторить».",
  cancelled: "The audio download of this recording was cancelled. Press Retry to download it and transcribe. / Скачивание аудио этой записи отменено. Нажмите «Повторить», чтобы скачать и распознать.",
} as const;

export const transcriptionRunning = (state: TranscriptionState | null) => !!state?.job && runningPhases.includes(state.job.phase);
export const modelDownloading = (state: TranscriptionState | null) => !!state?.download && modelPhases.includes(state.download.phase);
/** Work that goes on without the popup: a model download, an audio download before transcription, or a transcription. */
export const transcriptionWorking = (state: TranscriptionState | null) => !!state?.waiting || transcriptionRunning(state) || modelDownloading(state);
/** The recording that is in work now: its transcription runs or its audio downloads. */
export const transcriptionActiveMedia = (state: TranscriptionState | null) => transcriptionRunning(state) ? state!.job!.mediaId : state?.waiting?.mediaId ?? null;
/**
 * The transcription queue (owner request of 2026-12-28): the host does one transcription at a time, so a start during another work puts the recording
 * at the end of this list, and the next one starts when the work ends, fails or is cancelled. The list is local to the device and stays after a reload.
 */
export const transcriptionQueueKey = "shravanam.transcription-queue";
export function readTranscriptionQueue(source: string | null): string[] {
  try { const value: unknown = JSON.parse(source ?? "[]"); return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(item)))].slice(0, 200) : []; }
  catch { return []; }
}

/** The one line of the banner: a transcription first, then its audio download, then a model download; more counts the other works. Without work, the last outcome. */
export function transcriptionBanner(state: TranscriptionState | null, outcome: TranscriptionOutcome | null, queued = 0): TranscriptionBanner | null {
  const works: TranscriptionBanner[] = [];
  const job = state?.job;
  if (job && transcriptionRunning(state)) works.push({ stage: job.phase as "preparing" | "transcribing" | "saving", mediaId: job.mediaId, percent: job.phase === "transcribing" ? job.percent : null, more: 0, ...(job.phase === "saving" ? {} : { cancel: { type: "cancel" } }) });
  if (state?.waiting) works.push({ stage: "audio", mediaId: state.waiting.mediaId, percent: state.waiting.percent, more: 0, cancel: { type: "cancel" }, ...(state.waiting.held ? { held: true } : {}) });
  const download = state?.download;
  if (download && modelDownloading(state)) works.push({ stage: "model", mediaId: null, title: download.custom ? download.file : speechModelName(download.file), percent: download.total ? Math.floor(download.received * 100 / download.total) : null, more: 0, ...(download.phase === "verifying" ? {} : { cancel: { type: "cancel-model-download" } }) });
  if (works.length) return { ...works[0]!, more: works.length - 1, ...(queued ? { queued } : {}) };
  if (!outcome) return null;
  return { stage: outcome.kind, mediaId: outcome.mediaId, percent: null, more: 0, ...(outcome.stage === "model" && state?.download ? { title: state.download.custom ? state.download.file : speechModelName(state.download.file) } : {}), ...(outcome.error ? { error: outcome.error } : {}), ...(outcome.recordId ? { recordId: outcome.recordId } : {}), ...(outcome.retry ? { retry: outcome.retry } : {}) };
}

export function createTranscriptionWork(options: { pollMs?: number; hidden?: () => boolean; storage?: Pick<Storage, "getItem" | "setItem">; now?: () => number } = {}) {
  const state = writable<TranscriptionState | null>(null);
  const busy = writable(false);
  /** The last failed command, bilingual "English / Russian". */
  const failure = writable("");
  const outcome = writable<TranscriptionOutcome | null>(null);
  const draft = writable<TranscriptionDraft>({ config: { ...transcriptionDefaults }, dirty: false, query: "" });
  /** The number of open popups: they show the failure themselves, and the poller keeps their model list fresh. */
  const popups = writable(0);
  /** Recordings that wait for their turn, in start order. */
  const queue = writable<string[]>(readTranscriptionQueue(options.storage?.getItem(transcriptionQueueKey) ?? null));
  let advancing = false;
  function setQueue(next: string[]) { queue.set(next); try { options.storage?.setItem(transcriptionQueueKey, JSON.stringify(next)); } catch { /* The list stays in memory when the storage is full or closed. */ } }
  /** Starts the first recording of the queue when no transcription, audio download or model download is in work. A failed start shows in the banner with Retry, and the next recording gets its turn. */
  async function advance() {
    const mediaId = get(queue)[0];
    if (!request || advancing || get(busy) || !mediaId || transcriptionWorking(get(state))) return;
    advancing = true;
    setQueue(get(queue).slice(1));
    try { apply(await request({ type: "start", mediaId })); }
    catch (error) { outcome.set({ stage: "job", kind: "failed", mediaId, error: error instanceof Error ? error.message : "Cannot start transcription. Check the model, then press Retry. / Не удалось запустить распознавание. Проверьте модель, затем нажмите «Повторить».", retry: { type: "start", mediaId } }); }
    finally { advancing = false; }
  }
  /** The measured speed: the run of the job in work and the sums of earlier runs for each model (transcription-speed.ts). */
  const speed = writable<{ run: SpeedRun | null; totals: SpeedTotals }>({ run: null, totals: readSpeedTotals(options.storage?.getItem(transcriptionSpeedKey) ?? null) });
  let describe: ((mediaId: string) => TranscriptionRecording) | undefined, firstSeen: { jobId: number; percent: number } | null = null, measuredAt = 0;
  /**
   * A run starts at the first change of the percent, because only then the time of that percent is known, and each later change moves its end.
   * A hidden page does not poll, so after a pause of more than 10 seconds the time of a change is unknown: the run ends there and a new one starts.
   */
  function measure(next: TranscriptionState) {
    const job = next.job?.phase === "transcribing" ? next.job : null, current = get(speed), time = (options.now ?? Date.now)(), late = measuredAt > 0 && time - measuredAt > 10000;
    measuredAt = time;
    let run = current.run, totals = current.totals;
    if (run && !late && next.job?.id === run.jobId && ["saving", "complete"].includes(next.job.phase)) run = { ...run, percent: 100, at: time };
    if (run && (late || run.jobId !== job?.id)) {
      totals = addSpeedRun(totals, run); run = null; firstSeen = null;
      if (totals !== current.totals) try { options.storage?.setItem(transcriptionSpeedKey, JSON.stringify(totals)); } catch { /* The sums stay in memory when the storage is full or closed. */ }
    }
    if (late) firstSeen = null;
    if (job && run) { if (job.percent > run.percent) run = { ...run, percent: job.percent, at: time }; }
    else if (job && firstSeen?.jobId !== job.id) firstSeen = { jobId: job.id, percent: job.percent };
    else if (job && firstSeen && job.percent > firstSeen.percent) {
      const duration = describe?.(job.mediaId).duration;
      firstSeen = { jobId: job.id, percent: job.percent };
      if (duration && duration > 0) run = { jobId: job.id, model: speedModel(next), duration, startPercent: job.percent, startAt: time, percent: job.percent, at: time };
    }
    if (run !== current.run || totals !== current.totals) speed.set({ run, totals });
  }
  let request: TranscriptionRequest | null = null, timer: ReturnType<typeof setInterval> | undefined, polling = false, completed = "";
  let onComplete: (() => unknown) | undefined, lastDownload: TranscriptionCommand | null = null;
  const seenJobs = new Set<number>();
  let seenModel = "", waitedFor: string | null = null;
  function apply(next: TranscriptionState) {
    const job = next.job;
    if (job && runningPhases.includes(job.phase)) seenJobs.add(job.id);
    if (job?.phase === "complete" && job.recordId && completed !== `${job.id}:${job.recordId}`) {
      completed = `${job.id}:${job.recordId}`;
      if (seenJobs.delete(job.id)) outcome.set({ stage: "job", kind: "complete", mediaId: job.mediaId, recordId: job.recordId });
      void Promise.resolve(onComplete?.()).catch(() => failure.set("Transcript saved. Refresh the library to see it. / Расшифровка сохранена. Обновите библиотеку, чтобы увидеть её."));
    }
    if (job && ["failed", "interrupted"].includes(job.phase) && seenJobs.delete(job.id)) outcome.set({ stage: "job", kind: "failed", mediaId: job.mediaId, error: job.error, retry: { type: "start", mediaId: job.mediaId } });
    if (job?.phase === "cancelled") seenJobs.delete(job.id);
    // The audio download before a transcription: its failure shows once, with Retry that downloads it again.
    if (next.waiting) waitedFor = next.waiting.mediaId;
    else if (waitedFor && next.audioFailed && !transcriptionRunning(next)) { outcome.set({ stage: "audio", kind: "failed", mediaId: waitedFor, error: audioFailureTexts[next.audioFailed], retry: { type: "start", mediaId: waitedFor } }); waitedFor = null; }
    else if (!next.waiting) waitedFor = null;
    const download = next.download;
    if (download && modelPhases.includes(download.phase)) seenModel = download.file;
    else if (download && seenModel === download.file) {
      seenModel = "";
      if (download.phase === "failed") outcome.set({ stage: "model", kind: "failed", mediaId: null, error: download.error, ...(lastDownload ? { retry: lastDownload } : {}) });
    }
    measure(next);
    state.set(next);
    if (!get(draft).dirty) draft.update(value => ({ ...value, config: { ...next.config } }));
  }
  async function poll() {
    if (!request || polling || options.hidden?.()) return;
    polling = true;
    try { apply(await request({ type: "state" })); await advance(); }
    catch (error) { failure.set(error instanceof Error ? error.message : "Cannot read transcription state. Reload the application. / Не удалось прочитать состояние распознавания. Обновите приложение."); }
    finally { polling = false; }
  }
  return {
    state, busy, failure, outcome, draft, popups, queue, speed,
    /** Starts the one poller of the application; the request goes to the host of this device. */
    connect(next: TranscriptionRequest, completeHandler?: () => unknown, recording?: (mediaId: string) => TranscriptionRecording) {
      request = next; onComplete = completeHandler; describe = recording;
      clearInterval(timer);
      timer = setInterval(() => { if (get(popups) > 0 || get(queue).length > 0 || transcriptionWorking(get(state))) void poll(); }, options.pollMs ?? 1500);
      void poll();
      return () => { clearInterval(timer); timer = undefined; request = null; };
    },
    poll,
    /** A popup opened or closed: an open popup reads the state at once. */
    popup(open: boolean) { popups.update(count => Math.max(0, count + (open ? 1 : -1))); if (open) void poll(); },
    async command(value: TranscriptionCommand) {
      if (!request) throw new Error("Transcription is not available on this device. / Распознавание недоступно на этом устройстве.");
      // One transcription at a time: a start during another work joins the queue, and a start of the recording in work or in the queue changes nothing.
      if (value.type === "start" && get(state) && (transcriptionRunning(get(state)) || get(state)!.waiting || advancing)) {
        if (transcriptionActiveMedia(get(state)) !== value.mediaId && !get(queue).includes(value.mediaId)) setQueue([...get(queue), value.mediaId]);
        return get(state)!;
      }
      if (value.type === "start" && get(queue).includes(value.mediaId)) setQueue(get(queue).filter(id => id !== value.mediaId));
      busy.set(true); failure.set("");
      if (["download-model", "download-model-url"].includes(value.type)) lastDownload = value;
      if (value.type === "start" || value.type === "download-model" || value.type === "download-model-url") outcome.set(null);
      try {
        const current = get(draft);
        if (value.type === "start" && current.dirty) { await request({ type: "configure", config: current.config }); draft.update(item => ({ ...item, dirty: false })); }
        const next = await request(value);
        if (value.type === "configure") draft.update(item => ({ ...item, dirty: false }));
        apply(next);
        return next;
      } catch (error) { failure.set(error instanceof Error ? error.message : "Cannot start transcription. Check the local model and program paths. / Не удалось запустить распознавание. Проверьте локальные пути к модели и программе."); throw error; }
      finally { busy.set(false); }
    },
    dismiss() { outcome.set(null); },
    /** Takes a recording out of the queue; the work of another recording goes on. */
    unqueue(mediaId: string) { setQueue(get(queue).filter(id => id !== mediaId)); },
    /** Moves a queued recording one place earlier (-1) or later (1). */
    move(mediaId: string, offset: -1 | 1) {
      const list = [...get(queue)], from = list.indexOf(mediaId), to = from + offset;
      if (from < 0 || to < 0 || to >= list.length) return;
      [list[from], list[to]] = [list[to]!, list[from]!];
      setQueue(list);
    },
    /** The title and duration of a recording, when the interface gave them. */
    recording(mediaId: string): TranscriptionRecording { return describe?.(mediaId) ?? {}; },
  };
}

export type TranscriptionWork = ReturnType<typeof createTranscriptionWork>;
/** The work of this application. Player connects it once where the host supports transcription. */
export const transcriptionWork = createTranscriptionWork({ hidden: () => typeof document !== "undefined" && document.hidden, ...(typeof localStorage !== "undefined" ? { storage: localStorage } : {}) });
