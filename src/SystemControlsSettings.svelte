<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiHotkeyHint from "@karatala/ui-rachana/UiHotkeyHint.svelte";
  import UiKeycap from "@karatala/ui-rachana/UiKeycap.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { capturedSystemShortcut, systemShortcut, systemShortcutActions, validSystemControlSettings, normalizedSystemControlSettings, type SystemControlSettings, type SystemShortcutAction } from "./system-controls";
  import type { SystemControlsState } from "./playback";
  import { registerApplicationWriter } from "./application-writes";

  let { state: controlState, russian = false, onsave }: { state: SystemControlsState; russian?: boolean; onsave: (settings: SystemControlSettings) => Promise<SystemControlSettings | undefined> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const labels = $derived({ toggle: text("Play/Pause", "Пауза"), back: text("Back", "Назад"), forward: text("Forward", "Вперёд"), open: text("Open window", "Открыть окно") });
  let drafts = $state<Record<SystemShortcutAction, string>>({ toggle: "", back: "", forward: "", open: "" });
  let loaded = "", dirty = $state(false), saving = $state(false), failure = $state(""), listening = $state<SystemShortcutAction | null>(null);
  let host = $state<HTMLElement>();
  let pending: Promise<void> | undefined;
  let retry = $state<() => Promise<void>>();
  $effect(() => {
    const serialized = JSON.stringify(controlState.settings.shortcuts);
    if (!dirty && !saving && loaded !== serialized) {
      loaded = serialized;
      for (const action of systemShortcutActions) drafts[action] = controlState.settings.shortcuts.find(shortcut => shortcut.action === action)?.key ?? "";
    }
  });
  onDestroy(registerApplicationWriter(async () => { await pending; if (dirty) throw new Error(text("Resolve the system control settings error before continuing.", "Исправьте ошибку в настройках системного управления перед продолжением.")); }));
  async function focusShortcut() { host?.dispatchEvent(new CustomEvent("notice-source", { bubbles: true })); await tick(); host?.querySelector<HTMLButtonElement>("[data-system-shortcut]")?.focus(); }
  function save(mediaEnabled = controlState.settings.mediaEnabled, includeDrafts = true): Promise<void> {
    if (pending) return pending;
    const shortcuts = includeDrafts ? systemShortcutActions.filter(action => drafts[action].trim()).map(action => ({ action, key: drafts[action].trim() })) : controlState.settings.shortcuts;
    const selected = { mediaEnabled, shortcuts };
    retry = undefined;
    if (!validSystemControlSettings(selected)) {
      const invalid = shortcuts.find(shortcut => !systemShortcut(shortcut));
      failure = invalid ? text(`Cannot use “${invalid.key}”. Use Ctrl, Alt or Super with a letter, number, arrow or function key, for example Ctrl+Alt+P.`, `Не подходит «${invalid.key}». Добавьте Ctrl, Alt или Super к букве, цифре, стрелке или F-клавише, например Ctrl+Alt+P.`) : text("Each shortcut must be different. Clear or change the repeated combination.", "Сочетания должны различаться. Очистите или измените повторяющееся сочетание.");
      return Promise.resolve();
    }
    saving = true; listening = null; failure = "";
    const expected = normalizedSystemControlSettings(selected);
    pending = Promise.resolve().then(() => onsave(selected)).then(saved => {
      if (!saved || JSON.stringify(normalizedSystemControlSettings(saved)) !== JSON.stringify(expected)) throw new Error();
      if (includeDrafts) { dirty = false; loaded = ""; }
    }).catch(() => {
      failure = text("System control settings could not be saved.", "Не удалось сохранить системное управление.");
      retry = () => save(mediaEnabled, includeDrafts);
    }).finally(() => { pending = undefined; saving = false; });
    return pending;
  }
  function capture(event: KeyboardEvent) {
    const action = listening;
    if (!action) return;
    if (event.code === "Tab") { listening = null; return; }
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.code === "Escape") { listening = null; return; }
    if (event.repeat || event.isComposing) return;
    if (["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight"].includes(event.code)) return;
    const key = capturedSystemShortcut(event);
    if (key) { drafts[action] = key; dirty = true; listening = null; void save(); }
    else failure = text("Hold Ctrl, Alt or Super with the key. Press Escape to cancel.", "Удерживайте Ctrl, Alt или Super вместе с клавишей. Escape отменяет запись.");
  }
  function listen(action: SystemShortcutAction) { listening = listening === action ? null : action; }
