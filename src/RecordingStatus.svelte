<script lang="ts">
  import Icon from "./Icon.svelte";
  import RecordingResourceLinks from "./RecordingResourceLinks.svelte";
  import type { RecordingCardData } from "./recording-card";
  import type { Library } from "./data/model";
  import type { PlaybackState } from "./playback";
  import { androidPlayer } from "./android-player";
  import { sourceBridge } from "./source-client";
  import { canonicalTransferUrl } from "./transfer-queue";
  import { untrack } from "svelte";

  let { library, mediaId, resources, playback, active, platform, russian, onread, onavailability }: {
    library: Library | null; mediaId: string | null; resources: RecordingCardData["resources"]; playback: PlaybackState; active: boolean; platform: "desktop" | "android" | "browser"; russian: boolean;
    onread: (mediaId: string, recordId: string) => void; onavailability?: (state: "unknown" | "none" | "ready" | "pending", url: string) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const media = $derived(library?.records.find(record => record.kind === "media" && record.id === mediaId));
  const source = $derived(media?.kind === "media" ? library?.records.find(record => record.kind === "source" && record.id === media.value.sourceId) : undefined);
  const url = $derived(source?.kind === "source" ? source.value.url : playback.sourceUrl ?? "");
  let download = $state<"unknown" | "none" | "ready" | "pending">("unknown");
  const local = $derived(!url && !!playback.currentId);
  $effect(() => { const state = local || playback.offline ? "ready" : download, address = url; untrack(() => onavailability?.(state, address)); });
  const storage = $derived(local || playback.offline || download === "ready" ? { icon: "download" as const, label: local ? text("Local file", "Локальный файл") : text("Available offline", "Скачано для прослушивания без сети") } : download === "pending" ? { icon: "download" as const, label: text("Download in progress", "Загрузка файла") } : { icon: "globe" as const, label: download === "unknown" ? text("Online source · offline copy not checked", "Онлайн-источник · офлайн-копия не проверена") : text("Online source · not downloaded", "Онлайн-источник · файл не скачан") });
  function canonical(value: string) { try { return canonicalTransferUrl(value); } catch { return ""; } }
  $effect(() => {
    const target = canonical(url);
    const enabled = active && !!target && platform !== "browser";
    download = "unknown";
    if (!enabled) return;
    let disposed = false, reading = false;
    async function refresh() {
      if (disposed || reading || document.hidden) return;
      reading = true;
      try {
        const items = platform === "android" ? (await androidPlayer.getDownloads()).items : (await sourceBridge()?.getState())?.downloads ?? [];
        const matches = items.filter(item => canonical(item.url) === target);
        if (!disposed) download = matches.some(item => item.status === "ready") ? "ready" : matches.some(item => ["queued", "waiting", "downloading", "finishing"].includes(item.status)) ? "pending" : "none";
      } catch { if (!disposed) download = "unknown"; }
      finally { reading = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { disposed = true; clearInterval(timer); };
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
