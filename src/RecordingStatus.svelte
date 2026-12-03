<script lang="ts">
  import Icon from "./Icon.svelte";
  import RecordingResourceLinks from "./RecordingResourceLinks.svelte";
  import type { RecordingCardData } from "./recording-card";
  import type { Library } from "./data/model";
  import type { PlaybackState } from "./playback";
  import { androidPlayer } from "./android-player";
  import { sourceBridge } from "./source-client";
  import { canonicalTransferUrl } from "./transfer-queue";
  import { downloadAvailabilityFor, type DownloadAvailability, type DownloadStatus } from "./offline-downloads";
  import { untrack } from "svelte";

  let { library, mediaId, resources, playback, active, platform, russian, onread, onavailability }: {
    library: Library | null; mediaId: string | null; resources: RecordingCardData["resources"]; playback: PlaybackState; active: boolean; platform: "desktop" | "android" | "browser"; russian: boolean;
    onread: (mediaId: string, recordId: string) => void; onavailability?: (state: DownloadAvailability, url: string, matches: readonly DownloadStatus[]) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const media = $derived(library?.records.find(record => record.kind === "media" && record.id === mediaId));
  const source = $derived(media?.kind === "media" ? library?.records.find(record => record.kind === "source" && record.id === media.value.sourceId) : undefined);
  const url = $derived(source?.kind === "source" ? source.value.url : playback.sourceUrl ?? "");
  let download = $state<DownloadAvailability>("unknown");
  let matches = $state.raw<readonly DownloadStatus[]>([]);
  let refreshCurrent: (() => void) | undefined;
  const local = $derived(!url && !!playback.currentId);
  $effect(() => { const state = local || playback.offline ? "ready" : download, address = url, items = matches; untrack(() => onavailability?.(state, address, items)); });
  const storage = $derived(local || playback.offline || download === "ready" ? { icon: "download" as const, label: local ? text("Local file", "Локальный файл") : text("Available offline", "Скачано для прослушивания без сети") } : download === "pending" ? { icon: "download" as const, label: text("Download in progress", "Загрузка файла") } : { icon: "globe" as const, label: download === "unknown" ? text("Online source · offline copy not checked", "Онлайн-источник · офлайн-копия не проверена") : text("Online source · not downloaded", "Онлайн-источник · файл не скачан") });
  function canonical(value: string) { try { return canonicalTransferUrl(value); } catch { return ""; } }
  export function refreshDownload() { refreshCurrent?.(); }
  $effect(() => {
    const target = canonical(url);
    const enabled = active && !!target && platform !== "browser";
    download = "unknown";
    matches = [];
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
          matches = items.filter(item => canonical(item.url) === target);
          download = downloadAvailabilityFor(matches);
        }
      } catch { if (!disposed) download = "unknown"; }
      finally {
        reading = false;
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
  <span data-ui-tooltip={storage.label}><Icon name={storage.icon} label={storage.label} size={16} /></span>
  <RecordingResourceLinks {resources} {mediaId} {russian} {onread} compact />
</div>

<style>
  .recording-status { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 2px; min-width: 0; min-height: 22px; color: var(--ui-text-muted); }
  .recording-status > span { display: inline-flex; }
</style>
