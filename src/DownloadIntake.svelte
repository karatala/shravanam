<script lang="ts">
  import DownloadFormatOptions from "./DownloadFormatOptions.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import LinkIntake from "./LinkIntake.svelte";
  import { iconPaths } from "./icon-paths";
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
  let retry = $state<() => Promise<void>>();
  function changeMode(value: DownloadChoice) {
    choice = value;
    saveDownloadChoice(choice, localStorage);
  }
  async function submit(address: string) {
    const selected = { ...choice };
    async function perform() {
      if (disabled || busy) return;
      busy = true;
      failure = "";
      try { if (await ondownload(address, selected)) onqueued(); }
      catch (problem) { failure = sourceErrorText(problem); }
      finally { busy = false; }
    }
    retry = perform;
    await perform();
  }
</script>

<LinkIntake bind:url {russian} {busy} {disabled} placeholder={text("Recording link", "Ссылка на запись")} pasteText={text("Paste and download", "Вставить и скачать")}
  submitLabel={text("Download", "Скачать")} submitPath={iconPaths.download} busyLabel={text("Adding to downloads…", "Добавление в загрузки…")} onsubmit={submit}>
  {#snippet options()}<DownloadFormatOptions {russian} {choice} onchange={changeMode} />{/snippet}
</LinkIntake>
<ErrorNotice message={failure} action={retry ? { label: text("Retry", "Повторить"), run: retry } : undefined} />
