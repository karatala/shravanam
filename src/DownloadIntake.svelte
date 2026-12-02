<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { readSourceClipboard } from "./source-clipboard";
  import { defaultDownloadChoice, readDownloadChoice, saveDownloadChoice, type DownloadChoice } from "./download-choice";
  import { sourceErrorText } from "./source-client";
  let { url = $bindable(""), disabled = false, russian = false, ondownload }: { url?: string; disabled?: boolean; russian?: boolean; ondownload: (url: string, choice: DownloadChoice) => unknown | Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  function initialChoice() { try { return readDownloadChoice(localStorage); } catch { return { ...defaultDownloadChoice }; } }
  let choice = $state(initialChoice()), busy = $state(false), failure = $state("");
  let input = $state<HTMLInputElement>();
  let retry = $state<() => Promise<void>>(clipboard);
  const mode = $derived(choice.audioOnly ? "audio" : String(choice.quality));
  function changeMode(value: string) { choice = { audioOnly: value === "audio", quality: value === "audio" ? choice.quality : Number(value) }; try { saveDownloadChoice(choice, localStorage); } catch { /* The selected format remains usable for this session. */ } }
  async function submit() { if (disabled || busy || !url.trim()) return; const address = url.trim(), selected = { ...choice }; async function perform() { busy = true; failure = ""; try { await ondownload(address, selected); } catch (problem) { failure = sourceErrorText(problem); } finally { busy = false; } } retry = perform; await perform(); }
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
<form onsubmit={event => { event.preventDefault(); void submit(); }}>
  <div class="intake"><UiButton variant="icon" path={iconPaths.link} label={text("Paste link from clipboard", "Вставить ссылку из буфера")} disabled={disabled || busy} onclick={clipboard} /><UiTextInput bind:input type="url" required maxlength={2048} aria-label={text("YouTube link", "Ссылка YouTube")} placeholder={text("YouTube link", "Ссылка YouTube")} bind:value={url} /><UiButton variant="icon" tone="primary" path={iconPaths.download} type="submit" label={text("Download", "Скачать")} disabled={disabled || busy || !url.trim()} /></div>
  <SegmentedControl iconOnly label={text("Download format", "Формат загрузки")} value={mode} options={[{ value: "audio", label: text("Audio", "Аудио"), icon: "volume" }, ...[480,720,1080].map(height => ({value:String(height),label:`${height}p`}))]} onchange={changeMode} />
</form>
<ErrorNotice message={failure} action={{label:text("Retry", "Повторить"),run:() => retry()}} />
<style>form{display:grid;gap:6px;min-width:0}.intake{display:flex;align-items:center;gap:6px;min-width:0}.intake :global(input){flex:1;min-width:0}</style>
