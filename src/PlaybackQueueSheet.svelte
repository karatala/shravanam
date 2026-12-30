<script lang="ts">
  import { onMount, onDestroy, tick, untrack, type Snippet } from "svelte";
  import { flip } from "svelte/animate";
  import { fade, fly } from "svelte/transition";
  import { expandMs, reducedMotion } from "./expand-motion";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiIcon from "@karatala/ui-rachana/UiIcon.svelte";
  import UiResizeHandle from "@karatala/ui-rachana/UiResizeHandle.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { iconPaths } from "./icon-paths";
  import { uiScale } from "./ui-scale";
  import { queueFollow } from "./queue-follow";
  import { queueRowActions } from "./queue-row-menu";
  import type { PlaybackQueue, PlaybackQueueEdit } from "./playback-queue";
  import { recordingTrackTitle, type RecordingCardData } from "./recording-card";

  let { queue, current, paused, shuffled = false, russian, editing, disabled, hiddenIds, downloads = false, docked = false, actions, describe, onplay, onedit, onclear, onclose }: {
    queue?: PlaybackQueue | null;
    current?: Pick<RecordingCardData, "title" | "album" | "cover" | "video">;
    paused: boolean; shuffled?: boolean; russian: boolean; editing: boolean; disabled: boolean; hiddenIds?: ReadonlySet<string>;
    /** The same sheet for the download queue: the rows are downloads and have no Play button. */
    downloads?: boolean;
    /** The same list as a panel of the wide Player: no scrim, height handle, close button or slide-in. */
    docked?: boolean;
    /** Extra buttons at the start of the heading, such as Shuffle when the control row has no room for it. */
    actions?: Snippet;
    describe: (mediaId: string) => RecordingCardData;
    onplay?: (mediaId?: string, index?: number) => void;
    onedit: (edit: PlaybackQueueEdit) => Promise<boolean>;
    /** Removes all upcoming entries in one step. Without it they are removed one by one. */
    onclear?: () => Promise<unknown>;
    onclose: () => void;
  } = $props();

  const text = (english: string, translation: string) => russian ? translation : english;
  const title = $derived(downloads ? text("Download queue", "Очередь загрузок") : text("Playback queue", "Очередь воспроизведения"));
  const cursor = $derived(queue?.idx ?? -1);
  const first = $derived(cursor + 1);
  let earlierLimit = $state(75);
  let limit = $state(75);
  type QueueRow = { index: number; mediaId: string; key: string };
  const rows = $derived.by(() => {
    const occurrences = new Map<string, number>();
    return (queue?.mediaIds ?? []).flatMap((mediaId, index) => {
      if (hiddenIds?.has(mediaId)) return [];
      const occurrence = occurrences.get(mediaId) ?? 0;
      occurrences.set(mediaId, occurrence + 1);
      return [{ index, mediaId, key: `${mediaId}:${occurrence}` }];
    });
  });
  const earlier = $derived(rows.filter(row => row.index < cursor));
  const previous = $derived(earlier.slice(-earlierLimit));
  const later = $derived(rows.filter(row => row.index >= first));
  const upcoming = $derived(later.slice(0, limit));
  let list: HTMLDivElement;
  let currentRow = $state<HTMLElement>();
  let header: HTMLElement;
  let sheet: HTMLElement;
  let measuredHeight = $state(0), headerHeight = $state(0), currentHeight = $state(0);
  let height = $state<number>(), viewportHeight = $state(0), bottomPadding = $state(0), swipeOffset = $state(0);
  const scale = $derived($uiScale / 100);
  const maxHeight = $derived(viewportHeight ? Math.min(620, Math.max(1, Math.floor(viewportHeight * .86))) : 620);
  const minHeight = $derived(Math.min(maxHeight, Math.ceil(headerHeight + (current ? currentHeight : 0) + bottomPadding + 34)));
  const handleHeight = $derived(Math.max(minHeight, Math.min(maxHeight, height ?? measuredHeight)));
  let resizeSwipe: { pointer: number; x: number; y: number; start: number; height: number } | null = null;
  let dismissOnRelease = false;
  type QueueDrag = {
    pointer: number | null; handle: HTMLButtonElement; slot: HTMLElement;
    index: number; to: number; y: number; start: number; grabOffset: number; shift: number; offset: number;
    active: boolean; queueId: string; order: QueueRow[];
  };
  let drag = $state<QueueDrag | null>(null);
  let pointerDrop = $state(false);
  const dragMatches = $derived(!!drag && queue?.id === drag.queueId && drag.order.length === upcoming.length &&
    upcoming.every((row, index) => row.key === drag!.order[index].key && row.index === drag!.order[index].index));
  const moving = $derived(dragMatches && drag?.active ? drag : null);
  let frame = 0;
  let announcement = $state("");

  onMount(() => { if (!docked) header.querySelector<HTMLButtonElement>(".queue-close")?.focus({ preventScroll: true }); });
  onDestroy(() => cancelAnimationFrame(frame));
  $effect(() => { if (drag && (!dragMatches || disabled && drag.pointer !== null)) stopDrag(); });

  // The list scrolls to the current row once when it opens. A playback update, a new queue object, a cover that loads or a queue change never moves the list.
  // When the current recording changes, the list follows it only if the earlier current row was visible and no finger or pointer holds the list.
  let followedKey = "";
  let currentVisible = $state(true), touching = false;
  const followKey = $derived(current ? `${queue?.id ?? ""}:${cursor}` : "");
  function rowVisible(row: HTMLElement) { return row.offsetTop + row.offsetHeight > list.scrollTop && row.offsetTop < list.scrollTop + list.clientHeight; }
  function showCurrent() {
    if (!currentRow?.isConnected) return;
    list.scrollTop = Math.max(0, currentRow.offsetTop - Math.max(0, (list.clientHeight - currentRow.offsetHeight) / 3));
    currentVisible = true;
  }
  function watchScroll() {
    updateDragPosition();
    if (currentRow?.isConnected) currentVisible = rowVisible(currentRow);
  }
  $effect(() => {
    const key = followKey;
    const decision = queueFollow(followedKey, key, untrack(() => currentVisible), touching);
    if (decision === "none") return;
    followedKey = key;
    void tick().then(() => {
      if (followedKey !== key || !currentRow?.isConnected) return;
      if (decision === "scroll") showCurrent();
      else currentVisible = rowVisible(currentRow);
    });
  });

  $effect(() => {
    const zoom = scale;
    const viewport = window.visualViewport;
    const measure = () => {
      viewportHeight = (viewport?.height ?? window.innerHeight) / zoom;
      bottomPadding = parseFloat(getComputedStyle(sheet).paddingBlockEnd) || 0;
      resizeSwipe = null;
      swipeOffset = 0;
    };
    const resize = () => {
      if (drag && drag.pointer !== null) stopDrag();
      measure();
    };
    measure();
    window.addEventListener("resize", resize);
    viewport?.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      viewport?.removeEventListener("resize", resize);
    };
  });

  function beginSheetResize(event: PointerEvent) {
    if (drag || pointerDrop) { event.stopPropagation(); return; }
    if (event.button !== 0 || resizeSwipe) return;
    resizeSwipe = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: event.timeStamp, height: handleHeight };
  }

  function moveSheetResize(event: PointerEvent) {
    if (resizeSwipe?.pointer !== event.pointerId) return;
    swipeOffset = Math.max(0, (event.clientY - resizeSwipe.y) / scale - (resizeSwipe.height - minHeight));
  }

  function releaseSheetResize(event: PointerEvent) {
    if (resizeSwipe?.pointer !== event.pointerId) return;
    const distance = event.clientY - resizeSwipe.y;
    const elapsed = event.timeStamp - resizeSwipe.start;
    const verticalSwipe = distance > Math.abs(event.clientX - resizeSwipe.x);
    const flick = distance >= 50 && elapsed > 0 && distance / elapsed >= .5;
    const overshoot = distance - (resizeSwipe.height - minHeight) * scale;
    dismissOnRelease = verticalSwipe && (flick || overshoot >= 44);
    resizeSwipe = null;
  }

  function cancelSheetResize(event: PointerEvent) {
    if (resizeSwipe?.pointer !== event.pointerId) return;
    resizeSwipe = null;
    swipeOffset = 0;
  }

  function commitSheetHeight(next: number) {
    if (dismissOnRelease) {
      dismissOnRelease = false;
      onclose();
    } else {
      height = next;
      swipeOffset = 0;
    }
  }

  function stopDrag(event?: PointerEvent) {
    const active = drag;
    if (event && active?.pointer !== event.pointerId) return;
    cancelAnimationFrame(frame);
    frame = 0;
    drag = null;
    if (active && active.pointer !== null && active.handle.hasPointerCapture(active.pointer)) active.handle.releasePointerCapture(active.pointer);
  }

  let rowMenu = $state<UiContextMenu>();
  /** A press on the number that became a drag must not open the menu after the release. */
  let dragged = false;
  /** Right click or a hold on an upcoming row, or a press on its number, opens Play, Move up, Move down and Remove. */
  function rowActions(target: Element) {
    const index = Number(target.closest<HTMLElement>("[data-queue-index]")?.dataset.queueIndex ?? -1), place = upcoming.findIndex(row => row.index === index);
    if (place < 0 || disabled || drag?.active || pointerDrop) return [];
    stopDrag();
    const { mediaId } = upcoming[place], above = upcoming[place - 1], below = upcoming[place + 1];
    return queueRowActions({
      play: onplay && (() => onplay(mediaId, index)),
      up: editing && above ? () => void edit(index, above.index) : undefined,
      down: editing && below ? () => void edit(index, below.index) : undefined,
      remove: editing ? () => void edit(index) : undefined,
    }, russian);
  }

  function beginDrag(event: PointerEvent, index: number) {
    dragged = false;
    if (!queue || drag || pointerDrop || resizeSwipe || event.button !== 0 || disabled || upcoming.length < 2) return;
    const handle = event.currentTarget as HTMLButtonElement;
    const slot = handle.closest<HTMLElement>("[data-queue-index]");
    if (!slot) return;
    const box = slot.getBoundingClientRect();
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = {
      pointer: event.pointerId, handle, slot, index, to: index, y: event.clientY, start: event.clientY,
      grabOffset: event.clientY - box.top, shift: box.height / scale + (parseFloat(getComputedStyle(list).rowGap) || 0), offset: 0,
      active: false, queueId: queue.id, order: upcoming,
    };
  }

  function updateDragPosition() {
    if (!drag?.active || drag.pointer === null) return;
    const source = drag.slot.getBoundingClientRect(), viewport = list.getBoundingClientRect();
    const top = drag.y - drag.grabOffset;
    const visibleTop = Math.max(viewport.top, Math.min(top, viewport.bottom - source.height));
    const center = top + source.height / 2;
    drag.offset = (visibleTop - source.top) / scale;
    let target = drag.index;
    for (const slot of list.querySelectorAll<HTMLElement>("[data-queue-index]")) {
      const index = Number(slot.dataset.queueIndex);
      const bounds = slot.getBoundingClientRect(), midpoint = (bounds.top + bounds.bottom) / 2;
      if (index < drag.index && center <= midpoint) { target = index; break; }
      if (index > drag.index && center >= midpoint) target = index;
    }
    drag.to = target;
  }

  function rowOffset(index: number) {
    if (!moving) return 0;
    if (index === moving.index) return moving.offset;
    if (index > moving.index && index <= moving.to) return -moving.shift;
    if (index < moving.index && index >= moving.to) return moving.shift;
    return 0;
  }

  function scrollForDrag() {
    frame = 0;
    if (!drag?.active || drag.pointer === null) return;
    const box = list.getBoundingClientRect();
    const margin = Math.min(42, box.height / 3);
    const step = drag.y < box.top + margin ? -6 / scale : drag.y > box.bottom - margin ? 6 / scale : 0;
    if (!step) return;
    const before = list.scrollTop;
    list.scrollTop += step;
    updateDragPosition();
    if (list.scrollTop !== before) frame = requestAnimationFrame(scrollForDrag);
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    drag.y = event.clientY;
    if (!drag.active && Math.abs(drag.y - drag.start) < 5) return;
    drag.active = dragged = true;
    updateDragPosition();
    if (!frame) frame = requestAnimationFrame(scrollForDrag);
  }

  async function edit(index: number, destination?: number, fromKeyboard = false) {
    if (!queue || !editing || disabled) return;
    const mediaId = queue.mediaIds[index];
    const visibleIndex = upcoming.findIndex(row => row.index === index);
    const position = destination === undefined ? undefined : upcoming.findIndex(row => row.index === destination) + (current ? 2 : 1);
    const change: PlaybackQueueEdit = { queueId: queue.id, index, mediaId };
    if (destination !== undefined) change.destination = { index: destination, mediaId: queue.mediaIds[destination] };
    if (!await onedit(change)) return;
    const track = describe(mediaId).title;
    announcement = position === undefined ? text(`${track} removed from the queue`, `${track} удалено из очереди`)
      : text(`${track} moved to position ${position}`, `${track} перемещено на позицию ${position}`);
    if (fromKeyboard) {
      await tick();
      const focusIndex = destination ?? upcoming[Math.min(visibleIndex, upcoming.length - 1)]?.index;
      const focus = list?.querySelector<HTMLButtonElement>(`[data-queue-index="${focusIndex}"] .queue-handle`);
      (focus ?? header?.querySelector("button"))?.focus();
    }
  }

  async function endDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    moveDrag(event);
    const active = drag, { index, to } = active;
    const target = list.querySelector<HTMLElement>(`[data-queue-index="${to}"]`);
    if (!dragMatches || !active.active || index === to || !target) { stopDrag(); return; }
    const sourceBox = active.slot.getBoundingClientRect(), targetBox = target.getBoundingClientRect();
    active.offset = (index < to ? targetBox.bottom - sourceBox.bottom : targetBox.top - sourceBox.top) / scale;
    active.pointer = null;
    pointerDrop = true;
    cancelAnimationFrame(frame);
    frame = 0;
    try { await edit(index, to); }
    finally { stopDrag(); await tick(); pointerDrop = false; }
  }

  let clearOpen = $state(false), clearing = $state(false);
  /** The hidden place of the Clear queue confirmation: the More menu opens it, so the popup gets its anchor here and not from a click on a trigger. */
  let clearAnchor = $state<HTMLElement>();
  let queueMenu = $state<UiContextMenu>();
  /** Removes every upcoming entry, last first, so the lower indexes stay valid for the next removal. The current and earlier entries stay. */
  async function clearUpcoming() {
    if (!queue || !editing || disabled || clearing) return;
    const queueId = queue.id, entries = later.map(row => ({ index: row.index, mediaId: row.mediaId })).reverse();
    clearOpen = false; clearing = true;
    try {
      if (onclear) await onclear();
      else for (const entry of entries) if (queue?.id !== queueId || !await onedit({ queueId, ...entry })) break;
      announcement = downloads ? text("Waiting downloads cancelled", "Ожидающие загрузки отменены") : text("Upcoming recordings removed from the queue", "Следующие записи убраны из очереди");
    } finally { clearing = false; }
  }

  function handleKey(event: KeyboardEvent, index: number) {
    if (drag || pointerDrop) return;
    if (event.key === "Delete") {
      event.preventDefault();
      void edit(index, undefined, true);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const currentIndex = upcoming.findIndex(row => row.index === index);
      const target = upcoming[currentIndex + (event.key === "ArrowUp" ? -1 : 1)];
      if (target) void edit(index, target.index, true);
    }
  }
