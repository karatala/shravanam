<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { registerApplicationWriter } from "./application-writes";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import { iconPaths } from "./icon-paths";
  import { requestLibrary } from "./library-client";
  import { transcriptionDefaults, validTranscriptionConfig, type TranscriptionConfig, type TranscriptionState, type TranscriptionCommand } from "./transcription";
  let { mediaId, active, russian, oncomplete, onopen }: { mediaId: string | null; active: boolean; russian: boolean; oncomplete?: () => unknown; onopen?: (recordId: string) => unknown } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  // Android keeps a private copy of the chosen model and has no executable paths.
  const android = Capacitor.getPlatform() === "android";
  let jobState = $state.raw<TranscriptionState | null>(null);
  let draft = $state<TranscriptionConfig>({ ...transcriptionDefaults });
  let dirty = $state(false);
  let busy = $state(false);
  let failure = $state("");
  let popupOpen = $state(false);
  let polling = false, stopped = false, completed = "";
  onDestroy(registerApplicationWriter(async () => {
    if (busy) throw new Error(text("Wait for the transcription action before continuing.", "Дождитесь завершения действия с распознаванием перед продолжением."));
    if (!dirty) return;
    if (!validTranscriptionConfig(draft)) throw new Error(text("Enter valid transcription settings before continuing.", "Исправьте настройки распознавания перед продолжением."));
    apply(await requestLibrary({ type: "transcription", command: { type: "configure", config: $state.snapshot(draft) } }));
    dirty = false;
  }));
  const running = $derived(jobState?.job && ["preparing", "transcribing", "saving"].includes(jobState.job.phase));
  const phases = $derived({ preparing: text("Preparing audio", "Подготовка аудио"), transcribing: text("Recognizing speech", "Распознавание речи"), saving: text("Saving", "Сохранение"), complete: text("Ready", "Готово"), cancelled: text("Cancelled", "Отменено"), failed: text("Failed", "Ошибка"), interrupted: text("Interrupted", "Прервано") });
  function apply(next: TranscriptionState) {
    jobState = next;
    if (!dirty) draft = { ...next.config };
    if (next.job?.phase === "complete" && next.job.recordId && completed !== `${next.job.id}:${next.job.recordId}`) { completed = `${next.job.id}:${next.job.recordId}`; void Promise.resolve(oncomplete?.()).catch(() => { failure = text("Transcript saved. Refresh the library to see it.", "Расшифровка сохранена. Обновите библиотеку, чтобы увидеть её."); }); }
  }
  async function poll() {
    if (polling || !active || document.hidden || stopped) return;
    polling = true;
    try { const next = await requestLibrary({ type: "transcription", command: { type: "state" } }); if (!stopped) apply(next); }
    catch (error) { if (!stopped) failure = error instanceof Error ? error.message.split(" / ")[russian ? 1 : 0] ?? error.message : text("Cannot read transcription state. Reload the application.", "Не удалось прочитать состояние распознавания. Обновите приложение."); }
    finally { polling = false; }
  }
  async function command(value: TranscriptionCommand) {
    busy = true; failure = "";
    try {
      if (value.type === "start" && dirty) { await requestLibrary({ type: "transcription", command: { type: "configure", config: $state.snapshot(draft) } }); dirty = false; }
      apply(await requestLibrary({ type: "transcription", command: value }));
    } catch (error) { failure = error instanceof Error ? error.message.split(" / ")[russian ? 1 : 0] ?? error.message : text("Cannot start transcription. Check the local model and program paths.", "Не удалось запустить распознавание. Проверьте локальные пути к модели и программе."); }
    finally { busy = false; }
  }
  $effect(() => { if (active) void poll(); else popupOpen = false; });
  onMount(() => { const timer = setInterval(() => { void poll(); }, 1500); return () => { stopped = true; clearInterval(timer); }; });
</script>

