<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import { iconPaths } from "./icon-paths";
  import { searchSpeechModels, speechModelName, type SpeechModel } from "./model-catalog";
  import { looksLikeModelUrl, type ModelUrlFile } from "./model-url";
  import { subtitleLanguageLabel, subtitlePreferences } from "./subtitle-preferences";
  import { validTranscriptionConfig, type TranscriptionCommand } from "./transcription";
  import { averageSpeed, formatSpeed } from "./transcription-speed";
  import { audioFailureTexts, modelDownloading, transcriptionActiveMedia, transcriptionRunning, transcriptionWork, type TranscriptionWork } from "./transcription-work";
  /**
   * The content of the Recognize speech popup (TranscriptionPanel): models, the language and Recognize, the local paths of the computer. The work and the
   * choices belong to the application (src/transcription-work.ts), so a click outside the popup loses nothing. onclose closes the popup after a start;
   * the banner shows the progress then. The gallery passes its own work and android to show each state.
   */
  let { work = transcriptionWork, mediaId, russian, onopen, onclose, noticeShown = true, android = Capacitor.getPlatform() === "android" }: { work?: TranscriptionWork; mediaId: string | null; russian: boolean; onopen?: (recordId: string) => unknown; onclose?: () => unknown; noticeShown?: boolean; android?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const half = (value: string) => value.split(" / ")[russian ? 1 : 0] ?? value;
  // Android keeps a private copy of the chosen model and has no executable paths.
  // svelte-ignore state_referenced_locally
  const { state: workState, busy: workBusy, failure: workFailure, draft: workDraft, queue: workQueue, speed: workSpeed } = work;
  const jobState = $derived($workState);
  const busy = $derived($workBusy);
  const draft = $derived($workDraft.config);
  let programsOpen = $state(false);
  let localFailure = $state("");
  const modelQuery = $derived($workDraft.query);
  const shownModels = $derived(searchSpeechModels(modelQuery).slice(0, 8));
  const downloading = $derived(modelDownloading(jobState) ? jobState!.download! : null);
  const running = $derived(transcriptionRunning(jobState));
  const working = $derived(running || !!jobState?.waiting);
  // One transcription at a time: Cancel belongs to the recording in work, and another recording joins the queue or leaves it.
  const activeHere = $derived(working && transcriptionActiveMedia(jobState) === mediaId);
  const queuedAt = $derived(mediaId ? $workQueue.indexOf(mediaId) : -1);
  let clock = $state(Date.now());
  const retryText = (download: { retryAt?: number }) => text(`No connection · again in ${Math.max(0, Math.ceil(((download.retryAt ?? 0) - clock) / 1000))} s`, `Нет связи · повтор через ${Math.max(0, Math.ceil(((download.retryAt ?? 0) - clock) / 1000))} с`);
  const downloadFailure = $derived(jobState?.download?.phase === "failed" ? half(jobState.download.error) : "");
  let lastDownload = $state.raw<TranscriptionCommand | null>(null);
  // A start without a local copy downloads the audio first (owner decision of 2026-12-28); when that download failed, Retry starts again and downloads it again.
  const audioFailed = $derived(!!jobState?.audioFailed && !running && !jobState?.waiting);
  const shownFailure = $derived(localFailure || half($workFailure) || downloadFailure || (audioFailed ? half(audioFailureTexts[jobState!.audioFailed!]) : "") || (jobState?.job?.error ? half(jobState.job.error) : ""));
  const noticeAction = $derived(!localFailure && !$workFailure && downloadFailure && lastDownload ? { label: text("Continue", "Продолжить"), run: () => command(lastDownload!) } : !localFailure && !$workFailure && !downloadFailure && audioFailed && mediaId ? { label: text("Retry", "Повторить"), run: () => command({ type: "start", mediaId: mediaId! }) } : undefined);
  const capitalized = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
  const megabytes = (bytes: number) => `${Math.round(bytes / 1048576)} ${text("MB", "МБ")}`;
  /** The measured average speed of a model on this device, after its size. */
  const paceOf = (file: string) => { const value = averageSpeed($workSpeed.totals, file); return value ? ` · ${formatSpeed(value)}` : ""; };
  const percentOf = (received: number, total: number) => total ? Math.floor(received * 100 / total) : null;
  // The speech language: Auto and the preferred subtitle languages; whisper.cpp takes a base code of two or three letters.
  const languages = $derived([...new Set(["auto", ...$subtitlePreferences.preferred.map(language => language.toLowerCase().split("-")[0]!), draft.language].filter(language => /^(?:auto|[a-z]{2,3})$/.test(language)))]);
  // A link in the search field shows its model files in place of the catalog; the device downloads one only on a press (src/model-url.ts).
  const linkMode = $derived(looksLikeModelUrl(modelQuery));
  let linkFiles = $state.raw<ModelUrlFile[]>([]);
  let linkChecking = $state(false);
  let linkTimer: ReturnType<typeof setTimeout> | undefined, linkRequest = 0;
  function setQuery(value: string) { workDraft.update(item => ({ ...item, query: value })); checkLink(value); }
  function setConfig(key: "model" | "language" | "executable" | "ffmpeg", value: string) { workDraft.update(item => ({ ...item, dirty: true, config: { ...item.config, [key]: value } })); }
  function checkLink(value: string) {
    clearTimeout(linkTimer); linkFiles = []; const request = ++linkRequest;
    if (!looksLikeModelUrl(value)) { linkChecking = false; return; }
    linkChecking = true; localFailure = "";
    linkTimer = setTimeout(async () => {
      try { const next = await work.command({ type: "probe-model-url", url: value.trim() }); if (request === linkRequest) linkFiles = next.probe?.files ?? []; }
      catch (error) { if (request === linkRequest) localFailure = error instanceof Error ? half(error.message) : text("Cannot read this link. Check it and the connection.", "Не удалось прочитать ссылку. Проверьте её и соединение."); }
      finally { if (request === linkRequest) linkChecking = false; }
    }, 500);
  }
  const customSelected = (file: string) => !!draft.model && draft.model.replace(/\\/g, "/").endsWith(`/models/custom/${file}`);
  // The selected model: on Android the one private model, on the computer the path in the settings.
  const selectedModel = (model: SpeechModel) => android ? jobState?.model?.name === model.file : !!draft.model && draft.model.replace(/\\/g, "/").endsWith(`/models/${model.file}`);
  const chosenName = $derived.by(() => {
    if (android) return jobState?.model ? speechModelName(jobState.model.name) : "";
    if (!draft.model) return "";
    const file = draft.model.replace(/\\/g, "/").split("/").pop() ?? "";
    return speechModelName(file);
  });
  const phases = $derived({ preparing: text("Preparing audio", "Подготовка аудио"), transcribing: text("Recognizing speech", "Распознавание"), saving: text("Saving", "Сохранение"), complete: text("Ready", "Готово"), cancelled: text("Cancelled", "Отменено"), failed: text("Failed", "Ошибка"), interrupted: text("Interrupted", "Прервано") });
  async function command(value: TranscriptionCommand) {
    localFailure = "";
    if (["download-model", "download-model-url"].includes(value.type)) lastDownload = value;
    try {
      await work.command(value);
      // After a start the banner shows the progress on every page, so the popup closes by itself.
      if (value.type === "start") onclose?.();
    } catch { /* The work keeps the failure text; the notice of this popup shows it. */ }
  }
  // A link that stayed in the search field from an earlier opening shows its files again.
  onMount(() => { if (linkMode) checkLink(modelQuery); });
  onDestroy(() => clearTimeout(linkTimer));
  $effect(() => { if (!downloading || downloading.phase !== "retrying") return; const timer = setInterval(() => { clock = Date.now(); }, 1000); return () => clearInterval(timer); });
  const startDisabled = $derived(!mediaId || busy || (android ? !jobState?.model : !draft.model) || !validTranscriptionConfig(draft));
</script>

<section class="transcription" aria-label={text("Recognize speech", "Распознать речь")}>
    <UiTextInput type="search" aria-label={text("Find a model or paste a link", "Найти модель или вставить ссылку")} placeholder={text("Find a model: tiny, large… or a link", "Найти модель: tiny, large… или ссылка")} value={modelQuery} oninput={event => setQuery(event.currentTarget.value)} />
    <div class="models" role="list" aria-label={text("Speech models", "Модели распознавания")}>
      {#if linkMode}
        {#if linkChecking}<p class="hint"><InlineSpinner label={text("Checking the link", "Проверка ссылки")} /> {text("Checking the link…", "Проверка ссылки…")}</p>{/if}
        {#if android && jobState?.model && linkFiles.length}<p class="hint">{text(`The phone keeps one model: a download replaces ${speechModelName(jobState.model.name)}.`, `На телефоне одна модель: загрузка заменит ${speechModelName(jobState.model.name)}.`)}</p>{/if}
        {#each linkFiles as file (file.url)}
          {@const loading = downloading?.custom && downloading.file === file.file ? downloading : null}
          {@render modelRow(file.file, `${file.bytes ? megabytes(file.bytes) : text("size unknown", "размер неизвестен")}${file.sha256 ? "" : text(" · no checksum", " · без контрольной суммы")}`, loading, false, false, () => command({ type: "download-model-url", url: file.url }), null, null)}
        {/each}
      {:else}
        {#each shownModels as model (model.file)}
          {@const loading = downloading && !downloading.custom && downloading.file === model.file ? downloading : null}
          {@const present = jobState?.downloaded?.includes(model.file) ?? false}
          {@render modelRow(speechModelName(model.file), `${megabytes(model.bytes)}${paceOf(model.file)}`, loading, present, selectedModel(model), () => command({ type: "download-model", file: model.file }), !android && present ? () => command({ type: "download-model", file: model.file }) : null, present ? () => command({ type: "delete-model", file: model.file }) : null)}
        {:else}<p class="hint">{text("No model with this name.", "Нет модели с таким названием.")}</p>{/each}
        {#if !android && jobState?.custom?.length}
          {#each jobState.custom as model (model.file)}
            {@render modelRow(model.file, `${megabytes(model.bytes)}${paceOf(model.file)}`, null, true, customSelected(model.file), () => {}, () => command({ type: "use-custom-model", file: model.file }), () => command({ type: "delete-custom-model", file: model.file }))}
          {/each}
        {/if}
        <!-- The chosen model when no row above shows it: an own file, or a catalog model outside the search. -->
        {#if chosenName && !shownModels.some(selectedModel) && !(jobState?.custom ?? []).some(model => customSelected(model.file))}{@render modelRow(chosenName, android && jobState?.model ? megabytes(jobState.model.bytes) : text("own file", "свой файл"), null, true, true, () => {}, null, null)}{/if}
      {/if}
    </div>
    {#if android}<UiButton size="medium" label={text("Choose a whisper.cpp model file on this device", "Выбрать файл модели whisper.cpp на устройстве")} text={text("Own model file", "Свой файл модели")} path={iconPaths.folderOpen} disabled={working || busy} onclick={() => command({ type: "choose-model" })} />{/if}
    {#if jobState?.waiting || jobState?.job && (running || jobState.job.phase === "complete")}
      {@const waiting = jobState.waiting}
      {@const job = jobState.job}
      <div class="status" role="status">
        <span class="status-line"><span class="status-text">{waiting ? text("Downloading the audio", "Скачивание аудио") : phases[job!.phase]}{waiting ? waiting.percent !== null ? ` · ${waiting.percent}%` : "" : job!.phase === "transcribing" ? ` · ${job!.percent}%` : ""}{(waiting?.mediaId ?? job?.mediaId) !== mediaId ? text(" · another recording", " · другая запись") : ""}</span>
          {#if !waiting && job?.phase === "complete" && job.recordId && job.mediaId === mediaId}<UiButton size="medium" label={text("Open transcript", "Открыть расшифровку")} text={text("Open", "Открыть")} path={iconPaths.subtitles} onclick={() => { onopen?.(job.recordId!); onclose?.(); }} />{/if}
        </span>
        {#if waiting || running}<progress max="100" value={waiting ? waiting.percent ?? undefined : job!.phase === "transcribing" ? job!.percent : undefined} aria-hidden="true"></progress>{/if}
      </div>
    {/if}
    {#if !chosenName && !downloading}<p class="hint">{android ? text("Download a model or choose your own file to start.", "Чтобы начать, скачайте модель или выберите свой файл.") : text("Download a model to start.", "Чтобы начать, скачайте модель.")}</p>{/if}
    {#if $workQueue.length}
      <div class="queue" role="list" aria-label={text("Transcription queue", "Очередь распознавания")}>
        <span class="hint">{text("Transcription queue", "Очередь распознавания")}</span>
        {#each $workQueue as id, idx (id)}
          {@const name = work.recording(id).title ?? text("Recording", "Запись")}
          <div class="queue-row" role="listitem">
            <span class="queue-title" class:here={id === mediaId} title={name}>{idx + 1}. {name}</span>
            <UiButton size="medium" variant="icon" label={text(`Move earlier: ${name}`, `Раньше: ${name}`)} path={iconPaths.arrowUp} disabled={idx === 0} onclick={() => work.move(id, -1)} />
            <UiButton size="medium" variant="icon" label={text(`Move later: ${name}`, `Позже: ${name}`)} path={iconPaths.arrowDown} disabled={idx === $workQueue.length - 1} onclick={() => work.move(id, 1)} />
            <UiButton size="medium" variant="icon" label={text(`Remove from the queue: ${name}`, `Убрать из очереди: ${name}`)} path={iconPaths.close} onclick={() => work.unqueue(id)} />
          </div>
        {/each}
      </div>
    {/if}
    <form class="start" onsubmit={event => { event.preventDefault(); if (activeHere) void command({ type: "cancel" }); else if (queuedAt >= 0 && mediaId) work.unqueue(mediaId); else if (mediaId) void command({ type: "start", mediaId }); }}>
      <UiSelect size="medium" label={text("Speech language", "Язык речи")} value={draft.language} disabled={working || busy} onchange={event => setConfig("language", event.currentTarget.value)}>
        {#each languages as language (language)}<option value={language}>{language === "auto" ? text("Language: auto", "Язык: авто") : capitalized(subtitleLanguageLabel(language, russian))}</option>{/each}
      </UiSelect>
      {#if activeHere}<UiButton size="medium" type="submit" label={text("Cancel transcription", "Отменить распознавание")} text={text("Cancel", "Отменить")} path={iconPaths.close} disabled={busy || jobState?.job?.phase === "saving"} />
      {:else if queuedAt >= 0}<UiButton size="medium" type="submit" label={text("Remove this recording from the transcription queue", "Убрать эту запись из очереди распознавания")} text={text("Remove", "Убрать")} path={iconPaths.close} />
      {:else if working}<UiButton size="medium" tone="primary" type="submit" label={text("Add this recording to the transcription queue", "Добавить эту запись в очередь распознавания")} text={text("Add to queue", "В очередь")} path={iconPaths.microphone} disabled={startDisabled} />
      {:else}<UiButton size="medium" tone="primary" type="submit" label={chosenName ? text(`Recognize speech, model ${chosenName}`, `Распознать речь, модель ${chosenName}`) : text("Recognize speech", "Распознать речь")} text={text("Recognize", "Распознать")} path={iconPaths.microphone} disabled={startDisabled} />{/if}
    </form>
    {#if !android}
      <UiButton size="medium" variant="text" filled={false} class="programs-toggle" label={text("Local paths: model, whisper-cli and ffmpeg", "Локальные пути: модель, whisper-cli и ffmpeg")} text={text("Local paths", "Локальные пути")} path={iconPaths[programsOpen ? "collapse" : "expand"]} aria-expanded={programsOpen} onclick={() => programsOpen = !programsOpen} />
      {#if programsOpen}<div class="paths">
        <UiTextInput aria-label={text("whisper.cpp model path", "Путь к модели whisper.cpp")} placeholder={text("Model .bin · local path", "Модель .bin · локальный путь")} value={draft.model} disabled={working || busy} oninput={event => setConfig("model", event.currentTarget.value)} />
        <UiTextInput aria-label={text("Path to whisper-cli", "Путь к whisper-cli")} placeholder={text("whisper-cli · empty: PATH", "whisper-cli · пусто: PATH")} value={draft.executable} disabled={working || busy} oninput={event => setConfig("executable", event.currentTarget.value)} />
        <UiTextInput aria-label={text("Path to ffmpeg", "Путь к ffmpeg")} placeholder={text("ffmpeg · empty: mpv or PATH", "ffmpeg · пусто: mpv или PATH")} value={draft.ffmpeg} disabled={working || busy} oninput={event => setConfig("ffmpeg", event.currentTarget.value)} />
      </div>{/if}
    {/if}
    <p class="hint">{android ? text("Audio stays on this device. A recording from the web is downloaded first. Keep Shravanam open during recognition.", "Аудио не покидает устройство. Запись из сети сначала скачивается. Во время распознавания не закрывайте Shravanam.") : text("Audio stays on this computer. Models come from Hugging Face (whisper.cpp, MIT), only on a press.", "Аудио не покидает компьютер. Модели скачиваются с Hugging Face (whisper.cpp, MIT) только по нажатию.")}</p>
    {#if noticeShown}<ErrorNotice message={shownFailure} action={noticeAction} />{/if}
  </section>

<!-- One model row: name and size, then one action (Download, Use, or the state), Delete for a model on the device, and a progress line while it downloads. -->
{#snippet modelRow(name: string, size: string, loading: { phase: string; received: number; total: number; retryAt?: number } | null, present: boolean, selected: boolean, download: () => unknown, use: (() => unknown) | null, remove: (() => unknown) | null)}
  <div class="model-row" role="listitem">
    <span class="model-copy"><span class="model" title={name}>{name}</span><span class="size">{loading ? loading.phase === "retrying" ? retryText(loading) : loading.phase === "verifying" ? text("Checking…", "Проверка…") : `${percentOf(loading.received, loading.total) ?? megabytes(loading.received)}${loading.total ? "%" : ""} · ${size}` : size}</span></span>
    {#if loading}<UiButton size="medium" label={text(`Cancel the download of ${name}`, `Отменить загрузку ${name}`)} text={text("Cancel", "Отменить")} disabled={busy || loading.phase === "verifying"} onclick={() => command({ type: "cancel-model-download" })} />
    {:else if selected}<span class="chosen">{text("Selected", "Выбрана")}</span>
    {:else if present && use}<UiButton size="medium" label={text(`Use ${name}`, `Использовать ${name}`)} text={text("Use", "Выбрать")} disabled={working || busy} onclick={use} />
    {:else if !present}<UiButton size="medium" label={text(`Download ${name}, ${size}`, `Скачать ${name}, ${size}`)} text={text("Download", "Скачать")} disabled={working || busy || !!downloading} onclick={download} />{/if}
    {#if present && remove && !loading}<UiButton size="medium" variant="icon" label={text(`Delete ${name} from this device`, `Удалить ${name} с этого устройства`)} path={iconPaths.delete} disabled={working || busy || !!downloading} onclick={remove} />{/if}
    {#if loading}<progress class="model-progress" max="100" value={percentOf(loading.received, loading.total) ?? undefined} aria-hidden="true"></progress>{/if}
  </div>
{/snippet}

<style>
  .transcription, .paths { display: grid; gap: var(--app-space-2); min-width: 0; }
  .models { display: grid; gap: var(--app-space-1); }
  .model-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; column-gap: var(--app-space-2); min-height: var(--karatala-row-single, 28px); }
  .model-copy { display: flex; align-items: baseline; gap: var(--app-space-2); min-width: 0; }
  .model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .size, .chosen { color: var(--karatala-color-muted); font-size: var(--ui-font-small); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .chosen { color: var(--karatala-color-focus); padding-inline: var(--app-space-2); }
  .model-progress { grid-column: 1 / -1; }
  progress { width: 100%; height: 4px; }
  .start { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--app-space-2); align-items: center; }
  .status, .queue { display: grid; gap: var(--app-space-1); }
  .queue-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; align-items: center; column-gap: var(--app-space-1); min-height: var(--karatala-row-single, 28px); }
  .queue-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .queue-title.here { color: var(--karatala-color-focus); }
  .status-line { display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-2); min-height: var(--karatala-row-single, 28px); }
  .status-text { font-size: var(--ui-font-normal); font-variant-numeric: tabular-nums; }
  .transcription :global(.programs-toggle) { justify-self: start; color: var(--karatala-color-muted); }
  .hint { color: var(--karatala-color-muted); font-size: var(--ui-font-small); margin: 0; }
</style>
