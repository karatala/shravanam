<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import DownloadFormatOptions from "./DownloadFormatOptions.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { readSourceClipboard } from "./source-clipboard";
  import { defaultDownloadChoice, readDownloadChoice, saveDownloadChoice, type DownloadChoice } from "./download-choice";
  import { sourceErrorText } from "./source-client";
  let { url = $bindable(""), disabled = false, russian = false, ondownload, onqueued }: {
    url?: string; disabled?: boolean; russian?: boolean;
    ondownload: (url: string, choice: DownloadChoice) => Promise<boolean>;
    onqueued: () => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  function initialChoice() { try { return readDownloadChoice(localStorage); } catch { return { ...defaultDownloadChoice }; } }
  let choice = $state(initialChoice()), busy = $state(false), failure = $state("");
  let input = $state<HTMLInputElement>();
  let retry = $state<() => Promise<void>>(clipboard);
  const caption = $derived(choice.audioOnly ? text("Audio", "Аудио") : `${choice.quality}p`);
  function changeMode(value: DownloadChoice) {
    choice = value;
    saveDownloadChoice(choice, localStorage);
  }
  async function submit() {
    if (disabled || busy || !url.trim()) return;
    const address = url.trim(), selected = { ...choice };
    async function perform() {
      busy = true;
      failure = "";
      try { if (await ondownload(address, selected)) onqueued(); }
      catch (problem) { failure = sourceErrorText(problem); }
      finally { busy = false; }
    }
    retry = perform;
    await perform();
  }
  async function clipboard() {
    if (disabled || busy) return;
    failure = ""; retry = clipboard;
    try {
      const pasted = await readSourceClipboard();
      if (!pasted || pasted.length > 2048) throw new RangeError("Invalid source link length");
      url = pasted;
    } catch { failure = text("Cannot read a link from the clipboard. Paste it into the link field.", "Не удалось прочитать ссылку из буфера. Вставьте её в поле ссылки."); input?.focus(); }
  }
</script>
<form class="intake" onsubmit={event => { event.preventDefault(); void submit(); }}>
  <UiButton variant="icon" path={iconPaths.link} label={text("Paste link from clipboard", "Вставить ссылку из буфера")} disabled={disabled || busy} onclick={clipboard} />
  <UiTextInput bind:input type="url" required maxlength={2048} aria-label={text("YouTube link", "Ссылка YouTube")} placeholder={text("YouTube link", "Ссылка YouTube")} bind:value={url} />
  <UiSegmentedGroup label={text("Download", "Скачать")} appearance="primary">
    <UiSegmentedButton label={text(`Download · ${caption}`, `Скачать · ${caption}`)} text={caption} path={iconPaths.download} tone="primary" type="submit" disabled={disabled || busy || !url.trim()} />
    <UiMiniPopup label={text("Download settings", "Настройки скачивания")} width={224} side="top">
      {#snippet trigger(props)}
        <UiSegmentedButton {...props} label={text("Download settings", "Настройки скачивания")} labelMode="icons" tone="primary" path={iconPaths.expand} disabled={disabled || busy} />
      {/snippet}
      <DownloadFormatOptions {russian} {choice} onchange={changeMode} />
    </UiMiniPopup>
  </UiSegmentedGroup>
</form>
<ErrorNotice message={failure} action={{label:text("Retry", "Повторить"),run:() => retry()}} />
<style>
  .intake { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .intake :global(input) { flex: 1; min-width: 0; }
  .intake :global(.ui-segmented-group) { flex: none; flex-wrap: nowrap; }
</style>
