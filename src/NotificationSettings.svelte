<script lang="ts">
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { onDestroy } from "svelte";
  import { iconPaths } from "./icon-paths";
  import { defaultNotificationPreferences, notificationEvents, notificationPreferences, validNotificationPreferences, type NotificationEvent, type NotificationPreferences } from "./notifications";
  import type { SleepCommand, SleepState } from "./sleep";
  import { defaultNotificationPattern, notificationPatternLimits, notificationPatternSeconds, validNotificationPattern, type NotificationPattern, type NotificationStep } from "./notification-pattern";
  let { sleepState, oncommand, busy = false, russian = false }: { sleepState: SleepState; oncommand: (command: SleepCommand) => Promise<unknown>; busy?: boolean; russian?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let draft: NotificationPreferences = $state(defaultNotificationPreferences());
  let dirty = $state(false);
  let saving = $state(false);
  let failure = $state("");
  let revision = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let commands: Promise<unknown> = Promise.resolve();
  let patternEvent = $state<NotificationEvent | null>(null);
  let patternDraft = $state<NotificationPattern>(defaultNotificationPattern("reset", "brown"));
  let patternFailure = $state("");
  let testing = $state(false);
  let previewing = $state(false);
  let previewGeneration = 0;
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  const patternDrafts = new Map<NotificationEvent, NotificationPattern>();
  const savedKey = $derived(JSON.stringify(notificationPreferences(sleepState.settings, sleepState.speech, russian)));
  const labels = $derived<Record<NotificationEvent, string>>({ reset: text("Timer reset", "Сброс таймера"), signal: text("Sleep signal", "Проверка сна"), sleep: text("Auto pause", "Автопауза"), countdown: text("Minutes left", "Минут осталось"), clock: text("Time of day", "Текущее время"), bookmark: text("Bookmark", "Закладка"), pause: text("Pause", "Пауза"), rewind: text("Rewind", "Шаг назад") });
  const soundOptions = $derived([{ value: "brown" as const, label: text("Brown noise", "Низкий шум"), path: iconPaths.noise }, { value: "white" as const, label: text("White noise", "Белый шум"), path: iconPaths.whiteNoise }, { value: "tone" as const, label: text("Tone", "Тон"), path: iconPaths.tone }]);
  $effect(() => { if (!dirty && !saving) draft = JSON.parse(savedKey); });
  onDestroy(registerApplicationWriter(async () => { if (dirty) await save(); await commands; if (dirty || [...patternDrafts.values()].some(pattern => !validNotificationPattern(pattern))) throw new Error(text("Save valid notification settings before updating.", "Сохраните допустимые настройки оповещений перед обновлением.")); }));
  onDestroy(() => { clearTimeout(saveTimer); void stopPreview(); });
  function edited() {
    dirty = true; revision++; failure = "";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void save(); }, 300);
  }
  async function save() {
    clearTimeout(saveTimer);
    const next = $state.snapshot(draft);
    if (!validNotificationPreferences(next)) { failure = text("Enter a phrase of 1–256 characters for enabled speech.", "Для включённой озвучки укажите фразу от 1 до 256 символов."); return; }
    const currentRevision = revision;
    saving = true;
    try {
      const command = commands.then(() => oncommand({ type: "notifications", notifications: next }));
      commands = command.catch(() => {});
      await command;
      if (revision === currentRevision) dirty = false;
    } catch (error) {
      const message = error instanceof Error ? error.message : text("Cannot save notifications. Try again.", "Не удалось сохранить оповещения. Повторите.");
      failure = message.includes(" / ") ? message.split(" / ")[russian ? 1 : 0] : message;
    } finally { saving = false; }
  }
  function openPattern(event: NotificationEvent) {
    patternEvent = event;
    patternDraft = JSON.parse(JSON.stringify(patternDrafts.get(event) ?? draft[event].pattern ?? defaultNotificationPattern(event, draft[event].soundId, sleepState.settings.signalSeconds)));
    patternFailure = "";
  }
  function chooseSound(event: NotificationEvent, soundId: NotificationStep["soundId"]) {
    draft[event].soundId = soundId;
    delete draft[event].pattern;
    patternDrafts.delete(event);
    edited();
  }
  function patternEdited() {
    if (!patternEvent) return;
    patternDrafts.set(patternEvent, $state.snapshot(patternDraft));
    if (!validNotificationPattern(patternDraft)) { patternFailure = text("Use 1-16 steps, 1-16 repeats and no more than 30 seconds in total.", "Укажите 1-16 шагов, 1-16 повторов и не больше 30 секунд суммарно."); return; }
    patternFailure = "";
    draft[patternEvent].pattern = $state.snapshot(patternDraft);
    edited();
  }
  function changeStep(idx: number, field: keyof NotificationStep, value: number | NotificationStep["soundId"]) {
    patternDraft.steps = patternDraft.steps.map((step, stepIndex) => stepIndex === idx ? { ...step, [field]: value } : step);
    patternEdited();
  }
  function numberField(update: (value: number) => void) {
    return { required: true, oninput: (event: Event & { currentTarget: HTMLInputElement }) => { if (event.currentTarget.validity.valid) update(event.currentTarget.valueAsNumber); } };
  }
  async function preview(event: NotificationEvent) {
    if (patternEvent === event && !validNotificationPattern(patternDraft)) return;
    const request = ++previewGeneration;
    testing = true;
    try {
      await save();
      if (dirty || failure || request !== previewGeneration || patternEvent !== event) return;
      previewing = true;
      await oncommand({ type: "test-notification", event });
      if (request !== previewGeneration) return;
      const seconds = draft[event].speech ? 30 : notificationPatternSeconds(draft[event].pattern ?? defaultNotificationPattern(event, draft[event].soundId, sleepState.settings.signalSeconds));
      previewTimer = setTimeout(() => { previewing = false; }, seconds * 1000 + 500);
    } catch { if (request === previewGeneration) { previewing = false; failure = text("Cannot play the notification. Check the audio output and retry.", "Не удалось проиграть оповещение. Проверьте вывод звука и повторите."); } }
    finally { if (request === previewGeneration) testing = false; }
  }
  async function stopPreview() {
    previewGeneration++; testing = false; clearTimeout(previewTimer);
    if (!previewing) return;
    previewing = false;
    try { await oncommand({ type: "stop-notification" }); }
    catch { failure = text("Cannot stop the preview. Check the player connection.", "Не удалось остановить пример. Проверьте подключение к плееру."); }
  }
  function resetPattern() {
    if (!patternEvent) return;
    delete draft[patternEvent].pattern;
    patternDrafts.delete(patternEvent);
    patternDraft = defaultNotificationPattern(patternEvent, draft[patternEvent].soundId, sleepState.settings.signalSeconds);
    patternFailure = "";
    edited();
  }
