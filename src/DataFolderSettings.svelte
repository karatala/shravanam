<script lang="ts">
  import { localization } from "./localization";
  import { onMount, onDestroy } from "svelte";
  import { registerApplicationWriter, flushApplicationWrites } from "./application-writes";
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { dataFolder } from "./data-folder-client";
  import { inspectFolder, publishFolder, applyFolder, type DataFolderState } from "./data/folder-sync";
  import { encodeArchive, decodeArchive, hashText } from "./data/archive";
  import { canonical } from "./data/model";
  import { publicationChanges } from "./data/causal";
  import { requestLibrary, libraryFailure } from "./library-client";
  import { browserLibrary } from "./data/browser-store";
  import { iconPaths } from "./icon-paths";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import FolderCleanup from "./FolderCleanup.svelte";
  import { mediaFolderRequest } from "./media-folder-client";
  import type { MediaFolderState } from "./data/media-folder";
  import LibraryExchangeSettings from "./LibraryExchangeSettings.svelte";
  import MediaFolderSettings from "./MediaFolderSettings.svelte";
  import BackgroundWorkSettings from "./BackgroundWorkSettings.svelte";
  import { backgroundWork, backgroundWorkAvailable } from "./background-client";

  let { active = false, playing = false, connectionStatus = "", beforeExport, beforeChange, afterChange, onrefresh }: { active?: boolean; playing?: boolean; connectionStatus?: string; beforeExport: () => Promise<void>; beforeChange: () => Promise<void>; afterChange: () => Promise<void>; onrefresh: () => Promise<unknown> } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const native = Boolean(window.shravanamDesktopHost || window.shravanamBunHost || Capacitor.isNativePlatform());
  let folder = $state<DataFolderState | null>(null);
  let busy = $state(false);
  // Names the long operation whose button shows the spinner; empty for other actions.
  let busyAction = $state("");
  let failure = $state("");
  let message = $state("");
  let setup = $state(false);
  let preview = $state.raw<Awaited<ReturnType<typeof inspectFolder>> | null>(null);
  let reviewOpen = $state(false);
  let sessionReady = false;
  let folderEpoch = $state(0);
  let importDeferred = false;
  let backgroundOwned = $state(false);
  onDestroy(registerApplicationWriter(async () => { if (busy || reviewOpen || setup) throw new Error(text("Finish the folder operation before continuing.", "Завершите действие с папкой перед продолжением.")); }));
  function closeReview() { if (busy) return; importDeferred = true; reviewOpen = false; preview = null; }

  async function local() {
    await beforeExport();
    if (native) {
      const result = await requestLibrary({ type: "export" });
      const state = await requestLibrary({ type: "state" });
      return { archive: result.archive as string, library: (await decodeArchive(result.archive)).payload, deviceId: state.sync?.deviceId as string, pending: state.sync?.pending ?? 0 };
    }
    const store = await browserLibrary();
    const library = await store.snapshot();
    return { archive: await encodeArchive(library), library, deviceId: await store.deviceId(), pending: await store.pendingChanges() };
  }
  async function acknowledge(changes: string[]) {
    if (native) await requestLibrary({ type: "acknowledge", changes });
    else await (await browserLibrary()).acknowledge(changes);
  }
  async function publish() {
    if (backgroundOwned) { await backgroundWork.command({ type: "run" }); message = text("Sync added to the queue", "Синхронизация добавлена в очередь"); return; }
    const current = await local();
    await publishFolder(dataFolder, current.deviceId, current.archive);
    await acknowledge(publicationChanges(current.library));
    message = text("Saved in the folder", "Сохранено в папке");
  }
  async function backupToFolder() {
    if (busy) return;
    try { await flushApplicationWrites(); }
    catch (error) { const labels = libraryFailure(error).split(" / "); failure = labels[russian ? 1 : 0] ?? labels[0]; return; }
    await action(async () => {
      if (Capacitor.getPlatform() === "android") await requestLibrary({type:"register-offline-recordings"});
      const current = await local();
      const state: MediaFolderState = await mediaFolderRequest({type:"state"}, true);
      if (!state.supported || state.job?.status === "copying") throw new Error("Wait for the current media copy or select a folder with media access. / Дождитесь текущего копирования или выберите папку с доступом к медиа.");
      const ids = new Set(current.library.records.filter(record => record.kind === "media").map(record => record.id));
      const available = state.availableIds.filter(id => ids.has(id));
      message = "";
      await publishFolder(dataFolder, current.deviceId, current.archive);
      const failures: string[] = [];
      for (const [idx, mediaId] of available.entries()) {
        message = text(`Copying files ${idx + 1} / ${available.length}`, `Копирование файлов ${idx + 1} / ${available.length}`);
        try {
          const result = await mediaFolderRequest({type:"copy",mediaId});
          let job = result.job as MediaFolderState["job"];
          while (job?.status === "copying") {
            await new Promise(resolve => setTimeout(resolve, 750));
            const checked: MediaFolderState = await mediaFolderRequest({type:"state"});
            job = checked.job?.id === job.id ? checked.job : null;
          }
          if (job?.status === "cancelled") { message = text("Backup interrupted", "Копирование прервано"); return; }
          if (job?.status !== "ready") throw new Error("Copy failed");
        } catch { failures.push(mediaId); }
      }
      message = failures.length ? text(`Library saved · ${available.length - failures.length} files copied`, `Библиотека сохранена · файлов скопировано: ${available.length - failures.length}`) : text(`Backup saved · ${available.length} files`, `Копия сохранена · файлов: ${available.length}`);
      if (failures.length) throw new Error(`Could not copy ${failures.length} files. Check folder access and free space, then retry. / Не скопировано файлов: ${failures.length}. Проверьте доступ к папке и свободное место и повторите.`);
    }, "backup");
  }
  async function action(operation: () => Promise<void>, key = "") {
    if (busy) return;
    busy = true; busyAction = key; failure = "";
    try { await operation(); }
    catch (error) { const label = libraryFailure(error).split(" / "); failure = russian ? label.at(-1)! : label[0]; }
    finally { busy = false; busyAction = ""; }
  }
  async function choose() {
    if (busy) return;
    // dataFolder.choose invokes the browser picker before its first await.
    const result = dataFolder.choose();
    await action(async () => { folder = await result; if (folder.database) { setup = false; return; } if (folder.configured && folder.available) { folderEpoch++; setup = false; sessionReady = true; importDeferred = false; await publish(); if (!playing) { await inspect(); if (!preview?.changed) { preview = null; reviewOpen = false; } } } }, "choose");
  }
  async function inspect() {
    const current = await local();
    preview = await inspectFolder(dataFolder, current.library);
    reviewOpen = true;
  }
  async function apply() {
    if (!preview || playing) return;
    const current = await local();
    const archive = await applyFolder(dataFolder, current.library, preview.token);
    if (native) {
      if (!preview.conflicts) await requestLibrary({ type: "folder-merge", archive, expected: await hashText(canonical(current.library)) });
      else {
        const inspected = await requestLibrary({ type: "preview-import", archive });
        await requestLibrary({ type: "import", token: inspected.token, preferIncoming: false });
      }
    } else {
      await beforeChange();
      try { await (await browserLibrary()).importLibrary((await decodeArchive(archive)).payload, false); } finally { await afterChange(); }
    }
    await onrefresh();
    await publish();
    reviewOpen = false; preview = null;
    importDeferred = false;
    message = text("Folder changes merged", "Изменения папки объединены");
  }
  async function exchange() {
    await publish();
    if (playing || importDeferred) return;
    const current = await local();
    const incoming = await inspectFolder(dataFolder, current.library);
    if (incoming.incomplete) message = text("Some copies are still downloading", "Часть копий ещё загружается");
    if (!incoming.changed) return;
    if (incoming.conflicts) { message = text("Different edits need review", "Есть разные правки для выбора"); return; }
    if (native) await requestLibrary({ type: "folder-merge", archive: await encodeArchive(incoming.library), expected: await hashText(canonical(current.library)) });
    else {
      await beforeChange();
      try { await (await browserLibrary()).importLibrary(incoming.library, false); } finally { await afterChange(); }
    }
    await onrefresh();
    await publish();
  }
  onMount(() => {
    let disposed = false;
    void action(async () => {
      folder = await dataFolder.state();
      backgroundOwned = await backgroundWorkAvailable();
      if (disposed) return;
      setup = folder.supported && !folder.prompted;
      sessionReady = folder.configured && folder.available && !folder.database;
      if (sessionReady && !backgroundOwned) await exchange();
    });
    const timer = setInterval(() => {
      if (disposed || backgroundOwned || busy || document.hidden || !sessionReady || !folder?.available || reviewOpen) return;
      void action(exchange);
    }, 60000);
    const visible = () => { if (!document.hidden && backgroundOwned) void onrefresh().catch(error => { failure = libraryFailure(error); }); };
    document.addEventListener("visibilitychange", visible);
    return () => { disposed = true; clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  });
</script>

{#if active}
<section class="folder-settings" aria-label={text("Library folder", "Папка библиотеки")}>
  <div class="folder-heading">
    <h3>{text("Library folder", "Папка библиотеки")}</h3>
    <UiHelp label={text("Library folder help", "Справка о папке библиотеки")} sections={[
      ...(folder?.database ? [
        { title: text("Exchange between devices", "Обмен между устройствами"), text: text("Choose a folder that Google Drive, Syncthing or another sync app keeps equal on your devices. Shravanam writes the library of this device there and reads the libraries of your other devices. The later change of a recording, note or cover wins, a removal is repeated on each device, and listening counts take the larger value. Changes of other devices wait while a recording plays.", "Выберите папку, которую Google Drive, Syncthing или другая программа держит одинаковой на ваших устройствах. Shravanam записывает туда библиотеку этого устройства и читает библиотеки других. Побеждает более позднее изменение записи, заметки или обложки, удаление повторяется на каждом устройстве, а из счётчиков прослушивания берётся больший. Во время воспроизведения изменения других устройств ждут.") },
        { title: text("Password", "Пароль"), text: text("The library, covers, subtitles and copies of recordings in the folder are encrypted with its password; only file names are visible. The copy of the settings is plain text without passwords. The library on this computer is not encrypted. Audio and video files do not go to the folder. A phone with the earlier library format does not take part in this exchange yet.", "Библиотека, обложки, субтитры и копии записей в папке зашифрованы её паролем, видны только имена файлов. Копия настроек - обычный текст без паролей. Библиотека на этом компьютере не шифруется. Аудио и видео в папку не попадают. Телефон с прежним форматом библиотеки в этом обмене пока не участвует.") },
      ] : [
      { title: text("Folder sync", "Синхронизация папки"), text: text("Choose a folder for library texts and positions. Google Drive, Syncthing or another sync app can transfer it between devices. The app merges only complete copies and keeps different edits for review. Playback caches and credentials stay on this device. Folder access requires a browser with folder selection or an updated APK.", "Выберите папку для текстов и позиций библиотеки. Google Drive, Syncthing или другой синхронизатор может переносить её между устройствами. Приложение объединяет целые копии и сохраняет разные правки для проверки. Кэш воспроизведения и пароли остаются на устройстве. Для доступа к папке нужен браузер с выбором папок или обновлённый APK.") },
      { title: text("Backup with files", "Копия с файлами"), text: text("Back up the library and available audio or video files to this folder. To restore on another device, review the library changes first, then select audio and video copies in the media section.", "Сохраните библиотеку и доступные аудио- и видеофайлы в эту папку. Для восстановления на другом устройстве сначала проверьте изменения библиотеки, затем выберите копии в разделе медиафайлов.") },
      ]),
      ...(connectionStatus ? [{title: text("Connection", "Подключение"), text: connectionStatus}] : []),
    ]} />
  </div>
  <div class="folder-choice">
    {#if folder?.configured}<small class="location" title={folder.label}>{folder.label}</small>
    {:else if folder}<small>{folder.supported ? text("Stored on this device", "На этом устройстве") : text("Folder access unavailable", "Папки недоступны")}</small>{/if}
    <BusyButton busy={busyAction === "choose"} label={text("Connecting folder…", "Подключение папки…")}><UiButton path={iconPaths.folderOpen} text={folder?.configured ? text("Change folder", "Сменить папку") : text("Choose folder", "Выбрать папку")} label={folder?.configured ? text("Change library folder", "Сменить папку библиотеки") : text("Choose library folder", "Выбрать папку библиотеки")} disabled={busy || !folder?.supported} onclick={choose} /></BusyButton>
    {#if folder?.configured}<UiButton label={text("Disconnect folder and keep files", "Отключить папку и сохранить файлы")} text={text("Disconnect folder", "Отключить папку")} path={iconPaths.disconnect} disabled={busy} onclick={() => action(async () => { folder = await dataFolder.disconnect(); sessionReady = false; })} />{/if}
  </div>
  {#if folder?.configured && !folder.database}
    <div class="setting-row wide"><span>{text("Library synchronization", "Синхронизация библиотеки")}</span><div class="folder-actions">
      <BusyButton busy={busyAction === "publish"} label={text("Saving to folder…", "Сохранение в папку…")}><UiButton label={backgroundOwned ? text("Sync folder now", "Синхронизировать папку") : text("Save to folder", "Сохранить в папку")} text={backgroundOwned ? text("Sync now", "Синхронизировать") : text("Save to folder", "Сохранить в папку")} path={iconPaths[backgroundOwned ? "refresh" : "save"]} disabled={busy || !folder.available} onclick={() => action(publish, "publish")} /></BusyButton>
      <BusyButton busy={busyAction === "inspect"} label={text("Reading folder changes…", "Чтение изменений из папки…")}><UiButton label={text("Review folder changes", "Проверить изменения из папки")} text={text("Review changes", "Проверить изменения")} path={iconPaths.history} disabled={busy || playing || !folder.available} onclick={() => action(inspect, "inspect")} /></BusyButton>
    </div></div>
    <div class="setting-row wide"><span>{text("Folder copies", "Копии в папке")}</span><div class="folder-actions">
      <BusyButton busy={busyAction === "backup"} label={text("Backing up…", "Копирование…")}><UiButton label={text("Back up library and files", "Копия библиотеки и файлов")} text={text("Back up library and files", "Копия библиотеки и файлов")} path={iconPaths.download} tone="primary" disabled={busy || !folder.available} onclick={backupToFolder} /></BusyButton>
    </div></div>
    <ErrorNotice message={!folder.available ? text("Select the folder again to restore access.", "Выберите папку снова, чтобы восстановить доступ.") : ""} />
    <FolderCleanup {russian} disabled={busy || !folder.available} />
    <small class="folder-feedback" role="status" title={message}>{message}</small>
  {/if}
</section>
{/if}
{#if folder?.database}<LibraryExchangeSettings {active} folder={folder.label} {russian} {onrefresh} />{/if}
{#if folder?.configured && folder.available && !folder.database}{#key `${folder.label}:${folderEpoch}`}<div hidden={!active}><MediaFolderSettings {active} folderAvailable={folder.available} {russian} {onrefresh} /></div>{/key}{/if}
<div hidden={!active || !folder?.configured || folder.database}><BackgroundWorkSettings {active} {russian} onreview={() => { void action(inspect); }} /></div>
<ErrorNotice message={failure} />
{#if setup}
<UiModalDialog layoutKey="data-folder-setup" title={text("Where to keep your library?", "Где хранить библиотеку?")} onclose={() => action(async () => { folder = await dataFolder.dismissSetup(); setup = false; })}>
  <ErrorNotice message={failure} />
  <p>{text("Choose a library folder. Your Google Drive, Syncthing or another sync app can transfer it between devices. You can change it in Settings → Data.", "Выберите папку библиотеки. Google Drive, Syncthing или другой синхронизатор сможет переносить её между устройствами. Изменить выбор можно в Настройки → Данные.")}</p>
  {#snippet actions()}<UiButton label={text("Keep on this device", "Оставить на устройстве")} text={text("Keep on device", "Оставить на устройстве")} disabled={busy} onclick={() => action(async () => { folder = await dataFolder.dismissSetup(); setup = false; })} /><UiButton label={text("Choose folder", "Выбрать папку")} text={text("Choose folder", "Выбрать папку")} disabled={busy} path={iconPaths.folderOpen} tone="primary" onclick={choose} />{/snippet}
</UiModalDialog>
{/if}
{#if reviewOpen && preview}
<UiModalDialog layoutKey="data-folder-review" title={text("Folder changes", "Изменения из папки")} onclose={closeReview}>
  <ErrorNotice message={failure} />
  <p>{text(`Devices: ${preview.devices}. New records: ${preview.added}. Conflicts: ${preview.conflicts}.`, `Устройств: ${preview.devices}. Новых записей: ${preview.added}. Конфликтов: ${preview.conflicts}.`)}</p>
  {#if preview.incomplete}<p role="status">{text("Some copies are incomplete. Only the last complete versions are shown.", "Часть копий ещё не загружена целиком. Показаны только последние целые версии.")}</p>{/if}
  <p>{text("Both versions of conflicting edits are kept. No media files are included in these snapshots.", "Обе версии конфликтующих правок сохранятся. Медиафайлы в эти снимки не входят.")}</p>
  {#snippet actions()}<BusyButton busy={busyAction === "apply"} label={text("Merging…", "Объединение…")}><UiButton label={text("Merge", "Объединить")} text={text("Merge", "Объединить")} path={iconPaths.check} disabled={busy || playing} onclick={() => action(apply, "apply")} /></BusyButton><UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={closeReview} />{/snippet}
</UiModalDialog>
{/if}

<style>
  .folder-settings { display: grid; gap: 4px; margin-bottom: 8px; min-width: 0; }
  .folder-heading, .folder-choice, .folder-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; }
  .folder-heading, .folder-choice { justify-content: space-between; min-width: 0; }
  .folder-choice > small { flex: 1 1 90px; min-width: 0; }
  .folder-actions :global(.ui-button), .folder-choice :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  p { margin: 6px 0; font-size: var(--ui-font-normal); line-height: 1.5; }
  .location { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  h3 { margin: 0; }
  .folder-actions { justify-content: flex-end; }
  small { color: var(--karatala-color-muted); }
  .folder-choice > small { font-size: var(--ui-font-small); }
  .folder-feedback { display: block; min-height: 16px; font-size: var(--ui-font-small); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
