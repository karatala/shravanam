<script lang="ts">
  import Icon from "./Icon.svelte";
  let { src, video = false }: { src?: string; video?: boolean } = $props();
  let failed = $state(false);
  $effect(() => { src; failed = false; });
</script>

<span class="recording-cover" aria-hidden="true">
  {#if src && !failed}<img {src} alt="" loading="lazy" onerror={() => failed = true} />{:else}<Icon name={video ? "watch" : "volume"} size={24} />{/if}
</span>

<style>
  .recording-cover { display: grid; place-items: center; width: var(--recording-cover-width, 72px); aspect-ratio: 16 / 9; flex: 0 0 auto; border-radius: 4px; overflow: hidden; color: var(--ui-secondary); background: var(--ui-control-surface); }
  img { width: 100%; height: 100%; object-fit: cover; }
</style>