</script>

<section aria-label={text("Sound and speech notifications", "Звуки и озвучивание")}>
  <div class="heading"><h3>{text("Notifications", "Оповещения")}</h3><UiHelp label={text("Notification help", "Справка об оповещениях")} sections={[{ title: text("Phrase variables", "Переменные фразы"), text: text("{minutes}: total minutes until pause. {hour}:{minute}: current time.", "{minutes}: всего минут до остановки. {hour}:{minute}: текущее время.") }]} /><span role="status">{saving ? text("Saving…", "Сохранение…") : ""}</span></div>
  {#if sleepState.notificationSettingsSupported !== true}
    <p class="muted">{text("Update the application to configure event sounds and speech.", "Обновите приложение, чтобы настроить звуки и озвучивание событий.")}</p>
  {:else}
    <form oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save(); }}>
      <table aria-label={text("Event notifications", "Оповещения о событиях")}>
        <colgroup><col class="event-column" /><col class="sound-column" /><col class="speech-column" /><col /></colgroup>
        <thead><tr><th scope="col">{text("Event", "Событие")}</th><th scope="col">{text("Sound", "Звук")}</th><th scope="col">{text("Voice", "Речь")}</th><th scope="col">{text("Phrase", "Фраза")}</th></tr></thead>
        <tbody>{#each notificationEvents as event (event)}
          <tr>
            <th scope="row">{labels[event]}</th>
            <td class="sound"><div class="sound-tools"><UiSegmentedGroup label={`${labels[event]}: ${text("sound", "звук")}`} class="is-compact"><UiCheckboxButton compact label={`${labels[event]}: ${text("sound", "звук")}`} title={text("Sound on/off", "Включить звук")} checked={draft[event].sound} disabled={busy} onchange={checked => { draft[event].sound = checked; edited(); }} text="" />{#each soundOptions as sound (sound.value)}<UiSegmentedButton label={`${labels[event]}: ${sound.label}`} title={sound.label} path={sound.path} text={sound.label} labelMode="icons" active={!draft[event].pattern && draft[event].soundId === sound.value} disabled={busy || !draft[event].sound} onclick={() => chooseSound(event, sound.value)} />{/each}</UiSegmentedGroup><UiButton label={`${labels[event]}: ${text("Sound pattern", "Звуковой паттерн")}`} path={iconPaths.edit} active={!!draft[event].pattern} variant="icon" disabled={busy || !draft[event].sound || !sleepState.notificationPatternSupported} onclick={() => openPattern(event)} /></div></td>
            <td class="speech"><UiCheckboxButton compact label={`${labels[event]}: ${text("speech", "озвучивание")}`} title={text("Speech on/off", "Включить озвучивание")} path={iconPaths.microphone} checked={draft[event].speech} disabled={busy} onchange={checked => { draft[event].speech = checked; edited(); }} text="" /></td>
            <td class="phrase"><div class="phrase-field"><UiTextInput aria-label={`${labels[event]}: ${text("phrase", "фраза")}`} type="text" required={draft[event].speech} maxlength={256} bind:value={draft[event].text} disabled={busy} title={text("Use {minutes}, {hour} and {minute}", "Используйте {minutes}, {hour} и {minute}")} /></div></td>
          </tr>
        {/each}</tbody>
      </table>
    </form>
  {/if}
  <ErrorNotice message={failure} />
  {#if patternEvent}<ModalDialog title={`${labels[patternEvent]}: ${text("sound", "звук")}`} layoutKey="notification-pattern" onclose={() => { void stopPreview(); patternEvent = null; }}>
    <div class="pattern-header"><label>{text("Repeats", "Повторы")}<UiNumberStepper label={text("Pattern repeats", "Повторы паттерна")} min={1} max={16} value={patternDraft.repeats} field={numberField(value => { patternDraft.repeats = value; patternEdited(); })} /></label><output>{Math.round(notificationPatternSeconds(patternDraft) * 100) / 100} {text("sec", "сек")}</output><span></span><UiHelp label={text("Pattern help", "Справка о паттерне")} sections={[{ title: text("Sequence", "Последовательность"), text: text("Each step has a sound, duration and following pause. Repeats play the whole sequence. Total length is at most 30 seconds. A sleep-check sound stops when the configured signal interval ends.", "У каждого шага есть звук, длительность и пауза после него. Повторы проигрывают всю последовательность. Общая длительность до 30 секунд. Звук проверки сна прекращается по окончании заданной длительности сигнала.") }]} /><UiButton label={previewing ? text("Stop preview", "Остановить пример") : text("Preview pattern", "Прослушать паттерн")} path={iconPaths[previewing ? "stop" : "play"]} variant="icon" disabled={!previewing && (testing || saving || !validNotificationPattern(patternDraft))} onclick={() => { if (previewing) void stopPreview(); else void preview(patternEvent!); }} /><UiButton label={text("Default sound", "Исходный звук")} path={iconPaths.refresh} variant="icon" onclick={resetPattern} /></div>
    <ol class="pattern-steps">{#each patternDraft.steps as step, idx}
      <li><div class="step-heading"><span>{idx + 1}</span><UiSegmentedGroup label={text(`Step ${idx + 1} sound`, `Звук шага ${idx + 1}`)} class="is-compact">{#each soundOptions as sound (sound.value)}<UiSegmentedButton label={sound.label} path={sound.path} labelMode="icons" active={step.soundId === sound.value} onclick={() => changeStep(idx, "soundId", sound.value)} />{/each}</UiSegmentedGroup><span class="step-spacer"></span><UiButton label={text(`Remove step ${idx + 1}`, `Удалить шаг ${idx + 1}`)} path={iconPaths.close} variant="icon" disabled={patternDraft.steps.length === 1} onclick={() => { patternDraft.steps = patternDraft.steps.filter((_, stepIndex) => stepIndex !== idx); patternEdited(); }} /></div>
        <div class="step-values"><label>{text("Duration", "Длительность")}<UiNumberStepper label={text(`Step ${idx + 1} duration`, `Длительность шага ${idx + 1}`)} min={0.02} max={30} step={0.01} value={step.seconds} suffix={text("sec", "сек")} field={numberField(value => changeStep(idx, "seconds", value))} /></label><label>{text("Gap", "Пауза")}<UiNumberStepper label={text(`Step ${idx + 1} gap`, `Пауза шага ${idx + 1}`)} min={0} max={5} step={0.01} value={step.gapSeconds} suffix={text("sec", "сек")} field={numberField(value => changeStep(idx, "gapSeconds", value))} /></label>{#if step.soundId === "tone"}<label>{text("Pitch", "Тон")}<UiNumberStepper label={text(`Step ${idx + 1} frequency`, `Частота шага ${idx + 1}`)} min={20} max={3000} step={1} value={step.frequency} suffix="Hz" field={numberField(value => changeStep(idx, "frequency", value))} /></label>{/if}</div>
      </li>
    {/each}</ol>
    <div class="pattern-footer"><UiButton label={text("Add step", "Добавить шаг")} path={iconPaths.plus} text={text("Step", "Шаг")} disabled={patternDraft.steps.length >= notificationPatternLimits.steps} onclick={() => { patternDraft.steps = [...patternDraft.steps, { soundId: "tone", seconds: 0.2, frequency: 440, gapSeconds: 0.1 }]; patternEdited(); }} /></div>
    <ErrorNotice message={patternFailure} />
  </ModalDialog>{/if}
</section>

<style>
  section { min-width: 0; width: 100%; }
  .heading { display: flex; align-items: center; gap: 8px; min-height: 28px; }
  h3 { margin: 0; font-size: 13px; }
  .heading span, .muted { color: var(--ui-text-muted); font-size: 11px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; text-align: left; }
  .event-column { width: 9rem; }
  .sound-column { width: 11rem; }
  .speech-column { width: 4rem; }
  th, td { padding: 3px 4px; vertical-align: middle; }
  thead th { color: var(--ui-text-muted); font-size: 11px; font-weight: 400; }
  tbody th { font-size: 12px; font-weight: 400; }

  .sound { white-space: nowrap; }
  .sound-tools, .pattern-header, .step-heading, .pattern-footer { display: flex; align-items: center; gap: 4px; }
  .pattern-header { flex-wrap: wrap; }
  .pattern-header > span, .step-spacer { flex: 1; }
  .pattern-header label, .step-values label { display: grid; gap: 3px; color: var(--ui-text-muted); font-size: 11px; }
  .pattern-header label { min-width: 90px; max-width: 120px; }
  .pattern-header output { color: var(--ui-text-muted); font-size: 11px; }
  .pattern-steps { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 10px; }
  .step-values { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: 6px; }
  .step-heading > span:first-child { font-size: 11px; color: var(--ui-text-muted); }
  .speech { text-align: center; }
  .phrase-field { min-width: 0; width: 100%; }

  @media (max-width: 620px) {
    table, tbody { display: block; }
    colgroup { display: none; }
    thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    tbody tr { display: grid; grid-template-columns: max-content minmax(0, 1fr) auto; grid-template-rows: minmax(32px, auto) auto; align-items: center; gap: 4px; padding: 4px 0; }
    tbody th { grid-column: 1 / 3; grid-row: 1; padding: 0; overflow-wrap: anywhere; line-height: 1.3; }
    th, td { min-width: 0; padding: 0; }
    .sound { grid-column: 3; grid-row: 1; justify-self: end; }
    .speech { grid-column: 1; grid-row: 2; justify-self: start; text-align: start; }
    .phrase { grid-column: 2 / -1; grid-row: 2; }
  }
</style>
