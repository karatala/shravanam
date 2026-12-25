<script lang="ts">
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { onMount } from "svelte";
  import { recordLog } from "./app-log";
  import { confirmNotMoved, dataFolderError, dataFolderFailure, recordsNotMoved, retryDataFolder, unseenNotMoved } from "./app-data-folder";
  import { desktopProfileFolder } from "./data-folder-client";
  import { localization } from "./localization";
  import ErrorNotice from "./ErrorNotice.svelte";

  let { active = false }: { active?: boolean } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const desktop = desktopProfileFolder.available();
  let path = $state("");
  let openFailed = $state(false);
  let libraryFailure = $state("");
  /** The first start makes the new library from the old files. The count and the reason of a failed start are known only to the desktop host. */
  async function readNotMoved() {
    try {
      const { count, reasons } = await desktopProfileFolder.notMoved(), unseen = unseenNotMoved(localStorage, count);
      if (unseen) recordLog("warning", "library.not-moved", Object.entries(reasons).map(([reason, records]) => `${reason} ${records}`).join(", "));
      recordsNotMoved.set(unseen);
    } catch (error) { if (error instanceof Error && error.message.includes(" / ")) libraryFailure = error.message; else console.error("Cannot read the result of the library move", error); }
  }
  onMount(() => { if (desktop) void readNotMoved(); });
  async function openDesktopFolder() { openFailed = false; try { await desktopProfileFolder.open(); } catch { openFailed = true; } }
  $effect(() => { if (active && desktop && !path) void desktopProfileFolder.path().then(value => { path = value; }, () => {}); });
</script>

{#if active && desktop}
<section class="app-data-folder" aria-label={text("App data folder", "Папка данных приложения")}>
  <div class="heading"><h3>{text("App data folder", "Папка данных приложения")}</h3>
    <UiHelp label={text("App data folder help", "Справка о папке данных приложения")} sections={[{ title: text("What is saved", "Что сохраняется"), text: text("The desktop app keeps its library, positions and settings in this folder. Removing the program does not delete it.", "Программа на компьютере хранит в этой папке библиотеку, позиции и настройки. При удалении программы папка остаётся.") }]} /></div>
  <div class="row"><span class="path">{path}</span><UiButton label={text("Open folder", "Открыть папку")} text={text("Open folder", "Открыть папку")} onclick={openDesktopFolder} /></div>
</section>
{/if}
<ErrorNotice message={$dataFolderFailure && dataFolderError(russian, $dataFolderFailure)} action={{ label: text("Retry", "Повторить"), run: retryDataFolder }} />
<ErrorNotice message={libraryFailure.split(" / ")[russian ? 1 : 0] ?? ""} action={{ label: text("Open folder", "Открыть папку"), run: openDesktopFolder }} />
<ErrorNotice message={$recordsNotMoved ? text(`Some records did not move to the new library: ${$recordsNotMoved}. They stay unchanged in the old files. Copy the report with the Copy button to find the reason.`, `Не удалось перенести в новую библиотеку записи: ${$recordsNotMoved}. Они остались без изменений в старых файлах. Скопируйте отчёт кнопкой «Копировать», чтобы узнать причину.`) : ""} action={{ label: text("OK", "Понятно"), run: () => confirmNotMoved(localStorage, $recordsNotMoved) }} />
<ErrorNotice message={openFailed ? text("Cannot open the app data folder.", "Не удалось открыть папку данных приложения.") : ""} action={{ label: text("Retry", "Повторить"), run: openDesktopFolder }} />

<style>
  .app-data-folder { display: grid; gap: 4px; margin-bottom: 8px; min-width: 0; }
  .heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  h3 { margin: 0; }
  .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .path { min-width: 0; overflow-wrap: anywhere; user-select: text; }
</style>