<UiMiniPopup bind:open={popupOpen} label={text("Local transcription", "Локальная расшифровка")} width={360} align="end">
  {#snippet trigger(attributes)}<UiButton {...attributes} label={text("Local transcription", "Локальная расшифровка")} path={iconPaths.microphone} variant="icon" active={!!running} />{/snippet}
  <section aria-label={text("Local transcription", "Локальная расшифровка")}>
  <form onsubmit={event => { event.preventDefault(); if (mediaId) void command({ type: "start", mediaId }); }}>
    {#if android}<div class="tools"><span class="model">{jobState?.model ? `${jobState.model.name} · ${Math.round(jobState.model.bytes / 1048576)} MB` : text("No model chosen", "Модель не выбрана")}</span><span class="spacer"></span><UiButton label={text("Choose a whisper.cpp model file", "Выбрать файл модели whisper.cpp")} text={text("Model", "Модель")} path={iconPaths.folderOpen} disabled={!!running || busy} onclick={() => command({ type: "choose-model" })} /></div>
    {:else}<UiTextInput aria-label={text("whisper.cpp model path", "Путь к модели whisper.cpp")} placeholder={text("Model .bin · local path", "Модель .bin · локальный путь")} value={draft.model} disabled={!!running || busy} oninput={event => { draft.model = event.currentTarget.value; dirty = true; }} />{/if}
    <div class="tools"><UiTextInput aria-label={text("Speech language", "Язык речи")} placeholder="auto / ru / en" value={draft.language} maxlength={4} disabled={!!running || busy} oninput={event => { draft.language = event.currentTarget.value; dirty = true; }} /><span class="spacer"></span><UiButton label={text("Start local transcription", "Начать локальное распознавание")} text={text("Transcribe", "Распознать")} path={iconPaths.microphone} type="submit" disabled={!mediaId || !!running || busy || (android ? !jobState?.model : !draft.model) || !validTranscriptionConfig(draft)} />{#if running}<UiButton label={text("Cancel transcription", "Отменить распознавание")} text={text("Cancel", "Отменить")} path={iconPaths.close} disabled={busy || jobState?.job?.phase === "saving"} onclick={() => command({ type: "cancel" })} />{/if}</div>
    {#if !android}<details><summary>{text("Local programs", "Локальные программы")}</summary><div class="paths"><UiTextInput aria-label={text("Path to whisper-cli", "Путь к whisper-cli")} placeholder={text("whisper-cli · empty: PATH", "whisper-cli · пусто: PATH")} value={draft.executable} disabled={!!running || busy} oninput={event => { draft.executable = event.currentTarget.value; dirty = true; }} /><UiTextInput aria-label={text("Path to ffmpeg", "Путь к ffmpeg")} placeholder={text("ffmpeg · empty: PATH", "ffmpeg · пусто: PATH")} value={draft.ffmpeg} disabled={!!running || busy} oninput={event => { draft.ffmpeg = event.currentTarget.value; dirty = true; }} /></div></details>{/if}
  </form>
  <p class="hint">{android ? text("On this device only. Use a local file or downloaded copy. Download a whisper.cpp ggml model (tiny or base) yourself and choose it with Model. Keep Shravanam open while it works.", "Только на этом устройстве. Нужен локальный файл или скачанная копия. Скачайте модель ggml для whisper.cpp (tiny или base) сами и выберите её кнопкой «Модель». Не закрывайте Shravanam во время работы.") : text("On this computer only. Use a local file or downloaded copy. No model download or audio upload.", "На этом компьютере. Нужен локальный файл или скачанная копия. Модель и аудио никуда не отправляются.")}</p>
  {#if jobState?.job}<div class="job" role="status"><span>{#if running}<InlineSpinner label={phases[jobState.job.phase]} /> {/if}{phases[jobState.job.phase]}{jobState.job.phase === "transcribing" ? ` · ${jobState.job.percent}%` : ""}{jobState.job.mediaId && jobState.job.mediaId !== mediaId ? text(" · another recording", " · другая запись") : ""}</span>{#if jobState.job.phase === "complete" && jobState.job.recordId && jobState.job.mediaId === mediaId}<UiButton label={text("Open transcript", "Открыть расшифровку")} text={text("Open", "Открыть")} path={iconPaths.subtitles} onclick={() => { onopen?.(jobState!.job!.recordId!); popupOpen = false; }} />{/if}</div>{/if}
  <ErrorNotice message={failure || jobState?.job?.error?.split(" / ")[russian ? 1 : 0] || ""} />
  </section>
</UiMiniPopup>

<style>
  section, form, .paths { display: grid; gap: 6px; min-width: 0; }
  .tools, .job { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tools > :global(.ui-text-input) { max-width: 100px; }
  .spacer { flex: 1; }
  .model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .hint, summary { color: var(--karatala-color-muted); font-size: var(--ui-font-small); margin: 0; }
  summary { cursor: pointer; padding: 4px 0; }
  .job { font-size: var(--ui-font-normal); justify-content: space-between; }
</style>
