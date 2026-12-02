<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { registerApplicationWriter, flushApplicationWrites } from "./application-writes";
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import { dataFolder } from "./data-folder-client";
  import { inspectFolder, publishFolder, applyFolder, type DataFolderState } from "./data/folder-sync";
  import { encodeArchive, decodeArchive, hashText } from "./data/archive";
  import { canonical } from "./data/model";
  import { publicationChanges } from "./data/causal";
  import { requestLibrary, libraryFailure } from "./library-client";
  import { browserLibrary } from "./data/browser-store";
  import { iconPaths } from "./icon-paths";
  import ErrorNotice from "./ErrorNotice.svelte";
  import FolderCleanup from "./FolderCleanup.svelte";
  import { mediaFolderRequest } from "./media-folder-client";
  import type { MediaFolderState } from "./data/media-folder";
  import MediaFolderSettings from "./MediaFolderSettings.svelte";
  import BackgroundWorkSettings from "./BackgroundWorkSettings.svelte";
  import { backgroundWork, backgroundWorkAvailable } from "./background-client";

  let { active = false, playing = false, beforeExport, beforeChange, afterChange, onrefresh }: { active?: boolean; playing?: boolean; beforeExport: () => Promise<void>; beforeChange: () => Promise<void>; afterChange: () => Promise<void>; onrefresh: () => Promise<unknown> } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const native = Boolean(window.shravanamDesktopHost || window.shravanamBunHost || Capacitor.isNativePlatform());
  let folder = $state<DataFolderState | null>(null);
  let busy = $state(false);
  let failure = $state("");
  let message = $state("");
  let setup = $state(false);
  let preview = $state.raw<Awaited<ReturnType<typeof inspectFolder>> | null>(null);
  let reviewOpen = $state(false);
  let sessionReady = false;
  let folderEpoch = $state(0);
  let importDeferred = false;
  let backgroundOwned = $state(false);
  onDestroy(registerApplicationWriter(async () => { if (busy || reviewOpen || setup) throw new Error(text("Finish the folder operation before updating.", "Завершите действие с папкой перед обновлением.")); }));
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
    });
  }
  async function action(operation: () => Promise<void>) {
    if (busy) return;
    busy = true; failure = "";
    try { await operation(); }
    catch (error) { const label = libraryFailure(error).split(" / "); failure = russian ? label.at(-1)! : label[0]; }
    finally { busy = false; }
  }
  async function choose() {
    if (busy) return;
    // dataFolder.choose invokes the browser picker before its first await.
    const result = dataFolder.choose();
    await action(async () => { folder = await result; if (folder.configured && folder.available) { folderEpoch++; setup = false; sessionReady = true; importDeferred = false; await publish(); if (!playing) { await inspect(); if (!preview?.changed) { preview = null; reviewOpen = false; } } } });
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
      sessionReady = folder.configured && folder.available;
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
  <div class="folder-heading"><strong>{text("Library folder", "Папка библиотеки")}</strong><span class="spacer"></span><UiHelp label={text("Library folder help", "Справка о папке библиотеки")} sections={[{ title: text("Folder sync", "Синхронизация папки"), text: text("Choose a folder that your Google Drive, Syncthing or another sync app transfers between devices. Each device publishes separate checked copies. Only complete copies are merged; different edits remain available for review. Playback caches and credentials stay on this device.", "Выберите папку, которую Google Drive, Syncthing или другой синхронизатор переносит между устройствами. Каждое устройство сохраняет отдельные проверенные копии. Объединяются только целые копии; разные правки остаются для выбора. Кэш воспроизведения и пароли хранятся на устройстве.") }]} /><UiButton path={iconPaths.folderOpen} text={folder?.configured ? text("Change", "Изменить") : text("Choose folder", "Выбрать папку")} label={text("Choose library folder", "Выбрать папку библиотеки")} disabled={busy || !folder?.supported} onclick={choose} /></div>
  {#if folder?.configured}<p class="location">{folder.label}</p>
    <div class="folder-actions"><UiButton label={text("Save to folder", "Сохранить в папку")} path={iconPaths.save} disabled={busy || !folder.available} onclick={() => action(publish)} /><UiButton label={text("Review folder changes", "Изменения из папки")} text={text("Review changes", "Посмотреть изменения")} path={iconPaths.refresh} disabled={busy || playing || !folder.available} onclick={() => action(inspect)} /><span class="spacer"></span><UiButton label={text("Disconnect folder, keep files", "Отключить папку, сохранив файлы")} path={iconPaths.close} disabled={busy} onclick={() => action(async () => { folder = await dataFolder.disconnect(); sessionReady = false; })} /></div>
    <UiButton label={text("Back up library and files", "Копия библиотеки и файлов")} text={text("Back up library and files", "Копия библиотеки и файлов")} path={iconPaths.download} tone="primary" disabled={busy || !folder.available} onclick={backupToFolder} />
    <ErrorNotice message={!folder.available ? text("Select the folder again to restore access.", "Выберите папку снова, чтобы восстановить доступ.") : ""} />
    <FolderCleanup {russian} disabled={busy || !folder.available} />
  {:else if folder?.supported}<p>{text("Choose a folder for your library texts and positions.", "Выберите папку для текстов и позиций библиотеки.")}</p>{/if}
  {#if folder && !folder.supported}<p>{text("Folder access needs an updated APK or a browser with folder selection.", "Для доступа к папке нужен обновлённый APK или браузер с выбором папок.")}</p>{/if}
  <small class="folder-feedback" role="status" title={message}>{message}</small>
</section>
{/if}
{#if folder?.configured && folder.available}{#key `${folder.label}:${folderEpoch}`}<div hidden={!active}><MediaFolderSettings {active} folderAvailable={folder.available} {russian} {onrefresh} /></div>{/key}{/if}
<div hidden={!active || !folder?.configured}><BackgroundWorkSettings {active} {russian} onreview={() => { void action(inspect); }} /></div>
<ErrorNotice message={failure} />
{#if setup}
<ModalDialog layoutKey="data-folder-setup" title={text("Where to keep your library?", "Где хранить библиотеку?")} onclose={() => action(async () => { folder = await dataFolder.dismissSetup(); setup = false; })}>
  <ErrorNotice message={failure} />
  <p>{text("Choose a library folder. Your Google Drive, Syncthing or another sync app can transfer it between devices. You can change it in Settings → Data.", "Выберите папку библиотеки. Google Drive, Syncthing или другой синхронизатор сможет переносить её между устройствами. Изменить выбор можно в Настройки → Данные.")}</p>
  {#snippet actions()}<UiButton label={text("Choose folder", "Выбрать папку")} text={text("Choose folder", "Выбрать папку")} disabled={busy} path={iconPaths.folderOpen} onclick={choose} /><UiButton label={text("Keep on this device", "Пока на устройстве")} text={text("Later", "Позже")} disabled={busy} onclick={() => action(async () => { folder = await dataFolder.dismissSetup(); setup = false; })} />{/snippet}
</ModalDialog>
{/if}
{#if reviewOpen && preview}
<ModalDialog layoutKey="data-folder-review" title={text("Folder changes", "Изменения из папки")} onclose={closeReview}>
  <ErrorNotice message={failure} />
  <p>{text(`Devices: ${preview.devices}. New records: ${preview.added}. Conflicts: ${preview.conflicts}.`, `Устройств: ${preview.devices}. Новых записей: ${preview.added}. Конфликтов: ${preview.conflicts}.`)}</p>
  {#if preview.incomplete}<p role="status">{text("Some copies are incomplete. Only the last complete versions are shown.", "Часть копий ещё не загружена целиком. Показаны только последние целые версии.")}</p>{/if}
  <p>{text("Both versions of conflicting edits are kept. No media files are included in these snapshots.", "Обе версии конфликтующих правок сохранятся. Медиафайлы в эти снимки не входят.")}</p>
  {#snippet actions()}<UiButton label={text("Merge", "Объединить")} text={text("Merge", "Объединить")} path={iconPaths.check} disabled={busy || playing} onclick={() => action(apply)} /><UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={closeReview} />{/snippet}
</ModalDialog>
{/if}

<style>
  .folder-settings { margin-bottom: 12px; min-width: 0; }
  .folder-heading, .folder-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .spacer { flex: 1; }
  p { margin: 6px 0; font-size: 12px; line-height: 1.5; }
  .location { overflow-wrap: anywhere; color: var(--ui-text-muted); }
  strong { font-size: 13px; font-weight: 500; }
  small { color: var(--ui-text-muted); }
  .folder-feedback { display: block; min-height: 16px; font-size: 11px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
