<script lang="ts">
  import { onMount, onDestroy, tick } from "svelte";
  import { fly } from "svelte/transition";
  import { mdiDragHorizontal } from "@mdi/js";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { iconPaths } from "./icon-paths";
  import type { PlaybackQueue, PlaybackQueueEdit } from "./playback-queue";
  import type { RecordingCardData } from "./recording-card";

  let { queue, current, paused, russian, editing, disabled, describe, onplay, onedit, onclose }: {
    queue?: PlaybackQueue | null;
    current?: Pick<RecordingCardData, "title" | "cover" | "video">;
    paused: boolean; russian: boolean; editing: boolean; disabled: boolean;
    describe: (mediaId: string) => RecordingCardData;
    onplay: (mediaId?: string, index?: number) => void;
    onedit: (edit: PlaybackQueueEdit) => Promise<boolean>;
    onclose: () => void;
  } = $props();

  const text = (english: string, translation: string) => russian ? translation : english;
  const title = $derived(text("Playback queue", "Очередь воспроизведения"));
  const first = $derived((queue?.idx ?? -1) + 1);
  let limit = $state(75);
  const upcoming = $derived(queue?.mediaIds.slice(first, first + limit) ?? []);
  let list: HTMLDivElement;
  let header: HTMLElement;
  let sheet: HTMLElement;
  let drag = $state<{ pointer: number; index: number; to: number; y: number; start: number; active: boolean; queueId: string; mediaId: string } | null>(null);
  let frame = 0;
  let announcement = $state("");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  onMount(() => header.querySelector("button")?.focus({ preventScroll: true }));
  onDestroy(() => cancelAnimationFrame(frame));
  $effect(() => { if (disabled) stopDrag(); });

  function stopDrag() {
    cancelAnimationFrame(frame);
    frame = 0;
    drag = null;
  }

  function beginDrag(event: PointerEvent, index: number) {
    if (!queue || drag || event.button !== 0 || disabled || upcoming.length < 2) return;
    const handle = event.currentTarget as HTMLButtonElement;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, index, to: index, y: event.clientY, start: event.clientY, active: false, queueId: queue.id, mediaId: queue.mediaIds[index] };
  }

  function findDrop(y: number) {
    if (!drag) return;
    for (const row of list.querySelectorAll<HTMLElement>("[data-queue-index]")) {
      const rect = row.getBoundingClientRect();
      drag.to = Number(row.dataset.queueIndex);
      if (y <= rect.bottom) break;
    }
  }

  function scrollForDrag() {
    frame = 0;
    if (!drag?.active || !list) return;
    const box = list.getBoundingClientRect();
    const margin = 30;
    const step = drag.y < box.top + margin ? -6 : drag.y > box.bottom - margin ? 6 : 0;
    if (!step) return;
    const before = list.scrollTop;
    list.scrollTop += step;
    findDrop(drag.y);
    if (list.scrollTop !== before) frame = requestAnimationFrame(scrollForDrag);
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    drag.y = event.clientY;
    if (!drag.active && Math.abs(drag.y - drag.start) < 5) return;
    drag.active = true;
    findDrop(drag.y);
    if (!frame) frame = requestAnimationFrame(scrollForDrag);
  }

  async function edit(index: number, destination?: number, fromKeyboard = false) {
    if (!queue || !editing || disabled) return;
    const mediaId = queue.mediaIds[index];
    const change: PlaybackQueueEdit = { queueId: queue.id, index, mediaId };
    if (destination !== undefined) change.destination = { index: destination, mediaId: queue.mediaIds[destination] };
    if (!await onedit(change)) return;
    const track = describe(mediaId).title;
    announcement = destination === undefined ? text(`${track} removed from the queue`, `${track} удалено из очереди`)
      : text(`${track} moved to position ${destination - first + 1}`, `${track} перемещено на позицию ${destination - first + 1}`);
    if (fromKeyboard) {
      await tick();
      const focus = list.querySelector<HTMLButtonElement>(`[data-queue-index="${destination ?? Math.min(index, first + upcoming.length - 1)}"] .queue-handle`);
      (focus ?? header.querySelector("button"))?.focus();
    }
  }

  function endDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { index, to, queueId, mediaId, active } = drag;
    stopDrag();
    if (active && index !== to && queue?.id === queueId && queue.mediaIds[index] === mediaId) void edit(index, to);
  }

  function handleKey(event: KeyboardEvent, index: number) {
    if (event.key === "Delete") {
      event.preventDefault();
      void edit(index, undefined, true);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const target = index + (event.key === "ArrowUp" ? -1 : 1);
      if (target >= first && target < first + upcoming.length) void edit(index, target, true);
    }
  }
</script>

