<script lang="ts">
  import { coverSwipeArea, type CoverSwipeHandlers } from "./cover-swipe-area";
  import CoverGestureLabel from "./CoverGestureLabel.svelte";
  import type { CoverGestures } from "./cover-gestures.svelte";
  import { coverTapArea } from "./cover-taps";

  let { cover, pending, failed = $bindable(), swipe, gestures }: {
    cover: string | undefined;
    /** The cover of the opening recording is not known yet. */
    pending: boolean;
    /** The address of a cover that did not load. */
    failed?: string;
    swipe: CoverSwipeHandlers;
    gestures: CoverGestures;
  } = $props();
  let coverFills = $state(true);
</script>

{#if pending}
  <!-- A calm placeholder: the status line already shows the one spinner of the opening. -->
  <div class="recording-art is-pending" aria-hidden="true"></div>
{:else if cover && cover !== failed}
  <!-- A wide picture (4:3 with bars inside, as YouTube previews have, or wider) fills the 16:9 frame; a square or tall cover is shown whole. The same rule applies while it loads and after. -->
  <div class="recording-art" class:fills={coverFills} use:coverTapArea={gestures.actions} use:coverSwipeArea={swipe}><img src={cover} alt="" draggable="false" onload={event => { const image = event.currentTarget as HTMLImageElement; coverFills = image.naturalWidth >= image.naturalHeight * 1.3; }} onerror={event => failed = event.currentTarget.getAttribute("src") ?? undefined} /></div>
  <CoverGestureLabel label={gestures.label} />
{/if}

<style>
  .recording-art { min-width: 0; aspect-ratio: 16 / 9; overflow: hidden; background: var(--karatala-color-background); }
  .recording-art { position: relative; touch-action: manipulation; user-select: none; }
  .recording-art img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .recording-art.fills img { object-fit: cover; }
  .recording-art.is-pending { display: flex; align-items: center; justify-content: center; background: var(--karatala-color-background); }
  @container (max-width: 540px) { .recording-art { width: calc(100% + 2 * var(--app-page-inset)); margin-inline: calc(-1 * var(--app-page-inset)); } }
</style>
