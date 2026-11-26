<script lang="ts">
  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { onDestroy } from "svelte";
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { defaultSleepSettings, defaultSpeechSettings, validSleepSettings, validSpeechSettings, type SleepCommand, type SleepSettings, type SleepState, type SpeechSettings, type TimeWindow } from "./sleep";
  import { formatTime } from "./playback";
  let { state: sleepState, oncommand, onseek }: { state: SleepState; oncommand: (command: SleepCommand) => Promise<unknown>; onseek?: (time: number) => void } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let settings: SleepSettings = $state(structuredClone(defaultSleepSettings));
  let speech: SpeechSettings = $state(structuredClone(defaultSpeechSettings));
  let language = $state(defaultSpeechSettings.language ?? "");
  let busy = $state(false);
  let failure = $state("");
  let dirty = $state(false);
  let saving = $state(false);
  let revision = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let commands: Promise<unknown> = Promise.resolve();
  let panel = $state<"timer" | "speech">("timer");
  const configKey = $derived(JSON.stringify({ settings: sleepState.settings, speech: sleepState.speech }));
  const languages = $derived([...new Set(sleepState.voices.map(voice => voice.language.split("-")[0]))].sort());
  const voices = $derived(sleepState.voices.filter(voice => !language || voice.language.split("-")[0] === language));
  const days = [1, 2, 3, 4, 5, 6, 0];
  const dayNames = russian ? ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const phase = $derived(sleepState.waitingFor ? ({ lock: text("Waiting for screen off", "Ждёт выключения экрана"), playback: text("Waiting for playback", "Ждёт воспроизведения"), "screen-state": text("Lock state unavailable", "Блокировка не определена") })[sleepState.waitingFor] : ({ idle: text("Off", "Выключен"), countdown: text("First delay", "До первого сигнала"), signal: text("Signal", "Сигнал"), repeat: text("Next signal", "До следующего сигнала"), paused: text("Waiting", "Ожидание"), expired: text("Paused", "Пауза") })[sleepState.phase]);
  $effect(() => {
    if (!dirty && !saving) {
      const config = JSON.parse(configKey);
      const nextSpeech = { ...defaultSpeechSettings, ...config.speech };
      settings = { ...defaultSleepSettings, ...config.settings };
      speech = nextSpeech;
      language = nextSpeech.language ?? "";
    }
  });
  onDestroy(() => clearTimeout(saveTimer));
  function toggleDay(window: TimeWindow, day: number) { window.days = window.days.includes(day) ? window.days.filter(item => item !== day) : [...window.days, day]; }
  function send(command: SleepCommand) {
    const result = commands.then(() => oncommand(command));
    commands = result.catch(() => {});
    return result;
  }
  function report(error: unknown) {
    const message = error instanceof Error ? error.message : text("Cannot change the timer. Try again.", "Не удалось изменить таймер. Повторите.");
    failure = message.includes(" / ") ? message.split(" / ")[russian ? 1 : 0] : message;
  }
  async function save() {
    clearTimeout(saveTimer);
    const draftSettings = { ...$state.snapshot(settings), notifications: sleepState.settings.notifications }, draftSpeech = { ...$state.snapshot(speech), enabled: sleepState.speech.enabled, phrase: sleepState.speech.phrase };
    if (!validSleepSettings(draftSettings) || !validSpeechSettings(draftSpeech)) throw new Error(text("Enter valid timer values, then try again.", "Укажите допустимые значения таймера и повторите."));
    const currentRevision = revision;
    saving = true;
    try {
      await send({ type: "configure", settings: draftSettings, speech: draftSpeech });
      if (currentRevision === revision) dirty = false;
    } finally { saving = false; }
  }
  function edited() {
    dirty = true; revision++; failure = "";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void save().catch(report); }, 250);
  }
  async function action(command: SleepCommand, saveFirst = false) {
    busy = true; failure = "";
    try {
      if (saveFirst) await save();
      await send(command);
    } catch (error) {
      report(error);
    } finally { busy = false; }
  }
</script>

