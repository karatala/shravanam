<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  /**
   * A fixed banner of background work above the mini player: an icon, a title, a short facts line and a progress line. It covers the page, so it does not
   * move the layout. A click opens the owner page of the work; actions (Cancel, Open, Retry, Close) sit at its right. The download queue and local
   * transcription use it (DownloadBanner, TranscriptionBanner), so both have one look. percent: undefined gives no progress line, null a line without a value. inline: in the flow of the page, for the gallery samples. Without onopen the banner only informs (StatusBanner): its text is not a button.
   */
  let { title, facts, percent, label, inline = false, bottomOffset = 0, height = $bindable(0), icon, actions, onopen }: { title: string; facts: string; percent?: number | null; label: string; inline?: boolean; bottomOffset?: number; height?: number; icon: Snippet; actions?: Snippet; onopen?: () => void } = $props();
</script>

<div class={["work-banner", inline && "is-inline"]} data-bottom-stack={inline ? undefined : ""} bind:offsetHeight={height} style:bottom={inline ? undefined : `calc(${bottomOffset + 6}px + max(0px, var(--app-safe-bottom)))`} role="status">
  {#snippet body()}
    <span class="work-banner-icon">{@render icon()}</span>
    <span class="work-banner-copy">
      <span class="work-banner-title">{title}</span>
      {#if facts}<span class="work-banner-facts">{facts}</span>{/if}
    </span>
  {/snippet}
  {#if onopen}<UiButton variant="row" class="work-banner-button" {label} onclick={onopen}>{@render body()}</UiButton>{:else}<span class="work-banner-plain">{@render body()}</span>{/if}
  {#if actions}<span class="work-banner-actions">{@render actions()}</span>{/if}
  {#if percent !== undefined}<progress max="100" value={percent ?? undefined} aria-hidden="true"></progress>{/if}
</div>

<style>
  .work-banner { position: fixed; z-index: 23; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 2 * var(--app-page-inset))); display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: var(--app-space-1); row-gap: var(--app-space-half); padding: var(--app-space-1) var(--app-space-2); box-sizing: border-box; border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); }
  .work-banner.is-inline { position: static; transform: none; width: 100%; }
  .work-banner :global(.work-banner-button) { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--app-space-2); width: 100%; min-width: 0; padding: 0; background: none; text-align: start; }
  .work-banner :global(.work-banner-button:hover:where([data-ui-hover="true"] *)) { background: color-mix(in srgb, var(--karatala-color-text) 7%, transparent); }
  .work-banner-plain { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--app-space-2); min-width: 0; min-height: var(--karatala-control-medium, 32px); }
  .work-banner-icon { display: flex; color: var(--karatala-color-focus); }
  .work-banner-copy { display: grid; min-width: 0; }
  .work-banner-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); }
  .work-banner-facts { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
  .work-banner-actions { display: flex; align-items: center; gap: var(--app-space-1); }
  progress { grid-column: 1 / -1; width: 100%; }
</style>
