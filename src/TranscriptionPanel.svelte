<script lang="ts">
  import { onDestroy } from "svelte";
  import { registerApplicationWriter } from "./application-writes";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import TranscriptionForm from "./TranscriptionForm.svelte";
  import { iconPaths } from "./icon-paths";
  import { validTranscriptionConfig } from "./transcription";
  import { transcriptionRunning, transcriptionWork } from "./transcription-work";
  /** The Recognize speech trigger and its popup (TranscriptionForm). triggerText: a text button in place of the microphone icon, for the empty Text page of the Player. */
  let { mediaId, active, russian, onopen, triggerText }: { mediaId: string | null; active: boolean; russian: boolean; onopen?: (recordId: string) => unknown; triggerText?: string } = $props();
  // show() opens the popup from code (a round action or a menu item), so it takes its place from the trigger and not from a click on it.
  let triggerAnchor = $state<HTMLElement>();
  const text = (english: string, translation: string) => russian ? translation : english;
  const { state: workState, busy: workBusy, draft: workDraft } = transcriptionWork;
  const working = $derived(transcriptionRunning($workState) || !!$workState?.waiting);
  let popupOpen = $state(false);
  /** Opens the popup, for the main action of an empty Subtitles tab. */
  export function show() { popupOpen = true; }
  onDestroy(registerApplicationWriter(async () => {
    if ($workBusy) throw new Error(text("Wait for the transcription action before continuing.", "Дождитесь завершения действия с распознаванием перед продолжением."));
    const current = $workDraft;
    if (!current.dirty) return;
    if (!validTranscriptionConfig(current.config)) throw new Error(text("Enter valid transcription settings before continuing.", "Исправьте настройки распознавания перед продолжением."));
    await transcriptionWork.command({ type: "configure", config: current.config });
  }));
  // An open popup counts for the poller of the work, so its model list stays fresh and the Player does not show the same failure again.
  let counted = false;
  $effect(() => { const open = popupOpen; if (open !== counted) { counted = open; transcriptionWork.popup(open); } });
  onDestroy(() => { if (counted) transcriptionWork.popup(false); });
  $effect(() => { if (!active) popupOpen = false; });
</script>

<UiMiniPopup bind:open={popupOpen} anchorElement={triggerAnchor} label={text("Recognize speech", "Распознать речь")} width={360} align={triggerText ? "start" : "end"}>
  {#snippet trigger(attributes)}<span class="trigger-anchor" bind:this={triggerAnchor}>{#if triggerText}<UiButton size="medium" {...attributes} label={text("Recognize speech", "Распознать речь")} text={triggerText} path={iconPaths.microphone} active={working} />{:else}<UiButton size="medium" {...attributes} label={text("Recognize speech", "Распознать речь")} path={iconPaths.microphone} variant="icon" active={working} />{/if}</span>{/snippet}
  <TranscriptionForm {mediaId} {russian} {onopen} onclose={() => { popupOpen = false; }} />
</UiMiniPopup>

<style>
  .trigger-anchor { display: inline-flex; }
</style>