<svelte:window onkeydown={event => {
  if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Node) || !sheet.contains(event.target)) return;
  if (drag) stopDrag();
  else onclose();
  event.preventDefault();
}} />

{#snippet artwork(data: Pick<RecordingCardData, "title" | "cover" | "video">, playing: boolean, action: () => void)}
  <div class="artwork">
    <RecordingCover src={data.cover} video={data.video} />
    <UiButton label={(playing ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + " · " + data.title} variant="icon"
      filled={false} path={iconPaths[playing ? "pause" : "play"]} {disabled} onclick={action} />
  </div>
{/snippet}

<aside bind:this={sheet} class="queue-sheet" aria-label={title}
  transition:fly={{ y: "100%", opacity: 1, duration: reducedMotion ? 0 : 180 }}>
  <header bind:this={header}>
    <h2>{title}</h2>
    <UiButton label={text("Close queue", "Закрыть очередь")} variant="icon" path={iconPaths.close} onclick={onclose} />
  </header>
  {#if current}
    <div class="queue-row now">
      {@render artwork(current, !paused, () => onplay())}
      <div class="title"><small>{text("Now", "Сейчас")}</small><span class="track-title">{current.title}</span></div>
    </div>
  {/if}
  <div class="queue-list" bind:this={list}>
    {#each upcoming as mediaId, offset (`${first + offset}:${mediaId}`)}
      {@const index = first + offset}
      {@const data = describe(mediaId)}
      {@const name = data.title || text("Untitled recording", "Запись без названия")}
      <div data-queue-index={index} class:dragging={drag?.active && drag.index === index}
        class:target={drag?.active && drag.to === index && drag.index !== index}>
        <UiSwipeAction label={name} {disabled} path={iconPaths.delete}
          removeLabel={text("Remove from queue", "Убрать из очереди")} onremove={editing ? () => edit(index) : undefined}>
          <div class="queue-row">
            {@render artwork({ ...data, title: name }, false, () => onplay(mediaId, index))}
            <span class="title track-title">{name}</span>
            {#if editing}
              <UiButton label={text("Reorder", "Изменить порядок") + " · " + name} title={text("Drag to reorder · Arrow keys or Delete", "Потяните для сортировки · Стрелки или Delete")}
                class="queue-handle" variant="icon" path={mdiDragHorizontal} iconSize={21} size={34} {disabled} data-hold-action aria-keyshortcuts="ArrowUp ArrowDown Delete"
                onpointerdown={event => beginDrag(event, index)} onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={stopDrag} onlostpointercapture={stopDrag} onkeydown={event => handleKey(event, index)} />
            {/if}
          </div>
        </UiSwipeAction>
      </div>
    {:else}
      <p>{text("Nothing in the queue. Add a recording from its menu.", "Очередь пуста. Добавьте запись из её меню.")}</p>
    {/each}
    {#if (queue?.mediaIds.length ?? 0) > first + limit}<UiButton label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => limit += 75} />{/if}
  </div>
  <span class="announcement" role="status">{announcement}</span>
</aside>

<style>
  .queue-sheet { position: fixed; z-index: 31; inset-inline: 0; bottom: 0; margin-inline: auto; width: min(100%, 640px); max-height: min(620px, calc(var(--app-viewport-height, 100dvh) * .76)); display: flex; flex-direction: column; gap: 5px; padding: 6px max(8px, var(--app-safe-right, 0px)) calc(8px + var(--app-safe-bottom, env(safe-area-inset-bottom))) max(8px, var(--app-safe-left, 0px)); background: var(--ui-canvas); border-radius: 12px 12px 0 0; box-shadow: 0 -8px 26px #000b; }
  header { display: flex; align-items: center; justify-content: space-between; padding-inline-start: 4px; }
  h2 { margin: 0; font: inherit; font-weight: 600; }
  .queue-list { display: grid; align-content: start; gap: 4px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  .queue-row { display: flex; align-items: center; gap: 7px; min-height: 40px; padding: 4px; background: var(--ui-subtle-surface); border-radius: 4px; }
  .now { flex-shrink: 0; }
  .artwork { position: relative; flex: none; --recording-cover-width: 56px; }
  .artwork :global(button.ui-button) { position: absolute; inset: 0; width: 100%; height: 100%; background: linear-gradient(transparent, #0009); color: #fff; filter: drop-shadow(0 1px 2px #000); }
  .title { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 12px; line-height: 1.3; }
  .track-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
  small, p { color: var(--ui-text-muted); }
  p { margin: 5px 4px; }
  .queue-row :global(.queue-handle) { flex-shrink: 0; touch-action: none; cursor: grab; }
  .dragging { opacity: .68; }
  .target .queue-row { background: color-mix(in srgb, var(--ui-accent) 32%, var(--ui-subtle-surface)); }
  .announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
