<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import CollectionStack from "./CollectionStack.svelte";
  import { iconPaths } from "./icon-paths";
  import type { Snippet } from "svelte";
  import { downloadGroupFacts, type DownloadMember, type DownloadPlaylist } from "./download-groups";
  import type { LibraryView, RecordingCardAction, RecordingCardData } from "./recording-card";
  import { expand } from "./expand-motion";

  /** One card for all downloads of a playlist. The count badge shows or hides the separate recordings. */
  let { playlist, parts, cards, russian, view, disabled = false, onpause, onresume, onplay, actions = [], members }: {
    playlist: DownloadPlaylist; parts: DownloadMember[]; cards: ReadonlyMap<string, RecordingCardData>; russian: boolean; view: LibraryView; disabled?: boolean;
    /** Missing callbacks hide the action: a finished playlist has nothing to pause or resume. */
    onpause?: () => unknown; onresume?: () => unknown; onplay?: () => unknown; actions?: RecordingCardAction[]; members: Snippet<[number]>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let open = $state(false), limit = $state(40);
  const facts = $derived(downloadGroupFacts(parts));
  const running = $derived(facts.active + facts.queued > 0);
  const cover = $derived(playlist.mediaIds.map(mediaId => cards.get(mediaId)).find(card => card?.cover));
  const primary = $derived.by((): RecordingCardAction | undefined => {
    if (running) return onpause && { label: text("Pause playlist download", "Приостановить загрузку плейлиста"), path: iconPaths.pause, disabled, run: onpause };
    if (facts.paused + facts.stopped > 0) return onresume && { label: facts.paused ? text("Resume playlist download", "Продолжить загрузку плейлиста") : text("Retry playlist download", "Повторить загрузку плейлиста"), path: facts.paused ? iconPaths.play : iconPaths.refresh, disabled, run: onresume };
    return onplay && { label: text("Play playlist", "Воспроизвести плейлист"), path: iconPaths.play, disabled, run: onplay };
  });
  const status = $derived([
    facts.active ? text("Downloading", "Скачивается") : facts.queued ? text("In the queue", "В очереди") : facts.paused ? text("Paused", "Пауза") : facts.stopped ? text("Stopped", "Остановлено") : text("Saved", "Скачано"),
    text(`${facts.ready} of ${facts.total} ready`, `готово ${facts.ready} из ${facts.total}`),
    ...(facts.stopped && facts.stopped < facts.total ? [text(`${facts.stopped} not downloaded`, `не скачано: ${facts.stopped}`)] : []),
  ].join(" · "));
</script>

<div class="download-group" class:open data-download-group={playlist.id}>
  <CollectionStack count={facts.total} {open} ontoggle={() => open = !open} countLabel={`${open ? text("Collapse", "Свернуть") : text("Show", "Показать")} · ${text(`${facts.total} recordings`, `записей: ${facts.total}`)}`}>
    <RecordingCard data={{ title: playlist.title, cover: cover?.cover, video: cover?.video, listenedSeconds: 0, resources: [] }} {view} {russian} {primary} menuActions={actions}
      transfer={facts.active ? { state: "downloading", percent: facts.percent } : facts.queued ? { state: "queued" } : undefined}>
      {#snippet footer()}<span role="status" class:above-progress={facts.ready < facts.total}>{status}</span>{/snippet}
      {#if facts.ready < facts.total}<progress aria-label={text("Playlist progress", "Прогресс плейлиста")} max="100" value={facts.percent}></progress>{/if}
    </RecordingCard>
  </CollectionStack>
  {#if open}<div class="members" transition:expand>{@render members(limit)}</div>{#if facts.total > limit}<UiButton size="medium" text={text("More", "Ещё")} label={text("More recordings", "Ещё записи")} onclick={() => limit += 40} />{/if}{/if}
</div>

<style>
  .download-group { min-width: 0; }
  .download-group.open { grid-column: 1 / -1; padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .members { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: var(--app-space-2); margin-block-start: var(--app-space-2); }
  /* The count badge covers the end of this line too. CollectionStack keeps only the last row of a card clear of it. */
  .above-progress { margin-inline-end: 34px; }
  progress { display: block; width: 100%; height: 5px; margin: var(--app-space-2) 0 var(--app-space-half); accent-color: var(--karatala-color-focus); }
</style>
