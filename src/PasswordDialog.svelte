<script lang="ts" module>
  /** `set`: the first password. `recover`: the recovery key, with a new password when `resets` is set. */
  export type PasswordMode = "set" | "unlock" | "recover" | "change" | "remember";
  export type PasswordValues = { mode: PasswordMode; password: string; existing: string; recoveryKey: string; remember: boolean };
</script>
<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { encryptionMessage } from "./library-encryption";

  /**
   * One window for every password action. `submit` sends the values and gives the recovery key when there is a new one; then the window shows it until the person confirms it.
   * Without `onclose` the window cannot be closed.
   */
  let { mode: firstMode, titles, details = {}, russian, resets = true, remember: savedRemember = false, rememberSupported = false, submit, ondone, onclose, children }: {
    mode: PasswordMode; titles: Partial<Record<PasswordMode, string>>; details?: Partial<Record<PasswordMode, string>>; russian: boolean; resets?: boolean; remember?: boolean; rememberSupported?: boolean;
    submit: (values: PasswordValues) => Promise<string | undefined>; ondone: () => void; onclose?: () => void; children?: Snippet;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let mode = $state<PasswordMode>(untrack(() => firstMode));
  let password = $state(""), repeated = $state(""), existing = $state(""), recoveryText = $state("");
  let remember = $state(untrack(() => savedRemember));
  let busy = $state(false), problem = $state(""), copied = $state(false);
  let recoveryKey = $state("");
  const asksPassword = $derived(mode !== "recover" || resets), newPassword = $derived(asksPassword && ["set", "change", "recover"].includes(mode));
  const mismatch = $derived(newPassword && repeated.length > 0 && password !== repeated);
  const ready = $derived((!asksPassword || Boolean(password)) && (!newPassword || password === repeated) && (mode !== "change" || Boolean(existing)) && (mode !== "recover" || Boolean(recoveryText.trim())));
  const actionLabel = $derived(mode === "unlock" || mode === "recover" && !resets ? text("Open", "Открыть") : mode === "remember" ? text("Remember", "Запомнить") : text("Set password", "Задать пароль"));
  function show(next: PasswordMode) { mode = next; problem = ""; password = repeated = existing = recoveryText = ""; }
  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    busy = true; problem = "";
    try {
      const shown = await submit({ mode, password, existing, recoveryKey: recoveryText, remember: remember && rememberSupported });
      password = repeated = existing = recoveryText = "";
      if (shown) recoveryKey = shown; else ondone();
    } catch (error) { problem = encryptionMessage(error instanceof Error ? error.message : String(error), russian); }
    finally { busy = false; }
  }
  async function copyKey() {
    problem = "";
    try { await navigator.clipboard.writeText(recoveryKey); copied = true; }
    catch { problem = text("Cannot copy the recovery key. Select the text and copy it by hand.", "Не удалось скопировать ключ восстановления. Выделите текст и скопируйте его вручную."); }
  }
  const close = $derived(onclose && !busy && !recoveryKey ? onclose : undefined);
</script>

<UiModalDialog title={recoveryKey ? text("Recovery key", "Ключ восстановления") : titles[mode] ?? ""} layoutKey="library-password" onclose={close}>
  <ErrorNotice message={problem} />
  {#if recoveryKey}
    <p><strong>{text("Write this key down or keep it in a password manager. It is shown only now.", "Запишите этот ключ или сохраните его в менеджере паролей. Он показывается только сейчас.")}</strong></p>
    <p class="recovery-key">{recoveryKey}</p>
    <p>{text("If you forget the password, this key sets a new one. Without the password and without this key nobody can read the encrypted library in the folder.", "Если вы забудете пароль, этот ключ позволит задать новый. Без пароля и без этого ключа зашифрованную библиотеку в папке не прочитает никто.")}</p>
    <small class="copy-status" aria-live="polite">{copied ? text("Copied", "Скопировано") : ""}</small>
  {:else}
    {@render children?.()}
    {#if details[mode]}<p>{details[mode]}</p>{/if}
    <form id="password-form" class="fields" onsubmit={send}>
      {#if mode === "recover"}<UiTextInput type="text" spellcheck="false" autocomplete="off" autocapitalize="characters" maxlength={200} bind:value={recoveryText} aria-label={text("Recovery key", "Ключ восстановления")} placeholder={text("Recovery key: ABCDE-FGHJK-…", "Ключ восстановления: ABCDE-FGHJK-…")} />{/if}
      {#if mode === "change"}<UiTextInput type="password" autocomplete="current-password" maxlength={1024} bind:value={existing} aria-label={text("Current password", "Текущий пароль")} placeholder={text("Current password", "Текущий пароль")} />{/if}
      {#if asksPassword}<UiTextInput type="password" autocomplete={newPassword ? "new-password" : "current-password"} maxlength={1024} bind:value={password} aria-label={newPassword ? text("New password", "Новый пароль") : text("Password", "Пароль")} placeholder={newPassword ? text("New password", "Новый пароль") : text("Password", "Пароль")} />{/if}
      {#if newPassword}<UiTextInput type="password" autocomplete="new-password" maxlength={1024} bind:value={repeated} aria-invalid={mismatch} aria-label={text("Repeat the password", "Повторите пароль")} placeholder={text("Repeat the password", "Повторите пароль")} />{/if}
      <small class="hint">{mismatch ? text("The two passwords are different.", "Пароли не совпадают.") : ""}</small>
      {#if rememberSupported && (mode === "set" || mode === "unlock")}<div class="remember"><span>{text("Remember on this device", "Запомнить на этом устройстве")}</span><UiSwitch text="" label={text("Remember on this device", "Запомнить на этом устройстве")} checked={remember} onchange={value => { remember = value; }} /></div>{/if}
    </form>
  {/if}
  {#snippet actions()}
    {#if recoveryKey}
      <UiButton size="medium" label={text("Copy the key", "Копировать ключ")} text={text("Copy the key", "Копировать ключ")} onclick={copyKey} />
      <UiButton size="medium" tone="primary" label={text("I saved the key", "Ключ сохранён")} text={text("I saved the key", "Ключ сохранён")} onclick={ondone} />
    {:else}
      {#if mode === "unlock"}<UiButton size="medium" label={text("Forgot password", "Забыли пароль")} text={text("Forgot password", "Забыли пароль")} disabled={busy} onclick={() => show("recover")} />{/if}
      {#if mode === "recover" && firstMode === "unlock"}<UiButton size="medium" label={text("Back", "Назад")} text={text("Back", "Назад")} disabled={busy} onclick={() => show("unlock")} />{/if}
      {#if onclose}<UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={onclose} />{/if}
      <BusyButton {busy} label={text("Working…", "Выполняется…")}><UiButton size="medium" type="submit" form="password-form" tone="primary" disabled={!ready || busy} label={actionLabel} text={actionLabel} /></BusyButton>
    {/if}
  {/snippet}
</UiModalDialog>

<style>
  .fields { display: grid; gap: var(--app-space-2); min-width: 0; }
  .remember { display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-2); min-height: var(--karatala-row-single); }
  .recovery-key { margin: 0; padding: 8px; border-radius: 6px; background: var(--karatala-color-surface-subtle, transparent); overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
  /* Reserved lines: a message that appears here does not move the fields or the buttons. */
  .hint, .copy-status { display: block; min-height: 1.3em; color: var(--karatala-color-muted); }
</style>
