<script lang="ts">
  import { localization } from "./localization";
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
  import HoldSegmentedControl from "./HoldSegmentedControl.svelte";
  import { defaultSleepSettings, defaultSpeechSettings, normalizedSpeechSettings, validSleepSettings, validSpeechSettings, type SleepCommand, type SleepSettings, type SleepState, type SpeechSettings, type TimeWindow } from "./sleep";
  import { formatTime } from "./playback";
  let { state: sleepState, oncommand, onseek, view = "timer" }: { view?: "timer" | "speech"; state: SleepState; oncommand: (command: SleepCommand) => Promise<unknown>; onseek?: (time: number) => void } = $props();
  const russian = $derived($localization.language === "ru");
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
  const weekdays = [1, 2, 3, 4, 5, 6, 0];
  const dayNames = $derived(russian ? ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"] : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
  const dayCaptions = $derived(russian ? ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  const dayOptions = weekdays.map(day => ({ value: day, label: dayNames[day], caption: dayCaptions[day] }));
  const phase = $derived(sleepState.waitingFor ? ({ lock: text("Waiting for screen off", "Ждёт выключения экрана"), playback: text("Waiting for playback", "Ждёт воспроизведения"), "screen-state": text("Lock state unavailable", "Блокировка не определена") })[sleepState.waitingFor] : ({ idle: text("Off", "Выключен"), countdown: text("First delay", "До первого сигнала"), signal: text("Signal", "Сигнал"), repeat: text("Next signal", "До следующего сигнала"), paused: text("Waiting", "Ожидание"), expired: text("Paused", "Пауза") })[sleepState.phase]);
  $effect(() => {
    if (!dirty && !saving) {
      const config = JSON.parse(configKey);
      const nextSpeech = normalizedSpeechSettings(validSpeechSettings(config.speech) ? config.speech : defaultSpeechSettings);
      settings = { ...defaultSleepSettings, ...config.settings };
      speech = nextSpeech;
      language = nextSpeech.language ?? "";
    }
  });
  onDestroy(registerApplicationWriter(async () => { if (dirty) await save(); await commands; if (dirty || busy) throw new Error(text("Save timer settings before updating.", "Сохраните настройки таймера перед обновлением.")); }));
  onDestroy(() => clearTimeout(saveTimer));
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
    const draftSettings = { ...$state.snapshot(settings), notifications: sleepState.settings.notifications };
    const draftSpeech = normalizedSpeechSettings({ ...$state.snapshot(speech), enabled: sleepState.speech.enabled, phrase: sleepState.speech.phrase });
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

{#snippet scheduleFields(schedule: TimeWindow, timer: boolean)}
  <div class="schedule-fields">
    <div class="schedule-line">
      <div class="schedule-switch">
        <UiCheckboxButton compact label={timer ? text("Start on schedule", "Запуск по расписанию") : text("Limit to schedule", "Только по расписанию")} checked={schedule.enabled} onchange={checked => { schedule.enabled = checked; edited(); }} />
      </div>
      {#if schedule.enabled}<div class="schedule-times">
        <div class="parameter-field"><span>{text("From", "С")}</span><UiTextInput type="time" aria-label={timer ? text("Timer from", "Таймер с") : text("Spoken time from", "Время озвучивания с")} required bind:value={schedule.start} /></div>
        <div class="parameter-field"><span>{text("To", "До")}</span><UiTextInput type="time" aria-label={timer ? text("Timer to", "Таймер до") : text("Spoken time to", "Время озвучивания до")} required bind:value={schedule.end} /></div>
      </div>{/if}
    </div>
    {#if schedule.enabled}
      <HoldSegmentedControl label={timer ? text("Timer days", "Дни таймера") : text("Spoken time days", "Дни озвучивания")} options={dayOptions} value={schedule.days} keepOne onchange={value => { schedule.days = value; edited(); }} />
    {/if}
  </div>
{/snippet}

<section aria-label={text("Sleep and spoken time", "Сон и озвучивание времени")}>
  <div class="toolbar">
    {#if view === "timer"}<UiButton label={timerEnabled ? text("Sleep timer on", "Таймер сна включён") : text("Sleep timer off", "Таймер сна выключен")} text={(timerEnabled ? text("Sleep on", "Сон включён") : text("Sleep off", "Сон выключен")) + (timerEnabled ? ` · ${formatTime(sleepState.totalRemainingSeconds ?? sleepState.remainingSeconds)}` : "")} title={phase + (saving ? ` · ${text("Saving…", "Сохранение…")}` : "")} path={iconPaths.moon} active={timerEnabled} disabled={busy || !sleepState.mediaId} onclick={() => action({ type: timerEnabled ? "stop" : "start" }, !timerEnabled)} />
    {:else}<UiButton label={clockEnabled ? text("Spoken time on", "Озвучивание времени включено") : text("Spoken time off", "Озвучивание времени выключено")} text={clockEnabled ? text("Time voice on", "Озвучивание включено") : text("Time voice off", "Озвучивание выключено")} path={iconPaths.clock} active={clockEnabled} disabled={busy} onclick={() => { const notifications = notificationPreferences(sleepState.settings, sleepState.speech, russian); notifications.clock.speech = !clockEnabled; void action({ type: "notifications", notifications }); }} />{/if}
  </div>
  {#if failure || sleepState.error}<ErrorNotice message={failure || (sleepState.error.includes(" / ") ? sleepState.error.split(" / ")[russian ? 1 : 0] : sleepState.error)} />{/if}
  <form oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save().catch(report); }}>
    {#if view === "timer"}
      <section class="settings-group" aria-labelledby="sleep-signal">
        <h3 id="sleep-signal">{text("Sleep signal", "Сигнал сна")}</h3>
        <div class="settings-fields">
          <div class="parameter-field"><span>{text("First signal after", "Первый сигнал через")}</span><UiNumberStepper label={text("Delay to first signal", "Задержка до первого сигнала")} value={settings.firstMinutes} min={1} max={240} step={1} field={{ required: true, oninput: event => { settings.firstMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
          <div class="parameter-field"><span>{text("Signal length", "Длительность")}</span><UiNumberStepper label={text("Signal length", "Длительность сигнала")} value={settings.signalSeconds} min={1} max={30} step={1} field={{ required: true, oninput: event => { settings.signalSeconds = event.currentTarget.valueAsNumber; } }} suffix={text("sec", "сек")} /></div>
          <div class="parameter-field"><span>{text("Signal volume", "Громкость")}</span><UiNumberStepper label={text("Signal volume", "Громкость сигнала")} value={Math.round(settings.signalGain * 100)} min={0} max={100} step={1} field={{ required: true, oninput: event => { settings.signalGain = event.currentTarget.valueAsNumber / 100; } }} suffix="%" /></div>
        </div>
      </section>
      <section class="settings-group" aria-labelledby="sleep-repeat">
        <h3 id="sleep-repeat">{text("Repeat before pausing", "Повторы до автопаузы")}</h3>
        <div class="settings-fields">
          <div class="parameter-field"><span>{text("Wait between signals", "Интервал между сигналами")}</span><UiNumberStepper label={text("Wait between signals", "Интервал между сигналами")} value={settings.repeatMinutes} min={1} max={60} step={1} field={{ required: true, oninput: event => { settings.repeatMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
          <div class="parameter-field"><span>{text("Extra signals", "Число повторов")}</span><UiNumberStepper label={text("Signals after the first", "Сигналов после первого")} value={settings.repeats} min={0} max={10} step={1} field={{ required: true, oninput: event => { settings.repeats = event.currentTarget.valueAsNumber; } }} /></div>
          <div class="parameter-field"><span>{text("Lower playback by", "Тише запись на")}</span><UiNumberStepper label={text("Lower playback volume per repeat", "Снижение громкости записи при каждом повторе")} value={settings.reductionPercent} min={0} max={100} step={1} field={{ required: true, oninput: event => { settings.reductionPercent = event.currentTarget.valueAsNumber; } }} suffix="%" /></div>
        </div>
      </section>
      <div class="parameter-row"><span>{text("Wait after automatic pause", "Ожидание после автопаузы")}</span><UiNumberStepper label={text("Wait after automatic pause", "Ожидание после автопаузы")} value={settings.responseMinutes} min={0} max={30} step={1} field={{ required: true, oninput: event => { settings.responseMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
      <section class="settings-group" aria-labelledby="sleep-schedule">
        <h3 id="sleep-schedule">{text("Active hours", "Часы работы")}</h3>
        {@render scheduleFields(settings.schedule, true)}
      </section>
    {:else}
      <section class="settings-group" aria-labelledby="voice-schedule">
        <h3 id="voice-schedule">{text("When to announce", "Когда озвучивать")}</h3>
        <div class="parameter-row"><span>{text("Announce every", "Озвучивать каждые")}</span><UiNumberStepper label={text("Announcement interval", "Интервал озвучивания")} value={speech.intervalMinutes} min={1} max={120} step={1} field={{ required: true, oninput: event => { speech.intervalMinutes = event.currentTarget.valueAsNumber; } }} suffix={text("min", "мин")} /></div>
        <div class="paused-option"><UiCheckboxButton compact label={text("Only while paused", "Только на паузе")} checked={speech.onlyWhilePaused} onchange={checked => { speech.onlyWhilePaused = checked; edited(); }} /></div>
        {@render scheduleFields(speech.schedule, false)}
      </section>
      <section class="settings-group" aria-labelledby="voice-presentation">
        <h3 id="voice-presentation">{text("How to announce", "Как озвучивать")}</h3>
        {#if languages.length}<div class="parameter-field language-field"><span>{text("Language", "Язык")}</span><UiSelect label={text("Language", "Язык")} bind:value={language} onchange={event => { language = event.currentTarget.value; speech.language = language || undefined; if (!language) speech.voice = "system-default"; else { const first = sleepState.voices.find(voice => voice.language.split("-")[0] === language); if (first) speech.voice = first.id; } }}><option value="">{text("Automatic", "Автоматически")}</option>{#each languages as item}<option value={item}>{item}</option>{/each}</UiSelect></div>{/if}
        <div class="voice-options">
          <div class="parameter-field format-field"><span>{text("Time format", "Формат времени")}</span><SegmentedControl label={text("Time format", "Формат времени")} value={speech.hourFormat} options={[{ value: 24, label: text("24 h", "24 ч") }, { value: 12, label: text("12 h", "12 ч") }]} onchange={value => { speech.hourFormat = value; edited(); }} /></div>
          <div class="parameter-field">
            <span>{text("Voice", "Голос")}</span>
            <div class="voice-control-row">
              <div class="voice-select"><UiSelect label={text("Voice", "Голос")} bind:value={speech.voice}><option value="system-default">{text("Automatic", "Автоматически")}</option>{#if speech.voice !== "system-default" && !voices.some(voice => voice.id === speech.voice)}<option value={speech.voice}>{speech.voice}</option>{/if}{#each voices as voice}<option value={voice.id}>{voice.name} ({voice.language})</option>{/each}</UiSelect></div>
              <UiButton label={text("Refresh voices", "Обновить список голосов")} type="button" disabled={busy} onclick={() => action({ type: "voices" })} variant="icon" path={iconPaths.refresh} />
            </div>
          </div>
        </div>
        <div class="voice-test">
          <UiButton label={text("Test voice", "Проверить голос")} text={text("Test voice", "Проверить голос")} filled type="button" disabled={busy} onclick={() => action({ type: "test-voice" }, true)} path={iconPaths.volume} />
        </div>
      </section>
    {/if}
  </form>
  {#if view === "timer" && sleepState.marker}
    <div class="resume-row"><Icon name="moon" /><UiButton label={String(text("Sleep start", "Начало сна")) + String(formatTime(sleepState.marker.time))} type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.time)} text={String(text("Sleep start", "Начало сна")) + String(formatTime(sleepState.marker.time))} />{#if sleepState.marker.pausedAt !== null}<UiButton label={String(text("Pause", "Пауза")) + String(formatTime(sleepState.marker.pausedAt))} type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.pausedAt!)} text={String(text("Pause", "Пауза")) + String(formatTime(sleepState.marker.pausedAt))} />{/if}</div>
  {/if}
</section>

<style>
  section { min-width: 0; max-width: 430px; }
  .toolbar, .voice-control-row, .resume-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
  .toolbar { margin-bottom: 6px; justify-content: flex-end; }
  form { display: grid; gap: 10px; }
  .settings-group { display: grid; min-width: 0; gap: 5px; }
  .settings-group h3 { margin: 0; font-size: 13px; font-weight: 600; }
  .settings-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 90px), 1fr)); align-items: end; gap: 5px 8px; }
  .parameter-field { display: grid; min-width: 0; gap: 3px; }
  .parameter-field > span, .parameter-row > span { font-size: 11px; color: var(--ui-text-muted, #aaa); }
  .parameter-row { display: grid; grid-template-columns: minmax(0, 1fr) min(112px, 48%); gap: 8px; align-items: center; }
  .voice-control-row { flex-wrap: nowrap; gap: 4px; }
  .voice-select { flex: 1; min-width: 0; }
  .voice-select :global(.ui-select), .language-field :global(.ui-select) { width: 100%; min-width: 0; }
  .voice-options { display: grid; align-items: end; gap: 8px; grid-template-columns: minmax(70px, 2fr) minmax(0, 3fr); }
  .voice-test { justify-self: end; }
  .format-field :global(.ui-segmented-group) { display: flex; width: 100%; }
  .format-field :global(.ui-segmented-button) { flex: 1; }
  .schedule-fields { display: grid; width: 100%; gap: 5px; container-type: inline-size; }
  .schedule-line { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: end; gap: 5px 8px; }
  .schedule-times { display: grid; min-width: 0; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  @container (max-width: 315px) { .schedule-line { grid-template-columns: minmax(0, 1fr); } }
  .resume-row { margin-top: 8px; color: var(--ui-text-muted, #aaa); }
</style>
