<script lang="ts">
  import { onDestroy } from "svelte";
  import TranscriptionBanner from "./TranscriptionBanner.svelte";
  import TranscriptionForm from "./TranscriptionForm.svelte";
  import { transcriptionDefaults, type TranscriptionCommand, type TranscriptionState } from "./transcription";
  import { createTranscriptionWork, type TranscriptionOutcome } from "./transcription-work";
  import { modelErrors } from "./model-catalog";
  /** Gallery samples of local transcription: the banner and the Recognize speech popup in each state, each with its own work in memory. Nothing runs. */
  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const modelPath = "C:\\Users\\Me\\AppData\\Local\\Shravanam\\models\\ggml-small-q5_1.bin";
  const base: TranscriptionState = { config: { ...transcriptionDefaults }, job: null, download: null, downloaded: [], custom: [], waiting: null, audioFailed: null };
  const stops: (() => void)[] = [];
  function sample(state: Partial<TranscriptionState>, options: { outcome?: TranscriptionOutcome; failure?: string; query?: string; probe?: TranscriptionState["probe"] } = {}) {
    const work = createTranscriptionWork({ pollMs: 3600000, hidden: () => false });
    const current = { ...base, ...state };
    // The sample host answers every command with the same state, so a press in the gallery changes nothing.
    stops.push(work.connect(async (command: TranscriptionCommand) => command.type === "probe-model-url" ? { ...current, probe: options.probe ?? { files: [] } } : current));
    if (options.query) work.draft.update(item => ({ ...item, query: options.query! }));
    if (options.outcome) work.outcome.set(options.outcome);
    if (options.failure) work.failure.set(options.failure);
    return work;
  }
  onDestroy(() => stops.forEach(stop => stop()));
  const job = (phase: "preparing" | "transcribing" | "saving", percent = 0) => ({ job: { id: 1, mediaId: "m-sample", phase, percent, error: "" } });
  const ready = { config: { ...transcriptionDefaults, model: modelPath }, downloaded: ["ggml-small-q5_1.bin"] };
  const banners = [
    { caption: text("Model download", "Скачивание модели"), work: sample({ download: { file: "ggml-small-q5_1.bin", received: 76, total: 190, phase: "downloading", error: "" } }) },
    { caption: text("Audio download", "Скачивание аудио"), work: sample({ waiting: { mediaId: "m-sample", percent: 35 } }) },
    { caption: text("Preparing audio", "Подготовка аудио"), work: sample(job("preparing")) },
    { caption: text("Recognition and one more work", "Распознавание и ещё одна работа"), work: sample({ ...job("transcribing", 63), download: { file: "ggml-base-q5_1.bin", received: 10, total: 57, phase: "downloading", error: "" } }) },
    { caption: text("Saving", "Сохранение"), work: sample(job("saving", 100)) },
    { caption: text("Text ready", "Текст готов"), work: sample({}, { outcome: { stage: "job", kind: "complete", mediaId: "m-sample", recordId: "t-sample" } }) },
    { caption: text("Failure", "Ошибка"), work: sample({}, { outcome: { stage: "audio", kind: "failed", mediaId: "m-sample", error: "The audio of this recording did not download. Check the connection and Downloads, then press Retry. / Аудио этой записи не скачалось. Проверьте соединение и «Загрузки», затем нажмите «Повторить».", retry: { type: "start", mediaId: "m-sample" } } }) },
  ];
  const forms = [
    { caption: text("No model", "Нет модели"), work: sample({}) },
    { caption: text("Search", "Поиск"), work: sample({}, { query: "medium" }) },
    { caption: text("Model download", "Скачивание модели"), work: sample({ download: { file: "ggml-small-q5_1.bin", received: 76, total: 190, phase: "downloading", error: "" } }) },
    { caption: text("Own model by link", "Своя модель по ссылке"), work: sample({}, { query: "https://huggingface.co/user/models/blob/main/ggml-model.bin", probe: { files: [{ file: "ggml-model.bin", url: "https://huggingface.co/user/models/resolve/main/ggml-model.bin", bytes: 152000000, sha256: null }] } }) },
    { caption: text("Ready to start", "Готово к запуску"), work: sample(ready) },
    { caption: text("Recognition", "Распознавание"), work: sample({ ...ready, ...job("transcribing", 41) }) },
    { caption: text("Failure: the reason in the notice", "Ошибка: причина в уведомлении"), failure: true, work: sample({ ...ready, download: { file: "ggml-base-q5_1.bin", received: 20, total: 57, phase: "failed", error: modelErrors.connection } }) },
  ];
</script>

<div class="banners">
  {#each banners as item (item.caption)}<div class="sample"><span class="caption">{item.caption}</span><TranscriptionBanner work={item.work} inline {russian} titleOf={() => text("Chapter 4. The pursuit", "Глава 4. Камса начинает преследование")} onopen={() => {}} onopenrecord={() => {}} /></div>{/each}
</div>
<div class="forms">
  {#each forms as item (item.caption)}<div class="sample"><span class="caption">{item.caption}</span><div class="popup-face"><TranscriptionForm work={item.work} mediaId="m-sample" {russian} noticeShown={"failure" in item} android={false} /></div></div>{/each}
</div>

<style>
  .banners { display: grid; gap: var(--app-space-2); max-width: 640px; }
  .forms { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr)); gap: var(--app-space-3); margin-block-start: var(--app-space-3); }
  .sample { display: grid; gap: var(--app-space-1); align-content: start; }
  .caption { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  /* The face of the popup: the same width and surface as the Rachana mini popup. */
  .popup-face { width: min(100%, 360px); box-sizing: border-box; padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); }
</style>
