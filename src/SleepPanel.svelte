<script lang="ts">
  import { onDestroy } from "svelte";
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { defaultSleepSettings, defaultSpeechSettings, validSleepSettings, validSpeechSettings, type SleepCommand, type SleepSettings, type SleepState, type SpeechSettings, type TimeWindow } from "./sleep";
  import { formatTime } from "./playback";
  import { releasePointerFocus } from "./pointer-input";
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
  const phase = $derived(({ idle: text("Off", "Выключен"), countdown: text("First delay", "До первого сигнала"), signal: text("Signal", "Сигнал"), repeat: text("Next signal", "До следующего сигнала"), paused: text("Waiting", "Ожидание"), expired: text("Paused", "Пауза") })[sleepState.phase]);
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
    const draftSettings = $state.snapshot(settings), draftSpeech = $state.snapshot(speech);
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
      <button type="button" class:active={panel === "timer"} aria-pressed={panel === "timer"} onclick={() => panel = "timer"} onpointerup={releasePointerFocus}><Icon name="moon" />{text("Timer", "Таймер")}</button>
      <button type="button" class:active={panel === "speech"} aria-pressed={panel === "speech"} onclick={() => panel = "speech"} onpointerup={releasePointerFocus}><Icon name="clock" />{text("Time", "Время")}</button>
    </nav>
    <span class="phase" aria-live="polite">{phase}{!["idle", "expired"].includes(sleepState.phase) ? ` · ${formatTime(sleepState.totalRemainingSeconds ?? sleepState.remainingSeconds)}` : ""}</span>
    <div class="actions">
      <button type="button" class="icon-button start" title={text("Start or restart timer", "Включить или перезапустить таймер")} aria-label={text("Start or restart timer", "Включить или перезапустить таймер")} disabled={busy || !sleepState.mediaId} onclick={() => action({ type: "start" }, true)} onpointerup={releasePointerFocus}><Icon name="play" /></button>
      <button type="button" class="icon-button" title={text("Stop timer", "Выключить таймер")} aria-label={text("Stop timer", "Выключить таймер")} disabled={busy || sleepState.phase === "idle"} onclick={() => action({ type: "stop" })} onpointerup={releasePointerFocus}><Icon name="stop" /></button>
      <button type="button" class="icon-button" title={text("I am awake", "Я не сплю")} aria-label={text("I am awake", "Я не сплю")} disabled={busy || ["idle", "expired"].includes(sleepState.phase)} onclick={() => action({ type: "respond" }, true)} onpointerup={releasePointerFocus}><Icon name="check" /></button>
    </div>
    {#if saving}<span class="saving" role="status">{text("Saving…", "Сохранение…")}</span>{/if}
  </div>
  {#if failure || sleepState.error}<p role="alert" class="error">{failure || (sleepState.error.includes(" / ") ? sleepState.error.split(" / ")[russian ? 1 : 0] : sleepState.error)}</p>{/if}
  <form oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save().catch(report); }}>
    {#if panel === "timer"}
      <div class="timer-fields">
        <label title={text("Delay to first signal", "Задержка до первого сигнала")}>{text("First, min", "Первый, мин")}<input type="number" min="1" max="240" step="1" required bind:value={settings.firstMinutes} /></label>
        <label title={text("Delay between signals", "Задержка между сигналами")}>{text("Repeat, min", "Повтор, мин")}<input type="number" min="1" max="60" step="1" required bind:value={settings.repeatMinutes} /></label>
        <label title={text("Repeats after the first signal", "Повторов после первого сигнала")}>{text("Repeats", "Повторов")}<input type="number" min="0" max="10" step="1" required bind:value={settings.repeats} /></label>
        <label>{text("Signal, sec", "Сигнал, с")}<input type="number" min="1" max="30" step="1" required bind:value={settings.signalSeconds} /></label>
        <label class="signal-level">{text("Level", "Уровень")}<span><input aria-label={text("Signal level", "Уровень сигнала")} type="range" min="0" max="1" step="0.01" bind:value={settings.signalGain} /><output>{Math.round(settings.signalGain * 100)}%</output></span></label>
        <label title={text("Volume reduction per repeat", "Снижение громкости при повторе")}>{text("Quieter, %", "Тише на, %")}<input type="number" min="0" max="100" step="1" required bind:value={settings.reductionPercent} /></label>
        <label title={text("Response window after timer pauses", "Ожидание ответа после паузы таймера")}>{text("Wait, min", "Ожидание, мин")}<input type="number" min="0" max="30" step="1" required bind:value={settings.responseMinutes} /></label>
      </div>
      <div class="option-row">
        <label class="checkbox" title={text("Say minutes remaining once per minute", "Говорить оставшиеся минуты раз в минуту")}><input type="checkbox" bind:checked={settings.debugCountdown} /><Icon name="volume" />{text("Minute debug", "Отсчёт вслух")}</label>
        {#if sleepState.screenStateSupported}<label class="checkbox" title={text("Hold the delay while the screen is unlocked, including other apps", "Не отсчитывать задержку с разблокированным экраном, в том числе в других приложениях")}><input type="checkbox" bind:checked={settings.pauseWhileUnlocked} />{text("Count only when locked", "Считать только при блокировке")}</label>{/if}
        <label class="checkbox"><input type="checkbox" bind:checked={settings.schedule.enabled} />{text("Scheduled", "По времени")}</label>
        {#if settings.schedule.enabled}
          <label class="time-field">{text("From", "С")}<input type="time" required bind:value={settings.schedule.start} /></label>
          <label class="time-field">{text("To", "До")}<input type="time" required bind:value={settings.schedule.end} /></label>
          <div class="days" aria-label={text("Timer days", "Дни таймера")}>{#each days as day}<label class:checked={settings.schedule.days.includes(day)}><input type="checkbox" checked={settings.schedule.days.includes(day)} onchange={() => toggleDay(settings.schedule, day)} />{dayNames[day]}</label>{/each}</div>
        {/if}
      </div>
    {:else}
      <div class="voice-row">
        <label class="checkbox"><input type="checkbox" bind:checked={speech.enabled} />{text("Speak time", "Озвучивать время")}</label>
        <label class="interval-field">{text("Every, min", "Каждые, мин")}<input type="number" min="1" max="120" step="1" required bind:value={speech.intervalMinutes} /></label>
        <SegmentedControl label={text("Time format", "Формат времени")} value={speech.hourFormat} options={[{ value: 24, label: text("24 h", "24 ч") }, { value: 12, label: text("12 h", "12 ч") }]} onchange={value => { speech.hourFormat = value; edited(); }} />
        <label class="phrase-field">{text("Phrase", "Фраза")}<input title={text("Use {hour} and {minute}", "Используйте {hour} и {minute}")} required maxlength="256" bind:value={speech.phrase} /></label>
      </div>
      <div class="voice-row">
        <button type="button" class="icon-button" title={text("Refresh voices", "Обновить список голосов")} aria-label={text("Refresh voices", "Обновить список голосов")} disabled={busy} onclick={() => action({ type: "voices" })} onpointerup={releasePointerFocus}><Icon name="refresh" /></button>
        {#if languages.length}<label>{text("Language", "Язык")}<select bind:value={language} onchange={event => { language = event.currentTarget.value; speech.language = language || undefined; if (!language) speech.voice = "system-default"; else { const first = sleepState.voices.find(voice => voice.language.split("-")[0] === language); if (first) speech.voice = first.id; } }}><option value="">{text("Automatic", "Автоматически")}</option>{#each languages as item}<option value={item}>{item}</option>{/each}</select></label>{/if}
        <label class="voice-field">{text("Voice", "Голос")}<select bind:value={speech.voice}><option value="system-default">{text("Automatic", "Автоматически")}</option>{#if speech.voice !== "system-default" && !voices.some(voice => voice.id === speech.voice)}<option value={speech.voice}>{speech.voice}</option>{/if}{#each voices as voice}<option value={voice.id}>{voice.name} ({voice.language})</option>{/each}</select></label>
        <button type="button" class="icon-button" title={text("Test voice", "Проверить голос")} aria-label={text("Test voice", "Проверить голос")} disabled={busy} onclick={() => action({ type: "test-voice" }, true)} onpointerup={releasePointerFocus}><Icon name="volume" /></button>
      </div>
      <div class="option-row">
        <label class="checkbox"><input type="checkbox" bind:checked={speech.whilePaused} />{text("During pause", "На паузе")}</label>
        <label class="checkbox"><input type="checkbox" bind:checked={speech.schedule.enabled} />{text("Scheduled", "По времени")}</label>
        {#if speech.schedule.enabled}
          <label class="time-field">{text("From", "С")}<input type="time" required bind:value={speech.schedule.start} /></label>
          <label class="time-field">{text("To", "До")}<input type="time" required bind:value={speech.schedule.end} /></label>
          <div class="days" aria-label={text("Spoken time days", "Дни озвучивания")}>{#each days as day}<label class:checked={speech.schedule.days.includes(day)}><input type="checkbox" checked={speech.schedule.days.includes(day)} onchange={() => toggleDay(speech.schedule, day)} />{dayNames[day]}</label>{/each}</div>
        {/if}
      </div>
    {/if}
  </form>
  {#if sleepState.marker}
    <div class="resume-row"><Icon name="moon" /><button type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.time)} onpointerup={releasePointerFocus}>{text("Sleep start", "Начало сна")} {formatTime(sleepState.marker.time)}</button>{#if sleepState.marker.pausedAt !== null}<button type="button" disabled={!onseek} onclick={() => onseek?.(sleepState.marker!.pausedAt!)} onpointerup={releasePointerFocus}>{text("Pause", "Пауза")} {formatTime(sleepState.marker.pausedAt)}</button>{/if}</div>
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
  .phrase-field, .voice-field { flex: 1 1 200px; min-width: 0; }
  .phrase-field input, .voice-field select { width: 100%; min-width: 0; }
  .interval-field input { width: 54px; }
  label { font-size: 11px; color: var(--ui-text-muted, #aaa); }
  input:not([type="checkbox"]):not([type="range"]), select { box-sizing: border-box; min-height: 28px; padding: 4px 6px; background: var(--ui-control-surface, #242424); color: var(--ui-control-text, #ddd); border: none; border-radius: 4px; font: inherit; font-size: 12px; }
  input[type="number"] { width: 100%; min-width: 0; }
  input[type="range"] { width: 100%; min-width: 30px; accent-color: var(--ui-accent, #fec965); }
  input[type="checkbox"] { margin: 0; accent-color: var(--ui-accent, #fec965); }
  .checkbox, .time-field { display: inline-flex; align-items: center; gap: 5px; }
  .time-field input { width: 91px; }
  .days { display: flex; flex-wrap: wrap; gap: 2px; }
  .days label { position: relative; display: inline-flex; align-items: center; justify-content: center; height: 26px; min-width: 27px; padding: 0 3px; border-radius: 4px; cursor: pointer; }
  .days input { position: absolute; opacity: 0; width: 100%; height: 100%; inset: 0; cursor: pointer; }
  .days label.checked { background: var(--ui-subtle-surface, #29251c); color: var(--ui-accent, #fec965); }
  button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 28px; padding: 4px 7px; background: transparent; color: var(--ui-control-text, #ccc); border: none; border-radius: 4px; font-size: 12px; cursor: pointer; }
  .icon-button { width: 28px; padding: 4px; }
  button.start, nav button.active { color: var(--ui-accent, #fec965); background: var(--ui-subtle-surface, #29251c); }
  button:hover:where([data-ui-hover="true"] *):not(:disabled), .days label:hover { background: var(--ui-control-hover, #383838); }
  button:disabled { opacity: 0.4; cursor: default; }
  button:focus-visible, input:focus-visible, select:focus-visible, .days label:has(input:focus-visible) { outline: 2px solid var(--ui-accent, #fec965); outline-offset: 2px; }
  .resume-row { margin-top: 8px; color: var(--ui-text-muted, #aaa); }
  .resume-row button { font-size: 11px; min-height: 26px; }
  .error { margin: 6px 0; color: var(--ui-error-text, #ffb3a7); font-size: 12px; }
  @media (max-width: 480px) { .phase { order: 3; flex-basis: 100%; } .timer-fields > label { max-width: none; } .voice-row .checkbox { flex-basis: 100%; } }
</style>
