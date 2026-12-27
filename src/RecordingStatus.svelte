<script lang="ts">
  import Icon from "./Icon.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import RecordingResourceLinks from "./RecordingResourceLinks.svelte";
  import type { RecordingCardData } from "./recording-card";
  import type { Library } from "./data/model";
  import type { PlaybackState } from "./playback";
  import { androidPlayer } from "./android-player";
  import { sourceBridge } from "./source-client";
  import { canonicalTransferUrl } from "./transfer-queue";
  import { formatMegabytes } from "./recording-card";
  import { downloadAvailabilityFor, type DownloadAvailability, type DownloadStatus } from "./offline-downloads";
  import { untrack } from "svelte";
  import TransferIcon from "./TransferIcon.svelte";
  import { recordingTransfers, type RecordingTransfer } from "./recording-transfer";
  import { readCachedAvailability, writeCachedAvailability } from "./player-startup-cache";

  let { library, mediaId, resources, playback, active, platform, russian, size, onread, onavailability }: {
    library: Library | null; mediaId: string | null; resources: RecordingCardData["resources"]; playback: PlaybackState; active: boolean; platform: "desktop" | "android" | "browser"; russian: boolean;
    /** File size in bytes. A stored file shows its size in place of the offline icon. */
    size?: number;
    onread: (mediaId: string, recordId: string) => void; onavailability?: (state: DownloadAvailability, url: string, matches: readonly DownloadStatus[]) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const media = $derived(library?.records.find(record => record.kind === "media" && record.id === mediaId));
  const source = $derived(media?.kind === "media" ? library?.records.find(record => record.kind === "source" && record.id === media.value.sourceId) : undefined);
  const url = $derived(source?.kind === "source" ? source.value.url : playback.sourceUrl ?? "");
  let download = $state<DownloadAvailability>("unknown");
  // The first offline-index read after a recording change shows the last confirmed state or a spinner, not an unchecked online source.
  let checking = $state(false);
  let matches = $state.raw<readonly DownloadStatus[]>([]);
  let refreshCurrent: (() => void) | undefined;
  // While a link opens, its address is not known yet. It must not look like a saved local file.
  const opening = $derived(!url && !!playback.loading);
  const local = $derived(!url && !!playback.currentId && !opening);
  $effect(() => { const state = local || playback.offline && download !== "none" ? "ready" : download, address = url, items = matches; untrack(() => onavailability?.(state, address, items)); });
  function canonical(value: string) { try { return canonicalTransferUrl(value); } catch { return ""; } }
  // Library records and the native snapshot may spell the same address differently; only a different recording restarts the check.
  const target = $derived(canonical(url));
  const cached = $derived(checking && target ? readCachedAvailability(localStorage, target) : undefined);
  const shown = $derived(download === "unknown" && cached ? cached : download);
  const storage = $derived(local || playback.offline || shown === "ready" ? { icon: "download" as const, label: local ? text("Local file", "Локальный файл") : text("Available offline", "Скачано для прослушивания без сети") } : shown === "pending" ? { icon: "download" as const, label: text("Download in progress", "Загрузка файла") } : { icon: "globe" as const, label: shown === "unknown" ? text("Online source · offline copy not checked", "Онлайн-источник · офлайн-копия не проверена") : text("Online source · not downloaded", "Онлайн-источник · файл не скачан") });
  const transfer = $derived.by((): RecordingTransfer => {
    if (local || playback.offline) return { state: "saved" };
    const found = target ? recordingTransfers(matches, playback.cachedStreams).get(target) : undefined;
    return found ?? (shown === "ready" ? { state: "saved" } : shown === "pending" ? { state: "downloading" } : { state: "online" });
  });
  export function refreshDownload() { refreshCurrent?.(); }
  $effect(() => {
    const address = target;
    const enabled = active && !!address && platform !== "browser";
    download = "unknown";
    matches = [];
    checking = enabled;
    if (!enabled) return;
    let disposed = false, reading = false, refreshRequested = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (disposed) return;
      if (reading) { refreshRequested = true; return; }
      clearTimeout(timer);
      if (document.hidden) return;
      reading = true;
      try {
        const items = platform === "android" ? (await androidPlayer.getDownloads()).items : (await sourceBridge()?.getState())?.downloads ?? [];
        if (!disposed) {
          matches = items.filter(item => canonical(item.url) === address);
          download = downloadAvailabilityFor(matches);
          writeCachedAvailability(localStorage, address, download);
        }
      } catch { if (!disposed) download = "unknown"; }
      finally {
        reading = false;
        if (!disposed) checking = false;
        if (!disposed) {
          if (refreshRequested) { refreshRequested = false; void refresh(); }
          else timer = setTimeout(refresh, download === "pending" ? 1000 : 5000);
        }
      }
    }
    refreshCurrent = refresh;
    document.addEventListener("visibilitychange", refresh);
    void refresh();
    return () => { disposed = true; refreshCurrent = undefined; clearTimeout(timer); document.removeEventListener("visibilitychange", refresh); };
  });
</script>

<div class="recording-status" aria-label={text("Recording status", "Статус записи")}>
  {#if opening}<InlineSpinner label={text("Opening…", "Открытие…")} />{:else if checking && shown === "unknown" && !local && !playback.offline}<InlineSpinner label={text("Checking offline copy…", "Проверка офлайн-копии…")} />
  {:else if size && (local || playback.offline || shown === "ready")}<span class="file-size" data-ui-tooltip={storage.label} aria-label={storage.label + " · " + formatMegabytes(size, russian)}>{formatMegabytes(size, russian)}</span>
  {:else if local || transfer.state !== "online" || download !== "unknown" || cached}<TransferIcon {transfer} {russian} size={22} />{:else}<span data-ui-tooltip={storage.label}><Icon name="cloud" label={storage.label} size={18} /></span>{/if}
  <RecordingResourceLinks {resources} {mediaId} {russian} {onread} compact />
</div>

<style>
  .recording-status { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--app-space-half); min-width: 0; min-height: 22px; color: var(--karatala-color-muted); }
  .recording-status > span { display: inline-flex; }
  .file-size { padding-inline: var(--app-space-1); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
</style>
