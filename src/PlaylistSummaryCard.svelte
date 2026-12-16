<script lang="ts">
  import RecordingCard from "./RecordingCard.svelte";
  import { iconPaths } from "./icon-paths";
  import type { PlaylistRow } from "./library-playlists";
  import { playbackCardAction } from "./playback-target";
  import type { PlaybackState } from "./playback";
  import type { Library } from "./data/model";
  import { recordingTrackTitle, type LibraryView, type RecordingCardData } from "./recording-card";

  let { row, cards, library, russian, view, playback, disabled = false, onopen, onplay, onqueue }: {
    row: PlaylistRow; cards: ReadonlyMap<string, RecordingCardData>; library: Library; russian: boolean; view: LibraryView;
    playback?: PlaybackState; disabled?: boolean; onopen: (id: string) => unknown;
    onplay: (playlistId: string, mediaId: string) => unknown;
    onqueue?: (mediaIds: string[], afterCurrent: boolean) => unknown;
  } = $props();

  const text = (english: string, translation: string) => russian ? translation : english;
  const playlist = $derived(row.playlist);
  const target = $derived(playlist.last?.mediaId ?? playlist.mediaIds[0]);
  const artwork = $derived(cards.get(target));
  const playing = $derived(playbackCardAction(playback, { mediaId: target }, library) === "pause");
  const label = $derived(playing ? text("Pause", "Пауза") : playlist.last ? text("Resume playlist", "Продолжить плейлист") : text("Play playlist", "Воспроизвести плейлист"));
</script>

<!-- Two offset sheets behind the card show that it is a collection, not one recording. -->
<div class="collection-stack">
<RecordingCard data={{ title: row.title, cover: artwork?.cover, video: artwork?.video, listenedSeconds: row.listenedSeconds, resources: [] }} {view} {russian}
  primary={{ label, path: playing ? iconPaths.pause : iconPaths.play, disabled, run: () => onplay(playlist.id, target) }}
  menuActions={[{ label: text("Open playlist", "Открыть плейлист"), path: iconPaths.playlist, run: () => onopen(playlist.id) }]}
  onqueue={onqueue ? afterCurrent => onqueue?.(playlist.mediaIds, afterCurrent) : undefined} queueDisabled={disabled}>
  {#snippet subtitle()}
    {#if playlist.last}
      <small title={playlist.last.title}>{text("Last played", "Последняя запись")} · {recordingTrackTitle(artwork ?? playlist.last, playlist.title)}</small>
    {/if}
  {/snippet}
</RecordingCard>
</div>

<style>
  .collection-stack { position: relative; isolation: isolate; min-width: 0; padding-top: 8px; }
  .collection-stack::before, .collection-stack::after { content: ""; position: absolute; z-index: -1; border-radius: 6px; pointer-events: none; }
  .collection-stack::before { inset: 0 16px 8px; background: color-mix(in srgb, var(--ui-subtle-surface) 45%, var(--ui-canvas)); }
  .collection-stack::after { inset: 4px 8px 4px; background: color-mix(in srgb, var(--ui-subtle-surface) 72%, var(--ui-canvas)); }
  small { display: block; min-width: 0; color: var(--ui-text-muted); font-size: 11px; overflow-wrap: anywhere; }
</style>
