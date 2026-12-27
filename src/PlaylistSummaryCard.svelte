<script lang="ts">
  import RecordingCard from "./RecordingCard.svelte";
  import CollectionStack from "./CollectionStack.svelte";
  import { recordingCardContext, requestRecordingsAuthor } from "./recording-selection";
  import { collectionTransfer } from "./download-groups";
  import { iconPaths } from "./icon-paths";
  import { openGroupList } from "./group-covers";
  import { expand } from "./expand-motion";
  import type { PlaylistRow } from "./library-playlists";
  import { playbackCardAction } from "./playback-target";
  import type { PlaybackState } from "./playback";
  import type { Snippet } from "svelte";
  import type { Library } from "./data/model";
  import { collectionTotals, recordingTrackTitle, type LibraryView, type RecordingCardData } from "./recording-card";

  let { row, cards, library, russian, view, playback, disabled = false, onopen, onplay, onqueue, members }: {
    row: PlaylistRow; cards: ReadonlyMap<string, RecordingCardData>; library: Library; russian: boolean; view: LibraryView;
    playback?: PlaybackState; disabled?: boolean; onopen: (id: string) => unknown;
    onplay: (playlistId: string, mediaId: string) => unknown;
    onqueue?: (mediaIds: string[], afterCurrent: boolean) => unknown;
    /** The grouped cards of this list. With it the count badge shows or hides them below the card. */
    members?: Snippet;
  } = $props();
  /** Open groups stay open while the view is mounted; groups start collapsed. */
  let open = $state(false);

  const text = (english: string, translation: string) => russian ? translation : english;
  const context = recordingCardContext();
  const playlist = $derived(row.playlist);
  const target = $derived(playlist.last?.mediaId ?? playlist.mediaIds[0]);
  const artwork = $derived(cards.get(target));
  const playing = $derived(playbackCardAction(playback, { mediaId: target }, library) === "pause");
  /** The duration chip shows the total of the playlist. The listening ring uses the data that the list already has: the heard total of the total duration, full when every recording is listened, and no ring when no duration is known. */
  const totals = $derived(collectionTotals(cards, playlist.mediaIds));
  const label = $derived(playing ? text("Pause", "Пауза") : playlist.last ? text("Resume playlist", "Продолжить плейлист") : text("Play playlist", "Воспроизвести плейлист"));
</script>

<div class="playlist-group" class:open>
<CollectionStack count={playlist.mediaIds.length} {open} ontoggle={members ? () => open = !open : undefined}
  countLabel={members ? `${open ? text("Collapse", "Свернуть") : text("Show", "Показать")} · ${text(`${row.members.length} of ${playlist.mediaIds.length} recordings`, `${row.members.length} из ${playlist.mediaIds.length} записей`)}` : text(`${playlist.mediaIds.length} recordings`, `Записей: ${playlist.mediaIds.length}`)}>
<RecordingCard data={{ title: row.title, cover: artwork?.cover, video: artwork?.video, listenedSeconds: totals.duration ? row.listenedSeconds : 0, ...(totals.duration ? { duration: totals.duration } : {}), listenedMark: totals.listened, resources: [] }} {view} {russian} busy={!!target && !!context.opening?.(target)} transfer={collectionTransfer(playlist.mediaIds, cards, context.transfer)}
  primary={{ label, path: playing ? iconPaths.pause : iconPaths.play, disabled, run: () => onplay(playlist.id, target) }}
  menuActions={[{ label: text("Open playlist", "Открыть плейлист"), path: iconPaths.playlist, run: () => onopen(playlist.id) },
    { label: text("Set author for all", "Указать автора для всех"), path: iconPaths.account, run: () => requestRecordingsAuthor(playlist.mediaIds) }]}
  onqueue={onqueue ? afterCurrent => onqueue?.(playlist.mediaIds, afterCurrent) : undefined} queueDisabled={disabled}>
  {#snippet subtitle()}
    {#if playlist.last}
      <small title={playlist.last.title}>{text("Last played", "Последняя запись")} · {recordingTrackTitle(artwork ?? playlist.last, playlist.title)}</small>
    {/if}
  {/snippet}
</RecordingCard>
</CollectionStack>
{#if open && members}<div class="members" use:openGroupList transition:expand>{@render members()}</div>{/if}
</div>

<style>
  small { display: block; min-width: 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); overflow-wrap: anywhere; }
  .playlist-group { min-width: 0; }
  /* An open group takes the whole row of the card grid and keeps the card and its recordings on one darker panel. */
  .playlist-group.open { grid-column: 1 / -1; padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .members { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: var(--app-space-2); margin-block-start: var(--app-space-2); }
</style>
