<script lang="ts">
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { onDestroy } from "svelte";
  import Icon from "./Icon.svelte";
  import { notificationPreferences } from "./notifications";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { defaultSleepSettings, defaultSpeechSettings, validSleepSettings, validSpeechSettings, type SleepCommand, type SleepSettings, type SleepState, type SpeechSettings, type TimeWindow } from "./sleep";
  import { formatTime } from "./playback";
  let { state: sleepState, oncommand, onseek, view = "timer" }: { view?: "timer" | "speech"; state: SleepState; oncommand: (command: SleepCommand) => Promise<unknown>; onseek?: (time: number) => void } = $props();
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
  const timerEnabled = $derived(!["idle", "expired"].includes(sleepState.phase));
  const clockEnabled = $derived(notificationPreferences(sleepState.settings, sleepState.speech, russian).clock.speech);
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
  onDestroy(registerApplicationWriter(async () => { if (dirty) await save(); await commands; if (dirty || busy) throw new Error(text("Save timer settings before updating.", "Сохраните настройки таймера перед обновлением.")); }));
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
    {#if view === "timer"}<UiButton label={timerEnabled ? text("Sleep timer on", "Таймер сна включён") : text("Sleep timer off", "Таймер сна выключен")} text={(timerEnabled ? text("Sleep on", "Сон включён") : text("Sleep off", "Сон выключен")) + (timerEnabled ? ` · ${formatTime(sleepState.totalRemainingSeconds ?? sleepState.remainingSeconds)}` : "")} title={phase + (saving ? ` · ${text("Saving…", "Сохранение…")}` : "")} path={iconPaths.moon} active={timerEnabled} disabled={busy || !sleepState.mediaId} onclick={() => action({ type: timerEnabled ? "stop" : "start" }, !timerEnabled)} />
    {:else}<UiButton label={clockEnabled ? text("Spoken time on", "Озвучивание времени включено") : text("Spoken time off", "Озвучивание времени выключено")} text={clockEnabled ? text("Time voice on", "Озвучивание включено") : text("Time voice off", "Озвучивание выключено")} path={iconPaths.clock} active={clockEnabled} disabled={busy} onclick={() => { const notifications = notificationPreferences(sleepState.settings, sleepState.speech, russian); notifications.clock.speech = !clockEnabled; void action({ type: "notifications", notifications }); }} />{/if}
  </div>
  {#if failure || sleepState.error}<ErrorNotice message={failure || (sleepState.error.includes(" / ") ? sleepState.error.split(" / ")[russian ? 1 : 0] : sleepState.error)} />{/if}
  <form oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save().catch(report); }}>
    {#if view === "timer"}
      <div class="timer-fields">
        <div class="parameter-field" title={text("Delay to first signal", "Задержка до первого сигнала")}><span>{text("First", "Первый")}</span><UiNumberStepper label={String(text("First, min", "Первый, мин"))} value={settings.firstMinutes} min={1} max={240} step={1} field={{ required: true, oninput: event => { settings.firstMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
        <div class="parameter-field" title={text("Delay between signals", "Задержка между сигналами")}><span>{text("Repeat", "Повтор")}</span><UiNumberStepper label={String(text("Repeat, min", "Повтор, мин"))} value={settings.repeatMinutes} min={1} max={60} step={1} field={{ required: true, oninput: event => { settings.repeatMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
        <div class="parameter-field" title={text("Repeats after the first signal", "Повторов после первого сигнала")}><span>{text("Repeats", "Повторов")}</span><UiNumberStepper label={String(text("Repeats", "Повторов"))} value={settings.repeats} min={0} max={10} step={1} field={{ required: true, oninput: event => { settings.repeats = event.currentTarget.valueAsNumber; } }} /></div>
        <div class="parameter-field"><span>{text("Signal", "Сигнал")}</span><UiNumberStepper label={String(text("Signal, sec", "Сигнал, с"))} value={settings.signalSeconds} min={1} max={30} step={1} field={{ required: true, oninput: event => { settings.signalSeconds = event.currentTarget.valueAsNumber; } }} suffix={text("sec", "сек")} /></div>
        <div class="parameter-field"><span>{text("Level", "Уровень")}</span><UiNumberStepper label={text("Signal level, %", "Уровень сигнала, %")} value={Math.round(settings.signalGain * 100)} min={0} max={100} step={1} field={{ required: true, oninput: event => { settings.signalGain = event.currentTarget.valueAsNumber / 100; } }} suffix="%" /></div>
        <div class="parameter-field" title={text("Volume reduction per repeat", "Снижение громкости при повторе")}><span>{text("Quieter", "Тише на")}</span><UiNumberStepper label={String(text("Quieter, %", "Тише на, %"))} value={settings.reductionPercent} min={0} max={100} step={1} field={{ required: true, oninput: event => { settings.reductionPercent = event.currentTarget.valueAsNumber; } }} suffix={"%"} /></div>
        <div class="parameter-field" title={text("Response window after timer pauses", "Ожидание ответа после паузы таймера")}><span>{text("Wait", "Ожидание")}</span><UiNumberStepper label={String(text("Wait, min", "Ожидание, мин"))} value={settings.responseMinutes} min={0} max={30} step={1} field={{ required: true, oninput: event => { settings.responseMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
      </div>
      <div class="option-row">
        <UiCheckboxButton compact label={String(text("Scheduled", "По времени"))} checked={settings.schedule.enabled} onchange={checked => { settings.schedule.enabled = checked; edited(); }} />
        {#if settings.schedule.enabled}
          <div class="parameter-field time-field"><span>{text("From", "С")}</span><UiTextInput type="time" aria-label={text("Timer from", "Таймер с")} required bind:value={settings.schedule.start} /></div>
          <div class="parameter-field time-field"><span>{text("To", "До")}</span><UiTextInput type="time" aria-label={text("Timer to", "Таймер до")} required bind:value={settings.schedule.end} /></div>
          <div class="days" aria-label={text("Timer days", "Дни таймера")}>{#each days as day}<UiCheckboxButton compact label={String(dayNames[day])} checked={(settings.schedule.days.includes(day))} onchange={checked => { toggleDay(settings.schedule, day); edited(); }} />{/each}</div>
        {/if}
      </div>
    {:else}
      <div class="voice-choice">
        <span class="field-caption">{text("Voice", "Голос")}</span>
        <div class="voice-control-row"><div class="voice-select"><UiSelect label={text("Voice", "Голос")} bind:value={speech.voice}><option value="system-default">{text("Automatic", "Автоматически")}</option>{#if speech.voice !== "system-default" && !voices.some(voice => voice.id === speech.voice)}<option value={speech.voice}>{speech.voice}</option>{/if}{#each voices as voice}<option value={voice.id}>{voice.name} ({voice.language})</option>{/each}</UiSelect></div>
          <UiButton label={text("Refresh voices", "Обновить список голосов")} type="button" title={text("Refresh voices", "Обновить список голосов")} disabled={busy} onclick={() => action({ type: "voices" })} variant="icon" path={iconPaths.refresh} />
          <UiButton label={text("Test voice", "Проверить голос")} type="button" title={text("Test voice", "Проверить голос")} disabled={busy} onclick={() => action({ type: "test-voice" }, true)} variant="icon" path={iconPaths.volume} />
        </div>
      </div>
      <div class="voice-options">
        <div class="parameter-field interval-field"><span>{text("Every", "Каждые")}</span><UiNumberStepper label={text("Every, min", "Каждые, мин")} value={speech.intervalMinutes} min={1} max={120} step={1} field={{ required: true, oninput: event => { speech.intervalMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
        <div class="parameter-field format-field"><span>{text("Format", "Формат")}</span><SegmentedControl label={text("Time format", "Формат времени")} value={speech.hourFormat} options={[{ value: 24, label: text("24 h", "24 ч") }, { value: 12, label: text("12 h", "12 ч") }]} onchange={value => { speech.hourFormat = value; edited(); }} /></div>
        {#if languages.length}<div class="parameter-field language-field"><span>{text("Language", "Язык")}</span><UiSelect label={text("Language", "Язык")} bind:value={language} onchange={event => { language = event.currentTarget.value; speech.language = language || undefined; if (!language) speech.voice = "system-default"; else { const first = sleepState.voices.find(voice => voice.language.split("-")[0] === language); if (first) speech.voice = first.id; } }}><option value="">{text("Automatic", "Автоматически")}</option>{#each languages as item}<option value={item}>{item}</option>{/each}</UiSelect></div>{/if}
      </div>
      <div class="option-row">
        <UiCheckboxButton compact label={text("During pause", "На паузе")} checked={speech.whilePaused} onchange={checked => { speech.whilePaused = checked; edited(); }} />
        <UiCheckboxButton compact label={text("Scheduled", "По времени")} checked={speech.schedule.enabled} onchange={checked => { speech.schedule.enabled = checked; edited(); }} />
      </div>
      {#if speech.schedule.enabled}<div class="schedule-fields">
        <div class="parameter-field time-field"><span>{text("From", "С")}</span><UiTextInput type="time" aria-label={text("Spoken time from", "Время озвучивания с")} required bind:value={speech.schedule.start} /></div>
        <div class="parameter-field time-field"><span>{text("To", "До")}</span><UiTextInput type="time" aria-label={text("Spoken time to", "Время озвучивания до")} required bind:value={speech.schedule.end} /></div>
        <div class="days" aria-label={text("Spoken time days", "Дни озвучивания")}>{#each days as day}<UiCheckboxButton compact label={String(dayNames[day])} checked={speech.schedule.days.includes(day)} onchange={checked => { toggleDay(speech.schedule, day); edited(); }} />{/each}</div>
      </div>{/if}
    {/if}
  </form>
  {#if view === "timer" && sleepState.marker}
    <div class="resume-row"><Icon name="moon" /><UiButton label={String(text("Sleep start", "Начало сна")) + String(formatTime(sleepState.marker.time))} type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.time)} text={String(text("Sleep start", "Начало сна")) + String(formatTime(sleepState.marker.time))} />{#if sleepState.marker.pausedAt !== null}<UiButton label={String(text("Pause", "Пауза")) + String(formatTime(sleepState.marker.pausedAt))} type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.pausedAt!)} text={String(text("Pause", "Пауза")) + String(formatTime(sleepState.marker.pausedAt))} />{/if}</div>
  {/if}
</section>

<style>
  section { min-width: 0; max-width: 56rem; }
  .toolbar, .option-row, .voice-control-row, .voice-options, .schedule-fields, .resume-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
  .toolbar { margin-bottom: 6px; justify-content: flex-end; }
  .timer-fields { display: flex; flex-wrap: wrap; align-items: end; gap: 5px 8px; }
  .parameter-field { display: grid; min-width: 0; gap: 3px; }
  .parameter-field > span, .field-caption { font-size: 11px; color: var(--ui-text-muted, #aaa); }
  .timer-fields > .parameter-field { flex: 1 0 100px; max-width: 112px; }
  .option-row { margin-top: 6px; }
  .voice-choice { display: grid; gap: 3px; min-width: 0; max-width: 100%; }
  .voice-control-row { flex-wrap: nowrap; }
  .voice-select { flex: 1; min-width: 0; }
  .voice-select :global(.ui-select), .language-field :global(.ui-select) { width: 100%; min-width: 0; }
  .voice-options { align-items: end; margin-top: 6px; }
  .interval-field { width: 112px; max-width: 100%; }
  .format-field { flex: 0 0 auto; }
  .language-field { width: 144px; max-width: 100%; }
  .schedule-fields { margin-top: 6px; align-items: end; }
  .time-field { width: 112px; max-width: 100%; }
  .days { display: flex; flex: 1 1 100%; flex-wrap: wrap; gap: 2px; }
  .resume-row { margin-top: 8px; color: var(--ui-text-muted, #aaa); }
  @media (max-width: 480px) { .timer-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 100px), 1fr)); } .timer-fields > .parameter-field { min-width: 0; max-width: none; } }
</style>
