<script lang="ts">
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import LibraryEncryptionDialog from "./LibraryEncryptionDialog.svelte";
  import { encryptionMessage, type EncryptionDialogMode, type LibraryEncryptionState } from "./library-encryption";
  import { libraryEncryption } from "./library-encryption-client";
  import { localization } from "./localization";

  /** Settings Data: turn library encryption on or off, change the password, use the recovery key and select "remember on this device". */
  let { active = false }: { active?: boolean } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const available = libraryEncryption.available();
  // The browser version says why it has no encryption. Android has no encryption yet and shows nothing.
  const browser = !available && !Capacitor.isNativePlatform();
  let current = $state<LibraryEncryptionState | null>(null);
  let dialog = $state<EncryptionDialogMode | null>(null);
  let problem = $state("");
  async function refresh() { try { current = await libraryEncryption.request({ type: "state" }); } catch { current = null; } }
  $effect(() => { if (active && available && !current) void refresh(); });
  async function setRemember(value: boolean) {
    problem = "";
    if (value && current?.status === "unlocked") { dialog = "remember"; return; }
    try { current = await libraryEncryption.request({ type: "remember", value }); }
    catch (error) { problem = encryptionMessage(error instanceof Error ? error.message : String(error), russian); }
  }
  const label = text("Library encryption", "Шифрование библиотеки");
</script>

{#if active && browser}
<section class="library-encryption" aria-label={label}>
  <h3>{label}</h3>
  <p class="note">{text("Not available in the browser version: the key file would lie beside the data in the same browser storage.", "В версии для браузера недоступно: файл ключа лежал бы рядом с данными в том же хранилище браузера.")}</p>
</section>
{/if}
{#if active && current}
<section class="library-encryption" aria-label={label}>
  <div class="heading"><h3>{label}</h3>
    <UiHelp label={text("Library encryption help", "Справка о шифровании библиотеки")} sections={[
      { title: text("What is encrypted", "Что шифруется"), text: text("The library files in the app data folder: recordings list, positions, history, notes, texts, bookmarks, timer markers, the playback queue, recent files and local backup copies.", "Файлы библиотеки в папке данных приложения: список записей, позиции, история, заметки, тексты, закладки, отметки таймера, очередь воспроизведения, недавние файлы и локальные резервные копии.") },
      { title: text("What is not encrypted", "Что не шифруется"), text: text("Media files, downloads and their list, application settings, website sign-ins and the browser history of the built-in browser. Exported archives, copies in the library folder and WebDAV copies for other devices are also plain: keep them in a safe place.", "Медиафайлы, загрузки и их список, настройки приложения, входы на сайты и история встроенного браузера. Экспортированные архивы, копии в папке библиотеки и копии WebDAV для других устройств тоже не шифруются: храните их в надёжном месте.") },
      { title: text("Password and recovery key", "Пароль и ключ восстановления"), text: text("The password is asked at start, or the key is remembered in the protected storage of your user account on this computer. The recovery key is shown one time when you turn encryption on. Without the password and without the recovery key the library cannot be opened.", "Пароль спрашивается при запуске, либо ключ запоминается в защищённом хранилище вашей учётной записи на этом компьютере. Ключ восстановления показывается один раз при включении шифрования. Без пароля и без ключа восстановления библиотеку открыть нельзя.") },
    ]} /></div>
  {#if current.status === "off"}
    <div class="setting-row wide"><span>{text("Off: the library files are not encrypted", "Выключено: файлы библиотеки не зашифрованы")}</span><UiButton label={text("Turn on…", "Включить…")} text={text("Turn on…", "Включить…")} onclick={() => { dialog = "enable"; }} /></div>
  {:else if current.status === "unlocked"}
    <div class="setting-row wide"><span>{text("On: the library files are encrypted with your password", "Включено: файлы библиотеки зашифрованы вашим паролем")}</span><UiButton label={text("Turn off…", "Выключить…")} text={text("Turn off…", "Выключить…")} onclick={() => { dialog = "disable"; }} /></div>
    <div class="setting-row wide"><span>{text("Password", "Пароль")}</span><div class="actions"><UiButton label={text("Change…", "Сменить…")} text={text("Change…", "Сменить…")} onclick={() => { dialog = "change"; }} /><UiButton label={text("Set a new password with the recovery key", "Задать новый пароль по ключу восстановления")} text={text("Recovery key…", "Ключ восстановления…")} onclick={() => { dialog = "recover"; }} /></div></div>
    <div class="setting-row natural"><span>{text("Remember on this device", "Запомнить на этом устройстве")}</span><UiSwitch text="" label={text("Remember on this device", "Запомнить на этом устройстве")} checked={current.remember && current.rememberSupported} disabled={!current.rememberSupported} onchange={setRemember} /></div>
    <small class="note">{!current.rememberSupported ? text("This computer has no protected storage for the key, so the password is asked at each start.", "На этом компьютере нет защищённого хранилища для ключа, поэтому пароль спрашивается при каждом запуске.") : current.remember && !current.remembered ? text("The key is not saved on this device yet. Turn the switch off and on and type the password.", "Ключ ещё не сохранён на этом устройстве. Выключите и включите переключатель и введите пароль.") : current.incomplete ? text("Some library files are not encrypted yet. Check free disk space and start Shravanam again: it continues.", "Часть файлов библиотеки ещё не зашифрована. Проверьте свободное место и запустите Shravanam снова: работа продолжится.") : ""}</small>
  {/if}
</section>
{/if}
<ErrorNotice message={problem} />
{#if dialog && current}<LibraryEncryptionDialog mode={dialog} initial={current} {russian} ondone={next => { current = next; dialog = null; }} onclose={() => { dialog = null; void refresh(); }} />{/if}

<style>
  .library-encryption { display: grid; gap: 4px; margin-bottom: 8px; min-width: 0; }
  .heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  h3 { margin: 0; }
  .actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px 6px; }
  .note { margin: 0; min-height: 1.3em; color: var(--karatala-color-muted); overflow-wrap: anywhere; }
</style>
