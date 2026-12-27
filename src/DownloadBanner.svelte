<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import TransferIcon from "./TransferIcon.svelte";
  import type { DownloadProgress } from "./download-groups";
  /** A fixed banner above the mini player with the progress of the download queue. It covers the page, so it does not move the layout. A click opens Downloads. */
  let { progress, bottomOffset = 0, height = $bindable(0), russian, onopen }: { progress: DownloadProgress | undefined; bottomOffset?: number; height?: number; russian: boolean; onopen: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const facts = $derived.by(() => {
    if (!progress) return "";
    if (progress.state === "adding") return text(`Adding to the queue: ${progress.remaining}`, `Добавляется в очередь: ${progress.remaining}`);
    const state = progress.state === "waiting" ? text("Waiting", "Ожидание") : progress.state === "queued" ? text("Starting", "Начинается") : `${text("Downloading", "Скачивается")}${progress.percent === undefined ? "" : ` ${progress.percent}%`}`;
    return progress.remaining > 1 ? `${state} · ${text(`${progress.remaining - 1} more in queue`, `в очереди ещё ${progress.remaining - 1}`)}` : state;
  });
</script>

{#if progress}
  <div class="download-banner" bind:offsetHeight={height} style:bottom={`calc(${bottomOffset + 6}px + max(0px, var(--app-safe-bottom)))`} role="status">
    <UiButton variant="row" class="download-banner-button" label={text("Open downloads", "Открыть загрузки")} onclick={onopen}>
      <span class="download-banner-icon"><TransferIcon transfer={progress.state === "downloading" ? { state: "downloading", ...(progress.percent === undefined ? {} : { percent: progress.percent }) } : { state: "queued" }} {russian} size={20} /></span>
      <span class="download-banner-copy">
        <span class="download-banner-title">{progress.title}</span>
        <span class="download-banner-facts">{facts}</span>
      </span>
      <progress max="100" value={progress.state === "downloading" ? progress.percent ?? 0 : 0} aria-hidden="true"></progress>
    </UiButton>
  </div>
{/if}

<style>
  .download-banner { position: fixed; z-index: 23; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 2 * var(--app-page-inset))); }
  .download-banner :global(.download-banner-button) { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--app-space-half) var(--app-space-2); width: 100%; padding: var(--app-space-1) var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); text-align: start; }
  .download-banner-icon { display: flex; color: var(--karatala-color-focus); }
  .download-banner-copy { display: grid; min-width: 0; }
  .download-banner-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .download-banner-facts { color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
  progress { grid-column: 1 / -1; width: 100%; height: 3px; accent-color: var(--karatala-color-focus); }
</style>
