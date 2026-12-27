<script lang="ts" generics="Value extends string | number">
  import { onDestroy } from "svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";

  let { label, options, value, keepOne = false, onchange }: { label: string; options: readonly { value: Value; label: string; caption: string }[]; value: readonly Value[]; keepOne?: boolean; onchange: (value: Value[]) => void } = $props();
  let host: HTMLDivElement;
  type Stroke = { origin: number; first: number; last: number; selected: boolean };
  let stroke = $state<Stroke>();
  let pointer: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
  let suppressClick = false;

  function selection(change: Stroke) {
    const next = options.filter((option, idx) => idx >= change.first && idx <= change.last ? change.selected : value.includes(option.value)).map(option => option.value);
    return keepOne && !next.length ? [options[change.origin].value] : next;
  }
  const preview = $derived(stroke ? selection(stroke) : value);

  function startStroke(idx: number): Stroke { return { origin: idx, first: idx, last: idx, selected: !value.includes(options[idx].value) }; }
  function commit(change: Stroke) {
    const next = selection(change);
    if (next.length !== value.length || next.some(item => !value.includes(item))) onchange(next);
  }
  function reset() {
    if (pointer) clearTimeout(pointer.timer);
    pointer = undefined;
    stroke = undefined;
  }
  onDestroy(reset);

  function indexAt(element: Element | null) {
    const button = element?.closest<HTMLElement>("[data-hold-segment]");
    return button && host.contains(button) ? Number(button.dataset.holdSegment) : undefined;
  }
  function down(event: PointerEvent) {
    if (pointer || event.button !== 0 || !(event.target instanceof Element)) return;
    const idx = indexAt(event.target);
    if (idx === undefined) return;
    suppressClick = false;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: setTimeout(() => { stroke = startStroke(idx); }, 450) };
  }
  function move(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!stroke) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) { suppressClick = true; reset(); }
      return;
    }
    const idx = indexAt(document.elementFromPoint(event.clientX, event.clientY));
    if (idx === undefined) return;
    if (idx < stroke.first) stroke.first = idx;
    if (idx > stroke.last) stroke.last = idx;
  }
  function up(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (stroke) {
      move(event);
      suppressClick = true;
      commit(stroke);
    }
    reset();
  }
  function cancel(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return;
    suppressClick = true;
    reset();
  }
</script>

<svelte:window onpointermovecapture={move} onpointerupcapture={up} onpointercancelcapture={cancel} onblur={reset} />
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (The prepared buttons own keyboard activation.) -->
<div bind:this={host} class="hold-segments" role="presentation" data-hold-action onpointerdown={down} oncontextmenu={event => { if (pointer) event.preventDefault(); }}>
  <UiSegmentedGroup {label} hover="color">
    {#each options as option, idx (option.value)}
      <UiSegmentedButton data-hold-segment={idx} label={option.label} text={option.caption} active={preview.includes(option.value)} fillWidth onclick={event => {
        if (suppressClick && (event.detail > 0 || event instanceof PointerEvent && event.pointerType)) { suppressClick = false; return; }
        commit(startStroke(idx));
      }} />
    {/each}
  </UiSegmentedGroup>
</div>

<style>
  .hold-segments { min-width: 0; touch-action: pan-y; user-select: none; -webkit-touch-callout: none; container-type: inline-size; }
  .hold-segments :global(.ui-segmented-group) { display: flex; width: 100%; }
  .hold-segments :global(.ui-segmented-button) { padding-inline: 1px; white-space: nowrap; }
  @container (max-width: 250px) { .hold-segments :global(.ui-segmented-button) { font-size: clamp(var(--ui-font-small), 5cqi, var(--ui-font-normal)); } }
</style>
