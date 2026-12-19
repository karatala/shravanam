<script lang="ts">
  import UiDataFolderSettings from "@karatala/ui-rachana/UiDataFolderSettings.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { appDataFolderSettings, dataFolderError, dataFolderFailure, dataFolderText, retryDataFolder } from "./app-data-folder";
  import { desktopProfileFolder } from "./data-folder-client";
  import { localization } from "./localization";
  import ErrorNotice from "./ErrorNotice.svelte";

  let { active = false, playing = false }: { active?: boolean; playing?: boolean } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const storage = appDataFolderSettings(() => playing);
  const desktop = desktopProfileFolder.available();
  let failure = $state("");
  let path = $state("");
  let openFailed = $state(false);
  async function openDesktopFolder() { openFailed = false; try { await desktopProfileFolder.open(); } catch { openFailed = true; } }
  $effect(() => { if (active && desktop && !path) void desktopProfileFolder.path().then(value => { path = value; }, () => {}); });
  async function check() { failure = await dataFolderFailure(); }
  $effect(() => { if (active && storage) void check().catch(() => {}); });
  // The shared component translates texts by itself. Unknown Android errors get one clear message.
  const known = $derived(storage && { ...storage, notice: storage.notice && dataFolderError(russian, storage.notice) });
</script>

{#if active && desktop}
<section class="app-data-folder" aria-label={text("App data folder", "Папка данных приложения")}>
  <div class="heading"><h3>{text("App data folder", "Папка данных приложения")}</h3>
    <UiHelp label={text("App data folder help", "Справка о папке данных приложения")} sections={[{ title: text("What is saved", "Что сохраняется"), text: text("The desktop app keeps its library, positions and settings in this folder. Removing the program does not delete it.", "Программа на компьютере хранит в этой папке библиотеку, позиции и настройки. При удалении программы папка остаётся.") }]} /></div>
  <div class="row"><span class="path">{path}</span><UiButton label={text("Open folder", "Открыть папку")} text={text("Open folder", "Открыть папку")} onclick={openDesktopFolder} /></div>
</section>
{/if}
{#if active && known}
<section class="app-data-folder" aria-label={text("App data folder", "Папка данных приложения")}>
  <div class="heading"><h3>{text("App data folder", "Папка данных приложения")}</h3>
    <UiHelp label={text("App data folder help", "Справка о папке данных приложения")} sections={[
      { title: text("What is saved", "Что сохраняется"), text: text("Library, notes, texts, positions, history and settings. After a new installation, select the same folder and they return.", "Библиотека, заметки, тексты, позиции, история и настройки. После новой установки выберите ту же папку, и они вернутся.") },
      { title: text("What stays only on this device", "Что остаётся только на устройстве"), text: text("Website sign-ins, passwords, scripts, downloaded files and access to your media files. After a new installation, sign in and select media files again.", "Входы на сайты, пароли, скрипты, скачанные файлы и доступ к вашим медиафайлам. После новой установки войдите на сайты и выберите медиафайлы снова.") },
      { title: text("When it is saved", "Когда сохраняется"), text: text("About a minute after a change and when you leave the app. Without a connection the app keeps working and saves later.", "Примерно через минуту после изменения и когда вы сворачиваете приложение. Без связи приложение работает дальше и сохраняет позже.") },
    ]} /></div>
  <UiDataFolderSettings storage={known} translate={(label, values) => dataFolderText(russian, label, values)}>
    {#snippet notice(message)}<ErrorNotice {message} />{/snippet}
  </UiDataFolderSettings>
</section>
{/if}
<ErrorNotice message={failure && dataFolderError(russian, failure)} action={{ label: text("Retry", "Повторить"), run: async () => { try { await retryDataFolder(); } finally { await check(); } } }} />
<ErrorNotice message={openFailed ? text("Cannot open the app data folder.", "Не удалось открыть папку данных приложения.") : ""} action={{ label: text("Retry", "Повторить"), run: openDesktopFolder }} />

<style>
  .app-data-folder { display: grid; gap: 4px; margin-bottom: 8px; min-width: 0; }
  .heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  h3 { margin: 0; }
  .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .path { min-width: 0; overflow-wrap: anywhere; user-select: text; }
</style>
