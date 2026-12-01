<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { Library } from "./data/model";
  import type { PlaybackState } from "./playback";
  import { androidPlayer } from "./android-player";
  import { sourceBridge } from "./source-client";
  import { canonicalTransferUrl } from "./transfer-queue";
  import { untrack } from "svelte";

  let { library, mediaId, playback, active, platform, russian, onavailability }: { library: Library | null; mediaId: string | null; playback: PlaybackState; active: boolean; platform: "desktop" | "android" | "browser"; russian: boolean; onavailability?: (state: "unknown" | "none" | "ready" | "pending", url: string) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const media = $derived(library?.records.find(record => record.kind === "media" && record.id === mediaId));
  const source = $derived(media?.kind === "media" ? library?.records.find(record => record.kind === "source" && record.id === media.value.sourceId) : undefined);
  const url = $derived(source?.kind === "source" ? source.value.url : playback.sourceUrl ?? "");
  const tracks = $derived(library?.records.filter(record => record.kind === "text" && record.value.targetId === mediaId && ["subtitle", "transcript"].includes(record.value.role)).length ?? 0);
  const hasDescription = $derived(library?.records.some(record => record.kind === "text" && record.value.targetId === mediaId && record.value.role === "description" && (record.value.edited !== null || !/^yt-[a-f0-9]{22}-description$/.test(record.id)) && (record.value.edited ?? record.value.original).trim()));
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
  {#if hasDescription}<span data-ui-tooltip={text("Description saved", "Описание сохранено")}><Icon name="description" label={text("Description saved", "Описание сохранено")} size={16} /></span>{/if}
  {#if tracks}<span data-ui-tooltip={text(`Saved subtitle tracks: ${tracks}`, `Сохранено дорожек субтитров: ${tracks}`)}><Icon name="subtitles" label={text(`Saved subtitle tracks: ${tracks}`, `Сохранено дорожек субтитров: ${tracks}`)} size={16} /></span>{/if}
</div>

<style>
  .recording-status { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 18px; color: var(--ui-text-muted); }
  .recording-status > span { display: inline-flex; }
</style>
