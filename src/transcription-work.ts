import { get, writable } from "svelte/store";
import { speechModelName } from "./model-catalog";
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
export type TranscriptionDraft = { config: TranscriptionConfig; dirty: boolean; query: string };
export type TranscriptionBanner = { stage: "model" | "audio" | "preparing" | "transcribing" | "saving" | "complete" | "failed"; mediaId: string | null; title?: string; percent: number | null; more: number; error?: string; recordId?: string; retry?: TranscriptionCommand; cancel?: TranscriptionCommand; /** The audio download is paused: the banner says so and offers Continue. */ held?: boolean };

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

/** The one line of the banner: a transcription first, then its audio download, then a model download; more counts the other works. Without work, the last outcome. */
export function transcriptionBanner(state: TranscriptionState | null, outcome: TranscriptionOutcome | null): TranscriptionBanner | null {
  const works: TranscriptionBanner[] = [];
  const job = state?.job;
  if (job && transcriptionRunning(state)) works.push({ stage: job.phase as "preparing" | "transcribing" | "saving", mediaId: job.mediaId, percent: job.phase === "transcribing" ? job.percent : null, more: 0, ...(job.phase === "saving" ? {} : { cancel: { type: "cancel" } }) });
  if (state?.waiting) works.push({ stage: "audio", mediaId: state.waiting.mediaId, percent: state.waiting.percent, more: 0, cancel: { type: "cancel" }, ...(state.waiting.held ? { held: true } : {}) });
  const download = state?.download;
  if (download && modelDownloading(state)) works.push({ stage: "model", mediaId: null, title: download.custom ? download.file : speechModelName(download.file), percent: download.total ? Math.floor(download.received * 100 / download.total) : null, more: 0, ...(download.phase === "verifying" ? {} : { cancel: { type: "cancel-model-download" } }) });
  if (works.length) return { ...works[0]!, more: works.length - 1 };
  if (!outcome) return null;
  return { stage: outcome.kind, mediaId: outcome.mediaId, percent: null, more: 0, ...(outcome.stage === "model" && state?.download ? { title: state.download.custom ? state.download.file : speechModelName(state.download.file) } : {}), ...(outcome.error ? { error: outcome.error } : {}), ...(outcome.recordId ? { recordId: outcome.recordId } : {}), ...(outcome.retry ? { retry: outcome.retry } : {}) };
}

export function createTranscriptionWork(options: { pollMs?: number; hidden?: () => boolean } = {}) {
  const state = writable<TranscriptionState | null>(null);
  const busy = writable(false);
  /** The last failed command, bilingual "English / Russian". */
  const failure = writable("");
  const outcome = writable<TranscriptionOutcome | null>(null);
  const draft = writable<TranscriptionDraft>({ config: { ...transcriptionDefaults }, dirty: false, query: "" });
  /** The number of open popups: they show the failure themselves, and the poller keeps their model list fresh. */
  const popups = writable(0);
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
    state.set(next);
    if (!get(draft).dirty) draft.update(value => ({ ...value, config: { ...next.config } }));
  }
  async function poll() {
    if (!request || polling || options.hidden?.()) return;
    polling = true;
    try { apply(await request({ type: "state" })); }
    catch (error) { failure.set(error instanceof Error ? error.message : "Cannot read transcription state. Reload the application. / Не удалось прочитать состояние распознавания. Обновите приложение."); }
    finally { polling = false; }
  }
  return {
    state, busy, failure, outcome, draft, popups,
    /** Starts the one poller of the application; the request goes to the host of this device. */
    connect(next: TranscriptionRequest, completeHandler?: () => unknown) {
      request = next; onComplete = completeHandler;
      clearInterval(timer);
      timer = setInterval(() => { if (get(popups) > 0 || transcriptionWorking(get(state))) void poll(); }, options.pollMs ?? 1500);
      void poll();
      return () => { clearInterval(timer); timer = undefined; request = null; };
    },
    poll,
    /** A popup opened or closed: an open popup reads the state at once. */
    popup(open: boolean) { popups.update(count => Math.max(0, count + (open ? 1 : -1))); if (open) void poll(); },
    async command(value: TranscriptionCommand) {
      if (!request) throw new Error("Transcription is not available on this device. / Распознавание недоступно на этом устройстве.");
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
  };
}

export type TranscriptionWork = ReturnType<typeof createTranscriptionWork>;
/** The work of this application. Player connects it once where the host supports transcription. */
export const transcriptionWork = createTranscriptionWork({ hidden: () => typeof document !== "undefined" && document.hidden });
