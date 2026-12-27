<script lang="ts">
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import ConfirmButton from "./ConfirmButton.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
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
  let { sleepState, oncommand, onvoiceSettings, busy = false, russian = false }: { sleepState: SleepState; oncommand: (command: SleepCommand) => Promise<unknown>; onvoiceSettings?: () => void; busy?: boolean; russian?: boolean } = $props();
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
  const lastChannels = new Map<NotificationEvent, { sound: boolean; speech: boolean }>();
  let eventOpen = $state<NotificationEvent | null>(null);
  let previewEvent = $state<NotificationEvent | null>(null);
  const voiceName = $derived(sleepState.voices.find(voice => voice.id === sleepState.speech.voice)?.name ?? text("Automatic", "Автоматически"));
  const savedKey = $derived(JSON.stringify(notificationPreferences(sleepState.settings, sleepState.speech, russian)));
  const labels = $derived<Record<NotificationEvent, string>>({ reset: text("Timer reset", "Сброс таймера"), signal: text("Sleep signal", "Проверка сна"), sleep: text("Auto pause", "Автопауза"), countdown: text("Minutes left", "Минут осталось"), clock: text("Time of day", "Текущее время"), bookmark: text("Bookmark", "Закладка"), pause: text("Pause", "Пауза"), rewind: text("Rewind", "Шаг назад") });
  const soundOptions = $derived([{ value: "brown" as const, label: text("Brown noise", "Низкий шум"), path: iconPaths.noise }, { value: "white" as const, label: text("White noise", "Белый шум"), path: iconPaths.whiteNoise }, { value: "tone" as const, label: text("Tone", "Тон"), path: iconPaths.tone }]);
  $effect(() => { if (!dirty && !saving) draft = JSON.parse(savedKey); });
  onDestroy(registerApplicationWriter(async () => { if (dirty) await save(); await commands; if (dirty || [...patternDrafts.values()].some(pattern => !validNotificationPattern(pattern))) throw new Error(text("Save valid notification settings before continuing.", "Сохраните допустимые настройки оповещений перед продолжением.")); }));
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
    void stopPreview();
    eventOpen = null;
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
      if (dirty || failure || request !== previewGeneration || patternEvent !== event && eventOpen !== event) return;
      previewEvent = event;
      previewing = true;
      await oncommand({ type: "test-notification", event });
      if (request !== previewGeneration) return;
      const seconds = draft[event].speech ? 30 : notificationPatternSeconds(draft[event].pattern ?? defaultNotificationPattern(event, draft[event].soundId, sleepState.settings.signalSeconds));
      previewTimer = setTimeout(() => { previewing = false; previewEvent = null; }, seconds * 1000 + 500);
    } catch { if (request === previewGeneration) { previewing = false; failure = text("Cannot play the notification. Check the audio output and retry.", "Не удалось проиграть оповещение. Проверьте вывод звука и повторите."); } }
    finally { if (request === previewGeneration) testing = false; }
  }
  async function stopPreview() {
    previewGeneration++; testing = false; clearTimeout(previewTimer);
    previewEvent = null;
    if (!previewing) return;
    previewing = false; previewEvent = null;
    try { await oncommand({ type: "stop-notification" }); }
    catch { failure = text("Cannot stop the preview. Check the player connection.", "Не удалось остановить пример. Проверьте подключение к плееру."); }
  }
  function setEventEnabled(event: NotificationEvent, enabled: boolean) {
    const item = draft[event];
    if (!enabled) {
      lastChannels.set(event, { sound: item.sound, speech: item.speech });
      item.sound = false; item.speech = false;
    } else {
      const previous = lastChannels.get(event) ?? defaultNotificationPreferences(russian)[event];
      item.sound = previous.sound || !previous.speech; item.speech = previous.speech;
    }
    edited();
  }
  function setChannel(event: NotificationEvent, channel: "sound" | "speech", enabled: boolean) {
    const item = draft[event];
    if (item.sound || item.speech) lastChannels.set(event, { sound: item.sound, speech: item.speech });
    item[channel] = enabled;
    if (item.sound || item.speech) lastChannels.set(event, { sound: item.sound, speech: item.speech });
    edited();
  }
  function kind(event: NotificationEvent) {
    const item = draft[event];
    if (item.sound) return { path: item.pattern ? iconPaths.effects : soundOptions.find(sound => sound.value === item.soundId)!.path, label: item.pattern ? text("Pattern", "Паттерн") : soundOptions.find(sound => sound.value === item.soundId)!.label };
    return { path: item.speech ? iconPaths.microphone : iconPaths.volume, label: item.speech ? text("Speech", "Озвучивание") : text("Off", "Выключено") };
  }
  function popupChanged(event: NotificationEvent, open: boolean) {
    if (open) eventOpen = event;
    else {
      if (eventOpen === event) eventOpen = null;
      if (previewEvent === event) void stopPreview();
    }
  }
  function openVoiceSettings() { void stopPreview(); eventOpen = null; onvoiceSettings?.(); }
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
  <SettingsGroup title={text("Events", "События")}>
  {#snippet help()}<UiHelp label={text("Notification help", "Справка об оповещениях")} sections={[{ title: text("Phrase variables", "Переменные фразы"), text: text("{minutes}: total minutes until pause. {hour}:{minute}: current time.", "{minutes}: всего минут до остановки. {hour}:{minute}: текущее время.") }, { title: text("Time of day", "Текущее время"), text: text("The spoken time is turned on and off in Voice and time. Its button here opens that section.", "Озвучивание времени включается и выключается в разделе «Голос и время». Его кнопка здесь открывает этот раздел.") }]} />{/snippet}
  {#snippet actions()}<span class="saving" role="status">{saving ? text("Saving…", "Сохранение…") : ""}</span>{/snippet}
  {#if sleepState.notificationSettingsSupported !== true}
    <p class="muted">{text("Update the application to configure event sounds and speech.", "Обновите приложение, чтобы настроить звуки и озвучивание событий.")}</p>
  {:else}
    <ul class="event-list" aria-label={text("Event notifications", "Оповещения о событиях")}>
      {#each notificationEvents as event (event)}
        <li class="event-row">
          {#if event === "clock" && onvoiceSettings}<UiButton class="clock-link" variant="icon" size="small" path={iconPaths.clock} active={draft.clock.sound || draft.clock.speech} label={(draft.clock.sound || draft.clock.speech ? text("Time of day is on", "Текущее время включено") : text("Time of day is off", "Текущее время выключено")) + text(". Turn it on or off in Voice and time", ". Включается в разделе «Голос и время»")} onclick={openVoiceSettings} />
          {:else}<UiCheckboxButton appearance="table" label={`${labels[event]}: ${text("enabled", "включено")}`} checked={draft[event].sound || draft[event].speech} disabled={busy} onchange={enabled => setEventEnabled(event, enabled)} text="" />{/if}
          <span class="event-name">{labels[event]}</span>
          <UiMiniPopup label={`${labels[event]}: ${text("settings", "настройки")}`} width={304} open={eventOpen === event} onopenchange={open => popupChanged(event, open)}>
            {#snippet trigger(props)}<UiButton size="medium" {...props} label={`${labels[event]}: ${text("settings", "настройки")}`} title={`${labels[event]} · ${kind(event).label}`} path={kind(event).path} variant="icon" disabled={busy} />{/snippet}
            <form class="event-settings" oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save(); }}>
              <div class="popup-heading"><strong>{labels[event]}</strong><span></span><UiButton size="medium" label={previewing && previewEvent === event ? text("Stop preview", "Остановить пример") : text("Preview notification", "Прослушать оповещение")} path={iconPaths[previewing && previewEvent === event ? "stop" : "play"]} variant="icon" disabled={busy || testing || saving || !sleepState.notificationPatternSupported || !draft[event].sound && !draft[event].speech} onclick={() => { if (previewing && previewEvent === event) void stopPreview(); else void preview(event); }} /></div>
              <div class="channel-row"><UiCheckboxButton compact label={`${labels[event]}: ${text("sound", "звук")}`} text={text("Sound", "Звук")} checked={draft[event].sound} disabled={busy} onchange={checked => setChannel(event, "sound", checked)} /><UiSegmentedGroup label={`${labels[event]}: ${text("sound type", "тип звука")}`} class="is-compact" hover="color">{#each soundOptions as sound (sound.value)}<UiSegmentedButton label={sound.label} path={sound.path} labelMode="icons" active={!draft[event].pattern && draft[event].soundId === sound.value} disabled={busy || !draft[event].sound} onclick={() => chooseSound(event, sound.value)} />{/each}</UiSegmentedGroup><UiButton size="medium" label={`${labels[event]}: ${text("Sound pattern", "Звуковой паттерн")}`} path={iconPaths.edit} active={!!draft[event].pattern} variant="icon" disabled={busy || !draft[event].sound || !sleepState.notificationPatternSupported} onclick={() => openPattern(event)} /></div>
              <div class="channel-row"><UiCheckboxButton compact label={`${labels[event]}: ${text("speech", "озвучивание")}`} text={text("Speech", "Речь")} checked={draft[event].speech} disabled={busy} onchange={checked => setChannel(event, "speech", checked)} /><span class="voice-name">{voiceName}</span>{#if onvoiceSettings}<UiButton size="medium" label={text("Voice settings", "Настройки голоса")} path={iconPaths.settings} variant="icon" onclick={openVoiceSettings} />{/if}</div>
              <UiTextInput aria-label={`${labels[event]}: ${text("phrase", "фраза")}`} placeholder={text("Phrase", "Фраза")} type="text" required={draft[event].speech} maxlength={256} bind:value={draft[event].text} disabled={busy} title={text("Use {minutes}, {hour} and {minute}", "Используйте {minutes}, {hour} и {minute}")} />
            </form>
          </UiMiniPopup>
        </li>
      {/each}
    </ul>
  {/if}
  </SettingsGroup>
  <ErrorNotice message={failure} />
  {#if patternEvent}<UiModalDialog title={`${labels[patternEvent]}: ${text("sound", "звук")}`} layoutKey="notification-pattern" onclose={() => { void stopPreview(); patternEvent = null; }}>
    <div class="pattern-header"><div class="parameter-field"><span>{text("Repeats", "Повторы")}</span><UiNumberStepper label={text("Pattern repeats", "Повторы паттерна")} min={1} max={16} value={patternDraft.repeats} field={numberField(value => { patternDraft.repeats = value; patternEdited(); })} /></div><output>{Math.round(notificationPatternSeconds(patternDraft) * 100) / 100} {text("sec", "сек")}</output><span></span><UiHelp label={text("Pattern help", "Справка о паттерне")} sections={[{ title: text("Sequence", "Последовательность"), text: text("Each step has a sound, duration and following pause. Repeats play the whole sequence. Total length is at most 30 seconds. A sleep-check sound stops when the configured signal interval ends.", "У каждого шага есть звук, длительность и пауза после него. Повторы проигрывают всю последовательность. Общая длительность до 30 секунд. Звук проверки сна прекращается по окончании заданной длительности сигнала.") }]} /><UiButton size="medium" label={previewing ? text("Stop preview", "Остановить пример") : text("Preview pattern", "Прослушать паттерн")} path={iconPaths[previewing ? "stop" : "play"]} variant="icon" disabled={!previewing && (testing || saving || !validNotificationPattern(patternDraft))} onclick={() => { if (previewing) void stopPreview(); else void preview(patternEvent!); }} /><ConfirmButton variant="icon" label={text("Default sound", "Исходный звук")} path={iconPaths.refresh} message={text("Replace this sequence with the default sound? The steps that you made are lost.", "Заменить эту последовательность исходным звуком? Сделанные шаги пропадут.")} confirm={text("Replace", "Заменить")} run={resetPattern} /></div>
    <ol class="pattern-steps">{#each patternDraft.steps as step, idx}
      <li><div class="step-heading"><span>{idx + 1}</span><UiSegmentedGroup label={text(`Step ${idx + 1} sound`, `Звук шага ${idx + 1}`)} class="is-compact" hover="color">{#each soundOptions as sound (sound.value)}<UiSegmentedButton label={sound.label} path={sound.path} labelMode="icons" active={step.soundId === sound.value} onclick={() => changeStep(idx, "soundId", sound.value)} />{/each}</UiSegmentedGroup><span class="step-spacer"></span><UiButton size="medium" label={text(`Remove step ${idx + 1}`, `Удалить шаг ${idx + 1}`)} path={iconPaths.close} variant="icon" disabled={patternDraft.steps.length === 1} onclick={() => { patternDraft.steps = patternDraft.steps.filter((_, stepIndex) => stepIndex !== idx); patternEdited(); }} /></div>
        <div class="step-values"><div class="parameter-field"><span>{text("Duration", "Длительность")}</span><UiNumberStepper label={text(`Step ${idx + 1} duration`, `Длительность шага ${idx + 1}`)} min={0.02} max={30} step={0.01} value={step.seconds} suffix={text("sec", "сек")} field={numberField(value => changeStep(idx, "seconds", value))} /></div><div class="parameter-field"><span>{text("Gap", "Пауза")}</span><UiNumberStepper label={text(`Step ${idx + 1} gap`, `Пауза шага ${idx + 1}`)} min={0} max={5} step={0.01} value={step.gapSeconds} suffix={text("sec", "сек")} field={numberField(value => changeStep(idx, "gapSeconds", value))} /></div>{#if step.soundId === "tone"}<div class="parameter-field"><span>{text("Pitch", "Тон")}</span><UiNumberStepper label={text(`Step ${idx + 1} frequency`, `Частота шага ${idx + 1}`)} min={20} max={3000} step={1} value={step.frequency} suffix="Hz" field={numberField(value => changeStep(idx, "frequency", value))} /></div>{/if}</div>
      </li>
    {/each}</ol>
    <div class="pattern-footer"><UiButton size="medium" label={text("Add step", "Добавить шаг")} path={iconPaths.plus} text={text("Step", "Шаг")} disabled={patternDraft.steps.length >= notificationPatternLimits.steps} onclick={() => { patternDraft.steps = [...patternDraft.steps, { soundId: "tone", seconds: 0.2, frequency: 440, gapSeconds: 0.1 }]; patternEdited(); }} /></div>
    <ErrorNotice message={patternFailure} />
  </UiModalDialog>{/if}
</section>

<style>
  section { min-width: 0; width: 100%; }
  .popup-heading, .channel-row, .pattern-header, .step-heading, .pattern-footer { display: flex; align-items: center; gap: var(--app-space-2); }
  .popup-heading > span, .step-spacer { flex: 1; }
  .saving, .muted, .voice-name { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .event-list { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--app-space-half); }
  .event-row { display: grid; grid-template-columns: max-content minmax(0, 1fr) max-content; align-items: center; gap: var(--app-space-2); min-height: var(--karatala-row-single); }
  .event-name { min-width: 0; overflow-wrap: anywhere; font-size: var(--ui-font-normal); line-height: 1.35; }
  .event-settings { display: grid; gap: var(--app-space-2); min-width: 0; margin: 0; }
  .popup-heading strong { min-width: 0; overflow-wrap: anywhere; font-size: var(--ui-font-normal); }
  .channel-row { min-width: 0; flex-wrap: wrap; }
  .voice-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .pattern-header { flex-wrap: wrap; }
  .pattern-header > span { flex: 1; }
  .parameter-field { display: grid; min-width: 0; gap: var(--app-space-1); color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .pattern-header .parameter-field { min-width: 90px; max-width: 120px; }
  .pattern-header output { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .pattern-steps { list-style: none; margin: var(--app-space-2) 0; padding: 0; display: grid; gap: var(--app-space-2); }
  .step-values { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: var(--app-space-2); }
  .step-heading > span:first-child { font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
</style>
