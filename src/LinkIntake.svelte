<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import { linkInText, noLinkMessage, readSourceClipboard } from "./source-clipboard";
  import { sourceErrorText } from "./source-client";

  // The one link form of the Add popups. The paste button and a link pasted with the keyboard start the action at once, without a second press.
  let { url = $bindable(""), placeholder, pasteText, submitLabel, submitPath = iconPaths.browserForward, busy = false, busyLabel = submitLabel, disabled = false, russian = false, options, onsubmit }: {
    url?: string; placeholder: string;
    /** Short button text that names the result, for example "Paste and download". */
    pasteText: string;
    submitLabel: string; submitPath?: string; busy?: boolean; busyLabel?: string; disabled?: boolean; russian?: boolean;
    /** A returned non-empty text is a failure: the form shows it and keeps the link, so the popup stays open. */
    options?: Snippet; onsubmit: (url: string) => unknown;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let input = $state<HTMLInputElement>();
  let failure = $state("");
  // The app could not read the clipboard: the field of this popup asks for the link, without an error notice (owner request of 2026-12-28).
  let askPaste = $state(false);
  const blocked = $derived(disabled || busy);
  async function submit(link: string) {
    failure = "";
    url = link;
    const result = await onsubmit(link);
    if (typeof result === "string" && result) { failure = result; input?.focus(); }
  }
  async function pasteLink() {
    if (blocked) return;
    failure = ""; askPaste = false;
    let copied: string;
    try { copied = await readSourceClipboard(); }
    catch { askPaste = true; input?.focus(); return; }
    const link = linkInText(copied);
    if (!link) { failure = sourceErrorText(new Error(noLinkMessage)); input?.focus(); return; }
    await submit(link);
  }
  function pasted(event: ClipboardEvent) {
    const link = linkInText(event.clipboardData?.getData("text/plain") ?? "");
    if (!link || blocked) return;
    event.preventDefault();
    void submit(link);
  }
  const retry = () => !blocked && url.trim() ? submit(url.trim()) : pasteLink();
</script>

<form class="link-intake" onpaste={pasted} onsubmit={event => { event.preventDefault(); if (!blocked && url.trim()) void submit(url.trim()); }}>
  {@render options?.()}
  <UiButton size="medium" class="link-paste" label={text("Take the link from the clipboard", "Взять ссылку из буфера обмена") + ": " + pasteText} text={pasteText} path={iconPaths.paste} tone="primary" disabled={blocked} onclick={pasteLink} />
  <div class="link-row">
    <UiTextInput bind:input type="url" required maxlength={2048} aria-label={placeholder} placeholder={askPaste ? text("Paste the link here", "Вставьте ссылку сюда") : placeholder} bind:value={url} />
    <BusyButton {busy} label={busyLabel}><UiButton size="medium" type="submit" variant="icon" label={submitLabel} path={submitPath} disabled={blocked || !url.trim()} /></BusyButton>
  </div>
</form>
<ErrorNotice message={failure} action={{ label: text("Retry", "Повторить"), run: retry }} />

<style>
  .link-intake { display: grid; gap: var(--app-space-2); min-width: 0; }
  .link-intake :global(.link-paste) { width: 100%; }
  .link-row { display: flex; align-items: center; gap: var(--app-space-1); min-width: 0; }
  .link-row :global(input) { flex: 1; min-width: 0; }
</style>
