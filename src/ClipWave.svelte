<script lang="ts">
  /**
   * The picture of the sound around a clip (owner request of 2026-12-30: on a phone the listening place must not fight with the borders).
   * The picture itself moves only the listening cursor. The borders have their own grips in the lane below it: the start grip lies to the left of its line and the end grip to the right, so they never cover each other or the cursor.
   * A grip keeps its distance to the finger, so a touch never moves a border. Without peaks (not on the device, too long or unreadable) everything works on an empty strip.
   */
  let { peaks, view, start, end, cursor, fadeIn, fadeOut, startLabel, endLabel, cursorLabel, format, onmove, onrelease, oncursor, oncursorend }: {
    peaks: readonly number[]; view: { start: number; end: number }; start: number; end: number;
    /** The listening place. */
    cursor: number;
    /** Seconds of the smooth start and end, drawn as slopes. */
    fadeIn: number; fadeOut: number;
    startLabel: string; endLabel: string; cursorLabel: string; format: (seconds: number) => string;
    onmove: (edge: "start" | "end", seconds: number) => void; onrelease: () => void; oncursor: (seconds: number) => void; oncursorend: () => void;
  } = $props();
  let strip: HTMLDivElement;
  let dragged = $state<{ target: "start" | "end" | "cursor"; offset: number } | null>(null);
  const place = (seconds: number) => (seconds - view.start) * 100 / (view.end - view.start);
  const share = (seconds: number) => Math.max(0, Math.min(100, place(seconds)));
  const visible = (seconds: number) => seconds >= view.start - 0.001 && seconds <= view.end + 0.001;
  const loudest = $derived(Math.max(0.05, ...peaks));
  const bars = $derived(peaks.map((peak, idx) => { const half = Math.max(0.6, peak / loudest * 23); return `M${idx + 0.5},${(24 - half).toFixed(1)}V${(24 + half).toFixed(1)}`; }).join(""));
  // The part of the picture that a fade makes quieter: above and below the slope.
  const slope = (silent: number, full: number) => `M${place(silent)},0L${place(full)},0L${place(silent)},24L${place(full)},48L${place(silent)},48Z`;
  function secondsAt(event: PointerEvent) { const box = strip.getBoundingClientRect(); return view.start + (event.clientX - box.left) / box.width * (view.end - view.start); }
  const inView = (seconds: number) => Math.max(view.start, Math.min(view.end, seconds));
  function press(event: PointerEvent, target: "start" | "end" | "cursor") {
    if (event.button !== 0) return;
    const seconds = secondsAt(event);
    dragged = { target, offset: target === "cursor" ? 0 : (target === "start" ? start : end) - seconds };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    if (target === "cursor") oncursor(inView(seconds));
  }
  function drag(event: PointerEvent) {
    if (!dragged) return;
    const seconds = inView(secondsAt(event) + dragged.offset);
    if (dragged.target === "cursor") oncursor(seconds); else onmove(dragged.target, seconds);
  }
  function release() {
    if (!dragged) return;
    const { target } = dragged;
    dragged = null;
    if (target === "cursor") oncursorend(); else onrelease();
  }
  function keyDown(event: KeyboardEvent, target: "start" | "end" | "cursor") {
    const step = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1, PageDown: -1, PageUp: 1 }[event.key];
    if (!step) return;
    event.preventDefault(); event.stopPropagation();
    if (target === "cursor") { oncursor(inView(cursor + step)); oncursorend(); }
    else { onmove(target, (target === "start" ? start : end) + step); onrelease(); }
  }
</script>

<div class="clip-wave">
  <div class="strip" bind:this={strip} role="slider" tabindex="0" aria-label={cursorLabel} aria-valuemin={view.start} aria-valuemax={view.end} aria-valuenow={cursor} aria-valuetext={format(cursor)} onpointerdown={event => press(event, "cursor")} onpointermove={drag} onpointerup={release} onpointercancel={release} onkeydown={event => keyDown(event, "cursor")}>
    <div class="selected" style:left={`${share(start)}%`} style:right={`${100 - share(end)}%`}></div>
    {#if bars}<svg viewBox={`0 0 ${peaks.length} 48`} preserveAspectRatio="none" aria-hidden="true"><path class="bars" d={bars} /></svg>{/if}
    {#if fadeIn || fadeOut}<svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">{#if fadeIn}<path class="fade" d={slope(start, start + fadeIn)} />{/if}{#if fadeOut}<path class="fade" d={slope(end, end - fadeOut)} />{/if}</svg>{/if}
    <div class="outside" style:left="0" style:right={`${100 - share(start)}%`}></div>
    <div class="outside" style:left={`${share(end)}%`} style:right="0"></div>
    {#if visible(cursor)}<div class="cursor" style:left={`${share(cursor)}%`}></div>{/if}
  </div>
  <div class="lane">
    {#each [{ edge: "start" as const, value: start, label: startLabel }, { edge: "end" as const, value: end, label: endLabel }] as grip (grip.edge)}
      {#if visible(grip.value)}<div class={["grip", grip.edge, dragged?.target === grip.edge && "is-dragged"]} style:left={`${share(grip.value)}%`} role="slider" tabindex="0" aria-label={grip.label} aria-valuemin={view.start} aria-valuemax={view.end} aria-valuenow={grip.value} aria-valuetext={format(grip.value)} onpointerdown={event => press(event, grip.edge)} onpointermove={drag} onpointerup={release} onpointercancel={release} onkeydown={event => keyDown(event, grip.edge)}></div>{/if}
    {/each}
  </div>
</div>

<style>
  /* The room at both sides is for a grip at the very edge. */
  .clip-wave { width: calc(100% - 56px); margin-inline: auto; user-select: none; }
  .strip { position: relative; height: 80px; overflow: hidden; background: var(--karatala-color-neutral); border-radius: var(--app-radius-control); cursor: text; touch-action: pan-y; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .bars { stroke: var(--karatala-color-accent); stroke-width: .7; fill: none; }
  .fade { fill: color-mix(in srgb, var(--karatala-color-background) 70%, transparent); }
  .selected, .outside, .cursor { position: absolute; inset-block: 0; pointer-events: none; }
  .selected { background: color-mix(in srgb, var(--karatala-color-accent) 18%, transparent); }
  .outside { background: color-mix(in srgb, var(--karatala-color-background) 60%, transparent); }
  .cursor { width: 2px; margin-left: -1px; background: var(--karatala-color-focus); }
  /* The round head tells the cursor from the lines of the borders. */
  .cursor::before { content: ""; position: absolute; top: 0; left: 50%; width: 14px; height: 14px; transform: translateX(-50%); border-radius: 50%; background: inherit; }
  .lane { position: relative; height: 32px; }
  .grip { position: absolute; top: 0; width: 28px; height: 32px; background: var(--karatala-color-text); cursor: ew-resize; touch-action: none; }
  /* The line of the border goes up through the picture. */
  .grip::before { content: ""; position: absolute; bottom: 100%; height: 80px; width: 2px; background: inherit; pointer-events: none; }
  .grip.start { transform: translateX(-100%); border-radius: var(--app-radius-control) 0 0 var(--app-radius-control); }
  .grip.end { border-radius: 0 var(--app-radius-control) var(--app-radius-control) 0; }
  .grip.start::before { right: 0; }
  .grip.end::before { left: 0; }
  .grip:focus-visible, .grip.is-dragged { background: var(--karatala-color-focus); outline: none; }
</style>