</script>

<svelte:window onkeydown={event => {
  if (docked || event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Node) || !sheet.contains(event.target)) return;
  if (drag) stopDrag();
  else onclose();
  event.preventDefault();
}} />

<!-- Only the current row shows Play or Pause on its cover (owner, 2026-12-27). Another row has no icon: a plain button over the whole row starts it. -->
{#snippet artwork(data: Pick<RecordingCardData, "title" | "cover" | "video">, playing: boolean, action: () => void, icon = false)}
  <div class="artwork">
    <RecordingCover src={data.cover} video={data.video} />
    {#if onplay && !icon}<UiButton class="row-play is-fill-width" size="medium" label={text("Play", "Воспроизвести") + " · " + data.title} variant="icon" filled={false} {disabled} onclick={action} />
    {:else if onplay}<UiButton size="medium" label={(playing ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + " · " + data.title} variant="icon"
      filled={false} path={iconPaths[playing ? "pause" : "play"]} {disabled} onclick={action} />{/if}
  </div>
{/snippet}

{#if !docked}<div class="queue-scrim" role="presentation" onclick={onclose} transition:fade={{ duration: reducedMotion() ? 0 : expandMs }}></div>{/if}
<aside bind:this={sheet} bind:offsetHeight={measuredHeight} class="queue-sheet" class:docked aria-label={title}
  style:height={height === undefined || docked ? undefined : `${handleHeight}px`}
  style:--queue-min-height={`${minHeight}px`} style:--queue-max-height={viewportHeight ? `${maxHeight}px` : undefined}
  style:translate={swipeOffset ? `0 ${swipeOffset}px` : undefined}
  transition:fly={{ y: "100%", opacity: 1, duration: reducedMotion() || docked ? 0 : expandMs }}>
  <header bind:this={header} bind:offsetHeight={headerHeight}>
    {#if !docked}<div class="queue-resize" role="presentation" onpointerdowncapture={beginSheetResize} onpointermovecapture={moveSheetResize}
      onpointerupcapture={releaseSheetResize} onpointercancelcapture={cancelSheetResize} onlostpointercapture={cancelSheetResize}>
      <UiResizeHandle label={`${title} · ${text("height", "высота")}`} value={handleHeight} minimum={minHeight} maximum={maxHeight}
        orientation="vertical" grip increaseDirection={-1} unitsPerPixel={1 / scale} onchange={next => height = next} oncommit={commitSheetHeight} />
    </div>{/if}
    <div class="queue-heading">
      {#if actions}{@render actions()}{/if}<h2>{title}{#if shuffled}<small title={text("The list shows the saved order. Recordings play in a random order.", "Список показывает сохранённый порядок. Записи играют в случайном порядке.")}> · {text("shuffled", "вперемешку")}</small>{/if}</h2>
      {#if current && !currentVisible}<UiButton size="medium" class="queue-locate" label={text("Show the current recording", "К текущей записи")} variant="icon" path={iconPaths.locate} onclick={showCurrent} />{/if}
      {#if editing && later.length}
        <UiMiniPopup bind:open={clearOpen} anchorElement={clearAnchor} label={text("Clear queue", "Очистить очередь")} width={240} align="end">
          {#snippet trigger(props)}<span {...props} bind:this={clearAnchor} class="clear-anchor" aria-hidden="true"></span>{/snippet}
          <p class="confirm-text">{downloads ? text(`Cancel all waiting downloads (${later.length})? The current download continues.`, `Отменить все ожидающие загрузки (${later.length})? Текущая загрузка продолжится.`) : text(`Remove all upcoming recordings (${later.length}) from the queue? The current recording keeps playing.`, `Убрать из очереди все следующие записи (${later.length})? Текущая запись продолжит играть.`)}</p>
          <div class="confirm-actions"><UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => clearOpen = false} /><UiButton size="medium" label={text("Clear", "Очистить")} text={text("Clear", "Очистить")} tone="danger" disabled={disabled || clearing} onclick={clearUpcoming} /></div>
        </UiMiniPopup>
      {/if}
      {#if editing && later.length && !disabled && !clearing}<UiContextMenu bind:this={queueMenu} label={text("Queue actions", "Действия с очередью")} holdOnControls={false} actionsFor={() => [{ label: text("Clear queue", "Очистить очередь"), path: iconPaths.delete, disabled: disabled || clearing, run: () => { clearOpen = true; } }]}><UiButton size="medium" label={text("Queue actions", "Действия с очередью")} variant="icon" path={iconPaths.more} onclick={event => queueMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu>{/if}
      {#if !docked}<UiButton size="medium" class="queue-close" label={text("Close queue", "Закрыть очередь")} variant="icon" path={iconPaths.close} onclick={onclose} />{/if}
    </div>
  </header>
  <div class="queue-list" class:commit-drag={pointerDrop && !dragMatches} bind:this={list} role="presentation" onscroll={watchScroll}
    onpointerdown={() => touching = true} onpointerup={() => touching = false} onpointerleave={event => { if (event.pointerType === "mouse") touching = false; }}
    ontouchstart={() => touching = true} ontouchend={() => touching = false} ontouchcancel={() => touching = false}>
    {#if earlier.length > earlierLimit}<UiButton size="medium" label={text("Show earlier recordings", "Показать предыдущие записи")} text={text("Show earlier", "Показать предыдущие")} onclick={() => earlierLimit += 75} />{/if}
    {#each previous as { index, mediaId, key } (key)}
      {@const data = describe(mediaId)}
      {@const name = recordingTrackTitle(data) || text("Untitled recording", "Запись без названия")}
      <div class="queue-row previous">
        {@render artwork({ ...data, title: name }, false, () => onplay?.(mediaId, index))}
        <span class="title track-title" title={name === data.title ? undefined : data.title}>{name}</span>
        <span class="row-position" role="img" aria-label={text("Earlier in queue", "Ранее в очереди")} data-ui-tooltip={text("Earlier in queue", "Ранее в очереди")}><UiIcon path={iconPaths.history} size={16} /></span>
      </div>
    {/each}
    {#if current}
      {@const name = recordingTrackTitle(current)}
      <div class="queue-row now" bind:this={currentRow} bind:offsetHeight={currentHeight} aria-current="true">
        {@render artwork({ ...current, title: name }, !paused, () => onplay?.(), true)}
        <span class="title track-title" title={name === current.title ? undefined : current.title}>{name}</span>
        <span class="row-position">{text("Now", "Сейчас")}</span>
      </div>
    {/if}
    <UiContextMenu bind:this={rowMenu} label={text("Recording actions", "Действия с записью")} actionsFor={rowActions}>
    {#each upcoming as { index, mediaId, key }, offset (key)}
      {@const data = describe(mediaId)}
      {@const name = recordingTrackTitle(data) || text("Untitled recording", "Запись без названия")}
      {@const position = offset + (current ? 2 : 1)}
      {@const offsetY = rowOffset(index)}
      <div class="queue-slot" data-queue-index={index} class:dragging={moving?.index === index} class:held={moving?.index === index && moving.pointer !== null}
        animate:flip={{ duration: reducedMotion() || pointerDrop ? 0 : 160 }}>
        <div class="queue-item" style:translate={offsetY ? `0 ${offsetY}px` : undefined}>
        <UiSwipeAction label={name} {disabled} path={iconPaths.delete}
          removeLabel={text("Remove from queue", "Убрать из очереди")} onremove={editing ? () => edit(index) : undefined}>
          <div class="queue-row">
            {@render artwork({ ...data, title: name }, false, () => onplay?.(mediaId, index))}
            <span class="title track-title" title={name === data.title ? undefined : data.title}>{name}</span>
            {#if editing}
              <UiButton label={text(`Reorder position ${position}`, `Изменить позицию ${position}`) + " · " + name} title={text("Press for the menu · Drag to reorder · Arrow keys or Delete", "Нажмите для меню · Потяните для сортировки · Стрелки или Delete")}
                class="queue-handle" variant="text" text={String(position)} filled={false} size="large" width={44} {disabled} data-hold-action aria-keyshortcuts="ArrowUp ArrowDown Delete"
                onpointerdown={event => beginDrag(event, index)} onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={stopDrag} onlostpointercapture={stopDrag} onkeydown={event => handleKey(event, index)}
                onclick={event => { if (!dragged) rowMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0); }} />
            {:else}
              <span class="row-position">{position}</span>
            {/if}
          </div>
        </UiSwipeAction>
        </div>
      </div>
    {:else}
      <p>{previous.length ? text("No more recordings in the queue.", "В очереди больше нет записей.") : downloads ? text("No waiting downloads.", "Нет ожидающих загрузок.") : text("Nothing in the queue. Add a recording from its menu.", "Очередь пуста. Добавьте запись из её меню.")}</p>
    {/each}
    </UiContextMenu>
    {#if later.length > limit}<UiButton size="medium" label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => limit += 75} />{/if}
  </div>
  <span class="announcement" role="status">{announcement}</span>
</aside>

<style>
  .queue-scrim { position: fixed; z-index: 31; inset: 0; background: var(--app-scrim); }
  .queue-sheet { position: fixed; z-index: 31; inset-inline: 0; bottom: 0; box-sizing: border-box; margin-inline: auto; width: min(100%, 640px); min-height: var(--queue-min-height); max-height: var(--queue-max-height, min(620px, calc(var(--app-viewport-height, 100dvh) * .86))); display: flex; flex-direction: column; gap: var(--app-space-1); padding: 4px max(var(--app-space-2), var(--app-safe-right, 0px)) calc(var(--app-space-2) + var(--app-safe-bottom, env(safe-area-inset-bottom))) max(var(--app-space-2), var(--app-safe-left, 0px)); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); border-radius: var(--app-radius-panel) var(--app-radius-panel) 0 0; box-shadow: 0 -8px 26px var(--app-shadow-strong); }
  .queue-sheet.docked { position: static; z-index: auto; width: auto; height: 100%; min-height: 0; max-height: none; margin: 0; padding: var(--app-space-2) var(--app-space-2); background: transparent; border-radius: 0; box-shadow: none; }
  /* The confirmation popup of Clear queue opens at the right end of the heading. */
  .clear-anchor { display: block; width: 0; height: 28px; margin-inline-start: auto; }
  /* The resize grabber shares the heading row: it sits in the middle, between the title and the buttons. */
  header { flex-shrink: 0; display: grid; grid-template-areas: "row"; }
  header > * { grid-area: row; }
  /* A thin grip (the shared grip mode: only the line changes color on hover). The row is 12 px high; the handle reaches 10 px above and below, so a finger still has a 32 px zone. */
  /* The usual bottom sheet handle: a short thin bar in the middle of the top edge; the whole 96 px strip takes the drag. */
  .queue-resize { position: relative; z-index: 1; justify-self: center; width: 96px; height: var(--app-space-2); }
  .queue-resize :global(.ui-resize-handle.is-vertical:not(:active):not(.is-resizing) .ui-resize-grip) { width: var(--karatala-control-large); }
  .queue-resize > :global(.ui-resize-handle) { position: absolute; inset: -10px 0; width: auto; height: auto; border-radius: var(--app-radius-control); }
  .queue-resize > :global(.ui-resize-handle:focus-visible) { outline: 2px solid var(--karatala-color-focus); outline-offset: -2px; }
  .queue-heading { display: flex; align-items: center; gap: var(--app-space-1); min-height: 32px; padding-inline-start: var(--app-space-1); }
  h2 { flex: 1; min-width: 0; margin: 0; font: inherit; font-weight: 600; }
  h2 small { font-size: var(--ui-font-small); font-weight: 400; color: var(--karatala-color-muted); }
  .confirm-text { margin: 0 0 var(--app-space-2); overflow-wrap: anywhere; }
  .confirm-actions { display: flex; justify-content: flex-end; gap: var(--app-space-1); }
  .queue-list { position: relative; flex: 1; display: grid; align-content: start; gap: var(--app-space-1); min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  .queue-row { display: flex; align-items: center; gap: var(--app-space-2); min-height: var(--karatala-row-double); padding: var(--app-space-2); background: var(--karatala-color-surface); border-radius: var(--app-radius-panel); }
  .now { background: color-mix(in srgb, var(--karatala-color-focus) 35%, var(--karatala-color-surface)); box-shadow: 0 4px 14px var(--app-shadow-strong); }
  .artwork :global(.recording-cover) { border-radius: 6px; overflow: hidden; }
  .previous .title { color: var(--karatala-color-muted); }
  .row-position { display: grid; place-items: center; flex: 0 0 44px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .now .row-position { color: var(--karatala-color-text); font-weight: 600; }
  .artwork { position: relative; flex: none; --recording-cover-width: 56px; }
  .artwork :global(button.ui-button) { position: absolute; inset: 0; width: 100%; height: 100%; background: linear-gradient(transparent, var(--app-cover-shade)); color: var(--app-on-cover); filter: drop-shadow(0 1px 2px var(--app-cover-shadow)); }
  .queue-row:has(:global(.row-play)) { position: relative; }
  .artwork:has(:global(.row-play)) { position: static; }
  .artwork :global(button.ui-button.ui-button.row-play) { height: 100%; min-height: 0; max-height: none; aspect-ratio: auto; background: none; filter: none; border-radius: var(--app-radius-panel); }
  .queue-row :global(.queue-handle) { position: relative; z-index: 1; }
  .title { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: var(--ui-font-normal); line-height: 1.3; }
  .track-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
  p { color: var(--karatala-color-muted); }
  p { margin: var(--app-space-1) var(--app-space-1); }
  .queue-row :global(.queue-handle) { flex-shrink: 0; touch-action: none; cursor: grab; }
  .queue-slot { position: relative; }
  .queue-item { border-radius: var(--app-radius-panel); transition: translate 150ms ease-out; }
  /* Round the swipe area like the row, so no dark corners show while swiping. */
  .queue-item > :global(.swipe-action) { border-radius: var(--app-radius-panel); }
  .queue-item > :global(.swipe-action > .swipe-content) { border-radius: var(--app-radius-panel); background: transparent; }
  .queue-item > :global(.swipe-action:not(.dragging):not(.revealed) > .swipe-shelf) { visibility: hidden; }
  .dragging { z-index: 1; }
  .dragging .queue-item { box-shadow: 0 5px 14px var(--app-shadow-strong); }
  .dragging .queue-row { background: color-mix(in srgb, var(--karatala-color-focus) 25%, var(--karatala-color-surface)); }
  .dragging :global(.queue-handle) { cursor: grabbing; }
  .held .queue-item, .commit-drag .queue-item { transition: none; }
  @media (prefers-reduced-motion: reduce) { .queue-item { transition: none; } }
  .announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
