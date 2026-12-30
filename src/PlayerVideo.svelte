<script lang="ts">
  import CoverGestureLabel from "./CoverGestureLabel.svelte";
  import type { CoverGestures } from "./cover-gestures.svelte";
  import { coverTapArea } from "./cover-taps";

  let { element = $bindable(), shown, gestures }: { element?: HTMLVideoElement; /** False: the browser player uses the element only for the sound. */ shown: boolean; gestures: CoverGestures } = $props();
</script>

<video bind:this={element} class:audio-only={!shown} playsinline preload="metadata" use:coverTapArea={gestures.actions}><track kind="captions" /></video>
{#if shown}<CoverGestureLabel label={gestures.label} />{/if}

<style>
  video { display: block; width: 100%; max-height: min(60vh, 640px); background: var(--karatala-color-background); touch-action: manipulation; user-select: none; }
  video.audio-only { display: none; }
  @container (max-width: 540px) { video { width: calc(100% + 2 * var(--app-page-inset)); margin-inline: calc(-1 * var(--app-page-inset)); } }
</style>
