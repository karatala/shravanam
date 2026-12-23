<script lang="ts">
  import { iconPaths } from "./icon-paths";
  import { transferLabel, type RecordingTransfer } from "./recording-transfer";

  // Shows where the bytes of a recording go. Only running work moves: a falling arrow is a download, filling discs are the stream cache.
  let { transfer, russian, size = 20 }: { transfer: RecordingTransfer; russian: boolean; size?: number } = $props();
  const label = $derived(transferLabel(transfer, russian));
  const ring = $derived(transfer.state === "downloading" || transfer.state === "caching" || transfer.state === "queued" || transfer.state === "cached" && transfer.percent !== 100);
</script>

<span class="transfer-icon {transfer.state}" role="img" aria-label={label} data-ui-tooltip={label} style:width={`${size}px`} style:height={`${size}px`}>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {#if ring}
      <circle class="track" cx="12" cy="12" r="10.75" pathLength="100" />
      {#if transfer.state !== "queued"}<circle class="progress" class:unknown={transfer.percent === undefined} cx="12" cy="12" r="10.75" pathLength="100" stroke-dasharray={`${transfer.percent ?? 25} 100`} />{/if}
    {/if}
    <g class="glyph" class:inside-ring={ring}>
      {#if transfer.state === "downloading" || transfer.state === "queued"}
        <path d="M5,20H19V18H5Z" /><path class="arrow" d="M19,9H15V3H9V9H5L12,16L19,9Z" />
      {:else if transfer.state === "caching" || transfer.state === "cached"}
        <path class="disc bottom" d="M4,14V17C4,19.21 7.58,21 12,21C16.42,21 20,19.21 20,17V14C20,16.21 16.42,18 12,18C7.58,18 4,16.21 4,14Z" />
        <path class="disc middle" d="M4,9V12C4,14.21 7.58,16 12,16C16.42,16 20,14.21 20,12V9C20,11.21 16.42,13 12,13C7.58,13 4,11.21 4,9Z" />
        <path class="disc top" d="M12,3C7.58,3 4,4.79 4,7C4,9.21 7.58,11 12,11C16.42,11 20,9.21 20,7C20,4.79 16.42,3 12,3Z" />
      {:else}<path d={iconPaths[transfer.state === "saved" ? "saved" : transfer.state === "failed" ? "alert" : transfer.state === "stopped" ? "close" : "cloud"]} />{/if}
    </g>
  </svg>
</span>

<style>
  .transfer-icon { display: inline-flex; flex: none; color: var(--karatala-color-focus); }
  .online, .stopped { color: var(--karatala-color-muted); }
  .queued { color: var(--karatala-color-text); }
  .failed { color: var(--app-danger); }
  .caching, .cached { color: var(--app-cache-color); }
  svg { width: 100%; height: 100%; overflow: visible; }
  path { fill: currentColor; }
  circle { fill: none; stroke: currentColor; stroke-width: 2.5; }
  .track { opacity: .28; }
  .queued .track { opacity: .8; stroke-dasharray: 6 6.5; }
  .progress { transform: rotate(-90deg); transform-origin: 12px 12px; transition: stroke-dasharray .4s linear; }
  .inside-ring { transform: translate(5.4px, 5.4px) scale(.55); }
  .downloading .arrow { animation: transfer-fall 1.1s ease-in infinite; }
  .caching .disc { animation: transfer-fill 1.2s ease-in-out infinite; }
  .caching .middle { animation-delay: .2s; }
  .caching .top { animation-delay: .4s; }
  .progress.unknown { animation: transfer-turn 1s linear infinite; }
  @keyframes transfer-fall { 0% { transform: translateY(-7px); opacity: 0; } 35%, 70% { opacity: 1; } 100% { transform: translateY(3px); opacity: 0; } }
  @keyframes transfer-fill { 0%, 100% { opacity: .25; } 45%, 70% { opacity: 1; } }
  @keyframes transfer-turn { from { transform: rotate(-90deg); } to { transform: rotate(270deg); } }
  @media (prefers-reduced-motion: reduce) { .arrow, .disc, .progress.unknown { animation: none !important; } }
</style>