<section aria-label={text("Sleep and spoken time", "Сон и озвучивание времени")}>
  <div class="toolbar">
    <nav aria-label={text("Sleep settings", "Настройки сна")}>
      <UiButton label={String(text("Timer", "Таймер"))} type="button" active={panel === "timer"} onclick={() => panel = "timer"} path={iconPaths["moon"]} text={String(text("Timer", "Таймер"))} />
      <UiButton label={String(text("Time", "Время"))} type="button" active={panel === "speech"} onclick={() => panel = "speech"} path={iconPaths["clock"]} text={String(text("Time", "Время"))} />
    </nav>
    <span class="phase" aria-live="polite">{phase}{!["idle", "expired"].includes(sleepState.phase) ? ` · ${formatTime(sleepState.totalRemainingSeconds ?? sleepState.remainingSeconds)}` : ""}</span>
    <div class="actions">
      <UiButton label={(text("Start or restart timer", "Включить или перезапустить таймер"))} type="button" class="icon-button start" title={text("Start or restart timer", "Включить или перезапустить таймер")} disabled={busy || !sleepState.mediaId} onclick={() => action({ type: "start" }, true)} variant="icon" path={iconPaths["play"]} />
      <UiButton label={(text("Stop timer", "Выключить таймер"))} type="button" class="icon-button" title={text("Stop timer", "Выключить таймер")} disabled={busy || sleepState.phase === "idle"} onclick={() => action({ type: "stop" })} variant="icon" path={iconPaths["stop"]} />
      <UiButton label={(text("I am awake", "Я не сплю"))} type="button" class="icon-button" title={text("I am awake", "Я не сплю")} disabled={busy || ["idle", "expired"].includes(sleepState.phase)} onclick={() => action({ type: "respond" }, true)} variant="icon" path={iconPaths["check"]} />
    </div>
    {#if saving}<span class="saving" role="status">{text("Saving…", "Сохранение…")}</span>{/if}
  </div>
  {#if failure || sleepState.error}<p role="alert" class="error">{failure || (sleepState.error.includes(" / ") ? sleepState.error.split(" / ")[russian ? 1 : 0] : sleepState.error)}</p>{/if}
  <form oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save().catch(report); }}>
    {#if panel === "timer"}
      <div class="timer-fields">
        <label title={text("Delay to first signal", "Задержка до первого сигнала")}>{text("First", "Первый")}<UiNumberStepper label={String(text("First, min", "Первый, мин"))} value={settings.firstMinutes} min={1} max={240} step={1} field={{ required: true, oninput: event => { settings.firstMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></label>
        <label title={text("Delay between signals", "Задержка между сигналами")}>{text("Repeat", "Повтор")}<UiNumberStepper label={String(text("Repeat, min", "Повтор, мин"))} value={settings.repeatMinutes} min={1} max={60} step={1} field={{ required: true, oninput: event => { settings.repeatMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></label>
        <label title={text("Repeats after the first signal", "Повторов после первого сигнала")}>{text("Repeats", "Повторов")}<UiNumberStepper label={String(text("Repeats", "Повторов"))} value={settings.repeats} min={0} max={10} step={1} field={{ required: true, oninput: event => { settings.repeats = event.currentTarget.valueAsNumber; } }} /></label>
        <label>{text("Signal", "Сигнал")}<UiNumberStepper label={String(text("Signal, sec", "Сигнал, с"))} value={settings.signalSeconds} min={1} max={30} step={1} field={{ required: true, oninput: event => { settings.signalSeconds = event.currentTarget.valueAsNumber; } }} suffix={text("sec", "сек")} /></label>
        <label class="signal-level">{text("Level", "Уровень")}<span><UiPositionSlider label={(text("Signal level", "Уровень сигнала"))} min={0} max={1} step={0.01} value={settings.signalGain} onchange={value => { settings.signalGain = value; }} /><output>{Math.round(settings.signalGain * 100)}%</output></span></label>
        <label title={text("Volume reduction per repeat", "Снижение громкости при повторе")}>{text("Quieter", "Тише на")}<UiNumberStepper label={String(text("Quieter, %", "Тише на, %"))} value={settings.reductionPercent} min={0} max={100} step={1} field={{ required: true, oninput: event => { settings.reductionPercent = event.currentTarget.valueAsNumber; } }} suffix={"%"} /></label>
        <label title={text("Response window after timer pauses", "Ожидание ответа после паузы таймера")}>{text("Wait", "Ожидание")}<UiNumberStepper label={String(text("Wait, min", "Ожидание, мин"))} value={settings.responseMinutes} min={0} max={30} step={1} field={{ required: true, oninput: event => { settings.responseMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></label>
      </div>
      <div class="option-row">
        <UiCheckboxButton compact label={String(text("Scheduled", "По времени"))} checked={settings.schedule.enabled} onchange={checked => { settings.schedule.enabled = checked; edited(); }} />
        {#if settings.schedule.enabled}
          <label class="time-field">{text("From", "С")}<UiTextInput type="time" required bind:value={settings.schedule.start} /></label>
          <label class="time-field">{text("To", "До")}<UiTextInput type="time" required bind:value={settings.schedule.end} /></label>
          <div class="days" aria-label={text("Timer days", "Дни таймера")}>{#each days as day}<UiCheckboxButton compact label={String(dayNames[day])} checked={(settings.schedule.days.includes(day))} onchange={checked => { toggleDay(settings.schedule, day); edited(); }} />{/each}</div>
        {/if}
      </div>
    {:else}
      <div class="voice-row">
        <label class="interval-field">{text("Every", "Каждые")}<UiNumberStepper label={String(text("Every, min", "Каждые, мин"))} value={speech.intervalMinutes} min={1} max={120} step={1} field={{ required: true, oninput: event => { speech.intervalMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></label>
        <SegmentedControl label={text("Time format", "Формат времени")} value={speech.hourFormat} options={[{ value: 24, label: text("24 h", "24 ч") }, { value: 12, label: text("12 h", "12 ч") }]} onchange={value => { speech.hourFormat = value; edited(); }} />
      </div>
      <div class="voice-row">
        <UiButton label={(text("Refresh voices", "Обновить список голосов"))} type="button" class="icon-button" title={text("Refresh voices", "Обновить список голосов")} disabled={busy} onclick={() => action({ type: "voices" })} variant="icon" path={iconPaths["refresh"]} />
        {#if languages.length}<label>{text("Language", "Язык")}<UiSelect label={String(text("Language", "Язык"))} bind:value={language} onchange={event => { language = event.currentTarget.value; speech.language = language || undefined; if (!language) speech.voice = "system-default"; else { const first = sleepState.voices.find(voice => voice.language.split("-")[0] === language); if (first) speech.voice = first.id; } }}><option value="">{text("Automatic", "Автоматически")}</option>{#each languages as item}<option value={item}>{item}</option>{/each}</UiSelect></label>{/if}
        <label class="voice-field">{text("Voice", "Голос")}<UiSelect label={String(text("Voice", "Голос"))} bind:value={speech.voice}><option value="system-default">{text("Automatic", "Автоматически")}</option>{#if speech.voice !== "system-default" && !voices.some(voice => voice.id === speech.voice)}<option value={speech.voice}>{speech.voice}</option>{/if}{#each voices as voice}<option value={voice.id}>{voice.name} ({voice.language})</option>{/each}</UiSelect></label>
        <UiButton label={(text("Test voice", "Проверить голос"))} type="button" class="icon-button" title={text("Test voice", "Проверить голос")} disabled={busy} onclick={() => action({ type: "test-voice" }, true)} variant="icon" path={iconPaths["volume"]} />
      </div>
      <div class="option-row">
        <UiCheckboxButton compact label={String(text("During pause", "На паузе"))} checked={speech.whilePaused} onchange={checked => { speech.whilePaused = checked; edited(); }} />
        <UiCheckboxButton compact label={String(text("Scheduled", "По времени"))} checked={speech.schedule.enabled} onchange={checked => { speech.schedule.enabled = checked; edited(); }} />
        {#if speech.schedule.enabled}
          <label class="time-field">{text("From", "С")}<UiTextInput type="time" required bind:value={speech.schedule.start} /></label>
          <label class="time-field">{text("To", "До")}<UiTextInput type="time" required bind:value={speech.schedule.end} /></label>
          <div class="days" aria-label={text("Spoken time days", "Дни озвучивания")}>{#each days as day}<UiCheckboxButton compact label={String(dayNames[day])} checked={(speech.schedule.days.includes(day))} onchange={checked => { toggleDay(speech.schedule, day); edited(); }} />{/each}</div>
        {/if}
      </div>
    {/if}
  </form>
  {#if sleepState.marker}
    <div class="resume-row"><Icon name="moon" /><UiButton label={String(text("Sleep start", "Начало сна")) + String(formatTime(sleepState.marker.time))} type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.time)} text={String(text("Sleep start", "Начало сна")) + String(formatTime(sleepState.marker.time))} />{#if sleepState.marker.pausedAt !== null}<UiButton label={String(text("Pause", "Пауза")) + String(formatTime(sleepState.marker.pausedAt))} type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.pausedAt!)} text={String(text("Pause", "Пауза")) + String(formatTime(sleepState.marker.pausedAt))} />{/if}</div>
  {/if}
</section>

<style>
  section { min-width: 0; }
  .toolbar, nav, .actions, .option-row, .voice-row, .resume-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
  .toolbar { margin-bottom: 8px; gap: 4px 10px; }
  nav, .actions { gap: 2px; }
  .phase { color: var(--ui-text-muted, #aaa); font-variant-numeric: tabular-nums; }
  .actions { margin-left: auto; }
  .saving { color: var(--ui-text-muted, #aaa); font-size: 11px; }
  .timer-fields { display: flex; flex-wrap: wrap; align-items: end; gap: 6px 8px; }
  .timer-fields > label { flex: 1 0 70px; max-width: 108px; display: flex; flex-direction: column; align-items: stretch; gap: 4px; }
  .timer-fields > .signal-level { flex-basis: 115px; max-width: 150px; }
  .signal-level span { display: flex; align-items: center; gap: 5px; min-height: 28px; }
  .signal-level output { min-width: 27px; text-align: right; font-variant-numeric: tabular-nums; }
  .option-row { margin-top: 8px; }
  .voice-row { margin-bottom: 6px; }
  .voice-row > label { display: flex; align-items: center; gap: 6px; }
  .voice-field { flex: 1 1 200px; min-width: 0; }

  label { font-size: 11px; color: var(--ui-text-muted, #aaa); }

  .time-field { display: inline-flex; align-items: center; gap: 5px; }
  .days { display: flex; flex-wrap: wrap; gap: 2px; }

  .resume-row { margin-top: 8px; color: var(--ui-text-muted, #aaa); }
  .error { margin: 6px 0; color: var(--ui-error-text, #ffb3a7); font-size: 12px; }
  @media (max-width: 480px) { .phase { order: 3; flex-basis: 100%; } .timer-fields > label { max-width: none; } }
</style>
