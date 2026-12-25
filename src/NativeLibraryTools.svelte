<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { localization } from "./localization";
  import {onDestroy} from "svelte";
  import { registerApplicationWriter, flushApplicationWrites } from "./application-writes";
  import ConflictReview from "./ConflictReview.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { Capacitor } from "@capacitor/core";
  import { canonical, DataError, MAX_BYTES } from "./data/model";
  import { libraryFailure, requestLibrary, type NativeLibraryState } from "./library-client";
  import LibrarySchedule from "./LibrarySchedule.svelte";

  let { state: libraryState, playing, onrefresh }: { state: NativeLibraryState; playing: boolean; onrefresh: () => Promise<void> } = $props();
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
  let preview = $state.raw<{ type: "import"; added: number; conflicts: number; duplicates: number; createdAt: number; token: string } | { type: "restore"; expected: string; createdAt: number } | { type: "version"; token: string; createdAt: number; records: number } | { type: "sync"; token: string } | null>(null);
  let webdavUrl = $state("");
  let username = $state("");
  let password = $state("");
  let settingsDirty = $state(false);
  let view = $state("backup");
  let archiveInput: HTMLInputElement;
  const unavailable = $derived(busy || scheduleBusy || libraryState.webdav.busy);
  const confirmation = $derived(preview?.type === "import" ? text("Import", "Импортировать") : preview?.type === "sync" ? text("Synchronize", "Синхронизировать") : text("Restore copy", "Восстановить копию"));
  onDestroy(registerApplicationWriter(async()=>{if(unavailable||dialogOpen)throw new Error(text("Finish the data operation before continuing.","Завершите действие с данными перед продолжением."));}));
  $effect(() => { if (!settingsDirty) { webdavUrl = libraryState.webdav.url; username = libraryState.webdav.username; } });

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
      if (file.size > MAX_BYTES) throw new DataError("size");
      let archive: string;
      try { archive = JSON.stringify(JSON.parse(await file.text())); } catch { throw new DataError("format"); }
      const result = await requestLibrary({ type: "preview-import", archive }) as { added: number; conflicts: number; duplicates: number; createdAt: number; token: string };
      showPreview({ type: "import", ...result });
    } finally { archiveInput.value = ""; }
  }
  async function configureSync() {
    try {
      await requestLibrary({ type: "sync-configure", url: webdavUrl, username, password });
      await onrefresh(); settingsDirty = false;
      message = text("WebDAV connected for this app session. Review changes before synchronization.", "WebDAV подключён на время работы приложения. Перед синхронизацией проверьте изменения.");
    } finally { password = ""; }
  }
  async function inspectSync() {
    const result = await requestLibrary({ type: "sync-preview" }) as NativeLibraryState;
    await onrefresh();
    if (result.webdav.preview) showPreview({ type: "sync", token: result.webdav.preview.token });
  }
  async function applyPreview() {
    if (!preview) return;
    if (preview.type === "import") await requestLibrary({ type: "import", preferIncoming, token: preview.token });
    else if (preview.type === "restore") await requestLibrary({ type: "restore", expected: preview.expected });
    else if (preview.type === "version") await requestLibrary({ type: "restore-archive", token: preview.token });
    else await requestLibrary({ type: "sync-apply", preferIncoming, token: preview.token });
    await onrefresh(); clearPreview();
    message = text("Library data saved.", "Данные библиотеки сохранены.");
  }
  async function inspectVersion(archive: string) {
    const inspected = await requestLibrary({ type: "preview-import", archive });
    showPreview({ type: "version", token: inspected.token, createdAt: inspected.createdAt, records: JSON.parse(archive).payload.records.length });
  }
  function clearPreview() { dialogOpen = false; preview = null; }
</script>

