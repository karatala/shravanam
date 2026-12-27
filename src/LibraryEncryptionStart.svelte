<script lang="ts">
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import PasswordDialog from "./PasswordDialog.svelte";
  import { desktopProfileFolder } from "./data-folder-client";
  import { encryptionMessage, type LibraryEncryptionState } from "./library-encryption";
  import { requestLibraryEncryption } from "./library-encryption-client";
  import { localization } from "./localization";
  import { provideSharedUiHost } from "./ui-host";
  import { applyUiScale, uiScale } from "./ui-scale";

  /** The window before the application: the password of an old encrypted library, or the reason why the library cannot be opened. */
  let { initial, stopped, ondone }: { initial: LibraryEncryptionState | null; stopped: string; ondone: () => void } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let current = $state<LibraryEncryptionState | null>(untrack(() => initial));
  let problem = $state("");
  provideSharedUiHost(() => russian);
  // This window opens before the application sets its scale. Set it now, before the window measures its text.
  applyUiScale(get(uiScale));
  $effect(() => applyUiScale($uiScale));
  const stateText = $derived(!current ? encryptionMessage(stopped, russian)
    : current.status === "key-damaged" ? text(`The key file library.key in ${current.folder} is damaged, so the library stays closed and nothing is changed. Restore library.key from a copy of this folder, then start Shravanam again.`, `Файл ключа library.key в папке ${current.folder} повреждён, поэтому библиотека остаётся закрытой и ничего не меняется. Восстановите library.key из копии этой папки и запустите Shravanam снова.`)
    : current.status === "key-missing" ? text(`The library in ${current.folder} is encrypted, but its key file library.key is not there. The library stays closed and nothing is changed. Put library.key back from a copy of this folder, then start Shravanam again.`, `Библиотека в папке ${current.folder} зашифрована, но файла ключа library.key там нет. Библиотека остаётся закрытой, и ничего не меняется. Верните library.key из копии этой папки и запустите Shravanam снова.`)
    : current.status === "data-damaged" ? text(`The password is correct, but the file ${current.damagedFile} in ${current.folder} does not decrypt: it is damaged or belongs to another key. Nothing is changed. Restore this file from a copy, then type the password again.`, `Пароль верный, но файл ${current.damagedFile} в папке ${current.folder} не расшифровывается: он повреждён или относится к другому ключу. Ничего не изменено. Восстановите этот файл из копии и введите пароль снова.`)
    : text(`Type the password of the library in ${current.folder}. It is needed one time: the library moves to the new file shravanam.db without encryption. The old encrypted files stay unchanged.`, `Введите пароль библиотеки из папки ${current.folder}. Он нужен один раз: библиотека перейдёт в новый файл shravanam.db без шифрования. Старые зашифрованные файлы останутся без изменений.`));
  const title = $derived(text("Library password", "Пароль библиотеки"));
  async function openFolder() {
    problem = "";
    try { await desktopProfileFolder.open(); }
    catch { problem = text("Cannot open the app data folder. Open it in the file manager.", "Не удалось открыть папку данных приложения. Откройте её в проводнике."); }
  }
</script>

<svelte:window onresize={() => applyUiScale($uiScale)} />
{#if current?.status === "locked" || current?.status === "data-damaged"}
  {#key current.folder}
    <PasswordDialog mode="unlock" resets={false} titles={{ unlock: title, recover: title }} {russian} submit={async ({ mode, password, recoveryKey }) => { current = await requestLibraryEncryption(mode === "recover" ? { type: "recover", recoveryKey } : { type: "unlock", password }); return undefined; }} ondone={() => { if (current?.status === "open") ondone(); }}><p>{stateText}</p></PasswordDialog>
  {/key}
{:else if current?.status !== "open"}
  <UiModalDialog title={current ? title : text("Shravanam is already running", "Shravanam уже запущен")} layoutKey="library-password">
    <ErrorNotice message={problem} />
    <p>{stateText}</p>
    {#snippet actions()}
      {#if current}<UiButton size="medium" label={text("Open folder", "Открыть папку")} text={text("Open folder", "Открыть папку")} onclick={openFolder} />{/if}
      <UiButton size="medium" tone="primary" label={text("Reload the page", "Обновить страницу")} text={text("Reload the page", "Обновить страницу")} onclick={() => location.reload()} />
    {/snippet}
  </UiModalDialog>
{/if}
