<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import TransferIcon from "./TransferIcon.svelte";
  /** A fixed banner above the mini player with the progress of the download queue. It covers the page, so it does not move the layout. A click opens Downloads. */
  let { progress, bottomOffset = 0, height = $bindable(0), russian, onopen }: { progress: { count: number; percent: number; title: string } | undefined; bottomOffset?: number; height?: number; russian: boolean; onopen: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

{#if progress}
  <div class="download-banner" bind:offsetHeight={height} style:bottom={`calc(${bottomOffset + 6}px + max(0px, var(--app-safe-bottom)))`} role="status">
    <UiButton variant="row" class="download-banner-button" label={text("Open downloads", "Открыть загрузки")} onclick={onopen}>
      <span class="download-banner-icon"><TransferIcon transfer={{ state: "downloading", percent: progress.percent }} {russian} size={26} /></span>
      <span class="download-banner-copy">
        <span class="download-banner-title">{progress.title}</span>
        <span class="download-banner-facts">{progress.count > 1 ? text(`${progress.count} in queue`, `В очереди: ${progress.count}`) : text("Downloading", "Загрузка")} · {progress.percent}%</span>
      </span>
      <progress max="100" value={progress.percent} aria-hidden="true"></progress>
    </UiButton>
  </div>
{/if}

<style>
  .download-banner { position: fixed; z-index: 23; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 2 * var(--app-page-inset))); }
  .download-banner :global(.download-banner-button) { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; width: 100%; padding: 6px 10px; border-radius: 10px; background: var(--ui-subtle-surface); text-align: start; }
  .download-banner-icon { display: flex; color: var(--ui-accent); }
  .download-banner-copy { display: grid; min-width: 0; }
  .download-banner-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .download-banner-facts { color: var(--ui-text-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
  progress { grid-column: 1 / -1; width: 100%; height: 3px; accent-color: var(--ui-accent); }
</style>
