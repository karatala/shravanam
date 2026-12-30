<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { recordingHistory } from "./recording-history";
  import { undoRecording } from "./recording-undo";
  import type { DetailsTab } from "./details-tabs";
  /**
   * Undo and Redo at the right end of the edit row on every details tab (owner choice of 2026-12-29). They always keep their place: without a step they are dimmed, not hidden.
   * The history is one for the recording (src/recording-history.ts); a step of another tab first opens that tab.
   */
  let { mediaId, russian, disabled = false, ontab }: { mediaId: string | null | undefined; russian: boolean; disabled?: boolean; ontab?: (tab: DetailsTab) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const version = recordingHistory.version;
  const canUndo = $derived.by(() => { void $version; return recordingHistory.canUndo(mediaId) && !recordingHistory.busy; });
  const canRedo = $derived.by(() => { void $version; return recordingHistory.canRedo(mediaId) && !recordingHistory.busy; });
</script>

<UiButton size="medium" variant="icon" label={text("Undo", "Отменить")} title={text("Undo (Ctrl+Z)", "Отменить (Ctrl+Z)")} aria-keyshortcuts="Control+Z" path={iconPaths.undo} disabled={disabled || !canUndo} onclick={() => { if (mediaId) void undoRecording(mediaId, false, russian, ontab); }} />
<UiButton size="medium" variant="icon" label={text("Redo", "Повторить")} title={text("Redo (Ctrl+Shift+Z)", "Повторить (Ctrl+Shift+Z)")} aria-keyshortcuts="Control+Shift+Z Control+Y" path={iconPaths.redo} disabled={disabled || !canRedo} onclick={() => { if (mediaId) void undoRecording(mediaId, true, russian, ontab); }} />
