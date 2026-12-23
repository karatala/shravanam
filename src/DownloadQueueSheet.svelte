<script lang="ts">
  import PlaybackQueueSheet from "./PlaybackQueueSheet.svelte";
  import type { PlaybackQueueEdit } from "./playback-queue";
  import type { RecordingCardData } from "./recording-card";

  /** The download order in the same sheet as the playback queue: drag or arrow keys change the order, a swipe left cancels. */
  let { ids, activeId, russian, disabled, describe, onmove, oncancel, onclose }: {
    /** Unfinished downloads in the order of work. The running one is first. */
    ids: string[]; activeId?: string; russian: boolean; disabled: boolean; describe: (id: string) => RecordingCardData;
    /** Resolves to false when the change failed; the owner shows the error. */
    onmove: (id: string, beforeId: string | null) => Promise<boolean>; oncancel: (ids: string[]) => Promise<boolean>; onclose: () => void;
  } = $props();
  const waiting = $derived(ids.filter(id => id !== activeId));
  const queue = $derived({ id: "downloads", mediaIds: activeId ? [activeId, ...waiting] : waiting, idx: activeId ? 0 : -1 });
  async function edit(change: PlaybackQueueEdit) {
    if (queue.mediaIds[change.index] !== change.mediaId) return false;
    if (!change.destination) return oncancel([change.mediaId]);
    const rest = queue.mediaIds.filter(id => id !== change.mediaId);
    return onmove(change.mediaId, rest[change.destination.index] ?? null);
  }
</script>

<PlaybackQueueSheet {queue} downloads current={activeId ? describe(activeId) : undefined} paused={false} {russian} editing {disabled} {describe} onedit={edit} onclear={() => oncancel(waiting)} {onclose} />
