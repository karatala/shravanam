<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { linkInText, readClipboardLink } from "./source-clipboard";
  import { sourceErrorText } from "./source-client";

  // The one link form of the Add popups. The paste button and a link pasted with the keyboard start the action at once, without a second press.
  let { url = $bindable(""), placeholder, pasteText, submitLabel, submitPath = iconPaths.browserForward, busy = false, busyLabel = submitLabel, disabled = false, russian = false, options, onsubmit }: {
    url?: string; placeholder: string;
    /** Short button text that names the result, for example "Paste and download". */
    pasteText: string;
    submitLabel: string; submitPath?: string; busy?: boolean; busyLabel?: string; disabled?: boolean; russian?: boolean;
    options?: Snippet; onsubmit: (url: string) => unknown;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let input = $state<HTMLInputElement>();
  let failure = $state("");
  const blocked = $derived(disabled || busy);
  async function pasteLink() {
    if (blocked) return;
    failure = "";
    let link: string;
    try { link = await readClipboardLink(); }
    catch (problem) { failure = sourceErrorText(problem); input?.focus(); return; }
    url = link;
    await onsubmit(link);
  }
  function pasted(event: ClipboardEvent) {
    const link = linkInText(event.clipboardData?.getData("text/plain") ?? "");
    if (!link || blocked) return;
    event.preventDefault();
    failure = "";
    url = link;
    void onsubmit(link);
  }
</script>

<form class="link-intake" onpaste={pasted} onsubmit={event => { event.preventDefault(); if (!blocked && url.trim()) void onsubmit(url.trim()); }}>
  {@render options?.()}
  <UiButton class="link-paste" label={text("Take the link from the clipboard", "Взять ссылку из буфера обмена") + ": " + pasteText} text={pasteText} path={iconPaths.paste} tone="primary" disabled={blocked} onclick={pasteLink} />
  <div class="link-row">
    <UiTextInput bind:input type="url" required maxlength={2048} aria-label={placeholder} {placeholder} bind:value={url} />
    <BusyButton {busy} label={busyLabel}><UiButton size="medium" type="submit" variant="icon" label={submitLabel} path={submitPath} disabled={blocked || !url.trim()} /></BusyButton>
  </div>
</form>
<ErrorNotice message={failure} action={{ label: text("Retry", "Повторить"), run: pasteLink }} />

<style>
  .link-intake { display: grid; gap: var(--app-space-2); min-width: 0; }
  .link-intake :global(.link-paste) { width: 100%; min-height: var(--karatala-control-large); }
  .link-row { display: flex; align-items: center; gap: var(--app-space-1); min-width: 0; }
  .link-row :global(input) { flex: 1; min-width: 0; }
</style>
