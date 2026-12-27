<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import { cardSwipes, recordingSwipeActions } from "./card-swipes";
  import { iconPaths } from "./icon-paths";
  import TransferIcon from "./TransferIcon.svelte";
  import BusyButton from "./BusyButton.svelte";
  import type { RecordingTransfer } from "./recording-transfer";
  import { browserDownloadUrl } from "./download-choice";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCover from "./RecordingCover.svelte";
  import RecordingResourceLinks from "./RecordingResourceLinks.svelte";
  import { highlightedExcerpt } from "./saved-items";
  import { formatMegabytes, listeningProgress, playedToEnd, recordingListened, recordingTrackTitle, type LibraryView, type RecordingCardAction, type RecordingCardData } from "./recording-card";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { formatTime } from "./playback";
  import { recordingCardContext, recordingSelection, startRecordingSelection, toggleRecordingSelection } from "./recording-selection";
  let { data, view = "compact", russian = false, query = "", playlistTitle, primary, edit, share, onread, onqueue, ontrash,
    queueDisabled = false, trashDisabled = false, menuActions = [], selection, details, subtitle, footer, children, swipeLeft, swipeRight, trashable = true, transfer, fileFacts, badge, busy = false }: {
    data: RecordingCardData; view?: LibraryView; russian?: boolean; query?: string; playlistTitle?: string;
    primary?: RecordingCardAction; edit?: RecordingCardAction; share?: RecordingCardAction; menuActions?: RecordingCardAction[];
    onread?: (mediaId: string, recordId: string) => unknown; onqueue?: (afterCurrent: boolean) => unknown;
    ontrash?: () => unknown; queueDisabled?: boolean; trashDisabled?: boolean;
    selection?: Snippet; details?: Snippet; subtitle?: Snippet; footer?: Snippet; children?: Snippet;
    /** Replace the configured swipe actions, for example Restore and Delete in Trash. */
    swipeLeft?: SwipeCardAction[]; swipeRight?: SwipeCardAction[]; trashable?: boolean;
    /** State of one download row. Other cards take the state of their web address. */
    transfer?: RecordingTransfer;
    /** The card of a collection has no recording of its own, so its panel says that it is opening. */
    busy?: boolean;
    /** Size, quality and bitrate of the saved file of a download row. Other cards take the facts of their saved file. */
    fileFacts?: string;
    /** A count badge at the end of the facts line, for example the listening history button. */
    badge?: Snippet;
  } = $props();
  type SwipeCardAction = RecordingCardAction & { tone?: "default" | "primary" | "danger"; fullSwipe?: boolean };
  const text = (english: string, translation: string) => russian ? translation : english;
  const displayTitle = $derived(query.trim() ? data.title : recordingTrackTitle(data, playlistTitle));
  const originalTitle = $derived(displayTitle === data.title ? undefined : data.title);
  const context = recordingCardContext();
  /** A downloaded file whose library record has no size takes the size, quality and bitrate of its completed download. */
  const downloaded = $derived(data.sourceUrl ? context.downloadedFacts?.(data.sourceUrl) : undefined);
  const savedFacts = $derived(data.size ? undefined : downloaded);
  const size = $derived(data.size ?? savedFacts?.bytes);
  const address = $derived(data.sourceUrl ? browserDownloadUrl(data.sourceUrl) ?? data.sourceUrl : undefined);
  /** One file icon beside the duration for every state of a web recording (card variant 2). A recording with a web address and a saved file of its own is downloaded. A file of this computer or phone without a web address has no icon: nothing was downloaded. */
  const opening = $derived(busy || !!data.mediaId && !!context.opening?.(data.mediaId));
  const shownTransfer = $derived.by(() => { const found = transfer ?? (address ? context.transfer?.(address) : undefined); return found?.state === "online" && data.size || !found && address && data.size ? { state: "saved" as const } : found; });
  /** The recording that the player has now, playing or paused. Only its card follows the live position. */
  const current = $derived(data.mediaId ? context.current?.(data.mediaId) : undefined);
  let menu = $state<UiContextMenu>();
  const trashRun = $derived(ontrash ?? (trashable && data.mediaId && context.trash ? () => context.trash?.(data.mediaId!) : undefined));
  /** The chip shows only the duration. File facts (size, quality, bitrate) are one plain line below it, the same in Library and Downloads. */
  /** A recording that was never opened takes the duration of its downloaded file. */
  const duration = $derived(data.duration ?? downloaded?.duration);
  const facts = $derived(duration ? [formatTime(duration)] : []);
  /** Listened: played to the end, most of it heard, or marked by hand. A check means only this in the whole application. */
  const isListened = $derived(recordingListened(data, duration));
  /** Ring around Play: none, a share of the recording, or full when listened. */
  const progress = $derived(listeningProgress(data, duration, current?.position));
  /** The ring goes around a Play or Pause button; Restore and other actions keep a plain button and the ring stands beside the listening text. */
  const playPrimary = $derived(!!primary && (primary.path === iconPaths.play || primary.path === iconPaths.pause));
  const remainingMinutes = $derived(progress.remaining === undefined ? undefined : Math.max(1, Math.ceil(progress.remaining / 60)));
  const listenedToggle = $derived(data.mediaId && context.markListened ? { label: isListened ? text("Mark as not listened", "Отметить непрослушанным") : text("Mark as listened", "Отметить прослушанным"), path: iconPaths.check, run: () => { const next = !isListened; context.markListened?.(data.mediaId!, next === playedToEnd(data, duration) ? null : next); } } : undefined);
  const sizeText = $derived(fileFacts ?? (data.size ? formatMegabytes(data.size, russian) : savedFacts ? downloadFactsLabel(savedFacts, russian) : ""));
  const listenedMinutes = $derived(Math.max(1, Math.round(data.listenedSeconds / 60)));
  /** Minutes as "1 h 5 min" from one hour, else "5 min". */
  const minutesText = (minutes: number) => minutes < 60 ? `${minutes} ${text("min", "мин")}` : `${Math.floor(minutes / 60)} ${text("h", "ч")}${minutes % 60 ? ` ${minutes % 60} ${text("min", "мин")}` : ""}`;
  /** Text under Play: "Listened", the time left, or the approximate total heard when the duration is not known. */
  const listeningText = $derived(progress.state === "listened" ? text("Listened", "Прослушано") : progress.state === "started" && remainingMinutes !== undefined ? `${text("Left", "Осталось")} ${minutesText(remainingMinutes)}` : data.listenedSeconds >= 60 ? `~${minutesText(listenedMinutes)}` : "");
  const listened = $derived(!!listeningText);
  /** Play names the listening state too, so a compact row without the text and a screen reader still get it. */
  const playLabel = $derived(primary && playPrimary && listeningText ? `${primary.label} · ${listeningText}` : primary?.label ?? "");
  const hasSummary = $derived(data.resources.length > 0 || listened || !!details || !!duration || !!sizeText || !!shownTransfer);
  const titleBesideCover = $derived(view === "compact" && !hasSummary);
  const selectable = $derived(!!data.mediaId);
  const selected = $derived(!!data.mediaId && $recordingSelection.ids.includes(data.mediaId));
  let confirmTrash = $state(false);
  let hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
  let held = false;
  function holdStart(event: PointerEvent) {
    held = false;
    if (!selectable || $recordingSelection.active || event.button !== 0 || (event.target instanceof Element && event.target.closest("button, a, input, textarea, select, [role=menu]"))) return;
    holdCancel();
    hold = { x: event.clientX, y: event.clientY, timer: setTimeout(() => { hold = null; held = true; startRecordingSelection(data.mediaId!); navigator.vibrate?.(20); }, 500) };
  }
  function holdMove(event: PointerEvent) { if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) holdCancel(); }
  function holdCancel() { if (hold) clearTimeout(hold.timer); hold = null; }
  function selectionClick(event: MouseEvent) {
    if (held) { held = false; event.preventDefault(); event.stopPropagation(); return; }
    if (!$recordingSelection.active || !data.mediaId) return;
    event.preventDefault(); event.stopPropagation();
    toggleRecordingSelection(data.mediaId);
  }
  const menuLabel = $derived(text("Recording actions", "Действия с записью"));
  const actions = $derived({
    edit, share,
    next: onqueue && { label: text("Play next", "После текущей"), path: iconPaths.forward, disabled: queueDisabled, run: () => onqueue?.(true) },
    append: onqueue && { label: text("Add to end of queue", "В конец очереди"), path: iconPaths.playlist, tone: "primary" as const, disabled: queueDisabled, run: () => onqueue?.(false) },
    trash: trashRun && { label: text("Move to Trash", "В корзину"), path: iconPaths.delete, tone: "danger" as const, disabled: trashDisabled, run: () => trashRun?.() },
  });
  const browse = $derived(data.sourceUrl && context.browse ? { label: text("Open in Browser", "Открыть в браузере"), path: iconPaths.globe, run: () => context.browse?.(data.sourceUrl!) } : undefined);
  const download = $derived(data.sourceUrl && !size && context.download ? { label: context.transfer?.(data.sourceUrl)?.state === "cached" ? text("Keep on the device", "Оставить на устройстве") : text("Download", "Скачать"), path: iconPaths.download, run: () => context.download?.(data.sourceUrl!) } : undefined);
  const external = $derived(data.sourceUrl && context.external && browserDownloadUrl(data.sourceUrl) ? { label: text("Open in YouTube app", "Открыть в приложении YouTube"), path: iconPaths.youtube, run: () => context.external?.(data.sourceUrl!) } : undefined);
  const editAction = $derived(edit ?? (data.mediaId && context.edit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, run: () => context.edit?.(data.mediaId!) } : undefined));
  const items = $derived([actions.next, actions.append, listenedToggle, editAction, actions.share, download, browse, external, ...menuActions,
    ...(selectable && !$recordingSelection.active ? [{ label: text("Select", "Выбрать"), path: iconPaths.select, run: () => startRecordingSelection(data.mediaId!) }] : []),
    actions.trash && { ...actions.trash, run: () => { confirmTrash = true; } }].filter((action): action is RecordingCardAction => !!action));
  const leftActions = $derived(swipeLeft ?? recordingSwipeActions($cardSwipes.left, actions));
  const rightActions = $derived(swipeRight ?? recordingSwipeActions($cardSwipes.right, actions));
