<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { localization } from "./localization";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import CopyDetails from "./CopyDetails.svelte";
  import { outOfSpace } from "./data/free-space";
  import LibraryFileViewer from "./LibraryFileViewer.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { onMount, onDestroy } from "svelte";
  import { registerApplicationWriter } from "./application-writes";
  import { browserLibrary } from "./data/browser-store";
  import type { JoinFileOptions } from "./data/db/join-file";
  import { decodeArchive, encodeArchive, type Archive } from "./data/archive";
  import { canonical, DataError, MAX_ARCHIVE_BYTES, type Library } from "./data/model";

  let { enabled, beforeExport, beforeChange, afterChange }: { enabled: boolean; beforeExport: () => Promise<void>; beforeChange: () => Promise<void>; afterChange: () => Promise<void> } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let input: HTMLInputElement;
  let busy = $state(false);
  // Names the long operation whose button shows the spinner.
  let busyAction = $state("");
  let dialogOpen = $state(false);
  let message = $state("");
  let failure = $state("");
  onDestroy(registerApplicationWriter(async()=>{if(busy||dialogOpen)throw new Error(text("Finish the data operation before continuing.","Завершите действие с данными перед продолжением."));}));
  let warnings = $state(0);
  let previousDate = $state<number | null>(null);
  let preferIncoming = $state(false);
  let preview = $state.raw<{ archive?: Archive; bytes?: number; counts?: { added: number; conflicts: number; duplicates: number }; recovery?: { createdAt: number; library: Library } } | null>(null);
  const counts = $derived(preview?.counts ?? null);
  const confirmation = $derived(preview?.archive ? text("Import", "Импортировать") : text("Restore copy", "Восстановить копию"));
  const date = (value: number) => formatDateTime(value, $dateFormat, russian ? "ru" : "en");

  function report(error: unknown) {
    console.error("Library operation failed", error);
    if (outOfSpace(error)) { failure = text("Not enough free space: the last change is not saved, and the earlier data is unchanged. Free some space on this device, then retry.", "Не хватает свободного места: последнее изменение не сохранено, прежние данные целы. Освободите место на устройстве и повторите."); return; }
    const code = error instanceof DataError ? error.code : "storage";
    if (code === "size") failure = text("The data exceeds the 16 MiB or 20,000-record limit. Use a smaller archive.", "Данные превышают лимит 16 МиБ или 20 000 записей. Выберите архив меньшего размера.");
    else if (code === "version") failure = text("This archive version is not supported. Update the app or export with a compatible version.", "Версия архива не поддерживается. Обновите приложение или экспортируйте данные совместимой версией.");
    else if (code === "integrity") failure = text("The archive is damaged or was edited. Export it again from the source app.", "Архив повреждён или был изменён. Экспортируйте его заново из исходного приложения.");
    else if (["format", "reference", "identity"].includes(code)) failure = text("Cannot import this archive: its records or links are invalid. Choose an unmodified Shravanam data archive (.json).", "Не удалось импортировать архив: записи или связи между ними некорректны. Выберите неизменённый архив данных Shravanam (.json).");
    else if (code === "changed") failure = text("The library or recovery copy changed in another window. Close this preview and open it again.", "Библиотека или резервная копия изменена в другом окне. Закройте предпросмотр и откройте его снова.");
    else failure = text("Cannot read or save library data. Check free storage and browser storage permissions, then try again.", "Не удалось прочитать или сохранить данные. Проверьте свободное место и доступ браузера к хранилищу, затем повторите попытку.");
  }
  async function refresh() {
    const library = await browserLibrary();
    previousDate = (await library.recovery())?.createdAt ?? null;
    warnings = await library.migrationWarnings();
  }
  onMount(() => { void refresh().catch(error => {
    console.error("Cannot open the library", error);
    failure = text("Cannot open the library in this browser. The saved data is unchanged. Reload the page. If this happens again, copy the report with the Copy button.", "Не удалось открыть библиотеку в этом браузере. Сохранённые данные не изменены. Перезагрузите страницу. Если ошибка повторится, скопируйте отчёт кнопкой «Копировать».");
  }); });

  async function exportData() {
    busy = true; busyAction = "export"; failure = ""; message = "";
    try {
      await beforeExport();
      const library = await browserLibrary();
      const archive = await encodeArchive(await library.snapshot());
      const url = URL.createObjectURL(new Blob([archive], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `shravanam-data-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      message = text("Archive prepared. Keep the downloaded file outside the browser.", "Архив подготовлен. Сохраните скачанный файл отдельно от браузера.");
    } catch (error) { report(error); }
    finally { busy = false; busyAction = ""; }
  }
  async function inspect(file?: File) {
    if (!file) return;
    busy = true; busyAction = "import"; failure = ""; message = "";
    try {
      if (file.size > MAX_ARCHIVE_BYTES) throw new DataError("size");
      const archive = await decodeArchive(await file.text());
      const library = await browserLibrary();
      const counts = await library.previewImport(archive.payload);
      preferIncoming = false;
      preview = { archive, bytes: file.size, counts };
      dialogOpen = true;
    } catch (error) { report(error); }
    finally { busy = false; busyAction = ""; input.value = ""; }
  }
  async function inspectPrevious() {
    busy = true; busyAction = "restore"; failure = ""; message = "";
    try {
      const library = await browserLibrary();
      const recovery = await library.recovery();
      if (!recovery) throw new DataError("storage");
      preview = { recovery };
      dialogOpen = true;
    } catch (error) { report(error); }
    finally { busy = false; busyAction = ""; }
  }
  async function apply() {
    if (!preview) return;
    const selected = preview;
    busy = true; busyAction = "apply"; failure = "";
    let stopped = false;
    try {
      stopped = true;
      await beforeChange();
      const library = await browserLibrary();
      if (selected.archive) {
        const changed = await library.importLibrary(selected.archive.payload, preferIncoming);
        message = changed ? text("Data imported. Reopen your media file to continue.", "Данные импортированы. Откройте медиафайл снова для продолжения.") : text("These records are already present. No data was added.", "Эти записи уже есть. Новые данные не добавлены.");
      } else if (selected.recovery) {
        await library.restorePrevious(canonical(selected.recovery));
        message = text("Previous data restored. The replaced data remains in the local recovery copy.", "Предыдущие данные восстановлены. Заменённые данные сохранены в локальной резервной копии.");
      }
      clearPreview();
      await refresh();
    } catch (error) { report(error); }
    finally {
      if (stopped) { try { await afterChange(); } catch (error) { report(error); } }
      busy = false; busyAction = "";
    }
  }
  function clearPreview() { dialogOpen = false; preview = null; }
  async function copyLibrary() { message = ""; await beforeExport(); return (await browserLibrary()).deviceSnapshot(); }
  /** A check only counts. An applied join or replacement stops the player first and opens it again after, as an import does. */
  async function joinFile(file: Uint8Array, options: JoinFileOptions) {
    message = "";
    if (options.check) { await beforeExport(); return (await browserLibrary()).joinLibraryFile(file, options); }
    await beforeChange();
    try { const result = await (await browserLibrary()).joinLibraryFile(file, options); await refresh(); return result; }
    finally { await afterChange(); }
  }
  // The window shows the notice of a failed copy itself.
  function copyFailure(error: unknown) { report(error); const value = failure; failure = ""; return value; }
</script>

<div class="library-tools">
<SettingsGroup title={text("Library file", "Файл библиотеки")}>
  <LibraryFileViewer disabled={busy || !enabled} copy={copyLibrary} copyFailure={copyFailure} join={joinFile} undo={() => void inspectPrevious()} onsaved={value => { message = value; }} />
  {#if previousDate !== null}<div class="setting-row wide"><span>{text("Before the last change", "До последнего изменения")}<small>{date(previousDate)}</small></span><BusyButton busy={busyAction === "restore"} label={text("Reading recovery copy…", "Чтение резервной копии…")}><UiButton size="medium" label={text("Restore pre-change copy", "Восстановить копию до изменений")} text={text("Restore", "Восстановить")} disabled={busy || !enabled} path={iconPaths.history} onclick={inspectPrevious} /></BusyButton></div>{/if}
</SettingsGroup>
<SettingsGroup title={text("Portable archive (JSON)", "Переносимый архив (JSON)")}>
  {#snippet help()}<UiHelp label={text("Backup help", "Справка о резервных копиях")} sections={[{title:text("Portable archive", "Переносимый архив"), text:text("Save browser library data and playback positions as a portable archive. Audio and video files stay on this device.", "Сохраните данные библиотеки браузера и позиции в переносимый архив. Аудио и видеофайлы остаются на устройстве.")}, {title: text("Recovery", "Восстановление"), text: text("The browser keeps a recovery copy before a library import or replacement.", "Перед импортом или заменой библиотеки браузер сохраняет копию для восстановления.")}]} />{/snippet}
  <div class="archive-actions"><div class="actions" role="group" aria-label={text("Archive file", "Файл архива")}>
    <BusyButton busy={busyAction === "export"} label={text("Exporting archive…", "Экспорт архива…")}><UiButton size="medium" label={text("Export archive", "Экспорт архива")} text={text("Export", "Экспорт")} tone="primary" path={iconPaths.download} disabled={busy || !enabled} onclick={exportData} /></BusyButton>
    <BusyButton busy={busyAction === "import"} label={text("Reading archive…", "Чтение архива…")}><UiButton size="medium" label={text("Import archive", "Импорт архива")} text={text("Import", "Импорт")} path={iconPaths.upload} disabled={busy || !enabled} onclick={() => input.click()} /></BusyButton>
  </div></div>
</SettingsGroup>
  <ErrorNotice message={warnings ? text(`Could not migrate ${warnings} old entries. Their original browser data is retained, but these entries are not in the archive.`, `Не удалось перенести старые записи: ${warnings}. Исходные данные сохранены в браузере, но эти записи не попадут в архив.`) : ""} />
  <input bind:this={input} type="file" accept=".json,application/json" hidden onchange={() => void inspect(input.files?.[0])} />
  {#if message}<p class="feedback" role="status" title={message}>{message}</p>{/if}
  {#if failure && !dialogOpen}<ErrorNotice message={failure} />{/if}
</div>

{#if preview}
<UiModalDialog title={preview.archive ? text("Import archive", "Импорт архива") : text("Restore previous copy", "Восстановить предыдущую копию")} layoutKey="browser-library-changes" onclose={() => { if (!busy) clearPreview(); }}>
    <p>{text("Created", "Создано")}: {date(preview.archive?.createdAt ?? preview.recovery!.createdAt)}</p>
    <CopyDetails library={preview.archive?.payload ?? preview.recovery!.library} file={preview.archive ? { bytes: preview.bytes ?? 0, version: preview.archive.version } : undefined} {russian} />
    {#if counts}
      <p>{text("New records", "Новых записей")}: {counts.added}. {text("Different versions", "Разных версий")}: {counts.conflicts}. {text("Already present", "Уже есть")}: {counts.duplicates}.</p>
      <p>{text("Different versions are both retained. By default, current data stays active. The merge uses the latest local data when you confirm.", "Разные версии сохраняются обе. По умолчанию активны текущие данные. При подтверждении архив объединяется с актуальными локальными данными.")}</p>
      <UiCheckboxButton compact label={String(text("Use archive versions for matching records", "Для совпадающих записей использовать версии из архива"))} checked={preferIncoming} disabled={busy} onchange={checked => { preferIncoming = checked; }} />
    {:else}<p>{text("The previous library will become active. Current data will be saved as the recovery copy.", "Предыдущая библиотека станет активной. Текущие данные будут сохранены как резервная копия.")}</p>{/if}
    <p>{text("Playback will stop. Reopen the media file afterward.", "Воспроизведение остановится. После операции откройте медиафайл снова.")}</p>
    {#if failure}<ErrorNotice message={failure} />{/if}
  {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} disabled={busy} onclick={clearPreview} text={text("Cancel", "Отмена")} />
      <BusyButton busy={busyAction === "apply"} label={confirmation}><UiButton size="medium" label={confirmation} disabled={busy} onclick={apply} text={confirmation} tone="primary" /></BusyButton>
    {/snippet}
</UiModalDialog>
{/if}

<style>
  .library-tools { display: grid; gap: var(--app-space-3); min-width: 0; }
  p { font-size: var(--ui-font-normal); line-height: 1.5; color: var(--karatala-color-text); }
  .archive-actions { padding-block: var(--app-space-1); }
  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-1) var(--app-space-2); }
  .actions :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  small { font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  .feedback { min-height: 16px; margin: var(--app-space-1) 0; font-size: var(--ui-font-small); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

</style>
