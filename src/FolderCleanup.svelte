<script lang="ts">
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { dataFolder } from "./data-folder-client";
  import { requestLibrary, libraryFailure } from "./library-client";
  import { browserLibrary } from "./data/browser-store";
  import { inspectFolderCleanup, applyFolderCleanup, type FolderCleanup } from "./data/folder-cleanup";
  let { russian = false, disabled = false }: { russian?: boolean; disabled?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const native = Capacitor.isNativePlatform() || Boolean(window.shravanamDesktopHost || window.shravanamBunHost);
  let busy = $state(false), failure = $state(""), message = $state("");
  let preview = $state.raw<FolderCleanup | null>(null);
  async function action(operation: () => Promise<void>) {
    if (busy) return;
    busy = true; failure = "";
    try { await operation(); }
    catch (error) { failure = libraryFailure(error).split(" / ")[russian ? 1 : 0] ?? libraryFailure(error); }
    finally { busy = false; }
  }
  async function inspect() {
    const deviceId = native ? (await requestLibrary({type:"state"})).sync?.deviceId : await (await browserLibrary()).deviceId();
    preview = await inspectFolderCleanup(dataFolder, deviceId);
  }
  async function remove() {
    if (!preview) return;
    const count = await applyFolderCleanup(dataFolder, preview);
    preview = null; message = text(`Removed old copies: ${count}`, `Удалено старых копий: ${count}`);
  }
</script>
<div class="cleanup"><BusyButton busy={busy && !preview} label={text("Reading folder copies…", "Чтение копий в папке…")}><UiButton label={text("Clean up old folder copies", "Очистить старые копии в папке")} text={text("Clean up old copies", "Очистить старые копии")} path={iconPaths.delete} disabled={disabled || busy} onclick={() => action(inspect)} /></BusyButton><small class="feedback" role="status" title={message}>{message}</small></div>
<ErrorNotice message={failure} />
{#if preview}<UiModalDialog layoutKey="folder-cleanup" title={text("Remove old copies?", "Удалить старые копии?")} onclose={() => { if (!busy) preview = null; }}><p>{text(`${preview.names.length} copies · ${(preview.bytes / 1000000).toFixed(1)} MB`, `${preview.names.length} копий · ${(preview.bytes / 1000000).toFixed(1)} МБ`)}</p><p>{text("Keep the latest three verified copies from this device. Copies from other devices, personal files and local backups stay untouched. The folder synchronizer may also remove these old copies in the cloud.", "Три последние проверенные копии этого устройства останутся. Копии других устройств, личные файлы и локальные резервные копии сохранятся. Синхронизатор папки может удалить старые копии и в облаке.")}</p>{#if !preview.names.length}<p>{text("No old copies to remove. Three verified copies are required before cleanup.", "Нет старых копий для удаления. Для очистки нужны три проверенные копии.")}</p>{/if}<ErrorNotice message={failure} />{#snippet actions()}<UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={() => { preview = null; }} /><BusyButton busy={busy} label={text("Removing old copies…", "Удаление старых копий…")}><UiButton label={text("Remove old copies", "Удалить старые копии")} text={text("Remove", "Удалить")} path={iconPaths.delete} disabled={busy || !preview?.names.length} onclick={() => action(remove)} /></BusyButton>{/snippet}</UiModalDialog>{/if}
<style>.cleanup { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; } small { color: var(--karatala-color-muted); } .feedback { flex: 1; min-width: 0; height: 16px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } p { font-size: var(--ui-font-normal); line-height: 1.5; }</style>
