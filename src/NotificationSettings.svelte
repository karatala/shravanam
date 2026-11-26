<script lang="ts">
  import { onDestroy } from "svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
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
  const soundOptions = $derived([{ value: "brown" as const, label: text("Low", "Низкий"), title: text("Brown noise", "Низкий шум") }, { value: "white" as const, label: text("White", "Белый"), title: text("White noise", "Белый шум") }, { value: "tone" as const, label: text("Tone", "Тон") }]);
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
  <div class="heading"><h3>{text("Notifications", "Оповещения")}</h3><span role="status">{saving ? text("Saving…", "Сохранение…") : ""}</span></div>
  {#if sleepState.notificationSettingsSupported !== true}
    <p class="muted">{text("Update the application to configure event sounds and speech.", "Обновите приложение, чтобы настроить звуки и озвучивание событий.")}</p>
  {:else}
    <form oninput={edited} onchange={edited} onsubmit={event => { event.preventDefault(); void save(); }}>
      <table>
        <thead><tr><th scope="col">{text("Event", "Событие")}</th><th scope="col">{text("Sound", "Звук")}</th><th scope="col">{text("Voice", "Речь")}</th><th scope="col">{text("Phrase", "Фраза")}</th></tr></thead>
        <tbody>{#each notificationEvents as event (event)}
          <tr>
            <th scope="row">{labels[event]}</th>
            <td class="sound"><div class="sound-controls"><input type="checkbox" aria-label={`${labels[event]}: ${text("sound", "звук")}`} bind:checked={draft[event].sound} disabled={busy} /><SegmentedControl label={`${labels[event]}: ${text("sound type", "тип звука")}`} value={draft[event].soundId} options={soundOptions} disabled={busy || !draft[event].sound} onchange={value => { draft[event].soundId = value; edited(); }} /></div></td>
            <td class="speech"><label><input type="checkbox" aria-label={`${labels[event]}: ${text("speech", "озвучивание")}`} bind:checked={draft[event].speech} disabled={busy} /><span class="mobile-label">{text("Voice", "Речь")}</span></label></td>
            <td class="phrase"><input aria-label={`${labels[event]}: ${text("phrase", "фраза")}`} type="text" required={draft[event].speech} maxlength="256" bind:value={draft[event].text} disabled={busy} title={text("Use {minutes}, {hour} and {minute}", "Используйте {minutes}, {hour} и {minute}")} /></td>
          </tr>
        {/each}</tbody>
      </table>
      <p class="muted tokens">{text("{minutes}: total minutes left · {hour}:{minute}: current time", "{minutes}: всего минут до остановки · {hour}:{minute}: текущее время")}</p>
    </form>
  {/if}
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
</section>

<style>
  section { min-width: 0; }
  .heading { display: flex; align-items: center; gap: 8px; min-height: 28px; }
  h3 { margin: 0; font-size: 13px; }
  .heading span, .muted { color: var(--ui-text-muted); font-size: 11px; }
  table { width: 100%; border-collapse: collapse; text-align: left; }
  th, td { padding: 4px 5px; vertical-align: middle; }
  thead th { color: var(--ui-text-muted); font-size: 11px; font-weight: 400; }
  tbody th { font-size: 12px; font-weight: 400; width: 112px; }
  tbody tr:nth-child(odd) { background: var(--ui-subtle-surface); }
  .sound { width: 1%; white-space: nowrap; }
  .sound-controls { display: flex; align-items: center; gap: 6px; }
  .speech { width: 34px; text-align: center; }
  .speech label { display: inline-flex; align-items: center; gap: 4px; }
  .phrase { width: 100%; }
  .phrase input { width: 100%; box-sizing: border-box; min-width: 80px; min-height: 28px; padding: 4px 6px; background: var(--ui-control-surface); color: var(--ui-control-text); border: none; border-radius: 4px; font: inherit; font-size: 12px; }
  input[type="checkbox"] { margin: 0; accent-color: var(--ui-accent); }
  input:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
  .tokens { margin: 6px 0 0; }
  .mobile-label { display: none; }
  .error { color: var(--ui-error-text); font-size: 12px; margin: 6px 0; }
  @media (max-width: 620px) {
    table, tbody { display: block; }
    thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    tbody tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px; padding: 4px; }
    tbody th { grid-column: 1 / -1; width: auto; padding-bottom: 0; }
    th, td { padding: 2px; }
    .speech { width: auto; align-self: center; }
    .sound { width: auto; }
    .phrase { grid-column: 1 / -1; }
    .mobile-label { display: inline; font-size: 11px; color: var(--ui-text-muted); }
  }
</style>
