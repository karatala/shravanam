<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import { noticeOwner, notifyUndo, dismissUndo } from "./notices";
  import { onDestroy, untrack } from "svelte";
  let { mediaId, bottomOffset = 0, russian, onundo, onclose }: { mediaId: string | null; bottomOffset?: number; russian: boolean; onundo: (mediaId: string) => Promise<void>; onclose: () => void } = $props();
  const ownerId = noticeOwner();
  let failure = $state(""), retry = $state<() => Promise<void>>();
  onDestroy(() => dismissUndo(ownerId));
  $effect(() => {
    const target = mediaId, offset = bottomOffset, isRussian = russian;
    if (!target) { dismissUndo(ownerId); return; }
    untrack(() => {
      const restore = onundo, close = onclose;
      async function perform() { if (retry === perform) failure = ""; try { await restore(target!); if (retry === perform) retry = undefined; } catch (problem) { retry = perform; failure = isRussian ? "Не удалось восстановить запись." : "Cannot restore the recording."; throw problem; } }
      notifyUndo({ ownerId, message: isRussian ? "Запись в корзине" : "Recording moved to Trash", label: isRussian ? "Отменить удаление" : "Undo removal", run: perform, dismiss: close, bottomOffset: offset });
    });
  });
</script>
<ErrorNotice message={failure} action={retry ? {label:russian ? "Повторить" : "Retry", run:retry} : undefined} />
