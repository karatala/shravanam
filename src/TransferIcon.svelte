<script lang="ts">
  import { iconPaths } from "./icon-paths";
  import { transferLabel, type RecordingTransfer } from "./recording-transfer";

  // One file state icon for cards, the player, the mini player, the queue and Downloads (card variant 2, 2026-12-26).
  // Each state has its own shape, so color is never the only sign: cloud = online only, ring = part in the cache, clock = waiting,
  // ring with an arrow = downloading, ring with two bars = paused, triangle = failed, arrow into a tray = downloaded. Only running work moves.
  let { transfer, russian, size = 16 }: { transfer: RecordingTransfer; russian: boolean; size?: number } = $props();
  const label = $derived(transferLabel(transfer, russian));
  /** A cache ring needs a known share; without it the cache shows the stacked discs. */
  const ring = $derived(transfer.state === "downloading" || transfer.state === "caching" || transfer.state === "paused" || transfer.state === "cached" && transfer.percent !== undefined);
  const discs = $derived((transfer.state === "caching" || transfer.state === "cached") && transfer.percent === undefined);
  const glyph = $derived(transfer.state === "saved" ? iconPaths.downloaded : transfer.state === "failed" ? iconPaths.failed : transfer.state === "stopped" ? iconPaths.close : transfer.state === "queued" ? iconPaths.waiting : transfer.state === "online" ? iconPaths.cloud : undefined);
</script>

<span class="transfer-icon {transfer.state}" role="img" aria-label={label} data-ui-tooltip={label} style:width={`${size}px`} style:height={`${size}px`}>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {#if ring}
      <circle class="track" cx="12" cy="12" r="10.75" pathLength="100" />
      <circle class="progress" class:unknown={transfer.percent === undefined} cx="12" cy="12" r="10.75" pathLength="100" stroke-dasharray={`${transfer.percent ?? 25} 100`} />
      {#if transfer.state === "downloading"}<path class="arrow" d="M12,6.5V15M8.5,11.5L12,15L15.5,11.5" />{:else if transfer.state === "paused"}<path class="bars" d="M10,8.5V15.5M14,8.5V15.5" />{/if}
    {:else if discs}
      <g class="glyph">
        <path class="disc bottom" d="M4,14V17C4,19.21 7.58,21 12,21C16.42,21 20,19.21 20,17V14C20,16.21 16.42,18 12,18C7.58,18 4,16.21 4,14Z" />
        <path class="disc middle" d="M4,9V12C4,14.21 7.58,16 12,16C16.42,16 20,14.21 20,12V9C20,11.21 16.42,13 12,13C7.58,13 4,11.21 4,9Z" />
        <path class="disc top" d="M12,3C7.58,3 4,4.79 4,7C4,9.21 7.58,11 12,11C16.42,11 20,9.21 20,7C20,4.79 16.42,3 12,3Z" />
      </g>
    {:else if glyph}<path class="glyph" d={glyph} />{/if}
  </svg>
</span>

<style>
  .transfer-icon { display: inline-flex; flex: none; color: var(--karatala-color-focus); }
  .online, .stopped { color: var(--karatala-color-muted); }
  .queued { color: var(--karatala-color-text); }
  .failed { color: var(--app-danger); }
  .caching, .cached { color: var(--app-cache-color); }
  .paused { color: var(--app-paused-color); }
  .saved { color: var(--app-done-color); }
  svg { width: 100%; height: 100%; overflow: visible; }
  .glyph { fill: currentColor; }
  circle { fill: none; stroke: currentColor; stroke-width: 2.5; }
  .arrow, .bars { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  .track { opacity: .28; }
  /* The ring starts at the top and fills clockwise. Cache and pause rings are a fixed share; only a running download moves. */
  .progress { transform: rotate(-90deg); transform-origin: 12px 12px; transition: stroke-dasharray .4s linear; }
  .downloading .arrow { animation: transfer-fall 1.1s ease-in infinite; }
  .caching .disc { animation: transfer-fill 1.2s ease-in-out infinite; }
  .caching .middle { animation-delay: .2s; }
  .caching .top { animation-delay: .4s; }
  .progress.unknown { animation: transfer-turn 1s linear infinite; }
  .paused .progress.unknown, .cached .progress.unknown { animation: none; }
  @keyframes transfer-fall { 0% { transform: translateY(-4px); opacity: 0; } 35%, 70% { opacity: 1; } 100% { transform: translateY(2px); opacity: 0; } }
  @keyframes transfer-fill { 0%, 100% { opacity: .25; } 45%, 70% { opacity: 1; } }
  @keyframes transfer-turn { from { transform: rotate(-90deg); } to { transform: rotate(270deg); } }
  @media (prefers-reduced-motion: reduce) { .arrow, .disc, .progress.unknown { animation: none !important; } }
</style>
