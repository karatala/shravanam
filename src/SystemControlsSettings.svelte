<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { capturedSystemShortcut, systemShortcut, systemShortcutActions, validSystemControlSettings, normalizedSystemControlSettings, type SystemControlSettings, type SystemShortcutAction } from "./system-controls";
  import type { SystemControlsState } from "./playback";
  import { registerApplicationWriter } from "./application-writes";

  let { state: controlState, russian = false, onsave }: { state: SystemControlsState; russian?: boolean; onsave: (settings: SystemControlSettings) => Promise<void> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const labels = $derived({ toggle: text("Play/Pause", "Пауза"), back: text("Back", "Назад"), forward: text("Forward", "Вперёд"), open: text("Open window", "Открыть окно") });
  let drafts = $state<Record<SystemShortcutAction, string>>({ toggle: "", back: "", forward: "", open: "" });
  let loaded = "", dirty = $state(false), saving = $state(false), failure = $state(""), listening = $state<SystemShortcutAction | null>(null);
  const fields: Partial<Record<SystemShortcutAction, HTMLInputElement>> = {};
  $effect(() => {
    const serialized = JSON.stringify(controlState.settings.shortcuts);
    if (!dirty && !saving && loaded !== serialized) {
      loaded = serialized;
      for (const action of systemShortcutActions) drafts[action] = controlState.settings.shortcuts.find(shortcut => shortcut.action === action)?.key ?? "";
    }
  });
  onDestroy(registerApplicationWriter(async () => { if (dirty || saving) throw new Error(text("Apply or clear the system shortcut changes before updating.", "Сохраните или отмените правки системных сочетаний перед обновлением.")); }));
  async function focusShortcut() { fields.toggle?.dispatchEvent(new CustomEvent("notice-source", { bubbles: true })); await tick(); fields.toggle?.focus(); }
  async function save(mediaEnabled = controlState.settings.mediaEnabled, includeDrafts = true) {
    if (saving) return;
    const shortcuts = includeDrafts ? systemShortcutActions.filter(action => drafts[action].trim()).map(action => ({ action, key: drafts[action].trim() })) : controlState.settings.shortcuts;
    const selected = { mediaEnabled, shortcuts };
    if (!validSystemControlSettings(selected)) {
      const invalid = shortcuts.find(shortcut => !systemShortcut(shortcut));
      failure = invalid ? text(`Cannot use “${invalid.key}”. Use Ctrl, Alt or Super with a letter, number, arrow or function key, for example Ctrl+Alt+P.`, `Не подходит «${invalid.key}». Добавьте Ctrl, Alt или Super к букве, цифре, стрелке или F-клавише, например Ctrl+Alt+P.`) : text("Each shortcut must be different. Clear or change the repeated combination.", "Сочетания должны различаться. Очистите или измените повторяющееся сочетание.");
      return;
    }
    saving = true; listening = null; failure = "";
    try {
      await onsave(selected);
      if (includeDrafts && JSON.stringify(normalizedSystemControlSettings(selected).shortcuts) === JSON.stringify(controlState.settings.shortcuts)) { dirty = false; loaded = ""; }
    } catch { failure = text("Cannot save system controls. Check the connection and apply again.", "Не удалось сохранить системное управление. Проверьте соединение и повторите сохранение."); }
    finally { saving = false; }
  }
  function capture(event: KeyboardEvent, action: SystemShortcutAction) {
    if (listening !== action) return;
    event.preventDefault(); event.stopPropagation();
    if (event.code === "Escape") { listening = null; return; }
    if (["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight"].includes(event.code)) return;
    const key = capturedSystemShortcut(event);
    if (key) { drafts[action] = key; dirty = true; listening = null; failure = ""; }
    else failure = text("Hold Ctrl, Alt or Super with the key. Press Escape to cancel.", "Удерживайте Ctrl, Alt или Super вместе с клавишей. Escape отменяет запись.");
  }
  async function listen(action: SystemShortcutAction) { listening = listening === action ? null : action; await tick(); if (listening) fields[action]?.focus(); }
</script>

<section aria-label={text("System controls", "Системное управление")}>
  <div class="toolbar">
    <h3>{text("System controls", "Системное управление")}</h3><span class="spacer"></span>
    <small role="status">{saving ? text("Saving…", "Сохранение…") : controlState.available ? text("Connected", "Подключено") : controlState.error ? text("Unavailable", "Недоступно") : text("Connecting…", "Подключение…")}</small>
    <UiHelp label={text("System controls help", "Справка о системном управлении")} sections={[
      { title: text("Media keys", "Медиаклавиши"), text: text("Use the OS Play/Pause and headset buttons. Previous and Next use your seek intervals. Turning this off removes Shravanam from OS media control; screen and volume observation still work. Global shortcuts are empty until you choose them. Type a combination or press Record, then Apply. Clear a field to remove its shortcut. On Wayland the desktop may ask for permission.", "Системные кнопки и гарнитура управляют воспроизведением. Предыдущий и следующий используют ваши интервалы перемотки. Выключение убирает Shravanam из системного управления; наблюдение экрана и громкости остаётся. Глобальных сочетаний нет, пока вы их не зададите. Введите сочетание или нажмите Запись, затем Применить. Пустое поле убирает сочетание. В Wayland может появиться системный запрос разрешения.") },
      ...(controlState.capabilities && (!controlState.capabilities.screenLock || !controlState.capabilities.displayPower) ? [{ title: text("Sleep countdown", "Отсчёт сна"), text: text("This desktop session cannot confirm both screen lock and display power reliably. The sleep countdown waits for these states.", "Эта сессия не может надёжно подтвердить блокировку и выключение экрана. Отсчёт сна ждёт этих состояний.") }] : [])
    ]} />
  </div>
  <div class="toolbar"><UiCheckboxButton checked={controlState.settings.mediaEnabled} disabled={saving} label={text("OS media keys", "Системные медиаклавиши")} onchange={value => { void save(value, false); }} /><span class="spacer"></span><UiButton label={text("Apply shortcuts", "Применить сочетания")} path={iconPaths.check} disabled={saving} onclick={() => { void save(); }}>{text("Apply", "Применить")}</UiButton></div>
  <form onsubmit={event => { event.preventDefault(); void save(); }}>
    {#each systemShortcutActions as action}
      <div class="shortcut">
        <label for={`system-shortcut-${action}`}>{labels[action]}</label>
        <UiTextInput id={`system-shortcut-${action}`} bind:input={fields[action]} value={drafts[action]} aria-label={labels[action]} placeholder={listening === action ? text("Press keys…", "Нажмите клавиши…") : text("No shortcut", "Не задано")} readonly={listening === action} disabled={saving} spellcheck={false} autocomplete="off" oninput={event => { drafts[action] = event.currentTarget.value; dirty = true; failure = ""; }} onkeydown={event => capture(event, action)} onblur={() => { if (listening === action) listening = null; }} />
        <UiButton variant="icon" path={iconPaths.edit} active={listening === action} label={text("Record shortcut", "Записать сочетание") + ": " + labels[action]} disabled={saving} onclick={() => { void listen(action); }} />
        <UiButton variant="icon" path={iconPaths.close} label={text("Clear shortcut", "Очистить сочетание") + ": " + labels[action]} disabled={saving || !drafts[action]} onclick={() => { drafts[action] = ""; dirty = true; failure = ""; }} />
      </div>
    {/each}
  </form>
  <ErrorNotice message={failure || (controlState.error.split(" / ")[russian ? 1 : 0] ?? controlState.error)} action={{ label: text("Settings", "Настройки"), run: focusShortcut }} />
</section>

<style>
  section{min-width:0}.toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0}.spacer{flex:1}h3{margin:0;font-size:13px}small{color:var(--ui-text-muted);font-size:11px}.shortcut{display:grid;grid-template-columns:minmax(68px,100px) minmax(0,1fr) auto auto;align-items:center;gap:5px;margin:5px 0}.shortcut label{font-size:12px;overflow-wrap:anywhere}form{max-width:640px}
  @media (max-width: 540px) { .shortcut { grid-template-columns: minmax(0, 1fr) auto auto; gap: 3px 5px; margin: 8px 0; } .shortcut label { grid-column: 1 / -1; } .toolbar:first-child { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px; } .toolbar:first-child h3 { grid-column: 1 / -1; } .toolbar:first-child .spacer { display: none; } }
</style>
