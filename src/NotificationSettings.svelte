<script lang="ts">
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { onDestroy } from "svelte";
  import { iconPaths } from "./icon-paths";
  import { defaultNotificationPreferences, notificationEvents, notificationPreferences, validNotificationPreferences, type NotificationEvent, type NotificationPreferences } from "./notifications";
  import type { SleepCommand, SleepState } from "./sleep";
  let { sleepState, oncommand, busy = false, russian = false }: { sleepState: SleepState; oncommand: (command: SleepCommand) => Promise<unknown>; busy?: boolean; russian?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let draft: NotificationPreferences = $state(defaultNotificationPreferences());
  let dirty = $state(false);
  let saving = $state(false);
  let failure = $state("");
  let revision = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let commands: Promise<unknown> = Promise.resolve();
  const savedKey = $derived(JSON.stringify(notificationPreferences(sleepState.settings, sleepState.speech, russian)));
  const labels = $derived<Record<NotificationEvent, string>>({ reset: text("Timer reset", "Сброс таймера"), signal: text("Sleep signal", "Проверка сна"), sleep: text("Auto pause", "Автопауза"), countdown: text("Minutes left", "Минут осталось"), clock: text("Time of day", "Текущее время"), bookmark: text("Bookmark", "Закладка"), pause: text("Pause", "Пауза"), rewind: text("Rewind", "Шаг назад") });
  const soundOptions = $derived([{ value: "brown" as const, label: text("Brown noise", "Низкий шум"), path: iconPaths.noise }, { value: "white" as const, label: text("White noise", "Белый шум"), path: iconPaths.whiteNoise }, { value: "tone" as const, label: text("Tone", "Тон"), path: iconPaths.tone }]);
  $effect(() => { if (!dirty && !saving) draft = JSON.parse(savedKey); });
  onDestroy(() => clearTimeout(saveTimer));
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
            <td class="sound"><UiSegmentedGroup label={`${labels[event]}: ${text("sound", "звук")}`} class="is-compact"><UiCheckboxButton compact label={`${labels[event]}: ${text("sound", "звук")}`} title={text("Sound on/off", "Включить звук")} checked={draft[event].sound} disabled={busy} onchange={checked => { draft[event].sound = checked; edited(); }} text="" />{#each soundOptions as sound (sound.value)}<UiSegmentedButton label={`${labels[event]}: ${sound.label}`} title={sound.label} path={sound.path} text={sound.label} labelMode="icons" active={draft[event].soundId === sound.value} disabled={busy || !draft[event].sound} onclick={() => { draft[event].soundId = sound.value; edited(); }} />{/each}</UiSegmentedGroup></td>
            <td class="speech"><UiCheckboxButton compact label={`${labels[event]}: ${text("speech", "озвучивание")}`} title={text("Speech on/off", "Включить озвучивание")} path={iconPaths.microphone} checked={draft[event].speech} disabled={busy} onchange={checked => { draft[event].speech = checked; edited(); }} text="" /></td>
            <td class="phrase"><div class="phrase-field"><UiTextInput aria-label={`${labels[event]}: ${text("phrase", "фраза")}`} type="text" required={draft[event].speech} maxlength={256} bind:value={draft[event].text} disabled={busy} title={text("Use {minutes}, {hour} and {minute}", "Используйте {minutes}, {hour} и {minute}")} /></div></td>
          </tr>
        {/each}</tbody>
      </table>
    </form>
  {/if}
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
</section>

<style>
  section { min-width: 0; width: 100%; }
  .heading { display: flex; align-items: center; gap: 8px; min-height: 28px; }
  h3 { margin: 0; font-size: 13px; }
  .heading span, .muted { color: var(--ui-text-muted); font-size: 11px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; text-align: left; }
  .event-column { width: 9rem; }
  .sound-column { width: 8rem; }
  .speech-column { width: 4rem; }
  th, td { padding: 3px 4px; vertical-align: middle; }
  thead th { color: var(--ui-text-muted); font-size: 11px; font-weight: 400; }
  tbody th { font-size: 12px; font-weight: 400; }

  .sound { white-space: nowrap; }
  .speech { text-align: center; }
  .phrase-field { min-width: 0; width: 100%; }

  .error { color: var(--ui-error-text); font-size: 12px; margin: 6px 0; }
  @media (max-width: 620px) {
    table, tbody { display: block; }
    colgroup { display: none; }
    thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    tbody tr { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 4px; padding: 4px 0; }
    tbody th { flex-basis: 100%; padding: 0; }
    th, td { min-width: 0; padding: 0; }
    .speech { align-self: center; }
    .phrase { flex: 1 1 115px; }
  }
</style>
