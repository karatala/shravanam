<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiIcon from "@karatala/ui-rachana/UiIcon.svelte";
  import WorkBanner from "./WorkBanner.svelte";
  import { iconPaths } from "./icon-paths";
  import { transcriptionBanner, transcriptionWork, type TranscriptionBanner, type TranscriptionWork } from "./transcription-work";
  /**
   * The banner of local transcription (owner request of 2026-12-28): the recording, the stage, the percent where it is known and Cancel; at the end
   * "Text ready" with Open, after a failure its reason with Retry. A click opens the Text tab of the recording. It shows on every page. The gallery passes its own work and inline.
   */
  let { work = transcriptionWork, inline = false, russian, titleOf, bottomOffset = 0, height = $bindable(0), onopen, onopenrecord, onresume }: { /** Continues a paused audio download that the transcription waits for. */ onresume?: () => Promise<unknown>; work?: TranscriptionWork; inline?: boolean; russian: boolean; titleOf: (mediaId: string) => string | undefined; bottomOffset?: number; height?: number; onopen: (mediaId: string | null) => void; onopenrecord: (mediaId: string, recordId: string) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const half = (value: string) => value.split(" / ")[russian ? 1 : 0] ?? value;
  // svelte-ignore state_referenced_locally
  const { state: workState, outcome, busy } = work;
  const banner = $derived(transcriptionBanner($workState, $outcome));
  const stages = $derived({ model: text("Downloading the model", "Скачивание модели"), audio: text("Downloading the audio", "Скачивание аудио"), preparing: text("Preparing audio", "Подготовка аудио"), transcribing: text("Recognizing speech", "Распознавание"), saving: text("Saving the text", "Сохранение текста"), complete: text("Text ready", "Текст готов"), failed: text("Recognition failed", "Ошибка распознавания") });
  function title(item: TranscriptionBanner) {
    if (item.mediaId) return titleOf(item.mediaId) ?? text("Recording", "Запись");
    return item.title ? text(`Model ${item.title}`, `Модель ${item.title}`) : text("Speech model", "Модель распознавания");
  }
  function facts(item: TranscriptionBanner) {
    if (item.stage === "failed") return item.error ? half(item.error) : stages.failed;
    if (item.held) return text("The audio download is paused", "Загрузка аудио на паузе");
    const more = item.more ? text(` · ${item.more} more`, ` · ещё ${item.more}`) : "";
    return `${stages[item.stage]}${item.percent !== null ? ` · ${item.percent}%` : ""}${more}`;
  }
  const running = $derived(!!banner && banner.stage !== "complete" && banner.stage !== "failed");
  $effect(() => { if (!banner) height = 0; });
  function open() {
    if (!banner) return;
    if (banner.stage === "complete" && banner.mediaId && banner.recordId) { onopenrecord(banner.mediaId, banner.recordId); work.dismiss(); return; }
    onopen(banner.mediaId);
  }
  const act = (run: () => Promise<unknown>) => { void run().catch(() => { /* The work keeps the failure text; the Player notice shows it. */ }); };
</script>

{#if banner}
  <WorkBanner title={title(banner)} facts={facts(banner)} percent={running && !banner.held ? banner.percent : undefined} label={banner.stage === "complete" ? text("Open the text", "Открыть текст") : text("Open the Text tab of the recording", "Открыть вкладку «Текст» записи")} {inline} {bottomOffset} bind:height onopen={open}>
    {#snippet icon()}<UiIcon path={banner.stage === "failed" ? iconPaths.alert : banner.stage === "complete" ? iconPaths.subtitles : banner.stage === "model" || banner.stage === "audio" ? iconPaths.download : iconPaths.microphone} size={20} />{/snippet}
    {#snippet actions()}
      {#if banner.held && onresume}<UiButton size="medium" label={text("Continue the audio download", "Продолжить загрузку аудио")} text={text("Continue", "Продолжить")} disabled={$busy} onclick={() => act(async () => { await onresume(); await work.poll(); })} />{/if}
      {#if running && banner.cancel}<UiButton size="medium" variant="icon" label={banner.stage === "model" ? text("Cancel the model download", "Отменить загрузку модели") : text("Cancel transcription", "Отменить распознавание")} path={iconPaths.close} disabled={$busy} onclick={() => act(() => work.command(banner.cancel!))} />{/if}
      {#if banner.stage === "complete"}<UiButton size="medium" label={text("Open the text", "Открыть текст")} text={text("Open", "Открыть")} onclick={open} />{/if}
      {#if banner.stage === "failed" && banner.retry}<UiButton size="medium" label={text("Retry", "Повторить")} text={text("Retry", "Повторить")} disabled={$busy} onclick={() => act(() => work.command(banner.retry!))} />{/if}
      {#if !running}<UiButton size="medium" variant="icon" label={text("Close", "Закрыть")} path={iconPaths.close} onclick={() => work.dismiss()} />{/if}
    {/snippet}
  </WorkBanner>
{/if}
