<script lang="ts">
  import TransferIcon from "./TransferIcon.svelte";
  import WorkBanner from "./WorkBanner.svelte";
  import type { DownloadProgress } from "./download-groups";
  /** The banner of the download queue above the mini player (WorkBanner). A click opens Downloads. */
  let { progress, bottomOffset = 0, height = $bindable(0), russian, onopen }: { progress: DownloadProgress | undefined; bottomOffset?: number; height?: number; russian: boolean; onopen: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const facts = $derived.by(() => {
    if (!progress) return "";
    if (progress.state === "adding") return text(`Adding to the queue: ${progress.remaining}`, `Добавляется в очередь: ${progress.remaining}`);
    const state = progress.state === "waiting" ? text("Waiting", "Ожидание") : progress.state === "queued" ? text("Starting", "Начинается") : `${text("Downloading", "Скачивается")}${progress.percent === undefined ? "" : ` ${progress.percent}%`}`;
    return progress.remaining > 1 ? `${state} · ${text(`${progress.remaining - 1} more in queue`, `в очереди ещё ${progress.remaining - 1}`)}` : state;
  });
  $effect(() => { if (!progress) height = 0; });
</script>

{#if progress}
  <WorkBanner title={progress.title} {facts} percent={progress.state === "downloading" ? progress.percent ?? 0 : 0} label={text("Open downloads", "Открыть загрузки")} {bottomOffset} bind:height {onopen}>
    {#snippet icon()}<TransferIcon transfer={progress.state === "downloading" ? { state: "downloading", ...(progress.percent === undefined ? {} : { percent: progress.percent }) } : { state: "queued" }} {russian} size={20} />{/snippet}
  </WorkBanner>
{/if}