<section class="library-tools" aria-label={text("Data and synchronization", "Данные и синхронизация")}>
  <div class="view-nav">
    <h3>{text("Archive and backups", "Архив и копии")}</h3>
    <span class="view-switch"><SegmentedControl label={text("Data tools", "Работа с данными")} value={view} options={[{value:"backup", label:text("Backups", "Резервные копии")}, {value:"sync", label:"WebDAV"}]} onchange={value => { view = value; }} />
    <UiHelp label={text("Data tools help", "Справка о работе с данными")} sections={[
      {title:text("Portable archive", "Переносимый архив"), text:text("The archive contains library data and playback positions. Audio and video files stay on this device.", "Архив содержит данные библиотеки и позиции. Аудио и видео остаются на этом устройстве.")},
      {title:text("Local backups", "Локальные копии"), text:text("Schedule copies on this device or create one now. Automatic backups run with the app open and use up to 48 MiB. A separate recovery copy is saved before importing or replacing the library.", "Настройте создание копий на этом устройстве или создайте копию сейчас. Автокопии создаются при открытом приложении и занимают до 48 МиБ. Перед импортом или заменой библиотеки сохраняется отдельная копия для восстановления.")},
      {title:"WebDAV", text:text("Use a shared WebDAV folder for several devices. The password lasts for this session. Archives are not encrypted. Automatic synchronization runs with the app open, playback paused and WebDAV connected.", "Используйте общую папку WebDAV для нескольких устройств. Пароль действует до конца сеанса. Архивы хранятся без шифрования. Автоматическая синхронизация работает при открытом приложении, на паузе и при подключённом WebDAV.")},
    ]} /></span>
  </div>
  <div class="setting-row wide" hidden={view !== "backup"}>
    <span>{text("Portable archive", "Переносимый архив")}</span>
    <div class="actions">
      <BusyButton busy={busyAction === "export"} label={text("Exporting archive…", "Экспорт архива…")}><UiButton label={text("Export archive", "Экспорт архива")} text={text("Export archive", "Экспорт архива")} disabled={unavailable} onclick={prepareBackup} tone="primary" path={iconPaths.download} /></BusyButton>
      <BusyButton busy={busyAction === "import"} label={text("Reading archive…", "Чтение архива…")}><UiButton label={text("Import archive", "Импорт архива")} text={text("Import archive", "Импорт архива")} disabled={unavailable} onclick={() => archiveInput.click()} path={iconPaths.upload} /></BusyButton>
    </div>
  </div>
  <input hidden type="file" accept=".json,application/json" bind:this={archiveInput} onchange={() => void action(() => inspectArchive(archiveInput.files?.[0]), "import")} />

  <div hidden={view !== "sync"}>
    <div class="heading">
      <h3>{text("WebDAV connection", "Подключение WebDAV")}</h3>
      <small class="sync-status" role="status" title={libraryState.webdav.lastSync !== null ? text("Last synchronization", "Последняя синхронизация") + " · " + date(libraryState.webdav.lastSync) : undefined}>{#if libraryState.webdav.busy}<InlineSpinner label={text("Synchronizing", "Синхронизация")} /> {/if}{libraryState.webdav.busy ? text("Synchronizing", "Синхронизация") : libraryState.webdav.connected ? text("Connected", "Подключено") : text("Disconnected", "Отключено")}</small>
    </div>
    {#if libraryState.sync?.disabled}<p>{text("Exchange between devices is off in this version: the new library format does not have it yet. Use Export archive and Import archive.", "Обмен между устройствами в этой версии отключён: для нового формата библиотеки он ещё не готов. Используйте экспорт и импорт архива.")}</p>
    {:else}<form class="sync-form" onsubmit={event => { event.preventDefault(); void action(configureSync, "connect"); }}>
      <label class="full">{text("WebDAV folder", "Папка WebDAV")}<UiTextInput type="url" required maxlength={8192} placeholder="https://cloud.example/Shravanam/" bind:value={webdavUrl} oninput={() => { settingsDirty = true; }} /></label>
      <label>{text("Username", "Имя пользователя")}<UiTextInput maxlength={1024} autocomplete="username" bind:value={username} oninput={() => { settingsDirty = true; }} /></label>
      <label>{text("Session password", "Пароль на сеанс")}<UiTextInput type="password" maxlength={4096} autocomplete="off" bind:value={password} /></label>
      <div class="actions full"><BusyButton busy={busyAction === "connect"} label={text("Connecting…", "Подключение…")}><UiButton label={String(libraryState.webdav.connected ? text("Reconnect", "Переподключить") : text("Connect", "Подключить"))} disabled={unavailable} type="submit" text={String(libraryState.webdav.connected ? text("Reconnect", "Переподключить") : text("Connect", "Подключить"))} /></BusyButton>
        <BusyButton busy={busyAction === "inspect-sync"} label={text("Reading WebDAV changes…", "Чтение изменений WebDAV…")}><UiButton label={text("Review synchronization", "Проверить синхронизацию")} text={text("Review changes", "Проверить изменения")} disabled={unavailable || !libraryState.webdav.connected} onclick={() => action(inspectSync, "inspect-sync")} path={iconPaths.refresh} /></BusyButton>
        <UiButton label={text("Disconnect WebDAV", "Отключить WebDAV")} text={text("Disconnect", "Отключить")} disabled={unavailable || !libraryState.webdav.connected} onclick={() => action(async () => { await requestLibrary({ type: "sync-disconnect" }); await onrefresh(); password = ""; message = text("Disconnected. Local library data is kept.", "Отключено. Локальные данные библиотеки сохранены."); })} path={iconPaths.disconnect} />
      </div>
    </form>{/if}
  </div>
  <div hidden={view === "sync" && libraryState.sync?.disabled}><LibrarySchedule {view} {playing} blocked={busy || dialogOpen || libraryState.webdav.busy} webdav={libraryState.webdav} onbusy={value => { scheduleBusy = value; }} {onrefresh} onrestore={inspectVersion} /></div>
  {#if view === "backup" && libraryState.recovery}
    <div class="recovery">
      <UiButton label={text("Restore pre-change copy", "Восстановить копию до изменений")} text={text("Restore pre-change copy", "Восстановить копию до изменений")} path={iconPaths.history} disabled={unavailable} onclick={() => { failure = ""; showPreview({ type: "restore", expected: canonical(libraryState.recovery), createdAt: libraryState.recovery!.createdAt }); }} />
      <small>{date(libraryState.recovery.createdAt)}</small>
    </div>
  {/if}
  <ConflictReview library={libraryState.library} {russian} onresolve={async(id,index,expected)=>{await requestLibrary({type:"resolve-conflict",id,index,expected});await onrefresh();}} />
  {#if message}<p class="feedback" role="status" title={message}>{message}</p>{/if}
  {#if failure && !dialogOpen}<ErrorNotice message={failure} />{/if}
</section>

{#if preview}
<UiModalDialog title={preview.type === "import" ? text("Import archive", "Импорт архива") : preview.type === "sync" ? text("Synchronize library", "Синхронизировать библиотеку") : text("Restore a backup", "Восстановить копию")} layoutKey="native-library-changes" onclose={() => { if (!unavailable) clearPreview(); }}>
    {#if preview.type === "restore" || preview.type === "version"}
      <p>{text("Created", "Создано")}: {date(preview.createdAt)}</p>
      {#if preview.type === "version"}<p>{text("Library records in this copy", "Записей в выбранной копии")}: {preview.records}</p>{/if}
      <p>{text("The previous library will become active. Current data will stay in the local recovery copy.", "Предыдущая библиотека станет активной. Текущие данные останутся в локальной копии для восстановления.")}</p>
    {:else}
      {@const counts = preview.type === "import" ? preview : libraryState.webdav.preview}
      {#if preview.type === "import"}<p>{text("Created", "Создано")}: {date(preview.createdAt)}</p>{/if}
      {#if counts}<p>{text("New records", "Новых записей")}: {counts.added}. {text("Different versions", "Разных версий")}: {counts.conflicts}. {text("Already present", "Уже есть")}: {counts.duplicates}.</p>{/if}
      {#if preview.type === "sync" && libraryState.webdav.preview}<p>{text("Device snapshots", "Снимков устройств")}: {libraryState.webdav.preview.devices}</p>{/if}
      <p>{text("Different versions are both retained. Current versions remain active unless you select the option below. Local data is kept before applying changes.", "Разные версии сохраняются обе. Текущие версии остаются активными, если не выбрать пункт ниже. Перед применением изменений сохраняется локальная копия.")}</p>
      <UiCheckboxButton compact label={String(text("Use incoming versions for matching records", "Для совпадающих записей использовать входящие версии"))} checked={preferIncoming} disabled={unavailable} onchange={checked => { preferIncoming = checked; }} />
    {/if}
    <p>{text("Media files are excluded. Files from another device may need to be opened again on this device.", "Медиафайлы не входят в данные. Файлы с другого устройства может потребоваться открыть заново на этом устройстве.")}</p>
    {#if failure}<ErrorNotice message={failure} />{/if}
  {#snippet actions()}<UiButton label={text("Cancel", "Отмена")} disabled={unavailable} onclick={clearPreview} text={text("Cancel", "Отмена")} /><BusyButton busy={busyAction === "apply"} label={confirmation}><UiButton label={confirmation} disabled={unavailable} onclick={() => action(applyPreview, "apply")} text={confirmation} tone="primary" /></BusyButton>{/snippet}
</UiModalDialog>
{/if}

<style>
  .library-tools { min-width: 0; padding-top: 10px; }
  .view-switch { display: flex; align-items: center; gap: 6px; }
  .setting-row[hidden] { display: none; }
  .setting-row .actions { justify-content: flex-end; }
  .view-nav, .heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; margin-bottom: 6px; }
  h3 { margin: 0 0 4px; }
  .heading h3 { margin: 0; }

  p, label { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--karatala-color-text); }
  p { margin: 5px 0; }
  .sync-status, .recovery small { font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  label { display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
  .sync-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .full { grid-column: 1 / -1; }
  .actions, .recovery { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; }
  .recovery { margin-top: 6px; }
  .actions :global(.ui-button), .recovery :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  .feedback { min-height: 16px; font-size: var(--ui-font-small); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  @media (max-width: 540px) { .sync-form { grid-template-columns: minmax(0, 1fr); } }
</style>
