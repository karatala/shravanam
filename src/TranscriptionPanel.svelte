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
  import { searchSpeechModels, speechModelName, type SpeechModel } from "./model-catalog";
  import { looksLikeModelUrl, type ModelUrlFile } from "./model-url";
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
  let modelQuery = $state("");
  const shownModels = $derived(searchSpeechModels(modelQuery).slice(0, 8));
  const downloading = $derived(jobState?.download && ["downloading", "verifying"].includes(jobState.download.phase) ? jobState.download : null);
  const megabytes = (bytes: number) => `${Math.round(bytes / 1048576)} ${text("MB", "МБ")}`;
  // A link in the search field shows its model files in place of the catalog; the computer downloads one only on a press (src/model-url.ts).
  const linkMode = $derived(looksLikeModelUrl(modelQuery));
  let linkFiles = $state.raw<ModelUrlFile[]>([]);
  let linkChecking = $state(false);
  let linkTimer: ReturnType<typeof setTimeout> | undefined, linkRequest = 0;
  function checkLink(value: string) {
    clearTimeout(linkTimer); linkFiles = []; const request = ++linkRequest;
    if (!looksLikeModelUrl(value)) { linkChecking = false; return; }
    linkChecking = true; failure = "";
    linkTimer = setTimeout(async () => {
      try { const next = await requestLibrary({ type: "transcription", command: { type: "probe-model-url", url: value.trim() } }); if (request === linkRequest) { linkFiles = next.probe?.files ?? []; apply(next); } }
      catch (error) { if (request === linkRequest) failure = error instanceof Error ? error.message.split(" / ")[russian ? 1 : 0] ?? error.message : text("Cannot read this link. Check it and the connection.", "Не удалось прочитать ссылку. Проверьте её и соединение."); }
      finally { if (request === linkRequest) linkChecking = false; }
    }, 500);
  }
  const customSelected = (file: string) => !!draft.model && draft.model.replace(/\\/g, "/").endsWith(`/models/custom/${file}`);
  const linkProgress = (file: string) => downloading?.custom && downloading.file === file ? (downloading.total ? `${Math.floor(downloading.received * 100 / downloading.total)}%` : megabytes(downloading.received)) : "";
  // The selected model: on Android the one private model, on the computer the path in the settings.
  const selectedModel = (model: SpeechModel) => android ? jobState?.model?.name === model.file : !!draft.model && draft.model.replace(/\\/g, "/").endsWith(`/models/${model.file}`);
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
  /** Opens the popup, for the main action of an empty Subtitles tab. */
  export function show() { popupOpen = true; }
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
  {#snippet trigger(attributes)}<UiButton size="medium" {...attributes} label={text("Local transcription", "Локальная расшифровка")} path={iconPaths.microphone} variant="icon" active={!!running} />{/snippet}
  <section aria-label={text("Local transcription", "Локальная расшифровка")}>
  <form onsubmit={event => { event.preventDefault(); if (mediaId) void command({ type: "start", mediaId }); }}>
    {#if android}<div class="tools"><span class="model">{jobState?.model ? `${jobState.model.name} · ${Math.round(jobState.model.bytes / 1048576)} MB` : text("No model chosen", "Модель не выбрана")}</span><span class="spacer"></span><UiButton size="medium" label={text("Choose a whisper.cpp model file", "Выбрать файл модели whisper.cpp")} text={text("Model", "Модель")} path={iconPaths.folderOpen} disabled={!!running || busy} onclick={() => command({ type: "choose-model" })} /></div>
    {:else}<UiTextInput aria-label={text("whisper.cpp model path", "Путь к модели whisper.cpp")} placeholder={text("Model .bin · local path", "Модель .bin · локальный путь")} value={draft.model} disabled={!!running || busy} oninput={event => { draft.model = event.currentTarget.value; dirty = true; }} />{/if}
    <div class="tools"><UiTextInput aria-label={text("Speech language", "Язык речи")} placeholder="auto / ru / en" value={draft.language} maxlength={4} disabled={!!running || busy} oninput={event => { draft.language = event.currentTarget.value; dirty = true; }} /><span class="spacer"></span><UiButton size="medium" label={text("Start local transcription", "Начать локальное распознавание")} text={text("Transcribe", "Распознать")} path={iconPaths.microphone} type="submit" disabled={!mediaId || !!running || busy || (android ? !jobState?.model : !draft.model) || !validTranscriptionConfig(draft)} />{#if running}<UiButton size="medium" label={text("Cancel transcription", "Отменить распознавание")} text={text("Cancel", "Отменить")} path={iconPaths.close} disabled={busy || jobState?.job?.phase === "saving"} onclick={() => command({ type: "cancel" })} />{/if}</div>
    {#if !android}<details><summary>{text("Local programs", "Локальные программы")}</summary><div class="paths"><UiTextInput aria-label={text("Path to whisper-cli", "Путь к whisper-cli")} placeholder={text("whisper-cli · empty: PATH", "whisper-cli · пусто: PATH")} value={draft.executable} disabled={!!running || busy} oninput={event => { draft.executable = event.currentTarget.value; dirty = true; }} /><UiTextInput aria-label={text("Path to ffmpeg", "Путь к ffmpeg")} placeholder={text("ffmpeg · empty: mpv or PATH", "ffmpeg · пусто: mpv или PATH")} value={draft.ffmpeg} disabled={!!running || busy} oninput={event => { draft.ffmpeg = event.currentTarget.value; dirty = true; }} /></div></details>{/if}
  </form>
  <div class="models" aria-label={text("Speech models", "Модели распознавания")}>
    <UiTextInput aria-label={text("Search models or paste a link", "Поиск моделей или ссылка")} placeholder={text("Search: tiny, large… or paste a link", "Поиск: tiny, large… или ссылка")} value={modelQuery} oninput={event => { modelQuery = event.currentTarget.value; checkLink(modelQuery); }} />
    {#if linkMode}
      {#if android && jobState?.model && linkFiles.length}<p class="hint">{text(`The phone keeps one model: a download replaces ${jobState.model.name} after all checks.`, `На телефоне одна модель: загрузка заменит ${jobState.model.name} после всех проверок.`)}</p>{/if}
      {#if linkChecking}<p class="hint"><InlineSpinner label={text("Checking the link", "Проверка ссылки")} /> {text("Checking the link…", "Проверка ссылки…")}</p>{/if}
      {#each linkFiles as file (file.url)}
        <div class="model-row"><span class="model" title={file.file}>{file.file}</span><span class="size">{linkProgress(file.file) || (file.bytes ? megabytes(file.bytes) : text("size unknown", "размер неизвестен"))}{file.sha256 ? "" : text(" · checksum unknown", " · контрольная сумма неизвестна")}</span>
          {#if downloading?.custom && downloading.file === file.file}<UiButton size="medium" label={text("Cancel model download", "Отменить загрузку модели")} path={iconPaths.close} variant="icon" disabled={busy || downloading.phase === "verifying"} onclick={() => command({ type: "cancel-model-download" })} />
          {:else}<UiButton size="medium" label={text(`Download by link: ${file.file}`, `Скачать по ссылке: ${file.file}`)} path={iconPaths.download} variant="icon" disabled={!!running || busy || !!downloading} onclick={() => command({ type: "download-model-url", url: file.url })} />{/if}
        </div>
      {/each}
    {:else}
    {#each shownModels as model (model.file)}
      {@const current = jobState?.download?.file === model.file ? jobState.download : null}
      {@const present = jobState?.downloaded?.includes(model.file) ?? false}
      <div class="model-row"><span class="model">{speechModelName(model.file)}{selectedModel(model) ? text(" · selected", " · выбрана") : ""}</span><span class="size">{current && downloading === current ? `${Math.floor(current.received * 100 / current.total)}% · ${megabytes(model.bytes)}` : megabytes(model.bytes)}</span>
        {#if downloading === current && current}<UiButton size="medium" label={text("Cancel model download", "Отменить загрузку модели")} path={iconPaths.close} variant="icon" disabled={busy || current.phase === "verifying"} onclick={() => command({ type: "cancel-model-download" })} />
        {:else if present}{#if !android && !selectedModel(model)}<UiButton size="medium" label={text("Use this model", "Использовать эту модель")} path={iconPaths.check} variant="icon" disabled={!!running || busy} onclick={() => command({ type: "download-model", file: model.file })} />{/if}<UiButton size="medium" label={text(`Delete ${speechModelName(model.file)} from this device`, `Удалить ${speechModelName(model.file)} с этого устройства`)} path={iconPaths.delete} variant="icon" disabled={!!running || busy || !!downloading} onclick={() => command({ type: "delete-model", file: model.file })} />
        {:else}<UiButton size="medium" label={text(`Download ${speechModelName(model.file)}, ${megabytes(model.bytes)}`, `Скачать ${speechModelName(model.file)}, ${megabytes(model.bytes)}`)} path={iconPaths.download} variant="icon" disabled={!!running || busy || !!downloading} onclick={() => command({ type: "download-model", file: model.file })} />{/if}
      </div>
    {:else}<p class="hint">{text("No model with this name.", "Нет модели с таким названием.")}</p>{/each}
    {/if}
    {#if !android && jobState?.custom?.length}
      <span class="caption">{text("My models", "Мои модели")}</span>
      {#each jobState.custom as model (model.file)}
        <div class="model-row"><span class="model" title={model.file}>{model.file}{customSelected(model.file) ? text(" · selected", " · выбрана") : ""}</span><span class="size">{megabytes(model.bytes)}</span>
          {#if !customSelected(model.file)}<UiButton size="medium" label={text(`Use ${model.file}`, `Использовать ${model.file}`)} path={iconPaths.check} variant="icon" disabled={!!running || busy} onclick={() => command({ type: "use-custom-model", file: model.file })} />{/if}
          <UiButton size="medium" label={text(`Delete ${model.file} from this device`, `Удалить ${model.file} с этого устройства`)} path={iconPaths.delete} variant="icon" disabled={!!running || busy || (!!downloading?.custom && downloading.file === model.file)} onclick={() => command({ type: "delete-custom-model", file: model.file })} />
        </div>
      {/each}
    {/if}
  </div>
  <p class="hint">{android ? text("On this device only. Download a model with a press, or choose your own ggml file with Model. Use a local file or downloaded copy. Keep Shravanam open while it works.", "Только на этом устройстве. Скачайте модель кнопкой или выберите свой файл ggml кнопкой «Модель». Нужен локальный файл или скачанная копия. Не закрывайте Shravanam во время работы.") : text("On this computer only. Models come from Hugging Face (whisper.cpp, MIT) only on a press. Audio is not sent anywhere.", "На этом компьютере. Модели скачиваются с Hugging Face (whisper.cpp, MIT) только по нажатию. Аудио никуда не отправляется.")}</p>
  {#if jobState?.job}<div class="job" role="status"><span>{#if running}<InlineSpinner label={phases[jobState.job.phase]} /> {/if}{phases[jobState.job.phase]}{jobState.job.phase === "transcribing" ? ` · ${jobState.job.percent}%` : ""}{jobState.job.mediaId && jobState.job.mediaId !== mediaId ? text(" · another recording", " · другая запись") : ""}</span>{#if jobState.job.phase === "complete" && jobState.job.recordId && jobState.job.mediaId === mediaId}<UiButton size="medium" label={text("Open transcript", "Открыть расшифровку")} text={text("Open", "Открыть")} path={iconPaths.subtitles} onclick={() => { onopen?.(jobState!.job!.recordId!); popupOpen = false; }} />{/if}</div>{/if}
  <ErrorNotice message={failure || (jobState?.download?.phase === "failed" ? jobState.download.error.split(" / ")[russian ? 1 : 0] : "") || jobState?.job?.error?.split(" / ")[russian ? 1 : 0] || ""} />
  </section>
</UiMiniPopup>

<style>
  section, form, .paths { display: grid; gap: var(--app-space-2); min-width: 0; }
  .tools, .job { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-2); }
  .tools > :global(.ui-text-input) { max-width: 100px; }
  .spacer { flex: 1; }
  .model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .models { display: grid; gap: var(--app-space-half); }
  .model-row { display: flex; align-items: center; gap: var(--app-space-2); min-height: 32px; }
  .model-row .model { flex: 1; }
  .size { color: var(--karatala-color-muted); font-size: var(--ui-font-small); white-space: nowrap; }
  .hint, summary { color: var(--karatala-color-muted); font-size: var(--ui-font-small); margin: 0; }
  .caption { color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-weight: 600; margin-block-start: var(--app-space-2); }
  summary { cursor: pointer; padding: var(--app-space-1) 0; }
  .job { font-size: var(--ui-font-normal); justify-content: space-between; }
</style>
