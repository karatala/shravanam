<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { localization } from "./localization";
  import {onDestroy} from "svelte";
  import { registerApplicationWriter, flushApplicationWrites } from "./application-writes";
  import ConflictReview from "./ConflictReview.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import LibraryFileViewer from "./LibraryFileViewer.svelte";
  import { androidLibraryFileBytes, maxLibraryFileBytes } from "./data/library-file";
  import type { JoinCounts, JoinFileOptions } from "./data/db/join-file";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { Capacitor } from "@capacitor/core";
  import CopyDetails from "./CopyDetails.svelte";
  import { utf8Length } from "./data/utf8";
  import { canonical, DataError, MAX_ARCHIVE_BYTES, type Library } from "./data/model";
  import { libraryFailure, requestLibrary, type NativeLibraryState } from "./library-client";
  import LibrarySchedule from "./LibrarySchedule.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";

  let { state: libraryState, onrefresh, onsummary }: { state: NativeLibraryState; onrefresh: () => Promise<void>; /** Gets the state of the automatic backups in a few words, for the list of settings sections. */ onsummary?: (value: string) => void } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const date = (value: number) => formatDateTime(value, $dateFormat, russian ? "ru" : "en");
  let busy = $state(false);
  // Names the long operation whose button shows the spinner; empty for other actions.
  let busyAction = $state("");
  let scheduleBusy = $state(false);
  let failure = $state("");
  let message = $state("");
  let dialogOpen = $state(false);
  let preferIncoming = $state(false);
  type Details = { library: Library; file?: { bytes: number; version: number } };
  let preview = $state.raw<({ type: "import"; added: number; conflicts: number; duplicates: number; createdAt: number; token: string } | { type: "restore"; expected: string; createdAt: number } | { type: "version"; token: string; createdAt: number }) & { details: Details } | null>(null);
  function archiveDetails(archive: string): Details { const { payload, version } = JSON.parse(archive); return { library: payload, file: { bytes: utf8Length(archive), version } }; }
  let archiveInput: HTMLInputElement;
  const unavailable = $derived(busy || scheduleBusy);
  const confirmation = $derived(preview?.type === "import" ? text("Import", "Импортировать") : text("Restore copy", "Восстановить копию"));
  onDestroy(registerApplicationWriter(async()=>{if(unavailable||dialogOpen)throw new Error(text("Finish the data operation before continuing.","Завершите действие с данными перед продолжением."));}));

  function report(error: unknown) {
    console.error("Native library operation failed", error);
    const message = libraryFailure(error).split(" / ");
    failure = russian ? message.at(-1)! : message[0];
  }
  async function action(operation: () => Promise<unknown>, key = "") {
    if (unavailable) return;
    busy = true; busyAction = key; failure = ""; message = "";
    try { await operation(); }
    catch (error) { report(error); }
    finally { busy = false; busyAction = ""; }
  }
  function showPreview(value: NonNullable<typeof preview>) {
    preview = value; preferIncoming = false; dialogOpen = true;
  }
  async function prepareBackup() {
    try { await flushApplicationWrites(); }
    catch (error) { const labels = libraryFailure(error).split(" / "); failure = labels[russian ? 1 : 0] ?? labels[0]; return; }
    await action(exportArchive, "export");
  }
  async function exportArchive() {
    const result = await requestLibrary({ type: "export" }) as { archive: string };
    const filename = `shravanam-data-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    if (Capacitor.getPlatform() === "android") {
      const { androidData } = await import("./android-data");
      const { saved } = await androidData.saveArchive({ archive: result.archive, filename });
      if (saved) message = text("Archive saved.", "Архив сохранён.");
      return;
    }
    const url = URL.createObjectURL(new Blob([result.archive], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = filename;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    message = text("Archive prepared. Keep the downloaded file in a separate backup location.", "Архив подготовлен. Сохраните скачанный файл отдельно как резервную копию.");
  }
  async function inspectArchive(file?: File) {
    if (!file) return;
    try {
      if (file.size > MAX_ARCHIVE_BYTES) throw new DataError("size");
      let archive: string;
      try { archive = JSON.stringify(JSON.parse(await file.text())); } catch { throw new DataError("format"); }
      const result = await requestLibrary({ type: "preview-import", archive }) as { added: number; conflicts: number; duplicates: number; createdAt: number; token: string };
      showPreview({ type: "import", ...result, details: archiveDetails(archive) });
    } finally { archiveInput.value = ""; }
  }
  async function applyPreview() {
    if (!preview) return;
    if (preview.type === "import") await requestLibrary({ type: "import", preferIncoming, token: preview.token });
    else if (preview.type === "restore") await requestLibrary({ type: "restore", expected: preview.expected });
    else await requestLibrary({ type: "restore-archive", token: preview.token });
    await onrefresh(); clearPreview();
    message = text("Library data saved.", "Данные библиотеки сохранены.");
  }
  async function inspectVersion(archive: string) {
    const inspected = await requestLibrary({ type: "preview-import", archive });
    showPreview({ type: "version", token: inspected.token, createdAt: inspected.createdAt, details: archiveDetails(archive) });
  }
  function clearPreview() { dialogOpen = false; preview = null; }
  /** Shows the restore of the copy made before the last change, for example a merge. */
  function restoreRecovery() { if (!libraryState.recovery) return; failure = ""; showPreview({ type: "restore", expected: canonical(libraryState.recovery), createdAt: libraryState.recovery.createdAt, details: { library: libraryState.recovery.library } }); }
  async function copyLibrary() {
    message = "";
    await flushApplicationWrites();
    const { copy } = await requestLibrary({ type: "copy" }) as { copy: string };
    return Uint8Array.from(atob(copy), char => char.charCodeAt(0));
  }
  /** Base64 in parts, because one String.fromCharCode call cannot take a large file. */
  function base64(bytes: Uint8Array) { let value = ""; for (let idx = 0; idx < bytes.length; idx += 0x8000) value += String.fromCharCode(...bytes.subarray(idx, idx + 0x8000)); return btoa(value); }
  async function joinFile(file: Uint8Array, options: JoinFileOptions) {
    message = "";
    await flushApplicationWrites();
    const result = await requestLibrary({ type: "join-file", file: base64(file), ...options }) as { changed: boolean; counts: JoinCounts };
    if (result.changed && !options.check) await onrefresh();
    return result;
  }
  async function saveCopy(bytes: Uint8Array, filename: string) {
    const { androidData } = await import("./android-data");
    return (await androidData.saveCopy({ copy: base64(bytes), filename })).saved;
  }
  function copyFailure(error: unknown) { console.error("Cannot copy the library", error); const labels = libraryFailure(error).split(" / "); return russian ? labels.at(-1)! : labels[0]; }
</script>

<div class="library-tools">
<SettingsGroup title={text("Library file", "Файл библиотеки")}>
  <LibraryFileViewer disabled={unavailable} limit={Capacitor.getPlatform() === "android" ? androidLibraryFileBytes : maxLibraryFileBytes} copy={copyLibrary} save={Capacitor.getPlatform() === "android" ? saveCopy : undefined} copyFailure={copyFailure} join={joinFile} undo={restoreRecovery} onsaved={value => { message = value; }} />
  {#if libraryState.recovery}<div class="setting-row wide"><span>{text("Before the last change", "До последнего изменения")}<small>{date(libraryState.recovery.createdAt)}</small></span><UiButton size="medium" label={text("Restore pre-change copy", "Восстановить копию до изменений")} text={text("Restore", "Восстановить")} path={iconPaths.history} disabled={unavailable} onclick={restoreRecovery} /></div>{/if}
</SettingsGroup>
  <LibrarySchedule onsummary={onsummary} blocked={busy || dialogOpen} onbusy={value => { scheduleBusy = value; }} onrestore={inspectVersion} />
<SettingsGroup title={text("Portable archive (JSON)", "Переносимый архив (JSON)")}>
  {#snippet help()}<UiHelp label={text("Data tools help", "Справка о работе с данными")} sections={[
      {title:text("Portable archive", "Переносимый архив"), text:text("The archive contains library data and playback positions. Audio and video files stay on this device.", "Архив содержит данные библиотеки и позиции. Аудио и видео остаются на этом устройстве.")},
      {title:text("Local backups", "Локальные копии"), text:text("Schedule copies on this device or create one now. Automatic backups run with the app open and use up to 48 MiB. A separate recovery copy is saved before importing or replacing the library.", "Настройте создание копий на этом устройстве или создайте копию сейчас. Автокопии создаются при открытом приложении и занимают до 48 МиБ. Перед импортом или заменой библиотеки сохраняется отдельная копия для восстановления.")},
    ]} />{/snippet}
  <div class="archive-actions"><div class="actions" role="group" aria-label={text("Archive file", "Файл архива")}>
      <BusyButton busy={busyAction === "export"} label={text("Exporting archive…", "Экспорт архива…")}><UiButton size="medium" label={text("Export archive", "Экспорт архива")} text={text("Export", "Экспорт")} disabled={unavailable} onclick={prepareBackup} tone="primary" path={iconPaths.download} /></BusyButton>
      <BusyButton busy={busyAction === "import"} label={text("Reading archive…", "Чтение архива…")}><UiButton size="medium" label={text("Import archive", "Импорт архива")} text={text("Import", "Импорт")} disabled={unavailable} onclick={() => archiveInput.click()} path={iconPaths.upload} /></BusyButton>
    </div>
  </div>
</SettingsGroup>
  <input hidden type="file" accept=".json,application/json" bind:this={archiveInput} onchange={() => void action(() => inspectArchive(archiveInput.files?.[0]), "import")} />
  {#if message}<p class="feedback" role="status" title={message}>{message}</p>{/if}
  {#if failure && !dialogOpen}<ErrorNotice message={failure} />{/if}
</div>

{#if preview}
<UiModalDialog title={preview.type === "import" ? text("Import archive", "Импорт архива") : text("Restore a backup", "Восстановить копию")} layoutKey="native-library-changes" onclose={() => { if (!unavailable) clearPreview(); }}>
    {#if preview.type === "restore" || preview.type === "version"}
      <p>{text("Created", "Создано")}: {date(preview.createdAt)}</p>
      <CopyDetails {...preview.details} {russian} />
      <p>{text("The previous library will become active. Current data will stay in the local recovery copy.", "Предыдущая библиотека станет активной. Текущие данные останутся в локальной копии для восстановления.")}</p>
    {:else}
      <p>{text("Created", "Создано")}: {date(preview.createdAt)}</p>
      <CopyDetails {...preview.details} {russian} />
      <p>{text("New records", "Новых записей")}: {preview.added}. {text("Different versions", "Разных версий")}: {preview.conflicts}. {text("Already present", "Уже есть")}: {preview.duplicates}.</p>
      <p>{text("Different versions are both retained. Current versions remain active unless you select the option below. Local data is kept before applying changes.", "Разные версии сохраняются обе. Текущие версии остаются активными, если не выбрать пункт ниже. Перед применением изменений сохраняется локальная копия.")}</p>
      <UiCheckboxButton compact label={String(text("Use incoming versions for matching records", "Для совпадающих записей использовать входящие версии"))} checked={preferIncoming} disabled={unavailable} onchange={checked => { preferIncoming = checked; }} />
    {/if}
    <p>{text("Files from another device may need to be opened again on this device.", "Файлы с другого устройства может потребоваться открыть заново на этом устройстве.")}</p>
    {#if failure}<ErrorNotice message={failure} />{/if}
  {#snippet actions()}<UiButton size="medium" label={text("Cancel", "Отмена")} disabled={unavailable} onclick={clearPreview} text={text("Cancel", "Отмена")} /><BusyButton busy={busyAction === "apply"} label={confirmation}><UiButton size="medium" label={confirmation} disabled={unavailable} onclick={() => action(applyPreview, "apply")} text={confirmation} tone="primary" /></BusyButton>{/snippet}
</UiModalDialog>
{/if}

<style>
  .library-tools { display: grid; gap: var(--app-space-3); min-width: 0; }
  .archive-actions { padding-block: var(--app-space-1); }
  p { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--karatala-color-text); }
  p { margin: var(--app-space-1) 0; }
  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-1) var(--app-space-2); }
  .actions :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  .feedback { min-height: 16px; font-size: var(--ui-font-small); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
