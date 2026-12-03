<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import { noticeOwner, notifyUndo, dismissUndo, updateUndoOffset, type UndoRecording } from "./notices";
  import { onDestroy, untrack } from "svelte";
  let { recording, bottomOffset = 0, russian, onundo, onclose }: { recording: UndoRecording | null; bottomOffset?: number; russian: boolean; onundo: (mediaId: string) => Promise<void>; onclose: (mediaId: string) => void } = $props();
  const ownerId = noticeOwner();
  let failure = $state(""), retry = $state<() => Promise<void>>();
  onDestroy(() => dismissUndo(ownerId));
  $effect(() => {
    const target = recording, isRussian = russian;
    if (!target) { dismissUndo(ownerId); return; }
    untrack(() => {
      const restore = onundo, close = onclose, mediaId = target.mediaId;
      async function perform() {
        if (retry === perform) failure = "";
        try {
          await restore(mediaId);
          if (retry === perform) retry = undefined;
        } catch (problem) {
          retry = perform;
          failure = isRussian ? "Не удалось восстановить запись." : "Cannot restore the recording.";
          throw problem;
        }
      }
      notifyUndo({ ownerId, message: isRussian ? "Запись в корзине" : "Recording moved to Trash", label: isRussian ? "Отменить удаление" : "Undo removal", recording: target, run: perform, dismiss: () => close(mediaId), bottomOffset });
    });
  });
  $effect(() => updateUndoOffset(ownerId, bottomOffset));
</script>
<ErrorNotice message={failure} action={retry ? {label:russian ? "Повторить" : "Retry", run:retry} : undefined} />