</script>

{#snippet more()}
  {#if items.length}
    <UiContextMenu bind:this={menu} label={menuLabel} actionsFor={() => items} holdOnControls={false}>
      <UiButton label={menuLabel} path={iconPaths.more} variant="icon" size="medium" aria-haspopup="menu" onclick={event => menu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
    </UiContextMenu>
  {/if}
{/snippet}
<!-- A failed download is a retry button with the red triangle: a bare red mark did not say what to do. -->
{#snippet transferIcon()}{#if shownTransfer?.state === "failed" && data.sourceUrl && context.download}<UiButton class="file-retry" label={text("Download failed. Download again", "Не скачалось. Скачать снова")} variant="icon" tone="danger" filled={false} size="small" path={iconPaths.failed} onclick={() => context.download?.(data.sourceUrl!)} />{:else if shownTransfer}<TransferIcon transfer={shownTransfer} {russian} />{/if}{/snippet}
{#snippet factsLine()}{#if facts.length || shownTransfer}<span class="file-line">{@render transferIcon()}{#if facts.length}<small class="facts">{#each facts as fact}<span>{fact}</span>{/each}</small>{/if}</span>{/if}{/snippet}
<!-- The listening ring: a share of the recording, full when listened. It is drawn around Play, or small beside the text when the card has no Play button. -->
{#snippet ring(small = false)}{#if progress.state !== "none"}<svg class="listening-ring" class:small class:done={progress.state === "listened"} viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="11" /><circle class="ring-share" cx="12" cy="12" r="11" pathLength="100" stroke-dasharray={`${progress.share * 100} 100`} /></svg>{/if}{/snippet}
{#snippet playButton(circle: boolean)}
  {#if primary}<span class="play-ring" class:is-circle={circle}>{#if playPrimary}{@render ring()}{/if}<BusyButton busy={opening} label={text("Opening…", "Открывается…")}>{#if circle}<UiButton label={playLabel} variant="icon" shape="circle" tone="primary" size="large" path={primary.path} disabled={primary.disabled || opening} onclick={() => primary?.run()} />{:else}<UiButton size="medium" label={playLabel} variant="icon" path={primary.path} disabled={primary.disabled || opening} onclick={() => primary?.run()} />{/if}</BusyButton></span>{/if}
{/snippet}
{#snippet listeningLine()}{#if listeningText}<small class="listened" class:done={progress.state === "listened"} title={progress.state === "started" && data.listenedSeconds >= 60 ? `${text("Listened about", "Прослушано около")} ${listenedMinutes} ${text("min", "мин")}` : undefined}>{#if !playPrimary}{@render ring(true)}{/if}{listeningText}</small>{/if}{/snippet}
{#snippet coverState()}{#if current}<span class="cover-state" role="img" aria-label={current.paused ? text("Paused", "На паузе") : text("Playing", "Играет")}>{#if current.paused}<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>{:else}<svg class="bars" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="3.5" height="14" rx="1" /><rect x="10.25" y="5" width="3.5" height="14" rx="1" /><rect x="16.5" y="5" width="3.5" height="14" rx="1" /></svg>{/if}</span>{:else if progress.state === "listened"}<span class="cover-state" role="img" aria-label={text("Listened", "Прослушано")}><svg class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg></span>{/if}{/snippet}
{#snippet title()}
  {#each highlightedExcerpt(displayTitle || text("Untitled recording", "Запись без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
{/snippet}

<!-- The shell rounds the swipe area like the card, so no dark corners show while swiping. -->
<div class="recording-card-shell">
<UiSwipeAction label={data.title || text("Recording", "Запись")} leftActions={$recordingSelection.active ? [] : leftActions} rightActions={$recordingSelection.active ? [] : rightActions}>
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article class="recording-card" class:covers={view === "covers"} class:text-only={view === "text"} class:selecting={$recordingSelection.active} class:selected class:current={!!current} class:is-listened={progress.state === "listened"}
  onpointerdown={holdStart} onpointermove={holdMove} onpointerup={holdCancel} onpointercancel={holdCancel} onpointerleave={holdCancel} onclickcapture={selectionClick}
  oncontextmenu={event => { if (selectable && !$recordingSelection.active && !(event.target instanceof Element && event.target.closest("button, a, input, textarea"))) { event.preventDefault(); holdCancel(); held = false; startRecordingSelection(data.mediaId!); } }}>
  {#if $recordingSelection.active && selectable}<span class="selection-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={selected ? iconPaths.check : ""} /></svg></span>{/if}
  {#if view === "text"}
    <div class="text-row">
      {@render playButton(false)}
      <div class="title-copy text-title"><h3 title={originalTitle}>{@render title()}</h3>{@render subtitle?.()}</div>
      <!-- A compact row has no room for the minutes left: the ring around Play shows the share and its tooltip gives the text. -->
      {#if !playPrimary}{@render listeningLine()}{/if}
      {@render factsLine()}
      {#if sizeText}<small class="size">{sizeText}</small>{/if}
      {@render badge?.()}
      {@render selection?.()}
      {@render more()}
    </div>
    {@render details?.()}
  {:else if view === "compact"}
    <!-- Small covers (the reference card): the cover at the left, the title beside it, one line under the title with the file icon, the duration, the time left, the size and the materials; Play with its ring and the menu at the right. -->
    <div class="card-overview small-cover">
      <div class="artwork"><RecordingCover src={data.cover} video={data.video} />{@render coverState()}</div>
      <div class="title-copy compact-title"><h3 title={originalTitle}>{@render title()}</h3>{@render subtitle?.()}</div>
      {#if hasSummary || badge}<div class="info-line">{@render factsLine()}{@render listeningLine()}{#if sizeText}<small class="size">{sizeText}</small>{/if}{#if data.resources.length}<span class="resources"><RecordingResourceLinks resources={data.resources} mediaId={data.mediaId} {russian} {onread} compact /></span>{/if}{#if badge}<span class="meta-badge">{@render badge()}</span>{/if}</div>{/if}
      {#if details}<div class="card-details">{@render details()}</div>{/if}
      <div class="recording-actions">
        {@render playButton(true)}
        {@render selection?.()}
        {@render more()}
      </div>
    </div>
  {:else}
  <div class="card-overview" class:title-beside-cover={titleBesideCover} class:many-resources={data.resources.length >= 4} class:has-meta={!titleBesideCover && (!!sizeText || listened || !!badge)}>
    <div class="artwork"><RecordingCover src={data.cover} video={data.video} />{@render coverState()}</div>
    {#if titleBesideCover}<div class="title-copy compact-title"><h3 title={originalTitle}>{@render title()}</h3>{@render subtitle?.()}</div>{/if}
    {#if hasSummary}<div class="recording-info">
      {#if data.resources.length}<div class="resources"><RecordingResourceLinks resources={data.resources} mediaId={data.mediaId} {russian} {onread} compact={view === "covers"} /></div>{/if}
      {@render factsLine()}
      {@render details?.()}
    </div>{/if}
    <!-- One line under the duration: file facts at the left, the listening total at the right under Play. The headphones tell it apart from the duration. -->
    {#if !titleBesideCover && (sizeText || listened || badge)}<div class="meta-row" class:beside-menu={items.length > 0}>{#if sizeText}<small class="size">{sizeText}</small>{/if}{@render listeningLine()}{#if badge}<span class="meta-badge">{@render badge()}</span>{/if}</div>{/if}
    <div class="recording-actions">
      {@render playButton(true)}
      {@render selection?.()}
      {@render more()}
    </div>
  </div>
  {#if !titleBesideCover}<div class="title-copy"><h3 title={originalTitle}>{@render title()}</h3>{@render subtitle?.()}</div>{/if}
  {/if}
  {#if footer}<div class="card-footer">{@render footer()}</div>{/if}
  {#if children}<div class="card-content">{@render children()}</div>{/if}
</article>
</UiSwipeAction>
</div>

{#if confirmTrash}
  <UiModalDialog title={text("Move to Trash", "В корзину")} layoutKey="trash-recording" onclose={() => confirmTrash = false}>
    <p>{text(`Move “${displayTitle || data.title}” to Trash? You can restore it from Trash.`, `Переместить «${displayTitle || data.title}» в корзину? Её можно восстановить из корзины.`)}</p>
    {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => confirmTrash = false} />
      <UiButton size="medium" label={text("Move to Trash", "В корзину")} text={text("Move to Trash", "В корзину")} path={iconPaths.delete} tone="danger" disabled={trashDisabled} onclick={() => { confirmTrash = false; void trashRun?.(); }} />
    {/snippet}
  </UiModalDialog>
{/if}

<style>
  .recording-card-shell { display: contents; }
  .recording-card-shell > :global(.swipe-action) { border-radius: var(--app-radius-panel); }
  .recording-card-shell > :global(.swipe-action > .swipe-content) { border-radius: var(--app-radius-panel); background: transparent; }
  /* At rest the colored action shelves stay hidden, so their edges cannot show around the rounded card corners. */
  .recording-card-shell > :global(.swipe-action:not(.dragging):not(.revealed) > .swipe-shelf) { visibility: hidden; }
  .recording-card { position: relative; user-select: none; -webkit-touch-callout: none; container-type: inline-size; display: grid; align-content: start; gap: var(--app-space-1); min-width: 0; padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); }
  .artwork :global(.recording-cover) { border-radius: 8px; overflow: hidden; }
  .card-overview { display: grid; grid-template-columns: minmax(0, min(29%, 96px)) minmax(0, 1fr) auto; gap: var(--app-space-1) var(--app-space-2); align-items: start; }
  .artwork { position: relative; grid-area: 1 / 1; align-self: stretch; min-width: 0; --recording-cover-width: 100%; }
  .artwork::before { content: ""; display: block; aspect-ratio: 16 / 9; }
  .artwork :global(.recording-cover) { position: absolute; inset: 0; height: 100%; }
  .title-beside-cover { align-items: center; }
  .title-beside-cover .artwork { align-self: center; }
  .compact-title { grid-area: 1 / 2; }
  .text-only { gap: var(--app-space-half); padding: var(--app-space-1); }
  .text-row { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  .title-copy { min-width: 0; display: grid; gap: var(--app-space-half); }
  .text-title { flex: 1; }
  .text-title h3 { font-weight: 400; }
  .recording-info { grid-area: 1 / 2; display: grid; align-content: start; gap: var(--app-space-half); min-width: 0; }
  .resources { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--app-space-half); min-width: 0; }
  .recording-actions { grid-area: 1 / 3; display: flex; align-items: center; gap: var(--app-space-half); justify-self: end; }
  .recording-info:empty, .card-footer:empty, .card-content:empty { display: none; }
  h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: var(--ui-font-heading); line-height: 1.35; font-weight: 600; }
  small { font-size: var(--ui-font-small); color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  mark { color: var(--karatala-color-text); background: color-mix(in srgb, var(--karatala-color-focus) 32%, transparent); }
  .card-content, .card-footer { min-width: 0; }
  .facts { display: inline-flex; align-items: center; gap: var(--app-space-half); justify-self: start; padding: var(--app-space-half) var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-neutral); color: var(--karatala-color-on-neutral); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .covers .facts { justify-self: end; }
  /* Card variant 2 (2026-12-26). The file icon stands before the duration; the listening ring goes around Play. */
  .file-line { display: inline-flex; align-items: center; gap: var(--app-space-1); justify-self: start; min-width: 0; }
  .covers .file-line { justify-self: end; }
  .file-line :global(.file-retry.ui-button) { margin: -2px; color: var(--app-danger); }
  .play-ring { position: relative; display: inline-grid; place-items: center; }
  .listening-ring { position: absolute; inset: -3px; width: calc(100% + 6px); height: calc(100% + 6px); pointer-events: none; overflow: visible; }
  .listening-ring.small { position: static; inset: auto; width: 12px; height: 12px; flex: none; }
  .ring-track, .ring-share { fill: none; stroke-width: 1.5; }
  .small :is(.ring-track, .ring-share) { stroke-width: 3; }
  .ring-track { stroke: color-mix(in srgb, var(--karatala-color-neutral) 80%, var(--karatala-color-background)); }
  .ring-share { stroke: var(--karatala-color-focus); stroke-linecap: round; transform: rotate(-90deg); transform-origin: 12px 12px; }
  /* The listening text must not squeeze the title of a compact row or run under a large cover. */
  .text-row .listened { margin-inline-start: 0; }
  .text-row > :is(.file-line, .size, .listened) { flex: none; white-space: nowrap; }
  .covers .listened { white-space: normal; text-align: end; }
  /* Listened: the title is quieter and the cover shows a check on a shade. */
  .is-listened h3 { color: var(--karatala-color-muted); }
  /* The current recording keeps the usual card surface (as before e15ee7a); the cover shows moving bars while it plays and a pause sign while it waits. */
  .cover-state { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; border-radius: 8px; background: var(--app-cover-shade); color: var(--app-on-cover); pointer-events: none; }
  .cover-state svg { width: 40%; max-width: 26px; height: auto; aspect-ratio: 1; fill: currentColor; }
  .cover-state .check { fill: none; stroke: currentColor; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
  .bars rect { transform-box: fill-box; transform-origin: bottom; animation: card-bars 1.1s ease-in-out infinite; }
  .bars rect:nth-child(2) { animation-delay: -.4s; }
  .bars rect:nth-child(3) { animation-delay: -.8s; }
  @keyframes card-bars { 0%, 100% { transform: scaleY(.45); } 50% { transform: scaleY(1); } }
  @media (prefers-reduced-motion: reduce) { .bars rect { animation: none; } .bars rect:nth-child(1) { transform: scaleY(.6); } .bars rect:nth-child(3) { transform: scaleY(.8); } }  .listened { display: inline-flex; align-items: center; gap: var(--app-space-1); margin-inline-start: auto; white-space: nowrap; }
  /* The listening time ends under the Play button, not under the menu button beside it (28px button and 2px gap). */
  .beside-menu .listened, .beside-menu .meta-badge { margin-inline-end: calc(var(--karatala-row-single) + var(--app-space-half)); }
  .beside-menu .listened:has(+ .meta-badge) { margin-inline-end: 0; }
  .meta-badge { display: flex; margin-inline-start: auto; }
  .listened + .meta-badge { margin-inline-start: 0; }
  .meta-row { grid-area: 2 / 2 / auto / -1; align-self: end; display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--app-space-2); min-width: 0; }
  .has-meta .artwork { grid-row: 1 / span 2; }
  /* The selection outline is drawn inside the card so it follows the rounded corners and is not cut by the swipe area. */
  .selecting { cursor: pointer; outline: 2px solid transparent; outline-offset: -2px; transition: outline-color .12s, background-color .12s, opacity .12s; }
  .selecting:not(.selected) { opacity: .45; }
  .selecting :global(button) { pointer-events: none; }
  .selected { outline-color: var(--karatala-color-focus); background: color-mix(in srgb, var(--karatala-color-focus) 14%, var(--karatala-color-surface)); }
  .selection-mark { position: absolute; z-index: 1; inset-block-start: 6px; inset-inline-start: 6px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--karatala-color-background); box-shadow: 0 0 0 2px var(--karatala-color-focus); }
  .selected .selection-mark { background: var(--karatala-color-focus); }
  .selection-mark svg { width: 16px; height: 16px; fill: var(--karatala-color-background); }
  .card-footer { text-align: right; font-size: var(--ui-font-small); color: var(--karatala-color-muted); overflow-wrap: anywhere; }

  /* Small covers, the reference card: the cover spans the rows at the left, the title and one info line beside it, the actions at the right. */
  .small-cover { grid-template-columns: minmax(0, min(29%, 96px)) minmax(0, 1fr) auto; grid-template-rows: auto auto 1fr; }
  .small-cover .artwork { grid-area: 1 / 1 / 4 / 2; align-self: start; }
  .small-cover .compact-title { grid-area: 1 / 2; align-self: center; }
  .small-cover .recording-actions { grid-area: 1 / 3 / 3 / 4; align-self: start; }
  .small-cover .info-line { grid-area: 2 / 2 / 3 / 3; display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-half) var(--app-space-2); min-width: 0; }
  .small-cover .info-line .listened { margin-inline-start: 0; }
  .small-cover .info-line .resources { gap: 0; }
  .small-cover .info-line .meta-badge { margin-inline-start: auto; }
  .small-cover .card-details { grid-area: 3 / 2 / 4 / 4; min-width: 0; }
  .covers .card-overview { grid-template-columns: minmax(0, 1fr) clamp(76px, 29%, 128px); }
  .covers .artwork { grid-column: 1; grid-row: 1 / 3; }
  .covers .recording-actions { grid-column: 2; grid-row: 1; justify-self: end; }
  .covers .recording-info { grid-column: 2; grid-row: 2; align-self: end; justify-items: end; text-align: end; }
  .covers .resources { justify-content: flex-end; gap: 0; }
  .covers .meta-row { grid-area: 3 / 2; justify-content: flex-end; text-align: end; }
  .covers .has-meta .artwork { grid-row: 1 / span 3; }
  @container (max-width: 248px) {
    .compact-title { grid-area: 2 / 1 / auto / -1; }
    .recording-card .many-resources { grid-template-columns: minmax(0, 1fr) auto; }
    .many-resources .artwork { grid-area: 1 / 1; }
    .many-resources .recording-actions { grid-area: 1 / 2; }
    .many-resources .meta-row { grid-area: 3 / 1 / auto / -1; }
    .many-resources .recording-info { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-half) var(--app-space-2); grid-area: 2 / 1 / auto / -1; justify-self: stretch; text-align: start; }
  }
</style>
