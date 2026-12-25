<script lang="ts">
  import { untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { desktopProfileFolder } from "./data-folder-client";
  import { encryptionMessage, type EncryptionDialogMode, type LibraryEncryptionRequest, type LibraryEncryptionState } from "./library-encryption";
  import { libraryEncryption } from "./library-encryption-client";

  /**
   * One window for every encryption action: the first-start choice, the password at start, and the actions of Settings.
   * `ondone` gets the new state after a completed action; after turning on it is called when the person has confirmed the recovery key. Without `onclose` the window cannot be closed.
   */
  let { mode: firstMode, initial, russian, ondone, onclose }: { mode: EncryptionDialogMode; initial: LibraryEncryptionState; russian: boolean; ondone: (state: LibraryEncryptionState) => void; onclose?: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let mode = $state<EncryptionDialogMode>(untrack(() => firstMode));
  let current = $state<LibraryEncryptionState>(untrack(() => initial));
  let password = $state(""), repeated = $state(""), existing = $state(""), recoveryText = $state("");
  let remember = $state(untrack(() => initial.remember));
  let busy = $state(false), problem = $state(""), copied = $state(false);
  /** Shown one time after turning on. The host does not keep it. */
  let recoveryKey = $state("");
  const newPassword = $derived(mode === "offer" || mode === "enable" || mode === "change" || mode === "recover");
  const mismatch = $derived(newPassword && repeated.length > 0 && password !== repeated);
  const ready = $derived(mode === "change" ? Boolean(existing && password && password === repeated) : mode === "recover" ? Boolean(recoveryText.trim() && password && password === repeated) : newPassword ? Boolean(password && password === repeated) : Boolean(password));
  // States in which the password alone does not help: the person must restore a file first.
  const blocked = $derived(current.status === "key-damaged" || current.status === "key-missing");
  const title = $derived(recoveryKey ? text("Recovery key", "Ключ восстановления") : mode === "offer" || mode === "enable" ? text("Encrypt the library?", "Зашифровать библиотеку?") : mode === "unlock" ? text("Library password", "Пароль библиотеки") : mode === "recover" ? text("New password with the recovery key", "Новый пароль по ключу восстановления") : mode === "disable" ? text("Turn encryption off?", "Выключить шифрование?") : mode === "change" ? text("Change password", "Смена пароля") : text("Remember on this device", "Запомнить на этом устройстве"));
  const stateText = $derived(current.status === "key-damaged" ? text(`The key file library.key in ${current.folder} is damaged, so the library stays closed and nothing is changed. Restore library.key from a copy of this folder, then start Shravanam again.`, `Файл ключа library.key в папке ${current.folder} повреждён, поэтому библиотека остаётся закрытой и ничего не меняется. Восстановите library.key из копии этой папки и запустите Shravanam снова.`)
    : current.status === "key-missing" ? text(`The library in ${current.folder} is encrypted, but its key file library.key is not there. The library stays closed and nothing is changed. Put library.key back from a copy of this folder, then start Shravanam again.`, `Библиотека в папке ${current.folder} зашифрована, но файла ключа library.key там нет. Библиотека остаётся закрытой, и ничего не меняется. Верните library.key из копии этой папки и запустите Shravanam снова.`)
    : current.status === "data-damaged" ? text(`The password is correct, but the file ${current.damagedFile} in ${current.folder} does not decrypt: it is damaged or belongs to another key. Nothing is changed and no new library is made. Restore this file from a copy, then type the password again.`, `Пароль верный, но файл ${current.damagedFile} в папке ${current.folder} не расшифровывается: он повреждён или относится к другому ключу. Ничего не изменено, новая библиотека не создаётся. Восстановите этот файл из копии и введите пароль снова.`)
    : "");

  function request(): LibraryEncryptionRequest {
    if (mode === "offer" || mode === "enable") return { type: "enable", password, remember: remember && current.rememberSupported };
    if (mode === "recover") return { type: "reset-password", recoveryKey: recoveryText, password };
    if (mode === "disable") return { type: "disable", password };
    if (mode === "change") return { type: "change-password", current: existing, next: password };
    if (mode === "remember") return { type: "remember", value: true, password };
    return { type: "unlock", password };
  }
  async function run(body: LibraryEncryptionRequest, complete = true) {
    if (busy) return;
    busy = true; problem = "";
    try {
      const reply = await libraryEncryption.request(body);
      const { recoveryKey: shownKey, ...next } = reply;
      current = next;
      password = repeated = existing = recoveryText = "";
      if (shownKey) recoveryKey = shownKey;
      // A file that does not decrypt keeps the window open with the reason.
      else if (complete && (body.type !== "unlock" && body.type !== "reset-password" || next.status === "unlocked" || next.status === "off")) ondone(next);
    } catch (error) { problem = encryptionMessage(error instanceof Error ? error.message : String(error), russian); }
    finally { busy = false; }
  }
  function submit(event: SubmitEvent) { event.preventDefault(); if (ready) void run(request()); }
  async function copyKey() {
    problem = "";
    try { await navigator.clipboard.writeText(recoveryKey); copied = true; }
    catch { problem = text("Cannot copy the recovery key. Select the text and copy it by hand.", "Не удалось скопировать ключ восстановления. Выделите текст и скопируйте его вручную."); }
  }
  async function openFolder() {
    problem = "";
    try { await desktopProfileFolder.open(); }
    catch { problem = text(`Cannot open the app data folder. Open it in the file manager: ${current.folder}`, `Не удалось открыть папку данных приложения. Откройте её в проводнике: ${current.folder}`); }
  }
  const close = $derived(onclose && !busy && !recoveryKey ? onclose : undefined);
</script>

<UiModalDialog {title} layoutKey="library-encryption" onclose={close}>
  <ErrorNotice message={problem} />
  {#if recoveryKey}
    <p><strong>{text("Write this key down or keep it in a password manager. It is shown only now.", "Запишите этот ключ или сохраните его в менеджере паролей. Он показывается только сейчас.")}</strong></p>
    <p class="recovery-key">{recoveryKey}</p>
    <p>{text("If you forget the password, this key sets a new one. Without the password and without this key nobody can open the library, and the data is lost.", "Если вы забудете пароль, этот ключ позволит задать новый. Без пароля и без этого ключа библиотеку не откроет никто, и данные будут потеряны.")}</p>
    {#if current.incomplete}<p>{text("Some library files are not encrypted yet because a write did not complete. Check free disk space, then start Shravanam again: it continues.", "Часть файлов библиотеки ещё не зашифрована, потому что запись не завершилась. Проверьте свободное место и запустите Shravanam снова: работа продолжится.")}</p>{/if}
    <small class="copy-status" aria-live="polite">{copied ? text("Copied", "Скопировано") : ""}</small>
  {:else}
    {#if stateText}<p>{stateText}</p>{/if}
    {#if mode === "offer" || mode === "enable"}
      <p>{text("Shravanam can keep your library (recordings list, positions, history, notes, bookmarks, queue) encrypted with your password. Media files and settings stay as they are.", "Shravanam может хранить библиотеку (список записей, позиции, историю, заметки, закладки, очередь) зашифрованной вашим паролем. Медиафайлы и настройки остаются как есть.")}</p>
    {:else if mode === "disable"}
      <p>{text("The library files are written back without encryption and the key file is removed. Type the password to confirm.", "Файлы библиотеки будут записаны без шифрования, а файл ключа удалён. Введите пароль для подтверждения.")}</p>
    {:else if mode === "remember"}
      <p>{text("The key is kept in the protected storage of your user account on this computer, so the password is not asked at start. Type the password to confirm.", "Ключ хранится в защищённом хранилище вашей учётной записи на этом компьютере, и пароль при запуске не спрашивается. Введите пароль для подтверждения.")}</p>
    {:else if mode === "recover"}
      <p>{text("Type the recovery key that was shown when encryption was turned on, then a new password.", "Введите ключ восстановления, который был показан при включении шифрования, затем новый пароль.")}</p>
    {/if}
    {#if !blocked}
    <form id="library-encryption-form" class="fields" onsubmit={submit}>
      {#if mode === "recover"}<UiTextInput type="text" spellcheck="false" autocomplete="off" autocapitalize="characters" maxlength={200} bind:value={recoveryText} aria-label={text("Recovery key", "Ключ восстановления")} placeholder={text("Recovery key: ABCDE-FGHJK-…", "Ключ восстановления: ABCDE-FGHJK-…")} />{/if}
      {#if mode === "change"}<UiTextInput type="password" autocomplete="current-password" maxlength={1024} bind:value={existing} aria-label={text("Current password", "Текущий пароль")} placeholder={text("Current password", "Текущий пароль")} />{/if}
      <UiTextInput type="password" autocomplete={newPassword ? "new-password" : "current-password"} maxlength={1024} bind:value={password} aria-label={newPassword ? text("New password", "Новый пароль") : text("Password", "Пароль")} placeholder={newPassword ? text("New password", "Новый пароль") : text("Password", "Пароль")} />
      {#if newPassword}<UiTextInput type="password" autocomplete="new-password" maxlength={1024} bind:value={repeated} aria-invalid={mismatch} aria-label={text("Repeat the password", "Повторите пароль")} placeholder={text("Repeat the password", "Повторите пароль")} />{/if}
      <small class="hint">{mismatch ? text("The two passwords are different.", "Пароли не совпадают.") : ""}</small>
      {#if mode === "offer" || mode === "enable"}
        {#if current.rememberSupported}
          <div class="remember"><span>{text("Remember on this device", "Запомнить на этом устройстве")}</span><UiSwitch text="" label={text("Remember on this device", "Запомнить на этом устройстве")} checked={remember} onchange={value => { remember = value; }} /></div>
        {:else}
          <p>{text("This computer has no protected storage for the key, so Shravanam asks for the password at each start.", "На этом компьютере нет защищённого хранилища для ключа, поэтому Shravanam спрашивает пароль при каждом запуске.")}</p>
        {/if}
      {/if}
    </form>
    {/if}
  {/if}
  {#snippet actions()}
    {#if recoveryKey}
      <UiButton label={text("Copy the key", "Копировать ключ")} text={text("Copy the key", "Копировать ключ")} onclick={copyKey} />
      <UiButton tone="primary" label={text("I saved the key", "Ключ сохранён")} text={text("I saved the key", "Ключ сохранён")} onclick={() => ondone(current)} />
    {:else if blocked}
      <UiButton label={text("Open folder", "Открыть папку")} text={text("Open folder", "Открыть папку")} onclick={openFolder} />
    {:else}
      {#if current.status === "data-damaged"}<UiButton label={text("Open folder", "Открыть папку")} text={text("Open folder", "Открыть папку")} onclick={openFolder} />{/if}
      {#if mode === "offer"}<UiButton label={text("Without encryption", "Без шифрования")} text={text("Without encryption", "Без шифрования")} disabled={busy} onclick={() => run({ type: "decline" })} />{/if}
      {#if mode === "unlock"}<UiButton label={text("Forgot password", "Забыли пароль")} text={text("Forgot password", "Забыли пароль")} disabled={busy} onclick={() => { mode = "recover"; problem = ""; password = repeated = ""; }} />{/if}
      {#if mode === "recover" && firstMode === "unlock"}<UiButton label={text("Back", "Назад")} text={text("Back", "Назад")} disabled={busy} onclick={() => { mode = "unlock"; problem = ""; password = repeated = recoveryText = ""; }} />{/if}
      {#if onclose}<UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={onclose} />{/if}
      <BusyButton {busy} label={text("Working…", "Выполняется…")}><UiButton type="submit" form="library-encryption-form" tone={mode === "disable" ? "danger" : "primary"} disabled={!ready || busy} label={mode === "offer" || mode === "enable" ? text("Encrypt", "Зашифровать") : mode === "unlock" ? text("Open", "Открыть") : mode === "disable" ? text("Turn off", "Выключить") : mode === "remember" ? text("Remember", "Запомнить") : text("Set password", "Задать пароль")} text={mode === "offer" || mode === "enable" ? text("Encrypt", "Зашифровать") : mode === "unlock" ? text("Open", "Открыть") : mode === "disable" ? text("Turn off", "Выключить") : mode === "remember" ? text("Remember", "Запомнить") : text("Set password", "Задать пароль")} /></BusyButton>
    {/if}
  {/snippet}
</UiModalDialog>

<style>
  .fields { display: grid; gap: 8px; min-width: 0; }
  .remember { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; }
  .recovery-key { margin: 0; padding: 8px; border-radius: 6px; background: var(--karatala-color-surface-subtle, transparent); overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
  /* Reserved lines: a message that appears here does not move the fields or the buttons. */
  .hint, .copy-status { display: block; min-height: 1.3em; color: var(--karatala-color-muted); }
</style>
