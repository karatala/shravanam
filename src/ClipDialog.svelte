<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { recordingAudioEffects } from "./audio-effects";
  import { clipFormats, clipEdgeView, clipHasEffects, clipLimits, clipRanges, clipView, type ClipFormat, type ClipRange, type ClipWaveform } from "./clip";
  import { cancelClip, clipJob, clipWindowOpen, clipWorking, startClip } from "./clip-work";
  import ClipWave from "./ClipWave.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import type { Library } from "./data/model";
  import { primaryRecords } from "./library";
  import { requestLibrary } from "./library-client";
  import { formatTime, type ClipFade, type PlaybackCommand, type PlaybackState } from "./playback";
  import UiSegmentedControl from "@karatala/ui-rachana/UiSegmentedControl.svelte";
  import { parseTime, TimedTextError, timedTextError } from "./timed-text";

  /**
   * The clip window (owner choice of 2026-12-30): the Clip button of the Markers edit row opens it. A part of the recording becomes its own audio file with the effects of the recording and the chosen facts inside the file (clip.ts).
   * Listening has its own cursor, apart from the borders (owner request of 2026-12-30): a touch on the picture moves only the cursor, the grips below move the borders, and "here" puts a border at the cursor.
   * playback: given only while this recording is in the player, for listening; Save and Close return the player to the earlier place.
   */
  let { library, mediaId, time, duration, playback, track, russian, onplaybackcommand, onclose }: {
    library: Library; mediaId: string; time: number; duration: number; playback?: PlaybackState; track?: { id: string; label: string }; russian: boolean;
    onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; onclose: () => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const records = $derived(primaryRecords(library));
  const media = $derived(records.find(record => record.id === mediaId && record.kind === "media"));
  const recordingTitle = $derived(media?.kind === "media" ? media.value.title : "");
  const limit = $derived(duration > 0 ? duration : media?.kind === "media" && media.value.duration ? media.value.duration : 0);
  // The choices stay as they were when the window opened: the playing place moves on.
  const ranges = untrack(() => clipRanges(records, mediaId, time, limit, playback?.abLoop));
  const first = ranges[0] ?? { id: "here", kind: "here" as const, start: 0, end: clipLimits.minSeconds, label: "" };
  let chosen = $state(first.id), start = $state(first.start), end = $state(first.end);
  let view = $state(untrack(() => clipView(first.start, first.end, limit)));
  /** What the picture shows: the whole part, or some seconds around one border for its exact place. */
  let zoom = $state<"all" | "start" | "end">("all"), fades = $state({ in: 0, out: 0 });
  let format = $state<ClipFormat>("m4a"), effects = $state(true), titleDraft = $state<string | null>(null);
  let parts = $state({ about: true, source: true, description: true, text: true, chapters: false });
  let failure = $state(""), starting = $state(false), sound = $state<ClipWaveform | null>(null);
  const clock = (seconds: number) => { const tenths = Math.round(seconds * 10); return `${formatTime(Math.floor(tenths / 10))}.${tenths % 10}`; };
  const rangeName = (range: ClipRange) => range.kind === "loop" ? text("A-B loop", "Повтор A-B") : range.kind === "here" ? text("30 seconds from here", "30 секунд отсюда") : range.label.trim() || (range.kind === "segment" ? text("A-B segment", "Отрезок A-B") : text("Chapter", "Глава"));
  const chosenLabel = $derived(ranges.find(range => range.id === chosen)?.label.trim());
  const title = $derived(titleDraft ?? `${recordingTitle.replace(/\.(?:mp3|m4a|m4b|aac|ogg|opus|flac|wav|mp4|mkv|webm|mov)$/i, "").slice(0, 180)} - ${chosenLabel ? chosenLabel.slice(0, 100) : `${formatTime(start)}-${formatTime(end)}`}`);
  const hasEffects = $derived(clipHasEffects(recordingAudioEffects(records, mediaId)));
  const working = $derived(clipWorking($clipJob)), locked = $derived(working || starting);
  const hasDescription = $derived(records.some(record => record.kind === "text" && record.value.role === "description" && (record.value.targetId === mediaId || media?.kind === "media" && record.value.targetId === media.value.sourceId)));
  const hasChapters = $derived(ranges.some(range => range.kind === "chapter" && range.end > start && range.start < end));
  const localized = (message: string) => message.includes(" / ") ? message.split(" / ")[russian ? 1 : 0] : message;
  const messageOf = (error: unknown) => error instanceof Error && error.message.includes(" / ") ? localized(error.message) : text("Cannot save the clip. Check the connection and free space, then retry.", "Не удалось сохранить клип. Проверьте соединение и свободное место, затем повторите.");

  function move(edge: "start" | "end", seconds: number) {
    const value = Math.round(seconds * 10) / 10, longest = clipLimits.maxSeconds;
    if (edge === "start") start = Math.max(0, end - longest, Math.min(value, end - clipLimits.minSeconds));
    else end = Math.min(limit || Infinity, start + longest, Math.max(value, start + clipLimits.minSeconds));
    chosen = "own"; failure = "";
  }
  const fadeRoom = $derived(Math.floor((end - start) * 10) / 10);
  const fadeIn = $derived(Math.min(fades.in, fadeRoom)), fadeOut = $derived(Math.min(fades.out, Math.max(0, Math.round((fadeRoom - fadeIn) * 10) / 10)));
  function fade(side: "in" | "out", change: number) {
    const now = side === "in" ? fadeIn : fadeOut, other = side === "in" ? fadeOut : fadeIn;
    fades = { in: fadeIn, out: fadeOut, [side]: Math.max(0, Math.min(clipLimits.fadeSeconds, Math.round((fadeRoom - other) * 10) / 10, Math.round((now + change) * 10) / 10)) };
  }
  /** After a border stops, the picture shows the new part with room on both sides, or the seconds around the chosen border. */
  function settle() { view = zoom === "all" ? clipView(start, end, limit) : clipEdgeView(zoom === "start" ? start : end, limit); }
  function show(next: typeof zoom) { zoom = next; settle(); if (!run && next !== "all" && (cursor < view.start || cursor > view.end)) cursor = next === "start" ? start : Math.max(start, end - 3); }
  function putHere(edge: "start" | "end") { move(edge, cursor); settle(); }
  function choose(id: string) {
    const range = ranges.find(item => item.id === id);
    if (!range) return;
    void pauseListening();
    chosen = id; start = range.start; end = range.end; cursor = start; zoom = "all"; failure = ""; settle();
  }
  function typeTime(edge: "start" | "end", field: HTMLInputElement) {
    try { move(edge, parseTime(field.value)); settle(); }
    catch (error) { failure = error instanceof TimedTextError ? timedTextError(error, russian) : String(error); }
    field.value = clock(edge === "start" ? start : end);
  }
  let soundRequest = 0;
  $effect(() => {
    const { start: from, end: to } = view, request = ++soundRequest, long = to - from > clipLimits.waveformSeconds;
    // For a very long part the strip has no picture, but the request still tells if the sound is on this device.
    const timer = setTimeout(async () => {
      try {
        const answer: ClipWaveform = await requestLibrary({ type: "clip", command: { type: "waveform", mediaId, start: from, end: long ? from + clipLimits.minSeconds : to } });
        if (request === soundRequest) sound = long ? { ...answer, peaks: [] } : answer;
      } catch { if (request === soundRequest) sound = null; }
    }, 150);
    return () => clearTimeout(timer);
  });

  /**
   * Listening with the player of the application. visit: the place and the pause to return to, kept from the first Play until Save or Close.
   * run: the player plays now. until: where it stops. reached: the player has arrived at the asked place, so its time is true again.
   */
  let cursor = $state(first.start);
  let visit: { back: number; paused: boolean } | null = null;
  let run = $state.raw<{ from: number; until: number } | null>(null);
  const canListen = $derived(!!playback && !!onplaybackcommand);
  async function listenFrom(from: number) {
    if (!playback || !onplaybackcommand) return;
    visit ??= { back: playback.time, paused: playback.paused };
    cursor = from;
    // After the end of the clip the player goes on to the edge of the picture, so the person can look for a later border.
    run = { from, until: from < end - 0.05 ? end : view.end };
    await sendFade();
    // Play only after the seek: the player must not sound at the earlier place first.
    await onplaybackcommand({ type: "seek", time: from, resume: true });
  }
  /** The fades of the clip in the player, sent only when they change. An older Android package cannot play them. */
  let sentFade = "null";
  async function sendFade(value: ClipFade | null = fadeIn || fadeOut ? { start, end, fadeIn, fadeOut } : null) {
    const next = JSON.stringify(value), id = playback?.currentId;
    if (!playback?.clipFadeSupported || !id || next === sentFade) return;
    sentFade = next;
    await onplaybackcommand?.({ type: "clip-fade", id, value });
  }
  $effect(() => {
    void [start, end, fadeIn, fadeOut];
    if (!run) return;
    // A drag changes a border many times; the player gets the last place.
    const timer = setTimeout(() => void sendFade(), 200);
    return () => clearTimeout(timer);
  });
  async function pauseListening() {
    if (!run) return;
    run = null;
    await onplaybackcommand?.({ type: "pause", value: true });
  }
  async function leaveListening() {
    const earlier = visit;
    visit = null; run = null;
    if (!earlier || !onplaybackcommand) return;
    if (earlier.paused) await onplaybackcommand({ type: "pause", value: true });
    await sendFade(null);
    await onplaybackcommand({ type: "seek", time: earlier.back, resume: !earlier.paused });
  }
  let cursorDragged = false;
  function moveCursor(seconds: number) { cursorDragged = true; cursor = seconds; }
  function dropCursor() { cursorDragged = false; if (run) void listenFrom(cursor); }
  $effect(() => {
    const now = run;
    if (!now) return;
    // The player tells its time only two times each second; between the answers the cursor goes on by itself.
    let reached = false, told = -1, toldAt = 0;
    const step = () => {
      if (!playback) { run = null; return; }
      if (!reached) {
        if (playback.loading || playback.paused || playback.time < now.from - 0.5 || playback.time > now.from + 2) return;
        reached = true;
      }
      if (playback.paused) { run = null; return; }
      if (playback.time !== told) { told = playback.time; toldAt = performance.now(); }
      const place = told + (playback.loading ? 0 : Math.min(1, (performance.now() - toldAt) / 1000 * (playback.effectiveSpeed ?? playback.speed)));
      if (place >= now.until) { cursor = now.until === end ? start : now.until; void pauseListening(); }
      else if (!cursorDragged) cursor = place;
    };
    // Not an animation frame: a hidden window must also stop at the end of the clip.
    const timer = setInterval(step, 40);
    return () => clearInterval(timer);
  });

  let startedJob = 0;
  async function save() {
    failure = ""; starting = true;
    try {
      await leaveListening();
      await startClip({ mediaId, start, end, title: title.trim().slice(0, clipLimits.titleLength), format, effects: effects && hasEffects, fadeIn, fadeOut, parts: { about: parts.about, source: parts.source, description: parts.description && hasDescription, chapters: parts.chapters && hasChapters, textId: parts.text && track ? track.id : null } });
      startedJob = $clipJob?.id ?? 0;
    } catch (error) { failure = messageOf(error); }
    finally { starting = false; }
  }
  $effect(() => {
    const job = $clipJob;
    if (!job || !startedJob || job.id !== startedJob) return;
    if (job.phase === "failed") untrack(() => { failure = localized(job.error); startedJob = 0; });
    else if (job.phase === "complete") untrack(onclose);
  });
  const progress = $derived(!working || !$clipJob ? "" : $clipJob.phase === "choosing" ? text("Choose where to save…", "Выберите, куда сохранить…") : `${$clipJob.phase === "downloading" ? text("Downloading the audio", "Скачивание звука") : text("Saving", "Сохранение")}${$clipJob.percent === null ? "…" : ` ${$clipJob.percent}%`}`);
  onMount(() => clipWindowOpen.set(true));
  onDestroy(() => { clipWindowOpen.set(false); void leaveListening(); });
</script>

{#snippet timeField(edge: "start" | "end", label: string, value: number)}
  <div class="time-field" role="group" aria-label={label}>
    <span class="caption">{label}</span>
    <UiButton size="medium" variant="icon" label={`${label}: -0.1`} path={iconPaths.minus} disabled={locked} onclick={() => { move(edge, value - 0.1); settle(); }} />
    <UiTextInput class="clip-clock" aria-label={label} value={clock(value)} disabled={locked} onchange={event => typeTime(edge, event.currentTarget as HTMLInputElement)} />
    <UiButton size="medium" variant="icon" label={`${label}: +0.1`} path={iconPaths.plus} disabled={locked} onclick={() => { move(edge, value + 0.1); settle(); }} />
    <UiButton size="medium" variant="icon" label={edge === "start" ? text("Start here, at the cursor", "Начало здесь, у курсора") : text("End here, at the cursor", "Конец здесь, у курсора")} path={iconPaths.locate} disabled={locked} onclick={() => putHere(edge)} />
  </div>
{/snippet}
{#snippet fadeField(side: "in" | "out", label: string, value: number)}
  <div class="time-field" role="group" aria-label={label}>
    <span class="caption">{label}</span>
    <UiButton size="medium" variant="icon" label={`${label}: -0.5`} path={iconPaths.minus} disabled={locked || !value} onclick={() => fade(side, -0.5)} />
    <span class="fade-value">{value ? `${value.toFixed(1)} ${text("s", "с")}` : text("off", "нет")}</span>
    <UiButton size="medium" variant="icon" label={`${label}: +0.5`} path={iconPaths.plus} disabled={locked} onclick={() => fade(side, 0.5)} />
  </div>
{/snippet}

<UiModalDialog title={text("Clip", "Клип")} layoutKey="clip" portraitHeight={0.9} {onclose}>
  <div class="clip-form">
    <ErrorNotice message={failure} action={{ label: text("Retry", "Повторить"), run: save }} />
    <UiSelect label={text("Part of the recording", "Отрезок записи")} value={chosen} disabled={locked} onchange={event => choose(event.currentTarget.value)}>
      {#if chosen === "own"}<option value="own">{text("Own part", "Свой отрезок")}</option>{/if}
      {#each ranges as range (range.id)}<option value={range.id}>{rangeName(range)} · {formatTime(range.start)}-{formatTime(range.end)}</option>{/each}
    </UiSelect>
    <div class="sound" class:locked inert={locked}>
      <ClipWave peaks={sound?.peaks ?? []} {view} {start} {end} {cursor} {fadeIn} {fadeOut} startLabel={text("Start", "Начало")} endLabel={text("End", "Конец")} cursorLabel={text("Listening place", "Место прослушивания")} format={clock} onmove={move} onrelease={settle} oncursor={moveCursor} oncursorend={dropCursor} />
      <div class="listen">
        {#if canListen}
          <UiButton size="medium" variant="icon" label={text("Listen from the start", "Прослушать с начала")} path={iconPaths.previous} onclick={() => void listenFrom(start)} />
          <UiButton size="large" variant="icon" label={run ? text("Pause", "Пауза") : text("Listen from the cursor", "Прослушать от курсора")} path={run ? iconPaths.pause : iconPaths.play} onclick={() => void (run ? pauseListening() : listenFrom(cursor))} />
          <UiButton size="medium" variant="icon" label={text("Listen to the last 3 seconds", "Прослушать последние 3 секунды")} path={iconPaths.next} onclick={() => void listenFrom(Math.max(start, end - 3))} />
        {/if}
        <span class="length">{clock(cursor)}</span>
      </div>
      <UiSegmentedControl hover="color" fillWidth showLabels label={text("Show", "Показать")} value={zoom} options={[{ value: "start", label: text("Start", "Начало") }, { value: "all", label: text("Whole", "Весь") }, { value: "end", label: text("End", "Конец") }]} onchange={value => show(value as typeof zoom)} />
    </div>
    <div class="times">{@render timeField("start", text("Start", "Начало"), start)}{@render timeField("end", text("End", "Конец"), end)}<span class="length">{text("Length", "Длина")} {clock(end - start)}</span></div>
    <div class="times">{@render fadeField("in", text("Fade in", "Нарастание"), fadeIn)}{@render fadeField("out", text("Fade out", "Затухание"), fadeOut)}</div>
    {#if canListen && !playback?.clipFadeSupported && (fadeIn || fadeOut)}<p class="hint">{text("This installed version plays fades only in the saved file. Install the new version to hear them here.", "В установленной версии нарастание и затухание слышны только в готовом файле. Чтобы слышать их здесь, установите новую версию.")}</p>{/if}
    {#if !canListen}<p class="hint">{text("To listen here, start this recording in the player first.", "Чтобы слушать здесь, сначала включите эту запись в плеере.")}</p>{/if}
    <UiTextInput aria-label={text("Clip name", "Название клипа")} placeholder={recordingTitle} maxlength={clipLimits.titleLength} value={title} disabled={locked} oninput={event => { titleDraft = event.currentTarget.value; }} />
    <UiSegmentedControl hover="color" fillWidth showLabels label={text("File format", "Формат файла")} value={format} disabled={locked} options={Object.entries(clipFormats).map(([value, item]) => ({ value: value as ClipFormat, label: item.label }))} onchange={value => { format = value as ClipFormat; }} />
    {#if hasEffects}<UiCheckboxButton label={text("With the effects of the recording", "С эффектами записи")} checked={effects} disabled={locked} onchange={value => { effects = value; }} />{/if}
    <div class="parts" role="group" aria-label={text("Write into the file", "Записать в файл")}>
      <span class="caption">{text("Write into the file", "Записать в файл")}</span>
      <UiCheckboxButton label={text("Author, album and cover", "Автор, альбом и обложка")} checked={parts.about} disabled={locked} onchange={value => { parts.about = value; }} />
      <UiCheckboxButton label={text("Source and times", "Источник и время")} checked={parts.source} disabled={locked} onchange={value => { parts.source = value; }} />
      {#if hasDescription}<UiCheckboxButton label={text("Description", "Описание")} checked={parts.description} disabled={locked} onchange={value => { parts.description = value; }} />{/if}
      {#if track}<UiCheckboxButton label={`${text("Text of the part", "Текст отрезка")} · ${track.label}`} checked={parts.text} disabled={locked} onchange={value => { parts.text = value; }} />{/if}
      {#if hasChapters}<UiCheckboxButton label={text("Chapters", "Главы")} checked={parts.chapters} disabled={locked} onchange={value => { parts.chapters = value; }} />{/if}
    </div>
    {#if sound && !sound.local}<p class="hint">{text("The audio is not on this device. Save downloads it first.", "Звука нет на устройстве. При сохранении приложение сначала скачает его.")}</p>{/if}
  </div>
  {#snippet actions()}
    {#if progress}<span class="progress" role="status">{progress}</span>{/if}
    {#if working}<UiButton size="medium" label={text("Cancel", "Отменить")} text={text("Cancel", "Отменить")} onclick={() => void cancelClip().catch(error => { failure = messageOf(error); })} />
    {:else}
      <UiButton size="medium" tone="primary" label={text("Save the clip", "Сохранить клип")} text={text("Save", "Сохранить")} path={iconPaths.save} disabled={starting} onclick={save} />
    {/if}
  {/snippet}
</UiModalDialog>

<style>
  .clip-form { display: grid; gap: var(--app-space-2); min-width: 0; }
  .sound { display: grid; gap: var(--app-space-2); min-width: 0; }
  .listen { display: flex; align-items: center; justify-content: center; gap: var(--app-space-2); }
  .times { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-2) var(--app-space-3); }
  .time-field { display: flex; align-items: center; gap: var(--app-space-1); }
  .time-field :global(.clip-clock) { width: 9ch; text-align: center; font-variant-numeric: tabular-nums; }
  .caption { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .time-field .caption { min-width: 10ch; }
  .fade-value { min-width: 6ch; text-align: center; font-variant-numeric: tabular-nums; }
  .length { color: var(--karatala-color-muted); font-variant-numeric: tabular-nums; }
  .parts { display: grid; gap: var(--app-space-1); }
  .hint { margin: 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .progress { margin-inline-end: auto; font-variant-numeric: tabular-nums; }
  .locked { opacity: .6; }
</style>