</script>

<svelte:window onkeydowncapture={capture} onblur={() => listening = null} onpointerdowncapture={event => { if (listening && event.target instanceof Element && !event.target.closest("[data-system-shortcut]")) listening = null; }} />
<section bind:this={host} aria-label={text("System controls", "Системное управление")} data-shortcut-recording={listening ? "" : undefined} data-application-menu={listening ? "" : undefined}>
  <div class="toolbar">
    <h3>{text("System controls", "Системное управление")}</h3><span class="spacer"></span>
    <UiHelp label={text("System controls help", "Справка о системном управлении")} sections={[
      { title: text("Media keys", "Медиаклавиши"), text: text("Control playback with system media keys or a headset. Previous and Next use your seek intervals. Screen and volume observation continues when media keys are turned off.", "Системные кнопки и гарнитура управляют воспроизведением. Предыдущий и следующий используют интервалы перемотки. Наблюдение экрана и громкости работает и при выключенных медиаклавишах.") },
      { title: text("Global shortcuts", "Глобальные сочетания"), text: text("Press a shortcut slot and enter a combination to save it. Clear removes the binding immediately. On Wayland the desktop may ask for permission.", "Нажмите на поле и введите сочетание, чтобы сохранить его. Кнопка очистки сразу снимает назначение. В Wayland может появиться запрос разрешения.") },
      ...(controlState.capabilities && (!controlState.capabilities.screenLock || !controlState.capabilities.displayPower) ? [{ title: text("Sleep countdown", "Отсчёт сна"), text: text("This desktop session cannot confirm both screen lock and display power reliably. The sleep countdown waits for these states.", "Эта сессия не может надёжно подтвердить блокировку и выключение экрана. Отсчёт сна ждёт этих состояний.") }] : [])
    ]} />
  </div>
  <div class="setting-row natural"><span>{text("OS media keys", "Системные медиаклавиши")}</span><UiSwitch text="" checked={controlState.settings.mediaEnabled} disabled={saving} label={text("OS media keys", "Системные медиаклавиши")} onchange={value => { void save(value, false); }} /></div>
  <div class="shortcuts" role="group" aria-label={text("Global shortcuts", "Глобальные сочетания")}>
    {#each systemShortcutActions as action}
      <div class="shortcut">
        <span class="shortcut-label">{labels[action]}</span>
        <div class="shortcut-binding"><UiButton data-system-shortcut variant="text" style="width:auto;max-width:100%;height:auto;min-height:28px" label={(listening === action ? text("Press keys", "Нажмите клавиши") : text("Record shortcut", "Записать сочетание")) + ": " + labels[action]} active={listening === action} disabled={saving} onclick={() => listen(action)}>{#if listening === action}<UiKeycap text="…" tone="gray" />{:else if drafts[action]}<UiHotkeyHint value={drafts[action]} />{:else}<UiKeycap text="+" tone="gray" />{/if}</UiButton></div>
        <UiButton variant="icon" path={iconPaths.close} label={text("Clear shortcut", "Очистить сочетание") + ": " + labels[action]} disabled={saving || !drafts[action]} onclick={() => { drafts[action] = ""; listening = null; dirty = true; void save(); }} />
      </div>
    {/each}
  </div>
  <ErrorNotice message={failure || (controlState.error.split(" / ")[russian ? 1 : 0] ?? controlState.error)} action={retry ? { label: text("Retry", "Повторить"), run: retry } : { label: text("Settings", "Настройки"), run: focusShortcut }} />
</section>

<style>
  section { min-width: 0; }
  section { display: grid; gap: 4px; }
  .toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-block-start: 14px; }
  .spacer { flex: 1; }
  h3 { margin: 0; font-size: var(--ui-font-normal); font-weight: 600; color: var(--ui-text-muted); }
  /* The key slot and the clear icon together take the width of the General settings control column. */
  .shortcut { display: grid; grid-template-columns: minmax(68px, 1fr) calc(var(--settings-control-width, 180px) - 32px) 26px; align-items: center; gap: 6px; min-height: 34px; }
  .shortcuts { display: grid; gap: 4px; }
  .shortcut-label { overflow-wrap: anywhere; }
  .shortcut-binding { display: flex; justify-content: flex-end; min-width: 0; }
</style>
